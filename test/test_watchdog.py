"""Tests of the release decision in vm_watchdog.py, with the Colab module stubbed. Run: python -m unittest discover -s test"""
import importlib.util
import pathlib
import sys
import types
import unittest

stub = types.ModuleType("google.colab")
stub.runtime = types.SimpleNamespace(unassign=lambda: None)
sys.modules["google"] = types.ModuleType("google")
sys.modules["google.colab"] = stub

source = pathlib.Path(__file__).resolve().parent.parent / "vm_watchdog.py"
spec = importlib.util.spec_from_file_location("vm_watchdog", source)
watchdog = importlib.util.module_from_spec(spec)
spec.loader.exec_module(watchdog)


def state(now, **override):
    base = dict(runtime_started=now, last_active=now, idle_minutes=20, max_hours=8)
    base.update(override)
    return base


class ShouldRelease(unittest.TestCase):
    def test_keeps_a_busy_young_runtime(self):
        self.assertFalse(watchdog._should_release(state(1000), 1000 + 60))

    def test_releases_after_the_idle_limit(self):
        self.assertFalse(watchdog._should_release(state(0), 20 * 60))
        self.assertTrue(watchdog._should_release(state(0), 20 * 60 + 1))

    def test_releases_at_the_cap_even_when_always_busy(self):
        always_busy = state(0, last_active=8 * 3600)
        self.assertFalse(watchdog._should_release(always_busy, 8 * 3600))
        self.assertTrue(watchdog._should_release(always_busy, 8 * 3600 + 1))

    def test_a_reconnect_does_not_extend_the_cap(self):
        before = watchdog._state["runtime_started"]
        # a second exec of the file in the same globals keeps the first start
        exec(compile(source.read_text(), str(source), "exec"), watchdog.__dict__)
        self.assertEqual(watchdog._state["runtime_started"], before)
        self.assertGreaterEqual(watchdog._state["started"], before)


class Probes(unittest.TestCase):
    def test_a_failing_gpu_probe_counts_as_idle_instead_of_raising(self):
        original = watchdog.subprocess.run
        watchdog.subprocess.run = lambda *a, **k: (_ for _ in ()).throw(TimeoutError())
        try:
            self.assertFalse(watchdog._gpu_busy())
        finally:
            watchdog.subprocess.run = original

    def test_utilisation_threshold(self):
        original = watchdog.subprocess.run
        for text, busy in (("4\n", False), ("5\n", True), ("100\n", True), ("[N/A]\n", False), ("", False)):
            watchdog.subprocess.run = lambda *a, payload=text, **k: types.SimpleNamespace(stdout=payload)
            self.assertEqual(watchdog._gpu_busy(), busy, text)
        watchdog.subprocess.run = original


if __name__ == "__main__":
    unittest.main()
