#include "../sanad_peer_protocol.h"
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

static sanad_peer_member member(uint64_t id,uint64_t incarnation,uint32_t flags) {
    sanad_peer_member m={id,incarnation,0,4096,2048,flags|SANAD_PEER_F_ACTIVE}; return m;
}
int main(void) {
    const char payload[]="SANAD distributed record";
    uint8_t wire[128],decoded[64]; size_t wire_len=0;
    sanad_peer_message src={SANAD_PEER_MSG_APPEND,0,91,1,2,7,42,(uint32_t)(sizeof(payload)-1),0},dst;
    assert(sanad_peer_message_encode(&src,payload,wire,sizeof(wire),&wire_len)==0);
    assert(sanad_peer_message_decode(wire,wire_len,&dst,decoded,sizeof(decoded))==0);
    assert(dst.request_id==91&&dst.sender_id==1&&dst.sequence==42);
    assert(dst.payload_length==sizeof(payload)-1&&memcmp(payload,decoded,sizeof(payload)-1)==0);
    wire[wire_len-1]^=1; assert(sanad_peer_message_decode(wire,wire_len,&dst,decoded,sizeof(decoded))==-3);
    wire[wire_len-1]^=1; wire[0]^=1; assert(sanad_peer_message_decode(wire,wire_len,&dst,decoded,sizeof(decoded))==-1);

    sanad_peer_membership m; assert(sanad_peer_membership_init(&m,1,1)==0);
    sanad_peer_member p2=member(2,1,SANAD_PEER_F_VOTER|SANAD_PEER_F_STORAGE);
    sanad_peer_member p3=member(3,1,SANAD_PEER_F_VOTER|SANAD_PEER_F_STORAGE);
    assert(sanad_peer_membership_upsert(&m,&p2)==0);
    assert(sanad_peer_membership_upsert(&m,&p3)==0);
    assert(sanad_peer_membership_quorum(&m)==2);
    sanad_peer_replication r;
    assert(sanad_peer_replication_begin(&r,&m,77,1,0x12345678,2)==0);
    assert(!sanad_peer_replication_can_commit(&r,&m));
    assert(sanad_peer_replication_ack(&r,&m,2,1)==0);
    assert(sanad_peer_replication_ack(&r,&m,2,1)==0); /* duplicate is idempotent */
    assert(!sanad_peer_replication_can_commit(&r,&m));
    assert(sanad_peer_replication_ack(&r,&m,3,1)==0);
    assert(sanad_peer_replication_can_commit(&r,&m));
    assert(sanad_peer_replication_commit(&r,&m)==0);
    assert(sanad_peer_replication_ack(&r,&m,2,1)==-1);

    /* Storage-only nodes count for durability, never for voter quorum. */
    sanad_peer_membership m2; assert(sanad_peer_membership_init(&m2,10,1)==0);
    sanad_peer_member voter=member(11,4,SANAD_PEER_F_VOTER);
    sanad_peer_member storage=member(12,7,SANAD_PEER_F_STORAGE);
    assert(sanad_peer_membership_upsert(&m2,&voter)==0);
    assert(sanad_peer_membership_upsert(&m2,&storage)==0);
    assert(sanad_peer_replication_begin(&r,&m2,88,1,9,1)==0);
    assert(sanad_peer_replication_ack(&r,&m2,12,7)==0);
    assert(!sanad_peer_replication_can_commit(&r,&m2));
    assert(sanad_peer_replication_ack(&r,&m2,11,4)==0);
    assert(sanad_peer_replication_can_commit(&r,&m2));

    /* Membership changes invalidate the in-flight snapshot, not its peer indexes. */
    assert(sanad_peer_replication_begin(&r,&m,99,1,3,1)==0);
    assert(sanad_peer_membership_remove(&m,2)==0);
    assert(!sanad_peer_replication_can_commit(&r,&m));
    assert(sanad_peer_replication_ack(&r,&m,3,1)==-3);

    /* Stale incarnation, duplicate IDs with changed incarnation, and invalid inputs. */
    sanad_peer_member stale_voter=member(11,3,SANAD_PEER_F_VOTER);
    assert(sanad_peer_membership_upsert(&m2,&stale_voter)==-3);
    sanad_peer_member changed=member(11,4,SANAD_PEER_F_STORAGE);
    assert(sanad_peer_membership_upsert(&m2,&changed)==-4);
    assert(sanad_peer_membership_upsert(&m2,&storage)==0);
    assert(sanad_peer_membership_upsert(&m2,&storage)==0);
    assert(sanad_peer_replication_begin(&r,&m2,1,1,0,0)==0);
    assert(sanad_peer_replication_ack(&r,&m2,11,3)==-4);
    assert(sanad_peer_replication_ack(&r,&m2,10,1)==0); /* local voter identity is in snapshot */
    assert(sanad_peer_membership_remove(&m2,10)==-1);
    assert(sanad_peer_membership_init(&m2,0,1)==-1);
    assert(sanad_peer_membership_init(&m2,1,0)==-1);
    puts("SANAD_PEER_PROTOCOL_TESTS: PASS"); return 0;
}
