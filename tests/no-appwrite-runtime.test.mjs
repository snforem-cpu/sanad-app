import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const sourceRoots = ["src", "backend/worker/src"];
const files = [];
async function walk(relative) {
  for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
    const next = path.join(relative, entry.name);
    if (entry.isDirectory()) await walk(next);
    else if (/\.(?:[cm]?js|jsx|ts|tsx)$/.test(entry.name)) files.push(next);
  }
}
for (const directory of sourceRoots) await walk(directory);
const forbidden = /(?:from\s*|require\s*\()\s*["']appwrite["']|\bappwrite(?:Client|Account)\b|new\s+Functions\s*\(/i;
for (const file of files) {
  const source = await readFile(path.join(root, file), "utf8");
  assert.doesNotMatch(source, forbidden, `Appwrite runtime reference remains in ${file}`);
}
const manifest = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
assert.equal(manifest.dependencies?.appwrite, undefined, "Appwrite SDK must not be a runtime dependency");
assert.equal(manifest.devDependencies?.appwrite, undefined, "Appwrite SDK must not be a development dependency");
console.log(`Appwrite runtime audit passed across ${files.length} source files.`);
