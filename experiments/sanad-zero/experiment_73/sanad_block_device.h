#ifndef SANAD_BLOCK_DEVICE_H
#define SANAD_BLOCK_DEVICE_H

#include <stdint.h>

#define SANAD_BLOCK_SECTOR_MIN 512u
#define SANAD_BLOCK_F_READ  0x01u
#define SANAD_BLOCK_F_WRITE 0x02u
#define SANAD_BLOCK_F_FLUSH 0x04u

typedef int (*sanad_block_read_fn)(void *context, uint64_t lba,
                                   uint32_t sector_count, void *buffer);
typedef int (*sanad_block_write_fn)(void *context, uint64_t lba,
                                    uint32_t sector_count, const void *buffer);
typedef int (*sanad_block_flush_fn)(void *context);

typedef struct {
    void *context;
    sanad_block_read_fn read;
    sanad_block_write_fn write;
    sanad_block_flush_fn flush;
    uint64_t capacity_sectors;
    uint32_t sector_size;
    uint32_t device_id;
    uint32_t flags;
    uint32_t initialized;
} sanad_block_device;

/* Capacity is expressed in logical sectors, not bytes. */
int sanad_block_device_init(sanad_block_device *device, void *context,
                            uint64_t capacity_sectors, uint32_t sector_size,
                            uint32_t device_id, uint32_t flags,
                            sanad_block_read_fn read_fn,
                            sanad_block_write_fn write_fn,
                            sanad_block_flush_fn flush_fn);
int sanad_block_read(sanad_block_device *device, uint64_t lba,
                     uint32_t sector_count, void *buffer);
int sanad_block_write(sanad_block_device *device, uint64_t lba,
                      uint32_t sector_count, const void *buffer);
int sanad_block_flush(sanad_block_device *device);
uint64_t sanad_block_capacity(const sanad_block_device *device);

#endif
