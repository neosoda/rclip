import test from "node:test";
import assert from "node:assert/strict";
import { defaultThreshold, filterMatches } from "../src/relevance.ts";
const matches = [{score:0.36},{score:0.25},{score:0.24},{score:0.12}];
test("reject weak matches, keep the exact threshold", () => assert.deepEqual(filterMatches(matches, defaultThreshold("text")), matches.slice(0,2)));
test("allow zero results instead of forcing the nearest image", () => assert.deepEqual(filterMatches(matches, 0.5), []));
test("allow all ranked results or adjust without re-indexing", () => {
  assert.deepEqual(filterMatches(matches, null), matches);
  assert.deepEqual(filterMatches(matches, 0.2), matches.slice(0,3));
  assert.equal(matches.length, 4);
});
test("different query types and invalid values", () => {
  assert.equal(defaultThreshold("image"), 0.5);
  assert.equal(defaultThreshold("combined"), null);
  assert.deepEqual(filterMatches([{score:NaN},{score:Infinity}],null), []);
});
