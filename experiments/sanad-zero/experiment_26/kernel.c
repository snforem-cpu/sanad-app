#include <stdint.h>
#include <stddef.h>

#define COM1 0x3F8
#define MULTIBOOT2_BOOT_MAGIC 0x36d76289u
#define PAGE_SIZE 4096u
#define MAX_TRACKED_PAGES 16384u
#define BITMAP_WORDS (MAX_TRACKED_PAGES / 32u)
#define ATA_DATA 0x1F0
#define ATA_SECCOUNT 0x1F2
#define ATA_LBA0 0x1F3
#define ATA_LBA1 0x1F4
#define ATA_LBA2 0x1F5
#define ATA_DRIVE 0x1F6
#define ATA_STATUS 0x1F7
#define ATA_COMMAND 0x1F7
#define TEST_LBA 100u
#define DISK_SIGNATURE 0x53414E4144444953ULL

static inline void outb(uint16_t p,uint8_t v){__asm__ volatile("outb %0,%1"::"a"(v),"Nd"(p));}
static inline uint8_t inb(uint16_t p){uint8_t v;__asm__ volatile("inb %1,%0":"=a"(v):"Nd"(p));return v;}
static inline void outw(uint16_t p,uint16_t v){__asm__ volatile("outw %0,%1"::"a"(v),"Nd"(p));}
static inline uint16_t inw(uint16_t p){uint16_t v;__asm__ volatile("inw %1,%0":"=a"(v):"Nd"(p));return v;}
static void serial_init(void){
 outb(COM1+1,0);outb(COM1+3,0x80);outb(COM1,3);outb(COM1+1,0);
 outb(COM1+3,3);outb(COM1+2,0xC7);outb(COM1+4,0x0B);
}
static void putc(char c){while((inb(COM1+5)&0x20)==0){}outb(COM1,(uint8_t)c);}
static void write(const char*s){while(*s)putc(*s++);}
static void halt(const char*s){write(s);for(;;)__asm__ volatile("cli; hlt");}

extern uint8_t kernel_end;
static uint32_t allocated[BITMAP_WORDS];
static uint32_t usable_pages;
static uint32_t first_usable_page=MAX_TRACKED_PAGES;
static uint32_t last_usable_page;

static void add_usable_range(uint64_t base,uint64_t length){
 uint64_t end=base+length;
 if(end<base)return;
 uint64_t first=(base+PAGE_SIZE-1u)/PAGE_SIZE;
 uint64_t last=end/PAGE_SIZE;
 if(first<256u)first=256u;
 if(last>MAX_TRACKED_PAGES)last=MAX_TRACKED_PAGES;
 uint32_t kernel_first=((uintptr_t)&kernel_end+PAGE_SIZE-1u)/PAGE_SIZE;
 if(first<kernel_first)first=kernel_first;
 if(first>=last)return;
 if(first<first_usable_page)first_usable_page=(uint32_t)first;
 if(last>last_usable_page)last_usable_page=(uint32_t)last;
 usable_pages+=(uint32_t)(last-first);
}
static int parse_memory_map(uint32_t magic,uint32_t mbi_addr){
 if(magic!=MULTIBOOT2_BOOT_MAGIC || mbi_addr==0)return 0;
 uint8_t *base=(uint8_t *)(uintptr_t)mbi_addr;
 uint32_t total=*(uint32_t *)base;
 if(total<16u || total>1024u*1024u)return 0;
 uint32_t offset=8u;
 while(offset+8u<=total){
  uint32_t type=*(uint32_t *)(base+offset);
  uint32_t size=*(uint32_t *)(base+offset+4u);
  if(size<8u || offset+size>total)return 0;
  if(type==0u)break;
  if(type==6u){
   uint32_t entry_size=*(uint32_t *)(base+offset+8u);
   if(entry_size<24u || offset+16u>total)return 0;
   for(uint32_t p=offset+16u;p+entry_size<=offset+size;p+=entry_size){
    uint64_t addr=*(uint64_t *)(base+p);
    uint64_t len=*(uint64_t *)(base+p+8u);
    uint32_t kind=*(uint32_t *)(base+p+16u);
    if(kind==1u)add_usable_range(addr,len);
   }
  }
  offset+=(size+7u)&~7u;
 }
 return usable_pages!=0u && first_usable_page<last_usable_page;
}
static void *page_alloc(void){
 for(uint32_t p=first_usable_page;p<last_usable_page;p++){
  uint32_t word=p/32u,bit=1u<<(p%32u);
  if((allocated[word]&bit)==0){
   allocated[word]|=bit;
   uint8_t *mem=(uint8_t *)(uintptr_t)(p*PAGE_SIZE);
   for(uint32_t i=0;i<PAGE_SIZE;i++)mem[i]=0;
   return mem;
  }
 }
 return 0;
}
static int page_free(void *ptr){
 uintptr_t addr=(uintptr_t)ptr;
 if((addr%PAGE_SIZE)!=0)return 0;
 uint32_t p=(uint32_t)(addr/PAGE_SIZE);
 if(p<first_usable_page||p>=last_usable_page)return 0;
 uint32_t bit=1u<<(p%32u),word=p/32u;
 if((allocated[word]&bit)==0)return 0;
 allocated[word]&=~bit;
 return 1;
}

static uint8_t ata_last_status;
static int ata_wait(int need_drq){
 for(uint32_t i=0;i<1000000u;i++){
  uint8_t s=inb(ATA_STATUS);
  ata_last_status=s;
  if(s==0x00u || s==0xFFu || (s&0x01u))return 0;
  if((s&0x80u)==0 && (!need_drq || (s&0x08u)))return 1;
 }
 return 0;
}
static int ata_sector(uint32_t lba,uint16_t *buffer,int write_sector){
 if(lba>=0x10000000u)return 0;
 outb(ATA_DRIVE,(uint8_t)(0xE0u|((lba>>24)&0x0Fu)));
 for(volatile int d=0;d<10000;d++){}
 if(!ata_wait(0))return 0;
 outb(ATA_SECCOUNT,1);
 outb(ATA_LBA0,(uint8_t)lba);
 outb(ATA_LBA1,(uint8_t)(lba>>8));
 outb(ATA_LBA2,(uint8_t)(lba>>16));
 outb(ATA_COMMAND,write_sector?0x30:0x20);
 if(!ata_wait(1))return 0;
 for(uint32_t i=0;i<256u;i++){
  if(write_sector)outw(ATA_DATA,buffer[i]);
  else buffer[i]=inw(ATA_DATA);
 }
 if(write_sector){
  if(!ata_wait(0))return 0;
  outb(ATA_COMMAND,0xE7);
  if(!ata_wait(0))return 0;
 }
 return 1;
}
static void write_hex8(uint8_t value){
 const char *digits="0123456789ABCDEF";
 putc(digits[(value>>4)&15u]);putc(digits[value&15u]);write("\r\n");
}
static uint16_t sector[256];
static void fill_test_sector(void){
 for(uint32_t i=0;i<256u;i++)sector[i]=(uint16_t)((i*313u+0x5A3u)&0xFFFFu);
 sector[0]=(uint16_t)(DISK_SIGNATURE&0xFFFFu);
 sector[1]=(uint16_t)(DISK_SIGNATURE>>16);
}
static int valid_test_sector(void){
 if(sector[0]!=(uint16_t)(DISK_SIGNATURE&0xFFFFu)||
    sector[1]!=(uint16_t)(DISK_SIGNATURE>>16))return 0;
 for(uint32_t i=2;i<256u;i++)
  if(sector[i]!=(uint16_t)((i*313u+0x5A3u)&0xFFFFu))return 0;
 return 1;
}

void kernel_main(uint32_t magic,uint32_t mbi_addr){
 serial_init();
 write("SANAD EXPERIMENT 26: PHYSICAL MEMORY MAP + PERSISTENT ATA\r\n");
 if(!parse_memory_map(magic,mbi_addr))halt("MULTIBOOT MEMORY MAP: FAIL\r\n");
 write("MULTIBOOT USABLE MEMORY MAP: PASS\r\n");
 void *a=page_alloc(),*b=page_alloc();
 if(!a||!b||a==b)halt("PHYSICAL PAGE ALLOCATOR: FAIL\r\n");
 ((uint8_t*)a)[0]=0xA7;
 if(!page_free(b)||page_free(b)||page_alloc()!=b||((uint8_t*)a)[0]!=0xA7)
  halt("PHYSICAL PAGE ALLOCATOR: FAIL\r\n");
 write("PHYSICAL PAGE ALLOCATOR: PASS (MAP-BOUNDED ALLOC/FREE/REUSE)\r\n");

 if(!ata_sector(TEST_LBA,sector,0)){write("ATA DISK READ: FAIL STATUS=0x");write_hex8(ata_last_status);halt("ATA CONTROLLER OR DEVICE NOT READY\r\n");}
 if(valid_test_sector()){
  write("PERSISTENT DISK: EXISTING DATA VERIFIED AFTER REBOOT\r\n");
 }else{
  fill_test_sector();
  if(!ata_sector(TEST_LBA,sector,1)){write("ATA DISK WRITE: FAIL STATUS=0x");write_hex8(ata_last_status);halt("ATA CONTROLLER OR DEVICE NOT READY\r\n");}
  if(!ata_sector(TEST_LBA,sector,0)||!valid_test_sector())halt("ATA DISK READBACK: FAIL\r\n");
  write("PERSISTENT DISK: FIRST BOOT WRITE AND READBACK PASS\r\n");
 }
 write("EXPERIMENT 26 RESULT: PASS\r\n");
 write("LIMIT: QEMU SUPPLIES VIRTUAL CPU, RAM AND DISK; HOST SUPPLIES PHYSICAL HARDWARE.\r\n");
 write("KERNEL IDLE: HALT LOOP ENTERED\r\n");
 for(;;)__asm__ volatile("cli; hlt");
}
