# Runs inside the Colab kernel (started via `colab exec -f`): releases the GPU when it sits idle or the cap is hit,
# even if the PC side never comes back to run `colab stop`. Engine-agnostic: it watches GPU utilisation.
# IDLE_MINUTES, MAX_HOURS and SERVER_PORT are substituted per run by oc-colab.js.
import socket
import subprocess
import threading
import time
import traceback
from google.colab import runtime  # imported here so that a runtime without it fails the exec loudly

IDLE_MINUTES = 20
MAX_HOURS = 8
STARTUP_GRACE_MINUTES = 45  # model download and load happen with the GPU idle; ends as soon as the server listens
SERVER_PORT = 9090
LOG = "/tmp/watchdog.log"
THREAD_NAME = "oc-watchdog-v2"  # a thread of an earlier format keeps its own name and would not read the shared state

# The kernel keeps its globals between `colab exec` calls, so the thread is started once and every later call only
# re-arms this shared state: new limits apply and the startup grace begins again. The cap counts from the first call,
# so reconnecting does not extend it.
_state = globals().setdefault("_state", {})
_now = time.time()
_state.setdefault("runtime_started", _now)
_state.update(idle_minutes=IDLE_MINUTES, max_hours=MAX_HOURS, grace_minutes=STARTUP_GRACE_MINUTES, port=SERVER_PORT,
              started=_now, last_active=_now, listening=False)


def _should_release(state, now):
    """The backstop decision: the cap, or no load for the idle limit. It must not depend on any probe that can fail."""
    return (now - state["runtime_started"] > state["max_hours"] * 3600
            or now - state["last_active"] > state["idle_minutes"] * 60)


def _gpu_busy():
    try:
        out = subprocess.run(["nvidia-smi", "--query-gpu=utilization.gpu", "--format=csv,noheader,nounits"],
                             capture_output=True, text=True, timeout=30).stdout.strip().split("\n")[0]
    except Exception:  # a hung or missing probe counts as idle, so the release below still happens
        return False
    return out.isdigit() and int(out) >= 5


def _server_listens(port):
    with socket.socket() as probe:
        probe.settimeout(1)
        return probe.connect_ex(("127.0.0.1", port)) == 0


def _watch():
    while True:
        time.sleep(5)
        try:
            state, now = _state, time.time()
            state["listening"] = state["listening"] or _server_listens(state["port"])
            warming_up = not state["listening"] and now - state["started"] < state["grace_minutes"] * 60
            if warming_up or _gpu_busy():
                state["last_active"] = now
            if _should_release(state, now):
                runtime.unassign()
        except Exception:  # a failing check must never end the thread: it is the only backstop
            with open(LOG, "a") as log:
                log.write(traceback.format_exc())


if not any(thread.name == THREAD_NAME for thread in threading.enumerate()):
    threading.Thread(target=_watch, name=THREAD_NAME, daemon=True).start()
print("watchdog started")
