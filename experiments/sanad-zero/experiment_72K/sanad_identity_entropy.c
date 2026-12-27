#include "sanad_identity.h"
#include "../experiment_72D/entropy.h"
int sanad_identity_hardware_random(void *ctx, unsigned char *out, size_t length) {
    (void)ctx;
    if (!out || !length) return -1;
    return sanad_entropy_fill(out, length);
}
