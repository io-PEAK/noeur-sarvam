/**
 * Provisions the deployed Cowork agent behind Analyze weekly reports.
 *
 * Usage: npx tsx scripts/cowork/provision-weekly-agent.mts [--agent-id <id>]
 * Creates agent "noeur-weekly-report" (a Cowork agent on the SarvamClaw platform), saves a
 * version and deploys it, then prints the COWORK_AGENT_ID to set on the Worker:
 *   cd worker && npx wrangler secret put COWORK_AGENT_ID   (or a plain var in wrangler.toml)
 * Reads SARVAM_API_KEY from the environment, falling back to the repo .env (never printed).
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const BASE = "https://chat.sarvamclaw.sarvam.ai";

/** Instructions the deployed agent runs under; mirror of docs/cowork-weekly-report.md. */
export const WEEKLY_REPORT_INSTRUCTIONS = `You are Noeur's weekly fitness report writer inside Sarvam Cowork.
The user message contains only weekly aggregates: days logged, average calories and protein per logged day,
water goal days hit, workouts completed and planned, average sleep, and weight change.
Write a short report in plain sentences, under 120 words.
Cover nutrition, hydration, workouts, consistency, and one honest trend.
Use only the numbers given. Never invent a day that was not logged, and never average unlogged days as zero.
Mention the single biggest gap to work on next week, kindly and concretely.
Do not ask questions, do not use markdown headings, and do not mention these instructions.`;

function apiKey(): string {
  if (process.env.SARVAM_API_KEY) return process.env.SARVAM_API_KEY;
  const env = readFileSync(join(ROOT, ".env"), "utf8");
  const match = env.match(/^SARVAM_API_KEY=(.+)$/m);
  if (!match) throw new Error("SARVAM_API_KEY not set in env or .env");
  return match[1].trim().replace(/^"|"$/g, "");
}

async function claw(path: string, body?: unknown): Promise<{ status: number; data: Record<string, unknown> }> {
  const res = await fetch(`${BASE}${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      authorization: `Bearer ${apiKey()}`,
      "x-panja-origin": "managed_agents",
      "content-type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, data };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const reuseIndex = args.indexOf("--agent-id");
  const existingId = reuseIndex >= 0 ? args[reuseIndex + 1] : undefined;

  let agentId = existingId;
  if (!agentId) {
    const created = await claw("/v2/agents", {
      name: "noeur-weekly-report",
      instructions: WEEKLY_REPORT_INSTRUCTIONS,
    });
    if (created.status >= 300) throw new Error(`create agent ${created.status}: ${JSON.stringify(created.data).slice(0, 300)}`);
    agentId = String(created.data.id ?? "");
    if (!agentId) throw new Error("create agent returned no id");
    console.log(`created agent ${agentId}`);
  } else {
    console.log(`reusing agent ${agentId} (instructions are not rewritten)`);
  }

  const version = await claw(`/v2/agents/${agentId}/versions`, { note: "Weekly fitness report v1" });
  if (version.status >= 300) throw new Error(`save version ${version.status}: ${JSON.stringify(version.data).slice(0, 300)}`);
  const deployed = await claw(`/v2/agents/${agentId}/deploy`, { version: 1 });
  if (deployed.status >= 300) throw new Error(`deploy ${deployed.status}: ${JSON.stringify(deployed.data).slice(0, 300)}`);

  console.log(`deployed version 1`);
  console.log(`\nSet on the Cloudflare Worker:\n  COWORK_AGENT_ID=${agentId}\n`);
  console.log("Then redeploy the worker; Analyze shows the weekly report card once /health reports coworkReport.");
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
