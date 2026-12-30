/*
 * A1 Studio gateway for ESP32-S3: printer MQTT <-> A1 Studio websocket.
 * Telemetry and small commands only; no file transfer and no camera.
 * Compiles with ESP-IDF 5.4. NOT yet run on real hardware.
 */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "cJSON.h"
#include "esp_console.h"
#include "esp_crt_bundle.h"
#include "esp_event.h"
#include "esp_heap_caps.h"
#include "esp_http_client.h"
#include "esp_log.h"
#include "esp_netif.h"
#include "esp_timer.h"
#include "esp_websocket_client.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"
#include "mqtt_client.h"
#include "nvs.h"
#include "nvs_flash.h"

#include "policy.h"

#define VERSION "0.1.0"
#define REPORT_MAX (96 * 1024)
#define COMMAND_MAX 4096

static const char *TAG = "a1gw";
extern const char bambu_ca[] asm("_binary_bambu_ca_pem_start");

static struct {
    char ssid[33], wifi_pass[65], server[160], token[64], host[64], serial[24], code[33], name[40];
} cfg;

static esp_mqtt_client_handle_t mqtt;
static esp_websocket_client_handle_t ws;
static volatile bool printer_connected;
static volatile bool developer_mode = true;
static char report_topic[64], request_topic[64];
static char *report_buffer;
static QueueHandle_t outbox;

/* ---------------------------------------------------------------- settings */
static const struct { const char *key; char *value; size_t size; } FIELDS[] = {
    {"wifi_ssid", cfg.ssid, sizeof cfg.ssid}, {"wifi_pass", cfg.wifi_pass, sizeof cfg.wifi_pass},
    {"server", cfg.server, sizeof cfg.server}, {"token", cfg.token, sizeof cfg.token},
    {"printer_ip", cfg.host, sizeof cfg.host}, {"serial", cfg.serial, sizeof cfg.serial},
    {"access_code", cfg.code, sizeof cfg.code}, {"name", cfg.name, sizeof cfg.name},
};
#define FIELD_COUNT (sizeof FIELDS / sizeof FIELDS[0])

static void load_settings(void)
{
    nvs_handle_t nvs;
    if (nvs_open("a1gw", NVS_READONLY, &nvs) != ESP_OK) return;
    for (size_t i = 0; i < FIELD_COUNT; i++) {
        size_t size = FIELDS[i].size;
        nvs_get_str(nvs, FIELDS[i].key, FIELDS[i].value, &size);
    }
    nvs_close(nvs);
}

static esp_err_t store(const char *key, const char *value)
{
    nvs_handle_t nvs;
    esp_err_t err = nvs_open("a1gw", NVS_READWRITE, &nvs);
    if (err != ESP_OK) return err;
    err = nvs_set_str(nvs, key, value);
    if (err == ESP_OK) err = nvs_commit(nvs);
    nvs_close(nvs);
    return err;
}

/* https anywhere; plain http only to a private IPv4 address. */
static bool server_url_ok(const char *url)
{
    int a, b, c, d, used = 0;
    if (!strncmp(url, "https://", 8)) return true;
    if (sscanf(url, "http://%d.%d.%d.%d%n", &a, &b, &c, &d, &used) != 4) return false;
    /* "http://10.0.0.1.example.com" is not a private address. */
    if (url[used] != '\0' && url[used] != ':' && url[used] != '/') return false;
    if (a < 0 || b < 0 || c < 0 || d < 0 || b > 255 || c > 255 || d > 255) return false;
    return a == 10 || (a == 192 && b == 168) || (a == 172 && b >= 16 && b <= 31);
}

/* ------------------------------------------------------------ to A1 Studio */
/*
 * The MQTT task holds the MQTT lock in its handlers and the websocket task holds
 * its own while forwarding commands. Sending only from a third task keeps the two
 * locks from ever being taken in opposite orders.
 */
static void ws_send_owned(char *text)
{
    if (!text) return;
    if (!outbox || xQueueSend(outbox, &text, 0) != pdTRUE) free(text);
}

static void sender_task(void *arg)
{
    char *text;
    for (;;) {
        if (xQueueReceive(outbox, &text, portMAX_DELAY) != pdTRUE) continue;
        if (ws && esp_websocket_client_is_connected(ws)) {
            esp_websocket_client_send_text(ws, text, strlen(text), pdMS_TO_TICKS(5000));
        }
        free(text);
    }
}

static void ws_send_json(cJSON *message)
{
    ws_send_owned(cJSON_PrintUnformatted(message));
    cJSON_Delete(message);
}

static void add_capability(cJSON *caps, const char *name, const char *reason)
{
    cJSON *item = cJSON_AddObjectToObject(caps, name);
    cJSON_AddBoolToObject(item, "available", reason == NULL);
    if (reason) cJSON_AddStringToObject(item, "reason", reason);
}

static void send_status(const char *type)
{
    static const char *const controls[] = {
        "temperature_control", "fan_control", "light_control", "speed_control", "print_control",
        "xyz_movement", "extruder", "filament_change", "calibration", "print_options"};
    cJSON *message = cJSON_CreateObject();
    cJSON_AddStringToObject(message, "type", type);
    cJSON_AddNumberToObject(message, "protocol", 1);
    cJSON_AddBoolToObject(message, "simulated", false);
    cJSON_AddNumberToObject(message, "uptime", (double)(esp_timer_get_time() / 1000000));
    cJSON *info = cJSON_AddObjectToObject(message, "info");
    cJSON_AddStringToObject(info, "name", cfg.name);
    cJSON_AddStringToObject(info, "hardware_type", "esp32");
    cJSON_AddStringToObject(info, "hardware_model", "ESP32-S3");
    cJSON_AddStringToObject(info, "os", "ESP-IDF " IDF_VER);
    cJSON_AddStringToObject(info, "version", VERSION);
    cJSON *printer = cJSON_AddObjectToObject(message, "printer");
    cJSON_AddBoolToObject(printer, "connected", printer_connected);
    cJSON_AddStringToObject(printer, "serial", cfg.serial);
    if (!printer_connected) cJSON_AddStringToObject(printer, "error", "ESP32 cannot reach the printer");
    cJSON *caps = cJSON_AddObjectToObject(message, "capabilities");
    add_capability(caps, "telemetry", NULL);
    for (size_t i = 0; i < sizeof controls / sizeof controls[0]; i++) {
        add_capability(caps, controls[i], developer_mode ? NULL : "Developer Mode is off on the printer");
    }
    add_capability(caps, "console_gcode", "The ESP32 gateway forwards only the built-in controls");
    add_capability(caps, "print_start", "Starting prints needs a Linux or Termux gateway");
    add_capability(caps, "file_upload", "The ESP32 gateway does not transfer files");
    add_capability(caps, "file_storage", "The ESP32 gateway does not access printer storage");
    add_capability(caps, "camera", "The ESP32 gateway does not relay the camera");
    ws_send_json(message);
}

/* -------------------------------------------------------------- to printer */
static void publish(const char *json)
{
    if (printer_connected) esp_mqtt_client_publish(mqtt, request_topic, json, 0, 0, 0);
}

static void request_full_report(void)
{
    publish("{\"info\":{\"sequence_id\":\"0\",\"command\":\"get_version\"}}");
    publish("{\"pushing\":{\"sequence_id\":\"0\",\"command\":\"pushall\",\"version\":1,\"push_target\":1}}");
}

static void reply(const char *type, const char *id, const char *error)
{
    cJSON *message = cJSON_CreateObject();
    cJSON_AddStringToObject(message, "type", type);
    cJSON_AddStringToObject(message, "id", id ? id : "");
    cJSON_AddBoolToObject(message, "ok", error == NULL);
    if (error) cJSON_AddStringToObject(message, "error", error);
    ws_send_json(message);
}

static void handle_server(const char *text, size_t length)
{
    static int64_t window;
    static int count;
    cJSON *message = cJSON_ParseWithLength(text, length);
    const char *type = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(message, "type"));
    const char *id = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(message, "id"));
    if (!type) goto done;

    if (!strcmp(type, "publish")) {
        const cJSON *payload = cJSON_GetObjectItemCaseSensitive(message, "payload");
        int64_t second = esp_timer_get_time() / 1000000;
        if (second != window) { window = second; count = 0; }
        const char *error = !policy_first_time(id) ? "Duplicate command ignored"
                            : ++count > 20         ? "Too many commands"
                            : !printer_connected   ? "The printer is not connected"
                                                   : policy_check(payload);
        if (!error) {
            char *out = cJSON_PrintUnformatted(payload);
            if (out) publish(out);
            else error = "Out of memory";
            free(out);
        }
        reply("ack", id, error);
    } else if (!strcmp(type, "refresh")) {
        request_full_report();
    } else if (!strcmp(type, "ping") || !strcmp(type, "logs")) {
        reply("result", id, NULL);
    } else if (!strcmp(type, "storage")) {
        reply("result", id, "The ESP32 gateway does not transfer files");
    }
done:
    cJSON_Delete(message);
}

static void websocket_event(void *arg, esp_event_base_t base, int32_t event_id, void *event_data)
{
    static char buffer[COMMAND_MAX];
    esp_websocket_event_data_t *data = event_data;
    if (event_id == WEBSOCKET_EVENT_CONNECTED) {
        ESP_LOGI(TAG, "Connected to A1 Studio");
        send_status("hello");
    } else if (event_id == WEBSOCKET_EVENT_DATA && data->op_code == 0x1) {
        if (data->payload_len >= COMMAND_MAX) return;
        memcpy(buffer + data->payload_offset, data->data_ptr, data->data_len);
        if (data->payload_offset + data->data_len >= data->payload_len) {
            handle_server(buffer, data->payload_len);
        }
    }
}

/* Forward one complete printer report, noting whether Developer Mode is on. */
static void forward_report(const char *json, size_t length)
{
    static const char prefix[] = "{\"type\":\"report\",\"payload\":";
    cJSON *parsed = cJSON_ParseWithLength(json, length);
    if (!cJSON_IsObject(parsed)) { cJSON_Delete(parsed); return; }
    const cJSON *print = cJSON_GetObjectItemCaseSensitive(parsed, "print");
    const char *fun = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(print, "fun"));
    bool changed = false;
    if (fun) {
        bool enabled = !(strtoull(fun, NULL, 16) & 0x20000000ULL);
        changed = enabled != developer_mode;
        developer_mode = enabled;
    }
    cJSON_Delete(parsed);
    if (changed) send_status("capabilities");

    char *wrapped = heap_caps_malloc(sizeof prefix + length + 2, MALLOC_CAP_SPIRAM);
    if (!wrapped) return;
    size_t head = sizeof prefix - 1;
    memcpy(wrapped, prefix, head);
    memcpy(wrapped + head, json, length);
    memcpy(wrapped + head + length, "}", 2);
    ws_send_owned(wrapped);
}

static void mqtt_event(void *arg, esp_event_base_t base, int32_t event_id, void *event_data)
{
    esp_mqtt_event_handle_t event = event_data;
    if (event_id == MQTT_EVENT_CONNECTED) {
        printer_connected = true;
        esp_mqtt_client_subscribe(mqtt, report_topic, 0);
        send_status("heartbeat");
        request_full_report();
    } else if (event_id == MQTT_EVENT_DISCONNECTED) {
        printer_connected = false;
        send_status("heartbeat");
    } else if (event_id == MQTT_EVENT_DATA) {
        /* Large reports arrive in pieces. */
        if (event->total_data_len > REPORT_MAX) return;
        memcpy(report_buffer + event->current_data_offset, event->data, event->data_len);
        if (event->current_data_offset + event->data_len >= event->total_data_len) {
            forward_report(report_buffer, event->total_data_len);
        }
    }
}

static void start_links(void)
{
    static char uri[200], headers[120];
    snprintf(report_topic, sizeof report_topic, "device/%s/report", cfg.serial);
    snprintf(request_topic, sizeof request_topic, "device/%s/request", cfg.serial);
    report_buffer = heap_caps_malloc(REPORT_MAX, MALLOC_CAP_SPIRAM);
    if (!report_buffer) { ESP_LOGE(TAG, "PSRAM is required"); return; }

    esp_mqtt_client_config_t mqtt_cfg = {
        .broker.address = {.hostname = cfg.host, .port = 8883, .transport = MQTT_TRANSPORT_OVER_SSL},
        /* The certificate names the serial number, not the IP address. */
        .broker.verification = {.certificate = bambu_ca, .common_name = cfg.serial},
        .credentials = {.username = "bblp", .authentication.password = cfg.code},
        .buffer.size = 16384,
    };
    mqtt = esp_mqtt_client_init(&mqtt_cfg);
    esp_mqtt_client_register_event(mqtt, ESP_EVENT_ANY_ID, mqtt_event, NULL);

    /* http -> ws, https -> wss */
    snprintf(uri, sizeof uri, "ws%.150s/api/gateway/v1/connect", cfg.server + 4);
    snprintf(headers, sizeof headers, "Authorization: Bearer %s\r\n", cfg.token);
    esp_websocket_client_config_t ws_cfg = {
        .uri = uri, .headers = headers, .buffer_size = 4096, .task_stack = 8192,
        .reconnect_timeout_ms = 10000, .network_timeout_ms = 10000,
        .crt_bundle_attach = esp_crt_bundle_attach,
    };
    ws = esp_websocket_client_init(&ws_cfg);
    esp_websocket_register_events(ws, WEBSOCKET_EVENT_ANY, websocket_event, NULL);

    outbox = xQueueCreate(16, sizeof(char *));
    xTaskCreate(sender_task, "a1gw_send", 6144, NULL, 5, NULL);
    esp_websocket_client_start(ws);
    esp_mqtt_client_start(mqtt);
}

/* -------------------------------------------------------------------- Wi-Fi */
static void network_event(void *arg, esp_event_base_t base, int32_t id, void *data)
{
    if (base == WIFI_EVENT && (id == WIFI_EVENT_STA_START || id == WIFI_EVENT_STA_DISCONNECTED)) {
        if (id == WIFI_EVENT_STA_DISCONNECTED) vTaskDelay(pdMS_TO_TICKS(2000));
        esp_wifi_connect();
    }
}

static void start_wifi(void)
{
    ESP_ERROR_CHECK(esp_netif_init());
    ESP_ERROR_CHECK(esp_event_loop_create_default());
    esp_netif_create_default_wifi_sta();
    wifi_init_config_t init = WIFI_INIT_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_wifi_init(&init));
    esp_event_handler_register(WIFI_EVENT, ESP_EVENT_ANY_ID, network_event, NULL);
    wifi_config_t wifi = {0};
    memcpy(wifi.sta.ssid, cfg.ssid, strnlen(cfg.ssid, sizeof wifi.sta.ssid));
    memcpy(wifi.sta.password, cfg.wifi_pass, strnlen(cfg.wifi_pass, sizeof wifi.sta.password));
    ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));
    ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_STA, &wifi));
    ESP_ERROR_CHECK(esp_wifi_start());
    esp_wifi_set_ps(WIFI_PS_NONE);
}

/* ----------------------------------------------------------- serial console */
static int cmd_set(int argc, char **argv)
{
    if (argc != 3) { printf("usage: set <name> <value>\n"); return 1; }
    for (size_t i = 0; i < FIELD_COUNT; i++) {
        if (strcmp(argv[1], FIELDS[i].key) || !strcmp(argv[1], "token")) continue;
        if (strlen(argv[2]) >= FIELDS[i].size) { printf("too long\n"); return 1; }
        if (!strcmp(argv[1], "server") && !server_url_ok(argv[2])) {
            printf("use https://..., or http:// with a private IP address\n");
            return 1;
        }
        if (store(argv[1], argv[2]) != ESP_OK) { printf("could not save\n"); return 1; }
        printf("saved; type restart when done\n");
        return 0;
    }
    printf("names: wifi_ssid wifi_pass server printer_ip serial access_code name\n");
    return 1;
}

static int cmd_pair(int argc, char **argv)
{
    if (argc != 2 || !server_url_ok(cfg.server)) {
        printf("usage: pair <code> (set server and restart first)\n");
        return 1;
    }
    char url[220], body[200], response[400] = {0};
    snprintf(url, sizeof url, "%.150s/api/gateway/v1/pair", cfg.server);
    snprintf(body, sizeof body,
             "{\"code\":\"%.16s\",\"info\":{\"hardware_type\":\"esp32\",\"hardware_model\":\"ESP32-S3\"}}",
             argv[1]);
    esp_http_client_config_t http = {.url = url, .method = HTTP_METHOD_POST,
                                     .crt_bundle_attach = esp_crt_bundle_attach};
    esp_http_client_handle_t client = esp_http_client_init(&http);
    esp_http_client_set_header(client, "Content-Type", "application/json");
    int status = 0;
    if (esp_http_client_open(client, strlen(body)) == ESP_OK &&
        esp_http_client_write(client, body, strlen(body)) > 0) {
        esp_http_client_fetch_headers(client);
        status = esp_http_client_get_status_code(client);
        esp_http_client_read_response(client, response, sizeof response - 1);
    }
    esp_http_client_cleanup(client);
    cJSON *json = cJSON_Parse(response);
    const char *token = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(json, "token"));
    int result = 1;
    if (status == 200 && token && strlen(token) < sizeof cfg.token && store("token", token) == ESP_OK) {
        printf("paired; type restart\n");
        result = 0;
    } else {
        printf("pairing failed (HTTP %d)\n", status);
    }
    cJSON_Delete(json);
    return result;
}

static int cmd_status(int argc, char **argv)
{
    printf("wifi_ssid=%s server=%s printer_ip=%s serial=%s paired=%s\n", cfg.ssid, cfg.server,
           cfg.host, cfg.serial, cfg.token[0] ? "yes" : "no");
    printf("printer=%s a1studio=%s free_heap=%u\n", printer_connected ? "connected" : "down",
           ws && esp_websocket_client_is_connected(ws) ? "connected" : "down",
           (unsigned)esp_get_free_heap_size());
    return 0;
}

static int cmd_erase(int argc, char **argv)
{
    nvs_handle_t nvs;
    if (nvs_open("a1gw", NVS_READWRITE, &nvs) == ESP_OK) {
        nvs_erase_all(nvs);
        nvs_commit(nvs);
        nvs_close(nvs);
    }
    printf("all settings erased\n");
    return 0;
}

static int cmd_restart(int argc, char **argv)
{
    esp_restart();
    return 0;
}

static void start_console(void)
{
    static const esp_console_cmd_t commands[] = {
        {.command = "set", .help = "set <name> <value>", .func = cmd_set},
        {.command = "pair", .help = "pair <code>", .func = cmd_pair},
        {.command = "status", .help = "show state", .func = cmd_status},
        {.command = "erase", .help = "forget all settings", .func = cmd_erase},
        {.command = "restart", .help = "restart", .func = cmd_restart},
    };
    esp_console_repl_t *repl;
    esp_console_repl_config_t repl_config = ESP_CONSOLE_REPL_CONFIG_DEFAULT();
    repl_config.prompt = "a1gw>";
    repl_config.task_stack_size = 8192;
    esp_console_dev_uart_config_t uart = ESP_CONSOLE_DEV_UART_CONFIG_DEFAULT();
    ESP_ERROR_CHECK(esp_console_new_repl_uart(&uart, &repl_config, &repl));
    for (size_t i = 0; i < sizeof commands / sizeof commands[0]; i++) {
        ESP_ERROR_CHECK(esp_console_cmd_register(&commands[i]));
    }
    ESP_ERROR_CHECK(esp_console_start_repl(repl));
}

void app_main(void)
{
    esp_err_t err = nvs_flash_init();
    if (err == ESP_ERR_NVS_NO_FREE_PAGES || err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_ERROR_CHECK(nvs_flash_erase());
        err = nvs_flash_init();
    }
    ESP_ERROR_CHECK(err);
    strcpy(cfg.name, "ESP32 gateway");
    load_settings();
    start_console();
    if (!cfg.ssid[0]) {
        ESP_LOGW(TAG, "Not configured. Use: set wifi_ssid ..., then restart");
        return;
    }
    start_wifi();
    if (cfg.token[0] && cfg.host[0] && cfg.serial[0] && cfg.code[0] && server_url_ok(cfg.server)) {
        start_links();
    } else {
        ESP_LOGW(TAG, "Set server, printer_ip, serial, access_code and pair, then restart");
        return;
    }
    for (;;) {
        vTaskDelay(pdMS_TO_TICKS(15000));
        send_status("heartbeat");
    }
}
