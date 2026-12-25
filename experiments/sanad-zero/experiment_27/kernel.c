#include <stdint.h>
#include <stddef.h>

#define COM1 0x3F8
#define ATA_DATA 0x1F0
#define ATA_SECCOUNT 0x1F2
#define ATA_LBA0 0x1F3
#define ATA_LBA1 0x1F4
#define ATA_LBA2 0x1F5
#define ATA_DRIVE 0x1F6
#define ATA_STATUS 0x1F7
#define ATA_COMMAND 0x1F7
#define FS_LBA 200u
#define JOURNAL_LBA 201u
#define JOURNAL_DATA_LBA 202u
#define FILE_DATA_LBA 203u
#define FS_MAGIC 0x53414E46u
#define JOURNAL_MAGIC 0x53414E4Au
#define JOURNAL_PREPARED 1u
#define JOURNAL_COMMITTED 2u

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
static uint8_t ata_status;
static int ata_wait(int drq){
 for(uint32_t i=0;i<1000000u;i++){
  uint8_t s=inb(ATA_STATUS);ata_status=s;
  if(s==0u||s==0xFFu||(s&1u)||(s&0x20u))return 0;
  if((s&0x80u)==0&&(!drq||(s&8u)))return 1;
 }
 return 0;
}
static int ata_wait_idle(void){
 for(uint32_t i=0;i<1000000u;i++){
  uint8_t s=inb(ATA_STATUS);ata_status=s;
  if(s==0u||s==0xFFu||(s&1u)||(s&0x20u))return 0;
  if((s&0x80u)==0&&(s&8u)==0)return 1;
 }
 return 0;
}
static int ata_sector(uint32_t lba,uint16_t *buf,int wr){
 if(lba>=0x10000000u)return 0;
 outb(ATA_DRIVE,(uint8_t)(0xE0u|((lba>>24)&15u)));
 for(volatile int d=0;d<10000;d++){}
 if(!ata_wait(0))return 0;
 outb(ATA_SECCOUNT,1);outb(ATA_LBA0,(uint8_t)lba);
 outb(ATA_LBA1,(uint8_t)(lba>>8));outb(ATA_LBA2,(uint8_t)(lba>>16));
 outb(ATA_COMMAND,wr?0x30:0x20);
 if(!ata_wait(1))return 0;
 for(uint32_t i=0;i<256u;i++){if(wr)outw(ATA_DATA,buf[i]);else buf[i]=inw(ATA_DATA);}
 if(!ata_wait_idle())return 0;
 if(wr){outb(ATA_COMMAND,0xE7);if(!ata_wait_idle())return 0;}
 return 1;
}
static uint16_t sector[256];
static uint16_t payload_words[256];
static uint32_t checksum(const uint16_t *p){
 uint32_t h=2166136261u;
 const uint8_t *b=(const uint8_t*)p;
 for(uint32_t i=0;i<512u;i++){h^=b[i];h*=16777619u;}
 return h;
}
static void make_payload(void){
 uint8_t *p=(uint8_t*)payload_words;
 const char *msg="SANAD VIRTUAL FILESYSTEM: durable file contents recovered from the write-ahead journal after an injected power loss.";
 for(uint32_t i=0;i<512u;i++)p[i]=(uint8_t)((i*37u+11u)&255u);
 for(uint32_t i=0;msg[i]&&i<512u;i++)p[i]=(uint8_t)msg[i];
}
static int read_sector(uint32_t lba,uint16_t *p){if(!ata_sector(lba,p,0)){write("ATA READ ERROR\r\n");return 0;}return 1;}
static int write_sector(uint32_t lba,uint16_t *p){if(!ata_sector(lba,p,1)){write("ATA WRITE ERROR\r\n");return 0;}return 1;}
static void clear_sector(uint16_t *p){for(uint32_t i=0;i<256u;i++)p[i]=0;}
static void format_fs(void){
 clear_sector(sector);sector[0]=(uint16_t)(FS_MAGIC&0xFFFFu);sector[1]=(uint16_t)(FS_MAGIC>>16);
 sector[2]=1u;sector[3]=(uint16_t)FILE_DATA_LBA;sector[4]=0;sector[5]=0;
 if(!write_sector(FS_LBA,sector))halt("FILESYSTEM FORMAT: FAIL\r\n");
 write("FILESYSTEM FORMAT: PASS\r\n");
}
static int valid_fs(void){return sector[0]==(uint16_t)(FS_MAGIC&0xFFFFu)&&sector[1]==(uint16_t)(FS_MAGIC>>16)&&sector[2]==1u&&sector[3]==FILE_DATA_LBA;}
static void create_interrupted_transaction(void){
 make_payload();
 if(!write_sector(JOURNAL_DATA_LBA,payload_words))halt("JOURNAL DATA WRITE: FAIL\r\n");
 clear_sector(sector);sector[0]=(uint16_t)(JOURNAL_MAGIC&0xFFFFu);sector[1]=(uint16_t)(JOURNAL_MAGIC>>16);
 sector[2]=JOURNAL_PREPARED;sector[3]=27u;sector[4]=(uint16_t)FILE_DATA_LBA;
 sector[5]=(uint16_t)checksum(payload_words);sector[6]=(uint16_t)(checksum(payload_words)>>16);sector[7]=512u;
 if(!write_sector(JOURNAL_LBA,sector))halt("JOURNAL PREPARE: FAIL\r\n");
 write("WRITE-AHEAD JOURNAL: PREPARED AND DURABLE\r\n");
 write("CRASH INJECTION: POWER LOSS BEFORE HOME-BLOCK APPLY\r\n");
 halt("FIRST BOOT INTENTIONALLY STOPPED\r\n");
}
void kernel_main(void){
 serial_init();write("SANAD EXPERIMENT 27: JOURNALED ATA FILESYSTEM\r\n");
 if(!read_sector(FS_LBA,sector))halt("FILESYSTEM READ: FAIL\r\n");
 if(!valid_fs())format_fs();
 if(!read_sector(JOURNAL_LBA,sector))halt("JOURNAL READ: FAIL\r\n");
 if(sector[0]!=(uint16_t)(JOURNAL_MAGIC&0xFFFFu)||sector[1]!=(uint16_t)(JOURNAL_MAGIC>>16)){
  create_interrupted_transaction();
 }
 uint16_t state=sector[2];
 uint32_t expected=(uint32_t)sector[5]|((uint32_t)sector[6]<<16);
 if(sector[4]!=FILE_DATA_LBA||sector[7]!=512u)halt("JOURNAL BOUNDS: REJECTED\r\n");
 if(!read_sector(JOURNAL_DATA_LBA,payload_words))halt("JOURNAL PAYLOAD READ: FAIL\r\n");
 if(checksum(payload_words)!=expected)halt("JOURNAL PAYLOAD CHECKSUM: REJECTED\r\n");
 write("JOURNAL PAYLOAD CHECKSUM: PASS\r\n");
 if(state==JOURNAL_PREPARED){
  if(!write_sector(FILE_DATA_LBA,payload_words))halt("RECOVERY DATA APPLY: FAIL\r\n");
  if(!read_sector(FS_LBA,sector))halt("FILESYSTEM METADATA READ: FAIL\r\n");
  sector[4]=(uint16_t)expected;sector[5]=(uint16_t)(expected>>16);
  if(!write_sector(FS_LBA,sector))halt("FILESYSTEM METADATA COMMIT: FAIL\r\n");
  if(!read_sector(JOURNAL_LBA,sector))halt("JOURNAL COMMIT READ: FAIL\r\n");
  sector[2]=JOURNAL_COMMITTED;
  if(!write_sector(JOURNAL_LBA,sector))halt("JOURNAL COMMIT WRITE: FAIL\r\n");
  write("JOURNAL RECOVERY: PREPARED TRANSACTION REPLAYED\r\n");
  write("FILESYSTEM TRANSACTION: COMMITTED\r\n");
 }else if(state==JOURNAL_COMMITTED){
  if(!read_sector(FS_LBA,sector))halt("FILESYSTEM METADATA READ: FAIL\r\n");
  if((((uint32_t)sector[4]|((uint32_t)sector[5]<<16))!=expected))halt("FILESYSTEM METADATA CHECKSUM: FAIL\r\n");
  if(!read_sector(FILE_DATA_LBA,payload_words))halt("FILE READ: FAIL\r\n");
  if(checksum(payload_words)!=expected)halt("FILE DATA CHECKSUM: FAIL\r\n");
  write("FILE READ AFTER REBOOT: PASS\r\n");
  write("FILESYSTEM METADATA AND CONTENT INTEGRITY: PASS\r\n");
  write("EXPERIMENT 27 RESULT: PASS\r\n");
 }else halt("JOURNAL STATE: REJECTED\r\n");
 for(;;)__asm__ volatile("cli; hlt");
}

/* Re-run validation after ATA PIO completion fix. */
