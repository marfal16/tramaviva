"""Eventi pubblici, prenotazioni, lista d'attesa, conferma e cancellazione."""
from helpers import run, signup_payload


# ---------------------------------------------------------------- pagine pubbliche

def test_root(client):
    r = client.get("/api/")
    assert r.status_code == 200
    assert r.json()["tagline"] == "Ogni filo conta"


def test_elenco_eventi_nasconde_le_bozze(client, make_event):
    make_event(title="Visibile")
    make_event(title="Bozza", is_draft=True)
    r = client.get("/api/events")
    assert r.status_code == 200
    titles = [e["title"] for e in r.json()]
    assert titles == ["Visibile"]


def test_elenco_eventi_ordinato_per_data(client, make_event):
    make_event(title="Dopo", date="2099-09-01")
    make_event(title="Prima", date="2099-01-01")
    assert [e["title"] for e in client.get("/api/events").json()] == ["Prima", "Dopo"]


def test_dettaglio_evento(client, make_event):
    ev = make_event()
    r = client.get(f"/api/events/{ev['id']}")
    assert r.status_code == 200
    assert r.json()["title"] == ev["title"]


def test_dettaglio_evento_inesistente(client):
    assert client.get("/api/events/non-esiste").status_code == 404


def test_calendario_ics(client, make_event):
    ev = make_event()
    r = client.get(f"/api/events/{ev['id']}/calendar.ics")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/calendar")
    assert "BEGIN:VEVENT" in r.text


# ---------------------------------------------------------------- prenotazione

def test_prenotazione_semplice(client, db, emails, make_event):
    ev = make_event(spots=10)
    r = client.post("/api/event-signup", json=signup_payload(ev))
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["is_waitlist"] is False
    assert data["confirmed"] is False
    assert data["split"] is None

    saved = run(db.event_signups.find_one({"id": data["id"]}))
    assert saved["email"] == "mario@example.com"
    assert saved["privacy_accepted"] is True and saved["privacy_version"]
    assert saved["cancel_token"]
    # La prenotazione da sola non toglie posti: li toglie la conferma dell'admin
    assert run(db.events.find_one({"id": ev["id"]}))["spots"] == 10
    assert any(e["type"] == "send_admin_notification" for e in emails)


def test_prenotazione_senza_privacy_rifiutata(client, db, make_event):
    ev = make_event()
    r = client.post("/api/event-signup", json=signup_payload(ev, privacy_accepted=False))
    assert r.status_code == 400
    assert run(db.event_signups.count_documents({})) == 0


def test_prenotazione_email_non_valida(client, make_event):
    ev = make_event()
    assert client.post("/api/event-signup", json=signup_payload(ev, email="non-una-email")).status_code == 422


def test_prenotazione_campi_mancanti(client):
    assert client.post("/api/event-signup", json={"email": "a@example.com"}).status_code == 422


def test_evento_esaurito_va_in_lista_d_attesa(client, make_event):
    ev = make_event(spots=0)
    data = client.post("/api/event-signup", json=signup_payload(ev)).json()
    assert data["is_waitlist"] is True


def test_gruppo_piu_grande_dei_posti_viene_diviso(client, db, make_event):
    ev = make_event(spots=2)
    ospiti = [{"nome": f"Ospite{i}", "cognome": "Prova"} for i in range(3)]
    payload = signup_payload(ev, num_persone=4, ospiti=ospiti, donazione_volontaria=5)
    r = client.post("/api/event-signup", json=payload)
    assert r.status_code == 200, r.text
    assert r.json()["split"] == {"confirmed_num": 2, "waitlist_num": 2}

    docs = run(db.event_signups.find({"event_id": ev["id"]}).to_list(10))
    principale = next(d for d in docs if not d["is_waitlist"])
    attesa = next(d for d in docs if d["is_waitlist"])
    assert principale["num_persone"] == 2 and len(principale["ospiti"]) == 1
    assert attesa["num_persone"] == 2 and len(attesa["ospiti"]) == 2
    # La donazione non deve comparire due volte
    assert principale["donazione_volontaria"] == 5
    assert attesa["donazione_volontaria"] is None


# ---------------------------------------------------------------- eventi solo soci

def test_evento_solo_soci_rifiuta_chi_non_e_socio(client, db, make_event):
    ev = make_event(solo_soci=True)
    r = client.post("/api/event-signup", json=signup_payload(ev))
    assert r.status_code == 403
    assert run(db.event_signups.count_documents({})) == 0


def test_evento_solo_soci_accetta_un_socio(client, make_event, make_member):
    ev = make_event(solo_soci=True)
    make_member("Mario@Example.com")
    assert client.post("/api/event-signup", json=signup_payload(ev)).status_code == 200


def test_evento_solo_soci_accetta_chi_ha_un_iscrizione_in_corso(client, db, make_event):
    ev = make_event(solo_soci=True)
    run(db.registrations.insert_one({"id": "r1", "email": "mario@example.com", "status": "pending"}))
    assert client.post("/api/event-signup", json=signup_payload(ev)).status_code == 200


def test_evento_solo_soci_controlla_anche_gli_accompagnatori(client, make_event, make_member):
    ev = make_event(solo_soci=True)
    make_member("mario@example.com")
    ospite = {"nome": "Anna", "cognome": "Verdi", "email": "anna@example.com"}
    r = client.post("/api/event-signup", json=signup_payload(ev, num_persone=2, ospiti=[ospite]))
    assert r.status_code == 403
    assert r.json()["detail"]["guests_not_members"] is True

    make_member("anna@example.com")
    r = client.post("/api/event-signup", json=signup_payload(ev, num_persone=2, ospiti=[ospite]))
    assert r.status_code == 200


def test_evento_solo_soci_accompagnatore_senza_dati(client, make_event, make_member):
    ev = make_event(solo_soci=True)
    make_member("mario@example.com")
    # 2 persone ma nessun accompagnatore indicato
    assert client.post("/api/event-signup", json=signup_payload(ev, num_persone=2)).status_code == 400
    # accompagnatore con la stessa email della persona principale
    ospite = {"nome": "Anna", "cognome": "Verdi", "email": "mario@example.com"}
    r = client.post("/api/event-signup", json=signup_payload(ev, num_persone=2, ospiti=[ospite]))
    assert r.status_code == 400


# ---------------------------------------------------------------- conferma admin e posti

def _signup(client, ev, **kw):
    return client.post("/api/event-signup", json=signup_payload(ev, **kw)).json()


def test_conferma_admin_toglie_i_posti_e_manda_l_email(client, db, emails, admin_headers, make_event):
    ev = make_event(spots=5)
    s = _signup(client, ev, num_persone=2, ospiti=[{"nome": "Anna", "cognome": "Verdi", "email": "anna@example.com"}])
    r = client.post(f"/api/admin/event-signups/{s['id']}/confirm", headers=admin_headers)
    assert r.status_code == 200
    assert run(db.events.find_one({"id": ev["id"]}))["spots"] == 3
    assert run(db.event_signups.find_one({"id": s["id"]}))["confirmed"] is True
    destinatari = [e["kwargs"]["email"] for e in emails if e["type"] == "send_event_confirmation"]
    assert sorted(destinatari) == ["anna@example.com", "mario@example.com"]


def test_conferma_admin_rifiuta_se_mancano_posti(client, db, admin_headers, make_event):
    ev = make_event(spots=3)
    s = _signup(client, ev, num_persone=2)
    run(db.events.update_one({"id": ev["id"]}, {"$set": {"spots": 1}}))
    r = client.post(f"/api/admin/event-signups/{s['id']}/confirm", headers=admin_headers)
    assert r.status_code == 400
    assert run(db.events.find_one({"id": ev["id"]}))["spots"] == 1


def test_promozione_dalla_lista_d_attesa(client, db, admin_headers, make_event):
    ev = make_event(spots=0)
    s = _signup(client, ev)
    assert s["is_waitlist"] is True
    # Senza posti non si può promuovere
    assert client.post(f"/api/admin/event-signups/{s['id']}/promote-from-waitlist", headers=admin_headers).status_code == 400
    run(db.events.update_one({"id": ev["id"]}, {"$set": {"spots": 1}}))
    r = client.post(f"/api/admin/event-signups/{s['id']}/promote-from-waitlist", headers=admin_headers)
    assert r.status_code == 200
    doc = run(db.event_signups.find_one({"id": s["id"]}))
    assert doc["is_waitlist"] is False and doc["confirmed"] is True
    assert run(db.events.find_one({"id": ev["id"]}))["spots"] == 0


def test_eliminazione_admin_di_prenotazione_confermata_restituisce_i_posti(client, db, emails, admin_headers, make_event):
    # Un gruppo di 3 confermato: cancellandolo devono tornare tutti e 3 i posti, non uno solo
    ev = make_event(spots=5)
    ospiti = [{"nome": "Anna", "cognome": "Verdi"}, {"nome": "Luca", "cognome": "Neri"}]
    s = _signup(client, ev, num_persone=3, ospiti=ospiti)
    client.post(f"/api/admin/event-signups/{s['id']}/confirm", headers=admin_headers)
    assert run(db.events.find_one({"id": ev["id"]}))["spots"] == 2
    assert client.delete(f"/api/admin/event-signups/{s['id']}", headers=admin_headers).status_code == 200
    assert run(db.events.find_one({"id": ev["id"]}))["spots"] == 5
    assert run(db.event_signups.count_documents({})) == 0
    assert [e["kwargs"]["email"] for e in emails if e["type"] == "send_event_cancellation"] == ["mario@example.com"]


def test_eliminazione_admin_di_prenotazione_non_confermata_non_aggiunge_posti(client, db, admin_headers, make_event):
    ev = make_event(spots=5)
    s = _signup(client, ev, num_persone=2, ospiti=[{"nome": "Anna", "cognome": "Verdi"}])
    assert client.delete(f"/api/admin/event-signups/{s['id']}", headers=admin_headers).status_code == 200
    assert run(db.events.find_one({"id": ev["id"]}))["spots"] == 5


def test_eliminazione_admin_dalla_lista_d_attesa_senza_email(client, db, emails, admin_headers, make_event):
    ev = make_event(spots=0)
    s = _signup(client, ev)
    assert client.delete(f"/api/admin/event-signups/{s['id']}", headers=admin_headers).status_code == 200
    assert run(db.events.find_one({"id": ev["id"]}))["spots"] == 0
    assert not [e for e in emails if e["type"] == "send_event_cancellation"]


# ---------------------------------------------------------------- cancellazione dal link nell'email

def test_cancellazione_con_link(client, db, admin_headers, make_event):
    ev = make_event(spots=5)
    s = _signup(client, ev)
    client.post(f"/api/admin/event-signups/{s['id']}/confirm", headers=admin_headers)
    token = run(db.event_signups.find_one({"id": s["id"]}))["cancel_token"]

    info = client.get(f"/api/cancel-signup/{token}")
    assert info.status_code == 200
    assert info.json()["confirmed"] is True

    assert client.post(f"/api/cancel-signup/{token}").status_code == 200
    assert run(db.event_signups.count_documents({})) == 0
    assert run(db.events.find_one({"id": ev["id"]}))["spots"] == 5
    # Il link non funziona una seconda volta
    assert client.post(f"/api/cancel-signup/{token}").status_code == 404


def test_cancellazione_di_prenotazione_non_confermata_non_aggiunge_posti(client, db, make_event):
    ev = make_event(spots=5)
    s = _signup(client, ev)
    token = run(db.event_signups.find_one({"id": s["id"]}))["cancel_token"]
    client.post(f"/api/cancel-signup/{token}")
    assert run(db.events.find_one({"id": ev["id"]}))["spots"] == 5


def test_cancellazione_link_inventato(client):
    assert client.get("/api/cancel-signup/inventato").status_code == 404
    assert client.post("/api/cancel-signup/inventato").status_code == 404


# ---------------------------------------------------------------- creazione evento da admin

def test_admin_crea_evento(client, db, admin_headers):
    body = {"title": "Serata giochi", "category": "La Trama è Tratta", "date": "2099-03-01", "time": "20:30",
            "location": "Sede", "description": "Giochi da tavolo", "spots": 12}
    r = client.post("/api/admin/events", json=body, headers=admin_headers)
    assert r.status_code == 200, r.text
    ev = r.json()
    assert ev["slug"].startswith("serata-giochi-")
    assert ev["max_participants"] == 12
    assert client.get(f"/api/events/{ev['id']}").status_code == 200


def test_admin_evento_link_maps_non_valido(client, admin_headers):
    body = {"title": "X", "category": "Y", "date": "2099-03-01", "time": "20:30",
            "location": "Sede", "description": "Z", "maps_url": "javascript:alert(1)"}
    assert client.post("/api/admin/events", json=body, headers=admin_headers).status_code == 422


# ---------------------------------------------------------------- contatti

def test_modulo_contatti(client, db):
    r = client.post("/api/contact", json={"name": "Anna", "email": "anna@example.com",
                                          "message": "Ciao!", "privacy_accepted": True})
    assert r.status_code == 200
    assert run(db.contacts.count_documents({})) == 1


def test_modulo_contatti_senza_privacy(client, db):
    r = client.post("/api/contact", json={"name": "Anna", "email": "anna@example.com", "message": "Ciao!"})
    assert r.status_code == 400
    assert run(db.contacts.count_documents({})) == 0


def test_modulo_contatti_dati_mancanti(client):
    assert client.post("/api/contact", json={"name": "a", "email": "a@example.com"}).status_code == 422
    assert client.post("/api/contact", json={"name": "a", "email": "x", "message": "m"}).status_code == 422
