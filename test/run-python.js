// Runs the Python tests with whichever interpreter this machine has: python3 on Linux, python or py on Windows.
const { spawnSync } = require("child_process");

for (const interpreter of ["python3", "python", "py"]) {
  if (spawnSync(interpreter, ["--version"], { stdio: "ignore" }).status !== 0) continue;
  process.exit(spawnSync(interpreter, ["-m", "unittest", "discover", "-s", "test"], { stdio: "inherit" }).status ?? 1);
}
console.error("No Python 3 interpreter found (tried python3, python, py); the watchdog tests need one.");
process.exit(1);
