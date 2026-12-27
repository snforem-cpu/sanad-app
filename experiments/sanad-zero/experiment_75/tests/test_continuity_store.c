#include "../sanad_continuity_store.h"
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

typedef struct { uint8_t slots[2][SANAD_CONTINUITY_MAX_CAPSULE_SIZE]; size_t lengths[2]; int fail_after_partial; } memory_media;
static int mem_read(void *ctx,unsigned slot,uint8_t *out,size_t cap,size_t *len) {
    memory_media *m=(memory_media *)ctx;
    if(slot>1||m->lengths[slot]>cap) return -1;
    *len=m->lengths[slot];
    if(*len) memcpy(out,m->slots[slot],*len);
    return 0;
}
static int mem_write(void *ctx,unsigned slot,const uint8_t *data,size_t len) {
    memory_media *m=(memory_media *)ctx;
    if(slot>1||len>sizeof(m->slots[slot])) return -1;
    if(m->fail_after_partial) {
        size_t partial=len/3u;
        memcpy(m->slots[slot],data,partial);
        m->lengths[slot]=partial;
        m->fail_after_partial=0;
        return -1;
    }
    memcpy(m->slots[slot],data,len); m->lengths[slot]=len; return 0;
}
static int mem_sync(void *ctx,unsigned slot) { (void)ctx; return slot<2?0:-1; }

int main(void) {
    static memory_media media;
    sanad_continuity_backend backend={&media,mem_read,mem_write,mem_sync};
    const uint8_t state1[]="generation-one";
    const uint8_t state2[]="generation-two";
    const uint8_t payload[]="operation";
    sanad_continuity_event event={1,77,1,sizeof(payload)-1,payload};
    sanad_continuity_view v1={1,0,sizeof(state1)-1,1,state1,&event};
    sanad_continuity_view v2={2,0,sizeof(state2)-1,1,state2,&event};
    unsigned slot=99,loaded=99;
    assert(sanad_continuity_store_commit(&backend,&v1,&slot)==0);
    assert(slot==0);
    /* Recreate all volatile caller state: load must depend only on backend bytes. */
    uint8_t state_out[128],payload_out[128];
    sanad_continuity_event events_out[4];
    sanad_continuity_view restored;
    assert(sanad_continuity_store_load(&backend,state_out,sizeof(state_out),events_out,
        payload_out,sizeof(payload_out),&restored,&loaded)==0);
    assert(restored.generation==1&&loaded==0);
    assert(memcmp(state_out,state1,sizeof(state1)-1)==0);

    /* Commit next generation to the other slot, preserving previous valid copy. */
    assert(sanad_continuity_store_commit(&backend,&v2,&slot)==0);
    assert(slot==1);
    assert(sanad_continuity_store_load(&backend,state_out,sizeof(state_out),events_out,
        payload_out,sizeof(payload_out),&restored,&loaded)==0);
    assert(restored.generation==2&&loaded==1);

    /* Simulate a torn write: generation 3 must fail and generation 2 remains recoverable. */
    const uint8_t state3[]="generation-three";
    sanad_continuity_view v3={3,0,sizeof(state3)-1,1,state3,&event};
    media.fail_after_partial=1;
    assert(sanad_continuity_store_commit(&backend,&v3,&slot)==-4);
    assert(sanad_continuity_store_load(&backend,state_out,sizeof(state_out),events_out,
        payload_out,sizeof(payload_out),&restored,&loaded)==0);
    assert(restored.generation==2&&loaded==1);
    puts("SANAD_CONTINUITY_STORE_TESTS: PASS");
    return 0;
}
