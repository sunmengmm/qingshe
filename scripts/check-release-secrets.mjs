import { execFileSync } from "node:child_process";
import { lstat, readFile, readdir } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

const [directory = ".", historyFlag] = process.argv.slice(2);
if (historyFlag && historyFlag !== "--history") throw new Error("Usage: check-release-secrets.mjs [directory] [--history]");
const root = resolve(directory);
const ignored = new Set([".git", "node_modules", "artifacts", "test-results", "playwright-report", "_site"]);
const fixturePath = "supabase/tests/hosted-check.unit.mjs";
// Only these literal test credentials in this one fixture are exempt.
const fixturePasswords = new Set(["test-only", "synthetic", "synthetic-password", "synthetic%3F%23%40%2Fpassword"]);
const findings = [];
let filesScanned = 0;
let blobsScanned = 0;

function scan(bytes, path, scope) {
  // Scan printable values, including strings embedded in otherwise binary blobs.
  const content = bytes.toString("utf8");
  const kinds = new Set();
  if (/\bsb_secret_[A-Za-z0-9_-]{20,}\b/.test(content)) kinds.add("Supabase secret key");
  if (/-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/.test(content)) kinds.add("private key");
  if (/\bgh[pousr]_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{60,}\b/.test(content)) kinds.add("GitHub credential");
  const assignments = /(?:^|[\s"'])(QS_SERVER_SECRET|SUPABASE_SERVICE_ROLE_KEY|SUPABASE_DB_PASSWORD|POSTGRES_PASSWORD|TURNSTILE_SECRET_KEY)["']?\s*[:=]\s*["']?([A-Za-z0-9_!@#%+./=-]{12,})(?=["'\s]|$)/gm;
  for (const [, name, value] of content.matchAll(assignments)) {
    if (path === fixturePath && name === "SUPABASE_SERVICE_ROLE_KEY" && value === "test.server.signature") continue;
    kinds.add("secret assignment");
  }
  for (const [, password] of content.matchAll(/\bpostgres(?:ql)?:\/\/[^\s:/@"']+:([^\s/@"']+)@/gi)) {
    if (path === fixturePath && fixturePasswords.has(password)) continue;
    kinds.add("database URL with password");
  }
  for (const [, header, payload] of content.matchAll(/\b(eyJ[A-Za-z0-9_-]+)\.(eyJ[A-Za-z0-9_-]+)\.[A-Za-z0-9_-]{32,}\b/g)) {
    try {
      const { alg } = JSON.parse(Buffer.from(header, "base64url").toString());
      const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
      if (alg && alg !== "none" && (["service_role", "supabase_admin"].includes(claims.role)
        || (claims.role === "authenticated" && typeof claims.sub === "string"))) kinds.add("privileged or user JWT");
    } catch { /* A dotted string is not necessarily a JWT. */ }
  }
  for (const kind of kinds) findings.push({ scope, path, kind });
}

async function scanTree(dir) {
  for (const name of await readdir(dir)) {
    if (ignored.has(name)) continue;
    const file = join(dir, name);
    const stat = await lstat(file);
    if (stat.isDirectory()) await scanTree(file);
    if (!stat.isFile()) continue;
    scan(await readFile(file), relative(root, file), "directory");
    filesScanned++;
  }
}

function scanHistory() {
  const git = (args, options = {}) => execFileSync("git", ["-C", root, ...args], {
    maxBuffer: 128 * 1024 * 1024, ...options,
  });
  const objects = git(["rev-list", "--objects", "--all", "--reflog"], { encoding: "utf8" }).trim();
  if (!objects) return;
  const paths = new Map(objects.split("\n").map(line => [line.split(" ", 1)[0], line.slice(line.indexOf(" ") + 1)]));
  const ids = [...paths.keys()];
  // Read immutable local objects in small batches, including deleted files in old commits.
  for (let start = 0; start < ids.length; start += 32) {
    const input = ids.slice(start, start + 32).join("\n") + "\n";
    const data = git(["cat-file", "--batch"], { input });
    let offset = 0;
    while (offset < data.length) {
      const end = data.indexOf(10, offset);
      const [id, type, length] = data.toString("ascii", offset, end).split(" ");
      const size = Number(length);
      if (end === -1 || !Number.isSafeInteger(size) || size < 0 || data[end + size + 1] !== 10) {
        throw new Error("Could not read a local Git object");
      }
      if (type === "blob" || type === "commit" || type === "tag") {
        scan(data.subarray(end + 1, end + 1 + size), type === "blob" ? paths.get(id) : id, "history");
        if (type === "blob") blobsScanned++;
      }
      offset = end + size + 2;
    }
  }
}

if (!(await lstat(root)).isDirectory()) throw new Error("Scan target must be a directory");
await scanTree(root);
if (historyFlag) scanHistory();
// Output locations and credential types only. Never print the matched value.
console.log(JSON.stringify({ files_scanned: filesScanned, historical_blobs_scanned: blobsScanned, findings }, null, 2));
if (findings.length) process.exitCode = 1;
