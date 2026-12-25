#include <stdint.h>
#define COM 0x3F8
#define MAX_NODES 64
#define MAX_HANDLES 16
#define NAME_MAX 23
#define PATH_MAX 127
#define DATA_MAX 256
#define NODE_DIR 1
#define NODE_FILE 2
#define H_READ 1
#define H_WRITE 2

static inline void outb(uint16_t p,uint8_t v){__asm__ volatile("outb %0,%1"::"a"(v),"Nd"(p));}
static inline uint8_t inb(uint16_t p){uint8_t v;__asm__ volatile("inb %1,%0":"=a"(v):"Nd"(p));return v;}
static void say(const char*s){while(*s){while(!(inb(COM+5)&32)){}outb(COM,*s++);}}
static void die(const char*s){say(s);for(;;)__asm__ volatile("cli;hlt");}
static void ok(const char*s){say(s);say(": PASS\r\n");}
static int eq(const char*a,const char*b){while(*a&&*b&&*a==*b){a++;b++;}return *a==*b;}
static uint32_t slen(const char*s){uint32_t n=0;while(s[n])n++;return n;}
static void copy(char*d,const char*s){uint32_t i=0;while(s[i]){d[i]=s[i];i++;}d[i]=0;}
static int valid_name(const char*s){uint32_t n=slen(s);if(!n||n>NAME_MAX||eq(s,".")||eq(s,".."))return 0;for(uint32_t i=0;i<n;i++)if(s[i]=='/'||s[i]=='\\')return 0;return 1;}
typedef struct {uint8_t used,type;int16_t parent;uint16_t generation;uint16_t size;char name[NAME_MAX+1];uint8_t data[DATA_MAX];} Node;
typedef struct {uint8_t used,flags;int16_t node;uint16_t generation;uint16_t offset;} Handle;
static Node nodes[MAX_NODES];
static Handle handles[MAX_HANDLES];
static volatile uint32_t fs_lock=0;
static uint32_t lock_owner=0;
static uint32_t lock_contentions=0;
static int try_lock(uint32_t owner){uint32_t expected=0;uint32_t desired=owner+1;__asm__ volatile("lock; cmpxchgl %2,%1":"+a"(expected),"+m"(fs_lock):"r"(desired):"memory");if(expected!=0)return 0;lock_owner=desired;return 1;}
static void unlock_fs(uint32_t owner){uint32_t expected=owner+1;uint32_t zero=0;if(lock_owner!=expected)die("LOCK OWNERSHIP VIOLATION\\r\\n");__asm__ volatile("lock; cmpxchgl %2,%1":"+a"(expected),"+m"(fs_lock):"r"(zero):"memory");if(expected!=owner+1)die("LOCK RELEASE RACE\\r\\n");lock_owner=0;}
static int find_child(int parent,const char*name){for(int i=1;i<MAX_NODES;i++)if(nodes[i].used&&nodes[i].parent==parent&&eq(nodes[i].name,name))return i;return -1;}
static int add_node(int parent,const char*name,uint8_t type){if(parent<0||parent>=MAX_NODES||!nodes[parent].used||nodes[parent].type!=NODE_DIR||!valid_name(name)||find_child(parent,name)>=0)return -1;for(int i=1;i<MAX_NODES;i++)if(!nodes[i].used){nodes[i].used=1;nodes[i].type=type;nodes[i].parent=(int16_t)parent;nodes[i].generation++;nodes[i].size=0;copy(nodes[i].name,name);return i;}return -1;}
static int resolve(const char*path){uint32_t n=slen(path);if(!n||n>PATH_MAX||path[0]!='/')return -1;if(n==1)return 0;char part[NAME_MAX+1];uint32_t i=1;int cur=0;while(i<n){uint32_t k=0;while(i<n&&path[i]!='/'){if(k>=NAME_MAX)return -1;part[k++]=path[i++];}part[k]=0;if(!k)return -1;cur=find_child(cur,part);if(cur<0)return -1;if(i<n){if(nodes[cur].type!=NODE_DIR)return -1;i++;if(i==n)return -1;}}return cur;}
static int mkdir_path(const char*path){uint32_t n=slen(path);if(!n||n>PATH_MAX||path[0]!='/'||n==1)return -1;char part[NAME_MAX+1];uint32_t i=1;int cur=0;while(i<n){uint32_t k=0;while(i<n&&path[i]!='/'){if(k>=NAME_MAX)return -1;part[k++]=path[i++];}part[k]=0;if(!valid_name(part))return -1;int next=find_child(cur,part);if(next<0){next=add_node(cur,part,NODE_DIR);if(next<0)return -1;}else if(nodes[next].type!=NODE_DIR)return -1;cur=next;if(i<n){i++;if(i==n)return -1;}}return cur;}
static int create_file(const char*path){uint32_t n=slen(path);if(!n||n>PATH_MAX||path[0]!='/'||n==1||path[n-1]=='/')return -1;int slash=-1;for(uint32_t i=1;i<n;i++)if(path[i]=='/')slash=(int)i;char parent[PATH_MAX+1],name[NAME_MAX+1];uint32_t plen=(uint32_t)(slash<0?1:slash);for(uint32_t i=0;i<plen;i++)parent[i]=path[i];parent[plen]=0;copy(name,path+(slash<0?1:slash+1));if(!valid_name(name))return -1;int p=resolve(parent);if(p<0||nodes[p].type!=NODE_DIR)return -1;return add_node(p,name,NODE_FILE);}
static int open_file(const char*path,uint8_t flags){if(!(flags&(H_READ|H_WRITE))||(flags&~(H_READ|H_WRITE)))return -1;int node=resolve(path);if(node<0||nodes[node].type!=NODE_FILE)return -1;for(int i=0;i<MAX_HANDLES;i++)if(!handles[i].used){handles[i].used=1;handles[i].flags=flags;handles[i].node=(int16_t)node;handles[i].generation=nodes[node].generation;handles[i].offset=0;return i;}return -1;}
static int handle_ok(int h,uint8_t flag){return h>=0&&h<MAX_HANDLES&&handles[h].used&&(handles[h].flags&flag)&&handles[h].node>=0&&nodes[handles[h].node].used&&handles[h].generation==nodes[handles[h].node].generation;}
static int write_file(int h,const uint8_t*src,uint32_t len){if(!handle_ok(h,H_WRITE)||len>((uint32_t)DATA_MAX-(uint32_t)handles[h].offset))return -1;Node*n=&nodes[handles[h].node];for(uint32_t i=0;i<len;i++)n->data[handles[h].offset+i]=src[i];handles[h].offset=(uint16_t)(handles[h].offset+len);if(handles[h].offset>n->size)n->size=handles[h].offset;return (int)len;}
static int read_file(int h,uint8_t*dst,uint32_t len){if(!handle_ok(h,H_READ))return -1;Node*n=&nodes[handles[h].node];if(handles[h].offset>n->size||len>((uint32_t)n->size-(uint32_t)handles[h].offset))return -1;for(uint32_t i=0;i<len;i++)dst[i]=n->data[handles[h].offset+i];handles[h].offset=(uint16_t)(handles[h].offset+len);return (int)len;}
static int seek_file(int h,uint32_t pos){if(h<0||h>=MAX_HANDLES||!handles[h].used||pos>DATA_MAX)return -1;handles[h].offset=(uint16_t)pos;return 0;}
static int close_file(int h){if(h<0||h>=MAX_HANDLES||!handles[h].used)return -1;handles[h].used=0;handles[h].node=-1;return 0;}
static void expect(int condition,const char*msg){if(!condition)die(msg);}
void kernel_main(void){
 outb(COM+1,0);outb(COM+3,0x80);outb(COM,3);outb(COM+1,0);outb(COM+3,3);outb(COM+2,0xC7);outb(COM+4,0x0B);
 say("SANAD EXPERIMENT 33: HIERARCHICAL FILES, HANDLES, BOUNDS AND LOCKS\r\n");
 nodes[0].used=1;nodes[0].type=NODE_DIR;nodes[0].parent=-1;copy(nodes[0].name,"/");
 int d=mkdir_path("/users/42/photos");expect(d>=0&&resolve("/users/42/photos")==d,"NESTED DIRECTORY RESOLUTION FAILED\r\n");ok("NESTED DIRECTORY CREATE AND RESOLVE");
 expect(mkdir_path("/users/42/photos")==d,"IDEMPOTENT DIRECTORY CREATE FAILED\r\n");
 int f=create_file("/users/42/profile.txt");expect(f>=0&&resolve("/users/42/profile.txt")==f,"FILE CREATE/LOOKUP FAILED\r\n");expect(create_file("/users/42/profile.txt")==-1,"DUPLICATE FILE ACCEPTED\r\n");expect(mkdir_path("/users/42/profile.txt/child")==-1,"FILE/DIRECTORY TYPE CHECK FAILED\r\n");expect(resolve("/users/42/profile.txt/child")==-1,"FILE USED AS DIRECTORY ACCEPTED\r\n");ok("FILE CREATE, LOOKUP AND DUPLICATE REJECTION");
 int h=open_file("/users/42/profile.txt",H_READ|H_WRITE);expect(h>=0,"OPEN FAILED\r\n");const uint8_t msg[]="SANAD-NESTED-FS";expect(write_file(h,msg,sizeof(msg)-1)==(int)(sizeof(msg)-1),"WRITE FAILED\r\n");expect(seek_file(h,0)==0,"SEEK FAILED\r\n");uint8_t out[32];expect(read_file(h,out,sizeof(msg)-1)==(int)(sizeof(msg)-1),"READ FAILED\r\n");for(uint32_t i=0;i<sizeof(msg)-1;i++)expect(out[i]==msg[i],"READ CONTENT MISMATCH\r\n");ok("FILE HANDLE READ/WRITE/SEEK");
 expect(write_file(h,msg,DATA_MAX)==-1,"WRITE BOUNDS NOT ENFORCED\r\n");expect(seek_file(h,DATA_MAX+1)==-1,"SEEK BOUNDS NOT ENFORCED\r\n");expect(close_file(h)==0&&close_file(h)==-1,"CLOSED HANDLE REUSED\r\n");expect(read_file(h,out,1)==-1,"STALE HANDLE ACCEPTED\r\n");ok("BOUNDS, CLOSE AND STALE HANDLE REJECTION");
 expect(resolve("/users//42")==-1&&resolve("/users/42/")==-1&&resolve("users/42")==-1,"MALFORMED PATH ACCEPTED\r\n");expect(resolve("/users/42/photos/missing")==-1,"MISSING PATH ACCEPTED\r\n");ok("PATH VALIDATION AND MISSING-ENTRY REJECTION");
 int h1=open_file("/users/42/profile.txt",H_WRITE);int h2=open_file("/users/42/profile.txt",H_WRITE);expect(h1>=0&&h2>=0&&h1!=h2,"INDEPENDENT HANDLES FAILED\r\n");expect(seek_file(h1,0)==0&&seek_file(h2,4)==0,"INDEPENDENT OFFSETS FAILED\r\n");expect(write_file(h1,(const uint8_t*)"AB",2)==2&&write_file(h2,(const uint8_t*)"XY",2)==2,"INTERLEAVED HANDLE WRITE FAILED\r\n");expect(close_file(h1)==0&&close_file(h2)==0,"HANDLE CLOSE FAILED\r\n");ok("INDEPENDENT HANDLES AND INTERLEAVED ACCESS");
 expect(try_lock(1),"LOCK ACQUIRE FAILED\r\n");expect(!try_lock(2),"LOCK ALLOWED SIMULTANEOUS OWNER\r\n");lock_contentions++;expect(lock_owner==2&&fs_lock==2,"LOCK OWNER CORRUPTED\r\n");unlock_fs(1);expect(try_lock(2),"LOCK DID NOT RELEASE\r\n");expect(lock_owner==3&&fs_lock==3,"SECOND LOCK OWNER TOKEN INVALID\r\n");unlock_fs(2);expect(lock_contentions==1,"LOCK CONTENTION COUNTER FAILED\r\n");ok("ATOMIC LOCK EXCLUSION AND RELEASE");
 expect(try_lock(7),"FINAL LOCK ACQUIRE FAILED\r\n");expect(!try_lock(8),"FINAL LOCK EXCLUSION FAILED\r\n");expect(fs_lock==8&&lock_owner==8,"FAILED CONTENDER OVERWROTE FINAL LOCK\r\n");unlock_fs(7);expect(!fs_lock&&lock_owner==0,"LOCK LEAK DETECTED\r\n");ok("LOCK STATE CLEANUP");
 say("EXPERIMENT 33 RESULT: PASS\r\n");die("EXPERIMENT 33 COMPLETE\r\n");
}
