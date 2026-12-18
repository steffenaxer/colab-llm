#!/usr/bin/env node
// usage: oc-colab [opencode args]   |   oc-colab stop   |   oc-colab doctor   |   oc-colab setup
// Allocates a 24 GB+ Colab GPU through the official Colab CLI (inside WSL on Windows, in the local shell on Linux), serves Qwen4-35B-A3B with the Strata engine,
// forwards the port over SSH and runs opencode against it. See README.md and docs/ for the design and the cost rules.
const fs = require("fs"), os = require("os"), path = require("path"), crypto = require("crypto");
const { spawn, spawnSync } = require("child_process");
const { parseBalance, maxHoursFor } = require("./lib/cost");
const { parseSettings } = require("./lib/settings");
const { buildSteps, runSteps } = require("./lib/doctor");
const { isSessionGone, hardwareOf } = require("./lib/session");
const { releaseAction } = require("./lib/release-policy");
const { renderWatchdog } = require("./lib/watchdog-source");
const { shellCommand, hostPath, opencodeFromListing, acceptsOpencode, opencodeHint, signalExitCodes } = require("./lib/platform");
const { withColabProvider, withDefaultRestored, savedDefault, isColabModel, requireStrataProvider } = require("./lib/opencode-config");

const SESSION = "oc";
const LOCAL_PORT = 18000;
const REMOTE_PORT = 9090;  // 8080 is taken by Colab's own proxy
const SERVED_MODEL = "qwen4-35b-a3b-ud-q4_k_xl";  // the same build the local Strata provider serves
const MIN_VRAM_GB = 22;  // an L4 reports 22.5 GiB
const ALLOCATE_ATTEMPTS = 60;  // 15 s apart
const READY_TIMEOUT_MINUTES = 40;  // first start downloads about 37 GB
const COLAB = "$HOME/.local/bin/colab";

const STATE_DIR = path.join(os.homedir(), ".oc-colab");
const STATE_FILE = path.join(STATE_DIR, "state.json");  // API key of the running server, so a later start can reconnect
const DEFAULT_MODEL_FILE = path.join(STATE_DIR, "default-model.json");  // the opencode default to restore, survives a crash
const LOCK_FILE = path.join(STATE_DIR, "lock");
const CONFIG_FILE = path.join(os.homedir(), ".config", "opencode", "opencode.json");

let settings;
try { settings = parseSettings(process.env); } catch (e) { console.error(e.message); process.exit(1); }
const { idleMinutes } = settings;

// The Colab CLI runs in WSL on Windows and in the local shell on Linux and macOS.
const inShell = (script, options = {}) => {
  const [command, args] = shellCommand(process.platform, script);
  return spawnSync(command, args, { encoding: "utf8", timeout: options.timeout ?? 300000, stdio: options.inherit ? "inherit" : "pipe" });
};
const sessionStatus = () => inShell(`${COLAB} status -s ${SESSION}`);
const sessionRunning = () => sessionStatus().status === 0;
const sessionGone = () => isSessionGone(sessionStatus(), SESSION);
const began = Date.now();
const log = message => console.log(`[${String(Math.round((Date.now() - began) / 1000)).padStart(4)} s] ${message}`);
const sleepSeconds = seconds => new Promise(resolve => setTimeout(resolve, seconds * 1000));

let apiKey;
let serving = false;
let opencodeBin;

function remote(script, options = {}) {
  const encoded = Buffer.from(script).toString("base64");  // keeps quoting out of the ssh command line
  return inShell(`${COLAB} ssh -s ${SESSION} -- "echo ${encoded} | base64 -d | bash"`, options);
}

const balanceUnits = () => parseBalance(inShell(`${COLAB} usage`).stdout);

async function allocate() {
  if (sessionRunning()) {
    log("Reusing running Colab session");
    return { fresh: false, gpu: hardwareOf(sessionStatus().stdout) };
  }
  // 503 means no capacity right now, which comes and goes: ask often instead of letting the CLI back off for minutes
  for (let attempt = 1; attempt <= ALLOCATE_ATTEMPTS; attempt++) {
    for (const gpu of settings.gpus) {
      maxHoursFor(gpu, balanceUnits());  // throws when the balance cannot pay an hour above the reserve
      if (attempt % 4 === 1) log(`Requesting ${gpu} (attempt ${attempt} of ${ALLOCATE_ATTEMPTS})...`);
      const created = inShell(`COLAB_CLI_ASSIGN_RETRIES=0 ${COLAB} new -s ${SESSION} --gpu ${gpu}`).status === 0;
      if (created || sessionRunning()) return { fresh: true, gpu: hardwareOf(sessionStatus().stdout) ?? gpu };  // a timed-out call can still have assigned another GPU's runtime
    }
    await sleepSeconds(15);
  }
  throw new Error(`No GPU available (${settings.gpus.join(", ")}); try later or set OC_COLAB_GPU`);
}

function runAsync(script, timeoutMs) {
  return new Promise(resolve => {
    const [command, args] = shellCommand(process.platform, script);
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "ignore"] });
    let output = "";
    child.stdout.on("data", chunk => { output += chunk; });
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.on("close", () => { clearTimeout(timer); resolve(output); });
    child.on("error", () => { clearTimeout(timer); resolve(output); });
  });
}

// The backstop: a thread inside the runtime that releases the GPU when it is idle or the cap is hit. Started right
// after allocation, before anything else can fail, and re-armed on every reconnect.
async function ensureWatchdog(gpu) {
  const maxHours = maxHoursFor(gpu, balanceUnits());
  const source = renderWatchdog(fs.readFileSync(path.join(__dirname, "vm_watchdog.py"), "utf8"),
    { IDLE_MINUTES: idleMinutes, MAX_HOURS: maxHours, SERVER_PORT: REMOTE_PORT });
  fs.mkdirSync(STATE_DIR, { recursive: true });
  const script = path.join(STATE_DIR, "watchdog.py");  // a file of the user's own, not a shared temp name; stdin hangs on a cold kernel, a file does not
  if (script.includes("'")) throw new Error(`The temp folder path contains a quote: ${script}`);
  fs.writeFileSync(script, source);
  for (let attempt = 1; attempt <= 4; attempt++) {  // the first call on a fresh runtime can time out while its kernel starts
    const output = await runAsync(`${COLAB} exec -s ${SESSION} --timeout 60 -f '${hostPath(process.platform, script)}'`, 180000);
    if (output.includes("watchdog started")) { log(`Watchdog active: release after ${idleMinutes} min idle or ${maxHours} h`); return; }
  }
  throw new Error("Could not start the idle watchdog on the runtime; refusing to run without it");
}

function requireEnoughVram() {
  const ask = pause => remote(`sleep ${pause}; nvidia-smi --query-gpu=memory.total --format=csv,noheader,nounits`);
  let answer = ask(0);
  if (answer.status !== 0) answer = ask(5);  // the tunnel that was just stopped may still hold the SSH slot
  if (answer.status !== 0) throw new Error(`Could not read the GPU size from the runtime:\n${answer.stdout}${answer.stderr}`);
  const gb = Number(answer.stdout.trim().split("\n")[0]) / 1024;
  if (!(gb >= MIN_VRAM_GB)) throw new Error(`GPU has ${gb.toFixed(1)} GiB, below the ${MIN_VRAM_GB} GiB this setup requires`);
}

function startServer() {
  log("Installing Strata and starting Qwen4-35B-A3B (first start downloads about 37 GB)...");
  const result = remote(
    `set -e\nexport PATH=$HOME/.local/bin:$PATH\necho "$(date +%T) install start" > /tmp/phases.log\n` +
    `[ -x $HOME/.local/bin/strata ] || { curl -fsSL https://github.com/Niko1221/Strata/releases/latest/download/install.sh -o /tmp/strata-install.sh && sh /tmp/strata-install.sh; }\n` +
    `command -v strata >/dev/null\n` +
    // the drafter downloads beside the model instead of after it
    `setsid nohup bash -c 'strata drafting fetch --family qwen4-35b-a3b --model ud-q4_k_xl --mode dflash2; echo "$(date +%T) drafter prefetch exit $?" >> /tmp/phases.log' > /tmp/drafting.log 2>&1 < /dev/null &\n` +
    `echo "$(date +%T) install done, launch" >> /tmp/phases.log\n` +
    `setsid nohup bash -c 'strata launch --restart --family qwen4-35b-a3b --model ud-q4_k_xl --context ${settings.context} --vision off --tune skip ` +
    `--drafting dflash2 --kv int8 --access local --port ${REMOTE_PORT} --api-key ${apiKey} --no-tui --yes 2>&1 | ` +
    `while IFS= read -r line; do printf "%s %s\\n" "$(date +%T)" "$line"; done' > /tmp/strata.log 2>&1 < /dev/null &`);
  if (result.status !== 0) throw new Error(`Installing or starting Strata failed:\n${result.stdout}${result.stderr}`);
}

const forwardPattern = `[-]L ${LOCAL_PORT}:localhost:${REMOTE_PORT}`;  // the bracket keeps pkill from matching its own command line
const killForwards = () => inShell(`pkill -f -- '${forwardPattern}'`, { timeout: 30000 });

function startPortForward() {
  // The tunnel is a child of the same shell that runs the Colab CLI, so its ProxyCommand finds the CLI there.
  const ssh = ["ssh", "-N", "-o", `ProxyCommand=${COLAB} ssh -s ${SESSION} --proxy-mode`,
    "-o", "StrictHostKeyChecking=no", "-o", "UserKnownHostsFile=/dev/null", "-o", "ServerAliveInterval=30", "-o", "ExitOnForwardFailure=yes",
    "-L", `${LOCAL_PORT}:localhost:${REMOTE_PORT}`, `root@${SESSION}`];
  return process.platform === "win32" ? spawn("wsl", ["-e", ...ssh], { stdio: "ignore" }) : spawn(ssh[0], ssh.slice(1), { stdio: "ignore" });
}

async function serverAnswers(seconds) {
  try {
    const res = await fetch(`http://127.0.0.1:${LOCAL_PORT}/v1/models`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(seconds * 1000) });
    return res.ok;
  } catch { return false; }
}

// Returns the (possibly restarted) tunnel once the server answers, or null on timeout.
async function waitUntilReady(forward, minutes) {
  for (let i = 0; i < minutes * 20; i++) {
    if (await serverAnswers(2)) return forward;
    if (forward.exitCode !== null) forward = startPortForward();  // the tunnel died: bring it back
    await sleepSeconds(3);
  }
  return null;
}

const readConfig = () => JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));

function writeConfig(config) {  // atomic: a crash mid-write must not corrupt the user's config
  const temporary = CONFIG_FILE + ".oc-colab.tmp";
  fs.writeFileSync(temporary, JSON.stringify(config, null, 2));
  fs.renameSync(temporary, CONFIG_FILE);
}

function resolveOpencode() {
  let binary = process.env.OC_OPENCODE;
  if (!binary) {
    const finder = process.platform === "win32" ? spawnSync("where", ["opencode"], { encoding: "utf8" }) : spawnSync("sh", ["-c", "command -v opencode"], { encoding: "utf8" });
    if (finder.status === 0) binary = opencodeFromListing(process.platform, finder.stdout);
  }
  if (!acceptsOpencode(process.platform, binary) || !fs.existsSync(binary)) throw new Error(opencodeHint(process.platform));
  return binary;
}
const reloadOpencode = () => spawnSync(opencodeBin, ["reload"], { timeout: 10000 });

function pointProviderAt() {
  const backup = CONFIG_FILE + ".bak-colab";
  if (!fs.existsSync(backup)) fs.copyFileSync(CONFIG_FILE, backup);
  const config = readConfig();
  if (!isColabModel(config.model)) fs.writeFileSync(DEFAULT_MODEL_FILE, savedDefault(config));
  writeConfig(withColabProvider(config, { baseURL: `http://127.0.0.1:${LOCAL_PORT}/v1`, apiKey, servedModel: SERVED_MODEL }));
  reloadOpencode();
}

// Puts the saved default back; returns whether the config changed, so the caller can reload opencode after the release.
function restoreDefaultModel() {
  if (!fs.existsSync(DEFAULT_MODEL_FILE)) return false;
  const config = readConfig();
  const restored = withDefaultRestored(config, fs.readFileSync(DEFAULT_MODEL_FILE, "utf8"));
  if (restored !== config) writeConfig(restored);
  fs.rmSync(DEFAULT_MODEL_FILE, { force: true });
  return restored !== config;
}

// Returns whether the runtime is gone.
function stopRuntime() {
  log("Releasing Colab GPU...");
  for (let attempt = 1; attempt <= 3; attempt++) {
    inShell(`${COLAB} stop -s ${SESSION}`, { timeout: 120000 });  // stopping needs no SSH slot, so it goes before the tunnel is cleaned up
    if (sessionGone()) { killForwards(); fs.rmSync(STATE_FILE, { force: true }); return true; }
  }
  killForwards();
  console.error("!!! The Colab GPU could NOT be released. It keeps costing units until the watchdog frees it. Run: oc-colab stop");
  return false;
}

// Ends a run: restores the opencode default, then keeps, keeps warm or releases the runtime. The release comes before
// the slow opencode reload so a closing console cannot cut it off. Returns false when a release failed.
function finish({ forceRelease = false, reload = true } = {}) {
  let configChanged = false;
  try { configChanged = restoreDefaultModel(); } catch (e) { console.error(`Could not restore the opencode default model: ${e.message}`); }
  const action = releaseAction({ keep: settings.keep, warmMinutes: settings.warmMinutes, serving, forceRelease });
  let released = true;
  if (action === "keep") {
    log("OC_COLAB_KEEP is 1: GPU stays allocated; run `oc-colab stop` to release it");
  } else if (action === "warm" && sessionRunning()) {
    killForwards();
    log(`GPU stays warm: released after ${idleMinutes} minutes without load. Release now: oc-colab stop`);
  } else {
    released = stopRuntime();
  }
  if (configChanged && reload) reloadOpencode();
  return released;
}

const SIGNAL_EXIT_CODES = signalExitCodes(process.platform);

function abortOn(signal) {
  console.error(`\n${signal}: cleaning up`);
  finish({ forceRelease: !serving, reload: signal !== "SIGHUP" });
  process.exit(SIGNAL_EXIT_CODES[signal]);
}

function readSavedKey() {
  try {
    const key = JSON.parse(fs.readFileSync(STATE_FILE, "utf8")).apiKey;
    return /^[0-9a-f]{48}$/.test(key) ? key : null;
  } catch { return null; }  // missing or malformed: relaunch the server with a new key
}

function pidAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

// One run at a time: a second run would kill the first one's tunnel and release its GPU.
function acquireLock() {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  for (let attempt = 1; ; attempt++) {
    try {
      fs.writeFileSync(LOCK_FILE, String(process.pid), { flag: "wx" });
      break;
    } catch {
      const holder = Number(fs.readFileSync(LOCK_FILE, "utf8"));
      // an empty file is a run that is taking the lock this very moment
      if (!(holder > 0) || pidAlive(holder) || attempt > 1) throw new Error(`Another oc-colab run is active or starting (lock ${LOCK_FILE}, process ${holder || "unknown"}).`);
      fs.rmSync(LOCK_FILE, { force: true });  // left behind by a crashed run; then try to take it once more
    }
  }
  process.on("exit", () => fs.rmSync(LOCK_FILE, { force: true }));
}

// `oc-colab doctor` reports what is missing; `oc-colab setup` also installs what can be installed.
function runDoctor(fix) {
  const steps = buildSteps({
    platform: process.platform,
    nodeVersion: process.versions.node,
    sh: script => inShell(script),
    affordsOneHour: balance => { try { maxHoursFor(settings.gpus[0], balance); return true; } catch { return false; } },
    opencode: resolveOpencode,
    hasStrataProvider: () => { try { requireStrataProvider(readConfig()); return true; } catch { return false; } },
  });
  return runSteps(steps, { fix, print: console.log, runFix: step => inShell(step.script, { inherit: true, timeout: 900000 }) }) ? 0 : 1;
}

async function main() {
  if (process.argv[2] === "doctor" || process.argv[2] === "setup") return runDoctor(process.argv[2] === "setup");
  if (process.argv[2] === "stop") {
    let configChanged = false;
    try { configChanged = restoreDefaultModel(); } catch (e) { console.error(`Could not restore the opencode default model: ${e.message}`); }
    const released = stopRuntime();
    if (configChanged) { try { opencodeBin = resolveOpencode(); reloadOpencode(); } catch { /* the config is restored; opencode picks it up on its next start */ } }
    return released ? 0 : 1;
  }
  opencodeBin = resolveOpencode();  // before any GPU is paid for
  requireStrataProvider(readConfig());
  acquireLock();
  for (const signal of Object.keys(SIGNAL_EXIT_CODES)) process.on(signal, () => abortOn(signal));
  let forward;
  try {
    const { fresh, gpu } = await allocate();
    log(`GPU allocated (${gpu})`);
    const watchdog = ensureWatchdog(gpu);
    watchdog.catch(() => {});  // its failure is reported where it is awaited
    const saved = !fresh ? readSavedKey() : null;
    apiKey = saved || crypto.randomBytes(24).toString("hex");
    if (saved) forward = await waitUntilReady(startPortForward(), 0.5);  // a server that is already up answers within seconds
    if (!forward) {  // not serving yet: (re)start it
      killForwards();  // the forward holds the only SSH slot the commands below need
      requireEnoughVram();
      fs.writeFileSync(STATE_FILE, JSON.stringify({ apiKey }));
      startServer();
      await watchdog;  // ran beside the install; the server must not run unattended without it
      forward = await waitUntilReady(startPortForward(), READY_TIMEOUT_MINUTES);
      if (!forward) { killForwards(); throw new Error(`Strata not ready after ${READY_TIMEOUT_MINUTES} minutes. Log:\n${remote("tail -20 /tmp/strata.log").stdout}`); }
    }
    await watchdog;  // on a reconnect it ran beside the tunnel
    pointProviderAt();
    serving = true;
    log("Colab server ready, starting opencode");
    const code = await new Promise((resolve, reject) =>
      spawn(opencodeBin, process.argv.slice(2), { stdio: "inherit" }).on("error", reject).on("exit", exitCode => resolve(exitCode ?? 1)));
    const released = finish();
    return code || (released ? 0 : 1);
  } catch (e) {
    console.error(e.message);
    forward?.kill();
    finish({ forceRelease: true });
    return 1;
  }
}

main().then(code => process.exit(code), e => { console.error(e.message); process.exit(1); });
