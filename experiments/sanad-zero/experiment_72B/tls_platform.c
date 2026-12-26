#include <stddef.h>
#include <stdint.h>
#include <stdarg.h>

#define TLS_ARENA_BYTES (2u * 1024u * 1024u)
#define TLS_ALIGN 16u

typedef struct tls_block {
    size_t size;
    struct tls_block *next;
    uint32_t free;
} __attribute__((aligned(TLS_ALIGN))) tls_block_t;

static uint8_t tls_arena[TLS_ARENA_BYTES] __attribute__((aligned(TLS_ALIGN)));
static tls_block_t *tls_head;
static uint32_t tls_initialized;

static uint32_t irq_save(void) {
    uint32_t flags;
    __asm__ volatile("pushfl; popl %0; cli" : "=r"(flags) :: "memory");
    return flags;
}
static void irq_restore(uint32_t flags) {
    __asm__ volatile("pushl %0; popfl" :: "r"(flags) : "memory", "cc");
}
static size_t align_size(size_t n) {
    return (n + (TLS_ALIGN - 1u)) & ~(size_t)(TLS_ALIGN - 1u);
}
static void tls_zero(void *ptr, size_t n) {
    volatile uint8_t *p = (volatile uint8_t *)ptr;
    while (n--) *p++ = 0;
}
static void tls_allocator_init(void) {
    if (tls_initialized) return;
    tls_head = (tls_block_t *)tls_arena;
    tls_head->size = TLS_ARENA_BYTES - sizeof(tls_block_t);
    tls_head->next = 0;
    tls_head->free = 1;
    tls_initialized = 1;
}
void *sanad_tls_calloc(size_t count, size_t size) {
    if (size && count > ((size_t)-1) / size) return 0;
    size_t need = align_size(count * size);
    if (need == 0) need = TLS_ALIGN;
    uint32_t flags = irq_save();
    tls_allocator_init();
    tls_block_t *b = tls_head;
    while (b) {
        if (b->free && b->size >= need) {
            if (b->size >= need + sizeof(tls_block_t) + TLS_ALIGN) {
                tls_block_t *split = (tls_block_t *)((uint8_t *)(b + 1) + need);
                split->size = b->size - need - sizeof(tls_block_t);
                split->next = b->next;
                split->free = 1;
                b->next = split;
                b->size = need;
            }
            b->free = 0;
            void *result = (void *)(b + 1);
            tls_zero(result, b->size);
            irq_restore(flags);
            return result;
        }
        b = b->next;
    }
    irq_restore(flags);
    return 0;
}
void sanad_tls_free(void *ptr) {
    if (!ptr) return;
    uint32_t flags = irq_save();
    uintptr_t p = (uintptr_t)ptr;
    uintptr_t lo = (uintptr_t)tls_arena + sizeof(tls_block_t);
    uintptr_t hi = (uintptr_t)tls_arena + TLS_ARENA_BYTES;
    if (p < lo || p >= hi) {
        irq_restore(flags);
        return;
    }
    tls_block_t *b = ((tls_block_t *)ptr) - 1;
    if ((uintptr_t)b < (uintptr_t)tls_arena ||
        b->size > hi - p || b->free) {
        irq_restore(flags);
        return;
    }
    b->free = 1;
    if (b->next && b->next->free) {
        b->size += sizeof(tls_block_t) + b->next->size;
        b->next = b->next->next;
    }
    tls_block_t *prev = 0;
    for (tls_block_t *it = tls_head; it && it != b; it = it->next) prev = it;
    if (prev && prev->free) {
        prev->size += sizeof(tls_block_t) + b->size;
        prev->next = b->next;
    }
    irq_restore(flags);
}

void mbedtls_platform_zeroize(void *buf, size_t len) {
    volatile uint8_t *p = (volatile uint8_t *)buf;
    while (len--) *p++ = 0;
    __asm__ volatile("" ::: "memory");
}
int sanad_tls_printf(const char *format, ...) {
    (void)format;
    return -1;
}
int sanad_tls_snprintf(char *buffer, size_t size, const char *format, ...) {
    (void)format;
    if (size && buffer) buffer[0] = '\0';
    return -1;
}

void *memcpy(void *dst, const void *src, size_t n) {
    uint8_t *d = (uint8_t *)dst; const uint8_t *s = (const uint8_t *)src;
    for (size_t i = 0; i < n; ++i) d[i] = s[i];
    return dst;
}
void *memmove(void *dst, const void *src, size_t n) {
    uint8_t *d = (uint8_t *)dst; const uint8_t *s = (const uint8_t *)src;
    if (d < s) for (size_t i = 0; i < n; ++i) d[i] = s[i];
    else if (d > s) for (size_t i = n; i; --i) d[i - 1] = s[i - 1];
    return dst;
}
void *memset(void *dst, int value, size_t n) {
    uint8_t *d = (uint8_t *)dst;
    for (size_t i = 0; i < n; ++i) d[i] = (uint8_t)value;
    return dst;
}
int memcmp(const void *a, const void *b, size_t n) {
    const uint8_t *x = (const uint8_t *)a, *y = (const uint8_t *)b;
    for (size_t i = 0; i < n; ++i) if (x[i] != y[i]) return x[i] < y[i] ? -1 : 1;
    return 0;
}
size_t strlen(const char *s) { size_t n = 0; while (s[n]) ++n; return n; }
int strcmp(const char *a, const char *b) {
    while (*a && *a == *b) { ++a; ++b; }
    return (unsigned char)*a < (unsigned char)*b ? -1 : (unsigned char)*a > (unsigned char)*b;
}
int strncmp(const char *a, const char *b, size_t n) {
    for (size_t i = 0; i < n; ++i) {
        unsigned char x = (unsigned char)a[i], y = (unsigned char)b[i];
        if (x != y) return x < y ? -1 : 1;
        if (!x) return 0;
    }
    return 0;
}
char *strchr(const char *s, int c) {
    for (;;) { if (*s == (char)c) return (char *)s; if (!*s) return 0; ++s; }
}
char *strncpy(char *dst, const char *src, size_t n) {
    size_t i = 0;
    for (; i < n && src[i]; ++i) dst[i] = src[i];
    for (; i < n; ++i) dst[i] = '\0';
    return dst;
}
char *strstr(const char *haystack, const char *needle) {
    if (!*needle) return (char *)haystack;
    for (const char *p = haystack; *p; ++p) {
        size_t i = 0;
        while (needle[i] && p[i] == needle[i]) ++i;
        if (!needle[i]) return (char *)p;
    }
    return 0;
}
