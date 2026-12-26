"""Business rules: what may and may not be asserted about a spot."""

from fastapi.testclient import TestClient

from app.core.clock import iso_z
from app.main import create_app


def test_spots_start_unknown_and_come_from_the_site_file(api):
    spots = api.get("/spots")
    assert [spot["id"] for spot in spots] == [
        "A-01",
        "A-02",
        "A-03",
        "A-04",
        "B-01",
        "B-02",
        "B-03",
        "B-04",
    ]
    for spot in spots:
        assert (spot["status"], spot["statusReason"]) == ("UNKNOWN", "no_signal_yet")
        assert spot["source"] == "system"
        assert spot["occupiedSince"] is spot["observedSince"] is spot["availableSince"] is None
    assert (spots[0]["cameraId"], spots[4]["cameraId"]) == ("cam-01", "cam-02")


def test_vehicle_already_parked_has_no_arrival_time(api, vision, clock):
    now = iso_z(clock.now())
    vision.send(vision.spot("A-01", "OCCUPIED"))
    spot = api.spot("A-01")
    assert spot["status"] == "OCCUPIED"
    assert spot["arrivalKnown"] is False
    assert spot["occupiedSince"] is None
    assert spot["observedSince"] == now
    session = api.get("/sessions")["items"][0]
    assert (session["arrivalKnown"], session["durationSec"], session["origin"]) == (
        False,
        None,
        "live",
    )
    event = api.get("/events", spotId="A-01")["items"][0]
    assert event["type"] == "observed"
    assert "desconocida" in event["message"]


def test_observed_arrival_and_departure(api, vision, clock):
    vision.stay("A-03", "AVAILABLE", 5)
    arrival = clock.advance(1)
    clock.advance(3)
    vision.send(vision.spot("A-03", "OCCUPIED", since=iso_z(arrival), arrivalObserved=True))
    spot = api.spot("A-03")
    assert spot["occupiedSince"] == iso_z(arrival)
    assert spot["observedSince"] is None
    assert spot["arrivalKnown"] is True

    departure = clock.advance(2)
    clock.advance(5)
    vision.send(vision.spot("A-03", "AVAILABLE", since=iso_z(departure)))
    session = api.get("/sessions")["items"][0]
    assert session["endReason"] == "departure"
    assert session["endedAt"] == iso_z(departure)
    assert session["durationSec"] == (departure - arrival).total_seconds()
    spot = api.spot("A-03")
    assert (spot["status"], spot["sessionId"]) == ("AVAILABLE", None)
    assert spot["availableSince"] == iso_z(departure)
    kinds = [event["type"] for event in api.get("/events", spotId="A-03")["items"]]
    assert kinds == ["exit", "entry"]


def test_a_time_in_the_future_is_not_accepted(api, vision, clock):
    future = iso_z(clock.now().replace(hour=23))
    vision.send(vision.spot("A-01", "OCCUPIED", since=future, arrivalObserved=True))
    assert api.spot("A-01")["occupiedSince"] == iso_z(clock.now())


def test_signal_loss_means_unknown_and_never_available(api, vision, clock):
    vision.send(vision.spot("A-01", "OCCUPIED"), vision.spot("A-03", "AVAILABLE"))
    clock.advance(9)
    api.watchdog()
    assert api.spot("A-03")["status"] == "AVAILABLE"
    clock.advance(2)
    api.watchdog()
    for name in ("A-01", "A-03"):
        spot = api.spot(name)
        assert (spot["status"], spot["statusReason"]) == ("UNKNOWN", "stale_data")
        assert spot["availableSince"] is None
        assert spot["stateConfidence"] is None
    assert api.get("/health")["vision"]["connected"] is False
    assert api.get("/sessions", active=True)["total"] == 1  # the stay is still open
    assert api.spot("A-01")["sessionId"] is not None
    assert api.spot("B-01")["statusReason"] == "no_signal_yet"


def test_same_session_continues_when_signal_returns_occupied(api, vision, clock):
    vision.stay("A-01", "OCCUPIED", 3, arrivalObserved=True)
    before = api.spot("A-01")
    clock.advance(60)
    api.watchdog()
    # A restarted vision service no longer knows when the vehicle arrived.
    vision.send(vision.spot("A-01", "OCCUPIED"))
    after = api.spot("A-01")
    assert after["status"] == "OCCUPIED"
    assert after["sessionId"] == before["sessionId"]
    assert after["occupiedSince"] == before["occupiedSince"]
    assert api.get("/sessions")["total"] == 1


def test_free_after_signal_loss_closes_at_last_confirmation(api, vision, clock):
    start = clock.now()
    vision.stay("A-01", "OCCUPIED", 20, arrivalObserved=True)
    confirmed = clock.now()
    clock.advance(300)
    api.watchdog()
    vision.send(vision.spot("A-01", "AVAILABLE"))
    session = api.get("/sessions")["items"][0]
    assert session["endReason"] == "signal_lost"
    assert session["endedAt"] == iso_z(confirmed)
    assert session["durationSec"] == (confirmed - start).total_seconds()
    assert api.spot("A-01")["availableSince"] == iso_z(clock.now())
    assert api.get("/stats")["exits"] == 0  # nobody saw the departure


def test_unconfirmed_seconds_do_not_extend_the_session(api, vision, clock):
    vision.stay("A-01", "OCCUPIED", 4)
    confirmed = clock.now()
    clock.advance(2)
    vision.send(vision.spot("A-01", "OCCUPIED", statusReason="confirming"))
    clock.advance(60)
    api.watchdog()
    vision.send(vision.spot("A-01", "AVAILABLE"))
    assert api.get("/sessions")["items"][0]["endedAt"] == iso_z(confirmed)


def test_new_vehicle_seen_while_the_api_was_down_opens_another_session(api, vision, clock):
    vision.stay("A-01", "OCCUPIED", 5)
    confirmed = clock.now()
    arrival = clock.advance(100)
    clock.advance(10)
    vision.send(vision.spot("A-01", "OCCUPIED", since=iso_z(arrival), arrivalObserved=True))
    newest, oldest = api.get("/sessions")["items"]
    assert (oldest["endReason"], oldest["endedAt"]) == ("signal_lost", iso_z(confirmed))
    assert (newest["startedAt"], newest["endedAt"]) == (iso_z(arrival), None)


def test_occluded_spot_keeps_its_session(api, vision, clock):
    vision.stay("A-01", "OCCUPIED", 3)
    session = api.spot("A-01")["sessionId"]
    clock.advance(1)
    vision.send(vision.spot("A-01", "UNKNOWN", statusReason="occluded"))
    spot = api.spot("A-01")
    assert (spot["status"], spot["statusReason"], spot["sessionId"]) == (
        "UNKNOWN",
        "occluded",
        session,
    )


def test_manual_status_wins_but_the_observation_continues(api, client, vision, clock):
    vision.send(vision.spot("A-01", "AVAILABLE"))
    response = client.patch(
        "/api/v1/spots/A-01/status", json={"status": "RESERVED", "note": "Visita"}
    )
    assert response.status_code == 200
    assert (response.json()["status"], response.json()["source"]) == ("RESERVED", "manual")
    assert response.json()["statusReason"] == "manual"

    clock.advance(1)
    vision.send(vision.spot("A-01", "OCCUPIED", arrivalObserved=True))
    spot = api.spot("A-01")
    assert spot["status"] == "RESERVED"
    assert spot["sessionId"] is not None
    assert api.get("/sessions", active=True)["total"] == 1

    clock.advance(30)
    api.watchdog()
    assert api.spot("A-01")["status"] == "RESERVED"
    vision.send(vision.spot("A-01", "OCCUPIED"))
    spot = client.patch("/api/v1/spots/A-01/status", json={"status": "AUTO"}).json()
    assert (spot["status"], spot["source"], spot["statusReason"]) == ("OCCUPIED", "vision", None)
    messages = [e["message"] for e in api.get("/events", type="status_changed")["items"]]
    assert messages[1] == "A-01 marcado como reservado: Visita"


def test_manual_status_rejects_unknown_values(client):
    assert (
        client.patch("/api/v1/spots/A-01/status", json={"status": "AVAILABLE"}).status_code == 422
    )
    response = client.patch("/api/v1/spots/Z-99/status", json={"status": "BLOCKED"})
    assert (response.status_code, response.json()["detail"]) == (404, "No existe el espacio Z-99.")


def test_uncalibrated_spots_say_so(api, client, vision):
    polygon = [[0.1, 0.1], [0.3, 0.1], [0.3, 0.3], [0.1, 0.3]]
    client.put(
        "/api/v1/calibrations/cam-01", json={"spots": [{"spotId": "A-01", "polygon": polygon}]}
    )
    vision.send(vision.spot("A-01", "OCCUPIED"))
    assert api.spot("A-01")["status"] == "OCCUPIED"
    assert api.spot("A-02")["statusReason"] == "not_calibrated"
    assert api.spot("B-01")["statusReason"] == "no_signal_yet"


def test_state_survives_a_restart_and_expires(config, clock, client, vision, api):
    vision.stay("A-01", "OCCUPIED", 3, arrivalObserved=True)
    session = api.spot("A-01")["sessionId"]
    clock.advance(120)
    with TestClient(create_app(config, clock), base_url="http://127.0.0.1:8000") as restarted:
        spot = next(s for s in restarted.get("/api/v1/spots").json() if s["id"] == "A-01")
    assert (spot["status"], spot["statusReason"]) == ("UNKNOWN", "stale_data")
    assert spot["sessionId"] == session
