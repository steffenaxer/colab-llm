// `oc-colab doctor` checks what the tool needs around it; `oc-colab setup` also installs what can be installed.
// Every step is a check plus an optional fix, so the order and the decisions are testable with a fake shell.

const MIN_NODE_MAJOR = 22;
const COLAB = "$HOME/.local/bin/colab";

// ctx: platform, nodeVersion, sh(script) -> { status, stdout, stderr }, affordsOneHour(balance) -> boolean (the cost rules decide),
// opencode() -> path or throws, hasStrataProvider() -> boolean. A step with blocking: true stops the run when it still fails.
function buildSteps(ctx) {
  const ok = script => ctx.sh(script).status === 0;
  let balance = NaN;  // set by the sign-in step, read by the balance step: `colab usage` runs once
  const steps = [
    {
      title: `Node ${MIN_NODE_MAJOR} or newer`,
      check: () => ({ ok: Number(ctx.nodeVersion.split(".")[0]) >= MIN_NODE_MAJOR, detail: ctx.nodeVersion }),
      blocking: true,
      hint: `Install Node ${MIN_NODE_MAJOR} or newer from https://nodejs.org/.`,
    },
    {
      title: ctx.platform === "win32" ? "WSL with a Linux distribution" : "POSIX shell",
      check: () => ({ ok: ok("true") }),
      blocking: true,
      hint: ctx.platform === "win32" ? "Install it with: wsl --install -d Ubuntu-24.04" : "A POSIX sh is required.",
    },
    {
      title: "ssh client",
      check: () => ({ ok: ok("command -v ssh") }),
      hint: "Install an OpenSSH client (Ubuntu: sudo apt install openssh-client).",
    },
    {
      title: "uv (installs the Colab CLI)",
      check: () => ({ ok: ok("command -v uv || [ -x $HOME/.local/bin/uv ]") }),
      // UV_NO_MODIFY_PATH: do not edit shell profiles; the next step puts ~/.local/bin on the PATH itself
      fix: { description: "install uv (without editing shell profiles)", script: "curl -LsSf https://astral.sh/uv/install.sh | UV_NO_MODIFY_PATH=1 sh" },
    },
    {
      title: "Colab CLI",
      check: () => ({ ok: ok(`${COLAB} version`) }),
      blocking: true,
      // keyrings.alt: WSL and most servers have no keyring, the CLI needs a file-based one to keep its sign-in
      fix: { description: "install the Colab CLI", script: "export PATH=$HOME/.local/bin:$PATH; UV_HTTP_TIMEOUT=300 uv tool install google-colab-cli --with keyrings.alt" },
    },
    {
      title: "SSH key for the tunnel",
      check: () => ({ ok: ok("[ -f $HOME/.ssh/id_ed25519 ] || [ -f $HOME/.ssh/id_ecdsa ]") }),
      fix: { description: "create ~/.ssh/id_ed25519", script: "mkdir -p $HOME/.ssh && ssh-keygen -q -t ed25519 -N '' -f $HOME/.ssh/id_ed25519" },
    },
    {
      title: "signed in to Colab",
      check: () => {
        const answer = ctx.sh(`${COLAB} usage`);
        balance = Number(/balance:\s*([\d.]+)/i.exec(answer.stdout)?.[1]);
        if (answer.status === 0 && balance >= 0) return { ok: true, detail: `${balance} compute units` };
        // only a missing sign-in is fixed by signing in; a network or service error is not
        const notSignedIn = /oauth|authori[sz]e|sign in|visit this url/i.test(`${answer.stdout}${answer.stderr}`);
        return notSignedIn ? { ok: false } : { ok: false, detail: "Colab did not answer; check the network and run again", noFix: true };
      },
      fix: { description: "sign in (a URL is shown; open it and paste the code)", script: `${COLAB} whoami`, interactive: true },
    },
    {
      title: "balance for one hour above the reserve",
      check: () => ({ ok: ctx.affordsOneHour(balance), detail: Number.isNaN(balance) ? undefined : `${balance}` }),
      hint: "Wait for the next grant of compute units; nothing is bought automatically.",
    },
    {
      title: "opencode binary",
      check: () => { try { return { ok: true, detail: ctx.opencode() }; } catch (e) { return { ok: false, detail: e.message }; } },
      hint: "Install opencode, or set OC_OPENCODE to its full path.",
    },
    {
      title: 'opencode config with a "strata" provider to copy',
      check: () => ({ ok: ctx.hasStrataProvider() }),
      hint: "Add a strata provider with at least one model to ~/.config/opencode/opencode.json (see the README).",
    },
  ];
  return steps;
}

// Runs the steps in order. With fix=true a failed step that has a fix is repaired and checked again. A failed blocking step ends the
// run, since the steps after it depend on it. Returns true when all steps pass.
function runSteps(steps, { fix, runFix, print }) {
  let allOk = true;
  for (const step of steps) {
    let result = step.check();
    const fixable = step.fix && !result.noFix;
    if (!result.ok && fix && fixable) {
      print(`  ... ${step.fix.description}`);
      runFix(step.fix);
      result = step.check();
    }
    print(`${result.ok ? "ok  " : "FAIL"} ${step.title}${result.detail ? ` (${result.detail})` : ""}`);
    if (result.ok) continue;
    allOk = false;
    if (step.hint) print(`       ${step.hint}`);
    else if (fixable && fix) print("       The fix did not work; see the output above and docs/operations.md.");
    else if (fixable) print("       Fix it with: oc-colab setup");
    if (step.blocking) { print("       Stopping: the steps after this one need it."); break; }
  }
  return allOk;
}

module.exports = { buildSteps, runSteps, MIN_NODE_MAJOR };
