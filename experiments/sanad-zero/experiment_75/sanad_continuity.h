#ifndef SANAD_CONTINUITY_H
#define SANAD_CONTINUITY_H

#include <stddef.h>
#include <stdint.h>

#define SANAD_CONTINUITY_MAGIC 0x534E4341u
#define SANAD_CONTINUITY_VERSION 1u
#define SANAD_CONTINUITY_MAX_STATE 65536u
#define SANAD_CONTINUITY_MAX_EVENTS 128u
#define SANAD_CONTINUITY_MAX_EVENT_PAYLOAD 512u
#define SANAD_CONTINUITY_HEADER_SIZE 48u
#define SANAD_CONTINUITY_EVENT_HEADER_SIZE 24u

typedef struct {
    uint64_t sequence;
    uint64_t operation_id;
    uint32_t type;
    uint32_t payload_length;
    const uint8_t *payload;
} sanad_continuity_event;

typedef struct {
    uint64_t generation;
    uint64_t checkpoint_sequence;
    uint32_t state_length;
    uint32_t event_count;
    const uint8_t *state;
    const sanad_continuity_event *events;
} sanad_continuity_view;

uint32_t sanad_continuity_crc32(const void *data, size_t length);
size_t sanad_continuity_encoded_size(const sanad_continuity_view *view);
int sanad_continuity_seal(const sanad_continuity_view *view, uint8_t *output,
                          size_t output_capacity, size_t *output_length);
int sanad_continuity_open(const uint8_t *input, size_t input_length,
                          uint8_t *state_output, size_t state_capacity,
                          sanad_continuity_event *events_output,
                          uint8_t *event_payload_storage, size_t event_payload_capacity,
                          sanad_continuity_view *view);
int sanad_continuity_choose_slot(const uint8_t *slot_a, size_t slot_a_length,
                                 const uint8_t *slot_b, size_t slot_b_length,
                                 int *selected_slot, uint64_t *generation);
#endif
