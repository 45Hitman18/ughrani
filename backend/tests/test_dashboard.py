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


def test_dashboard_ageing_totals_top_buyers_and_broker_commission(
    db_session: Session,
) -> None:
    login_rate_limiter.reset()
    app.dependency_overrides[get_db] = lambda: db_session
    today = today_ist()

    with TestClient(app, base_url="https://testserver") as client:
        assert client.post(
            "/auth/signup",
            json={
                "business_name": "Dash Textiles",
                "full_name": "Owner",
                "email": "owner@dash.in",
                "password": "OwnerPassword#1",
            },
        ).status_code == 201

        broker = client.post(
            "/parties",
            json={
                "name": "Shah Dalal",
                "party_types": ["broker"],
                "commission_bps": 150,  # 1.50%
            },
        ).json()

        buyer = client.post(
            "/parties",
            json={
                "name": "Alpha Sarees",
                "party_types": ["buyer"],
                "primary_broker_id": broker["id"],
                "city": "Surat",
                "default_credit_days": 30,
            },
        ).json()

        def mk_bill(num: str, age_days: int, amount_paise: int, credit_days: int = 30):
            r = client.post(
                "/bills",
                json={
                    "bill_number": num,
                    "bill_date": (today - timedelta(days=age_days)).isoformat(),
                    "buyer_id": buyer["id"],
                    "broker_id": broker["id"],
                    "amount_paise": amount_paise,
                    "credit_days": credit_days,
                    "override_warnings": True,
                    "override_reason": "Seed bill for dashboard test",
                },
            )
            assert r.status_code == 201
            return r.json()

        # Bills spanning all ageing buckets
        mk_bill("ND-1", 5, 10_000_00, 30)     # not due
        mk_bill("O15", 45, 20_000_00, 30)     # 15 days overdue (1-30)
        mk_bill("O45", 75, 30_000_00, 30)     # 45 days overdue (31-60)
        mk_bill("O75", 105, 40_000_00, 30)    # 75 days overdue (61-90)
        b_90 = mk_bill("O110", 140, 50_000_00, 30)  # 110 days overdue (90+)

        # Dispute ₹10,000 on O110
        assert client.post(
            f"/bills/{b_90['id']}/disputes",
            json={
                "amount_paise": 10_000_00,
                "reason_code": "damage",
                "raised_date": today.isoformat(),
            },
        ).status_code == 201

        # Collect ₹2,00,000 total -> allocates ₹1,40,000 to bills, ₹60,000 advance
        # Actually pay only ₹10,000 to keep all ageing buckets populated:
        # Allocate ₹10,000 to O110 (so O110 still has ₹40k outstanding: ₹30k collectible + ₹10k disputed)
        # Wait: let's add a separate paid bill for commission math clarity!
        b_paid = mk_bill("CP-1", 20, 100_000_00, 30)
        assert client.post(
            "/payments",
            json={
                "buyer_id": buyer["id"],
                "payment_date": today.isoformat(),
                "amount_paise": 120_000_00,  # ₹1,00,000 allocated to CP-1, ₹20,000 advance
                "mode": "rtgs_neft",
                "allocations": [{"bill_id": b_paid["id"], "amount_paise": 100_000_00}],
            },
        ).status_code == 201

        # Cheque due in 3 days
        assert client.post(
            "/cheques",
            json={
                "buyer_id": buyer["id"],
                "cheque_number": "9001",
                "bank_name": "SBI",
                "amount_paise": 25_000_00,
                "cheque_date": (today + timedelta(days=3)).isoformat(),
            },
        ).status_code == 201

        d = client.get("/dashboard").json()
        totals = d["totals"]
        assert totals["outstanding_paise"] == 150_000_00
        assert totals["disputed_paise"] == 10_000_00
        assert totals["collectible_paise"] == 140_000_00
        assert totals["collected_this_month_paise"] == 120_000_00
        assert totals["unallocated_advance_paise"] == 20_000_00
        assert totals["cheques_due_week_paise"] == 25_000_00
        assert totals["cheques_due_week_count"] == 1

        ageing = d["ageing"]
        assert ageing["not_due"] == 10_000_00
        assert ageing["days_1_30"] == 20_000_00
        assert ageing["days_31_60"] == 30_000_00
        assert ageing["days_61_90"] == 40_000_00
        assert ageing["days_90_plus"] == 50_000_00

        # Commission earned ONLY on collected ₹1,00,000 at 1.50% = ₹1,500
        assert len(d["brokers"]) == 1
        assert d["brokers"][0]["collected_paise"] == 100_000_00
        assert d["brokers"][0]["outstanding_paise"] == 150_000_00
        assert d["brokers"][0]["commission_due_paise"] == 1_500_00

        assert len(d["top_buyers"]) == 1
        assert d["top_buyers"][0]["buyer_name"] == "Alpha Sarees"
        assert d["top_buyers"][0]["stuck_paise"] == 150_000_00

    app.dependency_overrides.clear()
