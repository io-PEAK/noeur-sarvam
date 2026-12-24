import assert from "node:assert";
import { articlePlain, helpArticle } from "../../src/data/help-articles";

const missing = helpArticle("missing");
assert.ok(missing);
assert.ok(articlePlain(missing).includes(missing.summary));

const limits = helpArticle("limits");
assert.ok(limits);
assert.ok(articlePlain(limits).includes("15 label photos"));

console.log("help articles ok");
