import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  MAX_MESSAGE_LENGTH,
  normalizeMessageBody,
  isValidMessageBody,
  getConversationParticipants,
  sortParticipantPair,
  validateDirectTarget,
  validateListingConversationTarget,
  canMarkDelivered,
} from "../functions/_shared/message-push/rules.js";

test("message body normalization trims surrounding whitespace", () => {
  assert.equal(normalizeMessageBody("  مرحباً  "), "مرحباً");
});

test("message body accepts one through 3000 characters", () => {
  assert.equal(isValidMessageBody("x"), true);
  assert.equal(isValidMessageBody("x".repeat(MAX_MESSAGE_LENGTH)), true);
  assert.equal(isValidMessageBody(""), false);
  assert.equal(isValidMessageBody("x".repeat(MAX_MESSAGE_LENGTH + 1)), false);
  assert.equal(isValidMessageBody(null), false);
});

test("conversation participant array is the authoritative membership list", () => {
  assert.deepEqual(
    getConversationParticipants({ participantIds: ["a","b"], participantOneId: "x", participantTwoId: "y" }),
    ["a","b"],
  );
});

test("conversation participants fall back to legacy participant columns", () => {
  assert.deepEqual(getConversationParticipants({ participantOneId: "a", participantTwoId: "b" }), ["a","b"]);
  assert.deepEqual(getConversationParticipants({ participantOneId: "a" }), ["a"]);
  assert.deepEqual(getConversationParticipants({}), []);
});

test("direct conversation target must exist and cannot be the actor", () => {
  assert.equal(validateDirectTarget("a",""), "recipient-required");
  assert.equal(validateDirectTarget("a","a"), "cannot-contact-self");
  assert.equal(validateDirectTarget("a","b"), null);
});

test("listing conversation rejects missing owner and self-contact", () => {
  assert.equal(validateListingConversationTarget("a","", "offer"), "cannot-contact-self");
  assert.equal(validateListingConversationTarget("a","a", "offer"), "cannot-contact-self");
  assert.equal(validateListingConversationTarget("a","b", "offer"), null);
});

test("private conversation cannot start from a question", () => {
  assert.equal(validateListingConversationTarget("a","b","question"), "private-messaging-not-available-for-questions");
});

test("direct participant pair is stable regardless of call order", () => {
  assert.deepEqual(sortParticipantPair("user-z","user-a"), ["user-a","user-z"]);
  assert.deepEqual(sortParticipantPair("user-a","user-z"), ["user-a","user-z"]);
});

test("only the other participant may mark a message delivered", () => {
  const participants = ["sender","recipient"];
  assert.equal(canMarkDelivered("recipient","sender",participants), true);
  assert.equal(canMarkDelivered("sender","sender",participants), false);
  assert.equal(canMarkDelivered("stranger","sender",participants), false);
});

test("delivery receipts reject malformed participant lists", () => {
  assert.equal(canMarkDelivered("recipient","sender",null), false);
  assert.equal(canMarkDelivered("recipient","sender",[]), false);
});

test("message-push dispatcher routes mark-read and mark-delivered into the authenticated action handler", () => {
  const source = readFileSync(fileURLToPath(new URL("../legacy/appwrite-functions/message-push/index.js", import.meta.url)), "utf8");
  assert.match(source, /\["start-conversation", "start-direct-conversation", "send-message", "mark-delivered", "mark-read"\]\.includes\(message\?\.action\)/);
});

test("both direct and listing conversations use canonical participant order and indexed lookup", () => {
  const source = readFileSync(fileURLToPath(new URL("../legacy/appwrite-functions/message-push/index.js", import.meta.url)), "utf8");
  assert.match(source, /sortParticipantPair\(actorId, targetId\)/);
  assert.match(source, /sortParticipantPair\(actorId, ownerId\)/);
  assert.match(source, /Query\.equal\("participantOneId", \[firstId\]\)/);
  assert.match(source, /Query\.equal\("participantTwoId", \[secondId\]\)/);
});
