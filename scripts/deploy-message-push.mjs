import { spawnSync } from "node:child_process";
import { rm, writeFile } from "node:fs/promises";

const endpoint = process.env.APPWRITE_ENDPOINT || "https://fra.cloud.appwrite.io/v1";
const projectId = process.env.APPWRITE_PROJECT_ID || "6b2d2fbc00318dc7526e";
const apiKey = process.env.APPWRITE_API_KEY;
const functionId = process.env.APPWRITE_FUNCTION_ID || "6b26a094002b222b2ef7";
const functionName = "SANAD Message Push";

if (!apiKey) throw new Error("APPWRITE_API_KEY is required.");

const headers = {
  "X-Appwrite-Project": projectId,
  "X-Appwrite-Key": apiKey,
  "Content-Type": "application/json",
};

const check = await fetch(`${endpoint}/functions/${encodeURIComponent(functionId)}`, { headers });
if (check.ok) {
  const existing = await check.json();
  if (existing.name !== functionName) {
    throw new Error("Refusing to overwrite a different Appwrite function with this ID.");
  }
} else if (check.status !== 404) {
  throw new Error(`Appwrite function preflight failed (HTTP ${check.status}).`);
}

const config = {
  projectId,
  endpoint,
  functions: [{
    $id: functionId,
    name: functionName,
    runtime: "node-22",
    path: "functions/message-push",
    entrypoint: "index.js",
    commands: "npm install",
    execute: ["any"],
    events: [
      "tablesdb.sanad.tables.messages.rows.*.create",
      "tablesdb.sanad.tables.replies.rows.*.create",
      "tablesdb.sanad.tables.listings.rows.*.update",
      "tablesdb.sanad.tables.notifications.rows.*.create",
      "tablesdb.sanad.tables.collaborations.rows.*.create",
      "tablesdb.sanad.tables.collaborations.rows.*.update"
    ],
    schedule: "",
    interval: 0,
    timeout: 30,
    enabled: true,
    logging: true,
    ignore: ["node_modules", ".git"],
    scopes: ["rows.read", "rows.write", "messages.write"]
  }]
};

const configPath = "appwrite.config.json";
await writeFile(configPath, JSON.stringify(config, null, 2), { mode: 0o600 });

function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit", env: process.env });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with status ${result.status}`);
}

try {
  run("appwrite", ["client", "--endpoint", endpoint, "--project-id", projectId, "--key", apiKey]);
  run("appwrite", ["push", "functions", "--function-id", functionId, "--force"]);
  const verify = await fetch(`${endpoint}/functions/${encodeURIComponent(functionId)}`, { headers });
  if (!verify.ok) throw new Error(`Function deployment could not be verified (HTTP ${verify.status}).`);
  const saved = await verify.json();
  if (saved.name !== functionName || saved.enabled !== true) {
    throw new Error("Appwrite function configuration did not match the requested deployment.");
  }
  console.log("SANAD Message Push function deployed and verified.");
} finally {
  await rm(configPath, { force: true });
}
