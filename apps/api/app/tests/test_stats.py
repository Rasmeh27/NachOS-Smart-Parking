from datetime import UTC, datetime
from zoneinfo import ZoneInfo

import pytest

from app.core.clock import iso_z
from app.services.stats import split_by_hour


def at(day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(2026, 3, day, hour, minute, tzinfo=UTC)


def test_hours_are_cut_in_local_time():
    pieces = list(split_by_hour(at(10, 3, 30), at(10, 5, 15), ZoneInfo("America/Santo_Domingo")))
    assert [(str(day), hour, seconds) for day, hour, seconds in pieces] == [
        ("2026-03-09", 23, 1800.0),
        ("2026-03-10", 0, 3600.0),
        ("2026-03-10", 1, 900.0),
    ]


def test_hours_keep_their_length_when_the_clock_changes():
    pieces = list(split_by_hour(at(8, 5), at(8, 9), ZoneInfo("America/New_York")))
    assert sum(seconds for *_, seconds in pieces) == 4 * 3600
    assert [hour for _, hour, _ in pieces] == [0, 1, 3, 4]


def test_empty_period_has_no_invented_numbers(api):
    stats = api.get("/stats")
    assert stats["occupancyPct"] is None
    assert stats["avgDurationSec"] is None
    assert (stats["entries"], stats["exits"], stats["activeSessions"]) == (0, 0, 0)
    assert [row["hour"] for row in stats["hourly"]] == list(range(24))
    assert {row["avgOccupied"] for row in stats["hourly"]} == {0}
    assert all(day["occupancyPct"] is None for day in stats["daily"])
    assert len(stats["turnover"]) == 8
    assert stats["origin"] == "live"


def test_entry_near_midnight_belongs_to_the_local_day(api, vision, clock):
    clock.set(at(11, 3, 30))  # 23:30 of the 10th in Santo Domingo
    vision.send(vision.spot("A-01", "AVAILABLE"))
    clock.advance(1)
    vision.send(vision.spot("A-01", "OCCUPIED", arrivalObserved=True))
    clock.advance(60)
    stats = api.get("/stats", **{"from": iso_z(at(10, 4)), "to": iso_z(at(12, 4))})
    assert [(row["date"], row["entries"]) for row in stats["daily"]] == [
        ("2026-03-10", 1),
        ("2026-03-11", 0),
    ]
    assert stats["hourly"][23]["entries"] == 1
    assert stats["hourly"][3]["entries"] == 0


def test_occupancy_is_measured_over_observed_time(api, vision, clock):
    vision.stay("A-01", "AVAILABLE", 10)
    arrival = clock.now()
    vision.stay("A-01", "OCCUPIED", 30, since=iso_z(arrival), arrivalObserved=True)
    clock.advance(3600)  # an hour without signal does not count at all
    api.watchdog()
    stats = api.get("/stats", zoneId="A")
    assert stats["occupancyPct"] == 75.0
    assert stats["byZone"] == [
        {"zoneId": "A", "entries": 1, "avgDurationSec": None, "occupancyPct": 75.0}
    ]
    assert stats["hourly"][10]["avgOccupied"] == 0.75
    assert stats["activeSessions"] == 1
    assert api.get("/stats", zoneId="B")["occupancyPct"] is None


def test_blind_gap_with_the_same_state_is_not_observed_time(api, vision, clock):
    first = iso_z(clock.now())
    vision.stay("A-01", "OCCUPIED", 10, since=first, arrivalObserved=True)
    clock.advance(1000)
    api.watchdog()
    vision.stay("A-01", "OCCUPIED", 10, since=first, arrivalObserved=True)
    departure = clock.now()
    vision.stay("A-01", "AVAILABLE", 20, since=iso_z(departure))
    assert api.get("/stats")["occupancyPct"] == 50.0


def test_only_complete_stays_have_an_average_duration(api, vision, clock):
    vision.stay("A-01", "OCCUPIED", 50)  # arrival unknown
    vision.send(vision.spot("A-01", "AVAILABLE"))
    vision.stay("A-02", "AVAILABLE", 1)
    vision.stay("A-02", "OCCUPIED", 20, arrivalObserved=True)
    vision.send(vision.spot("A-02", "AVAILABLE"))
    clock.advance(1)
    stats = api.get("/stats")
    assert (stats["entries"], stats["exits"]) == (1, 2)
    assert stats["avgDurationSec"] == 20.0
    turnover = {row["spotId"]: row for row in stats["turnover"]}
    assert (turnover["A-01"]["sessions"], turnover["A-01"]["avgDurationSec"]) == (1, None)
    assert (turnover["A-02"]["sessions"], turnover["A-02"]["avgDurationSec"]) == (1, 20.0)


@pytest.mark.parametrize(
    "period",
    [
        {"from": "2026-03-02T00:00:00Z", "to": "2026-03-01T00:00:00Z"},
        {"from": "2020-01-01T00:00:00Z", "to": "2026-03-01T00:00:00Z"},
        {"from": "ayer"},
    ],
)
def test_invalid_periods_are_rejected(client, period):
    response = client.get("/api/v1/stats", params=period)
    assert response.status_code == 422
    assert isinstance(response.json()["detail"], str)
