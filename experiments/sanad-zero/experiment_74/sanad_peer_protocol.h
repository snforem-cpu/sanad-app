#ifndef SANAD_PEER_PROTOCOL_H
#define SANAD_PEER_PROTOCOL_H

#include <stddef.h>
#include <stdint.h>

#define SANAD_PEER_PROTOCOL_MAGIC 0x534E5031u
#define SANAD_PEER_PROTOCOL_VERSION 1u
#define SANAD_PEER_MAX_MEMBERS 16u
#define SANAD_PEER_MAX_PAYLOAD 4096u
#define SANAD_PEER_REPLICATION_MIN 3u

#define SANAD_PEER_F_VOTER 0x01u
#define SANAD_PEER_F_STORAGE 0x02u
#define SANAD_PEER_F_EXECUTOR 0x04u
#define SANAD_PEER_F_ACTIVE 0x08u

typedef enum {
    SANAD_PEER_MSG_HELLO = 1,
    SANAD_PEER_MSG_HEARTBEAT = 2,
    SANAD_PEER_MSG_APPEND = 3,
    SANAD_PEER_MSG_APPEND_ACK = 4,
    SANAD_PEER_MSG_READ = 5,
    SANAD_PEER_MSG_READ_REPLY = 6,
    SANAD_PEER_MSG_SNAPSHOT = 7,
    SANAD_PEER_MSG_SNAPSHOT_ACK = 8
} sanad_peer_message_type;

typedef struct {
    uint32_t type;
    uint32_t flags;
    uint64_t request_id;
    uint64_t sender_id;
    uint64_t recipient_id;
    uint64_t term;
    uint64_t sequence;
    uint32_t payload_length;
    uint32_t payload_crc32;
} sanad_peer_message;

typedef struct {
    uint64_t peer_id;
    uint64_t incarnation;
    uint64_t last_seen;
    uint64_t capacity_bytes;
    uint64_t available_bytes;
    uint32_t flags;
} sanad_peer_member;

typedef struct {
    sanad_peer_member members[SANAD_PEER_MAX_MEMBERS];
    uint32_t count;
    uint32_t configured_voters;
    uint64_t local_peer_id;
    uint64_t current_term;
} sanad_peer_membership;

typedef struct {
    uint64_t object_id;
    uint64_t version;
    uint32_t checksum;
    uint32_t required_acks;
    uint32_t acknowledged_bitmap;
    uint32_t committed;
} sanad_peer_replication;

uint32_t sanad_peer_crc32(const void *data, size_t length);
int sanad_peer_message_encode(const sanad_peer_message *message,
                              const void *payload, uint8_t *output,
                              size_t output_capacity, size_t *output_length);
int sanad_peer_message_decode(const uint8_t *input, size_t input_length,
                              sanad_peer_message *message,
                              void *payload, size_t payload_capacity);

int sanad_peer_membership_init(sanad_peer_membership *membership,
                               uint64_t local_peer_id, uint64_t term);
int sanad_peer_membership_upsert(sanad_peer_membership *membership,
                                 const sanad_peer_member *member);
int sanad_peer_membership_remove(sanad_peer_membership *membership,
                                 uint64_t peer_id);
uint32_t sanad_peer_membership_voter_count(const sanad_peer_membership *membership);
uint32_t sanad_peer_membership_quorum(const sanad_peer_membership *membership);

int sanad_peer_replication_begin(sanad_peer_replication *replication,
                                 uint64_t object_id, uint64_t version,
                                 uint32_t checksum, uint32_t required_acks);
int sanad_peer_replication_ack(sanad_peer_replication *replication,
                               const sanad_peer_membership *membership,
                               uint64_t peer_id);
int sanad_peer_replication_can_commit(const sanad_peer_replication *replication,
                                      const sanad_peer_membership *membership);
int sanad_peer_replication_commit(sanad_peer_replication *replication,
                                  const sanad_peer_membership *membership);

#endif
