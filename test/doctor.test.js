const test = require("node:test");
const assert = require("node:assert/strict");
const { buildSteps, runSteps } = require("../lib/doctor");

// A fake shell: scripts that appear in `failing` exit 1, the rest exit 0; fixes make the named scripts succeed afterwards.
function fakeContext({ failing = [], balance = "2841.78", usageStderr = "", usageStatus = 0, nodeVersion = "22.1.0", platform = "linux", opencode = () => "/bin/opencode", strata = true } = {}) {
  const failingNow = new Set(failing);
  const ctx = {
    platform, nodeVersion, failingNow, ran: [],
    sh(script) {
      ctx.ran.push(script);
      if (script.includes(" usage") && usageStatus !== 0) return { status: usageStatus, stdout: "", stderr: usageStderr };
      const failed = [...failingNow].some(marker => script.includes(marker));
      return { status: failed ? 1 : 0, stdout: script.includes(" usage") ? `Current balance: ${balance} compute units\n` : "", stderr: "" };
    },
    affordsOneHour: value => Number(value) >= 105,
    opencode, hasStrataProvider: () => strata,
  };
  return ctx;
}

const run = (ctx, options) => {
  const lines = [];
  const fixed = [];
  const allOk = runSteps(buildSteps(ctx), { fix: false, print: line => lines.push(line), runFix: fix => fixed.push(fix.script), ...options });
  return { allOk, lines, fixed };
};

test("everything present: all steps pass and nothing is fixed", () => {
  const { allOk, lines, fixed } = run(fakeContext(), { fix: true });
  assert.ok(allOk);
  assert.equal(fixed.length, 0);
  assert.ok(lines.every(line => line.startsWith("ok")), lines.join("\n"));
});

test("a missing tool is reported with the way to fix it, and not fixed by doctor", () => {
  const { allOk, lines, fixed } = run(fakeContext({ failing: ["command -v uv"] }), { fix: false });
  assert.ok(!allOk);
  assert.equal(fixed.length, 0);
  assert.ok(lines.some(line => line.startsWith("FAIL") && line.includes("uv")));
  assert.ok(lines.some(line => line.includes("oc-colab setup")));
});

test("setup runs the fix of a failed step once and checks again", () => {
  const ctx = fakeContext({ failing: ["command -v uv"] });
  const steps = buildSteps(ctx);
  const lines = [];
  const fixed = [];
  const allOk = runSteps(steps, { fix: true, print: line => lines.push(line), runFix: fix => { fixed.push(fix.description); ctx.failingNow.clear(); } });
  assert.ok(allOk);
  assert.deepEqual(fixed, ["install uv (without editing shell profiles)"]);
});

test("steps without a fix are reported, never fixed", () => {
  const { allOk, lines, fixed } = run(fakeContext({ strata: false, opencode: () => { throw new Error("opencode not found"); }, balance: "50" }), { fix: true });
  assert.ok(!allOk);
  assert.equal(fixed.length, 0);
  assert.equal(lines.filter(line => line.startsWith("FAIL")).length, 3);
  assert.ok(lines.some(line => line.includes("Add a strata provider")));

  const oldNode = run(fakeContext({ nodeVersion: "20.9.0" }), { fix: true });
  assert.equal(oldNode.lines.filter(line => line.startsWith("FAIL")).length, 1);  // blocking: nothing after it runs
  assert.ok(oldNode.lines.some(line => line.includes("Install Node 22")));
});

test("a balance below one hour above the reserve fails with the balance shown", () => {
  const { allOk, lines } = run(fakeContext({ balance: "104" }), { fix: false });
  assert.ok(!allOk);
  assert.ok(lines.some(line => line.startsWith("FAIL") && line.includes("balance for one hour") && line.includes("(104)")));
});

test("on Windows the shell check names WSL", () => {
  const { lines } = run(fakeContext({ platform: "win32", failing: ["true"] }), { fix: false });
  assert.ok(lines.some(line => line.startsWith("FAIL") && line.includes("WSL")));
  assert.ok(lines.some(line => line.includes("wsl --install")));
});

test("a failed blocking step ends the run", () => {
  const { allOk, lines } = run(fakeContext({ platform: "win32", failing: ["true"] }), { fix: true });
  assert.ok(!allOk);
  assert.ok(lines.some(line => line.includes("Stopping")));
  assert.ok(!lines.some(line => line.includes("uv")), "steps after the blocking one must not run");
});

test("a service error is not fixed by signing in, a missing sign-in is", () => {
  const network = run(fakeContext({ usageStatus: 1, usageStderr: "ConnectionError: network is unreachable" }), { fix: true });
  assert.ok(!network.allOk);
  assert.equal(network.fixed.length, 0);
  assert.ok(network.lines.some(line => line.includes("Colab did not answer")));
  const signedOut = run(fakeContext({ usageStatus: 1, usageStderr: "To authorize colab-cli, visit this URL in any browser" }), { fix: true });
  assert.equal(signedOut.fixed.length, 1);
  assert.ok(signedOut.lines.some(line => line.includes("did not work")));
});
