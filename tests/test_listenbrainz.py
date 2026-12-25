"""The pure rules of ListenBrainz scrobbling (#1134, lib/listenbrainz.py)."""

import pytest

from aivinnet.lib.listenbrainz import (
    TOKEN_PATTERN,
    ImportProgress,
    ends_the_run,
    import_progress,
    listen_of,
    listen_of_gone,
    outcome_of,
)


def listen(**overrides):
    values = {
        "artists": ["The Artist", "A Guest"],
        "title": "Blue",
        "album": "Blue Album",
        "duration": 201,
        "timestamp": 1790000000,
        "version": "2026.12.0",
    }
    return listen_of(**{**values, **overrides})


def test_a_listen_carries_what_listenbrainz_asks_for():
    assert listen() == {
        "listened_at": 1790000000,
        "track_metadata": {
            "artist_name": "The Artist, A Guest",
            "track_name": "Blue",
            "release_name": "Blue Album",
            "additional_info": {
                "artist_names": ["The Artist", "A Guest"],
                "duration_ms": 201000,
                "media_player": "AivinNet",
                "submission_client": "AivinNet",
                "submission_client_version": "2026.12.0",
            },
        },
    }


def test_no_album_is_left_out_not_sent_empty():
    assert "release_name" not in listen(album="")["track_metadata"]


@pytest.mark.parametrize("missing", [{"artists": []}, {"artists": [""]}, {"title": ""}])
def test_without_artist_or_title_there_is_nothing_to_send(missing):
    assert listen(**missing) is None


@pytest.mark.parametrize(
    "status, outcome",
    [
        (200, "sent"),
        (400, "bad listen"),
        (413, "bad listen"),
        (401, "bad token"),
        (403, "refused"),
        (422, "refused"),
        (302, "wait"),
        (408, "wait"),
        (429, "wait"),
        (500, "server error"),
        (503, "server error"),
    ],
)
def test_what_an_answer_means(status, outcome):
    assert outcome_of(status) == outcome


@pytest.mark.parametrize(
    "outcome, failures, ends",
    [
        ("sent", 0, False),
        ("bad listen", 0, False),
        ("refused", 1, False),
        ("refused", 3, True),
        ("server error", 2, False),
        ("server error", 3, True),
        ("wait", 0, True),
        ("bad token", 0, True),
    ],
)
def test_which_answer_ends_the_run(outcome, failures, ends):
    assert ends_the_run(outcome, failures) is ends


def test_a_token_as_listenbrainz_hands_it_out():
    assert TOKEN_PATTERN.fullmatch("0f8fad5b-d9cb-469f-a165-70867728950e")


@pytest.mark.parametrize("token", ["", "two words", "line\nbreak", "tökén", "x" * 201])
def test_what_could_not_go_into_a_header_is_no_token(token):
    assert not TOKEN_PATTERN.fullmatch(token)


class TestImportProgress:
    def test_kept_and_read_again(self):
        progress = ImportProgress(until=90, total=50, last_id=40, passed=20, sent=7)
        assert import_progress(progress.to_json()) == progress
        assert progress.percent == 40

    @pytest.mark.parametrize("data", [None, [], {}, {"until": 1}, {"until": "x", "total": 1}])
    def test_anything_else_starts_over(self, data):
        assert import_progress(data) is None

    def test_it_is_not_100_before_it_is_done(self):
        assert ImportProgress(until=9, total=9, passed=9).percent == 99
        assert ImportProgress(until=0, total=0).percent == 0
        assert ImportProgress(until=0, total=0, done=True).percent == 100


@pytest.mark.parametrize(
    "extra", [None, [], "x", {}, {"title": "Blue"}, {"title": "", "artists": ["A"]}, {"artists": "A"}]
)
def test_a_song_that_is_gone_needs_its_names(extra):
    assert listen_of_gone(extra, 300, 1790000000, "1") is None
