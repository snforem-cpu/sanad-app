const { Client, TablesDB, Permission, Role, Query } = require("node-appwrite");

const endpoint = process.env.APPWRITE_ENDPOINT || "https://fra.cloud.appwrite.io/v1";
const projectId = process.env.APPWRITE_PROJECT_ID || "6b263b09001dc986c50a";
const apiKey = process.env.APPWRITE_API_KEY;
const databaseId = "sanad";
if (!apiKey) throw new Error("APPWRITE_API_KEY is required.");

const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const tables = new TablesDB(client);

async function waitForColumn(tableId, key) {
  for (let i = 0; i < 30; i += 1) {
    const column = await tables.getColumn({ databaseId, tableId, key });
    if (column.status === "available") return;
    if (column.status === "failed") throw new Error(`Column ${tableId}.${key} failed: ${column.error || "unknown"}`);
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error(`Timed out waiting for ${tableId}.${key}`);
}

async function ensureTable(tableId, name) {
  try {
    const found = await tables.getTable({ databaseId, tableId });
    await tables.updateTable({ databaseId, tableId, name, rowSecurity: true, permissions: [] });
    console.log(`Secured existing table ${tableId}`);
    return found;
  } catch (error) {
    if (error.code !== 404 && error.type !== "table_not_found") throw error;
    await tables.createTable({ databaseId, tableId, name, rowSecurity: true, permissions: [] });
    console.log(`Created private table ${tableId}`);
  }
}

async function ensureColumns(tableId, definitions) {
  const result = await tables.listColumns({ databaseId, tableId, total: false });
  const existing = new Set(result.columns.map((column) => column.key));
  for (const definition of definitions) {
    if (existing.has(definition.key)) continue;
    await definition.create();
    await waitForColumn(tableId, definition.key);
    console.log(`Created ${tableId}.${definition.key}`);
  }
}

async function ensureIndex(tableId, key, columns) {
  const result = await tables.listIndexes({ databaseId, tableId, total: false });
  if (result.indexes.some((index) => index.key === key || index.$id === key)) return;
  try {
    await tables.createIndex({ databaseId, tableId, key, type: "key", columns, orders: columns.map(() => "ASC") });
  } catch (error) {
    if (error.code !== 409 && error.type !== "index_already_exists") throw error;
  }
}

async function main() {
  await ensureTable("support_tickets", "SANAD Private Support Tickets");
  await ensureColumns("support_tickets", [
    { key: "ticketNumber", create: () => tables.createVarcharColumn({ databaseId, tableId: "support_tickets", key: "ticketNumber", size: 24, required: true }) },
    { key: "sourceReportId", create: () => tables.createVarcharColumn({ databaseId, tableId: "support_tickets", key: "sourceReportId", size: 36, required: false }) },
    { key: "requesterId", create: () => tables.createVarcharColumn({ databaseId, tableId: "support_tickets", key: "requesterId", size: 36, required: true }) },
    { key: "requesterName", create: () => tables.createVarcharColumn({ databaseId, tableId: "support_tickets", key: "requesterName", size: 120, required: false }) },
    { key: "category", create: () => tables.createEnumColumn({ databaseId, tableId: "support_tickets", key: "category", elements: ["report", "complaint", "technical", "suggestion"], required: true }) },
    { key: "subject", create: () => tables.createVarcharColumn({ databaseId, tableId: "support_tickets", key: "subject", size: 180, required: true }) },
    { key: "details", create: () => tables.createTextColumn({ databaseId, tableId: "support_tickets", key: "details", required: true }) },
    { key: "targetReference", create: () => tables.createVarcharColumn({ databaseId, tableId: "support_tickets", key: "targetReference", size: 500, required: false }) },
    { key: "status", create: () => tables.createEnumColumn({ databaseId, tableId: "support_tickets", key: "status", elements: ["new", "in_progress", "waiting_user", "resolved", "closed"], required: true }) },
    { key: "createdAt", create: () => tables.createDatetimeColumn({ databaseId, tableId: "support_tickets", key: "createdAt", required: true }) },
    { key: "updatedAt", create: () => tables.createDatetimeColumn({ databaseId, tableId: "support_tickets", key: "updatedAt", required: true }) },
  ]);
  await ensureIndex("support_tickets", "support_requester_index", ["requesterId"]);
  await ensureIndex("support_tickets", "support_status_index", ["status"]);
  await ensureIndex("support_tickets", "support_ticket_number_index", ["ticketNumber"]);

  await ensureTable("support_messages", "SANAD Private Support Conversation");
  await ensureColumns("support_messages", [
    { key: "ticketId", create: () => tables.createVarcharColumn({ databaseId, tableId: "support_messages", key: "ticketId", size: 36, required: true }) },
    { key: "senderType", create: () => tables.createEnumColumn({ databaseId, tableId: "support_messages", key: "senderType", elements: ["user", "admin"], required: true }) },
    { key: "senderId", create: () => tables.createVarcharColumn({ databaseId, tableId: "support_messages", key: "senderId", size: 36, required: false }) },
    { key: "body", create: () => tables.createTextColumn({ databaseId, tableId: "support_messages", key: "body", required: true }) },
    { key: "createdAt", create: () => tables.createDatetimeColumn({ databaseId, tableId: "support_messages", key: "createdAt", required: true }) },
  ]);
  await ensureIndex("support_messages", "support_messages_ticket_index", ["ticketId"]);

  await ensureTable("support_events", "SANAD Private Support Audit Trail");
  await ensureColumns("support_events", [
    { key: "ticketId", create: () => tables.createVarcharColumn({ databaseId, tableId: "support_events", key: "ticketId", size: 36, required: true }) },
    { key: "actorType", create: () => tables.createEnumColumn({ databaseId, tableId: "support_events", key: "actorType", elements: ["user", "admin", "system"], required: true }) },
    { key: "actorId", create: () => tables.createVarcharColumn({ databaseId, tableId: "support_events", key: "actorId", size: 36, required: false }) },
    { key: "eventType", create: () => tables.createVarcharColumn({ databaseId, tableId: "support_events", key: "eventType", size: 40, required: true }) },
    { key: "details", create: () => tables.createVarcharColumn({ databaseId, tableId: "support_events", key: "details", size: 500, required: false }) },
    { key: "createdAt", create: () => tables.createDatetimeColumn({ databaseId, tableId: "support_events", key: "createdAt", required: true }) },
  ]);
  await ensureIndex("support_events", "support_events_ticket_index", ["ticketId"]);

  // Migrate historical member reports into the private ticket inbox, idempotently.
  try {
    const legacy = await tables.listRows({ databaseId, tableId: "reports", queries: [Query.limit(500)] });
    let migrated = 0;
    for (const report of legacy.rows) {
      const exists = await tables.listRows({ databaseId, tableId: "support_tickets", queries: [Query.equal("sourceReportId", [report.$id]), Query.limit(1)] });
      if (exists.rows.length) continue;
      const createdAt = report.createdAt || new Date().toISOString();
      const targetReference = String(report.targetType || "content") + ":" + String(report.targetId || "");
      const details = ("سبب البلاغ: " + String(report.reason || "بلاغ سابق") + (report.details ? "\\n\\n" + report.details : "")).slice(0, 4000);
      const ticket = await tables.createRow({
        databaseId, tableId: "support_tickets", rowId: ID.unique(),
        data: {
          ticketNumber: "SAN-OLD-" + report.$id.slice(0, 8).toUpperCase(),
          sourceReportId: report.$id, requesterId: report.reporterId,
          requesterName: "", category: "report",
          subject: ("بلاغ سابق عن " + String(report.targetType || "محتوى")).slice(0, 180),
          details, targetReference,
          status: report.status === "open" ? "new" : (["resolved", "closed"].includes(report.status) ? "resolved" : "in_progress"),
          createdAt, updatedAt: createdAt,
        },
        permissions: [],
      });
      await tables.createRow({
        databaseId, tableId: "support_messages", rowId: ID.unique(),
        data: { ticketId: ticket.$id, senderType: "user", senderId: report.reporterId, body: details, createdAt },
        permissions: [],
      });
      await tables.createRow({
        databaseId, tableId: "support_events", rowId: ID.unique(),
        data: { ticketId: ticket.$id, actorType: "system", actorId: "", eventType: "legacy_report_migrated", details: "تم نقل البلاغ السابق إلى صندوق التذاكر.", createdAt },
        permissions: [],
      });
      migrated += 1;
    }
    console.log("Migrated " + migrated + " historical reports into private support tickets.");
  } catch (error) {
    if (error.code !== 404 && error.type !== "table_not_found") throw error;
    console.log("No legacy reports table found; migration skipped.");
  }
  console.log("Private SANAD support schema and audit trail are ready. Table-level permissions are intentionally empty; access is mediated by the server function.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
