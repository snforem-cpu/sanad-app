#include "tcp_stream.h"
static int seq_before(uint32_t a, uint32_t b) { return (int32_t)(a-b) < 0; }
static void drain_rx(sanad_tcp_stream *s) {
    for (;;) {
        uint32_t pos=s->next_rx%SANAD_TCP_CAP;
        if (s->app_len<SANAD_TCP_CAP && s->rx_present[pos] && s->rx_tag[pos]==s->next_rx) {
            s->app_data[(s->app_head+s->app_len)%SANAD_TCP_CAP]=s->rx_data[pos];
            s->app_len++; s->rx_present[pos]=0; s->next_rx++;
            continue;
        }
        if (s->fin_pending && s->next_rx==s->fin_seq) {
            s->fin_pending=0; s->fin_seen=1; s->next_rx++;
            s->state=SANAD_TCP_CLOSE_WAIT;
        }
        break;
    }
    s->rcv_nxt=s->next_rx;
}
void sanad_tcp_init(sanad_tcp_stream *s, uint32_t rx, uint32_t tx, uint32_t win) {
    uint32_t i;
    s->next_rx=rx; s->rcv_nxt=rx; s->snd_una=tx; s->snd_nxt=tx;
    s->peer_window=win; s->state=SANAD_TCP_ESTABLISHED; s->reset=0; s->fin_seen=0;
    s->fin_pending=0; s->fin_seq=0; s->app_head=0; s->app_len=0;
    s->tx.active=0; s->tx.retries=0; s->tx.deadline=0; s->tx.len=0; s->tx.seq=tx;
    for(i=0;i<SANAD_TCP_CAP;i++) { s->rx_tag[i]=0; s->rx_present[i]=0; }
}
int sanad_tcp_receive(sanad_tcp_stream *s, uint32_t seq, const uint8_t *data, uint16_t len, int fin, int rst) {
    uint32_t i, end;
    if (s->state==SANAD_TCP_CLOSED || s->state==SANAD_TCP_RESET) return -1;
    if (rst) { s->reset=1; s->state=SANAD_TCP_RESET; s->app_len=0; s->tx.active=0; return 0; }
    if (len>SANAD_TCP_MAX_SEGMENT || (len && !data)) return -1;
    if (seq_before(seq,s->next_rx)) {
        uint32_t old=s->next_rx-seq;
        if (old>=len) {
            if (fin && old==len) { s->fin_pending=1; s->fin_seq=s->next_rx; }
            drain_rx(s);
            return 0;
        }
        data+=old; len=(uint16_t)(len-old); seq=s->next_rx;
    }
    if ((uint32_t)(seq-s->next_rx)>=SANAD_TCP_CAP || (uint32_t)(seq-s->next_rx)+len>SANAD_TCP_CAP) return -2;
    end=seq+len;
    for(i=0;i<len;i++) {
        uint32_t pos=(seq+i)%SANAD_TCP_CAP;
        if (s->rx_present[pos] && s->rx_tag[pos]==seq+i && s->rx_data[pos]!=data[i]) return -3;
        s->rx_data[pos]=data[i]; s->rx_tag[pos]=seq+i; s->rx_present[pos]=1;
    }
    if (fin) {
        if ((uint32_t)(end-s->next_rx)>=SANAD_TCP_CAP) return -2;
        if (!s->fin_pending || s->fin_seq==end) { s->fin_pending=1; s->fin_seq=end; }
        else return -3;
    }
    drain_rx(s);
    return 0;
}
int sanad_tcp_read(sanad_tcp_stream *s, uint8_t *out, uint32_t cap, uint32_t *n) {
    uint32_t i, take=s->app_len<cap?s->app_len:cap;
    if (!out || !n) return -1;
    for(i=0;i<take;i++) out[i]=s->app_data[(s->app_head+i)%SANAD_TCP_CAP];
    s->app_head=(s->app_head+take)%SANAD_TCP_CAP; s->app_len-=take; *n=take;
    drain_rx(s);
    return 0;
}
int sanad_tcp_track_tx(sanad_tcp_stream *s, const uint8_t *data, uint16_t len, uint32_t now, uint32_t timeout) {
    uint32_t i;
    if (!data || !len || len>SANAD_TCP_MAX_SEGMENT || s->tx.active) return -1;
    if (len>s->peer_window) return -2;
    s->tx.seq=s->snd_nxt; s->tx.len=len; s->tx.retries=0; s->tx.deadline=now+timeout;
    for(i=0;i<len;i++) s->tx.data[i]=data[i];
    s->tx.active=1; s->snd_nxt+=len;
    return 0;
}
int sanad_tcp_ack(sanad_tcp_stream *s, uint32_t ack, uint32_t win) {
    if (seq_before(ack,s->snd_una) || seq_before(s->snd_nxt,ack)) return -1;
    s->peer_window=win;
    if (s->tx.active && !seq_before(ack,s->tx.seq+s->tx.len)) {
        s->snd_una=ack; s->tx.active=0; return 1;
    }
    if (!s->tx.active) s->snd_una=ack;
    return 0;
}
int sanad_tcp_retransmit_due(sanad_tcp_stream *s, uint32_t now, const uint8_t **data, uint16_t *len) {
    if (!s->tx.active || seq_before(now,s->tx.deadline)) return 0;
    if (s->tx.retries>=SANAD_TCP_RETRY_LIMIT) { s->state=SANAD_TCP_RESET; s->reset=1; s->tx.active=0; return -1; }
    s->tx.retries++; s->tx.deadline=now+(200u << (s->tx.retries>4?4:s->tx.retries));
    if (data) { *data=s->tx.data; }
    if (len) { *len=s->tx.len; }
    return 1;
}
