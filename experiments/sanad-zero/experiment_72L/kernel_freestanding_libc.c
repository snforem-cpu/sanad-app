#include <stddef.h>
#include <stdint.h>
void *memset(void *destination,int value,size_t length){
    uint8_t *p=(uint8_t*)destination;
    for(size_t i=0;i<length;i++)p[i]=(uint8_t)value;
    return destination;
}
void *memcpy(void *destination,const void *source,size_t length){
    uint8_t *d=(uint8_t*)destination;const uint8_t *s=(const uint8_t*)source;
    for(size_t i=0;i<length;i++)d[i]=s[i];
    return destination;
}
/* Secure zeroization: volatile stores prevent the compiler from eliding the wipe. */
void explicit_bzero(void *pointer,size_t length){
    volatile unsigned char *p=(volatile unsigned char*)pointer;
    while(length--)*p++=0;
}
int memcmp(const void *left,const void *right,size_t length){
    const uint8_t *a=(const uint8_t*)left,*b=(const uint8_t*)right;
    for(size_t i=0;i<length;i++)if(a[i]!=b[i])return a[i]<b[i]?-1:1;
    return 0;
}
size_t strlen(const char *s){size_t n=0;while(s[n])n++;return n;}
int strcmp(const char *a,const char *b){
    while(*a&&*a==*b){a++;b++;}
    return (unsigned char)*a-(unsigned char)*b;
}
#define KERNEL_HEAP_BYTES 16384u
static uint8_t kernel_heap[KERNEL_HEAP_BYTES] __attribute__((aligned(16)));
static size_t heap_used,heap_allocations,heap_frees;
void *calloc(size_t count,size_t size){
    if(!count||!size||count>SIZE_MAX/size)return 0;
    size_t bytes=count*size;
    bytes=(bytes+15u)&~(size_t)15u;
    if(bytes>KERNEL_HEAP_BYTES-heap_used)return 0;
    void *p=&kernel_heap[heap_used];heap_used+=bytes;heap_allocations++;
    uint8_t *b=(uint8_t*)p;for(size_t i=0;i<bytes;i++)b[i]=0;
    return p;
}
void free(void *pointer){
    if(!pointer)return;
    uintptr_t p=(uintptr_t)pointer,lo=(uintptr_t)kernel_heap,hi=lo+KERNEL_HEAP_BYTES;
    if(p<lo||p>=hi)return;
    heap_frees++;
    if(heap_allocations&&heap_frees>=heap_allocations){
        for(size_t i=0;i<KERNEL_HEAP_BYTES;i++)kernel_heap[i]=0;
        heap_used=0;heap_allocations=0;heap_frees=0;
    }
}

int strncmp(const char *a,const char *b,size_t n){
    for(size_t i=0;i<n;i++){
        unsigned char x=(unsigned char)a[i],y=(unsigned char)b[i];
        if(x!=y)return x<y?-1:1;
        if(!x)return 0;
    }
    return 0;
}
void *__memset_chk(void *destination,int value,size_t length,size_t destination_size){
    if(length>destination_size)__builtin_trap();
    return memset(destination,value,length);
}
void *__memcpy_chk(void *destination,const void *source,size_t length,size_t destination_size){
    if(length>destination_size)__builtin_trap();
    return memcpy(destination,source,length);
}
