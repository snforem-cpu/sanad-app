#include "sanad_block_fabric.h"
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#define CHECK(x) do{if(!(x)){fprintf(stderr,"FAIL line %d: %s\n",__LINE__,#x);return 1;}}while(0)
typedef struct{uint8_t data[4u*512u];uint32_t reads,writes;}Disk;
static int rd(void*c,uint64_t l,uint32_t n,void*b){Disk*d=c;if(l+n>4u)return -1;memcpy(b,d->data+l*512u,n*512u);d->reads++;return 0;}
static int wr(void*c,uint64_t l,uint32_t n,const void*b){Disk*d=c;if(l+n>4u)return -1;memcpy(d->data+l*512u,b,n*512u);d->writes++;return 0;}
int main(void){Disk a={0},b={0},c={0};sanad_block_device da,db,dc;sanad_block_fabric f;sanad_block_fabric_node na,nb,nc;uint8_t in[6u*512u],out[6u*512u];
 for(unsigned i=0;i<sizeof(in);i++)in[i]=(uint8_t)(i*13u);
 CHECK(!sanad_block_device_init(&da,&a,4,512,1,SANAD_BLOCK_F_READ|SANAD_BLOCK_F_WRITE,rd,wr,NULL));
 CHECK(!sanad_block_device_init(&db,&b,4,512,2,SANAD_BLOCK_F_READ|SANAD_BLOCK_F_WRITE,rd,wr,NULL));
 CHECK(!sanad_block_device_init(&dc,&c,4,512,3,SANAD_BLOCK_F_READ|SANAD_BLOCK_F_WRITE,rd,wr,NULL));
 CHECK(!sanad_block_fabric_init(&f));CHECK(!sanad_block_fabric_add(&f,&na,&da));CHECK(!sanad_block_fabric_add(&f,&nb,&db));CHECK(!sanad_block_fabric_add(&f,&nc,&dc));
 CHECK(f.device_count==3&&sanad_block_fabric_capacity(&f)==12);
 CHECK(!sanad_block_fabric_write(&f,2,6,in));CHECK(a.writes==1&&b.writes==1&&c.writes==0);
 CHECK(!sanad_block_fabric_read(&f,2,6,out));CHECK(!memcmp(in,out,sizeof(in)));CHECK(a.reads==1&&b.reads==1);
 CHECK(sanad_block_fabric_read(&f,11,2,out)==-1);CHECK(sanad_block_fabric_add(&f,&na,&da)==-3);\n sanad_block_device mismatch;\n CHECK(!sanad_block_device_init(&mismatch,&a,2,1024,4,SANAD_BLOCK_F_READ,rd,NULL,NULL));\n sanad_block_fabric_node nm; CHECK(sanad_block_fabric_add(&f,&nm,&mismatch)==-4);
 puts("SANAD expandable block fabric tests: PASS");return 0;}
