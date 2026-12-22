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


def _setup_business_and_buyer(client: TestClient):
    assert client.post(
        "/auth/signup",
        json={
            "business_name": "Pay Textiles",
            "full_name": "Owner",
            "email": "owner@pay.in",
            "password": "OwnerPassword#1",
        },
    ).status_code == 201
    buyer = client.post(
        "/parties",
        json={"name": "Radhe Buyer", "party_types": ["buyer"], "default_credit_days": 60},
    ).json()
    return buyer


def _mk_bill(client: TestClient, buyer_id: str, number: str, bill_date: str, amount_paise: int):
    r = client.post(
        "/bills",
        json={
            "bill_number": number,
            "bill_date": bill_date,
            "buyer_id": buyer_id,
            "amount_paise": amount_paise,
            "credit_days": 60,
        },
    )
    assert r.status_code == 201
    return r.json()


def test_auto_allocation_30k_45k_60k_with_50k_receipt(db_session: Session) -> None:
    login_rate_limiter.reset()
    app.dependency_overrides[get_db] = lambda: db_session
    today = today_ist()

    with TestClient(app, base_url="https://testserver") as client:
        buyer = _setup_business_and_buyer(client)
        b1 = _mk_bill(client, buyer["id"], "B-1", (today - timedelta(days=30)).isoformat(), 30_000_00)
        b2 = _mk_bill(client, buyer["id"], "B-2", (today - timedelta(days=20)).isoformat(), 45_000_00)
        b3 = _mk_bill(client, buyer["id"], "B-3", (today - timedelta(days=10)).isoformat(), 60_000_00)

        # Preview split for ₹50,000
        preview = client.post(
            "/payments/preview-allocation",
            json={"buyer_id": buyer["id"], "amount_paise": 50_000_00},
        ).json()
        assert preview["total_allocated_paise"] == 50_000_00
        assert preview["unallocated_advance_paise"] == 0
        by_num = {a["bill_number"]: a for a in preview["allocations"]}
        assert by_num["B-1"]["allocated_paise"] == 30_000_00
        assert by_num["B-1"]["balance_after_paise"] == 0
        assert by_num["B-2"]["allocated_paise"] == 20_000_00
        assert by_num["B-2"]["balance_after_paise"] == 25_000_00
        assert by_num["B-3"]["allocated_paise"] == 0
        assert by_num["B-3"]["balance_after_paise"] == 60_000_00

        # Receive ₹50,000 with auto-allocation
        receipt = client.post(
            "/payments",
            json={
                "buyer_id": buyer["id"],
                "payment_date": today.isoformat(),
                "amount_paise": 50_000_00,
                "mode": "rtgs_neft",
                "reference_number": "UTR123456",
            },
        )
        assert receipt.status_code == 201
        assert receipt.json()["allocated_paise"] == 50_000_00
        assert receipt.json()["unallocated_advance_paise"] == 0

        # Verify resulting bill statuses & remaining balances
        assert client.get(f"/bills/{b1['id']}").json()["status"] == "paid"
        assert client.get(f"/bills/{b2['id']}").json()["status"] == "part_paid"
        assert client.get(f"/bills/{b3['id']}").json()["status"] == "open"

        after = client.post(
            "/payments/preview-allocation",
            json={"buyer_id": buyer["id"], "amount_paise": 1_00},
        ).json()
        after_map = {a["bill_number"]: a for a in after["allocations"]}
        assert "B-1" not in after_map
        assert after_map["B-2"]["balance_before_paise"] == 25_000_00
        assert after_map["B-3"]["balance_before_paise"] == 60_000_00

    app.dependency_overrides.clear()


def test_overpayment_manual_split_and_void_restores_balances(db_session: Session) -> None:
    login_rate_limiter.reset()
    app.dependency_overrides[get_db] = lambda: db_session
    today = today_ist()

    with TestClient(app, base_url="https://testserver") as client:
        buyer = _setup_business_and_buyer(client)
        b1 = _mk_bill(client, buyer["id"], "B-10", (today - timedelta(days=20)).isoformat(), 20_000_00)
        b2 = _mk_bill(client, buyer["id"], "B-20", (today - timedelta(days=10)).isoformat(), 30_000_00)

        # Overpayment: ₹70,000 against ₹50,000 total -> ₹20,000 advance
        over = client.post(
            "/payments",
            json={
                "buyer_id": buyer["id"],
                "payment_date": today.isoformat(),
                "amount_paise": 70_000_00,
                "mode": "upi",
                "reference_number": "UPI-777",
            },
        )
        assert over.status_code == 201
        assert over.json()["allocated_paise"] == 50_000_00
        assert over.json()["unallocated_advance_paise"] == 20_000_00
        assert client.get(f"/bills/{b1['id']}").json()["status"] == "paid"
        assert client.get(f"/bills/{b2['id']}").json()["status"] == "paid"

        # Apply unallocated advance later to a new bill B-30 of ₹25,000
        b3 = _mk_bill(client, buyer["id"], "B-30", today.isoformat(), 25_000_00)
        applied = client.post(
            f"/payments/{over.json()['id']}/allocate",
            json={"allocations": [{"bill_id": b3["id"], "amount_paise": 20_000_00}]},
        )
        assert applied.status_code == 200
        assert applied.json()["unallocated_advance_paise"] == 0
        assert client.get(f"/bills/{b3['id']}").json()["status"] == "part_paid"

        # Void payment -> restores all three bills to open!
        voided = client.post(
            f"/payments/{over.json()['id']}/void",
            json={"reason": "Cheque/UTR reversed"},
        )
        assert voided.status_code == 200
        assert voided.json()["is_voided"] is True
        assert client.get(f"/bills/{b1['id']}").json()["status"] == "open"
        assert client.get(f"/bills/{b2['id']}").json()["status"] == "open"
        assert client.get(f"/bills/{b3['id']}").json()["status"] == "open"

        # Manual split: pay ₹15,000 toward B-20 only
        manual = client.post(
            "/payments",
            json={
                "buyer_id": buyer["id"],
                "payment_date": today.isoformat(),
                "amount_paise": 15_000_00,
                "mode": "angadia",
                "allocations": [{"bill_id": b2["id"], "amount_paise": 15_000_00}],
            },
        )
        assert manual.status_code == 201
        assert client.get(f"/bills/{b1['id']}").json()["status"] == "open"
        assert client.get(f"/bills/{b2['id']}").json()["status"] == "part_paid"

        # Reject allocation exceeding payment amount
        bad_pay = client.post(
            "/payments",
            json={
                "buyer_id": buyer["id"],
                "payment_date": today.isoformat(),
                "amount_paise": 5_000_00,
                "mode": "cash",
                "allocations": [{"bill_id": b1["id"], "amount_paise": 6_000_00}],
            },
        )
        assert bad_pay.status_code == 400

        # Reject allocation exceeding bill remaining balance (B-20 has ₹15,000 left)
        bad_bal = client.post(
            "/payments",
            json={
                "buyer_id": buyer["id"],
                "payment_date": today.isoformat(),
                "amount_paise": 20_000_00,
                "mode": "cash",
                "allocations": [{"bill_id": b2["id"], "amount_paise": 16_000_00}],
            },
        )
        assert bad_bal.status_code == 400

    app.dependency_overrides.clear()
