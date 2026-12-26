#include "sanad_object_store.h"
#include <stddef.h>
#include <string.h>

#define STORE_MAGIC 0x53414e44u
#define RECORD_MAGIC 0x534f424au
#define STORE_VERSION 1u
#define HEADER_BYTES 32u
#define RECORD_BYTES 32u
#define DATA_START 2u

static void put32(uint8_t *p, uint32_t v) { p[0]=(uint8_t)v; p[1]=(uint8_t)(v>>8); p[2]=(uint8_t)(v>>16); p[3]=(uint8_t)(v>>24); }
static void put64(uint8_t *p, uint64_t v) { put32(p,(uint32_t)v); put32(p+4,(uint32_t)(v>>32)); }
static uint32_t get32(const uint8_t *p) { return (uint32_t)p[0]|((uint32_t)p[1]<<8)|((uint32_t)p[2]<<16)|((uint32_t)p[3]<<24); }
static uint64_t get64(const uint8_t *p) { return (uint64_t)get32(p)|((uint64_t)get32(p+4)<<32); }
static uint32_t hash(const uint8_t *p, uint32_t n) { uint32_t h=2166136261u; for(uint32_t i=0;i<n;i++){h^=p[i];h*=16777619u;} return h; }
static uint32_t sectors_for(uint32_t n,uint32_t s) { return n/s + ((n%s)!=0u); }

static int write_super(sanad_object_store *s, uint64_t generation) {
    uint8_t b[SANAD_OBJECT_STORE_MAX_SECTOR]={0};
    put32(b,STORE_MAGIC); put32(b+4,STORE_VERSION); put64(b+8,generation);
    put64(b+16,s->next_lba); put64(b+24,s->next_object_id);
    put32(b+32,hash(b,32));
    if (sanad_block_fabric_write(s->fabric,generation&1u,1,b)) return -1;
    return sanad_block_fabric_flush(s->fabric);
}

static int valid_super(sanad_block_fabric *f,uint32_t ss,uint64_t lba,
                       uint64_t *gen,uint64_t *next,uint64_t *id) {
    uint8_t b[SANAD_OBJECT_STORE_MAX_SECTOR];
    if (sanad_block_fabric_read(f,lba,1,b)) return 0;
    if(get32(b)!=STORE_MAGIC || get32(b+4)!=STORE_VERSION || get32(b+32)!=hash(b,32)) return 0;
    *gen=get64(b+8); *next=get64(b+16); *id=get64(b+24);
    return *next>=DATA_START && *next<=sanad_block_fabric_capacity(f) && *id>0 && ss>=512u;
}

int sanad_object_store_format(sanad_object_store *s,sanad_block_fabric *f) {
    if(!s||!f||!f->initialized||f->sector_size<512u||f->sector_size>SANAD_OBJECT_STORE_MAX_SECTOR||sanad_block_fabric_capacity(f)<=DATA_START) return -1;
    memset(s,0,sizeof(*s)); s->fabric=f; s->sector_size=f->sector_size; s->next_lba=DATA_START; s->next_object_id=1; s->mounted=1;
    if(write_super(s,0)) {s->mounted=0;return -2;}
    if(write_super(s,1)) {s->mounted=0;return -2;}
    return 0;
}

int sanad_object_store_mount(sanad_object_store *s,sanad_block_fabric *f) {
    if(!s||!f||!f->initialized||f->sector_size<512u||f->sector_size>SANAD_OBJECT_STORE_MAX_SECTOR) return -1;
    uint64_t g0=0,n0=0,i0=0,g1=0,n1=0,i1=0;
    int v0=valid_super(f,f->sector_size,0,&g0,&n0,&i0);
    int v1=valid_super(f,f->sector_size,1,&g1,&n1,&i1);
    if(!v0&&!v1) return -2;
    memset(s,0,sizeof(*s)); s->fabric=f; s->sector_size=f->sector_size;
    if(v1&&(!v0||g1>g0)){s->next_lba=n1;s->next_object_id=i1;}else{s->next_lba=n0;s->next_object_id=i0;}
    s->mounted=1;
    /* Replay committed records beyond the last checkpoint; stop at first torn/invalid record. */
    uint8_t b[SANAD_OBJECT_STORE_MAX_SECTOR];
    uint64_t pos=DATA_START, maxid=0;
    while(pos<sanad_block_fabric_capacity(f)) {
        if(sanad_block_fabric_read(f,pos,1,b)||get32(b)!=RECORD_MAGIC) break;
        uint64_t id=get64(b+8); uint32_t len=get32(b+16), data_sectors=get32(b+20);
        if(!id||!len||data_sectors!=sectors_for(len,s->sector_size)||pos+1u+data_sectors>sanad_block_fabric_capacity(f)||get32(b+28)!=hash(b,28)) break;
        if(id>maxid) maxid=id;
        pos+=1u+data_sectors;
    }
    if(pos>s->next_lba) s->next_lba=pos;
    if(maxid>=s->next_object_id) s->next_object_id=maxid+1u;
    return 0;
}

int sanad_object_store_put(sanad_object_store *s,const void *data,uint32_t len,uint64_t *idout) {
    if(!s||!s->mounted||!data||!len||!idout) return -1;
    uint32_t n=sectors_for(len,s->sector_size);
    if((uint64_t)n+1u>sanad_block_fabric_capacity(s->fabric)-s->next_lba) return -2;
    uint64_t id=s->next_object_id, pos=s->next_lba;
    if(id==0||id==UINT64_MAX) return -3;
    uint8_t sector[SANAD_OBJECT_STORE_MAX_SECTOR]={0};
    const uint8_t *src=(const uint8_t *)data;
    for(uint32_t i=0;i<n;i++){
        memset(sector,0,s->sector_size);
        uint32_t off=i*s->sector_size, chunk=len-off;
        if(chunk>s->sector_size) chunk=s->sector_size;
        memcpy(sector,src+off,chunk);
        if(sanad_block_fabric_write(s->fabric,pos+1u+i,1,sector)) return -4;
    }
    put32(sector,RECORD_MAGIC); put32(sector+4,STORE_VERSION); put64(sector+8,id);
    put32(sector+16,len); put32(sector+20,n); put32(sector+24,hash(src,len)); put32(sector+28,hash(sector,28));
    if(sanad_block_fabric_write(s->fabric,pos,1,sector)||sanad_block_fabric_flush(s->fabric)) return -5;
    s->next_lba=pos+1u+n; s->next_object_id=id+1u;
    /* The flushed record is committed; superblocks are recoverable checkpoints. */
    (void)write_super(s,id);
    *idout=id; return 0;
}

int sanad_object_store_get(sanad_object_store *s,uint64_t wanted,void *out,uint32_t cap,uint32_t *lenout) {
    if(!s||!s->mounted||!wanted||!out||!lenout) return -1;
    uint8_t b[SANAD_OBJECT_STORE_MAX_SECTOR], data[SANAD_OBJECT_STORE_MAX_SECTOR];
    uint64_t pos=DATA_START;
    while(pos<s->next_lba) {
        if(sanad_block_fabric_read(s->fabric,pos,1,b)||get32(b)!=RECORD_MAGIC||get32(b+28)!=hash(b,28)) return -2;
        uint64_t id=get64(b+8); uint32_t len=get32(b+16), n=get32(b+20);
        if(!len||n!=sectors_for(len,s->sector_size)||pos+1u+n>s->next_lba) return -2;
        if(id==wanted) {
            if(len>cap) return -3;
            uint32_t copied=0;
            for(uint32_t i=0;i<n;i++){
                if(sanad_block_fabric_read(s->fabric,pos+1u+i,1,data)) return -4;
                uint32_t chunk=len-copied; if(chunk>s->sector_size) chunk=s->sector_size;
                memcpy((uint8_t *)out+copied,data,chunk); copied+=chunk;
            }
            if(hash((const uint8_t *)out,len)!=get32(b+24)) return -5;
            *lenout=len; return 0;
        }
        pos+=1u+n;
    }
    return -6;
}

uint64_t sanad_object_store_remaining_sectors(const sanad_object_store *s) {
    return (s&&s->mounted&&s->next_lba<=sanad_block_fabric_capacity(s->fabric))?sanad_block_fabric_capacity(s->fabric)-s->next_lba:0;
}
