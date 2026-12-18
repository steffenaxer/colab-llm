const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { renderWatchdog } = require("../lib/watchdog-source");

const shipped = fs.readFileSync(path.join(__dirname, "..", "vm_watchdog.py"), "utf8");

test("renderWatchdog sets every limit on the shipped watchdog", () => {
  const rendered = renderWatchdog(shipped, { IDLE_MINUTES: 60, MAX_HOURS: 3, SERVER_PORT: 9090 });
  assert.match(rendered, /^IDLE_MINUTES = 60$/m);
  assert.match(rendered, /^MAX_HOURS = 3$/m);
  assert.match(rendered, /^SERVER_PORT = 9090$/m);
});

test("renderWatchdog changes only the named lines", () => {
  const rendered = renderWatchdog(shipped, { MAX_HOURS: 1 });
  assert.equal(rendered.replace("MAX_HOURS = 1", "MAX_HOURS = 8"), shipped);
});

test("renderWatchdog fails loudly when a line to set is missing", () => {
  assert.throws(() => renderWatchdog("IDLE_MINUTES = 20\n", { MAX_HOURS: 8 }), /no "MAX_HOURS = <number>" line/);
});
