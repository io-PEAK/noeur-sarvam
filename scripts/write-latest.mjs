#!/usr/bin/env node
/**
 * Writes web/src/content/latest.json, the metadata the /download page bakes into its static HTML.
 * Called by the release workflow after the APK is attached, with values measured from the artifact.
 *
 * Usage:
 *   node scripts/write-latest.mjs --version 1.2.3 --date 2026-10-22 \
 *        --size 63.4 --sha abc123…
 *
 * A missing flag keeps the current value; --unpublished resets the file to the not-shipped state.
 */
import { readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const take = (flag) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};

const file = new URL("../web/src/content/latest.json", import.meta.url);
const current = JSON.parse(readFileSync(file, "utf8"));

const next = args.includes("--unpublished")
  ? { published: false, version: take("--version") ?? current.version, date: "", sizeMb: null, sha256: null }
  : {
      published: true,
      version: take("--version") ?? current.version,
      date: take("--date") ?? current.date,
      sizeMb: take("--size") != null ? Number(take("--size")) : current.sizeMb,
      sha256: take("--sha") ?? current.sha256,
    };

writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`);
console.log(`✓ latest.json → v${next.version}${next.published ? "" : " (unpublished)"}`);
