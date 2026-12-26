#include "sanad_block_fabric.h"
#include <stddef.h>
#include <stdint.h>
#include <stddef.h>
int sanad_block_fabric_init(sanad_block_fabric*f){if(!f)return -1;f->head=NULL;f->capacity_sectors=0;f->device_count=0;f->sector_size=0;f->initialized=1;return 0;}
int sanad_block_fabric_add(sanad_block_fabric*f,sanad_block_fabric_node*n,sanad_block_device*d){
 if(!f||!f->initialized||!n||!d||!d->initialized||!d->capacity_sectors)return -1;
 if(UINT64_MAX-f->capacity_sectors<d->capacity_sectors)return -2;
 if(f->head && f->sector_size!=d->sector_size)return -4;
 for(sanad_block_fabric_node*p=f->head;p;p=p->next)if(p==n||p->device==d||p->device->device_id==d->device_id)return -3;
 n->device=d;n->logical_start=f->capacity_sectors;n->next=NULL;
 if(was_empty)f->sector_size=d->sector_size;
 if(!f->head)f->head=n;else{sanad_block_fabric_node*t=f->head;while(t->next)t=t->next;t->next=n;}
 f->capacity_sectors+=d->capacity_sectors;f->device_count++;return 0;
}
static int transfer(sanad_block_fabric*f,uint64_t lba,uint32_t count,void*buffer,int wr){
 if(!f||!f->initialized||!buffer||!count||lba>=f->capacity_sectors||(uint64_t)count>f->capacity_sectors-lba)return -1;
 uint64_t cur=lba;uint32_t left=count;uint8_t*b=buffer;
 for(sanad_block_fabric_node*p=f->head;p&&left;p=p->next){
  uint64_t end=p->logical_start+p->device->capacity_sectors;if(cur>=end)continue;if(cur<p->logical_start)return -2;
  uint64_t off=cur-p->logical_start,avail=p->device->capacity_sectors-off;uint32_t batch=left;
  if((uint64_t)batch>avail)batch=(uint32_t)avail;
  int rc=wr?sanad_block_write(p->device,off,batch,b):sanad_block_read(p->device,off,batch,b);if(rc)return -3;
  cur+=batch;left-=batch;b+=(size_t)batch*p->device->sector_size;
 }
 return left?-2:0;
}
int sanad_block_fabric_read(sanad_block_fabric*f,uint64_t l,uint32_t n,void*b){return transfer(f,l,n,b,0);}
int sanad_block_fabric_write(sanad_block_fabric*f,uint64_t l,uint32_t n,const void*b){return transfer(f,l,n,(void*)b,1);}
uint64_t sanad_block_fabric_capacity(const sanad_block_fabric*f){return(f&&f->initialized)?f->capacity_sectors:0;}
