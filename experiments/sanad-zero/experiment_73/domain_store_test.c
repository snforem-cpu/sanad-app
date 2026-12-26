#include "sanad_domain_store.h"
#include "sanad_block_device.h"
#include "sanad_block_fabric.h"
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

typedef struct { uint8_t bytes[512u*256u]; uint64_t writes; } disk;
static int rd(void *ctx,uint64_t lba,uint32_t n,void *out) {
    disk *d=(disk *)ctx; if(lba+n>256u)return -1;
    memcpy(out,d->bytes+lba*512u,(size_t)n*512u); return 0;
}
static int wr(void *ctx,uint64_t lba,uint32_t n,const void *in) {
    disk *d=(disk *)ctx; if(lba+n>256u)return -1;
    memcpy(d->bytes+lba*512u,in,(size_t)n*512u); d->writes+=n; return 0;
}
static int fl(void *ctx) { (void)ctx; return 0; }
int main(void) {
    disk raw={0}; sanad_block_device dev; sanad_block_fabric fabric;
    sanad_block_fabric_node node; sanad_object_store objects; sanad_domain_store domain;
    uint8_t scratch[8192],out[1024]; uint32_t n=0,count=0; uint64_t post=0,comment=0;
    sanad_domain_record record,items[8];
    assert(sanad_block_device_init(&dev,1,512,256,SANAD_BLOCK_F_READ|SANAD_BLOCK_F_WRITE|SANAD_BLOCK_F_FLUSH,&raw,rd,wr,fl)==0);
    assert(sanad_block_fabric_init(&fabric)==0);
    assert(sanad_block_fabric_add(&fabric,&node,&dev)==0);
    assert(sanad_object_store_format(&objects,&fabric)==0);
    assert(sanad_domain_store_open(&domain,&objects)==0);
    const char p[]="{\"text\":\"hello sanad\"}";
    assert(sanad_domain_create(&domain,SANAD_DOMAIN_POST,11,SANAD_DOMAIN_F_PUBLIC,p,sizeof(p),scratch,sizeof(scratch),&post)==0);
    assert(sanad_domain_read(&domain,post,22,1,out,sizeof(out),&n,scratch,sizeof(scratch),&record)==0);
    assert(record.owner_id==11 && record.type==SANAD_DOMAIN_POST && strcmp((char *)out,p)==0);
    assert(sanad_domain_read(&domain,post,22,0,out,sizeof(out),&n,scratch,sizeof(scratch),&record)==-4);
    assert(sanad_domain_update(&domain,post,99,SANAD_DOMAIN_F_PUBLIC,p,sizeof(p),scratch,sizeof(scratch))==-4);
    const char revised[]="{\"text\":\"edited\"}";
    assert(sanad_domain_update(&domain,post,11,SANAD_DOMAIN_F_PUBLIC,revised,sizeof(revised),scratch,sizeof(scratch))==0);
    assert(sanad_domain_read(&domain,post,22,1,out,sizeof(out),&n,scratch,sizeof(scratch),&record)==0);
    assert(strcmp((char *)out,revised)==0);
    assert(sanad_domain_create(&domain,SANAD_DOMAIN_COMMENT,22,0,p,sizeof(p),scratch,sizeof(scratch),&comment)==0);
    assert(sanad_domain_list(&domain,SANAD_DOMAIN_POST,22,1,0,items,8,&count,scratch,sizeof(scratch))==0 && count==1);
    assert(sanad_domain_delete(&domain,post,11,scratch,sizeof(scratch))==0);
    assert(sanad_domain_read(&domain,post,11,1,out,sizeof(out),&n,scratch,sizeof(scratch),&record)==-3);
    assert(sanad_domain_list(&domain,SANAD_DOMAIN_POST,22,1,0,items,8,&count,scratch,sizeof(scratch))==0 && count==0);
    assert(sanad_object_store_mount(&objects,&fabric)==0);
    assert(sanad_domain_store_open(&domain,&objects)==0);
    assert(sanad_domain_read(&domain,comment,22,0,out,sizeof(out),&n,scratch,sizeof(scratch),&record)==0);
    assert(strcmp((char *)out,p)==0);
    puts("SANAD domain CRUD, ownership, public visibility, tombstones and reboot replay: PASS");
    return 0;
}
