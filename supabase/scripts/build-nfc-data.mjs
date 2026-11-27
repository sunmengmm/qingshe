// Pure text data only. No downloads or installs; supply the official UCD 15.1 directory.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { resolve } from "node:path";

const directory = process.argv[2];
if (!directory || directory.startsWith("--")) throw new Error("Supply a directory containing verified Unicode 15.1 text files");
const expected = {
  "UnicodeData.txt": "2fc713e6a31a87c4850a37fe2caffa4218180fadb5de86b43a143ddb4581fb86",
  "DerivedNormalizationProps.txt": "8875dccee2bc1a7c1fe568a3b502a9e78c9e0495afd96b6568b4294d0ed1f7e1",
  "NormalizationTest.txt": "871238e37e3be0696ec2bd0891119a041b052da1a84485eda05a5438724b223e",
};
const data = {};
for (const [name, digest] of Object.entries(expected)) {
  const bytes = await readFile(resolve(directory, name));
  if (createHash("sha256").update(bytes).digest("hex") !== digest) throw new Error(`Unexpected official data: ${name}`);
  data[name] = bytes.toString("utf8");
}
const exclusions = new Set();
for (const line of data["DerivedNormalizationProps.txt"].split("\n")) {
  const match = /^([A-F0-9]+)(?:\.\.([A-F0-9]+))?\s*; Full_Composition_Exclusion\b/.exec(line);
  if (match) for (let p = parseInt(match[1], 16); p <= parseInt(match[2] || match[1], 16); p++) exclusions.add(p);
}
const ccc = [], decomposition = [], composition = [];
for (const line of data["UnicodeData.txt"].trim().split("\n")) {
  const fields = line.split(";"), point = parseInt(fields[0], 16);
  if (+fields[3]) ccc.push([point, +fields[3]]);
  if (fields[5] && !fields[5].startsWith("<")) {
    const mapping = fields[5].split(" ").map(s => parseInt(s, 16));
    decomposition.push([point, mapping]);
    if (!exclusions.has(point) && mapping.length === 2) composition.push([mapping[0] * 0x110000 + mapping[1], point]);
  }
}
let part = "", rows = [];
for (const line of data["NormalizationTest.txt"].split("\n")) {
  if (line.startsWith("@Part")) part = line.slice(0, 6);
  const text = line.split("#")[0].trim();
  if (!text || text.startsWith("@")) continue;
  const fields = text.split(";").slice(0, 5).map(s => s.trim());
  rows.push([part === "@Part1" ? "1" : "0", ...fields].join(";"));
}
if (rows.length !== 19074 || ccc.length !== 922 || decomposition.length !== 2061 || composition.length !== 941) throw new Error("Unexpected Unicode corpus sizes");
const banner = "// GENERATED from Unicode 15.1.0; see supabase/unicode/SOURCES.md and LICENSE.txt.\n";
const mapSource = (name, entries, valueType) => `/** @type {Map<number, ${valueType}>} */\nexport const ${name} = new Map([\n${entries.map(x => `  ${JSON.stringify(x)},`).join("\n")}\n]);\n`;
const output = banner + 'export const NFC_UNICODE_VERSION = "15.1.0";\n' + mapSource("NFC_CCC", ccc, "number") + mapSource("NFC_DECOMPOSITION", decomposition, "number[]") + mapSource("NFC_COMPOSITION", composition, "number");
const fixture = banner + `export const NFC_CORPUS_GZIP_BASE64 = ${JSON.stringify(gzipSync(rows.join("\n"), { level: 9 }).toString("base64"))};\n`;
const root = new URL("../../", import.meta.url);
const outputs = { "shared/leaderboard-nfc-data.js": output, "supabase/unicode/nfc-corpus.js": fixture };
if (!process.argv.includes("--check")) await mkdir(new URL("supabase/unicode/", root), { recursive: true });
for (const [path, text] of Object.entries(outputs)) {
  if (process.argv.includes("--check")) {
    if (await readFile(new URL(path, root), "utf8") !== text) throw new Error(`Stale generated file: ${path}`);
  } else await writeFile(new URL(path, root), text);
}
console.log(JSON.stringify({ unicode: "15.1.0", corpus_rows: rows.length, ccc: ccc.length, decomposition: decomposition.length, composition: composition.length, output_bytes: Object.fromEntries(Object.entries(outputs).map(([p, s]) => [p, Buffer.byteLength(s)])) }));
