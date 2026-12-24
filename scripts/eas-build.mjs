#!/usr/bin/env node
/**
 * Reads an `eas build:list … --json` result and answers about one build.
 *
 *   node scripts/eas-build.mjs <file.json> <buildId>          → prints the build status ("" if not listed yet)
 *   node scripts/eas-build.mjs <file.json> <buildId> --url    → prints the APK download url, or exits 1
 *
 * Field names verified against eas-cli 25.x output (artifacts.applicationArchiveUrl).
 */
import { readFileSync } from "node:fs";

const [file, id, wantUrl] = process.argv.slice(2);
if (!file || !id) {
  console.error("usage: eas-build.mjs <build-list.json> <buildId> [--url]");
  process.exit(2);
}

const text = readFileSync(file, "utf8").trim();
if (!text) process.exit(0);

let list;
try {
  list = JSON.parse(text);
} catch {
  process.exit(0);
}
const builds = Array.isArray(list) ? list : [list];
const build = builds.find((b) => b?.id === id);

if (!build) process.exit(0);

if (wantUrl === "--url") {
  const url = build.artifacts?.applicationArchiveUrl ?? build.artifacts?.buildUrl;
  if (!url) {
    console.error(`build ${id} finished but has no artifact url`);
    process.exit(1);
  }
  console.log(url);
} else {
  console.log(build.status ?? "");
}
