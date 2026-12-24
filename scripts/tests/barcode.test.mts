import assert from "node:assert";
import {
  expandUpcE,
  gtinVariants,
  isValidGtin,
  parseScannedCode,
} from "../../src/lib/barcode";

assert.equal(isValidGtin("3017624010701"), true);
assert.equal(isValidGtin("036000291452"), true);
assert.equal(isValidGtin("96385074"), true);
assert.equal(isValidGtin("3017624010702"), false);
assert.equal(isValidGtin("8901058001046"), false);
assert.equal(isValidGtin("12345678901"), false);
// A UPC-E check digit belongs to the expanded UPC-A, not to an 8-digit EAN.
assert.equal(isValidGtin("04252614"), false);
assert.equal(expandUpcE("04252614"), "042100005264");
assert.equal(expandUpcE("0425261"), null);
assert.deepEqual(parseScannedCode("04252614", "upc_e"), {
  kind: "gtin",
  gtin: "042100005264",
  raw: "04252614",
  type: "upc_e",
});

assert.deepEqual(gtinVariants("3017624010701"), ["3017624010701"]);
assert.deepEqual(gtinVariants("036000291452"), ["036000291452", "0036000291452"]);
assert.deepEqual(gtinVariants("00012345678905"), [
  "00012345678905",
  "0012345678905",
  "012345678905",
]);
assert.deepEqual(gtinVariants("0900000000000"), []);

const gtin = (data: string) => parseScannedCode(data, "ean13");
assert.deepEqual(gtin("3017624010701"), {
  kind: "gtin",
  gtin: "3017624010701",
  raw: "3017624010701",
  type: "ean13",
});
assert.deepEqual(gtin("3 017624 010701"), {
  kind: "gtin",
  gtin: "3017624010701",
  raw: "3 017624 010701",
  type: "ean13",
});
assert.equal(gtin("3017624010702")?.kind, "invalid");
assert.equal(gtin("8901058001046")?.kind, "invalid");
assert.equal(gtin("12345678901")?.kind, "text");
assert.equal(gtin("") , null);

assert.deepEqual(parseScannedCode("https://id.gs1.org/01/09506000134376", "qr"), {
  kind: "gtin",
  gtin: "09506000134376",
  raw: "https://id.gs1.org/01/09506000134376",
  type: "qr",
});
assert.equal(
  parseScannedCode("https://world.openfoodfacts.org/product/3017624010701/nutella", "qr")?.kind,
  "gtin",
);
assert.equal(parseScannedCode("(01)09506000134376", "code128")?.kind, "gtin");
assert.equal(parseScannedCode("0109506000134376", "code128")?.kind, "gtin");
assert.deepEqual(parseScannedCode("https://example.com/noeur", "qr"), {
  kind: "link",
  url: "https://example.com/noeur",
  raw: "https://example.com/noeur",
  type: "qr",
});
assert.deepEqual(parseScannedCode("paneer butter masala", "qr"), {
  kind: "text",
  text: "paneer butter masala",
  raw: "paneer butter masala",
  type: "qr",
});
