#ifndef SANAD_CONTINUITY_RECOVERY_H
#define SANAD_CONTINUITY_RECOVERY_H

#include "sanad_continuity.h"

/*
 * Replay is at-least-once. The application callback MUST make each operation
 * idempotent using event->operation_id. Exactly-once effects require the
 * application's state change and deduplication record to commit atomically.
 */
typedef int (*sanad_continuity_apply_fn)(void *context,
                                         const sanad_continuity_event *event);

typedef struct {
    uint32_t replayed_count;
    uint64_t last_sequence;
    uint64_t failed_sequence;
} sanad_continuity_recovery_report;

/* Returns 0 on complete replay, -1 for invalid arguments/view,
 * -2 for duplicate operation IDs, and -3 if the callback rejects an event.
 */
int sanad_continuity_replay(const sanad_continuity_view *view,
                            sanad_continuity_apply_fn apply,
                            void *context,
                            sanad_continuity_recovery_report *report);

#endif
