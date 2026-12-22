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


def test_katauti_party_history_and_broker_payouts(db_session: Session) -> None:
    login_rate_limiter.reset()
    app.dependency_overrides[get_db] = lambda: db_session
    today = today_ist()

    with TestClient(app, base_url="https://testserver") as owner, TestClient(
        app, base_url="https://testserver"
    ) as munim:
        assert owner.post(
            "/auth/signup",
            json={
                "business_name": "Katauti Textiles",
                "full_name": "Owner",
                "email": "owner@kat.in",
                "password": "OwnerPassword#1",
            },
        ).status_code == 201
        assert owner.post(
            "/users/munim",
            json={
                "full_name": "Munim",
                "email": "munim@kat.in",
                "password": "MunimPassword#1",
            },
        ).status_code == 201
        assert munim.post(
            "/auth/login",
            json={"email": "munim@kat.in", "password": "MunimPassword#1"},
        ).status_code == 200

        broker = owner.post(
            "/parties",
            json={
                "name": "Shah Broker",
                "party_types": ["broker"],
                "commission_bps": 150,  # 1.50%
            },
        ).json()
        buyer = owner.post(
            "/parties",
            json={
                "name": "Radhe Buyer",
                "party_types": ["buyer"],
                "primary_broker_id": broker["id"],
                "default_credit_days": 60,
            },
        ).json()

        bill = owner.post(
            "/bills",
            json={
                "bill_number": "K-101",
                "bill_date": (today - timedelta(days=5)).isoformat(),
                "buyer_id": buyer["id"],
                "broker_id": broker["id"],
                "amount_paise": 100_000_00,  # ₹1,00,000
                "credit_days": 60,
            },
        ).json()

        # Receive ₹97,000 cash + ₹3,000 katauti deduction -> bill fully paid!
        pay = owner.post(
            "/payments",
            json={
                "buyer_id": buyer["id"],
                "payment_date": today.isoformat(),
                "amount_paise": 97_000_00,
                "katauti_paise": 3_000_00,
                "mode": "rtgs_neft",
                "reference_number": "UTR-KAT-1",
            },
        )
        assert pay.status_code == 201
        assert pay.json()["katauti_paise"] == 3_000_00
        assert pay.json()["allocated_paise"] == 97_000_00
        assert pay.json()["unallocated_advance_paise"] == 0

        buckets = owner.get(f"/bills/{bill['id']}/buckets").json()
        assert buckets["paid_paise"] == 97_000_00
        assert buckets["discounted_paise"] == 3_000_00
        assert buckets["collectible_paise"] == 0
        assert buckets["disputed_paise"] == 0
        assert owner.get(f"/bills/{bill['id']}").json()["status"] == "paid"

        # Broker commission earned ONLY on collected ₹97,000 at 1.50% = ₹1,455 (145500 paise)
        comm = owner.get(f"/brokers/{broker['id']}/commission").json()
        assert comm["collected_paise"] == 97_000_00
        assert comm["commission_earned_paise"] == 145_500
        assert comm["commission_paid_paise"] == 0
        assert comm["commission_due_paise"] == 145_500

        # Record payout of ₹1,000 -> leaves ₹455 due
        payout_resp = owner.post(
            f"/brokers/{broker['id']}/payouts",
            json={
                "payout_date": today.isoformat(),
                "amount_paise": 100_000,  # ₹1,000
                "mode": "upi",
                "reference_number": "DALAL-1",
            },
        )
        assert payout_resp.status_code == 201
        assert payout_resp.json()["commission_paid_paise"] == 100_000
        assert payout_resp.json()["commission_due_paise"] == 45_500
        payout_id = payout_resp.json()["payouts"][0]["id"]

        # Dashboard reflects reduced commission due
        dash = owner.get("/dashboard").json()
        assert dash["brokers"][0]["commission_due_paise"] == 45_500

        # Over-payout blocked (400)
        assert owner.post(
            f"/brokers/{broker['id']}/payouts",
            json={"payout_date": today.isoformat(), "amount_paise": 50_000, "mode": "cash"},
        ).status_code == 400

        # Munim cannot void payout (403); owner can void and restore balance
        assert munim.post(
            f"/broker-payouts/{payout_id}/void",
            json={"reason": "wrong"},
        ).status_code == 403
        voided = owner.post(
            f"/broker-payouts/{payout_id}/void",
            json={"reason": "Duplicate transfer"},
        )
        assert voided.status_code == 200
        assert voided.json()["commission_due_paise"] == 145_500

        # Log a call and check Party History timeline
        assert owner.post(
            "/follow-ups",
            json={"buyer_id": buyer["id"], "spoke_to": "buyer", "outcome": "no_answer"},
        ).status_code == 201

        hist = owner.get(f"/parties/{buyer['id']}/history").json()
        types = {h["type"] for h in hist}
        assert {"bill", "payment", "follow_up"}.issubset(types)

        only_payments = owner.get(f"/parties/{buyer['id']}/history?item_type=payment").json()
        assert len(only_payments) == 1
        assert "Katauti" in only_payments[0]["subtitle"]

        # Voiding payment restores bill to open and discounted back to 0
        assert owner.post(
            f"/payments/{pay.json()['id']}/void",
            json={"reason": "Reversed"},
        ).status_code == 200
        b_after = owner.get(f"/bills/{bill['id']}/buckets").json()
        assert b_after["paid_paise"] == 0
        assert b_after["discounted_paise"] == 0
        assert b_after["collectible_paise"] == 100_000_00

    app.dependency_overrides.clear()
