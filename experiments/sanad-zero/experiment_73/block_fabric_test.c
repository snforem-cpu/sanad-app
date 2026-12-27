#include "sanad_block_fabric.h"
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#define CHECK(x) do { if (!(x)) { fprintf(stderr, "FAIL line %d: %s\n", __LINE__, #x); return 1; } } while (0)

typedef struct {
    uint8_t data[4u * 512u];
    uint32_t reads, writes, flushes;
} Disk;

static int rd(void *context, uint64_t lba, uint32_t count, void *buffer) {
    Disk *d = (Disk *)context;
    if (lba > 4u || count > 4u - lba) return -1;
    memcpy(buffer, d->data + (size_t)lba * 512u, (size_t)count * 512u);
    d->reads++;
    return 0;
}

static int fl(void *context) { ((Disk *)context)->flushes++; return 0; }

static int wr(void *context, uint64_t lba, uint32_t count, const void *buffer) {
    Disk *d = (Disk *)context;
    if (lba > 4u || count > 4u - lba) return -1;
    memcpy(d->data + (size_t)lba * 512u, buffer, (size_t)count * 512u);
    d->writes++;
    return 0;
}

int main(void) {
    Disk a = {0}, b = {0}, c = {0};
    sanad_block_device da, db, dc, mismatch;
    sanad_block_fabric fabric;
    sanad_block_fabric_node na, nb, nc, nm;
    uint8_t input[6u * 512u], output[6u * 512u];

    for (size_t i = 0; i < sizeof(input); i++) input[i] = (uint8_t)(i * 13u);
    CHECK(!sanad_block_device_init(&da, &a, 4, 512, 1,
        SANAD_BLOCK_F_READ | SANAD_BLOCK_F_WRITE | SANAD_BLOCK_F_FLUSH, rd, wr, fl));
    CHECK(!sanad_block_device_init(&db, &b, 4, 512, 2,
        SANAD_BLOCK_F_READ | SANAD_BLOCK_F_WRITE | SANAD_BLOCK_F_FLUSH, rd, wr, fl));
    CHECK(!sanad_block_device_init(&dc, &c, 4, 512, 3,
        SANAD_BLOCK_F_READ | SANAD_BLOCK_F_WRITE | SANAD_BLOCK_F_FLUSH, rd, wr, fl));
    CHECK(!sanad_block_fabric_init(&fabric));
    CHECK(!sanad_block_fabric_add(&fabric, &na, &da));
    CHECK(!sanad_block_fabric_add(&fabric, &nb, &db));
    CHECK(!sanad_block_fabric_add(&fabric, &nc, &dc));
    CHECK(fabric.device_count == 3 && sanad_block_fabric_capacity(&fabric) == 12);
    CHECK(!sanad_block_fabric_write(&fabric, 2, 6, input));
    CHECK(a.writes == 1 && b.writes == 1 && c.writes == 0);
    CHECK(!sanad_block_fabric_read(&fabric, 2, 6, output));
    CHECK(!memcmp(input, output, sizeof(input)));
    CHECK(a.reads == 1 && b.reads == 1);
    CHECK(!sanad_block_fabric_flush(&fabric));
    CHECK(a.flushes == 1 && b.flushes == 1 && c.flushes == 1);
    CHECK(sanad_block_fabric_read(&fabric, 11, 2, output) == -1);
    CHECK(sanad_block_fabric_add(&fabric, &na, &da) == -3);

    CHECK(!sanad_block_device_init(&mismatch, &a, 2, 1024, 4,
        SANAD_BLOCK_F_READ, rd, NULL, NULL));
    CHECK(sanad_block_fabric_add(&fabric, &nm, &mismatch) == -4);

    puts("SANAD expandable block fabric tests: PASS");
    return 0;
}
