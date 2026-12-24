#!/usr/bin/env node
/**
 * Picks a finished Android build that can be reused for a version.
 *
 *   node scripts/eas-reuse-build.mjs <build-list.json> <version> → prints a build id, or nothing
 *
 * EAS queue waits can reach 30 minutes, so a pipeline re-run reuses the newest finished build for
 * the version instead of queuing another.
 *
 * Field names verified against eas-cli 25.x output (artifacts.applicationArchiveUrl).
 */
import { readFileSync } from "node:fs";

const [file, version] = process.argv.slice(2);
if (!file || !version) {
  console.error("usage: eas-reuse-build.mjs <build-list.json> <version>");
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

const finished = builds
  .filter((b) => {
    if (!b?.id) return false;
    if (b.status !== "FINISHED") return false;
    const platform = String(b.platform ?? "").toUpperCase();
    if (platform && platform !== "ANDROID") return false;
    if (b.appVersion && b.appVersion !== version) return false;
    return Boolean(b.artifacts?.applicationArchiveUrl ?? b.artifacts?.buildUrl);
  })
  .sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));

if (finished[0]) console.log(finished[0].id);
