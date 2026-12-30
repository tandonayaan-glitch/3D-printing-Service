/* Which requests the ESP32 gateway may forward to the printer. Portable C. */
#pragma once
#include "cJSON.h"

/* NULL if `payload` may be published, otherwise why not. */
const char *policy_check(const cJSON *payload);

/* Returns 1 the first time an id is seen, 0 for a repeat. */
int policy_first_time(const char *id);
