import test from "node:test";
import assert from "node:assert/strict";
import { bindSqlParameters, createHasuraStore } from "../backend/worker/src/hasura-store.js";

test("bindSqlParameters safely quotes values and preserves question marks inside SQL strings", () => {
  const sql = bindSqlParameters(
    "SELECT * FROM user_profiles WHERE email = ? COLLATE NOCASE AND bio = '?' AND user_id = ?",
    ["O'Brien@example.com", "user-1"],
  );
  assert.equal(
    sql,
    "SELECT * FROM user_profiles WHERE LOWER(email) = LOWER('O''Brien@example.com') AND bio = '?' AND user_id = 'user-1'",
  );
});

test("bindSqlParameters rejects missing and unused parameters", () => {
  assert.throws(() => bindSqlParameters("SELECT ?", []), /sql-parameter-mismatch/);
  assert.throws(() => bindSqlParameters("SELECT 1", ["unused"]), /sql-parameter-mismatch/);
});

test("Hasura store maps run_sql tuple results into row objects", async () => {
  const calls = [];
  const store = createHasuraStore({
    endpoint: "https://hasura.example.test",
    adminSecret: "test-secret",
    fetcher: async (url, init) => {
      calls.push({ url, init, body: JSON.parse(init.body) });
      return new Response(JSON.stringify({
        result_type: "TuplesOk",
        result: [["id", "display_name"], ["u1", "Member One"]],
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  });
  const row = await store.first("SELECT id, display_name FROM user_profiles WHERE user_id = ?", ["u1"]);
  assert.deepEqual(row, { id: "u1", display_name: "Member One" });
  assert.equal(calls[0].url, "https://hasura.example.test/v2/query");
  assert.equal(calls[0].body.type, "run_sql");
  assert.equal(calls[0].body.args.source, "default");
  assert.equal(calls[0].body.args.sql, "SELECT id, display_name FROM user_profiles WHERE user_id = 'u1'");
  assert.equal(calls[0].init.headers["x-hasura-admin-secret"], "test-secret");
});

test("Hasura store executes batch statements in one transaction", async () => {
  let sql = "";
  const store = createHasuraStore({
    endpoint: "https://hasura.example.test",
    adminSecret: "test-secret",
    fetcher: async (_url, init) => {
      sql = JSON.parse(init.body).args.sql;
      return new Response(JSON.stringify({ result_type: "CommandOk", result: [] }), { status: 200 });
    },
  });
  await store.batch([
    { sql: "INSERT INTO user_profiles(id) VALUES(?)", params: ["one"] },
    { sql: "DELETE FROM user_profiles WHERE id=?", params: ["two"] },
  ]);
  assert.match(sql, /^BEGIN;/);
  assert.match(sql, /VALUES\('one'\)/);
  assert.match(sql, /WHERE id='two'/);
  assert.match(sql, /COMMIT;$/);
});
