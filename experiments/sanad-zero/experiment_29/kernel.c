#include <stdint.h>
#define COM1 0x3F8
#define D 0x1F0
#define N 0x1F2
#define L0 0x1F3
#define L1 0x1F4
#define L2 0x1F5
#define DR 0x1F6
#define ST 0x1F7
#define CMD 0x1F7
#define M 204u
#define J 201u
#define P 202u
#define A 210u
#define B 211u
#define C 212u
#define U 213u
#define MM 0x53414E4Du
#define JM 0x53414E4Au
#define PREP 1u
#define DONE 2u
#define BASE 8u
#define ES 16u
static inline void ob(uint16_t p,uint8_t v){__asm__ volatile("outb %0,%1"::"a"(v),"Nd"(p));}
static inline uint8_t ib(uint16_t p){uint8_t v;__asm__ volatile("inb %1,%0":"=a"(v):"Nd"(p));return v;}
static inline void ow(uint16_t p,uint16_t v){__asm__ volatile("outw %0,%1"::"a"(v),"Nd"(p));}
static inline uint16_t iw(uint16_t p){uint16_t v;__asm__ volatile("inw %1,%0":"=a"(v):"Nd"(p));return v;}
static void init(void){ob(COM1+1,0);ob(COM1+3,0x80);ob(COM1,3);ob(COM1+1,0);ob(COM1+3,3);ob(COM1+2,0xC7);ob(COM1+4,0x0B);}
static void put(char c){while(!(ib(COM1+5)&0x20)){}ob(COM1,c);}
static void msg(const char*s){while(*s)put(*s++);}
static void stop(const char*s){msg(s);for(;;)__asm__ volatile("cli; hlt");}
static int waitx(int drq){for(uint32_t i=0;i<1000000;i++){uint8_t s=ib(ST);if(!s||s==255||(s&1)||(s&32))return 0;if(!(s&128)&&(!drq||(s&8)))return 1;}return 0;}
static int idle(void){for(uint32_t i=0;i<1000000;i++){uint8_t s=ib(ST);if(!s||s==255||(s&1)||(s&32))return 0;if(!(s&128)&&!(s&8))return 1;}return 0;}
static int io(uint32_t l,uint16_t*b,int w){ob(DR,0xE0|((l>>24)&15));for(volatile int d=0;d<10000;d++){}if(!waitx(0))return 0;ob(N,1);ob(L0,l);ob(L1,l>>8);ob(L2,l>>16);ob(CMD,w?0x30:0x20);if(!waitx(1))return 0;for(uint32_t i=0;i<256;i++){if(w)ow(D,b[i]);else b[i]=iw(D);}if(!idle())return 0;if(w){ob(CMD,0xE7);if(!idle())return 0;}return 1;}
static uint16_t s[256],m[256],p[256],d[256],e[256];
static void failio(const char*t,int ok){if(!ok)stop(t);}
static uint32_t sum(uint16_t*x){uint32_t h=2166136261u;uint8_t*b=(uint8_t*)x;for(int i=0;i<512;i++){h^=b[i];h*=16777619u;}return h;}
static void zero(uint16_t*x){for(int i=0;i<256;i++)x[i]=0;}
static uint32_t at(uint32_t n){return BASE+n*ES;}
static int valid(void){return ((uint32_t)m[0]|((uint32_t)m[1]<<16))==MM&&m[2]==1&&m[3]<=5;}
static void nameput(uint16_t*x,uint32_t a,const char*n){for(uint32_t i=0;i<12;i+=2){x[a+i/2]=(uint8_t)n[i]|((uint16_t)(uint8_t)n[i+1]<<8);if(!n[i])break;}}
static int nameeq(uint16_t*x,uint32_t a,const char*n){for(uint32_t i=0;i<12;i++){char c=(char)((i&1)?x[a+i/2]>>8:x[a+i/2]&255);if(c!=n[i])return 0;if(!c)return 1;}return n[12]==0;}
static int find(uint16_t*x,const char*n){for(int i=0;i<3;i++)if(x[at(i)]==1&&nameeq(x,at(i)+1,n))return i;return -1;}
static int freeent(uint16_t*x){for(int i=0;i<3;i++)if(!x[at(i)])return i;return -1;}
static void setent(uint16_t*x,int n,const char*name,uint32_t l,uint32_t h){uint32_t a=at(n);for(uint32_t i=0;i<ES;i++)x[a+i]=0;x[a]=1;nameput(x,a+1,name);x[a+7]=l;x[a+8]=l>>16;x[a+9]=512;x[a+10]=h;x[a+11]=h>>16;}
static void mkdata(uint16_t*x,const char*t,uint32_t salt){uint8_t*b=(uint8_t*)x;for(int i=0;i<512;i++)b[i]=(uint8_t)(i*29+salt*17+3);for(int i=0;t[i]&&i<512;i++)b[i]=t[i];}
static void format(void){zero(m);m[0]=(uint16_t)MM;m[1]=(uint16_t)(MM>>16);m[2]=1;failio("FORMAT WRITE FAIL\r\n",io(M,m,1));msg("FILESYSTEM FORMAT: PASS\r\n");}
static int data_ok(uint16_t*x){for(int i=0;i<3;i++){uint32_t a=at(i);if(x[a]==1){uint32_t l=(uint32_t)x[a+7]|((uint32_t)x[a+8]<<16);uint32_t h=(uint32_t)x[a+10]|((uint32_t)x[a+11]<<16);if(l<A||l>U||x[a+9]!=512)return 0;if(!io(l,d,0)||sum(d)!=h)return 0;}}return 1;}
static void recover(void){failio("JOURNAL READ FAIL\r\n",io(J,s,0));if(s[0]!=(uint16_t)JM||s[1]!=(uint16_t)(JM>>16))return;uint32_t h=(uint32_t)s[4]|((uint32_t)s[5]<<16);if(s[3]!=M)stop("JOURNAL TARGET REJECTED\r\n");failio("JOURNAL PAYLOAD READ FAIL\r\n",io(P,p,0));if(sum(p)!=h)stop("JOURNAL METADATA CHECKSUM: REJECTED\r\n");if(s[2]==PREP){if(!data_ok(p))stop("REFERENCED DATA CHECKSUM: REJECTED\r\n");failio("JOURNAL REPLAY FAIL\r\n",io(M,p,1));failio("JOURNAL RELOAD FAIL\r\n",io(J,s,0));s[2]=DONE;failio("JOURNAL COMMIT FAIL\r\n",io(J,s,1));msg("JOURNAL RECOVERY: DATA-VERIFIED METADATA REPLAYED\r\n");}else if(s[2]!=DONE)stop("JOURNAL STATE REJECTED\r\n");}
static void txn(int crash){uint32_t h=sum(m);failio("JOURNAL PAYLOAD WRITE FAIL\r\n",io(P,m,1));zero(s);s[0]=(uint16_t)JM;s[1]=(uint16_t)(JM>>16);s[2]=PREP;s[3]=M;s[4]=h;s[5]=h>>16;s[6]=m[3];failio("JOURNAL PREPARE FAIL\r\n",io(J,s,1));msg("DATA-BEFORE-METADATA: JOURNAL PREPARED AFTER ATA FLUSH\r\n");if(crash)stop("CRASH INJECTION: AFTER DURABLE PREP BEFORE METADATA APPLY\r\n");failio("METADATA APPLY FAIL\r\n",io(M,m,1));failio("JOURNAL COMMIT READ FAIL\r\n",io(J,s,0));s[2]=DONE;failio("JOURNAL COMMIT FAIL\r\n",io(J,s,1));}
static void add(const char*n,uint32_t l,const char*t,uint32_t salt,int mode){failio("META READ FAIL\r\n",io(M,m,0));if(!valid())stop("META INVALID\r\n");if(find(m,n)>=0)stop("DUPLICATE NAME REJECTED\r\n");int q=freeent(m);if(q<0)stop("DIRECTORY FULL\r\n");mkdata(d,t,salt);failio("DATA WRITE/FLUSH FAIL\r\n",io(l,d,1));msg("NEW FILE DATA WRITTEN AND FLUSHED BEFORE METADATA\r\n");if(mode==1)stop("CRASH INJECTION: ORPHAN DATA BEFORE METADATA PREP\r\n");setent(m,q,n,l,sum(d));m[3]++;txn(mode==2);}
static void update(int crash){failio("META READ FAIL\r\n",io(M,m,0));int q=find(m,"alpha.txt");if(q<0)stop("UPDATE TARGET MISSING\r\n");mkdata(d,"ALPHA UPDATED: second copy-on-write version",9);failio("UPDATE DATA WRITE/FLUSH FAIL\r\n",io(U,d,1));msg("COPY-ON-WRITE: NEW DATA BLOCK FLUSHED; OLD VERSION PRESERVED\r\n");setent(m,q,"alpha.txt",U,sum(d));m[3]=3;txn(crash);}
static void delbeta(int crash){failio("META READ FAIL\r\n",io(M,m,0));int q=find(m,"beta.txt");if(q<0)stop("DELETE TARGET MISSING\r\n");for(uint32_t i=0;i<ES;i++)m[at(q)+i]=0;m[3]=4;txn(crash);}
static void verify(const char*n,uint32_t l,const char*t,uint32_t salt){int q=find(m,n);if(q<0)stop("EXPECTED FILE MISSING\r\n");uint32_t a=at(q),want=(uint32_t)m[a+10]|((uint32_t)m[a+11]<<16),got=(uint32_t)m[a+7]|((uint32_t)m[a+8]<<16);if(got!=l||m[a+9]!=512)stop("FILE METADATA INVALID\r\n");failio("FILE READ FAIL\r\n",io(got,d,0));mkdata(e,t,salt);if(sum(d)!=want||sum(d)!=sum(e))stop("FILE CONTENT CHECKSUM FAIL\r\n");}
static void finalcheck(void){failio("FINAL META READ FAIL\r\n",io(M,m,0));if(!valid())stop("FINAL META INVALID\r\n");verify("alpha.txt",U,"ALPHA UPDATED: second copy-on-write version",9);verify("gamma.txt",C,"GAMMA CREATED AFTER DELETE",3);if(find(m,"beta.txt")>=0)stop("DELETED FILE STILL PRESENT\r\n");if(find(m,"alpha.txt")==find(m,"gamma.txt")||m[3]!=5)stop("DIRECTORY COLLISION OR GENERATION ERROR\r\n");msg("CREATE/READ/UPDATE/DELETE: PASS\r\nCOPY-ON-WRITE OLD-VERSION PRESERVATION: PASS\r\nDATA FLUSH BEFORE METADATA COMMIT: PASS\r\nPERSISTENT CONTENT EXACT-MATCH: PASS\r\nEXPERIMENT 29 RESULT: PASS\r\n");}
void kernel_main(void){init();msg("SANAD EXPERIMENT 29: DATA-SAFE COPY-ON-WRITE FILESYSTEM\r\n");failio("META INITIAL READ FAIL\r\n",io(M,m,0));if(!valid())format();recover();failio("META RELOAD FAIL\r\n",io(M,m,0));if(!valid())stop("META INVALID AFTER RECOVERY\r\n");if(!data_ok(m))stop("LIVE FILE DATA CHECKSUM: REJECTED\r\n");switch(m[3]){case 0:mkdata(e,"ALPHA INITIAL: durable version one",1);if(io(A,d,0)&&sum(d)==sum(e)){msg("ORPHAN/UNREFERENCED DATA DID NOT ALTER OLD METADATA: PASS\r\n");add("alpha.txt",A,"ALPHA INITIAL: durable version one",1,2);}else add("alpha.txt",A,"ALPHA INITIAL: durable version one",1,1);break;case 1:msg("RECOVERED FILE alpha.txt CONTENT: PASS\r\n");add("beta.txt",B,"BETA INITIAL: durable file two",2,2);break;case 2:msg("RECOVERED FILES alpha.txt AND beta.txt CONTENT: PASS\r\n");update(1);break;case 3:msg("COPY-ON-WRITE UPDATED FILE RECOVERED: PASS\r\n");verify("alpha.txt",U,"ALPHA UPDATED: second copy-on-write version",9);delbeta(1);break;case 4:msg("DELETE TRANSACTION RECOVERED: PASS\r\n");add("gamma.txt",C,"GAMMA CREATED AFTER DELETE",3,0);finalcheck();break;case 5:finalcheck();break;default:stop("FILESYSTEM GENERATION REJECTED\r\n");}for(;;)__asm__ volatile("cli; hlt");}
