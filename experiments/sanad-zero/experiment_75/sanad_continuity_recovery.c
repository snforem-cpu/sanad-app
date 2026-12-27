#include "sanad_continuity_recovery.h"

static int valid_event(const sanad_continuity_event *event,
                       uint64_t previous_sequence) {
    return event && event->sequence > previous_sequence &&
           event->operation_id != 0 && event->type != 0 &&
           event->payload_length <= SANAD_CONTINUITY_MAX_EVENT_PAYLOAD &&
           (!event->payload_length || event->payload != NULL);
}

int sanad_continuity_replay(const sanad_continuity_view *view,
                            sanad_continuity_apply_fn apply,
                            void *context,
                            sanad_continuity_recovery_report *report) {
    sanad_continuity_recovery_report local = {0, 0, 0};
    uint64_t previous_sequence;

    if (!view || !apply || !report ||
        view->generation == 0 ||
        view->state_length > SANAD_CONTINUITY_MAX_STATE ||
        view->event_count > SANAD_CONTINUITY_MAX_EVENTS ||
        (view->state_length && !view->state) ||
        (view->event_count && !view->events)) {
        return -1;
    }

    previous_sequence = view->checkpoint_sequence;
    local.last_sequence = previous_sequence;

    for (uint32_t i = 0; i < view->event_count; ++i) {
        const sanad_continuity_event *event = &view->events[i];

        if (!valid_event(event, previous_sequence)) {
            *report = local;
            return -1;
        }

        for (uint32_t j = 0; j < i; ++j) {
            if (view->events[j].operation_id == event->operation_id) {
                *report = local;
                return -2;
            }
        }

        if (apply(context, event) != 0) {
            local.failed_sequence = event->sequence;
            *report = local;
            return -3;
        }

        local.replayed_count++;
        local.last_sequence = event->sequence;
        previous_sequence = event->sequence;
    }

    *report = local;
    return 0;
}
