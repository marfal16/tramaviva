"""Ruoli dello staff: chi può fare cosa nell'area admin, assegnazione dei ruoli e registro delle azioni."""
import pytest

import permessi
import server
from helpers import run


@pytest.fixture
def account(client, db, make_member):
    """Crea un account da socio con i ruoli indicati e restituisce gli header di accesso."""
    def _make(email, ruoli=()):
        make_member(email)
        r = client.post("/api/auth/register", json={
            "email": email, "password": "password123", "name": email.split("@")[0], "privacy_accepted": True,
        })
        assert r.status_code == 200, r.text
        user_id = r.json()["user"]["id"]
        run(db.users.update_one({"id": user_id}, {"$set": {"roles": list(ruoli)}}))
        return {"Authorization": f"Bearer {r.json()['token']}"}, user_id
    return _make


# ---------------------------------------------------------------- definizioni

def test_ogni_rotta_admin_chiede_un_permesso_esistente():
    """Ogni rotta /api/admin/* (tranne il login) è protetta da `richiede(...)`."""
    for r in server.app.routes:
        path = getattr(r, "path", "")
        if not path.startswith("/api/admin/") or path == "/api/admin/login":
            continue
        nomi = {d.call.__qualname__ for d in r.dependant.dependencies}
        assert any("richiede" in n for n in nomi), f"{path} non chiede un permesso"


def test_amministratore_ha_tutti_i_permessi():
    assert permessi.permessi_di(["amministratore"]) == set(permessi.PERMESSI)
    assert permessi.permessi_di(["ruolo-inventato"]) == set()


# ---------------------------------------------------------------- chi può fare cosa

def test_socio_senza_ruolo_non_entra(client, account):
    h, _ = account("socio@example.com")
    assert client.get("/api/admin/events", headers=h).status_code == 403


@pytest.mark.parametrize("ruolo, permesso, vietato", [
    ("tesoreria", "/api/admin/donations", "/api/admin/registrations"),
    ("segreteria", "/api/admin/registrations", "/api/admin/donations"),
    ("organizzatore_eventi", "/api/admin/event-signups", "/api/admin/members"),
    ("referente_libro", "/api/admin/proposals", "/api/admin/film-proposals"),
    ("referente_cinema", "/api/admin/film-proposals", "/api/admin/game-reviews"),
    ("referente_giochi", "/api/admin/game-reviews", "/api/admin/contacts"),
    ("comunicazione", "/api/admin/projects", "/api/admin/consents"),
])
def test_ogni_ruolo_vede_solo_la_sua_parte(client, account, ruolo, permesso, vietato):
    h, _ = account(f"{ruolo}@example.com", [ruolo])
    assert client.get(permesso, headers=h).status_code == 200
    assert client.get(vietato, headers=h).status_code == 403
    # le liste comuni le vede tutto lo staff
    assert client.get("/api/admin/events", headers=h).status_code == 200


def test_tesoreria_vede_elenco_soci_ma_non_i_documenti(client, account):
    h, _ = account("tesoriera@example.com", ["tesoreria"])
    assert client.get("/api/admin/members", headers=h).status_code == 200
    assert client.get("/api/admin/registrations", headers=h).status_code == 403
    assert client.get("/api/admin/members/qualcuno/record", headers=h).status_code == 403


def test_cancellazione_generica_controlla_la_collezione(client, db, account, make_event):
    ev = make_event()
    h, _ = account("libri@example.com", ["referente_libro"])
    assert client.delete(f"/api/admin/events/{ev['id']}", headers=h).status_code == 403
    assert run(db.events.count_documents({})) == 1
    run(db.books.insert_one({"id": "b1", "title": "Libro", "author": "Autore"}))
    assert client.delete("/api/admin/books/b1", headers=h).status_code == 200


def test_ruolo_tolto_vale_subito(client, db, account):
    h, user_id = account("ex@example.com", ["tesoreria"])
    assert client.get("/api/admin/donations", headers=h).status_code == 200
    run(db.users.update_one({"id": user_id}, {"$set": {"roles": []}}))
    assert client.get("/api/admin/donations", headers=h).status_code == 403


def test_password_condivisa_vale_come_amministratore(client, admin_headers):
    r = client.get("/api/admin/ruoli", headers=admin_headers)
    assert r.status_code == 200
    assert r.json()["io"]["ruoli"] == ["amministratore"]
    assert set(r.json()["io"]["permessi"]) == set(permessi.PERMESSI)


def test_auth_me_mostra_ruoli_e_permessi(client, account):
    h, _ = account("org@example.com", ["organizzatore_eventi"])
    me = client.get("/api/auth/me", headers=h).json()
    assert me["ruoli"] == ["organizzatore_eventi"]
    assert set(me["permessi"]) == {"eventi.gestisci", "prenotazioni.gestisci"}
    assert "roles" not in me


# ---------------------------------------------------------------- assegnazione dei ruoli

def test_amministratore_assegna_e_toglie_ruoli(client, account, admin_headers):
    _, user_id = account("nuovo@example.com")
    r = client.put(f"/api/admin/utenti/{user_id}/ruoli", json={"ruoli": ["tesoreria", "comunicazione"]},
                   headers=admin_headers)
    assert r.status_code == 200
    assert r.json()["ruoli"] == ["tesoreria", "comunicazione"]
    staff = client.get("/api/admin/staff", headers=admin_headers).json()
    assert [s["email"] for s in staff] == ["nuovo@example.com"]
    trovati = client.get("/api/admin/utenti", params={"cerca": "nuovo"}, headers=admin_headers).json()
    assert trovati[0]["id"] == user_id
    client.put(f"/api/admin/utenti/{user_id}/ruoli", json={"ruoli": []}, headers=admin_headers)
    assert client.get("/api/admin/staff", headers=admin_headers).json() == []


def test_ruolo_sconosciuto_rifiutato(client, account, admin_headers):
    _, user_id = account("x@example.com")
    r = client.put(f"/api/admin/utenti/{user_id}/ruoli", json={"ruoli": ["capo"]}, headers=admin_headers)
    assert r.status_code == 400


def test_solo_chi_gestisce_i_ruoli_li_assegna(client, account):
    h, user_id = account("segreteria@example.com", ["segreteria"])
    r = client.put(f"/api/admin/utenti/{user_id}/ruoli", json={"ruoli": ["amministratore"]}, headers=h)
    assert r.status_code == 403


def test_amministratore_non_si_toglie_il_ruolo_da_solo(client, account):
    h, user_id = account("capo@example.com", ["amministratore"])
    r = client.put(f"/api/admin/utenti/{user_id}/ruoli", json={"ruoli": ["tesoreria"]}, headers=h)
    assert r.status_code == 400


# ---------------------------------------------------------------- registro delle azioni

def test_le_modifiche_finiscono_nel_registro(client, account, admin_headers):
    h, _ = account("org2@example.com", ["organizzatore_eventi"])
    client.post("/api/admin/event-ideas", json={"title": "Idea"}, headers=h)
    client.get("/api/admin/event-ideas", headers=h)  # le letture non si registrano
    client.get("/api/admin/donations", headers=h)    # vietato e in lettura: non si registra
    voci = client.get("/api/admin/registro-azioni", headers=admin_headers).json()
    assert len(voci) == 1
    assert voci[0]["chi_nome"] == "org2"
    assert voci[0]["metodo"] == "POST" and voci[0]["percorso"] == "/api/admin/event-ideas"


# ---------------------------------------------------------------- sola lettura dei partecipanti

def _prenotazione(db, ev, **campi):
    doc = {"id": "s1", "event_id": ev["id"], "event_title": ev["title"], "name": "Mario Rossi",
           "email": "mario@example.com", "confirmed": True, "is_waitlist": False,
           "cancel_token": "codice-segreto", "sumup_checkout_id": "chk-1", "created_at": "2027-01-01T10:00:00"}
    doc.update(campi)
    run(db.event_signups.insert_one(dict(doc)))
    return doc


@pytest.mark.parametrize("ruolo", ["accoglienza", "referente_giochi"])
def test_sola_lettura_vede_i_partecipanti(client, db, account, make_event, ruolo):
    ev = make_event()
    _prenotazione(db, ev)
    _prenotazione(db, ev, id="s2", name="In attesa", is_waitlist=True, confirmed=False, cancel_token="altro")
    h, _ = account(f"{ruolo}@example.com", [ruolo])
    elenco = client.get("/api/admin/event-signups", headers=h)
    assert elenco.status_code == 200
    assert {d["name"] for d in elenco.json()} == {"Mario Rossi", "In attesa"}
    attesa = client.get(f"/api/admin/events/{ev['id']}/waitlist", headers=h)
    assert [d["name"] for d in attesa.json()] == ["In attesa"]
    # niente codice di annullamento né riferimenti al pagamento
    for d in elenco.json() + attesa.json():
        assert "cancel_token" not in d and "sumup_checkout_id" not in d


def test_sola_lettura_non_modifica_nulla(client, db, account, make_event):
    ev = make_event()
    _prenotazione(db, ev, confirmed=False)
    h, _ = account("accoglienza@example.com", ["accoglienza"])
    assert client.post("/api/admin/event-signups/s1/confirm", headers=h).status_code == 403
    assert client.patch("/api/admin/event-signups/s1/payment-status", json={"payment_completed": True},
                        headers=h).status_code == 403
    assert client.delete("/api/admin/event-signups/s1", headers=h).status_code == 403
    assert client.post(f"/api/admin/events/{ev['id']}/send-reminder", headers=h).status_code == 403
    assert run(db.event_signups.count_documents({})) == 1
    # e non vede le altre sezioni
    assert client.get("/api/admin/members", headers=h).status_code == 403


def test_chi_gestisce_le_prenotazioni_vede_ancora_il_codice(client, db, account, make_event):
    ev = make_event()
    _prenotazione(db, ev)
    h, _ = account("org3@example.com", ["organizzatore_eventi"])
    assert client.get("/api/admin/event-signups", headers=h).json()[0]["cancel_token"] == "codice-segreto"
