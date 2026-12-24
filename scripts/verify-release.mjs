#!/usr/bin/env node
/**
 * Release gate, run before the release workflow spends an EAS build slot. Three values must agree:
 *
 *   1. the git tag (v1.2.3 → 1.2.3),
 *   2. expo.version in app.json,
 *   3. the newest entry in web/src/content/releases.ts.
 *
 * Usage: node scripts/verify-release.mjs 1.2.3
 */
import { readFileSync } from "node:fs";

const wanted = process.argv[2]?.replace(/^v/, "");
if (!wanted) {
  console.error("verify-release: no version given (expected the tag, e.g. 1.2.3)");
  process.exit(1);
}

const fail = (msg) => {
  console.error(`\n✗ release check failed — ${msg}`);
  console.error("  Bump expo.version in app.json, add the release entry at the top");
  console.error("  of web/src/content/releases.ts, commit, then tag vX and push.");
  process.exit(1);
};

let appVersion;
try {
  const app = JSON.parse(readFileSync(new URL("../app.json", import.meta.url), "utf8"));
  appVersion = app.expo?.version;
} catch {
  fail("could not read app.json");
}
if (!appVersion || appVersion !== wanted) {
  fail(`app.json version is ${appVersion ?? "unset"}, not ${wanted}`);
}

const changelog = readFileSync(
  new URL("../web/src/content/releases.ts", import.meta.url),
  "utf8",
);
const firstEntry = changelog.match(/version:\s*"([^"]+)"/);
if (!firstEntry) fail("web/src/content/releases.ts has no release entries");
if (firstEntry[1] !== wanted) {
  fail(`the newest changelog entry is ${firstEntry[1]}, not ${wanted}`);
}

console.log(`✓ release ${wanted}: tag, app.json and changelog agree`);
