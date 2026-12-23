export type UsernameOwner = { userId: string };

export function normalizeUsername(value: string): string {
  return value.trim().replace(/^@+/, "").toLowerCase();
}

export function validateUsername(value: string): boolean {
  return /^[a-z][a-z0-9_]{2,23}$/.test(value);
}

export function isUsernameAvailableForUser(
  currentRows: UsernameOwner[],
  aliasRows: UsernameOwner[],
  currentUserId: string,
): boolean {
  return !currentRows.some(row => row.userId !== currentUserId)
    && !aliasRows.some(row => row.userId !== currentUserId);
}
