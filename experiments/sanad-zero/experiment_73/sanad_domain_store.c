#include "sanad_domain_store.h"
#include <string.h>

#define DOMAIN_HEADER_BYTES 44u

static void dput32(uint8_t *p, uint32_t v) {
    p[0]=(uint8_t)v; p[1]=(uint8_t)(v>>8); p[2]=(uint8_t)(v>>16); p[3]=(uint8_t)(v>>24);
}
static void dput64(uint8_t *p, uint64_t v) {
    dput32(p,(uint32_t)v); dput32(p+4,(uint32_t)(v>>32));
}
static uint32_t dget32(const uint8_t *p) {
    return (uint32_t)p[0]|((uint32_t)p[1]<<8)|((uint32_t)p[2]<<16)|((uint32_t)p[3]<<24);
}
static uint64_t dget64(const uint8_t *p) {
    return (uint64_t)dget32(p)|((uint64_t)dget32(p+4)<<32);
}
static uint32_t dhash(const uint8_t *p, uint32_t n) {
    uint32_t h=2166136261u;
    for(uint32_t i=0;i<n;i++){h^=p[i];h*=16777619u;}
    return h;
}
static int valid_type(uint32_t t) { return t>=SANAD_DOMAIN_ACCOUNT && t<=SANAD_DOMAIN_CONVERSATION; }

static int decode(const uint8_t *b, uint32_t n, sanad_domain_record *r,
                  const uint8_t **payload) {
    if(n<DOMAIN_HEADER_BYTES || dget32(b)!=SANAD_DOMAIN_MAGIC ||
       dget32(b+4)!=SANAD_DOMAIN_VERSION) return 0;
    uint32_t len=dget32(b+32);
    if(!valid_type(dget32(b+16)) || len!=n-DOMAIN_HEADER_BYTES ||
       dget32(b+36)!=dhash(b+DOMAIN_HEADER_BYTES,len) || dget32(b+40)!=dhash(b,40)) return 0;
    r->id=dget64(b+8); r->type=dget32(b+16); r->flags=dget32(b+20);
    r->owner_id=dget64(b+24); r->payload_length=len;
    if(!r->id || !r->owner_id) return 0;
    *payload=b+DOMAIN_HEADER_BYTES;
    return 1;
}

static int append_version(sanad_domain_store *d, uint64_t id, uint32_t type,
                          uint64_t owner, uint32_t flags, const void *payload,
                          uint32_t length, void *scratch, uint32_t cap) {
    if(!d || !d->objects || !payload || !length || !scratch ||
       cap<DOMAIN_HEADER_BYTES || length>cap-DOMAIN_HEADER_BYTES) return -1;
    uint8_t *b=(uint8_t *)scratch;
    dput32(b,SANAD_DOMAIN_MAGIC); dput32(b+4,SANAD_DOMAIN_VERSION);
    dput64(b+8,id); dput32(b+16,type); dput32(b+20,flags); dput64(b+24,owner);
    dput32(b+32,length);
    memcpy(b+DOMAIN_HEADER_BYTES,payload,length);
    dput32(b+36,dhash(b+DOMAIN_HEADER_BYTES,length));
    dput32(b+40,dhash(b,40));
    uint32_t total=DOMAIN_HEADER_BYTES+length;
    uint64_t physical_id=0;
    int rc=sanad_object_store_put(d->objects,b,total,&physical_id);
    return rc==0 ? 0 : -2;
}

int sanad_domain_store_open(sanad_domain_store *d, sanad_object_store *objects) {
    if(!d || !objects || !objects->mounted) return -1;
    d->objects=objects;
    return 0;
}

/* Every physical object is immutable. The newest valid version of a logical ID wins. */
static int latest(sanad_domain_store *d, uint64_t wanted, void *scratch, uint32_t cap,
                  sanad_domain_record *record, uint8_t **payload) {
    if(!d || !d->objects || !wanted || !scratch) return -1;
    uint64_t count=d->objects->next_object_id;
    uint64_t latest_oid=0;
    for(uint64_t oid=1;oid<count;oid++) {
        uint32_t n=0;
        int rc=sanad_object_store_get(d->objects,oid,scratch,cap,&n);
        if(rc==-6) continue;
        if(rc!=0) return -2;
        sanad_domain_record r; const uint8_t *p=0;
        if(!decode((const uint8_t *)scratch,n,&r,&p)) continue;
        if(r.id==wanted){*record=r;latest_oid=oid;}
    }
    if(!latest_oid)return -3;
    /* Re-read the winning immutable version: later scans overwrite scratch. */
    uint32_t latest_length=0;
    if(sanad_object_store_get(d->objects,latest_oid,scratch,cap,&latest_length)!=0)return -2;
    const uint8_t *latest_payload=0;
    if(!decode((const uint8_t *)scratch,latest_length,record,&latest_payload))return -2;
    *payload=(uint8_t *)latest_payload;
    return 0;
}

int sanad_domain_create(sanad_domain_store *d, uint32_t type, uint64_t owner,
                        uint32_t flags, const void *payload, uint32_t length,
                        void *scratch, uint32_t cap, uint64_t *record_id) {
    if(!d || !d->objects || !valid_type(type) || !owner || !payload ||
       !length || !record_id || d->objects->next_object_id==0 ||
       d->objects->next_object_id==UINT64_MAX) return -1;
    uint64_t id=d->objects->next_object_id;
    int rc=append_version(d,id,type,owner,flags,payload,length,scratch,cap);
    if(rc==0)*record_id=id;
    return rc;
}

int sanad_domain_read(sanad_domain_store *d, uint64_t id, uint64_t requester,
                      int allow_public, void *out, uint32_t outcap, uint32_t *outlen,
                      void *scratch, uint32_t scratchcap, sanad_domain_record *record) {
    if(!out || !outlen || !record) return -1;
    uint8_t *p=0;
    int rc=latest(d,id,scratch,scratchcap,record,&p);
    if(rc) return rc;
    if(record->flags & SANAD_DOMAIN_F_DELETED) return -3;
    if(record->owner_id!=requester && !(allow_public && (record->flags & SANAD_DOMAIN_F_PUBLIC))) return -4;
    if(record->payload_length>outcap) return -5;
    memcpy(out,p,record->payload_length); *outlen=record->payload_length;
    return 0;
}

int sanad_domain_update(sanad_domain_store *d, uint64_t id, uint64_t owner,
                        uint32_t flags, const void *payload, uint32_t length,
                        void *scratch, uint32_t cap) {
    sanad_domain_record r; uint8_t *p=0;
    int rc=latest(d,id,scratch,cap,&r,&p);
    (void)p;
    if(rc) return rc;
    if(r.flags & SANAD_DOMAIN_F_DELETED) return -3;
    if(r.owner_id!=owner) return -4;
    return append_version(d,id,r.type,owner,flags,payload,length,scratch,cap);
}

int sanad_domain_delete(sanad_domain_store *d, uint64_t id, uint64_t owner,
                        void *scratch, uint32_t cap) {
    static const uint8_t tombstone=0;
    sanad_domain_record r; uint8_t *p=0;
    int rc=latest(d,id,scratch,cap,&r,&p); (void)p;
    if(rc) return rc;
    if(r.flags & SANAD_DOMAIN_F_DELETED) return -3;
    if(r.owner_id!=owner) return -4;
    return append_version(d,id,r.type,owner,SANAD_DOMAIN_F_DELETED,&tombstone,1,scratch,cap);
}

int sanad_domain_list(sanad_domain_store *d, uint32_t type, uint64_t requester,
                      int allow_public, uint64_t after, sanad_domain_record *items,
                      uint32_t itemcap, uint32_t *itemcount, void *scratch, uint32_t cap) {
    if(!d || !items || !itemcount || !valid_type(type) || !scratch) return -1;
    uint32_t count=0;
    for(uint64_t id=1;id<d->objects->next_object_id;id++) {
        sanad_domain_record r; uint8_t *p=0;
        int rc=latest(d,id,scratch,cap,&r,&p); (void)p;
        if(rc==-3) continue;
        if(rc) return rc;
        if(r.id!=id || r.type!=type || r.id<=after || (r.flags & SANAD_DOMAIN_F_DELETED)) continue;
        if(r.owner_id!=requester && !(allow_public && (r.flags & SANAD_DOMAIN_F_PUBLIC))) continue;
        if(count==itemcap) break;
        items[count++]=r;
    }
    *itemcount=count;
    return 0;
}
