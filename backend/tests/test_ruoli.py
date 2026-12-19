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


# ---------------------------------------------------------------- accoglienza: partecipanti di un evento

def _prenotazione(db, ev, **campi):
    doc = {"id": f"s-{ev['id']}", "event_id": ev["id"], "event_title": ev["title"], "name": "Mario Rossi",
           "email": "mario@example.com", "confirmed": True, "is_waitlist": False, "num_persone": 2,
           "cancel_token": "codice-segreto", "sumup_checkout_id": "chk-1", "privacy_accepted": True,
           "created_at": "2027-01-01T10:00:00"}
    doc.update(campi)
    run(db.event_signups.insert_one(dict(doc)))
    return doc


@pytest.fixture
def due_serate(db, make_event):
    giochi = make_event(category="Giochi", title="Serata giochi")
    aperitivo = make_event(category="Eventi Sociali", title="Aperitivo")
    _prenotazione(db, giochi)
    _prenotazione(db, giochi, id="attesa", name="In attesa", is_waitlist=True, confirmed=False)
    _prenotazione(db, aperitivo)
    return giochi, aperitivo


def test_referente_vede_i_partecipanti_solo_degli_eventi_del_suo_club(client, account, due_serate):
    giochi, aperitivo = due_serate
    h, _ = account("giochi@example.com", ["referente_giochi"])
    eventi = client.get("/api/accoglienza/eventi", headers=h).json()
    assert [(e["title"], e["accesso"]) for e in eventi] == [("Serata giochi", "referente")]
    r = client.get(f"/api/accoglienza/eventi/{giochi['id']}/partecipanti", headers=h)
    assert r.status_code == 200
    assert [p["name"] for p in r.json()["partecipanti"]] == ["Mario Rossi"]
    assert [p["name"] for p in r.json()["lista_attesa"]] == ["In attesa"]
    assert r.json()["persone_confermate"] == 2
    assert client.get(f"/api/accoglienza/eventi/{aperitivo['id']}/partecipanti", headers=h).status_code == 403
    # niente elenco globale delle prenotazioni
    assert client.get("/api/admin/event-signups", headers=h).status_code == 403


def test_accoglienza_non_riceve_dati_che_permettono_di_agire(client, account, due_serate):
    giochi, _ = due_serate
    h, _ = account("giochi@example.com", ["referente_giochi"])
    r = client.get(f"/api/accoglienza/eventi/{giochi['id']}/partecipanti", headers=h).json()
    for p in r["partecipanti"] + r["lista_attesa"]:
        assert not {"cancel_token", "sumup_checkout_id", "privacy_accepted"} & set(p)
    assert "co_organizzatori" not in r["evento"]


def test_co_organizzatore_senza_ruoli_vede_solo_il_suo_evento(client, account, admin_headers, due_serate):
    giochi, aperitivo = due_serate
    h, user_id = account("amica@example.com")  # socia senza ruoli
    assert client.get(f"/api/accoglienza/eventi/{aperitivo['id']}/partecipanti", headers=h).status_code == 403
    r = client.put(f"/api/admin/events/{aperitivo['id']}/co-organizzatori", json={"user_ids": [user_id]},
                   headers=admin_headers)
    assert r.status_code == 200 and r.json()[0]["email"] == "amica@example.com"
    eventi = client.get("/api/accoglienza/eventi", headers=h).json()
    assert [(e["title"], e["accesso"]) for e in eventi] == [("Aperitivo", "co-organizzatore")]
    assert client.get(f"/api/accoglienza/eventi/{aperitivo['id']}/partecipanti", headers=h).status_code == 200
    assert client.get(f"/api/accoglienza/eventi/{giochi['id']}/partecipanti", headers=h).status_code == 403
    # resta senza accesso al resto dell'area admin
    assert client.get("/api/admin/events", headers=h).status_code == 403
    # tolto dai co-organizzatori, non vede più nulla
    client.put(f"/api/admin/events/{aperitivo['id']}/co-organizzatori", json={"user_ids": []}, headers=admin_headers)
    assert client.get(f"/api/accoglienza/eventi/{aperitivo['id']}/partecipanti", headers=h).status_code == 403


def test_referente_nomina_co_organizzatori_solo_per_il_suo_club(client, account, due_serate):
    giochi, aperitivo = due_serate
    h, _ = account("giochi@example.com", ["referente_giochi"])
    _, amica = account("amica@example.com")
    url = "/api/admin/events/{}/co-organizzatori"
    assert client.put(url.format(giochi["id"]), json={"user_ids": [amica]}, headers=h).status_code == 200
    assert client.put(url.format(aperitivo["id"]), json={"user_ids": [amica]}, headers=h).status_code == 403
    assert [p["id"] for p in client.get(url.format(giochi["id"]), headers=h).json()] == [amica]


def test_co_organizzatori_inesistenti_rifiutati(client, admin_headers, due_serate):
    giochi, _ = due_serate
    r = client.put(f"/api/admin/events/{giochi['id']}/co-organizzatori", json={"user_ids": ["nessuno"]},
                   headers=admin_headers)
    assert r.status_code == 400


def test_chi_gestisce_le_prenotazioni_vede_tutti_gli_eventi(client, account, due_serate):
    h, _ = account("org3@example.com", ["organizzatore_eventi"])
    eventi = client.get("/api/accoglienza/eventi", headers=h).json()
    assert {e["accesso"] for e in eventi} == {"staff"} and len(eventi) == 2


def test_accoglienza_senza_accesso_restituisce_elenco_vuoto(client, account, due_serate):
    h, _ = account("nessuno@example.com")
    assert client.get("/api/accoglienza/eventi", headers=h).json() == []
    assert client.get("/api/accoglienza/eventi").status_code == 401


def test_co_organizzatori_non_compaiono_nelle_pagine_pubbliche(client, db, admin_headers, account, due_serate):
    _, aperitivo = due_serate
    _, amica = account("amica@example.com")
    client.put(f"/api/admin/events/{aperitivo['id']}/co-organizzatori", json={"user_ids": [amica]},
               headers=admin_headers)
    assert all("co_organizzatori" not in e for e in client.get("/api/events").json())
    assert "co_organizzatori" not in client.get(f"/api/events/{aperitivo['slug']}").json()


def test_modificare_l_evento_non_toglie_i_co_organizzatori(client, db, admin_headers, account, due_serate):
    _, aperitivo = due_serate
    _, amica = account("amica@example.com")
    client.put(f"/api/admin/events/{aperitivo['id']}/co-organizzatori", json={"user_ids": [amica]},
               headers=admin_headers)
    r = client.put(f"/api/admin/events/{aperitivo['id']}", json={"title": "Aperitivo nuovo"}, headers=admin_headers)
    assert r.status_code == 200, r.text
    assert run(db.events.find_one({"id": aperitivo["id"]}))["co_organizzatori"] == [amica]
