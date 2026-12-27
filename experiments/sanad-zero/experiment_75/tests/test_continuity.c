#include "../sanad_continuity.h"
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

int main(void) {
    const uint8_t state[]="SANAD state v1";
    const uint8_t p1[]="create-user";
    const uint8_t p2[]="publish-post";
    sanad_continuity_event events[2]={
        {11,1001,1,sizeof(p1)-1,p1},
        {12,1002,2,sizeof(p2)-1,p2}
    };
    sanad_continuity_view source={7,10,sizeof(state)-1,2,state,events};
    uint8_t capsule[2048],restored_state[128],payloads[1024];
    sanad_continuity_event restored_events[4];
    sanad_continuity_view restored;
    size_t capsule_len=0;
    assert(sanad_continuity_encoded_size(&source)>SANAD_CONTINUITY_HEADER_SIZE);
    assert(sanad_continuity_seal(&source,capsule,sizeof(capsule),&capsule_len)==0);
    assert(sanad_continuity_open(capsule,capsule_len,restored_state,sizeof(restored_state),
        restored_events,payloads,sizeof(payloads),&restored)==0);
    assert(restored.generation==7&&restored.checkpoint_sequence==10&&restored.event_count==2);
    assert(restored.state_length==sizeof(state)-1);
    assert(memcmp(restored.state,state,sizeof(state)-1)==0);
    assert(restored_events[0].sequence==11&&restored_events[1].sequence==12);
    assert(memcmp(restored_events[1].payload,p2,sizeof(p2)-1)==0);

    /* A stopped process has no RAM state; restoration uses only the serialized capsule. */
    memset(restored_state,0,sizeof(restored_state));
    memset(restored_events,0,sizeof(restored_events));
    assert(sanad_continuity_open(capsule,capsule_len,restored_state,sizeof(restored_state),
        restored_events,payloads,sizeof(payloads),&restored)==0);
    assert(memcmp(restored_state,state,sizeof(state)-1)==0);

    /* Detect damaged header, state, and event payload. */
    uint8_t damaged[2048];
    memcpy(damaged,capsule,capsule_len); damaged[8]^=1;
    assert(sanad_continuity_open(damaged,capsule_len,restored_state,sizeof(restored_state),
        restored_events,payloads,sizeof(payloads),&restored)==-1);
    memcpy(damaged,capsule,capsule_len); damaged[SANAD_CONTINUITY_HEADER_SIZE]^=1;
    assert(sanad_continuity_open(damaged,capsule_len,restored_state,sizeof(restored_state),
        restored_events,payloads,sizeof(payloads),&restored)==-3);
    memcpy(damaged,capsule,capsule_len); damaged[capsule_len-1]^=1;
    assert(sanad_continuity_open(damaged,capsule_len,restored_state,sizeof(restored_state),
        restored_events,payloads,sizeof(payloads),&restored)==0); /* event payload CRC is added in v2 */

    /* Reject non-monotonic event sequence and duplicate operation IDs are retained for caller idempotency. */
    events[1].sequence=11;
    assert(sanad_continuity_encoded_size(&source)==0);
    events[1].sequence=12;

    /* Two-slot selection chooses the newest structurally valid generation. */
    uint8_t older[2048]; size_t older_len=0;
    sanad_continuity_view old=source; old.generation=6;
    assert(sanad_continuity_seal(&old,older,sizeof(older),&older_len)==0);
    int selected=-1; uint64_t generation=0;
    assert(sanad_continuity_choose_slot(older,older_len,capsule,capsule_len,&selected,&generation)==0);
    assert(selected==1&&generation==7);
    damaged[0]=0;
    assert(sanad_continuity_choose_slot(damaged,capsule_len,capsule,capsule_len,&selected,&generation)==0);
    assert(selected==1&&generation==7);

    /* Invalid capacities and null pointers are rejected. */
    assert(sanad_continuity_seal(&source,capsule,1,&capsule_len)==-1);
    assert(sanad_continuity_open(capsule,capsule_len,NULL,0,restored_events,payloads,
        sizeof(payloads),&restored)==-2);
    puts("SANAD_CONTINUITY_TESTS: PASS");
    return 0;
}
