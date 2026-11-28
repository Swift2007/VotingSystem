"""Sign in by email or registration number, and the staff stats endpoint."""
from conftest import PASSWORD


def test_register_with_email_then_login_by_either(h):
    r = h.client.post("/auth/register", json={
        "student_id": "BEH/01/29/24", "email": "A.Okafor@unilia.ac.mw", "password": PASSWORD})
    assert r.status_code == 201, r.text
    assert r.json()["user"]["email"] == "a.okafor@unilia.ac.mw"
    for who in ("BEH/01/29/24", "beh/01/29/24", "a.okafor@unilia.ac.mw", "A.Okafor@Unilia.ac.mw"):
        ok = h.client.post("/auth/login", json={"student_id": who, "password": PASSWORD})
        assert ok.status_code == 200, who


def test_duplicate_email_is_rejected(h):
    body = {"email": "x@unilia.ac.mw", "password": PASSWORD}
    assert h.client.post("/auth/register", json={**body, "student_id": "CEN/02/01/24"}).status_code == 201
    assert h.client.post("/auth/register", json={**body, "student_id": "CEN/02/02/24"}).status_code == 409


def test_stats_counts_users_and_open_elections(h, admin):
    h.user("s1")
    h.user("s2")
    eid, _ = h.election(admin)
    h.open(eid)
    sysadmin = h.user("sys", "system_admin")
    stats = h.client.get("/admin/stats", headers=sysadmin).json()
    assert stats["users_by_role"]["student"] == 2
    assert stats["elections_by_status"]["open"] == 1
    assert stats["open_elections"][0]["id"] == eid
    assert h.client.get("/admin/stats", headers=h.user("s3")).status_code == 403
