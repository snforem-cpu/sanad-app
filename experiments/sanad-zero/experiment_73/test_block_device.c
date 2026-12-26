#include "sanad_block_device.h"
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
typedef struct { uint64_t last_lba; uint32_t calls,total,fail_call,flushes; } Fake;
static int transfer(void *ctx,uint64_t lba,uint32_t count,void *buffer){
 Fake*f=(Fake*)ctx;f->calls++;f->last_lba=lba;f->total+=count;
 if(f->fail_call==f->calls)return -1;
 memset(buffer,0x5a,(size_t)count*SANAD_BLOCK_SECTOR_SIZE);return 0;
}
static int flush(void*ctx){((Fake*)ctx)->flushes++;return 0;}
int main(void){
 sanad_block_device d={0};Fake f={0};uint8_t data[10u*SANAD_BLOCK_SECTOR_SIZE];
 const uint64_t capacity=UINT64_C(0x100000100);
 assert(sanad_block_device_init(&d,&f,capacity,4u,transfer,transfer,flush)==0);
 assert(sanad_block_device_capacity(&d)==capacity);
 assert(sanad_block_device_read(&d,UINT64_C(0x100000000),10u,data)==0);
 assert(f.calls==3u&&f.total==10u&&f.last_lba==UINT64_C(0x100000008));
 assert(data[0]==0x5a&&data[sizeof(data)-1u]==0x5a);
 f.calls=f.total=0;
 assert(sanad_block_device_write(&d,capacity-1u,1u,data)==0);
 assert(sanad_block_device_read(&d,capacity-1u,2u,data)==-1);
 assert(sanad_block_device_read(&d,UINT64_MAX-1u,4u,data)==-1);
 assert(sanad_block_device_read(&d,0u,0u,data)==-1);
 assert(sanad_block_device_read(&d,0u,1u,NULL)==-1);
 f.calls=f.total=0;f.fail_call=2u;
 assert(sanad_block_device_read(&d,100u,9u,data)==-2&&f.calls==2u);
 assert(sanad_block_device_flush(&d)==0&&f.flushes==1u);
 assert(sanad_block_device_init(&d,&f,0u,1u,transfer,transfer,flush)==-1);
 puts("SANAD block device v2 tests: PASS");return 0;
}
