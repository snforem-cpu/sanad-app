#include "sanad_identity_store.h"
#include <string.h>
#define STORE_META_A 3000u
#define STORE_META_B 3001u
#define STORE_USER_BASE 3010u
#define STORE_MAGIC 0x53494453u
#define STORE_VERSION 1u
#define USER_MAGIC 0x53555352u
#define USER_VERSION 1u
typedef struct __attribute__((packed)) {
    uint32_t magic, version, generation, count, next_user_id, checksum;
    uint8_t reserved[488];
} StoreMeta;
typedef struct {
    uint32_t magic, version;
    sanad_user_record user;
    uint32_t checksum;
    uint8_t reserved[512u - 8u - sizeof(sanad_user_record) - 4u];
} StoredUser;
typedef char meta_must_be_512[(sizeof(StoreMeta)==512u)?1:-1];
typedef char user_must_be_512[(sizeof(StoredUser)==512u)?1:-1];
static uint32_t checksum(const uint8_t *p, size_t n) {
    uint32_t h=2166136261u;
    for(size_t i=0;i<n;i++){h^=p[i];h*=16777619u;}
    return h;
}
static uint32_t meta_sum(const StoreMeta *m) {
    return checksum((const uint8_t*)m,20u);
}
static int meta_valid(const StoreMeta *m) {
    return m->magic==STORE_MAGIC && m->version==STORE_VERSION &&
           m->count<=SANAD_STORE_MAX_USERS && m->next_user_id>0u &&
           m->checksum==meta_sum(m);
}
static int read_meta(sanad_identity_store *s,uint32_t lba,StoreMeta *m) {
    return s->read_sector(s->io_context,lba,(uint8_t*)m)==0 && meta_valid(m);
}
static int commit_meta(sanad_identity_store *s) {
    StoreMeta m;
    uint32_t target=s->active_metadata^1u;
    memset(&m,0,sizeof(m));
    m.magic=STORE_MAGIC;m.version=STORE_VERSION;
    m.generation=s->generation+1u;m.count=s->count;m.next_user_id=s->next_user_id;
    m.checksum=meta_sum(&m);
    uint32_t lba=target?STORE_META_B:STORE_META_A;
    if(s->write_sector(s->io_context,lba,(const uint8_t*)&m)!=0)return -1;
    StoreMeta verify;
    if(!read_meta(s,lba,&verify)||verify.generation!=m.generation||
       verify.count!=m.count||verify.next_user_id!=m.next_user_id)return -2;
    s->active_metadata=target;s->generation=m.generation;
    return 0;
}
static int load_user(sanad_identity_store *s,uint32_t slot,StoredUser *u) {
    if(slot>=SANAD_STORE_MAX_USERS)return 0;
    if(s->read_sector(s->io_context,STORE_USER_BASE+slot,(uint8_t*)u)!=0)return 0;
    if(u->magic!=USER_MAGIC||u->version!=USER_VERSION||!u->user.user_id)return 0;
    return u->checksum==checksum((const uint8_t*)u,8u+sizeof(sanad_user_record));
}
int sanad_identity_store_open(sanad_identity_store *s,void *ctx,
                              sanad_sector_read_fn rd,sanad_sector_write_fn wr,
                              sanad_random_fn random,void *random_ctx) {
    if(!s||!rd||!wr||!random)return -1;
    memset(s,0,sizeof(*s));
    s->io_context=ctx;s->read_sector=rd;s->write_sector=wr;
    s->random=random;s->random_context=random_ctx;
    StoreMeta a,b;
    int va=read_meta(s,STORE_META_A,&a),vb=read_meta(s,STORE_META_B,&b);
    if(va&&vb) {
        if((int32_t)(a.generation-b.generation)>0) {
            s->active_metadata=0;s->generation=a.generation;s->count=a.count;s->next_user_id=a.next_user_id;
        } else {
            s->active_metadata=1;s->generation=b.generation;s->count=b.count;s->next_user_id=b.next_user_id;
        }
    } else if(va) {
        s->active_metadata=0;s->generation=a.generation;s->count=a.count;s->next_user_id=a.next_user_id;
    } else if(vb) {
        s->active_metadata=1;s->generation=b.generation;s->count=b.count;s->next_user_id=b.next_user_id;
    } else {
        s->active_metadata=1;s->generation=0;s->count=0;s->next_user_id=1u;
        if(commit_meta(s)!=0)return -2;
    }
    s->initialized=1u;
    return 0;
}
static int find_username(sanad_identity_store *s,const char *name,StoredUser *found,uint32_t *slot_out) {
    for(uint32_t i=0;i<s->count;i++) {
        StoredUser u;
        if(!load_user(s,i,&u))return -1;
        if(strcmp(u.user.username,name)==0) {
            if(found)*found=u;
            if(slot_out)*slot_out=i;
            return 1;
        }
    }
    return 0;
}
int sanad_identity_store_register(sanad_identity_store *s,const char *name,
                                  const uint8_t *password,size_t password_len,uint32_t *id_out) {
    if(!s||!s->initialized||!sanad_username_valid(name)||!password||
       password_len<SANAD_PASSWORD_MIN||password_len>SANAD_PASSWORD_MAX||
       s->count>=SANAD_STORE_MAX_USERS)return -1;
    int exists=find_username(s,name,0,0);
    if(exists!=0)return exists<0?-2:-3;
    StoredUser u;
    memset(&u,0,sizeof(u));
    u.magic=USER_MAGIC;u.version=USER_VERSION;
    if(sanad_user_create(&u.user,s->next_user_id,name,password,password_len,
                         s->random,s->random_context)!=0)return -4;
    u.checksum=checksum((const uint8_t*)&u,8u+sizeof(sanad_user_record));
    uint32_t slot=s->count,lba=STORE_USER_BASE+slot;
    if(s->write_sector(s->io_context,lba,(const uint8_t*)&u)!=0)return -5;
    StoredUser verify;
    if(!load_user(s,slot,&verify)||verify.user.user_id!=u.user.user_id)return -6;
    s->count++;s->next_user_id++;
    if(commit_meta(s)!=0) {
        s->count--;s->next_user_id--;
        return -7;
    }
    if(id_out)*id_out=u.user.user_id;
    return 0;
}
int sanad_identity_store_login(sanad_identity_store *s,const char *name,
                               const uint8_t *password,size_t password_len,uint32_t *id_out) {
    if(!s||!s->initialized||!sanad_username_valid(name)||!password||
       !password_len||password_len>SANAD_PASSWORD_MAX)return -1;
    StoredUser u;
    int found=find_username(s,name,&u,0);
    if(found!=1||!sanad_user_verify(&u.user,password,password_len))return -2;
    if(id_out)*id_out=u.user.user_id;
    return 0;
}

int sanad_identity_store_get_username(sanad_identity_store *s,uint32_t user_id,
                                      char *username_out,size_t username_capacity) {
    if(!s||!s->initialized||!user_id||!username_out||
       username_capacity<SANAD_USERNAME_MAX+1u)return -1;
    for(uint32_t i=0;i<s->count;i++) {
        StoredUser u;
        if(!load_user(s,i,&u))return -2;
        if(u.user.user_id==user_id) {
            size_t n=strlen(u.user.username);
            if(n+1u>username_capacity)return -3;
            memcpy(username_out,u.user.username,n+1u);
            return 0;
        }
    }
    return -4;
}
