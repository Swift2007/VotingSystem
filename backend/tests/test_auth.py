"""Sign-in and roles (README §3 "Sign-in and eligibility check", §4 Security)."""
import pytest

from app.models import User
from tests.conftest import PASSWORD


def test_register_login_me_logout(client):
    r = client.post("/auth/register", json={"student_id": " CEN 01/00/24 ", "password": PASSWORD, "email": "s00@unilia.ac.mw", "full_name": "Sam"})
    assert r.status_code == 201
    body = r.json()
    assert body["user"]["student_id"] == "CEN 01/00/24" and body["user"]["role"] == "student"

    login = client.post("/auth/login", json={"student_id": "CEN 01/00/24", "password": PASSWORD})
    token = login.json()["access_token"]
    assert token != body["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    assert client.get("/auth/me", headers=headers).json()["full_name"] == "Sam"

    assert client.post("/auth/logout", headers=headers).status_code == 204
    assert client.get("/auth/me", headers=headers).status_code == 401


def test_duplicate_registration_and_bad_credentials(client):
    client.post("/auth/register", json={"student_id": "CEN 01/01/24", "password": PASSWORD, "email": "s01@unilia.ac.mw"})
    assert client.post("/auth/register", json={"student_id": "CEN 01/01/24", "password": PASSWORD, "email": "s01@unilia.ac.mw"}).status_code == 409
    assert client.post("/auth/login", json={"student_id": "CEN 01/01/24", "password": "wrong-password"}).status_code == 401
    assert client.post("/auth/login", json={"student_id": "nobody", "password": PASSWORD}).status_code == 401
    assert client.get("/auth/me").status_code == 401
    assert client.get("/auth/me", headers={"Authorization": "Bearer nope"}).status_code == 401


def test_password_is_hashed_and_token_not_stored(client, db):
    r = client.post("/auth/register", json={"student_id": "CEN 01/02/24", "password": PASSWORD, "email": "s02@unilia.ac.mw"})
    user = db.query(User).filter_by(student_id="CEN 01/02/24").one()
    assert PASSWORD not in user.password_hash and user.password_hash.startswith("pbkdf2_sha256$")
    from app.models import AuthSession
    assert all(s.token_hash != r.json()["access_token"] for s in db.query(AuthSession))


def test_lockout_after_repeated_failures(client, settings):
    client.post("/auth/register", json={"student_id": "CEN 01/03/24", "password": PASSWORD, "email": "s03@unilia.ac.mw"})
    for _ in range(settings.max_failed_logins):
        client.post("/auth/login", json={"student_id": "CEN 01/03/24", "password": "wrong-password"})
    r = client.post("/auth/login", json={"student_id": "CEN 01/03/24", "password": PASSWORD})
    assert r.status_code == 423


def test_self_registration_cannot_create_admins(client):
    r = client.post("/auth/register", json={"student_id": "CEN 01/07/24", "password": PASSWORD, "email": "s07@unilia.ac.mw", "role": "system_admin"})
    assert r.json()["user"]["role"] == "student"


def _register(client, sid="CEN 01/09/24", email="s9@unilia.ac.mw"):
    r = client.post("/auth/register", json={"student_id": sid, "password": PASSWORD, "email": email})
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def test_change_password(client):
    headers = _register(client)
    other = client.post("/auth/login", json={"student_id": "CEN 01/09/24", "password": PASSWORD}).json()["access_token"]
    bad = client.post("/auth/change-password", headers=headers, json={"current_password": "nope-nope", "new_password": "brand-new-pass-1"})
    assert bad.status_code == 400
    ok = client.post("/auth/change-password", headers=headers, json={"current_password": PASSWORD, "new_password": "brand-new-pass-1"})
    assert ok.status_code == 204
    assert client.get("/auth/me", headers=headers).status_code == 200  # this session stays
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {other}"}).status_code == 401  # others signed out
    assert client.post("/auth/login", json={"student_id": "CEN 01/09/24", "password": "brand-new-pass-1"}).status_code == 200
    assert client.post("/auth/login", json={"student_id": "CEN 01/09/24", "password": PASSWORD}).status_code == 401


def test_email_verification(client):
    headers = _register(client)
    assert client.get("/auth/me", headers=headers).json()["email_verified"] is False
    code = client.post("/auth/email/send-code", headers=headers).json()["dev_code"]
    wrong = "000000" if code != "000000" else "111111"
    assert client.post("/auth/email/verify", headers=headers, json={"code": wrong}).status_code == 400
    ok = client.post("/auth/email/verify", headers=headers, json={"code": code})
    assert ok.status_code == 200 and ok.json()["email_verified"] is True
    assert client.post("/auth/email/send-code", headers=headers).status_code == 409


def test_email_code_hidden_by_default_and_needs_login(client):
    from app.config import Settings
    assert Settings().dev_show_otp is False
    assert client.post("/auth/email/send-code").status_code == 401


@pytest.mark.parametrize("field,value", [
    ("student_id", "cen 01/05/24"), ("student_id", "CEN/01/05/24"), ("student_id", "CE 01/05/24"),
    ("student_id", "CEN 1/5/24"), ("email", "a@gmail.com"), ("email", "a@unilia.ac.mw.evil.com"),
    ("email", None), ("password", "short-1"),  # 7 characters ("password", "no-numbers-here"), ("password", "nosymbols12345"),
])
def test_registration_rules(client, field, value):
    body = {"student_id": "FSN 01/56/24", "email": "ok@unilia.ac.mw", "password": PASSWORD, field: value}
    assert client.post("/auth/register", json=body).status_code == 422


def test_registration_number_unique_ignoring_case(client, h):
    h.user("fsn 01/56/24")  # created outside the API, e.g. by a script
    body = {"student_id": "FSN 01/56/24", "email": "ok@unilia.ac.mw", "password": PASSWORD}
    assert client.post("/auth/register", json=body).status_code == 409


def test_role_change_for_registration_number_with_slashes(client, h):
    _register(client, "CEN 01/05/24", "c5@unilia.ac.mw")
    r = client.patch("/admin/users/CEN%2001%2F05%2F24/role", headers=h.user("root", "system_admin"),
                     json={"role": "auditor"})
    assert r.status_code == 200 and r.json()["role"] == "auditor"


def test_eight_character_password_is_accepted(client):
    body = {"student_id": "FSN 01/57/24", "email": "eight@unilia.ac.mw", "password": "pass-123"}
    assert client.post("/auth/register", json=body).status_code == 201
