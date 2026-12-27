#include "entropy.h"
#include <stdio.h>
int main(void) {
    uint8_t bytes[32];
    int caps=sanad_entropy_capabilities();
    if(caps==SANAD_ENTROPY_NONE) {
        puts("NO HARDWARE RANDOM INSTRUCTION: FAIL-CLOSED");
        return 0;
    }
    if(sanad_entropy_fill(bytes,sizeof(bytes))!=0) return 1;
    unsigned int nonzero=0;
    for(unsigned int i=0;i<sizeof(bytes);i++) nonzero|=bytes[i];
    if(!nonzero) return 1;
    puts("SANAD HARDWARE ENTROPY API: PASS");
    return 0;
}
