from collections.abc import Generator
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.main import app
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


def test_cheque_lifecycle_clear_bounce_and_followup(db_session: Session) -> None:
    login_rate_limiter.reset()
    app.dependency_overrides[get_db] = lambda: db_session
    today = today_ist()

    with TestClient(app, base_url="https://testserver") as client:
        assert client.post(
            "/auth/signup",
            json={
                "business_name": "Cheque Textiles",
                "full_name": "Owner",
                "email": "owner@cheque.in",
                "password": "OwnerPassword#1",
            },
        ).status_code == 201

        buyer = client.post(
            "/parties",
            json={"name": "PDC Buyer", "party_types": ["buyer"], "default_credit_days": 60},
        ).json()

        bill = client.post(
            "/bills",
            json={
                "bill_number": "C-101",
                "bill_date": today.isoformat(),
                "buyer_id": buyer["id"],
                "amount_paise": 50_000_00,
                "credit_days": 60,
            },
        ).json()

        # Create cheque due in 1 day -> due_soon True, reduces NO balance
        chq = client.post(
            "/cheques",
            json={
                "buyer_id": buyer["id"],
                "cheque_number": "402189",
                "bank_name": "HDFC Bank",
                "amount_paise": 50_000_00,
                "cheque_date": (today + timedelta(days=1)).isoformat(),
                "linked_bill_ids": [bill["id"]],
            },
        )
        assert chq.status_code == 201
        chq_id = chq.json()["id"]
        assert chq.json()["status"] == "received"
        assert chq.json()["due_soon"] is True
        assert chq.json()["needs_follow_up"] is False
        assert client.get(f"/bills/{bill['id']}/buckets").json()["paid_paise"] == 0

        # Deposit -> still reduces NO balance
        dep = client.post(f"/cheques/{chq_id}/transition", json={"status": "deposited"})
        assert dep.status_code == 200
        assert dep.json()["status"] == "deposited"
        assert dep.json()["due_soon"] is False
        assert client.get(f"/bills/{bill['id']}/buckets").json()["paid_paise"] == 0

        # Clear -> creates Payment & allocates to linked bill
        clr = client.post(f"/cheques/{chq_id}/transition", json={"status": "cleared"})
        assert clr.status_code == 200
        assert clr.json()["status"] == "cleared"
        assert clr.json()["payment_id"] is not None
        assert client.get(f"/bills/{bill['id']}/buckets").json()["paid_paise"] == 50_000_00
        assert client.get(f"/bills/{bill['id']}").json()["status"] == "paid"

        # Cannot cancel a cleared cheque
        bad_cancel = client.post(f"/cheques/{chq_id}/transition", json={"status": "cancelled"})
        assert bad_cancel.status_code == 409

        # Bounce after clearing -> reverses Payment & restores bill balance + alert ON
        bnc = client.post(
            f"/cheques/{chq_id}/transition",
            json={"status": "bounced", "reason": "Insufficient funds"},
        )
        assert bnc.status_code == 200
        assert bnc.json()["status"] == "bounced"
        assert bnc.json()["needs_follow_up"] is True
        assert client.get(f"/bills/{bill['id']}/buckets").json()["paid_paise"] == 0
        assert client.get(f"/bills/{bill['id']}").json()["status"] == "open"

        # Log follow-up -> clears red alert
        fu = client.post(
            f"/cheques/{chq_id}/follow-up",
            json={"channel": "call", "outcome": "Buyer promised RTGS tomorrow"},
        )
        assert fu.status_code == 200
        assert fu.json()["needs_follow_up"] is False

    app.dependency_overrides.clear()
