#include "sanad_identity.h"
#include <mbedtls/md.h>
#include <mbedtls/pkcs5.h>
static void secure_zero(void *memory, size_t length) {
    volatile uint8_t *p = (volatile uint8_t *)memory;
    while (length--) *p++ = 0;
}
static int constant_time_equal(const uint8_t *a, const uint8_t *b, size_t n) {
    uint8_t difference = 0;
    for (size_t i = 0; i < n; ++i) difference |= (uint8_t)(a[i] ^ b[i]);
    return difference == 0;
}
static size_t bounded_length(const char *value, size_t maximum) {
    size_t n = 0;
    if (!value) return maximum + 1u;
    while (n <= maximum && value[n]) ++n;
    return n;
}
int sanad_username_valid(const char *username) {
    size_t n = bounded_length(username, SANAD_USERNAME_MAX);
    if (n < 3u || n > SANAD_USERNAME_MAX) return 0;
    for (size_t i = 0; i < n; ++i) {
        char c = username[i];
        if (!((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_'))
            return 0;
    }
    return 1;
}
int sanad_password_valid(const char *password) {
    size_t n = bounded_length(password, SANAD_PASSWORD_MAX);
    return n >= SANAD_PASSWORD_MIN && n <= SANAD_PASSWORD_MAX;
}
int sanad_password_derive(const uint8_t *password, size_t password_length,
                          const uint8_t *salt, size_t salt_length,
                          uint32_t iterations,
                          uint8_t output[SANAD_PASSWORD_HASH_BYTES]) {
    const mbedtls_md_info_t *info;
    mbedtls_md_context_t context;
    int rc;
    if (!password || !salt || !salt_length || salt_length > 64u || !output || !password_length ||
        password_length > SANAD_PASSWORD_MAX || !iterations) return -1;
    info = mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
    if (!info) return -2;
    mbedtls_md_init(&context);
    rc = mbedtls_md_setup(&context, info, 1);
    if (rc == 0)
        rc = mbedtls_pkcs5_pbkdf2_hmac(&context, password, password_length,
                                      salt, salt_length,
                                      iterations, SANAD_PASSWORD_HASH_BYTES,
                                      output);
    mbedtls_md_free(&context);
    if (rc != 0) secure_zero(output, SANAD_PASSWORD_HASH_BYTES);
    return rc;
}
int sanad_user_create(sanad_user_record *user, uint32_t user_id,
                      const char *username, const uint8_t *password,
                      size_t password_length, sanad_random_fn random,
                      void *random_context) {
    size_t name_length;
    if (!user || !user_id || !sanad_username_valid(username) || !password ||
        password_length < SANAD_PASSWORD_MIN ||
        password_length > SANAD_PASSWORD_MAX || !random) return -1;
    name_length = bounded_length(username, SANAD_USERNAME_MAX);
    secure_zero(user, sizeof(*user));
    user->user_id = user_id;
    for (size_t i = 0; i < name_length; ++i) user->username[i] = username[i];
    if (random(random_context, user->salt, sizeof(user->salt)) != 0) {
        secure_zero(user, sizeof(*user));
        return -2;
    }
    if (sanad_password_derive(password, password_length, user->salt, sizeof(user->salt),
                              SANAD_PASSWORD_ITERATIONS,
                              user->password_hash) != 0) {
        secure_zero(user, sizeof(*user));
        return -3;
    }
    user->flags = 1u;
    return 0;
}
int sanad_user_verify(const sanad_user_record *user, const uint8_t *password,
                      size_t password_length) {
    uint8_t candidate[SANAD_PASSWORD_HASH_BYTES];
    int rc;
    if (!user || !user->user_id || !(user->flags & 1u) || !password ||
        !password_length || password_length > SANAD_PASSWORD_MAX) return 0;
    rc = sanad_password_derive(password, password_length, user->salt, sizeof(user->salt),
                               SANAD_PASSWORD_ITERATIONS, candidate);
    if (rc != 0) return 0;
    rc = constant_time_equal(candidate, user->password_hash, sizeof(candidate));
    secure_zero(candidate, sizeof(candidate));
    return rc;
}
int sanad_session_create(sanad_session_record *session, uint32_t user_id,
                         uint64_t expires_at, sanad_random_fn random,
                         void *random_context) {
    if (!session || !user_id || !expires_at || !random) return -1;
    secure_zero(session, sizeof(*session));
    if (random(random_context, session->token, sizeof(session->token)) != 0) {
        secure_zero(session, sizeof(*session));
        return -2;
    }
    session->user_id = user_id;
    session->expires_at = expires_at;
    return 0;
}
int sanad_session_authorize(const sanad_session_record *session,
                            const uint8_t token[SANAD_SESSION_TOKEN_BYTES],
                            uint32_t resource_owner_id, uint64_t now) {
    if (!session || !token || !session->user_id || !resource_owner_id ||
        now >= session->expires_at || session->user_id != resource_owner_id)
        return 0;
    return constant_time_equal(session->token, token, SANAD_SESSION_TOKEN_BYTES);
}
