#include "sanad_kernel_api.h"
#include "sanad_block_device.h"
#include "sanad_block_fabric.h"
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

typedef struct { uint8_t bytes[512u*512u]; } disk;
static int rd(void *ctx,uint64_t lba,uint32_t count,void *out){
 disk *d=ctx;if(lba>512u||count>512u-lba)return -1;
 memcpy(out,d->bytes+lba*512u,(size_t)count*512u);return 0;
}
static int wr(void *ctx,uint64_t lba,uint32_t count,const void *in){
 disk *d=ctx;if(lba>512u||count>512u-lba)return -1;
 memcpy(d->bytes+lba*512u,in,(size_t)count*512u);return 0;
}
static int fl(void *ctx){(void)ctx;return 0;}

static uint64_t response_id(const uint8_t *response,uint32_t length){
 uint32_t p=0;while(p<length&&response[p]!=':')p++;if(p==length)return 0;p++;
 while(p<length&&response[p]==' ')p++;
 uint64_t value=0;uint32_t digits=0;
 while(p<length&&response[p]>='0'&&response[p]<='9'){value=value*10u+(uint64_t)(response[p]-'0');p++;digits++;}
 return digits?value:0;
}

static void make_conversation_path(char out[64],uint64_t id){
 static const char prefix[]="/v1/conversations/";
 char reversed[24];uint32_t n=0;uint64_t value=id;
 memcpy(out,prefix,sizeof(prefix)-1u);uint32_t used=(uint32_t)(sizeof(prefix)-1u);
 do{reversed[n++]=(char)('0'+value%10u);value/=10u;}while(value&&n<sizeof(reversed));
 while(n)out[used++]=reversed[--n];
 out[used]=0;
}

int main(void){
 disk raw={0};sanad_block_device dev;sanad_block_fabric fabric;sanad_block_fabric_node node;
 sanad_object_store objects;sanad_domain_store domain;sanad_kernel_api api;
 uint8_t scratch[8192],response[2048];uint32_t n=0;
 assert(!sanad_block_device_init(&dev,&raw,512,512,1,SANAD_BLOCK_F_READ|SANAD_BLOCK_F_WRITE|SANAD_BLOCK_F_FLUSH,rd,wr,fl));
 assert(!sanad_block_fabric_init(&fabric));assert(!sanad_block_fabric_add(&fabric,&node,&dev));
 assert(!sanad_object_store_format(&objects,&fabric));assert(!sanad_domain_store_open(&domain,&objects));
 assert(!sanad_kernel_api_open(&api,&domain,scratch,sizeof(scratch)));

 const char post[]="{\"text\":\"feed item\"}";
 const char comment[]="{\"text\":\"comment\"}";
 const char *collections[]={"accounts","profiles","posts","comments","answers","reactions","messages","notifications","media","conversations","listings","feed_events","blocks","collaborations","reviews","presence","support_tickets","support_messages","reports"};
 for(uint32_t i=0;i<19u;i++){
  char path[40];uint32_t z=0;const char pre[]="/v1/";
  for(uint32_t j=0;j<4u;j++)path[z++]=pre[j];
  for(const char *q=collections[i];*q;q++)path[z++]=*q;
  path[z]=0;
  assert(!sanad_kernel_api_dispatch(&api,100u+i,"POST",path,post,sizeof(post)-1u,response,sizeof(response),&n));
  uint64_t created_id=response_id(response,n);assert(created_id>0);
 }
 assert(sanad_kernel_api_dispatch(&api,999,"GET","/v1/messages/7",0,0,response,sizeof(response),&n)==-7);
 const char profile[]="{\"userId\":\"sudan_user\",\"ownerId\":\"sudan_user\",\"username\":\"sudan_user\",\"displayName\":\"عضو سند\",\"bio\":\"ملف محفوظ في النواة\",\"city\":\"الخرطوم\",\"interests\":\"تعاون\",\"website\":\"\",\"avatarId\":\"\",\"coverId\":\"\",\"kernelUserId\":\"1\",\"createdAt\":\"2026-12-26T00:00:00Z\"}";
 assert(!sanad_kernel_api_dispatch(&api,101,"POST","/v1/profiles",profile,sizeof(profile)-1u,response,sizeof(response),&n));
 assert(response_id(response,n)>0);
 assert(!sanad_kernel_api_dispatch(&api,999,"GET","/v1/profiles",0,0,response,sizeof(response),&n));
 response[n]=0;assert(strstr((char*)response,"sudan_user")!=0);


 assert(!sanad_kernel_api_dispatch(&api,102,"GET","/v1/posts/3",0,0,response,sizeof(response),&n));
 response[n]=0;assert(strcmp((char*)response,"{\"$id\":\"3\",\"text\":\"feed item\"}")==0);
 assert(!sanad_kernel_api_dispatch(&api,999,"GET","/v1/posts",0,0,response,sizeof(response),&n));
 response[n]=0;assert(strcmp((char*)response,"{\"items\":[{\"$id\":\"3\",\"text\":\"feed item\"}],\"nextCursor\":0}")==0);
 assert(!sanad_kernel_api_dispatch(&api,999,"GET","/v1/posts?after=2",0,0,response,sizeof(response),&n));
 response[n]=0;assert(strcmp((char*)response,"{\"items\":[{\"$id\":\"3\",\"text\":\"feed item\"}],\"nextCursor\":0}")==0);
 assert(!sanad_kernel_api_dispatch(&api,999,"GET","/v1/posts?after=3",0,0,response,sizeof(response),&n));
 response[n]=0;assert(strcmp((char*)response,"{\"items\":[],\"nextCursor\":0}")==0);

 assert(sanad_kernel_api_dispatch(&api,999,"PUT","/v1/posts/3",comment,sizeof(comment)-1u,response,sizeof(response),&n)==-4);
 assert(!sanad_kernel_api_dispatch(&api,102,"PUT","/v1/posts/3",comment,sizeof(comment)-1u,response,sizeof(response),&n));
 assert(!sanad_kernel_api_dispatch(&api,102,"DELETE","/v1/posts/3",0,0,response,sizeof(response),&n));
 assert(sanad_kernel_api_dispatch(&api,102,"GET","/v1/posts/3",0,0,response,sizeof(response),&n)==-4);

 const char ticket[]="{\"requesterId\":\"111\",\"recipientId\":111,\"subject\":\"help\",\"status\":\"new\"}";
 assert(!sanad_kernel_api_dispatch(&api,111,"POST","/v1/support_tickets",ticket,sizeof(ticket)-1u,response,sizeof(response),&n));
 uint64_t ticket_id=response_id(response,n);assert(ticket_id>0);
 const char support_message[]="{\"ticketId\":\"1\",\"senderType\":\"user\",\"recipientId\":111,\"body\":\"help details\"}";
 assert(!sanad_kernel_api_dispatch(&api,111,"POST","/v1/support_messages",support_message,sizeof(support_message)-1u,response,sizeof(response),&n));
 uint64_t support_message_id=response_id(response,n);assert(support_message_id>0);
 char support_path[64];const char support_prefix[]="/v1/support_messages/";memcpy(support_path,support_prefix,sizeof(support_prefix)-1u);uint32_t sp=(uint32_t)(sizeof(support_prefix)-1u);char support_rev[24];uint32_t support_n=0;for(uint64_t v=support_message_id;v;v/=10u)support_rev[support_n++]=(char)('0'+v%10u);while(support_n)support_path[sp++]=support_rev[--support_n];support_path[sp]=0;
 assert(!sanad_kernel_api_dispatch(&api,111,"GET",support_path,0,0,response,sizeof(response),&n));
 assert(sanad_kernel_api_dispatch(&api,999,"GET",support_path,0,0,response,sizeof(response),&n)==-7);
 const char report[]="{\"reporterId\":\"111\",\"targetType\":\"post\",\"targetId\":\"3\",\"reason\":\"spam\"}";
 assert(!sanad_kernel_api_dispatch(&api,111,"POST","/v1/reports",report,sizeof(report)-1u,response,sizeof(response),&n));
 assert(!sanad_object_store_mount(&objects,&fabric));
 assert(!sanad_domain_store_open(&domain,&objects));
 assert(!sanad_kernel_api_open(&api,&domain,scratch,sizeof(scratch)));
 assert(sanad_kernel_api_dispatch(&api,102,"GET","/v1/posts/3",0,0,response,sizeof(response),&n)==-4);

 const char conversation[]="{\"conversationId\":\"direct-test\",\"recipientId\":202}";
 assert(!sanad_kernel_api_dispatch(&api,111,"POST","/v1/conversations",conversation,sizeof(conversation)-1u,response,sizeof(response),&n));
 uint64_t conversation_id=response_id(response,n);assert(conversation_id>0);
 char conversation_path[64];make_conversation_path(conversation_path,conversation_id);
 assert(!sanad_kernel_api_dispatch(&api,202,"GET",conversation_path,0,0,response,sizeof(response),&n));
 assert(sanad_kernel_api_dispatch(&api,999,"GET",conversation_path,0,0,response,sizeof(response),&n)==-7);

 const char collaboration[]="{\"requesterId\":\"111\",\"ownerId\":\"202\",\"recipientId\":202,\"status\":\"proposed\"}";
 assert(!sanad_kernel_api_dispatch(&api,111,"POST","/v1/collaborations",collaboration,sizeof(collaboration)-1u,response,sizeof(response),&n));
 uint64_t collaboration_id=response_id(response,n);assert(collaboration_id>0);
 char collaboration_path[64];const char collaboration_prefix[]="/v1/collaborations/";memcpy(collaboration_path,collaboration_prefix,sizeof(collaboration_prefix)-1u);uint32_t cp=(uint32_t)(sizeof(collaboration_prefix)-1u);char rev[24];uint32_t rn=0;for(uint64_t v=collaboration_id;v;v/=10u)rev[rn++]=(char)('0'+v%10u);while(rn)collaboration_path[cp++]=rev[--rn];collaboration_path[cp]=0;
 assert(!sanad_kernel_api_dispatch(&api,202,"GET",collaboration_path,0,0,response,sizeof(response),&n));
 assert(sanad_kernel_api_dispatch(&api,999,"GET",collaboration_path,0,0,response,sizeof(response),&n)==-7);
 const char updated_collaboration[]="{\"requesterId\":\"111\",\"ownerId\":\"202\",\"recipientId\":202,\"status\":\"in_progress\"}";
 assert(!sanad_kernel_api_dispatch(&api,202,"PUT",collaboration_path,updated_collaboration,sizeof(updated_collaboration)-1u,response,sizeof(response),&n));
 const char notification[]="{\"recipientId\":202,\"type\":\"test\",\"read\":false}";
 assert(!sanad_kernel_api_dispatch(&api,111,"POST","/v1/notifications",notification,sizeof(notification)-1u,response,sizeof(response),&n));
 uint64_t notification_id=response_id(response,n);assert(notification_id>0);
 char notification_path[64];const char notification_prefix[]="/v1/notifications/";memcpy(notification_path,notification_prefix,sizeof(notification_prefix)-1u);uint32_t np=(uint32_t)(sizeof(notification_prefix)-1u);rn=0;for(uint64_t v=notification_id;v;v/=10u)rev[rn++]=(char)('0'+v%10u);while(rn)notification_path[np++]=rev[--rn];notification_path[np]=0;
 assert(!sanad_kernel_api_dispatch(&api,202,"GET",notification_path,0,0,response,sizeof(response),&n));
 assert(sanad_kernel_api_dispatch(&api,999,"GET",notification_path,0,0,response,sizeof(response),&n)==-7);
 const char read_notification[]="{\"recipientId\":202,\"type\":\"test\",\"read\":true}";
 assert(!sanad_kernel_api_dispatch(&api,202,"PUT",notification_path,read_notification,sizeof(read_notification)-1u,response,sizeof(response),&n));

 assert(!sanad_object_store_mount(&objects,&fabric));
 assert(!sanad_domain_store_open(&domain,&objects));
 assert(!sanad_kernel_api_open(&api,&domain,scratch,sizeof(scratch)));
 assert(!sanad_kernel_api_dispatch(&api,202,"GET",conversation_path,0,0,response,sizeof(response),&n));
 assert(sanad_kernel_api_dispatch(&api,999,"GET",conversation_path,0,0,response,sizeof(response),&n)==-7);
 assert(!sanad_kernel_api_dispatch(&api,108,"GET","/v1/media/9",0,0,response,sizeof(response),&n));
 response[n]=0;assert(strcmp((char*)response,"{\"$id\":\"9\",\"text\":\"feed item\"}")==0);

 puts("SANAD kernel API routes, sixteen domain types, cursor paging, participant ACLs, update/delete and remount persistence: PASS");
 return 0;
}
