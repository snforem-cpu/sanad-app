#ifndef SANAD_ENTROPY_H
#define SANAD_ENTROPY_H
#include <stddef.h>
#include <stdint.h>
enum { SANAD_ENTROPY_NONE=0, SANAD_ENTROPY_RDRAND=1, SANAD_ENTROPY_RDSEED=2 };
int sanad_entropy_capabilities(void);
int sanad_entropy_fill(void *output, size_t length);
#endif
