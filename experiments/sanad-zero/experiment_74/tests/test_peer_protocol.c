#include "../sanad_peer_protocol.h"
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

int main(void) {
    const char payload[]="SANAD distributed record";
    uint8_t wire[128], decoded[64]; size_t wire_len=0;
    sanad_peer_message src={SANAD_PEER_MSG_APPEND,0,91,1,2,7,42,
        (uint32_t)(sizeof(payload)-1),0}, dst;
    assert(sanad_peer_message_encode(&src,payload,wire,sizeof(wire),&wire_len)==0);
    assert(sanad_peer_message_decode(wire,wire_len,&dst,decoded,sizeof(decoded))==0);
    assert(dst.request_id==91 && dst.sender_id==1 && dst.sequence==42);
    assert(dst.payload_length==sizeof(payload)-1);
    assert(memcmp(payload,decoded,sizeof(payload)-1)==0);
    wire[wire_len-1]^=1;
    assert(sanad_peer_message_decode(wire,wire_len,&dst,decoded,sizeof(decoded))==-3);

    sanad_peer_membership m;
    assert(sanad_peer_membership_init(&m,1,1)==0);
    sanad_peer_member p2={2,1,0,1000,900,SANAD_PEER_F_VOTER|SANAD_PEER_F_STORAGE|SANAD_PEER_F_ACTIVE};
    sanad_peer_member p3={3,1,0,1000,800,SANAD_PEER_F_VOTER|SANAD_PEER_F_STORAGE|SANAD_PEER_F_ACTIVE};
    assert(sanad_peer_membership_upsert(&m,&p2)==0);
    assert(sanad_peer_membership_upsert(&m,&p3)==0);
    assert(sanad_peer_membership_quorum(&m)==2);
    sanad_peer_replication r;
    assert(sanad_peer_replication_begin(&r,77,1,0x12345678,2)==0);
    assert(sanad_peer_replication_can_commit(&r,&m)==0);
    assert(sanad_peer_replication_ack(&r,&m,2)==0);
    assert(sanad_peer_replication_can_commit(&r,&m)==0);
    assert(sanad_peer_replication_ack(&r,&m,3)==0);
    assert(sanad_peer_replication_can_commit(&r,&m)==1);
    assert(sanad_peer_replication_commit(&r,&m)==0);
    assert(sanad_peer_replication_ack(&r,&m,2)==-1);
    assert(sanad_peer_membership_remove(&m,3)==0);
    assert(sanad_peer_membership_quorum(&m)==2);
    puts("SANAD_PEER_PROTOCOL_TESTS: PASS");
    return 0;
}
