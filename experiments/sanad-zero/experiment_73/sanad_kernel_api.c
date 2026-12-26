#include "sanad_kernel_api.h"
#include <string.h>

static int eq(const char *a,const char *b){while(*a&&*b&&*a==*b){a++;b++;}return *a==0&&*b==0;}
static uint32_t parse_id(const char *p){
 uint32_t n=0;if(!*p)return 0;
 while(*p){if(*p<'0'||*p>'9')return 0;uint32_t d=(uint32_t)(*p-'0');if(n>(UINT32_MAX-d)/10u)return 0;n=n*10u+d;p++;}
 return n;
}
static uint32_t route_type(const char *p,int *public_read){
 *public_read=0;
 if(eq(p,"accounts"))return SANAD_DOMAIN_ACCOUNT;
 if(eq(p,"profiles")){*public_read=1;return SANAD_DOMAIN_PROFILE;}
 if(eq(p,"posts")){*public_read=1;return SANAD_DOMAIN_POST;}
 if(eq(p,"comments")){*public_read=1;return SANAD_DOMAIN_COMMENT;}
 if(eq(p,"answers")){*public_read=1;return SANAD_DOMAIN_ANSWER;}
 if(eq(p,"reactions"))return SANAD_DOMAIN_REACTION;
 if(eq(p,"messages"))return SANAD_DOMAIN_MESSAGE;
 if(eq(p,"notifications"))return SANAD_DOMAIN_NOTIFICATION;
 if(eq(p,"media"))return SANAD_DOMAIN_MEDIA;
 return 0;
}
int sanad_kernel_api_open(sanad_kernel_api *a,sanad_domain_store *d,void *scratch,uint32_t cap){
 if(!a||!d||!d->objects||!scratch||cap<64u)return -1;
 a->domain=d;a->scratch=scratch;a->scratch_capacity=cap;return 0;
}
static int reply_id(void *out,uint32_t cap,uint32_t *n,uint64_t id){
 char b[32];uint32_t k=0;do{b[k++]=(char)('0'+id%10u);id/=10u;}while(id&&k<sizeof(b));
 const char pre[]="{\"id\":";const char post[]="}";
 if(cap<sizeof(pre)-1u+k+sizeof(post)-1u)return -1;
 uint8_t *p=out;uint32_t z=0;for(uint32_t i=0;i<sizeof(pre)-1u;i++)p[z++]=(uint8_t)pre[i];
 while(k) { p[z++]=(uint8_t)b[--k]; }
 p[z++]=(uint8_t)'}';
 *n=z;
 return 0;
}
int sanad_kernel_api_dispatch(sanad_kernel_api *a,uint64_t principal,const char *method,
 const char *path,const void *body,uint32_t bodylen,void *response,uint32_t cap,uint32_t *outlen){
 if(!a||!a->domain||!principal||!method||!path||!response||!outlen)return -1;
 const char *p=path;if(strncmp(p,"/v1/",4)!=0)return -2;p+=4;
 char collection[24];uint32_t i=0;while(*p&&*p!='/'&&i<sizeof(collection)-1u)collection[i++]=*p++;
 collection[i]=0;int pub=0;uint32_t type=route_type(collection,&pub);if(!type)return -2;
 uint32_t id=0;if(*p=='/'){p++;id=parse_id(p);if(!id)return -2;}else if(*p)return -2;
 if(eq(method,"POST")&&!id){
  uint64_t created=0;int rc=sanad_domain_create(a->domain,type,principal, pub?SANAD_DOMAIN_F_PUBLIC:0,
    body,bodylen,a->scratch,a->scratch_capacity,&created);
  if(rc)return -3;
  return reply_id(response,cap,outlen,created);
 }
 if(eq(method,"GET")&&id){
  sanad_domain_record r;uint32_t n=0;
  int rc=sanad_domain_read(a->domain,id,principal,pub,response,cap,&n,a->scratch,a->scratch_capacity,&r);
  if(rc)return -4;
  *outlen=n;
  return 0;
 }
 if(eq(method,"GET")&&!id){
  sanad_domain_record records[32];uint32_t count=0,used=0;
  int rc=sanad_domain_list(a->domain,type,principal,pub,0,records,32,&count,a->scratch,a->scratch_capacity);
  if(rc)return -4;
  uint8_t *dst=(uint8_t *)response;
  if(cap<2u)return -5;
  dst[used++]='[';
  for(uint32_t j=0;j<count;j++){
   uint32_t n=0;
   if(j){if(used>=cap)return -5;dst[used++]=',';}
   if(used>=cap)return -5;
   sanad_domain_record current;
   rc=sanad_domain_read(a->domain,records[j].id,principal,pub,dst+used,cap-used,&n,a->scratch,a->scratch_capacity,&current);
   if(rc)return -4;
   if(n&&dst[used+n-1u]==0)n--;
   used+=n;
  }
  if(used>=cap)return -5;
  dst[used++]=']';
  *outlen=used;
  return 0;
 }
 if(eq(method,"PUT")&&id){
  int rc=sanad_domain_update(a->domain,id,principal,pub?SANAD_DOMAIN_F_PUBLIC:0,
    body,bodylen,a->scratch,a->scratch_capacity);
  if(rc)return -4;
  return reply_id(response,cap,outlen,id);
 }
 if(eq(method,"DELETE")&&id){
  int rc=sanad_domain_delete(a->domain,id,principal,a->scratch,a->scratch_capacity);
  if(rc)return -4;
  *outlen=0;
  return 0;
 }
 return -2;
}
