# Strata against llama.cpp on a Colab L4

Same weights, same runtime: the Unsloth UD-Q4_K_XL GGUF of Qwen4-35B-A3B (the files Strata itself downloaded; llama.cpp read
them directly) on one Colab L4 (22.5 GiB, 52 GiB RAM), 64k context, one run each. Raw output: [measurements](measurements/).

Workload: `bench/agent_turns.py BASE_URL MODEL 10000 5`, an agent-shaped loop. A fixed prefix (about 11 tokens per line of
generated code, so an estimate), then five follow-up turns that each resend the whole conversation. A second run of the script
(`... 10000 3`) with the same prefix is the "second conversation". `reasoning_effort` low; a bare `off` returns HTTP 500 on llama.cpp.

| | Strata 0.2.34 (DFlash2 drafter, int8 KV) | llama.cpp b13467 (CUDA 12.8 build, `--moe-cache-fit`, q8 KV, no drafter) |
|---|---|---|
| Server start, files and engine already on the runtime | 131 s | 50 s |
| First turn, 10 000-token prefix, time to first token | 13.5 s | 18.1 s |
| Turns 2 to 5, time to first token | 0.2 to 0.5 s | 0.4 to 0.6 s |
| Second conversation, same prefix, time to first token | 0.4 to 0.5 s | 0.2 to 0.4 s |
| Decode in the first conversation, stream chunks per second (about tokens per second) | 27 to 58 | 33 to 43 |
| Decode in the second conversation | 74 to 91 | 38 to 46 |
| VRAM used | 21.5 GiB | 21.1 GiB |

Both engines reuse the prefix of a growing conversation and across conversations; no turn after the first needed more than
0.6 s to the first token.

## Reading

- **Prefill:** about 740 tokens per second for Strata (13.5 s for 10 000) against about 550 for llama.cpp (18.1 s).
- **Decode:** equal within the noise in the first conversation, about twice as fast for Strata in the second. The runs do not
  isolate the drafter; no Strata run without it exists. The answers are short, so these are rough.
- **Start:** llama.cpp loaded the same files in 50 s; Strata's restart took 131 s (its cold start spends 275 s on verification,
  preparation and loading in run 2, see [cold start](cold-start.md)). llama.cpp still needs a release archive and the CUDA runtime
  archive, but no engine package, no file verification and no drafter. Subtracting Strata's phases 3, 4, 6 and 8 from run 2 and
  adding llama.cpp's 50 s start gives about 406 s, nearly 7 minutes to the first answer instead of 11; this is an estimate, not a measured run.
- **Weights:** the same file. Output quality was not compared; the KV cache types differ (int8 against q8) and Strata uses its
  own kernels.

## Limits

- One sample per cell. A first Strata run on a cold server with `reasoning_effort` off took 25.1 s for the first turn
  (`measurements/bench-strata-effort-off.txt`); it differs in two ways from the table and is excluded from it. The llama.cpp
  numbers come from a first run on a warm file cache.
- Chunks per second are not exact tokens per second.
- Akita reports that Strata lacks the prefix-cache rollback that tool calls with preserved reasoning need
  ([blog](https://akitaonrails.com/en/2026/12/04/llm-open-source-benchmark-qwen-4-35b-the-new-champion/), a single author). This
  test resends an append-only conversation and does not cover that case.
- llama.cpp ran without a drafter. It supports `--spec-type draft-mtp` and `draft-dflash2`; the matching drafter files were not tried.
- The CUDA 13.5 build of llama.cpp does not start on Colab's driver (580, CUDA 13.0 level); use the CUDA 12.8 build with
  `/usr/lib64-nvidia` and the extracted cudart folder on `LD_LIBRARY_PATH`. Without them llama.cpp starts on the CPU and
  prints no error; no GPU memory is used (`measurements/llamacpp-start.txt`; driver version in `measurements/transcribed-facts.txt`).
