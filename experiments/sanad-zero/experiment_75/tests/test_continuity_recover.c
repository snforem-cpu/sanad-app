#include "../sanad_continuity_recover.h"
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

typedef struct {
    uint8_t slot[2][SANAD_CONTINUITY_MAX_CAPSULE_SIZE];
    size_t length[2];
    uint64_t applied[4];
    uint32_t applied_count;
} recovery_media;

static int read_slot(void *opaque, unsigned slot, uint8_t *out,
                     size_t capacity, size_t *length) {
    recovery_media *media = (recovery_media *)opaque;
    if (slot > 1 || media->length[slot] > capacity) return -1;
    *length = media->length[slot];
    if (*length) memcpy(out, media->slot[slot], *length);
    return 0;
}
static int write_slot(void *opaque, unsigned slot, const uint8_t *data,
                      size_t length) {
    recovery_media *media = (recovery_media *)opaque;
    if (slot > 1 || length > sizeof(media->slot[slot])) return -1;
    memcpy(media->slot[slot], data, length);
    media->length[slot] = length;
    return 0;
}
static int sync_slot(void *opaque, unsigned slot) {
    (void)opaque;
    return slot < 2 ? 0 : -1;
}
static int apply(void *opaque, const sanad_continuity_event *event) {
    recovery_media *media = (recovery_media *)opaque;
    for (uint32_t i = 0; i < media->applied_count; ++i) {
        if (media->applied[i] == event->operation_id) return 0;
    }
    assert(media->applied_count < 4);
    media->applied[media->applied_count++] = event->operation_id;
    return 0;
}

int main(void) {
    static recovery_media media;
    sanad_continuity_backend backend = {
        &media, read_slot, write_slot, sync_slot
    };
    const uint8_t state[] = "recovered-application-state";
    const uint8_t payload[] = "restore-and-apply";
    sanad_continuity_event event = {31, 7001, 1, sizeof(payload)-1, payload};
    sanad_continuity_view capsule = {9, 30, sizeof(state)-1, 1, state, &event};
    unsigned committed = 99, loaded = 99;
    uint8_t state_out[128], payload_out[128];
    sanad_continuity_event events_out[4];
    sanad_continuity_recovery_report report;
    uint64_t generation = 0;

    assert(sanad_continuity_store_commit(&backend, &capsule, &committed) == 0);
    assert(sanad_continuity_recover(&backend, state_out, sizeof(state_out),
        events_out, payload_out, sizeof(payload_out), apply, &media, &report,
        &generation, &loaded) == 0);
    assert(generation == 9 && loaded == committed);
    assert(memcmp(state_out, state, sizeof(state)-1) == 0);
    assert(report.replayed_count == 1 && report.last_sequence == 31);
    assert(media.applied_count == 1);
    puts("SANAD_CONTINUITY_END_TO_END_RECOVERY_TESTS: PASS");
    return 0;
}
