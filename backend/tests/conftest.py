"""Impianto comune dei test del backend.

I test girano tutti in locale, senza internet e senza toccare il sito vero:
- al posto di MongoDB c'è un database finto in memoria (mongomock-motor), nuovo e vuoto per ogni test;
- SumUp, le email e reCAPTCHA sono sostituiti da finti che registrano cosa sarebbe successo.
"""
import os
import sys
from pathlib import Path

# --- Configurazione PRIMA di importare server.py ---------------------------------------------
# server.py legge le variabili d'ambiente quando viene importato. load_dotenv() non sovrascrive
# quelle già impostate, quindi un eventuale backend/.env con le chiavi vere viene ignorato.
_TEST_ENV = {
    "MONGO_URL": "mongodb://127.0.0.1:1/never-used",  # mai usato: il db viene sostituito sotto
    "DB_NAME": "tramaviva_test",
    "ADMIN_TOKEN": "test-admin-token",
    "JWT_SECRET": "test-jwt-secret",
    "FRONTEND_URL": "https://test.invalid",
    "PUBLIC_API_URL": "",
    "SUMUP_API_KEY": "",
    "SUMUP_MERCHANT_CODE": "",
    "RECAPTCHA_SECRET_KEY": "",
    "SMTP_USER": "",
    "SMTP_PASSWORD": "",
    "ADMIN_EMAIL": "",
    "CLOUDINARY_URL": "",
    "TMDB_READ_TOKEN": "",
    "GOOGLE_BOOKS_API_KEY": "",
    "CRON_SECRET": "",
}
os.environ.update(_TEST_ENV)

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from mongomock_motor import AsyncMongoMockClient  # noqa: E402

import server  # noqa: E402
import core  # noqa: E402
import auth  # noqa: E402
from routes import pagamenti  # noqa: E402
import email_service  # noqa: E402
from helpers import run  # noqa: E402

ADMIN_TOKEN = _TEST_ENV["ADMIN_TOKEN"]


@pytest.fixture
def db(monkeypatch):
    """Database finto e vuoto, al posto di quello vero, per un singolo test."""
    fake = AsyncMongoMockClient()["tramaviva_test"]
    monkeypatch.setattr(core.db, "_target", fake)
    return fake


@pytest.fixture
def emails(monkeypatch):
    """Sostituisce l'invio delle email: ogni email 'inviata' finisce in questa lista."""
    sent = []

    def _recorder(name):
        async def _fake(self, *args, **kwargs):
            sent.append({"type": name, "args": args, "kwargs": kwargs})
            return True
        return _fake

    for name in dir(email_service.EmailService):
        if name.startswith("send_") or name == "_send_smtp":
            monkeypatch.setattr(email_service.EmailService, name, _recorder(name))
    return sent


class FakeSumUp:
    """SumUp finto: crea checkout senza rete e risponde con lo stato che decide il test."""

    def __init__(self):
        self.created = []          # checkout creati (importo, riferimento, ...)
        self.status = {}           # checkout_id -> stato ("PAID", "PENDING", ...)
        self.fail_next = False     # True: la prossima creazione fallisce come se SumUp fosse giù

    async def create(self, amount, reference, description, redirect_url, request=None):
        if self.fail_next:
            self.fail_next = False
            raise pagamenti.SumUpError("Pagamento con carta non disponibile in questo momento.")
        checkout_id = f"chk-{len(self.created) + 1}"
        self.created.append({
            "id": checkout_id, "amount": amount, "reference": reference,
            "description": description, "redirect_url": redirect_url,
        })
        self.status[checkout_id] = "PENDING"
        return {"id": checkout_id, "amount": amount, "checkout_url": f"https://pay.test/{checkout_id}"}

    async def checkout_status(self, checkout_id):
        return self.status.get(checkout_id)


@pytest.fixture
def sumup(monkeypatch):
    fake = FakeSumUp()
    monkeypatch.setattr(pagamenti, "_sumup_create_checkout", fake.create)
    monkeypatch.setattr(pagamenti, "_sumup_checkout_status", fake.checkout_status)
    return fake


@pytest.fixture
def client(db, emails, sumup):
    """Client HTTP verso l'app, già collegato al database finto e ai servizi finti.

    Non si usa `with TestClient(...)`: così non parte l'evento di avvio che crea gli eventi d'esempio.
    """
    return TestClient(server.app)


@pytest.fixture
def admin_headers():
    return {"Authorization": f"Bearer {ADMIN_TOKEN}"}


# --- Dati di prova -----------------------------------------------------------------------------

@pytest.fixture
def make_event(db):
    """Crea un evento nel database finto e lo restituisce."""
    counter = {"n": 0}

    def _make(**overrides):
        counter["n"] += 1
        doc = {
            "id": f"evt-test-{counter['n']}",
            "slug": f"evento-di-prova-{counter['n']}",
            "title": "Evento di prova",
            "category": "Aperitivi Sociali",
            "date": "2099-06-13",
            "time": "19:00",
            "location": "Sede Trama Viva",
            "description": "Descrizione di prova",
            "emoji": "🍹",
            "spots": 10,
            "max_participants": 10,
            "contributo": 0.0,
        }
        doc.update(overrides)
        run(db.events.insert_one(dict(doc)))
        return doc
    return _make


@pytest.fixture
def make_member(db):
    """Iscrive una persona nel registro soci (members)."""
    def _make(email, **overrides):
        doc = {"id": f"mem-{email}", "email": email, "first_name": "Socio", "last_name": "Prova",
               "tessera_number": "001"}
        doc.update(overrides)
        run(db.members.insert_one(dict(doc)))
        return doc
    return _make
