#include <stdint.h>
#include <stddef.h>

#define COM1 0x3F8
#define PAGE_SIZE 4096u
#define PAGE_COUNT 32u
#define BLOCK_SIZE 512u
#define BLOCK_COUNT 4u
#define TASK_COUNT 3u

static inline void outb(uint16_t port, uint8_t value) {
    __asm__ volatile ("outb %0, %1" : : "a"(value), "Nd"(port));
}
static inline uint8_t inb(uint16_t port) {
    uint8_t value;
    __asm__ volatile ("inb %1, %0" : "=a"(value) : "Nd"(port));
    return value;
}
static void serial_init(void) {
    outb(COM1 + 1, 0); outb(COM1 + 3, 0x80);
    outb(COM1 + 0, 3); outb(COM1 + 1, 0);
    outb(COM1 + 3, 3); outb(COM1 + 2, 0xC7);
    outb(COM1 + 4, 0x0B);
}
static void putc(char c) {
    while ((inb(COM1 + 5) & 0x20) == 0) { }
    outb(COM1, (uint8_t)c);
}
static void write(const char *s) { while (*s) putc(*s++); }

static uint8_t page_pool[PAGE_COUNT][PAGE_SIZE] __attribute__((aligned(PAGE_SIZE)));
static uint32_t page_bitmap;
static void *page_alloc(void) {
    for (uint32_t i = 0; i < PAGE_COUNT; ++i) {
        uint32_t bit = 1u << i;
        if ((page_bitmap & bit) == 0) {
            page_bitmap |= bit;
            for (uint32_t j = 0; j < PAGE_SIZE; ++j) page_pool[i][j] = 0;
            return page_pool[i];
        }
    }
    return 0;
}
static int page_free(void *p) {
    for (uint32_t i = 0; i < PAGE_COUNT; ++i) {
        if (p == (void *)page_pool[i]) {
            uint32_t bit = 1u << i;
            if ((page_bitmap & bit) == 0) return 0;
            page_bitmap &= ~bit;
            return 1;
        }
    }
    return 0;
}

static uint8_t ram_blocks[BLOCK_COUNT][BLOCK_SIZE];
static int block_write(uint32_t block, const uint8_t *src) {
    if (block >= BLOCK_COUNT) return 0;
    for (uint32_t i = 0; i < BLOCK_SIZE; ++i) ram_blocks[block][i] = src[i];
    return 1;
}
static int block_read(uint32_t block, uint8_t *dst) {
    if (block >= BLOCK_COUNT) return 0;
    for (uint32_t i = 0; i < BLOCK_SIZE; ++i) dst[i] = ram_blocks[block][i];
    return 1;
}

typedef struct {
    uint32_t id;
    uint32_t remaining;
    uint32_t completed;
    uint32_t checksum;
    uint8_t *workspace;
} task_t;
static task_t tasks[TASK_COUNT];
static uint32_t scheduler_ticks;

static void task_step(task_t *task) {
    uint32_t value = task->id * 100u + task->completed + 1u;
    task->workspace[task->completed] = (uint8_t)value;
    task->checksum += value;
    task->completed++;
    task->remaining--;
    scheduler_ticks++;
}
static void schedule(void) {
    uint32_t active = TASK_COUNT;
    while (active != 0) {
        for (uint32_t i = 0; i < TASK_COUNT; ++i) {
            if (tasks[i].remaining != 0) task_step(&tasks[i]);
        }
        active = 0;
        for (uint32_t i = 0; i < TASK_COUNT; ++i)
            if (tasks[i].remaining != 0) active++;
    }
}

void kernel_main(void) {
    serial_init();
    write("SANAD EXPERIMENT 25: KERNEL RESOURCE MANAGEMENT\r\n");

    void *a = page_alloc();
    void *b = page_alloc();
    void *c = page_alloc();
    if (!a || !b || !c || a == b || b == c || a == c) {
        write("PAGE ALLOCATOR: FAIL\r\n"); for (;;) __asm__ volatile ("cli; hlt");
    }
    ((uint8_t *)a)[0] = 0xA5;
    if (!page_free(b) || page_free(b) || page_alloc() != b || ((uint8_t *)a)[0] != 0xA5) {
        write("PAGE ALLOCATOR: FAIL\r\n"); for (;;) __asm__ volatile ("cli; hlt");
    }
    write("KERNEL PAGE ALLOCATOR: PASS (32 PAGES, ALLOC/FREE/REUSE)\r\n");

    uint8_t source[BLOCK_SIZE], target[BLOCK_SIZE];
    uint32_t expected = 0, actual = 0;
    for (uint32_t i = 0; i < BLOCK_SIZE; ++i) {
        source[i] = (uint8_t)((i * 17u + 31u) & 0xFFu);
        expected += source[i];
    }
    if (!block_write(2, source) || !block_read(2, target)) {
        write("RAM BLOCK STORE: FAIL\r\n"); for (;;) __asm__ volatile ("cli; hlt");
    }
    for (uint32_t i = 0; i < BLOCK_SIZE; ++i) {
        if (source[i] != target[i]) {
            write("RAM BLOCK STORE: FAIL\r\n"); for (;;) __asm__ volatile ("cli; hlt");
        }
        actual += target[i];
    }
    if (actual != expected || block_read(BLOCK_COUNT, target)) {
        write("RAM BLOCK STORE: FAIL\r\n"); for (;;) __asm__ volatile ("cli; hlt");
    }
    write("KERNEL RAM BLOCK STORE: PASS (WRITE/READ/BOUNDS)\r\n");

    for (uint32_t i = 0; i < TASK_COUNT; ++i) {
        tasks[i].id = i + 1;
        tasks[i].remaining = 3;
        tasks[i].completed = 0;
        tasks[i].checksum = 0;
        tasks[i].workspace = (uint8_t *)page_alloc();
        if (!tasks[i].workspace) {
            write("COOPERATIVE SCHEDULER: FAIL\r\n"); for (;;) __asm__ volatile ("cli; hlt");
        }
    }
    schedule();
    for (uint32_t i = 0; i < TASK_COUNT; ++i) {
        uint32_t expected_sum = (i + 1) * 100u * 3u + 6u;
        if (tasks[i].completed != 3 || tasks[i].remaining != 0 ||
            tasks[i].checksum != expected_sum) {
            write("COOPERATIVE SCHEDULER: FAIL\r\n"); for (;;) __asm__ volatile ("cli; hlt");
        }
    }
    if (scheduler_ticks != TASK_COUNT * 3u) {
        write("COOPERATIVE SCHEDULER: FAIL\r\n"); for (;;) __asm__ volatile ("cli; hlt");
    }
    write("KERNEL COOPERATIVE TASK SCHEDULER: PASS (3 TASKS, 9 DISPATCHES)\r\n");
    write("EXPERIMENT 25 RESULT: PASS\r\n");
    write("LIMIT: RAM BLOCK STORE IS VOLATILE; SCHEDULER IS COOPERATIVE, NOT PREEMPTIVE.\r\n");
    write("PHYSICAL MEMORY AND CPU ARE STILL PROVIDED BY THE HOST HARDWARE.\r\n");
    write("KERNEL IDLE: HALT LOOP ENTERED\r\n");
    for (;;) __asm__ volatile ("cli; hlt");
}
