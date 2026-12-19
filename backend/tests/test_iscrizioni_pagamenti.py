"""Iscrizione all'associazione, donazioni e pagamenti con carta (SumUp finto)."""
import base64

import pytest

import server
from routes import pagamenti
from helpers import registration_payload, run, signup_payload


# ---------------------------------------------------------------- iscrizione

def test_iscrizione_salvata_con_pdf_ed_email(client, db, emails):
    r = client.post("/api/registrations/create", json=registration_payload())
    assert r.status_code == 200, r.text
    reg_id = r.json()["registration_id"]
    assert r.json()["status"] == "pending"

    doc = run(db.registrations.find_one({"id": reg_id}))
    assert doc["email"] == "giulia@example.com"
    assert doc["payment_completed"] is False
    pdf = base64.b64decode(doc["pdf_base64"])
    assert pdf.startswith(b"%PDF")

    tipi = [e["type"] for e in emails]
    assert "send_registration_confirmation" in tipi
    assert "send_admin_notification" in tipi


@pytest.mark.parametrize("campo", ["consenso_privacy", "consenso_dati"])
def test_iscrizione_senza_consensi_obbligatori(client, db, campo):
    r = client.post("/api/registrations/create", json=registration_payload(**{campo: False}))
    assert r.status_code == 400
    assert run(db.registrations.count_documents({})) == 0


def test_iscrizione_minorenne_con_genitore(client, db):
    r = client.post("/api/registrations/create", json=registration_payload(
        data_nascita="2012-01-01", is_minorenne=True, genitore_nome="Paolo", genitore_cognome="Bianchi",
        genitore_codice_fiscale="BNCPLA70A01F205X", genitore_telefono="3331111111",
    ))
    assert r.status_code == 200, r.text


def test_iscrizione_dati_mancanti(client):
    body = registration_payload()
    del body["codice_fiscale"]
    assert client.post("/api/registrations/create", json=body).status_code == 422
    assert client.post("/api/registrations/create", json=registration_payload(email="x")).status_code == 422


# ---------------------------------------------------------------- pagamento della quota

def _new_registration(client):
    return client.post("/api/registrations/create", json=registration_payload()).json()["registration_id"]


def test_quota_l_importo_lo_decide_il_server(client, db, sumup):
    reg_id = _new_registration(client)
    # Il browser prova a pagare 1 euro invece di 15
    r = client.post("/api/payments/create-checkout", json={"registration_id": reg_id, "amount": 1})
    assert r.status_code == 200, r.text
    assert r.json()["amount"] == pagamenti.QUOTA_ASSOCIATIVA == 15.0
    assert sumup.created[0]["amount"] == 15.0
    assert run(db.registrations.find_one({"id": reg_id}))["sumup_checkout_id"] == r.json()["id"]


def test_quota_non_risulta_pagata_finche_sumup_non_conferma(client, db, sumup):
    reg_id = _new_registration(client)
    checkout_id = client.post("/api/payments/create-checkout", json={"registration_id": reg_id}).json()["id"]

    r = client.post("/api/payments/verify", json={"ref_id": reg_id})
    assert r.json()["paid"] is False
    assert run(db.registrations.find_one({"id": reg_id}))["payment_completed"] is False

    sumup.status[checkout_id] = "PAID"
    r = client.post("/api/payments/verify", json={"ref_id": reg_id})
    assert r.json() == {"paid": True, "kind": "registration", "status": "PAID"}
    doc = run(db.registrations.find_one({"id": reg_id}))
    assert doc["payment_completed"] is True
    assert doc["status"] == "completed"


def test_quota_gia_pagata_non_si_paga_due_volte(client, sumup):
    reg_id = _new_registration(client)
    checkout_id = client.post("/api/payments/create-checkout", json={"registration_id": reg_id}).json()["id"]
    sumup.status[checkout_id] = "PAID"
    client.post("/api/payments/verify", json={"ref_id": reg_id})
    r = client.post("/api/payments/create-checkout", json={"registration_id": reg_id})
    assert r.status_code == 409


def test_pagamento_riferimento_inesistente(client):
    assert client.post("/api/payments/create-checkout", json={"registration_id": "boh"}).status_code == 404
    assert client.post("/api/payments/verify", json={"ref_id": "boh"}).status_code == 404


def test_sumup_non_disponibile(client, sumup):
    reg_id = _new_registration(client)
    sumup.fail_next = True
    r = client.post("/api/payments/create-checkout", json={"registration_id": reg_id})
    assert r.status_code == 502


# ---------------------------------------------------------------- webhook SumUp

def test_webhook_segna_pagato_solo_se_sumup_conferma(client, db, sumup):
    reg_id = _new_registration(client)
    checkout_id = client.post("/api/payments/create-checkout", json={"registration_id": reg_id}).json()["id"]

    # Notifica arrivata ma il checkout non è pagato: non cambia nulla
    assert client.post("/api/payments/sumup-webhook", json={"id": checkout_id, "status": "PAID"}).status_code == 200
    assert run(db.registrations.find_one({"id": reg_id}))["payment_completed"] is False

    sumup.status[checkout_id] = "PAID"
    client.post("/api/payments/sumup-webhook", json={"id": checkout_id})
    assert run(db.registrations.find_one({"id": reg_id}))["payment_completed"] is True


@pytest.mark.parametrize("body", [{}, {"id": "sconosciuto"}, None])
def test_webhook_con_dati_strani_non_si_rompe(client, body):
    if body is None:
        r = client.post("/api/payments/sumup-webhook", content=b"non json")
    else:
        r = client.post("/api/payments/sumup-webhook", json=body)
    assert r.status_code == 200


# ---------------------------------------------------------------- pagamento di un evento

def _signup(client, ev, **kw):
    return client.post("/api/event-signup", json=signup_payload(ev, **kw)).json()


def test_evento_importo_contributo_per_persone_piu_donazione(client, sumup, make_event):
    ev = make_event(contributo=10.0, spots=10)
    s = _signup(client, ev, num_persone=3, ospiti=[{"nome": "A", "cognome": "B"}, {"nome": "C", "cognome": "D"}],
                donazione_volontaria=5)
    r = client.post("/api/payments/create-checkout", json={"registration_id": s["id"], "amount": 0.5})
    assert r.status_code == 200, r.text
    assert r.json()["amount"] == 35.0


def test_evento_da_pagare_in_loco_non_si_paga_online(client, make_event):
    ev = make_event(contributo=10.0, contributo_note=pagamenti.EVENTO_PAGA_IN_LOCO)
    s = _signup(client, ev)
    assert client.post("/api/payments/create-checkout", json={"registration_id": s["id"]}).status_code == 400


def test_evento_gratuito_non_si_paga_online(client, make_event):
    ev = make_event(contributo=0)
    s = _signup(client, ev)
    assert client.post("/api/payments/create-checkout", json={"registration_id": s["id"]}).status_code == 400


def test_lista_d_attesa_non_paga(client, make_event):
    ev = make_event(contributo=10.0, spots=0)
    s = _signup(client, ev)
    assert client.post("/api/payments/create-checkout", json={"registration_id": s["id"]}).status_code == 409


def test_evento_pagato(client, db, sumup, make_event):
    ev = make_event(contributo=8.0)
    s = _signup(client, ev)
    checkout_id = client.post("/api/payments/create-checkout", json={"registration_id": s["id"]}).json()["id"]
    sumup.status[checkout_id] = "PAID"
    assert client.post("/api/payments/verify", json={"ref_id": s["id"]}).json()["paid"] is True
    assert run(db.event_signups.find_one({"id": s["id"]}))["payment_completed"] is True


# ---------------------------------------------------------------- donazioni

def _donation(**kw):
    body = {"first_name": "Luca", "last_name": "Neri", "email": "luca@example.com",
            "amount": 20, "metodo_pagamento": "bonifico", "privacy_accepted": True}
    body.update(kw)
    return body


def test_donazione_con_bonifico(client, db, sumup):
    r = client.post("/api/donations", json=_donation())
    assert r.status_code == 200, r.text
    assert r.json()["checkout_url"] is None
    assert sumup.created == []
    doc = run(db.donations.find_one({"id": r.json()["id"]}))
    assert doc["status"] == "pending" and doc["amount"] == 20


def test_donazione_senza_privacy(client, db):
    assert client.post("/api/donations", json=_donation(privacy_accepted=False)).status_code == 400
    assert run(db.donations.count_documents({})) == 0


@pytest.mark.parametrize("amount", [0, -5])
def test_donazione_importo_non_valido(client, amount):
    assert client.post("/api/donations", json=_donation(amount=amount)).status_code == 400


def test_donazione_con_carta_senza_importo(client):
    assert client.post("/api/donations", json=_donation(amount=None, metodo_pagamento="sumup")).status_code == 400


def test_donazione_con_carta_completa(client, db, emails, sumup):
    r = client.post("/api/donations", json=_donation(amount=12.345, metodo_pagamento="sumup"))
    assert r.status_code == 200, r.text
    don_id = r.json()["id"]
    assert r.json()["checkout_url"].startswith("https://pay.test/")
    assert sumup.created[0]["amount"] == 12.35
    assert run(db.donations.find_one({"id": don_id}))["status"] == "pending"

    # Prima della conferma di SumUp niente "grazie"
    assert client.post("/api/payments/verify", json={"ref_id": don_id}).json()["paid"] is False
    assert not [e for e in emails if e["type"] == "send_donation_thank_you"]

    sumup.status[sumup.created[0]["id"]] = "PAID"
    assert client.post("/api/payments/verify", json={"ref_id": don_id}).json()["paid"] is True
    assert run(db.donations.find_one({"id": don_id}))["status"] == "completed"
    assert len([e for e in emails if e["type"] == "send_donation_thank_you"]) == 1

    # Una seconda verifica non manda un secondo "grazie"
    client.post("/api/payments/verify", json={"ref_id": don_id})
    assert len([e for e in emails if e["type"] == "send_donation_thank_you"]) == 1


def test_donazione_con_carta_se_sumup_e_giu_non_viene_salvata(client, db, sumup):
    sumup.fail_next = True
    r = client.post("/api/donations", json=_donation(metodo_pagamento="sumup"))
    assert r.status_code == 502
    assert run(db.donations.count_documents({})) == 0


def test_una_donazione_non_si_paga_dal_checkout_delle_quote(client):
    don_id = client.post("/api/donations", json=_donation()).json()["id"]
    assert client.post("/api/payments/create-checkout", json={"registration_id": don_id}).status_code == 404
