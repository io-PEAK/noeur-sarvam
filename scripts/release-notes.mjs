#!/usr/bin/env node
/**
 * Prints GitHub release notes for one version from web/src/content/releases.ts, so the site and
 * the GitHub release carry the same text.
 *
 * Usage: node scripts/release-notes.mjs 1.2.3
 */
import { readFileSync } from "node:fs";

const wanted = process.argv[2]?.replace(/^v/, "");
if (!wanted) {
  console.error("release-notes: pass the version, e.g. 1.2.3");
  process.exit(2);
}

const src = readFileSync(
  new URL("../web/src/content/releases.ts", import.meta.url),
  "utf8",
);

const str = (field) => new RegExp(`${field}:\\s*"((?:[^"\\\\]|\\\\.)*)"`);

let entry = null;
const entryStart = src.indexOf(`version: "${wanted}"`);
if (entryStart >= 0) {
  const rest = src.slice(entryStart);
  const titleMatch = rest.match(str("title"));
  const itemsMatch = rest.match(/items:\s*\[([\s\S]*?)\]/);
  const items = itemsMatch
    ? [...itemsMatch[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1])
    : [];
  entry = { title: titleMatch?.[1], items };
}

if (!entry) {
  console.error(`release-notes: no changelog entry for ${wanted} in web/src/content/releases.ts`);
  process.exit(1);
}

const unescape = (s) => s.replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
const lines = [`## ${entry.title ? unescape(entry.title) : `Version ${wanted}`}`, ""];
for (const item of entry.items) lines.push(`- ${unescape(item)}`);
lines.push("", "Checksum and install steps: https://noeur.pages.dev/download");
console.log(lines.join("\n"));
