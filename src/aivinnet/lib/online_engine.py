"""
The worker behind the online search (#1138): asks, waits, retries, remembers.

⚠️ Nothing here may be waited for in a request. The server answers one request
at a time (CLAUDE.md), and MusicBrainz refuses four of five requests with a 503,
so one search takes anything from two to thirty seconds. A handler submits a job
and gets its id; the client polls `snapshot`, which reads RAM only.

**One thread, one request at a time, for the whole server.** What a job does is
written as a "flow": a generator that yields a `Call` and gets an `Answer` back.
The worker runs the flows of all jobs in turns, so waiting for MusicBrainz' next
free second is time in which ListenBrainz gets asked, not time asleep.

**Every wait ends.** Each socket operation has a timeout, a whole response has a
deadline and a size limit, each job has a deadline after which its open parts
are reported as failed, and a job past it is reported failed even if the worker
were stuck.

⚠️ **Only the worker writes to the database** (`defer`). A write waits for up to
five seconds while a scan writes too, so a request neither does it nor waits for
a lock that is held meanwhile.

Stopping: the thread is a daemon and sleeps in the network without harm, but a
daemon inside SQLite at exit crashes the process (CLAUDE.md). So `stop()` closes
that door first: after it returned, no write is running and none will start.

What is asked is never logged, and neither is a key: the log names the service
and what went wrong.
"""

from __future__ import annotations

import json
import logging
import threading
import time
import uuid
from collections import OrderedDict
from collections.abc import Callable, Generator, Iterable
from dataclasses import dataclass, field
from http.cookiejar import DefaultCookiePolicy
from typing import Any

import requests

from aivinnet.lib import online_catalog as catalog
from aivinnet.lib.musicbrainz import mb_throttle, mb_wait_seconds
from aivinnet.lib.online_catalog import ALBUM, ARTIST, SONG, Item

log = logging.getLogger(__name__)

MUSICBRAINZ = "musicbrainz"
LISTENBRAINZ = "listenbrainz"
YOUTUBE = "youtube"
# Not asked by the online search but for the weekly playlists (`plugins/listenbrainz_weekly.py`).
LISTENBRAINZ_API = "listenbrainz api"

BASE_URLS = {
    MUSICBRAINZ: "https://musicbrainz.org/ws/2/",
    LISTENBRAINZ: "https://labs.api.listenbrainz.org/",
    YOUTUBE: "https://www.googleapis.com/youtube/v3/",
    LISTENBRAINZ_API: "https://api.listenbrainz.org/1/",
}

# Once for reaching the server and once more for the TLS handshake. ⚠️ On a bad day
# the handshake alone takes ListenBrainz and MusicBrainz eight seconds, while an
# answer is there at once (2026-12-28). Giving up earlier never gets through: the
# next try starts from the beginning.
CONNECT_TIMEOUT = 12.0
READ_TIMEOUT = 8.0
# For the body of an answer: `requests` only limits the wait for the NEXT byte.
RESPONSE_SECONDS = 12.0
# The largest seen was 0.8 MB: 100 albums with every pressing.
MAX_RESPONSE_BYTES = 8 * 1024 * 1024

# MusicBrainz stands in for ListenBrainz, so a job must not spend its time here.
# No try STARTS later than this; one under way may still finish.
LISTENBRAINZ_TRIES = 3
LISTENBRAINZ_SECONDS = 8.0

JOB_SECONDS = 30.0
BACKGROUND_SECONDS = 180.0
# As long as a request may take that was sent right before the deadline: reaching the
# server, the handshake, the wait for the answer, its body. Less would report a
# failure that turns into a result a moment later.
STUCK_GRACE_SECONDS = 2 * CONNECT_TIMEOUT + READ_TIMEOUT + RESPONSE_SECONDS
MAX_JOBS = 200
MAX_BACKGROUND_PER_USER = 20

SONG_LIMIT = 25
ALBUM_LIMIT = 24
ARTIST_LIMIT = 8
YOUTUBE_LIMIT = 4
# 100 albums each. Bach has thousands; `truncated` says that some are missing.
DISCOGRAPHY_PAGES = 5

HOUR = 3600.0
DAY = 24 * HOUR

LOADING = "loading"
READY = "ready"
FAILED = "failed"


@dataclass(frozen=True)
class Call:
    """
    One request to a service. `rank` 0 goes before 1 when both could go now.
    `optional`: without the answer something nice is missing, which nobody has to be told.
    """

    service: str
    path: str
    params: dict[str, str] = field(default_factory=dict)
    json: Any = None
    rank: int = 0
    optional: bool = False


@dataclass(frozen=True)
class Answer:
    """`error` None: asked and answered. `data` None then means "no such thing" (404)."""

    data: Any = None
    error: str | None = None


@dataclass(frozen=True)
class Response:
    """What came over the wire. `status` None: nothing did."""

    status: int | None
    data: Any = None
    retry_after: str | None = None


Flow = Generator[Call, Answer, None]
Link = dict[str, Any]
# `(type, id, release_id)`: the link of an album depends on the edition. None otherwise.
Wanted = tuple[str, str, str | None]


# Keeps connections open, so that only the first of several requests pays for the
# handshake. Used from several threads, which is why nothing is ever set on it:
# headers go with the request, and no cookie is accepted. One would also tie
# together what different users of this server ask for.
_session = requests.Session()
_session.cookies.set_policy(DefaultCookiePolicy(allowed_domains=[]))


def fetch(call: Call, headers: dict[str, str]) -> Response:
    """
    Send one request. Never raises.

    ⚠️ No redirects: `requests` would carry the YouTube key along to wherever
    one points, it only drops the `Authorization` header by itself.
    """
    try:
        with _session.request(
            "GET" if call.json is None else "POST",
            BASE_URLS[call.service] + call.path,
            params=call.params,
            json=call.json,
            headers=headers,
            timeout=(CONNECT_TIMEOUT, READ_TIMEOUT),
            allow_redirects=False,
            stream=True,
        ) as response:
            # From here on: connecting and waiting for the answer have limits of their own.
            started = time.monotonic()
            body = bytearray()
            for chunk in response.iter_content(65536):
                body += chunk
                if len(body) > MAX_RESPONSE_BYTES or time.monotonic() - started > RESPONSE_SECONDS:
                    log.info("online: the answer of %s was too slow or too long", call.service)
                    return Response(None)
            try:
                data = json.loads(body)
            except ValueError:
                data = None
            # ListenBrainz says it in a header of its own.
            pause = response.headers.get("Retry-After") or response.headers.get("X-RateLimit-Reset-In")
            return Response(response.status_code, data, pause)
    except requests.RequestException as error:
        # The class only: the text of the exception holds the address with the search in it.
        log.info("online: %s could not be reached (%s)", call.service, error.__class__.__name__)
        return Response(None)


class Remembered:
    """A bounded cache whose entries expire. The oldest goes first when it is full."""

    def __init__(self, size: int, clock: Callable[[], float]) -> None:
        self.size = size
        self.clock = clock
        self._lock = threading.Lock()
        self._entries: OrderedDict[Any, tuple[float, Any]] = OrderedDict()

    def get(self, key: Any) -> Any:
        with self._lock:
            entry = self._entries.get(key)
            if entry is None:
                return None
            if entry[0] < self.clock():
                del self._entries[key]
                return None
            return entry[1]

    def put(self, key: Any, value: Any, seconds: float) -> None:
        with self._lock:
            self._entries.pop(key, None)
            self._entries[key] = (self.clock() + seconds, value)
            while len(self._entries) > self.size:
                self._entries.popitem(last=False)


@dataclass
class Job:
    id: str
    userid: int
    kind: str
    # What was asked for. The same again while it still runs is the same job.
    subject: tuple[Any, ...]
    deadline: float
    info: dict[str, Any] = field(default_factory=dict)
    background: bool = False
    needs_consent: bool = True
    # Every part is replaced as a whole, never changed in place: the request
    # thread reads them while the worker writes.
    parts: dict[str, dict[str, Any]] = field(default_factory=dict)
    # service -> why, for every service that let this job down.
    failed: dict[str, str] = field(default_factory=dict)
    # The items whose Spotify link this job still looks for. Replaced, not changed, like the parts.
    looking: frozenset[Wanted] = frozenset()
    open_flows: int = 0
    stopped: str | None = None

    def ready(self, part: str, **data: Any) -> None:
        self.parts[part] = {"state": READY, **data}

    def fail(self, part: str, reason: str | None) -> None:
        self.parts[part] = {"state": FAILED, "reason": reason or "error"}

    def fail_open_parts(self, reason: str | None) -> None:
        for name, part in list(self.parts.items()):
            if part["state"] == LOADING:
                self.fail(name, reason)

    @property
    def state(self) -> str:
        return self.stopped or ("running" if self.open_flows else "done")


@dataclass
class Step:
    """A flow that waits for the answer to its current call."""

    job: Job
    flow: Flow
    call: Call
    seq: int
    # "busy" or "offline" -> how often. Counted apart: a lost connection after ten 503s is the first one.
    failures: dict[str, int] = field(default_factory=dict)
    not_before: float = 0.0
    # When it was sent for the first time.
    started: float | None = None
    error: str = "timeout"


def make_link(url: str | None, *, exact: bool = True, full: bool = True) -> Link:
    """`full` False: only ListenBrainz was asked, MusicBrainz may still know the song."""
    return {"state": "found" if url else "none", "url": url, "exact": exact, "full": full or bool(url)}


class OnlineEngine:
    def __init__(
        self,
        *,
        allowed: Callable[[int], bool],
        on_link: Callable[[int, str, str, Link], None] = lambda *_: None,
        youtube_key: Callable[[], str] = lambda: "",
        user_agent: str = "AivinNet",
        transport: Callable[[Call, dict[str, str]], Response] = fetch,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        """
        `allowed`: has this user agreed to the search. Asked before EVERY request
        that leaves the server, on the worker thread, so it must read RAM only.
        `on_link`: a Spotify link was settled, for `(userid, type, id)`. Called on
        the worker or in a request, so RAM only as well; to store it, `defer`.
        """
        self.allowed = allowed
        self.on_link = on_link
        self.youtube_key = youtube_key
        self.user_agent = user_agent
        self.transport = transport
        self.clock = clock

        self._cond = threading.Condition()
        self._jobs: OrderedDict[str, Job] = OrderedDict()
        self._steps: list[Step] = []
        self._seq = 0
        self._thread: threading.Thread | None = None
        self._stopping = False
        self._writes: list[Callable[[], None]] = []
        # Held by the worker while it writes, and otherwise only wanted by `stop`.
        self._writing = threading.Lock()

        self.found = Remembered(400, clock)
        self.links = Remembered(5000, clock)
        self.videos = Remembered(500, clock)
        # "ok", "invalid_key" or "quota", as YouTube last said. None: not asked yet.
        self.youtube_state: str | None = None
        self._quota_until = 0.0
        # Counts the keys: an answer to the old one says nothing about the new one.
        self._key_number = 0

    # ------------------------------------------------------------ jobs

    def _job(self, userid: int, kind: str, parts: Iterable[str], subject: tuple[Any, ...], **info: Any) -> Job:
        loading = {name: {"state": LOADING} for name in parts}
        return Job(uuid.uuid4().hex, userid, kind, subject, self.clock() + JOB_SECONDS, info, parts=loading)

    def _submit(self, job: Job, *flows: Callable[[Job], Flow]) -> str:
        """
        Register the job and run its flows up to their first request. What is
        remembered from before needs none, so the job may be done on return.

        ⚠️ A newer job of the same kind REPLACES the user's older one: whoever
        types on wants the answer to what is in the field now, and every request
        for the text before it would only take MusicBrainz' next free second.
        """
        with self._cond:
            mine = [j for j in self._jobs.values() if j.userid == job.userid and j.state == "running"]
            if job.background:
                if len([j for j in mine if j.background]) >= MAX_BACKGROUND_PER_USER:
                    job.stopped = "cancelled"
            else:
                for other in mine:
                    if other.kind != job.kind:
                        continue
                    if other.subject == job.subject and not other.failed and self.clock() < other.deadline:
                        return other.id
                    other.stopped = "replaced"
            self._jobs[job.id] = job
            job.open_flows = len(flows)
            while len(self._jobs) > MAX_JOBS:
                _, oldest = self._jobs.popitem(last=False)
                if oldest.state == "running":
                    oldest.stopped = "cancelled"
        if not job.stopped:
            for flow in flows:
                self._advance(job, flow(job), None)
        return job.id

    def _advance(self, job: Job, flow: Flow, answer: Answer | None) -> None:
        """Hand the flow its answer; it either asks for something else or is finished."""
        call = None
        try:
            call = next(flow) if answer is None else flow.send(answer)
        except StopIteration:
            pass
        except Exception as error:  # a flow that crashes must not end the worker thread
            log.error("online search: a %s job crashed (%s)", job.kind, error.__class__.__name__, exc_info=True)
            job.fail_open_parts("error")
        with self._cond:
            if call is None:
                job.open_flows -= 1
                if job.open_flows == 0:
                    job.looking = frozenset()
                return
            self._seq += 1
            self._steps.append(Step(job, flow, call, self._seq))
            self._wake()

    def _wake(self) -> None:
        """Something to do for the worker. Call it with `_cond` held."""
        if not self._stopping and (self._thread is None or not self._thread.is_alive()):
            self._thread = threading.Thread(target=self._run, name="online-search", daemon=True)
            self._thread.start()
        self._cond.notify_all()

    def defer(self, write: Callable[[], None]) -> None:
        """Write to the database on the worker thread, soon; not at all once the server stops."""
        with self._cond:
            self._writes.append(write)
            self._wake()

    def cancel_user(self, userid: int) -> None:
        """Consent withdrawn, or the account deleted: nothing more is asked for this user."""
        with self._cond:
            for id, job in list(self._jobs.items()):
                if job.userid == userid:
                    if job.state == "running":
                        job.stopped = "cancelled"
                    del self._jobs[id]

    def snapshot(self, job_id: str, userid: int) -> dict[str, Any] | None:
        """
        What a job knows so far, or None: never existed, aged out, or somebody
        else's. RAM only, it is polled.
        """
        with self._cond:
            job = self._jobs.get(job_id)
            if job is None or job.userid != userid:
                return None
            state, parts, looking = job.state, dict(job.parts), job.looking
            if state == "running" and self.clock() > job.deadline + STUCK_GRACE_SECONDS:
                state, looking = "done", frozenset()
                stuck = {"state": FAILED, "reason": "timeout"}
                parts = {name: stuck if part["state"] == LOADING else part for name, part in parts.items()}
            return {
                "job": job.id,
                "kind": job.kind,
                "state": state,
                **job.info,
                "parts": parts,
                "failed": [{"source": source, "reason": reason} for source, reason in job.failed.items()],
                "looking": looking,
            }

    def looking_for(self, userid: int) -> set[Wanted]:
        """The items whose link is being looked up for this user right now."""
        with self._cond:
            mine = [job for job in self._jobs.values() if job.userid == userid and job.state == "running"]
            return {key for job in mine for key in job.looking}

    def links_job_for(self, userid: int, ids: list[str]) -> str | None:
        """
        A running job in the background that looks for the links of all these
        songs. No other kind: a search is dropped for the next one, and does not
        say when its links are there.
        """
        wanted = {(SONG, id, None) for id in ids}
        with self._cond:
            for job in self._jobs.values():
                if job.userid == userid and job.kind == "links" and job.state == "running" and wanted <= job.looking:
                    return job.id
        return None

    # ---------------------------------------------------------- worker

    def stop(self, timeout: float) -> None:
        """
        Ask nothing more and write nothing more. Call it BEFORE the database is
        closed. A request in progress is not waited for: it holds a socket only.
        """
        with self._cond:
            self._stopping = True
            self._cond.notify_all()
        if self._writing.acquire(timeout=timeout):
            self._writing.release()
        else:
            log.warning("online search: still writing %s s into the shutdown", timeout)

    def _abandoned(self, step: Step) -> bool:
        """A replaced search asks nothing further; a consent taken back counts at once."""
        if step.job.stopped:
            return True
        if step.job.needs_consent and not self.allowed(step.job.userid):
            step.job.stopped = "cancelled"
            return True
        return False

    def _next(self) -> Step | Callable[[], None] | None:
        """
        What is to be done next, a write before any step, or None when the engine
        stops. Sleeps until there is something: a job was added, a wait or a
        deadline is over.
        """
        with self._cond:
            while not self._stopping:
                if self._writes:
                    return self._writes.pop(0)
                self._steps = [step for step in self._steps if not self._abandoned(step)]
                now = self.clock()
                musicbrainz = mb_wait_seconds()
                wait: float | None = None
                for step in sorted(self._steps, key=lambda s: (s.job.background, s.call.rank, s.not_before, s.seq)):
                    due = max(step.not_before - now, musicbrainz if step.call.service == MUSICBRAINZ else 0.0)
                    due = min(due, step.job.deadline - now)
                    if due <= 0:
                        self._steps.remove(step)
                        return step
                    wait = due if wait is None else min(wait, due)
                self._cond.wait(wait)
        return None

    def _run(self) -> None:
        while (todo := self._next()) is not None:
            if isinstance(todo, Step):
                self._take(todo)
            else:
                self._write(todo)

    def _write(self, write: Callable[[], None]) -> None:
        with self._writing:
            if self._stopping:
                return
            try:
                write()
            except Exception as error:  # it is looked up again another time, and the searches go on
                log.warning("online search: a link could not be stored (%s)", error.__class__.__name__)

    def _take(self, step: Step) -> None:
        """One request for one step: repeat it later, or hand its flow the answer."""
        job, call = step.job, step.call
        if self.clock() >= job.deadline or self._too_late(step):
            answer = Answer(error=step.error)
        else:
            if step.started is None:
                step.started = self.clock()
            key_number = self._key_number
            response = self._send(call)
            trouble = "offline" if response.status is None else "busy"
            step.failures[trouble] = step.failures.get(trouble, 0) + 1
            delay = self._retry_in(step, response, step.failures[trouble])
            if delay is not None:
                step.error = trouble
                step.not_before = self.clock() + delay
                with self._cond:
                    self._steps.append(step)
                return
            answer = self._read(call, response, key_number)
        if job.stopped:
            return
        if answer.error and not call.optional:
            job.failed = {**job.failed, call.service: answer.error}
        self._advance(job, step.flow, answer)

    def _too_late(self, step: Step) -> bool:
        """ListenBrainz' time is over: slow requests of others went before this repetition."""
        if step.call.service != LISTENBRAINZ or step.started is None:
            return False
        return self.clock() >= step.started + LISTENBRAINZ_SECONDS

    def _send(self, call: Call) -> Response:
        headers = {"User-Agent": self.user_agent, "Accept": "application/json"}
        if call.service == MUSICBRAINZ:
            mb_throttle()
        elif call.service == YOUTUBE:
            headers["X-Goog-Api-Key"] = self.youtube_key()
        try:
            return self.transport(call, headers)
        except Exception as error:  # whatever it is, the jobs of everybody else go on
            log.error("online search: asking %s failed (%s)", call.service, error.__class__.__name__)
            return Response(None)

    def _retry_in(self, step: Step, response: Response, failures: int) -> float | None:
        service, remaining = step.call.service, step.job.deadline - self.clock()
        if response.status is not None and service == YOUTUBE:
            # A search costs a hundredth of the day's quota, also a repeated one.
            return None
        if response.status == 200 and response.data is not None:
            return None
        if service == LISTENBRAINZ:
            if sum(step.failures.values()) >= LISTENBRAINZ_TRIES:
                return None
            remaining = min(remaining, (step.started or 0.0) + LISTENBRAINZ_SECONDS - self.clock())
        return catalog.retry_delay(response.status, failures, response.retry_after, remaining)

    def _read(self, call: Call, response: Response, key_number: int) -> Answer:
        status = response.status
        if status is None:
            return Answer(error="offline")
        if status == 200 and response.data is not None:
            if call.service == YOUTUBE:
                self._youtube_said("ok", key_number)
            return Answer(response.data)
        if call.service == YOUTUBE:
            problem = catalog.youtube_problem(status, response.data)
            log.info("online search: youtube refused (HTTP %s, %s)", status, problem)
            if problem in ("quota", "invalid_key"):
                self._youtube_said(problem, key_number)
            return Answer(error=problem)
        if status == 404:
            return Answer(None)
        log.info("online search: %s answered HTTP %s", call.service, status)
        return Answer(error="busy" if status in (429, 502, 503, 504) else "error")

    def _youtube_said(self, state: str, key_number: int) -> None:
        with self._cond:
            if key_number != self._key_number:
                return
            self.youtube_state = state
            if state == "quota":
                self._quota_until = self.clock() + _until_quota_resets()

    # ----------------------------------------------------------- links

    def _settle(self, job: Job, item_type: str, id: str, link: Link) -> None:
        """Remember a link, and hand it to whoever saved the item."""
        job.looking -= {(item_type, id, link.get("release_id"))}
        if item_type != ALBUM:
            # An album's link depends on the edition, so it is always read from the editions.
            self.links.put((item_type, id), link, 7 * DAY if link["url"] else DAY)
        elif job.kind != "links":
            # Somebody looks at one edition; the saved album may be another.
            return
        if not link["full"]:
            # "ListenBrainz knows none" is not the last word on a song.
            return
        if not job.stopped:
            self.on_link(job.userid, item_type, id, link)

    def _song_links(self, job: Job, ids: list[str]) -> Generator[Call, Answer, str | None]:
        """The Spotify links of many songs, 100 per request. Returns why it failed, None when it worked."""
        missing = [id for id in dict.fromkeys(ids) if self.links.get((SONG, id)) is None]
        job.looking |= {(SONG, id, None) for id in missing}
        error = None
        for start in range(0, len(missing), 100):
            batch = missing[start : start + 100]
            answer = yield Call(
                LISTENBRAINZ, "spotify-id-from-mbid/json", json=[{"recording_mbid": id} for id in batch]
            )
            if answer.error:
                error = answer.error
                break
            known = catalog.spotify_by_recording(answer.data)
            for id in batch:
                self._settle(job, SONG, id, make_link(known.get(id), full=False))
        job.looking -= {(SONG, id, None) for id in missing}
        return error

    def _item_link(
        self, job: Job, item_type: str, id: str, release_id: str | None
    ) -> Generator[Call, Answer, tuple[Link | None, str | None]]:
        """The Spotify link of one item, looked up as thoroughly as possible: `(link, why not)`."""
        wanted = (item_type, id, release_id if item_type == ALBUM else None)
        job.looking |= {wanted}
        link: Link | None = None
        if item_type == SONG:
            # Once per job is enough to find that nobody is there.
            error = job.failed.get(LISTENBRAINZ) or (yield from self._song_links(job, [id]))
            job.looking |= {wanted}
            link = self.links.get((SONG, id))
            if link is None or not link["full"]:
                answer = yield Call(MUSICBRAINZ, f"recording/{id}", {"inc": "url-rels", "fmt": "json"})
                url = catalog.spotify_from_relations(answer.data, SONG)
                # MusicBrainz has few of these links: without ListenBrainz' word a "none" stays open.
                error = answer.error or (error if url is None else None)
                link = make_link(url)
            else:
                # Known from before, whatever happened to the other songs of this job.
                error = None
        elif item_type == ARTIST:
            known, error = yield from self._artist(id)
            link = make_link(known["spotify"] if known else None)
        else:
            album, error = yield from self._editions(id)
            url, exact = catalog.album_link(album["editions"], release_id) if album else (None, True)
            # Which edition it is for: the user may choose another one meanwhile.
            link = {**make_link(url, exact=exact), "release_id": release_id}
        if error:
            job.looking -= {wanted}
            return None, error
        self._settle(job, item_type, id, link)
        return link, None

    # ------------------------------------------------- what is looked up
    # Each returns `(result, why not)`; both None: there is no such thing.

    def _artist(self, id: str) -> Generator[Call, Answer, tuple[dict[str, Any] | None, str | None]]:
        """`{item, spotify}`."""
        known = self.found.get(("artist", id))
        if known is None:
            answer = yield Call(MUSICBRAINZ, f"artist/{id}", {"inc": "url-rels", "fmt": "json"})
            artist = catalog.artist_from(answer.data) if isinstance(answer.data, dict) else None
            if artist is None:
                return None, answer.error
            known = {"item": artist, "spotify": catalog.spotify_from_relations(answer.data, ARTIST)}
            self.found.put(("artist", id), known, DAY)
        return known, None

    def _editions(self, group_id: str) -> Generator[Call, Answer, tuple[dict[str, Any] | None, str | None]]:
        """`{item, editions}` of a release group."""
        known = self.found.get(("editions", group_id))
        if known is None:
            params = {
                "release-group": group_id,
                "inc": "media+url-rels+artist-credits+release-groups",
                "limit": "100",
                "fmt": "json",
            }
            answer = yield Call(MUSICBRAINZ, "release", params)
            album, editions = catalog.album_from_releases(answer.data), catalog.group_editions(answer.data)
            if album is None or not editions:
                return None, answer.error
            known = {"item": album, "editions": editions}
            self.found.put(("editions", group_id), known, DAY)
        return known, None

    def _release(self, id: str) -> Generator[Call, Answer, tuple[dict[str, Any] | None, str | None]]:
        """`{group, tracks}` of one pressing."""
        known = self.found.get(("release", id))
        if known is None:
            params = {"inc": "recordings+artist-credits+release-groups", "fmt": "json"}
            answer = yield Call(MUSICBRAINZ, f"release/{id}", params)
            if not isinstance(answer.data, dict):
                return None, answer.error
            group = answer.data.get("release-group")
            known = {
                "group": group.get("id") if isinstance(group, dict) else None,
                "tracks": catalog.tracks_from_release(answer.data),
            }
            self.found.put(("release", id), known, DAY)
        return known, None

    # ---------------------------------------------------------- search

    def search(self, userid: int, query: str) -> str:
        """Start a search for `query` as `clean_query` left it."""
        key = " ".join(query.lower().split())
        job = self._job(userid, "search", ("songs", "albums", "artists", "links"), (key,), query=query)
        return self._submit(
            job,
            lambda job: self._search_songs(job, query, key),
            lambda job: self._search_artists(job, query, key),
            lambda job: self._search_albums(job, query, key),
        )

    def _search_songs(self, job: Job, query: str, key: str) -> Flow:
        songs = self.found.get(("songs", key))
        if songs is None:
            answer = yield Call(LISTENBRAINZ, "recording-search/json", {"query": query})
            songs, error = catalog.songs_from_listenbrainz(answer.data), answer.error
            if not songs:
                # Down, or it knows no such song. MusicBrainz' own search is slower and ranks worse.
                second = yield Call(MUSICBRAINZ, "recording", catalog.musicbrainz_search_params(query, 50))
                if error and second.error:
                    job.fail("songs", second.error)
                    job.ready("links")
                    return
                songs, error = catalog.songs_from_recordings(second.data), error or second.error
            songs = songs[:SONG_LIMIT]
            if songs or not error:
                self.found.put(("songs", key), songs, HOUR)
        job.ready("songs", items=songs)

        ids = [song["id"] for song in songs]
        error = yield from self._song_links(job, ids)
        if error:
            job.fail("links", error)
        else:
            job.ready("links")

        # Length, year and credits, for all of them at once. Last, and nobody misses them when it fails.
        if songs and not any(song["releases"] for song in songs):
            details = yield Call(MUSICBRAINZ, "recording", catalog.recordings_by_id_params(ids), rank=1, optional=True)
            if details.error:
                return
            songs = catalog.with_details(songs, details.data)
            self.found.put(("songs", key), songs, DAY)
            job.ready("songs", items=songs)

    def _search_artists(self, job: Job, query: str, key: str) -> Flow:
        artists = self.found.get(("artists", key))
        if artists is None:
            answer = yield Call(MUSICBRAINZ, "artist", catalog.musicbrainz_search_params(query, 25))
            if answer.error:
                job.fail("artists", answer.error)
                return
            hits = [*(self.found.get(("songs", key)) or []), *(self.found.get(("albums", key)) or [])]
            artists = catalog.rank_artists(answer.data, query, ARTIST_LIMIT, [hit["artist"] for hit in hits])
            # The song hits say which half of "bonobo kerala" is the artist. Without them it is not final.
            self.found.put(("artists", key), artists, DAY if hits else HOUR / 60)
        job.ready("artists", items=artists)

    def _search_albums(self, job: Job, query: str, key: str) -> Flow:
        albums = self.found.get(("albums", key))
        if albums is None:
            # Every word first; then any of them: a typing error, or words from the song.
            for params in (catalog.album_search_params(query, 60), catalog.musicbrainz_search_params(query, 25)):
                if params is None:
                    continue
                answer = yield Call(MUSICBRAINZ, "release-group", params)
                if answer.error:
                    job.fail("albums", answer.error)
                    return
                albums = catalog.rank_albums(answer.data, query, ALBUM_LIMIT)
                if albums:
                    break
            self.found.put(("albums", key), albums, DAY)
        job.ready("albums", items=albums)

    # ------------------------------------------------- artist and album

    def artist(self, userid: int, id: str) -> str:
        """An artist's page: the artist with their link, and the discography."""
        job = self._job(userid, "page", ("artist", "albums"), (ARTIST, id))
        return self._submit(job, lambda job: self._artist_page(job, id), lambda job: self._discography(job, id))

    def _artist_page(self, job: Job, id: str) -> Flow:
        job.looking |= {(ARTIST, id, None)}
        known, error = yield from self._artist(id)
        job.looking -= {(ARTIST, id, None)}
        if known is None:
            job.fail("artist", error or "not_found")
            return
        self._settle(job, ARTIST, id, make_link(known["spotify"]))
        job.ready("artist", item=known["item"])

    def _discography(self, job: Job, id: str) -> Flow:
        known = self.found.get(("discography", id))
        if known is None:
            groups: list[dict[str, Any]] = []
            total, error = 0, None
            for _ in range(DISCOGRAPHY_PAGES):
                rows, total, error = yield from self._groups(id, len(groups), total)
                groups += rows
                if not rows or len(groups) >= total:
                    break
            if error and not groups:
                job.fail("albums", error)
                return
            known = {"items": catalog.discography(groups), "truncated": len(groups) < total}
            if not error:
                self.found.put(("discography", id), known, DAY)
        job.ready("albums", **known)

    def _groups(
        self, id: str, offset: int, total: int
    ) -> Generator[Call, Answer, tuple[list[dict[str, Any]], int, str | None]]:
        """
        One page of an artist's albums: `(rows, how many in all, why not)`. Each is
        remembered by itself, so trying again goes on where it broke off.
        """
        known = self.found.get(("groups", id, offset))
        if known is None:
            params = {"artist": id, "inc": "artist-credits", "limit": "100", "offset": str(offset), "fmt": "json"}
            answer = yield Call(MUSICBRAINZ, "release-group", params)
            if answer.error:
                return [], total, answer.error
            known = catalog.page_of_groups(answer.data)
            self.found.put(("groups", id, offset), known, DAY)
        return *known, None

    def album(self, userid: int, group_id: str | None, release_id: str | None) -> str:
        """
        An album's page: its editions, and the track list of the one asked for.
        A song hit may only know the pressing it is on, so either id will do.
        """
        job = self._job(userid, "page", ("album", "tracks", "links"), (ALBUM, group_id, release_id))
        return self._submit(job, lambda job: self._album_page(job, group_id, release_id))

    def _album_page(self, job: Job, group_id: str | None, release_id: str | None) -> Flow:
        release: dict[str, Any] | None = None
        if group_id is None and release_id:
            release, error = yield from self._release(release_id)
            if release is None or not release["group"]:
                job.fail_open_parts(error or "not_found")
                return
            group_id = str(release["group"])
        known, error = (yield from self._editions(group_id)) if group_id else (None, None)
        if known is None:
            job.fail_open_parts(error or "not_found")
            return
        editions = known["editions"]
        chosen = catalog.pick_edition(editions, release_id) or editions[0]
        # The very pressing that was asked for, if it is of this edition: it is the one that was saved.
        shown = release_id if release_id in chosen["release_ids"] else chosen["release_id"]
        url, exact = catalog.album_link(editions, shown)
        listed = [
            {**{k: v for k, v in e.items() if k != "release_ids"}, "selected": e is chosen, "usual": e is editions[0]}
            for e in editions
        ]
        job.ready("album", item=known["item"], editions=listed, link=make_link(url, exact=exact))

        if release is None or shown != release_id:
            release, error = yield from self._release(str(shown))
            if release is None:
                job.fail_open_parts(error or "not_found")
                return
        job.ready("tracks", items=release["tracks"], release_id=shown)
        error = yield from self._song_links(job, [track["id"] for track in release["tracks"]])
        if error:
            job.fail("links", error)
        else:
            job.ready("links")

    # ---------------------------------------------------------- listen

    def listen(self, userid: int, item_type: str, id: str, release_id: str | None = None) -> str:
        """Where one item can be heard: its Spotify link."""
        job = self._job(userid, "listen", ("spotify",), (item_type, id, release_id), type=item_type, id=id)
        return self._submit(job, lambda job: self._listen(job, item_type, id, release_id))

    def _listen(self, job: Job, item_type: str, id: str, release_id: str | None) -> Flow:
        link, error = yield from self._item_link(job, item_type, id, release_id)
        if link is None:
            job.fail("spotify", error)
        else:
            job.ready("spotify", link=link)

    def resolve(self, userid: int, items: list[Wanted]) -> str:
        """
        Look up the links of saved items `(type, id, release_id)` in the
        background, after everything somebody is waiting for.
        """
        job = self._job(userid, "links", ("links",), tuple(items))
        job.background = True
        job.deadline = self.clock() + BACKGROUND_SECONDS
        job.looking = frozenset(items)
        return self._submit(job, lambda job: self._resolve(job, items))

    def song_links(self, userid: int, ids: list[str]) -> str:
        """
        What ListenBrainz knows of the links of these songs, in the background:
        one request for all of them, and MusicBrainz is not asked about each.
        """
        job = self._job(userid, "links", ("links",), tuple(ids))
        job.background = True
        return self._submit(job, lambda job: self._links_of(job, ids))

    def _links_of(self, job: Job, ids: list[str]) -> Flow:
        failure = yield from self._song_links(job, ids)
        if failure:
            job.fail("links", failure)
        else:
            job.ready("links")

    def _resolve(self, job: Job, items: list[Wanted]) -> Flow:
        # The songs share one request; `_item_link` then finds the answers remembered.
        waiting = job.looking
        failure = yield from self._song_links(job, [id for item_type, id, _ in items if item_type == SONG])
        job.looking = waiting
        # Those last: when ListenBrainz is down, each of them costs a request that rarely helps.
        for item_type, id, release_id in sorted(items, key=lambda item: item[0] == SONG):
            _, error = yield from self._item_link(job, item_type, id, release_id)
            failure = error or failure
        if failure:
            job.fail("links", failure)
        else:
            job.ready("links")

    # --------------------------------------------------------- YouTube

    def forget_youtube_state(self) -> None:
        """The key was saved or removed: what YouTube said about the old one no longer counts."""
        with self._cond:
            self._key_number += 1
            self.youtube_state = None
            self._quota_until = 0.0

    def youtube(self, userid: int, item: Item) -> str:
        """A handful of videos for an item. Costs 101 of the 10,000 daily units, so only on request."""
        job = self._job(userid, "youtube", ("hits",), _videos_key(item))
        return self._submit(job, lambda job: self._youtube(job, item))

    def _youtube(self, job: Job, item: Item) -> Flow:
        key = _videos_key(item)
        hits = self.videos.get(key)
        if hits is None:
            if self.clock() < self._quota_until:
                # Until the day's units are back, asking again could only be refused.
                job.failed = {YOUTUBE: "quota"}
                job.fail("hits", "quota")
                return
            answer = yield Call(YOUTUBE, "search", catalog.youtube_search_params(item, YOUTUBE_LIMIT))
            if answer.error:
                job.fail("hits", answer.error)
                return
            hits = catalog.youtube_hits(answer.data)
            if hits:
                ids = ",".join(hit["video_id"] for hit in hits)
                lengths = yield Call(YOUTUBE, "videos", {"part": "contentDetails", "id": ids}, optional=True)
                # Without their length the videos are still worth choosing from.
                hits = catalog.with_lengths(hits, lengths.data)
            self.videos.put(key, hits, 7 * DAY)
        job.ready("hits", items=hits)

    def video(self, item: Item, video_id: str) -> dict[str, Any] | None:
        """One of the hits this item was offered, or None: only those can be chosen."""
        hits = self.videos.get(_videos_key(item)) or []
        return next((hit for hit in hits if hit["video_id"] == video_id), None)

    def check_youtube_key(self, userid: int) -> str:
        """Ask YouTube the cheapest question there is (1 unit) to see whether the new key works."""
        job = self._job(userid, "youtube_key", ("key",), (time.time(),))
        # Not a search: the admin who saves a key asks for exactly this.
        job.needs_consent = False
        return self._submit(job, self._check_youtube_key)

    def _check_youtube_key(self, job: Job) -> Flow:
        answer = yield Call(YOUTUBE, "videos", {"part": "id", "id": "jNQXAC9IVRw"})
        if answer.error:
            job.fail("key", answer.error)
        else:
            job.ready("key")


def _videos_key(item: Item) -> tuple[str, str, str]:
    """
    ⚠️ With the text that is searched for: it comes from the client. By the id
    alone, one user could choose what the others are shown for a song.
    """
    return item["type"], item["id"], catalog.youtube_query(item)


def _until_quota_resets() -> float:
    """Seconds to midnight in California, when YouTube counts anew: 08:00 UTC, in summer an hour earlier."""
    return (8 * HOUR - time.time()) % DAY or DAY
