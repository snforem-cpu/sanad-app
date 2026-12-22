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
  { key: "B2_KEY_ID", value: process.env.B2_KEY_ID, secret: true },
  { key: "B2_APPLICATION_KEY", value: process.env.B2_APPLICATION_KEY, secret: true },
];
const plainVars = [
  { key: "B2_BUCKET_NAME", value: "sanad-community-media", secret: false },
  { key: "B2_S3_ENDPOINT", value: "https://s3.eu-central-003.backblazeb2.com", secret: false },
  { key: "B2_REGION", value: "eu-central-003", secret: false },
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
    execute: ["users"],
    events: [],
    schedule: "",
    interval: 0,
    timeout: 30,
    enabled: true,
    logging: false,
    ignore: ["node_modules", ".git"],
    scopes: [],
    vars: [...secretVars, ...plainVars],
  }],
};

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

try {
  run("appwrite", ["client", "--endpoint", endpoint, "--project-id", projectId, "--key", apiKey]);
  run("appwrite", ["push", "functions", "--function-id", functionId, "--force"], {
    APPWRITE_REASON: `Deploy SANAD Backblaze media function from ${process.env.GITHUB_SHA || "manual workflow"}`,
  });
  console.log("Appwrite function deployment completed. Secret values were not printed.");
} finally {
  await rm(configPath, { force: true });
}
