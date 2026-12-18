// What differs between Windows (where the Colab CLI runs inside WSL) and Linux or macOS (where it runs in the local shell).

const isWindows = platform => platform === "win32";

// Command and arguments that run a shell script in the environment that has the Colab CLI.
function shellCommand(platform, script) {
  return isWindows(platform) ? ["wsl", ["-e", "sh", "-c", script]] : ["sh", ["-c", script]];
}

// Windows path to the path WSL sees it under: C:\Users\x\f.py -> /mnt/c/Users/x/f.py
function toWslPath(windowsPath) {
  const match = /^([A-Za-z]):[\\/](.*)$/.exec(windowsPath);
  if (!match) throw new Error(`Not an absolute Windows path: ${windowsPath}`);
  return `/mnt/${match[1].toLowerCase()}/${match[2].replaceAll("\\", "/")}`;
}

// A path of this machine, as the shell that runs the Colab CLI sees it.
const hostPath = (platform, filePath) => isWindows(platform) ? toWslPath(filePath) : filePath;

// What `where opencode` (Windows) or `command -v opencode` (elsewhere) printed -> the binary to start, or undefined.
// On Windows only an .exe is accepted: a .cmd shim cannot be started without a shell, and a shell would split and execute the prompt.
function opencodeFromListing(platform, listing) {
  const lines = listing.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  return isWindows(platform) ? lines.find(line => /\.exe$/i.test(line)) : lines[0];
}

const acceptsOpencode = (platform, binary) => Boolean(binary) && (!isWindows(platform) || /\.exe$/i.test(binary));

const opencodeHint = platform => isWindows(platform)
  ? "opencode.exe not found: put it on the PATH or set OC_OPENCODE to the full path of the opencode .exe"
  : "opencode not found: put it on the PATH or set OC_OPENCODE to its full path";

// Signals worth cleaning up for; SIGBREAK (Ctrl-Break) exists on Windows only.
const SIGNAL_EXIT_CODES = { SIGINT: 130, SIGHUP: 129, SIGTERM: 143 };
const signalExitCodes = platform => isWindows(platform) ? { ...SIGNAL_EXIT_CODES, SIGBREAK: 131 } : SIGNAL_EXIT_CODES;

module.exports = { shellCommand, toWslPath, hostPath, opencodeFromListing, acceptsOpencode, opencodeHint, signalExitCodes };
