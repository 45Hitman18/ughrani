from collections.abc import Generator
from datetime import timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.main import app
from app.models.base import today_ist
from app.routes import login_rate_limiter
from app.services.job_work_service import compute_shrinkage_and_shortage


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


def test_shrinkage_and_shortage_exact_decimal_math() -> None:
    pct1, short1 = compute_shrinkage_and_shortage(
        Decimal("1000"), Decimal("955"), Decimal("4.5")
    )
    assert pct1 == Decimal("4.50")
    assert short1 == Decimal("0.000")

    pct2, short2 = compute_shrinkage_and_shortage(
        Decimal("1000"), Decimal("880"), Decimal("4.5")
    )
    assert pct2 == Decimal("12.00")
    assert short2 == Decimal("75.000")


def test_multi_challan_delivery_close_over_receipt_and_statement(
    db_session: Session,
) -> None:
    login_rate_limiter.reset()
    app.dependency_overrides[get_db] = lambda: db_session
    today = today_ist()

    with TestClient(app, base_url="https://testserver") as owner, TestClient(
        app, base_url="https://testserver"
    ) as munim:
        assert owner.post(
            "/auth/signup",
            json={
                "business_name": "Grey Loom Co",
                "full_name": "Owner",
                "email": "owner@loom.in",
                "password": "OwnerPassword#1",
            },
        ).status_code == 201
        assert owner.post(
            "/users/munim",
            json={
                "full_name": "Munim",
                "email": "munim@loom.in",
                "password": "MunimPassword#1",
            },
        ).status_code == 201
        assert munim.post(
            "/auth/login",
            json={"email": "munim@loom.in", "password": "MunimPassword#1"},
        ).status_code == 200

        mill = owner.post(
            "/parties",
            json={"name": "Ganesh Dyeing Mills", "party_types": ["job_worker"], "city": "Surat"},
        ).json()

        c1 = owner.post(
            "/challans",
            json={
                "challan_number": "DC-101",
                "challan_date": (today - timedelta(days=10)).isoformat(),
                "job_worker_id": mill["id"],
                "process": "dyeing",  # default allowed 4.5%
                "unit": "meters",
                "sent_qty": "1000",
                "lot_number": "LOT-A",
                "rate_per_unit_paise": 1200,  # ₹12/m
                "expected_return_date": (today - timedelta(days=2)).isoformat(),  # late
            },
        ).json()
        assert c1["allowed_shrinkage_pct"] == "4.50"
        assert c1["is_late"] is True

        c2 = owner.post(
            "/challans",
            json={
                "challan_number": "DC-102",
                "challan_date": (today - timedelta(days=5)).isoformat(),
                "job_worker_id": mill["id"],
                "process": "dyeing",
                "unit": "meters",
                "sent_qty": "1000",
                "lot_number": "LOT-B",
                "rate_per_unit_paise": 1200,
                "allowed_shrinkage_pct": "4.5",
                "expected_return_date": (today + timedelta(days=5)).isoformat(),
            },
        ).json()

        # Single inward delivery spanning BOTH challans!
        rec = owner.post(
            "/challan-receipts",
            json={
                "receipt_number": "GRN-501",
                "receipt_date": today.isoformat(),
                "lines": [
                    {
                        "challan_id": c1["id"],
                        "lot_number": "LOT-A",
                        "colour": "Cobalt",
                        "fresh_qty": "955",
                        "damaged_qty": "0",
                    },
                    {
                        "challan_id": c2["id"],
                        "lot_number": "LOT-B",
                        "colour": "Black",
                        "fresh_qty": "870",
                        "damaged_qty": "10",
                    },
                ],
            },
        )
        assert rec.status_code == 201
        assert rec.json()["lines_count"] == 2
        assert set(rec.json()["challan_ids"]) == {c1["id"], c2["id"]}

        # Close both challans and check exact shortage math
        closed1 = owner.post(f"/challans/{c1['id']}/close").json()
        assert closed1["status"] == "closed"
        assert closed1["actual_shrinkage_pct"] == "4.50"
        assert closed1["shortage_qty"] == "0.000"
        assert closed1["shrinkage_above_limit"] is False

        closed2 = owner.post(f"/challans/{c2['id']}/close").json()
        assert closed2["status"] == "closed"
        assert closed2["actual_shrinkage_pct"] == "12.00"
        assert closed2["shortage_qty"] == "75.000"
        assert closed2["shrinkage_above_limit"] is True

        # Receiving more than sent without owner confirmation -> 409
        over_blocked = owner.post(
            "/challan-receipts",
            json={
                "receipt_number": "GRN-502",
                "receipt_date": today.isoformat(),
                "lines": [{"challan_id": c1["id"], "fresh_qty": "100", "damaged_qty": "0"}],
            },
        )
        assert over_blocked.status_code == 409

        # Munim cannot confirm over-receipt -> 403
        over_munim = munim.post(
            "/challan-receipts",
            json={
                "receipt_number": "GRN-502",
                "receipt_date": today.isoformat(),
                "owner_confirm_over_receipt": True,
                "lines": [{"challan_id": c1["id"], "fresh_qty": "100", "damaged_qty": "0"}],
            },
        )
        assert over_munim.status_code == 403

        # Owner can confirm over-receipt
        over_owner = owner.post(
            "/challan-receipts",
            json={
                "receipt_number": "GRN-502",
                "receipt_date": today.isoformat(),
                "owner_confirm_over_receipt": True,
                "lines": [{"challan_id": c1["id"], "fresh_qty": "100", "damaged_qty": "0"}],
            },
        )
        assert over_owner.status_code == 201

        # Dashboard checks
        dash = owner.get("/job-work/dashboard").json()
        assert len(dash["high_shrinkage_challans"]) == 1
        assert dash["high_shrinkage_challans"][0]["challan_number"] == "DC-102"

        # Monthly mill statement PDF
        stmt = owner.get(
            f"/job-work/mill-statement?mill_id={mill['id']}&year={today.year}&month={today.month}"
            f"&shortage_recovery_rate_paise=5000&damage_recovery_rate_paise=2000"
        ).json()
        assert stmt["shortage_qty"] == "75.000"
        assert stmt["damaged_qty"] == "10.000"

        pdf = owner.get(
            f"/job-work/mill-statement.pdf?mill_id={mill['id']}&year={today.year}&month={today.month}"
            f"&shortage_recovery_rate_paise=5000&damage_recovery_rate_paise=2000"
        )
        assert pdf.status_code == 200
        assert pdf.headers["content-type"] == "application/pdf"
        assert pdf.content.startswith(b"%PDF-")

    app.dependency_overrides.clear()
