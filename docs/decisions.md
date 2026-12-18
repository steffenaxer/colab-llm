# Decisions

Each entry: what was chosen, why, and what was rejected. Facts are measured here or taken from the linked source; where a
source is a vendor claim or a single blog, it says so.

## Colab CLI and an SSH tunnel, not a notebook with a public tunnel

Chosen: Google's official Colab CLI ([repo](https://github.com/googlecolab/google-colab-cli)) allocates the runtime and
`colab ssh --proxy-mode` carries a port forward.
Why: no browser click, deterministic release with `colab stop`, nothing public on the internet. The Colab FAQ lists "connecting to
remote proxies" and "web service offerings not related to interactive compute" as restricted ([FAQ](https://research.google.com/colaboratory/faq.html)),
which a public tunnel to a model server comes closer to than a private SSH forward.
Rejected: a notebook that starts the server and a Cloudflare tunnel, with the URL handed over through a notification channel.
It worked but needed a manual start and exposed a public URL.
Open: the terms do not say explicitly that a private model server is allowed. This is a residual risk the operator accepts.

## Windows through WSL, Linux natively

Chosen: the CLI runs in WSL on Windows and in the local shell on Linux; `lib/platform.js` holds the few differences (the shell
command, path mapping, how opencode is found, which signals exist). Why: the CLI supports Linux and macOS only. A keyring package is
needed because WSL and most servers have none. macOS should work the same way but is untested.

## Strata with Qwen4-35B-A3B

Chosen: [Strata](https://github.com/Niko1221/Strata) (MIT, frequent releases) serving the Unsloth UD-Q4_K_XL build, the same
build the local Strata provider serves.
Why: Strata and llama.cpp are the engines found that run this model on a 24 GB card with a stock install; vLLM's Qwen4 recipes
target 80 GB cards or a special image. On the same runtime Strata was faster on the first turn and, in the second conversation,
in decode. Qwen4-35B-A3B has the best evidence for agentic coding among the models that fit: a DeepSWE score of 61.8 (Qwen's own
chart, as quoted by [Akita](https://akitaonrails.com/en/2026/12/04/llm-open-source-benchmark-qwen-4-35b-the-new-champion/)) and,
from the same single blog, 99.9 of 100 on its own 18-task suite and 100/100/100 on a 4-turn OpenCode task, run on an RTX 5090,
not on an L4.
Rejected: llama.cpp as default. It started in 50 s instead of 131 s but needed 18.1 s instead of 13.5 s for a 10 000-token prefill
([comparison](engine-comparison.md)). It stays the option when start-up time matters more than turn time.
Rejected: Qwen3.8-27B (DeepSWE 42.2), Flash-Next 125B (needs 48 to 64 GB RAM; DeepSWE 58.7; both numbers are Qwen's chart as
quoted by the same blog) and models that need hundreds of GB (DeepSeek V4.1-Flash, Kimi K3).
Known risk: the installer is fetched from the latest release of the Strata repository, unpinned and without a checksum, on a
throwaway runtime that holds the API key. A pinned install was not tried.

## L4 only

Chosen: request only the L4. Why: A100, G4 and H100 returned HTTP 503 on every try over several days; Google confirms a capacity
shortage ([colabtools #6014](https://github.com/googlecolab/colabtools/issues/6014)). The account is entitled to them (the
account info lists H100, G4, A100, L4, T4), so this is pool capacity. Every failed request to an unavailable GPU also cost about
195 s with the CLI's own retries (`measurements/transcribed-facts.txt`). The 24 GB floor excludes the T4.

## Warm start is opt-in

Chosen: `OC_COLAB_WARM_MINUTES=N` keeps the GPU and the server for a reconnect (18 s; 25 s and 136 s with an earlier order of steps); the default releases on exit.
Why: a cold start is 11 minutes and its phases are set mostly by the download, the engine's own checks and the model load.
The only way below minutes is not to start cold. A warm runtime costs 2.73 units per hour, so it is the operator's choice.
Rejected: Google Drive as a weight cache (mounting needs a browser consent, throughput unmeasured, saves only the download),
Cloud Run, serverless GPU platforms and snapshot restore (all cost money; the operator excluded extra cost).

## The watchdog watches the GPU, not the engine

Chosen: a thread in the Colab kernel that treats 5 % GPU utilisation as busy.
Why: it is independent of the engine, it works
if the PC is gone, and an idle engine measured 0 % and 30 W. `runtime.unassign()` from the kernel releases the runtime; a runtime
released itself this way in a test (both in `measurements/transcribed-facts.txt`).

## Not considered: Blackwell-only engines

Engines that support only Blackwell GPUs (sm_120) cannot run on the L4, an Ada card (sm_89), which is why Strata, which supports Ada, was used.
