const test = require("node:test");
const assert = require("node:assert/strict");
const { shellCommand, toWslPath, hostPath, opencodeFromListing, acceptsOpencode, signalExitCodes } = require("../lib/platform");

test("shellCommand goes through WSL on Windows and runs locally elsewhere", () => {
  assert.deepEqual(shellCommand("win32", "echo hi"), ["wsl", ["-e", "sh", "-c", "echo hi"]]);
  for (const platform of ["linux", "darwin"]) assert.deepEqual(shellCommand(platform, "echo hi"), ["sh", ["-c", "echo hi"]]);
});

test("toWslPath maps drive paths with either slash", () => {
  assert.equal(toWslPath("C:\\Users\\someone\\AppData\\Local\\Temp\\oc-colab-watchdog.py"), "/mnt/c/Users/someone/AppData/Local/Temp/oc-colab-watchdog.py");
  assert.equal(toWslPath("D:/work/x.py"), "/mnt/d/work/x.py");
  assert.equal(toWslPath("c:\\temp\\x.py"), "/mnt/c/temp/x.py");  // lower-case drive
});

test("toWslPath keeps spaces", () => {
  assert.equal(toWslPath("C:\\Users\\Some One\\Temp\\x.py"), "/mnt/c/Users/Some One/Temp/x.py");
});

test("toWslPath refuses what is not an absolute drive path", () => {
  for (const bad of ["relative\\x.py", "C:x.py", "\\\\server\\share\\x.py", "/mnt/c/x.py", ""]) {
    assert.throws(() => toWslPath(bad), /Not an absolute Windows path/, bad);
  }
});

test("hostPath converts on Windows only", () => {
  assert.equal(hostPath("win32", "C:\\t\\x.py"), "/mnt/c/t/x.py");
  assert.equal(hostPath("linux", "/tmp/x.py"), "/tmp/x.py");
});

test("opencodeFromListing: Windows takes the .exe and skips shims, elsewhere the first line", () => {
  const where = "C:\\npm\\opencode\r\nC:\\npm\\opencode.cmd\r\nC:\\tools\\opencode.exe\r\n";
  assert.equal(opencodeFromListing("win32", where), "C:\\tools\\opencode.exe");
  assert.equal(opencodeFromListing("win32", "C:\\npm\\opencode\r\nC:\\npm\\opencode.cmd\r\n"), undefined);
  assert.equal(opencodeFromListing("linux", "/home/u/.local/bin/opencode\n"), "/home/u/.local/bin/opencode");
  assert.equal(opencodeFromListing("linux", ""), undefined);
});

test("acceptsOpencode needs an .exe on Windows and any path elsewhere", () => {
  assert.ok(acceptsOpencode("win32", "C:\\x\\opencode.exe"));
  assert.ok(!acceptsOpencode("win32", "C:\\x\\opencode.cmd"));
  assert.ok(acceptsOpencode("linux", "/usr/bin/opencode"));
  assert.ok(!acceptsOpencode("linux", undefined));
});

test("SIGBREAK is a Windows signal", () => {
  assert.ok("SIGBREAK" in signalExitCodes("win32"));
  assert.ok(!("SIGBREAK" in signalExitCodes("linux")));
  assert.equal(signalExitCodes("linux").SIGINT, 130);
});
