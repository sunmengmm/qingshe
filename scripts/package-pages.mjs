import { constants } from "node:fs";
import { copyFile, lstat, mkdir, realpath } from "node:fs/promises";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = await realpath(fileURLToPath(new URL("../", import.meta.url)));
const output = resolve(process.argv[2] ?? "_site");
const files = [
  "index.html", "styles.css", "game.js",
  "assets/qingshe-logo.svg", "assets/vendor/supabase/LICENSE", "assets/vendor/supabase/supabase.js",
  "leaderboard/auth.js", "leaderboard/browser-assets.js", "leaderboard/captcha.js",
  "leaderboard/client.js", "leaderboard/config.js", "leaderboard/state.js",
  "leaderboard/transport.js", "leaderboard/ui.js",
  "shared/leaderboard-nfc-data.js", "shared/leaderboard-nfc.js",
  "shared/leaderboard-rules.js", "shared/leaderboard-unicode.js",
];

const parent = await realpath(dirname(output));
const target = join(parent, basename(output));
if (target.startsWith(join(root, ".git") + sep)) throw new Error("Output must be outside .git");
for (const path of files) {
  const source = join(root, path);
  if (!(await lstat(source)).isFile() || await realpath(source) !== source) {
    throw new Error(`Expected a regular Pages source file: ${path}`);
  }
}

// Require a new destination so an old build or unrelated files cannot be uploaded.
await mkdir(target);
for (const path of files) {
  const destination = join(target, path);
  await mkdir(dirname(destination), { recursive: true });
  await copyFile(join(root, path), destination, constants.COPYFILE_EXCL);
}
console.log(`Packaged ${files.length} Pages files to ${target}`);
