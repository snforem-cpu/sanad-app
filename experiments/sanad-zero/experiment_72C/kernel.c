#include <stdint.h>
#include "tcp_stream.h"
static sanad_tcp_stream tcp_stream;
static int tcp_stream_active;
static uint32_t tcp_peer_ip;
static uint16_t tcp_local_port,tcp_peer_port;
#define COM 0x3F8
#define PCI_ADDR 0xCF8
#define PCI_DATA 0xCFC
#define GUEST_IP0 10
#define GUEST_IP1 0
#define GUEST_IP2 2
#define GUEST_IP3 15
#define GW_IP0 10
#define GW_IP1 0
#define GW_IP2 2
#define GW_IP3 2
static uint16_t io;
static uint8_t mac[6],gwmac[6];
static uint8_t rx[65536+16] __attribute__((aligned(256)));
static uint8_t tx[4][2048] __attribute__((aligned(16)));
static uint32_t rxoff,txidx;
static uint8_t frame[1600];
static inline void outb(uint16_t p,uint8_t v){__asm__ volatile("outb %0,%1"::"a"(v),"Nd"(p));}
static inline uint8_t inb(uint16_t p){uint8_t v;__asm__ volatile("inb %1,%0":"=a"(v):"Nd"(p));return v;}
static inline void outw(uint16_t p,uint16_t v){__asm__ volatile("outw %0,%1"::"a"(v),"Nd"(p));}
static inline uint16_t inw(uint16_t p){uint16_t v;__asm__ volatile("inw %1,%0":"=a"(v):"Nd"(p));return v;}
static inline void outl(uint16_t p,uint32_t v){__asm__ volatile("outl %0,%1"::"a"(v),"Nd"(p));}
static inline uint32_t inl(uint16_t p){uint32_t v;__asm__ volatile("inl %1,%0":"=a"(v):"Nd"(p));return v;}
static void say(const char*s){while(*s){while(!(inb(COM+5)&32)){}outb(COM,*s++);}}
static void fail(const char*s){say(s);for(;;)__asm__ volatile("cli;hlt");}
static void pass(const char*s){say(s);say(": PASS\r\n");}
static uint32_t pci(uint8_t d,uint8_t r){outl(PCI_ADDR,0x80000000u|((uint32_t)d<<11)|(r&0xFCu));return inl(PCI_DATA);}
static void pciw(uint8_t d,uint8_t r,uint32_t v){outl(PCI_ADDR,0x80000000u|((uint32_t)d<<11)|(r&0xFCu));outl(PCI_DATA,v);}
static int nic_init(void){
 int found=0;
 for(uint8_t d=0;d<32;d++){uint32_t id=pci(d,0);if((id&65535u)==0x10ECu&&(id>>16)==0x8139u){uint32_t bar=pci(d,0x10);if(!(bar&1u))return 0;io=(uint16_t)(bar&0xFFFCu);pciw(d,4,pci(d,4)|5u);found=1;break;}}
 if(!found)return 0;
 outb(io+0x37,0x10);uint32_t n=1000000;while((inb(io+0x37)&0x10)&&n--){}if(!n)return 0;
 for(int i=0;i<6;i++)mac[i]=inb(io+i);
 outl(io+0x30,(uint32_t)(uintptr_t)rx);outw(io+0x3C,0);outw(io+0x3E,0xFFFF);outl(io+0x44,0x0000188F);outl(io+0x40,0x03000700);rxoff=0;outw(io+0x38,0xFFF0);outb(io+0x37,0x0C);
 return (inb(io+0x37)&0x0C)==0x0C;
}
static int sendf(const uint8_t*p,uint32_t len){if(len<14||len>2048)return 0;uint32_t d=txidx&3;for(uint32_t i=0;i<len;i++)tx[d][i]=p[i];outl(io+0x20+d*4,(uint32_t)(uintptr_t)tx[d]);outl(io+0x10+d*4,len);for(uint32_t i=0;i<2000000;i++){uint32_t s=inl(io+0x10+d*4);if(s&(1u<<15)){txidx=(d+1)&3;return 1;}if(s&(1u<<14))return 0;}return 0;}
static int recvf(uint8_t*out,uint32_t cap,uint32_t*len){for(uint32_t tries=0;tries<5000000;tries++){uint16_t c=inw(io+0x3A);if((uint16_t)rxoff==c)continue;uint16_t st=(uint16_t)rx[rxoff]|((uint16_t)rx[(rxoff+1)&65535]<<8);uint16_t sz=(uint16_t)rx[(rxoff+2)&65535]|((uint16_t)rx[(rxoff+3)&65535]<<8);if(sz<18||sz>1600||!(st&1))return 0;uint32_t l=sz-4;if(l>cap)return 0;for(uint32_t i=0;i<l;i++)out[i]=rx[(rxoff+4+i)&65535];rxoff=(rxoff+4+sz+3)&~3u;rxoff&=65535;outw(io+0x38,(uint16_t)(rxoff-16));*len=l;return 1;}return 0;}
static void p16(uint8_t*p,uint16_t v){p[0]=v>>8;p[1]=v;}
static void p32(uint8_t*p,uint32_t v){p[0]=v>>24;p[1]=v>>16;p[2]=v>>8;p[3]=v;}
static uint16_t g16(const uint8_t*p){return ((uint16_t)p[0]<<8)|p[1];}
static uint32_t g32(const uint8_t*p){return ((uint32_t)p[0]<<24)|((uint32_t)p[1]<<16)|((uint32_t)p[2]<<8)|p[3];}
static uint16_t sum16(const uint8_t*p,uint32_t n){uint32_t s=0;for(uint32_t i=0;i+1<n;i+=2)s+=((uint32_t)p[i]<<8)|p[i+1];if(n&1)s+=(uint32_t)p[n-1]<<8;while(s>>16)s=(s&65535)+(s>>16);return (uint16_t)~s;}
static uint16_t tcpsum(const uint8_t*ip,const uint8_t*t,uint32_t n){uint32_t s=0;for(int i=0;i<4;i+=2){s+=((uint32_t)ip[12+i]<<8)|ip[13+i];s+=((uint32_t)ip[16+i]<<8)|ip[17+i];}s+=6+n;for(uint32_t i=0;i+1<n;i+=2)s+=((uint32_t)t[i]<<8)|t[i+1];if(n&1)s+=(uint32_t)t[n-1]<<8;while(s>>16)s=(s&65535)+(s>>16);return (uint16_t)~s;}
static void arp_gateway(void){
 uint8_t f[60]={0};for(int i=0;i<6;i++){f[i]=255;f[6+i]=mac[i];}p16(f+12,0x0806);p16(f+14,1);p16(f+16,0x0800);f[18]=6;f[19]=4;p16(f+20,1);for(int i=0;i<6;i++)f[22+i]=mac[i];f[28]=GUEST_IP0;f[29]=GUEST_IP1;f[30]=GUEST_IP2;f[31]=GUEST_IP3;f[38]=GW_IP0;f[39]=GW_IP1;f[40]=GW_IP2;f[41]=GW_IP3;
 if(!sendf(f,42))fail("ARP REQUEST TX FAILED\r\n");
 for(int tries=0;tries<30;tries++){uint32_t l;if(!recvf(frame,sizeof(frame),&l))continue;if(l>=42&&g16(frame+12)==0x0806&&g16(frame+20)==2&&frame[28]==GW_IP0&&frame[29]==GW_IP1&&frame[30]==GW_IP2&&frame[31]==GW_IP3){for(int i=0;i<6;i++)gwmac[i]=frame[22+i];pass("GATEWAY ARP RESOLUTION");return;}}
 fail("GATEWAY ARP REPLY TIMEOUT\r\n");
}
static int tcp_send(uint32_t dst,uint16_t sport,uint16_t dport,uint32_t seq,uint32_t ack,uint8_t flags,const uint8_t*data,uint32_t n){
 uint32_t tl=20+n,il=20+tl,fl=14+il;if(fl>sizeof(frame))return 0;uint8_t f[1500]={0};for(int i=0;i<6;i++){f[i]=gwmac[i];f[6+i]=mac[i];}p16(f+12,0x0800);uint8_t*ip=f+14;ip[0]=0x45;p16(ip+2,il);p16(ip+4,0x7171);p16(ip+6,0x4000);ip[8]=64;ip[9]=6;ip[12]=GUEST_IP0;ip[13]=GUEST_IP1;ip[14]=GUEST_IP2;ip[15]=GUEST_IP3;p32(ip+16,dst);p16(ip+10,sum16(ip,20));uint8_t*t=ip+20;p16(t,sport);p16(t+2,dport);p32(t+4,seq);p32(t+8,ack);t[12]=0x50;t[13]=flags;p16(t+14,4096);for(uint32_t i=0;i<n;i++)t[20+i]=data[i];p16(t+16,tcpsum(ip,t,tl));return sendf(f,fl);
}
static int tcp_recv(uint16_t sport,uint16_t dport,uint32_t*seq,uint32_t*ack,uint8_t*flags,uint8_t*out,uint32_t*plen){
 for(int tries=0;tries<60;tries++){uint32_t l;if(!recvf(frame,sizeof(frame),&l))continue;if(l<54||g16(frame+12)!=0x0800)continue;uint8_t*ip=frame+14;uint32_t ihl=(ip[0]&15)*4;if((ip[0]>>4)!=4||ihl<20||ip[9]!=6||ip[16]!=GUEST_IP0||ip[17]!=GUEST_IP1||ip[18]!=GUEST_IP2||ip[19]!=GUEST_IP3)continue;uint8_t*t=ip+ihl;if(g16(t)!=dport||g16(t+2)!=sport)continue;uint32_t thl=(t[12]>>4)*4;if(thl<20||l<14+ihl+thl)continue;uint32_t iplen=g16(ip+2);if(iplen<ihl+thl||iplen>l-14||iplen-ihl-thl>1460)continue;if(sum16(ip,ihl)!=0||tcpsum(ip,t,iplen-ihl)!=0)continue;if(tcp_peer_ip&&g32(ip+12)!=tcp_peer_ip)continue;*seq=g32(t+4);*ack=g32(t+8);*flags=t[13];*plen=iplen-ihl-thl;
 if(tcp_stream_active){
   (void)sanad_tcp_ack(&tcp_stream,*ack,g16(t+14));
   if(sanad_tcp_receive(&tcp_stream,*seq,t+thl,(uint16_t)*plen,(*flags&0x01)!=0,(*flags&0x04)!=0)<0) fail("TCP STREAM RECEIVE REJECTED\\r\\n");
   if((*plen||(*flags&0x01)) && !tcp_send(tcp_peer_ip,tcp_local_port,tcp_peer_port,tcp_stream.snd_nxt,tcp_stream.rcv_nxt,0x10,0,0)) fail("TCP STREAM ACK TX FAILED\\r\\n");
 }
 for(uint32_t i=0;i<*plen;i++) { out[i]=t[thl+i]; }
 return 1;}
 return 0;
}
static void outbound_tcp_test(void){
 const uint32_t dst=0x0A000202u;const uint16_t sport=49152,dport=18083;tcp_peer_ip=dst;tcp_local_port=sport;tcp_peer_port=dport;uint32_t seq=0x13572468,rs=0,ra=0;uint8_t flags=0,payload[1460];uint32_t n=0;
 if(!tcp_send(dst,sport,dport,seq,0,0x02,0,0))fail("OUTBOUND TCP SYN TX FAILED\r\n");
 if(!tcp_recv(sport,dport,&rs,&ra,&flags,payload,&n)||!(flags&0x12)||ra!=seq+1)fail("OUTBOUND TCP SYN-ACK INVALID OR TIMEOUT\r\n");
 pass("OUTBOUND TCP SYN-ACK RECEIVED");
 sanad_tcp_init(&tcp_stream,rs+1,seq+1,4096u); tcp_stream_active=1;
 if(!tcp_send(dst,sport,dport,seq+1,rs+1,0x10,0,0))fail("OUTBOUND TCP ACK TX FAILED\r\n");
 const char req[]="GET /probe HTTP/1.0\r\nHost: sanad.local\r\nConnection: close\r\n\r\n";
 if(sanad_tcp_track_tx(&tcp_stream,(const uint8_t*)req,(uint16_t)(sizeof(req)-1),0,500)!=0) fail("TCP STREAM TX QUEUE FAILED\\r\\n");
 if(!tcp_send(dst,sport,dport,seq+1,rs+1,0x18,(const uint8_t*)req,sizeof(req)-1))fail("OUTBOUND TCP DATA TX FAILED\r\n");
 int got_data=0;for(int attempt=0;attempt<8;attempt++){if(!tcp_recv(sport,dport,&rs,&ra,&flags,payload,&n))break;if(n>0){got_data=1;break;}if(flags&0x04)fail("OUTBOUND TCP CONNECTION RESET\\r\\n");}if(!got_data)fail("OUTBOUND TCP RESPONSE TIMEOUT\\r\\n");
 int ok=0;const char marker[]="SANAD-OUTBOUND-TCP-OK";for(uint32_t i=0;i+sizeof(marker)-1<=n;i++){uint32_t j=0;while(j<sizeof(marker)-1&&payload[i+j]==(uint8_t)marker[j])j++;if(j==sizeof(marker)-1)ok=1;}
 if(!ok)fail("OUTBOUND TCP RESPONSE CONTENT INVALID\r\n");
 uint8_t stream_response[1460]; uint32_t stream_len=0;
 if(sanad_tcp_read(&tcp_stream,stream_response,sizeof(stream_response),&stream_len)!=0 || stream_len!=n) fail("TCP STREAM APP READ FAILED\\r\\n");
 for(uint32_t k=0;k<stream_len;k++) if(stream_response[k]!=payload[k]) fail("TCP STREAM DATA MISMATCH\\r\\n");
 pass("TCP STREAM GUEST RECEIVE PATH");
 pass("OUTBOUND TCP HTTP RESPONSE VERIFIED");
}
static int tcp_nic_ready;
static int tcp_gateway_ready;
int sanad_net_tcp_open(uint32_t peer_ip,uint16_t local_port,uint16_t peer_port,uint32_t initial_seq) {
 uint32_t rs=0,ra=0,n=0;uint8_t flags=0,payload[1460];
 if(!tcp_nic_ready){if(!nic_init())return -1;tcp_nic_ready=1;}
 if(!tcp_gateway_ready){arp_gateway();tcp_gateway_ready=1;}
 tcp_peer_ip=peer_ip;tcp_local_port=local_port;tcp_peer_port=peer_port;tcp_stream_active=0;
 if(!tcp_send(peer_ip,local_port,peer_port,initial_seq,0,0x02,0,0))return -2;
 int connected=0;
 for(int attempt=0;attempt<8;attempt++){
   if(!tcp_recv(local_port,peer_port,&rs,&ra,&flags,payload,&n))continue;
   if(flags&0x04)return -3;
   if((flags&0x12)==0x12&&ra==initial_seq+1u){connected=1;break;}
 }
 if(!connected)return -4;
 sanad_tcp_init(&tcp_stream,rs+1u,initial_seq+1u,4096u);
 tcp_stream_active=1;
 if(!tcp_send(peer_ip,local_port,peer_port,initial_seq+1u,rs+1u,0x10,0,0)){tcp_stream_active=0;return -5;}
 return 0;
}
int sanad_net_tcp_send(const uint8_t *data,uint32_t length) {
 uint32_t offset=0,clock=0;
 if(!tcp_stream_active||(!data&&length))return -1;
 while(offset<length){
   uint16_t chunk=(uint16_t)((length-offset)>512u?512u:(length-offset));
   if(sanad_tcp_track_tx(&tcp_stream,data+offset,chunk,clock,500u)!=0)return -2;
   if(!tcp_send(tcp_peer_ip,tcp_local_port,tcp_peer_port,tcp_stream.tx.seq,tcp_stream.rcv_nxt,0x18,tcp_stream.tx.data,chunk))return -3;
   int acked=0;
   for(int attempt=0;attempt<8;attempt++){
     uint32_t rs=0,ra=0,n=0;uint8_t flags=0,payload[1460];
     if(tcp_recv(tcp_local_port,tcp_peer_port,&rs,&ra,&flags,payload,&n)){
       if(tcp_stream.reset)return -4;
       if(!tcp_stream.tx.active){acked=1;break;}
     }
     if(tcp_stream.tx.active){
       const uint8_t *retry_data=0;uint16_t retry_len=0;
       int retry=sanad_tcp_retransmit_due(&tcp_stream,clock+1000u,&retry_data,&retry_len);
       clock+=1000u;
       if(retry<0)return -5;
       if(retry>0&&!tcp_send(tcp_peer_ip,tcp_local_port,tcp_peer_port,tcp_stream.tx.seq,tcp_stream.rcv_nxt,0x18,retry_data,retry_len))return -6;
     }
   }
   if(!acked)return -7;
   offset+=chunk;
 }
 return 0;
}
int sanad_net_tcp_recv(uint8_t *out,uint32_t capacity,uint32_t *received) {
 if(!tcp_stream_active||!out||!received)return -1;
 *received=0;
 if(tcp_stream.app_len)return sanad_tcp_read(&tcp_stream,out,capacity,received);
 for(int attempt=0;attempt<16;attempt++){
   uint32_t rs=0,ra=0,n=0;uint8_t flags=0,payload[1460];
   if(tcp_recv(tcp_local_port,tcp_peer_port,&rs,&ra,&flags,payload,&n)){
     if(tcp_stream.reset)return -2;
     if(tcp_stream.app_len)return sanad_tcp_read(&tcp_stream,out,capacity,received);
     if(tcp_stream.fin_seen)return 0;
   }
 }
 return -3;
}
void kernel_main(void){outb(COM+1,0);outb(COM+3,0x80);outb(COM,3);outb(COM+1,0);outb(COM+3,3);outb(COM+2,0xC7);outb(COM+4,0x0B);if(!nic_init())fail("RTL8139 INIT FAILED\r\n");pass("RTL8139 INITIALIZED");arp_gateway();outbound_tcp_test();say("EXPERIMENT 71 OUTBOUND TCP CLIENT: PASS\r\n");for(;;)__asm__ volatile("cli;hlt");}
