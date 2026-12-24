const HASURA_URL = String(process.env.NHOST_HASURA_URL || "").replace(/\/+$/, "");
const ADMIN_SECRET = String(process.env.NHOST_ADMIN_SECRET || "");

function sqlLiteral(value) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("invalid-sql-number");
    return String(value);
  }
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  if (value instanceof Date) value = value.toISOString();
  return "'" + String(value).replace(/'/g, "''") + "'";
}

export function bindSqlParameters(sql, params = []) {
  let index = 0;
  let output = "";
  let quote = "";
  for (let i = 0; i < sql.length; i += 1) {
    const char = sql[i];
    if (quote) {
      output += char;
      if (char === quote) {
        if (sql[i + 1] === quote) output += sql[++i];
        else quote = "";
      } else if (char === "\\" && quote === "'") {
        output += sql[++i] || "";
      }
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      output += char;
      continue;
    }
    if (char === "?") {
      if (index >= params.length) throw new Error("sql-parameter-mismatch");
      output += sqlLiteral(params[index++]);
      continue;
    }
    output += char;
  }
  if (index !== params.length) throw new Error("sql-parameter-mismatch");
  // SQLite's NOCASE collation has no PostgreSQL equivalent. Convert the
  // common equality form into an explicit case-insensitive comparison.
  output = output.replace(/([a-zA-Z_][a-zA-Z0-9_.]*)\\s*=\\s*('[^']*(?:''[^']*)*')\\s+COLLATE\\s+NOCASE/gi, "LOWER($1) = LOWER($2)");
  output = output.replace(/\\s+COLLATE\\s+NOCASE/gi, "");
  return output;
}

function rowsFromResult(payload) {
  const result = Array.isArray(payload?.result) ? payload.result : [];
  if (result.length < 2 || !Array.isArray(result[0])) return [];
  const columns = result[0].map(String);
  return result.slice(1).filter(Array.isArray).map(values =>
    Object.fromEntries(columns.map((column, index) => [column, values[index] ?? null])),
  );
}

export function createHasuraStore(options = {}) {
  const endpoint = String(options.endpoint || HASURA_URL).replace(/\/+$/, "");
  const adminSecret = String(options.adminSecret || ADMIN_SECRET);
  const fetcher = options.fetcher || fetch;
  if (!endpoint || !adminSecret) throw new Error("nhost-hasura-admin-connection-required");

  async function execute(sql, params = []) {
    const statement = bindSqlParameters(sql, params);
    const queryUrl = new URL("/v2/query", endpoint).toString();
    const response = await fetcher(queryUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-hasura-admin-secret": adminSecret,
      },
      body: JSON.stringify({
        type: "run_sql",
        args: { source: "default", sql: statement, cascade: false, read_only: false },
      }),
    });
    let payload = null;
    try { payload = await response.json(); } catch { /* reported below */ }
    if (!response.ok || payload?.error) {
      const detail = payload?.error || payload?.message || "Hasura SQL request failed";
      throw new Error("hasura_sql_failed: " + (typeof detail === "string" ? detail : JSON.stringify(detail)));
    }
    return payload || {};
  }

  return {
    async first(sql, params = []) {
      return rowsFromResult(await execute(sql, params))[0] || null;
    },
    async all(sql, params = []) {
      return rowsFromResult(await execute(sql, params));
    },
    async run(sql, params = []) {
      return execute(sql, params);
    },
    async batch(operations) {
      if (!Array.isArray(operations) || operations.length === 0) return [];
      const statements = operations.map(({ sql, params = [] }) => bindSqlParameters(sql, params));
      return execute("BEGIN;\\n" + statements.join(";\\n") + ";\\nCOMMIT;");
    },
  };
}
