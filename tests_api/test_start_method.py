"""The app must start whatever `freeze_support()` does to the start method."""

import subprocess
import sys

# Python 3.13.12 asks for the start method inside `freeze_support()`, and asking
# fixes it: `set_start_method` raised "context has already been set" after it, and
# the app ended before it had read its arguments. Other versions do not ask, so
# the test does it for them.
PROGRAM = """
import multiprocessing, runpy, sys
multiprocessing.freeze_support = lambda: print("method:", multiprocessing.get_start_method())
sys.argv = ["aivinnet", "--version"]
runpy.run_module("aivinnet", run_name="__main__")
"""


def test_the_app_starts_when_freeze_support_fixes_the_start_method():
    done = subprocess.run([sys.executable, "-c", PROGRAM], capture_output=True, text=True, timeout=120)

    assert done.returncode == 0, done.stderr
    assert "method: spawn" in done.stdout
    assert "aivinnet v" in done.stdout
