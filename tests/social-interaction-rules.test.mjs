import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  assertCanFollow,
  assertCanInteractWithMember,
  filterBlockedContent,
} from "../src/lib/social-interaction-rules.ts";

test("a member cannot follow their own profile", () => {
  assert.throws(
    () => assertCanFollow("u1","u1",false,"لا يمكنك متابعة مساحتك الشخصية.","محظور"),
    /لا يمكنك متابعة مساحتك الشخصية/,
  );
});

test("a mutual block prevents following another member", () => {
  assert.throws(
    () => assertCanFollow("u1","u2",true,"self","لا يمكنك متابعة هذا الحساب بسبب الحظر."),
    /لا يمكنك متابعة هذا الحساب بسبب الحظر/,
  );
});

test("following is allowed when the target is another unblocked member", () => {
  assert.doesNotThrow(() => assertCanFollow("u1","u2",false,"self","blocked"));
});

test("members may interact with their own content without a block lookup", () => {
  assert.doesNotThrow(() => assertCanInteractWithMember("u1","u1",false,"blocked"));
});

test("mutual blocks prevent interactions with another member's content", () => {
  assert.throws(
    () => assertCanInteractWithMember("u1","u2",true,"لا يمكنك التفاعل بسبب الحظر بين الحسابين."),
    /لا يمكنك التفاعل بسبب الحظر بين الحسابين/,
  );
});

test("missing content owner does not create a false block denial", () => {
  assert.doesNotThrow(() => assertCanInteractWithMember("u1","",false,"blocked"));
});

test("blocked content from both directions is hidden from the member", () => {
  const items = [
    { id: "own", ownerId: "me" },
    { id: "visible", ownerId: "friend" },
    { id: "blocked-outgoing", ownerId: "blocked-a" },
    { id: "blocked-incoming", ownerId: "blocked-b" },
  ];
  const visible = filterBlockedContent(items, ["blocked-a","blocked-b"]);
  assert.deepEqual(visible.map(item => item.id), ["own","visible"]);
});

test("blocked content ids are deduplicated without mutating source rows", () => {
  const items = [{ id: "a", ownerId: "blocked" }, { id: "b", ownerId: "ok" }];
  const result = filterBlockedContent(items, ["blocked","blocked"]);
  assert.deepEqual(result.map(item => item.id), ["b"]);
  assert.equal(items.length, 2);
});

test("social and listing adapters use shared block filtering and follow rules", () => {
  const social = readFileSync(fileURLToPath(new URL("../src/lib/social.ts", import.meta.url)), "utf8");
  const interactions = readFileSync(fileURLToPath(new URL("../src/lib/interactions.ts", import.meta.url)), "utf8");
  const listings = readFileSync(fileURLToPath(new URL("../src/lib/listings.ts", import.meta.url)), "utf8");
  const worker = readFileSync(fileURLToPath(new URL("../backend/worker/src/index.js", import.meta.url)), "utf8");
  assert.match(social, /sanadApi\.listSocialPosts/);
  assert.match(social, /sanadApi\.toggleSocialFollow/);
  assert.match(worker, /NOT EXISTS \(SELECT 1 FROM user_blocks b/);
  assert.match(worker, /isBlockedBetween\(store,identity\.uid,ownerId\)/);
  assert.match(interactions, /sanadApi\.toggleInteraction/);
  assert.match(interactions, /sanadApi\.toggleQuestionFollow/);
  assert.match(listings, /sanadApi\.listListings/);
  assert.match(listings, /sanadApi\.deleteListing/);
});
