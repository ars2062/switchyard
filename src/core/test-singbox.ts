// Test helper: run the real sing-box binary's `check` on a config. Node-only (excluded from app tsconfig).
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const triple = (
  {
    "darwin-arm64": "aarch64-apple-darwin",
    "darwin-x64": "x86_64-apple-darwin",
    "linux-x64": "x86_64-unknown-linux-gnu",
    "linux-arm64": "aarch64-unknown-linux-gnu",
  } as Record<string, string>
)[`${process.platform}-${process.arch}`];
const bin = `src-tauri/binaries/sing-box-${triple}`;

export const hasSingbox = existsSync(bin);

export function singboxCheck(config: object) {
  const file = join(mkdtempSync(join(tmpdir(), "sy-")), "c.json");
  writeFileSync(file, JSON.stringify(config));
  execFileSync(bin, ["check", "-c", file], { stdio: "pipe" });
}

/** Compiles a tiny binary rule-set and returns its absolute path. */
export function compileRuleSet() {
  const dir = mkdtempSync(join(tmpdir(), "sy-rs-"));
  writeFileSync(join(dir, "rs.json"), JSON.stringify({ version: 3, rules: [{ domain_suffix: ["ads.example"] }] }));
  execFileSync(bin, ["rule-set", "compile", join(dir, "rs.json"), "-o", join(dir, "rs.srs")], { stdio: "pipe" });
  return join(dir, "rs.srs");
}
