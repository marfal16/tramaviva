"""Catalogo dei sentieri di TRAMonti: dati di partenza da fonti ufficiali e uscite collegate."""
from helpers import run
from routes.sentieri import SENTIERI_DI_PARTENZA


def test_catalogo_parte_dalle_fonti_ufficiali(client):
    sentieri = client.get("/api/sentieri").json()
    assert len(sentieri) == len(SENTIERI_DI_PARTENZA) == 40
    for s in sentieri:
        # ogni sentiero dice da dove vengono i dati e quando sono stati controllati
        assert s["fonte_url"].startswith("https://")
        assert s["fonte_nome"] in ("Parco Nazionale del Vesuvio", "Sentiero Italia CAI")
        assert s["verificato_il"]
    gran_cono = next(s for s in sentieri if s["nome"] == "Il Gran Cono")
    assert gran_cono["lunghezza"] == "4.010 m a/r"
    assert gran_cono["zona"] == "Vesuvio"
    # una seconda richiesta non ricarica i sentieri
    assert len(client.get("/api/sentieri").json()) == 40


def test_uscita_collegata_a_un_sentiero(client, make_event):
    sentiero = client.get("/api/sentieri").json()[0]
    uscita = make_event(category="TRAMonti", title="Uscita sul Vesuvio", sentiero_id=sentiero["id"])

    dettaglio = client.get(f"/api/sentieri/{sentiero['slug']}").json()
    assert [u["id"] for u in dettaglio["uscite"]] == [uscita["id"]]
    evento = next(e for e in client.get("/api/events").json() if e["id"] == uscita["id"])
    assert evento["sentiero_id"] == sentiero["id"]


def test_admin_modifica_ed_elimina(client, db, make_event, admin_headers):
    nuovo = client.post("/api/admin/sentieri", headers=admin_headers, json={
        "nome": "Sentiero di prova", "zona": "Monti Lattari", "fonte_url": "https://example.org/scheda",
    })
    assert nuovo.status_code == 200, nuovo.text
    s = nuovo.json()
    assert s["slug"] == "sentiero-di-prova"

    uscita = make_event(category="TRAMonti", title="Uscita", sentiero_id=s["id"])
    r = client.put(f"/api/admin/sentieri/{s['id']}", headers=admin_headers,
                   json={**s, "nome": "Sentiero di prova", "published": False})
    assert r.status_code == 200
    assert client.get("/api/sentieri/sentiero-di-prova").status_code == 404  # bozza: non pubblica

    assert client.delete(f"/api/admin/sentieri/{s['id']}", headers=admin_headers).status_code == 200
    assert run(db.events.find_one({"id": uscita["id"]}))["sentiero_id"] == ""


def test_link_non_validi_e_permessi(client, admin_headers):
    r = client.post("/api/admin/sentieri", headers=admin_headers,
                    json={"nome": "X", "fonte_url": "javascript:alert(1)"})
    assert r.status_code == 422
    assert client.post("/api/admin/sentieri", json={"nome": "X"}).status_code in (401, 403)
