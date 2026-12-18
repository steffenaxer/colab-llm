# Raw measurements

Output behind `../cold-start.md` and `../engine-comparison.md`. API key fragments were masked, terminal escape codes and carriage returns removed, `bench-strata.txt` and `bench-llamacpp.txt` carry lines the runner added around the script's output (start time, separators, VRAM, RAM), and the runtime logs concatenate `/tmp/phases.log`, `/tmp/strata.log` and, after a `====` line, the engine log (run 1) or `/tmp/drafting.log` (run 2). Files marked as transcribed were typed from terminal output where no log file existed.

| File | What it is |
|---|---|
| `cold-start-run1-pc-log.txt`, `cold-start-run1-runtime-log.txt` | cold start before the optimisations: log of `oc-colab` on the PC (seconds since start) and Strata's timestamped log on the runtime (runtime clock) |
| `cold-start-run2-pc-log.txt`, `cold-start-run2-runtime-log.txt` | cold start after the optimisations |
| `cold-start-run3-pc-log.txt`, `cold-start-run4-pc-log.txt` | a third and a fourth cold start with refactored versions of the script, the fourth with the final one (no runtime log was kept) |
| `warm-start.txt` | warm reconnects with the script of run 3, and the earlier script's 6 s |
| `final-regression-windows.txt` | one more cold start on Windows with the final script, after the Linux and doctor changes: server ready at 542 s, answer, release |
| `linux-run.txt` | the tool run natively on Linux (WSL's Ubuntu 24.04, Node 22, a stub opencode): a cold start, a warm reconnect of 18 s with the final order of steps, and `oc-colab stop` |
| `oc-run-timings.txt`, `llamacpp-start.txt`, `transcribed-facts.txt` | timings, burn rates, runtime facts and the account's GPU list, transcribed |
| `bench-strata.txt`, `bench-llamacpp.txt` | `bench/agent_turns.py` against Strata and llama.cpp, same runtime, `EFFORT=low` |
| `bench-strata-effort-off.txt` | the first Strata run with `reasoning_effort` off, on a cold server; not comparable with the other two |

`cold-start-run2-pc-log.txt` contains a "Warm-up request" line from a script version that sent one throwaway request; that step was removed.

The runtime logs have one line per Strata progress message; the tables in `../cold-start.md` were derived by taking the first line
of each phase.
