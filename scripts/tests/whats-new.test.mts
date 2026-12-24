import assert from "node:assert";
import {
  fallbackWhatsNew,
  isWhatsNewFresh,
  normalizeWhatsNew,
  parseWhatsNewDate,
  whatsNewFromManifest,
} from "../../src/lib/whats-new";

const notes = {
  id: "1.1.0-updates-1",
  version: "1.1.0",
  date: "2 November 2026",
  items: [
    {
      icon: "refresh",
      title: "Updates, on your terms",
      body: "Check, read, then choose when to download.",
    },
    {
      icon: "bell",
      title: "Reminders stay in sync",
      body: "The master switch agrees with every meal.",
    },
  ],
};

assert.deepEqual(normalizeWhatsNew(notes), notes);

// The manifest path EAS Update uses: extra.expoClient.extra.whatsNew.
assert.deepEqual(
  whatsNewFromManifest({ extra: { expoClient: { extra: { whatsNew: notes } } } }),
  notes,
);

// A plain extra.whatsNew still works for a custom update server.
assert.deepEqual(whatsNewFromManifest({ extra: { whatsNew: notes } }), notes);

// Malformed entries are dropped, not rendered as empty rows.
assert.deepEqual(
  normalizeWhatsNew({
    version: "1.1.0",
    items: [{ icon: "nope", title: "Kept", body: "Body" }, { title: "" }],
  }),
  {
    id: "1.1.0-kept",
    version: "1.1.0",
    date: "",
    items: [{ icon: "refresh", title: "Kept", body: "Body" }],
  },
);

assert.equal(normalizeWhatsNew(null), null);
assert.equal(normalizeWhatsNew({ items: [] }), null);
assert.equal(whatsNewFromManifest({}), null);
assert.equal(whatsNewFromManifest({ extra: { expoClient: { extra: {} } } }), null);

const fallback = fallbackWhatsNew("1.1.0");
assert.equal(fallback.version, "1.1.0");
assert.equal(fallback.items.length, 1);
assert.equal(fallback.items[0].icon, "refresh");

// Date parsing accepts the formats the app has used, always as local midnight.
assert.equal(
  parseWhatsNewDate("2 November 2026")?.getTime(),
  new Date(2026, 10, 2).getTime(),
);
assert.equal(
  parseWhatsNewDate("2 Nov 2026")?.getTime(),
  new Date(2026, 10, 2).getTime(),
);
assert.equal(
  parseWhatsNewDate("November 2, 2026")?.getTime(),
  new Date(2026, 10, 2).getTime(),
);
assert.equal(
  parseWhatsNewDate("2026-11-02")?.getTime(),
  new Date(2026, 10, 2).getTime(),
);
assert.equal(parseWhatsNewDate(""), null);
assert.equal(parseWhatsNewDate("31 February 2026"), null);
assert.equal(parseWhatsNewDate("sometime"), null);

// Copy dated 2 November stays visible through 5 November and stops at local midnight on the 6th.
assert.equal(isWhatsNewFresh(notes, new Date(2026, 10, 2, 0, 1)), true);
assert.equal(isWhatsNewFresh(notes, new Date(2026, 10, 4, 12, 0)), true);
assert.equal(isWhatsNewFresh(notes, new Date(2026, 10, 5, 23, 59, 59)), true);
assert.equal(isWhatsNewFresh(notes, new Date(2026, 10, 6, 0, 0, 0)), false);
assert.equal(isWhatsNewFresh(notes, new Date(2026, 10, 20, 9, 0)), false);
assert.equal(isWhatsNewFresh(notes, new Date(2026, 10, 1, 12, 0)), true);

// ISO notes follow the same window; undated copy stays visible.
assert.equal(isWhatsNewFresh({ date: "2026-11-02" }, new Date(2026, 10, 5, 12)), true);
assert.equal(isWhatsNewFresh({ date: "2026-11-02" }, new Date(2026, 10, 6, 12)), false);
assert.equal(isWhatsNewFresh({ date: "" }, new Date(2030, 0, 1)), true);

console.log("whats-new ok");
