"""Login dei soci, recupero password e protezione dell'area admin."""
from datetime import datetime, timedelta, timezone

import pytest

import server
from helpers import run

# Tutte le rotte /api/admin/* devono rispondere 401 senza la password admin.
ADMIN_ROUTES = [
    (r.path, sorted(r.methods - {"HEAD", "OPTIONS"})[0])
    for r in server.app.routes
    if getattr(r, "path", "").startswith("/api/admin/") and r.path != "/api/admin/login"
]


def _fill(path):
    return path.replace("{", "x").replace("}", "")


# ---------------------------------------------------------------- area admin

def test_ci_sono_rotte_admin_da_controllare():
    assert len(ADMIN_ROUTES) > 50


@pytest.mark.parametrize("path,method", ADMIN_ROUTES, ids=[f"{m} {p}" for p, m in ADMIN_ROUTES])
def test_rotta_admin_rifiuta_chi_non_ha_la_password(client, path, method):
    r = client.request(method, _fill(path), json={})
    assert r.status_code == 401, f"{method} {path} risponde {r.status_code} senza password admin"


@pytest.mark.parametrize("path,method", ADMIN_ROUTES, ids=[f"{m} {p}" for p, m in ADMIN_ROUTES])
def test_rotta_admin_rifiuta_password_sbagliata(client, path, method):
    r = client.request(method, _fill(path), json={}, headers={"Authorization": "Bearer sbagliata"})
    assert r.status_code == 401


def test_rotta_admin_rifiuta_il_token_di_un_socio(client, make_member):
    make_member("socio@example.com")
    token = client.post("/api/auth/register", json={
        "email": "socio@example.com", "password": "password123", "name": "Socio", "privacy_accepted": True,
    }).json()["token"]
    r = client.get("/api/admin/members", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 403  # account valido ma senza ruolo nell'area admin


def test_rotta_admin_funziona_con_la_password_giusta(client, admin_headers):
    r = client.get("/api/admin/donations", headers=admin_headers)
    assert r.status_code == 200
    assert r.json() == []


def test_login_admin(client):
    assert client.post("/api/admin/login", json={"token": "test-admin-token"}).status_code == 200
    assert client.post("/api/admin/login", json={"token": "admin123"}).status_code == 401
    assert client.post("/api/admin/login", json={}).status_code == 401


def test_cancellazione_generica_admin_accetta_solo_collezioni_previste(client, admin_headers):
    r = client.delete("/api/admin/users/qualcuno", headers=admin_headers)
    assert r.status_code == 400


# ---------------------------------------------------------------- registrazione soci

def _register(client, email="socio@example.com", password="password123", **extra):
    body = {"email": email, "password": password, "name": "Socio Prova", "privacy_accepted": True}
    body.update(extra)
    return client.post("/api/auth/register", json=body)


def test_registrazione_solo_per_chi_e_nel_registro_soci(client):
    r = _register(client, email="estraneo@example.com")
    assert r.status_code == 403


def test_registrazione_richiede_la_privacy(client, make_member):
    make_member("socio@example.com")
    r = _register(client, privacy_accepted=False)
    assert r.status_code == 400


def test_registrazione_password_troppo_corta(client, make_member):
    make_member("socio@example.com")
    assert _register(client, password="corta").status_code == 422


def test_registrazione_e_login(client, db, make_member):
    make_member("Socio@Example.com")
    r = _register(client, email="SOCIO@example.com")
    assert r.status_code == 200, r.text
    assert r.json()["user"]["email"] == "socio@example.com"

    user = run(db.users.find_one({"email": "socio@example.com"}))
    assert user["password_hash"].startswith("pbkdf2:")
    assert "password123" not in user["password_hash"]
    assert user["privacy_accepted"] is True

    r = client.post("/api/auth/login", json={"email": "socio@example.com", "password": "password123"})
    assert r.status_code == 200
    token = r.json()["token"]

    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["email"] == "socio@example.com"
    assert "password_hash" not in me.json()


def test_registrazione_doppia_rifiutata(client, make_member):
    make_member("socio@example.com")
    assert _register(client).status_code == 200
    assert _register(client).status_code == 409


def test_login_password_sbagliata(client, make_member):
    make_member("socio@example.com")
    _register(client)
    r = client.post("/api/auth/login", json={"email": "socio@example.com", "password": "sbagliata1"})
    assert r.status_code == 401
    r = client.post("/api/auth/login", json={"email": "nessuno@example.com", "password": "password123"})
    assert r.status_code == 401


@pytest.mark.parametrize("header", [None, "Bearer ", "Bearer token-inventato", "Basic abc"])
def test_area_soci_rifiuta_token_non_validi(client, header):
    headers = {"Authorization": header} if header is not None else {}
    assert client.get("/api/auth/me", headers=headers).status_code == 401


def test_area_soci_rifiuta_token_scaduto(client, make_member):
    import jwt
    make_member("socio@example.com")
    user_id = _register(client).json()["user"]["id"]
    expired = jwt.encode(
        {"sub": user_id, "exp": datetime.now(timezone.utc) - timedelta(minutes=1)},
        "test-jwt-secret", algorithm="HS256",
    )
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {expired}"}).status_code == 401


def test_area_soci_rifiuta_token_firmato_con_altra_chiave(client, make_member):
    import jwt
    make_member("socio@example.com")
    user_id = _register(client).json()["user"]["id"]
    forged = jwt.encode({"sub": user_id}, "tramaviva-secret-CHANGE-IN-PRODUCTION", algorithm="HS256")
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {forged}"}).status_code == 401


def test_cambio_password(client, make_member):
    make_member("socio@example.com")
    token = _register(client).json()["token"]
    h = {"Authorization": f"Bearer {token}"}
    r = client.post("/api/auth/me/change-password", headers=h,
                    json={"current_password": "sbagliata", "new_password": "nuovapass1"})
    assert r.status_code == 400
    r = client.post("/api/auth/me/change-password", headers=h,
                    json={"current_password": "password123", "new_password": "nuovapass1"})
    assert r.status_code == 200
    assert client.post("/api/auth/login", json={"email": "socio@example.com", "password": "nuovapass1"}).status_code == 200
    assert client.post("/api/auth/login", json={"email": "socio@example.com", "password": "password123"}).status_code == 401


# ---------------------------------------------------------------- recupero password

def test_recupero_password_completo(client, db, emails, make_member):
    make_member("socio@example.com")
    _register(client)

    r = client.post("/api/auth/forgot-password", json={"email": "socio@example.com"})
    assert r.status_code == 200
    reset_mails = [e for e in emails if e["type"] == "send_password_reset"]
    assert len(reset_mails) == 1
    token = run(db.password_reset_tokens.find_one({}))["token"]
    assert token in reset_mails[0]["args"][2]

    r = client.post("/api/auth/reset-password", json={"token": token, "new_password": "ripristinata1"})
    assert r.status_code == 200
    assert client.post("/api/auth/login", json={"email": "socio@example.com", "password": "ripristinata1"}).status_code == 200

    # Il link vale una volta sola
    r = client.post("/api/auth/reset-password", json={"token": token, "new_password": "altrapass1"})
    assert r.status_code == 400


def test_recupero_password_email_sconosciuta_non_rivela_nulla(client, emails):
    r = client.post("/api/auth/forgot-password", json={"email": "nessuno@example.com"})
    assert r.status_code == 200
    assert not [e for e in emails if e["type"] == "send_password_reset"]


def test_recupero_password_link_scaduto(client, db, make_member):
    make_member("socio@example.com")
    user_id = _register(client).json()["user"]["id"]
    run(db.password_reset_tokens.insert_one({
        "token": "vecchio", "user_id": user_id, "email": "socio@example.com",
        "expires_at": datetime.now(timezone.utc) - timedelta(minutes=1),
    }))
    r = client.post("/api/auth/reset-password", json={"token": "vecchio", "new_password": "ripristinata1"})
    assert r.status_code == 400


# ---------------------------------------------------------------- anti-spam

def test_recaptcha_attivo_blocca_richieste_senza_token(client, monkeypatch, make_member):
    monkeypatch.setenv("RECAPTCHA_SECRET_KEY", "chiave-di-prova")
    make_member("socio@example.com")
    assert _register(client).status_code == 400
    r = client.post("/api/contact", json={"name": "A", "email": "a@example.com", "message": "ciao",
                                          "privacy_accepted": True})
    assert r.status_code == 400
