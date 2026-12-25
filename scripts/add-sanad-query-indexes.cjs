const { Client, TablesDB } = require("node-appwrite");

const endpoint = process.env.APPWRITE_ENDPOINT || "https://fra.cloud.appwrite.io/v1";
const projectId = process.env.APPWRITE_PROJECT_ID || "6b2d2fbc00318dc7526e";
const apiKey = process.env.APPWRITE_API_KEY || "";
const databaseId = "sanad";

if (!apiKey) throw new Error("APPWRITE_API_KEY is missing.");

const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const tables = new TablesDB(client);

// Additive indexes only. These match existing filters/sorts in the application.
// Never delete, replace, or alter existing indexes or table rows in this workflow.
const definitions = [
  { tableId: "user_blocks", key: "blocker_by_index", columns: ["blockerId"], type: "key" },
  { tableId: "social_posts", key: "sharedPostId_index", columns: ["sharedPostId"], type: "key" },
  { tableId: "social_posts", key: "owner_sharedPostId_index", columns: ["ownerId", "sharedPostId"], type: "key" },
  { tableId: "social_posts", key: "createdAt_index", columns: ["createdAt"], type: "key" },
  { tableId: "social_follows", key: "followerId_createdAt_index", columns: ["followerId", "createdAt"], type: "key" },
  { tableId: "social_follows", key: "ownerId_createdAt_index", columns: ["ownerId", "createdAt"], type: "key" },
  { tableId: "question_followers", key: "userId_index", columns: ["userId"], type: "key" },
  { tableId: "listings", key: "createdAt_index", columns: ["createdAt"], type: "key" },
  { tableId: "listings", key: "ownerId_createdAt_index", columns: ["ownerId", "createdAt"], type: "key" },
  { tableId: "replies", key: "listingId_createdAt_index", columns: ["listingId", "createdAt"], type: "key" },
  { tableId: "replies", key: "ownerId_createdAt_index", columns: ["ownerId", "createdAt"], type: "key" },
  { tableId: "messages", key: "conversationId_createdAt_index", columns: ["conversationId", "createdAt"], type: "key" },
  { tableId: "feed_events", key: "ownerId_eventType_createdAt_index", columns: ["ownerId", "eventType", "createdAt"], orders: ["ASC", "ASC", "DESC"], type: "key" },
  { tableId: "user_blocks", key: "blocked_by_index", columns: ["blockedId"], type: "key" },
  { tableId: "feed_events", key: "userId_createdAt_index", columns: ["userId", "createdAt"], orders: ["ASC", "DESC"], type: "key" },
  { tableId: "social_reactions", key: "postId_userId_index", columns: ["postId", "userId"], type: "key" },
  { tableId: "social_comments", key: "postId_createdAt_index", columns: ["postId", "createdAt"], orders: ["ASC", "ASC"], type: "key" },
];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ensureIndex({ tableId, key, columns, orders, type }) {
  const current = await tables.listIndexes({ databaseId, tableId, total: false });
  let index = current.indexes.find((item) => item.$id === key || item.key === key);

  if (index) {
    const sameColumns = JSON.stringify(index.columns || []) === JSON.stringify(columns);
    if (index.type !== type || !sameColumns) {
      throw new Error(`Existing index ${tableId}.${key} has a different definition; refusing to replace it.`);
    }
    console.log(`Existing index verified: ${tableId}.${key} (${index.status})`);
  } else {
    await tables.createIndex({
      databaseId,
      tableId,
      key,
      type,
      columns,
      orders: orders || columns.map(() => "ASC"),
    });
    console.log(`Created index: ${tableId}.${key}`);
  }

  for (let attempt = 0; attempt < 60; attempt += 1) {
    const refreshed = await tables.listIndexes({ databaseId, tableId, total: false });
    index = refreshed.indexes.find((item) => item.$id === key || item.key === key);
    if (index?.status === "available") {
      console.log(`Index ready: ${tableId}.${key}`);
      return;
    }
    if (index?.status === "failed") {
      throw new Error(`Index build failed: ${tableId}.${key}: ${index.error || "unknown error"}`);
    }
    await sleep(2000);
  }
  throw new Error(`Timed out waiting for index: ${tableId}.${key}`);
}

async function main() {
  for (const definition of definitions) {
    await ensureIndex(definition);
  }
  console.log("SANAD additive index setup completed. No rows or existing indexes were modified.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
