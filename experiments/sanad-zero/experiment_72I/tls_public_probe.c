#include <stddef.h>
#include <stdint.h>
#include <mbedtls/ssl.h>
#include <mbedtls/entropy.h>
#include <mbedtls/ctr_drbg.h>
#include <mbedtls/x509_crt.h>
#include "test_public_ca.h"
#include "appwrite_endpoint.h"
#include "../experiment_72C/tcp_transport.h"
#include "../experiment_72E/rtc_time.h"

static mbedtls_entropy_context entropy;
static mbedtls_ctr_drbg_context drbg;
static mbedtls_ssl_config config;
static mbedtls_x509_crt public_ca;
static mbedtls_ssl_context ssl;

static int tls_send(void *ctx,const unsigned char *buf,size_t len){
    (void)ctx;
    return sanad_net_tcp_send(buf,(uint32_t)len)==0?(int)len:MBEDTLS_ERR_SSL_INTERNAL_ERROR;
}
static int tls_recv(void *ctx,unsigned char *buf,size_t len){
    uint32_t received=0; int rc;
    (void)ctx;
    rc=sanad_net_tcp_recv(buf,(uint32_t)len,&received);
    if(rc==-3)return MBEDTLS_ERR_SSL_WANT_READ;
    if(rc<0)return MBEDTLS_ERR_SSL_INTERNAL_ERROR;
    return (int)received;
}
static int contains(const unsigned char *data,size_t length,const char *needle){
    size_t n=0; while(needle[n])n++;
    if(length<n)return 0;
    for(size_t i=0;i+n<=length;i++){
        size_t j=0;
        while(j<n&&data[i+j]==(unsigned char)needle[j])j++;
        if(j==n)return 1;
    }
    return 0;
}
int sanad_appwrite_https_probe(void){
    static const unsigned char personalization[]="SANAD-PUBLIC-APPWRITE-HTTPS-72I";
    int rc;
    uint32_t initial_seq=0;
    if(sanad_rtc_validate()!=0)return -0x7401;
    mbedtls_entropy_init(&entropy);
    mbedtls_ctr_drbg_init(&drbg);
    mbedtls_ssl_config_init(&config);
    mbedtls_x509_crt_init(&public_ca);
    mbedtls_ssl_init(&ssl);
    rc=mbedtls_ctr_drbg_seed(&drbg,mbedtls_entropy_func,&entropy,personalization,sizeof(personalization)-1);
    if(rc!=0)return -0x7402;
    rc=mbedtls_x509_crt_parse(&public_ca,SANAD_PUBLIC_CA_PEM,sizeof(SANAD_PUBLIC_CA_PEM));
    if(rc<0)return -0x7403;
    rc=mbedtls_ssl_config_defaults(&config,MBEDTLS_SSL_IS_CLIENT,MBEDTLS_SSL_TRANSPORT_STREAM,MBEDTLS_SSL_PRESET_DEFAULT);
    if(rc!=0)return -0x7404;
    mbedtls_ssl_conf_rng(&config,mbedtls_ctr_drbg_random,&drbg);
    mbedtls_ssl_conf_authmode(&config,MBEDTLS_SSL_VERIFY_REQUIRED);
    mbedtls_ssl_conf_min_tls_version(&config,MBEDTLS_SSL_VERSION_TLS1_2);
    mbedtls_ssl_conf_ca_chain(&config,&public_ca,0);
    rc=mbedtls_ssl_setup(&ssl,&config);
    if(rc!=0)return -0x7405;
    rc=mbedtls_ssl_set_hostname(&ssl,"fra.cloud.appwrite.io");
    if(rc!=0)return -0x7406;
    rc=mbedtls_ctr_drbg_random(&drbg,(unsigned char*)&initial_seq,sizeof(initial_seq));
    if(rc!=0)return -0x7407;
    rc=sanad_net_tcp_open(APPWRITE_IPV4,49200u,443u,initial_seq);
    if(rc!=0)return -0x7408;
    mbedtls_ssl_set_bio(&ssl,0,tls_send,tls_recv,0);
    rc=MBEDTLS_ERR_SSL_WANT_READ;
    for(unsigned int attempt=0;attempt<64;attempt++){
        rc=mbedtls_ssl_handshake(&ssl);
        if(rc==0)break;
        if(rc!=MBEDTLS_ERR_SSL_WANT_READ&&rc!=MBEDTLS_ERR_SSL_WANT_WRITE)return rc;
    }
    if(rc!=0)return rc;
    if(mbedtls_ssl_get_verify_result(&ssl)!=0)return -0x7409;
    static const unsigned char request[]="GET /v1/health/version HTTP/1.1\r\nHost: fra.cloud.appwrite.io\r\nConnection: close\r\nUser-Agent: SANAD-kernel-probe/1\r\n\r\n";
    size_t sent=0;
    while(sent<sizeof(request)-1){
        rc=mbedtls_ssl_write(&ssl,request+sent,sizeof(request)-1-sent);
        if(rc>0){sent+=(size_t)rc;continue;}
        if(rc==MBEDTLS_ERR_SSL_WANT_READ||rc==MBEDTLS_ERR_SSL_WANT_WRITE)continue;
        return rc;
    }
    unsigned char response[4096]; size_t used=0;
    for(unsigned int attempt=0;attempt<64&&used<sizeof(response);attempt++){
        rc=mbedtls_ssl_read(&ssl,response+used,sizeof(response)-used);
        if(rc>0){
            used+=(size_t)rc;
            if(contains(response,used,"HTTP/1.1 200")&&contains(response,used,"version"))return 0;
            continue;
        }
        if(rc==MBEDTLS_ERR_SSL_WANT_READ||rc==MBEDTLS_ERR_SSL_WANT_WRITE)continue;
        if(rc==MBEDTLS_ERR_SSL_PEER_CLOSE_NOTIFY||rc==0)break;
        return rc;
    }
    return -0x740A;
}
