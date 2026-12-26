#include "sanad_kernel_api.h"
#include "sanad_block_device.h"
#include "sanad_block_fabric.h"
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
typedef struct { uint8_t bytes[512u*512u]; } disk;
static int rd(void*c,uint64_t l,uint32_t n,void*out){disk*d=c;if(l>512u||n>512u-l)return -1;memcpy(out,d->bytes+l*512u,(size_t)n*512u);return 0;}
static int wr(void*c,uint64_t l,uint32_t n,const void*in){disk*d=c;if(l>512u||n>512u-l)return -1;memcpy(d->bytes+l*512u,in,(size_t)n*512u);return 0;}
static int fl(void*c){(void)c;return 0;}
int main(void){
 disk raw={0};sanad_block_device dev;sanad_block_fabric fabric;sanad_block_fabric_node node;
 sanad_object_store objects;sanad_domain_store domain;sanad_kernel_api api;uint8_t scratch[8192],response[2048];uint32_t n=0;
 assert(!sanad_block_device_init(&dev,&raw,512,512,1,SANAD_BLOCK_F_READ|SANAD_BLOCK_F_WRITE|SANAD_BLOCK_F_FLUSH,rd,wr,fl));
 assert(!sanad_block_fabric_init(&fabric));assert(!sanad_block_fabric_add(&fabric,&node,&dev));
 assert(!sanad_object_store_format(&objects,&fabric));assert(!sanad_domain_store_open(&domain,&objects));
 assert(!sanad_kernel_api_open(&api,&domain,scratch,sizeof(scratch)));
 const char post[]="{\"text\":\"feed item\"}";const char comment[]="{\"text\":\"comment\"}";
 const char *collections[]={"accounts","profiles","posts","comments","answers","reactions","messages","notifications","media","conversations","listings"};
 uint64_t ids[11];
 for(uint32_t i=0;i<11;i++){
  char path[40];uint32_t z=0;const char pre[]="/v1/";for(uint32_t j=0;j<4;j++)path[z++]=pre[j];
  for(const char*q=collections[i];*q;q++) { path[z++]=*q; }
  path[z]=0;
  assert(!sanad_kernel_api_dispatch(&api,100+i,"POST",path,post,sizeof(post)-1u,response,sizeof(response),&n));
  response[n]=0;assert(strncmp((char*)response,"{\"id\":",6)==0);
  ids[i]=0;for(uint32_t j=6;j<n&&response[j]>='0'&&response[j]<='9';j++)ids[i]=ids[i]*10u+(uint64_t)(response[j]-'0');
  assert(ids[i]>0);
 }
 assert(sanad_kernel_api_dispatch(&api,999,"GET","/v1/messages/7",0,0,response,sizeof(response),&n)==-7);
 assert(!sanad_kernel_api_dispatch(&api,102,"GET","/v1/posts/3",0,0,response,sizeof(response),&n));
  response[n]=0;fprintf(stderr,"conversation create response: %s (n=%u)\\n",response,n);uint64_t conversation_id=0;
  for(uint32_t j=6;j<n&&response[j]>='0'&&response[j]<='9';j++)conversation_id=conversation_id*10u+(uint64_t)(response[j]-'0');
  assert(conversation_id>0);
  char conversation_path[64]="/v1/conversations/";
  uint32_t path_len=18u;char reversed[24];uint32_t digit_count=0;uint64_t value=conversation_id;
  do{reversed[digit_count++]=(char)('0'+value%10u);value/=10u;}while(value&&digit_count<sizeof(reversed));
  while(digit_count)conversation_path[path_len++]=reversed[--digit_count];
  conversation_path[path_len]=0;
  assert(!sanad_kernel_api_dispatch(&api,202,"GET",conversation_path,0,0,response,sizeof(response),&n));
  assert(sanad_kernel_api_dispatch(&api,999,"GET",conversation_path,0,0,response,sizeof(response),&n)==-7);
 assert(!sanad_kernel_api_dispatch(&api,999,"GET","/v1/posts?after=2",0,0,response,sizeof(response),&n));
 response[n]=0;assert(strcmp((char*)response,"{\"items\":[{\"$id\":3,\"text\":\"feed item\"}],\"nextCursor\":0}")==0);
 assert(!sanad_kernel_api_dispatch(&api,999,"GET","/v1/posts?after=3",0,0,response,sizeof(response),&n));
 response[n]=0;assert(strcmp((char*)response,"{\"items\":[],\"nextCursor\":0}")==0);
 assert(sanad_kernel_api_dispatch(&api,999,"PUT","/v1/posts/3",comment,sizeof(comment)-1u,response,sizeof(response),&n)==-4);
 assert(!sanad_kernel_api_dispatch(&api,102,"PUT","/v1/posts/3",comment,sizeof(comment),response,sizeof(response),&n));
 assert(!sanad_kernel_api_dispatch(&api,102,"DELETE","/v1/posts/3",0,0,response,sizeof(response),&n));
 assert(sanad_kernel_api_dispatch(&api,102,"GET","/v1/posts/3",0,0,response,sizeof(response),&n)==-4);
 assert(!sanad_object_store_mount(&objects,&fabric));assert(!sanad_domain_store_open(&domain,&objects));assert(!sanad_kernel_api_open(&api,&domain,scratch,sizeof(scratch)));
 const char conversation[]="{\"conversationId\":\"direct-test\",\"recipientId\":202}";
 assert(!sanad_kernel_api_dispatch(&api,111,"POST","/v1/conversations",conversation,sizeof(conversation)-1u,response,sizeof(response),&n));
 response[n]=0;assert(strcmp((char*)response,"{\"id\":11}")==0);
 assert(!sanad_kernel_api_dispatch(&api,202,"GET","/v1/conversations/11",0,0,response,sizeof(response),&n));
 assert(sanad_kernel_api_dispatch(&api,999,"GET","/v1/conversations/11",0,0,response,sizeof(response),&n)==-7);
 assert(!sanad_kernel_api_dispatch(&api,108,"GET","/v1/media/9",0,0,response,sizeof(response),&n));
 response[n]=0;assert(strcmp((char*)response,"{\"$id\":9,\"text\":\"feed item\"}")==0);
 puts("SANAD kernel API routes, ten domain types, ownership, update/delete and reboot persistence: PASS");
 return 0;
}
