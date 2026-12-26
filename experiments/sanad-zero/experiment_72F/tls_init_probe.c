#include <stddef.h>
#include <stdint.h>
#include <mbedtls/ssl.h>
#include <mbedtls/entropy.h>
#include <mbedtls/ctr_drbg.h>
#include <mbedtls/x509_crt.h>
#include "test_ca.h"
#include "test_wrong_ca.h"
#include "test_wrong_ca.h"
#include "../experiment_72C/tcp_transport.h"
#include "../experiment_72E/rtc_time.h"
static mbedtls_entropy_context entropy;
static mbedtls_ctr_drbg_context drbg;
static mbedtls_ssl_config config;
static mbedtls_x509_crt ca;
static mbedtls_x509_crt bad_ca;
static mbedtls_ssl_context ssl;
static int tls_initialized;
static int no_send(void *ctx,const unsigned char *buf,size_t len){(void)ctx;(void)buf;(void)len;return MBEDTLS_ERR_SSL_WANT_WRITE;}
static int no_recv(void *ctx,unsigned char *buf,size_t len){(void)ctx;(void)buf;(void)len;return MBEDTLS_ERR_SSL_WANT_READ;}
static int tls_setup(int wrong_ca,const char *hostname){
    static const unsigned char personalization[]="SANAD-TLS-GUEST-72H";
    int rc;
    if(tls_initialized){
        mbedtls_ssl_free(&ssl);
        mbedtls_ssl_config_free(&config);
        mbedtls_x509_crt_free(&ca);
        mbedtls_ctr_drbg_free(&drbg);
        mbedtls_entropy_free(&entropy);
        tls_initialized=0;
    }
    if(sanad_rtc_validate()!=0)return -0x7211;
    mbedtls_entropy_init(&entropy);
    mbedtls_ctr_drbg_init(&drbg);
    mbedtls_ssl_config_init(&config);
    mbedtls_x509_crt_init(&ca);
    mbedtls_x509_crt_init(&bad_ca);
    mbedtls_ssl_init(&ssl);
    tls_initialized=1;
    rc=mbedtls_ctr_drbg_seed(&drbg,mbedtls_entropy_func,&entropy,personalization,sizeof(personalization)-1);
    if(rc!=0)return rc;
    rc=mbedtls_ssl_config_defaults(&config,MBEDTLS_SSL_IS_CLIENT,MBEDTLS_SSL_TRANSPORT_STREAM,MBEDTLS_SSL_PRESET_DEFAULT);
    if(rc!=0)return rc;
    mbedtls_ssl_conf_rng(&config,mbedtls_ctr_drbg_random,&drbg);
    mbedtls_ssl_conf_authmode(&config,MBEDTLS_SSL_VERIFY_REQUIRED);
    mbedtls_ssl_conf_min_tls_version(&config,MBEDTLS_SSL_VERSION_TLS1_2);
    if(wrong_ca)rc=mbedtls_x509_crt_parse(&ca,SANAD_WRONG_CA_PEM,sizeof(SANAD_WRONG_CA_PEM));
    else rc=mbedtls_x509_crt_parse(&ca,SANAD_TEST_CA_PEM,sizeof(SANAD_TEST_CA_PEM));
    if(rc<0)return rc;
    mbedtls_ssl_conf_ca_chain(&config,&ca,0);
    rc=mbedtls_ssl_setup(&ssl,&config);
    if(rc!=0)return rc;
    rc=mbedtls_ssl_set_hostname(&ssl,hostname);
    if(rc!=0)return rc;
    mbedtls_ssl_set_bio(&ssl,0,no_send,no_recv,0);
    return 0;
}
int sanad_tls_init_probe(void){return tls_setup(0,"sanad.local");}
static int tls_net_send(void *ctx,const unsigned char *buf,size_t len){
    (void)ctx;
    return sanad_net_tcp_send(buf,(uint32_t)len)==0?(int)len:MBEDTLS_ERR_SSL_INTERNAL_ERROR;
}
static int tls_net_recv(void *ctx,unsigned char *buf,size_t len){
    uint32_t received=0;int rc;
    (void)ctx;
    rc=sanad_net_tcp_recv(buf,(uint32_t)len,&received);
    if(rc==-3)return MBEDTLS_ERR_SSL_WANT_READ;
    if(rc<0)return MBEDTLS_ERR_SSL_INTERNAL_ERROR;
    return (int)received;
}
static int contains_marker(const unsigned char *data,size_t length,const char *marker){
    size_t m=0;while(marker[m])m++;
    if(length<m)return 0;
    for(size_t i=0;i+m<=length;i++){size_t j=0;while(j<m&&data[i+j]==(unsigned char)marker[j])j++;if(j==m)return 1;}
    return 0;
}
static int tls_do_handshake(void){
    int rc=MBEDTLS_ERR_SSL_WANT_READ;
    for(unsigned int attempt=0;attempt<32;attempt++){
        rc=mbedtls_ssl_handshake(&ssl);
        if(rc==0)break;
        if(rc!=MBEDTLS_ERR_SSL_WANT_READ&&rc!=MBEDTLS_ERR_SSL_WANT_WRITE)break;
    }
    return rc;
}
static int prepare_tls_session(int wrong_ca,const char *hostname){
    int rc;
    mbedtls_ssl_free(&ssl); mbedtls_ssl_init(&ssl);
    mbedtls_ssl_config_free(&config); mbedtls_ssl_config_init(&config);
    rc=mbedtls_ssl_config_defaults(&config,MBEDTLS_SSL_IS_CLIENT,MBEDTLS_SSL_TRANSPORT_STREAM,MBEDTLS_SSL_PRESET_DEFAULT);
    if(rc!=0)return -0x7310;
    mbedtls_ssl_conf_rng(&config,mbedtls_ctr_drbg_random,&drbg);
    mbedtls_ssl_conf_authmode(&config,MBEDTLS_SSL_VERIFY_REQUIRED);
    mbedtls_ssl_conf_min_tls_version(&config,MBEDTLS_SSL_VERSION_TLS1_2);
    mbedtls_ssl_conf_ca_chain(&config,wrong_ca?&bad_ca:&ca,0);
    rc=mbedtls_ssl_setup(&ssl,&config);
    if(rc!=0)return -0x7311;
    rc=mbedtls_ssl_set_hostname(&ssl,hostname);
    if(rc!=0)return -0x7312;
    return 0;
}
static int expect_certificate_rejection(int wrong_ca,const char *hostname,uint16_t local_port,uint16_t peer_port,uint32_t expected_flag){
    uint32_t initial_seq=0;
    int rc=prepare_tls_session(wrong_ca,hostname);
    if(rc!=0)return rc;
    rc=mbedtls_ctr_drbg_random(&drbg,(unsigned char*)&initial_seq,sizeof(initial_seq));
    if(rc!=0)return -0x7303;
    rc=sanad_net_tcp_open(0x0A000202u,local_port,peer_port,initial_seq);
    if(rc!=0)return -0x7304;
    mbedtls_ssl_set_bio(&ssl,0,tls_net_send,tls_net_recv,0);
    for(unsigned int attempt=0;attempt<32;attempt++){
        rc=mbedtls_ssl_handshake(&ssl);
        if(rc==0)return -0x7305;
        if(rc!=MBEDTLS_ERR_SSL_WANT_READ&&rc!=MBEDTLS_ERR_SSL_WANT_WRITE)break;
    }
    if((mbedtls_ssl_get_verify_result(&ssl)&expected_flag)==0)return -0x7306;
    return 0;
}
int sanad_tls_handshake_probe(void){
    int rc=sanad_tls_init_probe();
    if(rc!=0)return rc;
    uint32_t initial_seq=0;
    rc=mbedtls_ctr_drbg_random(&drbg,(unsigned char*)&initial_seq,sizeof(initial_seq));
    if(rc!=0)return rc;
    rc=sanad_net_tcp_open(0x0A000202u,49152u,18443u,initial_seq);
    if(rc!=0)return -0x7202;
    mbedtls_ssl_set_bio(&ssl,0,tls_net_send,tls_net_recv,0);
    rc=MBEDTLS_ERR_SSL_WANT_READ;
    for(unsigned int attempt=0;attempt<32;attempt++){
        rc=mbedtls_ssl_handshake(&ssl);
        if(rc==0)break;
        if(rc!=MBEDTLS_ERR_SSL_WANT_READ&&rc!=MBEDTLS_ERR_SSL_WANT_WRITE)return rc;
    }
    if(rc!=0)return rc;
    if(mbedtls_ssl_get_verify_result(&ssl)!=0)return -0x7203;
    static const unsigned char request[]="GET /tls-probe HTTP/1.0\r\nHost: sanad.local\r\nConnection: close\r\n\r\n";
    size_t sent=0;
    while(sent<sizeof(request)-1){
        rc=mbedtls_ssl_write(&ssl,request+sent,sizeof(request)-1-sent);
        if(rc>0){sent+=(size_t)rc;continue;}
        if(rc==MBEDTLS_ERR_SSL_WANT_READ||rc==MBEDTLS_ERR_SSL_WANT_WRITE)continue;
        return rc;
    }
    unsigned char response[2048];size_t used=0;int verified=0;
    for(unsigned int attempt=0;attempt<32&&used<sizeof(response);attempt++){
        rc=mbedtls_ssl_read(&ssl,response+used,sizeof(response)-used);
        if(rc>0){used+=(size_t)rc;if(contains_marker(response,used,"SANAD-HTTPS-VERIFIED")){verified=1;break;}continue;}
        if(rc==MBEDTLS_ERR_SSL_WANT_READ||rc==MBEDTLS_ERR_SSL_WANT_WRITE)continue;
        if(rc==MBEDTLS_ERR_SSL_PEER_CLOSE_NOTIFY)break;
        if(rc==0)break;
        return rc;
    }
    if(!verified)return -0x7204;
    return 0;
}
int sanad_tls_negative_probe(int mode){
    if(mode==1)return expect_certificate_rejection(1,"sanad.local",49153u,18444u,MBEDTLS_X509_BADCERT_NOT_TRUSTED);
    if(mode==2)return expect_certificate_rejection(0,"wrong.sanad.local",49154u,18445u,MBEDTLS_X509_BADCERT_CN_MISMATCH);
    if(mode==3)return expect_certificate_rejection(0,"sanad.local",49155u,18446u,MBEDTLS_X509_BADCERT_EXPIRED);
    return -0x73FF;
}
