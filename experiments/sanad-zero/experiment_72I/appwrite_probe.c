#include <stddef.h>
#include <stdint.h>
#include <mbedtls/ssl.h>
#include <mbedtls/entropy.h>
#include <mbedtls/ctr_drbg.h>
#include <mbedtls/x509_crt.h>
#include "appwrite_root.h"
#include "appwrite_ip.h"
#include "../experiment_72C/tcp_transport.h"
#include "../experiment_72E/rtc_time.h"
static mbedtls_entropy_context entropy;
static mbedtls_ctr_drbg_context drbg;
static mbedtls_ssl_config config;
static mbedtls_x509_crt roots;
static mbedtls_ssl_context ssl;
volatile int sanad_appwrite_http_status;
char sanad_appwrite_status_line[96];
static int net_send(void *ctx,const unsigned char *buf,size_t len){
    (void)ctx;
    return sanad_net_tcp_send(buf,(uint32_t)len)==0?(int)len:MBEDTLS_ERR_SSL_INTERNAL_ERROR;
}
static int net_recv(void *ctx,unsigned char *buf,size_t len){
    uint32_t received=0;int rc;
    (void)ctx;
    rc=sanad_net_tcp_recv(buf,(uint32_t)len,&received);
    if(rc==-3)return MBEDTLS_ERR_SSL_WANT_READ;
    if(rc<0)return MBEDTLS_ERR_SSL_INTERNAL_ERROR;
    return (int)received;
}
static int tls_handshake(void){
    int rc=MBEDTLS_ERR_SSL_WANT_READ;
    for(unsigned int attempt=0;attempt<64;attempt++){
        rc=mbedtls_ssl_handshake(&ssl);
        if(rc==0)break;
        if(rc!=MBEDTLS_ERR_SSL_WANT_READ&&rc!=MBEDTLS_ERR_SSL_WANT_WRITE)break;
    }
    return rc;
}
int sanad_appwrite_https_probe(void){
    static const unsigned char personalization[]="SANAD-APPWRITE-PUBLIC-HTTPS-72I";
    int rc;
    sanad_appwrite_http_status=0;
    sanad_appwrite_status_line[0]=0;
    if(sanad_rtc_validate()!=0)return -0x7411;
    mbedtls_entropy_init(&entropy);
    mbedtls_ctr_drbg_init(&drbg);
    mbedtls_ssl_config_init(&config);
    mbedtls_x509_crt_init(&roots);
    mbedtls_ssl_init(&ssl);
    rc=mbedtls_ctr_drbg_seed(&drbg,mbedtls_entropy_func,&entropy,personalization,sizeof(personalization)-1);
    if(rc!=0)return rc;
    rc=mbedtls_x509_crt_parse(&roots,SANAD_APPWRITE_ROOT_PEM,sizeof(SANAD_APPWRITE_ROOT_PEM));
    if(rc<0)return rc;
    rc=mbedtls_ssl_config_defaults(&config,MBEDTLS_SSL_IS_CLIENT,MBEDTLS_SSL_TRANSPORT_STREAM,MBEDTLS_SSL_PRESET_DEFAULT);
    if(rc!=0)return rc;
    mbedtls_ssl_conf_rng(&config,mbedtls_ctr_drbg_random,&drbg);
    mbedtls_ssl_conf_authmode(&config,MBEDTLS_SSL_VERIFY_REQUIRED);
    mbedtls_ssl_conf_min_tls_version(&config,MBEDTLS_SSL_VERSION_TLS1_2);
    mbedtls_ssl_conf_ca_chain(&config,&roots,0);
    rc=mbedtls_ssl_setup(&ssl,&config);
    if(rc!=0)return rc;
    rc=mbedtls_ssl_set_hostname(&ssl,"fra.cloud.appwrite.io");
    if(rc!=0)return rc;
    uint32_t initial_seq=0;
    rc=mbedtls_ctr_drbg_random(&drbg,(unsigned char*)&initial_seq,sizeof(initial_seq));
    if(rc!=0)return rc;
    rc=sanad_net_tcp_open(APPWRITE_SERVER_IP,49156u,443u,initial_seq);
    if(rc!=0)return -0x7412;
    mbedtls_ssl_set_bio(&ssl,0,net_send,net_recv,0);
    rc=tls_handshake();
    if(rc!=0)return rc;
    if(mbedtls_ssl_get_verify_result(&ssl)!=0)return -0x7413;
    static const unsigned char request[]=
        "GET /v1/account HTTP/1.1\r\n"
        "Host: fra.cloud.appwrite.io\r\n"
        "X-Appwrite-Project: 6b263b09001dc986c50a\r\n"
        "Accept: application/json\r\n"
        "Connection: close\r\n\r\n";
    size_t sent=0;
    while(sent<sizeof(request)-1){
        rc=mbedtls_ssl_write(&ssl,request+sent,sizeof(request)-1-sent);
        if(rc>0){sent+=(size_t)rc;continue;}
        if(rc==MBEDTLS_ERR_SSL_WANT_READ||rc==MBEDTLS_ERR_SSL_WANT_WRITE)continue;
        return rc;
    }
    unsigned char response[4096];size_t used=0;
    for(unsigned int attempt=0;attempt<48&&used<sizeof(response);attempt++){
        rc=mbedtls_ssl_read(&ssl,response+used,sizeof(response)-used);
        if(rc>0){
            used+=(size_t)rc;
            if(!sanad_appwrite_status_line[0]){
                size_t line_len=0;
                while(line_len<sizeof(sanad_appwrite_status_line)-1&&line_len<used&&response[line_len]!='\\r'&&response[line_len]!='\\n'){
                    sanad_appwrite_status_line[line_len]=(char)response[line_len];line_len++;
                }
                sanad_appwrite_status_line[line_len]=0;
            }
            if(used>=12&&response[0]=='H'&&response[1]=='T'&&response[2]=='T'&&response[3]=='P'&&response[4]=='/'&&response[8]==' '){
                sanad_appwrite_http_status=(response[9]-'0')*100+(response[10]-'0')*10+(response[11]-'0');
                if(sanad_appwrite_http_status>=100&&sanad_appwrite_http_status<=599)return 0;
            }
            continue;
        }
        if(rc==MBEDTLS_ERR_SSL_WANT_READ||rc==MBEDTLS_ERR_SSL_WANT_WRITE)continue;
        if(rc==MBEDTLS_ERR_SSL_PEER_CLOSE_NOTIFY||rc==0)break;
        return rc;
    }
    return -0x7414;
}
