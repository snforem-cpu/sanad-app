export const SUPPORT_STATUSES = ["new", "in_progress", "waiting_user", "resolved", "closed"];
export const SUPPORT_CATEGORIES = ["report", "complaint", "technical", "suggestion"];

export function isSupportStatus(status) {
  return SUPPORT_STATUSES.includes(status);
}

export function validateSupportTicketInput(category, subject, details) {
  if (!SUPPORT_CATEGORIES.includes(category)) return "invalid-ticket";
  if (subject.length < 3 || subject.length > 180) return "invalid-ticket";
  if (details.length < 10 || details.length > 4000) return "invalid-ticket";
  return null;
}

export function isValidSupportMessageBody(body) {
  return typeof body === "string" && body.length >= 1 && body.length <= 4000;
}

export function hasActiveDuplicateReport(rows) {
  return rows.some(row => !["resolved", "closed"].includes(row.status));
}
