from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.main import app
from app.models import Bill, Payment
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


def test_idempotency_key_prevents_duplicate_bill_and_payment(db_session: Session) -> None:
    login_rate_limiter.reset()
    app.dependency_overrides[get_db] = lambda: db_session
    today = today_ist()

    with TestClient(app, base_url="https://testserver") as client:
        assert client.post(
            "/auth/signup",
            json={
                "business_name": "Idem Co",
                "full_name": "Owner",
                "email": "owner@idem.in",
                "password": "OwnerPassword#1",
            },
        ).status_code == 201

        buyer = client.post(
            "/parties",
            json={"name": "Idem Buyer", "party_types": ["buyer"], "default_credit_days": 60},
        ).json()

        bill_payload = {
            "bill_number": "IDEM-1",
            "bill_date": today.isoformat(),
            "buyer_id": buyer["id"],
            "amount_paise": 50_000_00,
            "credit_days": 60,
        }
        headers = {"Idempotency-Key": "bill-req-001"}
        r1 = client.post("/bills", json=bill_payload, headers=headers)
        r2 = client.post("/bills", json=bill_payload, headers=headers)
        assert r1.status_code == 201
        assert r2.status_code == 201
        assert r1.json()["id"] == r2.json()["id"]
        assert len(db_session.execute(select(Bill)).scalars().all()) == 1

        pay_payload = {
            "buyer_id": buyer["id"],
            "payment_date": today.isoformat(),
            "amount_paise": 25_000_00,
            "mode": "upi",
        }
        pay_headers = {"Idempotency-Key": "pay-req-001"}
        p1 = client.post("/payments", json=pay_payload, headers=pay_headers)
        p2 = client.post("/payments", json=pay_payload, headers=pay_headers)
        assert p1.status_code == 201
        assert p2.status_code == 201
        assert p1.json()["id"] == p2.json()["id"]
        assert len(db_session.execute(select(Payment)).scalars().all()) == 1

    app.dependency_overrides.clear()
