import React, { useMemo } from "react";
import { StyleSheet, View, type TextStyle } from "react-native";
import { Text } from "@/components/ui/app-text";
import { useAppTheme } from "@/theme/theme-context";

/** Assistant replies: paragraphs, lists, quotes, inline bold/italic/code. Fence lines are dropped. */

const INLINE_RE = /(\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_|`[^`]+`)/g;

/** Splits one line into styled runs. Unmatched markers stay literal. */
function inlineRuns(line: string, base: TextStyle): React.ReactElement[] {
  const out: React.ReactElement[] = [];
  let last = 0;
  let i = 0;
  const push = (text: string, style: TextStyle, key: string) => {
    if (text) out.push(<Text key={key} style={[base, style]}>{text}</Text>);
  };
  INLINE_RE.lastIndex = 0;
  for (let m = INLINE_RE.exec(line); m; m = INLINE_RE.exec(line)) {
    push(line.slice(last, m.index), base, `t${i++}`);
    const tok = m[0];
    if (tok.startsWith("**") || tok.startsWith("__")) push(tok.slice(2, -2), { fontWeight: "600" }, `b${i++}`);
    else if (tok.startsWith("`")) push(tok.slice(1, -1), styles.code, `c${i++}`);
    else push(tok.slice(1, -1), { fontStyle: "italic" }, `i${i++}`);
    last = m.index + tok.length;
  }
  push(line.slice(last), base, `t${i++}`);
  return out;
}

interface ListItem {
  text: string;
  /** The number the model wrote, so a list starting at 3 keeps its numbering. */
  n?: number;
}

type Block =
  | { kind: "p"; lines: string[] }
  | { kind: "ul"; items: ListItem[] }
  | { kind: "ol"; items: ListItem[] }
  | { kind: "quote"; lines: string[] };

function parseBlocks(src: string): Block[] {
  const blocks: Block[] = [];
  let cur: Block | null = null;
  const flush = () => {
    if (cur) blocks.push(cur);
    cur = null;
  };
  for (const rawLine of src.replace(/\r/g, "").split("\n")) {
    const line = rawLine.trimEnd();
    if (/^\s*```/.test(line)) continue;
    if (!line.trim()) {
      flush();
      continue;
    }
    const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
    const ordered = line.match(/^\s*(\d+)[.)]\s+(.*)$/);
    const quote = line.match(/^\s*>\s?(.*)$/);
    if (bullet) {
      if (cur?.kind !== "ul") {
        flush();
        cur = { kind: "ul", items: [] };
      }
      cur.items.push({ text: bullet[1] });
      continue;
    }
    if (ordered) {
      if (cur?.kind !== "ol") {
        flush();
        cur = { kind: "ol", items: [] };
      }
      cur.items.push({ text: ordered[2], n: Number(ordered[1]) });
      continue;
    }
    if (quote) {
      if (cur?.kind !== "quote") {
        flush();
        cur = { kind: "quote", lines: [] };
      }
      cur.lines.push(quote[1]);
      continue;
    }
    if (cur?.kind !== "p") {
      flush();
      cur = { kind: "p", lines: [] };
    }
    cur.lines.push(line);
  }
  flush();
  return blocks;
}

/** Strip leftover heading markers; the Worker asks for bold. */
const stripHeading = (l: string) => l.replace(/^#{1,6}\s+/, "");

export function Markdown({
  children,
  size = 15,
  color,
}: {
  children: string;
  size?: number;
  color?: string;
}) {
  const { colors: c } = useAppTheme();
  const blocks = useMemo(() => parseBlocks(children ?? ""), [children]);
  const base = useMemo<TextStyle>(
    () => ({ fontSize: size, lineHeight: size * 1.45, color: color ?? c.text }),
    [size, color, c.text],
  );

  if (!blocks.length) return null;

  return (
    <View style={styles.wrap}>
      {blocks.map((b, bi) => {
        if (b.kind === "ul")
          return (
            <View key={bi} style={styles.list}>
              {b.items.map((item, ii) => (
                <View key={ii} style={styles.item}>
                  <Text style={[base, styles.bullet, { color: c.textTertiary }]}>•</Text>
                  <Text style={[base, styles.itemText]}>{inlineRuns(item.text, base)}</Text>
                </View>
              ))}
            </View>
          );
        if (b.kind === "ol")
          return (
            <View key={bi} style={styles.list}>
              {b.items.map((item, ii) => (
                <View key={ii} style={styles.item}>
                  <Text style={[base, styles.bullet, { color: c.textTertiary }]}>
                    {item.n ?? ii + 1}.
                  </Text>
                  <Text style={[base, styles.itemText]}>{inlineRuns(item.text, base)}</Text>
                </View>
              ))}
            </View>
          );
        if (b.kind === "quote")
          return (
            <View key={bi} style={[styles.item, { borderLeftWidth: 3, borderLeftColor: c.separator, paddingLeft: 8 }]}>
              <Text style={[base, { color: c.textSecondary }]}>{inlineRuns(b.lines.join("\n"), { ...base, fontStyle: "italic" })}</Text>
            </View>
          );
        return (
          <Text key={bi} style={base}>
            {inlineRuns(b.lines.map(stripHeading).join("\n"), base)}
          </Text>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  list: { gap: 4 },
  item: { flexDirection: "row", gap: 8, alignItems: "flex-start" },
  itemText: { flex: 1 },
  bullet: { fontWeight: "700", minWidth: 14 },
  code: { fontFamily: "monospace", fontSize: 13, lineHeight: 19 },
});
