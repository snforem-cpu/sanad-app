#include "sanad_block_device.h"
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#define HIGH_LBA UINT64_C(0x100000123)
#define TEST_SECTORS 4u
typedef struct {
    uint64_t base;
    uint8_t bytes[TEST_SECTORS][512];
    uint32_t reads, writes, flushes;
} FakeDisk;

static int fake_read(void *ctx, uint64_t lba, uint32_t count, void *out) {
    FakeDisk *d=(FakeDisk*)ctx;
    if (lba<d->base || count>TEST_SECTORS ||
        lba-d->base>TEST_SECTORS-count) return -9;
    memcpy(out,d->bytes[lba-d->base],(size_t)count*512u);
    d->reads++;
    return 0;
}
static int fake_write(void *ctx, uint64_t lba, uint32_t count, const void *in) {
    FakeDisk *d=(FakeDisk*)ctx;
    if (lba<d->base || count>TEST_SECTORS ||
        lba-d->base>TEST_SECTORS-count) return -9;
    memcpy(d->bytes[lba-d->base],in,(size_t)count*512u);
    d->writes++;
    return 0;
}
static int fake_flush(void *ctx) { ((FakeDisk*)ctx)->flushes++; return 0; }
#define CHECK(x) do { if (!(x)) { fprintf(stderr,"FAIL line %d: %s\n",__LINE__,#x); return 1; } } while(0)

int main(void) {
    FakeDisk disk;
    sanad_block_device dev;
    uint8_t input[2u*512u], output[2u*512u];
    memset(&disk,0,sizeof(disk)); disk.base=HIGH_LBA;
    for (unsigned i=0;i<sizeof(input);i++) input[i]=(uint8_t)(i*17u);
    CHECK(sanad_block_device_init(&dev,&disk,HIGH_LBA+TEST_SECTORS,512u,7u,
          SANAD_BLOCK_F_READ|SANAD_BLOCK_F_WRITE|SANAD_BLOCK_F_FLUSH,
          fake_read,fake_write,fake_flush)==0);
    CHECK(sanad_block_capacity(&dev)==HIGH_LBA+TEST_SECTORS);
    CHECK(sanad_block_write(&dev,HIGH_LBA,2u,input)==0);
    CHECK(sanad_block_read(&dev,HIGH_LBA,2u,output)==0);
    CHECK(memcmp(input,output,sizeof(input))==0);
    CHECK(disk.writes==1u && disk.reads==1u);
    CHECK(sanad_block_flush(&dev)==0 && disk.flushes==1u);
    CHECK(sanad_block_read(&dev,HIGH_LBA+TEST_SECTORS-1u,2u,output)==-1);
    CHECK(sanad_block_write(&dev,UINT64_MAX,1u,input)==-1);
    CHECK(sanad_block_read(&dev,HIGH_LBA,0u,output)==-1);
    CHECK(sanad_block_device_init(&dev,&disk,100u,512u,1u,
          SANAD_BLOCK_F_READ,NULL,fake_write,NULL)==-2);
    CHECK(sanad_block_device_init(&dev,&disk,100u,513u,1u,
          SANAD_BLOCK_F_READ,fake_read,NULL,NULL)==-1);
    puts("SANAD block-device v2 tests: PASS");
    return 0;
}
