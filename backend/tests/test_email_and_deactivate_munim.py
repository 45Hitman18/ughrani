from collections.abc import Generator

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.config import settings
from app.db import Base, get_db
from app.main import app
from app.routes import login_rate_limiter
from app.services import email_service


@pytest.fixture()
def db_session() -> Generator[Session, None, None]:
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


def test_email_service_resend_and_production_forgot_password(
    db_session: Session, monkeypatch
) -> None:
    login_rate_limiter.reset()
    app.dependency_overrides[get_db] = lambda: db_session
    monkeypatch.setattr(settings, "app_env", "production")
    monkeypatch.setattr(settings, "cookie_secure", True)
    monkeypatch.setattr(settings, "email_provider", "auto")
    monkeypatch.setattr(settings, "resend_api_key", "re_test_key")
    monkeypatch.setattr(settings, "frontend_url", "https://ughrani.vercel.app")

    sent_payloads: list[dict] = []

    class FakeResp:
        status_code = 200
        text = '{"id":"email_123"}'

    def fake_post(url, headers=None, json=None, timeout=10.0):
        sent_payloads.append({"url": url, "headers": headers, "json": json})
        return FakeResp()

    monkeypatch.setattr(email_service.httpx, "post", fake_post)

    try:
        with TestClient(app, base_url="https://testserver") as client:
            r = client.post(
                "/auth/signup",
                json={
                    "business_name": "Kutch Looms",
                    "city": "Surat",
                    "full_name": "Owner",
                    "email": "prod-owner@example.com",
                    "password": "StrongPassword#1",
                },
            )
            assert r.status_code == 201

            forgot = client.post(
                "/auth/forgot-password",
                json={"email": "prod-owner@example.com"},
            )
            assert forgot.status_code == 200
            # In production, dev_reset_token must NOT be returned
            assert "dev_reset_token" not in forgot.json()
            assert len(sent_payloads) == 1
            assert sent_payloads[0]["url"] == "https://api.resend.com/emails"
            assert sent_payloads[0]["json"]["to"] == ["prod-owner@example.com"]
            assert "https://ughrani.vercel.app/login?mode=forgot&token=" in sent_payloads[0]["json"]["text"]
    finally:
        app.dependency_overrides.clear()


def test_deactivate_and_reactivate_munim_revokes_session(
    db_session: Session, monkeypatch
) -> None:
    login_rate_limiter.reset()
    app.dependency_overrides[get_db] = lambda: db_session
    monkeypatch.setattr(settings, "cookie_secure", True)

    try:
        with TestClient(app, base_url="https://testserver") as owner, TestClient(
            app, base_url="https://testserver"
        ) as munim, TestClient(app, base_url="https://testserver") as other_owner:
            # Business A owner + munim
            o = owner.post(
                "/auth/signup",
                json={
                    "business_name": "Biz A",
                    "city": "Surat",
                    "full_name": "Owner A",
                    "email": "ownera@example.com",
                    "password": "StrongPassword#1",
                },
            )
            assert o.status_code == 201
            owner_id = o.json()["id"]

            m = owner.post(
                "/users/munim",
                json={
                    "full_name": "Munim A",
                    "email": "munima@example.com",
                    "password": "MunimPassword#1",
                },
            )
            assert m.status_code == 201
            munim_id = m.json()["id"]

            # Munim logs in
            assert (
                munim.post(
                    "/auth/login",
                    json={"email": "munima@example.com", "password": "MunimPassword#1"},
                ).status_code
                == 200
            )
            assert munim.get("/auth/me").status_code == 200

            # Munim cannot deactivate anyone
            assert (
                munim.patch(f"/users/{owner_id}/status", json={"is_active": False}).status_code
                == 403
            )

            # Owner cannot deactivate themselves
            assert (
                owner.patch(f"/users/{owner_id}/status", json={"is_active": False}).status_code
                == 400
            )

            # Business B owner cannot deactivate Business A's munim
            other_owner.post(
                "/auth/signup",
                json={
                    "business_name": "Biz B",
                    "city": "Jetpur",
                    "full_name": "Owner B",
                    "email": "ownerb@example.com",
                    "password": "StrongPassword#2",
                },
            )
            assert (
                other_owner.patch(
                    f"/users/{munim_id}/status", json={"is_active": False}
                ).status_code
                == 404
            )

            # Owner deactivates munim -> active session immediately revoked
            deact = owner.patch(
                f"/users/{munim_id}/status",
                json={"is_active": False, "reason": "Left the firm"},
            )
            assert deact.status_code == 200
            assert deact.json()["is_active"] is False

            assert munim.get("/auth/me").status_code == 401
            assert (
                munim.post(
                    "/auth/login",
                    json={"email": "munima@example.com", "password": "MunimPassword#1"},
                ).status_code
                == 401
            )

            # Owner reactivates munim -> can log in again
            react = owner.patch(
                f"/users/{munim_id}/status",
                json={"is_active": True},
            )
            assert react.status_code == 200
            assert react.json()["is_active"] is True
            assert (
                munim.post(
                    "/auth/login",
                    json={"email": "munima@example.com", "password": "MunimPassword#1"},
                ).status_code
                == 200
            )
    finally:
        app.dependency_overrides.clear()
