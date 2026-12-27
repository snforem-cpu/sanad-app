#ifndef SANAD_CONTINUITY_STORE_H
#define SANAD_CONTINUITY_STORE_H
#include "sanad_continuity.h"

/* Backend contract: two independently addressable durable slots. */
typedef struct {
    void *context;
    int (*read_slot)(void *context, unsigned slot, uint8_t *buffer,
                     size_t capacity, size_t *length);
    int (*write_slot)(void *context, unsigned slot, const uint8_t *data,
                      size_t length);
    int (*sync)(void *context, unsigned slot);
} sanad_continuity_backend;

#define SANAD_CONTINUITY_MAX_CAPSULE_SIZE \
    (SANAD_CONTINUITY_HEADER_SIZE + SANAD_CONTINUITY_MAX_STATE + \
     SANAD_CONTINUITY_MAX_EVENTS * (SANAD_CONTINUITY_EVENT_HEADER_SIZE + SANAD_CONTINUITY_MAX_EVENT_PAYLOAD))

int sanad_continuity_store_commit(const sanad_continuity_backend *backend,
                                  const sanad_continuity_view *view,
                                  unsigned *committed_slot);
int sanad_continuity_store_load(const sanad_continuity_backend *backend,
                                uint8_t *state_output, size_t state_capacity,
                                sanad_continuity_event *events_output,
                                uint8_t *payload_storage, size_t payload_capacity,
                                sanad_continuity_view *view,
                                unsigned *loaded_slot);
#endif
