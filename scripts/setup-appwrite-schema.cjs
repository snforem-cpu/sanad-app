const { Client, TablesDB, Permission, Role } = require("node-appwrite");

const endpoint = process.env.APPWRITE_ENDPOINT;
const projectId = process.env.APPWRITE_PROJECT_ID;
const apiKey = process.env.APPWRITE_API_KEY;
const databaseId = "sanad";
const tableId = "listings";
const repliesTableId = "replies";

if (!endpoint || !projectId || !apiKey) {
  throw new Error("Missing Appwrite setup environment variables.");
}

const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const tables = new TablesDB(client);

async function waitForReady(key, targetTableId = tableId) {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const column = await tables.getColumn({ databaseId, tableId: targetTableId, key });
    if (column.status === "available") return;
    if (column.status === "failed") throw new Error(`Column ${key} failed: ${column.error || "unknown error"}`);
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error(`Timed out waiting for column ${key} to become available.`);
}

async function main() {
  const database = await tables.get({ databaseId });
  console.log(`Connected to Appwrite database: ${database.name} (${database.$id})`);

  const table = await tables.getTable({ databaseId, tableId });
  console.log(`Found table: ${table.name} (${table.$id})`);

  await tables.updateTable({
    databaseId,
    tableId,
    name: table.name,
    rowSecurity: true,
    permissions: [Permission.read(Role.any()), Permission.create(Role.users())],
  });
  console.log("Enabled public read, authenticated create, and row-level security.");

  const definitions = [
    { key: "ownerId", create: () => tables.createVarcharColumn({ databaseId, tableId, key: "ownerId", size: 36, required: true }) },
    { key: "postType", create: () => tables.createVarcharColumn({ databaseId, tableId, key: "postType", size: 20, required: false }) },
    { key: "kind", create: () => tables.createEnumColumn({ databaseId, tableId, key: "kind", elements: ["request", "offer"], required: true }) },
    { key: "title", create: () => tables.createVarcharColumn({ databaseId, tableId, key: "title", size: 160, required: true }) },
    { key: "description", create: () => tables.createTextColumn({ databaseId, tableId, key: "description", required: true }) },
    { key: "category", create: () => tables.createVarcharColumn({ databaseId, tableId, key: "category", size: 120, required: true }) },
    { key: "skills", create: () => tables.createVarcharColumn({ databaseId, tableId, key: "skills", size: 100, required: false, array: true }) },
    { key: "city", create: () => tables.createVarcharColumn({ databaseId, tableId, key: "city", size: 80, required: true }) },
    { key: "remote", create: () => tables.createBooleanColumn({ databaseId, tableId, key: "remote", required: true }) },
    { key: "availability", create: () => tables.createVarcharColumn({ databaseId, tableId, key: "availability", size: 80, required: true }) },
    { key: "terms", create: () => tables.createVarcharColumn({ databaseId, tableId, key: "terms", size: 120, required: true }) },
    { key: "createdAt", create: () => tables.createDatetimeColumn({ databaseId, tableId, key: "createdAt", required: true }) },
  ];

  const existing = await tables.listColumns({ databaseId, tableId, total: false });
  const existingKeys = new Set(existing.columns.map((column) => column.key));

  for (const definition of definitions) {
    if (existingKeys.has(definition.key)) {
      console.log(`Column already exists: ${definition.key}`);
      continue;
    }
    console.log(`Creating column: ${definition.key}`);
    await definition.create();
    await waitForReady(definition.key);
  }

  const allTables = await tables.listTables({ databaseId, total: false });
  let repliesTable = allTables.tables.find((item) => item.$id === repliesTableId);
  if (!repliesTable) {
    console.log("Creating replies table...");
    repliesTable = await tables.createTable({
      databaseId,
      tableId: repliesTableId,
      name: "SANAD Replies",
      rowSecurity: true,
      permissions: [Permission.read(Role.any()), Permission.create(Role.users())],
    });
  } else {
    await tables.updateTable({
      databaseId,
      tableId: repliesTableId,
      name: repliesTable.name,
      rowSecurity: true,
      permissions: [Permission.read(Role.any()), Permission.create(Role.users())],
    });
  }

  const replyDefinitions = [
    { key: "listingId", create: () => tables.createVarcharColumn({ databaseId, tableId: repliesTableId, key: "listingId", size: 36, required: true }) },
    { key: "ownerId", create: () => tables.createVarcharColumn({ databaseId, tableId: repliesTableId, key: "ownerId", size: 36, required: true }) },
    { key: "body", create: () => tables.createTextColumn({ databaseId, tableId: repliesTableId, key: "body", required: true }) },
    { key: "createdAt", create: () => tables.createDatetimeColumn({ databaseId, tableId: repliesTableId, key: "createdAt", required: true }) },
  ];
  const replyColumns = await tables.listColumns({ databaseId, tableId: repliesTableId, total: false });
  const replyColumnKeys = new Set(replyColumns.columns.map((column) => column.key));
  for (const definition of replyDefinitions) {
    if (replyColumnKeys.has(definition.key)) {
      console.log(`Reply column already exists: ${definition.key}`);
      continue;
    }
    console.log(`Creating reply column: ${definition.key}`);
    await definition.create();
    await waitForReady(definition.key, repliesTableId);
  }

  const replyIndexes = await tables.listIndexes({ databaseId, tableId: repliesTableId, total: false });
  if (!replyIndexes.indexes.some((index) => index.$id === "listingId_index")) {
    console.log("Creating replies listingId index...");
    await tables.createIndex({
      databaseId,
      tableId: repliesTableId,
      key: "listingId_index",
      type: "key",
      columns: ["listingId"],
      orders: ["ASC"],
    });
  }

  console.log("SANAD Appwrite schema is ready: listings and public-readable, authenticated-write replies.");

}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
