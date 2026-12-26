import pytest


def misparked(active: bool = True, **changes):
    return {
        "key": "misparked:A-01+A-02",
        "type": "MISPARKED",
        "spotIds": ["A-01", "A-02"],
        "reviewState": "possible",
        "confidence": 0.6,
        "active": active,
    } | changes


def test_signal_loss_and_recovery_leave_one_event_each(api, vision, clock):
    vision.send(vision.spot("A-01", "OCCUPIED"))
    for _ in range(3):
        clock.advance(11)
        api.watchdog()
    assert api.get("/events", type="signal_lost")["total"] == 1
    alert = api.get("/alerts", status="open")["items"][0]
    assert (alert["type"], alert["cameraId"], alert["confidence"]) == (
        "SIGNAL_LOST",
        "cam-01",
        None,
    )
    vision.send(vision.spot("A-01", "OCCUPIED"))
    vision.send(vision.spot("A-01", "OCCUPIED"))
    assert api.get("/events", type="signal_restored")["total"] == 1
    assert api.get("/alerts")["items"][0]["status"] == "resolved"


def test_camera_without_frames_is_lost_even_if_the_service_is_alive(api, vision, clock):
    frame = vision.status()["lastFrameAt"]
    vision.send(vision.spot("A-01", "OCCUPIED"))
    clock.advance(11)
    vision.send(
        vision.spot("A-01", "UNKNOWN", statusReason="camera_disconnected"),
        lastFrameAt=frame,
        error="La cámara dejó de enviar imagen.",
    )
    assert api.spot("A-01")["statusReason"] == "camera_disconnected"
    assert api.get("/health")["vision"]["connected"] is True
    assert api.get("/alerts", status="open")["items"][0]["type"] == "SIGNAL_LOST"


def test_stopping_on_purpose_is_not_an_alert(api, vision, clock):
    vision.send(vision.spot("A-01", "AVAILABLE"))
    clock.advance(1)
    vision.send(running=False, cameraId=None, source=None)
    assert api.spot("A-01")["status"] == "UNKNOWN"
    assert api.spot("A-01")["statusReason"] == "camera_disconnected"
    assert api.get("/events", type="signal_lost")["total"] == 1
    assert api.get("/alerts")["total"] == 0


def test_a_source_that_fails_is_an_alert(api, vision, clock):
    vision.send(vision.spot("A-01", "AVAILABLE"))
    clock.advance(1)
    vision.send(running=False, error="Terminó el video «prueba.mp4».")
    assert api.spot("A-01")["status"] == "UNKNOWN"
    assert api.get("/alerts", status="open")["total"] == 1


def test_changing_camera_releases_the_previous_one(api, vision):
    vision.send(vision.spot("A-01", "AVAILABLE"))
    vision.camera = "cam-02"
    vision.send(vision.spot("B-01", "OCCUPIED"))
    assert api.spot("A-01")["status"] == "UNKNOWN"
    assert api.spot("B-01")["status"] == "OCCUPIED"


def test_failed_camera_stops_being_a_problem_when_another_one_is_used(api, vision, clock):
    vision.send(vision.spot("A-01", "AVAILABLE"))
    vision.send(running=False, error="Terminó el video «prueba.mp4».")
    vision.send(running=False, error="Terminó el video «prueba.mp4».")
    assert api.get("/alerts", status="open")["total"] == 1
    vision.camera = "cam-02"
    vision.send(vision.spot("B-01", "OCCUPIED"))
    assert api.get("/alerts", status="open")["total"] == 0
    assert api.spot("A-01")["status"] == "UNKNOWN"


def test_alerts_are_not_duplicated(api, vision, clock):
    for confidence in (0.60, 0.61, 0.75):
        vision.send(alerts=[misparked(confidence=confidence)])
        clock.advance(1)
    page = api.get("/alerts")
    assert page["total"] == 1
    assert page["items"][0]["confidence"] == 0.75
    assert page["items"][0]["message"].startswith("Posible")
    assert api.get("/events", type="alert")["total"] == 1


@pytest.mark.parametrize("decision", ["dismissed", "confirmed", "resolved"])
def test_a_decision_stands_while_the_condition_lasts(api, client, vision, clock, decision):
    vision.send(alerts=[misparked()])
    alert = api.get("/alerts")["items"][0]
    response = client.patch(f"/api/v1/alerts/{alert['id']}", json={"status": decision})
    assert response.json()["status"] == decision
    clock.advance(5)
    vision.send(alerts=[misparked(confidence=0.95)])
    page = api.get("/alerts")
    assert (page["total"], page["items"][0]["status"]) == (1, decision)

    vision.send(alerts=[misparked(active=False)])
    vision.send(alerts=[misparked()])  # it happened again: this one is new
    assert [item["status"] for item in api.get("/alerts")["items"]].count("open") == 1
    assert api.get("/alerts")["total"] == 2


def test_dismissed_alert_does_not_reopen_after_a_signal_loss(api, client, vision, clock):
    vision.send(alerts=[misparked()])
    alert = api.get("/alerts")["items"][0]
    client.patch(f"/api/v1/alerts/{alert['id']}", json={"status": "dismissed"})
    clock.advance(600)
    api.watchdog()
    vision.send(alerts=[misparked()])
    assert api.get("/alerts", status="open")["total"] == 0


def test_condition_forgotten_by_a_restarted_service_expires(api, vision, clock):
    vision.send(alerts=[misparked()])
    for _ in range(20):
        clock.advance(1)
        vision.send(vision.spot("A-01", "OCCUPIED"))
        api.watchdog()
    assert api.get("/alerts")["items"][0]["status"] == "resolved"


def test_uncertain_geometry_is_worded_as_pending(api, vision):
    vision.send(alerts=[misparked(reviewState="pending_review")])
    alert = api.get("/alerts")["items"][0]
    assert alert["reviewState"] == "pending_review"
    assert "requiere revisión" in alert["message"]
