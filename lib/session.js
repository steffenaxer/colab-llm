// Reading the answer of `colab status -s NAME`.

// The runtime counts as gone only when the CLI itself says this session does not exist. A failed call (network, timeout,
// a missing binary: sh prints "colab: not found" and exits 127) proves nothing, and must not look like a release.
function isSessionGone(result, name) {
  if (result.status === null || result.status === 0 || result.status === 127) return false;
  return new RegExp(`Session '${name}' not found`, "i").test(`${result.stdout}${result.stderr}`);
}

// The GPU of a session, from the "Hardware: L4" part of its status line.
function hardwareOf(statusOutput) {
  return /Hardware:\s*(\S+)/.exec(statusOutput)?.[1];
}

module.exports = { isSessionGone, hardwareOf };
