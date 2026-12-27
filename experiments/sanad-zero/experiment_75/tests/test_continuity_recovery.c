#include "../sanad_continuity_recovery.h"
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

typedef struct {
    uint64_t seen[4];
    uint32_t count;
    uint64_t fail_once_at;
    uint32_t fail_count;
} replay_context;

static int apply_event(void *opaque, const sanad_continuity_event *event) {
    replay_context *ctx = (replay_context *)opaque;
    if (event->sequence == ctx->fail_once_at && ctx->fail_count == 0) {
        ctx->fail_count++;
        return -1;
    }
    /* Simulate an idempotent sink: duplicate operation IDs have no second effect. */
    for (uint32_t i = 0; i < ctx->count; ++i) {
        if (ctx->seen[i] == event->operation_id) return 0;
    }
    assert(ctx->count < 4);
    ctx->seen[ctx->count++] = event->operation_id;
    return 0;
}

int main(void) {
    const uint8_t state[] = "restored-state";
    const uint8_t p1[] = "create";
    const uint8_t p2[] = "publish";
    const uint8_t p3[] = "notify";
    sanad_continuity_event events[3] = {
        {21, 9001, 1, sizeof(p1)-1, p1},
        {22, 9002, 2, sizeof(p2)-1, p2},
        {23, 9003, 3, sizeof(p3)-1, p3}
    };
    sanad_continuity_view view = {4, 20, sizeof(state)-1, 3, state, events};
    replay_context ctx;
    sanad_continuity_recovery_report report;

    memset(&ctx, 0, sizeof(ctx));
    ctx.fail_once_at = 22;
    assert(sanad_continuity_replay(&view, apply_event, &ctx, &report) == -3);
    assert(report.replayed_count == 1);
    assert(report.last_sequence == 21);
    assert(report.failed_sequence == 22);
    assert(ctx.count == 1);

    /* Retry replays from the checkpoint; the sink's operation-ID dedupe
       prevents the first successful operation from being applied twice. */
    assert(sanad_continuity_replay(&view, apply_event, &ctx, &report) == 0);
    assert(report.replayed_count == 3);
    assert(report.last_sequence == 23);
    assert(report.failed_sequence == 0);
    assert(ctx.count == 3);

    /* Duplicate operation IDs in one log are rejected before the duplicate
       operation is applied. */
    events[2].operation_id = events[1].operation_id;
    memset(&ctx, 0, sizeof(ctx));
    assert(sanad_continuity_replay(&view, apply_event, &ctx, &report) == -2);
    assert(report.replayed_count == 2);
    assert(ctx.count == 2);

    assert(sanad_continuity_replay(NULL, apply_event, &ctx, &report) == -1);
    puts("SANAD_CONTINUITY_RECOVERY_TESTS: PASS");
    return 0;
}
