const test = require("node:test");
const assert = require("node:assert/strict");
const { parseSettings } = require("../lib/settings");

test("defaults: one L4, 64k context, release on exit, 20 idle minutes", () => {
  assert.deepEqual(parseSettings({}), { gpus: ["L4"], context: "64k", warmMinutes: 0, keep: false, idleMinutes: 20 });
});

test("the warm limit is the idle limit", () => {
  const settings = parseSettings({ OC_COLAB_WARM_MINUTES: "60" });
  assert.equal(settings.warmMinutes, 60);
  assert.equal(settings.idleMinutes, 60);
});

test("a warm limit that is not a whole number of minutes is refused", () => {
  for (const bad of ["Infinity", "-5", "1.5", "abc", "NaN"]) {
    assert.throws(() => parseSettings({ OC_COLAB_WARM_MINUTES: bad }), /whole number of minutes/, bad);
  }
  assert.equal(parseSettings({ OC_COLAB_WARM_MINUTES: "" }).warmMinutes, 0);
  assert.equal(parseSettings({ OC_COLAB_WARM_MINUTES: "0" }).warmMinutes, 0);
});

test("keep is on only for an explicit 1", () => {
  assert.equal(parseSettings({ OC_COLAB_KEEP: "1" }).keep, true);
  for (const off of ["0", "false", "", undefined]) assert.equal(parseSettings({ OC_COLAB_KEEP: off }).keep, false, String(off));
});

test("GPUs below 24 GB and unknown names are refused", () => {
  assert.deepEqual(parseSettings({ OC_COLAB_GPU: "A100,L4" }).gpus, ["A100", "L4"]);
  assert.throws(() => parseSettings({ OC_COLAB_GPU: "T4" }), /not a 24 GB\+ GPU/);
  assert.throws(() => parseSettings({ OC_COLAB_GPU: "L4,constructor" }), /not a 24 GB\+ GPU/);
});

test("the context must look like 64k, because it reaches a remote shell", () => {
  assert.equal(parseSettings({ OC_COLAB_CONTEXT: "128k" }).context, "128k");
  assert.equal(parseSettings({ OC_COLAB_CONTEXT: "32768" }).context, "32768");
  for (const bad of ["64k; reboot", "'", "k", "6 4k"]) assert.throws(() => parseSettings({ OC_COLAB_CONTEXT: bad }), /must look like 64k/, bad);
});
