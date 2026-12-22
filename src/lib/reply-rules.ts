export function normalizeReplyBody(body: string): string {
  const cleanBody = body.trim();
  if (cleanBody.length < 2 || cleanBody.length > 2000) {
    throw new Error("Reply must be between 2 and 2000 characters.");
  }
  return cleanBody;
}

export function assertQuestionReplyTarget(postType?: string): void {
  if (postType !== "question") {
    throw new Error("Replies can only be added to community questions.");
  }
}

export function sortRepliesChronologically<T extends { createdAt: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}
