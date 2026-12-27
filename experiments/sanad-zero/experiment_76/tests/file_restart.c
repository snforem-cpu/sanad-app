#define _POSIX_C_SOURCE 200809L
#include "../../experiment_75/sanad_continuity_recover.h"
#include <errno.h>
#include <fcntl.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

#define SLOT0 "/tmp/sanad-continuity-slot0.bin"
#define SLOT1 "/tmp/sanad-continuity-slot1.bin"

typedef struct { const char *paths[2]; } file_media;

static int read_slot(void *opaque, unsigned slot, uint8_t *buffer,
                     size_t capacity, size_t *length) {
    file_media *m=(file_media *)opaque;
    struct stat st;
    int fd;
    ssize_t n;
    if(slot>1 || !buffer || !length) return -1;
    fd=open(m->paths[slot],O_RDONLY);
    if(fd<0) return -1;
    if(fstat(fd,&st)!=0 || st.st_size<0 || (uintmax_t)st.st_size>capacity) {
        close(fd); return -1;
    }
    *length=(size_t)st.st_size;
    size_t offset=0;
    while(offset<*length) {
        n=read(fd,buffer+offset,*length-offset);
        if(n<=0) { close(fd); return -1; }
        offset+=(size_t)n;
    }
    return close(fd)==0?0:-1;
}
static int write_slot(void *opaque, unsigned slot, const uint8_t *data,
                      size_t length) {
    file_media *m=(file_media *)opaque;
    char temporary[128];
    int fd;
    size_t offset=0;
    ssize_t n;
    if(slot>1 || !data) return -1;
    if(snprintf(temporary,sizeof(temporary),"%s.tmp",m->paths[slot])<0)
        return -1;
    fd=open(temporary,O_WRONLY|O_CREAT|O_TRUNC,0600);
    if(fd<0) return -1;
    while(offset<length) {
        n=write(fd,data+offset,length-offset);
        if(n<=0) { close(fd); unlink(temporary); return -1; }
        offset+=(size_t)n;
    }
    if(fsync(fd)!=0 || close(fd)!=0) { unlink(temporary); return -1; }
    if(rename(temporary,m->paths[slot])!=0) { unlink(temporary); return -1; }
    return 0;
}
static int sync_slot(void *opaque, unsigned slot) {
    (void)opaque;
    if(slot>1) return -1;
    int fd=open("/tmp",O_RDONLY);
    if(fd<0) return -1;
    int rc=fsync(fd);
    int close_rc=close(fd);
    return rc==0 && close_rc==0?0:-1;
}
static int apply_event(void *opaque, const sanad_continuity_event *event) {
    uint64_t *last=(uint64_t *)opaque;
    if(event->sequence<=*last || event->operation_id!=88001u) return -1;
    *last=event->sequence;
    return 0;
}
static void remove_slots(void) {
    (void)unlink(SLOT0);
    (void)unlink(SLOT1);
}
int main(int argc,char **argv) {
    file_media media={{SLOT0,SLOT1}};
    sanad_continuity_backend backend={&media,read_slot,write_slot,sync_slot};
    if(argc!=2) return 64;
    if(strcmp(argv[1],"write")==0) {
        const uint8_t state[]="persisted-across-process-exit";
        const uint8_t payload[]="resume";
        sanad_continuity_event event={51,88001,7,sizeof(payload)-1,payload};
        sanad_continuity_view view={12,50,sizeof(state)-1,1,state,&event};
        unsigned slot=99;
        remove_slots();
        if(sanad_continuity_store_commit(&backend,&view,&slot)!=0) return 1;
        printf("FILE_BACKED_COMMIT: PASS slot=%u generation=12\n",slot);
        return 0;
    }
    if(strcmp(argv[1],"read")==0) {
        uint8_t state[128],payload[128];
        sanad_continuity_event events[4];
        sanad_continuity_recovery_report report;
        uint64_t generation=0,last_applied=50;
        unsigned slot=99;
        int rc=sanad_continuity_recover(&backend,state,sizeof(state),events,
            payload,sizeof(payload),apply_event,&last_applied,&report,
            &generation,&slot);
        if(rc!=0 || generation!=12 || report.replayed_count!=1 ||
           report.last_sequence!=51 || last_applied!=51 ||
           memcmp(state,"persisted-across-process-exit",
                  sizeof("persisted-across-process-exit")-1)!=0) return 2;
        printf("FILE_BACKED_RESTART_RECOVERY: PASS slot=%u generation=%llu sequence=%llu\n",
            slot,(unsigned long long)generation,
            (unsigned long long)report.last_sequence);
        remove_slots();
        return 0;
    }
    return 64;
}
