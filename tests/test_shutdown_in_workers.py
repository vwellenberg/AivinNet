"""
The server's stop handler belongs to the server process, not to a worker forked from it.

A scan's worker pool ends its workers with SIGTERM. A worker that had inherited
the handler ran the SERVER's stop instead of dying: a second later its cleanup
closed the database, and blocked for ever when another thread of the server had
held the lock of the connection pool at the moment of the fork. The scan waited
for that worker for ever, with the library lock in hand and an empty library.

Real processes and real signals, so every case runs in a Python of its own: the
handler and the fork hooks would otherwise stay in the pytest process.
"""

import os
import signal
import subprocess
import sys
from pathlib import Path

import pytest

pytestmark = pytest.mark.skipif(not hasattr(os, "fork"), reason="workers are forked on POSIX only")

SRC = Path(__file__).resolve().parents[1] / "src"

# The fork context by name: from Python 3.14 on it is no longer the default.
SERVER = """
import multiprocessing, os, signal, sys, threading, time, warnings
warnings.simplefilter("ignore")  # 3.12+: fork in a process with threads, the very case
from aivinnet.utils.shutdown import ServerShutdown

fork = multiprocessing.get_context("fork")
database = threading.Lock()  # stands for the one inside SQLAlchemy's connection pool

def cleanup():
    with database:
        print("server cleanup in", "server" if os.getpid() == server else "WORKER", flush=True)

def worker(ready):
    ready.set()
    threading.Event().wait()  # a pool worker waiting for its next task

def start_worker():
    ready = fork.Event()
    process = fork.Process(target=worker, args=(ready,), daemon=True)
    process.start()
    ready.wait(10)
    return process

server = os.getpid()
# While bjoern runs, SIGINT is its own watcher's: noted, and nothing raised.
signal.signal(signal.SIGINT, lambda *_: None)
shutdown = ServerShutdown(cleanup=cleanup, drain=0.2)
shutdown.install()
"""


def _run(script: str) -> subprocess.CompletedProcess:
    env = {**os.environ, "PYTHONPATH": str(SRC)}
    # Its own process group: a red run leaves a stuck worker behind.
    process = subprocess.Popen(
        [sys.executable, "-c", SERVER + script],
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        start_new_session=True,
    )
    try:
        # Returns when nobody holds the pipe any more, workers included.
        output, _ = process.communicate(timeout=30)
    except subprocess.TimeoutExpired:
        pytest.fail("a process is left over and keeps the output open")
    finally:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
    return subprocess.CompletedProcess(process.args, process.returncode, output)


@pytest.mark.parametrize("sig", [signal.SIGTERM, signal.SIGINT], ids=lambda sig: sig.name)
def test_a_worker_dies_of_the_signal_instead_of_stopping_the_server(sig):
    done = _run(
        f"""
with database:  # another thread of the server is in the middle of a query
    process = start_worker()
os.kill(process.pid, {int(sig)})
process.join(5)
print("exit code", process.exitcode)
if process.exitcode is None:
    process.kill()
"""
    )
    # None: still alive, which is the scan that never ends.
    assert done.stdout.split("\n")[-2] == f"exit code {-int(sig)}", done.stdout
    assert "WORKER" not in done.stdout
    assert "Still running" not in done.stdout


def test_a_signal_right_after_the_fork_is_not_lost():
    # A pool with nothing to do is ended microseconds after its workers were
    # forked. Python forgets the signals a new child has noted but not handled
    # yet, so a worker with a Python handler outlived its own end.
    done = _run(
        """
from collections import Counter
ends = Counter()
for _ in range(20):
    children = []
    for _ in range(25):
        pid = os.fork()
        if pid == 0:
            time.sleep(60)
            os._exit(9)
        os.kill(pid, signal.SIGTERM)
        children.append(pid)
    deadline = time.monotonic() + 2
    while children and time.monotonic() < deadline:
        for pid in list(children):
            ended, status = os.waitpid(pid, os.WNOHANG)
            if ended:
                children.remove(pid)
                ends[os.waitstatus_to_exitcode(status)] += 1
        time.sleep(0.002)
    for pid in children:
        ends["alive"] += 1
        os.kill(pid, signal.SIGKILL)
        os.waitpid(pid, 0)
    if ends["alive"]:
        break
print(dict(ends))
"""
    )
    assert done.stdout.strip() == str({-int(signal.SIGTERM): 500}), done.stdout


@pytest.mark.parametrize("forked_from", ["main thread", "scan thread"])
def test_the_server_still_stops_itself_after_a_fork(forked_from):
    done = _run(
        f"""
def scan():
    global before, after
    before = signal.pthread_sigmask(signal.SIG_BLOCK, [])
    process = start_worker()
    after = signal.pthread_sigmask(signal.SIG_BLOCK, [])
    process.kill()
    process.join()

if {forked_from == "main thread"}:
    scan()
else:
    thread = threading.Thread(target=scan)
    thread.start()
    thread.join()
print("mask kept", before == after, flush=True)
os.kill(server, signal.SIGTERM)
time.sleep(10)  # the deadline ends it
"""
    )
    assert done.stdout.splitlines() == [
        "mask kept True",
        "Still running 0.2 s after the stop request. Exiting now.",
        "server cleanup in server",
    ]
    assert done.returncode == 0


def test_the_server_takes_its_workers_with_it():
    # A worker waiting for its next task does not see that the server is gone: it
    # holds the writing end of its own queue. Left behind, it also kept its copy
    # of the listening socket, and the next start found the port taken.
    done = _run(
        """
from concurrent.futures import ProcessPoolExecutor
pool = ProcessPoolExecutor(1, mp_context=fork)
pool.submit(os.getpid).result()
os.kill(server, signal.SIGTERM)
time.sleep(10)  # the deadline ends it
"""
    )
    assert "server cleanup in server" in done.stdout
    assert done.returncode == 0
