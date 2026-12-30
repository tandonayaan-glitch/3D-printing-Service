/* Host test harness: one JSON payload per stdin line -> "ok" or the refusal. */
#include <stdio.h>
#include <string.h>
#include "policy.h"

int main(void)
{
    char line[2048];
    while (fgets(line, sizeof line, stdin)) {
        cJSON *payload = cJSON_Parse(line);
        const char *error = policy_check(payload);
        puts(error ? error : "ok");
        cJSON_Delete(payload);
    }
    return policy_first_time("a") && !policy_first_time("a") ? 0 : 1;
}
