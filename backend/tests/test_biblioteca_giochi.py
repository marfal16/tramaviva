"""Biblioteca del Club del Libro e catalogo dei giochi gestito dallo staff."""
from helpers import run


def test_biblioteca_unisce_letti_proposti_e_aggiunti(client, db, admin_headers):
    run(db.books.insert_one({"id": "b1", "title": "Lessico famigliare", "author": "Natalia Ginzburg", "genre": ""}))
    run(db.proposals.insert_one({"id": "p1", "title": "Il barone rampante", "author": "Calvino", "votes": 3,
                                 "proposed_month": "2026-11"}))
    r = client.post("/api/admin/biblioteca", headers=admin_headers, json={
        "title": "Lessico  famigliare", "genre": "Classico", "year": "1963"})
    assert r.status_code == 200 and r.json()["updated"] is False
    r = client.post("/api/admin/biblioteca", headers=admin_headers, json={
        "title": "Se una notte d'inverno un viaggiatore", "author": "Italo Calvino", "genre": "Romanzo"})
    assert r.status_code == 200

    libri = {b["title"]: b for b in client.get("/api/admin/biblioteca", headers=admin_headers).json()["books"]}
    assert set(libri) == {"Lessico famigliare", "Il barone rampante", "Se una notte d'inverno un viaggiatore"}
    lessico = libri["Lessico famigliare"]
    assert lessico["book_id"] == "b1" and lessico["genre"] == "Classico" and lessico["year"] == "1963"
    assert lessico["author"] == "Natalia Ginzburg"  # i dati del club restano
    assert libri["Il barone rampante"]["times_proposed"] == 1

    # anche la libreria pubblica li mostra
    pubblica = client.get("/api/bookshelf/rows").json()
    assert pubblica["total"] == 3

    # stesso titolo: si aggiorna la scheda, niente doppioni
    r = client.post("/api/admin/biblioteca", headers=admin_headers, json={"title": "lessico famigliare", "year": "1963",
                                                                          "genre": "Memorie"})
    assert r.json()["updated"] is True
    voce = libri["Lessico famigliare"]["biblioteca_id"]
    assert client.delete(f"/api/admin/biblioteca/libri/{voce}", headers=admin_headers).status_code == 200
    assert run(db.books.count_documents({})) == 1  # il libro letto resta


def test_biblioteca_solo_per_lo_staff(client):
    assert client.get("/api/admin/biblioteca").status_code == 401
    assert client.post("/api/admin/biblioteca", json={"title": "X"}).status_code == 401


def test_staff_aggiunge_e_corregge_un_gioco(client, db, admin_headers):
    run(db.boardgames.insert_one({"slug": "catan", "title": "Catan", "search_text": "catan", "source": "tramaroll",
                                  "players_min": 3, "players_max": 4, "alt_titles": ["I coloni di Catan"]}))
    r = client.post("/api/admin/boardgames", headers=admin_headers, json={
        "title": "Dixit", "players_min": 3, "players_max": 8, "year": 2008, "designers": ["Jean-Louis Roubira"]})
    assert r.status_code == 200, r.text
    dixit = run(db.boardgames.find_one({"title": "Dixit"}))
    assert dixit["status"] == "approved" and dixit["designers"] == ["Jean-Louis Roubira"]
    # doppione rifiutato
    assert client.post("/api/admin/boardgames", headers=admin_headers, json={"title": "catan"}).status_code == 409

    # correzione di un gioco arrivato da TramaRoll
    r = client.put("/api/admin/boardgames/catan", headers=admin_headers, json={
        "title": "Catan", "players_min": 3, "players_max": 6, "year": 1995, "age_min": 10})
    assert r.status_code == 200, r.text
    catan = run(db.boardgames.find_one({"slug": "catan"}))
    assert catan["players_max"] == 6 and catan["corretto_a_mano"] is True
    assert "coloni" in catan["search_text"]

    # un nuovo import da TramaRoll non cancella la correzione
    r = client.post("/api/admin/boardgames/import", headers=admin_headers, json={"games": [
        {"slug": "catan", "title": "Catan", "players_min": 3, "players_max": 4}]})
    assert r.status_code == 200, r.text
    assert run(db.boardgames.find_one({"slug": "catan"}))["players_max"] == 6


def test_cineteca_staff_aggiunge_modifica_toglie(client, db, admin_headers):
    run(db.films.insert_one({"id": "f1", "title": "Ladri di biciclette", "director": "Vittorio De Sica", "status": "concluso"}))
    r = client.post("/api/admin/movies", headers=admin_headers, json={"title": "Roma città aperta", "director": "Rossellini", "year": 1945})
    assert r.status_code == 200, r.text
    slug = r.json()["slug"]
    assert client.post("/api/admin/movies", headers=admin_headers, json={"title": "roma citta aperta"}).status_code == 409

    film = {m["title"]: m for m in client.get("/api/admin/cineteca", headers=admin_headers).json()["movies"]}
    assert set(film) == {"Ladri di biciclette", "Roma città aperta"}
    assert film["Ladri di biciclette"]["watched"] is True

    r = client.put(f"/api/admin/movies/{slug}", headers=admin_headers, json={"title": "x", "director": "Roberto Rossellini",
                                                                            "year": 1945, "genre": "Drammatico"})
    assert r.status_code == 200
    m = run(db.movies.find_one({"slug": slug}))
    assert m["director"] == "Roberto Rossellini" and m["title"] == "Roma città aperta"

    visto = film["Ladri di biciclette"]["slug"]
    assert client.delete(f"/api/admin/movies/{visto}", headers=admin_headers).status_code == 404  # visto: resta
    assert client.delete(f"/api/admin/movies/{slug}", headers=admin_headers).status_code == 200
