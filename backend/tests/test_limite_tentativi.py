"""Blocco temporaneo dopo troppe password sbagliate (area admin e login soci)."""
import server


def test_login_admin_bloccato_dopo_troppi_errori(client):
    for _ in range(server.AUTH_MAX_FAILURES):
        assert client.post("/api/admin/login", json={"token": "sbagliata"}).status_code == 401
    r = client.post("/api/admin/login", json={"token": "sbagliata"})
    assert r.status_code == 429
    # Durante il blocco non passa nemmeno la password giusta: chi tira a indovinare non sa se l'ha trovata.
    assert client.post("/api/admin/login", json={"token": "test-admin-token"}).status_code == 429


def test_token_admin_sbagliato_sulle_rotte_conta_come_tentativo(client):
    bad = {"Authorization": "Bearer sbagliata"}
    for _ in range(server.AUTH_MAX_FAILURES):
        assert client.get("/api/admin/donations", headers=bad).status_code == 401
    assert client.get("/api/admin/donations", headers=bad).status_code == 429


def test_blocco_vale_per_un_solo_indirizzo(client):
    for _ in range(server.AUTH_MAX_FAILURES):
        client.post("/api/admin/login", json={"token": "sbagliata"}, headers={"X-Forwarded-For": "203.0.113.1"})
    altro_ip = {"X-Forwarded-For": "203.0.113.2"}
    assert client.post("/api/admin/login", json={"token": "test-admin-token"}, headers=altro_ip).status_code == 200


def test_senza_admin_token_l_area_admin_resta_chiusa(client, monkeypatch):
    monkeypatch.setattr(server, "ADMIN_TOKEN", "")
    assert client.post("/api/admin/login", json={"token": ""}).status_code == 401
    assert client.get("/api/admin/donations", headers={"Authorization": "Bearer "}).status_code == 401


def test_login_socio_bloccato_dopo_troppi_errori(client, make_member):
    make_member("socia@example.com")
    client.post("/api/auth/register", json={
        "email": "socia@example.com", "password": "password-giusta", "name": "Socia",
        "privacy_accepted": True,
    })
    wrong = {"email": "socia@example.com", "password": "sbagliata!"}
    for _ in range(server.AUTH_MAX_FAILURES):
        assert client.post("/api/auth/login", json=wrong).status_code == 401
    r = client.post("/api/auth/login", json={"email": "socia@example.com", "password": "password-giusta"})
    assert r.status_code == 429
