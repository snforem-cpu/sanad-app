#ifndef SANAD_OBJECT_STORE_H
#define SANAD_OBJECT_STORE_H
#include "sanad_block_fabric.h"
#include <stdint.h>

#define SANAD_OBJECT_STORE_MAX_SECTOR 4096u
typedef struct {
    sanad_block_fabric *fabric;
    uint64_t next_lba;
    uint64_t next_object_id;
    uint32_t sector_size;
    uint32_t mounted;
} sanad_object_store;

/* Append-only persistent object store. IDs are monotonically assigned. */
int sanad_object_store_format(sanad_object_store *store, sanad_block_fabric *fabric);
int sanad_object_store_mount(sanad_object_store *store, sanad_block_fabric *fabric);
int sanad_object_store_put(sanad_object_store *store, const void *data,
                           uint32_t length, uint64_t *object_id);
int sanad_object_store_get(sanad_object_store *store, uint64_t object_id,
                           void *buffer, uint32_t capacity, uint32_t *length_out);
uint64_t sanad_object_store_remaining_sectors(const sanad_object_store *store);
#endif
