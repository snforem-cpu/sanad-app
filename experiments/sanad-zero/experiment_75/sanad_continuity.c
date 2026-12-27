#include "sanad_continuity.h"
#include <string.h>

#define EVENT_FIXED_SIZE SANAD_CONTINUITY_EVENT_HEADER_SIZE

static void put32(uint8_t *p, uint32_t v) {
    p[0]=(uint8_t)v; p[1]=(uint8_t)(v>>8); p[2]=(uint8_t)(v>>16); p[3]=(uint8_t)(v>>24);
}
static void put64(uint8_t *p, uint64_t v) {
    put32(p,(uint32_t)v); put32(p+4,(uint32_t)(v>>32));
}
static uint32_t get32(const uint8_t *p) {
    return (uint32_t)p[0]|((uint32_t)p[1]<<8)|((uint32_t)p[2]<<16)|((uint32_t)p[3]<<24);
}
static uint64_t get64(const uint8_t *p) {
    return (uint64_t)get32(p)|((uint64_t)get32(p+4)<<32);
}
uint32_t sanad_continuity_crc32(const void *data,size_t length) {
    const uint8_t *p=(const uint8_t *)data;
    uint32_t crc=0xFFFFFFFFu;
    if(!p&&length) return 0;
    for(size_t i=0;i<length;i++) {
        crc^=p[i];
        for(uint32_t b=0;b<8;b++)
            crc=(crc>>1)^((0u-(crc&1u))&0xEDB88320u);
    }
    return ~crc;
}
static int valid_view(const sanad_continuity_view *v) {
    if(!v||!v->generation||v->state_length>SANAD_CONTINUITY_MAX_STATE||
       v->event_count>SANAD_CONTINUITY_MAX_EVENTS||
       (v->state_length&&!v->state)||(v->event_count&&!v->events)) return 0;
    uint64_t previous=v->checkpoint_sequence;
    for(uint32_t i=0;i<v->event_count;i++) {
        const sanad_continuity_event *e=&v->events[i];
        if(!e->sequence||e->sequence<=previous||!e->operation_id||!e->type||
           e->payload_length>SANAD_CONTINUITY_MAX_EVENT_PAYLOAD||
           (e->payload_length&&!e->payload)) return 0;
        previous=e->sequence;
    }
    return 1;
}
size_t sanad_continuity_encoded_size(const sanad_continuity_view *v) {
    if(!valid_view(v)) return 0;
    size_t total=SANAD_CONTINUITY_HEADER_SIZE+(size_t)v->state_length;
    for(uint32_t i=0;i<v->event_count;i++) {
        size_t add=EVENT_FIXED_SIZE+(size_t)v->events[i].payload_length;
        if(total>SIZE_MAX-add) return 0;
        total+=add;
    }
    return total;
}
int sanad_continuity_seal(const sanad_continuity_view *v,uint8_t *out,size_t cap,size_t *out_len) {
    size_t need=sanad_continuity_encoded_size(v);
    if(!need||!out||!out_len||cap<need) return -1;
    memset(out,0,SANAD_CONTINUITY_HEADER_SIZE);
    put32(out,SANAD_CONTINUITY_MAGIC); put32(out+4,SANAD_CONTINUITY_VERSION);
    put64(out+8,v->generation); put64(out+16,v->checkpoint_sequence);
    put32(out+24,v->state_length); put32(out+28,v->event_count);
    put32(out+32,(uint32_t)(need-SANAD_CONTINUITY_HEADER_SIZE));
    put32(out+36,sanad_continuity_crc32(v->state,v->state_length));
    put32(out+40,0); put32(out+44,0);
    put32(out+40,sanad_continuity_crc32(out,40));
    size_t offset=SANAD_CONTINUITY_HEADER_SIZE;
    if(v->state_length) { memcpy(out+offset,v->state,v->state_length); offset+=v->state_length; }
    for(uint32_t i=0;i<v->event_count;i++) {
        const sanad_continuity_event *e=&v->events[i];
        put64(out+offset,e->sequence); put64(out+offset+8,e->operation_id);
        put32(out+offset+16,e->type); put32(out+offset+20,e->payload_length);
        offset+=EVENT_FIXED_SIZE;
        if(e->payload_length) { memcpy(out+offset,e->payload,e->payload_length); offset+=e->payload_length; }
    }
    put32(out+44,sanad_continuity_crc32(out+SANAD_CONTINUITY_HEADER_SIZE,offset-SANAD_CONTINUITY_HEADER_SIZE));\n    *out_len=offset; return 0;
}
int sanad_continuity_open(const uint8_t *in,size_t len,uint8_t *state_out,size_t state_cap,
                          sanad_continuity_event *events_out,uint8_t *payload_store,size_t payload_cap,
                          sanad_continuity_view *view) {
    if(!in||!view||len<SANAD_CONTINUITY_HEADER_SIZE||
       get32(in)!=SANAD_CONTINUITY_MAGIC||get32(in+4)!=SANAD_CONTINUITY_VERSION||
       get32(in+40)!=sanad_continuity_crc32(in,40)) return -1;
    uint32_t state_len=get32(in+24),count=get32(in+28),body_len=get32(in+32);
    if(state_len>SANAD_CONTINUITY_MAX_STATE||count>SANAD_CONTINUITY_MAX_EVENTS||
       (size_t)body_len!=len-SANAD_CONTINUITY_HEADER_SIZE||state_len>body_len||
       state_len>state_cap||(state_len&&!state_out)||(count&&!events_out)) return -2;
    if(get32(in+44)!=sanad_continuity_crc32(in+SANAD_CONTINUITY_HEADER_SIZE,body_len)) return -7;\n    if(get32(in+36)!=sanad_continuity_crc32(in+SANAD_CONTINUITY_HEADER_SIZE,state_len)) return -3;
    uint64_t generation=get64(in+8),checkpoint=get64(in+16),previous=checkpoint;
    if(!generation) return -2;
    size_t offset=SANAD_CONTINUITY_HEADER_SIZE+(size_t)state_len;
    size_t payload_used=0;
    for(uint32_t i=0;i<count;i++) {
        if(offset>len||len-offset<EVENT_FIXED_SIZE) return -4;
        uint64_t seq=get64(in+offset),op=get64(in+offset+8);
        uint32_t type=get32(in+offset+16),n=get32(in+offset+20);
        offset+=EVENT_FIXED_SIZE;
        if(!seq||seq<=previous||!op||!type||n>SANAD_CONTINUITY_MAX_EVENT_PAYLOAD||
           n>len-offset||n>payload_cap-payload_used||(n&&!payload_store)) return -5;
        events_out[i].sequence=seq; events_out[i].operation_id=op;
        events_out[i].type=type; events_out[i].payload_length=n;
        events_out[i].payload=n?payload_store+payload_used:NULL;
        if(n) { memcpy(payload_store+payload_used,in+offset,n); payload_used+=n; }
        offset+=n; previous=seq;
    }
    if(offset!=len) return -6;
    if(state_len) memcpy(state_out,in+SANAD_CONTINUITY_HEADER_SIZE,state_len);
    view->generation=generation; view->checkpoint_sequence=checkpoint;
    view->state_length=state_len; view->event_count=count;
    view->state=state_out; view->events=events_out;
    return 0;
}
int sanad_continuity_choose_slot(const uint8_t *a,size_t alen,const uint8_t *b,size_t blen,
                                 int *selected,uint64_t *generation) {
    uint64_t ga=0,gb=0;
    int va=a&&alen>=SANAD_CONTINUITY_HEADER_SIZE&&get32(a)==SANAD_CONTINUITY_MAGIC&&
        get32(a+4)==SANAD_CONTINUITY_VERSION&&get32(a+40)==sanad_continuity_crc32(a,40);
    int vb=b&&blen>=SANAD_CONTINUITY_HEADER_SIZE&&get32(b)==SANAD_CONTINUITY_MAGIC&&
        get32(b+4)==SANAD_CONTINUITY_VERSION&&get32(b+40)==sanad_continuity_crc32(b,40);
    if(va) ga=get64(a+8);\n    if(vb) gb=get64(b+8);
    if(!selected||!generation||(!va&&!vb)||(!ga&&!gb)) return -1;
    *selected=(vb&&(!va||gb>ga))?1:0;
    *generation=*selected?gb:ga;
    return 0;
}
