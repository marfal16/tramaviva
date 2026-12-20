"""Registro delle attività dello staff: ogni modifica fatta da chi gestisce il sito, in parole semplici.

Per ogni richiesta che modifica qualcosa (POST, PUT, PATCH, DELETE) fatta da un membro dello staff
(account con un ruolo, Partner di un evento o password condivisa) si annota:
- chi e quando;
- l'azione in italiano ("Conferma prenotazione", "Segna pagata la donazione", "Aggiunge un libro"…);
- su cosa: il nome della persona, dell'evento, del libro… letto PRIMA dell'operazione (così resta anche
  dopo una cancellazione);
- i dettagli inviati (es. "pagato: sì"), senza password, documenti, recapiti e immagini;
- l'esito: riuscita o rifiutata (es. permesso mancante).

Le voci si cancellano da sole dopo REGISTRO_AZIONI_GIORNI (vedi auth.py). Le letture non si registrano.
Il registro non deve mai far fallire un'operazione: ogni errore qui viene solo scritto nei log.
"""
import json
from datetime import datetime, timezone
from typing import Optional

from starlette.routing import Match

from core import db, logger

# ---------------------------------------------------------------- azioni

# (metodo, indirizzo della rotta) -> (area, descrizione)
AZIONI = {
    # Eventi
    ("POST", "/api/admin/events"): ("Eventi", "Crea un evento"),
    ("PUT", "/api/admin/events/{event_id}"): ("Eventi", "Modifica un evento"),
    ("POST", "/api/admin/events/{event_id}/image"): ("Eventi", "Carica l'immagine dell'evento"),
    ("DELETE", "/api/admin/events/{event_id}/image"): ("Eventi", "Toglie l'immagine dell'evento"),
    ("POST", "/api/admin/events/{event_id}/gallery"): ("Eventi", "Aggiunge una foto alla galleria dell'evento"),
    ("PUT", "/api/admin/events/{event_id}/gallery"): ("Eventi", "Modifica la galleria dell'evento"),
    ("PUT", "/api/admin/events/{event_id}/partner"): ("Eventi", "Cambia i Partner dell'evento"),
    ("POST", "/api/admin/calendar-events"): ("Eventi", "Aggiunge un appuntamento al calendario"),
    ("PUT", "/api/admin/calendar-events/{event_id}"): ("Eventi", "Modifica un appuntamento del calendario"),
    ("DELETE", "/api/admin/calendar-events/{event_id}"): ("Eventi", "Elimina un appuntamento del calendario"),
    ("POST", "/api/admin/event-ideas"): ("Eventi", "Aggiunge un'idea per un evento"),
    ("PUT", "/api/admin/event-ideas/{idea_id}"): ("Eventi", "Modifica un'idea per un evento"),
    ("DELETE", "/api/admin/event-ideas/{idea_id}"): ("Eventi", "Elimina un'idea per un evento"),
    # Prenotazioni
    ("POST", "/api/admin/event-signups/{signup_id}/confirm"): ("Prenotazioni", "Conferma una prenotazione"),
    ("POST", "/api/admin/event-signups/bulk-confirm"): ("Prenotazioni", "Conferma più prenotazioni insieme"),
    ("POST", "/api/admin/event-signups/{signup_id}/promote-from-waitlist"): ("Prenotazioni", "Sposta dalla lista d'attesa ai partecipanti"),
    ("PATCH", "/api/admin/event-signups/{signup_id}/remove-guest"): ("Prenotazioni", "Toglie un accompagnatore"),
    ("PATCH", "/api/admin/event-signups/{signup_id}/collaboratore"): ("Prenotazioni", "Cambia il segno di collaboratore"),
    ("DELETE", "/api/admin/event-signups/{signup_id}"): ("Prenotazioni", "Elimina una prenotazione"),
    ("POST", "/api/admin/events/{event_id}/send-reminder"): ("Prenotazioni", "Manda il promemoria ai partecipanti"),
    ("POST", "/api/admin/events/{event_id}/notify-participant"): ("Prenotazioni", "Scrive a un partecipante"),
    ("POST", "/api/admin/events/{event_id}/notify-all"): ("Prenotazioni", "Scrive a tutti i partecipanti"),
    # Pagamenti e donazioni
    ("PATCH", "/api/admin/event-signups/{signup_id}/payment-status"): ("Pagamenti", "Cambia lo stato del pagamento di una prenotazione"),
    ("DELETE", "/api/admin/event-signups/{signup_id}/donation"): ("Pagamenti", "Toglie la donazione da una prenotazione"),
    ("PUT", "/api/admin/donations/{donation_id}"): ("Pagamenti", "Modifica una donazione"),
    ("DELETE", "/api/admin/donations/{donation_id}"): ("Pagamenti", "Elimina una donazione"),
    ("POST", "/api/admin/payments/recheck"): ("Pagamenti", "Ricontrolla i pagamenti con carta su SumUp"),
    # Soci
    ("POST", "/api/admin/registrations"): ("Soci", "Aggiunge una richiesta di iscrizione"),
    ("PATCH", "/api/admin/registrations/{registration_id}/tessera"): ("Soci", "Assegna il numero di tessera"),
    ("PATCH", "/api/admin/registrations/{registration_id}/payment-status"): ("Soci", "Cambia lo stato del pagamento della quota"),
    ("POST", "/api/admin/registrations/{registration_id}/resend-confirmation"): ("Soci", "Rimanda l'email di conferma dell'iscrizione"),
    ("POST", "/api/admin/registrations/{registration_id}/approve"): ("Soci", "Approva un'iscrizione"),
    ("POST", "/api/admin/members"): ("Soci", "Aggiunge un socio al registro"),
    ("PUT", "/api/admin/members/{member_id}"): ("Soci", "Modifica i dati di un socio"),
    ("PATCH", "/api/admin/members/{member_id}/checklist"): ("Soci", "Aggiorna la checklist di un socio"),
    ("POST", "/api/admin/members/{member_id}/complete"): ("Soci", "Completa la pratica di un socio"),
    ("DELETE", "/api/admin/members/{member_id}/purge"): ("Soci", "Elimina un socio e le sue iscrizioni"),
    ("POST", "/api/admin/members/from-request/{request_id}"): ("Soci", "Crea un socio da una richiesta"),
    ("POST", "/api/admin/members/sync-tessere"): ("Soci", "Riallinea i numeri di tessera"),
    # Club del Libro
    ("POST", "/api/admin/books"): ("Club del Libro", "Aggiunge un libro"),
    ("PUT", "/api/admin/books/{book_id}"): ("Club del Libro", "Modifica un libro"),
    ("DELETE", "/api/admin/books/{book_id}"): ("Club del Libro", "Elimina un libro"),
    ("POST", "/api/admin/biblioteca"): ("Club del Libro", "Aggiunge un libro alla Biblioteca"),
    ("PUT", "/api/admin/biblioteca/libri/{voce_id}"): ("Club del Libro", "Modifica un libro della Biblioteca"),
    ("DELETE", "/api/admin/biblioteca/libri/{voce_id}"): ("Club del Libro", "Toglie un libro dalla Biblioteca"),
    ("PUT", "/api/admin/book-club-config/{month}"): ("Club del Libro", "Cambia la configurazione del mese"),
    ("POST", "/api/admin/book-club-config/{month}/rush-finale"): ("Club del Libro", "Attiva il rush finale"),
    ("DELETE", "/api/admin/book-club-config/{month}/rush-finale"): ("Club del Libro", "Disattiva il rush finale"),
    ("PUT", "/api/admin/proposals/{proposal_id}"): ("Club del Libro", "Modifica una proposta di libro"),
    ("DELETE", "/api/admin/proposals/{proposal_id}"): ("Club del Libro", "Elimina una proposta di libro"),
    ("POST", "/api/admin/proposals/{proposal_id}/remove-anon-votes"): ("Club del Libro", "Toglie i voti anonimi da una proposta"),
    ("DELETE", "/api/admin/reviews/{review_id}"): ("Club del Libro", "Elimina una recensione"),
    # Cineforum
    ("POST", "/api/admin/films"): ("Cineforum", "Aggiunge un film"),
    ("PUT", "/api/admin/films/{film_id}"): ("Cineforum", "Modifica un film"),
    ("DELETE", "/api/admin/films/{film_id}"): ("Cineforum", "Elimina un film"),
    ("PUT", "/api/admin/cineforum-config/{month}"): ("Cineforum", "Cambia la configurazione del mese"),
    ("POST", "/api/admin/cineforum-config/{month}/rush-finale"): ("Cineforum", "Attiva il rush finale"),
    ("DELETE", "/api/admin/cineforum-config/{month}/rush-finale"): ("Cineforum", "Disattiva il rush finale"),
    ("POST", "/api/admin/cineforum-config/{month}/proclaim-winner"): ("Cineforum", "Proclama il film vincitore del mese"),
    ("PUT", "/api/admin/film-proposals/{proposal_id}"): ("Cineforum", "Modifica una proposta di film"),
    ("POST", "/api/admin/film-proposals/{proposal_id}/mark-winner"): ("Cineforum", "Segna un film come vincitore"),
    ("DELETE", "/api/admin/film-proposals/{proposal_id}"): ("Cineforum", "Elimina una proposta di film"),
    ("DELETE", "/api/admin/film-reviews/{review_id}"): ("Cineforum", "Elimina una recensione di film"),
    ("POST", "/api/admin/events/{event_id}/movie-winner"): ("Cineforum", "Sceglie il film della serata"),
    ("POST", "/api/admin/movies/{slug}/merge"): ("Cineforum", "Unisce un film aggiunto da un socio a uno del catalogo"),
    ("POST", "/api/admin/movies/{slug}/approve"): ("Cineforum", "Approva un film aggiunto da un socio"),
    ("POST", "/api/admin/movies"): ("Cineforum", "Aggiunge un film alla cineteca"),
    ("PUT", "/api/admin/movies/{slug}"): ("Cineforum", "Modifica un film della cineteca"),
    ("DELETE", "/api/admin/movies/{slug}"): ("Cineforum", "Toglie un film dalla cineteca"),
    ("POST", "/api/admin/movies/sync"): ("Cineforum", "Aggiorna il catalogo dei film"),
    # La Trama è Tratta
    ("POST", "/api/admin/boardgames/import"): ("Giochi", "Importa giochi nel catalogo"),
    ("POST", "/api/admin/boardgames/covers"): ("Giochi", "Copia le copertine dei giochi"),
    ("POST", "/api/admin/boardgames"): ("Giochi", "Aggiunge un gioco al catalogo"),
    ("PUT", "/api/admin/boardgames/{slug}"): ("Giochi", "Corregge un gioco del catalogo"),
    ("DELETE", "/api/admin/boardgames/{slug}"): ("Giochi", "Elimina un gioco dal catalogo"),
    ("POST", "/api/admin/boardgames/{slug}/merge"): ("Giochi", "Unisce un gioco aggiunto da un socio a uno del catalogo"),
    ("POST", "/api/admin/boardgames/{slug}/approve"): ("Giochi", "Approva un gioco aggiunto da un socio"),
    ("POST", "/api/admin/boardgames/free-names/link"): ("Giochi", "Collega un nome scritto a mano a un gioco"),
    ("DELETE", "/api/admin/game-reviews/{review_id}"): ("Giochi", "Elimina una recensione di gioco"),
    # Contenuti
    ("POST", "/api/admin/projects"): ("Contenuti", "Crea un progetto"),
    ("PUT", "/api/admin/projects/{project_id}"): ("Contenuti", "Modifica un progetto"),
    ("DELETE", "/api/admin/projects/{project_id}"): ("Contenuti", "Elimina un progetto"),
    ("POST", "/api/admin/projects/reorder"): ("Contenuti", "Cambia l'ordine dei progetti"),
    ("POST", "/api/admin/projects/upload-image"): ("Contenuti", "Carica un'immagine per un progetto"),
    ("POST", "/api/admin/ambiti"): ("Contenuti", "Crea un ambito d'azione"),
    ("PUT", "/api/admin/ambiti/{ambito_id}"): ("Contenuti", "Modifica un ambito d'azione"),
    ("DELETE", "/api/admin/ambiti/{ambito_id}"): ("Contenuti", "Elimina un ambito d'azione"),
    ("POST", "/api/admin/sentieri"): ("Eventi", "Aggiunge un sentiero al catalogo di TRAMonti"),
    ("PUT", "/api/admin/sentieri/{sentiero_id}"): ("Eventi", "Modifica un sentiero del catalogo di TRAMonti"),
    ("DELETE", "/api/admin/sentieri/{sentiero_id}"): ("Eventi", "Elimina un sentiero del catalogo di TRAMonti"),
    ("POST", "/api/admin/ambiti/reorder"): ("Contenuti", "Cambia l'ordine degli ambiti d'azione"),
    ("POST", "/api/admin/missions"): ("Contenuti", "Crea una missione"),
    ("PUT", "/api/admin/missions/{mission_id}"): ("Contenuti", "Modifica una missione"),
    ("DELETE", "/api/admin/missions/{mission_id}"): ("Contenuti", "Elimina una missione"),
    # Staff e privacy
    ("PUT", "/api/admin/utenti/{user_id}/ruoli"): ("Staff", "Cambia i ruoli di un socio"),
    ("POST", "/api/admin/retention/run"): ("Privacy", "Cancella subito i dati scaduti"),
}

# Cancellazione generica /api/admin/{collection}/{doc_id}
_CANCELLAZIONE_GENERICA = {
    "event-signups": ("Prenotazioni", "Elimina una prenotazione"),
    "memberships": ("Soci", "Elimina una richiesta di tesseramento"),
    "contacts": ("Messaggi", "Elimina un messaggio"),
    "events": ("Eventi", "Elimina un evento"),
    "calendar-events": ("Eventi", "Elimina un appuntamento del calendario"),
    "members": ("Soci", "Elimina un socio dal registro"),
    "registrations": ("Soci", "Elimina un'iscrizione"),
    "reviews": ("Club del Libro", "Elimina una recensione"),
    "proposals": ("Club del Libro", "Elimina una proposta di libro"),
    "books": ("Club del Libro", "Elimina un libro"),
    "films": ("Cineforum", "Elimina un film"),
    "film-proposals": ("Cineforum", "Elimina una proposta di film"),
    "film-reviews": ("Cineforum", "Elimina una recensione di film"),
    "missions": ("Contenuti", "Elimina una missione"),
}

AREE = ["Eventi", "Prenotazioni", "Pagamenti", "Soci", "Messaggi", "Club del Libro", "Cineforum", "Giochi",
        "Contenuti", "Staff", "Privacy", "Altro"]

_VERBO = {"POST": "Aggiunge o esegue", "PUT": "Modifica", "PATCH": "Modifica", "DELETE": "Elimina"}

# ---------------------------------------------------------------- oggetti

# parametro dell'indirizzo -> (collezione, campo con cui cercarlo)
_PARAMETRI = {
    "event_id": ("events", "id"),
    "signup_id": ("event_signups", "id"),
    "donation_id": ("donations", "id"),
    "project_id": ("projects", "id"),
    "ambito_id": ("ambiti", "id"),
    "mission_id": ("missions", "id"),
    "registration_id": ("registrations", "id"),
    "member_id": ("members", "id"),
    "request_id": ("memberships", "id"),
    "idea_id": ("event_ideas", "id"),
    "book_id": ("books", "id"),
    "voce_id": ("biblioteca", "id"),
    "film_id": ("films", "id"),
    "user_id": ("users", "id"),
}
_COLLEZIONE_GENERICA = {
    "event-signups": "event_signups", "memberships": "memberships", "contacts": "contacts", "events": "events",
    "calendar-events": "events", "members": "members", "registrations": "registrations", "reviews": "reviews",
    "proposals": "proposals", "books": "books", "films": "films", "film-proposals": "film_proposals",
    "film-reviews": "film_reviews", "missions": "missions",
}


def _collezione_per(template: str, nome: str) -> Optional[tuple]:
    """Collezione e campo da cui leggere l'oggetto indicato dal parametro `nome` di questo indirizzo."""
    if nome == "proposal_id":
        return ("film_proposals" if "/film-proposals/" in template else "proposals", "id")
    if nome == "review_id":
        if "/game-reviews/" in template:
            return ("game_reviews", "id")
        return ("film_reviews" if "/film-reviews/" in template else "reviews", "id")
    if nome == "slug":
        if "/boardgames/" in template:
            return ("boardgames", "slug")
        if "/movies/" in template:
            return ("movies", "slug")
        return None
    return _PARAMETRI.get(nome)


def _nome_persona(doc: dict) -> str:
    nome = f"{doc.get('first_name') or doc.get('nome') or ''} {doc.get('last_name') or doc.get('cognome') or ''}".strip()
    return nome or (doc.get("name") or "").strip()


async def _descrivi(collezione: str, doc: dict) -> str:
    if collezione == "event_signups":
        ev = await db.events.find_one({"id": doc.get("event_id")}, {"_id": 0, "title": 1}) if doc.get("event_id") else None
        chi = _nome_persona(doc) or doc.get("email") or "prenotazione"
        return f"{chi} — {ev['title']}" if ev and ev.get("title") else chi
    if collezione == "donations":
        euro = doc.get("amount")
        importo = f" ({euro:g} €)" if isinstance(euro, (int, float)) else ""
        return f"Donazione di {_nome_persona(doc) or doc.get('email') or 'anonimo'}{importo}"
    if collezione in ("members", "registrations", "memberships", "contacts", "users"):
        return _nome_persona(doc) or doc.get("email") or ""
    if collezione in ("reviews", "film_reviews", "game_reviews"):
        autore = doc.get("author_name") or doc.get("user_name") or doc.get("name") or ""
        su = doc.get("book_title") or doc.get("film_title") or doc.get("game_name") or doc.get("game_slug") or ""
        return " — ".join(x for x in (f"recensione di {autore}" if autore else "recensione", su) if x)
    for campo in ("title", "titolo", "name", "nome"):
        if doc.get(campo):
            return str(doc[campo])
    return _nome_persona(doc)


async def descrivi_oggetto(template: str, params: dict) -> Optional[str]:
    """Nome leggibile dell'oggetto su cui si agisce (prima dell'operazione), o None."""
    try:
        if template == "/api/admin/{collection}/{doc_id}":
            coll = _COLLEZIONE_GENERICA.get(params.get("collection"))
            if not coll:
                return None
            doc = await db[coll].find_one({"id": params.get("doc_id")}, {"_id": 0})
            return (await _descrivi(coll, doc)) if doc else None
        if "month" in params and len(params) == 1:
            return f"mese {params['month']}"
        for nome, valore in params.items():
            dove = _collezione_per(template, nome)
            if not dove:
                continue
            coll, campo = dove
            doc = await db[coll].find_one({campo: valore}, {"_id": 0, "password_hash": 0, "avatar_data": 0})
            if doc:
                return await _descrivi(coll, doc)
    except Exception as e:  # il registro non deve mai bloccare
        logger.warning(f"Registro: oggetto non descritto ({template}): {e}")
    return None


def descrivi_azione(metodo: str, template: Optional[str], params: dict, percorso: str) -> tuple:
    """(area, descrizione) dell'azione."""
    if template == "/api/admin/{collection}/{doc_id}" and metodo == "DELETE":
        return _CANCELLAZIONE_GENERICA.get(params.get("collection"), ("Altro", "Elimina un elemento"))
    if template and (metodo, template) in AZIONI:
        return AZIONI[(metodo, template)]
    return ("Altro", f"{_VERBO.get(metodo, metodo)}: {percorso.replace('/api/admin/', '').replace('/api/', '')}")


# ---------------------------------------------------------------- dettagli

_SENSIBILI = ("password", "token", "secret", "email", "phone", "telefono", "cellulare", "codice_fiscale",
              "fiscal", "documento", "document", "cf", "iban", "address", "indirizzo", "nascita", "birth",
              "image", "immagine", "foto", "photo", "avatar", "file", "base64", "data_url", "pdf", "firma",
              "signature", "message", "messaggio", "body", "testo")
_MAX_CAMPI = 15


# Nomi più chiari per i campi che compaiono spesso; gli altri restano come sono.
_ETICHETTE = {
    "payment_completed": "pagato", "status": "stato", "confirmed": "confermato", "title": "titolo",
    "author": "autore", "amount": "importo", "ruoli": "ruoli", "user_ids": "Partner (n.)", "signup_ids": "prenotazioni (n.)",
    "is_collaboratore": "collaboratore", "collaboratore": "collaboratore", "tessera_number": "tessera",
    "first_name": "nome", "last_name": "cognome", "date": "data", "time": "ora", "location": "luogo",
    "max_participants": "posti", "category": "categoria", "price": "prezzo", "reading_month": "mese di lettura",
    "genre": "genere", "metodo_pagamento": "metodo di pagamento", "note": "note", "notes": "note",
}
_VALORI = {"paid": "pagata", "pending": "in attesa", "cancelled": "annullata", "completed": "completata",
           "in_lettura": "in lettura"}


def _sensibile(chiave: str) -> bool:
    k = chiave.lower()
    return k == "cf" or any(s in k for s in _SENSIBILI if s != "cf")


def _valore(v):
    if isinstance(v, bool):
        return "sì" if v else "no"
    if v is None:
        return "—"
    if isinstance(v, (int, float)):
        return v
    if isinstance(v, str):
        v = _VALORI.get(v, v)
        return v if len(v) <= 120 else v[:117] + "…"
    if isinstance(v, list):
        if len(v) <= 5 and all(isinstance(x, (str, int, float, bool)) for x in v):
            return ", ".join(str(_valore(x)) for x in v) or "(vuoto)"
        return f"{len(v)} elementi"
    if isinstance(v, dict):
        return f"{len(v)} campi"
    return str(v)[:120]


def pulisci_dettagli(corpo: bytes, tipo: str) -> Optional[dict]:
    """Dati inviati con la richiesta, ridotti all'essenziale e senza dati personali o file."""
    if not corpo or "json" not in (tipo or ""):
        return None
    try:
        dati = json.loads(corpo)
    except Exception:
        return None
    if not isinstance(dati, dict):
        return {"elementi": _valore(dati)} if isinstance(dati, list) else None
    out = {}
    for k, v in list(dati.items())[:_MAX_CAMPI]:
        if k in ("user_ids", "signup_ids") and isinstance(v, list):
            v = len(v)
        out[_ETICHETTE.get(k, k)] = "(modificato)" if _sensibile(k) else _valore(v)
    return out or None


# ---------------------------------------------------------------- middleware

class RegistroAttivita:
    """Middleware ASGI: annota nel registro le modifiche fatte dallo staff.

    Legge il corpo della richiesta (e lo ripassa intatto all'applicazione), trova la rotta e descrive
    l'oggetto PRIMA dell'operazione; DOPO, se la richiesta veniva dallo staff (auth.py mette chi è in
    request.state.attore), scrive la voce con l'esito.
    """

    def __init__(self, app, fastapi_app=None):
        self.app = app
        self.fastapi_app = fastapi_app

    def _rotta(self, scope) -> tuple:
        for route in getattr(self.fastapi_app, "routes", []):
            try:
                match, child = route.matches(scope)
            except Exception:
                continue
            if match == Match.FULL:
                return getattr(route, "path", None), child.get("path_params", {})
        return None, {}

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] in ("GET", "HEAD", "OPTIONS"):
            return await self.app(scope, receive, send)
        intestazioni = dict(scope.get("headers") or [])
        if b"authorization" not in intestazioni:  # senza accesso non può essere lo staff
            return await self.app(scope, receive, send)

        # 1) corpo della richiesta: lo leggiamo e lo ripassiamo uguale
        messaggi, corpo = [], b""
        while True:
            m = await receive()
            messaggi.append(m)
            if m["type"] == "http.request":
                if len(corpo) < 20000:
                    corpo += m.get("body", b"")
                if not m.get("more_body"):
                    break
            else:
                break
        coda = list(messaggi)

        async def ripeti():
            return coda.pop(0) if coda else await receive()

        # 2) prima dell'operazione: quale rotta e su cosa
        template, params, oggetto = None, {}, None
        try:
            template, params = self._rotta(scope)
            if template:
                oggetto = await descrivi_oggetto(template, params)
        except Exception as e:
            logger.warning(f"Registro: rotta non letta: {e}")

        esito = {"stato": 500}

        async def invia(m):
            if m["type"] == "http.response.start":
                esito["stato"] = m["status"]
            await send(m)

        scope.setdefault("state", {})
        try:
            await self.app(scope, ripeti, invia)
        finally:
            attore = (scope.get("state") or {}).get("attore")
            if attore:
                area, azione = descrivi_azione(scope["method"], template, params, scope.get("path", ""))
                tipo = (intestazioni.get(b"content-type") or b"").decode("latin-1")
                await scrivi_voce(attore, scope["method"], scope.get("path", ""), esito["stato"], area, azione,
                                  oggetto, pulisci_dettagli(corpo, tipo))


async def scrivi_voce(attore, metodo, percorso, esito, area, azione, oggetto, dettagli) -> None:
    from auth import prepara_registro  # import qui per evitare un ciclo fra moduli
    try:
        await prepara_registro()
        await db.registro_azioni.insert_one({
            "at": datetime.now(timezone.utc),
            "chi_tipo": attore.get("tipo"),
            "chi_id": attore.get("id"),
            "chi_nome": attore.get("nome"),
            "metodo": metodo,
            "percorso": percorso,
            "esito": esito,
            "area": area,
            "azione": azione,
            "oggetto": oggetto,
            "dettagli": dettagli,
        })
    except Exception as e:  # il registro non deve mai far fallire l'operazione
        logger.warning(f"Registro azioni non aggiornato: {e}")
