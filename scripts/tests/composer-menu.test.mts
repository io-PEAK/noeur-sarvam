import assert from "node:assert";
import { readFileSync } from "node:fs";

const chat = readFileSync(new URL("../../src/components/chat-modal.tsx", import.meta.url), "utf8");
const prompt = readFileSync(new URL("../../src/components/ui/prompt-input.tsx", import.meta.url), "utf8");

// Style blocks here are flat key/value lists with no nested braces.
function styleBlock(source: string, key: string): string {
  const match = source.match(new RegExp(`^\\s+${key}:\\s*\\{([^}]*)\\}`, "m"));
  assert.ok(match, `missing ${key} style`);
  return match[1];
}

const clips = /overflow:\s*["']hidden["']/;

// The + menu floats above the composer, so no ancestor style may clip it.
for (const [name, block] of [
  ["composer", styleBlock(chat, "composer")],
  ["wrap", styleBlock(prompt, "wrap")],
  ["row", styleBlock(prompt, "row")],
] as const) {
  assert.doesNotMatch(block, clips, `${name} clips the + menu at its top edge`);
}

const menu = styleBlock(prompt, "menuLayer");
assert.match(menu, /position:\s*["']absolute["']/, "menu floats above the trigger");
assert.match(menu, /bottom:\s*[1-9]\d*/, "menu anchors above the trigger");

console.log("composer menu ok");
