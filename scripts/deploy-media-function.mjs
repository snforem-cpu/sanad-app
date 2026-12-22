import { spawnSync } from "node:child_process";
import { writeFile, rm } from "node:fs/promises";

const required = ["APPWRITE_API_KEY", "B2_KEY_ID", "B2_APPLICATION_KEY"];
for (const key of required) {
  if (!process.env[key]?.trim()) {
    console.error(`Missing required GitHub secret: ${key}`);
    process.exit(1);
  }
}

const endpoint = process.env.APPWRITE_ENDPOINT || "https://fra.cloud.appwrite.io/v1";
const projectId = process.env.APPWRITE_PROJECT_ID || "6b263b09001dc986c50a";
const functionId = process.env.APPWRITE_FUNCTION_ID || "sanad-media-storage";
const functionName = "SANAD Backblaze Media Storage";
const apiKey = process.env.APPWRITE_API_KEY;

const headers = {
  "X-Appwrite-Project": projectId,
  "X-Appwrite-Key": apiKey,
  "Content-Type": "application/json",
};

const check = await fetch(`${endpoint}/functions/${encodeURIComponent(functionId)}`, { headers });
if (check.ok) {
  const existing = await check.json();
  if (existing.name !== functionName) {
    console.error("Refusing to overwrite an existing Appwrite function with a different name.");
    process.exit(1);
  }
} else if (check.status !== 404) {
  console.error(`Appwrite preflight failed with HTTP ${check.status}; verify API key scopes and endpoint.`);
  process.exit(1);
}

const secretVars = [
  { key: "SANAD_API_KEY", value: apiKey, secret: true },
  { key: "SANAD_PROJECT_ID", value: projectId, secret: false },
  { key: "SANAD_ENDPOINT", value: endpoint, secret: false },
  { key: "B2_KEY_ID", value: process.env.B2_KEY_ID, secret: true },
  { key: "B2_APPLICATION_KEY", value: process.env.B2_APPLICATION_KEY, secret: true },
];
const plainVars = [
  { key: "B2_BUCKET_NAME", value: "sanad-community-media", secret: false },
  { key: "B2_S3_ENDPOINT", value: "https://s3.eu-central-003.backblazeb2.com", secret: false },
  { key: "B2_REGION", value: "eu-central-003", secret: false },
  { key: "DEBUG_MEDIA", value: "true", secret: false },
];

const config = {
  projectId,
  endpoint,
  functions: [{
    $id: functionId,
    name: functionName,
    runtime: "node-22",
    path: "functions/media-storage",
    entrypoint: "index.js",
    commands: "npm install",
    execute: ["any"],
    events: [],
    schedule: "",
    interval: 0,
    timeout: 30,
    enabled: true,
    logging: true,
    ignore: ["node_modules", ".git"],
    scopes: [],
  }],
};

// Add the optional mediaKeys column without changing any existing post attributes.
const columnUrl = `${endpoint}/tablesdb/sanad/tables/social_posts/columns/mediaKeys`;
let columnCheck = await fetch(columnUrl, { headers });
if (columnCheck.status === 404) {
  const createColumn = await fetch(`${endpoint}/tablesdb/sanad/tables/social_posts/columns/string`, {
    method: "POST",
    headers,
    body: JSON.stringify({ key: "mediaKeys", size: 10000, required: false, default: "[]" }),
  });
  if (!createColumn.ok && createColumn.status !== 409) {
    console.error(`Could not create optional social_posts.mediaKeys column (HTTP ${createColumn.status}).`);
    process.exit(1);
  }
  columnCheck = await fetch(columnUrl, { headers });
}
if (!columnCheck.ok) {
  console.error(`Could not verify social_posts.mediaKeys column (HTTP ${columnCheck.status}).`);
  process.exit(1);
}
let column = await columnCheck.json();
for (let attempt = 0; column.status !== "available" && attempt < 60; attempt += 1) {
  if (column.status === "failed") {
    console.error("Appwrite rejected the optional social_posts.mediaKeys column.");
    process.exit(1);
  }
  await new Promise(resolve => setTimeout(resolve, 1000));
  const refresh = await fetch(columnUrl, { headers });
  if (!refresh.ok) {
    console.error(`Could not recheck social_posts.mediaKeys column (HTTP ${refresh.status}).`);
    process.exit(1);
  }
  column = await refresh.json();
}
if (column.status !== "available" || column.type !== "string" || Number(column.size) < 10000) {
  console.error("social_posts.mediaKeys is not an available string column with the required capacity.");
  process.exit(1);
}

const configPath = "appwrite.config.json";
await writeFile(configPath, JSON.stringify(config, null, 2), { mode: 0o600 });

function run(command, args, extraEnv = {}) {
  const result = spawnSync(command, args, {
    stdio: "inherit",
    env: { ...process.env, ...extraEnv },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} exited with status ${result.status}`);
}

async function syncFunctionVariables() {
  const variablesUrl = endpoint + "/functions/" + encodeURIComponent(functionId) + "/variables";
  const listResponse = await fetch(variablesUrl, { headers });
  if (!listResponse.ok) throw new Error("Could not list Appwrite function variables (HTTP " + listResponse.status + ").");
  const payload = await listResponse.json();
  const existing = Array.isArray(payload.variables) ? payload.variables : [];
  const desired = [...secretVars, ...plainVars];
  for (const variable of desired) {
    const current = existing.find(item => item.key === variable.key);
    if (current && current.secret === true && variable.secret === true) {
      const removed = await fetch(variablesUrl + "/" + encodeURIComponent(current.$id), { method: "DELETE", headers });
      if (!removed.ok && removed.status !== 404) throw new Error("Could not rotate Appwrite secret variable " + variable.key + " (HTTP " + removed.status + ").");
    }
    const url = current && !(current.secret === true && variable.secret === true)
      ? variablesUrl + "/" + encodeURIComponent(current.$id)
      : variablesUrl;
    const response = await fetch(url, {
      method: current && !(current.secret === true && variable.secret === true) ? "PUT" : "POST",
      headers,
      body: JSON.stringify(current && !(current.secret === true && variable.secret === true) ? variable : { variableId: variable.key.toLowerCase().replace(/_/g, "-"), ...variable }),
    });
    if (!response.ok) throw new Error("Could not sync Appwrite variable " + variable.key + " (HTTP " + response.status + "): " + (await response.text()).slice(0, 500));
  }
  for (const obsolete of existing.filter(item => ["APPWRITE_API_KEY", "APPWRITE_PROJECT_ID", "APPWRITE_ENDPOINT"].includes(item.key))) {
    const response = await fetch(variablesUrl + "/" + encodeURIComponent(obsolete.$id), { method: "DELETE", headers });
    if (!response.ok && response.status !== 404) throw new Error("Could not remove obsolete Appwrite variable " + obsolete.key + " (HTTP " + response.status + ").");
  }
  console.log("Verified Appwrite function variables: " + desired.map(item => item.key).join(", "));
}

try {
  run("appwrite", ["client", "--endpoint", endpoint, "--project-id", projectId, "--key", apiKey]);
  const pushArgs = ["push", "functions", "--function-id", functionId, "--force"];
  const pushEnv = { APPWRITE_REASON: "Deploy SANAD Backblaze media function from " + (process.env.GITHUB_SHA || "manual workflow") };
  run("appwrite", pushArgs, pushEnv);
  await syncFunctionVariables();
  run("appwrite", pushArgs, pushEnv);
  console.log("Appwrite function deployment completed. Secret values were not printed.");
} finally {
  await rm(configPath, { force: true });
}
