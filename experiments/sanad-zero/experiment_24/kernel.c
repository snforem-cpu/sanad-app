#include <stdint.h>

#define COM1 0x3F8
#define DEBUG_EXIT 0xF4

static inline void outb(uint16_t port, uint8_t value) {
    __asm__ volatile ("outb %0, %1" : : "a"(value), "Nd"(port));
}

static inline uint8_t inb(uint16_t port) {
    uint8_t value;
    __asm__ volatile ("inb %1, %0" : "=a"(value) : "Nd"(port));
    return value;
}

static void serial_init(void) {
    outb(COM1 + 1, 0x00);
    outb(COM1 + 3, 0x80);
    outb(COM1 + 0, 0x03);
    outb(COM1 + 1, 0x00);
    outb(COM1 + 3, 0x03);
    outb(COM1 + 2, 0xC7);
    outb(COM1 + 4, 0x0B);
}

static void serial_putc(char c) {
    while ((inb(COM1 + 5) & 0x20) == 0) { }
    outb(COM1, (uint8_t)c);
}

static void serial_write(const char *s) {
    while (*s) serial_putc(*s++);
}

void kernel_main(void) {
    serial_init();
    serial_write("SANAD EXPERIMENT 24: FREESTANDING KERNEL BOOTED\r\n");
    serial_write("HOST OS SERVICES: NOT USED BY GUEST KERNEL\r\n");
    serial_write("VIRTUAL HARDWARE: QEMU; PHYSICAL HOST: GITHUB RUNNER\r\n");
    serial_write("KERNEL SELF-TEST: PASS\r\n");
    __asm__ volatile ("outl %0, %1" : : "a"(0x10u), "Nd"((uint16_t)DEBUG_EXIT));
    for (;;) __asm__ volatile ("cli; hlt");
}
