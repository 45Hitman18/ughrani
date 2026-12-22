import uuid
from collections.abc import Generator
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.main import app
from app.models import AuditLog, Bill, Dispute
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


def _client_for(db_session: Session) -> TestClient:
    def override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    return TestClient(app, base_url="https://testserver")


def test_bill_warnings_owner_override_and_munim_block(db_session: Session) -> None:
    login_rate_limiter.reset()
    with _client_for(db_session) as owner, _client_for(db_session) as munim:
        assert owner.post(
            "/auth/signup",
            json={
                "business_name": "Warn Textiles",
                "full_name": "Owner",
                "email": "owner@warn.in",
                "password": "OwnerPassword#1",
            },
        ).status_code == 201

        assert owner.post(
            "/users/munim",
            json={
                "full_name": "Munim",
                "email": "munim@warn.in",
                "password": "MunimPassword#1",
            },
        ).status_code == 201

        assert munim.post(
            "/auth/login",
            json={"email": "munim@warn.in", "password": "MunimPassword#1"},
        ).status_code == 200

        buyer = owner.post(
            "/parties",
            json={
                "name": "Slow Payer Fabrics",
                "party_types": ["buyer"],
                "credit_limit_paise": 50_000_00,  # ₹50,000
                "default_credit_days": 30,
            },
        ).json()

        today = today_ist()
        # Seed a bill overdue by 80 days past due date (amount ₹30,000)
        old_bill_date = today - timedelta(days=110)
        resp_old = owner.post(
            "/bills",
            json={
                "bill_number": "OLD-001",
                "bill_date": old_bill_date.isoformat(),
                "buyer_id": buyer["id"],
                "amount_paise": 30_000_00,
                "credit_days": 30,
            },
        )
        assert resp_old.status_code == 201

        # Check warnings for a ₹25,000 new bill -> triggers BOTH overdue_75_plus and credit_limit_exceeded
        check = owner.post(
            "/bills/check-warnings",
            json={"buyer_id": buyer["id"], "amount_paise": 25_000_00},
        )
        assert check.status_code == 200
        codes = {w["code"] for w in check.json()["warnings"]}
        assert codes == {"overdue_75_plus", "credit_limit_exceeded"}

        # Saving without override returns 409
        blocked = owner.post(
            "/bills",
            json={
                "bill_number": "NEW-001",
                "bill_date": today.isoformat(),
                "buyer_id": buyer["id"],
                "amount_paise": 25_000_00,
                "credit_days": 30,
            },
        )
        assert blocked.status_code == 409

        # Munim attempting to override returns 403
        munim_override = munim.post(
            "/bills",
            json={
                "bill_number": "NEW-001",
                "bill_date": today.isoformat(),
                "buyer_id": buyer["id"],
                "amount_paise": 25_000_00,
                "credit_days": 30,
                "override_warnings": True,
                "override_reason": "Trying to bypass",
            },
        )
        assert munim_override.status_code == 403

        # Owner override without reason returns 400
        no_reason = owner.post(
            "/bills",
            json={
                "bill_number": "NEW-001",
                "bill_date": today.isoformat(),
                "buyer_id": buyer["id"],
                "amount_paise": 25_000_00,
                "credit_days": 30,
                "override_warnings": True,
                "override_reason": "",
            },
        )
        assert no_reason.status_code == 400

        # Owner override WITH reason succeeds and writes AuditLog
        allowed = owner.post(
            "/bills",
            json={
                "bill_number": "NEW-001",
                "bill_date": today.isoformat(),
                "buyer_id": buyer["id"],
                "amount_paise": 25_000_00,
                "credit_days": 30,
                "transport_name": "VRL Logistics",
                "lr_number": "LR-901",
                "bale_count": 3,
                "override_warnings": True,
                "override_reason": "PDC received by broker",
            },
        )
        assert allowed.status_code == 201
        bill_id = allowed.json()["id"]

        logs = db_session.execute(
            select(AuditLog).where(
                AuditLog.entity_id == bill_id,
                AuditLog.action == "override_warnings",
            )
        ).scalars().all()
        assert len(logs) == 1
        assert logs[0].reason == "PDC received by broker"

    app.dependency_overrides.clear()


def test_bill_list_filters(db_session: Session) -> None:
    login_rate_limiter.reset()
    with _client_for(db_session) as client:
        assert client.post(
            "/auth/signup",
            json={
                "business_name": "Filter Textiles",
                "full_name": "Owner",
                "email": "owner@filter.in",
                "password": "OwnerPassword#1",
            },
        ).status_code == 201

        buyer = client.post(
            "/parties",
            json={"name": "Filter Buyer", "party_types": ["buyer"], "default_credit_days": 30},
        ).json()
        today = today_ist()

        def mk_bill(number: str, age_days: int, credit_days: int = 30) -> dict:
            r = client.post(
                "/bills",
                json={
                    "bill_number": number,
                    "bill_date": (today - timedelta(days=age_days)).isoformat(),
                    "buyer_id": buyer["id"],
                    "amount_paise": 10_000_00,
                    "credit_days": credit_days,
                },
            )
            assert r.status_code == 201
            return r.json()

        mk_bill("FRESH", 10, 30)     # not due
        b_over = mk_bill("OVER45", 45, 30)  # overdue, <60d old
        mk_bill("OLD65", 65, 30)     # overdue, 60+ days old
        mk_bill("OLD95", 95, 30)     # overdue, 90+ days old
        b_paid = mk_bill("PAID1", 20, 30)

        # Mark PAID1 as paid and OVER45 as disputed directly in DB for filter verification
        paid_row = db_session.execute(
            select(Bill).where(Bill.bill_number == "PAID1")
        ).scalar_one()
        paid_row.status = "paid"

        db_session.add(
            Dispute(
                business_id=paid_row.business_id,
                bill_id=uuid.UUID(b_over["id"]),
                raised_date=today,
                reason="Shade variation",
                disputed_amount_paise=2_000_00,
                status="open",
            )
        )
        db_session.commit()

        def nums(status_filter: str) -> set[str]:
            return {b["bill_number"] for b in client.get(f"/bills?status={status_filter}").json()}

        assert nums("all") == {"FRESH", "OVER45", "OLD65", "OLD95", "PAID1"}
        assert nums("not_due") == {"FRESH"}
        assert nums("overdue") == {"OVER45", "OLD65", "OLD95"}
        assert nums("60_plus") == {"OLD65", "OLD95"}
        assert nums("90_plus") == {"OLD95"}
        assert nums("disputed") == {"OVER45"}
        assert nums("paid") == {"PAID1"}

    app.dependency_overrides.clear()
