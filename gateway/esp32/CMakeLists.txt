cmake_minimum_required(VERSION 3.16)
# Offline builds: point ESP_PROTOCOLS_PATH at a checkout of espressif/esp-protocols.
# Otherwise main/idf_component.yml downloads the websocket client from the registry.
if(DEFINED ENV{ESP_PROTOCOLS_PATH})
  set(EXTRA_COMPONENT_DIRS "$ENV{ESP_PROTOCOLS_PATH}/components/esp_websocket_client")
endif()
include($ENV{IDF_PATH}/tools/cmake/project.cmake)
project(a1gateway)
