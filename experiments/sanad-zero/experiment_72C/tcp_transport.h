#ifndef SANAD_TCP_TRANSPORT_H
#define SANAD_TCP_TRANSPORT_H
#include <stdint.h>
int sanad_net_tcp_open(uint32_t peer_ip,uint16_t local_port,uint16_t peer_port,uint32_t initial_seq);
int sanad_net_tcp_send(const uint8_t *data,uint32_t length);
int sanad_net_tcp_recv(uint8_t *out,uint32_t capacity,uint32_t *received);
#endif
