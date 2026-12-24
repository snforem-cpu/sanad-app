// Re-run the read-only schema snapshot after additive index changes.
const endpoint = (process.env.APPWRITE_ENDPOINT || "https://fra.cloud.appwrite.io/v1").replace(/\/$/, "");
const projectId = process.env.APPWRITE_PROJECT_ID || "6b2d2fbc00318dc7526e";
const apiKey = process.env.APPWRITE_API_KEY || "";
const databaseId = "sanad";

if (!apiKey) throw new Error("APPWRITE_API_KEY is missing.");

const headers = {
  "X-Appwrite-Project": projectId,
  "X-Appwrite-Key": apiKey,
};

function queryParam(method, values) {
  return `queries[]=${encodeURIComponent(JSON.stringify({ method, values }))}`;
}

async function get(path) {
  const response = await fetch(endpoint + path, { headers });
  const body = await response.text();
  if (!response.ok) {
    throw new Error(`Appwrite read-only audit failed: HTTP ${response.status} for ${path}: ${body.slice(0, 300)}`);
  }
  return JSON.parse(body);
}

const tablesResponse = await get(`/tablesdb/${databaseId}/tables?${queryParam("limit", [100])}`);
const tables = tablesResponse.tables || [];
if (!tables.length) throw new Error("No tables returned; refusing to report an empty database as a valid audit.");

const report = [];
for (const table of tables) {
  const tableId = encodeURIComponent(table.$id);
  const [rows, columns, indexes] = await Promise.all([
    get(`/tablesdb/${databaseId}/tables/${tableId}/rows?${queryParam("limit", [1])}`),
    get(`/tablesdb/${databaseId}/tables/${tableId}/columns?${queryParam("limit", [100])}`),
    get(`/tablesdb/${databaseId}/tables/${tableId}/indexes?${queryParam("limit", [100])}`),
  ]);
  report.push({
    table: table.$id,
    totalRows: rows.total,
    columns: (columns.columns || []).map(column => column.key),
    indexes: (indexes.indexes || []).map(index => ({
      key: index.key,
      type: index.type,
      columns: index.columns,
      orders: index.orders,
      status: index.status,
    })),
  });
}

console.log("SANAD_READ_ONLY_CAPACITY_AUDIT_JSON");
console.log(JSON.stringify({
  projectId,
  databaseId,
  tableCount: report.length,
  tables: report,
  note: "Counts and schema metadata only. No row contents, user identifiers, credentials, or writes were requested."
}, null, 2));
