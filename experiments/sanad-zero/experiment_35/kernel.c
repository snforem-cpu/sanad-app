#include <stdint.h>
#define COM 0x3F8
#define PAGE 4096u
#define PDE_COUNT 1024u
#define TEST_BASE 0x40000000u
#define TEST_PAGES 4u
#define POOL_PAGES 16u
#define PTE_P 1u
#define PTE_W 2u
#define CR0_WP (1u<<16)
#define CR0_PG (1u<<31)
#define CR4_PSE (1u<<4)

static inline void outb(uint16_t p,uint8_t v){__asm__ volatile("outb %0,%1"::"a"(v),"Nd"(p));}
static inline uint8_t inb(uint16_t p){uint8_t v;__asm__ volatile("inb %1,%0":"=a"(v):"Nd"(p));return v;}
static void say(const char*s){while(*s){while(!(inb(COM+5)&32)){}outb(COM,*s++);}}
static void die(const char*s){say(s);for(;;)__asm__ volatile("cli;hlt");}
static void expect(int ok,const char*s){if(!ok)die(s);}
static void ok(const char*s){say(s);say(": PASS\r\n");}
static void hex32(uint32_t v){const char*d="0123456789ABCDEF";for(int i=7;i>=0;i--){char x=d[(v>>(i*4))&15u];while(!(inb(COM+5)&32)){}outb(COM,x);}}
static void zero(void*p){uint8_t*b=p;for(uint32_t i=0;i<PAGE;i++)b[i]=0;}

typedef struct __attribute__((packed)){uint16_t off_lo,selector;uint8_t zero,flags;uint16_t off_hi;} IdtGate;
typedef struct __attribute__((packed)){uint16_t limit;uint32_t base;} IdtPtr;
static IdtGate idt[256] __attribute__((aligned(16)));
static uint32_t page_directory[PDE_COUNT] __attribute__((aligned(PAGE)));
static uint32_t identity_tables[4][PDE_COUNT] __attribute__((aligned(PAGE)));
static uint32_t demand_table[PDE_COUNT] __attribute__((aligned(PAGE)));
static uint8_t frame_pool[POOL_PAGES][PAGE] __attribute__((aligned(PAGE)));
static uint32_t frame_used,frame_bitmap;
static volatile uint32_t demand_faults,protection_faults;
static volatile uint32_t expected_protection;
extern void page_fault_stub(void);

static void set_gate(uint32_t n,void(*fn)(void)){uint32_t a=(uint32_t)(uintptr_t)fn;idt[n].off_lo=(uint16_t)a;idt[n].selector=0x08;idt[n].zero=0;idt[n].flags=0x8E;idt[n].off_hi=(uint16_t)(a>>16);}
static void idt_init(void){for(uint32_t i=0;i<256;i++){idt[i].off_lo=0;idt[i].selector=0;idt[i].zero=0;idt[i].flags=0;idt[i].off_hi=0;}set_gate(14,page_fault_stub);IdtPtr p={(uint16_t)(sizeof(idt)-1),(uint32_t)(uintptr_t)idt};__asm__ volatile("lidt %0"::"m"(p));}
static uint32_t *alloc_frame(void){for(uint32_t i=0;i<POOL_PAGES;i++){uint32_t bit=1u<<i;if(!(frame_bitmap&bit)){frame_bitmap|=bit;frame_used++;zero(frame_pool[i]);return (uint32_t*)(uintptr_t)frame_pool[i];}}return 0;}
static int free_frame(void*p){for(uint32_t i=0;i<POOL_PAGES;i++){if((uintptr_t)p==(uintptr_t)&frame_pool[i][0]){uint32_t bit=1u<<i;if(!(frame_bitmap&bit))return 0;frame_bitmap&=~bit;frame_used--;return 1;}}return 0;}
static uint32_t phys(void*p){return (uint32_t)(uintptr_t)p;}
static int map_page(uint32_t va,uint32_t*frame,uint32_t flags){if((va&(PAGE-1u))||!frame||((uintptr_t)frame&(PAGE-1u)))return 0;uint32_t pde=va>>22;if(!(page_directory[pde]&PTE_P))return 0;uint32_t*pt=(uint32_t*)(uintptr_t)(page_directory[pde]&~0xFFFu);uint32_t idx=(va>>12)&1023u;if(pt[idx]&PTE_P)return 0;pt[idx]=phys(frame)|PTE_P|(flags&PTE_W);__asm__ volatile("invlpg (%0)"::"r"(va):"memory");return 1;}
static uint32_t*unmap_page(uint32_t va){if(va&(PAGE-1u))return 0;uint32_t pde=va>>22;if(!(page_directory[pde]&PTE_P))return 0;uint32_t*pt=(uint32_t*)(uintptr_t)(page_directory[pde]&~0xFFFu);uint32_t idx=(va>>12)&1023u;if(!(pt[idx]&PTE_P))return 0;uint32_t*frame=(uint32_t*)(uintptr_t)(pt[idx]&~0xFFFu);pt[idx]=0;__asm__ volatile("invlpg (%0)"::"r"(va):"memory");return frame;}
static void paging_init(void){
 for(uint32_t i=0;i<PDE_COUNT;i++)page_directory[i]=0;
 for(uint32_t t=0;t<4;t++){for(uint32_t i=0;i<PDE_COUNT;i++)identity_tables[t][i]=(t*PDE_COUNT+i)*PAGE|PTE_P|PTE_W;page_directory[t]=(phys(identity_tables[t])|PTE_P|PTE_W);}
 idt_init();
 uint32_t cr3=phys(page_directory);__asm__ volatile("mov %0,%%cr3"::"r"(cr3):"memory");
 uint32_t cr0;__asm__ volatile("mov %%cr0,%0":"=r"(cr0));cr0|=CR0_PG|CR0_WP;__asm__ volatile("mov %0,%%cr0"::"r"(cr0):"memory");
}
void page_fault_handler(uint32_t address,uint32_t error){
 say("PAGE FAULT ENTRY CR2=0x");hex32(address);say(" ERROR=0x");hex32(error);say("\r\n");
 if((error&1u)!=0u){
  if(expected_protection && address==TEST_BASE+0x8000u && (error&2u)){uint32_t idx=(address>>12)&1023u;demand_table[idx]|=PTE_W;expected_protection=0;protection_faults++;return;}
  die("UNEXPECTED PRESENT-PAGE PROTECTION FAULT\r\n");
 }
 if(address<TEST_BASE||address>=TEST_BASE+TEST_PAGES*PAGE)die("UNEXPECTED NON-PRESENT PAGE FAULT\r\n");
 uint32_t pde=address>>22;
 if(!(page_directory[pde]&PTE_P))page_directory[pde]=phys(demand_table)|PTE_P|PTE_W;
 uint32_t *pt=(uint32_t*)(uintptr_t)(page_directory[pde]&~0xFFFu);
 uint32_t idx=(address>>12)&1023u;
 if(pt[idx]&PTE_P)die("DUPLICATE PAGE FAULT\r\n");
 uint32_t *frame=alloc_frame();if(!frame)die("PHYSICAL FRAME POOL EXHAUSTED\r\n");
 pt[idx]=phys(frame)|PTE_P|PTE_W;demand_faults++;
}
static void demand_test(void){
 volatile uint32_t *a=(volatile uint32_t*)(uintptr_t)TEST_BASE;
 a[0]=0x53414E41u;a[1]=0x442D5047u;
 expect(a[0]==0x53414E41u&&a[1]==0x442D5047u,"DEMAND PAGE DATA CHECK FAILED\r\n");
 expect(demand_faults==1u&&frame_used==1u,"FIRST DEMAND FAULT COUNT INVALID\r\n");
 volatile uint32_t *b=(volatile uint32_t*)(uintptr_t)(TEST_BASE+PAGE*2u);
 b[0]=0x1234ABCDu;expect(b[0]==0x1234ABCDu,"SECOND DEMAND PAGE DATA FAILED\r\n");
 expect(demand_faults==2u&&frame_used==2u,"SECOND DEMAND FAULT COUNT INVALID\r\n");
 expect(((uint32_t*)(uintptr_t)(TEST_BASE+PAGE))[0]==0u,"NEW PAGE WAS NOT ZERO FILLED\r\n");
 ok("NON-PRESENT PAGE FAULT AND ZERO-FILLED DEMAND ALLOCATION");
}
static void protection_test(void){
 uint32_t va=TEST_BASE+0x8000u;uint32_t *frame=alloc_frame();expect(frame!=0,"PROTECTION TEST FRAME ALLOCATION FAILED\r\n");
 uint32_t pde=va>>22;page_directory[pde]=phys(demand_table)|PTE_P|PTE_W;
 uint32_t idx=(va>>12)&1023u;demand_table[idx]=phys(frame)|PTE_P;
 volatile uint32_t *p=(volatile uint32_t*)(uintptr_t)va;
 expect(*p==0u,"READ-ONLY PAGE INITIAL CONTENT INVALID\r\n");
 expected_protection=1;*p=0xA55A1234u;
 expect(!expected_protection&&protection_faults==1u&&*p==0xA55A1234u,"WRITE-PROTECT RECOVERY FAILED\r\n");
 ok("SUPERVISOR WRITE-PROTECTION FAULT DETECTION");
}
static void allocator_test(void){
 uint32_t before=frame_used;uint32_t *x=alloc_frame(),*y=alloc_frame();
 expect(x&&y&&x!=y&&frame_used==before+2u,"FRAME ALLOCATOR UNIQUENESS FAILED\\r\\n");
 ((uint8_t*)x)[17]=0xC7;expect(((uint8_t*)x)[17]==0xC7,"FRAME WRITE FAILED\\r\\n");
 expect(free_frame(x)&&!free_frame(x),"DOUBLE FREE WAS NOT REJECTED\\r\\n");
 uint32_t*z=alloc_frame();expect(z==x&&((uint8_t*)z)[17]==0,"FRAME REUSE OR ZEROING FAILED\\r\\n");
 expect(free_frame(z)&&free_frame(y)&&frame_used==before,"FRAME FREE ACCOUNTING FAILED\\r\\n");
 ok("FRAME FREE, DOUBLE-FREE REJECTION, REUSE AND ZERO-ON-ALLOC");
}
static void mapping_test(void){
 const uint32_t va=TEST_BASE+0x10000u;uint32_t*f=alloc_frame();expect(f!=0,"MAPPING FRAME ALLOCATION FAILED\\r\\n");
 expect(map_page(va,f,PTE_W),"VIRTUAL PAGE MAP FAILED\\r\\n");
 volatile uint32_t*p=(volatile uint32_t*)(uintptr_t)va;*p=0xD15EA5E5u;expect(*p==0xD15EA5E5u,"MAPPED PAGE READ/WRITE FAILED\\r\\n");
 uint32_t*got=unmap_page(va);expect(got==f,"UNMAP RETURNED WRONG FRAME\\r\\n");
 expect(unmap_page(va)==0,"DUPLICATE UNMAP ACCEPTED\\r\\n");
 expect(free_frame(got),"UNMAPPED FRAME FREE FAILED\\r\\n");
 uint32_t*again=alloc_frame();expect(again==f&&((uint8_t*)again)[0]==0,"MAPPED FRAME REUSE NOT ZEROED\\r\\n");
 expect(map_page(va,again,PTE_W),"REMAPPING REUSED FRAME FAILED\\r\\n");
 expect(*p==0u,"REMAPPED PAGE DID NOT START ZEROED\\r\\n");*p=0xAABBCCDDu;expect(*p==0xAABBCCDDu,"REMAPPED PAGE DATA FAILED\\r\\n");
 expect(unmap_page(va)==again&&free_frame(again),"FINAL UNMAP/FREE FAILED\\r\\n");
 ok("VIRTUAL MAP/UNMAP, TLB INVALIDATION AND FRAME RECYCLING");
}
void kernel_main(void){
 outb(COM+1,0);outb(COM+3,0x80);outb(COM,3);outb(COM+1,0);outb(COM+3,3);outb(COM+2,0xC7);outb(COM+4,0x0B);
 say("SANAD EXPERIMENT 35: PAGE MAPPING, UNMAPPING AND FRAME RECYCLING\r\n");
 paging_init();ok("PAGE DIRECTORY, IDENTITY MAP AND IDT INITIALIZATION");
 demand_test();protection_test();allocator_test();mapping_test();
 expect(frame_used==4u,"FINAL ACTIVE FRAME COUNT INVALID\\r\\n");
 say("PAGE FAULT COUNTS: DEMAND=3 PROTECTION=1\\r\\n");
 say("ACTIVE FRAMES AFTER RECYCLING: 4\\r\\n");
 say("EXPERIMENT 35 RESULT: PASS\\r\\n");die("EXPERIMENT 35 COMPLETE\\r\\n");
}
