from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.config import settings
from app.db import Base, get_db
from app.main import app
from app.models import Challan, ChallanReceipt, Cheque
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


def test_audit_logs_csv_export_voids_idempotency_and_password_reset(
    db_session: Session, monkeypatch
) -> None:
    monkeypatch.setattr(settings, "app_env", "development")
    login_rate_limiter.reset()
    app.dependency_overrides[get_db] = lambda: db_session
    today = today_ist()

    with TestClient(app, base_url="https://testserver") as owner, TestClient(
        app, base_url="https://testserver"
    ) as munim:
        assert owner.post(
            "/auth/signup",
            json={
                "business_name": "Audit Textiles",
                "full_name": "Owner",
                "email": "owner@audit.in",
                "password": "OwnerPassword#1",
            },
        ).status_code == 201
        assert owner.post(
            "/users/munim",
            json={
                "full_name": "Munim",
                "email": "munim@audit.in",
                "password": "MunimPassword#1",
            },
        ).status_code == 201
        assert munim.post(
            "/auth/login",
            json={"email": "munim@audit.in", "password": "MunimPassword#1"},
        ).status_code == 200

        buyer = owner.post(
            "/parties",
            json={"name": "Audit Buyer", "party_types": ["buyer"], "default_credit_days": 60},
        ).json()
        mill = owner.post(
            "/parties",
            json={"name": "Audit Mill", "party_types": ["job_worker"]},
        ).json()
        bill = owner.post(
            "/bills",
            json={
                "bill_number": "A-101",
                "bill_date": today.isoformat(),
                "buyer_id": buyer["id"],
                "amount_paise": 40_000_00,
                "credit_days": 60,
            },
        ).json()

        # Idempotent cheque create
        chq_payload = {
            "buyer_id": buyer["id"],
            "cheque_number": "880011",
            "bank_name": "HDFC",
            "amount_paise": 40_000_00,
            "cheque_date": today.isoformat(),
            "linked_bill_ids": [bill["id"]],
        }
        c1 = owner.post("/cheques", json=chq_payload, headers={"Idempotency-Key": "chq-1"})
        c2 = owner.post("/cheques", json=chq_payload, headers={"Idempotency-Key": "chq-1"})
        assert c1.status_code == 201 and c2.status_code == 201
        assert c1.json()["id"] == c2.json()["id"]
        assert len(db_session.execute(select(Cheque)).scalars().all()) == 1
        chq_id = c1.json()["id"]

        # Clear then owner void cheque -> reverses linked payment!
        assert owner.post(f"/cheques/{chq_id}/transition", json={"status": "cleared"}).status_code == 200
        assert owner.get(f"/bills/{bill['id']}/buckets").json()["paid_paise"] == 40_000_00
        assert munim.post(f"/cheques/{chq_id}/void", json={"reason": "no"}).status_code == 403
        assert owner.post(f"/cheques/{chq_id}/void", json={"reason": "Cancelled entry"}).status_code == 200
        assert owner.get(f"/bills/{bill['id']}/buckets").json()["paid_paise"] == 0

        # Idempotent challan + receipt create + owner void
        ch_payload = {
            "challan_number": "DC-A1",
            "challan_date": today.isoformat(),
            "job_worker_id": mill["id"],
            "process": "dyeing",
            "unit": "meters",
            "sent_qty": "500",
            "rate_per_unit_paise": 1000,
        }
        k1 = owner.post("/challans", json=ch_payload, headers={"Idempotency-Key": "chal-1"})
        k2 = owner.post("/challans", json=ch_payload, headers={"Idempotency-Key": "chal-1"})
        assert k1.status_code == 201 and k2.status_code == 201
        assert len(db_session.execute(select(Challan)).scalars().all()) == 1
        ch_id = k1.json()["id"]

        rec_payload = {
            "receipt_number": "GRN-A1",
            "receipt_date": today.isoformat(),
            "lines": [{"challan_id": ch_id, "fresh_qty": "200", "damaged_qty": "0"}],
        }
        r1 = owner.post("/challan-receipts", json=rec_payload, headers={"Idempotency-Key": "rec-1"})
        r2 = owner.post("/challan-receipts", json=rec_payload, headers={"Idempotency-Key": "rec-1"})
        assert r1.status_code == 201 and r2.status_code == 201
        assert len(db_session.execute(select(ChallanReceipt)).scalars().all()) == 1
        rec_id = r1.json()["id"]

        # Void receipt -> restores pending qty back to 500
        assert munim.post(f"/challan-receipts/{rec_id}/void", json={"reason": "no"}).status_code == 403
        assert owner.post(f"/challan-receipts/{rec_id}/void", json={"reason": "Wrong GRN"}).status_code == 200
        assert owner.get("/challans").json()[0]["pending_qty"] == "500.000"

        # Void challan
        assert munim.post(f"/challans/{ch_id}/void", json={"reason": "no"}).status_code == 403
        assert owner.post(f"/challans/{ch_id}/void", json={"reason": "Mistake"}).status_code == 200

        # Audit logs (owner only)
        assert munim.get("/audit-logs").status_code == 403
        logs = owner.get("/audit-logs").json()
        assert len(logs) >= 5
        assert all("actor_name" in item for item in logs)

        # CSV export (owner only, UTF-8 BOM)
        assert munim.get("/export/csv?dataset=bills").status_code == 403
        for ds in ("bills", "payments", "parties", "challans"):
            csv_resp = owner.get(f"/export/csv?dataset={ds}")
            assert csv_resp.status_code == 200
            assert csv_resp.content.startswith(b"\xef\xbb\xbf")

        # Forgot & reset password flow
        fg = owner.post("/auth/forgot-password", json={"email": "owner@audit.in"})
        assert fg.status_code == 200
        tok = fg.json()["dev_reset_token"]
        assert owner.post(
            "/auth/reset-password",
            json={"token": tok, "new_password": "ResetPassword#9"},
        ).status_code == 200
        # Token cannot be reused
        assert owner.post(
            "/auth/reset-password",
            json={"token": tok, "new_password": "ResetPassword#10"},
        ).status_code == 400
        # Old password rejected, new password accepted
        assert owner.post(
            "/auth/login",
            json={"email": "owner@audit.in", "password": "OwnerPassword#1"},
        ).status_code == 401
        assert owner.post(
            "/auth/login",
            json={"email": "owner@audit.in", "password": "ResetPassword#9"},
        ).status_code == 200

    app.dependency_overrides.clear()
