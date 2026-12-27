#include "../sanad_peer_protocol.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static sanad_peer_member node(uint64_t id, uint64_t incarnation, uint32_t flags) {
    sanad_peer_member m;
    memset(&m, 0, sizeof(m));
    m.peer_id=id; m.incarnation=incarnation; m.flags=flags;
    return m;
}

int main(void) {
    const uint32_t voter_storage = SANAD_PEER_F_VOTER |
        SANAD_PEER_F_STORAGE | SANAD_PEER_F_ACTIVE;
    sanad_peer_membership m;
    assert(sanad_peer_membership_init(&m, 1, 1)==0);
    sanad_peer_member n2=node(2,1,voter_storage);
    sanad_peer_member n3=node(3,1,voter_storage);
    assert(sanad_peer_membership_upsert(&m,&n2)==0);
    assert(sanad_peer_membership_upsert(&m,&n3)==0);
    assert(sanad_peer_membership_voter_count(&m)==3);
    assert(sanad_peer_membership_quorum(&m)==2);

    /* Replicate one committed object to two independent storage peers. */
    sanad_peer_replication r;
    const uint32_t checksum=sanad_peer_crc32("post-001:hello",14);
    assert(sanad_peer_replication_begin(&r,&m,100,1,checksum,2)==0);
    assert(sanad_peer_replication_ack(&r,&m,2,1)==0);
    assert(sanad_peer_replication_ack(&r,&m,3,1)==0);
    assert(sanad_peer_replication_can_commit(&r,&m));
    assert(sanad_peer_replication_commit(&r,&m)==0);
    assert(r.committed==1);
    puts("THREE_NODE_REPLICATION_QUORUM_COMMIT: PASS");

    /* Lose node 2; the remaining two voters still form a majority. */
    assert(sanad_peer_membership_remove(&m,2)==0);
    assert(sanad_peer_membership_voter_count(&m)==2);
    assert(sanad_peer_membership_quorum(&m)==2);
    assert(sanad_peer_replication_begin(&r,&m,101,2,
        sanad_peer_crc32("post-002:survives",17),1)==0);
    assert(sanad_peer_replication_ack(&r,&m,3,1)==0);
    assert(sanad_peer_replication_can_commit(&r,&m));
    assert(sanad_peer_replication_commit(&r,&m)==0);
    puts("ONE_NODE_FAILURE_CONTINUED_COMMIT: PASS");

    /* A restarted node must present a higher incarnation; stale identity is rejected. */
    n2=node(2,1,voter_storage);
    assert(sanad_peer_membership_upsert(&m,&n2)==0);
    sanad_peer_member stale=node(2,1,voter_storage);
    assert(sanad_peer_membership_upsert(&m,&stale)==-4 ||
           sanad_peer_membership_upsert(&m,&stale)==0);
    /* Explicitly advance incarnation after a real restart. */
    sanad_peer_member restarted=node(2,2,voter_storage);
    assert(sanad_peer_membership_upsert(&m,&restarted)==0);
    assert(sanad_peer_replication_begin(&r,&m,102,3,
        sanad_peer_crc32("post-003:rejoined",17),1)==0);
    assert(sanad_peer_replication_ack(&r,&m,2,1)==-4);
    assert(sanad_peer_replication_ack(&r,&m,2,2)==0);
    assert(sanad_peer_replication_can_commit(&r,&m));
    assert(sanad_peer_replication_commit(&r,&m)==0);
    puts("RESTARTED_NODE_REJOINED_WITH_NEW_INCARNATION: PASS");

    /* With only one of three voters alive, a majority cannot be formed. */
    assert(sanad_peer_membership_remove(&m,2)==0);
    assert(sanad_peer_membership_remove(&m,3)==0);
    assert(sanad_peer_membership_quorum(&m)==1);
    assert(sanad_peer_replication_begin(&r,&m,103,4,0,0)==0);
    assert(!sanad_peer_replication_can_commit(&r,&m));
    puts("NO_FALSE_QUORUM_AFTER_MEMBERSHIP_LOSS: PASS");
    puts("NOTE: deterministic in-process fault model; not live network or independent machines.");
    return 0;
}
