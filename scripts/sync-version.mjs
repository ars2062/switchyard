// Copies package.json's version into the Rust crate (Cargo.toml + Cargo.lock). Runs from the npm `version`
// hook, so `npm version 1.2.3` bumps everything in one commit. Tauri itself reads package.json directly.
import { readFileSync, writeFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const edit = (file, re) => {
  const src = readFileSync(file, "utf8");
  if (!re.test(src)) throw new Error(`version not found in ${file}`);
  writeFileSync(file, src.replace(re, `$1${version}$2`));
};
edit("src-tauri/Cargo.toml", /(\[package\][^[]*?\nversion = ")[^"]+(")/);
edit("src-tauri/Cargo.lock", /(\nname = "switchyard"\nversion = ")[^"]+(")/);
console.log(`synced version ${version}`);
