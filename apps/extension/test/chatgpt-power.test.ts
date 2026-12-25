import test from "node:test";
import assert from "node:assert/strict";
import { effortLabel, isDefaultModel, powerOptions } from "../../../shared/chatgptPower.ts";

test("ChatGPT picker exposes model-specific Power labels", () => {
  assert.deepEqual(powerOptions("GPT-6.2 Sol").map((level) => level.label), [
    "Instant",
    "Medium",
    "High",
    "Extra High",
  ]);
  assert.deepEqual(powerOptions("GPT-6.3 Astra").map((level) => level.label), [
    "Light",
    "Medium",
    "High",
    "Extra High",
  ]);
  assert.deepEqual(
    powerOptions("Default", 5).map((level) => level.id),
    ["Power 1/5", "Power 2/5", "Power 3/5", "Power 4/5", "Power 5/5"],
  );
  assert.equal(isDefaultModel("Default"), true);
  assert.equal(effortLabel("xhigh"), "Extra High");
});
