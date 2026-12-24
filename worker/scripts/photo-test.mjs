/**
 * Photo scanner check against labelled photos. Run with your own Groq key:
 *   GROQ_API_KEY=... GROQ_VISION_MODEL=qwen/qwen3.8-27b node worker/scripts/photo-test.mjs ./photos
 * ./photos holds JPEGs plus labels.csv with lines like: thali1.jpg,dal tadka;roti;jeera rice
 * Reports per-model named-dish recall (loose word match) and valid-JSON rate.
 * Pass bar: 70% named, 95% valid JSON.
 */
import fs from "node:fs";
import path from "node:path";

const dir = process.argv[2];
if (!dir) throw new Error("usage: node photo-test.mjs <folder>");
const key = process.env.GROQ_API_KEY;
const model = process.env.GROQ_VISION_MODEL || "qwen/qwen3.8-27b";
if (!key) throw new Error("set GROQ_API_KEY");

const SYSTEM = `You identify Indian foods in a photo. Reply with ONE JSON object: {"items":[{"name":string,"unit":"g"|"katori"|"piece"|"cup"|"plate"|"glass","qty":number,"confidence":number}],"notes":string}. Use common Indian dish names.`;
const labels = fs.readFileSync(path.join(dir, "labels.csv"), "utf8").split(/\r?\n/).filter(Boolean).map((l) => {
  const [file, rest] = l.split(",");
  return { file, dishes: rest.split(";").map((d) => d.trim().toLowerCase()).filter(Boolean) };
});

let named = 0, total = 0, validJson = 0;
for (const { file, dishes } of labels) {
  const b64 = fs.readFileSync(path.join(dir, file)).toString("base64");
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      model, temperature: 0.2, max_tokens: 500, response_format: { type: "json_object" },
      messages: [{ role: "system", content: SYSTEM }, { role: "user", content: [{ type: "text", text: "Identify the foods." }, { type: "image_url", image_url: { url: `data:image/jpeg;base64,${b64}` } }] }],
    }),
  });
  if (res.status === 429) { console.log(file, "rate limited, waiting 20s"); await new Promise((r) => setTimeout(r, 20000)); }
  let names = [];
  try {
    const data = await res.json();
    const o = JSON.parse(data.choices[0].message.content);
    names = (o.items || []).map((i) => String(i.name).toLowerCase());
    validJson++;
  } catch { /* counted as invalid */ }
  for (const d of dishes) {
    total++;
    const words = d.split(/\s+/);
    if (names.some((n) => words.every((w) => n.includes(w)) || n.includes(d))) named++;
  }
  console.log(file.padEnd(24), names.join(" | ") || "(no valid answer)");
}
console.log(`\nmodel ${model}\nnamed ${named}/${total} (${Math.round((100 * named) / total)}%)\nvalid JSON ${validJson}/${labels.length}`);
