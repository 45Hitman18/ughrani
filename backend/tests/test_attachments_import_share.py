from collections.abc import Generator
from datetime import date
import io
import tempfile

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.config import settings
from app.db import Base, get_db
from app.main import app
from app.routes import login_rate_limiter
from app.services.import_service import parse_flexible_date, parse_rupees_to_paise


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


def _signup_owner(client: TestClient, email="owner-ais@example.com", biz="Surat Looms"):
    resp = client.post(
        "/auth/signup",
        json={
            "business_name": biz,
            "business_city": "Surat",
            "full_name": "Kishorbhai",
            "email": email,
            "password": "StrongPassword#1",
        },
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def test_parse_helpers():
    assert parse_rupees_to_paise("₹1,25,000.50") == 12500050
    assert parse_rupees_to_paise("45000 Dr") == 4500000
    assert parse_rupees_to_paise("12,300.00 Cr") == 1230000
    assert parse_flexible_date("15-12-2026") == date(2026, 12, 15)
    assert parse_flexible_date("2026-12-15") == date(2026, 12, 15)
    assert parse_flexible_date("15 Dec 2026") == date(2026, 12, 15)


def test_attachments_tally_import_and_share_links(db_session: Session, monkeypatch):
    login_rate_limiter.reset()
    app.dependency_overrides[get_db] = lambda: db_session
    monkeypatch.setattr(settings, "cookie_secure", True)

    try:
        with tempfile.TemporaryDirectory() as tmpdir, TestClient(
            app, base_url="https://testserver"
        ) as client:
            monkeypatch.setattr(settings, "upload_dir", tmpdir)

            _signup_owner(client, "owner-ais@example.com", "Surat Looms")

            # 1. Create a party and a bill
            party = client.post(
                "/parties",
                json={
                    "name": "Radhe Sarees",
                    "party_types": ["buyer"],
                    "city": "Surat",
                    "default_credit_days": 60,
                },
            )
            assert party.status_code == 201, party.text
            party_id = party.json()["id"]

            bill = client.post(
                "/bills",
                json={
                    "bill_number": "SL-101",
                    "bill_date": "2026-11-01",
                    "buyer_id": party_id,
                    "amount_paise": 5000000,  # ₹50,000
                    "credit_days": 60,
                    "lr_number": "LR-555",
                },
            )
            assert bill.status_code == 201, bill.text
            bill_id = bill.json()["id"]

            # --- Attachment upload, list, fetch, void ---
            fake_png = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDRfake"
            up = client.post(
                "/attachments",
                data={
                    "entity_type": "bill",
                    "entity_id": bill_id,
                    "category": "lr_bilty",
                    "caption": "VRL Bilty copy",
                },
                files={"file": ("bilty.png", io.BytesIO(fake_png), "image/png")},
            )
            assert up.status_code == 201, up.text
            att_id = up.json()["id"]
            assert up.json()["category"] == "lr_bilty"

            listed = client.get(f"/attachments?entity_type=bill&entity_id={bill_id}")
            assert listed.status_code == 200
            assert len(listed.json()) == 1

            served = client.get(f"/attachments/{att_id}/file")
            assert served.status_code == 200
            assert served.headers["content-type"].startswith("image/png")
            assert served.content == fake_png

            # Unsupported mime rejected
            bad = client.post(
                "/attachments",
                data={"entity_type": "bill", "entity_id": bill_id, "category": "other"},
                files={"file": ("script.exe", io.BytesIO(b"mz"), "application/octet-stream")},
            )
            assert bad.status_code == 400

            # --- Tally CSV Import (Bills: dry run -> commit) ---
            bills_csv = (
                "Bill No,Date,Party Name,Amount,Credit Days,LR No\n"
                "SL-101,01-11-2026,Radhe Sarees,50000,60,LR-555\n"  # duplicate
                'TALLY-201,05-12-2026,Radhe Sarees,"₹75,000.00",45,LR-777\n'
                "TALLY-202,06-12-2026,New Surat Buyer,30000,60,LR-778\n"
            ).encode("utf-8")

            dry = client.post(
                "/import/tally-csv",
                data={"dataset": "bills", "dry_run": "true", "create_missing_parties": "true"},
                files={"file": ("sales.csv", io.BytesIO(bills_csv), "text/csv")},
            )
            assert dry.status_code == 200, dry.text
            dry_data = dry.json()
            assert dry_data["dry_run"] is True
            assert dry_data["skipped_count"] == 1
            assert dry_data["imported_count"] == 2
            assert "New Surat Buyer" in dry_data["created_parties"]

            real = client.post(
                "/import/tally-csv",
                data={"dataset": "bills", "dry_run": "false", "create_missing_parties": "true"},
                files={"file": ("sales.csv", io.BytesIO(bills_csv), "text/csv")},
            )
            assert real.status_code == 200, real.text
            assert real.json()["imported_count"] == 2
            assert real.json()["skipped_count"] == 1

            # --- Tally CSV Import (Payments auto-allocate oldest first) ---
            pay_csv = (
                "Date,Party Name,Amount,Katauti,Mode,Reference\n"
                "10-12-2026,Radhe Sarees,40000,0,UPI,UTR9001\n"
            ).encode("utf-8")
            pay_imp = client.post(
                "/import/tally-csv",
                data={"dataset": "payments", "dry_run": "false", "create_missing_parties": "false"},
                files={"file": ("receipts.csv", io.BytesIO(pay_csv), "text/csv")},
            )
            assert pay_imp.status_code == 200, pay_imp.text
            assert pay_imp.json()["imported_count"] == 1

            # --- Expiring Read-Only Statement Share Link ---
            link_resp = client.post(f"/parties/{party_id}/share-links?expires_days=14")
            assert link_resp.status_code == 201, link_resp.text
            link_data = link_resp.json()
            token = link_data["token"]
            link_id = link_data["id"]

            # Public endpoint works even after logout (no session cookie)
            client.post("/auth/logout")
            pub = client.get(f"/public/statement/{token}")
            assert pub.status_code == 200, pub.text
            pub_data = pub.json()
            assert pub_data["business"]["name"] == "Surat Looms"
            assert pub_data["party"]["name"] == "Radhe Sarees"
            assert pub_data["summary"]["total_billed_paise"] == 12500000  # 50k + 75k
            assert pub_data["summary"]["paid_paise"] == 4000000  # 40k imported

            # Login back, verify view_count incremented, void attachment, revoke share link
            login = client.post(
                "/auth/login",
                json={"email": "owner-ais@example.com", "password": "StrongPassword#1"},
            )
            assert login.status_code == 200

            links = client.get(f"/parties/{party_id}/share-links").json()
            assert links[0]["view_count"] == 1

            void_att = client.post(f"/attachments/{att_id}/void", json={"reason": "Wrong photo"})
            assert void_att.status_code == 200
            assert client.get(f"/attachments?entity_type=bill&entity_id={bill_id}").json() == []

            rev = client.post(f"/share-links/{link_id}/revoke")
            assert rev.status_code == 200
            assert rev.json()["status"] == "revoked"

            client.post("/auth/logout")
            assert client.get(f"/public/statement/{token}").status_code == 410
    finally:
        app.dependency_overrides.clear()
