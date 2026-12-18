const test = require("node:test");
const assert = require("node:assert/strict");
const { toWslPath } = require("../lib/wsl-path");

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
