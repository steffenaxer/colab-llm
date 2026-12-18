<p align="center"><img src="docs/assets/logo.svg" alt="colab-llm logo: a terminal prompt inside a cloud" width="128"></p>

<h1 align="center">colab-llm</h1>

<p align="center">
  <a href="https://github.com/steffenaxer/colab-llm/actions/workflows/ci.yml"><img src="https://github.com/steffenaxer/colab-llm/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/node-%E2%89%A522-339933.svg" alt="Node 22 or newer">
  <img src="https://img.shields.io/badge/platform-Linux%20%7C%20Windows%20(WSL)-lightgrey.svg" alt="Linux and Windows with WSL">
</p>

Use a large coding model on a Google Colab GPU from [opencode](https://opencode.ai) on your own machine (Linux, or Windows with WSL), with hard
limits on how many compute units it can spend.

`oc-colab` allocates an NVIDIA L4 with the official [Colab CLI](https://github.com/googlecolab/google-colab-cli), installs the
[Strata](https://github.com/Niko1221/Strata) inference engine on the runtime, serves Qwen4-35B-A3B, forwards the port over SSH
and starts opencode against it. When opencode exits the GPU is released, or kept warm for a reconnect.

Measured on one account, on Windows with WSL and on Linux: a cold start takes about 11 minutes, a warm reconnect took 18 s (25 s and
136 s with an earlier order of steps). The first request on a fresh server took 71 s, because opencode's long prompt is prefilled once; the same task on the warm server took 4 to 6 s. On the L4 the
prefill runs at about 740 tokens per second, so this is a second resource for long runs, not a replacement for a local GPU.
See [cold start](docs/cold-start.md) and [engine comparison](docs/engine-comparison.md).

## Quick start

```
npm install -g github:steffenaxer/colab-llm     # or: git clone, npm install, npm link
oc-colab setup                                  # installs uv, the Colab CLI and an SSH key, signs you in to Colab
oc-colab doctor                                 # checks everything and changes nothing
oc-colab                                        # opencode on the Colab model
```

`setup` installs what can be installed and tells you what only you can provide; `doctor` shows the state at any time.

## Requirements

| | Linux | Windows |
|---|---|---|
| Where the Colab CLI runs | the local shell | inside WSL (Ubuntu 24.04), because the CLI supports Linux and macOS only |
| opencode | any `opencode` on the PATH | `opencode.exe`, on the PATH or via `OC_OPENCODE` (a `.cmd` shim is not accepted) |
| Node | 22 or newer, on Linux | 22 or newer, on Windows (not in WSL) |
| Status | checked end to end on Ubuntu 24.04 | checked end to end; macOS is untested (the install is not blocked) |

- Installed by `oc-colab setup`: [uv](https://docs.astral.sh/uv/), the Colab CLI with a file-based keyring (`keyrings.alt`; WSL and
  servers have no keyring), an SSH key. You still sign in to Google once, and accept the Colab terms once in a browser. Details by
  hand: [operations](docs/operations.md).
- A Colab plan with compute units that includes L4 runtimes.
- A `strata` provider in `~/.config/opencode/opencode.json` (on Windows in the Windows profile, not in WSL). It is only the template
  for the `colab` provider, which is created as a copy of it behind the tunnel; no local Strata server has to run:
  ```json
  { "model": "strata/qwen4",
    "providers": { "strata": { "settings": { "baseURL": "http://127.0.0.1:8081/v1", "apiKey": "..." },
                               "models": { "qwen4": { "modelID": "qwen4-35b-a3b-ud-q4_k_xl" } } } } }
  ```

## Use

```
oc-colab                         # interactive opencode on the Colab model
oc-colab run "message"           # any opencode arguments are passed through
oc-colab stop                    # release the GPU and restore the opencode default now
oc-colab doctor                  # check the setup
oc-colab setup                   # install what is missing
```

| Variable | Meaning | Default |
|---|---|---|
| `OC_COLAB_GPU` | comma list from `L4,G4,A100,H100`, tried in order | `L4` |
| `OC_COLAB_WARM_MINUTES` | keep GPU and server after opencode exits; it is also the watchdog's idle limit for the whole run, so a small value can release the GPU in the middle of a session | off (idle limit 20) |
| `OC_COLAB_CONTEXT` | context size, like `64k` | `64k` |
| `OC_COLAB_KEEP` | set to `1` to never release on exit, also not on Ctrl-C or an error (for measuring; the watchdog still applies) | off |
| `OC_OPENCODE` | full path of the opencode binary | found on the PATH |

## Terms of use

Use it with your own Google account, for yourself. Each user starts their own runtime and reaches it through their own SSH tunnel;
the server on the runtime is not meant to be shared. Do not open the endpoint to other people, share an account, or run several
accounts to get around limits: the [Colab terms](https://research.google.com/colaboratory/tos_v6.html) and
[FAQ](https://research.google.com/colaboratory/faq.html) forbid providing access to Colab to third parties and list restricted
activities. This project is an independent tool, not affiliated with or endorsed by Google. See also
[docs/decisions.md](docs/decisions.md#colab-cli-and-an-ssh-tunnel-not-a-notebook-with-a-public-tunnel).

## Cost safety

Only the compute units of the plan are used; the tool never buys any. The rules and where each is enforced are in
[docs/architecture.md](docs/architecture.md#cost-and-safety-rules). In short: a 100-unit reserve that is never touched, a cap of
8 hours per runtime, GPUs with 24 GB or more only, a watchdog inside the runtime that releases the GPU when it is idle even if the PC is off,
and a release on exit, error and Ctrl-C.

## Documentation

| Page | Contents |
|---|---|
| [docs/architecture.md](docs/architecture.md) | components, flow of a run, state files, cost rules, failure handling |
| [docs/operations.md](docs/operations.md) | setup, smoke test, crash recovery, troubleshooting |
| [docs/decisions.md](docs/decisions.md) | why these tools, and what was rejected |
| [docs/cold-start.md](docs/cold-start.md) | time per start-up phase and what was optimised |
| [docs/engine-comparison.md](docs/engine-comparison.md) | Strata against llama.cpp on the same runtime |
| [docs/measurements/](docs/measurements/) | raw logs behind the numbers |
| [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), [CHANGELOG.md](CHANGELOG.md) | working on the project, reporting problems, what changed |

## Development

```
npm run lint       # ESLint (ruff runs in CI)
npm test           # Node and Python unit tests: cost rules, settings, release policy, doctor, config edits, platform, watchdog
```

The parts that talk to Colab (allocation, SSH, the watchdog on the runtime) are exercised only by real runs; the smoke test is in
[docs/operations.md](docs/operations.md).

```
oc-colab.js          entry point and orchestration
lib/                 pure helpers
vm_watchdog.py       runs inside the Colab kernel
bench/               agent-shaped load used for the engine comparison
test/                unit tests
docs/                design, operations, measurements
```

## License

[MIT](LICENSE).
