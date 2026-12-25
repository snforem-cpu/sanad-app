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
#define SUPER 300u
#define BITMAP 301u
#define TABLE 303u
#define FIRST 320u
#define BLOCKS 32u
#define SMAG 0x53414E44u
#define BMAG 0x424D4150u
#define TMAG 0x534E4446u
static inline void outb(uint16_t p,uint8_t v){__asm__ volatile("outb %0,%1"::"a"(v),"Nd"(p));}
static inline uint8_t inb(uint16_t p){uint8_t v;__asm__ volatile("inb %1,%0":"=a"(v):"Nd"(p));return v;}
static inline void outw(uint16_t p,uint16_t v){__asm__ volatile("outw %0,%1"::"a"(v),"Nd"(p));}
static inline uint16_t inw(uint16_t p){uint16_t v;__asm__ volatile("inw %1,%0":"=a"(v):"Nd"(p));return v;}
static void say(const char*s){while(*s){while(!(inb(COM+5)&32)){}outb(COM,*s++);}}
static void die(const char*s){say(s);for(;;)__asm__ volatile("cli;hlt");}
static int waitx(int drq){for(uint32_t i=0;i<1000000;i++){uint8_t s=inb(STATUS);if(!s||s==255||(s&1)||(s&32))return 0;if(!(s&128)&&(!drq||(s&8)))return 1;}return 0;}
static int idle(void){for(uint32_t i=0;i<1000000;i++){uint8_t s=inb(STATUS);if(!s||s==255||(s&1)||(s&32))return 0;if(!(s&128)&&!(s&8))return 1;}return 0;}
static int io(uint32_t l,uint16_t*b,int wr){outb(DRIVE,0xE0|((l>>24)&15));for(volatile int d=0;d<10000;d++){}if(!waitx(0))return 0;outb(COUNT,1);outb(LBA0,l);outb(LBA1,l>>8);outb(LBA2,l>>16);outb(CMD,wr?0x30:0x20);if(!waitx(1))return 0;for(uint32_t i=0;i<256;i++){if(wr)outw(DATA,b[i]);else b[i]=inw(DATA);}if(!idle())return 0;if(wr){outb(CMD,0xE7);if(!idle())return 0;}return 1;}
static uint16_t sb[256],bm[256],ft[256],buf[256],expected[256];
static void clear(uint16_t*x){for(int i=0;i<256;i++)x[i]=0;}
static uint32_t hash(uint16_t*x){uint32_t h=2166136261u;uint8_t*p=(uint8_t*)x;for(int i=0;i<512;i++){h^=p[i];h*=16777619u;}return h;}
static void checkio(int ok,const char*s){if(!ok)die(s);}
static int bit(uint32_t n){return (bm[4+n/16]>>(n%16))&1;}
static void setbit(uint32_t n,int v){uint16_t m=(uint16_t)(1u<<(n%16));if(v)bm[4+n/16]|=m;else bm[4+n/16]&=(uint16_t)~m;}
static int alloc(void){for(uint32_t i=0;i<BLOCKS;i++)if(!bit(i)){setbit(i,1);return (int)(FIRST+i);}return -1;}
static void pattern(uint16_t*x,uint32_t file,uint32_t logical){uint8_t*p=(uint8_t*)x;for(uint32_t i=0;i<512;i++)p[i]=(uint8_t)(file*41u+logical*17u+i*13u+7u);}
static void write_data(uint32_t l,uint32_t f,uint32_t n){pattern(buf,f,n);checkio(io(l,buf,1),"DATA WRITE/FLUSH FAIL\r\n");}
static void verify_data(uint32_t l,uint32_t f,uint32_t n){pattern(expected,f,n);checkio(io(l,buf,0),"DATA READ FAIL\r\n");if(hash(buf)!=hash(expected))die("MULTI-BLOCK FILE CONTENT REJECTED\r\n");}
static void save(uint32_t phase){bm[0]=(uint16_t)BMAG;bm[1]=(uint16_t)(BMAG>>16);uint32_t bh=hash(bm),th=hash(ft);checkio(io(BITMAP,bm,1),"BITMAP WRITE FAIL\r\n");checkio(io(TABLE,ft,1),"EXTENT TABLE WRITE FAIL\r\n");clear(sb);sb[0]=(uint16_t)SMAG;sb[1]=(uint16_t)(SMAG>>16);sb[2]=(uint16_t)phase;sb[3]=(uint16_t)bh;sb[4]=(uint16_t)(bh>>16);sb[5]=(uint16_t)th;sb[6]=(uint16_t)(th>>16);checkio(io(SUPER,sb,1),"SUPERBLOCK COMMIT FAIL\r\n");}
static void load(void){checkio(io(SUPER,sb,0),"SUPERBLOCK READ FAIL\r\n");if(((uint32_t)sb[0]|((uint32_t)sb[1]<<16))!=SMAG){clear(bm);clear(ft);bm[0]=(uint16_t)BMAG;bm[1]=(uint16_t)(BMAG>>16);ft[0]=(uint16_t)TMAG;ft[1]=(uint16_t)(TMAG>>16);sb[2]=0;return;}checkio(io(BITMAP,bm,0),"BITMAP READ FAIL\r\n");checkio(io(TABLE,ft,0),"EXTENT TABLE READ FAIL\r\n");if(((uint32_t)bm[0]|((uint32_t)bm[1]<<16))!=BMAG||hash(bm)!=((uint32_t)sb[3]|((uint32_t)sb[4]<<16)))die("BITMAP CHECKSUM REJECTED\r\n");if(((uint32_t)ft[0]|((uint32_t)ft[1]<<16))!=TMAG||hash(ft)!=((uint32_t)sb[5]|((uint32_t)sb[6]<<16)))die("EXTENT TABLE CHECKSUM REJECTED\r\n");}
static uint32_t entry(uint32_t f){return 8u+f*40u;}
static void addfile(uint32_t f,uint32_t count){uint32_t a=entry(f),ec=0;ft[a]=f+1;ft[a+1]=(uint16_t)count;for(uint32_t n=0;n<count;n++){int l=alloc();if(l<0)die("OUT OF BLOCKS\r\n");write_data((uint32_t)l,f+1,n);ft[a+4+ec*2]=(uint16_t)l;ft[a+5+ec*2]=1;ec++;}ft[a+2]=(uint16_t)ec;}
static void verifyfile(uint32_t f,uint32_t count){uint32_t a=entry(f),ec=ft[a+2],logical=0;if(ft[a]!=f+1||ft[a+1]!=count||ec>8)die("FILE EXTENT METADATA INVALID\r\n");for(uint32_t e=0;e<ec;e++){uint32_t l=ft[a+4+e*2],n=ft[a+5+e*2];if(!n||l<FIRST||l+n>FIRST+BLOCKS)die("EXTENT BOUNDS REJECTED\r\n");for(uint32_t k=0;k<n;k++){if(!bit(l+k-FIRST))die("EXTENT BITMAP MISMATCH\r\n");verify_data(l+k,f+1,logical++);}}if(logical!=count)die("FILE LENGTH/EXTENT MISMATCH\r\n");}
void kernel_main(void){outb(COM+1,0);outb(COM+3,0x80);outb(COM,3);outb(COM+1,0);outb(COM+3,3);outb(COM+2,0xC7);outb(COM+4,0x0B);say("SANAD EXPERIMENT 31: MULTI-BLOCK EXTENT FILES\r\n");load();uint32_t phase=sb[2];if(phase==0){for(uint32_t i=0;i<12;i++)if(alloc()<0)die("RESERVATION ALLOC FAIL\r\n");for(uint32_t i=0;i<12;i+=2)setbit(i,0);addfile(0,6);save(1);say("FILE A: SIX BLOCKS IN SIX FRAGMENTED EXTENTS COMMITTED\r\n");die("PHASE 1 COMMITTED: REBOOT RECOVERY\r\n");}if(phase==1){verifyfile(0,6);say("REBOOT: FILE A CONTENT AND SIX EXTENTS VERIFIED\r\n");for(uint32_t i=1;i<12;i+=2)setbit(i,0);addfile(1,3);save(2);say("FILE B: THREE BLOCKS ALLOCATED AROUND EXISTING FRAGMENTS\r\n");die("PHASE 2 COMMITTED: REBOOT RECOVERY\r\n");}if(phase==2){verifyfile(0,6);verifyfile(1,3);uint32_t ea=ft[entry(0)+2],eb=ft[entry(1)+2];if(ea!=6||eb<2)die("FRAGMENTATION NOT EXERCISED\r\n");say("MULTI-BLOCK FILE READ/WRITE: PASS\r\nFRAGMENTED EXTENT MAPPING: PASS\r\nPERSISTENT BITMAP/EXTENT RECOVERY: PASS\r\nFILE CONTENT INTEGRITY: PASS\r\nEXPERIMENT 31 RESULT: PASS\r\n");die("EXPERIMENT 31 COMPLETE\r\n");}die("FILESYSTEM PHASE INVALID\r\n");}

/* Re-run after correcting the workflow's GRUB configuration generation. */

/* Re-run with corrected GRUB menu generation. */
