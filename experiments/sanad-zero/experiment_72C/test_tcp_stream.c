#include "tcp_stream.h"
#include <stdio.h>
#include <string.h>
#define CHECK(x) do { if(!(x)) { printf("FAIL line %d: %s\n",__LINE__,#x); return 1; } } while(0)
int main(void) {
    sanad_tcp_stream s; uint8_t out[64]; uint32_t n; const uint8_t *retry; uint16_t retry_len;
    const uint8_t a[]="world", b[]="hello "; const uint8_t tx[]="request";
    sanad_tcp_init(&s,1000,5000,64);
    CHECK(sanad_tcp_receive(&s,1006,a,5,0,0)==0);
    CHECK(s.app_len==0 && s.rcv_nxt==1000);
    CHECK(sanad_tcp_receive(&s,1000,b,6,0,0)==0);
    CHECK(s.rcv_nxt==1011 && s.app_len==11);
    CHECK(sanad_tcp_read(&s,out,sizeof(out),&n)==0 && n==11);
    CHECK(memcmp(out,"hello world",11)==0);
    CHECK(sanad_tcp_receive(&s,1000,b,6,0,0)==0); /* old duplicate */
    CHECK(sanad_tcp_receive(&s,1011,(const uint8_t*)"!",1,0,0)==0);
    CHECK(sanad_tcp_read(&s,out,sizeof(out),&n)==0 && n==1 && out[0]=='!');
    CHECK(sanad_tcp_track_tx(&s,tx,7,10,100)==0);
    CHECK(sanad_tcp_track_tx(&s,tx,7,10,100)<0); /* bounded one-flight slot */
    CHECK(sanad_tcp_retransmit_due(&s,109,&retry,&retry_len)==0);
    CHECK(sanad_tcp_retransmit_due(&s,110,&retry,&retry_len)==1 && retry_len==7 && memcmp(retry,tx,7)==0);
    CHECK(sanad_tcp_ack(&s,5007,32)==1 && !s.tx.active && s.peer_window==32);
    CHECK(sanad_tcp_ack(&s,9000,32)<0); /* ACK beyond snd_nxt */
    CHECK(sanad_tcp_receive(&s,1013,(const uint8_t*)"y",1,0,0)==0); /* buffered out of order */
    CHECK(sanad_tcp_receive(&s,1013,(const uint8_t*)"x",1,0,0)==-3); /* conflicting overlap */
    CHECK(sanad_tcp_receive(&s,1012,(const uint8_t*)"a",1,0,0)==0); /* closes the gap */
    CHECK(s.rcv_nxt==1014);
    CHECK(sanad_tcp_receive(&s,1014,0,0,1,0)==0); /* FIN after buffered bytes */
    CHECK(s.fin_seen && s.state==SANAD_TCP_CLOSE_WAIT);
    sanad_tcp_init(&s,0xFFFFFFFEu,20,10);
    CHECK(sanad_tcp_receive(&s,0,(const uint8_t*)"cd",2,1,0)==0); /* wrap + deferred FIN */
    CHECK(!s.fin_seen && s.rcv_nxt==0xFFFFFFFEu);
    CHECK(sanad_tcp_receive(&s,0xFFFFFFFEu,(const uint8_t*)"ab",2,0,0)==0);
    CHECK(s.fin_seen && s.rcv_nxt==3u);
    CHECK(sanad_tcp_read(&s,out,sizeof(out),&n)==0 && n==4 && memcmp(out,"abcd",4)==0);
    CHECK(sanad_tcp_track_tx(&s,tx,7,0,1)==0);
    CHECK(sanad_tcp_retransmit_due(&s,1,&retry,&retry_len)==1);
    CHECK(sanad_tcp_retransmit_due(&s,401,&retry,&retry_len)==1);
    CHECK(sanad_tcp_retransmit_due(&s,1201,&retry,&retry_len)==1);
    CHECK(sanad_tcp_retransmit_due(&s,2801,&retry,&retry_len)==1);
    CHECK(sanad_tcp_retransmit_due(&s,6001,&retry,&retry_len)==1);
    CHECK(sanad_tcp_retransmit_due(&s,9201,&retry,&retry_len)==-1 && s.state==SANAD_TCP_RESET);
    uint8_t max_payload[SANAD_TCP_MAX_SEGMENT+1u];
    memset(max_payload,0x5A,sizeof(max_payload));
    sanad_tcp_init(&s,100,200,4096);
    CHECK(sanad_tcp_receive(&s,100,max_payload,SANAD_TCP_MAX_SEGMENT,0,0)==0);
    CHECK(s.app_len==SANAD_TCP_MAX_SEGMENT);
    CHECK(sanad_tcp_receive(&s,100u+SANAD_TCP_MAX_SEGMENT,max_payload,SANAD_TCP_MAX_SEGMENT+1u,0,0)==-1);
    sanad_tcp_init(&s,1,1,10);
    CHECK(sanad_tcp_receive(&s,1,0,0,0,1)==0 && s.state==SANAD_TCP_RESET);
    puts("EXPERIMENT 72C TCP STREAM CORE TESTS: PASS");
    return 0;
}
