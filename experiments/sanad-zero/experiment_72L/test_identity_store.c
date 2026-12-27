#include "sanad_identity_store.h"
#include <stdio.h>
#include <string.h>
static uint8_t disk[3072+SANAD_STORE_MAX_USERS][512];
static uint8_t rng=11;
static int rd(void *ctx,uint32_t lba,uint8_t out[512]){(void)ctx;if(lba>=3072+SANAD_STORE_MAX_USERS)return -1;memcpy(out,disk[lba],512);return 0;}
static int wr(void *ctx,uint32_t lba,const uint8_t in[512]){(void)ctx;if(lba>=3072+SANAD_STORE_MAX_USERS)return -1;memcpy(disk[lba],in,512);return 0;}
static int random_bytes(void *ctx,unsigned char *out,size_t n){uint8_t *v=ctx;for(size_t i=0;i<n;i++)out[i]=(uint8_t)(*v+i+1u);*v=(uint8_t)(*v+29u);return 0;}
static int failures;
static void check(int ok,const char *s){printf("%s: %s\n",ok?"PASS":"FAIL",s);if(!ok)failures++;}
int main(void){
    sanad_identity_store store,rebooted;uint32_t id=0,login_id=0;
    const uint8_t pass[]="a-long-secure-passphrase";
    const uint8_t wrong[]="this-is-the-wrong-password";
    check(sanad_identity_store_open(&store,0,rd,wr,random_bytes,&rng)==0,"initialize double-copy ATA identity metadata");
    check(sanad_identity_store_register(&store,"sudan_user",pass,sizeof(pass)-1,&id)==0&&id==1,"register account with salted PBKDF2 hash");
    check(sanad_identity_store_register(&store,"sudan_user",pass,sizeof(pass)-1,0)==-3,"reject duplicate username");
    check(sanad_identity_store_login(&store,"sudan_user",pass,sizeof(pass)-1,&login_id)==0&&login_id==id,"login accepts correct password");
    check(sanad_identity_store_login(&store,"sudan_user",wrong,sizeof(wrong)-1,0)!=0,"login rejects incorrect password");
    check(sanad_identity_store_open(&rebooted,0,rd,wr,random_bytes,&rng)==0,"recover identity metadata after simulated cold reboot");
    login_id=0;
    check(sanad_identity_store_login(&rebooted,"sudan_user",pass,sizeof(pass)-1,&login_id)==0&&login_id==id,"persisted account remains verifiable after reboot");
    check(sanad_identity_store_register(&rebooted,"second_user",pass,sizeof(pass)-1,&login_id)==0&&login_id==2,"allocate next stable user ID after reboot");
    check(sanad_identity_store_login(&rebooted,"missing_user",pass,sizeof(pass)-1,0)!=0,"unknown account rejected");
    if(failures){printf("SANAD ATA IDENTITY STORE TESTS: FAIL (%d)\n",failures);return 1;}
    puts("SANAD ATA IDENTITY STORE TESTS: PASS");return 0;
}
