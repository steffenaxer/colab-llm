# colab-llm

Use a large coding model on a Google Colab GPU from [opencode](https://opencode.ai) on your own Windows machine, with hard
limits on how many compute units it can spend.

`oc-colab` allocates an NVIDIA L4 with the official [Colab CLI](https://github.com/googlecolab/google-colab-cli), installs the
[Strata](https://github.com/Niko1221/Strata) inference engine on the runtime, serves Qwen4-35B-A3B, forwards the port over SSH
and starts opencode against it. When opencode exits the GPU is released, or kept warm for a reconnect.

Measured on one account: a cold start takes about 11 minutes, a warm reconnect took 25 s and 136 s in two measurements with an earlier order of steps. The first request on a fresh server
took 71 s, because opencode's long prompt is prefilled once; the same task on the warm server took 4 to 6 s. On the L4 the
prefill runs at about 740 tokens per second, so this is a second resource for long runs, not a replacement for a local GPU.
See [cold start](docs/cold-start.md) and [engine comparison](docs/engine-comparison.md).

## Requirements

- Windows with WSL (Ubuntu 24.04), Node 22 or newer, and the opencode binary (`opencode.exe` on the PATH, or `OC_OPENCODE` set to its full path). Python 3 is needed for the tests only.
- The Colab CLI inside WSL, signed in once. WSL has no keyring, hence `keyrings.alt` (install [uv](https://docs.astral.sh/uv/) first):
  ```
  uv tool install google-colab-cli --with keyrings.alt
  ~/.local/bin/colab whoami
  ```
- An SSH key in WSL (`ssh-keygen -t ed25519`) and the Colab terms accepted once in a browser. Details: [operations](docs/operations.md).
- A Colab plan with compute units that includes L4 runtimes.
- A `strata` provider in `~/.config/opencode/opencode.json`. It is only the template for the `colab` provider, which is created as a copy of it behind the tunnel; no local Strata server has to run:
  ```json
  { "model": "strata/qwen4",
    "providers": { "strata": { "settings": { "baseURL": "http://127.0.0.1:8081/v1", "apiKey": "..." },
                               "models": { "qwen4": { "modelID": "qwen4-35b-a3b-ud-q4_k_xl" } } } } }
  ```

## Use

```
npm link                         # once; puts `oc-colab` on the PATH
oc-colab                         # interactive opencode on the Colab model
oc-colab run "message"           # any opencode arguments are passed through
oc-colab stop                    # release the GPU and restore the opencode default now
```

| Variable | Meaning | Default |
|---|---|---|
| `OC_COLAB_GPU` | comma list from `L4,G4,A100,H100`, tried in order | `L4` |
| `OC_COLAB_WARM_MINUTES` | keep GPU and server after opencode exits; it is also the watchdog's idle limit for the whole run, so a small value can release the GPU in the middle of a session | off (idle limit 20) |
| `OC_COLAB_CONTEXT` | context size, like `64k` | `64k` |
| `OC_COLAB_KEEP` | set to `1` to never release on exit, also not on Ctrl-C or an error (for measuring; the watchdog still applies) | off |
| `OC_OPENCODE` | full path of the opencode binary | found on the PATH |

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

## Development

```
npm test        # unit tests: cost rules, settings, release policy, config edits, path mapping, watchdog rendering and decision
npm run check   # syntax check of the entry point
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
