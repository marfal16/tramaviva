"""Backend di Trama Viva APS: qui si monta l'applicazione FastAPI.

Le rotte sono divise per area nella cartella routes/ (eventi, tesseramento, pagamenti, club…);
le parti condivise stanno in core.py (database, privacy, anti-bot), auth.py (accessi) e schemas.py (modelli).
Questo file mette insieme i router, il CORS, la cache per i dati pubblici e i compiti di avvio.
"""
import re

from fastapi import FastAPI, Request
from starlette.middleware.cors import CORSMiddleware

from auth import registra_azione
from core import client, db, logger, make_slug
from routes import (
    eventi,
    contatti,
    tesseramento,
    pagamenti,
    donazioni,
    privacy,
    progetti,
    giochi,
    cineforum,
    accesso,
    area_soci,
    bacheca,
    missioni,
    registro_soci,
    idee_eventi,
    eliminazioni,
    prenotazioni_admin,
    eventi_admin,
    catalogo,
    libri,
    film_club,
    statistiche,
    staff,
    eventi_gestiti,
)
from routes.eventi import EVENTS

app = FastAPI(title="Trama Viva APS")

# L'ordine conta: FastAPI usa la prima rotta che corrisponde all'indirizzo, e questo è l'ordine
# in cui le rotte stavano nel vecchio server.py unico. In particolare "eliminazioni"
# (DELETE /api/admin/{collection}/{doc_id}) sta dopo le cancellazioni che devono avere la precedenza
# (es. /api/admin/donations/{id}, /api/admin/event-ideas/{id}) e prima di quelle che finora non sono mai
# state usate perché risponde lei (prenotazioni, libri, film, recensioni, proposte, calendario).
# Spostarla cambia quale codice risponde: c'è un test che controlla questo ordine.
for _module in (
    eventi,
    contatti,
    tesseramento,
    pagamenti,
    donazioni,
    privacy,
    progetti,
    giochi,
    cineforum,
    accesso,
    area_soci,
    bacheca,
    missioni,
    registro_soci,
    idee_eventi,
    eliminazioni,
    prenotazioni_admin,
    eventi_admin,
    catalogo,
    libri,
    film_club,
    statistiche,
    staff,
    eventi_gestiti,
):
    app.include_router(_module.router)

# CORS Middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["https://www.tramavivaaps.com", "https://tramavivaaps.com"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Registro delle azioni: ogni modifica fatta dall'area admin (POST, PUT, PATCH, DELETE) viene annotata con chi
# l'ha fatta e con l'esito. Chi è lo dice la dipendenza `richiede(...)` in auth.py, che lo mette in request.state.
@app.middleware("http")
async def registro_azioni_admin(request: Request, call_next):
    response = await call_next(request)
    attore = getattr(request.state, "attore", None)
    if attore and request.method not in ("GET", "HEAD", "OPTIONS"):
        await registra_azione(attore, request.method, request.url.path, response.status_code)
    return response

# Cache sulla rete Vercel per i dati pubblici che cambiano di rado: con più visite nello
# stesso minuto la funzione parte una volta sola e le altre ricevono la copia in cache.
# Esclusi di proposito: voti e proposte, recensioni (pubblicate subito, senza moderazione),
# configurazioni di Club/Cineforum (countdown e proclamazione del vincitore), conteggi
# iscritti e tutto ciò che richiede login o l'area admin.
_EDGE_CACHE_RULES = [
    (re.compile(r"^/api/(events|projects|books|films)$"), 60),
    (re.compile(r"^/api/(events|projects|books|films)/[^/]+$"), 60),
    (re.compile(r"^/api/projects/[^/]+/photos$"), 300),
    (re.compile(r"^/api/boardgames/search$"), 300),  # cambia solo quando l'admin importa il catalogo
    (re.compile(r"^/api/boardgames(/rows)?$"), 60),  # catalogo con la media delle recensioni
    (re.compile(r"^/api/events/[^/]+/(image|calendar\.ics)$"), 300),
]

@app.middleware("http")
async def edge_cache_public_get(request: Request, call_next):
    response = await call_next(request)
    if request.method != "GET" or response.status_code not in (200, 302):
        return response
    if request.headers.get("authorization"):
        return response
    path = request.url.path
    for pattern, seconds in _EDGE_CACHE_RULES:
        if pattern.match(path):
            response.headers["Cache-Control"] = (
                f"public, max-age=0, s-maxage={seconds}, stale-while-revalidate={seconds * 10}"
            )
            # Una copia in cache vale per tutti: niente intestazione CORS che dipende
            # dall'origine della singola richiesta (sono dati pubblici, senza credenziali).
            response.headers["Access-Control-Allow-Origin"] = "*"
            if "vary" in response.headers:
                del response.headers["vary"]
            break
    return response

@app.on_event("startup")
async def seed_events_on_startup():
    try:
        count = await db.events.count_documents({})
        if count == 0:
            seeded = []
            for e in EVENTS:
                doc = dict(e)
                doc.setdefault("slug", make_slug(doc["title"]) + "-" + doc["id"][-4:])
                doc.setdefault("featured", False)
                doc.setdefault("contributo", 0.0)
                seeded.append(doc)
            if seeded:
                await db.events.insert_many(seeded)
                logger.info(f"Seeded {len(seeded)} events")
    except Exception as ex:
        logger.error(f"Event seed failed: {ex}")

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()
