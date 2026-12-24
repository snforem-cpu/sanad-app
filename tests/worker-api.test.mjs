import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { B2Client, BucketType } from "@backblaze-labs/b2-sdk";
import { B2Simulator } from "@backblaze-labs/b2-sdk/simulator";
import { handleRequest, runMediaCleanup } from "../backend/worker/src/index.js";
const ORIGIN = "https://snforem-cpu.github.io";
const NOW = Date.now();
const makeToken = async (uid = "member-1") => Buffer.from(("sanad-test-session:" + uid).padEnd(56, "x")).toString("base64url");

class FakeD1Binding {
  constructor() {
    this.db = new DatabaseSync(":memory:");
    for (const path of [
      "../backend/migrations/0001_initial.sql",
      "../backend/migrations/0002_internal_reliability.sql",
      "../backend/migrations/0004_cloudflare_native_auth.sql",
    ]) {
      this.db.exec(readFileSync(fileURLToPath(new URL(path, import.meta.url)), "utf8"));
    }
  }
  prepare(sql) {
    const db = this.db;
    return {
      bind(...params) {
        return {
          first: async () => { const row = db.prepare(sql).get(...params); return row ? { ...row } : null; },
          all: async () => ({ results: db.prepare(sql).all(...params).map(row => ({ ...row })) }),
          run: async () => {
            const result = db.prepare(sql).run(...params);
            return { success: true, meta: { changes: result.changes } };
          },
        };
      },
    };
  }
  async batch(statements) {
    this.db.exec("BEGIN");
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      this.db.exec("COMMIT");
      return results;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  close() { this.db.close(); }
}

async function withFirebaseKeys(callback) { return callback(); }
function env(db, extra = {}) {
  const now = new Date(NOW).toISOString();
  const expiry = new Date(NOW + 60 * 60_000).toISOString();
  for (const uid of ["member-1", "member-2", "member-3"]) {
    const token = Buffer.from(("sanad-test-session:" + uid).padEnd(56, "x")).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    db.db.prepare("INSERT OR IGNORE INTO auth_users(id,email,password_salt,password_hash,password_iterations,display_name,status,created_at,updated_at) VALUES(?,?,?,?,? ,?,'active',?,?)")
      .run(uid, uid + "@example.test", "dGVzdA", "dGVzdA", 310000, "عضو سند", now, now);
    db.db.prepare("INSERT OR IGNORE INTO auth_sessions(token_hash,user_id,created_at,expires_at,last_seen_at) VALUES(?,?,?,?,?)")
      .run(tokenHash, uid, now, expiry, now);
  }
  return { DB: db, ALLOWED_ORIGINS: ORIGIN, DEBUG_ERRORS: true, ...extra };
}
function request(path, options = {}) {
  return new Request("https://sanad-api.example" + path, {
    ...options,
    headers: { Origin: ORIGIN, ...(options.headers || {}) },
  });
}

test("Worker liveness health route responds without waiting for the database", async () => {
  const response = await handleRequest(request("/health"), {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, service: "sanad-api", version: "v1" });
});

test("Worker rejects application requests when the database binding is absent", async () => {
  const response = await handleRequest(request("/api/v1/session"), {});
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "database_unavailable");
});

test("Worker preflight permits only the configured Pages origin", async () => {
  const db = new FakeD1Binding();
  const allowed = await handleRequest(request("/api/v1/session", { method: "OPTIONS" }), env(db));
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get("Access-Control-Allow-Origin"), ORIGIN);
  const denied = await handleRequest(new Request("https://sanad-api.example/api/v1/session", {
    method: "OPTIONS", headers: { Origin: "https://evil.example" },
  }), env(db));
  assert.equal(denied.status, 403);
  db.close();
});

test("Worker rejects unlisted browser origins on ordinary requests", async () => {
  const db = new FakeD1Binding();
  const response = await handleRequest(new Request("https://sanad-api.example/health", {
    headers: { Origin: "https://evil.example" },
  }), env(db));
  assert.equal(response.status, 403);
  db.close();
});

test("session endpoint requires a bearer token", async () => {
  const db = new FakeD1Binding();
  const response = await handleRequest(request("/api/v1/session"), env(db));
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, "unauthenticated");
  db.close();
});

test("session endpoint rejects malformed and unknown Cloudflare session tokens", async () => {
  const db = new FakeD1Binding();
  const response = await handleRequest(request("/api/v1/session", {
    headers: { Authorization: "Bearer a.b.c" },
  }), env(db));
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, "unauthenticated");
  db.close();
});

test("session endpoint returns the verified identity and own profile", async () => {
  await withFirebaseKeys(async () => {
    const db = new FakeD1Binding();
    db.db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name,email,phone) VALUES(?,?,?,?,?,?)")
      .run("member-1","member-1","member_one","Member One","private@example.test","12345");
    const jwt = await makeToken();
    const response = await handleRequest(request("/api/v1/session", {
      headers: { Authorization: "Bearer " + jwt },
    }), env(db));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.identity.$id, "member-1");
    assert.equal(body.identity.email, "member-1@example.test");
    assert.equal(body.profile.username, "member_one");
    assert.equal(body.profile.email, undefined);
    assert.equal(body.profile.phone, undefined);
    db.close();
  });
});

test("Cloudflare-native registration, login, profile creation, session restore and logout work end to end", async () => {
  const db = new FakeD1Binding();
  const registration = await handleRequest(request("/api/v1/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "New.Member@example.test", password: "secure-passphrase-123", displayName: "عضو جديد" }),
  }), env(db));
  assert.equal(registration.status, 201, JSON.stringify(await registration.clone().json()));
  const created = await registration.json();
  assert.ok(created.token);
  assert.equal(created.identity.email, "new.member@example.test");
  assert.equal(created.profile.userId, created.identity.$id);
  const session = await handleRequest(request("/api/v1/session", {
    headers: { Authorization: "Bearer " + created.token },
  }), env(db));
  assert.equal(session.status, 200);
  assert.equal((await session.json()).identity.$id, created.identity.$id);
  const duplicate = await handleRequest(request("/api/v1/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "new.member@example.test", password: "secure-passphrase-123", displayName: "عضو آخر" }),
  }), env(db));
  assert.equal(duplicate.status, 409);
  const wrongPassword = await handleRequest(request("/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "new.member@example.test", password: "wrong-password-123" }),
  }), env(db));
  assert.equal(wrongPassword.status, 401);
  const login = await handleRequest(request("/api/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: "NEW.MEMBER@example.test", password: "secure-passphrase-123" }),
  }), env(db));
  assert.equal(login.status, 200);
  const loggedIn = await login.json();
  assert.equal(loggedIn.identity.$id, created.identity.$id);
  const logout = await handleRequest(request("/api/v1/auth/logout", {
    method: "POST",
    headers: { Authorization: "Bearer " + loggedIn.token },
  }), env(db));
  assert.equal(logout.status, 200);
  const revoked = await handleRequest(request("/api/v1/session", {
    headers: { Authorization: "Bearer " + loggedIn.token },
  }), env(db));
  assert.equal(revoked.status, 401);
  db.close();
});

test("owner-only profile endpoint returns private contact details without exposing them publicly", async () => {
  await withFirebaseKeys(async () => {
    const db = new FakeD1Binding();
    db.db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name,email,phone) VALUES(?,?,?,?,?,?)")
      .run("member-1","member-1","member_one","Member One","private@example.test","12345");
    const jwt = await makeToken();
    const response = await handleRequest(request("/api/v1/me/profile", {
      headers: { Authorization: "Bearer " + jwt },
    }), env(db));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.profile.email, "private@example.test");
    assert.equal(body.profile.phone, "12345");
    const denied = await handleRequest(request("/api/v1/me/profile"), env(db));
    assert.equal(denied.status, 401);
    db.close();
  });
});

test("public profile endpoint never exposes private email or phone", async () => {
  const db = new FakeD1Binding();
  db.db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name,email,phone) VALUES(?,?,?,?,?,?)")
    .run("member-2","member-2","member_two","Member Two","private@example.test","555");
  const response = await handleRequest(request("/api/v1/profiles/member-2"), env(db));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.profile.displayName, "Member Two");
  assert.equal(body.profile.email, undefined);
  assert.equal(body.profile.phone, undefined);
  db.close();
});

test("username availability allows the current member's own current name", async () => {
  await withFirebaseKeys(async () => {
    const db = new FakeD1Binding();
    db.db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name) VALUES(?,?,?,?)")
      .run("member-1","member-1","member_one","Member One");
    db.db.prepare("INSERT INTO username_reservations(username,user_id,reservation_type) VALUES(?,?,?)")
      .run("member_one","member-1","current");
    const jwt = await makeToken();
    const response = await handleRequest(request("/api/v1/profiles/username-availability?username=%40Member_One", {
      headers: { Authorization: "Bearer " + jwt },
    }), env(db));
    assert.equal(response.status, 200);
    assert.equal((await response.json()).available, true);
    db.close();
  });
});

test("username availability rejects another member's current name or alias", async () => {
  await withFirebaseKeys(async () => {
    const db = new FakeD1Binding();
    db.db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name) VALUES(?,?,?,?)")
      .run("member-2","member-2","taken_name","Member Two");
    db.db.prepare("INSERT INTO username_reservations(username,user_id,reservation_type) VALUES(?,?,?)")
      .run("taken_name","member-2","current");
    const jwt = await makeToken("member-1");
    const response = await handleRequest(request("/api/v1/profiles/username-availability?username=taken_name", {
      headers: { Authorization: "Bearer " + jwt },
    }), env(db));
    assert.equal((await response.json()).available, false);
    db.close();
  });
});

test("profile update creates a new profile and atomically reserves the username", async () => {
  await withFirebaseKeys(async () => {
    const db = new FakeD1Binding();
    const jwt = await makeToken();
    const response = await handleRequest(request("/api/v1/me/profile", {
      method: "PUT",
      headers: { Authorization: "Bearer " + jwt, "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "@Member_One",
        displayName: "Member One",
        city: "سنار",
        bio: "نبذة",
        userId: "attacker-id",
      }),
    }), env(db));
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.profile.userId, "member-1");
    assert.equal(body.profile.username, "member_one");
    assert.equal(body.profile.city, "سنار");
    assert.equal(db.db.prepare("SELECT user_id FROM username_reservations WHERE username='member_one'").get().user_id, "member-1");
    assert.equal(db.db.prepare("SELECT user_id FROM user_profiles WHERE username='member_one'").get().user_id, "member-1");
    db.close();
  });
});

test("profile rename preserves the old username as an alias and reserves the new one", async () => {
  await withFirebaseKeys(async () => {
    const db = new FakeD1Binding();
    db.db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name) VALUES(?,?,?,?)")
      .run("member-1","member-1","old_name","Member");
    db.db.prepare("INSERT INTO username_reservations(username,user_id,reservation_type) VALUES(?,?,?)")
      .run("old_name","member-1","current");
    const jwt = await makeToken();
    const response = await handleRequest(request("/api/v1/me/profile", {
      method: "PUT",
      headers: { Authorization: "Bearer " + jwt, "Content-Type": "application/json" },
      body: JSON.stringify({ username: "new_name" }),
    }), env(db));
    assert.equal(response.status, 200);
    assert.equal(db.db.prepare("SELECT reservation_type FROM username_reservations WHERE username='old_name'").get().reservation_type, "alias");
    assert.equal(db.db.prepare("SELECT reservation_type FROM username_reservations WHERE username='new_name'").get().reservation_type, "current");
    const aliasResponse = await handleRequest(request("/api/v1/profiles/by-username/old_name"), env(db));
    assert.equal(aliasResponse.status, 200);
    assert.equal((await aliasResponse.json()).matchedAlias, true);
    db.close();
  });
});

test("profile update rejects a username owned by another member without partial writes", async () => {
  await withFirebaseKeys(async () => {
    const db = new FakeD1Binding();
    db.db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name) VALUES(?,?,?,?)")
      .run("member-2","member-2","taken_name","Member Two");
    db.db.prepare("INSERT INTO username_reservations(username,user_id,reservation_type) VALUES(?,?,?)")
      .run("taken_name","member-2","current");
    const jwt = await makeToken("member-1");
    const response = await handleRequest(request("/api/v1/me/profile", {
      method: "PUT",
      headers: { Authorization: "Bearer " + jwt, "Content-Type": "application/json" },
      body: JSON.stringify({ username: "taken_name", displayName: "Member One" }),
    }), env(db));
    assert.equal(response.status, 409);
    assert.equal(db.db.prepare("SELECT COUNT(*) AS n FROM user_profiles WHERE user_id='member-1'").get().n, 0);
    db.close();
  });
});

test("profile update rejects overlong fields and malformed JSON", async () => {
  await withFirebaseKeys(async () => {
    const db = new FakeD1Binding();
    const jwt = await makeToken();
    const longField = await handleRequest(request("/api/v1/me/profile", {
      method: "PUT",
      headers: { Authorization: "Bearer " + jwt, "Content-Type": "application/json" },
      body: JSON.stringify({ username: "member_one", displayName: "x".repeat(81) }),
    }), env(db));
    assert.equal(longField.status, 400);
    const malformed = await handleRequest(request("/api/v1/me/profile", {
      method: "PUT",
      headers: { Authorization: "Bearer " + jwt, "Content-Type": "application/json" },
      body: "{bad json",
    }), env(db));
    assert.equal(malformed.status, 400);
    db.close();
  });
});

test("profile update preserves existing avatar, cover and pinned post fields", async () => {
  await withFirebaseKeys(async () => {
    const db = new FakeD1Binding();
    db.db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name,avatar_id,cover_id,pinned_post_id) VALUES(?,?,?,?,?,?,?)")
      .run("member-1","member-1","member_one","Member","avatar-key","cover-key","post-1");
    db.db.prepare("INSERT INTO username_reservations(username,user_id,reservation_type) VALUES(?,?,?)")
      .run("member_one","member-1","current");
    const jwt = await makeToken();
    await handleRequest(request("/api/v1/me/profile", {
      method: "PUT",
      headers: { Authorization: "Bearer " + jwt, "Content-Type": "application/json" },
      body: JSON.stringify({ username: "member_one", displayName: "Updated" }),
    }), env(db));
    const row = db.db.prepare("SELECT avatar_id,cover_id,pinned_post_id FROM user_profiles WHERE user_id='member-1'").get();
    assert.deepEqual({ ...row }, { avatar_id: "avatar-key", cover_id: "cover-key", pinned_post_id: "post-1" });
    db.close();
  });
});


test("public listings endpoint serializes rows and applies filters", async () => {
 const db=new FakeD1Binding(); db.db.prepare("INSERT INTO listings(id,owner_id,owner_name,post_type,kind,title,description,category,skills_json,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run("listing-1","member-1","عضو","offer","offer","مساعدة","وصف","تعليم",'["رياضيات"]',"ود مدني",1,"مرن","تطوعي",new Date().toISOString(),"open");
 const response=await handleRequest(request("/api/v1/listings?city=%D9%88%D8%AF%20%D9%85%D8%AF%D9%86%D9%8A&postType=offer"),env(db));assert.equal(response.status,200);const body=await response.json();assert.equal(body.listings.length,1);assert.equal(body.listings[0].ownerId,"member-1");assert.deepEqual(body.listings[0].skills,["رياضيات"]);assert.equal(body.listings[0].remote,true);db.close();
});
test("listing creation requires authentication and validates required fields",async()=>{const db=new FakeD1Binding();const noAuth=await handleRequest(request("/api/v1/listings",{method:"POST",body:"{}"}),env(db));assert.equal(noAuth.status,401);await withFirebaseKeys(async()=>{const jwt=await makeToken();const invalid=await handleRequest(request("/api/v1/listings",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({kind:"offer"})}),env(db));assert.equal(invalid.status,400);assert.equal((await invalid.json()).error.code,"listing_fields_required");});db.close();});
test("listing creation derives owner identity from verified Firebase token",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();db.db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name) VALUES(?,?,?,?)").run("member-1","member-1","member_one","الاسم الصحيح");const jwt=await makeToken();const response=await handleRequest(request("/api/v1/listings",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({ownerId:"attacker",ownerName:"مزيف",kind:"offer",postType:"offer",title:"مساعدة",description:"وصف المساعدة",category:"تعليم",skills:["رياضيات"],city:"سنار",remote:true,availability:"مساءً",terms:"تطوعي"})}),env(db));assert.equal(response.status,201);const body=await response.json();assert.equal(body.listing.ownerId,"member-1");assert.equal(body.listing.ownerName,"الاسم الصحيح");assert.equal(body.listing.status,"open");db.close();});});
test("only a listing owner can change its status",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();db.db.prepare("INSERT INTO listings(id,owner_id,kind,title,description,category,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run("listing-2","member-2","request","عنوان","وصف","عام","مدني",0,"مرن","تطوعي",new Date().toISOString(),"open");const jwt=await makeToken("member-1");const response=await handleRequest(request("/api/v1/listings/listing-2/status",{method:"PATCH",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({status:"completed"})}),env(db));assert.equal(response.status,403);assert.equal(db.db.prepare("SELECT status FROM listings WHERE id='listing-2'").get().status,"open");db.close();});});


test("authenticated listing feeds exclude members blocked in either direction", async () => {
 await withFirebaseKeys(async()=>{const db=new FakeD1Binding();db.db.prepare("INSERT INTO listings(id,owner_id,kind,title,description,category,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run("visible","member-2","offer","عنوان","وصف","عام","مدني",0,"مرن","تطوعي",new Date().toISOString(),"open");db.db.prepare("INSERT INTO listings(id,owner_id,kind,title,description,category,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run("hidden","member-3","offer","عنوان","وصف","عام","مدني",0,"مرن","تطوعي",new Date().toISOString(),"open");db.db.prepare("INSERT INTO user_blocks(id,blocker_id,blocked_id,created_at_value) VALUES(?,?,?,?)").run("block-1","member-1","member-3",new Date().toISOString());const jwt=await makeToken("member-1");const response=await handleRequest(request("/api/v1/listings",{headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal(response.status,200);const body=await response.json();assert.deepEqual(body.listings.map(x=>x.$id),["visible"]);db.close();});
});
test("listing owner can mark their own listing completed",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();db.db.prepare("INSERT INTO listings(id,owner_id,kind,title,description,category,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run("owned","member-1","request","عنوان","وصف","عام","مدني",0,"مرن","تطوعي",new Date().toISOString(),"open");const jwt=await makeToken("member-1");const response=await handleRequest(request("/api/v1/listings/owned/status",{method:"PATCH",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({status:"completed"})}),env(db));assert.equal(response.status,200);assert.equal((await response.json()).listing.status,"completed");db.close();});});


test("only questions accept replies and the answer notification is saved atomically",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();db.db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name) VALUES(?,?,?,?)").run("member-1","member-1","member_one","المجيب");db.db.prepare("INSERT INTO listings(id,owner_id,kind,post_type,title,description,category,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run("question-1","member-2","request","question","سؤال","وصف","عام","مدني",0,"مرن","عام",new Date().toISOString(),"open");db.db.prepare("INSERT INTO question_followers(id,listing_id,user_id) VALUES(?,?,?)").run("owner-follow","question-1","member-2");const jwt=await makeToken("member-1");const response=await handleRequest(request("/api/v1/listings/question-1/replies",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({body:"هذه إجابة مفيدة"})}),env(db));assert.equal(response.status,201);const body=await response.json();assert.equal(body.reply.ownerId,"member-1");assert.equal(body.reply.body,"هذه إجابة مفيدة");assert.equal(db.db.prepare("SELECT count(*) AS n FROM notifications WHERE recipient_id='member-2' AND type='question_answer'").get().n,1);db.close();});});
test("replies are rejected when the target is not a question",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();db.db.prepare("INSERT INTO listings(id,owner_id,kind,post_type,title,description,category,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run("offer-1","member-2","offer","offer","عرض","وصف","عام","مدني",0,"مرن","عام",new Date().toISOString(),"open");const jwt=await makeToken();const response=await handleRequest(request("/api/v1/listings/offer-1/replies",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({body:"رد"})}),env(db));assert.equal(response.status,400);assert.equal((await response.json()).error.code,"reply_target_not_question");db.close();});});
test("replies and interactions enforce two-way member blocks",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();db.db.prepare("INSERT INTO listings(id,owner_id,kind,post_type,title,description,category,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run("question-2","member-2","request","question","سؤال","وصف","عام","مدني",0,"مرن","عام",new Date().toISOString(),"open");db.db.prepare("INSERT INTO user_blocks(id,blocker_id,blocked_id,created_at_value) VALUES(?,?,?,?)").run("block-2","member-2","member-1",new Date().toISOString());const jwt=await makeToken("member-1");const reply=await handleRequest(request("/api/v1/listings/question-2/replies",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({body:"إجابة"})}),env(db));assert.equal(reply.status,403);db.close();});});
test("like toggles update summaries and persist a notification only on activation",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();db.db.prepare("INSERT INTO listings(id,owner_id,kind,post_type,title,description,category,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run("listing-like","member-2","offer","offer","عرض","وصف","عام","مدني",0,"مرن","عام",new Date().toISOString(),"open");const jwt=await makeToken("member-1");const options={method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({targetType:"listing",targetId:"listing-like",reactionType:"like"})};const first=await handleRequest(request("/api/v1/interactions",options),env(db));assert.equal((await first.json()).active,true);const summary=await handleRequest(request("/api/v1/interactions?targetType=listing&targetIds=listing-like",{headers:{Authorization:"Bearer "+jwt}}),env(db));const data=await summary.json();assert.equal(data.summaries["listing-like"].likeCount,1);assert.equal(data.summaries["listing-like"].liked,true);const second=await handleRequest(request("/api/v1/interactions",options),env(db));assert.equal((await second.json()).active,false);assert.equal(db.db.prepare("SELECT count(*) AS n FROM notifications WHERE recipient_id='member-2' AND type='listing_like'").get().n,1);db.close();});});
test("question follows are limited to question listings and toggle cleanly",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();db.db.prepare("INSERT INTO listings(id,owner_id,kind,post_type,title,description,category,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run("question-follow","member-2","request","question","سؤال","وصف","عام","مدني",0,"مرن","عام",new Date().toISOString(),"open");const jwt=await makeToken("member-1");const first=await handleRequest(request("/api/v1/question-follows/question-follow",{method:"POST",headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal((await first.json()).following,true);const summary=await handleRequest(request("/api/v1/question-follows?listingIds=question-follow",{headers:{Authorization:"Bearer "+jwt}}),env(db));const state=await summary.json();assert.equal(state.summaries["question-follow"].followerCount,1);assert.equal(state.summaries["question-follow"].following,true);const second=await handleRequest(request("/api/v1/question-follows/question-follow",{method:"POST",headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal((await second.json()).following,false);db.close();});});


test("listing conversations reject questions and create a unique participant pair",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();db.db.prepare("INSERT INTO listings(id,owner_id,kind,post_type,title,description,category,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run("question-chat","member-2","request","question","سؤال","وصف","عام","مدني",0,"مرن","عام",new Date().toISOString(),"open");const jwt=await makeToken("member-1");const denied=await handleRequest(request("/api/v1/conversations",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({listingId:"question-chat"})}),env(db));assert.equal(denied.status,400);db.db.prepare("UPDATE listings SET post_type='offer',kind='offer' WHERE id='question-chat'").run();const first=await handleRequest(request("/api/v1/conversations",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({listingId:"question-chat"})}),env(db));assert.equal(first.status,201);const second=await handleRequest(request("/api/v1/conversations",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({listingId:"question-chat"})}),env(db));assert.equal(second.status,200);assert.equal(db.db.prepare("SELECT count(*) AS n FROM conversations").get().n,1);db.close();});});
test("messages enforce participant access and update read and delivery timestamps",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();db.db.prepare("INSERT INTO conversations(id,listing_id,listing_title,participant_ids_json,participant_one_id,participant_two_id,created_at_value,updated_at_value) VALUES(?,?,?,?,?,?,?,?)").run("conv-1","direct","محادثة مباشرة",'["member-1","member-2"]',"member-1","member-2",new Date().toISOString(),new Date().toISOString());const sender=await makeToken("member-1");const sent=await handleRequest(request("/api/v1/conversations/conv-1/messages",{method:"POST",headers:{Authorization:"Bearer "+sender,"Content-Type":"application/json"},body:JSON.stringify({body:"مرحباً بك"})}),env(db));assert.equal(sent.status,201);assert.equal(db.db.prepare("SELECT count(*) AS n FROM notifications WHERE recipient_id='member-2' AND type='message'").get().n,1);const recipient=await makeToken("member-2");const inbox=await handleRequest(request("/api/v1/conversations",{headers:{Authorization:"Bearer "+recipient}}),env(db));const conversation=(await inbox.json()).conversations[0];assert.equal(conversation.latestMessage.body,"مرحباً بك");assert.equal(conversation.unreadCount,1);const outsider=await makeToken("member-3");const denied=await handleRequest(request("/api/v1/conversations/conv-1/messages",{headers:{Authorization:"Bearer "+outsider}}),env(db));assert.equal(denied.status,403);const read=await handleRequest(request("/api/v1/conversations/conv-1/messages",{headers:{Authorization:"Bearer "+recipient}}),env(db));assert.equal(read.status,200);const message=(await read.json()).messages[0];assert.ok(message.deliveredAt);assert.ok(message.readAt);db.close();});});
test("messaging is blocked in both directions after a member block",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();db.db.prepare("INSERT INTO conversations(id,listing_id,listing_title,participant_ids_json,participant_one_id,participant_two_id,created_at_value,updated_at_value) VALUES(?,?,?,?,?,?,?,?)").run("conv-block","direct","محادثة مباشرة",'["member-1","member-2"]',"member-1","member-2",new Date().toISOString(),new Date().toISOString());db.db.prepare("INSERT INTO user_blocks(id,blocker_id,blocked_id,created_at_value) VALUES(?,?,?,?)").run("block-chat","member-2","member-1",new Date().toISOString());const jwt=await makeToken("member-1");const response=await handleRequest(request("/api/v1/conversations/conv-block/messages",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({body:"رسالة"})}),env(db));assert.equal(response.status,403);assert.equal(db.db.prepare("SELECT count(*) AS n FROM messages").get().n,0);db.close();});});
test("direct conversation requires a registered target and cannot target self",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();db.db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name) VALUES(?,?,?,?)").run("member-2","member-2","member_two","عضو ثان");const jwt=await makeToken("member-1");const response=await handleRequest(request("/api/v1/direct-conversations",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({targetUserId:"member-2"})}),env(db));assert.equal(response.status,201);const self=await handleRequest(request("/api/v1/direct-conversations",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({targetUserId:"member-1"})}),env(db));assert.equal(self.status,400);db.close();});});
test("presence heartbeat upserts the signed-in member and lookup returns it",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();const jwt=await makeToken("member-1");const beat=await handleRequest(request("/api/v1/me/presence",{method:"PUT",headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal(beat.status,200);const lookup=await handleRequest(request("/api/v1/presence?userIds=member-1"),env(db));assert.equal(lookup.status,200);const body=await lookup.json();assert.ok(body.presence["member-1"].lastSeenAt);db.close();});});


test("notification inbox is private and read actions are recipient-only",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();const now=new Date().toISOString();db.db.prepare("INSERT INTO notifications(id,recipient_id,actor_id,type,title,body,target_type,target_id,is_read,created_at_value) VALUES(?,?,?,?,?,?,?,?,?,?)").run("notice-1","member-1","member-2","new_message","رسالة","نص","conversation","conv-1",0,now);db.db.prepare("INSERT INTO notifications(id,recipient_id,actor_id,type,title,body,target_type,target_id,is_read,created_at_value) VALUES(?,?,?,?,?,?,?,?,?,?)").run("notice-2","member-2","member-1","new_message","رسالة","نص","conversation","conv-1",0,now);const jwt=await makeToken("member-1");const inbox=await handleRequest(request("/api/v1/notifications",{headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal(inbox.status,200);const body=await inbox.json();assert.equal(body.notifications.length,1);assert.equal(body.unreadCount,1);const denied=await handleRequest(request("/api/v1/notifications/notice-2/read",{method:"PATCH",headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal(denied.status,403);const read=await handleRequest(request("/api/v1/notifications/notice-1/read",{method:"PATCH",headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal(read.status,200);assert.equal(db.db.prepare("SELECT is_read FROM notifications WHERE id='notice-1'").get().is_read,1);db.close();});});
test("mark-all-read only updates notifications belonging to the signed-in member",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();const now=new Date().toISOString();for(const [id,recipient] of [["n1","member-1"],["n2","member-1"],["n3","member-2"]])db.db.prepare("INSERT INTO notifications(id,recipient_id,actor_id,type,title,body,target_type,target_id,is_read,created_at_value) VALUES(?,?,?,?,?,?,?,?,?,?)").run(id,recipient,"actor","like","إعجاب","نص","listing","listing-1",0,now);const jwt=await makeToken("member-1");const response=await handleRequest(request("/api/v1/notifications/read-all",{method:"POST",headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal(response.status,200);assert.equal(db.db.prepare("SELECT count(*) AS n FROM notifications WHERE recipient_id='member-1' AND is_read=0").get().n,0);assert.equal(db.db.prepare("SELECT is_read FROM notifications WHERE id='n3'").get().is_read,0);db.close();});});


test("collaboration lifecycle requires both parties to confirm completion",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();db.db.prepare("INSERT INTO listings(id,owner_id,kind,post_type,title,description,category,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run("offer-collab","member-2","offer","offer","خدمة تعليم","وصف","تعليم","مدني",0,"مرن","مدفوع بالتفاوض",new Date().toISOString(),"open");const requester=await makeToken("member-1"),owner=await makeToken("member-2");const created=await handleRequest(request("/api/v1/collaborations",{method:"POST",headers:{Authorization:"Bearer "+requester,"Content-Type":"application/json"},body:JSON.stringify({listingId:"offer-collab"})}),env(db));assert.equal(created.status,201);const id=(await created.json()).collaboration.$id;const ownerStart=await handleRequest(request("/api/v1/collaborations/"+id+"/status",{method:"PATCH",headers:{Authorization:"Bearer "+owner,"Content-Type":"application/json"},body:JSON.stringify({status:"in_progress"})}),env(db));assert.equal(ownerStart.status,200);const requesterDone=await handleRequest(request("/api/v1/collaborations/"+id+"/status",{method:"PATCH",headers:{Authorization:"Bearer "+requester,"Content-Type":"application/json"},body:JSON.stringify({status:"completed"})}),env(db));assert.equal((await requesterDone.json()).collaboration.status,"in_progress");const ownerDone=await handleRequest(request("/api/v1/collaborations/"+id+"/status",{method:"PATCH",headers:{Authorization:"Bearer "+owner,"Content-Type":"application/json"},body:JSON.stringify({status:"completed"})}),env(db));const completed=(await ownerDone.json()).collaboration;assert.equal(completed.status,"completed");assert.equal(completed.requesterCompleted,true);assert.equal(completed.ownerCompleted,true);db.close();});});
test("only the requester may review a completed offer and only once",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();const now=new Date().toISOString();db.db.prepare("INSERT INTO listings(id,owner_id,kind,post_type,title,description,category,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run("offer-review","member-2","offer","offer","خدمة","وصف","عام","مدني",0,"مرن","تفاوض",now,"completed");db.db.prepare("INSERT INTO collaborations(id,listing_id,listing_title,listing_type,requester_id,owner_id,status,started_at,updated_at_value,requester_completed,owner_completed,completed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").run("collab-review","offer-review","خدمة","offer","member-1","member-2","completed",now,now,1,1,now);const requester=await makeToken("member-1"),owner=await makeToken("member-2");const denied=await handleRequest(request("/api/v1/collaborations/collab-review/reviews",{method:"POST",headers:{Authorization:"Bearer "+owner,"Content-Type":"application/json"},body:JSON.stringify({rating:5,comment:"جيد"})}),env(db));assert.equal(denied.status,403);const accepted=await handleRequest(request("/api/v1/collaborations/collab-review/reviews",{method:"POST",headers:{Authorization:"Bearer "+requester,"Content-Type":"application/json"},body:JSON.stringify({rating:5,comment:"خدمة ممتازة"})}),env(db));assert.equal(accepted.status,201);const duplicate=await handleRequest(request("/api/v1/collaborations/collab-review/reviews",{method:"POST",headers:{Authorization:"Bearer "+requester,"Content-Type":"application/json"},body:JSON.stringify({rating:4})}),env(db));assert.equal(duplicate.status,409);const rating=await handleRequest(request("/api/v1/profiles/member-2/rating"),env(db));assert.deepEqual((await rating.json()).rating,{count:1,average:5});db.close();});});
test("collaboration cannot be started by its owner or across a block",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();db.db.prepare("INSERT INTO listings(id,owner_id,kind,post_type,title,description,category,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run("offer-block","member-2","offer","offer","خدمة","وصف","عام","مدني",0,"مرن","تفاوض",new Date().toISOString(),"open");const owner=await makeToken("member-2");const self=await handleRequest(request("/api/v1/collaborations",{method:"POST",headers:{Authorization:"Bearer "+owner,"Content-Type":"application/json"},body:JSON.stringify({listingId:"offer-block"})}),env(db));assert.equal(self.status,400);db.db.prepare("INSERT INTO user_blocks(id,blocker_id,blocked_id,created_at_value) VALUES(?,?,?,?)").run("block-collab","member-2","member-1",new Date().toISOString());const requester=await makeToken("member-1");const blocked=await handleRequest(request("/api/v1/collaborations",{method:"POST",headers:{Authorization:"Bearer "+requester,"Content-Type":"application/json"},body:JSON.stringify({listingId:"offer-block"})}),env(db));assert.equal(blocked.status,403);db.close();});});


test("member block management is authenticated and scoped to the blocker",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();for(const [id,user,handle] of [["member-1","member-1","member_one"],["member-2","member-2","member_two"]])db.db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name) VALUES(?,?,?,?)").run(id,user,handle,handle);const jwt=await makeToken("member-1");const created=await handleRequest(request("/api/v1/blocks/member-2",{method:"POST",headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal(created.status,200);assert.equal(db.db.prepare("SELECT count(*) AS n FROM user_blocks WHERE blocker_id='member-1' AND blocked_id='member-2'").get().n,1);const self=await handleRequest(request("/api/v1/blocks/member-1",{method:"POST",headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal(self.status,400);const list=await handleRequest(request("/api/v1/me/blocks",{headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal((await list.json()).blocks[0].blockedId,"member-2");const removed=await handleRequest(request("/api/v1/blocks/member-2",{method:"DELETE",headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal(removed.status,200);assert.equal(db.db.prepare("SELECT count(*) AS n FROM user_blocks").get().n,0);db.close();});});


test("member support tickets are private and replies update the ticket lifecycle",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();const jwt=await makeToken("member-1");const created=await handleRequest(request("/api/v1/support/tickets",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({category:"technical",subject:"مشكلة في الحساب",details:"أحتاج مساعدة في تحديث بيانات حسابي."})}),env(db));assert.equal(created.status,201);const ticket=(await created.json()).ticket;assert.ok(ticket.ticketNumber.startsWith("SAN-"));const other=await makeToken("member-2");const denied=await handleRequest(request("/api/v1/support/tickets/"+ticket.$id,{headers:{Authorization:"Bearer "+other}}),env(db));assert.equal(denied.status,403);const reply=await handleRequest(request("/api/v1/support/tickets/"+ticket.$id+"/messages",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({body:"إضافة تفاصيل أخرى"})}),env(db));assert.equal(reply.status,201);assert.equal((await reply.json()).ticket.status,"in_progress");const detail=await handleRequest(request("/api/v1/support/tickets/"+ticket.$id,{headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal((await detail.json()).messages.length,2);db.close();});});
test("reports derive target ownership server-side and prevent duplicate active reports",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();db.db.prepare("INSERT INTO listings(id,owner_id,kind,post_type,title,description,category,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run("report-listing","member-2","offer","offer","عرض","وصف","عام","مدني",0,"مرن","تفاوض",new Date().toISOString(),"open");const jwt=await makeToken("member-1");const payload={category:"report",subject:"بلاغ عن عرض",details:"سبب البلاغ: يتضمن العرض محتوى مخالفاً.",targetReference:"listing:report-listing"};const first=await handleRequest(request("/api/v1/support/tickets",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify(payload)}),env(db));assert.equal(first.status,201);assert.equal(db.db.prepare("SELECT target_owner_id FROM reports WHERE target_id='report-listing'").get().target_owner_id,"member-2");const duplicate=await handleRequest(request("/api/v1/support/tickets",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify(payload)}),env(db));assert.equal(duplicate.status,409);db.close();});});
test("members cannot report their own content",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();db.db.prepare("INSERT INTO listings(id,owner_id,kind,post_type,title,description,category,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run("own-listing","member-1","offer","offer","عرض","وصف","عام","مدني",0,"مرن","تفاوض",new Date().toISOString(),"open");const jwt=await makeToken("member-1");const response=await handleRequest(request("/api/v1/support/tickets",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({category:"report",subject:"بلاغ ذاتي",details:"تفاصيل البلاغ عن محتوى.",targetReference:"listing:own-listing"})}),env(db));assert.equal(response.status,400);assert.equal(db.db.prepare("SELECT count(*) AS n FROM support_tickets").get().n,0);db.close();});});


async function makeAdminEnv(db,password="Admin-Test-Password-2026!"){const salt="test-admin-salt-01";const material=await crypto.subtle.importKey("raw",new TextEncoder().encode(password),"PBKDF2",false,["deriveBits"]);const derived=await crypto.subtle.deriveBits({name:"PBKDF2",salt:new TextEncoder().encode(salt),iterations:210000,hash:"SHA-256"},material,256);const hash=Buffer.from(derived).toString("hex");return env(db,{ADMIN_PASSWORD_HASH:salt+":"+hash,ADMIN_SESSION_SECRET:"test-admin-session-secret-long-enough-32-bytes"});}
test("admin login requires configured password hash and signs a short-lived session",async()=>{const db=new FakeD1Binding();const missing=await handleRequest(request("/api/v1/admin/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:"Admin-Test-Password-2026!"})}),env(db));assert.equal(missing.status,503);assert.equal((await missing.json()).error.code,"admin_not_configured");const adminEnv=await makeAdminEnv(db);const denied=await handleRequest(request("/api/v1/admin/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:"wrong-password"})}),adminEnv);assert.equal(denied.status,401);const login=await handleRequest(request("/api/v1/admin/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:"Admin-Test-Password-2026!"})}),adminEnv);assert.equal(login.status,200);assert.ok((await login.json()).token);db.close();});
test("admin ticket operations require a valid admin session and expose only public member fields",async()=>{const db=new FakeD1Binding();const now=new Date().toISOString();db.db.prepare("INSERT INTO support_tickets(id,ticket_number,requester_id,requester_name,category,subject,details,status,created_at_value,updated_at_value) VALUES(?,?,?,?,?,?,?,?,?,?)").run("admin-ticket","SAN-TEST","member-1","عضو","technical","مساعدة","تفاصيل طلب الدعم","new",now,now);db.db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name,email,phone) VALUES(?,?,?,?,?,?)").run("member-1","member-1","member_one","عضو","private@example.test","555");const adminEnv=await makeAdminEnv(db);const login=await handleRequest(request("/api/v1/admin/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:"Admin-Test-Password-2026!"})}),adminEnv);const token=(await login.json()).token;const denied=await handleRequest(request("/api/v1/admin/tickets/list",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({adminToken:"bad"})}),adminEnv);assert.equal(denied.status,401);const list=await handleRequest(request("/api/v1/admin/tickets/list",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({adminToken:token})}),adminEnv);assert.equal(list.status,200);assert.equal((await list.json()).tickets.length,1);const users=await handleRequest(request("/api/v1/admin/users",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({adminToken:token})}),adminEnv);const member=(await users.json()).members[0];assert.equal(member.username,"member_one");assert.equal("email" in member,false);assert.equal("phone" in member,false);db.close();});


test("social text posts, likes, comments, shares and profile follows work with ownership and notifications",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();for(const [id,handle,name] of [["member-1","member_one","الأول"],["member-2","member_two","الثاني"]])db.db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name,city) VALUES(?,?,?,?,?)").run(id,id,handle,name,"مدني");const first=await makeToken("member-1"),second=await makeToken("member-2");const created=await handleRequest(request("/api/v1/social/posts",{method:"POST",headers:{Authorization:"Bearer "+first,"Content-Type":"application/json"},body:JSON.stringify({body:"منشور اجتماعي تجريبي"})}),env(db));assert.equal(created.status,201);const post=(await created.json()).post;assert.equal(post.ownerId,"member-1");const like=await handleRequest(request("/api/v1/social/posts/"+post.$id+"/like",{method:"POST",headers:{Authorization:"Bearer "+second}}),env(db));assert.equal((await like.json()).liked,true);const comment=await handleRequest(request("/api/v1/social/posts/"+post.$id+"/comments",{method:"POST",headers:{Authorization:"Bearer "+second,"Content-Type":"application/json"},body:JSON.stringify({body:"تعليق مفيد"})}),env(db));assert.equal(comment.status,201);const share=await handleRequest(request("/api/v1/social/posts/"+post.$id+"/share",{method:"POST",headers:{Authorization:"Bearer "+second,"Content-Type":"application/json"},body:JSON.stringify({caption:"أشارك هذا المنشور"})}),env(db));assert.equal(share.status,201);const counts=await handleRequest(request("/api/v1/social/counts?postIds="+post.$id,{headers:{Authorization:"Bearer "+second}}),env(db));const summary=(await counts.json()).counts[post.$id];assert.equal(summary.likes,1);assert.equal(summary.liked,true);assert.equal(summary.comments,1);assert.equal(summary.shares,1);const follow=await handleRequest(request("/api/v1/social/follows/member-1",{method:"POST",headers:{Authorization:"Bearer "+second}}),env(db));assert.equal((await follow.json()).following,true);const state=await handleRequest(request("/api/v1/social/profiles/member-1/follow-state",{headers:{Authorization:"Bearer "+second}}),env(db));assert.equal((await state.json()).isFollowing,true);const members=await handleRequest(request("/api/v1/social/profiles/member-1/members?kind=followers"),env(db));assert.equal((await members.json()).members[0].userId,"member-2");const pinned=await handleRequest(request("/api/v1/me/pinned-post",{method:"PUT",headers:{Authorization:"Bearer "+first,"Content-Type":"application/json"},body:JSON.stringify({postId:post.$id})}),env(db));assert.equal((await pinned.json()).pinnedPostId,post.$id);assert.equal(db.db.prepare("SELECT count(*) AS n FROM notifications WHERE recipient_id='member-1'").get().n>=3,true);db.close();});});
test("social feed excludes posts from blocked members and post edits require ownership",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();db.db.prepare("INSERT INTO social_posts(id,owner_id,owner_name,owner_type,body,created_at_value) VALUES(?,?,?,?,?,?)").run("blocked-post","member-2","عضو","member","نص",new Date().toISOString());db.db.prepare("INSERT INTO user_blocks(id,blocker_id,blocked_id,created_at_value) VALUES(?,?,?,?)").run("block-social","member-1","member-2",new Date().toISOString());const jwt=await makeToken("member-1");const feed=await handleRequest(request("/api/v1/social/posts",{headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal((await feed.json()).posts.length,0);const edit=await handleRequest(request("/api/v1/social/posts/blocked-post",{method:"PATCH",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({body:"تعديل غير مصرح"})}),env(db));assert.equal(edit.status,403);db.close();});});


test("media upload intents reject unsafe formats and fail closed without B2 credentials",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();const jwt=await makeToken("member-1");const headers={Authorization:"Bearer "+jwt,"Content-Type":"application/json"};const svg=await handleRequest(request("/api/v1/media/upload-intents",{method:"POST",headers,body:JSON.stringify({purpose:"post",contentType:"image/svg+xml",sizeBytes:100})}),env(db));assert.equal(svg.status,400);const tooLarge=await handleRequest(request("/api/v1/media/upload-intents",{method:"POST",headers,body:JSON.stringify({purpose:"post",contentType:"image/png",sizeBytes:15*1024*1024+1})}),env(db));assert.equal(tooLarge.status,400);const missing=await handleRequest(request("/api/v1/media/upload-intents",{method:"POST",headers,body:JSON.stringify({purpose:"post",contentType:"image/png",sizeBytes:100})}),env(db));assert.equal(missing.status,503);assert.equal((await missing.json()).error.code,"media_storage_not_configured");db.close();});});
test("media upload proxy rejects mismatched image signatures before contacting B2",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();const now=new Date().toISOString(),expires=new Date(Date.now()+60000).toISOString();db.db.prepare("INSERT INTO media_upload_intents(id,user_id,purpose,object_key,content_type,size_bytes,status,expires_at,updated_at) VALUES(?,?,?,?,?,?, 'issued',?,?)").run("intent-1","member-1","post","media/member-1/post/file.png","image/png",4,expires,now);const jwt=await makeToken("member-1");const response=await handleRequest(request("/api/v1/media/upload/intent-1",{method:"PUT",headers:{Authorization:"Bearer "+jwt,"Content-Type":"image/png"},body:new Uint8Array([0,1,2,3])}),env(db));assert.equal(response.status,400);assert.equal((await response.json()).error.code,"invalid_image_signature");db.close();});});


test("scheduled media cleanup fails closed when B2 secrets are absent",async()=>{const db=new FakeD1Binding();const result=await runMediaCleanup(env(db));assert.deepEqual(result,{processed:0,reason:"storage_not_configured"});db.close();});


test("private B2 upload, verified social-post attachment, signed read and deletion work end-to-end in simulator",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding(),simulator=new B2Simulator(),transport=simulator.transport();const bootstrap=new B2Client({applicationKeyId:"test-b2-key",applicationKey:"test-b2-secret",transport});await bootstrap.authorize();await bootstrap.createBucket({bucketName:"sanad-community-media",bucketType:BucketType.AllPrivate});const testEnv=env(db,{B2_KEY_ID:"test-b2-key",B2_APPLICATION_KEY:"test-b2-secret",B2_TRANSPORT:transport});db.db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name) VALUES(?,?,?,?)").run("member-1","member-1","member_one","عضو الصور");const jwt=await makeToken("member-1"),authHeaders={Authorization:"Bearer "+jwt,"Content-Type":"application/json"};const bytes=new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]);const intentResponse=await handleRequest(request("/api/v1/media/upload-intents",{method:"POST",headers:authHeaders,body:JSON.stringify({purpose:"post",contentType:"image/png",sizeBytes:bytes.length})}),testEnv);assert.equal(intentResponse.status,201);const intent=(await intentResponse.json());const upload=await handleRequest(request("/api/v1/media/upload/"+intent.intentId,{method:"PUT",headers:{Authorization:"Bearer "+jwt,"Content-Type":"image/png"},body:bytes}),testEnv);assert.equal(upload.status,200);const created=await handleRequest(request("/api/v1/social/posts",{method:"POST",headers:authHeaders,body:JSON.stringify({body:"صورة من مخزن سند",mediaIntentIds:[intent.intentId]})}),testEnv);assert.equal(created.status,201);const post=(await created.json()).post,key=JSON.parse(post.mediaKeys)[0];assert.ok(key.startsWith("media/member-1/post/"));const view=await handleRequest(request("/api/v1/media/view?key="+encodeURIComponent(key)),testEnv);assert.equal(view.status,200);assert.ok((await view.json()).url.startsWith("https://"));const deleted=await handleRequest(request("/api/v1/social/posts/"+post.$id,{method:"DELETE",headers:{Authorization:"Bearer "+jwt}}),testEnv);assert.equal(deleted.status,200);const afterDelete=await handleRequest(request("/api/v1/media/view?key="+encodeURIComponent(key)),testEnv);assert.equal(afterDelete.status,404);assert.equal(db.db.prepare("SELECT status FROM media_upload_intents WHERE id=?").get(intent.intentId).status,"deleted");db.close();});});


test("profile avatar attachment and removal keep B2 objects inaccessible when detached",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding(),simulator=new B2Simulator(),transport=simulator.transport(),bootstrap=new B2Client({applicationKeyId:"test-b2-key",applicationKey:"test-b2-secret",transport});await bootstrap.authorize();await bootstrap.createBucket({bucketName:"sanad-community-media",bucketType:BucketType.AllPrivate});const testEnv=env(db,{B2_KEY_ID:"test-b2-key",B2_APPLICATION_KEY:"test-b2-secret",B2_TRANSPORT:transport});db.db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name) VALUES(?,?,?,?)").run("member-1","member-1","member_one","عضو");const jwt=await makeToken("member-1"),headers={Authorization:"Bearer "+jwt,"Content-Type":"application/json"},bytes=new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]);const intent=await handleRequest(request("/api/v1/media/upload-intents",{method:"POST",headers,body:JSON.stringify({purpose:"avatar",contentType:"image/png",sizeBytes:bytes.length})}),testEnv);const intentId=(await intent.json()).intentId;const uploaded=await handleRequest(request("/api/v1/media/upload/"+intentId,{method:"PUT",headers:{Authorization:"Bearer "+jwt,"Content-Type":"image/png"},body:bytes}),testEnv);assert.equal(uploaded.status,200);const attached=await handleRequest(request("/api/v1/me/media/avatar",{method:"POST",headers,body:JSON.stringify({intentId})}),testEnv);assert.equal(attached.status,200);const key=db.db.prepare("SELECT avatar_id FROM user_profiles WHERE user_id='member-1'").get().avatar_id;assert.ok(key.startsWith("media/member-1/avatar/"));const visible=await handleRequest(request("/api/v1/media/view?key="+encodeURIComponent(key)),testEnv);assert.equal(visible.status,200);const removed=await handleRequest(request("/api/v1/me/media/avatar",{method:"DELETE",headers:{Authorization:"Bearer "+jwt}}),testEnv);assert.equal(removed.status,200);assert.equal(db.db.prepare("SELECT avatar_id FROM user_profiles WHERE user_id='member-1'").get().avatar_id,"");const hidden=await handleRequest(request("/api/v1/media/view?key="+encodeURIComponent(key)),testEnv);assert.equal(hidden.status,404);db.close();});});


test("cross-domain search returns matching public data and excludes blocked members",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding();db.db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name,bio,city,email) VALUES(?,?,?,?,?,?,?)").run("member-2","member-2","bread_maker","خباز ماهر","أحب صناعة الخبز","مدني","private@example.test");db.db.prepare("INSERT INTO listings(id,owner_id,owner_name,kind,post_type,title,description,category,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run("bread-listing","member-2","خباز","offer","offer","تعليم صناعة الخبز","وصف","طبخ","مدني",0,"مرن","تطوعي",new Date().toISOString(),"open");db.db.prepare("INSERT INTO social_posts(id,owner_id,owner_name,owner_type,body,created_at_value) VALUES(?,?,?,?,?,?)").run("bread-post","member-2","خباز","member","وصفة الخبز السوداني",new Date().toISOString());const jwt=await makeToken("member-1");const response=await handleRequest(request("/api/v1/search?q="+encodeURIComponent("الخبز"),{headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal(response.status,200);const body=await response.json();assert.equal(body.users[0].userId,"member-2");assert.equal(body.listings[0].$id,"bread-listing");assert.equal(body.posts[0].$id,"bread-post");assert.equal("email" in body.users[0],false);db.db.prepare("INSERT INTO user_blocks(id,blocker_id,blocked_id,created_at_value) VALUES(?,?,?,?)").run("block-search","member-1","member-2",new Date().toISOString());const hidden=await handleRequest(request("/api/v1/search?q="+encodeURIComponent("الخبز"),{headers:{Authorization:"Bearer "+jwt}}),env(db));const results=await hidden.json();assert.equal(results.users.length,0);assert.equal(results.listings.length,0);assert.equal(results.posts.length,0);db.close();});});


test("personalized social feed reuses following context and filters blocked authors",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding(),now=new Date().toISOString();db.db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name,city,interests) VALUES(?,?,?,?,?,?)").run("member-1","member-1","member_one","الأول","مدني","تعليم، تصميم");db.db.prepare("INSERT INTO social_follows(id,owner_id,follower_id,created_at_value) VALUES(?,?,?,?)").run("follow-feed","member-2","member-1",now);for(const [id,owner] of [["post-followed","member-2"],["post-other","member-3"]])db.db.prepare("INSERT INTO social_posts(id,owner_id,owner_name,owner_type,body,created_at_value) VALUES(?,?,?,?,?,?)").run(id,owner,owner,"member","محتوى عام",now);const jwt=await makeToken("member-1");const response=await handleRequest(request("/api/v1/feed/social",{headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal(response.status,200);const items=(await response.json()).items;assert.equal(items[0].$id,"post-followed");db.db.prepare("INSERT INTO user_blocks(id,blocker_id,blocked_id,created_at_value) VALUES(?,?,?,?)").run("block-feed","member-1","member-2",now);const filtered=await handleRequest(request("/api/v1/feed/social",{headers:{Authorization:"Bearer "+jwt}}),env(db));assert.deepEqual((await filtered.json()).items.map(x=>x.$id),["post-other"]);db.close();});});
test("community feed prioritizes followed questions and feed impressions are idempotent for 24 hours",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding(),now=new Date().toISOString();db.db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name,city,interests) VALUES(?,?,?,?,?,?)").run("member-1","member-1","member_one","الأول","مدني","تعليم");for(const id of ["question-followed","question-other"])db.db.prepare("INSERT INTO listings(id,owner_id,kind,post_type,title,description,category,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run(id,id==="question-followed"?"member-2":"member-3","request","question","سؤال "+id,"تفاصيل السؤال","تعليم","مدني",0,"مرن","عام",now,"open");db.db.prepare("INSERT INTO question_followers(id,listing_id,user_id) VALUES(?,?,?)").run("qf-1","question-followed","member-1");db.db.prepare("INSERT INTO social_posts(id,owner_id,owner_name,owner_type,body,created_at_value) VALUES(?,?,?,?,?,?)").run("community-post","member-4","عضو","member","منشور",now);const jwt=await makeToken("member-1");const feed=await handleRequest(request("/api/v1/feed/community",{headers:{Authorization:"Bearer "+jwt}}),env(db));const entries=(await feed.json()).items;assert.equal(entries[0].type,"question");assert.equal(entries[0].id,"question-followed");const eventPayload={eventType:"impression",targetType:"social_post",targetId:"community-post"};const first=await handleRequest(request("/api/v1/feed/events",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify(eventPayload)}),env(db));assert.equal((await first.json()).recorded,true);const second=await handleRequest(request("/api/v1/feed/events",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify(eventPayload)}),env(db));assert.equal((await second.json()).recorded,false);assert.equal(db.db.prepare("SELECT count(*) AS n FROM feed_events WHERE user_id='member-1' AND target_id='community-post'").get().n,1);db.close();});});


test("listing matching preserves 35/25/15/15/10 weights and excludes blocked or incompatible entries",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding(),now=new Date().toISOString();const insert=(id,owner,kind,postType,title,city,skills)=>db.db.prepare("INSERT INTO listings(id,owner_id,kind,post_type,title,description,category,skills_json,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(id,owner,kind,postType,title,"وصف","تصميم",JSON.stringify(skills),city,0,"مساءً","تطوعي",now,"open");insert("source-match","member-1","request","request","مطلوب مصمم","الخرطوم",["تصميم","هوية بصرية"]);insert("candidate-match","member-2","offer","offer","مصمم متاح","الخرطوم",["تصميم","هوية بصرية"]);insert("same-kind","member-3","request","request","طلب آخر","الخرطوم",["تصميم"]);insert("question-match","member-4","offer","question","سؤال","الخرطوم",["تصميم"]);const jwt=await makeToken("member-1");const response=await handleRequest(request("/api/v1/listings/source-match/matches",{headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal(response.status,200);const matches=(await response.json()).matches;assert.equal(matches.length,1);assert.equal(matches[0].listing.id,"candidate-match");assert.equal(matches[0].score,100);db.db.prepare("INSERT INTO user_blocks(id,blocker_id,blocked_id,created_at_value) VALUES(?,?,?,?)").run("block-match","member-1","member-2",now);const blocked=await handleRequest(request("/api/v1/listings/source-match/matches",{headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal((await blocked.json()).matches.length,0);db.close();});});
test("profile matching uses saved city and interests while excluding the member's own listings",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding(),now=new Date().toISOString();db.db.prepare("INSERT INTO user_profiles(id,user_id,username,display_name,city,interests) VALUES(?,?,?,?,?,?)").run("member-1","member-1","member_one","الأول","سنار","تصميم، برمجة");for(const [id,owner,city,skills,remote] of [["local-match","member-2","سنار",["تصميم","برمجة"],0],["remote-match","member-3","الخرطوم",["تصميم"],1],["own-match","member-1","سنار",["تصميم","برمجة"],0]])db.db.prepare("INSERT INTO listings(id,owner_id,kind,post_type,title,description,category,skills_json,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(id,owner,"offer","offer",id,"وصف","تصميم",JSON.stringify(skills),city,remote,"مرن","تطوعي",now,"open");const jwt=await makeToken("member-1");const response=await handleRequest(request("/api/v1/me/matches",{headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal(response.status,200);const matches=(await response.json()).matches;assert.equal(matches[0].listing.id,"local-match");assert.equal(matches[0].score,100);assert.equal(matches.some(x=>x.listing.id==="own-match"),false);db.close();});});


test("public member pages can load a member's listings and replies with block filtering",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding(),now=new Date().toISOString();db.db.prepare("INSERT INTO listings(id,owner_id,kind,post_type,title,description,category,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run("member-listing","member-2","offer","offer","عرض العضو","وصف","عام","مدني",0,"مرن","تفاوض",now,"open");db.db.prepare("INSERT INTO listings(id,owner_id,kind,post_type,title,description,category,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run("member-question","member-3","request","question","سؤال","وصف","عام","مدني",0,"مرن","عام",now,"open");db.db.prepare("INSERT INTO replies(id,listing_id,owner_id,owner_name,body,created_at_value) VALUES(?,?,?,?,?,?)").run("member-reply","member-question","member-2","عضو","إجابة العضو",now);const jwt=await makeToken("member-1");const listings=await handleRequest(request("/api/v1/listings?ownerId=member-2",{headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal((await listings.json()).listings[0].$id,"member-listing");const replies=await handleRequest(request("/api/v1/replies?ownerId=member-2",{headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal((await replies.json()).replies[0].$id,"member-reply");db.db.prepare("INSERT INTO user_blocks(id,blocker_id,blocked_id,created_at_value) VALUES(?,?,?,?)").run("block-profile","member-1","member-2",now);const hidden=await handleRequest(request("/api/v1/listings?ownerId=member-2",{headers:{Authorization:"Bearer "+jwt}}),env(db));assert.equal((await hidden.json()).listings.length,0);db.close();});});


test("content views use per-content pseudonyms, 30-minute dedupe and owner-only insights",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding(),now=new Date().toISOString();db.db.prepare("INSERT INTO social_posts(id,owner_id,owner_name,owner_type,body,created_at_value) VALUES(?,?,?,?,?,?)").run("viewed-post","member-2","صاحب المنشور","member","منشور للمشاهدة",now);const viewer=await makeToken("member-1"),owner=await makeToken("member-2"),payload={targetType:"social_post",targetId:"viewed-post",ownerId:"member-2",source:"community_feed"};const first=await handleRequest(request("/api/v1/content-views",{method:"POST",headers:{Authorization:"Bearer "+viewer,"Content-Type":"application/json"},body:JSON.stringify(payload)}),env(db));assert.equal((await first.json()).recorded,true);const second=await handleRequest(request("/api/v1/content-views",{method:"POST",headers:{Authorization:"Bearer "+viewer,"Content-Type":"application/json"},body:JSON.stringify(payload)}),env(db));assert.equal((await second.json()).recorded,false);const event=db.db.prepare("SELECT user_id,city FROM feed_events WHERE target_id='viewed-post'").get();assert.match(event.user_id,/^[a-f0-9]{32}$/);assert.equal(event.city,"source:community_feed");const self=await handleRequest(request("/api/v1/content-views",{method:"POST",headers:{Authorization:"Bearer "+owner,"Content-Type":"application/json"},body:JSON.stringify(payload)}),env(db));assert.equal((await self.json()).recorded,false);const insights=await handleRequest(request("/api/v1/me/insights",{headers:{Authorization:"Bearer "+owner}}),env(db));const data=(await insights.json()).insights;assert.equal(data.viewsTotal,1);assert.equal(data.postViews,1);assert.equal(data.reachTotal,1);assert.equal(data.sourceBreakdown[0].source,"community_feed");const other=await makeToken("member-3");const otherInsights=await handleRequest(request("/api/v1/me/insights",{headers:{Authorization:"Bearer "+other}}),env(db));assert.equal((await otherInsights.json()).insights.viewsTotal,0);db.close();});});


test("polling fallback returns only the member's recent messages and notifications",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding(),now=new Date().toISOString();db.db.prepare("INSERT INTO conversations(id,listing_id,listing_title,participant_ids_json,participant_one_id,participant_two_id,created_at_value,updated_at_value) VALUES(?,?,?,?,?,?,?,?)").run("poll-conv","direct","محادثة مباشرة",'["member-1","member-2"]',"member-1","member-2",now,now);db.db.prepare("INSERT INTO messages(id,conversation_id,sender_id,body,created_at_value) VALUES(?,?,?,?,?)").run("poll-message","poll-conv","member-2","رسالة جديدة",now);db.db.prepare("INSERT INTO notifications(id,recipient_id,actor_id,type,title,body,target_type,target_id,is_read,created_at_value) VALUES(?,?,?,?,?,?,?,?,?,?)").run("poll-notification","member-1","member-2","new_message","رسالة جديدة","لديك رسالة","conversation","poll-conv",0,now);const jwt=await makeToken("member-1"),response=await handleRequest(request("/api/v1/updates?since="+encodeURIComponent(new Date(Date.now()-60_000).toISOString()),{headers:{Authorization:"Bearer "+jwt}}),env(db));const data=await response.json();assert.equal(data.messages.length,1);assert.equal(data.notifications.length,1);const outsider=await makeToken("member-3"),hidden=await handleRequest(request("/api/v1/updates",{headers:{Authorization:"Bearer "+outsider}}),env(db));const hiddenData=await hidden.json();assert.equal(hiddenData.messages.length,0);assert.equal(hiddenData.notifications.length,0);db.close();});});


test("new question answers notify followers but respect mutual blocks",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding(),now=new Date().toISOString();db.db.prepare("INSERT INTO listings(id,owner_id,kind,post_type,title,description,category,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").run("followed-question","member-2","request","question","سؤال","تفاصيل","عام","مدني",0,"مرن","عام",now,"open");for(const [id,user] of [["qf-3","member-3"],["qf-4","member-4"]])db.db.prepare("INSERT INTO question_followers(id,listing_id,user_id) VALUES(?,?,?)").run(id,"followed-question",user);db.db.prepare("INSERT INTO user_blocks(id,blocker_id,blocked_id,created_at_value) VALUES(?,?,?,?)").run("block-reply-notice","member-4","member-1",now);const jwt=await makeToken("member-1");const response=await handleRequest(request("/api/v1/listings/followed-question/replies",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({body:"إجابة مفيدة على السؤال"})}),env(db));assert.equal(response.status,201);assert.equal(db.db.prepare("SELECT count(*) AS n FROM notifications WHERE recipient_id='member-3' AND type='question_answer'").get().n,1);assert.equal(db.db.prepare("SELECT count(*) AS n FROM notifications WHERE recipient_id='member-4' AND type='question_answer'").get().n,0);db.close();});});
test("a user reply reopens a closed support ticket",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding(),now=new Date().toISOString();db.db.prepare("INSERT INTO support_tickets(id,ticket_number,requester_id,requester_name,category,subject,details,status,created_at_value,updated_at_value) VALUES(?,?,?,?,?,?,?,?,?,?)").run("closed-ticket","SAN-CLOSED","member-1","عضو","technical","طلب مساعدة","تفاصيل الطلب","closed",now,now);const jwt=await makeToken("member-1");const response=await handleRequest(request("/api/v1/support/tickets/closed-ticket/messages",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({body:"أضيف معلومة جديدة"})}),env(db));assert.equal(response.status,201);assert.equal((await response.json()).ticket.status,"in_progress");assert.equal(db.db.prepare("SELECT event_type FROM support_events WHERE ticket_id='closed-ticket'").get().event_type,"user_reply_sent");db.close();});});


test("admin status changes and replies persist audit events and notify ticket owners",async()=>{const db=new FakeD1Binding(),now=new Date().toISOString();db.db.prepare("INSERT INTO support_tickets(id,ticket_number,requester_id,requester_name,category,subject,details,status,created_at_value,updated_at_value) VALUES(?,?,?,?,?,?,?,?,?,?)").run("admin-flow","SAN-ADMIN","member-1","عضو","technical","مشكلة","تفاصيل المشكلة","new",now,now);const adminEnv=await makeAdminEnv(db),login=await handleRequest(request("/api/v1/admin/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:"Admin-Test-Password-2026!"})}),adminEnv),token=(await login.json()).token;const status=await handleRequest(request("/api/v1/admin/tickets/status",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({adminToken:token,ticketId:"admin-flow",status:"in_progress"})}),adminEnv);assert.equal(status.status,200);assert.equal((await status.json()).ticket.status,"in_progress");assert.equal(db.db.prepare("SELECT event_type FROM support_events WHERE ticket_id='admin-flow'").get().event_type,"status_changed");const reply=await handleRequest(request("/api/v1/admin/tickets/reply",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({adminToken:token,ticketId:"admin-flow",body:"تمت معالجة المشكلة."})}),adminEnv);assert.equal(reply.status,201);assert.equal((await reply.json()).ticket.status,"waiting_user");const notice=db.db.prepare("SELECT type,title,body FROM notifications WHERE recipient_id='member-1'").get();assert.equal(notice.type,"support_admin_reply");assert.ok(notice.body.includes("SAN-ADMIN"));db.close();});


test("question owner edits are protected and notify followers once per unread update",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding(),now=new Date().toISOString();db.db.prepare("INSERT INTO listings(id,owner_id,kind,post_type,title,description,category,skills_json,city,remote,availability,terms,created_at_value,status) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run("editable-question","member-2","request","question","عنوان قديم","تفاصيل","تعليم","[]","مدني",0,"مرن","عام",now,"open");db.db.prepare("INSERT INTO question_followers(id,listing_id,user_id) VALUES(?,?,?)").run("editable-follow","editable-question","member-3");const other=await makeToken("member-1"),denied=await handleRequest(request("/api/v1/listings/editable-question",{method:"PATCH",headers:{Authorization:"Bearer "+other,"Content-Type":"application/json"},body:JSON.stringify({title:"محاولة غير مصرح بها"})}),env(db));assert.equal(denied.status,403);const owner=await makeToken("member-2"),updated=await handleRequest(request("/api/v1/listings/editable-question",{method:"PATCH",headers:{Authorization:"Bearer "+owner,"Content-Type":"application/json"},body:JSON.stringify({title:"عنوان جديد"})}),env(db));assert.equal(updated.status,200);assert.equal((await updated.json()).listing.title,"عنوان جديد");const again=await handleRequest(request("/api/v1/listings/editable-question",{method:"PATCH",headers:{Authorization:"Bearer "+owner,"Content-Type":"application/json"},body:JSON.stringify({description:"تفاصيل إضافية"})}),env(db));assert.equal(again.status,200);assert.equal(db.db.prepare("SELECT count(*) AS n FROM notifications WHERE recipient_id='member-3' AND type='question_update' AND is_read=0").get().n,1);db.close();});});


test("member-created notifications require a verified underlying interaction and deduplicate unread notices",async()=>{await withFirebaseKeys(async()=>{const db=new FakeD1Binding(),now=new Date().toISOString();db.db.prepare("INSERT INTO social_posts(id,owner_id,owner_name,owner_type,body,created_at_value) VALUES(?,?,?,?,?,?)").run("notify-post","member-2","صاحب المنشور","member","منشور",now);db.db.prepare("INSERT INTO social_reactions(id,post_id,user_id) VALUES(?,?,?)").run("notify-like","notify-post","member-1");const jwt=await makeToken("member-1"),payload={recipientId:"member-2",type:"social_like",targetType:"social_post",targetId:"notify-post",title:"إعجاب جديد",body:"أعجب عضو بمنشورك."};const first=await handleRequest(request("/api/v1/notifications",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify(payload)}),env(db));assert.equal(first.status,201);const duplicate=await handleRequest(request("/api/v1/notifications",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify(payload)}),env(db));assert.equal((await duplicate.json()).duplicate,true);const forged=await handleRequest(request("/api/v1/notifications",{method:"POST",headers:{Authorization:"Bearer "+jwt,"Content-Type":"application/json"},body:JSON.stringify({...payload,targetId:"missing-post"})}),env(db));assert.equal(forged.status,403);db.close();});});
