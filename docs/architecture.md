# Architecture

## Components

| Component | Where | Job |
|---|---|---|
| `oc-colab.js` | the PC (Windows or Linux) | orchestrates a run: allocation, watchdog, server, tunnel, opencode, release |
| `lib/` | the PC | pure logic with unit tests: cost rules, settings, release policy, session status, platform differences, doctor steps, opencode config edits, watchdog rendering |
| `colab` CLI | WSL on Windows, the local shell on Linux | Google's official client: allocates runtimes (`new`), runs code in the kernel (`exec`), SSH over WebSocket (`ssh`), releases (`stop`) |
| `ssh -L` through `colab ssh --proxy-mode` | WSL on Windows, the local shell on Linux | forwards runtime port 9090 to `localhost:18000` of the PC; no public tunnel |
| Strata | Colab runtime | serves Qwen4-35B-A3B (UD-Q4_K_XL, DFlash2 drafter, int8 KV) behind an OpenAI-compatible API on port 9090 |
| `vm_watchdog.py` | Colab kernel | releases the GPU when it is idle or the cap is reached |
| opencode | the PC | the user's agent; its `colab` provider points at `localhost:18000` |

## Flow of a cold start

```mermaid
sequenceDiagram
    participant U as oc-colab (Windows)
    participant C as colab CLI (WSL)
    participant R as Colab runtime
    U->>U: check settings, find opencode, check config, take the lock
    U->>C: colab new --gpu L4 (60 attempts, 15 s apart, balance checked each time)
    C->>R: allocate
    par watchdog
        U->>R: colab exec -f watchdog (the first call also starts the kernel)
    and server
        U->>R: ssh: check VRAM, install Strata, prefetch drafter, launch server
        R->>R: download 37 GB, verify, load
    end
    U->>U: wait for the watchdog (the server must not run unattended without it)
    U->>R: ssh -L 18000 to 9090, poll /v1/models
    U->>U: add colab provider, switch default model, reload opencode
    U->>U: run opencode
    U->>U: restore default model in the config file
    U->>C: colab stop (or keep warm)
    U->>U: reload opencode
```

A warm start skips the VRAM check, the install and the launch. The session exists, the watchdog is re-armed beside the tunnel (new
limits, new startup allowance) and the server answers; a reconnect took 18 s (25 s and 136 s with an earlier order of steps). If it does not answer within 30 to 50 s, or the state
file is missing or malformed, the server is relaunched as in a cold start.

## State

| What | Where | Why |
|---|---|---|
| API key of the running server | `~/.oc-colab/state.json` | a later start reconnects to the same server |
| opencode default model to restore | `~/.oc-colab/default-model.json` | survives a crash; `oc-colab stop` restores it |
| lock against a second run | `~/.oc-colab/lock` | a second run would kill the first one's tunnel and release its GPU |
| backup of the opencode config | `~/.config/opencode/opencode.json.bak-colab` | taken once, before the first edit; it is the config as of that first run |
| watchdog with this run's limits | `~/.oc-colab/watchdog.py` | passed to `colab exec -f` |
| phase timestamps, watchdog errors | `/tmp/phases.log`, `/tmp/strata.log`, `/tmp/drafting.log`, `/tmp/watchdog.log` on the runtime | measuring cold starts, diagnosing |

The repository holds no runtime state.

## Cost and safety rules

| Rule | Enforced in |
|---|---|
| nothing is bought; the balance stays above 100 units. The check prices an hour at an upper-bound rate (L4 5, G4 11, A100 15, H100 18 units), so an L4 session needs at least 105 units. The L4 is measured at 2.73 units per hour; the other rates are unverified | `lib/cost.js`, checked before every allocation attempt and when the watchdog is sized |
| a runtime is capped at the hours the balance above the reserve can pay at that rate, at most 8, counted from the first watchdog call on that runtime; a reconnect does not extend it | `lib/cost.js` and the watchdog's `MAX_HOURS` |
| only GPUs with 24 GB or more | GPU list check, then `nvidia-smi` on the runtime (at least 22 GiB; an L4 reports 22.5) |
| the GPU is released after the idle limit or the cap, whatever happens to the PC | watchdog in the kernel: 20 idle minutes, or the warm limit, or `MAX_HOURS` |
| release on exit, error and signal | `finish()` and `lib/release-policy.js`; `oc-colab stop` by hand |
| the opencode default is restored, and the colab provider removed again | `finish()`, the signal handler, `oc-colab stop`, and the saved default file |

The watchdog watches GPU utilisation (5 % or more counts as busy), not the engine, so it works for any server. It allows 45 minutes
without load while the model downloads; the allowance ends as soon as the server listens. A GPU that stays busy at 5 % or more
runs until the cap.

A reconnect re-sizes the cap from the current balance but counts it from the runtime's first watchdog call, so an old warm runtime can be
released right after a reconnect when the balance has dropped since.

Residual risks: a kernel restart on the runtime kills the watchdog thread, and nothing re-arms it until the next run (Colab's own
idle timeout is then the only cover). A console that is closed can end the process before the release runs; the release is
therefore done before the slow opencode reload, and the watchdog is the backstop. Strata is installed from the latest release of its
repository without a checksum, on a throwaway runtime that holds the API key.

## Failure handling

| Failure | Behaviour |
|---|---|
| no capacity or any other failure of `colab new` | up to 60 attempts, 15 s apart (at least 15 minutes), balance checked each time; if the call failed but a runtime exists, it is used |
| watchdog cannot start | 4 attempts of up to 180 s; then the run aborts and releases the GPU |
| server not ready after 40 minutes | prints the runtime's log, releases the GPU |
| tunnel dies while waiting | restarted |
| opencode not found, config without a usable `strata` provider | stops before any GPU is paid for |
| Ctrl-C, closed console | release and restore, unless a warm session is already serving |
| `colab stop` fails three times | the runtime counts as released only when the CLI says the session does not exist; otherwise a loud error names `oc-colab stop`, which then exits non-zero |
| PC off or crashed | the watchdog releases after the idle limit |
