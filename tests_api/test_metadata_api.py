"""The three steps of fetching album metadata, through the real request cycle.

The lane matters here for two reasons beyond the usual one. The endpoints hand
back a **job id** instead of a result, so "did it answer?" and "did it do the
work?" are two different questions and a handler call could not tell them apart.
And `apply` is the one endpoint in this feature that writes to files on disk —
what it passes on, and what it refuses to do on its own, is the whole safety
story.

The network is stubbed everywhere. A test that reached musicbrainz.org would be
rate-limited, slow and dependent on someone else's data.
"""

import time
from dataclasses import dataclass, field

import pytest

ALBUM_HASH = "bfe300e966a1b2c3"


@dataclass
class FakeAlbum:
    title: str = "The Album"
    og_title: str = "The Album"
    albumartists: list = field(default_factory=lambda: [{"name": "The Band"}])


@dataclass
class FakeEntry:
    album: FakeAlbum


@dataclass
class FakeTrack:
    trackhash: str
    filepath: str
    title: str
    duration: int
    track: int = 1
    disc: int = 1


@dataclass
class FakeRemote:
    title: str
    position: int
    disc: int = 1
    length: int = 0


@pytest.fixture()
def metadata_api(api_client, monkeypatch):
    """An admin talking to a real /metadata blueprint, with no network behind it."""
    import aivinnet.api.metadata as metadata_module
    from aivinnet.lib import mbjobs

    monkeypatch.setattr("aivinnet.api.auth.current_user", {"roles": ["admin"]})
    mbjobs.reset_for_tests()

    api = api_client("aivinnet.api.metadata")
    return api, metadata_module


def await_job(api, job_id: str, timeout: float = 5.0) -> dict:
    """Poll a job the way the client does, and fail loudly on a stuck slot."""
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        res = api.get(f"/metadata/job/{job_id}")
        assert res.status_code == 200, res.json
        if res.json["state"] != "running":
            return res.json
        time.sleep(0.02)

    pytest.fail(f"job {job_id} never finished")


def stub_album(monkeypatch, module, tracks: list[FakeTrack]):
    monkeypatch.setattr(module.AlbumStore, "albummap", {ALBUM_HASH: FakeEntry(FakeAlbum())})
    monkeypatch.setattr(module.TrackStore, "get_tracks_by_albumhash", staticmethod(lambda _hash, **_kw: list(tracks)))


class TestTrackCandidates:
    def test_short_busy_response_retries_once_then_reports_an_outage(self, metadata_api, monkeypatch):
        from types import SimpleNamespace

        from aivinnet.lib import mbrelease

        api, _ = metadata_api
        calls = []
        delays = []

        def busy(*args, **kwargs):
            calls.append(kwargs["params"]["query"])
            return SimpleNamespace(status_code=503, headers={"Retry-After": "1"})

        monkeypatch.setattr(mbrelease, "time", SimpleNamespace(sleep=delays.append))
        monkeypatch.setattr(mbrelease, "mb_throttle", lambda: None)
        monkeypatch.setattr(mbrelease.requests, "get", busy)
        res = api.post("/metadata/track/candidates", json={"title": "Song", "artist": "Artist"})
        done = await_job(api, res.json["job"])
        assert done["state"] == "error"
        assert "503" in done["error"]
        assert calls == ['recording:"Song" AND artist:"Artist"'] * 2
        assert delays == [1]

    def test_returns_a_lookup_job_without_needing_a_library_album(self, metadata_api, monkeypatch):
        api, module = metadata_api
        queries = []
        monkeypatch.setattr(module, "search_recordings", lambda *args: queries.append(args) or [{"title": "Song"}])
        res = api.post("/metadata/track/candidates", json={"title": " Song "})
        assert res.status_code == 200
        assert await_job(api, res.json["job"])["result"] == {"candidates": [{"title": "Song"}]}
        assert queries == [("Song", "")]

    def test_empty_title_rejected_before_starting_a_job(self, metadata_api):
        api, _ = metadata_api
        assert api.post("/metadata/track/candidates", json={"title": "   "}).status_code == 422


class TestCandidates:
    def test_the_search_happens_off_the_request(self, metadata_api, monkeypatch):
        api, module = metadata_api
        stub_album(monkeypatch, module, [])

        started = []
        monkeypatch.setattr(
            module,
            "search_releases",
            lambda title, artist, *a, **k: (started.append((title, artist)), [_candidate()])[1],
        )

        res = api.post("/metadata/album/candidates", json={"albumhash": ALBUM_HASH})

        # The handler answers with an id, not with the answer.
        assert res.status_code == 200
        assert "job" in res.json
        assert "candidates" not in res.json

        done = await_job(api, res.json["job"])
        assert done["state"] == "done"
        assert done["result"]["candidates"][0]["title"] == "The Album"
        assert started == [("The Album", "The Band")]

    def test_an_unknown_album_is_refused_before_any_lookup(self, metadata_api, monkeypatch):
        api, module = metadata_api
        monkeypatch.setattr(module.AlbumStore, "albummap", {})

        calls = []
        monkeypatch.setattr(module, "search_releases", lambda *a, **k: calls.append(1) or [])

        res = api.post("/metadata/album/candidates", json={"albumhash": ALBUM_HASH})

        assert res.status_code == 404
        assert calls == [], "a missing album still went out to the network"


def _candidate():
    from aivinnet.lib.mbrelease import ReleaseCandidate

    return ReleaseCandidate(
        mbid="rel-1",
        title="The Album",
        artist="The Band",
        date="1999-01-01",
        country="DE",
        format="1xCD",
        track_count=3,
        score=100,
    )


class TestPreview:
    def test_it_lines_the_two_lists_up_and_writes_nothing(self, metadata_api, monkeypatch):
        api, module = metadata_api
        stub_album(
            monkeypatch,
            module,
            [
                # The reported shape: placeholder titles, every file "track 1".
                FakeTrack("h1", "/m/01.mp3", "Track 01", 180),
                FakeTrack("h2", "/m/02.mp3", "Track 02", 240),
            ],
        )
        monkeypatch.setattr(
            module,
            "fetch_release_tracks",
            lambda mbid: [FakeRemote("Opening", 1, length=181_000), FakeRemote("Closing", 2, length=240_000)],
        )
        writes = []
        monkeypatch.setattr(module, "edit_track_tags_by_filepath", lambda *a, **k: writes.append(1))

        res = api.post("/metadata/album/preview", json={"albumhash": ALBUM_HASH, "mbid": "rel-1"})
        done = await_job(api, res.json["job"])

        rows = done["result"]["rows"]
        assert [(r["current"]["title"], r["proposed"]["title"]) for r in rows] == [
            ("Track 01", "Opening"),
            ("Track 02", "Closing"),
        ]
        assert [r["proposed"]["track"] for r in rows] == [1, 2]
        assert done["result"]["summary"]["confident"] == 2
        # The whole point of a preview.
        assert writes == [], "the preview wrote to the library"

    def test_it_says_when_the_order_came_from_the_file_names(self, metadata_api, monkeypatch):
        api, module = metadata_api
        stub_album(
            monkeypatch,
            module,
            [FakeTrack("h1", "/m/01.mp3", "a", 180), FakeTrack("h2", "/m/02.mp3", "b", 240)],
        )
        monkeypatch.setattr(
            module,
            "fetch_release_tracks",
            lambda mbid: [FakeRemote("One", 1, length=180_000), FakeRemote("Two", 2, length=240_000)],
        )

        res = api.post("/metadata/album/preview", json={"albumhash": ALBUM_HASH, "mbid": "rel-1"})
        done = await_job(api, res.json["job"])

        # Both files say "track 1", so the order is a guess from the paths and
        # the person deserves to be told before they confirm anything.
        assert done["result"]["summary"]["ordered_by_filepath"] is True

    def test_a_missing_local_track_does_not_shift_the_titles(self, metadata_api, monkeypatch):
        api, module = metadata_api
        stub_album(
            monkeypatch,
            module,
            [FakeTrack("h1", "/m/01.mp3", "a", 180), FakeTrack("h2", "/m/02.mp3", "b", 300)],
        )
        monkeypatch.setattr(
            module,
            "fetch_release_tracks",
            lambda mbid: [
                FakeRemote("One", 1, length=180_000),
                FakeRemote("Two", 2, length=120_000),
                FakeRemote("Three", 3, length=300_000),
            ],
        )

        res = api.post("/metadata/album/preview", json={"albumhash": ALBUM_HASH, "mbid": "rel-1"})
        done = await_job(api, res.json["job"])

        pairs = [(r["current"], r["proposed"]) for r in done["result"]["rows"]]
        matched = [(c["title"], p["title"]) for c, p in pairs if c and p]
        # "b" is the release's THIRD track, not its second.
        assert matched == [("a", "One"), ("b", "Three")]
        assert done["result"]["summary"]["unmatched_remote"] == 1

    def test_a_release_without_a_track_list_says_so(self, metadata_api, monkeypatch):
        api, module = metadata_api
        stub_album(monkeypatch, module, [FakeTrack("h1", "/m/01.mp3", "a", 180)])
        monkeypatch.setattr(module, "fetch_release_tracks", lambda mbid: [])

        res = api.post("/metadata/album/preview", json={"albumhash": ALBUM_HASH, "mbid": "rel-1"})
        done = await_job(api, res.json["job"])

        assert done["result"]["rows"] == []
        assert "error" in done["result"]


class TestApply:
    def test_it_writes_exactly_what_was_confirmed(self, metadata_api, monkeypatch):
        api, module = metadata_api

        calls = []

        def fake_edit(filepath, fields, batch=None):
            calls.append((filepath, dict(fields)))
            return type("T", (), {"trackhash": "new-hash"})()

        monkeypatch.setattr(module, "edit_track_tags_by_filepath", fake_edit)
        looked_up = []
        monkeypatch.setattr(module, "fetch_release_tracks", lambda *a, **k: looked_up.append(1) or [])
        monkeypatch.setattr(module, "search_releases", lambda *a, **k: looked_up.append(1) or [])

        res = api.post(
            "/metadata/album/apply",
            json={"changes": [{"filepath": "/m/01.mp3", "title": "Opening", "track": 1}]},
        )
        done = await_job(api, res.json["job"])

        assert calls == [("/m/01.mp3", {"title": "Opening", "track": 1})]
        # ⚠️ No second lookup. What the person confirmed is what gets written —
        # a fresh request here could answer differently than the preview did.
        assert looked_up == [], "apply went back to the network"
        assert done["result"]["applied"] == [{"filepath": "/m/01.mp3", "new_trackhash": "new-hash"}]

    def test_every_file_gets_its_own_title_even_when_they_share_a_hash(self, metadata_api, monkeypatch):
        """THE regression, and it is the case this feature exists for.

        A trackhash is `create_hash(title, album, *artists)`, so an album whose
        files all say "Track 1" has exactly ONE of them. Addressed by hash, the
        batch would hand N titles to `TrackGroup.get_best()` and let it decide
        which file receives which — silently, and with the files rewritten.
        """
        api, module = metadata_api

        written = {}

        def fake_edit(filepath, fields, batch=None):
            written[filepath] = fields["title"]
            return type("T", (), {"trackhash": "h"})()

        monkeypatch.setattr(module, "edit_track_tags_by_filepath", fake_edit)

        res = api.post(
            "/metadata/album/apply",
            json={
                "changes": [
                    {"filepath": "/m/01.mp3", "title": "Maintheme"},
                    {"filepath": "/m/02.mp3", "title": "Game Won"},
                    {"filepath": "/m/03.mp3", "title": "Game Lost"},
                ]
            },
        )
        await_job(api, res.json["job"])

        assert written == {
            "/m/01.mp3": "Maintheme",
            "/m/02.mp3": "Game Won",
            "/m/03.mp3": "Game Lost",
        }

    def test_one_bad_track_does_not_stop_the_others(self, metadata_api, monkeypatch):
        api, module = metadata_api
        from aivinnet.lib.track_edit import TrackEditError

        def fake_edit(filepath, fields, batch=None):
            if filepath == "/m/bad.mp3":
                raise TrackEditError("file is read-only")
            return type("T", (), {"trackhash": "h"})()

        monkeypatch.setattr(module, "edit_track_tags_by_filepath", fake_edit)

        res = api.post(
            "/metadata/album/apply",
            json={
                "changes": [
                    {"filepath": "/m/01.mp3", "track": 1},
                    {"filepath": "/m/bad.mp3", "track": 2},
                    {"filepath": "/m/03.mp3", "track": 3},
                ]
            },
        )
        done = await_job(api, res.json["job"])

        assert [a["filepath"] for a in done["result"]["applied"]] == ["/m/01.mp3", "/m/03.mp3"]
        assert done["result"]["failed"] == [{"filepath": "/m/bad.mp3", "error": "file is read-only"}]

    def test_an_empty_change_set_is_refused(self, metadata_api, monkeypatch):
        api, module = metadata_api
        calls = []
        monkeypatch.setattr(module, "edit_track_tags_by_filepath", lambda *a, **k: calls.append(1))

        res = api.post("/metadata/album/apply", json={"changes": []})

        assert res.status_code == 400
        assert calls == []

    def test_a_change_with_no_fields_writes_nothing(self, metadata_api, monkeypatch):
        """A row the person unticked everything on must not open the file."""
        api, module = metadata_api
        calls = []
        monkeypatch.setattr(module, "edit_track_tags_by_filepath", lambda *a, **k: calls.append(1))

        res = api.post("/metadata/album/apply", json={"changes": [{"filepath": "/m/01.mp3"}]})
        done = await_job(api, res.json["job"])

        assert calls == []
        assert done["result"] == {"applied": [], "failed": []}

    def test_a_second_apply_is_refused_while_one_is_running(self, metadata_api, monkeypatch):
        """Two applies are not a slower one — they interleave inside the stores."""
        api, module = metadata_api
        import threading

        release = threading.Event()
        monkeypatch.setattr(
            module,
            "edit_track_tags_by_filepath",
            lambda filepath, fields, batch=None: release.wait(5) or type("T", (), {"trackhash": "h"})(),
        )

        first = api.post("/metadata/album/apply", json={"changes": [{"filepath": "/m/01.mp3", "track": 1}]})
        assert first.status_code == 200

        second = api.post("/metadata/album/apply", json={"changes": [{"filepath": "/m/02.mp3", "track": 2}]})
        assert second.status_code == 409

        release.set()
        await_job(api, first.json["job"])

        # And the claim is released afterwards, or nothing ever runs again.
        third = api.post("/metadata/album/apply", json={"changes": [{"filepath": "/m/03.mp3", "track": 3}]})
        assert third.status_code == 200
        await_job(api, third.json["job"])


class TestJobs:
    def test_an_unknown_job_is_a_404(self, metadata_api):
        api, _ = metadata_api

        assert api.get("/metadata/job/nope").status_code == 404

    def test_a_worker_that_raises_reports_an_error_instead_of_running_forever(self, metadata_api, monkeypatch):
        api, module = metadata_api
        stub_album(monkeypatch, module, [])

        def boom(*a, **k):
            raise RuntimeError("musicbrainz said no")

        monkeypatch.setattr(module, "search_releases", boom)

        res = api.post("/metadata/album/candidates", json={"albumhash": ALBUM_HASH})
        done = await_job(api, res.json["job"])

        # Without the catch in mbjobs.run the slot would say "running" forever
        # and the client would poll a dead job.
        assert done["state"] == "error"
        assert "musicbrainz said no" in done["error"]


class TestFilenameSource:
    """The source that repairs an album MusicBrainz has never heard of.

    Verified against the real library first: "The Guild 2" answers ZERO
    MusicBrainz candidates under either of its names, while its file names hold
    every title. Without this source the feature would not touch the album it
    was asked for.
    """

    def test_it_proposes_what_the_file_names_say(self, metadata_api, monkeypatch):
        api, module = metadata_api
        stub_album(
            monkeypatch,
            module,
            [
                FakeTrack("h1", "/m/The Guild 2/02. Game Won.mp3", "02", 67),
                FakeTrack("h2", "/m/The Guild 2/68. Night Woods1.mp3", "68", 181),
            ],
        )
        looked_up = []
        monkeypatch.setattr(module, "fetch_release_tracks", lambda *a, **k: looked_up.append(1) or [])

        res = api.post("/metadata/album/preview", json={"albumhash": ALBUM_HASH, "source": "filenames"})
        done = await_job(api, res.json["job"])

        rows = done["result"]["rows"]
        assert [(r["current"]["title"], r["proposed"]["title"], r["proposed"]["track"]) for r in rows] == [
            ("02", "Game Won", 2),
            ("68", "Night Woods1", 68),
        ]
        assert looked_up == [], "the filename source went to the network"

    def test_a_file_that_says_nothing_gets_no_proposal(self, metadata_api, monkeypatch):
        api, module = metadata_api
        stub_album(monkeypatch, module, [FakeTrack("h1", "/m/A/Just A Song.mp3", "Just A Song", 100)])

        res = api.post("/metadata/album/preview", json={"albumhash": ALBUM_HASH, "source": "filenames"})
        done = await_job(api, res.json["job"])

        row = done["result"]["rows"][0]
        # The name carries a title but no number, so only one half is proposed.
        assert row["proposed"]["title"] == "Just A Song"
        assert row["proposed"]["track"] is None

    def test_it_never_claims_confidence(self, metadata_api, monkeypatch):
        api, module = metadata_api
        stub_album(monkeypatch, module, [FakeTrack("h1", "/m/A/01 - Opening.mp3", "1", 100)])

        res = api.post("/metadata/album/preview", json={"albumhash": ALBUM_HASH, "source": "filenames"})
        done = await_job(api, res.json["job"])

        # A duration match is evidence about identity; a file name is evidence
        # about whoever typed it. Only the first may say "confident".
        assert done["result"]["rows"][0]["confident"] is False
        assert done["result"]["summary"]["confident"] == 0


class TestPreviewSourceValidation:
    def test_a_musicbrainz_preview_without_a_release_is_refused(self, metadata_api, monkeypatch):
        api, module = metadata_api
        stub_album(monkeypatch, module, [])
        calls = []
        monkeypatch.setattr(module, "fetch_release_tracks", lambda *a, **k: calls.append(1) or [])

        res = api.post("/metadata/album/preview", json={"albumhash": ALBUM_HASH})

        assert res.status_code == 400
        assert calls == []

    def test_an_unknown_source_is_refused(self, metadata_api, monkeypatch):
        api, module = metadata_api
        stub_album(monkeypatch, module, [])

        res = api.post("/metadata/album/preview", json={"albumhash": ALBUM_HASH, "source": "wishful thinking"})

        assert res.status_code == 400

    def test_the_file_name_source_warns_about_the_order_only_when_it_is_true(self, metadata_api, monkeypatch):
        """It used to be a constant True: the dialog warned on every album."""
        api, module = metadata_api

        def ordered(tracks):
            stub_album(monkeypatch, module, tracks)
            res = api.post("/metadata/album/preview", json={"albumhash": ALBUM_HASH, "source": "filenames"})
            return await_job(api, res.json["job"])["result"]["summary"]["ordered_by_filepath"]

        numbered = [
            FakeTrack("h1", "/m/A/01. A.mp3", "A", 60, track=1),
            FakeTrack("h2", "/m/A/02. B.mp3", "B", 60, track=2),
        ]
        all_one = [
            FakeTrack("h1", "/m/A/01. A.mp3", "1", 60, track=1),
            FakeTrack("h2", "/m/A/02. B.mp3", "1", 60, track=1),
        ]

        assert ordered(numbered) is False
        assert ordered(all_one) is True

    def test_the_tags_source_is_accepted(self, metadata_api, monkeypatch):
        api, module = metadata_api
        stub_album(monkeypatch, module, [])

        res = api.post("/metadata/album/preview", json={"albumhash": ALBUM_HASH, "source": "tags"})

        assert res.status_code == 200


class TestFileNames:
    """#144: the preview says what each file will be CALLED, and apply renames it.

    The name is worked out on the server from the values a row ends up with, so
    what the preview shows is what the file gets. apply then takes the confirmed
    name rather than working it out again.
    """

    def test_the_preview_names_each_file_after_its_new_tags(self, metadata_api, monkeypatch):
        api, module = metadata_api
        stub_album(
            monkeypatch,
            module,
            [
                FakeTrack("h1", "/m/The Guild 2/02. Game Won.mp3", "02", 67),
                FakeTrack("h2", "/m/The Guild 2/68. Night Woods1.mp3", "68", 181),
            ],
        )

        res = api.post("/metadata/album/preview", json={"albumhash": ALBUM_HASH, "source": "filenames"})
        rows = await_job(api, res.json["job"])["result"]["rows"]

        assert [r["filename"] for r in rows] == [
            {"current": "02. Game Won.mp3", "proposed": "02 - Game Won.mp3", "status": "rename"},
            {"current": "68. Night Woods1.mp3", "proposed": "68 - Night Woods1.mp3", "status": "rename"},
        ]

    def test_the_tags_source_names_every_file_and_changes_no_tag(self, metadata_api, monkeypatch):
        api, module = metadata_api
        stub_album(
            monkeypatch,
            module,
            [
                FakeTrack("h1", "/m/A/track1.mp3", "Night Woods", 181, track=68),
                FakeTrack("h2", "/m/A/02 - Already Right.mp3", "Already Right", 60, track=2),
            ],
        )
        looked_up = []
        monkeypatch.setattr(module, "fetch_release_tracks", lambda *a, **k: looked_up.append(1) or [])

        res = api.post("/metadata/album/preview", json={"albumhash": ALBUM_HASH, "source": "tags"})
        rows = await_job(api, res.json["job"])["result"]["rows"]
        by_file = {r["current"]["filepath"]: r for r in rows}

        assert [r["proposed"] for r in rows] == [None, None]
        assert by_file["/m/A/track1.mp3"]["filename"]["proposed"] == "68 - Night Woods.mp3"
        assert by_file["/m/A/track1.mp3"]["filename"]["status"] == "rename"
        assert by_file["/m/A/02 - Already Right.mp3"]["filename"]["status"] == "unchanged"
        assert looked_up == []

    def test_a_row_without_a_proposal_keeps_its_name(self, metadata_api, monkeypatch):
        api, module = metadata_api
        stub_album(
            monkeypatch,
            module,
            [
                FakeTrack("h1", "/m/A/a.mp3", "Opening", 100, track=1),
                FakeTrack("h2", "/m/A/b.mp3", "Bonus", 50, track=2),
            ],
        )
        monkeypatch.setattr(
            module, "fetch_release_tracks", lambda *_a, **_k: [FakeRemote("The Opening", 1, length=100_000)]
        )

        res = api.post("/metadata/album/preview", json={"albumhash": ALBUM_HASH, "mbid": "x"})
        rows = await_job(api, res.json["job"])["result"]["rows"]
        by_file = {r["current"]["filepath"]: r["filename"] for r in rows if r["current"]}

        assert by_file["/m/A/a.mp3"]["proposed"] == "01 - The Opening.mp3"
        assert by_file["/m/A/b.mp3"] == {"current": "b.mp3", "proposed": "b.mp3", "status": "unchanged"}

    def test_apply_renames_after_the_tags_with_the_confirmed_names(self, metadata_api, monkeypatch):
        api, module = metadata_api
        order = []

        def fake_edit(filepath, fields, batch=None):
            order.append(("tags", filepath))
            return type("T", (), {"trackhash": "new-hash"})()

        def fake_rename(moves):
            order.append(("rename", list(moves)))
            return [{"filepath": p, "new_filepath": f"/m/{n}"} for p, n in moves], []

        monkeypatch.setattr(module, "edit_track_tags_by_filepath", fake_edit)
        monkeypatch.setattr(module, "rename_files", fake_rename)

        res = api.post(
            "/metadata/album/apply",
            json={
                "changes": [
                    {"filepath": "/m/01.mp3", "title": "Opening", "filename": "01 - Opening.mp3"},
                    # A rename alone: no tag is touched.
                    {"filepath": "/m/02.mp3", "filename": "02 - Second.mp3"},
                ]
            },
        )
        done = await_job(api, res.json["job"])

        assert order == [
            ("tags", "/m/01.mp3"),
            ("rename", [("/m/01.mp3", "01 - Opening.mp3"), ("/m/02.mp3", "02 - Second.mp3")]),
        ]
        assert done["result"]["applied"] == [
            {"filepath": "/m/01.mp3", "new_trackhash": "new-hash", "new_filepath": "/m/01 - Opening.mp3"},
            {"filepath": "/m/02.mp3", "new_filepath": "/m/02 - Second.mp3"},
        ]

    def test_a_file_whose_tags_failed_is_not_renamed(self, metadata_api, monkeypatch):
        """The name was worked out from tags that never reached the file."""
        api, module = metadata_api
        from aivinnet.lib.track_edit import TrackEditError

        def fake_edit(filepath, fields, batch=None):
            raise TrackEditError("file is read-only")

        renamed = []
        monkeypatch.setattr(module, "edit_track_tags_by_filepath", fake_edit)
        monkeypatch.setattr(module, "rename_files", lambda moves: renamed.extend(moves) or ([], []))

        res = api.post(
            "/metadata/album/apply",
            json={"changes": [{"filepath": "/m/01.mp3", "title": "Opening", "filename": "01 - Opening.mp3"}]},
        )
        done = await_job(api, res.json["job"])

        assert renamed == []
        assert done["result"]["failed"] == [{"filepath": "/m/01.mp3", "error": "file is read-only"}]

    def test_the_rename_is_real_end_to_end(self, metadata_api, monkeypatch, tmp_path):
        """Through the real track_rename and a real file: the one test here that moves bytes."""
        api, _module = metadata_api
        import aivinnet.lib.track_rename as track_rename

        audio = tmp_path / "68. Night Woods1.mp3"
        audio.write_bytes(b"ID3")
        (tmp_path / "68. Night Woods1.lrc").write_text("[00:01.00] la")

        # POSIX, as the library stores it on every platform.
        track = type("T", (), {"filepath": audio.as_posix(), "trackhash": "h"})()
        monkeypatch.setattr(track_rename.TrackStore, "get_flat_list", staticmethod(lambda: [track]))
        monkeypatch.setattr(track_rename.TrackTable, "update_filepath", staticmethod(lambda old, new: 1))
        monkeypatch.setattr(track_rename.FolderStore, "move_filepath", staticmethod(lambda *a: None))

        res = api.post(
            "/metadata/album/apply",
            json={"changes": [{"filepath": audio.as_posix(), "filename": "68 - Night Woods1.mp3"}]},
        )
        done = await_job(api, res.json["job"])

        assert done["result"]["failed"] == []
        assert sorted(p.name for p in tmp_path.iterdir()) == ["68 - Night Woods1.lrc", "68 - Night Woods1.mp3"]
        # The Track object itself follows the file.
        assert track.filepath == (tmp_path / "68 - Night Woods1.mp3").as_posix()

    def test_the_whole_album_decides_the_disc_prefix_and_the_number_width(self, metadata_api, monkeypatch):
        """Decided over the album's FINAL values, not per row and not from the old tags."""
        api, module = metadata_api
        stub_album(
            monkeypatch,
            module,
            [
                FakeTrack("h1", "/m/A/a.mp3", "Intro", 60, track=1, disc=1),
                FakeTrack("h2", "/m/A/b.mp3", "Outro", 60, track=120, disc=2),
            ],
        )

        res = api.post("/metadata/album/preview", json={"albumhash": ALBUM_HASH, "source": "tags"})
        rows = await_job(api, res.json["job"])["result"]["rows"]

        assert [r["filename"]["proposed"] for r in rows] == ["1-001 - Intro.mp3", "2-120 - Outro.mp3"]

    def test_a_source_without_discs_keeps_the_discs_the_tags_have(self, metadata_api, monkeypatch):
        api, module = metadata_api
        stub_album(
            monkeypatch,
            module,
            [
                FakeTrack("h1", "/m/A/01. Intro.mp3", "x", 60, track=1, disc=1),
                FakeTrack("h2", "/m/A/02. Outro.mp3", "y", 60, track=1, disc=2),
            ],
        )

        # The file names carry no disc, so every row keeps its CURRENT disc —
        # and the current tags still say two discs.
        res = api.post("/metadata/album/preview", json={"albumhash": ALBUM_HASH, "source": "filenames"})
        rows = await_job(api, res.json["job"])["result"]["rows"]
        assert [r["filename"]["proposed"] for r in rows] == ["1-01 - Intro.mp3", "2-02 - Outro.mp3"]


def test_the_local_list_has_a_row_per_file_even_when_they_share_a_hash(metadata_api, monkeypatch):
    """Through the REAL TrackStore lookup: the stub above hides its dedupe, and
    that dedupe showed one row for an album of twenty "Track 1" rips."""
    from types import SimpleNamespace

    _, module = metadata_api
    files = [
        SimpleNamespace(
            albumhash=ALBUM_HASH,
            trackhash="samehash00000000",
            filepath=f"/music/album/{n:02d}.flac",
            title="Track 1",
            track=n,
            disc=1,
            duration=180,
            bitrate=900,
        )
        for n in range(1, 4)
    ]
    monkeypatch.setattr(module.TrackStore, "trackhashmap", {"samehash00000000": SimpleNamespace(tracks=files)})

    rows = module._local_tracks(ALBUM_HASH)

    assert sorted(r.filepath for r in rows) == [f.filepath for f in files]


class TestStop:
    """A stop ends an apply between files and says what is left (#296)."""

    def test_the_apply_stops_between_files_and_reports_the_rest(self, metadata_api, monkeypatch):
        from aivinnet.utils.shutdown import LibraryWriters

        api, module = metadata_api
        writers = LibraryWriters()
        monkeypatch.setattr(module, "WRITERS", writers)
        written = []

        def fake_edit(filepath, fields, batch=None):
            written.append(filepath)
            writers.request_stop()  # the stop arrives while the first file is written
            return type("T", (), {"trackhash": "h"})()

        monkeypatch.setattr(module, "edit_track_tags_by_filepath", fake_edit)

        res = api.post(
            "/metadata/album/apply",
            json={"changes": [{"filepath": f"/m/0{i}.mp3", "track": i} for i in (1, 2, 3)]},
        )
        done = await_job(api, res.json["job"])

        assert written == ["/m/01.mp3"], "a file was started after the stop"
        assert [a["filepath"] for a in done["result"]["applied"]] == ["/m/01.mp3"]
        assert [f["filepath"] for f in done["result"]["failed"]] == ["/m/02.mp3", "/m/03.mp3"]
        assert all("stopped" in f["error"] for f in done["result"]["failed"])

    def test_each_file_is_written_inside_the_writers_hold(self, metadata_api, monkeypatch):
        from aivinnet.utils.shutdown import LibraryWriters

        api, module = metadata_api
        writers = LibraryWriters()
        monkeypatch.setattr(module, "WRITERS", writers)
        idle_during_write = []

        def fake_edit(filepath, fields, batch=None):
            idle_during_write.append(writers.wait_idle(0))
            return type("T", (), {"trackhash": "h"})()

        monkeypatch.setattr(module, "edit_track_tags_by_filepath", fake_edit)

        res = api.post("/metadata/album/apply", json={"changes": [{"filepath": "/m/01.mp3", "track": 1}]})
        await_job(api, res.json["job"])

        assert idle_during_write == [False], "a stop would not wait for this file"
