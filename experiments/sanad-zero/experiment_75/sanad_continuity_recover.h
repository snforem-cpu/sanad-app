#ifndef SANAD_CONTINUITY_RECOVER_H
#define SANAD_CONTINUITY_RECOVER_H

#include "sanad_continuity_recovery.h"
#include "sanad_continuity_store.h"

/* Loads the newest valid slot, restores its state/events, then replays events.
 * Returns -10 if storage restoration fails; otherwise returns the replay status.
 * On success, loaded_generation and loaded_slot identify the recovered capsule.
 */
int sanad_continuity_recover(const sanad_continuity_backend *backend,
                             uint8_t *state_output, size_t state_capacity,
                             sanad_continuity_event *events_output,
                             uint8_t *payload_storage, size_t payload_capacity,
                             sanad_continuity_apply_fn apply, void *apply_context,
                             sanad_continuity_recovery_report *report,
                             uint64_t *loaded_generation,
                             unsigned *loaded_slot);

#endif
