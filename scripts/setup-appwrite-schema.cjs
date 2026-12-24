const { Client, TablesDB, Permission, Role } = require("node-appwrite");

const endpoint = process.env.APPWRITE_ENDPOINT;
const projectId = process.env.APPWRITE_PROJECT_ID;
const apiKey = process.env.APPWRITE_API_KEY;
const databaseId = "sanad";
const tableId = "listings";
const repliesTableId = "replies";
const conversationsTableId = "conversations";
const messagesTableId = "messages";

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

  let table;
  try {
    table = await tables.getTable({ databaseId, tableId });
    console.log(`Found table: ${table.name} (${table.$id})`);
  } catch (error) {
    if (error.code !== 404 && error.type !== "table_not_found") throw error;
    table = await tables.createTable({
      databaseId,
      tableId,
      name: "SANAD Listings",
      rowSecurity: true,
      permissions: [Permission.read(Role.any()), Permission.create(Role.users())],
    });
    console.log(`Created table: ${table.name} (${table.$id})`);
  }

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
    { key: "ownerName", create: () => tables.createVarcharColumn({ databaseId, tableId, key: "ownerName", size: 100, required: false }) },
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
    { key: "status", create: () => tables.createEnumColumn({ databaseId, tableId, key: "status", elements: ["open", "completed"], required: false }) },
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
    { key: "ownerName", create: () => tables.createVarcharColumn({ databaseId, tableId: repliesTableId, key: "ownerName", size: 100, required: false }) },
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

  async function ensureIndex(targetTableId, indexKey, columns, type = "key") {
    const indexes = await tables.listIndexes({ databaseId, tableId: targetTableId, total: false });
    const existingIndex = indexes.indexes.find((index) => index.$id === indexKey || index.key === indexKey);
    if (existingIndex && existingIndex.type === type) {
      console.log(`Index already exists in ${targetTableId}: ${indexKey}`);
      return;
    }
    if (existingIndex && type === "unique" && existingIndex.type !== "unique") {
      console.log(`Replacing non-unique index with unique index: ${indexKey}`);
      await tables.deleteIndex({ databaseId, tableId: targetTableId, key: indexKey });
    }
    try {
      await tables.createIndex({
        databaseId,
        tableId: targetTableId,
        key: indexKey,
        type,
        columns,
        orders: columns.map(() => "ASC"),
      });
      console.log(`Created index in ${targetTableId}: ${indexKey}`);
    } catch (error) {
      if (error.code === 409 || error.type === "column_index_already_exists") {
        console.log(`Index already exists in Appwrite: ${indexKey}`);
        return;
      }
      throw error;
    }
  }

  await ensureIndex(repliesTableId, "listingId_index", ["listingId"]);

  console.log("SANAD Appwrite schema is ready: listings and public-readable, authenticated-write replies.");

  async function ensureTable(tableId, name, permissions = [Permission.create(Role.users())]) {
    const currentTables = await tables.listTables({ databaseId, total: false });
    const found = currentTables.tables.find((item) => item.$id === tableId);
    if (!found) {
      console.log(`Creating ${tableId} table...`);
      try {
        await tables.createTable({ databaseId, tableId, name, rowSecurity: true, permissions });
      } catch (error) {
        if (error.code !== 409 && error.type !== "table_already_exists") throw error;
        const raced = await tables.getTable({ databaseId, tableId });
        await tables.updateTable({ databaseId, tableId, name: raced.name, rowSecurity: true, permissions });
      }
      return;
    }
    await tables.updateTable({
      databaseId,
      tableId,
      name: found.name,
      rowSecurity: true,
      permissions,
    });
  }

  async function ensureColumns(targetTableId, definitions) {
    const current = await tables.listColumns({ databaseId, tableId: targetTableId, total: false });
    const keys = new Set(current.columns.map((column) => column.key));
    for (const definition of definitions) {
      if (keys.has(definition.key)) {
        console.log(`Column already exists in ${targetTableId}: ${definition.key}`);
        continue;
      }
      console.log(`Creating ${targetTableId} column: ${definition.key}`);
      await definition.create();
      await waitForReady(definition.key, targetTableId);
    }
  }


  const publicInteractionPermissions = [Permission.read(Role.any()), Permission.create(Role.users()), Permission.update(Role.users()), Permission.delete(Role.users())];
  const interactionsTableId = "interactions";
  const followersTableId = "question_followers";

  await ensureTable(interactionsTableId, "SANAD Interactions", publicInteractionPermissions);
  await ensureColumns(interactionsTableId, [
    { key: "targetType", create: () => tables.createEnumColumn({ databaseId, tableId: interactionsTableId, key: "targetType", elements: ["listing", "reply"], required: true }) },
    { key: "targetId", create: () => tables.createVarcharColumn({ databaseId, tableId: interactionsTableId, key: "targetId", size: 36, required: true }) },
    { key: "userId", create: () => tables.createVarcharColumn({ databaseId, tableId: interactionsTableId, key: "userId", size: 36, required: true }) },
    { key: "reactionType", create: () => tables.createEnumColumn({ databaseId, tableId: interactionsTableId, key: "reactionType", elements: ["like", "endorse"], required: true }) },
  ]);
  await ensureIndex(interactionsTableId, "targetType_targetId_index", ["targetType", "targetId"]);
  await ensureIndex(interactionsTableId, "interaction_unique_index", ["targetType", "targetId", "userId", "reactionType"], "unique");

  await ensureTable(followersTableId, "SANAD Question Followers", publicInteractionPermissions);
  await ensureColumns(followersTableId, [
    { key: "listingId", create: () => tables.createVarcharColumn({ databaseId, tableId: followersTableId, key: "listingId", size: 36, required: true }) },
    { key: "userId", create: () => tables.createVarcharColumn({ databaseId, tableId: followersTableId, key: "userId", size: 36, required: true }) },
  ]);
  await ensureIndex(followersTableId, "question_follower_unique_index", ["listingId", "userId"], "unique");
  await ensureIndex(followersTableId, "question_followers_listing_index", ["listingId"]);

  console.log("SANAD question follows and unique reactions schema is ready.");

  await ensureTable(conversationsTableId, "SANAD Conversations");
  await ensureColumns(conversationsTableId, [
    { key: "listingId", create: () => tables.createVarcharColumn({ databaseId, tableId: conversationsTableId, key: "listingId", size: 36, required: true }) },
    { key: "listingTitle", create: () => tables.createVarcharColumn({ databaseId, tableId: conversationsTableId, key: "listingTitle", size: 160, required: true }) },
    { key: "participantIds", create: () => tables.createVarcharColumn({ databaseId, tableId: conversationsTableId, key: "participantIds", size: 36, required: true, array: true }) },
    { key: "participantOneId", create: () => tables.createVarcharColumn({ databaseId, tableId: conversationsTableId, key: "participantOneId", size: 36, required: false }) },
    { key: "participantTwoId", create: () => tables.createVarcharColumn({ databaseId, tableId: conversationsTableId, key: "participantTwoId", size: 36, required: false }) },
    { key: "createdAt", create: () => tables.createDatetimeColumn({ databaseId, tableId: conversationsTableId, key: "createdAt", required: true }) },
    { key: "updatedAt", create: () => tables.createDatetimeColumn({ databaseId, tableId: conversationsTableId, key: "updatedAt", required: true }) },
  ]);

  await ensureTable(messagesTableId, "SANAD Messages");
  await ensureColumns(messagesTableId, [
    { key: "conversationId", create: () => tables.createVarcharColumn({ databaseId, tableId: messagesTableId, key: "conversationId", size: 36, required: true }) },
    { key: "senderId", create: () => tables.createVarcharColumn({ databaseId, tableId: messagesTableId, key: "senderId", size: 36, required: true }) },
    { key: "body", create: () => tables.createTextColumn({ databaseId, tableId: messagesTableId, key: "body", required: true }) },
    { key: "createdAt", create: () => tables.createDatetimeColumn({ databaseId, tableId: messagesTableId, key: "createdAt", required: true }) },
    { key: "deliveredAt", create: () => tables.createDatetimeColumn({ databaseId, tableId: messagesTableId, key: "deliveredAt", required: false }) },
    { key: "readAt", create: () => tables.createDatetimeColumn({ databaseId, tableId: messagesTableId, key: "readAt", required: false }) },
  ]);

  await ensureIndex(conversationsTableId, "listingId_index", ["listingId"]);
  await ensureIndex(conversationsTableId, "participantOneId_index", ["participantOneId"]);
  await ensureIndex(conversationsTableId, "participantTwoId_index", ["participantTwoId"]);
  await ensureIndex(messagesTableId, "conversationId_index", ["conversationId"]);

  console.log("SANAD messaging schema is ready: private conversations and messages.");


}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
