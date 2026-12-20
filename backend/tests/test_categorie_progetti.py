"""La categoria di un evento è il nome del progetto o del club a cui appartiene."""
import pytest

from helpers import run
from routes import progetti


@pytest.fixture(autouse=True)
def _migrazione_da_rifare(monkeypatch):
    # la migrazione ricorda in memoria di essere già stata fatta: ogni test parte da capo
    monkeypatch.setattr(progetti, "_categorie_ok", False)


def test_vecchie_categorie_diventano_progetti_e_club(client, db, make_event):
    sociale = make_event(category="Eventi Sociali", title="Aperitivo")
    passeggiata = make_event(category="Passeggiate", title="Passeggiata")
    giochi = make_event(category="Giochi", title="Serata giochi")
    lab = make_event(category="Laboratori Artistici", title="Laboratorio")
    run(db.missions.insert_one({"id": "m1", "title": "Tre passeggiate", "category": "Passeggiate", "active": True}))
    run(db.projects.insert_one({"id": "p1", "slug": "bottega-trama-viva", "title": "Bottega Trama Viva",
                                "published": True, "event_categories": ["Laboratori Artistici"]}))
    run(db.projects.insert_one({"id": "p2", "slug": "prevenzione-e-salute", "title": "Prevenzione e Salute",
                                "published": True, "event_categories": ["Screening Salute"]}))

    eventi = {e["id"]: e["category"] for e in client.get("/api/events").json()}

    assert eventi[sociale["id"]] == "Incontri & Eventi"
    assert eventi[passeggiata["id"]] == "TRAMonti"
    assert eventi[giochi["id"]] == "La Trama è Tratta"
    assert eventi[lab["id"]] == "Laboratori Artistici"
    assert run(db.missions.find_one({"id": "m1"}))["category"] == "TRAMonti"
    # la Bottega continua a mostrare i Laboratori Artistici; le vecchie categorie diventano i nuovi nomi
    assert run(db.projects.find_one({"id": "p1"}))["event_categories"] == ["Laboratori Artistici"]
    assert run(db.projects.find_one({"id": "p2"}))["event_categories"] == ["Giornate di sensibilizzazione"]


def test_rinominare_un_progetto_sposta_i_suoi_eventi(client, db, make_event, admin_headers):
    client.get("/api/projects")  # crea i progetti di partenza
    progetto = next(p for p in client.get("/api/admin/projects", headers=admin_headers).json()
                    if p["slug"] == "tramaroll")
    serata = make_event(category="TramaRoll", title="Serata sushi")

    body = {**progetto, "title": "TramaRoll Giappone"}
    assert client.put(f"/api/admin/projects/{progetto['id']}", json=body, headers=admin_headers).status_code == 200

    assert run(db.events.find_one({"id": serata["id"]}))["category"] == "TramaRoll Giappone"


def test_nome_di_un_club_o_di_un_altro_progetto_non_si_puo_usare(client, admin_headers):
    client.get("/api/projects")
    progetto = next(p for p in client.get("/api/admin/projects", headers=admin_headers).json()
                    if p["slug"] == "tramaroll")
    for nome in ("Cineforum", "enogastronomia"):
        r = client.put(f"/api/admin/projects/{progetto['id']}", json={**progetto, "title": nome}, headers=admin_headers)
        assert r.status_code == 400


def test_informatica_diventa_un_progetto_di_cultura(client, db):
    # come sul sito online: gli ambiti ci sono già, Informatica compresa, e un progetto vi appartiene
    run(db.app_meta.insert_one({"_id": "ambiti_seeded"}))
    run(db.app_meta.insert_one({"_id": "projects_seeded"}))
    run(db.ambiti.insert_many([
        {"id": "a1", "slug": "cultura", "name": "Cultura", "order": 0},
        {"id": "a2", "slug": "informatica", "name": "Informatica", "order": 1},
    ]))
    run(db.projects.insert_one({"id": "p1", "slug": "intelligenza-artificiale", "title": "Intelligenza Artificiale",
                                "published": False, "ambiti": ["informatica"], "order": 3}))

    assert [a["slug"] for a in client.get("/api/ambiti").json()] == ["cultura"]
    progetti = {p["slug"]: p for p in client.get("/api/projects").json()}
    assert progetti["tramabyte"]["ambiti"] == ["cultura"]
    assert progetti["nota-viva"]["ambiti"] == ["cultura"]
    assert run(db.projects.find_one({"id": "p1"}))["ambiti"] == []


def test_bar_dello_sport_diventa_un_progetto_coi_suoi_eventi(client, db, make_event):
    partita = make_event(category="Bar dello Sport", title="Calcetto")
    progetti = {p["slug"]: p for p in client.get("/api/projects").json()}
    assert progetti["bar-dello-sport"]["ambiti"] == ["salute-e-sicurezza"]
    assert progetti["bar-dello-sport"]["title"] == "Bar dello Sport"
    assert run(db.events.find_one({"id": partita["id"]}))["category"] == "Bar dello Sport"
