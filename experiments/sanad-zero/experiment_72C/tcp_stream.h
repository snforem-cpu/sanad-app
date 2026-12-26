#ifndef SANAD_TCP_STREAM_H
#define SANAD_TCP_STREAM_H
#include <stddef.h>
#include <stdint.h>
#define SANAD_TCP_CAP 4096u
#define SANAD_TCP_MAX_SEGMENT 1460u
#define SANAD_TCP_RETRY_LIMIT 5u
typedef struct {
    uint32_t seq;
    uint16_t len;
    uint8_t data[SANAD_TCP_MAX_SEGMENT];
    uint8_t active;
    uint8_t retries;
    uint32_t deadline;
} sanad_tcp_tx_slot;
typedef struct {
    uint32_t next_rx;
    uint32_t rcv_nxt;
    uint32_t snd_una;
    uint32_t snd_nxt;
    uint32_t peer_window;
    uint8_t state;
    uint8_t reset;
    uint8_t fin_seen;
    uint8_t rx_data[SANAD_TCP_CAP];
    uint32_t rx_tag[SANAD_TCP_CAP];
    uint8_t rx_present[SANAD_TCP_CAP];
    uint8_t fin_pending;
    uint32_t fin_seq;
    uint8_t app_data[SANAD_TCP_CAP];
    uint32_t app_head;
    uint32_t app_len;
    sanad_tcp_tx_slot tx;
} sanad_tcp_stream;
enum { SANAD_TCP_CLOSED=0, SANAD_TCP_ESTABLISHED=1, SANAD_TCP_FIN_WAIT=2, SANAD_TCP_CLOSE_WAIT=3, SANAD_TCP_RESET=4 };
void sanad_tcp_init(sanad_tcp_stream *s, uint32_t initial_rx, uint32_t initial_tx, uint32_t peer_window);
int sanad_tcp_receive(sanad_tcp_stream *s, uint32_t seq, const uint8_t *data, uint16_t len, int fin, int rst);
int sanad_tcp_read(sanad_tcp_stream *s, uint8_t *out, uint32_t cap, uint32_t *read_len);
int sanad_tcp_track_tx(sanad_tcp_stream *s, const uint8_t *data, uint16_t len, uint32_t now, uint32_t timeout);
int sanad_tcp_ack(sanad_tcp_stream *s, uint32_t ack, uint32_t advertised_window);
int sanad_tcp_retransmit_due(sanad_tcp_stream *s, uint32_t now, const uint8_t **data, uint16_t *len);
#endif
