#include <stdint.h>
#define COM 0x3F8
#define DATA 0x1F0
#define COUNT 0x1F2
#define LBA0 0x1F3
#define LBA1 0x1F4
#define LBA2 0x1F5
#define DRIVE 0x1F6
#define STATUS 0x1F7
#define CMD 0x1F7
#define SUPER0 300u
#define BITMAP0 302u
#define FIRST 320u
#define BLOCKS 32u
#define SMAG 0x53414E44u
#define BMAG 0x424D4150u
static inline void outb(uint16_t p,uint8_t v){__asm__ volatile("outb %0,%1"::"a"(v),"Nd"(p));}
static inline uint8_t inb(uint16_t p){uint8_t v;__asm__ volatile("inb %1,%0":"=a"(v):"Nd"(p));return v;}
static inline void outw(uint16_t p,uint16_t v){__asm__ volatile("outw %0,%1"::"a"(v),"Nd"(p));}
static inline uint16_t inw(uint16_t p){uint16_t v;__asm__ volatile("inw %1,%0":"=a"(v):"Nd"(p));return v;}
static void say(const char*s){while(*s){while(!(inb(COM+5)&32)){}outb(COM,*s++);}}
static void die(const char*s){say(s);for(;;)__asm__ volatile("cli;hlt");}
static int waitx(int drq){for(uint32_t i=0;i<1000000;i++){uint8_t s=inb(STATUS);if(!s||s==255||(s&1)||(s&32))return 0;if(!(s&128)&&(!drq||(s&8)))return 1;}return 0;}
static int idle(void){for(uint32_t i=0;i<1000000;i++){uint8_t s=inb(STATUS);if(!s||s==255||(s&1)||(s&32))return 0;if(!(s&128)&&!(s&8))return 1;}return 0;}
static int io(uint32_t l,uint16_t*b,int wr){outb(DRIVE,0xE0|((l>>24)&15));for(volatile int d=0;d<10000;d++){}if(!waitx(0))return 0;outb(COUNT,1);outb(LBA0,l);outb(LBA1,l>>8);outb(LBA2,l>>16);outb(CMD,wr?0x30:0x20);if(!waitx(1))return 0;for(uint32_t i=0;i<256;i++){if(wr)outw(DATA,b[i]);else b[i]=inw(DATA);}if(!idle())return 0;if(wr){outb(CMD,0xE7);if(!idle())return 0;}return 1;}
static uint16_t sb[256],bm[256],ts[256],tb[256],buf[256];
static uint32_t current_gen;static uint32_t current_slot;static uint32_t current_phase;static int pair_valid[2];
static void clear(uint16_t*x){for(int i=0;i<256;i++)x[i]=0;}
static uint32_t hash(uint16_t*x){uint32_t h=2166136261u;uint8_t*p=(uint8_t*)x;for(int i=0;i<512;i++){h^=p[i];h*=16777619u;}return h;}
static void checkio(int ok,const char*s){if(!ok)die(s);}
static int bit(uint32_t n){return (bm[8+n/16]>>(n%16))&1;}
static void setbit(uint32_t n,int v){uint16_t m=(uint16_t)(1u<<(n%16));if(v)bm[8+n/16]|=m;else bm[8+n/16]&=(uint16_t)~m;}
static void pattern(uint16_t*x,uint32_t n){uint8_t*p=(uint8_t*)x;for(uint32_t i=0;i<512;i++)p[i]=(uint8_t)(n*31u+i*19u+11u);}
static void writeblock(uint32_t n){pattern(buf,n);checkio(io(FIRST+n,buf,1),"DATA WRITE FAIL\r\n");}
static void verifyblock(uint32_t n){pattern(tb,n);checkio(io(FIRST+n,buf,0),"DATA READ FAIL\r\n");if(hash(buf)!=hash(tb))die("PERSISTENT DATA CHECKSUM REJECTED\r\n");}
static int validpair(uint32_t slot,uint32_t*outgen){checkio(io(SUPER0+slot,ts,0),"SUPERBLOCK READ FAIL\r\n");if(((uint32_t)ts[0]|((uint32_t)ts[1]<<16))!=SMAG||ts[4]!=slot)return 0;uint32_t sh=(uint32_t)ts[8]|((uint32_t)ts[9]<<16);uint16_t save0=ts[8],save1=ts[9];ts[8]=0;ts[9]=0;uint32_t got=hash(ts);ts[8]=save0;ts[9]=save1;if(got!=sh)return 0;checkio(io(BITMAP0+slot,tb,0),"BITMAP READ FAIL\r\n");if(((uint32_t)tb[0]|((uint32_t)tb[1]<<16))!=BMAG)return 0;uint32_t gen=(uint32_t)tb[2]|((uint32_t)tb[3]<<16);uint32_t bh=(uint32_t)tb[4]|((uint32_t)tb[5]<<16);uint16_t b4=tb[4],b5=tb[5];tb[4]=0;tb[5]=0;got=hash(tb);tb[4]=b4;tb[5]=b5;if(got!=bh||gen!=((uint32_t)ts[2]|((uint32_t)ts[3]<<16)))return 0;if(bh!=((uint32_t)ts[6]|((uint32_t)ts[7]<<16)))return 0;*outgen=gen;return 1;}
static int candidate_super_generation(uint32_t slot,uint32_t*outgen){checkio(io(SUPER0+slot,ts,0),"CANDIDATE SUPERBLOCK READ FAIL\r\n");if(((uint32_t)ts[0]|((uint32_t)ts[1]<<16))!=SMAG||ts[4]!=slot)return 0;uint32_t sh=(uint32_t)ts[8]|((uint32_t)ts[9]<<16);uint16_t a=ts[8],b=ts[9];ts[8]=0;ts[9]=0;uint32_t got=hash(ts);ts[8]=a;ts[9]=b;if(got!=sh)return 0;*outgen=(uint32_t)ts[2]|((uint32_t)ts[3]<<16);return 1;}
static void load(void){uint32_t g0=0,g1=0;pair_valid[0]=validpair(0,&g0);pair_valid[1]=validpair(1,&g1);if(!pair_valid[0]&&!pair_valid[1]){clear(sb);clear(bm);bm[0]=(uint16_t)BMAG;bm[1]=(uint16_t)(BMAG>>16);current_slot=1;current_gen=0;current_phase=0;return;}current_slot=(!pair_valid[0]||(pair_valid[1]&&g1>g0))?1:0;uint32_t g;validpair(current_slot,&g);checkio(io(SUPER0+current_slot,sb,0),"SELECTED SUPERBLOCK READ FAIL\r\n");checkio(io(BITMAP0+current_slot,bm,0),"SELECTED BITMAP READ FAIL\r\n");current_gen=g;current_phase=sb[10];}
static void write_bitmap(uint32_t slot,uint32_t gen){bm[0]=(uint16_t)BMAG;bm[1]=(uint16_t)(BMAG>>16);bm[2]=(uint16_t)gen;bm[3]=(uint16_t)(gen>>16);bm[4]=0;bm[5]=0;uint32_t h=hash(bm);bm[4]=(uint16_t)h;bm[5]=(uint16_t)(h>>16);checkio(io(BITMAP0+slot,bm,1),"BITMAP COMMIT WRITE FAIL\r\n");}
static void commit(uint32_t phase){uint32_t slot=current_slot^1u,gen=current_gen+1u;write_bitmap(slot,gen);clear(sb);sb[0]=(uint16_t)SMAG;sb[1]=(uint16_t)(SMAG>>16);sb[2]=(uint16_t)gen;sb[3]=(uint16_t)(gen>>16);sb[4]=(uint16_t)slot;uint32_t bh=(uint32_t)bm[4]|((uint32_t)bm[5]<<16);sb[6]=(uint16_t)bh;sb[7]=(uint16_t)(bh>>16);sb[10]=(uint16_t)phase;sb[8]=0;sb[9]=0;uint32_t sh=hash(sb);sb[8]=(uint16_t)sh;sb[9]=(uint16_t)(sh>>16);checkio(io(SUPER0+slot,sb,1),"SUPERBLOCK COMMIT WRITE FAIL\r\n");current_slot=slot;current_gen=gen;current_phase=phase;pair_valid[slot]=1;}
void kernel_main(void){outb(COM+1,0);outb(COM+3,0x80);outb(COM,3);outb(COM+1,0);outb(COM+3,3);outb(COM+2,0xC7);outb(COM+4,0x0B);say("SANAD EXPERIMENT 32: REDUNDANT SUPERBLOCK RECOVERY\r\n");load();if(current_gen==0){setbit(0,1);writeblock(0);commit(1);die("GENERATION 1 COMMITTED\r\n");}if(current_phase==1){if(!bit(0))die("GENERATION 1 BITMAP LOST\r\n");verifyblock(0);setbit(1,1);writeblock(1);commit(2);die("GENERATION 2 COMMITTED\r\n");}if(current_phase==2&&pair_valid[current_slot^1u]){if(!bit(0)||!bit(1))die("GENERATION 2 DATA MAP INVALID\r\n");verifyblock(0);verifyblock(1);setbit(2,1);write_bitmap(current_slot^1u,current_gen+1u);die("CRASH INJECTION: NEW BITMAP DURABLE, SUPERBLOCK NOT COMMITTED\r\n");}if(current_phase==2&&!pair_valid[current_slot^1u]){if(current_gen!=2||!bit(0)||!bit(1)||bit(2))die("FALLBACK STATE INVALID\r\n");verifyblock(0);verifyblock(1);say("FALLBACK TO GENERATION 2 AFTER INCOMPLETE COMMIT: PASS\r\n");uint32_t candidate_gen=0;if(candidate_super_generation(current_slot^1u,&candidate_gen)&&candidate_gen==current_gen+1u){verifyblock(2);say("RECOVERY REUSED DURABLE GENERATION 3 DATA: PASS\r\n");}else{setbit(2,1);writeblock(2);}setbit(2,1);commit(3);die("GENERATION 3 COMMITTED AFTER RECOVERY\r\n");}if(current_phase==3){if(current_gen!=3||!bit(0)||!bit(1)||!bit(2))die("GENERATION 3 STATE INVALID\r\n");verifyblock(0);verifyblock(1);verifyblock(2);say("DUAL SUPERBLOCK GENERATION SELECTION: PASS\r\nATOMIC BITMAP/SUPERBLOCK COMMIT: PASS\r\nCRASH-INTERRUPTED COMMIT FALLBACK: PASS\r\nPERSISTENT DATA INTEGRITY: PASS\r\nEXPERIMENT 32 RESULT: PASS\r\n");die("EXPERIMENT 32 COMPLETE\r\n");}die("REDUNDANT STORAGE PHASE INVALID\r\n");}
