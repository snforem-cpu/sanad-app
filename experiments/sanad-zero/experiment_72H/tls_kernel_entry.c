#define COM 0x3F8
static inline void outb(unsigned short p,unsigned char v){__asm__ volatile("outb %0,%1"::"a"(v),"Nd"(p));}
static inline unsigned char inb(unsigned short p){unsigned char v;__asm__ volatile("inb %1,%0":"=a"(v):"Nd"(p));return v;}
static void say(const char *s){while(*s){while(!(inb(COM+5)&32)){}outb(COM,*s++);}}
static void say_hex(unsigned int value){
    static const char digits[]="0123456789ABCDEF";
    say(" rc=0x");
    for(int shift=28;shift>=0;shift-=4){while(!(inb(COM+5)&32)){}outb(COM,(unsigned char)digits[(value>>(unsigned int)shift)&15u]);}
    say("\r\n");
}
int sanad_tls_handshake_probe(void);
int sanad_tls_negative_probe(int mode);
static void fail(const char *label,int rc){say(label);say_hex((unsigned int)rc);for(;;)__asm__ volatile("cli;hlt");}
void kernel_main(void){
    outb(COM+1,0);outb(COM+3,0x80);outb(COM,3);outb(COM+1,0);outb(COM+3,3);outb(COM+2,0xC7);outb(COM+4,0x0B);
    say("SANAD TLS NEGATIVE TEST SUITE START\r\n");
    int rc=sanad_tls_handshake_probe();
    if(rc!=0)fail("SANAD TLS POSITIVE HANDSHAKE: FAIL",rc);
    say("SANAD TLS POSITIVE HANDSHAKE AND HTTPS: PASS\r\n");
    rc=sanad_tls_negative_probe(1);
    if(rc!=0)fail("SANAD TLS WRONG CA REJECTION: FAIL",rc);
    say("SANAD TLS WRONG CA REJECTED: PASS\r\n");
    rc=sanad_tls_negative_probe(2);
    if(rc!=0)fail("SANAD TLS HOSTNAME MISMATCH REJECTION: FAIL",rc);
    say("SANAD TLS HOSTNAME MISMATCH REJECTED: PASS\r\n");
    rc=sanad_tls_negative_probe(3);
    if(rc!=0)fail("SANAD TLS EXPIRED CERTIFICATE REJECTION: FAIL",rc);
    say("SANAD TLS EXPIRED CERTIFICATE REJECTED: PASS\r\n");
    say("SANAD TLS NEGATIVE CERTIFICATE TESTS: PASS\r\n");
    for(;;)__asm__ volatile("cli;hlt");
}
