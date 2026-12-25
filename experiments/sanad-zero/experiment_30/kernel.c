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
#define SB 300u
#define BM0 301u
#define BM1 302u
#define FIRST 320u
#define LAST 575u
#define MAGIC 0x53414E44u
#define BMAG 0x424D4150u
static inline void outb(uint16_t p,uint8_t v){__asm__ volatile("outb %0,%1"::"a"(v),"Nd"(p));}
static inline uint8_t inb(uint16_t p){uint8_t v;__asm__ volatile("inb %1,%0":"=a"(v):"Nd"(p));return v;}
static inline void outw(uint16_t p,uint16_t v){__asm__ volatile("outw %0,%1"::"a"(v),"Nd"(p));}
static inline uint16_t inw(uint16_t p){uint16_t v;__asm__ volatile("inw %1,%0":"=a"(v):"Nd"(p));return v;}
static void say(const char*s){while(*s){while(!(inb(COM+5)&32)){}outb(COM,*s++);}}
static void die(const char*s){say(s);for(;;)__asm__ volatile("cli;hlt");}
static int wait(int drq){for(int i=0;i<1000000;i++){uint8_t s=inb(STATUS);if(!s||s==255||(s&1)||(s&32))return 0;if(!(s&128)&&(!drq||(s&8)))return 1;}return 0;}
static int idle(void){for(int i=0;i<1000000;i++){uint8_t s=inb(STATUS);if(!s||s==255||(s&1)||(s&32))return 0;if(!(s&128)&&!(s&8))return 1;}return 0;}
static int io(uint32_t l,uint16_t*b,int wr){outb(DRIVE,0xE0|((l>>24)&15));for(volatile int i=0;i<10000;i++){}if(!wait(0))return 0;outb(COUNT,1);outb(LBA0,l);outb(LBA1,l>>8);outb(LBA2,l>>16);outb(CMD,wr?0x30:0x20);if(!wait(1))return 0;for(int i=0;i<256;i++){if(wr)outw(DATA,b[i]);else b[i]=inw(DATA);}if(!idle())return 0;if(wr){outb(CMD,0xE7);if(!idle())return 0;}return 1;}
static uint16_t super[256],bm[256],buf[256];
static uint32_t hash(uint16_t*x){uint32_t h=2166136261u;uint8_t*p=(uint8_t*)x;for(int i=0;i<512;i++){h^=p[i];h*=16777619u;}return h;}
static void clear(uint16_t*x){for(int i=0;i<256;i++)x[i]=0;}
static uint32_t gen(void){return (uint32_t)bm[1]|((uint32_t)bm[2]<<16);}
static int bit(uint32_t n){return (bm[8+n/16]>>(n%16))&1;}
static void setbit(uint32_t n,int v){uint16_t mask=1u<<(n%16);if(v)bm[8+n/16]|=mask;else bm[8+n/16]&=~mask;}
static void commit(void){uint32_t g=gen()+1;bm[0]=(uint16_t)BMAG;bm[1]=g;bm[2]=g>>16;bm[3]=0;bm[4]=0;uint32_t h=hash(bm);bm[3]=(uint16_t)h;bm[4]=(uint16_t)(h>>16);uint32_t slot=super[1]^1u;if(!io(slot?BM1:BM0,bm,1))die("BITMAP WRITE FAIL\r\n");clear(super);super[0]=(uint16_t)MAGIC;super[1]=slot;super[2]=g;super[3]=g>>16;super[4]=(uint16_t)hash(bm);super[5]=(uint16_t)(hash(bm)>>16);if(!io(SB,super,1))die("SUPERBLOCK COMMIT FAIL\r\n");}
static int validbm(uint16_t*x){uint32_t h=(uint32_t)x[3]|((uint32_t)x[4]<<16);x[3]=0;x[4]=0;uint32_t got=hash(x);x[3]=(uint16_t)h;x[4]=(uint16_t)(h>>16);return x[0]==(uint16_t)BMAG&&got==h;}
static void loadfs(void){if(!io(SB,super,0))die("SUPERBLOCK READ FAIL\r\n");if(super[0]!=(uint16_t)MAGIC){clear(super);clear(bm);bm[0]=(uint16_t)BMAG;for(int i=0;i<256;i++)setbit(i,0);super[1]=1;commit();say("ALLOCATOR FORMAT: PASS\r\n");}if(!io(super[1]?BM1:BM0,bm,0))die("BITMAP READ FAIL\r\n");if(!validbm(bm))die("BITMAP CHECKSUM REJECTED\r\n");if(hash(bm)!=((uint32_t)super[4]|((uint32_t)super[5]<<16)))die("SUPERBLOCK/BITMAP MISMATCH\r\n");}
static int alloc(void){for(int i=0;i<256;i++)if(!bit(i)){setbit(i,1);return FIRST+(uint32_t)i;}return -1;}
static void writeblock(uint32_t l,uint16_t seed){for(int i=0;i<256;i++)buf[i]=(uint16_t)(seed+i*37);if(!io(l,buf,1))die("DATA WRITE FAIL\r\n");}
static void checkblock(uint32_t l,uint16_t seed){if(!io(l,buf,0))die("DATA READ FAIL\r\n");for(int i=0;i<256;i++)if(buf[i]!=(uint16_t)(seed+i*37))die("DATA CONTENT CHECKSUM FAIL\r\n");}
static void crash(const char*s){say(s);for(;;)__asm__ volatile("cli;hlt");}
void kernel_main(void){outb(COM+1,0);outb(COM+3,0x80);outb(COM,3);outb(COM+1,0);outb(COM+3,3);outb(COM+2,0xC7);outb(COM+4,0x0B);say("SANAD EXPERIMENT 30: PERSISTENT BLOCK ALLOCATOR\r\n");loadfs();uint32_t phase=super[6];if(phase==0){for(int i=0;i<4;i++){int l=alloc();if((uint32_t)l!=FIRST+(uint32_t)i)die("CONTIGUOUS ALLOCATION FAIL\r\n");writeblock(l,(uint16_t)(10+i));}commit();super[6]=1;if(!io(SB,super,1))die("PHASE COMMIT FAIL\r\n");crash("PHASE 1 COMMITTED: CRASH/REBOOT TEST\r\n");}if(phase==1){for(int i=0;i<4;i++){if(!bit(i))die("PERSISTENT ALLOCATION BIT LOST\r\n");checkblock(FIRST+i,(uint16_t)(10+i));}say("REBOOT: FOUR ALLOCATED BLOCKS AND DATA VERIFIED\r\n");int a=alloc(),b=alloc();if(a!=FIRST+4||b!=FIRST+5)die("SECOND ALLOCATION FAIL\r\n");writeblock(a,30);writeblock(b,31);commit();super[6]=2;if(!io(SB,super,1))die("PHASE COMMIT FAIL\r\n");crash("PHASE 2 COMMITTED: CRASH/REBOOT TEST\r\n");}if(phase==2){for(int i=0;i<6;i++)if(!bit(i))die("ALLOCATED BLOCK LOST\r\n");checkblock(FIRST+4,30);checkblock(FIRST+5,31);setbit(1,0);setbit(3,0);commit();super[6]=3;if(!io(SB,super,1))die("PHASE COMMIT FAIL\r\n");crash("PHASE 3 COMMITTED: FREE/FRAGMENTATION TEST\r\n");}if(phase==3){if(bit(1)||bit(3)||!bit(0)||!bit(2)||!bit(4)||!bit(5))die("FREE MAP RECOVERY FAIL\r\n");int a=alloc(),b=alloc();if(a!=FIRST+1||b!=FIRST+3)die("FRAGMENTED REALLOCATION FAIL\r\n");writeblock(a,41);writeblock(b,43);commit();super[6]=4;if(!io(SB,super,1))die("PHASE COMMIT FAIL\r\n");crash("PHASE 4 COMMITTED: FRAGMENTED REALLOCATION\r\n");}if(phase==4){for(int i=0;i<6;i++)if(!bit(i))die("FINAL BITMAP STATE FAIL\r\n");checkblock(FIRST,10);checkblock(FIRST+1,41);checkblock(FIRST+2,12);checkblock(FIRST+3,43);checkblock(FIRST+4,30);checkblock(FIRST+5,31);say("PERSISTENT BITMAP AND DATA: PASS\r\nFREE AND FRAGMENTED REALLOCATION: PASS\r\nBLOCK CONTENT INTEGRITY: PASS\r\nEXPERIMENT 30 RESULT: PASS\r\n");crash("EXPERIMENT 30 COMPLETE\r\n");}die("ALLOCATOR PHASE INVALID\r\n");}
