#!/usr/bin/env node
/**
 * Firestore backup and restore on the free Spark plan.
 *
 * Managed export requires Blaze, so this walks the REST API with a service-account key and saves
 * every document to one JSON file. Values keep their REST shape ({"ml":{"doubleValue":250}}) so
 * --restore uploads them verbatim, ids and server dates included. Generate the key in Firebase
 * console → Project settings → Service accounts; keep it out of the repo.
 *
 * Usage:
 *    node scripts/backup-firestore.mjs ~/secrets/noeur-55363.json
 *    node scripts/backup-firestore.mjs ~/secrets/noeur-55363.json --restore backups/noeur-55363-20261022.json
 *
 * Restore also serves as the monthly drill: restore into a throwaway free project, spot-check a
 * user document, then delete the project.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createSign } from "node:crypto";

/** User subcollections included in a backup; add new collections here. */
const USER_SUBCOLLECTIONS = ["mealLogs", "water", "weights", "sleep", "plans"];
/** Root collections outside users/{uid}. */
const ROOT_COLLECTIONS = ["dishes"];

const args = process.argv.slice(2);
const keyPath = args.find((a) => !a.startsWith("--"));
const restoreIdx = args.indexOf("--restore");
const restoreFile = restoreIdx >= 0 ? args[restoreIdx + 1] : null;

if (!keyPath) {
  console.error("Usage: node scripts/backup-firestore.mjs <service-account-key.json> [--restore <backup.json>]");
  process.exit(1);
}

const key = JSON.parse(readFileSync(keyPath, "utf8"));
const PROJECT = key.project_id;
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

// OAuth: sign a JWT with the key's private half, exchange it for an access token.
async function accessToken() {
  const iat = Math.floor(Date.now() / 1000);
  const head = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(
    JSON.stringify({
      iss: key.client_email,
      scope: "https://www.googleapis.com/auth/datastore",
      aud: "https://oauth2.googleapis.com/token",
      iat,
      exp: iat + 3600,
    }),
  ).toString("base64url");
  const signer = createSign("RSA-SHA256");
  signer.update(`${head}.${body}`);
  const sig = signer.sign(key.private_key, "base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${head}.${body}.${sig}`,
    }),
  });
  if (!res.ok) throw new Error(`token exchange ${res.status}: ${await res.text()}`);
  return (await res.json()).access_token;
}

const token = await accessToken();
const auth = { authorization: `Bearer ${token}` };

async function listAll(rel) {
  const docs = [];
  let pageToken = "";
  for (;;) {
    const url = `${BASE}${rel}?pageSize=999${pageToken ? `&pageToken=${pageToken}` : ""}`;
    const res = await fetch(url, { headers: { ...auth } });
    if (!res.ok) throw new Error(`GET ${rel} → ${res.status}`);
    const data = await res.json();
    docs.push(...(data.documents ?? []));
    if (!data.nextPageToken) break;
    pageToken = encodeURIComponent(data.nextPageToken);
  }
  return docs;
}

/** The relative path after "/documents/", which carries the collection + doc id. */
const relOf = (name) => name.split("/documents/")[1];

async function backup() {
  console.log(`Backups for ${PROJECT}…`);
  const records = [];
  for (const rel of ROOT_COLLECTIONS) {
    for (const doc of await listAll(`/${rel}`)) records.push({ path: relOf(doc.name), fields: doc.fields ?? {} });
  }
  const users = await listAll("/users");
  for (const user of users) {
    records.push({ path: relOf(user.name), fields: user.fields ?? {} });
    const uid = relOf(user.name).split("/")[1];
    for (const sub of USER_SUBCOLLECTIONS) {
      for (const doc of await listAll(`/users/${uid}/${sub}`)) records.push({ path: relOf(doc.name), fields: doc.fields ?? {} });
    }
    console.log(`  users/${uid}: ${records.length} docs so far`);
  }
  mkdirSync("backups", { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  const file = `backups/${PROJECT}-${stamp}.json`;
  writeFileSync(file, `${JSON.stringify(records, null, 2)}\n`);
  console.log(`✓ ${records.length} documents → ${file}`);
}

async function restore() {
  const records = JSON.parse(readFileSync(restoreFile, "utf8"));
  if (!Array.isArray(records) || records.length === 0) throw new Error(`${restoreFile} holds no documents`);
  console.log(`Restoring ${records.length} documents into ${PROJECT}…`);
  for (const { path, fields } of records) {
    const res = await fetch(`${BASE}/${path}`, {
      method: "PATCH",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ fields }),
    });
    if (!res.ok) throw new Error(`PATCH ${path} → ${res.status}: ${await res.text()}`);
  }
  console.log(`✓ restored ${records.length} documents into ${PROJECT}`);
}

await (restoreFile ? restore() : backup());
