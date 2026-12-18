const test = require("node:test");
const assert = require("node:assert/strict");
const { releaseAction } = require("../lib/release-policy");

const base = { keep: false, warmMinutes: 0, serving: true, forceRelease: false };

test("a normal run releases the runtime", () => {
  assert.equal(releaseAction(base), "release");
});

test("warm mode keeps the runtime only after a successful, serving run", () => {
  assert.equal(releaseAction({ ...base, warmMinutes: 60 }), "warm");
  assert.equal(releaseAction({ ...base, warmMinutes: 60, serving: false }), "release");  // aborted while starting
  assert.equal(releaseAction({ ...base, warmMinutes: 60, forceRelease: true }), "release");  // an error
});

test("keep wins over everything", () => {
  assert.equal(releaseAction({ ...base, keep: true, warmMinutes: 60, forceRelease: true }), "keep");
});

test("a non-positive warm limit never keeps the runtime", () => {
  assert.equal(releaseAction({ ...base, warmMinutes: -5 }), "release");
  assert.equal(releaseAction({ ...base, warmMinutes: 0 }), "release");
});
