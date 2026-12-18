const test = require("node:test");
const assert = require("node:assert/strict");
const { isSessionGone, hardwareOf } = require("../lib/session");

const result = (status, stdout = "", stderr = "") => ({ status, stdout, stderr });

test("a session counts as gone only when the CLI says it does not exist", () => {
  assert.ok(isSessionGone(result(1, "[colab] Session 'oc' not found.\n"), "oc"));
  assert.ok(isSessionGone(result(1, "", "[colab] Session 'oc' not found."), "oc"));
});

test("a running session, a failed call and a missing binary are not proof of a release", () => {
  assert.ok(!isSessionGone(result(0, "[oc] gpu-l4 | Hardware: L4 | Shape: Standard | Variant: GPU | Status: IDLE"), "oc"));
  assert.ok(!isSessionGone(result(null), "oc"));  // timed out or killed
  assert.ok(!isSessionGone(result(1, "", "requests.exceptions.ConnectionError: network unreachable"), "oc"));
  assert.ok(!isSessionGone(result(127, "", "sh: 1: /home/u/.local/bin/colab: not found"), "oc"));
  assert.ok(!isSessionGone(result(1, "", "sh: 1: /home/u/.local/bin/colab: not found"), "oc"));  // wrong sentence even with another status
  assert.ok(!isSessionGone(result(1, "[colab] Session 'other' not found."), "oc"));
});

test("hardwareOf reads the GPU out of the status line", () => {
  assert.equal(hardwareOf("[oc] gpu-l4-s-ut | Hardware: L4 | Shape: Standard"), "L4");
  assert.equal(hardwareOf("[oc] cpu | Hardware: CPU | Shape: Standard"), "CPU");
  assert.equal(hardwareOf("nothing here"), undefined);
});
