import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createD1Store } from "../backend/worker/src/d1.js";

class FakeD1Binding {
  constructor() {
    this.db = new DatabaseSync(":memory:");
    this.db.exec("CREATE TABLE items (id TEXT PRIMARY KEY, value TEXT NOT NULL UNIQUE)");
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
}

test("D1 store requires a prepared-statement and batch binding", () => {
  assert.throws(() => createD1Store(null), /d1-binding-required/);
  assert.throws(() => createD1Store({ prepare() {} }), /d1-binding-required/);
});

test("D1 store first returns one row or null", async () => {
  const binding = new FakeD1Binding();
  const store = createD1Store(binding);
  await store.run("INSERT INTO items(id,value) VALUES(?,?)", ["1","one"]);
  assert.deepEqual(await store.first("SELECT * FROM items WHERE id=?", ["1"]), { id: "1", value: "one" });
  assert.equal(await store.first("SELECT * FROM items WHERE id=?", ["missing"]), null);
});

test("D1 store all returns an array of rows", async () => {
  const binding = new FakeD1Binding();
  const store = createD1Store(binding);
  await store.run("INSERT INTO items(id,value) VALUES(?,?)", ["1","one"]);
  await store.run("INSERT INTO items(id,value) VALUES(?,?)", ["2","two"]);
  assert.deepEqual(await store.all("SELECT * FROM items ORDER BY id"), [
    { id: "1", value: "one" }, { id: "2", value: "two" },
  ]);
});

test("D1 store run forwards bound parameters and result metadata", async () => {
  const binding = new FakeD1Binding();
  const store = createD1Store(binding);
  const result = await store.run("INSERT INTO items(id,value) VALUES(?,?)", ["1","one"]);
  assert.equal(result.success, true);
  assert.equal(result.meta.changes, 1);
});

test("D1 store batch executes a group of statements atomically", async () => {
  const binding = new FakeD1Binding();
  const store = createD1Store(binding);
  const result = await store.batch([
    { sql: "INSERT INTO items(id,value) VALUES(?,?)", params: ["1","one"] },
    { sql: "INSERT INTO items(id,value) VALUES(?,?)", params: ["2","two"] },
  ]);
  assert.equal(result.length, 2);
  assert.equal((await store.all("SELECT * FROM items")).length, 2);
});

test("D1 store batch failure rolls back earlier statements", async () => {
  const binding = new FakeD1Binding();
  const store = createD1Store(binding);
  await assert.rejects(() => store.batch([
    { sql: "INSERT INTO items(id,value) VALUES(?,?)", params: ["1","one"] },
    { sql: "INSERT INTO items(id,value) VALUES(?,?)", params: ["2","one"] },
  ]), /UNIQUE constraint failed/);
  assert.equal((await store.all("SELECT * FROM items")).length, 0);
});

test("D1 store empty batch is a safe no-op", async () => {
  const binding = new FakeD1Binding();
  const store = createD1Store(binding);
  assert.deepEqual(await store.batch([]), []);
});
