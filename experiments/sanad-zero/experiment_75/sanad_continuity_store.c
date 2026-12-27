#include "sanad_continuity_store.h"
#include <string.h>

static int decode_slot(const sanad_continuity_backend *b, unsigned slot,
                       uint8_t *raw, size_t *raw_len,
                       uint8_t *state, sanad_continuity_event *events,
                       uint8_t *payload, sanad_continuity_view *view) {
    size_t n=0;
    if(b->read_slot(b->context,slot,raw,SANAD_CONTINUITY_MAX_CAPSULE_SIZE,&n)!=0 ||
       n==0 || n>SANAD_CONTINUITY_MAX_CAPSULE_SIZE) return -1;
    if(sanad_continuity_open(raw,n,state,SANAD_CONTINUITY_MAX_STATE,
       events,payload,SANAD_CONTINUITY_MAX_EVENTS*SANAD_CONTINUITY_MAX_EVENT_PAYLOAD,view)!=0) return -1;
    *raw_len=n;
    return 0;
}

int sanad_continuity_store_commit(const sanad_continuity_backend *b,
                                  const sanad_continuity_view *view,
                                  unsigned *committed_slot) {
    static uint8_t encoded[SANAD_CONTINUITY_MAX_CAPSULE_SIZE];
    static uint8_t verify[SANAD_CONTINUITY_MAX_CAPSULE_SIZE];
    static uint8_t scratch_state[SANAD_CONTINUITY_MAX_STATE];
    static uint8_t scratch_payload[SANAD_CONTINUITY_MAX_EVENTS*SANAD_CONTINUITY_MAX_EVENT_PAYLOAD];
    static sanad_continuity_event scratch_events[SANAD_CONTINUITY_MAX_EVENTS];
    static uint8_t raw0[SANAD_CONTINUITY_MAX_CAPSULE_SIZE];
    static uint8_t raw1[SANAD_CONTINUITY_MAX_CAPSULE_SIZE];
    size_t encoded_len=0,n0=0,n1=0;
    sanad_continuity_view v0,v1;
    int valid0,valid1;
    unsigned target;
    if(!b||!b->read_slot||!b->write_slot||!b->sync||!view||!committed_slot) return -1;
    if(sanad_continuity_seal(view,encoded,sizeof(encoded),&encoded_len)!=0) return -2;
    valid0=decode_slot(b,0,raw0,&n0,scratch_state,scratch_events,scratch_payload,&v0)==0;
    valid1=decode_slot(b,1,raw1,&n1,scratch_state,scratch_events,scratch_payload,&v1)==0;
    if(valid0&&v0.generation>=view->generation) return -3;
    if(valid1&&v1.generation>=view->generation) return -3;
    if(!valid0) target=0;
    else if(!valid1) target=1;
    else target=(v0.generation<=v1.generation)?0u:1u;
    if(b->write_slot(b->context,target,encoded,encoded_len)!=0) return -4;
    if(b->sync(b->context,target)!=0) return -5;
    size_t verify_len=0;
    if(b->read_slot(b->context,target,verify,sizeof(verify),&verify_len)!=0 ||
       verify_len!=encoded_len || memcmp(verify,encoded,encoded_len)!=0) return -6;
    sanad_continuity_view check;
    if(sanad_continuity_open(verify,verify_len,scratch_state,sizeof(scratch_state),
       scratch_events,scratch_payload,sizeof(scratch_payload),&check)!=0 ||
       check.generation!=view->generation) return -7;
    *committed_slot=target;
    return 0;
}

int sanad_continuity_store_load(const sanad_continuity_backend *b,
                                uint8_t *state_output,size_t state_capacity,
                                sanad_continuity_event *events_output,
                                uint8_t *payload_storage,size_t payload_capacity,
                                sanad_continuity_view *view,unsigned *loaded_slot) {
    static uint8_t raw0[SANAD_CONTINUITY_MAX_CAPSULE_SIZE];
    static uint8_t raw1[SANAD_CONTINUITY_MAX_CAPSULE_SIZE];
    static uint8_t state0[SANAD_CONTINUITY_MAX_STATE],state1[SANAD_CONTINUITY_MAX_STATE];
    static uint8_t payload0[SANAD_CONTINUITY_MAX_EVENTS*SANAD_CONTINUITY_MAX_EVENT_PAYLOAD];
    static uint8_t payload1[SANAD_CONTINUITY_MAX_EVENTS*SANAD_CONTINUITY_MAX_EVENT_PAYLOAD];
    static sanad_continuity_event events0[SANAD_CONTINUITY_MAX_EVENTS],events1[SANAD_CONTINUITY_MAX_EVENTS];
    size_t n0=0,n1=0;
    sanad_continuity_view v0,v1;
    int ok0,ok1;
    unsigned chosen;
    if(!b||!b->read_slot||!state_output||!events_output||!payload_storage||!view||!loaded_slot) return -1;
    ok0=decode_slot(b,0,raw0,&n0,state0,events0,payload0,&v0)==0;
    ok1=decode_slot(b,1,raw1,&n1,state1,events1,payload1,&v1)==0;
    if(!ok0&&!ok1) return -2;
    chosen=(ok1&&(!ok0||v1.generation>v0.generation))?1u:0u;
    const uint8_t *raw=chosen?raw1:raw0;
    size_t raw_len=chosen?n1:n0;
    int rc=sanad_continuity_open(raw,raw_len,state_output,state_capacity,events_output,
                                 payload_storage,payload_capacity,view);
    if(rc!=0) return -3;
    *loaded_slot=chosen;
    return 0;
}
