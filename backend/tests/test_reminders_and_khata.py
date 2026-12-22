from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.main import app
from app.models import AuditLog, FollowUp
from app.models.base import today_ist
from app.routes import login_rate_limiter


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


def test_whatsapp_reminder_languages_dispute_exclusion_log_and_khata_pdf(
    db_session: Session,
) -> None:
    login_rate_limiter.reset()
    app.dependency_overrides[get_db] = lambda: db_session
    today = today_ist()

    with TestClient(app, base_url="https://testserver") as client:
        assert client.post(
            "/auth/signup",
            json={
                "business_name": "શ્રી લક્ષ્મી Textiles",
                "city": "Surat",
                "full_name": "Owner",
                "email": "owner@wa.in",
                "password": "OwnerPassword#1",
            },
        ).status_code == 201

        broker = client.post(
            "/parties",
            json={
                "name": "Mahesh Dalal",
                "party_types": ["broker"],
                "phone": "9825011111",
            },
        ).json()

        buyer = client.post(
            "/parties",
            json={
                "name": "Radhe Sarees",
                "contact_person": "Ramesh Bhai",
                "party_types": ["buyer"],
                "primary_broker_id": broker["id"],
                "phone": "9825022222",
                "preferred_language": "gu",
                "default_credit_days": 60,
            },
        ).json()

        bill = client.post(
            "/bills",
            json={
                "bill_number": "W-101",
                "bill_date": today.isoformat(),
                "buyer_id": buyer["id"],
                "amount_paise": 100_000_00,
                "credit_days": 60,
                "lr_number": "LR-555",
            },
        ).json()

        # Pay ₹20,000 and dispute ₹15,000 -> collectible ₹65,000, disputed ₹15,000
        assert client.post(
            "/payments",
            json={
                "buyer_id": buyer["id"],
                "payment_date": today.isoformat(),
                "amount_paise": 20_000_00,
                "mode": "upi",
            },
        ).status_code == 201
        assert client.post(
            f"/bills/{bill['id']}/disputes",
            json={
                "amount_paise": 15_000_00,
                "reason_code": "shade_variation",
                "note": "हल्का शेड फर्क",
                "raised_date": today.isoformat(),
            },
        ).status_code == 201

        # Gujarati reminder (buyer preferred language)
        rem_gu = client.get(f"/parties/{buyer['id']}/whatsapp-reminder").json()
        assert rem_gu["language"] == "gu"
        assert rem_gu["total_collectible_paise"] == 65_000_00
        assert rem_gu["total_disputed_paise"] == 15_000_00
        assert "₹65,000" in rem_gu["message"]
        assert "₹15,000" in rem_gu["message"]
        assert "W-101" in rem_gu["message"]
        assert rem_gu["buyer_wa_url"].startswith("https://wa.me/919825022222?text=")
        assert rem_gu["broker_wa_url"].startswith("https://wa.me/919825011111?text=")

        # Hindi & English previews
        rem_hi = client.get(f"/parties/{buyer['id']}/whatsapp-reminder?language=hi").json()
        assert rem_hi["language"] == "hi"
        assert "कुल देय राशि" in rem_hi["message"]
        assert "विवादित राशि" in rem_hi["message"]

        rem_en = client.get(f"/parties/{buyer['id']}/whatsapp-reminder?language=en").json()
        assert rem_en["language"] == "en"
        assert "Total Due" in rem_en["message"]
        assert "excluded from Total Due" in rem_en["message"]

        # Log reminder opened
        log_resp = client.post(
            f"/parties/{buyer['id']}/whatsapp-log",
            json={"recipient": "broker", "language": "gu"},
        )
        assert log_resp.status_code == 200
        assert log_resp.json()["logged"] is True
        assert db_session.execute(
            select(FollowUp).where(FollowUp.outcome == "reminder_opened")
        ).scalar_one_or_none() is not None
        assert db_session.execute(
            select(AuditLog).where(AuditLog.action == "whatsapp_reminder_opened")
        ).scalar_one_or_none() is not None

        # Khata PDF downloads cleanly with valid PDF header
        pdf_resp = client.get(f"/parties/{buyer['id']}/khata.pdf")
        assert pdf_resp.status_code == 200
        assert pdf_resp.headers["content-type"] == "application/pdf"
        assert "attachment; filename=" in pdf_resp.headers["content-disposition"]
        assert pdf_resp.content.startswith(b"%PDF-")
        assert len(pdf_resp.content) > 1000

    app.dependency_overrides.clear()
