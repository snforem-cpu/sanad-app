#ifndef SANAD_IDENTITY_STORE_H
#define SANAD_IDENTITY_STORE_H
#include "sanad_identity.h"
#include <stddef.h>
#include <stdint.h>
#define SANAD_STORE_SECTOR_BYTES 512u
#define SANAD_STORE_MAX_USERS 5000u
typedef int (*sanad_sector_read_fn)(void *ctx, uint32_t lba, uint8_t out[SANAD_STORE_SECTOR_BYTES]);
typedef int (*sanad_sector_write_fn)(void *ctx, uint32_t lba, const uint8_t in[SANAD_STORE_SECTOR_BYTES]);
typedef struct {
    void *io_context;
    sanad_sector_read_fn read_sector;
    sanad_sector_write_fn write_sector;
    sanad_random_fn random;
    void *random_context;
    uint32_t active_metadata;
    uint32_t initialized;
    uint32_t count;
    uint32_t next_user_id;
    uint32_t generation;
} sanad_identity_store;
int sanad_identity_store_open(sanad_identity_store *store, void *io_context,
                              sanad_sector_read_fn read_sector,
                              sanad_sector_write_fn write_sector,
                              sanad_random_fn random, void *random_context);
int sanad_identity_store_register(sanad_identity_store *store, const char *username,
                                  const uint8_t *password, size_t password_length,
                                  uint32_t *user_id_out);
int sanad_identity_store_login(sanad_identity_store *store, const char *username,
                               const uint8_t *password, size_t password_length,
                               uint32_t *user_id_out);
int sanad_identity_store_get_username(sanad_identity_store *store,
                                      uint32_t user_id, char *username_out,
                                      size_t username_capacity);
#endif
