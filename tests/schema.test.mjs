import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const schemaPath = new URL("../backend/migrations/0001_initial.sql", import.meta.url);
const internalSchemaPath = new URL("../backend/migrations/0002_internal_reliability.sql", import.meta.url);
const sql = readFileSync(fileURLToPath(schemaPath), "utf8");
const internalSql = readFileSync(fileURLToPath(internalSchemaPath), "utf8");
const expectedTables = [
  "listings", "replies", "interactions", "question_followers",
  "conversations", "messages", "user_presence", "reports", "user_blocks",
  "collaborations", "reviews", "notifications", "social_posts", "social_follows",
  "social_reactions", "social_comments", "user_profiles", "username_aliases",
  "feed_events", "support_tickets", "support_messages", "support_events",
];

function database() {
  const db = new DatabaseSync(":memory:");
  db.exec(sql);
  db.exec(internalSql);
  return db;
}

test("portable SQL migration creates all 22 domain tables", () => {
  const db = database();
  const actual = db.prepare(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
  ).all().map(row => row.name);
  const domainTables = actual.filter(name => expectedTables.includes(name));
  assert.deepEqual(domainTables, [...expectedTables].sort());
  for (const name of ["schema_migrations","username_reservations","notification_outbox","api_rate_limits","idempotency_keys","media_upload_intents","push_subscriptions","background_jobs"]) {
    assert.ok(actual.includes(name), `missing internal table: ${name}`);
  }
  db.close();
});

test("initial SQL migration is idempotent", () => {
  const db = database();
  assert.doesNotThrow(() => { db.exec(sql); db.exec(internalSql); });
  db.close();
});

test("interaction, question-follow, follow and reaction uniqueness is enforced", () => {
  const db = database();
  db.prepare("INSERT INTO interactions(id,target_type,target_id,user_id,reaction_type) VALUES(?,?,?,?,?)").run("i1","listing","l1","u1","like");
  assert.throws(() => db.prepare("INSERT INTO interactions(id,target_type,target_id,user_id,reaction_type) VALUES(?,?,?,?,?)").run("i2","listing","l1","u1","like"), /UNIQUE constraint failed/);
  db.prepare("INSERT INTO question_followers(id,listing_id,user_id) VALUES(?,?,?)").run("q1","l1","u1");
  assert.throws(() => db.prepare("INSERT INTO question_followers(id,listing_id,user_id) VALUES(?,?,?)").run("q2","l1","u1"), /UNIQUE constraint failed/);
  db.prepare("INSERT INTO social_follows(id,owner_id,follower_id,created_at_value) VALUES(?,?,?,?)").run("f1","u2","u1","2026-12-22T00:00:00.000Z");
  assert.throws(() => db.prepare("INSERT INTO social_follows(id,owner_id,follower_id,created_at_value) VALUES(?,?,?,?)").run("f2","u2","u1","2026-12-22T00:00:00.000Z"), /UNIQUE constraint failed/);
  db.prepare("INSERT INTO social_reactions(id,post_id,user_id) VALUES(?,?,?)").run("r1","p1","u1");
  assert.throws(() => db.prepare("INSERT INTO social_reactions(id,post_id,user_id) VALUES(?,?,?)").run("r2","p1","u1"), /UNIQUE constraint failed/);
  db.close();
});

test("username, historical alias, presence and block uniqueness are enforced", () => {
  const db = database();
  db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name) VALUES(?,?,?,?)").run("u1","u1","member_one","Member One");
  assert.throws(() => db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name) VALUES(?,?,?,?)").run("u2","u2","MEMBER_ONE","Member Two"), /UNIQUE constraint failed/);
  db.prepare("INSERT INTO username_aliases(id,username,user_id,created_at_value) VALUES(?,?,?,?)").run("a1","old_name","u1","2026-12-22T00:00:00.000Z");
  assert.throws(() => db.prepare("INSERT INTO username_aliases(id,username,user_id,created_at_value) VALUES(?,?,?,?)").run("a2","OLD_NAME","u2","2026-12-22T00:00:00.000Z"), /UNIQUE constraint failed/);
  db.prepare("INSERT INTO user_presence(id,user_id,last_seen_at) VALUES(?,?,?)").run("u1","u1","2026-12-22T00:00:00.000Z");
  assert.throws(() => db.prepare("INSERT INTO user_presence(id,user_id,last_seen_at) VALUES(?,?,?)").run("u2","u1","2026-12-22T00:00:00.000Z"), /UNIQUE constraint failed/);
  db.prepare("INSERT INTO user_blocks(id,blocker_id,blocked_id,created_at_value) VALUES(?,?,?,?)").run("b1","u1","u2","2026-12-22T00:00:00.000Z");
  assert.throws(() => db.prepare("INSERT INTO user_blocks(id,blocker_id,blocked_id,created_at_value) VALUES(?,?,?,?)").run("b2","u1","u2","2026-12-22T00:00:00.000Z"), /UNIQUE constraint failed/);
  db.close();
});

test("review and active-collaboration lifecycle constraints are enforced", () => {
  const db = database();
  const collaboration = db.prepare("INSERT INTO collaborations(id,listing_id,listing_title,requester_id,owner_id,status,started_at,updated_at_value) VALUES(?,?,?,?,?,?,?,?)");
  collaboration.run("c1","l1","Offer","u1","u2","proposed","2026-12-22T00:00:00.000Z","2026-12-22T00:00:00.000Z");
  assert.throws(() => collaboration.run("c2","l1","Offer","u1","u2","in_progress","2026-12-22T00:00:00.000Z","2026-12-22T00:00:00.000Z"), /UNIQUE constraint failed/);
  db.prepare("INSERT INTO reviews(id,collaboration_id,reviewer_id,reviewed_user_id,rating,created_at_value) VALUES(?,?,?,?,?,?)").run("rv1","c1","u1","u2",5,"2026-12-22T00:00:00.000Z");
  assert.throws(() => db.prepare("INSERT INTO reviews(id,collaboration_id,reviewer_id,reviewed_user_id,rating,created_at_value) VALUES(?,?,?,?,?,?)").run("rv2","c1","u1","u2",4,"2026-12-22T00:00:00.000Z"), /UNIQUE constraint failed/);
  assert.throws(() => db.prepare("INSERT INTO reviews(id,collaboration_id,reviewer_id,reviewed_user_id,rating,created_at_value) VALUES(?,?,?,?,?,?)").run("rv3","c1","u3","u2",6,"2026-12-22T00:00:00.000Z"), /CHECK constraint failed/);
  db.close();
});

test("JSON media and array fields default to valid empty arrays", () => {
  const db = database();
  db.prepare("INSERT INTO social_posts(id,owner_id,owner_name,created_at_value) VALUES(?,?,?,?)").run("p1","u1","Member","2026-12-22T00:00:00.000Z");
  const post = db.prepare("SELECT media_keys_json,media_id,media_type FROM social_posts WHERE id='p1'").get();
  assert.equal(post.media_keys_json, "[]");
  assert.equal(post.media_id, "");
  assert.equal(post.media_type, "");
  db.prepare("INSERT INTO listings(id,owner_id,kind,title,description,category,city,remote,availability,terms,created_at_value) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run("l1","u1","request","Help","Details","Community","Khartoum",0,"Any","Volunteer","2026-12-22T00:00:00.000Z");
  assert.equal(db.prepare("SELECT skills_json FROM listings WHERE id='l1'").get().skills_json, "[]");
  assert.throws(() => db.prepare("INSERT INTO social_posts(id,owner_id,owner_name,media_keys_json,created_at_value) VALUES(?,?,?,?,?)").run("p2","u1","Member","not-json","2026-12-22T00:00:00.000Z"), /CHECK constraint failed/);
  db.close();
});

test("indexes cover hot follower and mutual-block lookup paths", () => {
  const db = database();
  const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type='index'").all().map(row => row.name);
  for (const name of [
    "question_followers_listing_idx",
    "question_followers_user_idx",
    "user_blocks_blocked_idx",
    "user_blocks_blocker_idx",
    "social_follows_follower_idx",
    "social_posts_owner_created_idx",
    "messages_conversation_created_idx",
    "notifications_recipient_created_idx",
    "notification_outbox_pending_idx",
    "media_upload_intents_expiry_idx",
    "background_jobs_due_idx",
  ]) assert.ok(indexes.includes(name), `missing index: ${name}`);
  db.close();
});

test("username reservations enforce cross-table current and historical name uniqueness", () => {
  const db = database();
  db.prepare("INSERT INTO username_reservations(username,user_id,reservation_type) VALUES(?,?,?)").run("member_one","u1","current");
  assert.throws(() => db.prepare("INSERT INTO username_reservations(username,user_id,reservation_type) VALUES(?,?,?)").run("MEMBER_ONE","u2","current"), /UNIQUE constraint failed/);
  assert.throws(() => db.prepare("INSERT INTO username_reservations(username,user_id,reservation_type) VALUES(?,?,?)").run("old_name","u1","invalid"), /CHECK constraint failed/);
  db.close();
});

test("notification outbox requires valid JSON and a declared delivery state", () => {
  const db = database();
  db.prepare("INSERT INTO notification_outbox(id,recipient_id,event_type,payload_json,available_at,updated_at) VALUES(?,?,?,?,?,?)").run("o1","u1","message",JSON.stringify({title:"New message"}),"2026-12-22T00:00:00.000Z","2026-12-22T00:00:00.000Z");
  assert.throws(() => db.prepare("INSERT INTO notification_outbox(id,recipient_id,event_type,payload_json,available_at,updated_at) VALUES(?,?,?,?,?,?)").run("o2","u1","message","not-json","2026-12-22T00:00:00.000Z","2026-12-22T00:00:00.000Z"), /CHECK constraint failed/);
  assert.throws(() => db.prepare("UPDATE notification_outbox SET status='unknown' WHERE id='o1'").run(), /CHECK constraint failed/);
  db.close();
});

test("idempotency keys are unique per user and route", () => {
  const db = database();
  db.prepare("INSERT INTO idempotency_keys(id,user_id,route,idempotency_key,expires_at) VALUES(?,?,?,?,?)").run("k1","u1","POST /posts","key-1","2026-12-23T00:00:00.000Z");
  assert.throws(() => db.prepare("INSERT INTO idempotency_keys(id,user_id,route,idempotency_key,expires_at) VALUES(?,?,?,?,?)").run("k2","u1","POST /posts","key-1","2026-12-23T00:00:00.000Z"), /UNIQUE constraint failed/);
  db.prepare("INSERT INTO idempotency_keys(id,user_id,route,idempotency_key,expires_at) VALUES(?,?,?,?,?)").run("k3","u1","POST /comments","key-1","2026-12-23T00:00:00.000Z");
  db.close();
});

test("media upload intents enforce purpose, positive size and unique object keys", () => {
  const db = database();
  db.prepare("INSERT INTO media_upload_intents(id,user_id,purpose,object_key,content_type,size_bytes,expires_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run("m1","u1","post","u1/post/a.webp","image/webp",1024,"2026-12-22T00:05:00.000Z","2026-12-22T00:00:00.000Z");
  assert.throws(() => db.prepare("INSERT INTO media_upload_intents(id,user_id,purpose,object_key,content_type,size_bytes,expires_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run("m2","u1","video","u1/video/a.mp4","video/mp4",1024,"2026-12-22T00:05:00.000Z","2026-12-22T00:00:00.000Z"), /CHECK constraint failed/);
  assert.throws(() => db.prepare("INSERT INTO media_upload_intents(id,user_id,purpose,object_key,content_type,size_bytes,expires_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run("m3","u1","post","u1/post/b.webp","image/webp",0,"2026-12-22T00:05:00.000Z","2026-12-22T00:00:00.000Z"), /CHECK constraint failed/);
  assert.throws(() => db.prepare("INSERT INTO media_upload_intents(id,user_id,purpose,object_key,content_type,size_bytes,expires_at,updated_at) VALUES(?,?,?,?,?,?,?,?)").run("m4","u2","post","u1/post/a.webp","image/webp",1024,"2026-12-22T00:05:00.000Z","2026-12-22T00:00:00.000Z"), /UNIQUE constraint failed/);
  db.close();
});

test("push tokens are unique and platform is constrained", () => {
  const db = database();
  db.prepare("INSERT INTO push_subscriptions(id,user_id,token,updated_at) VALUES(?,?,?,?)").run("p1","u1","token-1","2026-12-22T00:00:00.000Z");
  assert.throws(() => db.prepare("INSERT INTO push_subscriptions(id,user_id,token,updated_at) VALUES(?,?,?,?)").run("p2","u2","token-1","2026-12-22T00:00:00.000Z"), /UNIQUE constraint failed/);
  assert.throws(() => db.prepare("INSERT INTO push_subscriptions(id,user_id,token,platform,updated_at) VALUES(?,?,?,?,?)").run("p3","u3","token-3","desktop","2026-12-22T00:00:00.000Z"), /CHECK constraint failed/);
  db.close();
});

test("rate limit and background job tables reject invalid counters and states", () => {
  const db = database();
  db.prepare("INSERT INTO api_rate_limits(bucket_key,window_start,request_count,expires_at) VALUES(?,?,?,?)").run("hash:login","2026-12-22T00:00:00.000Z",1,"2026-12-22T00:01:00.000Z");
  assert.throws(() => db.prepare("UPDATE api_rate_limits SET request_count=-1 WHERE bucket_key='hash:login'").run(), /CHECK constraint failed/);
  db.prepare("INSERT INTO background_jobs(id,job_type,payload_json,run_after,updated_at) VALUES(?,?,?,?,?)").run("j1","orphan-cleanup","{}","2026-12-22T00:00:00.000Z","2026-12-22T00:00:00.000Z");
  assert.throws(() => db.prepare("UPDATE background_jobs SET status='unknown' WHERE id='j1'").run(), /CHECK constraint failed/);
  db.close();
});
