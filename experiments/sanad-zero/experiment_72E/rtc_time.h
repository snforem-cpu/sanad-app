#ifndef SANAD_RTC_TIME_H
#define SANAD_RTC_TIME_H
#include <time.h>
#include <stdint.h>
#include <stddef.h>
time_t sanad_rtc_time(time_t *out);
struct tm *mbedtls_platform_gmtime_r(const time_t *value, struct tm *result);
int sanad_rtc_validate(void);
#endif
