from collections.abc import Generator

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


def _assert_invariant(buckets: dict, bill_amount: int) -> None:
    total = (
        buckets["paid_paise"]
        + buckets["collectible_paise"]
        + buckets["disputed_paise"]
        + buckets["discounted_paise"]
    )
    assert total == bill_amount
    assert buckets["paid_paise"] >= 0
    assert buckets["collectible_paise"] >= 0
    assert buckets["disputed_paise"] >= 0
    assert buckets["discounted_paise"] >= 0


def test_dispute_buckets_and_all_transitions(db_session: Session) -> None:
    login_rate_limiter.reset()
    app.dependency_overrides[get_db] = lambda: db_session
    today = today_ist()

    with TestClient(app, base_url="https://testserver") as client:
        assert client.post(
            "/auth/signup",
            json={
                "business_name": "Dispute Textiles",
                "full_name": "Owner",
                "email": "owner@dispute.in",
                "password": "OwnerPassword#1",
            },
        ).status_code == 201

        buyer = client.post(
            "/parties",
            json={"name": "Dispute Buyer", "party_types": ["buyer"], "default_credit_days": 60},
        ).json()

        bill_amount = 100_000_00  # ₹1,00,000
        bill = client.post(
            "/bills",
            json={
                "bill_number": "D-101",
                "bill_date": today.isoformat(),
                "buyer_id": buyer["id"],
                "amount_paise": bill_amount,
                "credit_days": 60,
            },
        ).json()
        bill_id = bill["id"]

        # 1. Initial buckets: all ₹1,00,000 is Collectible
        b = client.get(f"/bills/{bill_id}/buckets").json()
        _assert_invariant(b, bill_amount)
        assert b["collectible_paise"] == 100_000_00

        # 2. Pay ₹40,000 -> Paid ₹40k, Collectible ₹60k
        pay = client.post(
            "/payments",
            json={
                "buyer_id": buyer["id"],
                "payment_date": today.isoformat(),
                "amount_paise": 40_000_00,
                "mode": "upi",
            },
        )
        assert pay.status_code == 201
        b = client.get(f"/bills/{bill_id}/buckets").json()
        _assert_invariant(b, bill_amount)
        assert b["paid_paise"] == 40_000_00
        assert b["collectible_paise"] == 60_000_00

        # 3. Raising dispute > unpaid/collectible balance (₹65k > ₹60k) fails with 400
        too_big = client.post(
            f"/bills/{bill_id}/disputes",
            json={
                "amount_paise": 65_000_00,
                "reason_code": "shade_variation",
                "note": "Color mismatch",
                "raised_date": today.isoformat(),
            },
        )
        assert too_big.status_code == 400

        # 4. Raise ₹25,000 dispute -> Collectible ₹35k, Disputed ₹25k
        dispute = client.post(
            f"/bills/{bill_id}/disputes",
            json={
                "amount_paise": 25_000_00,
                "reason_code": "meter_shortage",
                "note": "Short by 120m",
                "raised_date": today.isoformat(),
            },
        )
        assert dispute.status_code == 201
        d_id = dispute.json()["id"]
        assert dispute.json()["status"] == "open"
        b = client.get(f"/bills/{bill_id}/buckets").json()
        _assert_invariant(b, bill_amount)
        assert b["paid_paise"] == 40_000_00
        assert b["collectible_paise"] == 35_000_00
        assert b["disputed_paise"] == 25_000_00
        assert b["discounted_paise"] == 0

        # 5. Partially settle ₹10,000 -> moves Disputed -> Discounted
        r1 = client.post(
            f"/disputes/{d_id}/resolve",
            json={"resolution": "settled", "amount_paise": 10_000_00, "notes": "Agreed discount"},
        )
        assert r1.status_code == 200
        assert r1.json()["status"] == "open"
        assert r1.json()["remaining_disputed_paise"] == 15_000_00
        b = client.get(f"/bills/{bill_id}/buckets").json()
        _assert_invariant(b, bill_amount)
        assert b["discounted_paise"] == 10_000_00
        assert b["disputed_paise"] == 15_000_00
        assert b["collectible_paise"] == 35_000_00

        # 6. Over-resolving remaining (> ₹15,000) fails with 400
        over_res = client.post(
            f"/disputes/{d_id}/resolve",
            json={"resolution": "rejected", "amount_paise": 16_000_00},
        )
        assert over_res.status_code == 400

        # 7. Reject ₹5,000 -> moves Disputed -> Collectible
        r2 = client.post(
            f"/disputes/{d_id}/resolve",
            json={"resolution": "rejected", "amount_paise": 5_000_00, "notes": "Mill verified"},
        )
        assert r2.status_code == 200
        assert r2.json()["status"] == "open"
        assert r2.json()["remaining_disputed_paise"] == 10_000_00
        b = client.get(f"/bills/{bill_id}/buckets").json()
        _assert_invariant(b, bill_amount)
        assert b["disputed_paise"] == 10_000_00
        assert b["collectible_paise"] == 40_000_00

        # 8. Settle final ₹10,000 -> dispute becomes resolved
        r3 = client.post(
            f"/disputes/{d_id}/resolve",
            json={"resolution": "settled", "amount_paise": 10_000_00},
        )
        assert r3.status_code == 200
        assert r3.json()["status"] == "resolved"
        assert r3.json()["remaining_disputed_paise"] == 0
        b = client.get(f"/bills/{bill_id}/buckets").json()
        _assert_invariant(b, bill_amount)
        assert b["paid_paise"] == 40_000_00
        assert b["collectible_paise"] == 40_000_00
        assert b["disputed_paise"] == 0
        assert b["discounted_paise"] == 20_000_00

        # 9. Party summary matches all 4 buckets
        ps = client.get(f"/parties/{buyer['id']}/summary").json()
        assert ps["paid_paise"] == 40_000_00
        assert ps["collectible_paise"] == 40_000_00
        assert ps["disputed_paise"] == 0
        assert ps["discounted_paise"] == 20_000_00
        assert ps["outstanding_paise"] == 40_000_00

        # 10. Raise second dispute of ₹10,000 then void it -> returns to Collectible
        d2 = client.post(
            f"/bills/{bill_id}/disputes",
            json={
                "amount_paise": 10_000_00,
                "reason_code": "damage",
                "raised_date": today.isoformat(),
            },
        ).json()
        b = client.get(f"/bills/{bill_id}/buckets").json()
        assert b["disputed_paise"] == 10_000_00
        assert b["collectible_paise"] == 30_000_00

        voided = client.post(
            f"/disputes/{d2['id']}/void",
            json={"reason": "Entered on wrong bill"},
        )
        assert voided.status_code == 200
        assert voided.json()["is_voided"] is True
        b = client.get(f"/bills/{bill_id}/buckets").json()
        _assert_invariant(b, bill_amount)
        assert b["disputed_paise"] == 0
        assert b["collectible_paise"] == 40_000_00

    app.dependency_overrides.clear()
