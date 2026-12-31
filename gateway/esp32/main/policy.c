#include "policy.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define MAX_LINES 20
#define SEEN 64

static int in_list(const char *value, const char *const *list)
{
    for (; *list; list++) {
        if (strcmp(value, *list) == 0) return 1;
    }
    return 0;
}

/* Parse "<letter><number>" and check it is within [low, high]. */
static int word(const char *token, char letter, double low, double high)
{
    char *end;
    if (token[0] != letter || token[1] == '\0') return 0;
    double value = strtod(token + 1, &end);
    return *end == '\0' && value >= low && value <= high;
}

static int single(char *args, char letter, double low, double high)
{
    char *save, *first = strtok_r(args, " ", &save);
    return first && word(first, letter, low, high) && !strtok_r(NULL, " ", &save);
}

static int line_allowed(char *line)
{
    static const char *const exact[] = {
        "", "M211 S", "M211 X1 Y1 Z1", "M211 R", "M1002 push_ref_mode", "M1002 pop_ref_mode",
        "G90", "G91", "M83", "M400", NULL};
    if (in_list(line, exact)) return 1;
    for (const char *p = line; *p; p++) {
        if ((unsigned char)*p < 0x20 || (unsigned char)*p > 0x7e || *p == ';') return 0;
    }
    char *args = strchr(line, ' ');
    if (args) *args++ = '\0';
    else args = line + strlen(line);
    char *save, *token;

    if (strcmp(line, "M104") == 0) return single(args, 'S', 0, 300);
    if (strcmp(line, "M140") == 0) return single(args, 'S', 0, 100);
    if (strcmp(line, "M220") == 0 || strcmp(line, "M221") == 0) return single(args, 'S', 50, 166);
    if (strcmp(line, "M106") == 0) {
        token = strtok_r(args, " ", &save);
        if (!token || strcmp(token, "P1") != 0) return 0;
        token = strtok_r(NULL, " ", &save);
        return token && word(token, 'S', 0, 255) && !strtok_r(NULL, " ", &save);
    }
    if (strcmp(line, "G28") == 0) {
        for (token = strtok_r(args, " ", &save); token; token = strtok_r(NULL, " ", &save)) {
            if (strcmp(token, "X") && strcmp(token, "Y") && strcmp(token, "Z")) return 0;
        }
        return 1;
    }
    if (strcmp(line, "G0") == 0 || strcmp(line, "G1") == 0) {
        int moved = 0;
        for (token = strtok_r(args, " ", &save); token; token = strtok_r(NULL, " ", &save)) {
            if (word(token, 'X', -256, 256) || word(token, 'Y', -256, 256) ||
                word(token, 'Z', -256, 256) || word(token, 'E', -100, 100)) moved = 1;
            else if (!word(token, 'F', 1, 30000)) return 0;
        }
        return moved;
    }
    return 0;
}

static const char *gcode_allowed(const char *text)
{
    char buffer[512];
    if (!text || strlen(text) >= sizeof buffer) return "G-code too long";
    strcpy(buffer, text);
    int count = 0;
    char *cursor = buffer;
    while (cursor) {
        char *next = strchr(cursor, '\n');
        if (next) *next++ = '\0';
        if (++count > MAX_LINES + 1) return "too many G-code lines";
        if (!line_allowed(cursor)) return "G-code not allowed on this gateway";
        cursor = next;
    }
    return NULL;
}

const char *policy_check(const cJSON *payload)
{
    static const char *const print_commands[] = {
        "pause", "resume", "stop", "clean_print_error", "print_speed", "skip_objects",
        "ams_change_filament", "ams_filament_setting", "ams_control", "ams_get_rfid",
        "ams_user_setting", "calibration", "print_option", NULL};

    if (!cJSON_IsObject(payload) || cJSON_GetArraySize(payload) != 1) return "malformed request";
    const cJSON *body = payload->child;
    const char *section = body->string;
    const char *command = cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(body, "command"));
    if (!section || !command) return "malformed request";

    if (!strcmp(section, "info") && !strcmp(command, "get_version")) return NULL;
    if (!strcmp(section, "pushing") && !strcmp(command, "pushall")) return NULL;
    if (!strcmp(section, "system") && !strcmp(command, "ledctrl")) return NULL;
    if (!strcmp(section, "camera") &&
        (!strcmp(command, "ipcam_timelapse") || !strcmp(command, "ipcam_record_set"))) return NULL;
    if (!strcmp(section, "print")) {
        if (in_list(command, print_commands)) return NULL;
        if (!strcmp(command, "gcode_line")) {
            return gcode_allowed(cJSON_GetStringValue(cJSON_GetObjectItemCaseSensitive(body, "param")));
        }
        if (!strcmp(command, "project_file")) return "starting prints needs a Linux or Termux gateway";
    }
    return "request is not on the allowlist";
}

int policy_first_time(const char *id)
{
    static char seen[SEEN][40];
    static int next;
    if (!id || !*id || strlen(id) >= sizeof seen[0]) return 0;
    for (int i = 0; i < SEEN; i++) {
        if (!strcmp(seen[i], id)) return 0;
    }
    snprintf(seen[next], sizeof seen[0], "%s", id);
    next = (next + 1) % SEEN;
    return 1;
}
