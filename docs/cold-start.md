# Cold start

Four cold starts on fresh Colab L4 runtimes (22.5 GiB, 12 vCPU, 52 GiB RAM, Ubuntu 24.04), Strata 0.2.34 with engine 0.1.84,
Qwen4-35B-A3B UD-Q4_K_XL, DFlash2 drafter, int8 KV, 64k context (hardware and versions: `measurements/transcribed-facts.txt`). Run 1 is before the optimisations, run 2 after; runs 3 and 4 repeated run 2 with refactored versions of the script, run 4 with the final one, and have no runtime log. One sample each:
allocation time in particular varies with Google's capacity. Raw logs: [measurements](measurements/).

The runtime phases are cut at the first log line of each phase in the runtime's own timestamps (`/tmp/strata.log`,
`/tmp/phases.log`); the PC phases come from the log of `oc-colab` (seconds since the command).

## Result

| | Run 1 | Run 2 |
|---|---|---|
| Server answers | 680 s | 585 s |
| First answer of opencode | 751 s (12 min 31 s) | 656 s (10 min 56 s) |
| Time on the runtime, install to serving | 555 s | 529 s |

## Timeline

| # | Phase | Run 1 | Run 2 | Share of run 2 (656 s) |
|---|---|---|---|---|
| 0 | Script start: config, balance, first request for a GPU | 13 s | 12 s | 2 % |
| 1 | GPU allocation; in run 1 the watchdog start is included (104 s together) | 104 s | 33 s | 5 % |
| 2 | Install the Strata CLI, begin the launch | 11 s | 9 s | 1 % |
| 3 | Qwen4 engine package: download 562 MB, unpack, verify, test start | 22 s | 22 s | 3 % |
| 4 | Setup before the download | 4 s | 3 s | 0 % |
| 5 | **Model download**, 37.1 GB, about 170 MB/s including interleaved file checks | 223 s | 220 s | 34 % |
| 6 | **File checks and engine preparation** | 161 s | 159 s | 24 % |
| 7 | DFlash2 drafter: download, pack, selector | 21 s | 0 s | 0 % |
| 8 | **Engine start and model load** | 113 s | 116 s | 18 % |
| 9 | VRAM check before the install and detecting the finished server | 8 s | 11 s | 2 % |
| 10 | First request of `opencode run` | 71 s | 71 s | 11 % |
| | **Total, command to first answer** | **751 s** | **656 s** | 100 % |

Phase 6 in detail: completeness check 3 s, verification 91 s (run 2: 98 s), one-time model data 18 s, settings and finalising
49 s (run 2: 40 s). Phases 5, 6, 8 and 1 carry about 80 % of run 2.

In run 2 the watchdog start ran beside the install and took about 120 s (118 to 124 s; the first call on a fresh runtime also starts
the kernel); in run 3 it took 19 s. It is not in the table because it is not on the critical path any more; in run 1 it was in series
with the allocation.

## What the optimisations did

| Change | Effect |
|---|---|
| Fetch the drafter in the background at install time (`strata drafting fetch`; it finished before the model download began) | phase 7 disappeared: **-21 s** |
| Start the watchdog beside the server install | the watchdog start (about 120 s in run 2) no longer waits in line. Run 1 spent 104 s on allocation and watchdog together, run 2 spent 33 s on allocation alone; how much of that is the watchdog and how much a quicker allocation cannot be separated from two samples |
| Ask only for an L4 and poll every 15 s with the CLI's own retries off | earlier runs lost about 195 s per failed request for an A100 or G4 that Colab did not have (`measurements/transcribed-facts.txt`) |
| One throwaway request before opencode (tried, removed) | no effect: it took 1 s and the first opencode request still took 71 s |

## The 71 s of the first request

The first request of `opencode run` took 71, 71, 70 and 69 s in four cold starts. Against the same warm server two later runs of the
same one-word task took 6 and 4 s (`measurements/warm-start.txt`), so the 71 s are a one-time cost per server start: the server prefills
opencode's long prompt once and then reuses it. (An earlier script version measured 71 s on a warm server as well, once; why that
run did not hit the cache is not known.) The local server answered the same one-word task in 11 s (`measurements/oc-run-timings.txt`), but
its cache state at that time is unknown, so the 11 s and the 71 s are not a like-for-like comparison. How many tokens opencode
sends was not measured; at the 740 tokens per second measured for prefill ([engine comparison](engine-comparison.md)) 71 s would
mean about 50 000 tokens, which is not established.

## What stays, and open leads

| Phase | Why | Lever |
|---|---|---|
| 5 Download (34 %) | about 170 MB/s from Hugging Face, with Strata's file checks interleaved | a smaller pack (Compact, 27.2 GB model file) trades quality for about a minute |
| 6 Checks (24 %) | Strata verifies and prepares the files itself; no documented switch | ask upstream whether verified files can be reused |
| 8 Load (18 %) | the log shows the 19.92 GiB expert arena loaded into pinned host RAM at 0.35 GiB/s, a 10.7 GiB table placed in RAM, the rest into VRAM, and a 9 s GEMM warm-up | untested leads from the same log: `vm.nr_hugepages=0` forces the slower path for the arena; `STRATA_PREFILL_WARM=0` skips the warm-up (it may cost the first request) |
| 1 Allocation (5 %) | Google capacity; A100, G4 and H100 return 503 | only L4 is requested |

The floor for a cold start with this model on an L4 is not established. Run 2 reached a serving server after 585 s, run 3 after 555 s (allocation 4 s) and run 4, with the final script, after
566 s (`measurements/cold-start-run3-pc-log.txt`, `-run4-`); the open leads are worth seconds to a minute.

## Warm start

With `OC_COLAB_WARM_MINUTES=N` the runtime and server stay up after opencode exits. The next `oc-colab` reuses the session,
re-arms the watchdog and reconnects the tunnel. Two reconnects with the previous order of steps (the watchdog re-armed before the tunnel) took
136 s and 25 s to a ready server. The re-arm call took 127 s in the first and 17 s in the second; standalone on a warm kernel it took
3 to 4 s in three calls (cause of the 127 s not known). An earlier script version, which did not wait for the watchdog, was ready
after 6 s (`measurements/warm-start.txt`). The script now re-arms the watchdog beside the tunnel but still waits for it before
opencode starts; that order took 18 s on Linux (`measurements/linux-run.txt`, one sample, 15 s of it the re-arm). Warm start is the only way below minutes; every phase above is paid once per runtime.

## Reproduce

```
set OC_COLAB_KEEP=1                      # cmd; in PowerShell: $env:OC_COLAB_KEEP=1
oc-colab run --standalone "Reply with OK"
~/.local/bin/colab ssh -s oc -- 'cat /tmp/phases.log /tmp/strata.log'   # on Windows: wsl -e sh -c "..."
oc-colab stop
```

A cold start costs about 0.5 compute units on an L4 (656 s at 2.73 units per hour).
