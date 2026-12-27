#include "../sanad_continuity_block_backend.h"
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#define DISK_SECTORS 600u
static uint8_t disk[DISK_SECTORS][512];
static int disk_read(void *ctx,uint64_t lba,uint32_t count,void *buffer) {
    (void)ctx;
    if(lba>=DISK_SECTORS||count>DISK_SECTORS-lba) return -1;
    memcpy(buffer,&disk[lba][0],(size_t)count*512u);return 0;
}
static int disk_write(void *ctx,uint64_t lba,uint32_t count,const void *buffer) {
    (void)ctx;
    if(lba>=DISK_SECTORS||count>DISK_SECTORS-lba) return -1;
    memcpy(&disk[lba][0],buffer,(size_t)count*512u);return 0;
}
static int disk_flush(void *ctx) {(void)ctx;return 0;}

int main(void) {
    sanad_block_device device;
    sanad_continuity_block_context context;
    sanad_continuity_backend backend;
    const uint8_t state[]="block-device-persistent-state";
    const uint8_t payload[]="kernel-backed";
    sanad_continuity_event event={81,99001,4,sizeof(payload)-1,payload};
    sanad_continuity_view input={15,80,sizeof(state)-1,1,state,&event};
    uint8_t state_out[128],payload_out[128];
    sanad_continuity_event events_out[4];
    sanad_continuity_view output;
    unsigned committed=99,loaded=99;
    assert(sanad_block_device_init(&device,0,DISK_SECTORS,512,7,
        SANAD_BLOCK_F_READ|SANAD_BLOCK_F_WRITE|SANAD_BLOCK_F_FLUSH,
        disk_read,disk_write,disk_flush)==0);
    assert(sanad_continuity_block_backend_init(&context,&device,10,&backend)==0);
    assert(sanad_continuity_store_commit(&backend,&input,&committed)==0);
    assert(sanad_continuity_store_load(&backend,state_out,sizeof(state_out),
        events_out,payload_out,sizeof(payload_out),&output,&loaded)==0);
    assert(output.generation==15&&loaded==committed);
    assert(memcmp(state_out,state,sizeof(state)-1)==0);
    assert(events_out[0].sequence==81&&events_out[0].operation_id==99001);
    /* A corrupt metadata sector invalidates only that slot. */
    disk[10u+(size_t)committed*SANAD_CONTINUITY_BLOCK_SLOT_SECTORS][0]^=0x80u;
    assert(sanad_continuity_store_load(&backend,state_out,sizeof(state_out),
        events_out,payload_out,sizeof(payload_out),&output,&loaded)!=0);
    puts("SANAD_CONTINUITY_BLOCK_BACKEND_TESTS: PASS");
    return 0;
}
