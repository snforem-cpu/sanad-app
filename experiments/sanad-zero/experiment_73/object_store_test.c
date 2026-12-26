#include "sanad_object_store.h"
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#define CHECK(x) do { if(!(x)){fprintf(stderr,"FAIL %d: %s\n",__LINE__,#x);return 1;} } while(0)
typedef struct { uint8_t bytes[64u*512u]; } Disk;
static int rd(void *c,uint64_t l,uint32_t n,void *b){Disk*d=c;if(l>64||n>64-l)return -1;memcpy(b,d->bytes+l*512u,n*512u);return 0;}
static int wr(void *c,uint64_t l,uint32_t n,const void *b){Disk*d=c;if(l>64||n>64-l)return -1;memcpy(d->bytes+l*512u,b,n*512u);return 0;}
static int fl(void*c){(void)c;return 0;}
int main(void){
 Disk disk={0}; sanad_block_device dev; sanad_block_fabric fabric; sanad_block_fabric_node node;
 sanad_object_store store,rebooted; uint8_t in[900],out[900]; uint64_t id=0; uint32_t len=0;
 for(size_t i=0;i<sizeof(in);i++)in[i]=(uint8_t)(i*7u);
 CHECK(!sanad_block_device_init(&dev,&disk,64,512,77,SANAD_BLOCK_F_READ|SANAD_BLOCK_F_WRITE|SANAD_BLOCK_F_FLUSH,rd,wr,fl));
 CHECK(!sanad_block_fabric_init(&fabric)); CHECK(!sanad_block_fabric_add(&fabric,&node,&dev));
 CHECK(!sanad_object_store_format(&store,&fabric)); CHECK(!sanad_object_store_put(&store,in,sizeof(in),&id)); CHECK(id==1);
 CHECK(!sanad_object_store_mount(&rebooted,&fabric)); CHECK(!sanad_object_store_get(&rebooted,id,out,sizeof(out),&len));
 CHECK(len==sizeof(in)&&!memcmp(in,out,sizeof(in)));
 CHECK(sanad_object_store_remaining_sectors(&rebooted)==59);
 puts("SANAD persistent object store tests: PASS"); return 0;
}
