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
int sanad_appwrite_https_probe(void);
extern volatile int sanad_appwrite_http_status;
extern char sanad_appwrite_status_line[96];
static void say_status(void){
    unsigned int status=(unsigned int)sanad_appwrite_http_status;
    char digits[3]={(char)('0'+status/100u),(char)('0'+(status/10u)%10u),(char)('0'+status%10u)};
    for(int i=0;i<3;i++){while(!(inb(COM+5)&32)){}outb(COM,(unsigned char)digits[i]);}
    say(" ");
    if(sanad_appwrite_status_line[0])say(sanad_appwrite_status_line);
    say("\r\n");
}
void kernel_main(void){
    outb(COM+1,0);outb(COM+3,0x80);outb(COM,3);outb(COM+1,0);outb(COM+3,3);outb(COM+2,0xC7);outb(COM+4,0x0B);
    say("SANAD APPWRITE PUBLIC HTTPS TEST START\r\n");
    int rc=sanad_appwrite_https_probe();
    if(rc!=0){say("SANAD APPWRITE HTTPS API PROBE: FAIL");say_hex((unsigned int)rc);say("HTTP line: ");say(sanad_appwrite_status_line);say("\r\n");for(;;)__asm__ volatile("cli;hlt");}
    say("SANAD APPWRITE HTTPS API RESPONSE: PASS HTTP ");
    say_status();
    for(;;)__asm__ volatile("cli;hlt");
}
