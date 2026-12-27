#include <stdint.h>
#define COM1 0x3F8
static inline void outb(uint16_t port, uint8_t value) {
    __asm__ volatile("outb %0,%1" :: "a"(value), "Nd"(port));
}
static inline uint8_t inb(uint16_t port) {
    uint8_t value;
    __asm__ volatile("inb %1,%0" : "=a"(value) : "Nd"(port));
    return value;
}
static void serial_init(void) {
    outb(COM1 + 1, 0);
    outb(COM1 + 3, 0x80);
    outb(COM1, 3);
    outb(COM1 + 1, 0);
    outb(COM1 + 3, 3);
    outb(COM1 + 2, 0xC7);
    outb(COM1 + 4, 0x0B);
}
static void serial_write(const char *s) {
    while (*s) {
        while (!(inb(COM1 + 5) & 32)) { }
        outb(COM1, (uint8_t)*s++);
    }
}
extern int sanad_tls_guest_init_probe(void);
extern void kernel_main_tcp(void);
void kernel_main(void) {
    serial_init();
    serial_write("Mbed TLS guest initialization starting\r\n");
    int rc = sanad_tls_guest_init_probe();
    if (rc != 0) {
        serial_write("MBEDTLS GUEST INIT: FAIL\r\n");
        for (;;) __asm__ volatile("cli; hlt");
    }
    serial_write("MBEDTLS GUEST INIT AND BOUNDED ALLOCATOR: PASS\r\n");
    kernel_main_tcp();
}
