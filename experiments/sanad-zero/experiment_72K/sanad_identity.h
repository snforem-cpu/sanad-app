#ifndef SANAD_IDENTITY_H
#define SANAD_IDENTITY_H
#include <stddef.h>
#include <stdint.h>
#define SANAD_USERNAME_MAX 31u
#define SANAD_PASSWORD_MIN 12u
#define SANAD_PASSWORD_MAX 128u
#define SANAD_PASSWORD_SALT_BYTES 16u
#define SANAD_PASSWORD_HASH_BYTES 32u
#define SANAD_SESSION_TOKEN_BYTES 32u
#define SANAD_PASSWORD_ITERATIONS 210000u
typedef int (*sanad_random_fn)(void *ctx, unsigned char *out, size_t length);
int sanad_identity_hardware_random(void *ctx, unsigned char *out, size_t length);
typedef struct {
    uint32_t user_id;
    char username[SANAD_USERNAME_MAX + 1u];
    uint8_t salt[SANAD_PASSWORD_SALT_BYTES];
    uint8_t password_hash[SANAD_PASSWORD_HASH_BYTES];
    uint32_t flags;
} sanad_user_record;
typedef struct {
    uint32_t user_id;
    uint64_t expires_at;
    uint8_t token[SANAD_SESSION_TOKEN_BYTES];
} sanad_session_record;
int sanad_username_valid(const char *username);
int sanad_password_valid(const char *password);
int sanad_password_derive(const uint8_t *password, size_t password_length,
                          const uint8_t *salt, size_t salt_length,
                          uint32_t iterations,
                          uint8_t output[SANAD_PASSWORD_HASH_BYTES]);
int sanad_user_create(sanad_user_record *user, uint32_t user_id,
                      const char *username, const uint8_t *password,
                      size_t password_length, sanad_random_fn random,
                      void *random_context);
int sanad_user_verify(const sanad_user_record *user, const uint8_t *password,
                      size_t password_length);
int sanad_session_create(sanad_session_record *session, uint32_t user_id,
                         uint64_t expires_at, sanad_random_fn random,
                         void *random_context);
int sanad_session_authorize(const sanad_session_record *session,
                            const uint8_t token[SANAD_SESSION_TOKEN_BYTES],
                            uint32_t resource_owner_id, uint64_t now);
#endif
