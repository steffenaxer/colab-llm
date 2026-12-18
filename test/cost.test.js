const test = require("node:test");
const assert = require("node:assert/strict");
const { MIN_BALANCE_UNITS, MAX_HOURS, assertGpusAllowed, parseBalance, maxHoursFor } = require("../lib/cost");

test("parseBalance reads the balance line of `colab usage`", () => {
  assert.equal(parseBalance("Current balance: 2841.78 compute units\nUsage rate: 0.00/hr"), 2841.78);
});

test("parseBalance fails closed: a missing line is NaN, which no comparison accepts", () => {
  assert.ok(Number.isNaN(parseBalance("warning: failed to fetch compute-unit info")));
  assert.throws(() => maxHoursFor("L4", parseBalance("")), /cannot pay one hour/);
});

test("parseBalance reads only up to a thousands separator, which is too little and so also fails closed", () => {
  assert.equal(parseBalance("Current balance: 1,234.5 compute units"), 1);
  assert.throws(() => maxHoursFor("L4", parseBalance("Current balance: 1,234.5 compute units")), /cannot pay one hour/);
});

test("maxHoursFor caps a session at the maximum", () => {
  assert.equal(maxHoursFor("L4", 2841.78), MAX_HOURS);
  assert.equal(maxHoursFor("L4", MIN_BALANCE_UNITS + 5 * MAX_HOURS), MAX_HOURS);  // exactly the cap
  assert.equal(maxHoursFor("L4", MIN_BALANCE_UNITS + 5 * MAX_HOURS - 1), MAX_HOURS - 1);  // one unit short of it
});

test("maxHoursFor limits a session to what the balance above the reserve can pay, rounded down", () => {
  assert.equal(maxHoursFor("H100", MIN_BALANCE_UNITS + 18 * 3.5), 3);
});

test("maxHoursFor refuses when not even one hour fits above the reserve", () => {
  assert.throws(() => maxHoursFor("L4", MIN_BALANCE_UNITS + 4.99), /cannot pay one hour/);
  assert.equal(maxHoursFor("L4", MIN_BALANCE_UNITS + 5), 1);
  assert.throws(() => maxHoursFor("L4", -3), /cannot pay one hour/);
  assert.throws(() => maxHoursFor("L4", NaN), /cannot pay one hour/);
});

test("GPUs below 24 GB and unknown names are refused", () => {
  assert.throws(() => maxHoursFor("T4", 5000), /not a 24 GB\+ GPU/);
  assert.throws(() => assertGpusAllowed(["L4", "T4"]), /T4 is not a 24 GB\+ GPU/);
  assert.doesNotThrow(() => assertGpusAllowed(["L4", "A100"]));
  assert.throws(() => assertGpusAllowed(["l4"]), /not a 24 GB\+ GPU/);  // names are case sensitive
  assert.throws(() => assertGpusAllowed(["constructor"]), /not a 24 GB\+ GPU/);  // not an inherited property
});
