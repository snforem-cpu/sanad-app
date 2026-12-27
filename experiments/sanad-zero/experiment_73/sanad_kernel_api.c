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
 if(eq(p,"reactions")){*public_read=1;return SANAD_DOMAIN_REACTION;}
 if(eq(p,"messages")){*public_read=1;return SANAD_DOMAIN_MESSAGE;}
 if(eq(p,"notifications")){*public_read=1;return SANAD_DOMAIN_NOTIFICATION;}
 if(eq(p,"media"))return SANAD_DOMAIN_MEDIA;
 if(eq(p,"conversations")){*public_read=1;return SANAD_DOMAIN_CONVERSATION;}
 if(eq(p,"listings")){*public_read=1;return SANAD_DOMAIN_LISTING;}
 if(eq(p,"feed_events")){*public_read=1;return SANAD_DOMAIN_FEED_EVENT;}
 if(eq(p,"blocks")){*public_read=1;return SANAD_DOMAIN_BLOCK;}
 if(eq(p,"collaborations")){*public_read=1;return SANAD_DOMAIN_COLLABORATION;}
 if(eq(p,"reviews")){*public_read=1;return SANAD_DOMAIN_REVIEW;}
 if(eq(p,"presence")){*public_read=1;return SANAD_DOMAIN_PRESENCE;}
 if(eq(p,"support_tickets"))return SANAD_DOMAIN_SUPPORT_TICKET;
 if(eq(p,"support_messages")){*public_read=1;return SANAD_DOMAIN_SUPPORT_MESSAGE;}
 if(eq(p,"reports"))return SANAD_DOMAIN_REPORT;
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

static int json_u64_field(const uint8_t *json,uint32_t length,const char *key,uint64_t *value){
 char needle[40];uint32_t k=0;needle[k++]='"';for(uint32_t j=0;key[j]&&j<30u;j++)needle[k++]=key[j];needle[k++]='"';needle[k]=0;
 for(uint32_t i=0;i+k<=length;i++){
  if(memcmp(json+i,needle,k)!=0)continue;
  uint32_t p=i+k;while(p<length&&(json[p]==' '||json[p]=='\t'))p++;
  if(p>=length||json[p++]!=':')return 0;
  while(p<length&&(json[p]==' '||json[p]=='\t'))p++;
  if(p>=length||json[p]<'0'||json[p]>'9')return 0;
  uint64_t n=0;
  while(p<length&&json[p]>='0'&&json[p]<='9'){
   uint32_t d=(uint32_t)(json[p++]-'0');if(n>(UINT64_MAX-d)/10u)return 0;n=n*10u+d;
  }
  *value=n;return 1;
 }
 return 0;
}
static int participant_visible(const sanad_domain_record *r,const uint8_t *payload,uint32_t length,uint64_t principal){
 if(r->owner_id==principal)return 1;
 uint64_t recipient=0;int found=json_u64_field(payload,length,"recipientId",&recipient);if(!found)found=json_u64_field(payload,length,"recipient_id",&recipient);return found&&recipient==principal;
}
static uint32_t append_text(uint8_t *dst,uint32_t used,uint32_t cap,const char *value){
 while(*value){if(used>=cap)return 0;dst[used++]=(uint8_t)*value++;}
 return used;
}
static uint32_t append_u64_json(uint8_t *dst,uint32_t cap,uint32_t used,uint64_t value){
 char digits[24];uint32_t n=0;do{digits[n++]=(char)('0'+value%10u);value/=10u;}while(value&&n<sizeof(digits));
 if(used+n>cap)return 0;
 while(n)dst[used++]=(uint8_t)digits[--n];
 return used;
}
static int append_domain_record(uint8_t *dst,uint32_t cap,uint32_t *used,uint64_t id,const uint8_t *payload,uint32_t length){
 if(length<2u||payload[0]!='{'||payload[length-1u]!='}')return -1;
 char digits[24];uint32_t n=0;do{digits[n++]=(char)('0'+id%10u);id/=10u;}while(id&&n<sizeof(digits));
 const char pre[]="{\"$id\":\"";
 if(*used+sizeof(pre)-1u+n+2u+length-1u>cap)return -1;
 for(uint32_t i=0;i<sizeof(pre)-1u;i++)dst[(*used)++]=(uint8_t)pre[i];
 while(n)dst[(*used)++]=(uint8_t)digits[--n];
 dst[(*used)++]='"';
 dst[(*used)++]=',';
 for(uint32_t i=1;i<length;i++)dst[(*used)++]=payload[i];
 return 0;
}
int sanad_kernel_api_dispatch(sanad_kernel_api *a,uint64_t principal,const char *method,
 const char *path,const void *body,uint32_t bodylen,void *response,uint32_t cap,uint32_t *outlen){
 if(!a||!a->domain||!principal||!method||!path||!response||!outlen)return -1;
 const char *p=path;if(strncmp(p,"/v1/",4)!=0)return -2;p+=4;
 char collection[24];uint32_t i=0;while(*p&&*p!='/'&&*p!='?'&&i<sizeof(collection)-1u)collection[i++]=*p++;
 collection[i]=0;int pub=0;uint32_t type=route_type(collection,&pub);if(!type)return -2;
 uint32_t id=0;uint64_t after=0;
  if(*p=='/'){p++;id=parse_id(p);if(!id)return -2;}
  else if(*p=='?'){
   if(strncmp(p,"?after=",7u)!=0)return -2;
   p+=7u;if(!*p)return -2;
   while(*p>='0'&&*p<='9'){uint32_t d=(uint32_t)(*p++-'0');if(after>(UINT64_MAX-d)/10u)return -2;after=after*10u+d;}
   if(*p)return -2;
  }else if(*p)return -2;
 if(eq(method,"POST")&&!id){
  uint64_t created=0;int rc=sanad_domain_create(a->domain,type,principal, pub?SANAD_DOMAIN_F_PUBLIC:0,
    body,bodylen,a->scratch,a->scratch_capacity,&created);
  if(rc)return -3;
  return reply_id(response,cap,outlen,created);
 }
 if(eq(method,"GET")&&id){
  sanad_domain_record r;uint32_t n=0;
  int rc=sanad_domain_read(a->domain,id,principal,1,response,cap,&n,a->scratch,a->scratch_capacity,&r);
  if(rc)return -4;
  if((type==SANAD_DOMAIN_MESSAGE||type==SANAD_DOMAIN_CONVERSATION||type==SANAD_DOMAIN_BLOCK||type==SANAD_DOMAIN_COLLABORATION||type==SANAD_DOMAIN_NOTIFICATION||type==SANAD_DOMAIN_FEED_EVENT||type==SANAD_DOMAIN_SUPPORT_MESSAGE)&&!participant_visible(&r,(const uint8_t *)response,n,principal))return -7;
  uint8_t payload[1000];if(n>sizeof(payload))return -5;memcpy(payload,response,n);
  uint32_t used=0;if(append_domain_record((uint8_t *)response,cap,&used,id,payload,n))return -5;
  *outlen=used;return 0;
 }
 if(eq(method,"GET")&&!id){
  sanad_domain_record records[32];uint32_t count=0,used=0;
  int rc=sanad_domain_list(a->domain,type,principal,1,after,records,32,&count,a->scratch,a->scratch_capacity);
  if(rc)return -4;
  uint8_t *dst=(uint8_t *)response;
   if(cap<24u)return -5;
   used=append_text(dst,used,cap,"{\"items\":[");
   uint32_t emitted=0;uint64_t next_cursor=0;uint8_t item[1000];
   for(uint32_t j=0;j<count;j++){
    uint32_t n=0;sanad_domain_record current;
    rc=sanad_domain_read(a->domain,records[j].id,principal,1,item,sizeof(item),&n,a->scratch,a->scratch_capacity,&current);
    if(rc)return -4;
    if((type==SANAD_DOMAIN_MESSAGE||type==SANAD_DOMAIN_CONVERSATION||type==SANAD_DOMAIN_BLOCK||type==SANAD_DOMAIN_COLLABORATION||type==SANAD_DOMAIN_NOTIFICATION||type==SANAD_DOMAIN_FEED_EVENT||type==SANAD_DOMAIN_SUPPORT_MESSAGE)&&!participant_visible(&current,item,n,principal)){
     next_cursor=records[j].id;continue;
    }
    uint32_t before=used;
    if(emitted&&used<cap)dst[used++]=',';
    if(append_domain_record(dst,cap,&used,records[j].id,item,n)){
     used=before;if(!emitted)return -5;break;
    }
    emitted++;next_cursor=records[j].id;
   }
   if(count<32u&&next_cursor==(count?records[count-1u].id:0u))next_cursor=0;
   used=append_text(dst,used,cap,"],\"nextCursor\":");
   used=append_u64_json(dst,cap,used,next_cursor);if(!used)return -5;
   used=append_text(dst,used,cap,"}");if(!used)return -5;
*outlen=used;return 0;
 }
 if(eq(method,"PUT")&&id){
  uint64_t record_owner=principal;
  if(type==SANAD_DOMAIN_COLLABORATION||type==SANAD_DOMAIN_NOTIFICATION){
   sanad_domain_record current;uint32_t current_length=0;
   if(sanad_domain_read(a->domain,id,principal,1,response,cap,&current_length,a->scratch,a->scratch_capacity,&current)!=0)return -4;
   if(!participant_visible(&current,(const uint8_t *)response,current_length,principal))return -7;
   record_owner=current.owner_id;
  }
  int rc=sanad_domain_update(a->domain,id,record_owner,pub?SANAD_DOMAIN_F_PUBLIC:0,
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
