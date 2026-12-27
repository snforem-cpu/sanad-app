#ifndef SANAD_KERNEL_API_H
#define SANAD_KERNEL_API_H
#include "sanad_domain_store.h"
#include <stdint.h>
typedef struct { sanad_domain_store *domain; void *scratch; uint32_t scratch_capacity; } sanad_kernel_api;
/* principal_id must come from the kernel's authenticated session layer. */
int sanad_kernel_api_open(sanad_kernel_api *api, sanad_domain_store *domain,
                          void *scratch, uint32_t scratch_capacity);
int sanad_kernel_api_dispatch(sanad_kernel_api *api, uint64_t principal_id,
                              const char *method, const char *path,
                              const void *body, uint32_t body_length,
                              void *response, uint32_t response_capacity,
                              uint32_t *response_length);
#endif
