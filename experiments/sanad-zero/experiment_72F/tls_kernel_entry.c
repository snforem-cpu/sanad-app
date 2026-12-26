void kernel_main_tcp(void);
int sanad_tls_init_probe(void);
#define COM 0x3F8
static inline void outb(unsigned short p,unsigned char v){__asm__ volatile("outb %0,%1"::"a"(v),"Nd"(p));}
static inline unsigned char inb(unsigned short p){unsigned char v;__asm__ volatile("inb %1,%0":"=a"(v):"Nd"(p));return v;}
static void say(const char *s){while(*s){while(!(inb(COM+5)&32)){}outb(COM,*s++);}}
static void say_hex(unsigned int value){static const char h[]="0123456789ABCDEF";for(int i=7;i>=0;i--)say_digit(h[(value>>(i*4))&15u]);}
static void say_digit(char c){while(!(inb(COM+5)&32)){}outb(COM,c);}
static void say_hex(unsigned int v){
    static const char digits[]="0123456789ABCDEF";
    say(" rc=0x");
    for(int shift=28;shift>=0;shift-=4) outb(COM,(unsigned char)digits[(v>>(unsigned int)shift)&15u]);
    say("\\r\\n");
}
void kernel_main(void){
    outb(COM+1,0);outb(COM+3,0x80);outb(COM,3);outb(COM+1,0);outb(COM+3,3);outb(COM+2,0xC7);outb(COM+4,0x0B);
    int rc=sanad_tls_init_probe();
    if(rc!=0){say("SANAD TLS ENTROPY TIME CA SETUP: FAIL");say_hex((unsigned int)rc);for(;;)__asm__ volatile("cli;hlt");}
    say("SANAD TLS ENTROPY TIME CA SETUP: PASS\r\n");
    kernel_main_tcp();
}
