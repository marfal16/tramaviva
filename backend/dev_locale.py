"""Avvia il backend SUL COMPUTER con un database finto in memoria, per provare il sito senza toccare i dati veri.

    .venv\\Scripts\\python.exe dev_locale.py          (dalla cartella backend)

- Il database è in memoria (mongomock-motor): parte con alcuni dati di esempio e si azzera a ogni riavvio.
- Nessuna email parte davvero: ogni email viene salvata come file .html nella cartella backend/posta_locale/
  (così si possono leggere, per esempio, i link di recupero password).
- SumUp, reCAPTCHA, Cloudinary, TMDB e Google Books sono spenti.
- Il frontend locale va avviato con REACT_APP_BACKEND_URL=http://localhost:8001 (vedi .claude/launch.json, "sito-locale").

Accessi di prova (validi solo qui):
- admin:  password  admin-locale-prova
- socia:  socia@example.com  /  prova1234   (nessun ruolo, Partner dell'"Aperitivo di benvenuto")
- account con un ruolo, tutti con password prova1234:
    amministratore@example.com (Amministratore), giochi@example.com (Referente La Trama è Tratta),
    accoglienza@example.com (Accoglienza), tesoreria@example.com (Tesoreria)
"""
import asyncio
import os
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

PORTA = int(os.environ.get("PORTA_BACKEND", "8001"))
FRONTEND_LOCALE = os.environ.get("FRONTEND_LOCALE", "http://localhost:3001")
ADMIN_LOCALE = "admin-locale-prova"
SOCIA_EMAIL, SOCIA_PASSWORD = "socia@example.com", "prova1234"

# Le variabili vanno impostate PRIMA di importare il server, che le legge all'avvio.
# Impostandole qui un eventuale backend/.env con le chiavi vere viene ignorato (load_dotenv non le sovrascrive).
os.environ.update({
    "MONGO_URL": "mongodb://127.0.0.1:1/mai-usato",  # mai usato: il database viene sostituito sotto
    "DB_NAME": "tramaviva_locale",
    "ADMIN_TOKEN": ADMIN_LOCALE,
    "JWT_SECRET": "chiave-solo-locale",
    "FRONTEND_URL": FRONTEND_LOCALE,
    "PUBLIC_API_URL": "",
    "SUMUP_API_KEY": "", "SUMUP_MERCHANT_CODE": "",
    "RECAPTCHA_SECRET_KEY": "",
    "SMTP_USER": "posta-locale", "SMTP_PASSWORD": "", "ADMIN_EMAIL": "admin@example.com",
    "CLOUDINARY_URL": "", "TMDB_READ_TOKEN": "", "GOOGLE_BOOKS_API_KEY": "", "CRON_SECRET": "",
})

BACKEND_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(BACKEND_DIR))

import uvicorn  # noqa: E402
from mongomock_motor import AsyncMongoMockClient  # noqa: E402
from starlette.middleware.cors import CORSMiddleware  # noqa: E402

import core  # noqa: E402
import email_service  # noqa: E402
import server  # noqa: E402
from auth import _hash_password  # noqa: E402
from schemas import Book, Event  # noqa: E402

core.db._target = AsyncMongoMockClient()["tramaviva_locale"]
db = core.db

# ---- Email: salvate in posta_locale/ invece di essere spedite ----
POSTA = BACKEND_DIR / "posta_locale"
POSTA.mkdir(exist_ok=True)


async def _salva_email(self, to_email, subject, html_body, ics_content=None):
    stamp = datetime.now().strftime("%H%M%S")
    nome = re.sub(r"[^a-zA-Z0-9]+", "-", f"{stamp}-{to_email}-{subject}")[:120]
    (POSTA / f"{nome}.html").write_text(f"<p><b>A:</b> {to_email}<br><b>Oggetto:</b> {subject}</p>{html_body}", encoding="utf-8")
    core.logger.info(f"[posta locale] '{subject}' per {to_email} -> posta_locale/{nome}.html")

email_service.EmailService._send_smtp = _salva_email

# ---- CORS: il sito locale gira su un'altra porta ----
server.app.add_middleware(
    CORSMiddleware,
    allow_origins=[FRONTEND_LOCALE, "http://localhost:3000"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---- Dati di esempio ----
def _evento(n, **campi):
    doc = {
        "id": f"evt-locale-{n}", "slug": f"evento-locale-{n}", "title": "Evento", "category": "Incontri & Eventi",
        "date": "2027-01-16", "time": "19:00", "location": "Sede Trama Viva", "description": "Evento di prova.",
        "emoji": "🍹", "spots": 20, "max_participants": 20, "contributo": 0.0,
    }
    doc.update(campi)
    return Event(**doc).model_dump()


async def carica_dati_di_esempio():
    now = datetime.now(timezone.utc).isoformat()
    await db.events.insert_many([
        _evento(1, title="Aperitivo di benvenuto", description="Un aperitivo per conoscerci. Gratuito.", featured=True),
        _evento(2, title="Serata giochi da tavolo", category="La Trama è Tratta", emoji="🎲", date="2027-01-22", time="20:30",
                description="Porta il tuo gioco preferito!"),
        _evento(3, title="Cineforum: serata film", category="Cineforum", emoji="🎬", date="2027-01-29", time="21:00",
                description="Proponi un film e vota quello da vedere."),
        _evento(4, title="Laboratorio creativo", category="Laboratori Artistici", emoji="🎨", date="2027-02-06", time="16:00",
                contributo=10.0, spots=3, max_participants=3, description="Posti limitati, contributo 10 €."),
        _evento(5, title="Evento solo soci", emoji="🔒", date="2027-02-13", solo_soci=True,
                description="Riservato a chi è nel registro soci."),
        _evento(6, title="Festa d'autunno (passata)", emoji="🍂", date="2026-10-18",
                description="Evento già svolto, per l'archivio."),
    ])
    await db.members.insert_one({
        "id": "mem-locale-1", "first_name": "Socia", "last_name": "Di Prova", "email": SOCIA_EMAIL,
        "tessera_number": "001", "joined_at": now, "completed": True,
    })
    def _account(n, email, nome, ruoli=()):
        return {
            "id": f"user-locale-{n}", "email": email, "name": nome, "roles": list(ruoli),
            "password_hash": _hash_password(SOCIA_PASSWORD), "bio": None, "has_avatar": False,
            "created_at": now, "privacy_accepted": True, "privacy_version": core.PRIVACY_POLICY_VERSION,
            "privacy_accepted_at": now,
        }
    await db.users.insert_many([
        _account(1, SOCIA_EMAIL, "Socia Di Prova"),
        _account(2, "amministratore@example.com", "Anna Amministratrice", ["amministratore"]),
        _account(3, "giochi@example.com", "Gino Giochi", ["referente_giochi"]),
        _account(4, "accoglienza@example.com", "Alba Accoglienza", ["accoglienza"]),
        _account(5, "tesoreria@example.com", "Teo Tesoriere", ["tesoreria"]),
    ])
    # La socia è Partner dell'aperitivo: lo trova nella scheda «Gestione» della sua area soci
    await db.events.update_one({"id": "evt-locale-1"}, {"$set": {"partner": ["user-locale-1"]}})
    # Qualche prenotazione da gestire
    def _prenotazione(n, evento, nome, email, **campi):
        doc = {"id": f"pren-locale-{n}", "event_id": evento, "name": nome, "email": email, "phone": "333 000 000" + str(n),
               "num_persone": 1, "ospiti": [], "confirmed": False, "is_waitlist": False, "payment_completed": False,
               "cancel_token": f"tok-locale-{n}", "created_at": now, "privacy_accepted": True}
        doc.update(campi)
        return doc
    await db.event_signups.insert_many([
        _prenotazione(1, "evt-locale-1", "Marco Bianchi", "marco@example.com", num_persone=2,
                      ospiti=[{"nome": "Lucia", "cognome": "Bianchi"}]),
        _prenotazione(2, "evt-locale-1", "Giulia Verdi", "giulia@example.com", confirmed=True),
        _prenotazione(3, "evt-locale-2", "Paolo Neri", "paolo@example.com", message="Porto Carcassonne!"),
        _prenotazione(4, "evt-locale-4", "Elena Russo", "elena@example.com", confirmed=True, payment_completed=True,
                      metodo_pagamento="contanti"),
        _prenotazione(5, "evt-locale-4", "Luca Ferri", "luca@example.com", metodo_pagamento="bonifico"),
    ])
    await db.books.insert_many([
        Book(title="Il barone rampante", author="Italo Calvino", status="in_lettura",
             reading_month="2027-01", in_biblioteca=True).model_dump(),
        Book(title="Lessico famigliare", author="Natalia Ginzburg", status="concluso",
             reading_month="2026-12", in_biblioteca=True).model_dump(),
    ])


if __name__ == "__main__":
    asyncio.run(carica_dati_di_esempio())  # mongomock non è legato a un ciclo di eventi: i dati restano
    print(f"\n  Backend locale su http://localhost:{PORTA}  (database finto in memoria)")
    print(f"  Admin: {ADMIN_LOCALE}   Socia: {SOCIA_EMAIL} / {SOCIA_PASSWORD}")
    print(f"  Con ruolo (password {SOCIA_PASSWORD}): amministratore@, giochi@, accoglienza@, tesoreria@example.com")
    print(f"  Email salvate in {POSTA}\n")
    uvicorn.run(server.app, host="127.0.0.1", port=PORTA, log_level="info")
