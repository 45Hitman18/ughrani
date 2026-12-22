from collections.abc import Generator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

from app.db import Base, get_db
from app.main import app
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


def test_profile_edit_password_change_and_team_scoping(db_session: Session) -> None:
    login_rate_limiter.reset()
    app.dependency_overrides[get_db] = lambda: db_session

    with TestClient(app, base_url="https://testserver") as owner, TestClient(
        app, base_url="https://testserver"
    ) as munim:
        assert owner.post(
            "/auth/signup",
            json={
                "business_name": "Old Mill Co",
                "city": "Surat",
                "full_name": "Owner One",
                "email": "owner@profile.in",
                "password": "OldPassword#1",
            },
        ).status_code == 201

        assert owner.post(
            "/users/munim",
            json={
                "full_name": "Munim One",
                "email": "munim@profile.in",
                "password": "MunimPassword#1",
            },
        ).status_code == 201

        assert munim.post(
            "/auth/login",
            json={"email": "munim@profile.in", "password": "MunimPassword#1"},
        ).status_code == 200

        # Owner updates profile & business details
        upd = owner.patch(
            "/profile",
            json={
                "full_name": "Owner Updated",
                "phone": "9825099999",
                "business_name": "New Surat Textiles",
                "business_city": "Ahmedabad",
            },
        )
        assert upd.status_code == 200
        assert upd.json()["user"]["full_name"] == "Owner Updated"
        assert upd.json()["business_name"] == "New Surat Textiles"

        # Munim can edit own name/phone, NOT business details
        assert munim.patch("/profile", json={"full_name": "Munim Updated"}).status_code == 200
        assert munim.patch("/profile", json={"business_name": "Hacked"}).status_code == 403

        # Wrong current password rejected
        assert owner.post(
            "/auth/change-password",
            json={"current_password": "Wrong", "new_password": "NewPassword#2"},
        ).status_code == 400

        # Correct password change succeeds & login works with new password
        assert owner.post(
            "/auth/change-password",
            json={"current_password": "OldPassword#1", "new_password": "NewPassword#2"},
        ).status_code == 200

        owner.post("/auth/logout")
        assert owner.post(
            "/auth/login",
            json={"email": "owner@profile.in", "password": "OldPassword#1"},
        ).status_code == 401
        assert owner.post(
            "/auth/login",
            json={"email": "owner@profile.in", "password": "NewPassword#2"},
        ).status_code == 200

        # Team list is owner-only
        assert munim.get("/users").status_code == 403
        team = owner.get("/users").json()
        assert len(team) == 2

    app.dependency_overrides.clear()
