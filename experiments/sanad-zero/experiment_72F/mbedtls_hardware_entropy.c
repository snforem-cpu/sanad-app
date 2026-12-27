#include <stddef.h>
#include <mbedtls/entropy.h>
#include "../experiment_72D/entropy.h"
int mbedtls_hardware_poll(void *data,unsigned char *output,size_t len,size_t *olen){
    (void)data;
    if(olen)*olen=0;
    if(!output||!len||!olen)return MBEDTLS_ERR_ENTROPY_SOURCE_FAILED;
    if(sanad_entropy_fill(output,len)!=0)return MBEDTLS_ERR_ENTROPY_SOURCE_FAILED;
    *olen=len;
    return 0;
}
