#ifndef SANAD_MBEDTLS_TLS_CONFIG_H
#define SANAD_MBEDTLS_TLS_CONFIG_H
#include <stddef.h>
#include <stdint.h>
#include <time.h>
time_t sanad_rtc_time(time_t *out);
void *sanad_tls_calloc(size_t count, size_t size);
void sanad_tls_free(void *ptr);
int sanad_tls_printf(const char *format, ...);
int sanad_tls_snprintf(char *buffer, size_t size, const char *format, ...);
#define MBEDTLS_PLATFORM_TIME_MACRO sanad_rtc_time
#ifndef MBEDTLS_PLATFORM_MS_TIME_ALT
#define MBEDTLS_PLATFORM_MS_TIME_ALT
#endif
#include "mbedtls_config.h"
#define MBEDTLS_HAVE_TIME
#define MBEDTLS_HAVE_TIME_DATE
#define MBEDTLS_PLATFORM_GMTIME_R_ALT
#define MBEDTLS_ENTROPY_HARDWARE_ALT
#define MBEDTLS_NO_PLATFORM_ENTROPY
#ifndef MBEDTLS_TEST_SW_INET_PTON
#define MBEDTLS_TEST_SW_INET_PTON
#endif
#define MBEDTLS_PLATFORM_MEMORY
#define MBEDTLS_PLATFORM_ZEROIZE_ALT
#define MBEDTLS_PLATFORM_CALLOC_MACRO sanad_tls_calloc
#define MBEDTLS_PLATFORM_FREE_MACRO sanad_tls_free
#define MBEDTLS_PLATFORM_PRINTF_MACRO sanad_tls_printf
#define MBEDTLS_PLATFORM_SNPRINTF_MACRO sanad_tls_snprintf
#undef MBEDTLS_NET_C
#undef MBEDTLS_FS_IO
#undef MBEDTLS_DEBUG_C
#undef MBEDTLS_TIMING_C
#undef MBEDTLS_ENTROPY_NV_SEED
#undef MBEDTLS_PSA_ITS_FILE_C
#undef MBEDTLS_PSA_CRYPTO_STORAGE_C
#undef MBEDTLS_SSL_PROTO_TLS1_3
#undef MBEDTLS_AESNI_C
#undef MBEDTLS_PADLOCK_C
#undef MBEDTLS_HAVE_ASM
/* Keep the freestanding guest on portable software AES; do not emit AES-NI/SSE instructions. */
#undef MBEDTLS_AESNI_C
#undef MBEDTLS_AESNI_HAVE_CODE
#endif
