#include "sanad_identity.h"
#include <stdio.h>
#include <string.h>
static int deterministic_random(void *ctx, unsigned char *out, size_t length) {
    uint8_t *counter = (uint8_t *)ctx;
    for (size_t i = 0; i < length; ++i) out[i] = (uint8_t)(*counter + i + 1u);
    *counter = (uint8_t)(*counter + 17u);
    return 0;
}
static int failing_random(void *ctx, unsigned char *out, size_t length) {
    (void)ctx; (void)out; (void)length; return -1;
}
static int failures;
static void require(int condition, const char *message) {
    if (!condition) { fprintf(stderr, "FAIL: %s\\n", message); ++failures; return; }
    printf("PASS: %s\\n", message);
}
int main(void) {
    static const uint8_t expected[32] = {
        0x12,0x0f,0xb6,0xcf,0xfc,0xf8,0xb3,0x2c,0x43,0xe7,0x22,0x52,0x56,0xc4,0xf8,0x37,
        0xa8,0x65,0x48,0xc9,0x2c,0xcc,0x35,0x48,0x08,0x05,0x98,0x7c,0xb7,0x0b,0xe1,0x7b
    };
    uint8_t derived[32], random_state=7, bad_state=9, wrong_token[32]={0};
    sanad_user_record user;
    sanad_session_record session;
    const uint8_t password[]="correct horse battery staple";
    require(sanad_password_derive((const uint8_t*)"password",8,
            (const uint8_t*)"salt\0\0\0\0\0\0\0\0\0\0\0\0",1,derived)==0 &&
            memcmp(derived,expected,sizeof(expected))==0,
            "PBKDF2-HMAC-SHA256 published password/salt known-answer vector");
    require(sanad_username_valid("sudan_user7") &&
            !sanad_username_valid("Bad Name") && !sanad_username_valid("ab"),
            "username allowlist and length validation");
    require(!sanad_password_valid("short") &&
            sanad_password_valid("long-enough-passphrase"),
            "minimum password length validation");
    require(sanad_user_create(&user,42,"sudan_user7",password,
            sizeof(password)-1,deterministic_random,&random_state)==0,
            "user record creation with generated salt");
    require(sanad_user_verify(&user,password,sizeof(password)-1),
            "correct password verification");
    require(!sanad_user_verify(&user,(const uint8_t*)"incorrect password",18),
            "incorrect password rejection");
    require(sanad_user_create(&user,43,"another_user",password,
            sizeof(password)-1,failing_random,&bad_state)!=0 && user.user_id==0,
            "random-source failure clears account and fails closed");
    require(sanad_session_create(&session,42,5000,deterministic_random,
            &random_state)==0,"cryptographically-random session token creation interface");
    require(sanad_session_authorize(&session,session.token,42,4000),
            "session token and resource ownership accepted");
    require(!sanad_session_authorize(&session,session.token,99,4000),
            "cross-user resource access rejected");
    require(!sanad_session_authorize(&session,wrong_token,42,4000),
            "invalid session token rejected");
    require(!sanad_session_authorize(&session,session.token,42,5000),
            "expired session rejected");
    if (failures) { fprintf(stderr, "SANAD IDENTITY FOUNDATION TESTS: FAIL (%d)\\n", failures); return 1; }
    puts("SANAD IDENTITY FOUNDATION TESTS: PASS");
    return 0;
}
