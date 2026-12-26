#include <stddef.h>
#include <mbedtls/ssl.h>
#include <mbedtls/x509_crt.h>
#include <mbedtls/entropy.h>

static int fail_closed_rng(void *ctx, unsigned char *out, size_t len) {
    (void)ctx; (void)out; (void)len;
    return MBEDTLS_ERR_ENTROPY_SOURCE_FAILED;
}
int sanad_tls_guest_init_probe(void) {
    mbedtls_ssl_context ssl;
    mbedtls_ssl_config conf;
    mbedtls_x509_crt ca;
    mbedtls_ssl_init(&ssl);
    mbedtls_ssl_config_init(&conf);
    mbedtls_x509_crt_init(&ca);
    int rc = mbedtls_ssl_config_defaults(&conf, MBEDTLS_SSL_IS_CLIENT,
              MBEDTLS_SSL_TRANSPORT_STREAM, MBEDTLS_SSL_PRESET_DEFAULT);
    if (rc == 0) {
        mbedtls_ssl_conf_rng(&conf, fail_closed_rng, 0);
        mbedtls_ssl_conf_authmode(&conf, MBEDTLS_SSL_VERIFY_REQUIRED);
        mbedtls_ssl_conf_ca_chain(&conf, &ca, 0);
        rc = mbedtls_ssl_setup(&ssl, &conf);
    }
    if (rc == 0) rc = mbedtls_ssl_set_hostname(&ssl, "sanad.local");
    mbedtls_ssl_free(&ssl);
    mbedtls_ssl_config_free(&conf);
    mbedtls_x509_crt_free(&ca);
    return rc;
}
