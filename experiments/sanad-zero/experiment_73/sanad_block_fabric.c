#include "sanad_block_fabric.h"
#include <stddef.h>
#include <stdint.h>

int sanad_block_fabric_init(sanad_block_fabric *f) {
    if (!f) return -1;
    f->head = NULL;
    f->capacity_sectors = 0;
    f->device_count = 0;
    f->sector_size = 0;
    f->initialized = 1;
    return 0;
}

int sanad_block_fabric_add(sanad_block_fabric *f,
                           sanad_block_fabric_node *n,
                           sanad_block_device *d) {
    if (!f || !f->initialized || !n || !d || !d->initialized ||
        !d->capacity_sectors) return -1;
    if (UINT64_MAX - f->capacity_sectors < d->capacity_sectors) return -2;
    if (f->head && f->sector_size != d->sector_size) return -4;
    for (sanad_block_fabric_node *p = f->head; p; p = p->next) {
        if (p == n || p->device == d || p->device->device_id == d->device_id)
            return -3;
    }

    const int was_empty = (f->head == NULL);
    n->device = d;
    n->logical_start = f->capacity_sectors;
    n->next = NULL;
    if (was_empty) f->sector_size = d->sector_size;

    if (was_empty) {
        f->head = n;
    } else {
        sanad_block_fabric_node *tail = f->head;
        while (tail->next) tail = tail->next;
        tail->next = n;
    }
    f->capacity_sectors += d->capacity_sectors;
    f->device_count++;
    return 0;
}

static int transfer(sanad_block_fabric *f, uint64_t lba, uint32_t count,
                    void *buffer, int write) {
    if (!f || !f->initialized || !buffer || !count ||
        lba >= f->capacity_sectors ||
        (uint64_t)count > f->capacity_sectors - lba) return -1;

    uint64_t current = lba;
    uint32_t remaining = count;
    uint8_t *bytes = (uint8_t *)buffer;
    for (sanad_block_fabric_node *p = f->head; p && remaining; p = p->next) {
        const uint64_t end = p->logical_start + p->device->capacity_sectors;
        if (current >= end) continue;
        if (current < p->logical_start) return -2;

        const uint64_t offset = current - p->logical_start;
        const uint64_t available = p->device->capacity_sectors - offset;
        uint32_t batch = remaining;
        if ((uint64_t)batch > available) batch = (uint32_t)available;

        const int rc = write
            ? sanad_block_write(p->device, offset, batch, bytes)
            : sanad_block_read(p->device, offset, batch, bytes);
        if (rc) return -3;

        current += batch;
        remaining -= batch;
        bytes += (size_t)batch * p->device->sector_size;
    }
    return remaining ? -2 : 0;
}

int sanad_block_fabric_read(sanad_block_fabric *f, uint64_t lba,
                            uint32_t count, void *buffer) {
    return transfer(f, lba, count, buffer, 0);
}

int sanad_block_fabric_write(sanad_block_fabric *f, uint64_t lba,
                             uint32_t count, const void *buffer) {
    return transfer(f, lba, count, (void *)buffer, 1);
}

int sanad_block_fabric_flush(sanad_block_fabric *f) {
    if (!f || !f->initialized) return -1;
    for (sanad_block_fabric_node *p = f->head; p; p = p->next) {
        if (p->device->flags & SANAD_BLOCK_F_FLUSH) {
            if (sanad_block_flush(p->device) != 0) return -2;
        }
    }
    return 0;
}

uint64_t sanad_block_fabric_capacity(const sanad_block_fabric *f) {
    return (f && f->initialized) ? f->capacity_sectors : 0;
}
