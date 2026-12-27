#ifndef SANAD_CONTINUITY_BLOCK_BACKEND_H
#define SANAD_CONTINUITY_BLOCK_BACKEND_H

#include "../experiment_73/sanad_block_device.h"
#include "../experiment_75/sanad_continuity_store.h"

#define SANAD_CONTINUITY_BLOCK_SLOT_SECTORS 264u
#define SANAD_CONTINUITY_BLOCK_META_MAGIC 0x5343424Du
#define SANAD_CONTINUITY_BLOCK_META_VERSION 1u

typedef struct {
    sanad_block_device *device;
    uint64_t first_lba;
} sanad_continuity_block_context;

/* Two slots, each with one metadata sector and 263 payload sectors.
 * Requires a 512-byte logical-sector device with READ, WRITE and FLUSH.
 */
int sanad_continuity_block_backend_init(
    sanad_continuity_block_context *context,
    sanad_block_device *device, uint64_t first_lba,
    sanad_continuity_backend *backend);

#endif
