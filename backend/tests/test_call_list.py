from collections.abc import Generator
from datetime import timedelta
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.main import app
from app.models import FollowUp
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


def test_call_list_ranking_broken_promise_age_amount_and_dispute_exclusion(
    db_session: Session,
) -> None:
    login_rate_limiter.reset()
    app.dependency_overrides[get_db] = lambda: db_session
    today = today_ist()

    with TestClient(app, base_url="https://testserver") as client:
        assert client.post(
            "/auth/signup",
            json={
                "business_name": "Call Textiles",
                "full_name": "Owner",
                "email": "owner@call.in",
                "password": "OwnerPassword#1",
            },
        ).status_code == 201

        def mk_buyer(name: str):
            return client.post(
                "/parties",
                json={"name": name, "party_types": ["buyer"], "default_credit_days": 60},
            ).json()

        def mk_bill(buyer_id: str, num: str, age_days: int, amount_paise: int):
            r = client.post(
                "/bills",
                json={
                    "bill_number": num,
                    "bill_date": (today - timedelta(days=age_days)).isoformat(),
                    "buyer_id": buyer_id,
                    "amount_paise": amount_paise,
                    "credit_days": 60,
                },
            )
            assert r.status_code == 201
            return r.json()

        b_broken = mk_buyer("Broken Promise Buyer")
        b_90 = mk_buyer("90 Plus Buyer")
        b_60 = mk_buyer("60 Plus Buyer")
        b_big_fresh = mk_buyer("Big Fresh Buyer")
        b_small_fresh = mk_buyer("Small Fresh Buyer")
        b_disputed = mk_buyer("Fully Disputed Buyer")
        b_fu_zero = mk_buyer("Followup Zero Buyer")

        mk_bill(b_broken["id"], "BP-1", 10, 10_000_00)       # small, fresh, but broken promise
        mk_bill(b_90["id"], "N90-1", 95, 20_000_00)          # 90+ days
        mk_bill(b_60["id"], "N60-1", 65, 30_000_00)          # 60+ days
        mk_bill(b_big_fresh["id"], "BF-1", 10, 90_000_00)    # large fresh
        mk_bill(b_small_fresh["id"], "SF-1", 10, 15_000_00)  # small fresh

        disp_bill = mk_bill(b_disputed["id"], "DISP-1", 100, 50_000_00)
        assert client.post(
            f"/bills/{disp_bill['id']}/disputes",
            json={
                "amount_paise": 50_000_00,
                "reason_code": "damage",
                "raised_date": today.isoformat(),
            },
        ).status_code == 201

        # Insert past broken promise for b_broken (promised ₹10,000 by yesterday, ₹0 paid)
        db_session.add(
            FollowUp(
                business_id=uuid.UUID(b_broken["business_id"]),
                buyer_id=uuid.UUID(b_broken["id"]),
                follow_up_date=today - timedelta(days=5),
                channel="call",
                spoke_to="buyer",
                outcome="promised",
                promised_amount_paise=10_000_00,
                promised_date=today - timedelta(days=1),
                status="done",
            )
        )
        # Follow-up today for b_fu_zero (who has ₹0 collectible)
        db_session.add(
            FollowUp(
                business_id=uuid.UUID(b_fu_zero["business_id"]),
                buyer_id=uuid.UUID(b_fu_zero["id"]),
                follow_up_date=today - timedelta(days=2),
                channel="call",
                spoke_to="buyer",
                outcome="no_answer",
                next_follow_up_date=today,
                status="done",
            )
        )
        db_session.commit()

        ranked = client.get("/call-list").json()
        names = [r["buyer_name"] for r in ranked]

        # Fully disputed buyer must NOT appear (disputed money never counts as collectible)
        assert "Fully Disputed Buyer" not in names
        # Exact priority order
        assert names == [
            "Broken Promise Buyer",
            "90 Plus Buyer",
            "60 Plus Buyer",
            "Big Fresh Buyer",
            "Small Fresh Buyer",
            "Followup Zero Buyer",
        ]
        assert ranked[0]["is_broken_promise"] is True
        assert ranked[0]["reason"] == "Broken promise"
        assert ranked[-1]["follow_up_today"] is True
        assert ranked[-1]["collectible_paise"] == 0

        # Paying the promised amount clears the broken promise flag!
        assert client.post(
            "/payments",
            json={
                "buyer_id": b_broken["id"],
                "payment_date": today.isoformat(),
                "amount_paise": 10_000_00,
                "mode": "upi",
            },
        ).status_code == 201

        after_pay = client.get("/call-list").json()
        assert "Broken Promise Buyer" not in [r["buyer_name"] for r in after_pay]

    app.dependency_overrides.clear()
