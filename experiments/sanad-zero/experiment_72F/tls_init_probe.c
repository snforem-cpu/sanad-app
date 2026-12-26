#include <stddef.h>
#include <stdint.h>
#include <mbedtls/ssl.h>
#include <mbedtls/entropy.h>
#include <mbedtls/ctr_drbg.h>
#include <mbedtls/x509_crt.h>
#include "test_ca.h"
#include "../experiment_72E/rtc_time.h"
static mbedtls_entropy_context entropy;
static mbedtls_ctr_drbg_context drbg;
static mbedtls_ssl_config config;
static mbedtls_x509_crt ca;
static mbedtls_ssl_context ssl;
static int no_send(void *ctx,const unsigned char *buf,size_t len){(void)ctx;(void)buf;(void)len;return MBEDTLS_ERR_SSL_WANT_WRITE;}
static int no_recv(void *ctx,unsigned char *buf,size_t len){(void)ctx;(void)buf;(void)len;return MBEDTLS_ERR_SSL_WANT_READ;}
int sanad_tls_init_probe(void){
    static const unsigned char personalization[]="SANAD-TLS-GUEST-72F";
    int rc;
    if(sanad_rtc_validate()!=0)return -0x7201;
    mbedtls_entropy_init(&entropy);
    mbedtls_ctr_drbg_init(&drbg);
    mbedtls_ssl_config_init(&config);
    mbedtls_x509_crt_init(&ca);
    mbedtls_ssl_init(&ssl);
    rc=mbedtls_ctr_drbg_seed(&drbg,mbedtls_entropy_func,&entropy,personalization,sizeof(personalization)-1);
    if(rc!=0)return rc;
    rc=mbedtls_ssl_config_defaults(&config,MBEDTLS_SSL_IS_CLIENT,MBEDTLS_SSL_TRANSPORT_STREAM,MBEDTLS_SSL_PRESET_DEFAULT);
    if(rc!=0)return rc;
    mbedtls_ssl_conf_rng(&config,mbedtls_ctr_drbg_random,&drbg);
    mbedtls_ssl_conf_authmode(&config,MBEDTLS_SSL_VERIFY_REQUIRED);
    rc=mbedtls_x509_crt_parse(&ca,SANAD_TEST_CA_PEM,sizeof(SANAD_TEST_CA_PEM)-1);
    if(rc<0)return rc;
    mbedtls_ssl_conf_ca_chain(&config,&ca,0);
    rc=mbedtls_ssl_setup(&ssl,&config);
    if(rc!=0)return rc;
    rc=mbedtls_ssl_set_hostname(&ssl,"sanad.local");
    if(rc!=0)return rc;
    mbedtls_ssl_set_bio(&ssl,0,no_send,no_recv,0);
    return 0;
}
