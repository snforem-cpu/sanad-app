#ifndef SANAD_DOMAIN_STORE_H
#define SANAD_DOMAIN_STORE_H

#include "sanad_object_store.h"
#include <stdint.h>

#define SANAD_DOMAIN_MAGIC 0x53444f4du
#define SANAD_DOMAIN_VERSION 1u

typedef enum {
    SANAD_DOMAIN_ACCOUNT = 1,
    SANAD_DOMAIN_PROFILE = 2,
    SANAD_DOMAIN_POST = 3,
    SANAD_DOMAIN_COMMENT = 4,
    SANAD_DOMAIN_ANSWER = 5,
    SANAD_DOMAIN_REACTION = 6,
    SANAD_DOMAIN_MESSAGE = 7,
    SANAD_DOMAIN_NOTIFICATION = 8,
    SANAD_DOMAIN_MEDIA = 9,
    SANAD_DOMAIN_CONVERSATION = 10,
    SANAD_DOMAIN_LISTING = 11,
    SANAD_DOMAIN_FEED_EVENT = 12,
    SANAD_DOMAIN_BLOCK = 13,
    SANAD_DOMAIN_COLLABORATION = 14,
    SANAD_DOMAIN_REVIEW = 15,
    SANAD_DOMAIN_PRESENCE = 16,
    SANAD_DOMAIN_SUPPORT_TICKET = 17,
    SANAD_DOMAIN_SUPPORT_MESSAGE = 18,
    SANAD_DOMAIN_REPORT = 19
} sanad_domain_type;

#define SANAD_DOMAIN_F_PUBLIC 1u
#define SANAD_DOMAIN_F_DELETED 2u

typedef struct {
    sanad_object_store *objects;
} sanad_domain_store;

typedef struct {
    uint64_t id;
    uint64_t owner_id;
    uint32_t type;
    uint32_t flags;
    uint32_t payload_length;
} sanad_domain_record;

int sanad_domain_store_open(sanad_domain_store *domain, sanad_object_store *objects);
int sanad_domain_create(sanad_domain_store *domain, uint32_t type, uint64_t owner_id,
                        uint32_t flags, const void *payload, uint32_t payload_length,
                        void *scratch, uint32_t scratch_capacity, uint64_t *record_id);
int sanad_domain_read(sanad_domain_store *domain, uint64_t record_id, uint64_t requester_id,
                      int allow_public, void *payload, uint32_t payload_capacity,
                      uint32_t *payload_length, void *scratch, uint32_t scratch_capacity,
                      sanad_domain_record *record);
int sanad_domain_update(sanad_domain_store *domain, uint64_t record_id, uint64_t owner_id,
                        uint32_t flags, const void *payload, uint32_t payload_length,
                        void *scratch, uint32_t scratch_capacity);
int sanad_domain_delete(sanad_domain_store *domain, uint64_t record_id, uint64_t owner_id,
                        void *scratch, uint32_t scratch_capacity);
int sanad_domain_list(sanad_domain_store *domain, uint32_t type, uint64_t requester_id,
                      int allow_public, uint64_t after_id, sanad_domain_record *items,
                      uint32_t item_capacity, uint32_t *item_count,
                      void *scratch, uint32_t scratch_capacity);

#endif
