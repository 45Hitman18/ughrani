from collections.abc import Generator
from datetime import date, timedelta

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.config import settings
from app.db import Base, get_db
from app.main import app
from app.models.base import today_ist
from app.routes import login_rate_limiter
from app.services.fy_utils import available_fys, current_fy, parse_fy_bounds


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


def test_fy_helpers():
    assert current_fy(date(2026, 4, 1)) == "2026-27"
    assert current_fy(date(2027, 3, 31)) == "2026-27"
    assert current_fy(date(2026, 3, 31)) == "2025-26"
    assert parse_fy_bounds("2026-27") == (date(2026, 4, 1), date(2027, 3, 31))
    assert parse_fy_bounds("2025-99") is None
    assert available_fys(date(2026, 12, 22), 3) == ["2026-27", "2025-26", "2024-25"]


def test_digest_broker_portal_fy_and_search(db_session: Session, monkeypatch):
    login_rate_limiter.reset()
    app.dependency_overrides[get_db] = lambda: db_session
    monkeypatch.setattr(settings, "cookie_secure", True)
    today = today_ist()

    try:
        with TestClient(app, base_url="https://testserver") as client:
            res = client.post(
                "/auth/signup",
                json={
                    "business_name": "Jetpur Prints",
                    "business_city": "Jetpur",
                    "full_name": "Owner",
                    "email": "digest@example.com",
                    "password": "StrongPassword#1",
                },
            )
            assert res.status_code == 201

            # Create 2 brokers and 2 buyers
            b1 = client.post(
                "/parties",
                json={
                    "name": "Dalal One",
                    "party_types": ["broker"],
                    "commission_bps": 200,
                },
            ).json()
            b2 = client.post(
                "/parties",
                json={
                    "name": "Dalal Two",
                    "party_types": ["broker"],
                    "commission_bps": 100,
                },
            ).json()
            buyer1 = client.post(
                "/parties",
                json={
                    "name": "Meenakshi Prints",
                    "party_types": ["buyer"],
                    "primary_broker_id": b1["id"],
                    "default_credit_days": 30,
                },
            ).json()
            buyer2 = client.post(
                "/parties",
                json={
                    "name": "Other Buyer",
                    "party_types": ["buyer"],
                    "primary_broker_id": b2["id"],
                    "default_credit_days": 30,
                },
            ).json()

            # Bill in FY 2025-26 (overdue) for broker 1
            bill_old = client.post(
                "/bills",
                json={
                    "bill_number": "FY25-001",
                    "bill_date": "2026-01-10",
                    "buyer_id": buyer1["id"],
                    "broker_id": b1["id"],
                    "amount_paise": 5000000,
                    "credit_days": 30,
                    "lr_number": "LR-FY25",
                },
            )
            assert bill_old.status_code == 201, bill_old.text

            # Bill in FY 2026-27 (overdue) for broker 1
            bill_new = client.post(
                "/bills",
                json={
                    "bill_number": "FY26-001",
                    "bill_date": (today - timedelta(days=45)).isoformat(),
                    "buyer_id": buyer1["id"],
                    "broker_id": b1["id"],
                    "amount_paise": 8000000,
                    "credit_days": 30,
                    "lr_number": "LR-FY26",
                    "override_warnings": True,
                    "override_reason": "Approved repeat order",
                },
            )
            assert bill_new.status_code == 201, bill_new.text

            # Bill for broker 2 (must NOT appear in broker 1 portal)
            bill_b2 = client.post(
                "/bills",
                json={
                    "bill_number": "B2-999",
                    "bill_date": (today - timedelta(days=40)).isoformat(),
                    "buyer_id": buyer2["id"],
                    "broker_id": b2["id"],
                    "amount_paise": 3000000,
                    "credit_days": 30,
                },
            )
            assert bill_b2.status_code == 201

            # Cheque due within 2 days
            chq = client.post(
                "/cheques",
                json={
                    "buyer_id": buyer1["id"],
                    "cheque_number": "778899",
                    "bank_name": "HDFC Bank",
                    "cheque_date": (today + timedelta(days=1)).isoformat(),
                    "amount_paise": 2500000,
                },
            )
            assert chq.status_code == 201, chq.text

            # --- 1. FY Filter ---
            bills_25 = client.get("/bills?fy=2025-26").json()
            assert [b["bill_number"] for b in bills_25] == ["FY25-001"]

            dash_25 = client.get("/dashboard?fy=2025-26").json()
            assert dash_25["totals"]["outstanding_paise"] == 5000000
            assert "2026-27" in dash_25["available_fys"]

            # --- 2. Morning Digest ---
            digest = client.get("/digest/morning")
            assert digest.status_code == 200, digest.text
            d_data = digest.json()
            assert len(d_data["cheques_due_soon"]) == 1
            assert d_data["cheques_due_soon"][0]["cheque_number"] == "778899"
            assert "Morning Digest" in d_data["text"]
            assert "Meenakshi Prints" in d_data["text"]

            # --- 3. Global Quick Search ---
            s_lr = client.get("/search?q=LR-FY26").json()
            assert [b["bill_number"] for b in s_lr["bills"]] == ["FY26-001"]
            s_chq = client.get("/search?q=778899").json()
            assert len(s_chq["cheques"]) == 1
            s_party = client.get("/search?q=Meenakshi").json()
            assert len(s_party["parties"]) == 1

            # --- 4. Broker Portal View (Scoped & Expiring) ---
            pl = client.post(f"/brokers/{b1['id']}/portal-links?expires_days=14")
            assert pl.status_code == 201, pl.text
            token = pl.json()["token"]
            link_id = pl.json()["id"]

            # Public read without cookie
            client.post("/auth/logout")
            pub = client.get(f"/public/broker-portal/{token}")
            assert pub.status_code == 200, pub.text
            p_data = pub.json()
            assert p_data["broker"]["name"] == "Dalal One"
            bill_nums = {b["bill_number"] for b in p_data["overdue_bills"] + p_data["open_bills"]}
            assert bill_nums == {"FY25-001", "FY26-001"}
            assert "B2-999" not in bill_nums

            # Revoke -> 410
            client.post(
                "/auth/login",
                json={"email": "digest@example.com", "password": "StrongPassword#1"},
            )
            assert client.post(f"/broker-portal-links/{link_id}/revoke").status_code == 200
            client.post("/auth/logout")
            assert client.get(f"/public/broker-portal/{token}").status_code == 410
    finally:
        app.dependency_overrides.clear()
