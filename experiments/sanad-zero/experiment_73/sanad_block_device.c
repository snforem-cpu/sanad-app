#include "sanad_block_device.h"
#include <stddef.h>
#include <string.h>

static int valid_range(const sanad_block_device *d, uint64_t lba,
                       uint32_t count) {
    if (!d || !d->initialized || !count || lba >= d->capacity_sectors)
        return 0;
    /* Subtraction avoids overflow in lba + count. */
    return (uint64_t)count <= d->capacity_sectors - lba;
}

int sanad_block_device_init(sanad_block_device *d, void *context,
                            uint64_t capacity_sectors, uint32_t sector_size,
                            uint32_t device_id, uint32_t flags,
                            sanad_block_read_fn read_fn,
                            sanad_block_write_fn write_fn,
                            sanad_block_flush_fn flush_fn) {
    if (!d || !capacity_sectors || sector_size < SANAD_BLOCK_SECTOR_MIN ||
        (sector_size & (sector_size - 1u)) != 0u)
        return -1;
    if ((flags & SANAD_BLOCK_F_READ) && !read_fn) return -2;
    if ((flags & SANAD_BLOCK_F_WRITE) && !write_fn) return -3;
    if ((flags & SANAD_BLOCK_F_FLUSH) && !flush_fn) return -4;
    memset(d, 0, sizeof(*d));
    d->context = context;
    d->capacity_sectors = capacity_sectors;
    d->sector_size = sector_size;
    d->device_id = device_id;
    d->flags = flags;
    d->read = read_fn;
    d->write = write_fn;
    d->flush = flush_fn;
    d->initialized = 1u;
    return 0;
}

int sanad_block_read(sanad_block_device *d, uint64_t lba,
                     uint32_t count, void *buffer) {
    if (!buffer || !valid_range(d, lba, count)) return -1;
    if (!(d->flags & SANAD_BLOCK_F_READ) || !d->read) return -2;
    return d->read(d->context, lba, count, buffer);
}

int sanad_block_write(sanad_block_device *d, uint64_t lba,
                      uint32_t count, const void *buffer) {
    if (!buffer || !valid_range(d, lba, count)) return -1;
    if (!(d->flags & SANAD_BLOCK_F_WRITE) || !d->write) return -2;
    return d->write(d->context, lba, count, buffer);
}

int sanad_block_flush(sanad_block_device *d) {
    if (!d || !d->initialized) return -1;
    if (!(d->flags & SANAD_BLOCK_F_FLUSH) || !d->flush) return -2;
    return d->flush(d->context);
}

uint64_t sanad_block_capacity(const sanad_block_device *d) {
    return (d && d->initialized) ? d->capacity_sectors : 0u;
}
