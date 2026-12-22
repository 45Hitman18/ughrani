from fastapi.testclient import TestClient

from app.main import app


def test_health_endpoint_connected(monkeypatch) -> None:
    monkeypatch.setattr("app.main.check_database", lambda: True)
    client = TestClient(app)

    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "connected"}


def test_health_endpoint_disconnected(monkeypatch) -> None:
    monkeypatch.setattr("app.main.check_database", lambda: False)
    client = TestClient(app)

    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "disconnected"}
