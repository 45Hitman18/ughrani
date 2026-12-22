from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.main import app
from app.models import Bill, Party, User
from app.routes import login_rate_limiter
from app.seed import seed_database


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


@pytest.fixture()
def client(db_session: Session) -> Generator[TestClient, None, None]:
    def override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    login_rate_limiter.reset()
    with TestClient(app, base_url="https://testserver") as test_client:
        yield test_client
    app.dependency_overrides.clear()
    login_rate_limiter.reset()


def _signup(client: TestClient, business_name: str, email: str, password: str = "StrongPass#1"):
    return client.post(
        "/auth/signup",
        json={
            "business_name": business_name,
            "city": "Surat",
            "full_name": f"Owner of {business_name}",
            "email": email,
            "password": password,
        },
    )


def _new_client(db_session: Session) -> TestClient:
    def override_get_db() -> Generator[Session, None, None]:
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    return TestClient(app, base_url="https://testserver")


def test_signup_login_cookie_flags_and_logout(client: TestClient, monkeypatch) -> None:
    from app.config import settings

    monkeypatch.setattr(settings, "cookie_secure", True)
    resp = _signup(client, "Alpha Textiles", "owner@alpha.in")
    assert resp.status_code == 201
    data = resp.json()
    assert data["role"] == "owner"
    set_cookie = resp.headers.get("set-cookie", "").lower()
    assert "httponly" in set_cookie
    assert "secure" in set_cookie
    assert "samesite=lax" in set_cookie

    me = client.get("/auth/me")
    assert me.status_code == 200
    assert me.json()["email"] == "owner@alpha.in"

    logout = client.post("/auth/logout")
    assert logout.status_code == 204

    after_logout = client.get("/auth/me")
    assert after_logout.status_code == 401


def test_login_rate_limiting(client: TestClient) -> None:
    _signup(client, "Rate Limit Co", "owner@rate.in", password="CorrectPassword#1")
    client.post("/auth/logout")

    for _ in range(5):
        bad = client.post(
            "/auth/login",
            json={"email": "owner@rate.in", "password": "WrongPassword"},
        )
        assert bad.status_code == 401

    limited = client.post(
        "/auth/login",
        json={"email": "owner@rate.in", "password": "CorrectPassword#1"},
    )
    assert limited.status_code == 429


def test_rbac_owner_vs_munim(client: TestClient, db_session: Session) -> None:
    owner_resp = _signup(client, "Shree Textiles", "owner@shree.in")
    assert owner_resp.status_code == 201

    munim_resp = client.post(
        "/users/munim",
        json={
            "full_name": "Kantilal Munim",
            "email": "munim@shree.in",
            "password": "MunimPassword#1",
        },
    )
    assert munim_resp.status_code == 201
    assert munim_resp.json()["role"] == "munim"

    # Log in as munim in a separate client
    with _new_client(db_session) as munim_client:
        login = munim_client.post(
            "/auth/login",
            json={"email": "munim@shree.in", "password": "MunimPassword#1"},
        )
        assert login.status_code == 200

        # Munim cannot add another munim
        add_other = munim_client.post(
            "/users/munim",
            json={
                "full_name": "Other Munim",
                "email": "other@shree.in",
                "password": "MunimPassword#2",
            },
        )
        assert add_other.status_code == 403

        # Munim CAN create & edit party and bill
        party = munim_client.post(
            "/parties",
            json={
                "name": "Navkar Creation",
                "party_types": ["buyer"],
                "city": "Surat",
                "credit_limit_paise": 50000000,
                "default_credit_days": 60,
            },
        )
        assert party.status_code == 201
        party_id = party.json()["id"]

        edited_party = munim_client.patch(
            f"/parties/{party_id}",
            json={"city": "Ahmedabad"},
        )
        assert edited_party.status_code == 200
        assert edited_party.json()["city"] == "Ahmedabad"

        bill = munim_client.post(
            "/bills",
            json={
                "bill_number": "ST-001",
                "bill_date": "2026-10-01",
                "buyer_id": party_id,
                "amount_paise": 42000000,
                "credit_days": 60,
                "transport_name": "VRL Logistics",
                "lr_number": "LR-1001",
                "bale_count": 4,
            },
        )
        assert bill.status_code == 201
        assert bill.json()["due_date"] == "2026-11-30"
        bill_id = bill.json()["id"]

        edited_bill = munim_client.patch(
            f"/bills/{bill_id}",
            json={"bale_count": 5},
        )
        assert edited_bill.status_code == 200
        assert edited_bill.json()["bale_count"] == 5

        # Munim CANNOT change credit limit, void bill, or export
        assert (
            munim_client.patch(
                f"/parties/{party_id}/credit-limit",
                json={"credit_limit_paise": 90000000},
            ).status_code
            == 403
        )
        assert (
            munim_client.post(
                f"/bills/{bill_id}/void",
                json={"reason": "Duplicate entry"},
            ).status_code
            == 403
        )
        assert munim_client.get("/export").status_code == 403

    # Owner CAN change credit limit, void bill, and export
    assert (
        client.patch(
            f"/parties/{party_id}/credit-limit",
            json={"credit_limit_paise": 90000000, "reason": "Increased season limit"},
        ).status_code
        == 200
    )
    voided = client.post(
        f"/bills/{bill_id}/void",
        json={"reason": "Entered wrong buyer"},
    )
    assert voided.status_code == 200
    assert voided.json()["is_voided"] is True
    assert voided.json()["status"] == "voided"

    exported = client.get("/export")
    assert exported.status_code == 200
    assert len(exported.json()["bills"]) == 1


def test_cross_tenant_isolation_by_id(db_session: Session) -> None:
    with _new_client(db_session) as client_a, _new_client(db_session) as client_b:
        assert _signup(client_a, "Business A", "owner@biz-a.in").status_code == 201
        assert _signup(client_b, "Business B", "owner@biz-b.in").status_code == 201

        party_b = client_b.post(
            "/parties",
            json={"name": "Secret Buyer B", "party_types": ["buyer"]},
        )
        assert party_b.status_code == 201
        party_b_id = party_b.json()["id"]

        bill_b = client_b.post(
            "/bills",
            json={
                "bill_number": "SHARED-001",
                "bill_date": "2026-10-01",
                "buyer_id": party_b_id,
                "amount_paise": 10000000,
                "credit_days": 45,
            },
        )
        assert bill_b.status_code == 201
        bill_b_id = bill_b.json()["id"]

        # Same bill_number is allowed in Business A
        party_a = client_a.post(
            "/parties",
            json={"name": "Buyer A", "party_types": ["buyer"]},
        )
        assert party_a.status_code == 201
        bill_a = client_a.post(
            "/bills",
            json={
                "bill_number": "SHARED-001",
                "bill_date": "2026-10-01",
                "buyer_id": party_a.json()["id"],
                "amount_paise": 20000000,
                "credit_days": 60,
            },
        )
        assert bill_a.status_code == 201

        # Duplicate bill_number in Business A is rejected
        dup_a = client_a.post(
            "/bills",
            json={
                "bill_number": "SHARED-001",
                "bill_date": "2026-10-02",
                "buyer_id": party_a.json()["id"],
                "amount_paise": 5000000,
                "credit_days": 60,
            },
        )
        assert dup_a.status_code == 409

        # Business A cannot read, modify, or void Business B's records by ID
        assert client_a.get(f"/parties/{party_b_id}").status_code == 404
        assert client_a.patch(f"/parties/{party_b_id}", json={"city": "Hack"}).status_code == 404
        assert (
            client_a.patch(
                f"/parties/{party_b_id}/credit-limit",
                json={"credit_limit_paise": 0},
            ).status_code
            == 404
        )
        assert client_a.get(f"/bills/{bill_b_id}").status_code == 404
        assert client_a.patch(f"/bills/{bill_b_id}", json={"bale_count": 99}).status_code == 404
        assert (
            client_a.post(f"/bills/{bill_b_id}/void", json={"reason": "cross tenant"}).status_code
            == 404
        )

        # Business A cannot create a bill referencing Business B's buyer
        cross_bill = client_a.post(
            "/bills",
            json={
                "bill_number": "CROSS-001",
                "bill_date": "2026-10-01",
                "buyer_id": party_b_id,
                "amount_paise": 5000000,
                "credit_days": 45,
            },
        )
        assert cross_bill.status_code == 404

        # List and export only contain Business A's data
        parties_a = client_a.get("/parties").json()
        bills_a = client_a.get("/bills").json()
        export_a = client_a.get("/export").json()
        assert [p["name"] for p in parties_a] == ["Buyer A"]
        assert len(bills_a) == 1 and bills_a[0]["id"] == bill_a.json()["id"]
        assert len(export_a["parties"]) == 1 and len(export_a["bills"]) == 1


def test_seed_script_counts_and_idempotency(db_session: Session) -> None:
    first = seed_database(db_session)
    assert first == {"brokers": 2, "buyers": 8, "mills": 2, "bills": 30}

    second = seed_database(db_session)
    assert second == {"skipped": 1}

    parties = db_session.execute(select(Party)).scalars().all()
    bills = db_session.execute(select(Bill)).scalars().all()
    users = db_session.execute(select(User)).scalars().all()

    assert len(users) == 2
    assert sum(1 for p in parties if "broker" in p.party_types) == 2
    assert sum(1 for p in parties if "buyer" in p.party_types) == 8
    assert sum(1 for p in parties if "job_worker" in p.party_types) == 2
    assert len(bills) == 30


def test_parties_search_filter_duplicate_warning_and_summary(client: TestClient) -> None:
    assert _signup(client, "Party Ops Co", "owner@partyops.in").status_code == 201

    broker = client.post(
        "/parties",
        json={
            "name": "Shah Dalal Agency",
            "contact_person": "Mahesh Bhai",
            "party_types": ["broker"],
            "city": "Surat",
            "phone": "98250 11111",
            "commission_bps": 150,
            "preferred_language": "gu",
        },
    )
    assert broker.status_code == 201
    assert broker.json()["preferred_language"] == "gu"
    assert broker.json()["contact_person"] == "Mahesh Bhai"

    buyer = client.post(
        "/parties",
        json={
            "name": "Radhe Sarees",
            "contact_person": "Ramesh Bhai",
            "party_types": ["buyer"],
            "primary_broker_id": broker.json()["id"],
            "city": "Jetpur",
            "phone": "98250-22222",
            "credit_limit_paise": 50000000,
            "default_credit_days": 60,
            "preferred_language": "hi",
        },
    )
    assert buyer.status_code == 201
    buyer_id = buyer.json()["id"]

    # Type filter
    only_brokers = client.get("/parties?party_type=broker").json()
    assert [p["name"] for p in only_brokers] == ["Shah Dalal Agency"]

    # Search by contact person
    found = client.get("/parties?search=ramesh").json()
    assert [p["name"] for p in found] == ["Radhe Sarees"]

    # Duplicate warning on name and normalized phone
    dups = client.get("/parties/check-duplicate?name=radhe%20sarees&phone=9825022222").json()
    assert len(dups) == 1
    assert set(dups[0]["matched_on"]) == {"name", "phone"}

    # Excluding self suppresses warning during edit
    dups_excl = client.get(
        f"/parties/check-duplicate?name=radhe%20sarees&exclude_id={buyer_id}"
    ).json()
    assert dups_excl == []

    # Summary defaults to 0 when no bills exist
    summary = client.get(f"/parties/{buyer_id}/summary").json()
    assert summary["outstanding_paise"] == 0
    assert summary["overdue_paise"] == 0
    assert summary["disputed_paise"] == 0
    assert summary["bills_count"] == 0
