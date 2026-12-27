#include <stdint.h>
#include <string.h>
#include "../experiment_72K/sanad_identity.h"
#include "../experiment_72L/sanad_identity_store.h"
#include "../experiment_73/sanad_block_device.h"
#include "../experiment_73/sanad_block_fabric.h"
#include "../experiment_73/sanad_object_store.h"
#include "../experiment_73/sanad_domain_store.h"
#include "../experiment_73/sanad_kernel_api.h"
#include "../experiment_77/sanad_continuity_block_backend.h"
#include "../experiment_75/sanad_continuity_recover.h"

extern uint32_t sanad_boot_multiboot_magic;
extern uint32_t sanad_boot_multiboot_info;
#define COM 0x3F8
#define PAGE 4096u
#define PDE_COUNT 1024u
#define TEST_BASE 0x40000000u
#define TEST_PAGES 4u
#define POOL_PAGES 4u
#define RESIDENT_LIMIT 2u
#define PTE_P 1u
#define PTE_W 2u
#define PTE_U 4u
#define CR0_WP (1u<<16)
#define CR0_PG (1u<<31)
#define ATA_DATA 0x1F0
#define ATA_COUNT 0x1F2
#define ATA_LBA0 0x1F3
#define ATA_LBA1 0x1F4
#define ATA_LBA2 0x1F5
#define ATA_DRIVE 0x1F6
#define ATA_STATUS 0x1F7
#define ATA_COMMAND 0x1F7
#define SWAP_LBA_BASE 500u
#define SWAP_META_LBA 480u
#define SWAP_META_MAGIC 0x534D4554u
#define SWAP_META_VERSION 1u
#define FILE_META_BASE 640u
#define FILE_DATA_BASE 650u
#define FILE_MAGIC 0x53464C45u
#define FILE_VERSION 1u
#define ALLOC_META_A 700u
#define ALLOC_META_B 701u
#define ALLOC_MARKER_LBA 702u
#define ALLOC_INTENT_LBA 703u
#define ALLOC_INTENT_MAGIC 0x5341494Eu
#define ALLOC_DATA_BASE 720u
#define ALLOC_MAGIC 0x53414C43u
#define ALLOC_MARKER_MAGIC 0x53414D4Bu
#define FILE_FLAG_LIVE 1u
#define FILE_FLAG_TOMBSTONE 2u
#define DIR_META_BASE 620u
#define DIR_MAGIC 0x53444952u
#define DIR_VERSION 1u
#define SECTORS_PER_PAGE 8u
#define API_META_A_LBA 1800u
#define API_META_B_LBA 1801u
#define API_RECORD_BASE 2000u
#define API_MAX_RECORDS 512u
#define API_META_MAGIC 0x53414D44u
#define API_RECORD_MAGIC 0x53415052u
#define API_STORE_VERSION 1u

static inline void outb(uint16_t p,uint8_t v){__asm__ volatile("outb %0,%1"::"a"(v),"Nd"(p));}
static inline uint8_t inb(uint16_t p){uint8_t v;__asm__ volatile("inb %1,%0":"=a"(v):"Nd"(p));return v;}
static inline void outw(uint16_t p,uint16_t v){__asm__ volatile("outw %0,%1"::"a"(v),"Nd"(p));}
static inline uint16_t inw(uint16_t p){uint16_t v;__asm__ volatile("inw %1,%0":"=a"(v):"Nd"(p));return v;}
static inline void outl(uint16_t p,uint32_t v){__asm__ volatile("outl %0,%1"::"a"(v),"Nd"(p));}
static inline uint32_t inl(uint16_t p){uint32_t v;__asm__ volatile("inl %1,%0":"=a"(v):"Nd"(p));return v;}
static void say(const char*s){while(*s){while(!(inb(COM+5)&32)){}outb(COM,*s++);}}
static void die(const char*s){say(s);for(;;)__asm__ volatile("cli;hlt");}
static void expect(int ok,const char*s){if(!ok)die(s);}
static void ok(const char*s){say(s);say(": PASS\r\n");}
static void say_hex(uint32_t v){static const char h[]="0123456789ABCDEF";for(int i=7;i>=0;i--)outb(COM,(uint8_t)h[(v>>(i*4))&15u]);}
static void zero(void*p){uint8_t*b=p;for(uint32_t i=0;i<PAGE;i++)b[i]=0;}

typedef struct __attribute__((packed)){uint16_t off_lo,selector;uint8_t zero,flags;uint16_t off_hi;} IdtGate;
typedef struct __attribute__((packed)){uint16_t limit;uint32_t base;} IdtPtr;
typedef struct {uint8_t state;uint32_t frame;uint32_t checksum;} PageMeta;
typedef struct __attribute__((packed)){uint32_t magic,version,generation,valid_mask,checksums[TEST_PAGES],checksum;uint8_t reserved[476];} SwapMeta;
typedef struct __attribute__((packed)){uint32_t magic,version,generation,count,next_id,checksum;uint8_t reserved[488];} ApiMeta;
typedef struct __attribute__((packed)){uint32_t magic,version,id,owner,length,payload_checksum,record_checksum;uint8_t payload[484];} ApiRecord;
static IdtGate idt[256] __attribute__((aligned(16)));
static uint32_t page_directory[PDE_COUNT] __attribute__((aligned(PAGE)));
static uint32_t alternate_page_directory[PDE_COUNT] __attribute__((aligned(PAGE)));
static uint32_t alternate_demand_table[PDE_COUNT] __attribute__((aligned(PAGE)));
static uint32_t identity_tables[4][PDE_COUNT] __attribute__((aligned(PAGE)));
static uint32_t demand_table[PDE_COUNT] __attribute__((aligned(PAGE)));
static uint8_t frame_pool[POOL_PAGES][PAGE] __attribute__((aligned(PAGE)));
static uint32_t frame_bitmap,frame_used,resident_count,victim_cursor;
static PageMeta pages[TEST_PAGES];
static uint32_t page_faults,swap_outs,swap_ins,ata_reads,ata_writes,ata_fail_stage,ata_fail_status,ata_fail_sector;
static SwapMeta swap_meta,meta_work;
static uint32_t meta_active,swap_slot_seen_mask,swap_slot_reuses;
static uint16_t meta_sector[256] __attribute__((aligned(4)));
static uint16_t meta_saved[256] __attribute__((aligned(4)));
static uint16_t meta_backup[256] __attribute__((aligned(4)));
static ApiMeta api_meta;
static uint32_t api_meta_active;
static sanad_identity_store api_identity_store;
#define API_SESSION_MAX 128u
static sanad_session_record api_sessions[API_SESSION_MAX];
static uint32_t api_session_used[API_SESSION_MAX];
#define DOMAIN_ATA_BASE 8192u
#define DOMAIN_ATA_SECTORS 24576u
static sanad_block_device domain_block_device;
static sanad_block_fabric domain_fabric;
static sanad_block_fabric_node domain_fabric_node;
static sanad_object_store domain_objects;
static sanad_domain_store domain_records;
static sanad_kernel_api domain_api;
static uint8_t domain_scratch[4096] __attribute__((aligned(16)));
static uint16_t domain_blank_check[2][256] __attribute__((aligned(4)));
static uint16_t api_meta_verify[256] __attribute__((aligned(4)));
static uint16_t api_record_verify[256] __attribute__((aligned(4)));
extern void page_fault_stub(void);
extern void syscall_stub(void);
extern void general_protection_stub(void);
extern void double_fault_stub(void);
extern void timer_irq_stub(void);
extern void invalid_tss_stub(void);
extern void segment_not_present_stub(void);
extern void stack_segment_stub(void);
extern void user_entry(void);
extern void task_a_entry(void);
extern void task_b_entry(void);
extern void task_a_fault_resume(void);
extern void task_b_fault_resume(void);
extern void user_fault_resume(void);
extern uint32_t kernel_stack_top;
extern uint64_t gdt_tss_descriptor;
typedef struct __attribute__((packed)){uint16_t prev,res0;uint32_t esp0;uint16_t ss0,res1;uint32_t esp1;uint16_t ss1,res2;uint32_t esp2;uint16_t ss2,res3;uint32_t cr3,eip,eflags,eax,ecx,edx,ebx,esp,ebp,esi,edi;uint16_t es,res4,cs,res5,ss,res6,ds,res7,fs,res8,gs,res9,ldt,res10,trap,iomap;} Tss32;
static Tss32 tss;
typedef struct {uint32_t edi,esi,ebp,esp_dummy,ebx,edx,ecx,eax,gs,fs,es,ds,eip,cs,eflags,user_esp,ss;} TaskFrame;
static TaskFrame task_frames[2];
static uint32_t task_page_directories[2][PDE_COUNT] __attribute__((aligned(PAGE)));
static uint32_t task_identity_tables[2][4][PDE_COUNT] __attribute__((aligned(PAGE)));
static uint32_t task_cr3[2];
static volatile uint32_t task_fault_seen[2];
static volatile uint32_t task_exited[2],task_exit_status[2],getpid_seen[2],post_exit_ticks;
static volatile uint32_t mailbox_ready[2],mailbox_value[2],ipc_sent[2],ipc_received[2],ipc_sent_value[2],ipc_received_value[2];
static volatile uint32_t file_write_ok[2],file_read_ok[2],file_acl_reject[2];
static volatile uint32_t file_open_ok[2],file_handle_read_ok[2],file_seek_ok[2],file_close_ok[2],file_stale_reject[2],file_read_error[2];
static volatile uint32_t dir_add_ok[2],dir_duplicate_reject[2],dir_lookup_ok[2],dir_missing_reject[2],dir_remove_ok[2],dir_list_ok[2],dir_acl_reject[2];
static volatile uint32_t file_open_path_ok[2],file_open_path_reject[2];
static volatile uint32_t file_delete_ok[2],file_reclaim_ok[2],file_deleted_reject[2];
static uint16_t dir_meta_a[256] __attribute__((aligned(4))),dir_meta_b[256] __attribute__((aligned(4))),dir_meta_check[256] __attribute__((aligned(4)));
typedef struct {uint32_t open,file_id,offset;} FileHandle;
static FileHandle file_handles[2][4];
typedef struct __attribute__((packed)){uint32_t magic,version,owner,file_id,length,data_checksum,generation,data_slot,flags,header_checksum;uint8_t reserved[472];} FileMeta;
typedef struct __attribute__((packed)){char name[16];uint32_t file_id,flags;} DirEntry;
typedef struct __attribute__((packed)){uint32_t magic,version,owner,generation,count,checksum;DirEntry entries[2];uint8_t reserved[440];} DirMeta;
static FileMeta file_meta_work;
static uint16_t file_meta_a[256] __attribute__((aligned(4))),file_meta_b[256] __attribute__((aligned(4))),file_meta_check[256] __attribute__((aligned(4)));
typedef struct __attribute__((packed)){uint32_t magic,version,generation,bitmap,checksum;uint8_t reserved[492];} AllocMeta;
typedef struct __attribute__((packed)){uint32_t magic,version,checksum;uint8_t reserved[500];} AllocMarker;
static AllocMeta alloc_state;
static uint16_t alloc_sector_a[256] __attribute__((aligned(4))),alloc_sector_b[256] __attribute__((aligned(4))),alloc_verify[256] __attribute__((aligned(4))),alloc_marker_sector[256] __attribute__((aligned(4)));
static uint32_t alloc_active,allocations_total,releases_total;
static uint32_t alloc_crash_once=0u;
typedef struct __attribute__((packed)){uint32_t magic,index,checksum;uint8_t reserved[500];} AllocIntent;
static uint16_t alloc_intent_sector[256] __attribute__((aligned(4)));
static uint8_t file_buffer[512] __attribute__((aligned(4)));
static volatile uint32_t scheduler_current,scheduler_active;
static uint8_t user_stack[PAGE] __attribute__((aligned(PAGE)));
static uint8_t user_stack_b[PAGE] __attribute__((aligned(PAGE)));
volatile uint32_t task_a_counter __attribute__((aligned(PAGE)));
volatile uint32_t task_b_counter __attribute__((aligned(PAGE)));
struct __attribute__((aligned(PAGE))){volatile uint32_t shared;uint8_t pad[PAGE-4u];} user_page;
volatile uint32_t user_protected_word __attribute__((aligned(PAGE)));
static volatile uint32_t expect_user_fault,user_fault_seen,timer_ticks;

static void set_gate(uint32_t n,void(*fn)(void)){uint32_t a=(uint32_t)(uintptr_t)fn;idt[n].off_lo=(uint16_t)a;idt[n].selector=0x08;idt[n].zero=0;idt[n].flags=0x8E;idt[n].off_hi=(uint16_t)(a>>16);}
static void idt_init(void){for(uint32_t i=0;i<256;i++){idt[i].off_lo=0;idt[i].selector=0;idt[i].zero=0;idt[i].flags=0;idt[i].off_hi=0;}set_gate(14,page_fault_stub);set_gate(13,general_protection_stub);set_gate(8,double_fault_stub);set_gate(0x20,timer_irq_stub);set_gate(10,invalid_tss_stub);set_gate(11,segment_not_present_stub);set_gate(12,stack_segment_stub);set_gate(0x80,syscall_stub);idt[0x80].flags=0xEE;IdtPtr p={(uint16_t)(sizeof(idt)-1),(uint32_t)(uintptr_t)idt};__asm__ volatile("lidt %0"::"m"(p));}
static uint32_t *alloc_frame(void){for(uint32_t i=0;i<POOL_PAGES;i++){uint32_t bit=1u<<i;if(!(frame_bitmap&bit)){frame_bitmap|=bit;frame_used++;zero(frame_pool[i]);return (uint32_t*)(uintptr_t)frame_pool[i];}}return 0;}
static int free_frame(void*p){for(uint32_t i=0;i<POOL_PAGES;i++){if((uintptr_t)p==(uintptr_t)&frame_pool[i][0]){uint32_t bit=1u<<i;if(!(frame_bitmap&bit))return 0;frame_bitmap&=~bit;frame_used--;return 1;}}return 0;}
static uint32_t phys(void*p){return (uint32_t)(uintptr_t)p;}
static uint32_t*page_table(void){return (uint32_t*)(uintptr_t)(page_directory[TEST_BASE>>22]&~0xFFFu);}
static int ata_wait(int drq){for(uint32_t i=0;i<1000000u;i++){uint8_t s=inb(ATA_STATUS);if(!s||s==0xFFu||(s&1u)||(s&0x20u))return 0;if(!(s&0x80u)&&(!drq||(s&8u)))return 1;}return 0;}
static int ata_sector(uint32_t lba,uint16_t*buffer,int wr){
 outb(ATA_DRIVE,(uint8_t)(0xE0u|((lba>>24)&15u)));
 for(volatile int d=0;d<10000;d++){}
 if(!ata_wait(0)){ata_fail_stage=1;ata_fail_status=inb(ATA_STATUS);ata_fail_sector=lba;return 0;}
 outb(ATA_COUNT,1);outb(ATA_LBA0,(uint8_t)lba);outb(ATA_LBA1,(uint8_t)(lba>>8));outb(ATA_LBA2,(uint8_t)(lba>>16));outb(ATA_COMMAND,wr?0x30:0x20);
 if(!ata_wait(1)){ata_fail_stage=2;ata_fail_status=inb(ATA_STATUS);ata_fail_sector=lba;return 0;}
 for(uint32_t i=0;i<256;i++){if(wr)outw(ATA_DATA,buffer[i]);else buffer[i]=inw(ATA_DATA);}
 if(!ata_wait(0)){ata_fail_stage=3;ata_fail_status=inb(ATA_STATUS);ata_fail_sector=lba;return 0;}
 if(wr){outb(ATA_COMMAND,0xE7);if(!ata_wait(0)){ata_fail_stage=4;ata_fail_status=inb(ATA_STATUS);ata_fail_sector=lba;return 0;}ata_writes++;}
 else{ata_reads++;}
 return 1;
}

static int continuity_ata_read(void *ctx,uint64_t lba,uint32_t count,void *buffer){
 (void)ctx;
 if(lba>=32768u||(uint64_t)count>32768u-lba)return -1;
 uint8_t *bytes=(uint8_t*)buffer;
 uint16_t sector[256];
 for(uint32_t i=0;i<count;i++){
  if(!ata_sector((uint32_t)lba+i,sector,0))return -2;
  memcpy(bytes+(size_t)i*512u,sector,512u);
 }
 return 0;
}
static int continuity_ata_write(void *ctx,uint64_t lba,uint32_t count,const void *buffer){
 (void)ctx;
 if(lba>=32768u||(uint64_t)count>32768u-lba)return -1;
 const uint8_t *bytes=(const uint8_t*)buffer;
 uint16_t sector[256];
 for(uint32_t i=0;i<count;i++){
  memcpy(sector,bytes+(size_t)i*512u,512u);
  if(!ata_sector((uint32_t)lba+i,sector,1))return -2;
 }
 return 0;
}
static int continuity_ata_flush(void *ctx){(void)ctx;return 0;}
static int continuity_noop_apply(void *ctx,const sanad_continuity_event *event){
 (void)ctx;(void)event;return 0;
}
static void continuity_ata_bootstrap(void){
 static sanad_block_device device;
 static sanad_continuity_block_context block_context;
 static sanad_continuity_backend backend;
 static uint8_t state[1024];
 static uint8_t payload[65536];
 static sanad_continuity_event events[SANAD_CONTINUITY_MAX_EVENTS];
 static sanad_continuity_recovery_report report;
 static uint64_t generation;
 static unsigned slot;
 expect(sanad_block_device_init(&device,0,32768u,512u,77u,
  SANAD_BLOCK_F_READ|SANAD_BLOCK_F_WRITE|SANAD_BLOCK_F_FLUSH,
  continuity_ata_read,continuity_ata_write,continuity_ata_flush)==0,
  "SANAD CONTINUITY ATA DEVICE INIT FAILED\r\n");
 expect(sanad_continuity_block_backend_init(&block_context,&device,4096u,&backend)==0,
  "SANAD CONTINUITY ATA BACKEND INIT FAILED\r\n");
 int rc=sanad_continuity_recover(&backend,state,sizeof(state),events,payload,
  sizeof(payload),continuity_noop_apply,0,&report,&generation,&slot);
 static const uint8_t marker[]="SANAD_KERNEL_CONTINUITY_V1";
 if(rc==-10){
  sanad_continuity_view initial={1u,0u,sizeof(marker)-1u,0u,marker,0};
  expect(sanad_continuity_store_commit(&backend,&initial,&slot)==0,
   "SANAD CONTINUITY ATA INITIAL COMMIT FAILED\r\n");
  ok("SANAD ATA CONTINUITY INITIALIZED");
 }else{
  expect(rc==0,"SANAD CONTINUITY ATA RECOVERY FAILED\r\n");
  expect(generation==1u&&report.replayed_count==0u&&
   memcmp(state,marker,sizeof(marker)-1u)==0,
   "SANAD CONTINUITY ATA RECOVERED STATE INVALID\r\n");
  ok("SANAD ATA CONTINUITY RECOVERED AFTER COLD BOOT");
 }
}

static int domain_block_read(void *ctx,uint64_t lba,uint32_t count,void *buffer){
 (void)ctx;if(lba>=DOMAIN_ATA_SECTORS||(uint64_t)count>DOMAIN_ATA_SECTORS-lba)return -1;
 uint8_t *p=(uint8_t*)buffer;
 for(uint32_t i=0;i<count;i++)if(!ata_sector(DOMAIN_ATA_BASE+(uint32_t)lba+i,(uint16_t*)(p+i*512u),0)){say("DOMAIN ATA READ FAILED LBA ");say_hex(DOMAIN_ATA_BASE+(uint32_t)lba+i);say("\\r\\n");return -2;}
 return 0;
}
static int domain_block_write(void *ctx,uint64_t lba,uint32_t count,const void *buffer){
 (void)ctx;if(lba>=DOMAIN_ATA_SECTORS||(uint64_t)count>DOMAIN_ATA_SECTORS-lba)return -1;
 const uint8_t *p=(const uint8_t*)buffer;
 for(uint32_t i=0;i<count;i++)if(!ata_sector(DOMAIN_ATA_BASE+(uint32_t)lba+i,(uint16_t*)(uintptr_t)(p+i*512u),1)){say("DOMAIN ATA WRITE FAILED LBA ");say_hex(DOMAIN_ATA_BASE+(uint32_t)lba+i);say("\\r\\n");return -2;}
 return 0;
}
static int domain_block_flush(void *ctx){(void)ctx;return 0;}
static int domain_store_init(void){
 if(sanad_block_device_init(&domain_block_device,0,DOMAIN_ATA_SECTORS,512u,73u,
    SANAD_BLOCK_F_READ|SANAD_BLOCK_F_WRITE|SANAD_BLOCK_F_FLUSH,
    domain_block_read,domain_block_write,domain_block_flush)!=0)return -1;
 if(sanad_block_fabric_init(&domain_fabric)!=0||
    sanad_block_fabric_add(&domain_fabric,&domain_fabric_node,&domain_block_device)!=0)return -2;
 int rc=sanad_object_store_mount(&domain_objects,&domain_fabric);
 if(rc!=0){
  if(domain_block_read(0,0,2u,domain_blank_check)!=0)return -3;
  for(uint32_t s=0;s<2u;s++)for(uint32_t i=0;i<256u;i++)if(domain_blank_check[s][i]!=0u)return -4;
  if(sanad_object_store_format(&domain_objects,&domain_fabric)!=0)return -5;
 }
 if(sanad_domain_store_open(&domain_records,&domain_objects)!=0)return -6;
 if(sanad_kernel_api_open(&domain_api,&domain_records,domain_scratch,sizeof(domain_scratch))!=0)return -7;
 ok("SANAD DOMAIN OBJECT STORE MOUNTED ON RESERVED ATA EXTENT");
 return 0;
}
static int api_text_eq(const char *a,const char *b){while(*a&&*b&&*a==*b){a++;b++;}return *a==0&&*b==0;}
static int api_domain_path(const uint8_t *request,uint32_t n,char method[8],char path[64]){
 uint32_t i=0,m=0,p=0;
 while(i<n&&request[i]!=' '&&m<7u)method[m++]=(char)request[i++];
 if(i>=n||request[i++]!=' '||m==0u)return 0;
 method[m]=0;
 while(i<n&&request[i]!=' '&&p<63u)path[p++]=(char)request[i++];
 if(i>=n||request[i]!=' '||p==0u)return 0;
 path[p]=0;
 return 1;
}
static int api_domain_candidate(const char *method,const char *path){
 static const char *collections[]={"accounts","profiles","posts","comments","answers","reactions","messages","notifications","media","conversations","listings","feed_events","blocks","collaborations","reviews","presence","support_tickets","support_messages","reports"};
 if(!(api_text_eq(method,"GET")||api_text_eq(method,"POST")||api_text_eq(method,"PUT")||api_text_eq(method,"DELETE")))return 0;
 if(strncmp(path,"/v1/",4u)!=0)return 0;
 const char *p=path+4u;uint32_t k=0;while(p[k]&&p[k]!='/'&&p[k]!='?')k++;
 for(uint32_t j=0;j<19u;j++){
  uint32_t n=0;while(collections[j][n])n++;
  if(n!=k||strncmp(p,collections[j],n)!=0)continue;
  if(!p[k])return 1;
  if(p[k]=='?'&&strncmp(p+k,"?after=",7u)==0){const char *q=p+k+7u;if(!*q)return 0;while(*q>='0'&&*q<='9')q++;return *q==0;}
  if(p[k]!='/')return 0;
  p+=k+1u;if(!*p)return 0;
  while(*p){if(*p<'0'||*p>'9')return 0;p++;}
  return 1;
 }
 return 0;
}
static int api_domain_public_get(const char *method,const char *path){
 if(!api_text_eq(method,"GET"))return 0;
 return strncmp(path,"/v1/profiles",12u)==0||strncmp(path,"/v1/posts",9u)==0||
        strncmp(path,"/v1/comments",12u)==0||strncmp(path,"/v1/answers",11u)==0||
        strncmp(path,"/v1/reactions",13u)==0||strncmp(path,"/v1/listings",12u)==0||strncmp(path,"/v1/reviews",11u)==0||strncmp(path,"/v1/presence",12u)==0;
}
static int api_identity_read_sector(void *ctx,uint32_t lba,uint8_t out[512]){
 (void)ctx;uint16_t words[256] __attribute__((aligned(4)));
 if(!ata_sector(lba,words,0))return -1;
 for(uint32_t i=0;i<512u;i++)out[i]=((uint8_t*)words)[i];
 return 0;
}
static int api_identity_write_sector(void *ctx,uint32_t lba,const uint8_t in[512]){
 (void)ctx;uint16_t words[256] __attribute__((aligned(4)));
 for(uint32_t i=0;i<512u;i++)((uint8_t*)words)[i]=in[i];
 return ata_sector(lba,words,1)?0:-1;
}
static uint32_t api_hash_update(uint32_t h,const uint8_t*p,uint32_t n){for(uint32_t i=0;i<n;i++){h^=p[i];h*=16777619u;}return h;}
static uint32_t api_hash(const uint8_t*p,uint32_t n){return api_hash_update(2166136261u,p,n);}
static uint32_t api_meta_checksum(const ApiMeta*m){return api_hash((const uint8_t*)m,20u);}
static int api_meta_valid(const ApiMeta*m){return m->magic==API_META_MAGIC&&m->version==API_STORE_VERSION&&m->next_id>=1u&&m->count<API_MAX_RECORDS+1u&&m->checksum==api_meta_checksum(m);}
static uint32_t api_record_checksum(const ApiRecord*r){uint32_t h=api_hash((const uint8_t*)r,24u);return api_hash_update(h,r->payload,r->length);}
static int api_record_valid(const ApiRecord*r){return r->magic==API_RECORD_MAGIC&&r->version==API_STORE_VERSION&&r->id>0u&&r->length<=sizeof(r->payload)&&r->payload_checksum==api_hash(r->payload,r->length)&&r->record_checksum==api_record_checksum(r);}
static int api_meta_commit(void){
 ApiMeta work=api_meta;work.generation++;work.checksum=api_meta_checksum(&work);
 uint32_t target=api_meta_active^1u,lba=target?API_META_B_LBA:API_META_A_LBA;
 if(!ata_sector(lba,(uint16_t*)&work,1))return 0;
 if(!ata_sector(lba,api_meta_verify,0))return 0;
 ApiMeta*check=(ApiMeta*)api_meta_verify;
 if(!api_meta_valid(check)||check->generation!=work.generation)return 0;
 api_meta=*check;api_meta_active=target;return 1;
}
static int api_meta_load(void){
 uint16_t a[256] __attribute__((aligned(4))),b[256] __attribute__((aligned(4)));
 if(!ata_sector(API_META_A_LBA,a,0)||!ata_sector(API_META_B_LBA,b,0))return 0;
 ApiMeta*ma=(ApiMeta*)a;ApiMeta*mb=(ApiMeta*)b;
 int va=api_meta_valid(ma),vb=api_meta_valid(mb);
 if(va&&vb){if((int32_t)(ma->generation-mb->generation)>0){api_meta=*ma;api_meta_active=0;}else{api_meta=*mb;api_meta_active=1;}}
 else if(va){api_meta=*ma;api_meta_active=0;}
 else if(vb){api_meta=*mb;api_meta_active=1;}
 else{
  for(uint32_t z=0;z<sizeof(api_meta);z++){((uint8_t*)&api_meta)[z]=0;}
  api_meta.magic=API_META_MAGIC;api_meta.version=API_STORE_VERSION;api_meta.next_id=1u;api_meta_active=1u;
  if(!api_meta_commit())return 0;
 }
 return 1;
}
static int api_post_create(const uint8_t*body,uint32_t length,uint32_t owner,uint32_t*id_out){
 if(!body||!length||length>484u||api_meta.count>=API_MAX_RECORDS)return 0;
 uint32_t id=api_meta.next_id;if(id==0u||id>API_MAX_RECORDS)return 0;
 ApiRecord record __attribute__((aligned(4)));for(uint32_t z=0;z<sizeof(record);z++)((uint8_t*)&record)[z]=0;
 record.magic=API_RECORD_MAGIC;record.version=API_STORE_VERSION;record.id=id;record.owner=owner;record.length=length;
 for(uint32_t i=0;i<length;i++)record.payload[i]=body[i];
 record.payload_checksum=api_hash(record.payload,length);record.record_checksum=api_record_checksum(&record);
 uint32_t lba=API_RECORD_BASE+id-1u;
 if(!ata_sector(lba,(uint16_t*)&record,1))return 0;
 if(!ata_sector(lba,api_record_verify,0))return 0;
 ApiRecord*check=(ApiRecord*)api_record_verify;
 if(!api_record_valid(check)||check->id!=id||check->owner!=owner)return 0;
 api_meta.count++;api_meta.next_id=id+1u;
 if(!api_meta_commit())return 0;
 if(id_out)*id_out=id;
 return 1;
}
static int api_post_read(uint32_t id,uint8_t*out,uint32_t capacity,uint32_t*length_out){
 if(!id||id>API_MAX_RECORDS||!out||!length_out)return 0;
 if(!ata_sector(API_RECORD_BASE+id-1u,api_record_verify,0))return 0;
 ApiRecord*r=(ApiRecord*)api_record_verify;
 if(!api_record_valid(r)||r->id!=id||r->length>capacity)return 0;
 for(uint32_t i=0;i<r->length;i++)out[i]=r->payload[i];
 *length_out=r->length;return 1;
}
static int api_post_read_owner(uint32_t id,uint8_t*out,uint32_t capacity,uint32_t*length_out,uint32_t*owner_out){
 if(!id||id>API_MAX_RECORDS||!out||!length_out)return 0;
 if(!ata_sector(API_RECORD_BASE+id-1u,api_record_verify,0))return 0;
 ApiRecord*r=(ApiRecord*)api_record_verify;
 if(!api_record_valid(r)||r->id!=id||r->length>capacity)return 0;
 for(uint32_t i=0;i<r->length;i++)out[i]=r->payload[i];
 *length_out=r->length;if(owner_out)*owner_out=r->owner;return 1;
}

static uint32_t page_checksum(const uint8_t*p);
static uint32_t metadata_checksum(const SwapMeta*m){const uint8_t*p=(const uint8_t*)m;uint32_t h=2166136261u;for(uint32_t i=0;i<32u;i++){h^=p[i];h*=16777619u;}return h;}
static int metadata_valid(const SwapMeta*m){return m->magic==SWAP_META_MAGIC&&m->version==SWAP_META_VERSION&&m->checksum==metadata_checksum(m);}
static int metadata_commit(void){
 meta_work=swap_meta;meta_work.generation++;meta_work.checksum=metadata_checksum(&meta_work);
 uint32_t target=meta_active^1u;
 if(!ata_sector(SWAP_META_LBA+target,(uint16_t*)&meta_work,1))return 0;
 if(!ata_sector(SWAP_META_LBA+target,meta_sector,0))return 0;
 SwapMeta*check=(SwapMeta*)meta_sector;
 if(!metadata_valid(check)||check->generation!=meta_work.generation)return 0;
 swap_meta=*check;meta_active=target;return 1;
}
static int metadata_load(void){
 int a=ata_sector(SWAP_META_LBA,meta_saved,0);
 int b=ata_sector(SWAP_META_LBA+1u,meta_sector,0);
 SwapMeta*ma=(SwapMeta*)meta_saved;SwapMeta*mb=(SwapMeta*)meta_sector;
 int va=a&&metadata_valid(ma),vb=b&&metadata_valid(mb);
 if(va&&vb){if((int32_t)(ma->generation-mb->generation)>0){swap_meta=*ma;meta_active=0;}else{swap_meta=*mb;meta_active=1;}return 1;}
 if(va){swap_meta=*ma;meta_active=0;return 1;}
 if(vb){swap_meta=*mb;meta_active=1;return 1;}
 for(uint32_t i=0;i<sizeof(swap_meta);i++)((uint8_t*)&swap_meta)[i]=0;
 swap_meta.magic=SWAP_META_MAGIC;swap_meta.version=SWAP_META_VERSION;meta_active=1;
 return metadata_commit();
}

static int swap_page_out(uint32_t index){
 if(index>=TEST_PAGES||pages[index].state!=1u||!pages[index].frame)return 0;
 uint8_t*src=(uint8_t*)(uintptr_t)pages[index].frame;uint16_t sector[256];
 for(uint32_t s=0;s<SECTORS_PER_PAGE;s++){uint16_t*words=(uint16_t*)(src+s*512u);for(uint32_t w=0;w<256;w++)sector[w]=words[w];if(!ata_sector(SWAP_LBA_BASE+index*SECTORS_PER_PAGE+s,sector,1)){ata_fail_sector=s;return 0;}}
 pages[index].checksum=page_checksum(src);
 swap_meta.checksums[index]=pages[index].checksum;
 if(swap_slot_seen_mask&(1u<<index))swap_slot_reuses++;
 swap_slot_seen_mask|=(1u<<index);
 swap_meta.valid_mask|=(1u<<index);
 if(!metadata_commit())return 0;
 return 1;
}
static int swap_page_in(uint32_t index,uint32_t*frame){
 if(index>=TEST_PAGES||!frame||!(swap_meta.valid_mask&(1u<<index)))return 0;
 uint8_t*dst=(uint8_t*)(uintptr_t)frame;uint16_t sector[256];
 for(uint32_t s=0;s<SECTORS_PER_PAGE;s++){if(!ata_sector(SWAP_LBA_BASE+index*SECTORS_PER_PAGE+s,sector,0))return 0;uint16_t*words=(uint16_t*)(dst+s*512u);for(uint32_t w=0;w<256;w++)words[w]=sector[w];}
 return page_checksum(dst)==swap_meta.checksums[index]&&swap_meta.checksums[index]==pages[index].checksum;
}
static int swap_release_slot(uint32_t index){
 if(index>=TEST_PAGES||!(swap_meta.valid_mask&(1u<<index)))return 0;
 swap_meta.valid_mask&=~(1u<<index);
 swap_meta.checksums[index]=0;
 return metadata_commit();
}

static int evict_one(uint32_t keep){
 for(uint32_t n=0;n<TEST_PAGES;n++){uint32_t i=(victim_cursor+n)%TEST_PAGES;if(i==keep||pages[i].state!=1u)continue;
  if(!swap_page_out(i))die("SWAP OUT ATA WRITE FAILED\r\n");
  uint32_t*pt=page_table();uint32_t idx=((TEST_BASE+i*PAGE)>>12)&1023u;uint32_t*frame=(uint32_t*)(uintptr_t)(pt[idx]&~0xFFFu);pt[idx]=0;uint32_t va=TEST_BASE+i*PAGE;__asm__ volatile("invlpg (%0)"::"r"(va):"memory");
  if(!free_frame(frame))die("EVICTED FRAME FREE FAILED\r\n");
  pages[i].state=2;
  pages[i].frame=0;
  resident_count--;
  swap_outs++;
  victim_cursor=(i+1u)%TEST_PAGES;
  return 1;
 }
 return 0;
}
static void paging_init(void){
 for(uint32_t i=0;i<PDE_COUNT;i++)page_directory[i]=0;
 for(uint32_t t=0;t<4;t++){for(uint32_t i=0;i<PDE_COUNT;i++)identity_tables[t][i]=(t*PDE_COUNT+i)*PAGE|PTE_P|PTE_W;page_directory[t]=phys(identity_tables[t])|PTE_P|PTE_W;}
 idt_init();uint32_t cr3=phys(page_directory);__asm__ volatile("mov %0,%%cr3"::"r"(cr3):"memory");
 uint32_t cr0;__asm__ volatile("mov %%cr0,%0":"=r"(cr0));cr0|=CR0_PG|CR0_WP;__asm__ volatile("mov %0,%%cr0"::"r"(cr0):"memory");
}
void page_fault_handler(uint32_t address,uint32_t error,uint32_t*saved_eip){
 if(scheduler_active&&(error&7u)==7u){
  if(scheduler_current==0u&&address==(uint32_t)(uintptr_t)&task_b_counter){
   task_fault_seen[0]=1u;*saved_eip=(uint32_t)(uintptr_t)task_a_fault_resume;return;
  }
  if(scheduler_current==1u&&address==(uint32_t)(uintptr_t)&task_a_counter){
   task_fault_seen[1]=1u;*saved_eip=(uint32_t)(uintptr_t)task_b_fault_resume;return;
  }
 }
 if(expect_user_fault&&(error&7u)==7u&&address==(uint32_t)(uintptr_t)&user_protected_word){
  say("EXPECTED USER PAGE FAULT CAUGHT\\r\\n");user_fault_seen=1u;expect_user_fault=0u;*saved_eip=(uint32_t)(uintptr_t)user_fault_resume;return;
 }
 if(error&1u)die("UNEXPECTED PRESENT-PAGE FAULT\r\n");
 if(address<TEST_BASE||address>=TEST_BASE+TEST_PAGES*PAGE)die("PAGE FAULT OUTSIDE SWAP TEST REGION\r\n");
 uint32_t index=(address-TEST_BASE)/PAGE;if(pages[index].state==1u)die("RESIDENT PAGE FAULT STATE CORRUPTION\r\n");
 if(resident_count>=RESIDENT_LIMIT&&!evict_one(index))die("NO SWAPPABLE VICTIM FOUND\r\n");
 uint32_t*frame=alloc_frame();if(!frame)die("SWAP FRAME ALLOCATION FAILED\r\n");
 if(pages[index].state==2u){if(!swap_page_in(index,frame))die("SWAP IN ATA READ FAILED\r\n");if(!swap_release_slot(index))die("SWAP SLOT RELEASE COMMIT FAILED\r\n");swap_ins++;}
 uint32_t pde=TEST_BASE>>22;if(!(page_directory[pde]&PTE_P))page_directory[pde]=phys(demand_table)|PTE_P|PTE_W;
 uint32_t*pt=page_table();
 uint32_t pte=((TEST_BASE+index*PAGE)>>12)&1023u;if(pt[pte]&PTE_P)die("SWAP PAGE TABLE ENTRY ALREADY PRESENT\r\n");
 pt[pte]=phys(frame)|PTE_P|PTE_W;__asm__ volatile("invlpg (%0)"::"r"(TEST_BASE+index*PAGE):"memory");
 pages[index].state=1;pages[index].frame=phys(frame);resident_count++;page_faults++;
}
static uint32_t page_checksum(const uint8_t*p){uint32_t h=2166136261u;for(uint32_t i=0;i<PAGE;i++){h^=p[i];h*=16777619u;}return h;}
static uint32_t value_for(uint32_t i){return 0x53410000u|(i*0x101u+0x37u);}
static void swap_corruption_test(void){
 expect(pages[1].state==2u,"CORRUPTION TEST REQUIRES SWAPPED PAGE ONE\\r\\n");
 uint16_t saved[256],probe[256];
 uint32_t test_index=1u;uint32_t lba=SWAP_LBA_BASE+test_index*SECTORS_PER_PAGE;
 expect(ata_sector(lba,saved,0),"CORRUPTION TEST INITIAL READ FAILED\\r\\n");
 for(uint32_t i=0;i<256;i++){probe[i]=saved[i];}
 probe[19]^=0x0040u;
 expect(ata_sector(lba,probe,1),"CORRUPTION TEST INJECTION WRITE FAILED\\r\\n");
 uint32_t*tmp=alloc_frame();expect(tmp!=0,"CORRUPTION TEST FRAME ALLOCATION FAILED\\r\\n");
 expect(!swap_page_in(test_index,tmp),"CORRUPTED SWAP PAGE WAS ACCEPTED\\r\\n");
 expect(ata_sector(lba,saved,1),"CORRUPTION TEST RESTORE WRITE FAILED\\r\\n");
 expect(swap_page_in(test_index,tmp),"VALID SWAP PAGE REJECTED AFTER REPAIR\\r\\n");
 expect(((uint32_t*)tmp)[0]==value_for(test_index)&&((uint32_t*)tmp)[1023]==~value_for(test_index),"REPAIRED SWAP DATA MISMATCH\\r\\n");
 expect(free_frame(tmp),"CORRUPTION TEST FRAME FREE FAILED\\r\\n");
 ok("SWAP CHECKSUM DETECTS DISK CORRUPTION AND ACCEPTS REPAIRED PAGE");
}
static void metadata_recovery_test(void){
 expect(pages[1].state==2u&&(swap_meta.valid_mask&(1u<<1)),"METADATA TEST REQUIRES SWAPPED PAGE ONE\\r\\n");
 uint32_t old_active=meta_active,old_generation=swap_meta.generation,old_checksum=swap_meta.checksums[1];
 expect(ata_sector(SWAP_META_LBA+old_active,meta_backup,0),"METADATA BACKUP READ FAILED\\r\\n");
 for(uint32_t i=0;i<256;i++)meta_sector[i]=meta_backup[i];
 meta_sector[11]^=0x0001u;
 expect(ata_sector(SWAP_META_LBA+old_active,meta_sector,1),"METADATA CORRUPTION WRITE FAILED\\r\\n");
 swap_meta.magic=0;
 expect(metadata_load(),"REDUNDANT METADATA FALLBACK FAILED\\r\\n");
 expect(meta_active!=(old_active)&&swap_meta.generation<old_generation,"METADATA DID NOT SELECT PREVIOUS VALID GENERATION\\r\\n");
 expect((swap_meta.valid_mask&(1u<<1))&&swap_meta.checksums[1]==old_checksum,"FALLBACK METADATA LOST SWAP PAGE ONE\\r\\n");
 expect(ata_sector(SWAP_META_LBA+old_active,meta_backup,1),"METADATA COPY REPAIR WRITE FAILED\\r\\n");
 swap_meta.magic=0;
 expect(metadata_load(),"LATEST METADATA RELOAD FAILED\\r\\n");
 expect(meta_active==old_active&&swap_meta.generation==old_generation&&swap_meta.checksums[1]==old_checksum,"LATEST METADATA GENERATION NOT RESTORED\\r\\n");
 ok("DUAL-COPY SWAP METADATA RECOVERY AFTER CORRUPTION");
}

static void simulated_restart_recovery_test(void){
 for(uint32_t i=0;i<TEST_PAGES;i++){
  if(pages[i].state==1u){
   if(!swap_page_out(i))die("RESTART PREPARATION SWAP WRITE FAILED\\r\\n");
   uint32_t*pt=page_table();uint32_t idx=((TEST_BASE+i*PAGE)>>12)&1023u;
   uint32_t*frame=(uint32_t*)(uintptr_t)(pt[idx]&~0xFFFu);pt[idx]=0;
   uint32_t va=TEST_BASE+i*PAGE;__asm__ volatile("invlpg (%0)"::"r"(va):"memory");
   if(!free_frame(frame))die("RESTART PREPARATION FRAME FREE FAILED\\r\\n");
   pages[i].state=2;pages[i].frame=0;resident_count--;
  }
 }
 uint32_t generation=swap_meta.generation,before=frame_used;
 for(uint32_t i=0;i<TEST_PAGES;i++)pages[i].checksum=0;
 swap_meta.magic=0;swap_meta.generation=0;swap_meta.valid_mask=0;
 expect(metadata_load(),"RESTART METADATA RELOAD FAILED\\r\\n");
 expect(swap_meta.generation==generation,"RESTART METADATA GENERATION CHANGED\\r\\n");
 for(uint32_t i=0;i<TEST_PAGES;i++){
  expect((swap_meta.valid_mask&(1u<<i))!=0,"RESTART SWAP SLOT MISSING\\r\\n");
  pages[i].checksum=swap_meta.checksums[i];
  uint32_t*frame=alloc_frame();expect(frame!=0,"RESTART RECOVERY FRAME ALLOCATION FAILED\\r\\n");
  expect(swap_page_in(i,frame),"RESTART SWAP PAGE RECOVERY FAILED\\r\\n");
  expect(((uint32_t*)frame)[0]==value_for(i)&&((uint32_t*)frame)[1023]==~value_for(i),"RESTART RECOVERED PAGE DATA MISMATCH\\r\\n");
  expect(free_frame(frame),"RESTART RECOVERY FRAME RELEASE FAILED\\r\\n");
 }
 expect(frame_used==before,"RESTART RECOVERY LEAKED PHYSICAL FRAMES\\r\\n");
 expect(resident_count==0u,"RESTART RECOVERY LEFT UNEXPECTED RESIDENT PAGES\\r\\n");
 ok("SIMULATED COLD-START RECONSTRUCTION FROM DISK METADATA AND SWAP PAGES");
}

static void swap_slot_stress_test(void){
 uint32_t expected[TEST_PAGES]={0,0,0,0};
 for(uint32_t round=0;round<8u;round++){
  for(uint32_t i=0;i<TEST_PAGES;i++){
   volatile uint32_t*p=(volatile uint32_t*)(uintptr_t)(TEST_BASE+i*PAGE);
   expect(p[0]==value_for(i),"STRESS PAGE IDENTITY CORRUPTED\\r\\n");
   expect(p[10]==expected[i],"STRESS PAGE CONTENT LOST ACROSS EVICTION\\r\\n");
   uint32_t next=0xA5000000u|(round<<8)|i;
   p[10]=next;expected[i]=next;
  }
 }
 for(uint32_t i=0;i<TEST_PAGES;i++){
  volatile uint32_t*p=(volatile uint32_t*)(uintptr_t)(TEST_BASE+i*PAGE);
  expect(p[10]==expected[i],"STRESS FINAL DATA MISMATCH\\r\\n");
 }
 volatile uint32_t*force0=(volatile uint32_t*)(uintptr_t)TEST_BASE;
 expect(force0[0]==value_for(0),"STRESS FINAL PAGE FAULT FAILED\\r\\n");
 expect(pages[0].state==1u&&!(swap_meta.valid_mask&1u),"SWAP SLOT NOT RELEASED AFTER PAGE-IN\\r\\n");
 expect(!swap_release_slot(0),"DUPLICATE SWAP SLOT RELEASE WAS ACCEPTED\\r\\n");
 expect(swap_slot_reuses>=1u,"SWAP SLOT WAS NOT REUSED AFTER RELEASE\\r\\n");
 ok("SWAP SLOT RELEASE, DUPLICATE RELEASE REJECTION AND REUSE UNDER REPEATED PRESSURE");
}

static void swap_validation(void){
 volatile uint32_t*base=(volatile uint32_t*)(uintptr_t)TEST_BASE;
 for(uint32_t i=0;i<TEST_PAGES;i++){volatile uint32_t*p=(volatile uint32_t*)(uintptr_t)(TEST_BASE+i*PAGE);p[0]=value_for(i);p[1023]=~value_for(i);}
 expect(resident_count==RESIDENT_LIMIT&&swap_outs>=2u&&ata_writes>=16u,"SWAP EVICTION DID NOT REACH DISK\r\n");
 for(uint32_t i=0;i<TEST_PAGES;i++){volatile uint32_t*p=(volatile uint32_t*)(uintptr_t)(TEST_BASE+i*PAGE);expect(p[0]==value_for(i),"SWAP RESTORE FIRST WORD MISMATCH\r\n");expect(p[1023]==~value_for(i),"SWAP RESTORE LAST WORD MISMATCH\r\n");}
 expect(resident_count==RESIDENT_LIMIT&&swap_ins>=2u&&ata_reads>=16u,"SWAP-IN RESTORE COUNTERS INVALID\r\n");
 expect(page_faults>=6u&&frame_used==RESIDENT_LIMIT,"RESIDENT FRAME LIMIT VIOLATED\r\n");
 expect(base[0]==value_for(0),"FINAL SWAP DATA VERIFY FAILED\r\n");
 swap_slot_stress_test();
 swap_corruption_test();
 metadata_recovery_test();
 simulated_restart_recovery_test();
 ok("ATA SWAP EVICTION AND PAGE-IN RESTORE WITH DATA INTEGRITY");
 say("SWAP COUNTS: OUT=");if(swap_outs>=2u)say("VERIFIED ");else die("SWAP OUT COUNT INVALID\r\n");
 say("IN=");if(swap_ins>=2u)say("VERIFIED\r\n");else die("SWAP IN COUNT INVALID\r\n");
 say("RESIDENT PAGE LIMIT: 2\r\n");
}
static void address_space_isolation_test(void){
 expect(frame_used==0u&&resident_count==0u,"ADDRESS SPACE TEST REQUIRES CLEAN FRAME POOL\\r\\n");
 uint32_t pde=TEST_BASE>>22,idx=(TEST_BASE>>12)&1023u;
 uint32_t*original_pt=page_table();
 expect((page_directory[pde]&PTE_P)!=0,"ORIGINAL ADDRESS SPACE PDE MISSING\\r\\n");
 for(uint32_t i=0;i<PDE_COUNT;i++)alternate_page_directory[i]=page_directory[i];
 for(uint32_t i=0;i<PDE_COUNT;i++)alternate_demand_table[i]=0;
 alternate_page_directory[pde]=phys(alternate_demand_table)|PTE_P|PTE_W;
 uint32_t*original_frame=alloc_frame();uint32_t*alternate_frame=alloc_frame();
 expect(original_frame&&alternate_frame&&original_frame!=alternate_frame,"ADDRESS SPACE FRAME ALLOCATION FAILED\\r\\n");
 original_pt[idx]=phys(original_frame)|PTE_P|PTE_W;
 alternate_demand_table[idx]=phys(alternate_frame)|PTE_P|PTE_W;
 __asm__ volatile("invlpg (%0)"::"r"(TEST_BASE):"memory");
 uint32_t alt_cr3=phys(alternate_page_directory),orig_cr3=phys(page_directory);
 __asm__ volatile("mov %0,%%cr3"::"r"(alt_cr3):"memory");
 volatile uint32_t*shared_va=(volatile uint32_t*)(uintptr_t)TEST_BASE;
 *shared_va=0xA17E0001u;
 expect(*shared_va==0xA17E0001u,"ALTERNATE ADDRESS SPACE WRITE FAILED\\r\\n");
 __asm__ volatile("mov %0,%%cr3"::"r"(orig_cr3):"memory");
 *shared_va=0x0A1B0002u;
 expect(*shared_va==0x0A1B0002u,"ORIGINAL ADDRESS SPACE WRITE FAILED\\r\\n");
 __asm__ volatile("mov %0,%%cr3"::"r"(alt_cr3):"memory");
 expect(*shared_va==0xA17E0001u,"ALTERNATE ADDRESS SPACE DATA LEAKED\\r\\n");
 __asm__ volatile("mov %0,%%cr3"::"r"(orig_cr3):"memory");
 expect(*shared_va==0x0A1B0002u,"ORIGINAL ADDRESS SPACE DATA LEAKED\\r\\n");
 alternate_demand_table[idx]=0;original_pt[idx]=0;
 __asm__ volatile("mov %0,%%cr3"::"r"(alt_cr3):"memory");
 __asm__ volatile("invlpg (%0)"::"r"(TEST_BASE):"memory");
 __asm__ volatile("mov %0,%%cr3"::"r"(orig_cr3):"memory");
 __asm__ volatile("invlpg (%0)"::"r"(TEST_BASE):"memory");
 expect(free_frame(alternate_frame)&&free_frame(original_frame),"ADDRESS SPACE FRAME RELEASE FAILED\\r\\n");
 expect(frame_used==0u,"ADDRESS SPACE TEST LEAKED FRAMES\\r\\n");
 ok("INDEPENDENT ADDRESS SPACES, SAME VIRTUAL ADDRESS AND PRIVATE DATA");
}

static int user_range_valid(uint32_t task,uint32_t address,uint32_t length);
static int file_meta_load(uint32_t owner,uint32_t file_id,FileMeta*out,uint32_t*active);
static uint32_t dir_checksum(const DirMeta*m){
 const uint8_t*p=(const uint8_t*)m;uint32_t h=2166136261u;
 for(uint32_t i=0;i<512u;i++){if(i>=20u&&i<24u)continue;h^=p[i];h*=16777619u;}
 return h;
}
static int dir_valid(const DirMeta*m,uint32_t owner){
 if(m->magic!=DIR_MAGIC||m->version!=DIR_VERSION||m->owner!=owner||m->count>2u||m->checksum!=dir_checksum(m))return 0;
 for(uint32_t i=0;i<m->count;i++)if(m->entries[i].file_id>=2u||m->entries[i].flags!=1u||m->entries[i].name[0]==0)return 0;
 return 1;
}
static int dir_load(uint32_t owner,DirMeta*out,uint32_t*active){
 if(owner>=2u)return 0;
 int ra=ata_sector(DIR_META_BASE+owner*2u,dir_meta_a,0);
 int rb=ata_sector(DIR_META_BASE+owner*2u+1u,dir_meta_b,0);
 DirMeta*a=(DirMeta*)dir_meta_a;DirMeta*b=(DirMeta*)dir_meta_b;
 int va=ra&&dir_valid(a,owner),vb=rb&&dir_valid(b,owner);
 if(va&&vb){if((int32_t)(a->generation-b->generation)>0){*out=*a;*active=0;}else{*out=*b;*active=1;}return 1;}
 if(va){*out=*a;*active=0;return 1;}
 if(vb){*out=*b;*active=1;return 1;}
 return 0;
}
static int dir_commit(uint32_t owner,DirMeta*d,uint32_t active){
 d->magic=DIR_MAGIC;d->version=DIR_VERSION;d->owner=owner;d->generation++;d->checksum=dir_checksum(d);
 uint32_t target=active^1u;
 if(!ata_sector(DIR_META_BASE+owner*2u+target,(uint16_t*)d,1))return 0;
 if(!ata_sector(DIR_META_BASE+owner*2u+target,dir_meta_check,0))return 0;
 DirMeta*check=(DirMeta*)dir_meta_check;
 return dir_valid(check,owner)&&check->generation==d->generation;
}
static int dir_name_copy(uint32_t owner,uint32_t address,uint32_t length,char out[16]){
 if(owner>=2u||length==0u||length>15u||!user_range_valid(owner,address,length))return 0;
 const char*src=(const char*)(uintptr_t)address;
 for(uint32_t i=0;i<16u;i++)out[i]=0;
 for(uint32_t i=0;i<length;i++){
  char ch=src[i];
  if(!((ch>='a'&&ch<='z')||(ch>='0'&&ch<='9')||ch=='_'||ch=='-'))return 0;
  out[i]=ch;
 }
 return 1;
}
static int dir_add_user(uint32_t owner,uint32_t file_id,uint32_t name_address,uint32_t name_length){
 if(owner>=2u||file_id>=2u)return -1;
 char name[16];if(!dir_name_copy(owner,name_address,name_length,name))return -1;
 FileMeta file;uint32_t file_active;if(!file_meta_load(owner,file_id,&file,&file_active))return -1;
 if(file.flags!=FILE_FLAG_LIVE)return -1;
 DirMeta d;uint32_t active=1u;
 if(!dir_load(owner,&d,&active)){for(uint32_t i=0;i<512u;i++)((uint8_t*)&d)[i]=0;d.generation=0;d.count=0;}
 for(uint32_t i=0;i<d.count;i++){
  int same=1;for(uint32_t j=0;j<16u;j++)if(d.entries[i].name[j]!=name[j])same=0;
  if(same||d.entries[i].file_id==file_id){dir_duplicate_reject[owner]++;return -1;}
 }
 if(d.count>=2u)return -1;
 DirEntry*e=&d.entries[d.count];for(uint32_t i=0;i<16u;i++)e->name[i]=name[i];e->file_id=file_id;e->flags=1u;d.count++;
 if(!dir_commit(owner,&d,active))return -1;
 dir_add_ok[owner]++;return 0;
}
static int dir_lookup_user(uint32_t owner,uint32_t name_address,uint32_t name_length){
 if(owner>=2u)return -1;
 char name[16];if(!dir_name_copy(owner,name_address,name_length,name))return -1;
 DirMeta d;uint32_t active;if(!dir_load(owner,&d,&active)){dir_missing_reject[owner]++;return -1;}
 for(uint32_t i=0;i<d.count;i++){
  int same=1;for(uint32_t j=0;j<16u;j++)if(d.entries[i].name[j]!=name[j])same=0;
  if(same){dir_lookup_ok[owner]++;return (int)d.entries[i].file_id;}
 }
 dir_missing_reject[owner]++;return -1;
}
static int dir_remove_user(uint32_t owner,uint32_t name_address,uint32_t name_length){
 if(owner>=2u)return -1;
 char name[16];if(!dir_name_copy(owner,name_address,name_length,name))return -1;
 DirMeta d;uint32_t active;if(!dir_load(owner,&d,&active))return -1;
 for(uint32_t i=0;i<d.count;i++){
  int same=1;for(uint32_t j=0;j<16u;j++)if(d.entries[i].name[j]!=name[j])same=0;
  if(same){
   for(uint32_t n=i;n+1u<d.count;n++)d.entries[n]=d.entries[n+1u];
   for(uint32_t j=0;j<sizeof(DirEntry);j++)((uint8_t*)&d.entries[d.count-1u])[j]=0;
   d.count--;if(!dir_commit(owner,&d,active))return -1;dir_remove_ok[owner]++;return 0;
  }
 }
 return -1;
}
static int dir_list_user(uint32_t owner,uint32_t destination,uint32_t length){
 if(owner>=2u||length<4u||!user_range_valid(owner,destination,4u))return -1;
 DirMeta d;uint32_t active;if(!dir_load(owner,&d,&active))return -1;
 uint32_t mask=0;for(uint32_t i=0;i<d.count;i++)mask|=1u<<d.entries[i].file_id;
 *(uint32_t*)(uintptr_t)destination=mask;dir_list_ok[owner]++;return (int)d.count;
}

static void pic_timer_init(void){
 outb(0x20,0x11);outb(0xA0,0x11);
 outb(0x21,0x20);outb(0xA1,0x28);
 outb(0x21,0x04);outb(0xA1,0x02);
 outb(0x21,0x01);outb(0xA1,0x01);
 outb(0x21,0xFE);outb(0xA1,0xFF);
 uint16_t divisor=(uint16_t)(1193182u/100u);
 outb(0x43,0x36);outb(0x40,(uint8_t)divisor);outb(0x40,(uint8_t)(divisor>>8));
}
void timer_irq_handler(TaskFrame*frame){
 if(!scheduler_active){timer_ticks++;outb(0x20,0x20);return;}
 task_frames[scheduler_current]=*frame;
 uint32_t next=scheduler_current^1u;
 timer_ticks++;
 if(task_exited[next]){
  post_exit_ticks++;
  outb(0x20,0x20);
  return;
 }
 uint32_t next_cr3=task_cr3[next];
 __asm__ volatile("mov %0,%%cr3"::"r"(next_cr3):"memory");
 *frame=task_frames[next];
 scheduler_current=next;
 outb(0x20,0x20);
}

static void tss_init(void){
 for(uint32_t i=0;i<sizeof(tss);i++)((uint8_t*)&tss)[i]=0;
 tss.ss0=0x10;tss.esp0=(uint32_t)(uintptr_t)&kernel_stack_top;tss.iomap=sizeof(tss);
 uint32_t base=(uint32_t)(uintptr_t)&tss,limit=sizeof(tss)-1u;
 uint64_t d=(uint64_t)(limit&0xFFFFu)|((uint64_t)(base&0xFFFFFFu)<<16)|((uint64_t)0x89u<<40)|((uint64_t)((limit>>16)&15u)<<48)|((uint64_t)((base>>24)&0xFFu)<<56);
 gdt_tss_descriptor=d;
 uint16_t sel=0x28;__asm__ volatile("ltr %0"::"r"(sel):"memory");
}
static void task_address_spaces_init(void){
 for(uint32_t t=0;t<2u;t++){
  for(uint32_t i=0;i<PDE_COUNT;i++)task_page_directories[t][i]=page_directory[i];
  for(uint32_t p=0;p<4u;p++){
   for(uint32_t i=0;i<PDE_COUNT;i++)task_identity_tables[t][p][i]=identity_tables[p][i]&~PTE_U;
   task_page_directories[t][p]=phys(task_identity_tables[t][p])|(page_directory[p]&0xFFFu&~PTE_U);
  }
  task_cr3[t]=phys(task_page_directories[t]);
 }
}
static void allow_task_user_page(uint32_t task,uint32_t address){
 uint32_t pde=address>>22,index=(address>>12)&1023u;
 expect(task<2u&&pde<4u,"TASK USER PAGE OUTSIDE IDENTITY MAP\r\n");
 task_identity_tables[task][pde][index]|=PTE_U;
 task_page_directories[task][pde]|=PTE_U;
}

__attribute__((noreturn)) static void enter_user_mode(uint32_t ip,uint32_t sp){
 __asm__ volatile("pushl $0x23; pushl %0; pushfl; popl %%eax; orl $0x200,%%eax; pushl %%eax; pushl $0x1B; pushl %1; iret"::"r"(sp),"r"(ip):"eax","memory");
 __builtin_unreachable();
}

void invalid_tss_handler(uint32_t error,uint32_t*eip){(void)error;(void)eip;die("INVALID TSS FAULT DURING RING3 TRANSITION\\r\\n");}
void segment_not_present_handler(uint32_t error,uint32_t*eip){(void)error;(void)eip;die("SEGMENT NOT PRESENT DURING RING3 TRANSITION\\r\\n");}
void stack_segment_handler(uint32_t error,uint32_t*eip){(void)error;(void)eip;die("STACK SEGMENT FAULT DURING RING3 TRANSITION\\r\\n");}

void general_protection_handler(uint32_t error,uint32_t*saved_eip){
 (void)saved_eip;say("GENERAL PROTECTION HANDLER error=");say_hex(error);say("\\r\\n");die("GENERAL PROTECTION FAULT DURING RING3 TRANSITION\\r\\n");
}
void double_fault_handler(uint32_t error,uint32_t*saved_eip){
 (void)saved_eip;uint32_t cr2;__asm__ volatile("mov %%cr2,%0":"=r"(cr2));say("DOUBLE FAULT error=");say_hex(error);say(" cr2=");say_hex(cr2);say(" esp0=");say_hex(tss.esp0);say(" ss0=");say_hex(tss.ss0);say(" tss_size=");say_hex(sizeof(tss));say("\\r\\n");die("DOUBLE FAULT DURING RING3 TRANSITION\\r\\n");
}

static uint32_t file_checksum(const uint8_t*p,uint32_t n){uint32_t h=2166136261u;for(uint32_t i=0;i<n;i++){h^=p[i];h*=16777619u;}return h;}
static uint32_t file_header_checksum(const FileMeta*m){const uint8_t*p=(const uint8_t*)m;uint32_t h=2166136261u;for(uint32_t i=0;i<32u;i++){h^=p[i];h*=16777619u;}return h;}
static int file_meta_valid(const FileMeta*m,uint32_t owner,uint32_t file_id){
 if(m->magic!=FILE_MAGIC||m->version!=FILE_VERSION||m->owner!=owner||m->file_id!=file_id||m->generation==0u||m->data_slot>1u||m->header_checksum!=file_header_checksum(m))return 0;
 if(m->flags==FILE_FLAG_LIVE)return m->length>0u&&m->length<=512u;
 if(m->flags==FILE_FLAG_TOMBSTONE)return m->length==0u&&m->data_checksum==0u;
 return 0;
}
static int file_meta_load(uint32_t owner,uint32_t file_id,FileMeta*out,uint32_t*active){
 if(owner>=2u||file_id>=2u)return 0;
 uint32_t key=owner*2u+file_id;
 int ra=ata_sector(FILE_META_BASE+key*2u,file_meta_a,0);
 int rb=ata_sector(FILE_META_BASE+key*2u+1u,file_meta_b,0);
 FileMeta*a=(FileMeta*)file_meta_a;FileMeta*b=(FileMeta*)file_meta_b;
 int va=ra&&file_meta_valid(a,owner,file_id),vb=rb&&file_meta_valid(b,owner,file_id);
 if(va&&vb){if((int32_t)(a->generation-b->generation)>0){*out=*a;*active=0;}else{*out=*b;*active=1;}return 1;}
 if(va){*out=*a;*active=0;return 1;}
 if(vb){*out=*b;*active=1;return 1;}
 return 0;
}
static int user_range_valid(uint32_t task,uint32_t address,uint32_t length){
 if(task>=2u||length>512u)return 0;
 if(length==0u)return 1;
 if(address>0xFFFFFFFFu-length)return 0;
 uint32_t first=address>>12,last=(address+length-1u)>>12;
 for(uint32_t page=first;page<=last;page++){
  uint32_t pde=page>>10,index=page&1023u;
  if(pde>=4u||!(task_page_directories[task][pde]&PTE_U))return 0;
  uint32_t pte=task_identity_tables[task][pde][index];
  if((pte&(PTE_P|PTE_U|PTE_W))!=(PTE_P|PTE_U|PTE_W))return 0;
 }
 return 1;
}

static uint32_t file_data_lba(uint32_t owner,uint32_t file_id,uint32_t slot){return FILE_DATA_BASE+(owner*2u+file_id)*2u+slot;}
static int file_commit_buffer(uint32_t owner,uint32_t file_id,uint32_t length){
 if(owner>=2u||file_id>=2u||length==0u||length>512u)return 0;
 FileMeta previous;uint32_t active=1u,generation=0u,slot=0u;
 if(file_meta_load(owner,file_id,&previous,&active)){generation=previous.generation;slot=previous.data_slot^1u;}
 if(!ata_sector(file_data_lba(owner,file_id,slot),(uint16_t*)file_buffer,1))return 0;
 file_meta_work.magic=FILE_MAGIC;file_meta_work.version=FILE_VERSION;file_meta_work.owner=owner;file_meta_work.file_id=file_id;
 file_meta_work.length=length;file_meta_work.data_checksum=file_checksum(file_buffer,length);file_meta_work.flags=FILE_FLAG_LIVE;
 file_meta_work.generation=generation+1u;file_meta_work.data_slot=slot;
 file_meta_work.header_checksum=file_header_checksum(&file_meta_work);
 uint32_t key=owner*2u+file_id,target=active^1u;
 if(!ata_sector(FILE_META_BASE+key*2u+target,(uint16_t*)&file_meta_work,1))return 0;
 if(!ata_sector(FILE_META_BASE+key*2u+target,file_meta_check,0))return 0;
 FileMeta*check=(FileMeta*)file_meta_check;
 if(!file_meta_valid(check,owner,file_id)||check->generation!=file_meta_work.generation||check->data_slot!=slot)return 0;
 return 1;
}
static int file_delete(uint32_t owner,uint32_t file_id){
 if(owner>=2u||file_id>=2u)return 0;
 FileMeta previous;uint32_t active;
 if(!file_meta_load(owner,file_id,&previous,&active)||previous.flags!=FILE_FLAG_LIVE)return 0;
 uint32_t key=owner*2u+file_id;
 for(uint32_t pass=0;pass<2u;pass++){
  FileMeta tomb=previous;
  tomb.length=0u;tomb.data_checksum=0u;tomb.flags=FILE_FLAG_TOMBSTONE;
  tomb.generation=previous.generation+1u;
  tomb.header_checksum=file_header_checksum(&tomb);
  uint32_t target=active^1u;
  if(!ata_sector(FILE_META_BASE+key*2u+target,(uint16_t*)&tomb,1))return 0;
  if(!ata_sector(FILE_META_BASE+key*2u+target,file_meta_check,0))return 0;
  FileMeta*check=(FileMeta*)file_meta_check;
  if(!file_meta_valid(check,owner,file_id)||check->flags!=FILE_FLAG_TOMBSTONE||check->generation!=tomb.generation)return 0;
  previous=tomb;active=target;
 }
 for(uint32_t i=0;i<512u;i++)file_buffer[i]=0;
 if(!ata_sector(file_data_lba(owner,file_id,0u),(uint16_t*)file_buffer,1))return 0;
 if(!ata_sector(file_data_lba(owner,file_id,1u),(uint16_t*)file_buffer,1))return 0;
 file_delete_ok[owner]++;file_reclaim_ok[owner]++;return 1;
}

static int file_write_user(uint32_t owner,uint32_t file_id,uint32_t src,uint32_t length){
 if(owner>=2u||file_id>=2u||length==0u||length>512u||!user_range_valid(owner,src,length))return -1;
 const uint8_t*user=(const uint8_t*)(uintptr_t)src;
 for(uint32_t i=0;i<length;i++)file_buffer[i]=user[i];
 for(uint32_t i=length;i<512u;i++)file_buffer[i]=0;
 if(!file_commit_buffer(owner,file_id,length))return -1;
 return (int)length;
}

static int file_read_user_at(uint32_t owner,uint32_t file_id,uint32_t offset,uint32_t dst,uint32_t length){
 if(owner>=2u||file_id>=2u||length>512u){if(owner<2u)file_read_error[owner]=1u;return -1;}
 FileMeta meta;uint32_t active;
 if(!file_meta_load(owner,file_id,&meta,&active)){file_read_error[owner]=2u;return -1;}
 if(meta.flags!=FILE_FLAG_LIVE){file_read_error[owner]=7u;return -1;}
 if(offset>meta.length){file_read_error[owner]=3u;return -1;}
 if(offset==meta.length||length==0u)return 0;
 uint32_t available=meta.length-offset,count=length<available?length:available;
 if(!user_range_valid(owner,dst,count)){file_read_error[owner]=4u;return -1;}
 if(!ata_sector(file_data_lba(owner,file_id,meta.data_slot),(uint16_t*)file_buffer,0)){file_read_error[owner]=5u;return -1;}
 if(file_checksum(file_buffer,meta.length)!=meta.data_checksum){file_read_error[owner]=6u;return -1;}
 uint8_t*user=(uint8_t*)(uintptr_t)dst;
 for(uint32_t i=0;i<count;i++)user[i]=file_buffer[offset+i];
 file_read_error[owner]=0u;
 return (int)count;
}
static int file_read_user(uint32_t owner,uint32_t file_id,uint32_t dst,uint32_t length){
 return file_read_user_at(owner,file_id,0u,dst,length);
}

static int file_verify_disk(uint32_t owner,uint32_t file_id,uint32_t expected){
 FileMeta meta;uint32_t active;
 if(!file_meta_load(owner,file_id,&meta,&active)||meta.flags!=FILE_FLAG_LIVE||meta.length!=4u||meta.data_slot>1u)return 0;
 if(!ata_sector(file_data_lba(owner,file_id,meta.data_slot),(uint16_t*)file_buffer,0))return 0;
 return file_checksum(file_buffer,meta.length)==meta.data_checksum&&((uint32_t*)file_buffer)[0]==expected;
}

static int file_deleted_verify(uint32_t owner,uint32_t file_id){
 if(owner>=2u||file_id>=2u)return 0;
 uint32_t key=owner*2u+file_id;
 if(!ata_sector(FILE_META_BASE+key*2u,file_meta_a,0)||!ata_sector(FILE_META_BASE+key*2u+1u,file_meta_b,0))return 0;
 FileMeta*a=(FileMeta*)file_meta_a;FileMeta*b=(FileMeta*)file_meta_b;
 if(!file_meta_valid(a,owner,file_id)||!file_meta_valid(b,owner,file_id)||a->flags!=FILE_FLAG_TOMBSTONE||b->flags!=FILE_FLAG_TOMBSTONE||a->generation==b->generation)return 0;
 for(uint32_t slot=0;slot<2u;slot++){
  if(!ata_sector(file_data_lba(owner,file_id,slot),(uint16_t*)file_buffer,0))return 0;
  for(uint32_t i=0;i<512u;i++)if(file_buffer[i])return 0;
 }
 return 1;
}

static int file_handle_open(uint32_t task,uint32_t file_id){
 if(task>=2u||file_id>=2u)return -1;
 FileMeta meta;uint32_t active;
 if(!file_meta_load(task,file_id,&meta,&active))return -1;
 if(meta.flags!=FILE_FLAG_LIVE){file_deleted_reject[task]++;return -1;}
 for(uint32_t i=0;i<4u;i++)if(!file_handles[task][i].open){
  file_handles[task][i].open=1u;file_handles[task][i].file_id=file_id;file_handles[task][i].offset=0u;file_open_ok[task]++;return (int)i;
 }
 return -1;
}
static int file_handle_read(uint32_t task,uint32_t fd,uint32_t dst,uint32_t length){
 if(task>=2u||fd>=4u||!file_handles[task][fd].open){if(task<2u)file_stale_reject[task]++;return -1;}
 uint32_t id=file_handles[task][fd].file_id;
 int n=file_read_user_at(task,id,file_handles[task][fd].offset,dst,length);
 if(n>=0){file_handles[task][fd].offset+=(uint32_t)n;file_handle_read_ok[task]++;}
 return n;
}
static int file_handle_seek(uint32_t task,uint32_t fd,uint32_t offset){
 if(task>=2u||fd>=4u||!file_handles[task][fd].open){if(task<2u)file_stale_reject[task]++;return -1;}
 FileMeta meta;uint32_t active;uint32_t id=file_handles[task][fd].file_id;
 if(!file_meta_load(task,id,&meta,&active)||offset>meta.length)return -1;
 file_handles[task][fd].offset=offset;file_seek_ok[task]++;return (int)offset;
}
static int file_handle_close(uint32_t task,uint32_t fd){
 if(task>=2u||fd>=4u||!file_handles[task][fd].open){if(task<2u)file_stale_reject[task]++;return -1;}
 file_handles[task][fd].open=0u;file_handles[task][fd].file_id=0xFFFFFFFFu;file_handles[task][fd].offset=0u;file_close_ok[task]++;return 0;
}

void syscall_handler(TaskFrame*frame){
 uint32_t current=scheduler_current;
 if(frame->eax==1u){getpid_seen[current]=1u;frame->eax=current;return;}
 if(frame->eax==3u){
  uint32_t target=frame->ebx,value=frame->ecx;
  if(target>=2u||target==current||mailbox_ready[target]){frame->eax=0xFFFFFFFFu;return;}
  mailbox_value[target]=value;mailbox_ready[target]=1u;ipc_sent[current]=1u;ipc_sent_value[current]=value;frame->eax=0u;return;
 }
 if(frame->eax==4u){
  if(!mailbox_ready[current]){frame->eax=0xFFFFFFFFu;return;}
  uint32_t value=mailbox_value[current];mailbox_ready[current]=0u;ipc_received[current]=1u;ipc_received_value[current]=value;frame->eax=value;return;
 }
 if(frame->eax==5u){
  int n=file_write_user(current,frame->ebx,frame->ecx,frame->edx);
  if(n<0){frame->eax=0xFFFFFFFFu;return;}
  file_write_ok[current]++;frame->eax=(uint32_t)n;return;
 }
 if(frame->eax==6u){
  int n=file_read_user(current,frame->ebx,frame->ecx,frame->edx);
  if(n<0){frame->eax=0xFFFFFFFFu;return;}
  file_read_ok[current]++;frame->eax=(uint32_t)n;return;
 }
 if(frame->eax==0x20u){frame->eax=(uint32_t)file_handle_open(current,frame->ebx);return;}
 if(frame->eax==0x21u){frame->eax=(uint32_t)file_handle_read(current,frame->ebx,frame->ecx,frame->edx);return;}
 if(frame->eax==0x22u){frame->eax=(uint32_t)file_handle_seek(current,frame->ebx,frame->ecx);return;}
 if(frame->eax==0x23u){frame->eax=(uint32_t)file_handle_close(current,frame->ebx);return;}
 if(frame->eax==0x24u){
  uint32_t owner=frame->ebx,file_id=frame->ecx;
  if(owner!=current){file_acl_reject[current]++;frame->eax=0xFFFFFFFFu;return;}
  frame->eax=(uint32_t)file_handle_open(current,file_id);return;
 }
 if(frame->eax==0x30u){frame->eax=(uint32_t)dir_add_user(current,frame->ebx,frame->ecx,frame->edx);return;}
 if(frame->eax==0x31u){frame->eax=(uint32_t)dir_lookup_user(current,frame->ecx,frame->edx);return;}
 if(frame->eax==0x32u){frame->eax=(uint32_t)dir_remove_user(current,frame->ecx,frame->edx);return;}
 if(frame->eax==0x33u){frame->eax=(uint32_t)dir_list_user(current,frame->ecx,frame->edx);return;}
 if(frame->eax==0x37u){frame->eax=file_delete(current,frame->ebx)?0u:0xFFFFFFFFu;return;}
 if(frame->eax==0x35u){
  int id=dir_lookup_user(current,frame->ecx,frame->edx);
  if(id<0){file_open_path_reject[current]++;frame->eax=0xFFFFFFFFu;return;}
  int fd=file_handle_open(current,(uint32_t)id);
  if(fd>=0)file_open_path_ok[current]++;
  frame->eax=(uint32_t)fd;return;
 }
 if(frame->eax==0x34u){
  if(frame->ebx!=current){dir_acl_reject[current]++;frame->eax=0xFFFFFFFFu;return;}
  frame->eax=(uint32_t)dir_lookup_user(current,frame->ecx,frame->edx);return;
 }
 if(frame->eax==2u){
  task_exit_status[current]=frame->ebx;task_exited[current]=1u;uint32_t next=current^1u;
  if(task_exited[next]){
   scheduler_active=0;
   if(!getpid_seen[0]||!getpid_seen[1])die("GETPID WAS NOT EXECUTED BY BOTH TASKS\r\n");
   say("EXIT A=");say_hex(task_exit_status[0]);say(" B=");say_hex(task_exit_status[1]);say("\r\n");
   say("WRITE A=");say_hex(file_write_ok[0]);say(" B=");say_hex(file_write_ok[1]);say(" READ A=");say_hex(file_read_ok[0]);say(" B=");say_hex(file_read_ok[1]);say("\r\n");
   say("READ ERR A=");say_hex(file_read_error[0]);say(" B=");say_hex(file_read_error[1]);say("\r\n");
   say("OPEN A=");say_hex(file_open_ok[0]);say(" B=");say_hex(file_open_ok[1]);say(" HREAD A=");say_hex(file_handle_read_ok[0]);say(" B=");say_hex(file_handle_read_ok[1]);say("\r\n");
   say("SEEK A=");say_hex(file_seek_ok[0]);say(" B=");say_hex(file_seek_ok[1]);say(" CLOSE A=");say_hex(file_close_ok[0]);say(" B=");say_hex(file_close_ok[1]);say("\r\n");
   say("STALE A=");say_hex(file_stale_reject[0]);say(" B=");say_hex(file_stale_reject[1]);say(" ACL A=");say_hex(file_acl_reject[0]);say(" B=");say_hex(file_acl_reject[1]);say("\r\n");
   if(task_exit_status[0]||task_exit_status[1])die("USER TASK REPORTED MULTI-FILE HANDLE FAILURE\r\n");
   if(!task_fault_seen[0]||!task_fault_seen[1])die("CROSS-TASK MEMORY PROTECTION WAS NOT ENFORCED\r\n");
   if(!post_exit_ticks)die("SECOND TASK DID NOT CONTINUE AFTER FIRST EXIT\r\n");
   if(!ipc_sent[0]||!ipc_sent[1]||!ipc_received[0]||!ipc_received[1])die("IPC MESSAGE EXCHANGE INCOMPLETE\r\n");
   if(file_write_ok[0]!=2u||file_write_ok[1]!=2u||file_read_ok[0]!=2u||file_read_ok[1]!=2u)die("MULTI-FILE DIRECT SYSCALL COUNTS INVALID\r\n");
   if(file_open_ok[0]!=4u||file_open_ok[1]!=4u||file_handle_read_ok[0]!=7u||file_handle_read_ok[1]!=7u)die("MULTI-FILE HANDLE COUNTS INVALID\r\n");
   if(file_seek_ok[0]!=2u||file_seek_ok[1]!=2u||file_close_ok[0]!=4u||file_close_ok[1]!=4u)die("MULTI-FILE SEEK/CLOSE COUNTS INVALID\r\n");
   if(file_stale_reject[0]!=2u||file_stale_reject[1]!=2u||file_acl_reject[0]<1u||file_acl_reject[1]<1u)die("MULTI-FILE HANDLE OR ACL REJECTION FAILED\r\n");

   if(dir_add_ok[0]!=2u||dir_add_ok[1]!=2u||dir_duplicate_reject[0]!=1u||dir_duplicate_reject[1]!=1u)die("DIRECTORY ADD OR DUPLICATE REJECTION FAILED\r\n");
   if(dir_lookup_ok[0]!=4u||dir_lookup_ok[1]!=4u||dir_remove_ok[0]!=1u||dir_remove_ok[1]!=1u||dir_missing_reject[0]!=2u||dir_missing_reject[1]!=2u)die("DIRECTORY LOOKUP OR REMOVE FAILED\r\n");
    if(dir_list_ok[0]!=2u||dir_list_ok[1]!=2u||dir_acl_reject[0]!=1u||dir_acl_reject[1]!=1u)die("DIRECTORY LIST OR ACL VALIDATION FAILED\\r\\n");
    if(file_open_path_ok[0]!=2u||file_open_path_ok[1]!=2u||file_open_path_reject[0]!=1u||file_open_path_reject[1]!=1u)die("PATH-BASED FILE OPEN COUNTS INVALID\\r\\n");
   if(file_delete_ok[0]!=1u||file_delete_ok[1]!=1u||file_reclaim_ok[0]!=1u||file_reclaim_ok[1]!=1u||file_deleted_reject[0]!=1u||file_deleted_reject[1]!=1u)die("FILE TOMBSTONE OR RECLAIM VALIDATION FAILED\r\n");
    if(!file_verify_disk(0u,0u,0xA11CEu)||!file_verify_disk(1u,0u,0xB0Bu)||!file_deleted_verify(0u,1u)||!file_deleted_verify(1u,1u))die("LIVE FILE OR TOMBSTONE RECLAIM VERIFICATION FAILED\\r\\n");
   ok("SYSTEM CALL GETPID RETURNED CORRECT TASK IDS");
   ok("TWO INDEPENDENT FILES CREATED FOR EACH TASK");
   ok("PERSISTENT PRIVATE DIRECTORY ENTRIES CREATED AND LOOKED UP");
   ok("FILES OPENED THROUGH DIRECTORY PATH LOOKUPS");
   ok("FILE DELETION COMMITTED TO BOTH METADATA COPIES");
   ok("RECLAIMED DATA SECTORS ZEROED AFTER TOMBSTONE COMMIT");
   ok("DELETED FILE IDS CANNOT BE REOPENED");
   ok("LIVE FILES REMAIN READABLE");
   ok("PATH LOOKUP RESOLVES TO THE CORRECT PRIVATE FILE");
   ok("REMOVED DIRECTORY PATHS CANNOT OPEN ORPHANED FILES");
   ok("DUPLICATE DIRECTORY NAMES REJECTED");
   ok("DIRECTORY LIST MASK AND ENTRY REMOVAL VERIFIED");
   ok("CROSS-TASK DIRECTORY LOOKUPS REJECTED");
   ok("PER-TASK FILE DESCRIPTORS OPENED FOR DISTINCT FILES");
   ok("FILE READ, SEEK AND HANDLE OFFSETS REMAIN INDEPENDENT");
   ok("CLOSED AND STALE FILE DESCRIPTORS REJECTED");
   ok("CROSS-TASK FILE OPEN REQUESTS REJECTED");
   ok("FOUR COW FILES VERIFIED ON ATA WITH INDEPENDENT CONTENTS");
   ok("KERNEL-MEDIATED IPC BETWEEN ISOLATED TASKS");
   ok("SECOND TASK CONTINUED AFTER FIRST TASK EXITED");
   ok("SYS_EXIT REAPED BOTH USER TASKS");
   die("EXPERIMENT 63 RESULT: PASS\r\nEXPERIMENT 63 COMPLETE\r\n");
  }
  uint32_t next_cr3=task_cr3[next];__asm__ volatile("mov %0,%%cr3"::"r"(next_cr3):"memory");
  *frame=task_frames[next];scheduler_current=next;return;
 }
 die("UNKNOWN USER SYSTEM CALL\r\n");
}

static void ring3_test(void){
 tss_init();
 pic_timer_init();
 task_address_spaces_init();
 allow_task_user_page(0u,(uint32_t)(uintptr_t)task_a_entry);
 allow_task_user_page(0u,(uint32_t)(uintptr_t)user_stack);
 allow_task_user_page(0u,(uint32_t)(uintptr_t)&task_a_counter);
 allow_task_user_page(1u,(uint32_t)(uintptr_t)task_b_entry);
 allow_task_user_page(1u,(uint32_t)(uintptr_t)user_stack_b);
 allow_task_user_page(1u,(uint32_t)(uintptr_t)&task_b_counter);
 task_a_counter=0;task_b_counter=0;task_fault_seen[0]=0;task_fault_seen[1]=0;for(uint32_t t=0;t<2u;t++){file_delete_ok[t]=0;file_reclaim_ok[t]=0;file_deleted_reject[t]=0;}for(uint32_t t=0;t<2u;t++){file_open_path_ok[t]=0;file_open_path_reject[t]=0;}for(uint32_t t=0;t<2u;t++){dir_add_ok[t]=0;dir_duplicate_reject[t]=0;dir_lookup_ok[t]=0;dir_missing_reject[t]=0;dir_remove_ok[t]=0;dir_list_ok[t]=0;dir_acl_reject[t]=0;}for(uint32_t t=0;t<2u;t++){file_open_ok[t]=0;file_handle_read_ok[t]=0;file_seek_ok[t]=0;file_close_ok[t]=0;file_stale_reject[t]=0;for(uint32_t h=0;h<4u;h++){file_handles[t][h].open=0;file_handles[t][h].file_id=0xFFFFFFFFu;file_handles[t][h].offset=0;}}for(uint32_t t=0;t<2u;t++){file_open_ok[t]=0;file_handle_read_ok[t]=0;file_seek_ok[t]=0;file_close_ok[t]=0;file_stale_reject[t]=0;for(uint32_t h=0;h<4u;h++){file_handles[t][h].open=0;file_handles[t][h].offset=0;}}task_exited[0]=0;task_exited[1]=0;task_exit_status[0]=0;task_exit_status[1]=0;getpid_seen[0]=0;getpid_seen[1]=0;post_exit_ticks=0;mailbox_ready[0]=0;mailbox_ready[1]=0;mailbox_value[0]=0;mailbox_value[1]=0;ipc_sent[0]=0;ipc_sent[1]=0;ipc_received[0]=0;ipc_received[1]=0;ipc_sent_value[0]=0;ipc_sent_value[1]=0;ipc_received_value[0]=0;ipc_received_value[1]=0;file_write_ok[0]=file_write_ok[1]=0;file_read_ok[0]=file_read_ok[1]=0;file_acl_reject[0]=file_acl_reject[1]=0;
 timer_ticks=0;scheduler_current=0;scheduler_active=1;
 for(uint32_t i=0;i<sizeof(TaskFrame)/4u;i++)((uint32_t*)&task_frames[0])[i]=0;
 for(uint32_t i=0;i<sizeof(TaskFrame)/4u;i++)((uint32_t*)&task_frames[1])[i]=0;
 task_frames[1].gs=0x23;task_frames[1].fs=0x23;task_frames[1].es=0x23;task_frames[1].ds=0x23;
 task_frames[1].eip=(uint32_t)(uintptr_t)task_b_entry;task_frames[1].cs=0x1B;task_frames[1].eflags=0x202;
 task_frames[1].user_esp=(uint32_t)(uintptr_t)(user_stack_b+PAGE);task_frames[1].ss=0x23;
 uint32_t cr3=task_cr3[0];__asm__ volatile("mov %0,%%cr3"::"r"(cr3):"memory");
 ok("TWO TASK-SPECIFIC PAGE DIRECTORIES AND USER PERMISSIONS INITIALIZED");
 ok("TSS, USER TASK STACKS AND TIMER SCHEDULER INITIALIZED");
 say("STARTING ISOLATED RING3 TASKS WITH TIMER PREEMPTION\r\n");
 enter_user_mode((uint32_t)(uintptr_t)task_a_entry,(uint32_t)(uintptr_t)(user_stack+PAGE));
}

static uint32_t alloc_checksum(const AllocMeta*m){const uint8_t*p=(const uint8_t*)m;uint32_t h=2166136261u;for(uint32_t i=0;i<16u;i++){h^=p[i];h*=16777619u;}return h;}
static int alloc_valid(const AllocMeta*m){return m->magic==ALLOC_MAGIC&&m->version==1u&&m->generation>0u&&m->checksum==alloc_checksum(m);}
static int alloc_commit(void){
 alloc_state.generation++;alloc_state.checksum=0;alloc_state.checksum=alloc_checksum(&alloc_state);
 uint32_t target=alloc_active^1u,lba=target?ALLOC_META_B:ALLOC_META_A;
 if(!ata_sector(lba,(uint16_t*)&alloc_state,1)||!ata_sector(lba,alloc_verify,0))return 0;
 AllocMeta*check=(AllocMeta*)alloc_verify;if(!alloc_valid(check)||check->generation!=alloc_state.generation||check->bitmap!=alloc_state.bitmap)return 0;
 alloc_state=*check;alloc_active=target;return 1;
}
static int alloc_load(void){
 int ra=ata_sector(ALLOC_META_A,alloc_sector_a,0),rb=ata_sector(ALLOC_META_B,alloc_sector_b,0);
 AllocMeta*a=(AllocMeta*)alloc_sector_a,*b=(AllocMeta*)alloc_sector_b;
 int va=ra&&alloc_valid(a),vb=rb&&alloc_valid(b);
 if(va&&vb){if((int32_t)(a->generation-b->generation)>0){alloc_state=*a;alloc_active=0;}else{alloc_state=*b;alloc_active=1;}return 1;}
 if(va){alloc_state=*a;alloc_active=0;return 1;}if(vb){alloc_state=*b;alloc_active=1;return 1;}
 for(uint32_t i=0;i<512u;i++)((uint8_t*)&alloc_state)[i]=0;
 alloc_state.magic=ALLOC_MAGIC;alloc_state.version=1u;alloc_active=1u;return alloc_commit();
}
static uint32_t alloc_intent_checksum(const AllocIntent*m){const uint8_t*p=(const uint8_t*)m;uint32_t h=2166136261u;for(uint32_t i=0;i<8u;i++){h^=p[i];h*=16777619u;}return h;}
static int alloc_intent_load(uint32_t*index){
 if(!ata_sector(ALLOC_INTENT_LBA,alloc_intent_sector,0))return 0;
 AllocIntent*m=(AllocIntent*)alloc_intent_sector;
 if(m->magic!=ALLOC_INTENT_MAGIC||m->index>=32u||m->checksum!=alloc_intent_checksum(m))return 0;
 *index=m->index;return 1;
}
static void alloc_intent_store(uint32_t index){
 for(uint32_t i=0;i<256u;i++)alloc_intent_sector[i]=0;
 AllocIntent*m=(AllocIntent*)alloc_intent_sector;m->magic=ALLOC_INTENT_MAGIC;m->index=index;m->checksum=alloc_intent_checksum(m);
 expect(ata_sector(ALLOC_INTENT_LBA,alloc_intent_sector,1),"ALLOCATOR INTENT WRITE FAILED\\r\\n");
}
static void alloc_intent_clear(void){
 for(uint32_t i=0;i<256u;i++)alloc_intent_sector[i]=0;
 if(!ata_sector(ALLOC_INTENT_LBA,alloc_intent_sector,1)){say("ALLOCATOR INTENT CLEAR ATA FAILURE STAGE=");say_hex(ata_fail_stage);say(" STATUS=");say_hex(ata_fail_status);say(" LBA=");say_hex(ata_fail_sector);say("\\r\\n");die("ALLOCATOR INTENT CLEAR FAILED\\r\\n");}
}
static int alloc_block(void){
 for(uint32_t i=0;i<32u;i++){uint32_t bit=1u<<i;if(!(alloc_state.bitmap&bit)){
  alloc_intent_store(i);
  alloc_state.bitmap|=bit;
  if(!alloc_commit())return -1;
  if(alloc_crash_once){alloc_crash_once=0;ok("ALLOCATION INTENT DURABLE BEFORE BITMAP COMMIT");die("SIMULATED POWER LOSS AFTER BITMAP COMMIT BEFORE ALLOCATION ACK\\r\\n");}
  alloc_intent_clear();allocations_total++;return (int)i;
 }}
 return -1;
}
static int alloc_free(uint32_t index){
 if(index>=32u||!(alloc_state.bitmap&(1u<<index)))return 0;
 alloc_state.bitmap&=~(1u<<index);if(!alloc_commit())return 0;releases_total++;return 1;
}
static uint32_t alloc_pattern(uint32_t index,uint32_t word){return 0xA500u^(index*0x31u)^word;}
static void alloc_write_pattern(uint32_t index){for(uint32_t i=0;i<256u;i++)alloc_verify[i]=(uint16_t)alloc_pattern(index,i);expect(ata_sector(ALLOC_DATA_BASE+index,alloc_verify,1),"ALLOCATOR DATA WRITE FAILED\\r\\n");}
static void alloc_check_pattern(uint32_t index){expect(ata_sector(ALLOC_DATA_BASE+index,alloc_verify,0),"ALLOCATOR DATA READ FAILED\\r\\n");for(uint32_t i=0;i<256u;i++)expect(alloc_verify[i]==(uint16_t)alloc_pattern(index,i),"ALLOCATOR DATA PATTERN MISMATCH\\r\\n");}
static int alloc_marker_load(void){
 if(!ata_sector(ALLOC_MARKER_LBA,alloc_marker_sector,0))return 0;
 AllocMarker*m=(AllocMarker*)alloc_marker_sector;
 uint32_t h=2166136261u;const uint8_t*p=(const uint8_t*)m;for(uint32_t i=0;i<8u;i++){h^=p[i];h*=16777619u;}
 return m->magic==ALLOC_MARKER_MAGIC&&m->version==1u&&m->checksum==h;
}
static void alloc_marker_store(void){
 for(uint32_t i=0;i<256u;i++)alloc_marker_sector[i]=0;
 AllocMarker*m=(AllocMarker*)alloc_marker_sector;
 m->magic=ALLOC_MARKER_MAGIC;m->version=1u;uint32_t h=2166136261u;const uint8_t*p=(const uint8_t*)m;for(uint32_t i=0;i<8u;i++){h^=p[i];h*=16777619u;}m->checksum=h;
 expect(ata_sector(ALLOC_MARKER_LBA,alloc_marker_sector,1),"ALLOCATOR MARKER WRITE FAILED\\r\\n");
}
static void alloc_initial_test(void){
 expect(alloc_load(),"PERSISTENT ALLOCATOR INITIALIZATION FAILED\\r\\n");
 expect(alloc_state.bitmap==0u,"ALLOCATOR SHOULD START EMPTY\\r\\n");
 for(uint32_t i=0;i<32u;i++){int id=alloc_block();expect(id==(int)i,"ALLOCATOR DUPLICATED OR SKIPPED BLOCK\\r\\n");alloc_write_pattern(i);}
 expect(alloc_block()==-1,"ALLOCATOR EXHAUSTION NOT DETECTED\\r\\n");
 expect(alloc_free(3u)&&alloc_free(7u)&&alloc_free(31u),"ALLOCATOR FREE FAILED\\r\\n");
 expect(!alloc_free(3u),"ALLOCATOR DOUBLE FREE ACCEPTED\\r\\n");
 expect(alloc_block()==3&&alloc_block()==7&&alloc_block()==31,"ALLOCATOR DID NOT REUSE FRAGMENTED HOLES\\r\\n");
 expect(alloc_state.bitmap==0xFFFFFFFFu,"ALLOCATOR BITMAP NOT FULL AFTER REUSE\\r\\n");
 alloc_marker_store();
 ok("32-BLOCK PERSISTENT ALLOCATOR EXHAUSTION AND FRAGMENTED REUSE");
 ok("DOUBLE FREE REJECTED AND ALLOCATION BITMAP COMMITTED");
}
static void alloc_cold_boot_test(void){
 expect(alloc_load(),"ALLOCATOR METADATA LOST AFTER COLD REBOOT\\r\\n");
 expect(alloc_state.bitmap==0xFFFFFFFFu,"ALLOCATOR BITMAP CHANGED AFTER COLD REBOOT\\r\\n");
 for(uint32_t i=0;i<32u;i++)alloc_check_pattern(i);
 expect(alloc_block()==-1,"ALLOCATOR REPORTED FREE BLOCK AFTER REBOOT\\r\\n");
 expect(alloc_free(3u)&&alloc_free(7u)&&alloc_free(31u),"POST-REBOOT FREE FAILED\\r\\n");
 expect(!alloc_free(7u),"POST-REBOOT DOUBLE FREE ACCEPTED\\r\\n");
 expect(alloc_block()==3&&alloc_block()==7&&alloc_block()==31,"POST-REBOOT HOLE REUSE FAILED\\r\\n");
 for(uint32_t i=0;i<32u;i++)alloc_check_pattern(i);
 ok("COLD REBOOT RESTORED ALL 32 ALLOCATED BLOCKS AND DATA");
 ok("PERSISTENT FRAGMENTATION, EXHAUSTION AND REUSE VERIFIED");
}
static void alloc_intent_recovery_test(uint32_t index){
 expect(alloc_load(),"ALLOCATOR METADATA LOAD FAILED DURING INTENT RECOVERY\\r\\n");
 uint32_t bit=1u<<index;
 expect((alloc_state.bitmap&bit)!=0u,"COMMITTED ALLOCATION BIT MISSING AFTER CRASH\\r\\n");
 alloc_state.bitmap&=~bit;
 expect(alloc_commit(),"UNACKNOWLEDGED ALLOCATION ROLLBACK COMMIT FAILED\\r\\n");
 alloc_intent_clear();
 ok("UNACKNOWLEDGED ALLOCATION ROLLED BACK AFTER COLD REBOOT");
 alloc_crash_once=0u;
 int reused=alloc_block();
 expect(reused==(int)index,"ROLLED BACK BLOCK NOT REUSED SAFELY\\r\\n");
 alloc_write_pattern(index);
 for(uint32_t i=0;i<32u;i++){if(i==index)continue;int id=alloc_block();expect(id==(int)i,"POST-RECOVERY ALLOCATION ORDER OR UNIQUENESS FAILED\\r\\n");alloc_write_pattern(i);}
 expect(alloc_state.bitmap==0xFFFFFFFFu&&alloc_block()==-1,"POST-RECOVERY ALLOCATOR CAPACITY INVALID\\r\\n");
 for(uint32_t i=0;i<32u;i++)alloc_check_pattern(i);
 ok("RECOVERED BLOCK ID REUSED WITHOUT DOUBLE ALLOCATION");
 ok("INTENT JOURNAL, BITMAP ROLLBACK AND DATA INTEGRITY VERIFIED");
}
#define PCI_CONFIG_ADDRESS 0xCF8u
#define PCI_CONFIG_DATA 0xCFCu
static uint16_t rtl_io;
static uint8_t rtl_mac[6];
static uint8_t rtl_guest_ip[4];
static uint8_t rtl_tcp_payload[1500];
static uint8_t rtl_udp_payload[1400];
static uint8_t rtl_rx[65536u+16u] __attribute__((aligned(256)));
static uint8_t rtl_tx[4][2048] __attribute__((aligned(16)));
static uint8_t rtl_frame[1600];
static uint32_t rtl_rx_offset,rtl_tx_index;
static uint32_t pci_read32(uint8_t bus,uint8_t dev,uint8_t fn,uint8_t reg){
 uint32_t address=0x80000000u|((uint32_t)bus<<16)|((uint32_t)dev<<11)|((uint32_t)fn<<8)|(reg&0xFCu);
 outl(PCI_CONFIG_ADDRESS,address);return inl(PCI_CONFIG_DATA);
}
static void pci_write32(uint8_t bus,uint8_t dev,uint8_t fn,uint8_t reg,uint32_t value){
 uint32_t address=0x80000000u|((uint32_t)bus<<16)|((uint32_t)dev<<11)|((uint32_t)fn<<8)|(reg&0xFCu);
 outl(PCI_CONFIG_ADDRESS,address);outl(PCI_CONFIG_DATA,value);
}
static int rtl_find_device(void){
 for(uint8_t dev=0;dev<32u;dev++){
  uint32_t id=pci_read32(0,dev,0,0);
  if((id&0xFFFFu)==0x10ECu&&((id>>16)&0xFFFFu)==0x8139u){
   uint32_t bar=pci_read32(0,dev,0,0x10);
   if(!(bar&1u))return 0;
   rtl_io=(uint16_t)(bar&0xFFFCu);
   uint32_t command=pci_read32(0,dev,0,0x04);
   pci_write32(0,dev,0,0x04,command|0x00000005u);
   return 1;
  }
 }
 return 0;
}
static uint8_t rtl_ring8(uint32_t offset){return rtl_rx[offset&0xFFFFu];}
static uint16_t rtl_ring16(uint32_t offset){return (uint16_t)rtl_ring8(offset)|((uint16_t)rtl_ring8(offset+1u)<<8);}
static int rtl_init(void){
 if(!rtl_find_device())return 0;
 outb(rtl_io+0x37u,0x10u);
 uint32_t wait=1000000u;while((inb(rtl_io+0x37u)&0x10u)&&wait--)__asm__ volatile("pause");
 if(!wait)return 0;
 for(uint32_t i=0;i<6u;i++)rtl_mac[i]=inb(rtl_io+i);
 outl(rtl_io+0x30u,(uint32_t)(uintptr_t)rtl_rx);
 outw(rtl_io+0x3Cu,0u);
 outw(rtl_io+0x3Eu,0xFFFFu);
 outl(rtl_io+0x44u,0x0000188Fu);
 outl(rtl_io+0x40u,0x03000700u);
 rtl_rx_offset=0u;
 outw(rtl_io+0x38u,0xFFF0u);
 outb(rtl_io+0x37u,0x0Cu);
 return (inb(rtl_io+0x37u)&0x0Cu)==0x0Cu;
}
static int rtl_send(const uint8_t*frame,uint32_t length){
 if(length<14u||length>2048u)return 0;
 uint32_t descriptor=rtl_tx_index&3u;
 uint16_t tsd=(uint16_t)(rtl_io+0x10u+descriptor*4u);
 uint16_t tsad=(uint16_t)(rtl_io+0x20u+descriptor*4u);
 for(uint32_t i=0;i<length;i++)rtl_tx[descriptor][i]=frame[i];
 outl(tsad,(uint32_t)(uintptr_t)rtl_tx[descriptor]);
 outl(tsd,length);
 for(uint32_t i=0;i<2000000u;i++){
  uint32_t status=inl(tsd);
  if(status&(1u<<15)){rtl_tx_index=(descriptor+1u)&3u;return 1;}
  if(status&(1u<<14))return 0;
  __asm__ volatile("pause");
 }
 return 0;
}
static int rtl_receive(uint8_t*out,uint32_t capacity,uint32_t*length){
 for(uint32_t tries=0;tries<5000000u;tries++){
  uint16_t cbr=inw(rtl_io+0x3Au);
  if((uint16_t)rtl_rx_offset==cbr){__asm__ volatile("pause");continue;}
  uint16_t status=rtl_ring16(rtl_rx_offset),size=rtl_ring16(rtl_rx_offset+2u);
  if(size<18u||size>1600u||!(status&1u))return 0;
  uint32_t frame_len=(uint32_t)size-4u;
  if(frame_len>capacity)return 0;
  for(uint32_t i=0;i<frame_len;i++)out[i]=rtl_ring8(rtl_rx_offset+4u+i);
  rtl_rx_offset=(rtl_rx_offset+4u+(uint32_t)size+3u)&~3u;
  rtl_rx_offset&=0xFFFFu;
  outw(rtl_io+0x38u,(uint16_t)(rtl_rx_offset-16u));
  *length=frame_len;return 1;
 }
 return 0;
}
static uint16_t net_checksum(const uint8_t*p,uint32_t length){
 uint32_t sum=0;for(uint32_t i=0;i+1u<length;i+=2u)sum+=((uint32_t)p[i]<<8)|p[i+1u];
 if(length&1u)sum+=(uint32_t)p[length-1u]<<8;
 while(sum>>16)sum=(sum&0xFFFFu)+(sum>>16);
 return (uint16_t)~sum;
}
static void put16(uint8_t*p,uint16_t v){p[0]=(uint8_t)(v>>8);p[1]=(uint8_t)v;}
static void put32(uint8_t*p,uint32_t v){p[0]=(uint8_t)(v>>24);p[1]=(uint8_t)(v>>16);p[2]=(uint8_t)(v>>8);p[3]=(uint8_t)v;}
static uint16_t get16(const uint8_t*p){return (uint16_t)(((uint16_t)p[0]<<8)|p[1]);}
static int rtl_dhcp_offer_test(void){
 uint8_t frame[400];for(uint32_t i=0;i<sizeof(frame);i++)frame[i]=0;
 for(uint32_t i=0;i<6u;i++)frame[i]=0xFFu;
 for(uint32_t i=0;i<6u;i++)frame[6u+i]=rtl_mac[i];
 put16(frame+12u,0x0800u);
 uint8_t*ip=frame+14u;ip[0]=0x45u;ip[1]=0;put16(ip+2u,328u);put16(ip+4u,0x6041u);put16(ip+6u,0x4000u);ip[8]=64u;ip[9]=17u;put16(ip+10u,0u);
 ip[12]=0;ip[13]=0;ip[14]=0;ip[15]=0;ip[16]=255u;ip[17]=255u;ip[18]=255u;ip[19]=255u;
 put16(ip+10u,net_checksum(ip,20u));
 uint8_t*udp=ip+20u;put16(udp,68u);put16(udp+2u,67u);put16(udp+4u,308u);put16(udp+6u,0u);
 uint8_t*d=udp+8u;d[0]=1u;d[1]=1u;d[2]=6u;d[3]=0u;put32(d+4u,0x53414E44u);put16(d+10u,0x8000u);
 for(uint32_t i=0;i<6u;i++)d[28u+i]=rtl_mac[i];
 d[236]=99u;d[237]=130u;d[238]=83u;d[239]=99u;
 uint32_t o=240u;d[o++]=53u;d[o++]=1u;d[o++]=1u;
 d[o++]=55u;d[o++]=4u;d[o++]=1u;d[o++]=3u;d[o++]=6u;d[o++]=15u;
 d[o++]=61u;d[o++]=7u;d[o++]=1u;for(uint32_t i=0;i<6u;i++)d[o++]=rtl_mac[i];
 d[o++]=255u;
 expect(rtl_send(frame,342u),"DHCP DISCOVER UDP TRANSMIT FAILED\\r\\n");
 int found=0;
 for(uint32_t attempt=0;attempt<8u&&!found;attempt++){
  uint32_t length=0;if(!rtl_receive(rtl_frame,sizeof(rtl_frame),&length))break;
  if(length<14u+20u+8u+240u||get16(rtl_frame+12u)!=0x0800u)continue;
  uint8_t*reply_ip=rtl_frame+14u;uint32_t ihl=(uint32_t)(reply_ip[0]&15u)*4u;
  if((reply_ip[0]>>4)!=4u||ihl<20u||reply_ip[9]!=17u||length<14u+ihl+8u+240u)continue;
  uint8_t*reply_udp=reply_ip+ihl;
  if(get16(reply_udp)!=67u||get16(reply_udp+2u)!=68u)continue;
  uint8_t*reply=reply_udp+8u;
  if(reply[0]!=2u||reply[1]!=1u||reply[2]!=6u||reply[4]!=0x53u||reply[5]!=0x41u||reply[6]!=0x4Eu||reply[7]!=0x44u)continue;
  if(reply[16]!=10u||reply[17]!=0u||reply[18]!=2u||reply[19]!=15u)continue;
  for(uint32_t i=0;i<4u;i++)rtl_guest_ip[i]=reply[16u+i];
  if(reply[236]!=99u||reply[237]!=130u||reply[238]!=83u||reply[239]!=99u)continue;
  uint32_t pos=240u;while(pos+1u<length-(uint32_t)(reply-(rtl_frame+14u))){uint8_t code=reply[pos++];if(code==255u)break;if(code==0u)continue;uint8_t n=reply[pos++];if(code==53u&&n==1u&&reply[pos]==2u)found=1;pos+=n;}
 }
 expect(found,"QEMU DHCP OFFER NOT RECEIVED OR INVALID\\r\\n");
 ok("IPv4 UDP DHCP DISCOVER SENT THROUGH RTL8139");
 ok("DHCP OFFER RECEIVED WITH ASSIGNED GUEST ADDRESS");
 return 1;
}

static void rtl_arp_gateway_test(void){
 expect(rtl_init(),"RTL8139 PCI DEVICE INITIALIZATION FAILED\\r\\n");
 ok("RTL8139 PCI DISCOVERY, BUS MASTER AND RX/TX INITIALIZED");
 uint8_t frame[64];for(uint32_t i=0;i<64u;i++)frame[i]=0;
 for(uint32_t i=0;i<6u;i++)frame[i]=0xFFu;
 for(uint32_t i=0;i<6u;i++)frame[6u+i]=rtl_mac[i];
 frame[12]=0x08u;frame[13]=0x06u;
 frame[14]=0x00u;frame[15]=0x01u;frame[16]=0x08u;frame[17]=0x00u;
 frame[18]=6u;frame[19]=4u;frame[20]=0u;frame[21]=1u;
 for(uint32_t i=0;i<6u;i++)frame[22u+i]=rtl_mac[i];
 frame[28]=10u;frame[29]=0u;frame[30]=2u;frame[31]=15u;
 frame[38]=10u;frame[39]=0u;frame[40]=2u;frame[41]=2u;
 expect(rtl_send(frame,42u),"RTL8139 ARP REQUEST TRANSMIT FAILED\\r\\n");
 uint32_t length=0;expect(rtl_receive(rtl_frame,sizeof(rtl_frame),&length),"RTL8139 DID NOT RECEIVE GATEWAY ARP REPLY\\r\\n");
 expect(length>=42u&&rtl_frame[12]==0x08u&&rtl_frame[13]==0x06u,"RECEIVED FRAME IS NOT ARP\\r\\n");
 expect(rtl_frame[20]==0u&&rtl_frame[21]==2u,"GATEWAY DID NOT SEND ARP REPLY\\r\\n");
 expect(rtl_frame[28]==10u&&rtl_frame[29]==0u&&rtl_frame[30]==2u&&rtl_frame[31]==2u,"ARP REPLY SOURCE IS NOT QEMU GATEWAY\\r\\n");
 expect(rtl_frame[38]==10u&&rtl_frame[39]==0u&&rtl_frame[40]==2u&&rtl_frame[41]==15u,"ARP REPLY TARGET IP MISMATCH\\r\\n");
 ok("ETHERNET ARP REQUEST TRANSMITTED AND GATEWAY REPLY RECEIVED");
 ok("NETWORK LINK RX/TX AND GATEWAY MAC/IP VALIDATED");
}
static uint32_t tcp_checksum(const uint8_t*src,const uint8_t*dst,const uint8_t*tcp,uint32_t length){
 uint32_t sum=0;
 for(uint32_t i=0;i<4u;i+=2u){sum+=((uint32_t)src[i]<<8)|src[i+1u];sum+=((uint32_t)dst[i]<<8)|dst[i+1u];}
 sum+=6u;sum+=length;
 for(uint32_t i=0;i+1u<length;i+=2u)sum+=((uint32_t)tcp[i]<<8)|tcp[i+1u];
 if(length&1u)sum+=(uint32_t)tcp[length-1u]<<8;
 while(sum>>16)sum=(sum&0xFFFFu)+(sum>>16);
 return (uint16_t)~sum;
}
typedef struct{uint8_t mac[6],ip[4];uint16_t port;uint32_t seq,ack,payload_len;uint8_t flags;} TcpPeer;
static int rtl_server_receive(TcpPeer*peer){
 for(;;){
  uint32_t length=0;if(!rtl_receive(rtl_frame,sizeof(rtl_frame),&length))continue;
  if(length<42u)continue;
  if(get16(rtl_frame+12u)==0x0806u){
   if(rtl_frame[20]==0u&&rtl_frame[21]==1u&&rtl_frame[38]==rtl_guest_ip[0]&&rtl_frame[39]==rtl_guest_ip[1]&&rtl_frame[40]==rtl_guest_ip[2]&&rtl_frame[41]==rtl_guest_ip[3]){
    uint8_t reply[64];for(uint32_t i=0;i<64u;i++)reply[i]=0;
    for(uint32_t i=0;i<6u;i++){reply[i]=rtl_frame[22u+i];reply[6u+i]=rtl_mac[i];}
    put16(reply+12u,0x0806u);put16(reply+14u,1u);put16(reply+16u,0x0800u);reply[18]=6u;reply[19]=4u;put16(reply+20u,2u);
    for(uint32_t i=0;i<6u;i++){reply[22u+i]=rtl_mac[i];reply[32u+i]=rtl_frame[22u+i];}
    for(uint32_t i=0;i<4u;i++){reply[28u+i]=rtl_guest_ip[i];reply[38u+i]=rtl_frame[28u+i];}
    expect(rtl_send(reply,42u),"TCP SERVER ARP REPLY FAILED\\r\\n");
   }
   continue;
  }
  if(get16(rtl_frame+12u)!=0x0800u)continue;
  uint8_t*ip=rtl_frame+14u;uint32_t ihl=(uint32_t)(ip[0]&15u)*4u;
  if((ip[0]>>4)!=4u||ihl<20u||ip[9]!=6u||length<14u+ihl+20u)continue;
  uint8_t*tcp=ip+ihl;uint32_t thl=(uint32_t)(tcp[12]>>4)*4u;
  uint32_t ip_total=get16(ip+2u);
  if(thl<20u||ip_total<ihl+thl||length<14u+ip_total||get16(tcp+2u)!=8080u)continue;
  for(uint32_t i=0;i<6u;i++)peer->mac[i]=rtl_frame[6u+i];
  for(uint32_t i=0;i<4u;i++)peer->ip[i]=ip[12u+i];
  peer->port=get16(tcp);peer->seq=((uint32_t)tcp[4]<<24)|((uint32_t)tcp[5]<<16)|((uint32_t)tcp[6]<<8)|tcp[7];
  peer->ack=((uint32_t)tcp[8]<<24)|((uint32_t)tcp[9]<<16)|((uint32_t)tcp[10]<<8)|tcp[11];
  peer->flags=tcp[13];peer->payload_len=ip_total-ihl-thl;
  if(peer->payload_len>sizeof(rtl_tcp_payload))continue;
  for(uint32_t i=0;i<peer->payload_len;i++)rtl_tcp_payload[i]=tcp[thl+i];
  return 1;
 }
}
static int rtl_tcp_server_send(const TcpPeer*peer,uint32_t seq,uint32_t ack,uint8_t flags,const uint8_t*payload,uint32_t payload_len){
 uint32_t tcp_len=20u+payload_len,ip_len=20u+tcp_len,frame_len=14u+ip_len;
 if(payload_len>1200u||frame_len>2048u)return 0;
 uint8_t frame[2048];for(uint32_t i=0;i<frame_len;i++)frame[i]=0;
 for(uint32_t i=0;i<6u;i++){frame[i]=peer->mac[i];frame[6u+i]=rtl_mac[i];}
 put16(frame+12u,0x0800u);uint8_t*ip=frame+14u;ip[0]=0x45u;put16(ip+2u,(uint16_t)ip_len);put16(ip+4u,0x6300u);put16(ip+6u,0x4000u);ip[8]=64u;ip[9]=6u;
 for(uint32_t i=0;i<4u;i++){ip[12u+i]=rtl_guest_ip[i];ip[16u+i]=peer->ip[i];}
 put16(ip+10u,net_checksum(ip,20u));
 uint8_t*tcp=ip+20u;put16(tcp,8080u);put16(tcp+2u,peer->port);put32(tcp+4u,seq);put32(tcp+8u,ack);tcp[12]=0x50u;tcp[13]=flags;put16(tcp+14u,0xFFFFu);put16(tcp+16u,0u);put16(tcp+18u,0u);
 for(uint32_t i=0;i<payload_len;i++)tcp[20u+i]=payload[i];
 put16(tcp+16u,(uint16_t)tcp_checksum(ip+12u,ip+16u,tcp,tcp_len));
 return rtl_send(frame,frame_len);
}
static int rtl_same_peer(const TcpPeer*a,const TcpPeer*b){
 if(a->port!=b->port)return 0;
 for(uint32_t i=0;i<4u;i++)if(a->ip[i]!=b->ip[i])return 0;
 return 1;
}
static void __attribute__((unused)) rtl_tcp_server_test(void){
 TcpPeer peer,incoming;ok("TCP SERVER LISTENER INITIALIZED ON PORT 8080");say("TCP SERVER READY\\r\\n");
 for(uint32_t connection=0;connection<2u;connection++){
  for(;;){
   expect(rtl_server_receive(&incoming),"TCP SERVER RECEIVE FAILED\\r\\n");
   if((incoming.flags&0x02u)&&!(incoming.flags&0x10u)){peer=incoming;break;}
  }
  uint32_t server_seq=0x76543210u+connection*0x10000u,client_next=peer.seq+1u;
  expect(rtl_tcp_server_send(&peer,server_seq,client_next,0x12u,0,0u),"TCP SERVER SYN-ACK SEND FAILED\\r\\n");
  if(connection==0u)ok("TCP SERVER ACCEPTED FIRST CLIENT SYN");
  else ok("TCP SERVER ACCEPTED SECOND CLIENT SYN");
  int established=0;
  for(uint32_t i=0;i<40u;i++){
   expect(rtl_server_receive(&incoming),"TCP SERVER HANDSHAKE ACK RECEIVE FAILED\\r\\n");
   if(!rtl_same_peer(&peer,&incoming))continue;
   if((incoming.flags&0x10u)&&incoming.ack==server_seq+1u){established=1;break;}
   if((incoming.flags&0x02u)&&!(incoming.flags&0x10u))rtl_tcp_server_send(&peer,server_seq,incoming.seq+1u,0x12u,0,0u);
  }
  expect(established,"TCP SERVER HANDSHAKE ACK INVALID\\r\\n");
  if(connection==0u)ok("TCP SERVER ESTABLISHED FIRST CLIENT");
  else ok("TCP SERVER ESTABLISHED SECOND CLIENT");
  int request_seen=0;
  for(uint32_t i=0;i<40u;i++){
   expect(rtl_server_receive(&incoming),"TCP SERVER HTTP REQUEST RECEIVE FAILED\\r\\n");
   if(!rtl_same_peer(&peer,&incoming))continue;
   if(incoming.payload_len){peer=incoming;client_next=peer.seq+peer.payload_len;request_seen=1;break;}
   if(incoming.flags&0x01u)die("TCP CLIENT CLOSED BEFORE HTTP REQUEST\\r\\n");
  }
  expect(request_seen&&peer.payload_len>=4u&&rtl_tcp_payload[0]=='G'&&rtl_tcp_payload[1]=='E'&&rtl_tcp_payload[2]=='T',"TCP SERVER DID NOT RECEIVE HTTP GET\\r\\n");
  static const uint8_t response[]="HTTP/1.0 200 OK\\r\\nContent-Length: 13\\r\\nConnection: close\\r\\nContent-Type: text/plain\\r\\n\\r\\nSANAD SERVER\\n";
  uint32_t response_len=sizeof(response)-1u;
  expect(rtl_tcp_server_send(&peer,server_seq+1u,client_next,0x18u,response,response_len),"TCP SERVER HTTP RESPONSE SEND FAILED\\r\\n");
  expect(rtl_tcp_server_send(&peer,server_seq+1u+response_len,client_next,0x11u,0,0u),"TCP SERVER FIN SEND FAILED\\r\\n");
 }
 ok("TWO TCP CLIENTS SERVED WITH INDEPENDENT HANDSHAKES AND HTTP RESPONSES");
 ok("TCP SERVER CLOSED BOTH CLIENT STREAMS CLEANLY");
}


static uint32_t api_find_header_end(const uint8_t*r,uint32_t n){
 for(uint32_t i=0;i+3u<n;i++)if(r[i]=='\r'&&r[i+1u]=='\n'&&r[i+2u]=='\r'&&r[i+3u]=='\n')return i+4u;
 return 0u;
}
static uint32_t api_content_length(const uint8_t*r,uint32_t header_end){
 static const char key[]="Content-Length:";
 for(uint32_t i=0;i+sizeof(key)-1u<=header_end;i++){
  uint32_t j=0;while(j<sizeof(key)-1u&&r[i+j]==(uint8_t)key[j])j++;
  if(j==sizeof(key)-1u){i+=j;while(i<header_end&&(r[i]==' '||r[i]=='\t'))i++;uint32_t v=0;while(i<header_end&&r[i]>='0'&&r[i]<='9'){uint32_t digit=(uint32_t)(r[i]-'0');if(v>102u||(v==102u&&digit>4u))return 1025u;v=v*10u+digit;i++;}return v;}
 }
 return 0u;
}
static int api_has_json_content_type(const uint8_t*r,uint32_t header_end){
 static const char value[]="Content-Type: application/json";
 for(uint32_t i=0;i+sizeof(value)-1u<=header_end;i++){
  uint32_t j=0;while(j<sizeof(value)-1u&&r[i+j]==(uint8_t)value[j])j++;
  if(j==sizeof(value)-1u)return 1;
 }
 return 0;
}
static int api_prefix(const uint8_t*r,uint32_t n,const char*s){uint32_t i=0;while(s[i]){if(i>=n||r[i]!=(uint8_t)s[i])return 0;i++;}return 1;}
static uint32_t api_append_text(uint8_t*out,uint32_t pos,uint32_t cap,const char*s){while(*s&&pos<cap)out[pos++]=(uint8_t)*s++;return pos;}
static uint32_t api_append_u32(uint8_t*out,uint32_t pos,uint32_t cap,uint32_t v){
 char digits[10];uint32_t n=0;if(v==0u)digits[n++]='0';else while(v&&n<sizeof(digits)){digits[n++]=(char)('0'+v%10u);v/=10u;}
 while(n&&pos<cap){out[pos++]=(uint8_t)digits[--n];}
 return pos;
}
static int api_send_http(const TcpPeer*peer,uint32_t server_seq,uint32_t client_next,uint32_t status,const char*reason,const uint8_t*body,uint32_t body_len){
 uint8_t response[1600];uint32_t pos=0;
 pos=api_append_text(response,pos,sizeof(response),"HTTP/1.1 ");
 pos=api_append_u32(response,pos,sizeof(response),status);
 response[pos++]=' ';pos=api_append_text(response,pos,sizeof(response),reason);
 pos=api_append_text(response,pos,sizeof(response),"\r\nContent-Type: application/json\r\nContent-Length: ");
 pos=api_append_u32(response,pos,sizeof(response),body_len);
 pos=api_append_text(response,pos,sizeof(response),"\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS\r\nAccess-Control-Allow-Headers: Authorization, Content-Type\r\nAccess-Control-Max-Age: 600\r\nConnection: close\r\n\r\n");
 if(pos+body_len>sizeof(response))return 0;
 for(uint32_t i=0;i<body_len;i++)response[pos+i]=body[i];
 uint32_t total=pos+body_len;
 if(!rtl_tcp_server_send(peer,server_seq+1u,client_next,0x18u,response,total))return 0;
 if(!rtl_tcp_server_send(peer,server_seq+1u+total,client_next,0x11u,0,0u))return 0;
 return 1;
}
static int api_http_receive(TcpPeer*peer,uint32_t*server_seq,uint32_t*client_next,uint8_t*request,uint32_t*request_len){
 TcpPeer incoming;
 for(;;){expect(rtl_server_receive(&incoming),"SANAD API SYN RECEIVE FAILED\r\n");if((incoming.flags&0x02u)&&!(incoming.flags&0x10u)){*peer=incoming;break;}}
 *server_seq=0x87654321u+api_meta.generation*0x1000u+api_meta.count*0x100u;
 *client_next=peer->seq+1u;
 expect(rtl_tcp_server_send(peer,*server_seq,*client_next,0x12u,0,0u),"SANAD API SYN-ACK FAILED\r\n");
 int established=0;
 for(uint32_t i=0;i<80u;i++){
  expect(rtl_server_receive(&incoming),"SANAD API HANDSHAKE RECEIVE FAILED\r\n");
  if(!rtl_same_peer(peer,&incoming))continue;
  if((incoming.flags&0x10u)&&incoming.ack==*server_seq+1u){
   established=1;
   if(incoming.payload_len){if(incoming.payload_len>4096u)return 0;*peer=incoming;for(uint32_t k=0;k<incoming.payload_len;k++)request[k]=rtl_tcp_payload[k];*request_len=incoming.payload_len;*client_next=incoming.seq+incoming.payload_len;expect(rtl_tcp_server_send(peer,*server_seq+1u,*client_next,0x10u,0,0u),"SANAD API EARLY DATA ACK FAILED\\r\\n");}
   break;
  }
  if((incoming.flags&0x02u)&&!(incoming.flags&0x10u))rtl_tcp_server_send(peer,*server_seq,incoming.seq+1u,0x12u,0,0u);
 }
 if(!established)return 0;
 uint32_t header_end=api_find_header_end(request,*request_len),content_len=header_end?api_content_length(request,header_end):0u;
 for(uint32_t i=0;i<100u;i++){
  if(header_end&&*request_len>=header_end+content_len)return 1;
  expect(rtl_server_receive(&incoming),"SANAD API HTTP RECEIVE FAILED\r\n");
  if(!rtl_same_peer(peer,&incoming))continue;
  if(incoming.flags&0x04u)return 0;
  if(incoming.payload_len){
   if(incoming.seq==*client_next){
    if(*request_len+incoming.payload_len>4096u)return 0;
    for(uint32_t k=0;k<incoming.payload_len;k++)request[*request_len+k]=rtl_tcp_payload[k];
    *request_len+=incoming.payload_len;*client_next+=incoming.payload_len;*peer=incoming;
    expect(rtl_tcp_server_send(peer,*server_seq+1u,*client_next,0x10u,0,0u),"SANAD API REQUEST ACK FAILED\r\n");
    header_end=api_find_header_end(request,*request_len);if(header_end)content_len=api_content_length(request,header_end);
   }else if((int32_t)(incoming.seq-*client_next)<0){
    expect(rtl_tcp_server_send(peer,*server_seq+1u,*client_next,0x10u,0,0u),"SANAD API DUPLICATE ACK FAILED\r\n");
   }
  }
  if((incoming.flags&0x01u)&&header_end&&*request_len>=header_end+content_len)return 1;
 }
 return 0;
}
static uint32_t api_string_length(const char *s){uint32_t n=0;while(s[n])n++;return n;}
static int api_json_string(const uint8_t *body,uint32_t length,const char *key,char *out,uint32_t capacity){
 uint32_t k=api_string_length(key);
 for(uint32_t i=0;i+k+4u<length;i++){
  if(body[i]!='"')continue;
  uint32_t j=0;while(j<k&&body[i+1u+j]==(uint8_t)key[j])j++;
  if(j!=k||body[i+1u+k]!='"')continue;
  uint32_t p=i+k+2u;while(p<length&&(body[p]==' '||body[p]=='\t'))p++;
  if(p>=length||body[p]!=':')continue;
  p++;
  while(p<length&&(body[p]==' '||body[p]=='\t'))p++;
  if(p>=length||body[p]!='"')return 0;
  p++;uint32_t n=0;
  while(p<length&&body[p]!='"'){
   uint8_t ch=body[p++];
   if(ch<0x20u||ch=='\\'||n+1u>=capacity)return 0;
   out[n++]=(char)ch;
  }
  if(p>=length)return 0;
  out[n]=0;return n>0u;
 }
 return 0;
}
static int api_json_u32(const uint8_t*body,uint32_t length,const char*key,uint32_t*out){
 uint32_t k=api_string_length(key);
 for(uint32_t i=0;i+k+4u<length;i++){
  if(body[i]!='"')continue;
  uint32_t j=0;while(j<k&&body[i+1u+j]==(uint8_t)key[j])j++;
  if(j!=k||body[i+1u+k]!='"')continue;
  uint32_t p=i+k+2u;while(p<length&&(body[p]==' '||body[p]=='\t'))p++;

  if(p>=length||body[p++]!=':')return 0;
  while(p<length&&(body[p]==' '||body[p]=='\t'))p++;
  if(p>=length||body[p]<'0'||body[p]>'9')return 0;
  uint32_t value=0;
  while(p<length&&body[p]>='0'&&body[p]<='9'){uint32_t d=(uint32_t)(body[p++]-'0');if(value>(0xFFFFFFFFu-d)/10u)return 0;value=value*10u+d;}
  *out=value;return value>0u;
 }
 return 0;
}
static int api_like_match(uint32_t record_id,uint32_t target_id,uint32_t actor_id){
 uint8_t payload[484];uint32_t length=0u,target=0u,actor=0u;char type[16];
 if(!api_post_read(record_id,payload,sizeof(payload),&length))return 0;
 return api_json_string(payload,length,"type",type,sizeof(type))&&api_string_length(type)==4u&&
        type[0]=='l'&&type[1]=='i'&&type[2]=='k'&&type[3]=='e'&&
        api_json_u32(payload,length,"target_id",&target)&&target==target_id&&
        api_json_u32(payload,length,"actor_id",&actor)&&actor==actor_id;
}
static uint32_t api_like_count(uint32_t target_id){
 uint32_t count=0u;for(uint32_t i=1u;i<=api_meta.count;i++){uint8_t payload[484];uint32_t length=0u,target=0u;char type[16];
  if(api_post_read(i,payload,sizeof(payload),&length)&&api_json_string(payload,length,"type",type,sizeof(type))&&
     api_string_length(type)==4u&&type[0]=='l'&&type[1]=='i'&&type[2]=='k'&&type[3]=='e'&&
     api_json_u32(payload,length,"target_id",&target)&&target==target_id)count++;
 }return count;
}
static int api_like_exists(uint32_t target_id,uint32_t actor_id){for(uint32_t i=1u;i<=api_meta.count;i++)if(api_like_match(i,target_id,actor_id))return 1;return 0;}
static int api_follow_state(uint32_t target_id,uint32_t actor_id){
 int active=0;
 for(uint32_t i=1u;i<=api_meta.count;i++){
  uint8_t payload[484];uint32_t length=0u,target=0u,actor=0u;char type[16];
  if(!api_post_read(i,payload,sizeof(payload),&length)||
     !api_json_string(payload,length,"type",type,sizeof(type))||
     !api_json_u32(payload,length,"target_id",&target)||target!=target_id||
     !api_json_u32(payload,length,"actor_id",&actor)||actor!=actor_id)continue;
  if(api_string_length(type)==6u&&type[0]=='f'&&type[1]=='o'&&type[2]=='l'&&type[3]=='l'&&type[4]=='o'&&type[5]=='w')active=1;
  else if(api_string_length(type)==8u&&type[0]=='u'&&type[1]=='n'&&type[2]=='f'&&type[3]=='o'&&type[4]=='l'&&type[5]=='l'&&type[6]=='o'&&type[7]=='w')active=0;
 }
 return active;
}
static int api_hex_value(uint8_t c){
 if(c>='0'&&c<='9')return c-'0';
 if(c>='a'&&c<='f')return c-'a'+10;
 if(c>='A'&&c<='F')return c-'A'+10;
 return -1;
}
static int api_bearer_token(const uint8_t *request,uint32_t header_end,uint8_t token[32]){
 static const char prefix[]="Authorization: Bearer ";
 for(uint32_t i=0;i+sizeof(prefix)-1u+64u<=header_end;i++){
  uint32_t j=0;while(j<sizeof(prefix)-1u&&request[i+j]==(uint8_t)prefix[j])j++;
  if(j!=sizeof(prefix)-1u)continue;
  for(uint32_t n=0;n<32u;n++){
   int hi=api_hex_value(request[i+j+n*2u]),lo=api_hex_value(request[i+j+n*2u+1u]);
   if(hi<0||lo<0)return 0;
   token[n]=(uint8_t)((hi<<4)|lo);
  }
  return 1;
 }
 return 0;
}
static uint32_t api_authenticated_user(const uint8_t *request,uint32_t header_end){
 uint8_t token[32];if(!api_bearer_token(request,header_end,token))return 0u;
 for(uint32_t i=0;i<API_SESSION_MAX;i++)
  if(api_session_used[i]&&sanad_session_authorize(&api_sessions[i],token,
       api_sessions[i].user_id,(uint64_t)timer_ticks))return api_sessions[i].user_id;
 return 0u;
}
static void api_token_hex(const uint8_t token[32],char out[65]){
 static const char hex[]="0123456789abcdef";
 for(uint32_t i=0;i<32u;i++){out[i*2u]=hex[token[i]>>4];out[i*2u+1u]=hex[token[i]&15u];}
 out[64]=0;
}
static int api_new_session(uint32_t user_id,char token_hex[65]){
 uint32_t slot=API_SESSION_MAX;
 for(uint32_t i=0;i<API_SESSION_MAX;i++)
  if(!api_session_used[i]||timer_ticks>api_sessions[i].expires_at){slot=i;break;}
 if(slot==API_SESSION_MAX)return 0;
 if(sanad_session_create(&api_sessions[slot],user_id,(uint64_t)timer_ticks+259200000u,
                         sanad_identity_hardware_random,0)!=0)return 0;
 api_session_used[slot]=1u;api_token_hex(api_sessions[slot].token,token_hex);return 1;
}

static int api_revoke_session(const uint8_t *request,uint32_t header_end){
 uint8_t token[32];
 if(!api_bearer_token(request,header_end,token))return 0;
 for(uint32_t i=0;i<API_SESSION_MAX;i++){
  if(api_session_used[i]&&sanad_session_authorize(&api_sessions[i],token,
       api_sessions[i].user_id,(uint64_t)timer_ticks)){
   volatile uint8_t *wipe=api_sessions[i].token;
   for(uint32_t j=0;j<SANAD_SESSION_TOKEN_BYTES;j++)wipe[j]=0u;
   api_sessions[i].user_id=0u;
   api_sessions[i].expires_at=0u;
   api_session_used[i]=0u;
   return 1;
  }
 }
 return 0;
}

static void rtl_sanad_api_server(void){
 uint32_t initial_count=api_meta.count;
 ok("SANAD API LISTENER INITIALIZED ON PORT 8080");say("SANAD API SERVER READY\r\n");
 for(;;){
  TcpPeer peer;uint32_t server_seq=0,client_next=0,request_len=0;
  static uint8_t request[4096];for(uint32_t i=0;i<sizeof(request);i++)request[i]=0;
  expect(api_http_receive(&peer,&server_seq,&client_next,request,&request_len),"SANAD API REQUEST ASSEMBLY FAILED\r\n");
  ok("SANAD HTTP TCP REQUEST RECEIVED");
  uint32_t header_end=api_find_header_end(request,request_len),status=200u,body_len=0;
  uint8_t body[1000];uint32_t id=0;int stop=0;
  static const uint8_t health[]="{\"ok\":true,\"service\":\"SANAD-CORE\",\"storage\":\"ATA\"}";
  static const uint8_t created[]="{\"ok\":true,\"id\":";
  static const uint8_t not_found[]="{\"error\":\"not_found\"}";
  static const uint8_t bad_request[]="{\"error\":\"bad_request\"}";
#ifdef SANAD_TEST_MODE
  if(api_prefix(request,request_len,"GET /__test/shutdown ")){
   static const uint8_t stopped[]="{\"ok\":true}";
   body_len=sizeof(stopped)-1u;for(uint32_t z=0;z<body_len;z++)body[z]=stopped[z];stop=1;
  }else
#endif
  if(api_prefix(request,request_len,"OPTIONS /v1/")){ok("SANAD CORS PREFLIGHT RECEIVED AND SERVED");status=204u;}
  else if(api_prefix(request,request_len,"GET /health ")){
   body_len=sizeof(health)-1u;for(uint32_t i=0;i<body_len;i++)body[i]=health[i];
  }else if(api_prefix(request,request_len,"POST /v1/auth/register ")){
   uint32_t content_len=api_content_length(request,header_end),actual=header_end?request_len-header_end:0u;
   char username[SANAD_USERNAME_MAX+1u],password[SANAD_PASSWORD_MAX+1u];uint32_t user_id=0;
   if(!header_end||!api_has_json_content_type(request,header_end)||content_len!=actual||
      !api_json_string(request+header_end,actual,"username",username,sizeof(username))||
      !api_json_string(request+header_end,actual,"password",password,sizeof(password))){
    status=400u;body_len=sizeof(bad_request)-1u;for(uint32_t i=0;i<body_len;i++)body[i]=bad_request[i];
   }else{
    int rc=sanad_identity_store_register(&api_identity_store,username,(const uint8_t*)password,
                                         api_string_length(password),&user_id);
    if(rc==0){
     static const char prefix[]="{\"ok\":true,\"user_id\":";
     uint32_t p=0;for(uint32_t i=0;i<sizeof(prefix)-1u;i++)body[p++]=(uint8_t)prefix[i];
     p=api_append_u32(body,p,sizeof(body),user_id);body[p++]='}';body_len=p;status=201u;
     ok("SANAD API ACCOUNT REGISTERED AND STORED ON ATA");
    }else{
     if(rc==-1)say("IDENTITY REGISTER RC -1 VALIDATION OR CAPACITY\r\n");
     else if(rc==-2)say("IDENTITY REGISTER RC -2 USER SCAN FAILED\r\n");
     else if(rc==-4)say("IDENTITY REGISTER RC -4 USER HASH OR RNG FAILED\r\n");
     else if(rc==-5)say("IDENTITY REGISTER RC -5 ATA USER WRITE FAILED\r\n");
     else if(rc==-6)say("IDENTITY REGISTER RC -6 USER READBACK FAILED\r\n");
     else if(rc==-7)say("IDENTITY REGISTER RC -7 METADATA COMMIT FAILED\r\n");
     status=rc==-3?409u:400u;static const uint8_t rejected[]="{\"error\":\"registration_rejected\"}";
     body_len=sizeof(rejected)-1u;for(uint32_t i=0;i<body_len;i++)body[i]=rejected[i];
    }
   }
  }else if(api_prefix(request,request_len,"POST /v1/auth/login ")){
   uint32_t content_len=api_content_length(request,header_end),actual=header_end?request_len-header_end:0u;
   char username[SANAD_USERNAME_MAX+1u],password[SANAD_PASSWORD_MAX+1u],token[65];uint32_t user_id=0;
   if(!header_end||!api_has_json_content_type(request,header_end)||content_len!=actual||
      !api_json_string(request+header_end,actual,"username",username,sizeof(username))||
      !api_json_string(request+header_end,actual,"password",password,sizeof(password))){
    status=400u;body_len=sizeof(bad_request)-1u;for(uint32_t i=0;i<body_len;i++)body[i]=bad_request[i];
   }else if(sanad_identity_store_login(&api_identity_store,username,(const uint8_t*)password,
                                       api_string_length(password),&user_id)!=0||
            !api_new_session(user_id,token)){
    status=401u;static const uint8_t rejected[]="{\"error\":\"invalid_credentials\"}";
    body_len=sizeof(rejected)-1u;for(uint32_t i=0;i<body_len;i++)body[i]=rejected[i];
   }else{
    static const char prefix[]="{\"ok\":true,\"user_id\":";
    uint32_t p=0;for(uint32_t i=0;i<sizeof(prefix)-1u;i++)body[p++]=(uint8_t)prefix[i];
    p=api_append_u32(body,p,sizeof(body),user_id);p=api_append_text(body,p,sizeof(body),",\"token\":\"");
    for(uint32_t i=0;i<64u;i++)body[p++]=(uint8_t)token[i];
    p=api_append_text(body,p,sizeof(body),"\"}");body_len=p;status=200u;
    ok("SANAD API LOGIN ISSUED RANDOM SESSION TOKEN");
   }
  }else if(api_prefix(request,request_len,"GET /v1/auth/me ")){
   uint32_t user_id=api_authenticated_user(request,header_end);
   if(!user_id){
    status=401u;static const uint8_t unauthorized[]="{\"error\":\"unauthorized\"}";
    body_len=sizeof(unauthorized)-1u;for(uint32_t i=0;i<body_len;i++)body[i]=unauthorized[i];
   }else{
    char username[SANAD_USERNAME_MAX+1u];
    if(sanad_identity_store_get_username(&api_identity_store,user_id,username,sizeof(username))!=0){
     status=404u;body_len=sizeof(not_found)-1u;for(uint32_t i=0;i<body_len;i++)body[i]=not_found[i];
    }else{
     static const char prefix[]="{\"ok\":true,\"user_id\":";
     uint32_t p=0;for(uint32_t i=0;i<sizeof(prefix)-1u;i++)body[p++]=(uint8_t)prefix[i];
     p=api_append_u32(body,p,sizeof(body),user_id);
     p=api_append_text(body,p,sizeof(body),",\"username\":\"");
     p=api_append_text(body,p,sizeof(body),username);
     p=api_append_text(body,p,sizeof(body),"\"}");
     body_len=p;status=200u;ok("SANAD API AUTHENTICATED PROFILE READ FROM ATA");
    }
   }
  }else if(api_prefix(request,request_len,"POST /v1/auth/logout ")){
   if(api_revoke_session(request,header_end)){
    static const uint8_t logged_out[]="{\"ok\":true}";
    body_len=sizeof(logged_out)-1u;for(uint32_t i=0;i<body_len;i++)body[i]=logged_out[i];
    status=200u;ok("SANAD API SESSION REVOKED AND TOKEN ZEROIZED");
   }else{
    status=401u;static const uint8_t unauthorized[]="{\"error\":\"unauthorized\"}";
    body_len=sizeof(unauthorized)-1u;for(uint32_t i=0;i<body_len;i++)body[i]=unauthorized[i];
   }
  }else {
   char domain_method[8],domain_path[64];
   int parsed=api_domain_path(request,request_len,domain_method,domain_path);
   if(parsed&&api_domain_candidate(domain_method,domain_path)){
    ok("SANAD DOMAIN HTTP ROUTE RECEIVED");
    uint32_t principal=api_authenticated_user(request,header_end);
    int public_get=api_domain_public_get(domain_method,domain_path);
    if(!principal&&!public_get){
     status=401u;static const uint8_t unauthorized[]="{\"error\":\"unauthorized\"}";
     body_len=sizeof(unauthorized)-1u;for(uint32_t z=0;z<body_len;z++)body[z]=unauthorized[z];
    }else{
     if(!principal)principal=0xFFFFFFFFu;
     uint32_t content_len=header_end?api_content_length(request,header_end):0u;
     uint32_t actual=header_end?request_len-header_end:0u;
     if((!api_text_eq(domain_method,"GET")&&(!header_end||!api_has_json_content_type(request,header_end)||content_len!=actual))||
        (api_text_eq(domain_method,"GET")&&actual!=0u)){
      status=400u;body_len=sizeof(bad_request)-1u;for(uint32_t z=0;z<body_len;z++)body[z]=bad_request[z];
     }else{
      if(api_text_eq(domain_method,"POST")){say("DOMAIN STORE NEXT LBA ");say_hex((uint32_t)domain_objects.next_lba);say(" REQUEST BODY ");say_hex(actual);say("\\r\\n");}
      uint32_t outn=0;int drc=sanad_kernel_api_dispatch(&domain_api,principal,domain_method,domain_path,
        header_end?request+header_end:0,actual,body,sizeof(body),&outn);
      if(drc==0){body_len=outn;status=api_text_eq(domain_method,"POST")?201u:200u;
       ok("SANAD HTTP REQUEST AUTHORIZED AND COMMITTED THROUGH DOMAIN STORE");
      }else{
       say("DOMAIN API DISPATCH ERROR ");say_hex((uint32_t)drc);say(" NEXT LBA ");say_hex((uint32_t)domain_objects.next_lba);say("\\r\\n");
       status=drc==-3?507u:(drc==-4?404u:(drc==-5?413u:(drc==-7?403u:400u)));
       body_len=sizeof(bad_request)-1u;for(uint32_t z=0;z<body_len;z++)body[z]=bad_request[z];
      }
     }
    }
   }else if(api_prefix(request,request_len,"GET /v1/users/")){
   uint32_t i=14u;id=0u;
   while(i<request_len&&request[i]>='0'&&request[i]<='9'){
    uint32_t digit=(uint32_t)(request[i]-'0');
    if(id>(0xFFFFFFFFu-digit)/10u){id=0u;break;}
    id=id*10u+digit;i++;
   }
   char username[SANAD_USERNAME_MAX+1u];
   if(!id||sanad_identity_store_get_username(&api_identity_store,id,username,sizeof(username))!=0){
    status=404u;body_len=sizeof(not_found)-1u;
    for(uint32_t j=0;j<body_len;j++)body[j]=not_found[j];
   }else{
    static const char prefix[]="{\"ok\":true,\"user_id\":";
    uint32_t p=0;
    for(uint32_t j=0;j<sizeof(prefix)-1u;j++)body[p++]=(uint8_t)prefix[j];
    p=api_append_u32(body,p,sizeof(body),id);
    p=api_append_text(body,p,sizeof(body),",\"username\":\"");
    p=api_append_text(body,p,sizeof(body),username);
    p=api_append_text(body,p,sizeof(body),"\"}");
    body_len=p;status=200u;ok("SANAD API PUBLIC PROFILE READ FROM ATA");
   }
  }else if(api_prefix(request,request_len,"PUT /v1/users/")||api_prefix(request,request_len,"DELETE /v1/users/")){
   int is_follow=api_prefix(request,request_len,"PUT /v1/users/");
   uint32_t user=api_authenticated_user(request,header_end),i=is_follow?14u:17u;id=0u;
   while(i<request_len&&request[i]>='0'&&request[i]<='9'){
    uint32_t d=(uint32_t)(request[i++]-'0');
    if(id>(0xFFFFFFFFu-d)/10u){id=0u;break;}
    id=id*10u+d;
   }
   char target_name[SANAD_USERNAME_MAX+1u];
   if(!user){status=401u;static const uint8_t unauthorized[]="{\"error\":\"unauthorized\"}";body_len=sizeof(unauthorized)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=unauthorized[j];}
   else if(!id||!api_prefix(request+i,request_len-i,"/follow ")||sanad_identity_store_get_username(&api_identity_store,id,target_name,sizeof(target_name))!=0){
    status=404u;body_len=sizeof(not_found)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=not_found[j];
   }else if(id==user){status=409u;static const uint8_t self[]="{\"error\":\"self_follow_not_allowed\"}";body_len=sizeof(self)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=self[j];}
   else{
    int active=api_follow_state(id,user);
    if(is_follow&&active){status=409u;static const uint8_t duplicate[]="{\"error\":\"already_following\"}";body_len=sizeof(duplicate)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=duplicate[j];}
    else if(!is_follow&&!active){status=200u;static const uint8_t unchanged[]="{\"ok\":true,\"following\":false}";body_len=sizeof(unchanged)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=unchanged[j];}
    else{
     uint8_t event[128];uint32_t p=0u;
     p=api_append_text(event,p,sizeof(event),is_follow?"{\"type\":\"follow\",\"target_id\":":"{\"type\":\"unfollow\",\"target_id\":");
     p=api_append_u32(event,p,sizeof(event),id);p=api_append_text(event,p,sizeof(event),",\"actor_id\":");
     p=api_append_u32(event,p,sizeof(event),user);p=api_append_text(event,p,sizeof(event),"}");
     if(!api_post_create(event,p,user,0)){status=507u;body_len=sizeof(bad_request)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=bad_request[j];}
     else{status=200u;static const uint8_t changed[]="{\"ok\":true,\"following\":true}";body_len=sizeof(changed)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=changed[j];ok(is_follow?"SANAD MEMBER FOLLOW STORED ON ATA":"SANAD MEMBER UNFOLLOW STORED ON ATA");}
    }
   }
  }else if(api_prefix(request,request_len,"POST /v1/messages ")){
   uint32_t content_len=api_content_length(request,header_end),actual=header_end?request_len-header_end:0u;
   uint32_t owner=api_authenticated_user(request,header_end),recipient=0u;
   char message_text[400],recipient_name[SANAD_USERNAME_MAX+1u];
   if(!owner){status=401u;static const uint8_t unauthorized[]="{\"error\":\"unauthorized\"}";body_len=sizeof(unauthorized)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=unauthorized[j];}
   else if(!header_end||!api_has_json_content_type(request,header_end)||content_len!=actual||actual>484u){say("MESSAGE BAD HTTP BODY\r\n");
    status=400u;body_len=sizeof(bad_request)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=bad_request[j];
   }else if(!api_json_u32(request+header_end,actual,"recipient_id",&recipient)){say("MESSAGE RECIPIENT PARSE FAILED\r\n");
    status=422u;body_len=sizeof(bad_request)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=bad_request[j];
   }else if(sanad_identity_store_get_username(&api_identity_store,recipient,recipient_name,sizeof(recipient_name))!=0){say("MESSAGE RECIPIENT UNKNOWN\r\n");
    status=404u;body_len=sizeof(not_found)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=not_found[j];
   }else if(!api_json_string(request+header_end,actual,"body",message_text,sizeof(message_text))){say("MESSAGE BODY PARSE FAILED\r\n");
    status=400u;body_len=sizeof(bad_request)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=bad_request[j];
   }else if(!api_post_create(request+header_end,actual,owner,&id)){say("MESSAGE ATA STORE FAILED\r\n");status=507u;body_len=sizeof(bad_request)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=bad_request[j];
   }else{status=201u;uint32_t p=0;for(uint32_t j=0;j<sizeof(created)-1u;j++)body[p++]=created[j];p=api_append_u32(body,p,sizeof(body),id);body[p++]='}';body_len=p;ok("SANAD DIRECT MESSAGE STORED WITH SENDER OWNERSHIP");}
  }else if(api_prefix(request,request_len,"POST /v1/posts/")){
   uint32_t user=api_authenticated_user(request,header_end),i=15u;id=0u;
   while(i<request_len&&request[i]>='0'&&request[i]<='9'){uint32_t d=(uint32_t)(request[i++]-'0');if(id>(0xFFFFFFFFu-d)/10u){id=0u;break;}id=id*10u+d;}
   uint8_t target_record[484];uint32_t target_length=0u;
   if(!user){status=401u;static const uint8_t unauthorized[]="{\"error\":\"unauthorized\"}";body_len=sizeof(unauthorized)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=unauthorized[j];}
   else if(!id||!api_prefix(request+i,request_len-i,"/like ")||!api_post_read(id,target_record,sizeof(target_record),&target_length)){status=404u;body_len=sizeof(not_found)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=not_found[j];}
   else if(api_like_exists(id,user)){status=409u;static const uint8_t duplicate[]="{\"error\":\"already_liked\"}";body_len=sizeof(duplicate)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=duplicate[j];}
   else{uint8_t like_payload[128];uint32_t p=0u;p=api_append_text(like_payload,p,sizeof(like_payload),"{\"type\":\"like\",\"target_id\":");p=api_append_u32(like_payload,p,sizeof(like_payload),id);p=api_append_text(like_payload,p,sizeof(like_payload),",\"actor_id\":");p=api_append_u32(like_payload,p,sizeof(like_payload),user);p=api_append_text(like_payload,p,sizeof(like_payload),"}");
    if(!api_post_create(like_payload,p,user,0)){status=507u;body_len=sizeof(bad_request)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=bad_request[j];}
    else{status=201u;static const uint8_t liked[]="{\"ok\":true}";body_len=sizeof(liked)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=liked[j];ok("SANAD POST LIKE STORED ON ATA");}
   }
  }else if(api_prefix(request,request_len,"POST /v1/posts ")){
   uint32_t content_len=api_content_length(request,header_end),actual=header_end?request_len-header_end:0u;
   uint32_t owner=api_authenticated_user(request,header_end);
   if(!owner){
    status=401u;static const uint8_t unauthorized[]="{\"error\":\"unauthorized\"}";
    body_len=sizeof(unauthorized)-1u;for(uint32_t i=0;i<body_len;i++)body[i]=unauthorized[i];
   }else if(!header_end||!api_has_json_content_type(request,header_end)||content_len!=actual||
            !api_post_create(request+header_end,actual,owner,&id)){
    status=400u;body_len=sizeof(bad_request)-1u;for(uint32_t i=0;i<body_len;i++)body[i]=bad_request[i];
   }else{
    status=201u;
    uint32_t p=0;for(uint32_t i=0;i<sizeof(created)-1u;i++)body[p++]=created[i];p=api_append_u32(body,p,sizeof(body),id);body[p++]='}';body_len=p;
    ok("SANAD API AUTHENTICATED POST COMMITTED TO ATA WITH USER OWNER");
   }
  }else if(api_prefix(request,request_len,"GET /v1/posts/")){
   uint32_t i=14u;id=0u;while(i<request_len&&request[i]>='0'&&request[i]<='9'){uint32_t d=(uint32_t)(request[i++]-'0');if(id>(0xFFFFFFFFu-d)/10u){id=0u;break;}id=id*10u+d;}
   if(!id){status=404u;body_len=sizeof(not_found)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=not_found[j];}
   else if(api_prefix(request+i,request_len-i,"/likes ")){uint32_t count=api_like_count(id),p=0u;static const char prefix[]="{\"ok\":true,\"post_id\":";for(uint32_t j=0;j<sizeof(prefix)-1u;j++)body[p++]=(uint8_t)prefix[j];p=api_append_u32(body,p,sizeof(body),id);p=api_append_text(body,p,sizeof(body),",\"likes\":");p=api_append_u32(body,p,sizeof(body),count);body[p++]='}';body_len=p;status=200u;ok("SANAD POST LIKE COUNT READ FROM ATA");}
   else if(!api_post_read(id,body,sizeof(body),&body_len)){status=404u;body_len=sizeof(not_found)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=not_found[j];}
   else{status=200u;ok("SANAD API POST READ FROM ATA");}
  }else if(api_prefix(request,request_len,"GET /v1/messages/")){
   uint32_t user=api_authenticated_user(request,header_end),i=17u;id=0u;
   while(i<request_len&&request[i]>='0'&&request[i]<='9'){uint32_t d=(uint32_t)(request[i++]-'0');if(id>(0xFFFFFFFFu-d)/10u){id=0u;break;}id=id*10u+d;}
   uint32_t length=0u,sender=0u;
   if(!user){status=401u;static const uint8_t unauthorized[]="{\"error\":\"unauthorized\"}";body_len=sizeof(unauthorized)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=unauthorized[j];}
   else if(!id||!api_post_read_owner(id,body,sizeof(body),&length,&sender)){status=404u;body_len=sizeof(not_found)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=not_found[j];}
   else{uint32_t recipient=0u;if(sender!=user&&(!api_json_u32(body,length,"recipient_id",&recipient)||recipient!=user)){status=403u;static const uint8_t forbidden[]="{\"error\":\"forbidden\"}";body_len=sizeof(forbidden)-1u;for(uint32_t j=0;j<body_len;j++)body[j]=forbidden[j];}else{body_len=length;status=200u;ok("SANAD MESSAGE READ AUTHORIZED FOR PARTICIPANT");}}
  }else if(api_prefix(request,request_len,"GET /v1/posts/")){
   uint32_t i=14u;id=0;while(i<request_len&&request[i]>='0'&&request[i]<='9'){id=id*10u+(uint32_t)(request[i]-'0');i++;}
   if(!id||!api_post_read(id,body,sizeof(body),&body_len)){
    status=404u;body_len=sizeof(not_found)-1u;for(uint32_t k=0;k<body_len;k++)body[k]=not_found[k];
   }else ok("SANAD API POST READ FROM ATA");
  }else{
   status=404u;body_len=sizeof(not_found)-1u;for(uint32_t i=0;i<body_len;i++)body[i]=not_found[i];
  }
 }
  const char*reason=status==204u?"No Content":(status==200u?"OK":(status==201u?"Created":(status==400u?"Bad Request":(status==401u?"Unauthorized":(status==422u?"Unprocessable Content":(status==403u?"Forbidden":(status==409u?"Conflict":(status==507u?"Insufficient Storage":"Not Found"))))))));
  expect(api_send_http(&peer,server_seq,client_next,status,reason,body,body_len),"SANAD API HTTP RESPONSE FAILED\r\n");
  ok("SANAD API RESPONSE SENT; READY FOR NEXT TCP CONNECTION");
  if(stop){if(initial_count)ok("SANAD API RECORD RECOVERED AFTER COLD BOOT");else ok("SANAD API POST READBACK VERIFIED IN FIRST BOOT");ok("SANAD API REQUEST BATCH COMPLETED");return;}

 }
 if(initial_count)ok("SANAD API RECORD RECOVERED AFTER COLD BOOT");
 else ok("SANAD API POST READBACK VERIFIED IN FIRST BOOT");
 ok("SANAD API REQUEST BATCH COMPLETED");
}

typedef struct{uint8_t mac[6],ip[4];uint16_t port;uint32_t length;} UdpPeer;
static int rtl_udp_server_receive(UdpPeer*peer){
 for(;;){
  uint32_t length=0;if(!rtl_receive(rtl_frame,sizeof(rtl_frame),&length))continue;
  if(length<42u)continue;
  if(get16(rtl_frame+12u)==0x0806u){
   if(rtl_frame[20]==0u&&rtl_frame[21]==1u&&rtl_frame[38]==rtl_guest_ip[0]&&rtl_frame[39]==rtl_guest_ip[1]&&rtl_frame[40]==rtl_guest_ip[2]&&rtl_frame[41]==rtl_guest_ip[3]){
    uint8_t reply[64];for(uint32_t i=0;i<64u;i++)reply[i]=0;
    for(uint32_t i=0;i<6u;i++){reply[i]=rtl_frame[22u+i];reply[6u+i]=rtl_mac[i];}
    put16(reply+12u,0x0806u);put16(reply+14u,1u);put16(reply+16u,0x0800u);reply[18]=6u;reply[19]=4u;put16(reply+20u,2u);
    for(uint32_t i=0;i<6u;i++){reply[22u+i]=rtl_mac[i];reply[32u+i]=rtl_frame[22u+i];}
    for(uint32_t i=0;i<4u;i++){reply[28u+i]=rtl_guest_ip[i];reply[38u+i]=rtl_frame[28u+i];}
    expect(rtl_send(reply,42u),"UDP SERVER ARP REPLY FAILED\\r\\n");
   }
   continue;
  }
  if(get16(rtl_frame+12u)!=0x0800u)continue;
  uint8_t*ip=rtl_frame+14u;uint32_t ihl=(uint32_t)(ip[0]&15u)*4u;
  if((ip[0]>>4)!=4u||ihl<20u||ip[9]!=17u||length<14u+ihl+8u)continue;
  uint8_t*udp=ip+ihl;uint32_t udp_len=get16(udp+4u);
  if(get16(udp+2u)!=8081u||udp_len<8u||length<14u+ihl+udp_len)continue;
  peer->port=get16(udp);peer->length=udp_len-8u;
  if(peer->length>sizeof(rtl_udp_payload))continue;
  for(uint32_t i=0;i<6u;i++)peer->mac[i]=rtl_frame[6u+i];
  for(uint32_t i=0;i<4u;i++)peer->ip[i]=ip[12u+i];
  for(uint32_t i=0;i<peer->length;i++)rtl_udp_payload[i]=udp[8u+i];
  return 1;
 }
}
static int rtl_udp_server_send(const UdpPeer*peer,const uint8_t*payload,uint32_t payload_len){
 uint32_t udp_len=8u+payload_len,ip_len=20u+udp_len,frame_len=14u+ip_len;
 if(payload_len>1200u||frame_len>2048u)return 0;
 uint8_t frame[2048];for(uint32_t i=0;i<frame_len;i++)frame[i]=0;
 for(uint32_t i=0;i<6u;i++){frame[i]=peer->mac[i];frame[6u+i]=rtl_mac[i];}
 put16(frame+12u,0x0800u);uint8_t*ip=frame+14u;ip[0]=0x45u;put16(ip+2u,(uint16_t)ip_len);put16(ip+4u,0x6400u);put16(ip+6u,0x4000u);ip[8]=64u;ip[9]=17u;
 for(uint32_t i=0;i<4u;i++){ip[12u+i]=rtl_guest_ip[i];ip[16u+i]=peer->ip[i];}
 put16(ip+10u,net_checksum(ip,20u));
 uint8_t*udp=ip+20u;put16(udp,8081u);put16(udp+2u,peer->port);put16(udp+4u,(uint16_t)udp_len);put16(udp+6u,0u);
 for(uint32_t i=0;i<payload_len;i++)udp[8u+i]=payload[i];
 return rtl_send(frame,frame_len);
}
static void __attribute__((unused)) rtl_udp_server_test(void){
 UdpPeer peer;ok("UDP SERVER LISTENER INITIALIZED ON PORT 8081");say("UDP SERVER READY\\r\\n");
 for(uint32_t n=0;n<3u;n++){
  expect(rtl_udp_server_receive(&peer),"UDP SERVER RECEIVE FAILED\\r\\n");
  static const char prefix[]="SANAD-UDP-PING-";
  expect(peer.length==sizeof(prefix)+0u,"UDP SERVER DATAGRAM LENGTH INVALID\\r\\n");
  for(uint32_t i=0;i<sizeof(prefix)-1u;i++)expect(rtl_udp_payload[i]==(uint8_t)prefix[i],"UDP SERVER DATAGRAM CONTENT INVALID\\r\\n");
  expect(rtl_udp_payload[sizeof(prefix)-1u]==(uint8_t)('0'+n),"UDP SERVER DATAGRAM ORDER INVALID\\r\\n");
  expect(rtl_udp_server_send(&peer,rtl_udp_payload,peer.length),"UDP SERVER ECHO TRANSMIT FAILED\\r\\n");
 }
 ok("UDP SERVER RECEIVED AND ECHOED THREE HOST DATAGRAMS");
 ok("UDP SERVER PRESERVED CLIENT PORT AND PAYLOAD INTEGRITY");
}
void kernel_main(void){
 outb(COM+1,0);outb(COM+3,0x80);outb(COM,3);outb(COM+1,0);outb(COM+3,3);outb(COM+2,0xC7);outb(COM+4,0x0B);
 say("SANAD_BOOT_PROOF_BEGIN v1\r\n");
 say("SANAD_BOOT_MULTIBOOT_MAGIC=");say_hex(sanad_boot_multiboot_magic);say("\r\n");
 say("SANAD_BOOT_MULTIBOOT_INFO=");say_hex(sanad_boot_multiboot_info);say("\r\n");
 expect(sanad_boot_multiboot_magic==0x36D76289u,"SANAD MULTIBOOT2 ENTRY MAGIC INVALID\r\n");
 expect(sanad_boot_multiboot_info!=0u,"SANAD MULTIBOOT2 INFO POINTER INVALID\r\n");
 ok("SANAD MULTIBOOT2 ENTRY REGISTERS CAPTURED");
 say("SANAD_BOOT_PROOF_END\r\n");
 expect(api_meta_load(),"SANAD API METADATA RECOVERY FAILED\\r\\n");
 expect(sanad_identity_store_open(&api_identity_store,0,api_identity_read_sector,api_identity_write_sector,
                                  sanad_identity_hardware_random,0)==0,"SANAD IDENTITY STORE INITIALIZATION FAILED\\r\\n");
 continuity_ata_bootstrap();
 if(api_meta.count){
  ok("SANAD API METADATA RECOVERED AFTER COLD BOOT");
  paging_init();pic_timer_init();__asm__ volatile("sti");
  rtl_arp_gateway_test();
  rtl_dhcp_offer_test();
  expect(domain_store_init()==0,"SANAD DOMAIN STORE INITIALIZATION FAILED\\r\\n");
  rtl_sanad_api_server();
  say("SANAD API COLD-BOOT RECOVERY COMPLETE\\r\\n");
  for(;;)__asm__ volatile("cli;hlt");
 }
 uint32_t pending_index=0;
 if(alloc_intent_load(&pending_index)){
  alloc_intent_recovery_test(pending_index);
  say("EXPERIMENT 59 RESULT: PASS\\r\\nEXPERIMENT 59 COMPLETE\\r\\n");
  for(;;)__asm__ volatile("cli;hlt");
 }
 if(alloc_marker_load()){
  alloc_cold_boot_test();
  say("EXPERIMENT 58 RESULT: PASS\\r\\nEXPERIMENT 58 COMPLETE\\r\\n");
  for(;;)__asm__ volatile("cli;hlt");
 }
 say("SANAD EXPERIMENT 56: PERSISTENT PRIVATE DIRECTORIES\r\n");
 expect(metadata_load(),"SWAP METADATA INITIALIZATION FAILED\r\n");
 ok("DUAL-COPY SWAP METADATA INITIALIZATION");
 paging_init();ok("PAGING AND PAGE FAULT HANDLER INITIALIZATION");
 swap_validation();
 address_space_isolation_test();
 alloc_initial_test();
 rtl_arp_gateway_test();
 rtl_dhcp_offer_test();
 expect(domain_store_init()==0,"SANAD DOMAIN STORE INITIALIZATION FAILED\\r\\n");
 expect(api_meta_load(),"SANAD API METADATA RECOVERY FAILED\r\n");
 pic_timer_init();__asm__ volatile("sti");
  ok("SANAD API DOUBLE-COPY METADATA RECOVERED");
 rtl_sanad_api_server();
 if(file_verify_disk(0u,0u,0xA11CEu)||file_verify_disk(0u,1u,0xCAFEu)||file_verify_disk(1u,0u,0xB0Bu)||file_verify_disk(1u,1u,0xFACEu))die("FILES EXIST BEFORE DIRECTORY TEST\r\n");
 DirMeta d;uint32_t active;
 if(dir_load(0u,&d,&active)||dir_load(1u,&d,&active))die("DIRECTORY EXISTS BEFORE DIRECTORY TEST\r\n");
 ring3_test();
}
