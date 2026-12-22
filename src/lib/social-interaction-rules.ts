export function assertCanFollow(
  actorId: string,
  ownerId: string,
  isBlocked: boolean,
  selfMessage: string,
  blockedMessage: string,
): void {
  if (actorId === ownerId) throw new Error(selfMessage);
  if (isBlocked) throw new Error(blockedMessage);
}

export function assertCanInteractWithMember(
  actorId: string,
  ownerId: string,
  isBlocked: boolean,
  blockedMessage: string,
): void {
  if (ownerId && ownerId !== actorId && isBlocked) throw new Error(blockedMessage);
}

export function filterBlockedContent<T extends { ownerId: string }>(
  items: T[],
  blockedUserIds: string[],
): T[] {
  const blocked = new Set(blockedUserIds);
  return items.filter(item => !blocked.has(item.ownerId));
}
