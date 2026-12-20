"""Configurazione e utilità condivise da tutto il backend.

Qui ci sono il database, il log, le regole su privacy e anti-bot (reCAPTCHA) e alcuni piccoli aiuti
(slug, pulizia degli indirizzi web, ricerca per titolo) usati da più aree del sito.
Questo modulo non importa niente dagli altri moduli del backend: tutti gli altri possono importarlo.
"""
import re
import os
import httpx
from fastapi import HTTPException, Request
from pydantic import BaseModel, Field
from typing import Optional
from datetime import datetime, timezone
import logging
from pathlib import Path
from dotenv import load_dotenv
from motor.motor_asyncio import AsyncIOMotorClient

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("tramaviva")

# Cloudinary — configurato tramite CLOUDINARY_URL env var
try:
    import cloudinary
    import cloudinary.uploader
    _CLOUDINARY_URL = os.environ.get("CLOUDINARY_URL", "")
    if _CLOUDINARY_URL:
        cloudinary.config(cloudinary_url=_CLOUDINARY_URL)
        _CLOUDINARY_ENABLED = True
    else:
        _CLOUDINARY_ENABLED = False
except ImportError:
    _CLOUDINARY_ENABLED = False


async def _upload_to_cloudinary(data_url: str, folder: str = "tramaviva") -> Optional[str]:
    """Carica un'immagine base64 su Cloudinary e restituisce l'URL sicuro."""
    if not _CLOUDINARY_ENABLED:
        return None
    import asyncio
    try:
        loop = asyncio.get_event_loop()
        result = await loop.run_in_executor(
            None,
            lambda: cloudinary.uploader.upload(data_url, folder=folder, resource_type="image")
        )
        return result.get("secure_url")
    except Exception as e:
        logger.warning(f"Upload Cloudinary fallito: {e}")
        return None


mongo_url = os.environ.get('MONGO_URL')
if not mongo_url:
    raise ValueError("MONGO_URL not set in environment variables")

client = AsyncIOMotorClient(mongo_url)


class _Database:
    """Il database usato da tutte le rotte.

    Tutti i moduli fanno `from core import db` e ricevono questo stesso oggetto, che passa ogni richiesta
    al database vero. Così i test possono sostituirlo con uno finto in un punto solo (vedi tests/conftest.py).
    """

    def __init__(self, target):
        self._target = target

    def __getattr__(self, name):
        return getattr(self._target, name)

    def __getitem__(self, name):
        return self._target[name]


db = _Database(client[os.environ.get('DB_NAME', 'tramaviva')])


# Versione dell'informativa privacy mostrata agli utenti (tenere allineata a frontend/src/lib/legal.js)
PRIVACY_POLICY_VERSION = "2026-11-29.5"

RECAPTCHA_MIN_SCORE = 0.5

class PrivacyFields(BaseModel):
    """Prova del consenso al trattamento dei dati, salvata insieme a ogni richiesta pubblica."""
    privacy_accepted: bool = False
    privacy_version: Optional[str] = Field(default=None, max_length=20)
    privacy_accepted_at: Optional[str] = None

def _stamp_privacy(payload) -> None:
    """Rifiuta la richiesta se manca la spunta privacy e registra versione e data del consenso."""
    if getattr(payload, "privacy_accepted", False) is not True:
        raise HTTPException(
            status_code=400,
            detail="Per procedere devi accettare l'informativa sulla privacy.",
        )
    payload.privacy_version = (payload.privacy_version or PRIVACY_POLICY_VERSION)[:20]
    payload.privacy_accepted_at = datetime.now(timezone.utc).isoformat()

def _client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else ""

def verify_recaptcha(action: str):
    """Dipendenza FastAPI: verifica il token reCAPTCHA v3 inviato nell'header X-Recaptcha-Token.

    - Se RECAPTCHA_SECRET_KEY non è configurata il controllo è disattivato (sito funzionante anche prima della configurazione).
    - Se Google non è raggiungibile non blocchiamo gli utenti: lo segnaliamo solo nei log.
    """
    async def _dependency(request: Request):
        secret = os.environ.get("RECAPTCHA_SECRET_KEY")
        if not secret:
            return
        token = request.headers.get("x-recaptcha-token", "")
        if not token:
            raise HTTPException(
                status_code=400,
                detail="Verifica anti-spam mancante. Ricarica la pagina e riprova.",
            )
        try:
            async with httpx.AsyncClient(timeout=5.0) as http:
                resp = await http.post(
                    "https://www.google.com/recaptcha/api/siteverify",
                    data={"secret": secret, "response": token, "remoteip": _client_ip(request)},
                )
            result = resp.json()
        except Exception as exc:
            logger.warning(f"reCAPTCHA non verificabile ({action}): {exc}")
            return
        if (
            not result.get("success")
            or result.get("action") != action
            or float(result.get("score", 0)) < RECAPTCHA_MIN_SCORE
        ):
            logger.info(f"reCAPTCHA rifiutato ({action}): {result.get('error-codes')} score={result.get('score')}")
            raise HTTPException(
                status_code=400,
                detail="Verifica anti-spam non superata. Riprova tra qualche istante.",
            )
    return _dependency

def make_slug(title: str) -> str:
    import re, unicodedata
    s = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode()
    s = re.sub(r"[^a-zA-Z0-9\s-]", "", s).strip().lower()
    s = re.sub(r"\s+", "-", s)
    return s[:80] or "evento"

FRONTEND_URL = os.environ.get("FRONTEND_URL", "https://www.tramavivaaps.com")

def _clean_http_url(v: Optional[str]) -> Optional[str]:
    """Accetta solo indirizzi http(s): niente javascript: o data: nei link e nelle foto."""
    v = (v or "").strip()
    if not v:
        return None
    if not re.match(r"^https?://", v, flags=re.I):
        raise ValueError("L'indirizzo deve iniziare con https://")
    return v

# Il catalogo è una copia di quello di TramaRoll (script `catalog:export-boardgames` di TramaRoll, file caricato
# dall'admin). Le copertine si ricopiano su Cloudinary a gruppi, così il sito non dipende da TramaRoll.
# Nelle serate del club «La Trama è Tratta» i soci dicono quali giochi portano.
# La categoria di un evento è il nome del progetto o del club a cui appartiene (vedi routes/progetti.py).
GAMES_CATEGORY = "La Trama è Tratta"

def _search_text(*parts) -> str:
    import unicodedata
    text = " ".join(str(p) for p in parts if p)
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9]+", " ", text)).strip()

_COMMON_WORDS = {"il", "lo", "la", "i", "gli", "le", "di", "del", "della", "dei", "da", "in", "e", "un", "una", "the", "of",
                 "and", "a", "gioco", "giochi", "game", "games", "tavolo", "carte", "edizione", "edition"}

def _similar_titles(needle: str, docs: list, n: int = 5, cutoff: float = 0.72) -> list:
    """Giochi con un titolo simile (errori di battitura): confronta l'intero titolo e le parole significative."""
    import difflib
    scored = []
    needle_words = [w for w in needle.split() if w not in _COMMON_WORDS]
    for d in docs:
        text = d.get("search_text") or ""
        best = difflib.SequenceMatcher(None, needle, text).ratio()
        words = [x for x in text.split() if x not in _COMMON_WORDS]
        for w in needle_words:
            if len(w) >= 3 and words:
                best = max(best, max(difflib.SequenceMatcher(None, w, x).ratio() for x in words) * (0.95 if len(needle.split()) > 1 else 1))
        if best >= cutoff:
            scored.append((best, d))
    scored.sort(key=lambda t: (-t[0], -(t[1].get("popularity") or 0)))
    return [d for _, d in scored[:n]]

# Come le serate giochi: si fissa la serata (categoria "Cineforum"), chi è prenotato propone un film (uno a testa)
# e mette like a quelli degli altri. Il voto si chiude 2 giorni prima: vince il film con più like (in caso di
# parità sceglie l'admin) e diventa il film "in visione" del Cineforum, collegato alla serata.
# La cineteca riunisce i film già visti, quelli proposti nei voti mensili e quelli aggiunti dai soci.
CINE_CATEGORY = "Cineforum"

# Il voto per serata parte da gennaio 2027: le serate prima di questa data usano ancora il voto mensile, così per lo
# stesso film non ci sono mai due votazioni aperte (tenere allineato a frontend/src/lib/films.js).
CINE_EVENING_VOTE_FROM = "2027-01-01"

def _uses_monthly_vote(ev: dict) -> bool:
    return str(ev.get("date", ""))[:10] < CINE_EVENING_VOTE_FROM

def _as_utc(value) -> Optional[datetime]:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, str):
        try:
            dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except ValueError:
            return None
    return None
