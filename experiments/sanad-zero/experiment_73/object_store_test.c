#include "sanad_object_store.h"
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#define CHECK(x) do { if(!(x)){fprintf(stderr,"FAIL %d: %s\n",__LINE__,#x);return 1;} } while(0)
typedef struct { uint8_t bytes[64u*512u]; uint32_t writes; } Disk;
static int rd(void *c,uint64_t l,uint32_t n,void *b){Disk*d=c;if(l>64||n>64-l)return -1;memcpy(b,d->bytes+l*512u,n*512u);return 0;}
static int wr(void *c,uint64_t l,uint32_t n,const void *b){Disk*d=c;if(l>64||n>64-l)return -1;memcpy(d->bytes+l*512u,b,n*512u);d->writes++;return 0;}
static int fl(void*c){(void)c;return 0;}
int main(void){
 Disk disk1={0},disk2={0}; sanad_block_device dev1,dev2; sanad_block_fabric fabric; sanad_block_fabric_node node1,node2;
 sanad_object_store store,rebooted; uint8_t small[900],large[40000],out_small[900],out_large[40000]; uint64_t id1=0,id2=0; uint32_t len=0;
 for(size_t i=0;i<sizeof(small);i++)small[i]=(uint8_t)(i*7u);
 for(size_t i=0;i<sizeof(large);i++)large[i]=(uint8_t)(i*11u+3u);
 CHECK(!sanad_block_device_init(&dev1,&disk1,64,512,77,SANAD_BLOCK_F_READ|SANAD_BLOCK_F_WRITE|SANAD_BLOCK_F_FLUSH,rd,wr,fl));
 CHECK(!sanad_block_fabric_init(&fabric)); CHECK(!sanad_block_fabric_add(&fabric,&node1,&dev1));
 CHECK(!sanad_object_store_format(&store,&fabric)); CHECK(!sanad_object_store_put(&store,small,sizeof(small),&id1)); CHECK(id1==1);
 CHECK(!sanad_block_device_init(&dev2,&disk2,64,512,78,SANAD_BLOCK_F_READ|SANAD_BLOCK_F_WRITE|SANAD_BLOCK_F_FLUSH,rd,wr,fl));
 CHECK(!sanad_block_fabric_add(&fabric,&node2,&dev2));
 CHECK(sanad_object_store_remaining_sectors(&store)==123);
 CHECK(!sanad_object_store_put(&store,large,sizeof(large),&id2)); CHECK(id2==2);
 CHECK(disk2.writes>0);
 /* Simulate loss of the newest superblock: record replay must recover object 2. */
 disk1.bytes[0]=0;
 CHECK(!sanad_object_store_mount(&rebooted,&fabric));
 CHECK(!sanad_object_store_get(&rebooted,id1,out_small,sizeof(out_small),&len));
 CHECK(len==sizeof(small)&&!memcmp(small,out_small,sizeof(small)));
 CHECK(!sanad_object_store_get(&rebooted,id2,out_large,sizeof(out_large),&len));
 CHECK(len==sizeof(large)&&!memcmp(large,out_large,sizeof(large)));
 CHECK(sanad_object_store_get(&rebooted,999,out_small,sizeof(out_small),&len)==-6);
 CHECK(sanad_object_store_get(&rebooted,id1,out_small,10,&len)==-3);
 puts("SANAD persistent object store tests: PASS"); return 0;
}
