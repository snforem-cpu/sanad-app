#include "entropy.h"
#define COM 0x3F8
static inline void outb(uint16_t p,uint8_t v){__asm__ volatile("outb %0,%1"::"a"(v),"Nd"(p));}
static inline uint8_t inb(uint16_t p){uint8_t v;__asm__ volatile("inb %1,%0":"=a"(v):"Nd"(p));return v;}
static void say(const char *s){while(*s){while(!(inb(COM+5)&32)){}outb(COM,*s++);}}
void kernel_main(void) {
    uint8_t seed[32];
    outb(COM+1,0);outb(COM+3,0x80);outb(COM,3);outb(COM+1,0);outb(COM+3,3);outb(COM+2,0xC7);outb(COM+4,0x0B);
    if(sanad_entropy_capabilities()==SANAD_ENTROPY_NONE) { say("SANAD HARDWARE ENTROPY UNAVAILABLE: FAIL-CLOSED\r\n"); for(;;)__asm__ volatile("cli;hlt"); }
    if(sanad_entropy_fill(seed,sizeof(seed))!=0) { say("SANAD HARDWARE ENTROPY GENERATION FAILED: FAIL-CLOSED\r\n"); for(;;)__asm__ volatile("cli;hlt"); }
    say("SANAD HARDWARE ENTROPY IN QEMU: PASS\r\n");
    for(;;)__asm__ volatile("cli;hlt");
}
