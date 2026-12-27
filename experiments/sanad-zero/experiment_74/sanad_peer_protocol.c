#include "sanad_peer_protocol.h"
#include <string.h>

#define WIRE_HEADER_SIZE 68u

static void put32(uint8_t *p, uint32_t v) {
    p[0]=(uint8_t)v; p[1]=(uint8_t)(v>>8); p[2]=(uint8_t)(v>>16); p[3]=(uint8_t)(v>>24);
}
static void put64(uint8_t *p, uint64_t v) { put32(p,(uint32_t)v); put32(p+4,(uint32_t)(v>>32)); }
static uint32_t get32(const uint8_t *p) {
    return (uint32_t)p[0]|((uint32_t)p[1]<<8)|((uint32_t)p[2]<<16)|((uint32_t)p[3]<<24);
}
static uint64_t get64(const uint8_t *p) { return (uint64_t)get32(p)|((uint64_t)get32(p+4)<<32); }

uint32_t sanad_peer_crc32(const void *data,size_t length) {
    const uint8_t *p=(const uint8_t *)data; uint32_t crc=0xFFFFFFFFu;
    if(!p && length) return 0;
    for(size_t i=0;i<length;i++){ crc^=p[i]; for(uint32_t b=0;b<8;b++) crc=(crc>>1)^((0u-(crc&1u))&0xEDB88320u); }
    return ~crc;
}
int sanad_peer_message_encode(const sanad_peer_message *m,const void *payload,uint8_t *out,size_t cap,size_t *out_len) {
    if(!m||!out||!out_len||(m->payload_length&&!payload)||m->payload_length>SANAD_PEER_MAX_PAYLOAD||
       cap<WIRE_HEADER_SIZE+(size_t)m->payload_length||m->type<SANAD_PEER_MSG_HELLO||m->type>SANAD_PEER_MSG_SNAPSHOT_ACK) return -1;
    put32(out,SANAD_PEER_PROTOCOL_MAGIC); put32(out+4,SANAD_PEER_PROTOCOL_VERSION);
    put32(out+8,m->type); put32(out+12,m->flags); put64(out+16,m->request_id);
    put64(out+24,m->sender_id); put64(out+32,m->recipient_id); put64(out+40,m->term);
    put64(out+48,m->sequence); put32(out+56,m->payload_length);
    put32(out+60,sanad_peer_crc32(payload,m->payload_length)); put32(out+64,sanad_peer_crc32(out,64));
    if(m->payload_length) memcpy(out+WIRE_HEADER_SIZE,payload,m->payload_length);
    *out_len=WIRE_HEADER_SIZE+(size_t)m->payload_length; return 0;
}
int sanad_peer_message_decode(const uint8_t *in,size_t len,sanad_peer_message *m,void *payload,size_t payload_cap) {
    if(!in||!m||len<WIRE_HEADER_SIZE||get32(in)!=SANAD_PEER_PROTOCOL_MAGIC||
       get32(in+4)!=SANAD_PEER_PROTOCOL_VERSION||get32(in+64)!=sanad_peer_crc32(in,64)) return -1;
    uint32_t n=get32(in+56),type=get32(in+8);
    if(n>SANAD_PEER_MAX_PAYLOAD||len!=WIRE_HEADER_SIZE+(size_t)n||
       type<SANAD_PEER_MSG_HELLO||type>SANAD_PEER_MSG_SNAPSHOT_ACK||n>payload_cap||(n&&!payload)) return -2;
    if(get32(in+60)!=sanad_peer_crc32(in+WIRE_HEADER_SIZE,n)) return -3;
    m->type=type; m->flags=get32(in+12); m->request_id=get64(in+16); m->sender_id=get64(in+24);
    m->recipient_id=get64(in+32); m->term=get64(in+40); m->sequence=get64(in+48);
    m->payload_length=n; m->payload_crc32=get32(in+60); if(n) memcpy(payload,in+WIRE_HEADER_SIZE,n); return 0;
}
static void recount(sanad_peer_membership *m) {
    m->configured_voters=0;
    for(uint32_t i=0;i<m->count;i++) if((m->members[i].flags&(SANAD_PEER_F_VOTER|SANAD_PEER_F_ACTIVE))==(SANAD_PEER_F_VOTER|SANAD_PEER_F_ACTIVE)) m->configured_voters++;
}
int sanad_peer_membership_init(sanad_peer_membership *m,uint64_t local,uint64_t term) {
    if(!m||!local||!term) return -1;
    memset(m,0,sizeof(*m)); m->local_peer_id=local; m->current_term=term; m->epoch=1;
    m->members[0]=(sanad_peer_member){local,1,0,0,0,SANAD_PEER_F_VOTER|SANAD_PEER_F_ACTIVE};
    m->count=1; recount(m); return 0;
}
int sanad_peer_membership_upsert(sanad_peer_membership *m,const sanad_peer_member *member) {
    if(!m||!member||!member->peer_id||!member->incarnation||!(member->flags&SANAD_PEER_F_ACTIVE)) return -1;
    uint32_t i;
    for(i=0;i<m->count;i++) if(m->members[i].peer_id==member->peer_id) break;
    if(i==m->count&&m->count>=SANAD_PEER_MAX_MEMBERS) return -2;
    if(i<m->count&&member->incarnation<m->members[i].incarnation) return -3;
    if(i<m->count&&member->incarnation==m->members[i].incarnation&&
       member->flags!=m->members[i].flags) return -4;
    if(i==m->count) m->count++;
    m->members[i]=*member; m->epoch++; if(!m->epoch) m->epoch=1; recount(m); return 0;
}
int sanad_peer_membership_remove(sanad_peer_membership *m,uint64_t id) {
    if(!m||!id||id==m->local_peer_id) return -1;
    uint32_t i; for(i=0;i<m->count;i++) if(m->members[i].peer_id==id) break;
    if(i==m->count) return -2;
    for(;i+1<m->count;i++) m->members[i]=m->members[i+1];
    memset(&m->members[--m->count],0,sizeof(m->members[0]));
    m->epoch++; if(!m->epoch) m->epoch=1; recount(m); return 0;
}
uint32_t sanad_peer_membership_voter_count(const sanad_peer_membership *m) { return m?m->configured_voters:0; }
uint32_t sanad_peer_membership_quorum(const sanad_peer_membership *m) {
    uint32_t n=sanad_peer_membership_voter_count(m); return n?(n/2u)+1u:0u;
}
int sanad_peer_replication_begin(sanad_peer_replication *r,const sanad_peer_membership *m,
                                 uint64_t id,uint64_t ver,uint32_t sum,uint32_t required) {
    if(!r||!m||!id||!ver||!m->epoch||!m->count||m->count>SANAD_PEER_MAX_MEMBERS||
       required>SANAD_PEER_MAX_MEMBERS||!sanad_peer_membership_quorum(m)) return -1;
    memset(r,0,sizeof(*r)); r->object_id=id; r->version=ver; r->checksum=sum;
    r->membership_epoch=m->epoch; r->required_storage_acks=required;
    r->voter_quorum=sanad_peer_membership_quorum(m); r->snapshot_count=m->count;
    for(uint32_t i=0;i<m->count;i++) {
        r->snapshot[i].peer_id=m->members[i].peer_id;
        r->snapshot[i].incarnation=m->members[i].incarnation;
        r->snapshot[i].flags=m->members[i].flags;
        if(m->members[i].peer_id==m->local_peer_id&&(m->members[i].flags&SANAD_PEER_F_VOTER))
            r->voter_ack_bitmap|=(1u<<i);
    }
    return 0;
}
int sanad_peer_replication_ack(sanad_peer_replication *r,const sanad_peer_membership *m,uint64_t id,uint64_t incarnation) {
    if(!r||!m||!id||!incarnation||r->committed) return -1;
    if(m->epoch!=r->membership_epoch) return -3;
    for(uint32_t i=0;i<r->snapshot_count;i++) if(r->snapshot[i].peer_id==id) {
        uint32_t flags=r->snapshot[i].flags;
        if(r->snapshot[i].incarnation!=incarnation) return -4;
        if(!(flags&SANAD_PEER_F_ACTIVE)||(!(flags&SANAD_PEER_F_STORAGE)&&!(flags&SANAD_PEER_F_VOTER))) return -2;
        if(flags&SANAD_PEER_F_VOTER) r->voter_ack_bitmap|=(1u<<i);
        if(flags&SANAD_PEER_F_STORAGE) r->storage_ack_bitmap|=(1u<<i);
        return 0;
    }
    return -2;
}
static uint32_t bit_count(uint32_t bits) {
    uint32_t n=0; while(bits){ n+=bits&1u; bits>>=1; } return n;
}
int sanad_peer_replication_can_commit(const sanad_peer_replication *r,const sanad_peer_membership *m) {
    if(!r||!m||r->committed||m->epoch!=r->membership_epoch||r->snapshot_count>SANAD_PEER_MAX_MEMBERS) return 0;
    uint32_t mask=r->snapshot_count==32u?UINT32_MAX:((1u<<r->snapshot_count)-1u);
    return bit_count(r->voter_ack_bitmap&mask)>=r->voter_quorum&&
           bit_count(r->storage_ack_bitmap&mask)>=r->required_storage_acks;
}
int sanad_peer_replication_commit(sanad_peer_replication *r,const sanad_peer_membership *m) {
    if(!r||!sanad_peer_replication_can_commit(r,m)) return -1;
    r->committed=1; return 0;
}
