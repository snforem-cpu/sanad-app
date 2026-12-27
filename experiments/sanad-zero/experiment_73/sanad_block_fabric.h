#ifndef SANAD_BLOCK_FABRIC_H
#define SANAD_BLOCK_FABRIC_H
#include "sanad_block_device.h"
#include <stdint.h>
typedef struct sanad_block_fabric_node { sanad_block_device *device; uint64_t logical_start; struct sanad_block_fabric_node *next; } sanad_block_fabric_node;
typedef struct { sanad_block_fabric_node *head; uint64_t capacity_sectors; uint64_t device_count; uint32_t sector_size,initialized; } sanad_block_fabric;
int sanad_block_fabric_init(sanad_block_fabric *fabric);
int sanad_block_fabric_add(sanad_block_fabric *fabric,sanad_block_fabric_node *node,sanad_block_device *device);
int sanad_block_fabric_read(sanad_block_fabric *fabric,uint64_t lba,uint32_t count,void *buffer);
int sanad_block_fabric_write(sanad_block_fabric *fabric,uint64_t lba,uint32_t count,const void *buffer);
int sanad_block_fabric_flush(sanad_block_fabric *fabric);
uint64_t sanad_block_fabric_capacity(const sanad_block_fabric *fabric);
#endif
