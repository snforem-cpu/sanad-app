#include "sanad_continuity_block_backend.h"
#include <string.h>

#define META_SIZE 512u
#define DATA_SECTORS (SANAD_CONTINUITY_BLOCK_SLOT_SECTORS-1u)
#define MAX_DATA_BYTES (DATA_SECTORS*512u)

static void put32(uint8_t *p,uint32_t v) {
    p[0]=(uint8_t)v;p[1]=(uint8_t)(v>>8);p[2]=(uint8_t)(v>>16);p[3]=(uint8_t)(v>>24);
}
static uint32_t get32(const uint8_t *p) {
    return (uint32_t)p[0]|((uint32_t)p[1]<<8)|
           ((uint32_t)p[2]<<16)|((uint32_t)p[3]<<24);
}
static int slot_lba(const sanad_continuity_block_context *c,unsigned slot,
                    uint64_t *lba) {
    if(!c||!c->device||!lba||slot>1u) return -1;
    *lba=c->first_lba+(uint64_t)slot*SANAD_CONTINUITY_BLOCK_SLOT_SECTORS;
    if(*lba>sanad_block_capacity(c->device) ||
       SANAD_CONTINUITY_BLOCK_SLOT_SECTORS>
           sanad_block_capacity(c->device)-*lba) return -1;
    return 0;
}
static int block_read_slot(void *opaque,unsigned slot,uint8_t *buffer,
                           size_t capacity,size_t *length) {
    sanad_continuity_block_context *c=(sanad_continuity_block_context *)opaque;
    uint8_t meta[META_SIZE];
    uint8_t padded[MAX_DATA_BYTES];
    uint64_t base;
    if(!buffer||!length||capacity<SANAD_CONTINUITY_MAX_CAPSULE_SIZE||
       slot_lba(c,slot,&base)!=0) return -1;
    if(sanad_block_read(c->device,base,1u,meta)!=0) return -1;
    uint32_t magic=get32(meta),version=get32(meta+4),n=get32(meta+8);
    uint32_t payload_crc=get32(meta+12),meta_crc=get32(meta+16);
    if(magic!=SANAD_CONTINUITY_BLOCK_META_MAGIC||
       version!=SANAD_CONTINUITY_BLOCK_META_VERSION||
       n==0u||n>SANAD_CONTINUITY_MAX_CAPSULE_SIZE||
       n>MAX_DATA_BYTES||sanad_continuity_crc32(meta,16u)!=meta_crc)
        return -1;
    uint32_t sectors=(n+511u)/512u;
    if(sanad_block_read(c->device,base+1u,sectors,padded)!=0) return -1;
    if(sanad_continuity_crc32(padded,n)!=payload_crc) return -1;
    memcpy(buffer,padded,n);
    *length=n;
    return 0;
}
static int block_write_slot(void *opaque,unsigned slot,const uint8_t *data,
                            size_t length) {
    sanad_continuity_block_context *c=(sanad_continuity_block_context *)opaque;
    uint8_t meta[META_SIZE];
    uint8_t padded[MAX_DATA_BYTES];
    uint64_t base;
    if(!data||length==0u||length>SANAD_CONTINUITY_MAX_CAPSULE_SIZE||
       length>MAX_DATA_BYTES||slot_lba(c,slot,&base)!=0) return -1;
    memset(padded,0,sizeof(padded));
    memcpy(padded,data,length);
    uint32_t sectors=((uint32_t)length+511u)/512u;
    if(sanad_block_write(c->device,base+1u,sectors,padded)!=0) return -1;
    memset(meta,0,sizeof(meta));
    put32(meta,SANAD_CONTINUITY_BLOCK_META_MAGIC);
    put32(meta+4,SANAD_CONTINUITY_BLOCK_META_VERSION);
    put32(meta+8,(uint32_t)length);
    put32(meta+12,sanad_continuity_crc32(data,length));
    put32(meta+16,sanad_continuity_crc32(meta,16u));
    /* Publish metadata last: an interrupted data write leaves old/invalid
       metadata and the other slot remains available for recovery. */
    return sanad_block_write(c->device,base,1u,meta);
}
static int block_sync(void *opaque,unsigned slot) {
    sanad_continuity_block_context *c=(sanad_continuity_block_context *)opaque;
    uint64_t ignored;
    if(slot_lba(c,slot,&ignored)!=0) return -1;
    return sanad_block_flush(c->device);
}
int sanad_continuity_block_backend_init(
    sanad_continuity_block_context *context,
    sanad_block_device *device,uint64_t first_lba,
    sanad_continuity_backend *backend) {
    if(!context||!device||!backend||!device->initialized||
       device->sector_size!=512u||
       (device->flags&(SANAD_BLOCK_F_READ|SANAD_BLOCK_F_WRITE|SANAD_BLOCK_F_FLUSH))!=
       (SANAD_BLOCK_F_READ|SANAD_BLOCK_F_WRITE|SANAD_BLOCK_F_FLUSH))
        return -1;
    if(first_lba>device->capacity_sectors||
       2u*SANAD_CONTINUITY_BLOCK_SLOT_SECTORS>
          device->capacity_sectors-first_lba) return -2;
    context->device=device;
    context->first_lba=first_lba;
    backend->context=context;
    backend->read_slot=block_read_slot;
    backend->write_slot=block_write_slot;
    backend->sync=block_sync;
    return 0;
}
