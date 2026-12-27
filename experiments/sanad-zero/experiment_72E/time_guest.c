#include "rtc_time.h"
#define COM 0x3F8
static inline void outb(uint16_t p,uint8_t v){__asm__ volatile("outb %0,%1"::"a"(v),"Nd"(p));}
static inline uint8_t inb(uint16_t p){uint8_t v;__asm__ volatile("inb %1,%0":"=a"(v):"Nd"(p));return v;}
static void say(const char *s){while(*s){while(!(inb(COM+5)&32)){}outb(COM,*s++);}}
void kernel_main(void){
 outb(COM+1,0);outb(COM+3,0x80);outb(COM,3);outb(COM+1,0);outb(COM+3,3);outb(COM+2,0xC7);outb(COM+4,0x0B);
 if(sanad_rtc_validate()!=0){say("SANAD RTC TIME VALIDATION: FAIL-CLOSED\r\n");for(;;)__asm__ volatile("cli;hlt");}
 say("SANAD RTC UTC TIME AND GMTIME: PASS\r\n");
 for(;;)__asm__ volatile("cli;hlt");
}
