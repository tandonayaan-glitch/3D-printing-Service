set(requires nvs_flash esp_wifi esp_netif esp_event mqtt json esp_http_client console mbedtls)
if(DEFINED ENV{ESP_PROTOCOLS_PATH})
  list(APPEND requires esp_websocket_client)
endif()
idf_component_register(
  SRCS "main.c" "policy.c"
  INCLUDE_DIRS "."
  REQUIRES ${requires}
  EMBED_TXTFILES "../../../backend/a1studio/printer/certs/bambu_ca.pem")
