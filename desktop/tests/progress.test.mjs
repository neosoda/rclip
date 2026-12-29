import test from "node:test";
import assert from "node:assert/strict";
import { cleanTerminal, parseIndexProgress, formatElapsed } from "../src/progress.ts";
test("native known total and terminal controls", () => {
  const s = "\x1b[2K\r 42%|████      | 420/1000 [00:30<00:42, 14.0/s]";
  assert.deepEqual(parseIndexProgress(cleanTerminal(s)), {scanned:420,total:1000,eta:"00:42",rate:"14.0/s"});
});
test("unknown total and last complete frame", () => {
  assert.deepEqual(parseIndexProgress(cleanTerminal("12 images [00:01, 12.0/s]\r24 images [00:02, 12.0/s]\r25 images [")), {scanned:24,rate:"12.0/s"});
});
test("ignore unrelated lines and model download", () => {
  assert.equal(parseIndexProgress("Downloading the model: 20%|====| 20 MiB/100 MiB [00:02<00:08, 10 MiB/s]"), null);
  assert.equal(parseIndexProgress("checking images in the current directory"), null);
});
test("zero and elapsed", () => {
  assert.equal(parseIndexProgress("0%|| 0/0 [00:00<00:00, 0/s]")?.total, 0);
  assert.equal(formatElapsed(3661), "01:01:01");
});
