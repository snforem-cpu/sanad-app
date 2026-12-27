#include "sanad_continuity_recover.h"

int sanad_continuity_recover(const sanad_continuity_backend *backend,
                             uint8_t *state_output, size_t state_capacity,
                             sanad_continuity_event *events_output,
                             uint8_t *payload_storage, size_t payload_capacity,
                             sanad_continuity_apply_fn apply, void *apply_context,
                             sanad_continuity_recovery_report *report,
                             uint64_t *loaded_generation,
                             unsigned *loaded_slot) {
    sanad_continuity_view restored;
    unsigned slot = 0;
    int rc;

    if (!backend || !state_output || !events_output || !payload_storage ||
        !apply || !report || !loaded_generation || !loaded_slot) {
        return -1;
    }

    rc = sanad_continuity_store_load(backend, state_output, state_capacity,
                                     events_output, payload_storage,
                                     payload_capacity, &restored, &slot);
    if (rc != 0) {
        return -10;
    }

    rc = sanad_continuity_replay(&restored, apply, apply_context, report);
    if (rc != 0) {
        return rc;
    }

    *loaded_generation = restored.generation;
    *loaded_slot = slot;
    return 0;
}
