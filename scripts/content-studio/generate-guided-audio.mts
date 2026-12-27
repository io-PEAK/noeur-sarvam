/**
 * Generates the bundled guided-workout audio with Sarvam Content Studio (Dubbing API).
 *
 * Usage: npx tsx scripts/content-studio/generate-guided-audio.mts [--langs hi-IN,ta-IN] [--src file.mp3]
 * Reads SARVAM_API_KEY from the environment, falling back to the repo .env (never printed).
 * One Dubbing job dubs the English source into every target language; downloads land in
 * assets/guided-audio and src/data/guided-audio-manifest.ts is rewritten. Cost is per minute
 * of source audio per target language, so keep the script short and reuse the assets.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT_DIR = join(ROOT, "assets", "guided-audio");
const API = "https://api.sarvam.ai";

/** English source narration every dubbed asset is made from; hash recorded in provenance. */
export const GUIDED_SCRIPT =
  "Welcome to your guided workout. Stand tall, feet shoulder width apart, and take three slow breaths in and out. " +
  "... Shake out your arms, roll your shoulders, and march on the spot for twenty seconds to warm up. " +
  "... When the main set begins, move slowly and breathe out on the effort. Rest between sets, and sip water whenever you need it. " +
  "... Finish by walking gently, stretching your calves, chest and shoulders, each for twenty seconds. " +
  "Well done. You showed up today, and that is what counts.";

function apiKey(): string {
  if (process.env.SARVAM_API_KEY) return process.env.SARVAM_API_KEY;
  const env = readFileSync(join(ROOT, ".env"), "utf8");
  const match = env.match(/^SARVAM_API_KEY=(.+)$/m);
  if (!match) throw new Error("SARVAM_API_KEY not set in env or .env");
  return match[1].trim().replace(/^"|"$/g, "");
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function sarvam(path: string, init: RequestInit): Promise<Response> {
  return fetch(`${API}${path}`, {
    ...init,
    headers: { "api-subscription-key": apiKey(), ...(init.headers ?? {}) },
  });
}

/** English source clip: the given file, else the guided script spoken by Bulbul. */
async function sourceAudio(srcArg: string | undefined): Promise<{ bytes: Buffer; contentType: string; origin: string }> {
  if (srcArg) {
    const bytes = readFileSync(srcArg);
    return { bytes, contentType: srcArg.endsWith(".wav") ? "audio/wav" : "audio/mpeg", origin: `provided file ${srcArg}` };
  }
  const res = await sarvam("/text-to-speech", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      text: GUIDED_SCRIPT,
      language_code: "en-IN",
      model: "bulbul:v4-flash",
      speaker: "simran_en_narration",
      output_audio_codec: "mp3",
      enable_preprocessing: true,
    }),
  });
  if (!res.ok) throw new Error(`bulbul source ${res.status}`);
  const data = (await res.json()) as { audios?: string[] };
  const b64 = data.audios?.[0];
  if (!b64) throw new Error("bulbul source shape");
  return { bytes: Buffer.from(b64, "base64"), contentType: "audio/mpeg", origin: "Bulbul TTS of GUIDED_SCRIPT (en-IN, simran_en_narration)" };
}

interface DubExport {
  target_language?: string;
  export_type?: string;
  status?: string;
  download_url?: string;
  is_stale?: boolean;
}

async function runDubbingJob(source: Buffer, contentType: string, targets: string[]): Promise<{ jobId: string; exports: DubExport[] }> {
  const createRes = await sarvam("/dubbing/jobs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      src_lang: "en-IN",
      target_langs: targets,
      export_options: ["audio"],
      voice_cloning: true,
      num_speakers: 1,
      register: "modern-colloquial",
      editor_flow: false,
      job_name: "noeur-guided-session",
    }),
  });
  if (!createRes.ok) throw new Error(`dubbing create ${createRes.status} ${await createRes.text()}`);
  const created = (await createRes.json()) as { data?: { job_id?: string; upload_url?: string } };
  const jobId = created.data?.job_id;
  const uploadUrl = created.data?.upload_url;
  if (!jobId || !uploadUrl) throw new Error("dubbing create shape");
  console.log(`dubbing job ${jobId}`);

  // Signed storage URL takes no api key; the blob-type header is required by the store.
  const uploadRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: { "content-type": contentType, "x-ms-blob-type": "BlockBlob" },
    body: new Uint8Array(source),
  });
  if (!uploadRes.ok) throw new Error(`dubbing upload ${uploadRes.status}`);

  const startRes = await sarvam(`/dubbing/jobs/${jobId}/start`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  if (!startRes.ok) throw new Error(`dubbing start ${startRes.status}`);

  const terminal = new Set(["completed", "partial_failure", "failed", "deleted"]);
  const deadline = Date.now() + 25 * 60_000;
  for (;;) {
    const liveRes = await sarvam(`/dubbing/jobs/${jobId}/live-status`, { method: "GET" });
    const live = (await liveRes.json()) as { data?: { status?: string; progress?: number; current_step_label?: string; error_message?: string | null } };
    const d = live.data ?? {};
    console.log(`dubbing ${d.status} ${d.progress ?? 0}% ${d.current_step_label ?? ""}`);
    if (d.status === "failed" || d.status === "deleted") throw new Error(`dubbing job ${d.status}: ${d.error_message ?? "unknown"}`);
    if (terminal.has(d.status ?? "")) break;
    if (Date.now() > deadline) throw new Error("dubbing job timed out");
    await sleep(15_000);
  }

  const exportDeadline = Date.now() + 10 * 60_000;
  for (;;) {
    const expRes = await sarvam(`/dubbing/jobs/${jobId}/export-status?limit=100`, { method: "GET" });
    const exp = (await expRes.json()) as { data?: { exports?: DubExport[] } };
    const exports = exp.data?.exports ?? [];
    const settled = exports.filter((e) => e.status === "completed" || e.status === "failed");
    if (settled.length >= targets.length || Date.now() > exportDeadline) return { jobId, exports };
    await sleep(15_000);
  }
}

/** Transcodes a dubbed wav to a small mono mp3 when ffmpeg is available. */
function transcodeToMp3(bytes: Buffer, destBase: string): { path: string; bytes: Buffer } {
  const wavPath = `${destBase}.wav`;
  writeFileSync(wavPath, bytes);
  try {
    execFileSync("ffmpeg", ["-y", "-i", wavPath, "-ac", "1", "-b:a", "64k", `${destBase}.mp3`], { stdio: "ignore" });
    const mp3 = readFileSync(`${destBase}.mp3`);
    rmSync(wavPath, { force: true });
    return { path: `${destBase}.mp3`, bytes: mp3 };
  } catch {
    return { path: wavPath, bytes };
  }
}

function writeManifest(): void {
  const files = existsSync(OUT_DIR) ? readdirSync(OUT_DIR).filter((f) => f.startsWith("guided-session-")) : [];
  const byLang = new Map<string, string>();
  for (const f of files.sort()) {
    const lang = f.replace("guided-session-", "").replace(/\.(mp3|wav)$/, "");
    const existing = byLang.get(lang);
    if (!existing || (existing.endsWith(".wav") && f.endsWith(".mp3"))) byLang.set(lang, f);
  }
  const entries = [...byLang.entries()].map(([lang, file]) => ({ lang, file }));
  const body = entries
    .map((e) => `  "${e.lang}": require("../../assets/guided-audio/${e.file}"),`)
    .join("\n");
  const manifest = [
    "// Generated by scripts/content-studio/generate-guided-audio.mts; do not edit by hand.",
    "export const GUIDED_AUDIO: Record<string, number> = {",
    body,
    "};",
    "",
  ].join("\n");
  writeFileSync(join(ROOT, "src", "data", "guided-audio-manifest.ts"), manifest);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const arg = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  if (args.includes("--manifest-only")) {
    writeManifest();
    console.log("manifest rewritten from existing assets");
    return;
  }
  const targets = (arg("--langs") ?? "hi-IN,ta-IN,te-IN,bn-IN").split(",").map((s) => s.trim()).filter(Boolean);
  mkdirSync(OUT_DIR, { recursive: true });
  const source = await sourceAudio(arg("--src"));
  console.log(`source: ${source.origin} (${source.bytes.length} bytes)`);

  const { jobId, exports } = await runDubbingJob(source.bytes, source.contentType, targets);
  const files: { path: string; bytes: number; sha256: string }[] = [];

  const enPath = join(OUT_DIR, "guided-session-en-IN.mp3");
  writeFileSync(enPath, source.bytes);
  files.push({ path: "guided-session-en-IN.mp3", bytes: source.bytes.length, sha256: sha256(source.bytes) });

  for (const lang of targets) {
    const exp = exports.find((e) => e.target_language === lang && e.export_type === "audio" && e.status === "completed" && e.download_url && !e.is_stale);
    if (!exp?.download_url) {
      console.warn(`no completed audio export for ${lang}; skipping`);
      continue;
    }
    const res = await fetch(exp.download_url);
    if (!res.ok) throw new Error(`download ${lang} ${res.status}`);
    const wav = Buffer.from(await res.arrayBuffer());
    const out = transcodeToMp3(wav, join(OUT_DIR, `guided-session-${lang}`));
    files.push({
      path: out.path.slice(OUT_DIR.length + 1),
      bytes: out.bytes.length,
      sha256: sha256(out.bytes),
    });
    console.log(`${lang}: ${files[files.length - 1].path} (${out.bytes.length} bytes)`);
  }

  const provenance = {
    product: "Sarvam Content Studio (Dubbing API)",
    jobId,
    generatedAt: new Date().toISOString(),
    source: { origin: source.origin, sha256: sha256(source.bytes), bytes: source.bytes.length },
    script: GUIDED_SCRIPT,
    scriptSha256: sha256(Buffer.from(GUIDED_SCRIPT)),
    targetLanguages: targets,
    files,
  };
  writeFileSync(join(OUT_DIR, "provenance.json"), `${JSON.stringify(provenance, null, 2)}\n`);
  writeManifest();
  console.log(`done: dubbing job ${jobId}, ${files.length} assets`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
