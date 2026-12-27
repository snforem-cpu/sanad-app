#include <stdint.h>
#include <mbedtls/platform_time.h>
#include "../experiment_72E/rtc_time.h"
mbedtls_ms_time_t mbedtls_ms_time(void) {
    static mbedtls_ms_time_t last;
    time_t now=sanad_rtc_time(0);
    if(now==(time_t)-1)return last;
    mbedtls_ms_time_t current=(mbedtls_ms_time_t)now*1000;
    if(current<last)current=last;
    last=current;
    return current;
}
