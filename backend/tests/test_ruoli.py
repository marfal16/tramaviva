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
    voci = client.get("/api/admin/registro-azioni", headers=admin_headers).json()["voci"]
    assert len(voci) == 1
    assert voci[0]["chi_nome"] == "org2"
    assert voci[0]["metodo"] == "POST" and voci[0]["percorso"] == "/api/admin/event-ideas"
    assert voci[0]["azione"] == "Aggiunge un'idea per un evento" and voci[0]["area"] == "Eventi"
    assert voci[0]["dettagli"] == {"titolo": "Idea"}


# ---------------------------------------------------------------- Accoglienza (ruolo) e Partner (per evento)

def _prenotazione(db, ev, **campi):
    doc = {"id": f"s-{ev['id']}", "event_id": ev["id"], "event_title": ev["title"], "name": "Mario Rossi",
           "email": "mario@example.com", "confirmed": False, "is_waitlist": False, "num_persone": 2,
           "cancel_token": "codice-segreto", "sumup_checkout_id": "chk-1", "privacy_accepted": True,
           "created_at": "2027-01-01T10:00:00"}
    doc.update(campi)
    run(db.event_signups.insert_one(dict(doc)))
    return doc


@pytest.fixture
def due_serate(db, make_event):
    giochi = make_event(category="La Trama è Tratta", title="Serata giochi")
    aperitivo = make_event(category="Incontri & Eventi", title="Aperitivo")
    _prenotazione(db, giochi)
    _prenotazione(db, giochi, id="attesa", name="In attesa", is_waitlist=True)
    _prenotazione(db, aperitivo)
    return giochi, aperitivo


def _nomina(client, headers, ev, user_ids):
    return client.put(f"/api/admin/events/{ev['id']}/partner", json={"user_ids": user_ids}, headers=headers)


# --- Accoglienza: vede tutte le prenotazioni, non modifica nulla

def test_accoglienza_vede_tutte_le_prenotazioni(client, account, due_serate):
    giochi, aperitivo = due_serate
    h, _ = account("acc@example.com", ["accoglienza"])
    elenco = client.get("/api/admin/event-signups", headers=h)
    assert elenco.status_code == 200 and len(elenco.json()) == 3
    assert all("cancel_token" not in d and "sumup_checkout_id" not in d for d in elenco.json())
    assert client.get(f"/api/admin/events/{giochi['id']}/waitlist", headers=h).status_code == 200
    eventi = client.get("/api/eventi-gestiti", headers=h).json()
    assert len(eventi) == 2
    assert all(e["accesso"] == "staff" and not e["puo_gestire_prenotazioni"] for e in eventi)
    r = client.get(f"/api/eventi-gestiti/{aperitivo['id']}", headers=h).json()
    assert [p["name"] for p in r["partecipanti"]] == ["Mario Rossi"]
    assert not {"cancel_token", "sumup_checkout_id", "privacy_accepted"} & set(r["partecipanti"][0])


def test_accoglienza_non_modifica_nulla(client, db, account, due_serate):
    giochi, _ = due_serate
    h, user_id = account("acc@example.com", ["accoglienza"])
    sid = f"s-{giochi['id']}"
    assert client.post(f"/api/admin/event-signups/{sid}/confirm", headers=h).status_code == 403
    assert client.patch(f"/api/admin/event-signups/{sid}/payment-status", json={"payment_completed": True},
                        headers=h).status_code == 403
    assert client.delete(f"/api/admin/event-signups/{sid}", headers=h).status_code == 403
    assert client.post(f"/api/admin/events/{giochi['id']}/send-reminder", headers=h).status_code == 403
    assert client.put(f"/api/admin/events/{giochi['id']}", json={"title": "x"}, headers=h).status_code == 403
    assert _nomina(client, h, giochi, [user_id]).status_code == 403
    assert run(db.event_signups.count_documents({"confirmed": True})) == 0


# --- Partner nominato: organizzatore di un solo evento

def test_partner_organizza_solo_il_suo_evento(client, db, account, admin_headers, due_serate):
    giochi, aperitivo = due_serate
    h, user_id = account("amica@example.com")  # socia senza ruoli
    sid = f"s-{aperitivo['id']}"
    assert client.post(f"/api/admin/event-signups/{sid}/confirm", headers=h).status_code == 403
    assert _nomina(client, admin_headers, aperitivo, [user_id]).json()[0]["email"] == "amica@example.com"

    eventi = client.get("/api/eventi-gestiti", headers=h).json()
    assert [(e["title"], e["accesso"]) for e in eventi] == [("Aperitivo", "partner")]
    assert eventi[0]["puo_modificare_evento"] and eventi[0]["puo_gestire_prenotazioni"]
    assert not eventi[0]["puo_nominare_partner"]
    # sul suo evento fa ciò che fa l'organizzatore
    assert client.put(f"/api/admin/events/{aperitivo['id']}", json={"title": "Aperitivo d'inverno"},
                      headers=h).status_code == 200
    assert client.post(f"/api/admin/event-signups/{sid}/confirm", headers=h).status_code == 200
    assert client.post(f"/api/admin/events/{aperitivo['id']}/send-reminder", headers=h).status_code == 200
    assert client.get(f"/api/eventi-gestiti/{aperitivo['id']}", headers=h).json()["persone_confermate"] == 2
    assert client.delete(f"/api/admin/event-signups/{sid}", headers=h).status_code == 200
    # sull'altro evento no
    assert client.post(f"/api/admin/event-signups/s-{giochi['id']}/confirm", headers=h).status_code == 403
    assert client.put(f"/api/admin/events/{giochi['id']}", json={"title": "x"}, headers=h).status_code == 403
    assert client.get(f"/api/eventi-gestiti/{giochi['id']}", headers=h).status_code == 403
    # non nomina altri Partner, non cancella l'evento, non entra nel resto dell'admin
    assert _nomina(client, h, aperitivo, [user_id]).status_code == 403
    assert client.delete(f"/api/admin/events/{aperitivo['id']}", headers=h).status_code == 403
    assert client.get("/api/admin/events", headers=h).status_code == 403
    assert client.get("/api/admin/event-signups", headers=h).status_code == 403


def test_partner_tolto_perde_subito_l_accesso(client, account, admin_headers, due_serate):
    _, aperitivo = due_serate
    h, user_id = account("amica@example.com")
    _nomina(client, admin_headers, aperitivo, [user_id])
    assert client.get(f"/api/eventi-gestiti/{aperitivo['id']}", headers=h).status_code == 200
    _nomina(client, admin_headers, aperitivo, [])
    assert client.get(f"/api/eventi-gestiti/{aperitivo['id']}", headers=h).status_code == 403
    assert client.get("/api/eventi-gestiti", headers=h).json() == []


def test_partner_scrive_solo_ai_partecipanti(client, account, admin_headers, due_serate):
    _, aperitivo = due_serate
    h, user_id = account("amica@example.com")
    _nomina(client, admin_headers, aperitivo, [user_id])
    msg = {"name": "X", "subject": "Ciao", "body_text": "Testo", "notification_type": "info"}
    url = f"/api/admin/events/{aperitivo['id']}/notify-participant"
    assert client.post(url, json={**msg, "email": "mario@example.com"}, headers=h).status_code == 200
    assert client.post(url, json={**msg, "email": "estraneo@example.com"}, headers=h).status_code == 400


def test_avviso_a_tutti_solo_alle_prenotazioni_dell_evento(client, emails, account, admin_headers, due_serate):
    giochi, aperitivo = due_serate
    h, user_id = account("amica@example.com")
    _nomina(client, admin_headers, aperitivo, [user_id])
    r = client.post(f"/api/admin/events/{aperitivo['id']}/notify-all", headers=h, json={
        "signup_ids": [f"s-{aperitivo['id']}", f"s-{giochi['id']}"],  # la seconda è di un altro evento
        "subject": "Ciao", "body_text": "Testo", "notification_type": "info"})
    assert r.json()["sent"] == 1


def test_partner_conferma_in_blocco_solo_le_sue_prenotazioni(client, account, admin_headers, due_serate):
    giochi, aperitivo = due_serate
    h, user_id = account("amica@example.com")
    _nomina(client, admin_headers, aperitivo, [user_id])
    url = "/api/admin/event-signups/bulk-confirm"
    assert client.post(url, json={"signup_ids": [f"s-{giochi['id']}"]}, headers=h).status_code == 403
    assert client.post(url, json={"signup_ids": [f"s-{aperitivo['id']}"]}, headers=h).status_code == 200


# --- Referenti: Partner degli eventi del loro club

def test_referente_e_partner_degli_eventi_del_suo_club(client, account, due_serate):
    giochi, aperitivo = due_serate
    h, _ = account("giochi@example.com", ["referente_giochi"])
    eventi = client.get("/api/eventi-gestiti", headers=h).json()
    assert [(e["title"], e["accesso"]) for e in eventi] == [("Serata giochi", "referente")]
    assert eventi[0]["puo_nominare_partner"]
    assert client.post(f"/api/admin/event-signups/s-{giochi['id']}/confirm", headers=h).status_code == 200
    assert client.put(f"/api/admin/events/{giochi['id']}", json={"time": "21:00"}, headers=h).status_code == 200
    assert client.post(f"/api/admin/event-signups/s-{aperitivo['id']}/confirm", headers=h).status_code == 403
    assert client.get("/api/admin/event-signups", headers=h).status_code == 403


def test_referente_nomina_partner_solo_per_il_suo_club(client, account, due_serate):
    giochi, aperitivo = due_serate
    h, _ = account("giochi@example.com", ["referente_giochi"])
    _, amica = account("amica@example.com")
    assert _nomina(client, h, giochi, [amica]).status_code == 200
    assert _nomina(client, h, aperitivo, [amica]).status_code == 403
    assert [p["id"] for p in client.get(f"/api/admin/events/{giochi['id']}/partner", headers=h).json()] == [amica]


# --- dati

def test_partner_inesistenti_rifiutati(client, admin_headers, due_serate):
    giochi, _ = due_serate
    assert _nomina(client, admin_headers, giochi, ["nessuno"]).status_code == 400


def test_organizzatore_vede_tutti_gli_eventi(client, account, due_serate):
    h, _ = account("org3@example.com", ["organizzatore_eventi"])
    eventi = client.get("/api/eventi-gestiti", headers=h).json()
    assert len(eventi) == 2 and all(e["accesso"] == "staff" and e["puo_gestire_prenotazioni"] for e in eventi)


def test_eventi_in_modifica_fuori_da_gestisci(client, account, due_serate, make_event):
    make_event(title="Bozza in pianificazione", is_draft=True)
    h, _ = account("org4@example.com", ["organizzatore_eventi"])
    titoli = [e["title"] for e in client.get("/api/eventi-gestiti", headers=h).json()]
    assert len(titoli) == 2 and "Bozza in pianificazione" not in titoli


def test_senza_accesso_elenco_vuoto(client, account, due_serate):
    h, _ = account("nessuno@example.com")
    assert client.get("/api/eventi-gestiti", headers=h).json() == []
    assert client.get("/api/eventi-gestiti").status_code == 401


def test_partner_non_compaiono_nelle_pagine_pubbliche(client, admin_headers, account, due_serate):
    _, aperitivo = due_serate
    _, amica = account("amica@example.com")
    _nomina(client, admin_headers, aperitivo, [amica])
    assert all("partner" not in e for e in client.get("/api/events").json())
    assert "partner" not in client.get(f"/api/events/{aperitivo['slug']}").json()


def test_modificare_l_evento_non_toglie_i_partner(client, db, admin_headers, account, due_serate):
    _, aperitivo = due_serate
    _, amica = account("amica@example.com")
    _nomina(client, admin_headers, aperitivo, [amica])
    r = client.put(f"/api/admin/events/{aperitivo['id']}", json={"title": "Aperitivo nuovo"}, headers=admin_headers)
    assert r.status_code == 200, r.text
    assert run(db.events.find_one({"id": aperitivo["id"]}))["partner"] == [amica]


def test_cerca_partner_solo_per_chi_puo_nominare(client, account, due_serate):
    giochi, aperitivo = due_serate
    h, _ = account("giochi@example.com", ["referente_giochi"])
    account("amica@example.com")
    r = client.get(f"/api/admin/events/{giochi['id']}/partner/cerca", params={"q": "amica"}, headers=h)
    assert [u["email"] for u in r.json()] == ["amica@example.com"]
    assert client.get(f"/api/admin/events/{aperitivo['id']}/partner/cerca", params={"q": "amica"},
                      headers=h).status_code == 403


# ---------------------------------------------------------------- primo Amministratore

def _recupero_password(client, db, email):
    assert client.post("/api/auth/forgot-password", json={"email": email}).status_code == 200
    token = run(db.password_reset_tokens.find_one({"email": email}))["token"]
    return client.post("/api/auth/reset-password", json={"token": token, "new_password": "nuovapass1"})


def _login(client, email, password):
    r = client.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


def _token_vecchio(user_id, secondi=120):
    """Un accesso emesso qualche minuto fa (prima del cambio password che il test farà)."""
    import jwt as pyjwt
    from datetime import datetime, timedelta, timezone
    import auth
    emesso = datetime.now(timezone.utc) - timedelta(seconds=secondi)
    tok = pyjwt.encode({"sub": user_id, "iat": int(emesso.timestamp()), "exp": emesso + timedelta(days=1)},
                       auth.JWT_SECRET, algorithm=auth.JWT_ALGORITHM)
    return {"Authorization": f"Bearer {tok}"}


def test_recupero_password_fa_scadere_gli_accessi_precedenti(client, db, emails, account):
    _, user_id = account(permessi.AMMINISTRATORE_INIZIALE)
    vecchio = _token_vecchio(user_id)
    assert client.get("/api/auth/me", headers=vecchio).status_code == 200
    assert _recupero_password(client, db, permessi.AMMINISTRATORE_INIZIALE).status_code == 200
    # chi aveva l'accesso di prima non entra più, né nell'area soci né nell'admin (ora che è Amministratore)
    assert client.get("/api/auth/me", headers=vecchio).status_code == 401
    assert client.get("/api/admin/ruoli", headers=vecchio).status_code == 401
    nuovo = _login(client, permessi.AMMINISTRATORE_INIZIALE, "nuovapass1")
    assert client.get("/api/admin/ruoli", headers=nuovo).status_code == 200
    me = client.get("/api/auth/me", headers=nuovo).json()
    assert "password_changed_at" not in me and "password_hash" not in me


def test_cambio_password_da_un_accesso_nuovo_e_fa_scadere_gli_altri(client, db, account):
    h, user_id = account("socio@example.com")
    vecchio = _token_vecchio(user_id)
    r = client.post("/api/auth/me/change-password", headers=h,
                    json={"current_password": "password123", "new_password": "nuovapass1"})
    assert r.status_code == 200 and r.json()["token"]
    assert client.get("/api/auth/me", headers=vecchio).status_code == 401
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {r.json()['token']}"}).status_code == 200


def test_accessi_senza_data_valgono_finche_la_password_non_cambia(client, db, account):
    """I token emessi prima di questa regola non hanno 'iat': restano validi finché la password non cambia."""
    import jwt as pyjwt
    from datetime import datetime, timedelta, timezone
    import auth
    _, user_id = account("socio@example.com")
    senza_iat = {"Authorization": "Bearer " + pyjwt.encode(
        {"sub": user_id, "exp": datetime.now(timezone.utc) + timedelta(days=1)}, auth.JWT_SECRET, algorithm=auth.JWT_ALGORITHM)}
    assert client.get("/api/auth/me", headers=senza_iat).status_code == 200
    assert _recupero_password(client, db, "socio@example.com").status_code == 200
    assert client.get("/api/auth/me", headers=senza_iat).status_code == 401


def test_direttivo_diventa_amministratore_solo_col_recupero_password(client, db, emails, account):
    h, user_id = account(permessi.AMMINISTRATORE_INIZIALE)
    assert client.get("/api/admin/ruoli", headers=h).status_code == 403  # registrarsi non basta
    assert _recupero_password(client, db, permessi.AMMINISTRATORE_INIZIALE).status_code == 200
    h = _login(client, permessi.AMMINISTRATORE_INIZIALE, "nuovapass1")
    r = client.get("/api/admin/ruoli", headers=h)
    assert r.status_code == 200 and r.json()["io"]["ruoli"] == ["amministratore"]
    # può dare ruoli agli altri
    _, altro = account("segretaria@example.com")
    assert client.put(f"/api/admin/utenti/{altro}/ruoli", json={"ruoli": ["segreteria"]}, headers=h).status_code == 200


def test_recupero_password_non_da_ruoli_agli_altri(client, db, emails, account):
    h, _ = account("socio@example.com")
    assert _recupero_password(client, db, "socio@example.com").status_code == 200
    h = _login(client, "socio@example.com", "nuovapass1")
    assert client.get("/api/admin/ruoli", headers=h).status_code == 403


# ---------------------------------------------------------------- ricerca dei soci

def _cerca(client, h, testo):
    r = client.get("/api/admin/utenti", params={"cerca": testo}, headers=h)
    assert r.status_code == 200, r.text
    return r.json()


def test_ricerca_soci_per_nome_e_cognome_in_qualsiasi_ordine(client, db, account, make_member):
    h, _ = account("admin@example.com", ["amministratore"])
    # account registrato con il solo nome: il cognome è nel Registro soci
    make_member("francesca@example.com", first_name="Francesca", last_name="Annunziata", tessera_number="010")
    r = client.post("/api/auth/register", json={"email": "francesca@example.com", "password": "password123",
                                                 "name": "Francesca", "privacy_accepted": True})
    assert r.status_code == 200
    for testo in ("Francesca", "francesca annunziata", "Annunziata Francesca", "annun", "FRANCESCA@example"):
        trovati = _cerca(client, h, testo)
        assert [t["email"] for t in trovati] == ["francesca@example.com"], testo
        assert trovati[0]["account"] is True and trovati[0]["id"]
    assert _cerca(client, h, "Francesca Rossi") == []


def test_ricerca_soci_ignora_gli_accenti(client, db, account, make_member):
    h, _ = account("admin@example.com", ["amministratore"])
    make_member("nicolo@example.com", first_name="Nicolò", last_name="Pàstore", tessera_number="011")
    assert [t["email"] for t in _cerca(client, h, "nicolo pastore")] == ["nicolo@example.com"]


def test_ricerca_mostra_i_soci_senza_account(client, db, account, make_member):
    h, _ = account("admin@example.com", ["amministratore"])
    make_member("pio@example.com", first_name="Pio", last_name="Simonetti", tessera_number="012")
    trovati = _cerca(client, h, "Pio")
    assert trovati == [{"id": None, "name": "Pio Simonetti", "email": "pio@example.com", "ruoli": [],
                        "account": False, "nome_registro": None}]


def test_ricerca_partner_trova_anche_dal_registro(client, db, account, make_member, make_event):
    h, _ = account("admin@example.com", ["amministratore"])
    ev = make_event()
    make_member("pio@example.com", first_name="Pio", last_name="Simonetti", tessera_number="012")
    client.post("/api/auth/register", json={"email": "pio@example.com", "password": "password123",
                                            "name": "Pio S.", "privacy_accepted": True})
    r = client.get(f"/api/admin/events/{ev['id']}/partner/cerca", params={"q": "pio simonetti"}, headers=h)
    assert r.status_code == 200
    assert [(t["email"], t["account"]) for t in r.json()] == [("pio@example.com", True)]


# ---------------------------------------------------------------- registro leggibile

def _registro(client, h, **filtri):
    r = client.get("/api/admin/registro-azioni", params=filtri, headers=h)
    assert r.status_code == 200, r.text
    return r.json()


def test_registro_descrive_persona_ed_evento(client, db, account, admin_headers, make_event):
    h, _ = account("org@example.com", ["organizzatore_eventi"])
    ev = make_event(title="Serata giochi")
    s = _prenotazione(db, ev, name="Francesca Annunziata")
    assert client.post(f"/api/admin/event-signups/{s['id']}/confirm", headers=h).status_code == 200
    assert client.patch(f"/api/admin/event-signups/{s['id']}/payment-status", json={"payment_completed": True},
                        headers=h).status_code == 200
    # cancellata: il nome resta nel registro perché viene letto prima
    assert client.delete(f"/api/admin/event-signups/{s['id']}", headers=h).status_code == 200
    voci = _registro(client, admin_headers)["voci"]
    assert [(v["azione"], v["oggetto"]) for v in voci] == [
        ("Elimina una prenotazione", "Francesca Annunziata — Serata giochi"),
        ("Cambia lo stato del pagamento di una prenotazione", "Francesca Annunziata — Serata giochi"),
        ("Conferma una prenotazione", "Francesca Annunziata — Serata giochi"),
    ]
    assert voci[1]["dettagli"] == {"pagato": "sì"} and voci[1]["area"] == "Pagamenti"
    assert all(v["chi_nome"] == "org" and v["esito"] == 200 for v in voci)


def test_registro_catalogo_e_donazioni(client, db, account, admin_headers):
    h, _ = account("tes@example.com", ["tesoreria"])
    run(db.donations.insert_one({"id": "don-1", "first_name": "Pio", "last_name": "Simonetti",
                                 "email": "pio@example.com", "amount": 25.0, "status": "pending"}))
    assert client.put("/api/admin/donations/don-1", json={"status": "paid"}, headers=h).status_code == 200
    hl, _ = account("libri@example.com", ["referente_libro"])
    assert client.post("/api/admin/books", json={"title": "Il nome della rosa", "author": "Eco"},
                       headers=hl).status_code == 200
    voci = _registro(client, admin_headers)["voci"]
    libro, donazione = voci[0], voci[1]
    assert libro["azione"] == "Aggiunge un libro" and libro["area"] == "Club del Libro"
    assert libro["dettagli"]["titolo"] == "Il nome della rosa" and libro["dettagli"]["autore"] == "Eco"
    assert donazione["azione"] == "Modifica una donazione"
    assert donazione["oggetto"] == "Donazione di Pio Simonetti (25 €)"
    assert donazione["dettagli"] == {"stato": "pagata"}


def test_registro_nasconde_i_dati_personali(client, db, account, admin_headers, make_member):
    h, _ = account("seg@example.com", ["segreteria"])
    make_member("pio@example.com", id="mem-pio", first_name="Pio", last_name="Simonetti")
    r = client.put("/api/admin/members/mem-pio", json={"email": "nuova@example.com", "phone": "3331234567",
                                                       "notes": "va bene"}, headers=h)
    assert r.status_code == 200
    v = _registro(client, admin_headers)["voci"][0]
    assert v["oggetto"] == "Pio Simonetti" and v["azione"] == "Modifica i dati di un socio"
    assert v["dettagli"] == {"email": "(modificato)", "phone": "(modificato)", "note": "va bene"}
    assert "3331234567" not in str(v) and "nuova@example.com" not in str(v)


def test_registro_annota_anche_i_tentativi_rifiutati(client, account, admin_headers):
    h, _ = account("acc@example.com", ["accoglienza"])
    assert client.post("/api/admin/books", json={"title": "X", "author": "Y"}, headers=h).status_code == 403
    v = _registro(client, admin_headers, solo_rifiutate=True)["voci"]
    assert len(v) == 1 and v[0]["esito"] == 403 and v[0]["azione"] == "Aggiunge un libro"


def test_registro_filtri_e_solo_amministratori(client, db, account, admin_headers):
    h, uid = account("org@example.com", ["organizzatore_eventi"])
    client.post("/api/admin/event-ideas", json={"title": "Gita al mare"}, headers=h)
    client.post("/api/admin/event-ideas", json={"title": "Cena"}, headers=admin_headers)
    assert _registro(client, admin_headers)["totale"] == 2
    assert [v["chi_nome"] for v in _registro(client, admin_headers, chi=uid)["voci"]] == ["org"]
    assert [v["chi_tipo"] for v in _registro(client, admin_headers, chi="password")["voci"]] == ["password"]
    assert _registro(client, admin_headers, area="Soci")["totale"] == 0
    assert _registro(client, admin_headers, cerca="idea")["totale"] == 2
    dati = _registro(client, admin_headers)
    assert {p["nome"] for p in dati["persone"]} == {"org", "Password condivisa"} and "Prenotazioni" in dati["aree"]
    assert client.get("/api/admin/registro-azioni", headers=h).status_code == 403
