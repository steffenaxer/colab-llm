# Operations

## Setup

`oc-colab setup` does steps 2 and 3 for you (uv, the Colab CLI, the SSH key) and starts the sign-in; `oc-colab doctor` reports what is
missing. The steps by hand. Step 1 is for Windows only; on Linux the commands of steps 2 and 3 run in your own shell, on Windows
inside WSL.

1. (Windows) WSL with Ubuntu 24.04. Check `wsl -l -v`. WSL may provision a new instance with another default user; install everything
   as that user.
2. The Colab CLI, with a file-based keyring because WSL and most servers have none:
   ```
   curl -LsSf https://astral.sh/uv/install.sh | sh
   uv tool install google-colab-cli --with keyrings.alt     # set UV_HTTP_TIMEOUT=300 on a slow link
   ~/.local/bin/colab whoami                                # prints a URL; sign in, paste the code
   ~/.local/bin/colab usage                                 # balance, rate, active assignments
   ```
   The CLI supports Linux and macOS only, which is why it runs in WSL on Windows.
3. An SSH key: `ssh-keygen -t ed25519` (the CLI needs `~/.ssh/id_ed25519`).
4. Node 22+ and `npm install -g github:steffenaxer/colab-llm`, or `npm install` and `npm link` in a clone. On Windows, Node runs on Windows,
   not in WSL. Python 3 is needed for the tests only.
5. Open <https://colab.research.google.com/> once in a browser to accept the terms, if the first allocation asks for it.
6. opencode on the PATH, or `OC_OPENCODE` set to its full path. On Windows this must be the `.exe`; a `.cmd` shim is not accepted: it
   would need a shell that splits and executes the prompt text.

## Smoke test

`oc-colab run --standalone "Reply with OK"` should print `GPU allocated`, `Watchdog active`, `Colab server ready` and the answer,
then `Releasing Colab GPU`. Afterwards this must show `Active assignments: 0`:

```
~/.local/bin/colab usage        # on Windows: wsl -e sh -c "~/.local/bin/colab usage"
```

The test costs about 0.5 units. To time the phases, set `OC_COLAB_KEEP=1`, read the logs on the runtime, then `oc-colab stop`
(commands in [cold-start.md](cold-start.md#reproduce)).

## After a crash or an unclear state

1. `oc-colab stop`. It restores the opencode default model and releases the runtime; it exits non-zero if the runtime is still there.
2. Check `~/.local/bin/colab usage` (on Windows: `wsl -e sh -c "~/.local/bin/colab usage"`): `Active assignments` must be 0 and the rate 0.00/hr.
3. If the opencode default is still `colab/...`, set `model` back by hand. `~/.config/opencode/opencode.json.bak-colab` holds the
   config as it was before the very first run, so it can be older than your last change.
4. "Another oc-colab run is active": the lock names a process id. A lock left by a crashed run is taken over automatically; delete `~/.oc-colab/lock` by hand only if that process id now belongs to another program.

## Troubleshooting

| Symptom | Cause | What to do |
|---|---|---|
| `Backend returned HTTP 503 while allocating` | no capacity at Google. A100, G4 and H100 are mostly unavailable (colabtools issue 6014), L4 comes and goes | the tool asks again for at least 15 minutes; try later |
| `No GPU available` | the 60 attempts are used up | try later; `colab usage` must still show 0 assignments |
| `Balance ... cannot pay one hour` | balance below the 100-unit reserve plus one hour at the upper-bound rate | wait for the next grant; nothing is bought |
| `opencode.exe not found` | opencode is not on the PATH, or only an npm `.cmd` shim is | set `OC_OPENCODE` to the full path of the `.exe` |
| `Could not read the OAuth token from the OS keyring` | WSL has no keyring | reinstall the CLI with `--with keyrings.alt`, sign in again |
| `colab: not found` in a new WSL shell | WSL provisioned a new instance or user | install the CLI for that user (setup step 2). While it is missing, `oc-colab stop` cannot release a runtime and says so |
| `Port 8080 is already in use` on the runtime | Colab's own proxy owns 8080 | the tool uses 9090 |
| `colab exec` hangs on a fresh runtime | reading code from stdin never returns on a cold kernel | the tool passes a file (`-f`) and retries |
| a second `colab ssh` fails while the tunnel is up | one SSH connection per runtime works reliably | the tool stops the tunnel before running commands |
| llama.cpp starts on the CPU without an error | the CUDA libraries are not on `LD_LIBRARY_PATH`; the CUDA 13.5 build also needs a newer driver than Colab's 580 (driver version: `measurements/transcribed-facts.txt`) | use the CUDA 12.8 build with `/usr/lib64-nvidia` and the cudart folder on `LD_LIBRARY_PATH` |
| HTTP 500 with `reasoning_effort: off` on llama.cpp | the chat template rejects a bare `off` | use `low` |
| the first answer after a server start takes about a minute | the server prefills opencode's long prompt once (69 to 71 s in four cold starts); the same task on the warm server took 4 to 6 s ([cold-start.md](cold-start.md)) | keep the session warm |

## Costs

On an L4 the runtime burns 2.73 compute units per hour (`colab usage` while an L4 was allocated); a T4 burns 1.32 (measured the
same way; `measurements/transcribed-facts.txt`). The rates of A100, G4 and H100 are unverified third-party figures. A cold start costs about 0.5 units. A
warm day of 8 hours costs about 22 units plus up to the idle limit (N minutes cost N/60 times 2.73 units).
