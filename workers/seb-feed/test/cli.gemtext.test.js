import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gemtextToText } from "../src/cli/gemtext.js";

// Same fixture as cli-server/gemtext_test.go: curl and ssh must print the same.
const dir = new URL("../../../cli-server/testdata/gemtext/", import.meta.url);

test("gemtext renders to the shared terminal fixture", () => {
  const source = readFileSync(new URL("sample.gmi", dir), "utf8");
  const expected = readFileSync(new URL("sample.txt", dir), "utf8");
  assert.equal(gemtextToText(source), expected);
});

test("no rendered line is wider than 72 characters", () => {
  const out = gemtextToText(readFileSync(new URL("sample.gmi", dir), "utf8"));
  for (const line of out.split("\n")) assert.ok(Array.from(line).length <= 72, line);
});
