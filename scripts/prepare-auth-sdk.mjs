// Copy reviewed browser assets only. No package install, scripts or build tools.
// Use --archive /path/to/package.tgz offline, or --check to verify local files.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

const version = "2.119.2";
const url = `https://registry.npmjs.org/@supabase/supabase-js/-/supabase-js-${version}.tgz`;
const integrity = "sha512-4HvF4G2DwdqjmwPBpz9RHnXWfdK0wSkw4yBhxe64CdeF8gdxsTF9WZuHFuNWtQnHllq71ZDyAghr4Q8nC0m/NA==";
const output = new URL("../assets/vendor/supabase/", import.meta.url);
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
if (process.argv.includes("--check")) {
  const manifest = JSON.parse(await readFile(new URL("manifest.json", output), "utf8"));
  if (manifest.version !== version || manifest.integrity !== integrity || manifest.url !== url) throw Error("Vendor manifest mismatch");
  for (const [name, expected] of Object.entries(manifest.files)) {
    if (!["supabase.js", "LICENSE"].includes(name)) throw Error("Unexpected vendor file");
    if (sha(await readFile(new URL(name, output))) !== expected) throw Error(`Vendor mismatch: ${name}`);
  }
  console.log(`Verified Supabase ${version} static assets; no network or installation.`);
} else {
  const index = process.argv.indexOf("--archive");
  let archive;
  if (index >= 0) archive = await readFile(process.argv[index + 1]);
  else {
    const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw Error(`Archive HTTP ${response.status}`);
    archive = Buffer.from(await response.arrayBuffer());
  }
  if (`sha512-${createHash("sha512").update(archive).digest("base64")}` !== integrity) throw Error("Archive integrity mismatch");
  const tar = gunzipSync(archive);
  const selected = new Map([["package/dist/umd/supabase.js", "supabase.js"], ["package/LICENSE", "LICENSE"]]);
  const files = {};
  // Minimal read-only tar scan; never extract archive paths or execute contents.
  for (let offset = 0; offset + 512 <= tar.length;) {
    const name = tar.subarray(offset, offset + 100).toString().split("\0")[0];
    if (!name) break;
    const size = parseInt(tar.subarray(offset + 124, offset + 136).toString(), 8);
    if (!Number.isSafeInteger(size) || size < 0 || offset + 512 + size > tar.length) throw Error("Invalid archive");
    if (selected.has(name)) {
      if (tar[offset + 156] !== 48 && tar[offset + 156] !== 0) throw Error("Expected regular file");
      files[selected.get(name)] = tar.subarray(offset + 512, offset + 512 + size);
    }
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  if (Object.keys(files).length !== 2) throw Error("Missing browser bundle or license");
  await mkdir(output, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) await writeFile(new URL(name, output), bytes);
  await writeFile(new URL("manifest.json", output), JSON.stringify({ version, url, integrity, files: Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, sha(bytes)])) }, null, 2) + "\n");
  console.log(`Prepared Supabase ${version} browser assets only; no installation or deployment.`);
}
