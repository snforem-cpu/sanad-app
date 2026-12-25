#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <errno.h>
#include <stddef.h>

#define MAGIC "S23NODE"
#define VERSION 1u
#define PAGE_COUNT 8
#define PAGE_SIZE 256
#define TASK_COUNT 4
#define FILE_COUNT 2
#define FILE_DATA 128
#define FUEL_LIMIT 64

typedef struct {
    uint32_t pc, acc, status, steps;
    uint32_t code[6];
} Task;

typedef struct {
    char path[32];
    uint32_t size;
    unsigned char data[FILE_DATA];
} VFile;

typedef struct {
    char magic[8];
    uint32_t version;
    uint32_t tick;
    uint32_t resident_limit;
    uint32_t resident_pages;
    unsigned char pages[PAGE_COUNT][PAGE_SIZE];
    Task tasks[TASK_COUNT];
    VFile files[FILE_COUNT];
    uint64_t checksum;
} Snapshot;

static uint64_t hash_bytes(const unsigned char *p, size_t n) {
    uint64_t h = UINT64_C(1469598103934665603);
    for (size_t i = 0; i < n; ++i) { h ^= p[i]; h *= UINT64_C(1099511628211); }
    return h;
}
static int safe_path(const char *p) {
    if (!p || p[0] != '/' || strstr(p, "..") || strchr(p, '\\')) return 0;
    for (const char *q = p; *q; ++q)
        if (!((*q >= 'a' && *q <= 'z') || (*q >= 'A' && *q <= 'Z') ||
              (*q >= '0' && *q <= '9') || *q == '/' || *q == '_' || *q == '-' || *q == '.')) return 0;
    return 1;
}
static int write_snapshot(const char *path, Snapshot *s) {
    s->checksum = hash_bytes((const unsigned char *)s, offsetof(Snapshot, checksum));
    FILE *f = fopen(path, "wb");
    if (!f) { perror("snapshot open"); return 0; }
    int ok = fwrite(s, sizeof(*s), 1, f) == 1 && fclose(f) == 0;
    return ok;
}
static int read_snapshot(const char *path, Snapshot *s) {
    FILE *f = fopen(path, "rb");
    if (!f) { perror("snapshot read"); return 0; }
    int ok = fread(s, sizeof(*s), 1, f) == 1;
    int extra = fgetc(f);
    fclose(f);
    if (!ok || extra != EOF) { fprintf(stderr, "snapshot size invalid\n"); return 0; }
    if (memcmp(s->magic, MAGIC, 7) || s->version != VERSION) {
        fprintf(stderr, "snapshot format invalid\n"); return 0;
    }
    if (s->checksum != hash_bytes((const unsigned char *)s, offsetof(Snapshot, checksum))) {
        fprintf(stderr, "snapshot checksum mismatch\n"); return 0;
    }
    return 1;
}
static void init_state(Snapshot *s) {
    memset(s, 0, sizeof(*s));
    memcpy(s->magic, MAGIC, 7);
    s->version = VERSION;
    s->resident_limit = 2;
    s->resident_pages = 2;
    for (unsigned i = 0; i < PAGE_COUNT; ++i)
        for (unsigned j = 0; j < PAGE_SIZE; ++j) s->pages[i][j] = (unsigned char)(i ^ j);
    for (unsigned i = 0; i < TASK_COUNT; ++i) {
        s->tasks[i].code[0] = 1; /* load immediate */
        s->tasks[i].code[1] = 40u + i;
        s->tasks[i].code[2] = 2; /* add immediate */
        s->tasks[i].code[3] = 2;
        s->tasks[i].code[4] = 3; /* halt */
        s->tasks[i].code[5] = 0;
    }
    strcpy(s->files[0].path, "/welcome.txt");
    strcpy((char *)s->files[0].data, "SANAD virtual node snapshot\n");
    s->files[0].size = (uint32_t)strlen((char *)s->files[0].data);
    strcpy(s->files[1].path, "/state/health");
    strcpy((char *)s->files[1].data, "healthy");
    s->files[1].size = 7;
}
static int run_tasks(Snapshot *s) {
    unsigned fuel = FUEL_LIMIT;
    int active = 1;
    while (active && fuel--) {
        active = 0;
        for (unsigned i = 0; i < TASK_COUNT; ++i) {
            Task *t = &s->tasks[i];
            if (t->status) continue;
            active = 1;
            uint32_t op = t->code[t->pc++];
            if (op == 1) t->acc = t->code[t->pc++];
            else if (op == 2) t->acc += t->code[t->pc++];
            else if (op == 3) t->status = 1;
            else { fprintf(stderr, "invalid guest opcode\n"); return 0; }
            t->steps++;
            s->tick++;
        }
    }
    if (active && fuel == 0) { fprintf(stderr, "scheduler fuel exhausted\n"); return 0; }
    return 1;
}
static int validate_state(const Snapshot *s) {
    if (s->resident_limit != 2 || s->resident_pages > s->resident_limit) return 0;
    for (unsigned i = 0; i < TASK_COUNT; ++i)
        if (s->tasks[i].status != 1 || s->tasks[i].acc != 42u + i || s->tasks[i].steps != 3) return 0;
    for (unsigned i = 0; i < FILE_COUNT; ++i)
        if (!safe_path(s->files[i].path) || s->files[i].size > FILE_DATA) return 0;
    return 1;
}
int main(int argc, char **argv) {
    if (argc != 3) { fprintf(stderr, "usage: node create|restore|reject SNAPSHOT\n"); return 2; }
    Snapshot s;
    if (!strcmp(argv[1], "create")) {
        init_state(&s);
        if (!run_tasks(&s) || !validate_state(&s) || !write_snapshot(argv[2], &s)) return 1;
        printf("CREATE PASS: %u scheduled tasks, %u virtual pages, %u virtual files, tick=%u\n",
               TASK_COUNT, PAGE_COUNT, FILE_COUNT, s.tick);
        printf("SNAPSHOT BYTES: %zu\n", sizeof(s));
        return 0;
    }
    if (!strcmp(argv[1], "restore")) {
        if (!read_snapshot(argv[2], &s) || !validate_state(&s)) {
            fprintf(stderr, "restored state validation failed\n"); return 1;
        }
        printf("FRESH-PROCESS RESTORE PASS: tick=%u; tasks=%u; pages=%u; files=%u\n",
               s.tick, TASK_COUNT, PAGE_COUNT, FILE_COUNT);
        printf("GUEST RESULTS:");
        for (unsigned i = 0; i < TASK_COUNT; ++i) printf(" %u", s.tasks[i].acc);
        printf("\nINTEGRITY: PASS\n");
        return 0;
    }
    if (!strcmp(argv[1], "reject")) {
        if (read_snapshot(argv[2], &s)) {
            fprintf(stderr, "corrupt snapshot was accepted\n"); return 1;
        }
        printf("CORRUPTION REJECTION: PASS\n");
        return 0;
    }
    fprintf(stderr, "unknown command\n"); return 2;
}
/* Experiment 23: trigger run after workflow registration. */
