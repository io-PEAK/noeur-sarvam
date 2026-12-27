/**
 * Checks the Sarvam Voice Agents (Samvaad) setup the live-call button depends on.
 *
 * Usage: npx tsx scripts/voice-agents/check-setup.mts
 * Voice Agents uses its own dashboard API key (different format from the model-API key), so
 * this reads SARVAM_VOICE_AGENT_API_KEY / VOICE_AGENT_ORG_ID / VOICE_AGENT_WORKSPACE_ID /
 * VOICE_AGENT_APP_ID from the environment, falling back to the repo .env. It only fetches a
 * signed session URL; it never starts a call. See docs/sarvam-integrations.md for setup steps.
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SARVAM_VOICE_AGENT_RUNTIME_BASE } from "../../sarvam-models";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function readEnv(name: string): string | undefined {
  if (process.env[name]) return process.env[name];
  try {
    const env = readFileSync(join(ROOT, ".env"), "utf8");
    const match = env.match(new RegExp(`^${name}=(.+)$`, "m"));
    return match ? match[1].trim().replace(/^"|"$/g, "") : undefined;
  } catch {
    return undefined;
  }
}

async function main(): Promise<void> {
  const key = readEnv("SARVAM_VOICE_AGENT_API_KEY");
  const orgId = readEnv("VOICE_AGENT_ORG_ID");
  const workspaceId = readEnv("VOICE_AGENT_WORKSPACE_ID");
  const appId = readEnv("VOICE_AGENT_APP_ID");

  const missing = [
    !key && "SARVAM_VOICE_AGENT_API_KEY",
    !orgId && "VOICE_AGENT_ORG_ID",
    !workspaceId && "VOICE_AGENT_WORKSPACE_ID",
    !appId && "VOICE_AGENT_APP_ID",
  ].filter(Boolean);
  if (missing.length) {
    console.log(`Voice Agents not configured yet. Missing: ${missing.join(", ")}`);
    console.log("Create the agent in Indus → Voice Agents, commit a version, create an API key, then set these on the Worker. See docs/sarvam-integrations.md.");
    process.exitCode = 1;
    return;
  }

  const url = `${SARVAM_VOICE_AGENT_RUNTIME_BASE}/orgs/${orgId}/workspaces/${workspaceId}/apps/${appId}/url?interaction_type=call`;
  const res = await fetch(url, { headers: { "x-api-key": key as string } });
  const body = await res.text().catch(() => "");
  if (res.ok) {
    console.log(`signed URL OK (HTTP ${res.status}); the app can start live calls through the Worker proxy.`);
    return;
  }
  console.log(`signed URL failed (HTTP ${res.status}): ${body.slice(0, 240)}`);
  console.log("Check the key is a Voice Agents dashboard key and the agent has a committed, deployed version.");
  process.exitCode = 1;
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
