#include "entropy.h"
static void cpuid(uint32_t leaf,uint32_t subleaf,uint32_t *a,uint32_t *b,uint32_t *c,uint32_t *d) {
    uint32_t ra,rb,rc,rd;
    __asm__ volatile("cpuid":"=a"(ra),"=b"(rb),"=c"(rc),"=d"(rd):"a"(leaf),"c"(subleaf):"memory");
    *a=ra; *b=rb; *c=rc; *d=rd;
}
int sanad_entropy_capabilities(void) {
    uint32_t a,b,c,d,rdseed=0,rdrand=0,maxleaf;
    cpuid(0,0,&maxleaf,&b,&c,&d);
    if(maxleaf>=1) { cpuid(1,0,&a,&b,&c,&d); rdrand=(c>>30)&1u; }
    if(maxleaf>=7) { cpuid(7,0,&a,&b,&c,&d); rdseed=(b>>18)&1u; }
    return rdseed?SANAD_ENTROPY_RDSEED:(rdrand?SANAD_ENTROPY_RDRAND:SANAD_ENTROPY_NONE);
}
static int rdseed32(uint32_t *value) {
    unsigned char ok;
    __asm__ volatile(".byte 0x0f,0xc7,0xf8; setc %1":"=a"(*value),"=qm"(ok)::"cc");
    return ok!=0;
}
static int rdrand32(uint32_t *value) {
    unsigned char ok;
    __asm__ volatile(".byte 0x0f,0xc7,0xf0; setc %1":"=a"(*value),"=qm"(ok)::"cc");
    return ok!=0;
}
static void secure_zero(void *ptr,size_t n) {
    volatile uint8_t *p=(volatile uint8_t*)ptr;
    while(n--) *p++=0;
}
int sanad_entropy_fill(void *output,size_t length) {
    uint8_t *out=(uint8_t*)output;
    size_t offset=0;
    int caps=sanad_entropy_capabilities();
    if(!out || !length || caps==SANAD_ENTROPY_NONE) return -1;
    while(offset<length) {
        uint32_t word=0;
        int ok=0;
        if(caps==SANAD_ENTROPY_RDSEED) {
            for(unsigned int tries=0;tries<32 && !ok;tries++) ok=rdseed32(&word);
        }
        if(!ok) {
            uint32_t a,b,c,d,maxleaf;
            cpuid(0,0,&maxleaf,&b,&c,&d);
            if(maxleaf>=1) { cpuid(1,0,&a,&b,&c,&d); if((c&(1u<<30))!=0) {
                for(unsigned int tries=0;tries<10 && !ok;tries++) ok=rdrand32(&word);
            }}
        }
        if(!ok) { secure_zero(out,length); return -2; }
        for(unsigned int i=0;i<4 && offset<length;i++,offset++) out[offset]=(uint8_t)(word>>(i*8));
    }
    return 0;
}
