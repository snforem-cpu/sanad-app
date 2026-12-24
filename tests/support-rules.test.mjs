import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  SUPPORT_STATUSES,
  SUPPORT_CATEGORIES,
  isSupportStatus,
  validateSupportTicketInput,
  isValidSupportMessageBody,
  hasActiveDuplicateReport,
} from "../functions/_shared/message-push/support-rules.js";

test("support lifecycle accepts exactly the five declared ticket statuses", () => {
  for (const status of SUPPORT_STATUSES) assert.equal(isSupportStatus(status), true);
  for (const status of ["open","waiting","deleted",""]) assert.equal(isSupportStatus(status), false);
});

test("support ticket accepts all declared categories with valid fields", () => {
  for (const category of SUPPORT_CATEGORIES) {
    assert.equal(validateSupportTicketInput(category, "عنوان صالح", "تفاصيل كافية لإرسال التذكرة."), null);
  }
});

test("support ticket rejects unknown categories", () => {
  assert.equal(validateSupportTicketInput("unknown", "عنوان صالح", "تفاصيل كافية لإرسال التذكرة."), "invalid-ticket");
});

test("support subject enforces the three to 180 character range", () => {
  assert.equal(validateSupportTicketInput("technical", "ab", "تفاصيل كافية لإرسال التذكرة."), "invalid-ticket");
  assert.equal(validateSupportTicketInput("technical", "x".repeat(181), "تفاصيل كافية لإرسال التذكرة."), "invalid-ticket");
  assert.equal(validateSupportTicketInput("technical", "abc", "تفاصيل كافية لإرسال التذكرة."), null);
  assert.equal(validateSupportTicketInput("technical", "x".repeat(180), "تفاصيل كافية لإرسال التذكرة."), null);
});

test("support details enforce the ten to 4000 character range", () => {
  assert.equal(validateSupportTicketInput("technical", "عنوان صالح", "x".repeat(9)), "invalid-ticket");
  assert.equal(validateSupportTicketInput("technical", "عنوان صالح", "x".repeat(4001)), "invalid-ticket");
  assert.equal(validateSupportTicketInput("technical", "عنوان صالح", "x".repeat(10)), null);
  assert.equal(validateSupportTicketInput("technical", "عنوان صالح", "x".repeat(4000)), null);
});

test("support replies accept one through 4000 characters", () => {
  assert.equal(isValidSupportMessageBody("x"), true);
  assert.equal(isValidSupportMessageBody("x".repeat(4000)), true);
  assert.equal(isValidSupportMessageBody(""), false);
  assert.equal(isValidSupportMessageBody("x".repeat(4001)), false);
  assert.equal(isValidSupportMessageBody(null), false);
});

test("duplicate reports remain blocked until the previous ticket is resolved or closed", () => {
  assert.equal(hasActiveDuplicateReport([{ status: "new" }]), true);
  assert.equal(hasActiveDuplicateReport([{ status: "in_progress" }]), true);
  assert.equal(hasActiveDuplicateReport([{ status: "waiting_user" }]), true);
  assert.equal(hasActiveDuplicateReport([{ status: "resolved" }]), false);
  assert.equal(hasActiveDuplicateReport([{ status: "closed" }]), false);
  assert.equal(hasActiveDuplicateReport([]), false);
});

test("message-push handler uses the shared support validation rules", () => {
  const source = readFileSync(fileURLToPath(new URL("../legacy/appwrite-functions/message-push/index.js", import.meta.url)), "utf8");
  assert.match(source, /validateSupportTicketInput\(category, subject, details\)/);
  assert.match(source, /isValidSupportMessageBody\(body\)/);
  assert.match(source, /hasActiveDuplicateReport\(prior\.rows\)/);
  assert.match(source, /isSupportStatus\(status\)/);
});

test("support ticket numbers use an explicit cryptographic random source", () => {
  const source = readFileSync(fileURLToPath(new URL("../legacy/appwrite-functions/message-push/index.js", import.meta.url)), "utf8");
  assert.match(source, /import \{ randomBytes \} from "node:crypto"/);
  assert.match(source, /randomBytes\(2\)\.toString\("hex"\)/);
  assert.doesNotMatch(source, /crypto\.randomBytes/);
});
