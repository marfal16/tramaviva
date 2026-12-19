from fastapi import FastAPI, APIRouter, BackgroundTasks, HTTPException, Depends, Header, Response, Request
import base64
import re
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, EmailStr, ConfigDict, field_validator
from typing import Dict, List, Optional
import uuid
from datetime import datetime, timezone, timedelta
import httpx
import sys

import hashlib
import hmac
import secrets
import jwt as pyjwt

# IMPORTANTE: Importiamo il servizio PDF che hai appena configurato
from pdf_service import PDFService
from email_service import EmailService
import catalog_service

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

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
        logging.getLogger(__name__).warning(f"Upload Cloudinary fallito: {e}")
        return None

mongo_url = os.environ.get('MONGO_URL')
if not mongo_url:
    raise ValueError("MONGO_URL not set in environment variables")

client = AsyncIOMotorClient(mongo_url)
db = client[os.environ.get('DB_NAME', 'tramaviva')]

app = FastAPI(title="Trama Viva APS")
api_router = APIRouter(prefix="/api")

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

# ========== PRIVACY, CONSENSI E ANTI-BOT ==========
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


# ========== MODELS ==========
class GuestInfo(BaseModel):
    nome: str
    cognome: str
    phone: Optional[str] = None
    email: Optional[str] = None
    opzione_scelta: Optional[str] = None

class EventSignupCreate(PrivacyFields):
    event_id: str
    event_title: str
    name: str
    email: EmailStr
    phone: Optional[str] = None
    message: Optional[str] = None
    referral: Optional[str] = None
    metodo_pagamento: Optional[str] = None
    num_persone: int = 1
    ospiti: List[GuestInfo] = []
    donazione_volontaria: Optional[float] = None
    opzione_scelta: Optional[str] = None

class EventSignup(PrivacyFields):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    event_id: str
    event_title: str
    name: str
    email: str
    phone: Optional[str] = None
    message: Optional[str] = None
    referral: Optional[str] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    confirmed: bool = False
    is_waitlist: bool = False
    cancel_token: str = Field(default_factory=lambda: str(uuid.uuid4()))
    metodo_pagamento: Optional[str] = None
    payment_completed: bool = False
    num_persone: int = 1
    ospiti: List[GuestInfo] = []
    donazione_volontaria: Optional[float] = None
    opzione_scelta: Optional[str] = None
    is_collaboratore: bool = False  # lo imposta solo l'admin: persona a cui chiedere aiuto per l'evento

class MembershipCreate(BaseModel):
    first_name: str
    last_name: str
    email: EmailStr
    phone: Optional[str] = None
    city: Optional[str] = None
    birthdate: Optional[str] = None
    motivation: Optional[str] = None
    referral: Optional[str] = None

class Membership(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    first_name: str
    last_name: str
    email: str
    phone: Optional[str] = None
    city: Optional[str] = None
    birthdate: Optional[str] = None
    motivation: Optional[str] = None
    referral: Optional[str] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class ContactCreate(PrivacyFields):
    name: str
    email: EmailStr
    message: str

class Contact(PrivacyFields):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    email: str
    message: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class Event(BaseModel):
    id: str
    slug: str
    title: str
    category: str = ""
    date: str
    time: str
    location: str
    description: str
    emoji: str
    spots: int
    max_participants: Optional[int] = None
    featured: bool = False
    gold: bool = False  # cornice dorata nelle schede
    contributo: float = 0.0
    contributo_note: Optional[str] = None
    non_rimborsabile: bool = False
    solo_soci: bool = False
    has_image: bool = False
    image_url: Optional[str] = None
    image_pos_x: float = 50.0   # quale parte della locandina mostrare (0-100), 50 = centro
    image_pos_y: float = 50.0
    image_fit: str = "cover"    # "cover" riempie lo spazio (può tagliare), "contain" mostra tutta la locandina
    gallery: List[str] = []     # foto dell'evento caricate dall'admin (oltre alla locandina)
    maps_url: Optional[str] = None  # link di Google Maps del luogo
    contributo_volontario: bool = False
    consumazione_struttura: bool = False  # i partecipanti pagano una consumazione direttamente al locale
    opzioni_label: Optional[str] = None
    opzioni_custom: Optional[str] = None


def _clean_maps_url(v):
    """Link di Maps: solo http(s). None = non cambiare, stringa vuota = togli il link."""
    if v is None:
        return None
    v = v.strip()
    if not v:
        return ""
    if len(v) > 600:
        raise ValueError("Il link è troppo lungo")
    if not re.match(r"^https?://", v, flags=re.I):
        raise ValueError("Il link deve iniziare con https://")
    return v


def _clean_image_fit(v):
    return v if v in ("cover", "contain") else ("cover" if v is not None else None)


class EventCreate(BaseModel):
    title: str
    category: str
    date: str
    time: str
    location: str
    description: str
    emoji: str = "✨"
    spots: int = 20
    max_participants: Optional[int] = None
    slug: Optional[str] = None
    featured: bool = False
    gold: bool = False
    contributo: float = 0.0
    contributo_note: Optional[str] = None
    non_rimborsabile: bool = False
    solo_soci: bool = False
    contributo_volontario: bool = False
    consumazione_struttura: bool = False
    opzioni_label: Optional[str] = None
    opzioni_custom: Optional[str] = None
    maps_url: Optional[str] = None
    image_pos_x: float = Field(default=50.0, ge=0, le=100)
    image_pos_y: float = Field(default=50.0, ge=0, le=100)
    image_fit: str = "cover"

    @field_validator("maps_url")
    @classmethod
    def _check_maps(cls, v):
        return _clean_maps_url(v) or None

    @field_validator("image_fit")
    @classmethod
    def _check_fit(cls, v):
        return _clean_image_fit(v)

class EventUpdate(BaseModel):
    title: Optional[str] = None
    category: Optional[str] = None
    date: Optional[str] = None
    time: Optional[str] = None
    location: Optional[str] = None
    description: Optional[str] = None
    emoji: Optional[str] = None
    spots: Optional[int] = None
    max_participants: Optional[int] = None
    featured: Optional[bool] = None
    gold: Optional[bool] = None
    contributo: Optional[float] = None
    contributo_note: Optional[str] = None
    non_rimborsabile: Optional[bool] = None
    solo_soci: Optional[bool] = None
    contributo_volontario: Optional[bool] = None
    consumazione_struttura: Optional[bool] = None
    opzioni_label: Optional[str] = None
    opzioni_custom: Optional[str] = None
    maps_url: Optional[str] = None
    image_pos_x: Optional[float] = Field(default=None, ge=0, le=100)
    image_pos_y: Optional[float] = Field(default=None, ge=0, le=100)
    image_fit: Optional[str] = None

    @field_validator("maps_url")
    @classmethod
    def _check_maps(cls, v):
        return _clean_maps_url(v)

    @field_validator("image_fit")
    @classmethod
    def _check_fit(cls, v):
        return _clean_image_fit(v)

class ImageUpload(BaseModel):
    image_data: Optional[str] = None
    source_url: Optional[str] = None

class PaymentStatusUpdate(BaseModel):
    payment_completed: bool

class BulkConfirmPayload(BaseModel):
    signup_ids: List[str]

class Book(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    title: str
    author: str
    cover_url: Optional[str] = None
    genre: Optional[str] = None
    status: str = "in_lettura"  # "in_lettura" | "concluso" | "prossimamente"
    reading_month: Optional[str] = None  # "YYYY-MM" del mese di lettura
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    description: Optional[str] = None
    recensione: Optional[str] = None
    linked_event_ids: List[str] = Field(default_factory=list)
    pages: Optional[int] = None
    in_biblioteca: bool = False
    is_lent: bool = False
    is_to_find: bool = False
    quantity: int = Field(default=1, ge=1)
    lent_to: Optional[str] = None
    lent_date: Optional[str] = None
    is_library_book: Optional[bool] = None
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

class BookCreate(BaseModel):
    title: str
    author: str
    cover_url: Optional[str] = None
    genre: Optional[str] = None
    status: str = "in_lettura"
    reading_month: Optional[str] = None
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    description: Optional[str] = None
    recensione: Optional[str] = None
    linked_event_ids: List[str] = Field(default_factory=list)
    pages: Optional[int] = None
    in_biblioteca: bool = False
    is_lent: bool = False
    is_to_find: bool = False
    quantity: int = Field(default=1, ge=1)
    lent_to: Optional[str] = None
    lent_date: Optional[str] = None
    is_library_book: Optional[bool] = None

class BookUpdate(BaseModel):
    title: Optional[str] = None
    author: Optional[str] = None
    cover_url: Optional[str] = None
    genre: Optional[str] = None
    status: Optional[str] = None
    reading_month: Optional[str] = None
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    description: Optional[str] = None
    recensione: Optional[str] = None
    linked_event_ids: Optional[List[str]] = None
    pages: Optional[int] = None
    in_biblioteca: Optional[bool] = None
    is_lent: Optional[bool] = None
    is_to_find: Optional[bool] = None
    quantity: Optional[int] = None
    lent_to: Optional[str] = None
    lent_date: Optional[str] = None
    is_library_book: Optional[bool] = None

class BookProposal(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    title: str
    author: str
    cover_url: Optional[str] = None
    genre: Optional[str] = None
    description: Optional[str] = None
    proposed_month: str  # "YYYY-MM"
    votes: int = 0
    nome: Optional[str] = None
    cognome: Optional[str] = None
    in_community_whatsapp: Optional[bool] = None
    voters: List[dict] = Field(default_factory=list)
    rush_excluded: bool = False
    pre_rush_votes: Optional[int] = None
    pre_rush_voters: List[dict] = Field(default_factory=list)
    is_winner: bool = False
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

class BookProposalCreate(BaseModel):
    title: str
    author: str
    cover_url: Optional[str] = None
    genre: Optional[str] = None
    description: Optional[str] = None
    proposed_month: Optional[str] = None
    nome: Optional[str] = None
    cognome: Optional[str] = None
    in_community_whatsapp: Optional[bool] = None

class VoterCreate(BaseModel):
    nome: Optional[str] = None
    cognome: Optional[str] = None
    in_community_whatsapp: Optional[bool] = None

class BookClubConfigUpdate(BaseModel):
    proposals_ends_at: Optional[str] = None
    voting_ends_at: Optional[str] = None
    community_password: Optional[str] = None

class Review(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    book_id: str
    book_title: str = ""
    reviewer_name: str
    content: str
    rating: int = Field(default=5, ge=1, le=5)
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

class ReviewCreate(BaseModel):
    reviewer_name: str
    content: str
    rating: int = Field(default=5, ge=1, le=5)

# ========== FILM MODELS ==========

class Film(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    title: str
    director: str
    cover_url: Optional[str] = None
    genre: Optional[str] = None
    year: Optional[int] = None
    duration: Optional[int] = None  # minuti
    status: str = "prossimamente"  # "in_visione" | "concluso" | "prossimamente"
    screening_month: Optional[str] = None  # "YYYY-MM"
    description: Optional[str] = None
    recensione: Optional[str] = None
    trailer_url: Optional[str] = None
    discussion_topics: Optional[str] = None
    external_reviews: List[dict] = Field(default_factory=list)
    linked_event_ids: List[str] = Field(default_factory=list)
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

class FilmCreate(BaseModel):
    title: str
    director: str
    cover_url: Optional[str] = None
    genre: Optional[str] = None
    year: Optional[int] = None
    duration: Optional[int] = None
    status: str = "prossimamente"
    screening_month: Optional[str] = None
    description: Optional[str] = None
    recensione: Optional[str] = None
    trailer_url: Optional[str] = None
    discussion_topics: Optional[str] = None
    external_reviews: List[dict] = Field(default_factory=list)
    linked_event_ids: List[str] = Field(default_factory=list)

class FilmUpdate(BaseModel):
    title: Optional[str] = None
    director: Optional[str] = None
    cover_url: Optional[str] = None
    genre: Optional[str] = None
    year: Optional[int] = None
    duration: Optional[int] = None
    status: Optional[str] = None
    screening_month: Optional[str] = None
    description: Optional[str] = None
    recensione: Optional[str] = None
    trailer_url: Optional[str] = None
    discussion_topics: Optional[str] = None
    external_reviews: Optional[List[dict]] = None
    linked_event_ids: Optional[List[str]] = None

class FilmProposal(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    title: str
    director: str
    cover_url: Optional[str] = None
    genre: Optional[str] = None
    description: Optional[str] = None
    trailer_url: Optional[str] = None
    discussion_topics: Optional[str] = None
    external_reviews: List[dict] = Field(default_factory=list)
    proposed_month: str  # "YYYY-MM"
    votes: int = 0
    nome: Optional[str] = None
    cognome: Optional[str] = None
    in_community_whatsapp: Optional[bool] = None
    voters: List[dict] = Field(default_factory=list)
    rush_excluded: bool = False
    pre_rush_votes: Optional[int] = None
    pre_rush_voters: List[dict] = Field(default_factory=list)
    is_winner: bool = False
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

class FilmProposalCreate(BaseModel):
    title: str
    director: str
    cover_url: Optional[str] = None
    genre: Optional[str] = None
    description: Optional[str] = None
    trailer_url: Optional[str] = None
    discussion_topics: Optional[str] = None
    external_reviews: List[dict] = Field(default_factory=list)
    proposed_month: Optional[str] = None
    nome: Optional[str] = None
    cognome: Optional[str] = None
    in_community_whatsapp: Optional[bool] = None

class FilmReview(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    film_id: str
    film_title: str = ""
    reviewer_name: str
    content: str
    rating: int = Field(default=5, ge=1, le=5)
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())

class FilmReviewCreate(BaseModel):
    reviewer_name: str
    content: str
    rating: int = Field(default=5, ge=1, le=5)

class MemberCreate(BaseModel):
    first_name: str
    last_name: str
    email: EmailStr
    phone: Optional[str] = None
    tessera_number: Optional[str] = None
    notes: Optional[str] = None

class Member(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    first_name: str
    last_name: str
    email: str
    phone: Optional[str] = None
    tessera_number: Optional[str] = None
    notes: Optional[str] = None
    is_fondatore: bool = False
    joined_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    checklist: Dict[str, bool] = Field(default_factory=dict)
    completed: bool = False
    completed_at: Optional[str] = None

class MemberUpdate(BaseModel):
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    tessera_number: Optional[str] = None
    notes: Optional[str] = None
    is_fondatore: Optional[bool] = None

class Mission(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    title: str
    description: str
    reward: str
    required_events: int = 1
    emoji: str = "🏆"
    event_id: Optional[str] = None    # evento specifico (priorità su category)
    event_title: Optional[str] = None # denormalizzato per display
    category: Optional[str] = None    # conta eventi per categoria
    order: int = 0
    active: bool = True

class MissionUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    reward: Optional[str] = None
    required_events: Optional[int] = None
    emoji: Optional[str] = None
    event_id: Optional[str] = None
    event_title: Optional[str] = None
    category: Optional[str] = None
    order: Optional[int] = None
    active: Optional[bool] = None

class RegistrationCreate(BaseModel):
    first_name: str
    last_name: str
    email: EmailStr
    phone: str
    referral: Optional[str] = None
    luogo_nascita: Optional[str] = None
    data_nascita: str
    codice_fiscale: str
    cittadinanza: Optional[str] = None
    documento_tipo: str
    documento_numero: Optional[str] = None
    documento_rilasciato: Optional[str] = None
    documento_data: Optional[str] = None
    indirizzo: str
    comune: str
    provincia: Optional[str] = None
    cap: str
    cellulare: str
    is_minorenne: bool = False
    genitore_nome: Optional[str] = None
    genitore_cognome: Optional[str] = None
    genitore_telefono: Optional[str] = None
    genitore_documento_tipo: Optional[str] = None
    genitore_documento_numero: Optional[str] = None
    genitore_luogo_nascita: Optional[str] = None
    genitore_data_nascita: Optional[str] = None
    genitore_codice_fiscale: Optional[str] = None
    consenso_comunicazioni: bool
    consenso_pubblico: bool
    consenso_telefono: bool
    consenso_chat: bool
    consenso_privacy: bool
    consenso_dati: bool
    dichiarazione_accettata: bool
    metodo_pagamento: Optional[str] = None

class DonationCreate(PrivacyFields):
    model_config = ConfigDict(extra="ignore")
    first_name: str
    last_name: str
    email: str
    phone: Optional[str] = None
    amount: Optional[float] = None
    message: Optional[str] = None
    metodo_pagamento: str = "bonifico"

class Donation(PrivacyFields):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    first_name: str
    last_name: str
    email: str
    phone: Optional[str] = None
    amount: Optional[float] = None
    message: Optional[str] = None
    metodo_pagamento: str = "bonifico"
    status: str = "pending"
    note: Optional[str] = None
    sumup_checkout_id: Optional[str] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class Registration(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    first_name: str
    last_name: str
    email: str
    phone: str
    referral: Optional[str] = None
    data_nascita: str
    codice_fiscale: str
    luogo_nascita: Optional[str] = None
    cittadinanza: Optional[str] = None
    documento_tipo: str
    documento_numero: Optional[str] = None
    documento_rilasciato: Optional[str] = None
    documento_data: Optional[str] = None
    indirizzo: str
    comune: str
    provincia: Optional[str] = None
    cap: str
    cellulare: str
    is_minorenne: bool = False
    genitore_nome: Optional[str] = None
    genitore_cognome: Optional[str] = None
    genitore_telefono: Optional[str] = None
    genitore_documento_tipo: Optional[str] = None
    genitore_documento_numero: Optional[str] = None
    genitore_luogo_nascita: Optional[str] = None
    genitore_data_nascita: Optional[str] = None
    genitore_codice_fiscale: Optional[str] = None
    consenso_comunicazioni: bool
    consenso_pubblico: bool
    consenso_telefono: Optional[bool] = None
    consenso_chat: Optional[bool] = None
    consenso_privacy: bool
    consenso_dati: bool
    pdf_base64: Optional[str] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    status: str = "pending"
    metodo_pagamento: Optional[str] = None
    payment_completed: bool = False
    document_downloaded: bool = False
    tessera_number: Optional[str] = None

def make_slug(title: str) -> str:
    import re, unicodedata
    s = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode()
    s = re.sub(r"[^a-zA-Z0-9\s-]", "", s).strip().lower()
    s = re.sub(r"\s+", "-", s)
    return s[:80] or "evento"

# ========== SEEDED EVENTS ==========
EVENTS: List[dict] = [
    {
        "id": "evt-aperi-01",
        "title": "Aperitivo di Benvenuto",
        "category": "Aperitivi Sociali",
        "date": "2026-06-13",
        "time": "19:00",
        "location": "Piazza Centrale, Milano",
        "description": "Un calice in mano e tante chiacchiere nuove. Vieni a conoscere la trama che stiamo tessendo insieme.",
        "emoji": "🍹",
        "spots": 30,
    },
    {
        "id": "evt-walk-01",
        "title": "Passeggiata al Parco Nord",
        "category": "Passeggiate",
        "date": "2026-06-21",
        "time": "10:00",
        "location": "Parco Nord, Ingresso Viale Suzzani",
        "description": "5 km di cammino lento tra alberi e storie. Porta scarpe comode e una domanda per il tuo vicino di filo.",
        "emoji": "🌿",
        "spots": 25,
    },
    {
        "id": "evt-screen-01",
        "title": "Giornata Screening Salute",
        "category": "Screening Salute",
        "date": "2026-07-05",
        "time": "09:30",
        "location": "Centro Civico Zona 9",
        "description": "Controlli gratuiti su pressione, glicemia e benessere generale. Perché prendersi cura di sé è un atto politico.",
        "emoji": "💚",
        "spots": 40,
    },
    {
        "id": "evt-it-01",
        "title": "Corso IT Base — Lezione 1",
        "category": "Corsi IT",
        "date": "2026-07-12",
        "time": "18:00",
        "location": "Sala Studio Trama Viva",
        "description": "Il computer non morde. Iniziamo dal basso: email, documenti, e sopravvivere allo SPID senza piangere.",
        "emoji": "💻",
        "spots": 15,
    },
    {
        "id": "evt-aperi-02",
        "title": "Aperitivo Tematico — Film cult italiani",
        "category": "Aperitivi Sociali",
        "date": "2026-07-25",
        "time": "20:00",
        "location": "Bar Sociale, Via Padova",
        "description": "Spritz e citazioni a ripetizione. Chi dice 'Amici miei' offre il secondo giro.",
        "emoji": "🎬",
        "spots": 35,
    },
    {
        "id": "evt-walk-02",
        "title": "Trekking Urbano — Street Art Edition",
        "category": "Passeggiate",
        "date": "2026-09-19",
        "time": "15:00",
        "location": "Quartiere Isola",
        "description": "Muri che parlano, persone che ascoltano. 3 ore di murales e meraviglia.",
        "emoji": "🎨",
        "spots": 20,
    },
]

# ========== ROUTES: ROOT ==========
@api_router.get("/")
async def root():
    return {"message": "Trama Viva APS API", "tagline": "Ogni filo conta"}

# ========== ROUTES: EVENTS ==========
@api_router.get("/events", response_model=List[Event])
async def get_events():
    try:
        docs = await db.events.find({"is_draft": {"$ne": True}}, {"_id": 0, "image_data": 0}).sort("date", 1).to_list(1000)
        return docs or []
    except Exception as e:
        logger.error(f"Errore nel caricamento eventi: {e}")
        return []

@api_router.get("/events/{event_id}/image")
async def get_event_image(event_id: str):
    from fastapi.responses import RedirectResponse
    doc = await db.events.find_one({"$or": [{"id": event_id}, {"slug": event_id}]}, {"image_data": 1, "image_url": 1, "_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Immagine non trovata")
    if doc.get("image_url"):
        return RedirectResponse(url=doc["image_url"], status_code=302)
    if not doc.get("image_data"):
        raise HTTPException(status_code=404, detail="Immagine non trovata")
    data_url = doc["image_data"]
    if "," in data_url:
        header, b64 = data_url.split(",", 1)
        content_type = header.split(":")[1].split(";")[0] if ":" in header else "image/jpeg"
    else:
        b64, content_type = data_url, "image/jpeg"
    return Response(content=base64.b64decode(b64), media_type=content_type)

@api_router.get("/events/{event_id}", response_model=Event)
async def get_event(event_id: str):
    doc = await db.events.find_one({"$or": [{"id": event_id}, {"slug": event_id}]}, {"_id": 0, "image_data": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    return doc

@api_router.get("/events/{event_id}/signups-count")
async def get_event_signups_count(event_id: str):
    doc = await db.events.find_one({"$or": [{"id": event_id}, {"slug": event_id}]}, {"id": 1})
    if not doc:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    pipeline = [
        {"$match": {"event_id": doc["id"]}},
        {"$group": {"_id": None, "total": {"$sum": {"$ifNull": ["$num_persone", 1]}}}}
    ]
    result = await db.event_signups.aggregate(pipeline).to_list(1)
    count = result[0]["total"] if result else 0
    return {"count": count}

@api_router.get("/events/{event_id}/check-signup")
async def check_event_signup(event_id: str, emails: str = ""):
    """Controlla se una o più email (separate da virgola) sono già iscritte all'evento."""
    doc = await db.events.find_one({"$or": [{"id": event_id}, {"slug": event_id}]}, {"id": 1})
    if not doc:
        return {"duplicates": []}
    real_id = doc["id"]
    email_list = [e.strip().lower() for e in emails.split(",") if e.strip()]
    if not email_list:
        return {"duplicates": []}
    duplicates = []
    for email in email_list:
        pattern = re.compile(f"^{re.escape(email)}$", re.IGNORECASE)
        existing = await db.event_signups.find_one({
            "event_id": real_id,
            "$or": [
                {"email": pattern},
                {"ospiti": {"$elemMatch": {"email": pattern}}}
            ]
        })
        if existing:
            duplicates.append(email)
    return {"duplicates": duplicates}

@api_router.get("/events/{event_id}/calendar.ics")
async def get_event_ics(event_id: str):
    from fastapi.responses import Response
    from datetime import datetime, timedelta
    import unicodedata, re
    doc = await db.events.find_one({"$or": [{"id": event_id}, {"slug": event_id}]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    try:
        y, m, d = [int(x) for x in doc.get("date", "").split('-')]
        h, mi = [int(x) for x in (doc.get("time") or "19:00").split(':')]
        start = datetime(y, m, d, h, mi, 0)
        end = start + timedelta(hours=2)
        fmt = lambda dt: dt.strftime('%Y%m%dT%H%M%S')
        def esc(s):
            return (s or '').replace('\\', '\\\\').replace(',', '\\,').replace(';', '\\;').replace('\n', '\\n')
        lines = [
            'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Trama Viva APS//IT',
            'METHOD:PUBLISH',
            # VTIMEZONE required by RFC 5545 when TZID is used — without it Apple Calendar and Outlook reject the file
            'BEGIN:VTIMEZONE',
            'TZID:Europe/Rome',
            'BEGIN:STANDARD',
            'DTSTART:19701025T030000',
            'RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=10',
            'TZNAME:CET',
            'TZOFFSETFROM:+0200',
            'TZOFFSETTO:+0100',
            'END:STANDARD',
            'BEGIN:DAYLIGHT',
            'DTSTART:19700329T020000',
            'RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=3',
            'TZNAME:CEST',
            'TZOFFSETFROM:+0100',
            'TZOFFSETTO:+0200',
            'END:DAYLIGHT',
            'END:VTIMEZONE',
            'BEGIN:VEVENT',
            f'DTSTART;TZID=Europe/Rome:{fmt(start)}', f'DTEND;TZID=Europe/Rome:{fmt(end)}',
            f'SUMMARY:{esc(doc.get("title",""))}',
            f'LOCATION:{esc(doc.get("location",""))}',
            f'DESCRIPTION:{esc(doc.get("description",""))}',
            f'UID:{doc.get("id", event_id)}-tramaviva@tramavivaaps.com',
            'END:VEVENT', 'END:VCALENDAR',
        ]
        content = '\r\n'.join(lines)
        raw_name = doc.get("title") or "evento"
        ascii_name = unicodedata.normalize('NFKD', raw_name).encode('ascii', 'ignore').decode('ascii')
        filename = re.sub(r'[^\w\-]', '_', ascii_name).strip('_') or "evento"
        return Response(
            content=content.encode("utf-8"),
            media_type="text/calendar; charset=utf-8",
            headers={"Content-Disposition": f"attachment; filename=\"{filename}.ics\""},
        )
    except Exception:
        raise HTTPException(status_code=500, detail="Errore generazione ICS")

# ========== ROUTES: EVENT SIGNUPS & MEMBERSHIPS ==========
async def _is_member_or_pending(email: str) -> bool:
    """Socio, oppure con una richiesta di iscrizione in corso."""
    if not email:
        return False
    rx = re.compile(f"^{re.escape(email)}$", re.IGNORECASE)
    return bool(await db.members.find_one({"email": rx}) or await db.registrations.find_one({"email": rx}))

async def _enforce_solo_soci(payload: EventSignupCreate):
    """Eventi riservati ai soci: devono esserlo la persona principale e ogni accompagnatore (con la propria email)."""
    main_email = (payload.email or "").lower().strip()
    if not await _is_member_or_pending(main_email):
        raise HTTPException(
            status_code=403,
            detail="Questo evento è riservato ai soci Trama Viva. Per partecipare devi essere socio o avere una richiesta di iscrizione in corso."
        )
    guests = payload.ospiti or []
    if (payload.num_persone or 1) > len(guests) + 1:
        raise HTTPException(
            status_code=400,
            detail="Inserisci i dati di tutti gli accompagnatori: per gli eventi riservati ai soci servono nome, cognome ed email di ciascuno."
        )
    seen = {main_email}
    non_soci = []
    for idx, guest in enumerate(guests, start=2):
        label = f"{guest.nome} {guest.cognome}".strip() or f"Persona {idx}"
        guest_email = (guest.email or "").lower().strip()
        if not guest_email:
            raise HTTPException(
                status_code=400,
                detail=f"Inserisci l'email di {label}: per gli eventi riservati ai soci è obbligatoria."
            )
        if guest_email in seen:
            raise HTTPException(
                status_code=400,
                detail=f"L'email di {label} deve essere diversa da quella della persona principale e degli altri accompagnatori."
            )
        seen.add(guest_email)
        if not await _is_member_or_pending(guest_email):
            non_soci.append(label)
    if non_soci:
        names = non_soci[0] if len(non_soci) == 1 else ", ".join(non_soci[:-1]) + " e " + non_soci[-1]
        message = (
            f"{names} non è socio e deve procedere all'iscrizione."
            if len(non_soci) == 1
            else f"{names} non sono soci e devono procedere all'iscrizione."
        )
        raise HTTPException(status_code=403, detail={"message": message, "guests_not_members": True})

@api_router.post("/event-signup", dependencies=[Depends(verify_recaptcha("event_signup"))])
async def create_event_signup(payload: EventSignupCreate):
    _stamp_privacy(payload)
    # Controllo accesso: eventi solo soci
    event_doc = await db.events.find_one({"id": payload.event_id})
    if event_doc and event_doc.get("solo_soci"):
        await _enforce_solo_soci(payload)

    num_persone_req = payload.num_persone or 1
    available_spots = event_doc.get("spots", num_persone_req) if event_doc else num_persone_req

    def _insert_doc(signup_obj):
        d = signup_obj.model_dump()
        d["created_at"] = d["created_at"].isoformat()
        return d

    def _ospiti_str(signup_obj):
        return "; ".join(
            f"{g.nome} {g.cognome}" + (f" ({g.email})" if g.email else "")
            for g in (signup_obj.ospiti or [])
        ) or None

    event_date_str = ""
    if event_doc and event_doc.get("date"):
        try:
            from datetime import datetime as _dt
            event_date_str = _dt.strptime(event_doc["date"], "%Y-%m-%d").strftime("%-d %B %Y")
        except Exception:
            event_date_str = event_doc.get("date", "")

    email_svc = EmailService()

    # Caso split parziale: alcuni posti disponibili ma non abbastanza per il gruppo
    if 0 < available_spots < num_persone_req:
        confirmed_num = available_spots
        waitlist_num = num_persone_req - available_spots
        ospiti_list = [o.model_dump() if hasattr(o, "model_dump") else o for o in (payload.ospiti or [])]
        confirmed_ospiti = ospiti_list[:confirmed_num - 1]
        waitlist_ospiti = ospiti_list[confirmed_num - 1:]

        conf_data = payload.model_dump()
        conf_data["num_persone"] = confirmed_num
        conf_data["ospiti"] = confirmed_ospiti
        conf_obj = EventSignup(**conf_data, is_waitlist=False)
        await db.event_signups.insert_one(_insert_doc(conf_obj))

        wait_data = payload.model_dump()
        wait_data["num_persone"] = waitlist_num
        wait_data["ospiti"] = waitlist_ospiti
        # La donazione volontaria resta solo sulla parte confermata, altrimenti comparirebbe due volte
        wait_data["donazione_volontaria"] = None
        wait_obj = EventSignup(**wait_data, is_waitlist=True)
        await db.event_signups.insert_one(_insert_doc(wait_obj))

        try:
            admin_info = {
                "Evento": conf_obj.event_title,
                "Data": event_date_str or "—",
                "Nome": conf_obj.name,
                "Email": conf_obj.email,
                "Telefono": conf_obj.phone or "—",
                "Stato": f"⚡ Split — {confirmed_num} in attesa di conferma + {waitlist_num} in lista d'attesa",
            }
            ostr = _ospiti_str(conf_obj)
            if ostr:
                admin_info["Accompagnatori (confermati)"] = ostr
            await email_svc.send_admin_notification(subject="Prenotazione parziale evento", info=admin_info)
        except Exception as e:
            logger.warning(f"Notifica admin evento non inviata: {e}")

        result = conf_obj.model_dump(mode="json")
        result["split"] = {"confirmed_num": confirmed_num, "waitlist_num": waitlist_num}
        return result

    # Caso normale: tutti confermati o tutti in lista d'attesa
    is_waitlist = available_spots <= 0
    obj = EventSignup(**payload.model_dump(), is_waitlist=is_waitlist)
    await db.event_signups.insert_one(_insert_doc(obj))
    try:
        admin_subject = "Lista di attesa evento" if is_waitlist else "Nuova richiesta evento"
        admin_info = {
            "Evento": obj.event_title,
            "Data": event_date_str or "—",
            "Nome": obj.name,
            "Email": obj.email,
            "Telefono": obj.phone or "—",
        }
        if is_waitlist:
            admin_info["Stato"] = "⏳ Lista di attesa"
        ostr = _ospiti_str(obj)
        if ostr:
            admin_info["Accompagnatori"] = ostr
        await email_svc.send_admin_notification(subject=admin_subject, info=admin_info)
    except Exception as e:
        logger.warning(f"Notifica admin evento non inviata: {e}")
    result = obj.model_dump(mode="json")
    result["split"] = None
    return result

@api_router.get("/cancel-signup/{token}")
async def get_cancel_signup_info(token: str):
    signup = await db.event_signups.find_one({"cancel_token": token}, {"_id": 0, "id": 1, "name": 1, "email": 1, "event_title": 1, "event_id": 1, "confirmed": 1, "is_waitlist": 1})
    if not signup:
        raise HTTPException(status_code=404, detail="Prenotazione non trovata o link non valido")
    event_doc = await db.events.find_one({"id": signup["event_id"]}, {"_id": 0, "date": 1, "time": 1, "location": 1})
    return {
        "name": signup.get("name", ""),
        "event_title": signup.get("event_title", ""),
        "event_date": event_doc.get("date", "") if event_doc else "",
        "event_time": event_doc.get("time", "") if event_doc else "",
        "event_location": event_doc.get("location", "") if event_doc else "",
        "confirmed": signup.get("confirmed", False),
        "is_waitlist": signup.get("is_waitlist", False),
    }

@api_router.post("/cancel-signup/{token}")
async def perform_cancel_signup(token: str):
    signup = await db.event_signups.find_one({"cancel_token": token}, {"_id": 0})
    if not signup:
        raise HTTPException(status_code=404, detail="Prenotazione non trovata o link non valido")
    # Se era confermata, rimette i posti
    if signup.get("confirmed"):
        num_persone = signup.get("num_persone", 1)
        await db.events.update_one({"id": signup["event_id"]}, {"$inc": {"spots": num_persone}})
    await db.event_signups.delete_one({"cancel_token": token})
    # Conta quanti in lista di attesa per notifica admin
    waitlist_count = await db.event_signups.count_documents({"event_id": signup["event_id"], "is_waitlist": True})
    try:
        admin_info = {
            "Evento": signup.get("event_title", ""),
            "Nome": signup.get("name", ""),
            "Email": signup.get("email", ""),
        }
        if waitlist_count > 0:
            admin_info["Lista di attesa"] = f"{waitlist_count} person{'a' if waitlist_count == 1 else 'e'}"
        await EmailService().send_admin_notification(subject="Cancellazione prenotazione evento", info=admin_info)
    except Exception as e:
        logger.warning(f"Notifica admin cancellazione non inviata: {e}")
    return {"ok": True}

# Il vecchio modulo breve di adesione (POST /membership) è stato rimosso: il sito usa solo /registrations/create,
# che richiede la presa visione dell'informativa. Le richieste già salvate restano visibili in /admin/memberships
# e vengono cancellate dopo 24 mesi (vedi RETENTION_DAYS).

@api_router.post("/contact", response_model=Contact, dependencies=[Depends(verify_recaptcha("contact"))])
async def create_contact(payload: ContactCreate):
    _stamp_privacy(payload)
    obj = Contact(**payload.model_dump())
    doc = obj.model_dump()
    doc["created_at"] = doc["created_at"].isoformat()
    await db.contacts.insert_one(doc)
    try:
        email_svc = EmailService()
        await email_svc.send_admin_notification(
            subject="Nuovo messaggio contatti",
            info={"Nome": obj.name, "Email": obj.email, "Messaggio": obj.message},
        )
    except Exception as e:
        logger.warning(f"Notifica admin contatti non inviata: {e}")
    return obj

# ========== CONSENSI COOKIE ==========
# Il sito non usa più strumenti di statistica di terzi: nessuna scelta sui cookie da registrare, quindi niente POST /consents.
# Le scelte già registrate restano consultabili in GET /admin/consents e si cancellano dopo 5 anni (RETENTION_DAYS).

# ========== ROUTES: REGISTRATIONS ==========
@api_router.post("/registrations/create", dependencies=[Depends(verify_recaptcha("membership_register"))])
async def create_registration(payload: RegistrationCreate):
    if payload.consenso_privacy is not True or payload.consenso_dati is not True:
        raise HTTPException(status_code=400, detail="Per procedere devi accettare l'informativa sulla privacy e il trattamento dei dati.")
    try:
        registration_data = payload.model_dump()
        
        # FISSAATO: Ora richiamiamo correttamente il PDFService compilando il file
        pdf_base64 = PDFService.generate_pdf_from_registration(registration_data)
        
        registration = Registration(
            **registration_data,
            pdf_base64=pdf_base64,
            status="pending"
        )
        
        doc = registration.model_dump()
        doc["created_at"] = doc["created_at"].isoformat()
        result = await db.registrations.insert_one(doc)
        logger.info(f"Registrazione creata con successo con PDF: {registration.id}")

        try:
            email_svc = EmailService()
            await email_svc.send_registration_confirmation(
                email=registration.email,
                first_name=registration.first_name,
                registration_id=registration.id,
            )
        except Exception as e:
            logger.warning(f"Email conferma iscrizione non inviata: {e}")

        try:
            email_svc = EmailService()
            await email_svc.send_admin_notification(
                subject="Nuova richiesta iscrizione",
                info={
                    "Nome": f"{registration.first_name} {registration.last_name}",
                    "Email": registration.email,
                    "Telefono": registration.phone or "—",
                    "Pagamento": registration.metodo_pagamento or "—",
                },
            )
        except Exception as e:
            logger.warning(f"Notifica admin iscrizione non inviata: {e}")

        return {
            "registration_id": registration.id,
            "status": "pending",
            "message": "Iscrizione salvata. Procedi al pagamento."
        }
    except Exception as e:
        logger.error(f"Errore nella creazione della registrazione: {e}")
        raise HTTPException(status_code=400, detail=str(e))

# ========== ROUTES: PAYMENTS ==========
# Tutti i pagamenti con carta passano da SumUp. Regole:
# - l'importo lo calcola SEMPRE il server (quota, prezzo dell'evento, donazione salvata), mai il browser;
# - un pagamento si segna "pagato" solo se SumUp conferma lo stato PAID del checkout;
# - la conferma arriva sia al ritorno dell'utente sul sito (/payments/verify) sia dal webhook di SumUp
#   (/payments/sumup-webhook), così vale anche se l'utente chiude la pagina dopo aver pagato.

QUOTA_ASSOCIATIVA = 15.0
EVENTO_PAGA_IN_LOCO = "Da versare direttamente alla struttura"
SUMUP_CHECKOUTS_URL = "https://api.sumup.com/v0.1/checkouts"
# Una donazione con carta iniziata e mai pagata dopo questo tempo si considera abbandonata
SUMUP_ABBANDONO_ORE = 48

class SumUpError(Exception):
    """Errore nel creare un pagamento su SumUp: il messaggio è già adatto all'utente."""

def _sumup_configured() -> bool:
    return bool(os.environ.get("SUMUP_API_KEY") and os.environ.get("SUMUP_MERCHANT_CODE"))

def _sumup_webhook_url(request: Optional[Request]) -> Optional[str]:
    """Indirizzo pubblico a cui SumUp notifica i cambi di stato (solo https: SumUp non accetta altro)."""
    base = (os.environ.get("PUBLIC_API_URL") or (str(request.base_url) if request else "")).rstrip("/")
    if not base.startswith("https://"):
        return None
    return f"{base}/api/payments/sumup-webhook"

async def _sumup_create_checkout(
    amount: float, reference: str, description: str, redirect_url: str, request: Optional[Request] = None
) -> dict:
    """Crea un checkout SumUp e restituisce {id, checkout_url}. Solleva SumUpError se non è possibile."""
    if not _sumup_configured():
        logger.error("SumUp non configurato: mancano SUMUP_API_KEY o SUMUP_MERCHANT_CODE")
        raise SumUpError("Il pagamento con carta non è disponibile in questo momento.")
    amount = round(float(amount or 0), 2)
    if amount <= 0:
        raise SumUpError("Importo da pagare non valido.")
    checkout_data = {
        "merchant_code": os.environ["SUMUP_MERCHANT_CODE"],
        "amount": amount,
        "currency": "EUR",
        "checkout_reference": reference[:90],
        "description": description[:250],
        "redirect_url": redirect_url,
        "hosted_checkout": {"enabled": True},
    }
    webhook = _sumup_webhook_url(request)
    if webhook:
        checkout_data["return_url"] = webhook
    try:
        async with httpx.AsyncClient(timeout=15.0) as client_http:
            r = await client_http.post(
                SUMUP_CHECKOUTS_URL,
                json=checkout_data,
                headers={"Authorization": f"Bearer {os.environ['SUMUP_API_KEY']}", "Content-Type": "application/json"},
            )
    except Exception as exc:
        logger.error(f"SumUp non raggiungibile ({reference}): {exc}")
        raise SumUpError("Il servizio di pagamento non risponde. Riprova tra qualche minuto.")
    if r.status_code not in (200, 201):
        logger.error(f"SumUp ha rifiutato il checkout {reference} ({amount} €): HTTP {r.status_code} {r.text[:500]}")
        raise SumUpError("Il servizio di pagamento ha rifiutato la richiesta. Riprova o scegli il bonifico.")
    rj = r.json()
    if not rj.get("id") or not rj.get("hosted_checkout_url"):
        logger.error(f"Risposta SumUp senza link di pagamento ({reference}): {str(rj)[:500]}")
        raise SumUpError("Il servizio di pagamento non ha restituito il link. Riprova tra qualche minuto.")
    logger.info(f"Checkout SumUp creato: {reference} {amount} € -> {rj['id']}")
    return {"id": rj["id"], "checkout_url": rj["hosted_checkout_url"], "amount": amount}

async def _sumup_checkout_status(checkout_id: Optional[str]) -> Optional[str]:
    """Stato reale di un checkout SumUp (PENDING/PAID/FAILED/EXPIRED), None se non verificabile."""
    api_key = os.environ.get("SUMUP_API_KEY")
    if not api_key or not checkout_id:
        return None
    try:
        async with httpx.AsyncClient(timeout=10.0) as client_http:
            r = await client_http.get(
                f"{SUMUP_CHECKOUTS_URL}/{checkout_id}",
                headers={"Authorization": f"Bearer {api_key}"},
            )
        if r.status_code != 200:
            logger.warning(f"SumUp checkout lookup {checkout_id}: HTTP {r.status_code} {r.text[:300]}")
            return None
        return (r.json().get("status") or "").upper() or None
    except Exception as exc:
        logger.warning(f"SumUp checkout lookup error: {exc}")
        return None

def _event_payment_amount(event_doc: dict, signup: dict) -> float:
    """Quanto va pagato con carta per una prenotazione: contributo × persone confermate + donazione volontaria."""
    total = 0.0
    contributo = float(event_doc.get("contributo") or 0)
    if contributo > 0 and event_doc.get("contributo_note") != EVENTO_PAGA_IN_LOCO:
        total += contributo * (signup.get("num_persone") or 1)
    donazione = float(signup.get("donazione_volontaria") or 0)
    if donazione > 0:
        total += donazione
    return round(total, 2)

_PAYMENT_COLLECTIONS = (
    ("registration", "registrations"),
    ("event_signup", "event_signups"),
    ("donation", "donations"),
)

async def _find_payment_ref(field: str, value: str):
    """Cerca il documento che corrisponde a un pagamento (per id o per sumup_checkout_id)."""
    for kind, name in _PAYMENT_COLLECTIONS:
        coll = db[name]
        d = await coll.find_one({field: value}, {"_id": 0, "pdf_base64": 0})
        if d:
            return kind, d, coll
    return None, None, None

async def _mark_paid(kind: str, doc: dict, coll, background_tasks: Optional[BackgroundTasks]) -> bool:
    """Segna come pagato un documento già verificato su SumUp. True se è cambiato qualcosa."""
    ref_id = doc["id"]
    now_iso = datetime.now(timezone.utc).isoformat()
    if kind == "donation":
        res = await coll.update_one(
            {"id": ref_id, "status": {"$in": ["pending", "non_pagata"]}},
            {"$set": {"status": "completed", "payment_completed_at": now_iso}},
        )
        if res.modified_count:
            args = (doc.get("email", ""), doc.get("first_name", ""), doc.get("amount"))
            if background_tasks is not None:
                background_tasks.add_task(EmailService().send_donation_thank_you, *args)
            else:
                try:
                    await EmailService().send_donation_thank_you(*args)
                except Exception as e:
                    logger.warning(f"Email di ringraziamento non inviata ({ref_id}): {e}")
        changed = bool(res.modified_count)
    else:
        res = await coll.update_one(
            {"id": ref_id, "payment_completed": {"$ne": True}},
            {"$set": {"payment_completed": True, "payment_completed_at": now_iso}},
        )
        if kind == "registration":
            await coll.update_one({"id": ref_id, "status": "pending"}, {"$set": {"status": "completed"}})
        changed = bool(res.modified_count)
    if changed:
        logger.info(f"Pagamento confermato da SumUp: {kind} {ref_id}")
    return changed

async def _check_and_mark(kind: str, doc: dict, coll, background_tasks: Optional[BackgroundTasks]) -> Optional[str]:
    """Chiede a SumUp lo stato del checkout del documento e, se PAID, lo segna pagato. Restituisce lo stato."""
    status = await _sumup_checkout_status(doc.get("sumup_checkout_id"))
    if status == "PAID":
        await _mark_paid(kind, doc, coll, background_tasks)
    return status

class PaymentVerifyRequest(BaseModel):
    ref_id: str

@api_router.post("/payments/verify")
async def verify_payment(payload: PaymentVerifyRequest, background_tasks: BackgroundTasks):
    """Al ritorno da SumUp: segna come pagato SOLO se SumUp conferma lo stato PAID del checkout."""
    kind, doc, coll = await _find_payment_ref("id", payload.ref_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Riferimento pagamento non trovato")
    already = doc.get("status") == "completed" if kind == "donation" else bool(doc.get("payment_completed"))
    if already and doc.get("sumup_checkout_id"):
        return {"paid": True, "kind": kind, "status": "PAID"}
    status = await _check_and_mark(kind, doc, coll, background_tasks)
    if status != "PAID":
        return {"paid": False, "kind": kind, "status": status or "UNKNOWN"}
    return {"paid": True, "kind": kind, "status": "PAID"}

@api_router.post("/payments/sumup-webhook")
async def sumup_webhook(request: Request):
    """Notifica di SumUp a ogni cambio di stato di un checkout.

    Il contenuto della notifica non è firmato, quindi non ci si fida: si usa solo l'id del checkout
    e si chiede a SumUp lo stato reale prima di segnare qualcosa come pagato.
    """
    try:
        body = await request.json()
    except Exception:
        body = {}
    checkout_id = str((body or {}).get("id") or "")
    if not checkout_id:
        return {"ok": True}
    kind, doc, coll = await _find_payment_ref("sumup_checkout_id", checkout_id)
    if not doc:
        logger.warning(f"Webhook SumUp per un checkout sconosciuto: {checkout_id}")
        return {"ok": True}
    status = await _check_and_mark(kind, doc, coll, None)
    logger.info(f"Webhook SumUp: {kind} {doc.get('id')} stato {status}")
    return {"ok": True}

class PaymentRequest(BaseModel):
    # L'importo e la descrizione li decide il server: i campi restano per compatibilità con le pagine già aperte.
    registration_id: str
    amount: Optional[float] = None
    email: Optional[str] = None
    description: Optional[str] = None

@api_router.post("/payments/create-checkout")
async def create_sumup_checkout(payload: PaymentRequest, request: Request):
    """Crea il pagamento con carta per un tesseramento o una prenotazione già salvati."""
    kind, doc, coll = await _find_payment_ref("id", payload.registration_id)
    if not doc or kind == "donation":
        raise HTTPException(status_code=404, detail="Richiesta da pagare non trovata.")
    if doc.get("payment_completed"):
        raise HTTPException(status_code=409, detail="Questo pagamento risulta già completato.")

    if kind == "registration":
        amount = QUOTA_ASSOCIATIVA
        description = f"Quota associativa Trama Viva APS - {doc.get('first_name', '')} {doc.get('last_name', '')}".strip()
    else:
        if doc.get("is_waitlist"):
            raise HTTPException(
                status_code=409,
                detail="Sei in lista d'attesa: pagherai solo quando si libera un posto per te.",
            )
        event_doc = await db.events.find_one({"id": doc.get("event_id")}, {"_id": 0})
        if not event_doc:
            raise HTTPException(status_code=404, detail="Evento non trovato.")
        amount = _event_payment_amount(event_doc, doc)
        if amount <= 0:
            raise HTTPException(status_code=400, detail="Per questa prenotazione non c'è nulla da pagare online.")
        description = f"{event_doc.get('contributo_note') or event_doc.get('title') or doc.get('event_title', '')} — {doc.get('name', '')}"

    if payload.amount is not None and abs(round(payload.amount, 2) - amount) >= 0.01:
        logger.warning(f"Importo dal browser diverso da quello calcolato ({kind} {doc['id']}): {payload.amount} invece di {amount}")

    try:
        checkout = await _sumup_create_checkout(
            amount=amount,
            reference=f"{'tes' if kind == 'registration' else 'evt'}-{doc['id']}-{uuid.uuid4().hex[:6]}",
            description=description,
            redirect_url=f"{FRONTEND_URL}/?paid={doc['id']}",
            request=request,
        )
    except SumUpError as e:
        raise HTTPException(status_code=502, detail=str(e))

    await coll.update_one(
        {"id": doc["id"]},
        {"$set": {"sumup_checkout_id": checkout["id"], "importo_pagamento": checkout["amount"]}},
    )
    return {"id": checkout["id"], "status": "PENDING", "checkout_url": checkout["checkout_url"], "amount": checkout["amount"]}

# ========== ADMIN AUTH ==========
# Nessun valore di riserva: senza ADMIN_TOKEN l'area admin resta chiusa invece di aprirsi con una password nota.
ADMIN_TOKEN = os.environ.get("ADMIN_TOKEN", "")
if not ADMIN_TOKEN:
    logger.critical("ADMIN_TOKEN non impostata: l'area admin è disattivata.")
elif len(ADMIN_TOKEN) < 16:
    logger.warning("ADMIN_TOKEN è più corta di 16 caratteri: usa una password più lunga.")

# ========== LIMITE AI TENTATIVI DI ACCESSO ==========
# Dopo AUTH_MAX_FAILURES password sbagliate dallo stesso indirizzo IP in AUTH_WINDOW_MINUTES minuti,
# quell'indirizzo viene bloccato fino alla fine della finestra. I tentativi stanno in MongoDB (e non in memoria)
# perché su Vercel ogni richiesta può arrivare a un'istanza diversa; un indice TTL li cancella da solo.
AUTH_MAX_FAILURES = 10
AUTH_WINDOW_MINUTES = 15
_auth_index_ready = False


def _auth_key(scope: str, request: Request) -> str:
    return f"{scope}:{_client_ip(request)}"


async def _check_auth_lockout(scope: str, request: Request) -> None:
    since = datetime.now(timezone.utc) - timedelta(minutes=AUTH_WINDOW_MINUTES)
    failures = await db.auth_failures.count_documents({"key": _auth_key(scope, request), "at": {"$gte": since}})
    if failures >= AUTH_MAX_FAILURES:
        raise HTTPException(
            status_code=429,
            detail=f"Troppi tentativi non riusciti. Riprova tra {AUTH_WINDOW_MINUTES} minuti.",
        )


async def _record_auth_failure(scope: str, request: Request) -> None:
    global _auth_index_ready
    if not _auth_index_ready:
        try:
            await db.auth_failures.create_index("at", expireAfterSeconds=AUTH_WINDOW_MINUTES * 60)
        except Exception as e:
            logger.warning(f"Indice dei tentativi di accesso non creato: {e}")
        _auth_index_ready = True
    await db.auth_failures.insert_one({"key": _auth_key(scope, request), "at": datetime.now(timezone.utc)})
    logger.warning(f"Accesso non riuscito ({scope}) da {_client_ip(request)}")


def _admin_token_ok(token: str) -> bool:
    """Confronto a tempo costante: il tempo di risposta non rivela quanti caratteri sono giusti."""
    return bool(ADMIN_TOKEN) and hmac.compare_digest((token or "").encode(), ADMIN_TOKEN.encode())

# ========== SOCIO AUTH ==========
JWT_SECRET = os.environ.get("JWT_SECRET", "tramaviva-secret-CHANGE-IN-PRODUCTION")
if JWT_SECRET == "tramaviva-secret-CHANGE-IN-PRODUCTION":
    logger.critical("JWT_SECRET non impostata: i login dei soci usano una chiave pubblica e falsificabile.")
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_DAYS = 7
FRONTEND_URL = os.environ.get("FRONTEND_URL", "https://www.tramavivaaps.com")

class SocioCreate(PrivacyFields):
    email: EmailStr
    password: str = Field(min_length=8)
    name: str

class SocioLogin(BaseModel):
    email: EmailStr
    password: str

class SocioUpdate(BaseModel):
    name: Optional[str] = None
    bio: Optional[str] = None

class PasswordChange(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8)

class PasswordResetRequest(BaseModel):
    email: EmailStr

class PasswordReset(BaseModel):
    token: str
    new_password: str = Field(min_length=8)

class AvatarUpload(BaseModel):
    image_data: str  # base64 dataURL

def _hash_password(password: str) -> str:
    salt = secrets.token_hex(32)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 260000)
    return f"pbkdf2:sha256:260000:{salt}:{dk.hex()}"

def _verify_password(plain: str, stored: str) -> bool:
    try:
        _, algo, iters, salt, key = stored.split(":")
        dk = hashlib.pbkdf2_hmac(algo, plain.encode(), salt.encode(), int(iters))
        return secrets.compare_digest(dk.hex(), key)
    except Exception:
        return False

def _create_access_token(user_id: str) -> str:
    expire = datetime.now(timezone.utc) + timedelta(days=JWT_EXPIRE_DAYS)
    return pyjwt.encode({"sub": user_id, "exp": expire}, JWT_SECRET, algorithm=JWT_ALGORITHM)

async def require_socio(authorization: Optional[str] = Header(default=None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Accesso riservato ai soci")
    token = authorization.split(" ", 1)[1].strip()
    try:
        payload = pyjwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        user_id = payload.get("sub")
        if not user_id:
            raise HTTPException(status_code=401, detail="Token non valido")
    except pyjwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Sessione scaduta, effettua di nuovo il login")
    except pyjwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Token non valido")
    user = await db.users.find_one({"id": user_id}, {"_id": 0, "password_hash": 0, "avatar_data": 0})
    if not user:
        raise HTTPException(status_code=401, detail="Utente non trovato")
    return user

async def require_admin(request: Request, authorization: Optional[str] = Header(default=None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Token mancante")
    await _check_auth_lockout("admin", request)
    token = authorization.split(" ", 1)[1].strip()
    if not _admin_token_ok(token):
        await _record_auth_failure("admin", request)
        raise HTTPException(status_code=401, detail="Token non valido")
    return True

# ========== ROUTES: DONATIONS ==========

@api_router.post("/donations", dependencies=[Depends(verify_recaptcha("donation"))])
async def create_donation(payload: DonationCreate, request: Request):
    _stamp_privacy(payload)
    if payload.amount is not None and payload.amount <= 0:
        raise HTTPException(status_code=400, detail="Inserisci un importo valido.")
    if payload.metodo_pagamento == "sumup" and not payload.amount:
        raise HTTPException(status_code=400, detail="Per donare con carta indica un importo.")
    try:
        donation = Donation(**payload.model_dump())
        if donation.amount is not None:
            donation.amount = round(donation.amount, 2)
        checkout_url = None

        if donation.metodo_pagamento == "sumup":
            # Se SumUp non crea il pagamento la donazione NON viene salvata: niente donazioni fantasma in admin
            try:
                checkout = await _sumup_create_checkout(
                    amount=donation.amount,
                    reference=f"don-{donation.id}",
                    description=f"Donazione Trama Viva - {donation.first_name} {donation.last_name}",
                    redirect_url=f"{FRONTEND_URL}/donazioni?grazie={donation.id}",
                    request=request,
                )
            except SumUpError as e:
                raise HTTPException(status_code=502, detail=str(e))
            checkout_url = checkout["checkout_url"]
            donation.sumup_checkout_id = checkout["id"]

        await db.donations.insert_one(donation.model_dump())
        return {"id": donation.id, "checkout_url": checkout_url}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Errore creazione donazione: {e}")
        raise HTTPException(status_code=400, detail=str(e))


@api_router.get("/admin/donations", dependencies=[Depends(require_admin)])
async def list_donations():
    docs = await db.donations.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return docs


@api_router.get("/admin/consents", dependencies=[Depends(require_admin)])
async def admin_list_consents(limit: int = 200):
    """Registro delle scelte cookie, dalla più recente."""
    limit = max(1, min(limit, 1000))
    items = await db.cookie_consents.find({}, {"_id": 0}).sort("created_at", -1).to_list(limit)
    total = await db.cookie_consents.count_documents({})
    accepted = await db.cookie_consents.count_documents({"analytics": True})
    return {"total": total, "analytics_accepted": accepted, "analytics_rejected": total - accepted, "items": items}


# ========== PROGETTI (pagina pubblica /progetti, gestita dall'admin) ==========
# Ogni progetto ha una scheda (titolo, colore, icona, foto) e una pagina con introduzione e "argomenti"
# (titolo + testo + foto + link). Le foto sono su Cloudinary: nel database restano solo gli indirizzi.
PROJECT_ICONS = ["wine", "mountain", "stethoscope", "laptop", "heart", "palette", "users", "sparkles"]
PROJECT_COLORS = ["green", "bordeaux", "orange", "sky"]


def _clean_http_url(v: Optional[str]) -> Optional[str]:
    """Accetta solo indirizzi http(s): niente javascript: o data: nei link e nelle foto."""
    v = (v or "").strip()
    if not v:
        return None
    if not re.match(r"^https?://", v, flags=re.I):
        raise ValueError("L'indirizzo deve iniziare con https://")
    return v


class ProjectTopic(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()), max_length=64)
    title: str = Field(default="", max_length=120)
    text: str = Field(default="", max_length=4000)
    image_url: Optional[str] = Field(default=None, max_length=600)
    image_alt: str = Field(default="", max_length=200)  # descrizione della foto per chi usa lo screen reader
    link_url: Optional[str] = Field(default=None, max_length=600)
    link_label: Optional[str] = Field(default=None, max_length=60)

    @field_validator("image_url", "link_url")
    @classmethod
    def _check_url(cls, v):
        return _clean_http_url(v)


class ProjectIn(BaseModel):
    title: str = Field(min_length=1, max_length=100)
    tag: str = Field(default="", max_length=60)
    summary: str = Field(default="", max_length=400)
    icon: str = "sparkles"
    color: str = "green"
    cover_url: Optional[str] = Field(default=None, max_length=600)
    intro_title: str = Field(default="", max_length=150)
    intro_text: str = Field(default="", max_length=8000)
    event_categories: List[str] = Field(default_factory=list, max_length=10)
    topics: List[ProjectTopic] = Field(default_factory=list, max_length=30)
    # Progetti come la Bottega, dove contano prima gli argomenti (le vetrine) e gli eventi sono un di più:
    # niente «Prossimo appuntamento» in copertina e nella scheda, eventi in fondo alla pagina.
    events_secondary: bool = False
    topics_title: str = Field(default="", max_length=80)   # titolo sopra gli argomenti, es. «In vetrina»
    events_title: str = Field(default="", max_length=80)   # titolo della sezione eventi, es. «Laboratori creativi»
    published: bool = True

    @field_validator("cover_url")
    @classmethod
    def _check_cover(cls, v):
        return _clean_http_url(v)

    @field_validator("icon")
    @classmethod
    def _check_icon(cls, v):
        return v if v in PROJECT_ICONS else "sparkles"

    @field_validator("color")
    @classmethod
    def _check_color(cls, v):
        return v if v in PROJECT_COLORS else "green"


class ProjectOrder(BaseModel):
    ids: List[str] = Field(max_length=100)


class ProjectImageIn(BaseModel):
    image_data: str = Field(max_length=8_000_000)


# Progetti di partenza (sono quelli che prima stavano nella sezione "Attività" della homepage).
# I testi di introduzione sono una bozza: si cambiano dall'admin, scheda Progetti.
_DEFAULT_PROJECTS = [
    {
        "slug": "laboratori-eventi-sociali", "title": "Laboratori & Eventi Sociali", "tag": "4 chiacchiere",
        "summary": "Hai trovato il posto perfetto per l'aperitivo dei tuoi sogni, ma cerchi amici che ti somiglino per andarci? Uniamo posti e persone belle per momenti di vera socialità.",
        "icon": "wine", "color": "green",
        "intro_title": "Stare insieme è un modo di prendersi cura",
        "intro_text": "Un aperitivo, un laboratorio creativo, una serata a tema: sono pretesti semplici per conoscersi davvero. Organizziamo momenti pensati perché chi arriva da solo trovi subito un posto a tavola.\n\nNon servono competenze né presentazioni: basta la voglia di esserci.",
        "event_categories": ["Eventi Sociali", "Laboratori Artistici"],
    },
    {
        "slug": "passeggiate-di-gruppo", "title": "Passeggiate di Gruppo", "tag": "Passo dopo passo",
        "summary": "Parchi, sentieri urbani, trekking brevi. Si parla meglio quando si cammina.",
        "icon": "mountain", "color": "bordeaux",
        "intro_title": "Si parla meglio quando si cammina",
        "intro_text": "Parchi, sentieri urbani, trekking brevi. Camminare insieme toglie la fretta e rende le conversazioni più facili, anche tra persone che non si sono mai viste.\n\nOgni uscita è pensata con un ritmo tranquillo, per godersi il percorso e la compagnia.",
        "event_categories": ["Passeggiate"],
    },
    {
        "slug": "prevenzione-e-salute", "title": "Prevenzione e Salute", "tag": "Fili di benessere",
        "summary": "Giornate con medici volontari. Prevenzione e benessere vicini alle persone.",
        "icon": "stethoscope", "color": "orange",
        "intro_title": "Pensiamo che la salute sia importante",
        "intro_text": "Prendersi cura di sé non dovrebbe essere un lusso né un pensiero da rimandare. Per questo organizziamo giornate di prevenzione con medici volontari, vicino alle persone.\n\nInformarsi, fare un controllo, scambiare due parole con un professionista: sono piccoli passi che possono fare una grande differenza. Qui raccontiamo quello che abbiamo fatto e quello che stiamo preparando.",
        "event_categories": ["Screening Salute"],
    },
    {
        "slug": "intelligenza-artificiale", "title": "Intelligenza Artificiale", "tag": "Zero paura del click",
        "summary": "Per chi vuole capire, senza sentirsi dire «ma come, non lo sai fare?» Ci siamo noi, con corsi e formazione sulle nuove tecnologie informatiche e non.",
        "icon": "laptop", "color": "sky",
        "intro_title": "Capire le nuove tecnologie, senza paura",
        "intro_text": "Per chi vuole capire come funzionano gli strumenti di oggi, senza sentirsi dire «ma come, non lo sai fare?». Con corsi e momenti di formazione spieghiamo con calma, partendo dalle domande di chi partecipa.\n\nSi va al ritmo di chi c'è, senza dare nulla per scontato.",
        "event_categories": ["Corsi IT"],
    },
]


async def _ensure_projects_seed():
    """Alla prima richiesta crea i 4 progetti di partenza. Si fa una volta sola: se poi li cancelli, non tornano."""
    if await db.app_meta.find_one({"_id": "projects_seeded"}):
        return
    try:
        await db.app_meta.insert_one({"_id": "projects_seeded", "at": datetime.now(timezone.utc).isoformat()})
    except Exception:  # qualcun altro lo sta già facendo
        return
    try:
        if await db.projects.count_documents({}) == 0:
            now = datetime.now(timezone.utc).isoformat()
            docs = []
            for i, p in enumerate(_DEFAULT_PROJECTS):
                docs.append({**p, "id": str(uuid.uuid4()), "order": i, "published": True,
                             "cover_url": None, "topics": [], "created_at": now, "updated_at": now})
            await db.projects.insert_many(docs)
    except Exception:
        await db.app_meta.delete_one({"_id": "projects_seeded"})
        raise


@api_router.get("/projects")
async def list_projects():
    await _ensure_projects_seed()
    return await db.projects.find(
        {"published": True}, {"_id": 0, "topics": 0, "intro_text": 0}
    ).sort("order", 1).to_list(100)


@api_router.get("/projects/{slug}")
async def get_project(slug: str):
    await _ensure_projects_seed()
    doc = await db.projects.find_one({"slug": slug, "published": True}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Progetto non trovato")
    return doc


@api_router.get("/admin/projects", dependencies=[Depends(require_admin)])
async def admin_list_projects():
    await _ensure_projects_seed()
    return await db.projects.find({}, {"_id": 0}).sort("order", 1).to_list(100)


@api_router.post("/admin/projects/upload-image", dependencies=[Depends(require_admin)])
async def admin_project_upload_image(payload: ProjectImageIn):
    if not payload.image_data.startswith("data:image/"):
        raise HTTPException(status_code=400, detail="Il file non è un'immagine")
    url = await _upload_to_cloudinary(payload.image_data, folder="tramaviva/projects")
    if not url:
        raise HTTPException(status_code=503, detail="Caricamento foto non disponibile al momento: riprova, oppure incolla l'indirizzo di una foto già online.")
    return {"url": url}


@api_router.post("/admin/projects/reorder", dependencies=[Depends(require_admin)])
async def admin_reorder_projects(body: ProjectOrder):
    for i, pid in enumerate(body.ids):
        await db.projects.update_one({"id": pid}, {"$set": {"order": i}})
    return {"ok": True}


@api_router.post("/admin/projects", dependencies=[Depends(require_admin)])
async def admin_create_project(body: ProjectIn):
    await _ensure_projects_seed()
    base = make_slug(body.title)
    slug, n = base, 2
    while await db.projects.find_one({"slug": slug}, {"_id": 0, "id": 1}):
        slug, n = f"{base}-{n}", n + 1
    last = await db.projects.find({}, {"_id": 0, "order": 1}).sort("order", -1).to_list(1)
    now = datetime.now(timezone.utc).isoformat()
    doc = {**body.model_dump(), "id": str(uuid.uuid4()), "slug": slug,
           "order": (last[0].get("order", 0) + 1) if last else 0, "created_at": now, "updated_at": now}
    await db.projects.insert_one(dict(doc))
    return doc


@api_router.put("/admin/projects/{project_id}", dependencies=[Depends(require_admin)])
async def admin_update_project(project_id: str, body: ProjectIn):
    # l'indirizzo (slug) resta quello iniziale, così i link già condivisi continuano a funzionare
    update = {**body.model_dump(), "updated_at": datetime.now(timezone.utc).isoformat()}
    res = await db.projects.update_one({"id": project_id}, {"$set": update})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Progetto non trovato")
    return await db.projects.find_one({"id": project_id}, {"_id": 0})


@api_router.delete("/admin/projects/{project_id}", dependencies=[Depends(require_admin)])
async def admin_delete_project(project_id: str):
    res = await db.projects.delete_one({"id": project_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Progetto non trovato")
    return {"ok": True}


# ----- Foto scattate durante gli eventi (si caricano dall'evento, compaiono nella pagina del progetto) -----
MAX_EVENT_PHOTOS = 24


class GalleryPhotoIn(BaseModel):
    image_data: str = Field(max_length=8_000_000)


class GalleryListIn(BaseModel):
    photos: List[str] = Field(max_length=MAX_EVENT_PHOTOS)

    @field_validator("photos")
    @classmethod
    def _check_photos(cls, v):
        return [u for u in (_clean_http_url(x) for x in v) if u]


@api_router.post("/admin/events/{event_id}/gallery", dependencies=[Depends(require_admin)])
async def admin_add_event_photo(event_id: str, payload: GalleryPhotoIn):
    ev = await db.events.find_one({"id": event_id}, {"_id": 0, "gallery": 1})
    if ev is None:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    if len(ev.get("gallery") or []) >= MAX_EVENT_PHOTOS:
        raise HTTPException(status_code=400, detail=f"Al massimo {MAX_EVENT_PHOTOS} foto per evento")
    if not payload.image_data.startswith("data:image/"):
        raise HTTPException(status_code=400, detail="Il file non è un'immagine")
    url = await _upload_to_cloudinary(payload.image_data, folder="tramaviva/event-photos")
    if not url:
        raise HTTPException(status_code=503, detail="Caricamento foto non disponibile al momento: riprova tra poco.")
    await db.events.update_one({"id": event_id}, {"$push": {"gallery": url}})
    doc = await db.events.find_one({"id": event_id}, {"_id": 0, "gallery": 1})
    return {"gallery": (doc or {}).get("gallery") or []}


@api_router.put("/admin/events/{event_id}/gallery", dependencies=[Depends(require_admin)])
async def admin_set_event_gallery(event_id: str, body: GalleryListIn):
    """Sostituisce l'elenco delle foto (serve per toglierne una)."""
    res = await db.events.update_one({"id": event_id}, {"$set": {"gallery": body.photos}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    return {"gallery": body.photos}


@api_router.get("/projects/{slug}/photos")
async def get_project_photos(slug: str, limit: int = 60):
    """Foto degli eventi passati delle categorie collegate al progetto. Per ogni evento c'è la foto di copertina (in
    automatico) e, se caricate, le foto aggiuntive. Si parte dagli eventi più recenti, una foto per evento alla volta
    (così nelle prime righe compaiono eventi diversi)."""
    await _ensure_projects_seed()
    project = await db.projects.find_one({"slug": slug, "published": True}, {"_id": 0, "event_categories": 1})
    if not project:
        raise HTTPException(status_code=404, detail="Progetto non trovato")
    cats = project.get("event_categories") or []
    if not cats:
        return []
    limit = max(1, min(limit, 100))
    events = await db.events.find(
        {"category": {"$in": cats}, "is_draft": {"$ne": True}},
        {"_id": 0, "id": 1, "slug": 1, "title": 1, "date": 1, "gallery": 1, "image_url": 1, "has_image": 1,
         "image_pos_x": 1, "image_pos_y": 1},
    ).sort("date", -1).to_list(500)
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    prepared = []
    for e in events:
        if not str(e.get("date", "")) < today:  # solo eventi già passati
            continue
        photos: list = []
        if e.get("image_url"):
            photos.append(e["image_url"])
        elif e.get("has_image"):
            photos.append(f"/api/events/{e['id']}/image")  # copertine vecchie, salvate nel database
        has_cover = bool(photos)
        photos += [u for u in (e.get("gallery") or []) if u not in photos]
        if photos:
            prepared.append({**e, "photos": photos, "has_cover": has_cover})
    events = prepared
    out: list = []
    rank = 0
    while len(out) < limit:
        added = False
        for e in events:
            photos = e["photos"]
            if rank < len(photos):
                is_cover = rank == 0 and e["has_cover"]  # l'inquadratura scelta vale solo per la copertina
                out.append({"url": photos[rank], "event_id": e.get("id"), "event_slug": e.get("slug"),
                            "event_title": e.get("title", ""), "event_date": e.get("date", ""),
                            "pos_x": e.get("image_pos_x", 50.0) if is_cover else 50.0,
                            "pos_y": e.get("image_pos_y", 50.0) if is_cover else 50.0})
                added = True
                if len(out) >= limit:
                    break
        if not added:
            break
        rank += 1
    return out


@api_router.get("/events/{event_id}/related-photos")
async def get_event_related_photos(event_id: str, limit: int = 10):
    """Foto delle edizioni passate della stessa categoria, per gli eventi che non hanno ancora foto proprie.
    Solo le foto caricate (non le locandine): una foto per evento alla volta, dagli eventi più recenti,
    così nelle prime posizioni compaiono serate diverse."""
    ev = await db.events.find_one({"$or": [{"id": event_id}, {"slug": event_id}]}, {"_id": 0, "id": 1, "category": 1})
    if not ev:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    if not ev.get("category"):
        return []
    limit = max(1, min(limit, MAX_EVENT_PHOTOS))
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    events = await db.events.find(
        {"category": ev["category"], "id": {"$ne": ev["id"]}, "is_draft": {"$ne": True},
         "date": {"$lt": today}, "gallery.0": {"$exists": True}},
        {"_id": 0, "id": 1, "slug": 1, "title": 1, "date": 1, "gallery": 1},
    ).sort("date", -1).to_list(50)
    out: list = []
    rank = 0
    while len(out) < limit:
        added = False
        for e in events:
            photos = e.get("gallery") or []
            if rank < len(photos):
                out.append({"url": photos[rank], "event_slug": e.get("slug"),
                            "event_title": e.get("title", ""), "event_date": e.get("date", "")})
                added = True
                if len(out) >= limit:
                    break
        if not added:
            break
        rank += 1
    return out


# ========== LA TRAMA È TRATTA: catalogo dei giochi da tavolo e "Porto io" ==========
# Il catalogo è una copia di quello di TramaRoll (script `catalog:export-boardgames` di TramaRoll, file caricato
# dall'admin). Le copertine si ricopiano su Cloudinary a gruppi, così il sito non dipende da TramaRoll.
# Nelle serate della categoria "Giochi" i soci dicono quali giochi portano.
GAMES_CATEGORY = "Giochi"
GAME_COMPLEXITY = {"low", "medium", "high"}


def _search_text(*parts) -> str:
    import unicodedata
    text = " ".join(str(p) for p in parts if p)
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9]+", " ", text)).strip()


class BoardGameIn(BaseModel):
    slug: str = Field(min_length=1, max_length=200, pattern=r"^[a-z0-9][a-z0-9-]*$")
    title: str = Field(min_length=1, max_length=200)
    original_title: Optional[str] = Field(default=None, max_length=200)
    alt_titles: List[str] = Field(default_factory=list, max_length=30)
    year: Optional[int] = Field(default=None, ge=1000, le=2100)
    players_min: Optional[int] = Field(default=None, ge=1, le=100)
    players_max: Optional[int] = Field(default=None, ge=1, le=100)
    playtime_min: Optional[int] = Field(default=None, ge=1, le=10000)
    playtime_max: Optional[int] = Field(default=None, ge=1, le=10000)
    age_min: Optional[int] = Field(default=None, ge=0, le=99)
    complexity: Optional[str] = None
    designers: List[str] = Field(default_factory=list, max_length=10)
    cover_url: Optional[str] = Field(default=None, max_length=1000)
    cover_credit: Optional[str] = Field(default=None, max_length=1000)
    popularity: int = Field(default=0, ge=0)
    tramaroll_url: Optional[str] = Field(default=None, max_length=600)
    categories: List[str] = Field(default_factory=list, max_length=20)
    tags: List[str] = Field(default_factory=list, max_length=20)
    awards: List[str] = Field(default_factory=list, max_length=10)

    @field_validator("cover_url", "tramaroll_url")
    @classmethod
    def _check_urls(cls, v):
        return _clean_http_url(v)

    @field_validator("complexity")
    @classmethod
    def _check_complexity(cls, v):
        return v if v in GAME_COMPLEXITY else None

    @field_validator("categories")
    @classmethod
    def _category_slugs(cls, v):
        return [c for c in v if isinstance(c, str) and re.fullmatch(r"[a-z0-9-]{1,40}", c)]

    @field_validator("alt_titles", "designers", "tags", "awards")
    @classmethod
    def _short_strings(cls, v):
        return [s.strip()[:200] for s in v if isinstance(s, str) and s.strip()]


class BoardGameCategoryIn(BaseModel):
    slug: str = Field(pattern=r"^[a-z0-9-]{1,40}$")
    title: str = Field(min_length=1, max_length=80)


class BoardGameImport(BaseModel):
    source: Optional[str] = Field(default=None, max_length=40)
    categories: List[BoardGameCategoryIn] = Field(default_factory=list, max_length=30)
    games: List[BoardGameIn] = Field(max_length=10000)


# Campi pubblici di un gioco: quelli che servono a riconoscerlo e a scegliere
_GAME_PUBLIC = {"_id": 0, "slug": 1, "title": 1, "year": 1, "players_min": 1, "players_max": 1, "playtime_min": 1,
                "playtime_max": 1, "age_min": 1, "complexity": 1, "cover_cdn": 1, "cover_credit": 1, "tramaroll_url": 1,
                "categories": 1, "status": 1}


@api_router.post("/admin/boardgames/import", dependencies=[Depends(require_admin)])
async def admin_import_boardgames(body: BoardGameImport):
    """Aggiunge o aggiorna i giochi (per slug). Un gioco già importato tiene la copertina su Cloudinary se la
    copertina di TramaRoll non è cambiata; i giochi spariti da TramaRoll restano, perché un socio può averli scelti."""
    from pymongo import UpdateOne
    existing = {g["slug"]: g for g in await db.boardgames.find({}, {"_id": 0, "slug": 1, "cover_url": 1}).to_list(20000)}
    now = datetime.now(timezone.utc).isoformat()
    ops, added = [], 0
    for g in body.games:
        doc = g.model_dump()
        doc["search_text"] = _search_text(g.title, g.original_title, *g.alt_titles)
        doc["updated_at"] = now
        doc["source"] = "tramaroll"
        old = existing.get(g.slug)
        if old is None:
            added += 1
        unset = {}
        if old is not None and old.get("cover_url") != g.cover_url:
            unset = {"cover_cdn": "", "cover_failed": ""}  # copertina cambiata: si ricopia
        update = {"$set": doc, "$setOnInsert": {"created_at": now}}
        if unset:
            update["$unset"] = unset
        ops.append(UpdateOne({"slug": g.slug}, update, upsert=True))
    for i in range(0, len(ops), 500):
        await db.boardgames.bulk_write(ops[i:i + 500], ordered=False)
    if body.categories:
        await db.app_meta.update_one({"_id": "boardgame_categories"},
                                     {"$set": {"items": [c.model_dump() for c in body.categories], "at": now}}, upsert=True)
    await db.boardgames.create_index("slug", unique=True)
    status = await admin_boardgames_status()
    return {"received": len(body.games), "added": added, "updated": len(body.games) - added, **status}


@api_router.get("/admin/boardgames/status", dependencies=[Depends(require_admin)])
async def admin_boardgames_status():
    total = await db.boardgames.count_documents({})
    with_cover = await db.boardgames.count_documents({"cover_cdn": {"$exists": True}})
    pending = await db.boardgames.count_documents(
        {"cover_url": {"$ne": None}, "cover_cdn": {"$exists": False}, "cover_failed": {"$exists": False}})
    failed = await db.boardgames.count_documents({"cover_failed": {"$exists": True}})
    last = await db.boardgames.find({}, {"_id": 0, "updated_at": 1}).sort("updated_at", -1).to_list(1)
    return {"total": total, "covers_done": with_cover, "covers_pending": pending, "covers_failed": failed,
            "last_import": last[0]["updated_at"] if last else None}


@api_router.post("/admin/boardgames/covers", dependencies=[Depends(require_admin)])
async def admin_copy_boardgame_covers(limit: int = 8, retry_failed: bool = False):
    """Ricopia su Cloudinary un gruppo di copertine (Cloudinary le scarica direttamente da TramaRoll).
    L'admin chiama questo indirizzo più volte finché non restano copertine da copiare."""
    if not _CLOUDINARY_ENABLED:
        raise HTTPException(status_code=503, detail="Cloudinary non è configurato.")
    import asyncio
    limit = max(1, min(limit, 25))
    if retry_failed:
        await db.boardgames.update_many({"cover_failed": {"$exists": True}}, {"$unset": {"cover_failed": ""}})
    games = await db.boardgames.find(
        {"cover_url": {"$ne": None}, "cover_cdn": {"$exists": False}, "cover_failed": {"$exists": False}},
        {"_id": 0, "slug": 1, "cover_url": 1},
    ).sort("popularity", -1).to_list(limit)

    def upload(g):
        try:
            r = cloudinary.uploader.upload(
                g["cover_url"], folder="tramaviva/boardgames", public_id=g["slug"], overwrite=True,
                resource_type="image", transformation=[{"width": 600, "height": 900, "crop": "limit"}],
            )
            return g["slug"], r.get("secure_url")
        except Exception as e:
            logger.warning(f"Copertina gioco {g['slug']} non copiata: {e}")
            return g["slug"], None

    loop = asyncio.get_event_loop()
    results = await asyncio.gather(*(loop.run_in_executor(None, upload, g) for g in games))
    for slug, url in results:
        if url:
            await db.boardgames.update_one({"slug": slug}, {"$set": {"cover_cdn": url}})
        else:
            await db.boardgames.update_one({"slug": slug}, {"$set": {"cover_failed": datetime.now(timezone.utc).isoformat()}})
    status = await admin_boardgames_status()
    return {"copied": sum(1 for _, u in results if u), "failed": sum(1 for _, u in results if not u), **status}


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


async def _find_games(q: str, limit: int, fuzzy: bool = True) -> list:
    """Ricerca tollerante: tutte le parole scritte (in qualsiasi ordine, anche a metà), poi, se non basta, i titoli
    simili per chi sbaglia una lettera ("catn" trova Catan)."""
    needle = _search_text(q)[:60]
    if len(needle) < 2:
        return []
    words = [w for w in needle.split() if w][:6]
    projection = {**_GAME_PUBLIC, "search_text": 1, "popularity": 1}
    query = {"$and": [{"search_text": {"$regex": rf"(^| ){re.escape(w)}"}} for w in words]}
    games = await db.boardgames.find(query, projection).sort("popularity", -1).to_list(200)
    if not games:  # parole attaccate o dentro altre parole ("gestionale" in "gioco gestionale")
        games = await db.boardgames.find({"search_text": {"$regex": re.escape(needle)}}, projection).sort("popularity", -1).to_list(200)
    starts = re.compile(rf"(^| ){re.escape(needle)}")
    games.sort(key=lambda g: (0 if g["search_text"].startswith(needle) else 1 if starts.search(g["search_text"]) else 2,
                              -(g.get("popularity") or 0)))
    if fuzzy and not games and len(needle) >= 3:
        seen = {g["slug"] for g in games}
        everything = await db.boardgames.find({}, projection).to_list(5000)
        games += [d for d in _similar_titles(needle, everything, n=limit) if d["slug"] not in seen]
    for g in games:
        g.pop("search_text", None)
        g.pop("popularity", None)
    return games[:limit]


@api_router.get("/boardgames/search")
async def search_boardgames(q: str = "", limit: int = 8):
    """Giochi che corrispondono a quello che si sta scrivendo: prima chi inizia così, poi i più conosciuti."""
    return await _find_games(q, max(1, min(limit, 20)))


def _optional_user_id(authorization: Optional[str]) -> Optional[str]:
    """Id del socio se la richiesta ha un token valido, altrimenti None (senza errori: la pagina è pubblica)."""
    if not authorization or not authorization.startswith("Bearer "):
        return None
    try:
        return pyjwt.decode(authorization.split(" ", 1)[1].strip(), JWT_SECRET, algorithms=[JWT_ALGORITHM]).get("sub")
    except pyjwt.PyJWTError:
        return None


# Alla serata partecipa chi è prenotato (anche in attesa di conferma o in lista d'attesa). Lo si riconosce in due modi:
# - con il codice personale della prenotazione (lo stesso del link per disdire), che il sito ricorda dopo la
#   prenotazione e che arriva nella mail di conferma con il link "La tua serata": così non serve un account;
# - con l'accesso all'area soci, se l'email dell'account è quella della prenotazione (o di un accompagnatore).
MAX_PLEDGES_PER_KIND = 5


class GamePledgeIn(BaseModel):
    game_slug: Optional[str] = Field(default=None, max_length=200)
    free_name: Optional[str] = Field(default=None, max_length=80)
    kind: str = Field(default="bring", pattern=r"^(bring|request)$")


def _serata_url(event: dict, signup: dict) -> Optional[str]:
    """Link "La tua serata" (solo serate giochi): apre l'evento riconoscendo la prenotazione, senza account."""
    if event.get("category") not in (GAMES_CATEGORY, "Cineforum") or not signup.get("cancel_token"):
        return None
    if event.get("category") == CINE_CATEGORY and _uses_monthly_vote(event):
        return None  # per questa serata non c'è ancora niente da proporre o votare con la prenotazione
    return f"https://www.tramavivaaps.com/eventi/{event.get('slug') or event.get('id')}?prenotazione={signup['cancel_token']}"


async def _games_event(event_id: str) -> dict:
    ev = await db.events.find_one({"$or": [{"id": event_id}, {"slug": event_id}], "is_draft": {"$ne": True}},
                                  {"_id": 0, "id": 1, "date": 1, "category": 1})
    if not ev or ev.get("category") != GAMES_CATEGORY:
        raise HTTPException(status_code=404, detail="Serata giochi non trovata")
    return ev


def _is_past_date(date_str: Optional[str]) -> bool:
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    return bool(date_str) and str(date_str)[:10] < today


def _first_name(name: Optional[str]) -> str:
    return (name or "").strip().split(" ")[0][:40] or "Un partecipante"


async def _games_participant(ev: dict, authorization: Optional[str], booking_token: Optional[str]) -> Optional[dict]:
    """Chi sta guardando, se è prenotato alla serata: {"key", "name"}; altrimenti None."""
    token = (booking_token or "").strip()
    if token:
        s = await db.event_signups.find_one({"cancel_token": token, "event_id": ev["id"]}, {"_id": 0, "id": 1, "name": 1})
        if s:
            return {"key": f"s:{s['id']}", "name": _first_name(s.get("name"))}
    user_id = _optional_user_id(authorization)
    if user_id:
        user = await db.users.find_one({"id": user_id}, {"_id": 0, "id": 1, "name": 1, "email": 1})
        if user and user.get("email"):
            email_re = re.compile(f"^{re.escape(user['email'])}$", re.IGNORECASE)
            booked = await db.event_signups.find_one(
                {"event_id": ev["id"], "$or": [{"email": email_re}, {"ospiti.email": email_re}]}, {"_id": 0, "id": 1})
            if booked:
                return {"key": f"u:{user['id']}", "name": _first_name(user.get("name"))}
    return None


def _pledge_owner(p: dict) -> str:
    return p.get("owner") or (f"u:{p['user_id']}" if p.get("user_id") else "")


async def _pledges_view(ev: dict, me: Optional[dict]) -> dict:
    """Vista della serata. Chi porta o chiede cosa lo vedono solo i partecipanti; gli altri leggono "un partecipante"."""
    pledges = await db.game_pledges.find({"event_id": ev["id"]}, {"_id": 0}).sort("created_at", 1).to_list(400)
    slugs = [p["game_slug"] for p in pledges if p.get("game_slug")]
    games = {g["slug"]: g for g in await db.boardgames.find({"slug": {"$in": slugs}}, _GAME_PUBLIC).to_list(400)}
    key = me["key"] if me else None
    out = []
    for p in pledges:
        likes = p.get("likes") or []
        out.append({
            "id": p["id"],
            "kind": p.get("kind") or "bring",
            "game": games.get(p.get("game_slug")) if p.get("game_slug") else None,
            "category": _primary_category((games.get(p.get("game_slug")) or {}).get("categories")) if p.get("game_slug") else None,
            "free_name": p.get("free_name"),
            "by": (p.get("owner_name") or p.get("user_first_name")) if me else None,
            "requested_by": p.get("requested_by_name") if me else None,
            "mine": bool(key and _pledge_owner(p) == key),
            "likes": len(likes),
            "liked": bool(key and key in likes),
        })
    return {
        "pledges": out,
        "categories": await _game_categories(),
        "can_pledge": not _is_past_date(ev.get("date")),
        "me": {"participant": True, "name": me["name"]} if me else {"participant": False},
    }


async def _require_games_participant(event_id: str, authorization: Optional[str], booking_token: Optional[str]):
    ev = await _games_event(event_id)
    if _is_past_date(ev.get("date")):
        raise HTTPException(status_code=400, detail="La serata è già passata.")
    me = await _games_participant(ev, authorization, booking_token)
    if not me:
        raise HTTPException(status_code=403, detail="Per partecipare devi essere prenotato a questa serata.")
    return ev, me


@api_router.get("/events/{event_id}/games")
async def list_event_games(event_id: str, authorization: Optional[str] = Header(default=None),
                           x_booking_token: Optional[str] = Header(default=None)):
    ev = await _games_event(event_id)
    return await _pledges_view(ev, await _games_participant(ev, authorization, x_booking_token))


@api_router.post("/events/{event_id}/games")
async def add_event_game(event_id: str, body: GamePledgeIn, authorization: Optional[str] = Header(default=None),
                         x_booking_token: Optional[str] = Header(default=None)):
    """Porto io (kind=bring) oppure Cerco qualcuno che lo porti (kind=request)."""
    ev, me = await _require_games_participant(event_id, authorization, x_booking_token)
    free_name = re.sub(r"\s+", " ", (body.free_name or "")).strip() or None
    if not body.game_slug and not free_name:
        raise HTTPException(status_code=400, detail="Scegli un gioco o scrivine il nome.")
    if body.game_slug:
        if not await db.boardgames.find_one({"slug": body.game_slug}, {"_id": 0, "slug": 1}):
            raise HTTPException(status_code=404, detail="Gioco non trovato nel catalogo.")
        free_name = None
    existing = await db.game_pledges.find({"event_id": ev["id"]}, {"_id": 0}).to_list(400)
    same_game = (lambda p: p.get("game_slug") == body.game_slug) if body.game_slug else \
        (lambda p: (p.get("free_name") or "").lower() == free_name.lower())
    mine = [p for p in existing if _pledge_owner(p) == me["key"] and (p.get("kind") or "bring") == body.kind]
    if len(mine) >= MAX_PLEDGES_PER_KIND:
        raise HTTPException(status_code=400, detail=f"Puoi indicare al massimo {MAX_PLEDGES_PER_KIND} giochi.")
    if any(same_game(p) for p in mine):
        raise HTTPException(status_code=400, detail="L'hai già indicato.")
    if body.kind == "request":
        if any(same_game(p) and (p.get("kind") or "bring") == "bring" for p in existing):
            raise HTTPException(status_code=400, detail="Qualcuno lo porta già: mettigli un mi piace!")
        if any(same_game(p) and p.get("kind") == "request" for p in existing):
            raise HTTPException(status_code=400, detail="L'ha già chiesto qualcun altro: aggiungi il tuo mi piace.")
    await db.game_pledges.insert_one({
        "id": str(uuid.uuid4()), "event_id": ev["id"], "kind": body.kind,
        "owner": me["key"], "owner_name": me["name"], "likes": [],
        "game_slug": body.game_slug or None, "free_name": free_name,
        "created_at": datetime.now(timezone.utc).isoformat(),
    })
    return await _pledges_view(ev, me)


@api_router.post("/events/{event_id}/games/{pledge_id}/like")
async def toggle_event_game_like(event_id: str, pledge_id: str, authorization: Optional[str] = Header(default=None),
                                 x_booking_token: Optional[str] = Header(default=None)):
    """Mi piace (o lo toglie) a un gioco portato o richiesto da un altro partecipante."""
    ev, me = await _require_games_participant(event_id, authorization, x_booking_token)
    p = await db.game_pledges.find_one({"id": pledge_id, "event_id": ev["id"]}, {"_id": 0})
    if not p:
        raise HTTPException(status_code=404, detail="Gioco non trovato.")
    if _pledge_owner(p) == me["key"]:
        raise HTTPException(status_code=400, detail="È un tuo gioco.")
    op = "$pull" if me["key"] in (p.get("likes") or []) else "$addToSet"
    await db.game_pledges.update_one({"id": pledge_id}, {op: {"likes": me["key"]}})
    return await _pledges_view(ev, me)


@api_router.post("/events/{event_id}/games/{pledge_id}/bring")
async def bring_requested_game(event_id: str, pledge_id: str, authorization: Optional[str] = Header(default=None),
                               x_booking_token: Optional[str] = Header(default=None)):
    """"Lo porto io" su una richiesta: diventa un gioco portato, con i mi piace che aveva già."""
    ev, me = await _require_games_participant(event_id, authorization, x_booking_token)
    p = await db.game_pledges.find_one({"id": pledge_id, "event_id": ev["id"], "kind": "request"}, {"_id": 0})
    if not p:
        raise HTTPException(status_code=404, detail="Richiesta non trovata: forse qualcuno l'ha già presa.")
    mine = await db.game_pledges.count_documents({"event_id": ev["id"], "owner": me["key"], "kind": {"$ne": "request"}})
    if mine >= MAX_PLEDGES_PER_KIND:
        raise HTTPException(status_code=400, detail=f"Porti già {MAX_PLEDGES_PER_KIND} giochi.")
    likes = [k for k in (p.get("likes") or []) if k != me["key"]]
    if _pledge_owner(p) != me["key"]:
        likes = list(dict.fromkeys(likes + [_pledge_owner(p)]))  # chi l'aveva chiesto lo vuole: conta come mi piace
    res = await db.game_pledges.update_one(
        {"id": pledge_id, "kind": "request"},
        {"$set": {"kind": "bring", "owner": me["key"], "owner_name": me["name"], "likes": likes,
                  "requested_by_name": p.get("owner_name") if _pledge_owner(p) != me["key"] else None}},
    )
    if res.modified_count == 0:
        raise HTTPException(status_code=409, detail="Qualcuno l'ha appena preso.")
    return await _pledges_view(ev, me)


@api_router.delete("/events/{event_id}/games/{pledge_id}")
async def remove_event_game(event_id: str, pledge_id: str, authorization: Optional[str] = Header(default=None),
                            x_booking_token: Optional[str] = Header(default=None)):
    ev, me = await _require_games_participant(event_id, authorization, x_booking_token)
    p = await db.game_pledges.find_one({"id": pledge_id, "event_id": ev["id"]}, {"_id": 0})
    if not p or _pledge_owner(p) != me["key"]:
        raise HTTPException(status_code=404, detail="Gioco non trovato tra i tuoi.")
    await db.game_pledges.delete_one({"id": pledge_id})
    return await _pledges_view(ev, me)


# ----- Ludoteca: il catalogo dei giochi per categoria, la scheda di ogni gioco e le recensioni -----
# Le categorie arrivano da TramaRoll (stesse file della pagina /giochi-da-tavolo). Per raggruppare i giochi di una
# serata si usa la prima categoria "di genere" del gioco; quelle per durata, numero di giocatori o premi vengono dopo.
DEFAULT_GAME_CATEGORIES = [
    {"slug": "premiati", "title": "Premiati allo Spiel des Jahres"}, {"slug": "cooperativi", "title": "Cooperativi"},
    {"slug": "party", "title": "Party game"}, {"slug": "gestionali", "title": "Gestionali"},
    {"slug": "in-due", "title": "Per due giocatori"}, {"slug": "veloci", "title": "Veloci, fino a 30 minuti"},
    {"slug": "carte", "title": "Giochi di carte"}, {"slug": "astratti", "title": "Astratti"},
    {"slug": "classici", "title": "Classici di famiglia"},
]
PRIMARY_CATEGORY_ORDER = ["cooperativi", "party", "gestionali", "carte", "astratti", "classici", "veloci", "in-due", "premiati"]
MAX_REVIEW_LEN = 2000


async def _game_categories() -> list:
    doc = await db.app_meta.find_one({"_id": "boardgame_categories"}, {"_id": 0, "items": 1})
    return (doc or {}).get("items") or DEFAULT_GAME_CATEGORIES


def _primary_category(cats: Optional[list]) -> Optional[str]:
    for slug in PRIMARY_CATEGORY_ORDER:
        if slug in (cats or []):
            return slug
    return (cats or [None])[0]


async def _ratings_for(slugs: list) -> dict:
    """Media e numero delle recensioni per ogni gioco."""
    if not slugs:
        return {}
    rows = await db.game_reviews.aggregate([
        {"$match": {"game_slug": {"$in": slugs}}},
        {"$group": {"_id": "$game_slug", "avg": {"$avg": "$rating"}, "count": {"$sum": 1}}},
    ]).to_list(len(slugs) + 1)
    return {r["_id"]: {"avg": round(r["avg"], 1), "count": r["count"]} for r in rows}


async def _with_ratings(games: list) -> list:
    ratings = await _ratings_for([g["slug"] for g in games])
    for g in games:
        g["rating"] = ratings.get(g["slug"])
    return games


def _catalog_query(category: Optional[str], players: Optional[int], time: Optional[str], q: Optional[str]) -> dict:
    query: dict = {}
    if category:
        query["categories"] = category
    if players:
        query["$and"] = [{"$or": [{"players_min": None}, {"players_min": {"$lte": players}}]},
                         {"$or": [{"players_max": None}, {"players_max": {"$gte": players}}]},
                         {"$or": [{"players_min": {"$ne": None}}, {"players_max": {"$ne": None}}]}]
    if time == "short":
        query["playtime_min"] = {"$lte": 30}
    elif time == "medium":
        query["playtime_min"] = {"$gt": 30, "$lte": 60}
    elif time == "long":
        query["playtime_min"] = {"$gt": 60}
    needle = _search_text(q or "")[:60]
    if len(needle) >= 2:
        query["search_text"] = {"$regex": re.escape(needle)}
    return query


@api_router.get("/boardgames")
async def list_boardgames(category: Optional[str] = None, players: Optional[int] = None, time: Optional[str] = None,
                          q: Optional[str] = None, limit: int = 48, offset: int = 0):
    """Catalogo filtrabile: categoria, numero di giocatori, durata (short/medium/long), testo."""
    limit = max(1, min(limit, 96))
    offset = max(0, offset)
    query = _catalog_query(category, players if players and 1 <= players <= 20 else None, time, q)
    if q and len(_search_text(q)) >= 2:  # con la ricerca a parole, anche fuori ordine e con errori di battitura
        found = await _find_games(q, 200)
        query.pop("search_text", None)
        query["slug"] = {"$in": [g["slug"] for g in found]}
    total = await db.boardgames.count_documents(query)
    games = await db.boardgames.find(query, _GAME_PUBLIC).sort([("popularity", -1), ("title", 1)]).skip(offset).limit(limit).to_list(limit)
    return {"total": total, "games": await _with_ratings(games)}


@api_router.get("/boardgames/rows")
async def boardgame_rows(per_row: int = 12):
    """Le file della ludoteca: per ogni categoria i giochi più conosciuti e quanti sono in tutto."""
    per_row = max(4, min(per_row, 24))
    rows = []
    for c in await _game_categories():
        total = await db.boardgames.count_documents({"categories": c["slug"]})
        if not total:
            continue
        games = await db.boardgames.find({"categories": c["slug"]}, _GAME_PUBLIC).sort("popularity", -1).limit(per_row).to_list(per_row)
        rows.append({**c, "total": total, "games": await _with_ratings(games)})
    reviewed = await db.game_reviews.aggregate([
        {"$group": {"_id": "$game_slug", "last": {"$max": "$created_at"}}}, {"$sort": {"last": -1}}, {"$limit": per_row},
    ]).to_list(per_row)
    if reviewed:
        slugs = [r["_id"] for r in reviewed]
        found = {g["slug"]: g for g in await db.boardgames.find({"slug": {"$in": slugs}}, _GAME_PUBLIC).to_list(per_row)}
        games = [found[s] for s in slugs if s in found]
        rows.insert(0, {"slug": "recensiti", "title": "Recensiti di recente", "total": len(games), "games": await _with_ratings(games)})
    return {"rows": rows, "total": await db.boardgames.count_documents({}), "categories": await _game_categories()}


async def _review_identity(authorization: Optional[str], booking_tokens: Optional[str]) -> dict:
    """Chi scrive: l'account (se ha fatto l'accesso) e le prenotazioni conosciute dal browser."""
    user = None
    user_id = _optional_user_id(authorization)
    if user_id:
        user = await db.users.find_one({"id": user_id}, {"_id": 0, "id": 1, "name": 1, "email": 1})
    tokens = [t.strip() for t in (booking_tokens or "").split(",") if t.strip()][:30]
    return {"user": user, "tokens": tokens}


async def _review_verification(game_slug: str, ident: dict) -> Optional[str]:
    """Recensione verificata: chi è socio tesserato, o chi era prenotato a una serata in cui il gioco è arrivato."""
    user = ident.get("user")
    if user and user.get("email"):
        email_re = re.compile(f"^{re.escape(user['email'])}$", re.IGNORECASE)
        if await db.members.find_one({"email": email_re}, {"_id": 0, "email": 1}):
            return "socio"
    pledged_events = await db.game_pledges.distinct("event_id", {"game_slug": game_slug, "kind": {"$ne": "request"}})
    if not pledged_events:
        return None
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    played = await db.events.distinct("id", {"id": {"$in": pledged_events}, "date": {"$lte": today}})
    if not played:
        return None
    or_conditions = []
    if ident.get("tokens"):
        or_conditions.append({"cancel_token": {"$in": ident["tokens"]}})
    if user and user.get("email"):
        email_re = re.compile(f"^{re.escape(user['email'])}$", re.IGNORECASE)
        or_conditions += [{"email": email_re}, {"ospiti.email": email_re}]
    if or_conditions and await db.event_signups.find_one({"event_id": {"$in": played}, "$or": or_conditions}, {"_id": 0, "id": 1}):
        return "giocato"
    return None


def _review_public(r: dict, me_user_id: Optional[str], my_tokens: list) -> dict:
    return {
        "id": r["id"], "rating": r["rating"], "text": r.get("text") or "", "author": r.get("author_name") or "Anonimo",
        "verified": r.get("verified"), "created_at": r.get("created_at"),
        "mine": bool((me_user_id and r.get("user_id") == me_user_id) or (r.get("edit_token") and r["edit_token"] in my_tokens)),
    }


@api_router.get("/boardgames/{slug}")
async def get_boardgame(slug: str, authorization: Optional[str] = Header(default=None),
                        x_review_tokens: Optional[str] = Header(default=None)):
    """Scheda del gioco: dati, categorie, recensioni e serate in cui è arrivato."""
    game = await db.boardgames.find_one({"slug": slug}, {**_GAME_PUBLIC, "designers": 1, "tags": 1, "awards": 1})
    if not game:
        raise HTTPException(status_code=404, detail="Gioco non trovato")
    cats = {c["slug"]: c["title"] for c in await _game_categories()}
    game["category_titles"] = [cats[c] for c in game.get("categories") or [] if c in cats]
    me = _optional_user_id(authorization)
    mine_tokens = [t.strip() for t in (x_review_tokens or "").split(",") if t.strip()][:50]
    reviews = await db.game_reviews.find({"game_slug": slug}, {"_id": 0}).sort("created_at", -1).to_list(200)
    game["rating"] = (await _ratings_for([slug])).get(slug)
    game["reviews"] = [_review_public(r, me, mine_tokens) for r in reviews]
    event_ids = await db.game_pledges.distinct("event_id", {"game_slug": slug, "kind": {"$ne": "request"}})
    events = await db.events.find({"id": {"$in": event_ids}, "is_draft": {"$ne": True}},
                                  {"_id": 0, "id": 1, "slug": 1, "title": 1, "date": 1}).sort("date", -1).to_list(20)
    game["evenings"] = events
    return game


class GameReviewIn(PrivacyFields):
    rating: int = Field(ge=1, le=5)
    text: str = Field(default="", max_length=MAX_REVIEW_LEN)
    author_name: Optional[str] = Field(default=None, max_length=60)


@api_router.post("/boardgames/{slug}/reviews", dependencies=[Depends(verify_recaptcha("game_review"))])
async def add_boardgame_review(slug: str, body: GameReviewIn, authorization: Optional[str] = Header(default=None),
                               x_booking_tokens: Optional[str] = Header(default=None)):
    """Recensione aperta a tutti. Con l'account se ne tiene una per gioco (riscriverla la aggiorna); senza account si
    indica un nome e si riceve un codice, salvato nel browser, per poterla togliere."""
    if not await db.boardgames.find_one({"slug": slug}, {"_id": 0, "slug": 1}):
        raise HTTPException(status_code=404, detail="Gioco non trovato")
    if not body.privacy_accepted:
        raise HTTPException(status_code=400, detail="Per pubblicare la recensione devi accettare l'informativa sulla privacy.")
    _stamp_privacy(body)
    ident = await _review_identity(authorization, x_booking_tokens)
    user = ident["user"]
    name = re.sub(r"\s+", " ", (body.author_name or "")).strip()
    if user:
        parts = (user.get("name") or "").strip().split(" ")
        name = (parts[0] + (f" {parts[1][0]}." if len(parts) > 1 and parts[1] else "")) if parts and parts[0] else "Socio"
    elif len(name) < 2:
        raise HTTPException(status_code=400, detail="Scrivi il tuo nome (bastano nome e iniziale del cognome).")
    text = re.sub(r"\n{3,}", "\n\n", (body.text or "").strip())
    verified = await _review_verification(slug, ident)
    now = datetime.now(timezone.utc).isoformat()
    doc = {"game_slug": slug, "rating": body.rating, "text": text, "author_name": name[:60], "verified": verified,
           "privacy_accepted": True, "privacy_version": body.privacy_version, "updated_at": now}
    if user:
        existing = await db.game_reviews.find_one({"game_slug": slug, "user_id": user["id"]}, {"_id": 0, "id": 1})
        if existing:
            await db.game_reviews.update_one({"id": existing["id"]}, {"$set": doc})
            return {"id": existing["id"], "updated": True}
        doc.update({"id": str(uuid.uuid4()), "user_id": user["id"], "created_at": now})
        await db.game_reviews.insert_one(dict(doc))
        return {"id": doc["id"], "updated": False}
    doc.update({"id": str(uuid.uuid4()), "edit_token": secrets.token_urlsafe(24), "created_at": now})
    await db.game_reviews.insert_one(dict(doc))
    return {"id": doc["id"], "updated": False, "edit_token": doc["edit_token"]}


@api_router.delete("/boardgames/{slug}/reviews/{review_id}")
async def delete_boardgame_review(slug: str, review_id: str, authorization: Optional[str] = Header(default=None),
                                  x_review_token: Optional[str] = Header(default=None)):
    r = await db.game_reviews.find_one({"id": review_id, "game_slug": slug}, {"_id": 0, "user_id": 1, "edit_token": 1})
    me = _optional_user_id(authorization)
    if not r or not ((me and r.get("user_id") == me) or (x_review_token and r.get("edit_token") == x_review_token)):
        raise HTTPException(status_code=404, detail="Recensione non trovata tra le tue.")
    await db.game_reviews.delete_one({"id": review_id})
    return {"ok": True}


@api_router.get("/admin/game-reviews", dependencies=[Depends(require_admin)])
async def admin_list_game_reviews(limit: int = 100):
    reviews = await db.game_reviews.find({}, {"_id": 0, "edit_token": 0}).sort("created_at", -1).to_list(max(1, min(limit, 500)))
    titles = {g["slug"]: g["title"] for g in await db.boardgames.find(
        {"slug": {"$in": list({r["game_slug"] for r in reviews})}}, {"_id": 0, "slug": 1, "title": 1}).to_list(500)}
    for r in reviews:
        r["game_title"] = titles.get(r["game_slug"], r["game_slug"])
    return reviews


@api_router.delete("/admin/game-reviews/{review_id}", dependencies=[Depends(require_admin)])
async def admin_delete_game_review(review_id: str):
    res = await db.game_reviews.delete_one({"id": review_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Recensione non trovata")
    return {"ok": True}


# ----- Giochi che non sono nel catalogo: li aggiunge chi li porta, l'admin li sistema -----
# Un gioco aggiunto da un socio entra subito (status "provisional", etichetta "Nuovo"): ha scheda, recensioni e si
# può portare alle serate. Dall'admin si unisce a un gioco del catalogo, si tiene ("approved") o si propone su TramaRoll.
# Gli slug iniziano con "tv-": le importazioni da TramaRoll non li toccano mai.
TRAMAROLL_SITE = "https://trama-roll.vercel.app"


class LocalGameIn(BaseModel):
    title: str = Field(min_length=2, max_length=120)
    players_min: Optional[int] = Field(default=None, ge=1, le=100)
    players_max: Optional[int] = Field(default=None, ge=1, le=100)
    playtime_min: Optional[int] = Field(default=None, ge=1, le=10000)
    playtime_max: Optional[int] = Field(default=None, ge=1, le=10000)
    image_data: Optional[str] = Field(default=None, max_length=8_000_000)
    # dati presi da Wikidata scegliendo il gioco dall'elenco (ricerca nel catalogo)
    year: Optional[int] = Field(default=None, ge=1000, le=2100)
    age_min: Optional[int] = Field(default=None, ge=0, le=99)
    designers: List[str] = Field(default_factory=list, max_length=6)
    cover_url: Optional[str] = Field(default=None, max_length=600)
    cover_credit: Optional[str] = Field(default=None, max_length=300)
    wikidata_id: Optional[str] = Field(default=None, pattern=r"^Q\d{1,12}$")

    @field_validator("cover_url")
    @classmethod
    def _only_commons(cls, v):
        # solo foto di Wikimedia Commons: il modulo pubblico non deve salvare indirizzi qualsiasi
        if v and not v.startswith(("https://commons.wikimedia.org/wiki/Special:FilePath/", "https://upload.wikimedia.org/")):
            raise ValueError("Foto non valida")
        return v or None


async def _game_adder(authorization: Optional[str], booking_tokens: Optional[str]) -> Optional[str]:
    """Può aggiungere un gioco chi ha un account o chi è prenotato a una serata giochi non ancora passata."""
    user_id = _optional_user_id(authorization)
    if user_id and await db.users.find_one({"id": user_id}, {"_id": 0, "id": 1}):
        return f"u:{user_id}"
    tokens = [t.strip() for t in (booking_tokens or "").split(",") if t.strip()][:30]
    if tokens:
        today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        games_events = await db.events.distinct("id", {"category": GAMES_CATEGORY, "date": {"$gte": today}})
        s = await db.event_signups.find_one({"cancel_token": {"$in": tokens}, "event_id": {"$in": games_events}}, {"_id": 0, "id": 1})
        if s:
            return f"s:{s['id']}"
    return None


async def _same_title_game(text: str) -> Optional[dict]:
    candidates = await db.boardgames.find(
        {"search_text": {"$regex": rf"(^| ){re.escape(text)}"}}, {**_GAME_PUBLIC, "alt_titles": 1, "original_title": 1},
    ).to_list(100)
    for g in candidates:
        names = [g.get("title"), g.get("original_title"), *(g.get("alt_titles") or [])]
        if any(n and _search_text(n) == text for n in names):
            g.pop("alt_titles", None)
            g.pop("original_title", None)
            return g
    return None


@api_router.post("/boardgames", dependencies=[Depends(verify_recaptcha("add_game"))])
async def add_local_boardgame(body: LocalGameIn, authorization: Optional[str] = Header(default=None),
                              x_booking_tokens: Optional[str] = Header(default=None)):
    adder = await _game_adder(authorization, x_booking_tokens)
    if not adder:
        raise HTTPException(status_code=403, detail="Per aggiungere un gioco accedi o prenotati a una serata.")
    title = re.sub(r"\s+", " ", body.title).strip()
    text = _search_text(title)
    if len(text) < 2:
        raise HTTPException(status_code=400, detail="Scrivi il nome del gioco.")
    # Se c'è già (stesso titolo o titolo alternativo), si usa quello: niente doppioni
    existing = await _same_title_game(text)
    if existing:
        return {"game": existing, "existing": True}
    pmin, pmax = body.players_min, body.players_max
    if pmin and pmax and pmin > pmax:
        pmin, pmax = pmax, pmin
    cover, credit = None, None
    if body.image_data:
        if not body.image_data.startswith("data:image/"):
            raise HTTPException(status_code=400, detail="La foto non è un'immagine.")
        cover = await _upload_to_cloudinary(body.image_data, folder="tramaviva/boardgames-soci")
    elif body.cover_url:
        # la foto di Wikimedia Commons si ricopia su Cloudinary; se non si può, si usa quella di Commons
        cover = await _upload_to_cloudinary(body.cover_url, folder="tramaviva/boardgames-soci") or body.cover_url
        credit = (body.cover_credit or "Wikimedia Commons").strip()[:300]
    base = make_slug(title)[:60].strip("-") or "gioco"
    slug = f"tv-{base}"
    while await db.boardgames.find_one({"slug": slug}, {"_id": 0, "slug": 1}):
        slug = f"tv-{base}-{secrets.token_hex(2)}"
    now = datetime.now(timezone.utc).isoformat()
    doc = {
        "slug": slug, "title": title, "alt_titles": [], "search_text": text, "source": "local", "status": "provisional",
        "players_min": pmin, "players_max": pmax, "playtime_min": body.playtime_min, "playtime_max": body.playtime_max,
        "categories": [], "popularity": 0, "cover_cdn": cover, "added_by": adder, "created_at": now, "updated_at": now,
        "year": body.year, "age_min": body.age_min, "designers": [d.strip()[:80] for d in body.designers if d.strip()],
        "cover_credit": credit, "wikidata_id": body.wikidata_id,
    }
    await db.boardgames.insert_one(dict(doc))
    return {"game": {k: doc.get(k) for k in _GAME_PUBLIC if k != "_id"}, "existing": False}


# ---- Admin: giochi da sistemare ----
class GameMergeIn(BaseModel):
    into: str = Field(min_length=1, max_length=200)


class FreeNameLinkIn(BaseModel):
    free_name: str = Field(min_length=1, max_length=80)
    into: Optional[str] = Field(default=None, max_length=200)  # se manca, si crea un gioco con quel nome


class LocalGameEditIn(BaseModel):
    title: str = Field(min_length=2, max_length=120)
    players_min: Optional[int] = Field(default=None, ge=1, le=100)
    players_max: Optional[int] = Field(default=None, ge=1, le=100)
    playtime_min: Optional[int] = Field(default=None, ge=1, le=10000)
    playtime_max: Optional[int] = Field(default=None, ge=1, le=10000)
    categories: List[str] = Field(default_factory=list, max_length=20)


@api_router.get("/admin/boardgames/pending", dependencies=[Depends(require_admin)])
async def admin_pending_boardgames():
    """Giochi aggiunti dai soci da controllare e nomi scritti a mano nelle serate, con i giochi del catalogo simili."""
    from urllib.parse import quote
    projection = {**_GAME_PUBLIC, "search_text": 1, "popularity": 1, "source": 1}
    catalog = await db.boardgames.find({"source": {"$ne": "local"}}, projection).to_list(5000)
    pledge_counts = {r["_id"]: r["n"] for r in await db.game_pledges.aggregate(
        [{"$match": {"game_slug": {"$ne": None}}}, {"$group": {"_id": "$game_slug", "n": {"$sum": 1}}}]).to_list(5000)}
    review_counts = {r["_id"]: r["n"] for r in await db.game_reviews.aggregate(
        [{"$group": {"_id": "$game_slug", "n": {"$sum": 1}}}]).to_list(5000)}

    def suggestions(text: str) -> list:
        return [{"slug": d["slug"], "title": d["title"], "year": d.get("year"), "cover_cdn": d.get("cover_cdn")}
                for d in _similar_titles(text, catalog, n=3, cutoff=0.6)]

    provisional = await db.boardgames.find({"status": "provisional"}, projection).sort("created_at", -1).to_list(500)
    games = [{
        **{k: g.get(k) for k in ("slug", "title", "players_min", "players_max", "playtime_min", "playtime_max", "cover_cdn")},
        "pledges": pledge_counts.get(g["slug"], 0), "reviews": review_counts.get(g["slug"], 0),
        "suggestions": suggestions(g["search_text"]),
        "tramaroll_propose_url": f"{TRAMAROLL_SITE}/proponi?tipo=boardgame&q={quote(g['title'])}",
    } for g in provisional]
    free = await db.game_pledges.aggregate([
        {"$match": {"game_slug": None, "free_name": {"$ne": None}}},
        {"$group": {"_id": {"$toLower": "$free_name"}, "name": {"$first": "$free_name"}, "n": {"$sum": 1}}},
        {"$sort": {"n": -1}},
    ]).to_list(500)
    free_names = [{"name": f["name"], "pledges": f["n"], "suggestions": suggestions(_search_text(f["name"]))} for f in free]
    return {"games": games, "free_names": free_names}


async def _move_game_refs(src: str, dst: str):
    """Sposta su un altro gioco tutto quello che riguarda il primo: giochi portati alle serate e recensioni."""
    await db.game_pledges.update_many({"game_slug": src}, {"$set": {"game_slug": dst}})
    async for r in db.game_reviews.find({"game_slug": src}, {"_id": 0, "id": 1, "user_id": 1}):
        dup = r.get("user_id") and await db.game_reviews.find_one({"game_slug": dst, "user_id": r["user_id"]}, {"_id": 0, "id": 1})
        if dup:  # chi aveva già recensito il gioco giusto tiene quella recensione
            await db.game_reviews.delete_one({"id": r["id"]})
        else:
            await db.game_reviews.update_one({"id": r["id"]}, {"$set": {"game_slug": dst}})


@api_router.post("/admin/boardgames/{slug}/merge", dependencies=[Depends(require_admin)])
async def admin_merge_boardgame(slug: str, body: GameMergeIn):
    """"È questo": il gioco aggiunto da un socio era già nel catalogo. Serate e recensioni passano su quello giusto."""
    if slug == body.into:
        raise HTTPException(status_code=400, detail="Scegli un gioco diverso.")
    src = await db.boardgames.find_one({"slug": slug}, {"_id": 0, "source": 1})
    if not src or src.get("source") != "local":
        raise HTTPException(status_code=404, detail="Si possono unire solo i giochi aggiunti sul sito.")
    if not await db.boardgames.find_one({"slug": body.into}, {"_id": 0, "slug": 1}):
        raise HTTPException(status_code=404, detail="Gioco di destinazione non trovato.")
    await _move_game_refs(slug, body.into)
    await db.boardgames.delete_one({"slug": slug})
    return {"ok": True, "into": body.into}


@api_router.post("/admin/boardgames/{slug}/approve", dependencies=[Depends(require_admin)])
async def admin_approve_boardgame(slug: str):
    """"Va bene così": il gioco resta nel catalogo del sito, senza l'etichetta Nuovo."""
    res = await db.boardgames.update_one({"slug": slug, "source": "local"}, {"$set": {"status": "approved"}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Gioco non trovato tra quelli aggiunti sul sito.")
    return {"ok": True}


@api_router.put("/admin/boardgames/{slug}", dependencies=[Depends(require_admin)])
async def admin_edit_local_boardgame(slug: str, body: LocalGameEditIn):
    title = re.sub(r"\s+", " ", body.title).strip()
    cats = {c["slug"] for c in await _game_categories()}
    res = await db.boardgames.update_one({"slug": slug, "source": "local"}, {"$set": {
        "title": title, "search_text": _search_text(title), "players_min": body.players_min, "players_max": body.players_max,
        "playtime_min": body.playtime_min, "playtime_max": body.playtime_max,
        "categories": [c for c in body.categories if c in cats], "updated_at": datetime.now(timezone.utc).isoformat(),
    }})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Si modificano qui solo i giochi aggiunti sul sito.")
    return {"ok": True}


@api_router.delete("/admin/boardgames/{slug}", dependencies=[Depends(require_admin)])
async def admin_delete_local_boardgame(slug: str):
    """Toglie un gioco aggiunto per sbaglio. Nelle serate resta come nome scritto a mano."""
    g = await db.boardgames.find_one({"slug": slug, "source": "local"}, {"_id": 0, "title": 1})
    if not g:
        raise HTTPException(status_code=404, detail="Si tolgono qui solo i giochi aggiunti sul sito.")
    await db.game_pledges.update_many({"game_slug": slug}, {"$set": {"game_slug": None, "free_name": g["title"]}})
    await db.game_reviews.delete_many({"game_slug": slug})
    await db.boardgames.delete_one({"slug": slug})
    return {"ok": True}


@api_router.post("/admin/boardgames/free-names/link", dependencies=[Depends(require_admin)])
async def admin_link_free_name(body: FreeNameLinkIn):
    """Un nome scritto a mano in una serata diventa un gioco: uno del catalogo, oppure uno nuovo con quel nome."""
    name_re = re.compile(f"^{re.escape(body.free_name.strip())}$", re.IGNORECASE)
    target = body.into
    if target:
        if not await db.boardgames.find_one({"slug": target}, {"_id": 0, "slug": 1}):
            raise HTTPException(status_code=404, detail="Gioco non trovato.")
    else:
        first = await db.game_pledges.find_one({"game_slug": None, "free_name": name_re}, {"_id": 0, "free_name": 1})
        title = re.sub(r"\s+", " ", (first or {}).get("free_name") or body.free_name).strip()
        existing = await _same_title_game(_search_text(title))
        if existing:
            target = existing["slug"]
        else:
            base = make_slug(title)[:60].strip("-") or "gioco"
            target = f"tv-{base}"
            while await db.boardgames.find_one({"slug": target}, {"_id": 0, "slug": 1}):
                target = f"tv-{base}-{secrets.token_hex(2)}"
            now = datetime.now(timezone.utc).isoformat()
            await db.boardgames.insert_one({"slug": target, "title": title, "alt_titles": [], "search_text": _search_text(title),
                                            "source": "local", "status": "approved", "categories": [], "popularity": 0,
                                            "created_at": now, "updated_at": now})
    res = await db.game_pledges.update_many({"game_slug": None, "free_name": name_re}, {"$set": {"game_slug": target, "free_name": None}})
    return {"ok": True, "into": target, "updated": res.modified_count}


# ========== CINEFORUM PER SERATA: catalogo dei film (cineteca), proposte e like dei prenotati ==========
# Come le serate giochi: si fissa la serata (categoria "Cineforum"), chi è prenotato propone un film (uno a testa)
# e mette like a quelli degli altri. Il voto si chiude 2 giorni prima: vince il film con più like (in caso di
# parità sceglie l'admin) e diventa il film "in visione" del Cineforum, collegato alla serata.
# La cineteca riunisce i film già visti, quelli proposti nei voti mensili e quelli aggiunti dai soci.
CINE_CATEGORY = "Cineforum"
CINE_VOTE_CLOSE_HOURS = 48
# Il voto per serata parte da gennaio 2027: le serate prima di questa data usano ancora il voto mensile, così per lo
# stesso film non ci sono mai due votazioni aperte (tenere allineato a frontend/src/lib/films.js).
CINE_EVENING_VOTE_FROM = "2027-01-01"


def _uses_monthly_vote(ev: dict) -> bool:
    return str(ev.get("date", ""))[:10] < CINE_EVENING_VOTE_FROM


MAX_MOVIE_PICKS_PER_PERSON = 1


def _rome_offset(dt_utc: datetime) -> timedelta:
    """Fuso orario italiano senza dipendenze: ora legale dall'ultima domenica di marzo all'ultima di ottobre (01:00 UTC)."""
    def last_sunday(year, month):
        d = datetime(year, month + 1, 1, tzinfo=timezone.utc) - timedelta(days=1)
        return d - timedelta(days=(d.weekday() + 1) % 7)
    y = dt_utc.year
    start = last_sunday(y, 3).replace(hour=1)
    end = last_sunday(y, 10).replace(hour=1)
    return timedelta(hours=2 if start <= dt_utc < end else 1)


def _event_start_utc(ev: dict) -> Optional[datetime]:
    try:
        d = datetime.strptime(str(ev.get("date", ""))[:10], "%Y-%m-%d")
    except ValueError:
        return None
    hh, mm = 21, 0
    m = re.match(r"^(\d{1,2})[:.](\d{2})", str(ev.get("time") or ""))
    if m:
        hh, mm = int(m.group(1)), int(m.group(2))
    local = d.replace(hour=min(hh, 23), minute=min(mm, 59), tzinfo=timezone.utc)
    return local - _rome_offset(local)


def _vote_deadline(ev: dict) -> Optional[datetime]:
    start = _event_start_utc(ev)
    return start - timedelta(hours=CINE_VOTE_CLOSE_HOURS) if start else None


class MovieIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    director: str = Field(default="", max_length=120)
    year: Optional[int] = Field(default=None, ge=1880, le=2100)
    genre: Optional[str] = Field(default=None, max_length=60)
    cover_url: Optional[str] = Field(default=None, max_length=600)
    description: Optional[str] = Field(default=None, max_length=3000)
    trailer_url: Optional[str] = Field(default=None, max_length=600)
    discussion_topics: Optional[str] = Field(default=None, max_length=1000)

    @field_validator("cover_url", "trailer_url")
    @classmethod
    def _urls(cls, v):
        return _clean_http_url(v)


_MOVIE_PUBLIC = {"_id": 0, "slug": 1, "title": 1, "director": 1, "year": 1, "genre": 1, "cover_url": 1, "status": 1,
                 "watched": 1, "screening_month": 1, "proposals_count": 1}


def _movie_key(title: str) -> str:
    return _search_text(title)


async def _new_movie_slug(title: str, year: Optional[int] = None) -> str:
    base = (make_slug(title)[:60].strip("-") or "film") + (f"-{year}" if year else "")
    slug = base
    while await db.movies.find_one({"slug": slug}, {"_id": 0, "slug": 1}):
        slug = f"{base}-{secrets.token_hex(2)}"
    return slug


async def _sync_movies(force: bool = False):
    """Porta nella cineteca i film del Cineforum e le proposte dei voti mensili (senza doppioni, per titolo).
    Si ripete al massimo ogni 5 minuti: così i film aggiunti dall'admin o proposti nel voto mensile compaiono da soli."""
    meta = await db.app_meta.find_one({"_id": "movies_synced"}, {"_id": 0, "at": 1})
    now = datetime.now(timezone.utc)
    if not force and meta and meta.get("at") and now - datetime.fromisoformat(meta["at"]) < timedelta(minutes=5):
        return
    await db.app_meta.update_one({"_id": "movies_synced"}, {"$set": {"at": now.isoformat()}}, upsert=True)
    films = await db.films.find({}, {"_id": 0}).to_list(2000)
    proposals = await db.film_proposals.find({}, {"_id": 0, "title": 1, "director": 1, "cover_url": 1, "genre": 1,
                                                  "description": 1, "trailer_url": 1, "discussion_topics": 1}).to_list(5000)
    counts: dict = {}
    for p in proposals:
        k = _movie_key(p.get("title") or "")
        if k:
            counts[k] = counts.get(k, 0) + 1
    existing = {m["key"]: m for m in await db.movies.find({}, {"_id": 0, "key": 1, "slug": 1}).to_list(10000) if m.get("key")}
    sources = [(f, "cineforum") for f in films] + [(p, "proposta") for p in proposals]
    seen_watched = set()
    for item, source in sources:
        title = (item.get("title") or "").strip()
        k = _movie_key(title)
        if not k:
            continue
        fields = {f: item.get(f) for f in ("director", "cover_url", "genre", "description", "trailer_url", "discussion_topics", "year") if item.get(f)}
        set_always = {"proposals_count": counts.get(k, 0)}
        if source == "cineforum":
            seen_watched.add(k)
            set_always.update({"film_id": item.get("id"), "watched": item.get("status") in ("concluso", "in_visione"),
                               "film_status": item.get("status"), "screening_month": item.get("screening_month")})
        if k in existing:
            update = {"$set": set_always}
            if fields:  # completa solo i dati che mancano
                current = await db.movies.find_one({"key": k}, {"_id": 0})
                missing = {f: v for f, v in fields.items() if not current.get(f)}
                if source == "cineforum":
                    missing = {**missing, **fields}  # la scheda del Cineforum ha la precedenza
                update["$set"].update(missing)
            await db.movies.update_one({"key": k}, update)
        else:
            slug = await _new_movie_slug(title, item.get("year"))
            doc = {"slug": slug, "key": k, "title": title, "search_text": _search_text(title, item.get("director")),
                   "source": source, "status": "approved", "watched": False, "created_at": now.isoformat(), **fields, **set_always}
            await db.movies.insert_one(doc)
            existing[k] = doc
    await db.movies.create_index("slug", unique=True)


async def _find_movies(q: str, limit: int) -> list:
    needle = _search_text(q)[:60]
    if len(needle) < 2:
        return []
    projection = {**_MOVIE_PUBLIC, "search_text": 1}
    words = needle.split()[:6]
    docs = await db.movies.find({"$and": [{"search_text": {"$regex": rf"(^| ){re.escape(w)}"}} for w in words]}, projection).to_list(200)
    if not docs:
        docs = await db.movies.find({"search_text": {"$regex": re.escape(needle)}}, projection).to_list(200)
    if not docs and len(needle) >= 3:
        docs = _similar_titles(needle, await db.movies.find({}, projection).to_list(5000), n=limit)
    docs.sort(key=lambda m: (0 if m["search_text"].startswith(needle) else 1, -(m.get("proposals_count") or 0)))
    for m in docs:
        m.pop("search_text", None)
    return docs[:limit]


@api_router.get("/movies/search")
async def search_movies(q: str = "", limit: int = 8):
    await _sync_movies()
    return await _find_movies(q, max(1, min(limit, 20)))


@api_router.get("/movies")
async def list_movies(kind: str = "tutti", genre: Optional[str] = None, q: Optional[str] = None, limit: int = 48, offset: int = 0):
    """Cineteca: tutti i film, quelli visti al Cineforum o quelli proposti dai soci; per genere e con la ricerca."""
    await _sync_movies()
    query: dict = {}
    if kind == "visti":
        query["watched"] = True
    elif kind == "proposti":
        query["watched"] = {"$ne": True}
    if genre:
        query["genre"] = genre
    if q and len(_search_text(q)) >= 2:
        query["slug"] = {"$in": [m["slug"] for m in await _find_movies(q, 200)]}
    limit = max(1, min(limit, 96))
    total = await db.movies.count_documents(query)
    movies = await db.movies.find(query, _MOVIE_PUBLIC).sort([("watched", -1), ("proposals_count", -1), ("title", 1)]).skip(max(0, offset)).limit(limit).to_list(limit)
    genres = sorted(g for g in await db.movies.distinct("genre") if g)
    return {"total": total, "movies": movies, "genres": genres,
            "counts": {"tutti": await db.movies.count_documents({}), "visti": await db.movies.count_documents({"watched": True})}}


@api_router.get("/movies/rows")
async def movie_rows(per_row: int = 18):
    """Le file della cineteca, come quelle della ludoteca: una per ogni genere (i più numerosi prima),
    poi i film ancora senza genere."""
    await _sync_movies()
    per_row = max(4, min(per_row, 48))
    movies = await db.movies.find({}, _MOVIE_PUBLIC).sort([("watched", -1), ("proposals_count", -1), ("title", 1)]).to_list(3000)
    by_genre: Dict[str, list] = {}
    for m in movies:
        by_genre.setdefault(m.get("genre") or "", []).append(m)
    rows = [{"slug": g, "genre": g, "title": g, "total": len(items), "movies": items[:per_row]}
            for g, items in sorted(by_genre.items(), key=lambda kv: (-len(kv[1]), kv[0])) if g]
    if by_genre.get(""):
        rows.append({"slug": "senza-genere", "title": "Senza genere", "total": len(by_genre[""]), "movies": by_genre[""]})
    genres = [{"name": g, "total": len(items)} for g, items in sorted(by_genre.items(), key=lambda kv: kv[0]) if g]
    return {"rows": rows, "genres": genres, "total": len(movies), "watched": sum(1 for m in movies if m.get("watched"))}


@api_router.get("/movies/{slug}")
async def get_movie(slug: str):
    movie = await db.movies.find_one({"slug": slug}, {"_id": 0, "key": 0, "search_text": 0, "added_by": 0})
    if not movie:
        raise HTTPException(status_code=404, detail="Film non trovato")
    if movie.get("film_id"):
        movie["reviews"] = await db.film_reviews.find({"film_id": movie["film_id"]}, {"_id": 0}).sort("created_at", -1).to_list(100)
        film = await db.films.find_one({"id": movie["film_id"]}, {"_id": 0, "linked_event_ids": 1})
        movie["screenings"] = await db.events.find({"id": {"$in": (film or {}).get("linked_event_ids") or []}},
                                                   {"_id": 0, "id": 1, "slug": 1, "title": 1, "date": 1}).sort("date", -1).to_list(20)
    event_ids = await db.movie_picks.distinct("event_id", {"movie_slug": slug})
    movie["evenings"] = await db.events.find({"id": {"$in": event_ids}, "is_draft": {"$ne": True}},
                                             {"_id": 0, "id": 1, "slug": 1, "title": 1, "date": 1, "movie_winner": 1}).sort("date", -1).to_list(20)
    return movie


async def _movie_adder(authorization: Optional[str], booking_tokens: Optional[str]) -> Optional[str]:
    user_id = _optional_user_id(authorization)
    if user_id and await db.users.find_one({"id": user_id}, {"_id": 0, "id": 1}):
        return f"u:{user_id}"
    tokens = [t.strip() for t in (booking_tokens or "").split(",") if t.strip()][:30]
    if tokens:
        today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        cine_events = await db.events.distinct("id", {"category": CINE_CATEGORY, "date": {"$gte": today}})
        s = await db.event_signups.find_one({"cancel_token": {"$in": tokens}, "event_id": {"$in": cine_events}}, {"_id": 0, "id": 1})
        if s:
            return f"s:{s['id']}"
    return None


@api_router.post("/movies", dependencies=[Depends(verify_recaptcha("add_movie"))])
async def add_movie(body: MovieIn, authorization: Optional[str] = Header(default=None),
                    x_booking_tokens: Optional[str] = Header(default=None)):
    """Un film che non è nella cineteca, con lo stesso modulo del voto mensile (locandina cercata su TMDB)."""
    adder = await _movie_adder(authorization, x_booking_tokens)
    if not adder:
        raise HTTPException(status_code=403, detail="Per aggiungere un film accedi o prenotati a una serata di cineforum.")
    await _sync_movies()
    title = re.sub(r"\s+", " ", body.title).strip()
    k = _movie_key(title)
    existing = await db.movies.find_one({"key": k}, _MOVIE_PUBLIC)
    if existing:
        return {"movie": existing, "existing": True}
    now = datetime.now(timezone.utc).isoformat()
    doc = {"slug": await _new_movie_slug(title, body.year), "key": k, "title": title,
           "search_text": _search_text(title, body.director), "source": "socio", "status": "provisional",
           "watched": False, "proposals_count": 0, "added_by": adder, "created_at": now,
           **{f: v for f, v in body.model_dump().items() if f != "title" and v not in (None, "")}}
    await db.movies.insert_one(dict(doc))
    return {"movie": {k2: doc.get(k2) for k2 in _MOVIE_PUBLIC if k2 != "_id"}, "existing": False}


# ---- Proposte e like della serata ----
class MoviePickIn(BaseModel):
    movie_slug: str = Field(min_length=1, max_length=200)


async def _cine_event(event_id: str) -> dict:
    ev = await db.events.find_one({"$or": [{"id": event_id}, {"slug": event_id}], "is_draft": {"$ne": True}},
                                  {"_id": 0, "id": 1, "slug": 1, "title": 1, "date": 1, "time": 1, "category": 1, "movie_winner": 1})
    if not ev or ev.get("category") != CINE_CATEGORY:
        raise HTTPException(status_code=404, detail="Serata di cineforum non trovata")
    return ev


async def _ensure_winner_film(ev: dict, movie_slug: str):
    """Il film scelto diventa il film del Cineforum per quella serata (scheda nella pagina Cineforum)."""
    movie = await db.movies.find_one({"slug": movie_slug}, {"_id": 0})
    if not movie:
        return
    film = None
    if movie.get("film_id"):
        film = await db.films.find_one({"id": movie["film_id"]}, {"_id": 0, "id": 1})
    start = _event_start_utc(ev)
    status = "in_visione" if start and start > datetime.now(timezone.utc) - timedelta(hours=6) else "concluso"
    if film:
        await db.films.update_one({"id": film["id"]}, {"$addToSet": {"linked_event_ids": ev["id"]},
                                                         "$set": {"status": status, "screening_month": str(ev["date"])[:7]}})
        film_id = film["id"]
    else:
        obj = Film(title=movie["title"], director=movie.get("director") or "", cover_url=movie.get("cover_url"),
                   genre=movie.get("genre"), year=movie.get("year"), status=status, screening_month=str(ev["date"])[:7],
                   description=movie.get("description"), trailer_url=movie.get("trailer_url"),
                   discussion_topics=movie.get("discussion_topics"), linked_event_ids=[ev["id"]])
        await db.films.insert_one({**obj.model_dump(), "auto_from_event": True})
        film_id = obj.id
    await db.movies.update_one({"slug": movie_slug}, {"$set": {"film_id": film_id, "watched": True, "film_status": status,
                                                                "screening_month": str(ev["date"])[:7]}})


async def _picks_view(ev: dict, me: Optional[dict]) -> dict:
    # Senza un film già scelto a mano dall'admin, la serata del vecchio sistema rimanda al voto mensile
    if _uses_monthly_vote(ev) and not ev.get("movie_winner"):
        return {"picks": [], "open": False, "mode": "monthly", "deadline": None, "winner": None, "tie": [],
                "me": {"participant": bool(me)}}
    picks = await db.movie_picks.find({"event_id": ev["id"]}, {"_id": 0}).sort("created_at", 1).to_list(200)
    slugs = [p["movie_slug"] for p in picks]
    movies = {m["slug"]: m for m in await db.movies.find({"slug": {"$in": slugs}}, {**_MOVIE_PUBLIC, "description": 1}).to_list(200)}
    key = me["key"] if me else None
    deadline = _vote_deadline(ev)
    now = datetime.now(timezone.utc)
    open_ = bool(deadline and now < deadline)
    winner = ev.get("movie_winner")
    tie: list = []
    if not open_ and not winner and picks:
        top = max(len(p.get("likes") or []) for p in picks)
        leaders = [p["movie_slug"] for p in picks if len(p.get("likes") or []) == top]
        if len(leaders) == 1:
            winner = leaders[0]
            await db.events.update_one({"id": ev["id"], "movie_winner": {"$in": [None, ""]}}, {"$set": {"movie_winner": winner, "movie_winner_auto": True}})
            await _ensure_winner_film(ev, winner)
        else:
            tie = leaders
    start = _event_start_utc(ev)
    if winner and start and start < now - timedelta(hours=6):  # serata passata: il film passa tra quelli visti
        wm = await db.movies.find_one({"slug": winner}, {"_id": 0, "film_id": 1})
        if wm and wm.get("film_id"):
            await db.films.update_one({"id": wm["film_id"], "status": "in_visione"}, {"$set": {"status": "concluso"}})
    out = [{
        "id": p["id"], "movie": movies.get(p["movie_slug"]), "by": p.get("owner_name") if me else None,
        "mine": bool(key and p.get("owner") == key), "likes": len(p.get("likes") or []),
        "liked": bool(key and key in (p.get("likes") or [])), "winner": p["movie_slug"] == winner,
    } for p in picks]
    out.sort(key=lambda x: (not x["winner"], -x["likes"]))
    return {"picks": out, "open": open_, "deadline": deadline.isoformat() if deadline else None, "winner": winner, "tie": tie,
            "me": {"participant": True, "name": me["name"]} if me else {"participant": False}}


async def _require_cine_participant(event_id: str, authorization: Optional[str], booking_token: Optional[str]):
    ev = await _cine_event(event_id)
    if _uses_monthly_vote(ev):
        raise HTTPException(status_code=400, detail="Per questa serata si usa il voto del mese, nella pagina del Cineforum.")
    deadline = _vote_deadline(ev)
    if not deadline or datetime.now(timezone.utc) >= deadline:
        raise HTTPException(status_code=400, detail="Il voto per questa serata è chiuso.")
    me = await _games_participant(ev, authorization, booking_token)
    if not me:
        raise HTTPException(status_code=403, detail="Per proporre e votare devi essere prenotato a questa serata.")
    return ev, me


@api_router.get("/events/{event_id}/movies")
async def list_event_movies(event_id: str, authorization: Optional[str] = Header(default=None),
                            x_booking_token: Optional[str] = Header(default=None)):
    ev = await _cine_event(event_id)
    return await _picks_view(ev, await _games_participant(ev, authorization, x_booking_token))


@api_router.post("/events/{event_id}/movies")
async def add_event_movie(event_id: str, body: MoviePickIn, authorization: Optional[str] = Header(default=None),
                          x_booking_token: Optional[str] = Header(default=None)):
    ev, me = await _require_cine_participant(event_id, authorization, x_booking_token)
    if not await db.movies.find_one({"slug": body.movie_slug}, {"_id": 0, "slug": 1}):
        raise HTTPException(status_code=404, detail="Film non trovato nella cineteca.")
    picks = await db.movie_picks.find({"event_id": ev["id"]}, {"_id": 0, "owner": 1, "movie_slug": 1}).to_list(200)
    if any(p["movie_slug"] == body.movie_slug for p in picks):
        raise HTTPException(status_code=400, detail="L'ha già proposto qualcuno: mettigli un like!")
    if sum(1 for p in picks if p.get("owner") == me["key"]) >= MAX_MOVIE_PICKS_PER_PERSON:
        raise HTTPException(status_code=400, detail="Hai già proposto un film: puoi toglierlo e proporne un altro.")
    await db.movie_picks.insert_one({"id": str(uuid.uuid4()), "event_id": ev["id"], "movie_slug": body.movie_slug,
                                     "owner": me["key"], "owner_name": me["name"], "likes": [],
                                     "created_at": datetime.now(timezone.utc).isoformat()})
    return await _picks_view(ev, me)


@api_router.post("/events/{event_id}/movies/{pick_id}/like")
async def toggle_event_movie_like(event_id: str, pick_id: str, authorization: Optional[str] = Header(default=None),
                                  x_booking_token: Optional[str] = Header(default=None)):
    ev, me = await _require_cine_participant(event_id, authorization, x_booking_token)
    p = await db.movie_picks.find_one({"id": pick_id, "event_id": ev["id"]}, {"_id": 0})
    if not p:
        raise HTTPException(status_code=404, detail="Proposta non trovata.")
    if p.get("owner") == me["key"]:
        raise HTTPException(status_code=400, detail="È la tua proposta.")
    op = "$pull" if me["key"] in (p.get("likes") or []) else "$addToSet"
    await db.movie_picks.update_one({"id": pick_id}, {op: {"likes": me["key"]}})
    return await _picks_view(ev, me)


@api_router.delete("/events/{event_id}/movies/{pick_id}")
async def remove_event_movie(event_id: str, pick_id: str, authorization: Optional[str] = Header(default=None),
                             x_booking_token: Optional[str] = Header(default=None)):
    ev, me = await _require_cine_participant(event_id, authorization, x_booking_token)
    res = await db.movie_picks.delete_one({"id": pick_id, "event_id": ev["id"], "owner": me["key"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Proposta non trovata tra le tue.")
    return await _picks_view(ev, me)


# ---- Admin: serate di cineforum e film da sistemare ----
class MovieWinnerIn(BaseModel):
    movie_slug: str = Field(min_length=1, max_length=200)


@api_router.get("/admin/cine-evenings", dependencies=[Depends(require_admin)])
async def admin_cine_evenings():
    """Serate di cineforum (prossime e dell'ultimo mese) con proposte, like, scadenza e film scelto."""
    since = (datetime.now(timezone.utc) - timedelta(days=31)).strftime("%Y-%m-%d")
    events = await db.events.find({"category": CINE_CATEGORY, "date": {"$gte": since}, "is_draft": {"$ne": True}},
                                  {"_id": 0, "id": 1, "slug": 1, "title": 1, "date": 1, "time": 1, "category": 1, "movie_winner": 1}).sort("date", 1).to_list(50)
    out = []
    for ev in events:
        view = await _picks_view(ev, None)
        out.append({"event": {k: ev.get(k) for k in ("id", "slug", "title", "date", "time")}, **view})
    return out


@api_router.post("/admin/events/{event_id}/movie-winner", dependencies=[Depends(require_admin)])
async def admin_set_movie_winner(event_id: str, body: MovieWinnerIn):
    """Scelta dell'admin: in caso di parità, o per cambiare il film della serata."""
    ev = await _cine_event(event_id)
    if not await db.movies.find_one({"slug": body.movie_slug}, {"_id": 0, "slug": 1}):
        raise HTTPException(status_code=404, detail="Film non trovato.")
    previous = ev.get("movie_winner")
    if previous and previous != body.movie_slug:  # il film scelto prima non è più quello della serata
        old = await db.movies.find_one({"slug": previous}, {"_id": 0, "film_id": 1})
        film = old and old.get("film_id") and await db.films.find_one({"id": old["film_id"]}, {"_id": 0})
        if film:
            others = [e for e in film.get("linked_event_ids") or [] if e != ev["id"]]
            if not others and film.get("auto_from_event"):
                await db.films.delete_one({"id": film["id"]})
                await db.movies.update_one({"slug": previous}, {"$set": {"watched": False}, "$unset": {"film_id": "", "film_status": "", "screening_month": ""}})
            else:
                await db.films.update_one({"id": film["id"]}, {"$pull": {"linked_event_ids": ev["id"]}})
    await db.events.update_one({"id": ev["id"]}, {"$set": {"movie_winner": body.movie_slug, "movie_winner_auto": False}})
    await _ensure_winner_film({**ev, "movie_winner": body.movie_slug}, body.movie_slug)
    return {"ok": True}


@api_router.get("/admin/movies/pending", dependencies=[Depends(require_admin)])
async def admin_pending_movies():
    projection = {"_id": 0, "slug": 1, "title": 1, "director": 1, "year": 1, "cover_url": 1, "search_text": 1, "genre": 1}
    catalog = await db.movies.find({"status": {"$ne": "provisional"}}, projection).to_list(10000)
    pending = await db.movies.find({"status": "provisional"}, projection).sort("created_at", -1).to_list(500)
    pick_counts = {r["_id"]: r["n"] for r in await db.movie_picks.aggregate(
        [{"$group": {"_id": "$movie_slug", "n": {"$sum": 1}}}]).to_list(5000)}
    return [{**{k: m.get(k) for k in ("slug", "title", "director", "year", "cover_url", "genre")},
             "picks": pick_counts.get(m["slug"], 0),
             "suggestions": [{"slug": d["slug"], "title": d["title"], "director": d.get("director")}
                             for d in _similar_titles(m["search_text"], catalog, n=3, cutoff=0.6)]} for m in pending]


@api_router.post("/admin/movies/{slug}/merge", dependencies=[Depends(require_admin)])
async def admin_merge_movie(slug: str, body: GameMergeIn):
    if slug == body.into:
        raise HTTPException(status_code=400, detail="Scegli un film diverso.")
    if not await db.movies.find_one({"slug": slug, "status": "provisional"}, {"_id": 0, "slug": 1}):
        raise HTTPException(status_code=404, detail="Si uniscono solo i film aggiunti dai soci.")
    if not await db.movies.find_one({"slug": body.into}, {"_id": 0, "slug": 1}):
        raise HTTPException(status_code=404, detail="Film di destinazione non trovato.")
    await db.movie_picks.update_many({"movie_slug": slug}, {"$set": {"movie_slug": body.into}})
    await db.events.update_many({"movie_winner": slug}, {"$set": {"movie_winner": body.into}})
    await db.movies.delete_one({"slug": slug})
    return {"ok": True}


@api_router.post("/admin/movies/{slug}/approve", dependencies=[Depends(require_admin)])
async def admin_approve_movie(slug: str):
    res = await db.movies.update_one({"slug": slug, "status": "provisional"}, {"$set": {"status": "approved"}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Film non trovato tra quelli da sistemare.")
    return {"ok": True}


@api_router.delete("/admin/movies/{slug}", dependencies=[Depends(require_admin)])
async def admin_delete_movie(slug: str):
    if await db.movie_picks.find_one({"movie_slug": slug}, {"_id": 0, "id": 1}):
        raise HTTPException(status_code=400, detail="Il film è proposto in una serata: unisci invece di togliere.")
    res = await db.movies.delete_one({"slug": slug, "status": "provisional"})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Si tolgono solo i film aggiunti dai soci.")
    return {"ok": True}


@api_router.post("/admin/movies/sync", dependencies=[Depends(require_admin)])
async def admin_sync_movies():
    await _sync_movies(force=True)
    return {"total": await db.movies.count_documents({})}


# ========== CONSERVAZIONE DEI DATI (privacy) ==========
# Tempi dichiarati nell'informativa privacy (frontend/src/components/LegalPages.jsx, sezione
# "Per quanto tempo conserviamo i dati"). Se si cambiano qui vanno cambiati anche lì, e viceversa.
RETENTION_DAYS = {
    "contacts": 730,               # messaggi dal form contatti: 24 mesi
    "memberships": 730,            # richieste del modulo breve di adesione: 24 mesi
    "event_signups": 730,          # prenotazioni: 24 mesi dalla data dell'evento
    "registrations_pending": 365,  # iscrizioni online mai approvate: 12 mesi
    "donations": 3652,             # donazioni: 10 anni (obblighi contabili e fiscali)
    "cookie_consents": 1826,       # registro delle scelte sui cookie: 5 anni
    "visitor_log": 395,            # conteggio visite anonimo: 13 mesi
    "active_sessions": 2,          # visitatori online in questo momento: dato tecnico, 2 giorni
    "game_pledges": 365,           # "Porto io" delle serate giochi: 12 mesi dalla data della serata
    "movie_picks": 365,            # film proposti e like alle serate di cineforum: 12 mesi dalla serata
}


def _created_before(cutoff: datetime) -> dict:
    """created_at è salvato a volte come testo ISO e a volte come data: si confrontano entrambi i formati."""
    return {"$or": [{"created_at": {"$lt": cutoff}}, {"created_at": {"$lt": cutoff.isoformat()}}]}


async def _retention_run(apply: bool, trigger: str = "preview") -> dict:
    """Simula (apply=False) o applica (apply=True) la cancellazione dei dati scaduti.

    - Messaggi, richieste brevi, iscrizioni mai approvate, scelte cookie vecchie, token scaduti: cancellati.
    - Prenotazioni agli eventi e donazioni: resi anonimi (restano importi, date e conteggi per i conti e le statistiche).
    - Le iscrizioni socio approvate NON vengono toccate: i dati del modulo si cancellano da "Pratica al 100%" nel Registro Soci.
    """
    now = datetime.now(timezone.utc)
    cut = lambda days: now - timedelta(days=days)  # noqa: E731
    items: dict = {}

    async def _delete(key: str, coll, query: dict, label: str):
        n = await coll.count_documents(query)
        if apply and n:
            await coll.delete_many(query)
        items[key] = {"label": label, "action": "delete", "count": n}

    async def _anonymize(key: str, coll, query: dict, changes: dict, label: str, unset: Optional[dict] = None):
        n = await coll.count_documents(query)
        if apply and n:
            update = {"$set": changes}
            if unset:
                update["$unset"] = unset
            await coll.update_many(query, update)
        items[key] = {"label": label, "action": "anonymize", "count": n}

    not_done = {"anonymized_at": {"$exists": False}}
    stamp = now.isoformat()

    await _delete("contacts", db.contacts, _created_before(cut(RETENTION_DAYS["contacts"])),
                  "Messaggi dal form contatti (oltre 24 mesi)")
    await _delete("memberships", db.memberships, _created_before(cut(RETENTION_DAYS["memberships"])),
                  "Richieste del modulo breve di adesione (oltre 24 mesi)")
    await _delete("registrations_pending", db.registrations,
                  {"$and": [{"status": "pending"}, _created_before(cut(RETENTION_DAYS["registrations_pending"]))]},
                  "Iscrizioni online mai approvate (oltre 12 mesi)")
    await _delete("cookie_consents", db.cookie_consents, _created_before(cut(RETENTION_DAYS["cookie_consents"])),
                  "Registro scelte cookie (oltre 5 anni)")
    await _delete("password_reset_tokens", db.password_reset_tokens, {"expires_at": {"$lt": now}},
                  "Link di recupero password scaduti")
    await _delete("visitor_log", db.visitor_log, {"last_seen": {"$lt": cut(RETENTION_DAYS["visitor_log"])}},
                  "Conteggio visite anonimo (oltre 13 mesi)")
    await _delete("active_sessions", db.active_sessions, {"last_seen": {"$lt": cut(RETENTION_DAYS["active_sessions"])}},
                  "Sessioni tecniche dei visitatori online (oltre 2 giorni)")

    # Prenotazioni: 24 mesi dalla data dell'evento (o dalla data di invio se l'evento non esiste più)
    ev_cutoff = cut(RETENTION_DAYS["event_signups"])
    events = await db.events.find({}, {"_id": 0, "id": 1, "date": 1}).to_list(5000)
    live_ids = [e["id"] for e in events if e.get("id")]
    old_ids = [
        e["id"] for e in events
        if e.get("id") and isinstance(e.get("date"), str) and e["date"] < ev_cutoff.strftime("%Y-%m-%d")
    ]
    await _anonymize(
        "event_signups", db.event_signups,
        {"$and": [not_done, {"$or": [
            {"event_id": {"$in": old_ids}},
            {"$and": [{"event_id": {"$nin": live_ids}}, _created_before(ev_cutoff)]},
        ]}]},
        {"name": "Partecipante rimosso", "email": "", "phone": None, "message": None,
         "referral": None, "ospiti": [], "anonymized_at": stamp},
        "Prenotazioni a eventi passati da oltre 24 mesi (dati personali rimossi)",
        unset={"cancel_token": ""},
    )
    # "Porto io" delle serate giochi: 12 mesi dalla serata (o dalla scelta, se la serata non esiste più)
    gp_cutoff = cut(RETENTION_DAYS["game_pledges"])
    gp_old_ids = [
        e["id"] for e in events
        if e.get("id") and isinstance(e.get("date"), str) and e["date"] < gp_cutoff.strftime("%Y-%m-%d")
    ]
    await _delete("movie_picks", db.movie_picks,
                  {"$or": [{"event_id": {"$in": gp_old_ids}},
                           {"$and": [{"event_id": {"$nin": live_ids}}, _created_before(gp_cutoff)]}]},
                  "Film proposti e like alle serate di cineforum passate da oltre 12 mesi")
    await _delete("game_pledges", db.game_pledges,
                  {"$or": [{"event_id": {"$in": gp_old_ids}},
                           {"$and": [{"event_id": {"$nin": live_ids}}, _created_before(gp_cutoff)]}]},
                  "Giochi indicati con \"Porto io\" per serate passate da oltre 12 mesi")
    await _anonymize(
        "donations", db.donations,
        {"$and": [not_done, _created_before(cut(RETENTION_DAYS["donations"]))]},
        {"first_name": "Anonimo", "last_name": "", "email": "", "phone": None,
         "message": None, "note": None, "anonymized_at": stamp},
        "Donazioni di oltre 10 anni (dati personali rimossi, restano importi e date)",
    )

    warnings = []
    stale = await db.registrations.count_documents(
        {"$and": [{"status": "approved"}, _created_before(cut(365))]}
    )
    if stale:
        warnings.append({
            "key": "registrations_approved_open",
            "count": stale,
            "text": f"{stale} iscrizioni approvate da oltre 12 mesi hanno ancora i dati del modulo (documento, codice fiscale). "
                    "Chiudi la pratica da Registro Soci con «Pratica al 100%» per cancellarli.",
        })

    report = {"applied": apply, "trigger": trigger, "run_at": stamp, "items": items, "warnings": warnings}
    if apply:
        await db.retention_log.insert_one({
            "id": str(uuid.uuid4()), "run_at": stamp, "trigger": trigger,
            "counts": {k: v["count"] for k, v in items.items()},
        })
        logger.info(f"Conservazione dati ({trigger}): " + ", ".join(f"{k}={v['count']}" for k, v in items.items()))
    return report


@api_router.get("/admin/retention", dependencies=[Depends(require_admin)])
async def admin_retention_preview():
    """Anteprima: cosa verrebbe cancellato adesso, ultime esecuzioni e stato della pianificazione automatica."""
    report = await _retention_run(apply=False)
    last_runs = await db.retention_log.find({}, {"_id": 0}).sort("run_at", -1).to_list(10)
    report["last_runs"] = last_runs
    report["cron_configured"] = bool(os.environ.get("CRON_SECRET"))
    report["days"] = RETENTION_DAYS
    return report


@api_router.post("/admin/retention/run", dependencies=[Depends(require_admin)])
async def admin_retention_run():
    """Esegue subito la cancellazione dei dati scaduti."""
    return await _retention_run(apply=True, trigger="admin")


@api_router.get("/cron/retention")
async def cron_retention(authorization: Optional[str] = Header(default=None)):
    """Chiamata automatica settimanale di Vercel Cron. Vercel invia 'Authorization: Bearer <CRON_SECRET>'."""
    secret = os.environ.get("CRON_SECRET")
    if not secret:
        raise HTTPException(status_code=503, detail="Pianificazione non attiva: manca CRON_SECRET")
    expected = f"Bearer {secret}".encode()
    if not authorization or not hmac.compare_digest(authorization.encode(), expected):
        raise HTTPException(status_code=401, detail="Non autorizzato")
    return await _retention_run(apply=True, trigger="cron")


@api_router.put("/admin/donations/{donation_id}", dependencies=[Depends(require_admin)])
async def update_donation(donation_id: str, data: dict, background_tasks: BackgroundTasks):
    allowed = {k: v for k, v in data.items() if k in ("status", "note")}
    if not allowed:
        return {"ok": True}
    current = await db.donations.find_one({"id": donation_id}, {"_id": 0})
    await db.donations.update_one({"id": donation_id}, {"$set": allowed})
    if (
        current
        and allowed.get("status") == "completed"
        and current.get("status") != "completed"
    ):
        email_svc = EmailService()
        background_tasks.add_task(
            email_svc.send_donation_thank_you,
            current.get("email", ""),
            current.get("first_name", ""),
            current.get("amount"),
        )
    return {"ok": True}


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


@api_router.post("/admin/payments/recheck", dependencies=[Depends(require_admin)])
async def admin_recheck_payments(background_tasks: BackgroundTasks):
    """Ricontrolla su SumUp tutti i pagamenti con carta non ancora confermati.

    - pagati su SumUp → segnati come pagati (le donazioni ricevono anche l'email di ringraziamento);
    - donazioni con pagamento fallito, scaduto o mai concluso dopo SUMUP_ABBANDONO_ORE → "non_pagata".
    """
    if not _sumup_configured():
        raise HTTPException(status_code=400, detail="SumUp non è configurato sul server.")
    soglia = datetime.now(timezone.utc) - timedelta(hours=SUMUP_ABBANDONO_ORE)
    out = {"controllati": 0, "pagati": 0, "non_pagati": 0, "non_verificabili": 0}
    queries = {
        "registration": {"payment_completed": {"$ne": True}},
        "event_signup": {"payment_completed": {"$ne": True}},
        "donation": {"status": "pending"},
    }
    for kind, name in _PAYMENT_COLLECTIONS:
        coll = db[name]
        q = {**queries[kind], "sumup_checkout_id": {"$nin": [None, ""]}}
        docs = await coll.find(q, {"_id": 0, "pdf_base64": 0}).sort("created_at", -1).to_list(300)
        for doc in docs:
            out["controllati"] += 1
            status = await _check_and_mark(kind, doc, coll, background_tasks)
            if status == "PAID":
                out["pagati"] += 1
            elif status is None:
                out["non_verificabili"] += 1
            elif kind == "donation":
                created = _as_utc(doc.get("created_at"))
                if status in ("FAILED", "EXPIRED") or (created and created < soglia):
                    await coll.update_one(
                        {"id": doc["id"], "status": "pending"},
                        {"$set": {"status": "non_pagata", "sumup_status": status}},
                    )
                    out["non_pagati"] += 1
    logger.info(f"Ricontrollo pagamenti SumUp: {out}")
    return out


@api_router.delete("/admin/donations/{donation_id}", dependencies=[Depends(require_admin)])
async def delete_donation(donation_id: str):
    await db.donations.delete_one({"id": donation_id})
    return {"ok": True}


@api_router.post("/admin/login")
async def admin_login(payload: dict, request: Request):
    await _check_auth_lockout("admin", request)
    token = (payload or {}).get("token", "")
    if not isinstance(token, str) or not _admin_token_ok(token):
        await _record_auth_failure("admin", request)
        raise HTTPException(status_code=401, detail="Password non valida")
    return {"ok": True}

# ========== SOCIO AUTH ENDPOINTS ==========

@api_router.post("/auth/register", dependencies=[Depends(verify_recaptcha("register"))])
async def socio_register(payload: SocioCreate):
    _stamp_privacy(payload)
    email = payload.email.lower().strip()
    member = await db.members.find_one({"email": re.compile(f"^{re.escape(email)}$", re.IGNORECASE)})
    if not member:
        raise HTTPException(status_code=403, detail="Email non trovata nel registro soci. Contatta l'associazione per diventare socio.")
    existing = await db.users.find_one({"email": email})
    if existing:
        raise HTTPException(status_code=409, detail="Esiste già un account con questa email.")
    user_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    await db.users.insert_one({
        "id": user_id,
        "email": email,
        "name": payload.name.strip(),
        "password_hash": _hash_password(payload.password),
        "bio": None,
        "has_avatar": False,
        "created_at": now,
        "privacy_accepted": True,
        "privacy_version": payload.privacy_version,
        "privacy_accepted_at": payload.privacy_accepted_at,
    })
    token = _create_access_token(user_id)
    return {"token": token, "user": {"id": user_id, "email": email, "name": payload.name.strip(), "bio": None, "has_avatar": False}}

@api_router.post("/auth/login", dependencies=[Depends(verify_recaptcha("login"))])
async def socio_login(payload: SocioLogin, request: Request):
    await _check_auth_lockout("socio", request)
    email = payload.email.lower().strip()
    user = await db.users.find_one({"email": email})
    if not user or not _verify_password(payload.password, user.get("password_hash", "")):
        await _record_auth_failure("socio", request)
        raise HTTPException(status_code=401, detail="Email o password non corretti.")
    token = _create_access_token(user["id"])
    return {"token": token, "user": {"id": user["id"], "email": user["email"], "name": user["name"], "bio": user.get("bio"), "has_avatar": user.get("has_avatar", False)}}

@api_router.get("/auth/me")
async def socio_me(user=Depends(require_socio)):
    return user

@api_router.put("/auth/me")
async def socio_update_profile(payload: SocioUpdate, user=Depends(require_socio)):
    update = {}
    if payload.name is not None:
        update["name"] = payload.name.strip()
    if payload.bio is not None:
        update["bio"] = payload.bio.strip() or None
    if update:
        await db.users.update_one({"id": user["id"]}, {"$set": update})
    updated = await db.users.find_one({"id": user["id"]}, {"_id": 0, "password_hash": 0, "avatar_data": 0})
    return updated

@api_router.post("/auth/me/change-password")
async def socio_change_password(payload: PasswordChange, user=Depends(require_socio)):
    full_user = await db.users.find_one({"id": user["id"]})
    if not _verify_password(payload.current_password, full_user.get("password_hash", "")):
        raise HTTPException(status_code=400, detail="Password attuale non corretta.")
    await db.users.update_one({"id": user["id"]}, {"$set": {"password_hash": _hash_password(payload.new_password)}})
    return {"ok": True}

@api_router.post("/auth/me/avatar")
async def socio_upload_avatar(payload: AvatarUpload, user=Depends(require_socio)):
    if not payload.image_data.startswith("data:image/"):
        raise HTTPException(status_code=400, detail="Formato immagine non valido.")
    avatar_url = await _upload_to_cloudinary(payload.image_data, folder="tramaviva/avatars")
    if avatar_url:
        await db.users.update_one({"id": user["id"]}, {"$set": {"avatar_url": avatar_url, "has_avatar": True}, "$unset": {"avatar_data": ""}})
    else:
        await db.users.update_one({"id": user["id"]}, {"$set": {"avatar_data": payload.image_data, "has_avatar": True}})
    return {"ok": True, "avatar_url": avatar_url}

@api_router.get("/users/{user_id}/avatar")
async def get_user_avatar(user_id: str):
    from fastapi.responses import RedirectResponse
    user = await db.users.find_one({"id": user_id}, {"avatar_data": 1, "avatar_url": 1, "_id": 0})
    if not user:
        raise HTTPException(status_code=404, detail="Avatar non trovato")
    if user.get("avatar_url"):
        return RedirectResponse(url=user["avatar_url"], status_code=302)
    if not user.get("avatar_data"):
        raise HTTPException(status_code=404, detail="Avatar non trovato")
    data_url = user["avatar_data"]
    if "," in data_url:
        header, b64 = data_url.split(",", 1)
        content_type = header.split(":")[1].split(";")[0] if ":" in header else "image/jpeg"
    else:
        b64, content_type = data_url, "image/jpeg"
    return Response(content=base64.b64decode(b64), media_type=content_type)

@api_router.post("/auth/forgot-password", dependencies=[Depends(verify_recaptcha("forgot_password"))])
async def socio_forgot_password(payload: PasswordResetRequest):
    email = payload.email.lower().strip()
    user = await db.users.find_one({"email": email})
    if user:
        token = str(uuid.uuid4())
        expires_at = datetime.now(timezone.utc) + timedelta(minutes=30)
        await db.password_reset_tokens.delete_many({"user_id": user["id"]})
        await db.password_reset_tokens.insert_one({
            "token": token, "user_id": user["id"], "email": email, "expires_at": expires_at,
        })
        reset_url = f"{FRONTEND_URL}/reset-password/{token}"
        try:
            email_svc = EmailService()
            await email_svc.send_password_reset(email, user.get("name", ""), reset_url)
        except Exception as e:
            logger.error(f"Errore invio email reset: {e}")
    return {"ok": True}

@api_router.post("/auth/reset-password")
async def socio_reset_password(payload: PasswordReset):
    record = await db.password_reset_tokens.find_one({"token": payload.token})
    if not record:
        raise HTTPException(status_code=400, detail="Link non valido o già utilizzato.")
    expires = record["expires_at"]
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if datetime.now(timezone.utc) > expires:
        raise HTTPException(status_code=400, detail="Link scaduto. Richiedine uno nuovo.")
    await db.users.update_one({"id": record["user_id"]}, {"$set": {"password_hash": _hash_password(payload.new_password)}})
    await db.password_reset_tokens.delete_one({"token": payload.token})
    return {"ok": True}

@api_router.get("/auth/me/events")
async def socio_my_events(user=Depends(require_socio)):
    member = await db.members.find_one({"email": re.compile(f"^{re.escape(user['email'])}$", re.IGNORECASE)})
    is_fondatore = (member.get("is_fondatore", False) or not member.get("tessera_number")) if member else False
    if is_fondatore:
        today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        events = await db.events.find(
            {"is_draft": {"$ne": True}, "date": {"$lte": today}},
            {"_id": 0, "id": 1, "title": 1, "date": 1, "location": 1, "category": 1, "emoji": 1, "slug": 1}
        ).sort("date", -1).to_list(500)
        return {"is_fondatore": True, "events": events, "signups": []}
    email_regex = re.compile(f"^{re.escape(user['email'])}$", re.IGNORECASE)
    # Prenotazioni dove l'utente è il registrante principale
    signups_main = await db.event_signups.find(
        {"email": email_regex},
        {"_id": 0, "id": 1, "event_id": 1, "event_title": 1, "created_at": 1, "confirmed": 1, "num_persone": 1, "is_waitlist": 1, "cancel_token": 1}
    ).sort("created_at", -1).to_list(200)
    # Prenotazioni dove l'utente è ospite (accompagnatore) di qualcun altro
    signups_guest = await db.event_signups.find(
        {"ospiti.email": email_regex},
        {"_id": 0, "id": 1, "event_id": 1, "event_title": 1, "created_at": 1, "confirmed": 1, "num_persone": 1, "is_waitlist": 1, "cancel_token": 1}
    ).sort("created_at", -1).to_list(200)
    # Unisce evitando duplicati (stesso signup_id)
    seen_ids = {s["id"] for s in signups_main}
    signups = signups_main + [s for s in signups_guest if s["id"] not in seen_ids]
    event_ids = list({s["event_id"] for s in signups if s.get("event_id")})
    events_map = {}
    if event_ids:
        evs = await db.events.find({"id": {"$in": event_ids}}, {"_id": 0, "id": 1, "date": 1, "slug": 1}).to_list(len(event_ids))
        events_map = {e["id"]: e for e in evs}
    for s in signups:
        ev = events_map.get(s.get("event_id"), {})
        s["event_date"] = ev.get("date")
        s["event_slug"] = ev.get("slug")
    return {"is_fondatore": False, "events": [], "signups": signups}

@api_router.delete("/auth/me/signups/{signup_id}")
async def cancel_my_signup(signup_id: str, user=Depends(require_socio)):
    email_regex = re.compile(f"^{re.escape(user['email'])}$", re.IGNORECASE)
    signup = await db.event_signups.find_one({"id": signup_id, "email": email_regex}, {"_id": 0})
    if not signup:
        raise HTTPException(status_code=404, detail="Prenotazione non trovata")
    if signup.get("confirmed"):
        num_persone = signup.get("num_persone", 1)
        await db.events.update_one({"id": signup["event_id"]}, {"$inc": {"spots": num_persone}})
    await db.event_signups.delete_one({"id": signup_id})
    waitlist_count = await db.event_signups.count_documents({"event_id": signup["event_id"], "is_waitlist": True})
    try:
        admin_info = {
            "Evento": signup.get("event_title", ""),
            "Nome": signup.get("name", ""),
            "Email": signup.get("email", ""),
            "Motivo": "Autocancellazione da Area Soci",
        }
        if waitlist_count > 0:
            admin_info["Lista di attesa"] = f"{waitlist_count} person{'a' if waitlist_count == 1 else 'e'}"
        await EmailService().send_admin_notification(subject="Cancellazione prenotazione evento", info=admin_info)
    except Exception as e:
        logger.warning(f"Notifica admin cancellazione non inviata: {e}")
    return {"ok": True}

@api_router.get("/auth/me/member-info")
async def socio_member_info(user=Depends(require_socio)):
    member = await db.members.find_one(
        {"email": re.compile(f"^{re.escape(user['email'])}$", re.IGNORECASE)},
        {"_id": 0, "first_name": 1, "last_name": 1, "tessera_number": 1, "joined_at": 1, "is_fondatore": 1, "phone": 1}
    )
    return member or {}

@api_router.get("/auth/me/reviews")
async def socio_my_reviews(user=Depends(require_socio)):
    name = user.get("name", "").strip()
    reviews = await db.reviews.find(
        {"reviewer_name": re.compile(f"^{re.escape(name)}$", re.IGNORECASE)},
        {"_id": 0}
    ).sort("created_at", -1).to_list(100)
    return reviews

@api_router.get("/auth/me/votes")
async def socio_my_votes(user=Depends(require_socio)):
    name_parts = user.get("name", "").strip().split()
    if len(name_parts) < 2:
        return []
    nome = name_parts[0]
    cognome = " ".join(name_parts[1:])
    proposals = await db.proposals.find(
        {"voters": {"$elemMatch": {
            "nome": re.compile(f"^{re.escape(nome)}$", re.IGNORECASE),
            "cognome": re.compile(f"^{re.escape(cognome)}$", re.IGNORECASE)
        }}},
        {"_id": 0, "id": 1, "title": 1, "author": 1, "votes": 1, "proposed_month": 1, "cover_url": 1}
    ).sort("proposed_month", -1).to_list(100)
    return proposals

@api_router.get("/auth/me/film-reviews")
async def socio_my_film_reviews(user=Depends(require_socio)):
    name = user.get("name", "").strip()
    reviews = await db.film_reviews.find(
        {"reviewer_name": re.compile(f"^{re.escape(name)}$", re.IGNORECASE)},
        {"_id": 0}
    ).sort("created_at", -1).to_list(100)
    return reviews

@api_router.get("/auth/me/film-votes")
async def socio_my_film_votes(user=Depends(require_socio)):
    name_parts = user.get("name", "").strip().split()
    if len(name_parts) < 2:
        return []
    nome = name_parts[0]
    cognome = " ".join(name_parts[1:])
    proposals = await db.film_proposals.find(
        {"voters": {"$elemMatch": {
            "nome": re.compile(f"^{re.escape(nome)}$", re.IGNORECASE),
            "cognome": re.compile(f"^{re.escape(cognome)}$", re.IGNORECASE)
        }}},
        {"_id": 0, "id": 1, "title": 1, "director": 1, "votes": 1, "proposed_month": 1, "cover_url": 1}
    ).sort("proposed_month", -1).to_list(100)
    return proposals

@api_router.get("/auth/me/proposals")
async def socio_my_proposals(user=Depends(require_socio)):
    name_parts = user.get("name", "").strip().split()
    if len(name_parts) < 2:
        return []
    nome = name_parts[0]
    cognome = " ".join(name_parts[1:])
    docs = await db.proposals.find(
        {"nome": re.compile(f"^{re.escape(nome)}$", re.IGNORECASE),
         "cognome": re.compile(f"^{re.escape(cognome)}$", re.IGNORECASE)},
        {"_id": 0}
    ).sort("proposed_month", -1).to_list(100)
    return docs

@api_router.patch("/auth/me/proposals/{proposal_id}")
async def socio_edit_proposal(proposal_id: str, payload: dict, user=Depends(require_socio)):
    name_parts = user.get("name", "").strip().split()
    if len(name_parts) < 2:
        raise HTTPException(status_code=403, detail="Non autorizzato")
    nome, cognome = name_parts[0], " ".join(name_parts[1:])
    doc = await db.proposals.find_one({"id": proposal_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    if not (re.match(f"^{re.escape(nome)}$", doc.get("nome", ""), re.IGNORECASE) and
            re.match(f"^{re.escape(cognome)}$", doc.get("cognome", ""), re.IGNORECASE)):
        raise HTTPException(status_code=403, detail="Non autorizzato")
    allowed = {k: v for k, v in payload.items() if k in ("title", "author", "cover_url", "genre", "description")}
    if not allowed:
        raise HTTPException(status_code=400, detail="Nessun campo valido")
    await db.proposals.update_one({"id": proposal_id}, {"$set": allowed})
    return {"ok": True}

@api_router.get("/auth/me/film-proposals")
async def socio_my_film_proposals(user=Depends(require_socio)):
    name_parts = user.get("name", "").strip().split()
    if len(name_parts) < 2:
        return []
    nome = name_parts[0]
    cognome = " ".join(name_parts[1:])
    docs = await db.film_proposals.find(
        {"nome": re.compile(f"^{re.escape(nome)}$", re.IGNORECASE),
         "cognome": re.compile(f"^{re.escape(cognome)}$", re.IGNORECASE)},
        {"_id": 0}
    ).sort("proposed_month", -1).to_list(100)
    return docs

@api_router.patch("/auth/me/film-proposals/{proposal_id}")
async def socio_edit_film_proposal(proposal_id: str, payload: dict, user=Depends(require_socio)):
    name_parts = user.get("name", "").strip().split()
    if len(name_parts) < 2:
        raise HTTPException(status_code=403, detail="Non autorizzato")
    nome, cognome = name_parts[0], " ".join(name_parts[1:])
    doc = await db.film_proposals.find_one({"id": proposal_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    if not (re.match(f"^{re.escape(nome)}$", doc.get("nome", ""), re.IGNORECASE) and
            re.match(f"^{re.escape(cognome)}$", doc.get("cognome", ""), re.IGNORECASE)):
        raise HTTPException(status_code=403, detail="Non autorizzato")
    allowed = {k: v for k, v in payload.items() if k in ("title", "director", "cover_url", "genre", "description", "trailer_url")}
    if not allowed:
        raise HTTPException(status_code=400, detail="Nessun campo valido")
    await db.film_proposals.update_one({"id": proposal_id}, {"$set": allowed})
    return {"ok": True}

@api_router.delete("/auth/me/proposals/{proposal_id}")
async def socio_delete_proposal(proposal_id: str, user=Depends(require_socio)):
    name_parts = user.get("name", "").strip().split()
    if len(name_parts) < 2:
        raise HTTPException(status_code=403, detail="Non autorizzato")
    nome, cognome = name_parts[0], " ".join(name_parts[1:])
    doc = await db.proposals.find_one({"id": proposal_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    if not (re.match(f"^{re.escape(nome)}$", doc.get("nome", ""), re.IGNORECASE) and
            re.match(f"^{re.escape(cognome)}$", doc.get("cognome", ""), re.IGNORECASE)):
        raise HTTPException(status_code=403, detail="Non autorizzato")
    await db.proposals.delete_one({"id": proposal_id})
    return {"ok": True}

@api_router.delete("/auth/me/film-proposals/{proposal_id}")
async def socio_delete_film_proposal(proposal_id: str, user=Depends(require_socio)):
    name_parts = user.get("name", "").strip().split()
    if len(name_parts) < 2:
        raise HTTPException(status_code=403, detail="Non autorizzato")
    nome, cognome = name_parts[0], " ".join(name_parts[1:])
    doc = await db.film_proposals.find_one({"id": proposal_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    if not (re.match(f"^{re.escape(nome)}$", doc.get("nome", ""), re.IGNORECASE) and
            re.match(f"^{re.escape(cognome)}$", doc.get("cognome", ""), re.IGNORECASE)):
        raise HTTPException(status_code=403, detail="Non autorizzato")
    await db.film_proposals.delete_one({"id": proposal_id})
    return {"ok": True}

# ========== MISSIONI SOCI ==========

@api_router.get("/auth/me/missions")
async def socio_my_missions(user=Depends(require_socio)):
    member = await db.members.find_one({"email": re.compile(f"^{re.escape(user['email'])}$", re.IGNORECASE)})
    is_fondatore = (member.get("is_fondatore", False) or not member.get("tessera_number")) if member else False

    if is_fondatore:
        all_events = await db.events.find({}, {"_id": 0, "id": 1, "category": 1}).to_list(2000)
        attended_ids: set = {e["id"] for e in all_events}
        total_count = len(all_events)
        category_counts: dict = {}
        for ev in all_events:
            cat = (ev.get("category") or "").strip()
            if cat:
                category_counts[cat] = category_counts.get(cat, 0) + 1
    else:
        email_re = re.compile(f"^{re.escape(user['email'])}$", re.IGNORECASE)
        signups = await db.event_signups.find(
            {"email": email_re, "confirmed": True},
            {"_id": 0, "event_id": 1}
        ).to_list(2000)
        attended_ids: set = {s["event_id"] for s in signups}
        total_count = len(attended_ids)
        category_counts: dict = {}
        if attended_ids:
            events = await db.events.find(
                {"id": {"$in": list(attended_ids)}},
                {"_id": 0, "id": 1, "category": 1}
            ).to_list(2000)
            for ev in events:
                cat = (ev.get("category") or "").strip()
                if cat:
                    category_counts[cat] = category_counts.get(cat, 0) + 1

    missions = await db.missions.find({"active": True}, {"_id": 0}).sort("order", 1).to_list(100)
    for m in missions:
        eid = m.get("event_id")
        cat = (m.get("category") or "").strip()
        if eid:
            # Missione legata a evento specifico — binario
            current = 1 if eid in attended_ids else 0
            m["current_count"] = current
            m["unlocked"] = current >= 1
        elif cat:
            current = category_counts.get(cat, 0)
            m["current_count"] = current
            m["unlocked"] = current >= m["required_events"]
        else:
            m["current_count"] = total_count
            m["unlocked"] = total_count >= m["required_events"]

    return {"event_count": total_count, "category_counts": category_counts, "is_fondatore": is_fondatore, "missions": missions}

# ========== BACHECA SOCI (SOCIAL FEED) ==========

class PostCreate(BaseModel):
    content: str
    image_data: Optional[str] = None  # base64 data URL

class CommentCreate(BaseModel):
    content: str

@api_router.get("/posts")
async def list_posts(user=Depends(require_socio), skip: int = 0, limit: int = 20):
    posts = await db.posts.find({}, {"_id": 0, "image_data": 0}).sort("created_at", -1).skip(skip).limit(limit).to_list(limit)
    total = await db.posts.count_documents({})
    return {"posts": posts, "total": total}

@api_router.post("/posts", status_code=201)
async def create_post(body: PostCreate, user=Depends(require_socio)):
    if not body.content.strip():
        raise HTTPException(status_code=400, detail="Il post non può essere vuoto")
    post_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    post = {
        "id": post_id,
        "user_id": user["id"],
        "user_name": user.get("name", "Socio"),
        "content": body.content.strip(),
        "has_image": bool(body.image_data),
        "created_at": now,
        "likes": [],
        "comments": [],
    }
    if body.image_data:
        image_url = await _upload_to_cloudinary(body.image_data, folder="tramaviva/posts")
        if image_url:
            post["image_url"] = image_url
        else:
            post["image_data"] = body.image_data
    await db.posts.insert_one(post)
    post.pop("image_data", None)
    return post

@api_router.delete("/posts/{post_id}")
async def delete_post(post_id: str, user=Depends(require_socio)):
    post = await db.posts.find_one({"id": post_id})
    if not post:
        raise HTTPException(status_code=404, detail="Post non trovato")
    if post["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Non autorizzato")
    await db.posts.delete_one({"id": post_id})
    return {"ok": True}

@api_router.get("/posts/{post_id}/image")
async def get_post_image(post_id: str):
    from fastapi.responses import RedirectResponse
    post = await db.posts.find_one({"id": post_id}, {"image_data": 1, "image_url": 1, "_id": 0})
    if not post:
        raise HTTPException(status_code=404, detail="Immagine non trovata")
    if post.get("image_url"):
        return RedirectResponse(url=post["image_url"], status_code=302)
    if not post.get("image_data"):
        raise HTTPException(status_code=404, detail="Immagine non trovata")
    data_url = post["image_data"]
    if "," in data_url:
        header, b64 = data_url.split(",", 1)
        mime = header.split(":")[1].split(";")[0] if ":" in header else "image/jpeg"
    else:
        b64, mime = data_url, "image/jpeg"
    import base64
    img_bytes = base64.b64decode(b64)
    from fastapi.responses import Response
    return Response(content=img_bytes, media_type=mime)

@api_router.post("/posts/{post_id}/like")
async def toggle_like(post_id: str, user=Depends(require_socio)):
    post = await db.posts.find_one({"id": post_id})
    if not post:
        raise HTTPException(status_code=404, detail="Post non trovato")
    uid = user["id"]
    if uid in post.get("likes", []):
        await db.posts.update_one({"id": post_id}, {"$pull": {"likes": uid}})
        return {"liked": False}
    else:
        await db.posts.update_one({"id": post_id}, {"$addToSet": {"likes": uid}})
        return {"liked": True}

@api_router.post("/posts/{post_id}/comments", status_code=201)
async def add_comment(post_id: str, body: CommentCreate, user=Depends(require_socio)):
    if not body.content.strip():
        raise HTTPException(status_code=400, detail="Il commento non può essere vuoto")
    post = await db.posts.find_one({"id": post_id})
    if not post:
        raise HTTPException(status_code=404, detail="Post non trovato")
    comment = {
        "id": str(uuid.uuid4()),
        "user_id": user["id"],
        "user_name": user.get("name", "Socio"),
        "content": body.content.strip(),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    await db.posts.update_one({"id": post_id}, {"$push": {"comments": comment}})
    return comment

@api_router.delete("/posts/{post_id}/comments/{comment_id}")
async def delete_comment(post_id: str, comment_id: str, user=Depends(require_socio)):
    post = await db.posts.find_one({"id": post_id})
    if not post:
        raise HTTPException(status_code=404, detail="Post non trovato")
    comment = next((c for c in post.get("comments", []) if c["id"] == comment_id), None)
    if not comment:
        raise HTTPException(status_code=404, detail="Commento non trovato")
    if comment["user_id"] != user["id"]:
        raise HTTPException(status_code=403, detail="Non autorizzato")
    await db.posts.update_one({"id": post_id}, {"$pull": {"comments": {"id": comment_id}}})
    return {"ok": True}

# ========== ADMIN: MISSIONS ==========

@api_router.get("/admin/missions", dependencies=[Depends(require_admin)])
async def admin_get_missions():
    return await db.missions.find({}, {"_id": 0}).sort("order", 1).to_list(100)

@api_router.post("/admin/missions", dependencies=[Depends(require_admin)], status_code=201)
async def admin_create_mission(body: Mission):
    await db.missions.insert_one(body.model_dump())
    return body

@api_router.put("/admin/missions/{mission_id}", dependencies=[Depends(require_admin)])
async def admin_update_mission(mission_id: str, body: MissionUpdate):
    update = {k: v for k, v in body.model_dump().items() if v is not None}
    if update:
        await db.missions.update_one({"id": mission_id}, {"$set": update})
    return await db.missions.find_one({"id": mission_id}, {"_id": 0})

@api_router.delete("/admin/missions/{mission_id}", dependencies=[Depends(require_admin)])
async def admin_delete_mission(mission_id: str):
    await db.missions.delete_one({"id": mission_id})
    return {"ok": True}

# ========== ADMIN: MEMBERSHIPS & REGISTRATIONS ==========
@api_router.get("/admin/memberships", dependencies=[Depends(require_admin)])
async def admin_memberships():
    docs = await db.memberships.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    member_emails = await _get_member_emails()
    for d in docs:
        d["is_member"] = (d.get("email") or "").lower() in member_emails
    return docs

@api_router.get("/admin/event-signups", dependencies=[Depends(require_admin)])
async def admin_event_signups():
    docs = await db.event_signups.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    member_emails = await _get_member_emails()
    events = await db.events.find({}, {"_id": 0, "id": 1, "contributo": 1}).to_list(1000)
    events_map = {e["id"]: e for e in events}
    for d in docs:
        d["is_member"] = (d.get("email") or "").lower() in member_emails
        event = events_map.get(d.get("event_id"), {})
        d["contributo"] = event.get("contributo", 0)
    return docs

@api_router.get("/admin/contacts", dependencies=[Depends(require_admin)])
async def admin_contacts():
    docs = await db.contacts.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return docs

class AdminRegistrationCreate(BaseModel):
    first_name: str
    last_name: str
    email: str
    phone: Optional[str] = ""
    tessera_number: Optional[str] = None
    data_nascita: Optional[str] = ""
    codice_fiscale: Optional[str] = ""
    indirizzo: Optional[str] = ""
    comune: Optional[str] = ""
    cap: Optional[str] = ""
    note: Optional[str] = None

@api_router.post("/admin/registrations", dependencies=[Depends(require_admin)])
async def admin_create_registration(payload: AdminRegistrationCreate):
    reg = {
        "id": str(uuid.uuid4()),
        "first_name": payload.first_name.strip(),
        "last_name": payload.last_name.strip(),
        "email": payload.email.lower().strip(),
        "phone": payload.phone or "",
        "cellulare": payload.phone or "",
        "tessera_number": payload.tessera_number.strip() if payload.tessera_number else None,
        "data_nascita": payload.data_nascita or "",
        "codice_fiscale": payload.codice_fiscale or "",
        "indirizzo": payload.indirizzo or "",
        "comune": payload.comune or "",
        "cap": payload.cap or "",
        "documento_tipo": "CI",
        "consenso_privacy": True,
        "consenso_dati": True,
        "consenso_comunicazioni": False,
        "consenso_pubblico": False,
        "status": "pending",
        "payment_completed": True,
        "document_downloaded": False,
        "is_manual": True,
        "note": payload.note,
        "created_at": datetime.now(timezone.utc),
    }
    await db.registrations.insert_one(reg)
    reg.pop("_id", None)
    return reg

@api_router.get("/admin/registrations", dependencies=[Depends(require_admin)])
async def admin_get_registrations():
    docs = await db.registrations.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    member_emails = await _get_member_emails()
    for doc in docs:
        doc.pop("pdf_base64", None)
        doc["is_member"] = (doc.get("email") or "").lower() in member_emails
    return docs

class TesseraAssign(BaseModel):
    tessera_number: str

@api_router.patch("/admin/registrations/{registration_id}/tessera", dependencies=[Depends(require_admin)])
async def assign_registration_tessera(registration_id: str, payload: TesseraAssign):
    num = payload.tessera_number.strip()
    reg = await db.registrations.find_one({"id": registration_id}, {"_id": 0, "email": 1})
    if not reg:
        raise HTTPException(status_code=404, detail="Richiesta non trovata")
    await _raise_if_tessera_taken(num, reg.get("email"))
    synced = await _set_tessera_everywhere(reg.get("email"), num)
    return {"ok": True, "member_updated": synced["members"] > 0}

async def _raise_if_tessera_taken(num: str, own_email: Optional[str]):
    """409 se il numero è di un'altra persona; la stessa persona (stessa email) in soci/iscrizioni non è un conflitto."""
    own = (own_email or "").strip().lower()
    for kind, coll in (("member", db.members), ("registration", db.registrations)):
        async for d in coll.find({"tessera_number": num}, {"_id": 0, "first_name": 1, "last_name": 1, "email": 1}):
            if (d.get("email") or "").strip().lower() == own:
                continue
            name = f"{d.get('first_name', '')} {d.get('last_name', '')}".strip()
            if kind == "member":
                raise HTTPException(status_code=409, detail=f"Il numero #{num} è già assegnato al socio {name}. Consulta i numeri disponibili nella sezione Soci tesserati.")
            raise HTTPException(status_code=409, detail=f"Il numero #{num} è già riservato a {name}.")

async def _set_tessera_everywhere(email: Optional[str], num: Optional[str]) -> dict:
    """Il numero tessera vive in members (letto dall'area soci) e in registrations: va scritto in entrambe."""
    rx = re.compile(f"^{re.escape((email or '').strip())}$", re.IGNORECASE)
    m = await db.members.update_many({"email": rx}, {"$set": {"tessera_number": num}})
    r = await db.registrations.update_many(
        {"email": rx, "status": {"$ne": "archived"}}, {"$set": {"tessera_number": num}}
    )
    return {"members": m.matched_count, "registrations": r.matched_count}

@api_router.post("/admin/members/sync-tessere", dependencies=[Depends(require_admin)])
async def admin_sync_tessere():
    """Riallinea i numeri tessera già salvati in modo incoerente: la tessera del socio (members) prevale, se manca si prende da registrations."""
    members = await db.members.find({}, {"_id": 0}).to_list(10000)
    members_fixed, registrations_fixed, conflicts = 0, 0, []
    for m in members:
        email = (m.get("email") or "").strip()
        if not email:
            continue
        rx = re.compile(f"^{re.escape(email)}$", re.IGNORECASE)
        mine = (m.get("tessera_number") or "").strip()
        if not mine:
            reg = await db.registrations.find_one(
                {"email": rx, "status": {"$ne": "archived"}, "tessera_number": {"$exists": True, "$nin": [None, ""]}},
                {"_id": 0, "tessera_number": 1},
            )
            if not reg:
                continue
            candidate = str(reg["tessera_number"]).strip()
            try:
                await _raise_if_tessera_taken(candidate, email)
            except HTTPException as e:
                conflicts.append(f"{m.get('first_name', '')} {m.get('last_name', '')}: {e.detail}".strip())
                continue
            await db.members.update_one({"id": m["id"]}, {"$set": {"tessera_number": candidate}})
            members_fixed += 1
            mine = candidate
        res = await db.registrations.update_many(
            {"email": rx, "status": {"$ne": "archived"}, "tessera_number": {"$ne": mine}},
            {"$set": {"tessera_number": mine}},
        )
        registrations_fixed += res.modified_count
    return {"members_fixed": members_fixed, "registrations_fixed": registrations_fixed, "conflicts": conflicts}

@api_router.patch("/admin/registrations/{registration_id}/payment-status", dependencies=[Depends(require_admin)])
async def admin_update_payment_status(registration_id: str, payload: PaymentStatusUpdate):
    res = await db.registrations.update_one(
        {"id": registration_id},
        {"$set": {"payment_completed": payload.payment_completed}}
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Registrazione non trovata")
    return {"ok": True}

# AGGIUNTO: Endpoint fondamentale per scaricare il PDF compilato dall'Admin
@api_router.get("/admin/registrations/{registration_id}/pdf", dependencies=[Depends(require_admin)])
async def admin_download_pdf(registration_id: str):
    try:
        registration = await db.registrations.find_one(
            {"id": registration_id},
            {"_id": 0, "pdf_base64": 0}
        )
        if not registration:
            raise HTTPException(status_code=404, detail="Registrazione non trovata")

        if "consenso_telefono" not in registration:
            original = await db.registrations.find_one({"id": registration_id}, {"_id": 0, "pdf_base64": 1})
            registration.update(await _store_recovered_consents(registration_id, (original or {}).get("pdf_base64")))

        # Rigenera il PDF al volo così ogni download usa le impostazioni correnti
        pdf_base64 = PDFService.generate_pdf_from_registration(registration)
        if not pdf_base64:
            raise HTTPException(status_code=500, detail="Errore nella generazione del PDF")

        await db.registrations.update_one(
            {"id": registration_id},
            {"$set": {"document_downloaded": True, "document_downloaded_at": datetime.now(timezone.utc).isoformat()}}
        )
        return {
            "pdf_base64": pdf_base64,
            "filename": f"iscrizione_{registration['first_name']}_{registration['last_name']}_{registration_id[:8]}.pdf"
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Errore nel download PDF: {e}")
        raise HTTPException(status_code=400, detail=str(e))

@api_router.post("/admin/registrations/{registration_id}/resend-confirmation", dependencies=[Depends(require_admin)])
async def admin_resend_confirmation(registration_id: str):
    try:
        reg = await db.registrations.find_one({"id": registration_id}, {"_id": 0})
        if not reg:
            # l'id può essere anche di un socio senza modulo di iscrizione online
            reg = await db.members.find_one({"id": registration_id}, {"_id": 0})
        if not reg:
            raise HTTPException(status_code=404, detail="Registrazione non trovata")
        email_svc = EmailService()
        await email_svc.send_registration_confirmation(
            email=reg["email"],
            first_name=reg.get("first_name", ""),
            registration_id=registration_id,
        )
        return {"ok": True, "message": "Email di conferma reinviata."}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Errore reinvio email: {e}")
        raise HTTPException(status_code=500, detail=str(e))

async def _wipe_registration(reg: dict):
    """Cancella i dati sensibili di un'iscrizione e il PDF; restano solo i dati principali e il numero tessera."""
    cleaned = {
        "id": reg["id"],
        "first_name": reg.get("first_name", ""),
        "last_name": reg.get("last_name", ""),
        "email": reg.get("email", ""),
        "phone": reg.get("phone", ""),
        "referral": reg.get("referral"),
        "tessera_number": reg.get("tessera_number"),
        "promoted_to_member_at": reg.get("promoted_to_member_at"),
        "status": "archived",
        "created_at": reg.get("created_at"),
        "document_downloaded": True,
        "document_deleted_at": datetime.now(timezone.utc).isoformat(),
        "completed_migrated": True,
    }
    await db.registrations.replace_one({"id": reg["id"]}, cleaned)

# AGGIUNTO: Endpoint per approvare ufficialmente e tesserare l'utente inserendolo in "members"
@api_router.post("/admin/registrations/{registration_id}/approve", dependencies=[Depends(require_admin)])
async def admin_approve_registration(registration_id: str):
    try:
        registration = await db.registrations.find_one({"id": registration_id}, {"_id": 0})
        if not registration:
            raise HTTPException(status_code=404, detail="Registrazione non trovata")
        
        tessera_num = registration.get("tessera_number")
        if tessera_num:
            conflict = await db.members.find_one({"tessera_number": tessera_num}, {"_id": 0, "first_name": 1, "last_name": 1})
            if conflict:
                name = f"{conflict.get('first_name', '')} {conflict.get('last_name', '')}".strip()
                raise HTTPException(status_code=409, detail=f"Il numero tessera #{tessera_num} è già assegnato a {name}. Aggiorna il numero prima di approvare.")
        member = Member(
            first_name=registration["first_name"],
            last_name=registration["last_name"],
            email=registration["email"].lower(),
            phone=registration.get("phone"),
            tessera_number=tessera_num,
            notes=f"Iscritto via Form Iscrizione Soci. Tipo: {registration.get('referral', 'Non specificato')}"
        )
        member_doc = member.model_dump()
        member_doc["joined_at"] = member_doc["joined_at"].isoformat()
        
        await db.members.insert_one(member_doc)
        await db.registrations.update_one(
            {"id": registration_id},
            {"$set": {"status": "approved", "promoted_to_member_at": datetime.now(timezone.utc).isoformat()}}
        )
        return {"ok": True, "message": f"Socio {member.first_name} creato correttamente."}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Errore nell'approvazione: {e}")
        raise HTTPException(status_code=400, detail=str(e))

async def _get_member_emails() -> set:
    try:
        cursor = db.members.find({}, {"email": 1, "_id": 0})
        docs = await cursor.to_list(10000)
        return {(d.get("email") or "").lower() for d in docs if d.get("email")}
    except:
        return set()

async def _store_recovered_consents(registration_id: str, pdf_base64: Optional[str]) -> dict:
    """Le iscrizioni vecchie non hanno salvato i consensi telefono/chat: si rileggono dal PDF originale e si salvano."""
    consents = (
        PDFService.read_consents(pdf_base64)
        if pdf_base64
        else {"consenso_telefono": None, "consenso_chat": None}
    )
    await db.registrations.update_one({"id": registration_id}, {"$set": consents})
    return consents

_RECORD_REG_FIELDS = (
    "data_nascita", "luogo_nascita", "codice_fiscale", "cittadinanza", "cellulare",
    "indirizzo", "comune", "provincia", "cap",
    "documento_tipo", "documento_numero", "documento_rilasciato", "documento_data",
    "is_minorenne", "genitore_nome", "genitore_cognome", "genitore_luogo_nascita",
    "genitore_data_nascita", "genitore_codice_fiscale", "genitore_telefono",
    "genitore_documento_tipo", "genitore_documento_numero",
    "consenso_comunicazioni", "consenso_pubblico", "consenso_telefono", "consenso_chat",
    "consenso_privacy", "consenso_dati", "metodo_pagamento", "payment_completed", "referral",
)

def _member_record(m: Optional[dict], r: Optional[dict]) -> dict:
    """Riga completa di un socio: dati principali dal socio, dati del modulo dall'iscrizione (se ancora presenti)."""
    m, r = m or {}, r or {}
    row = {
        "tessera_number": m.get("tessera_number") or r.get("tessera_number") or "",
        "first_name": m.get("first_name") or r.get("first_name") or "",
        "last_name": m.get("last_name") or r.get("last_name") or "",
        "email": m.get("email") or r.get("email") or "",
        "phone": r.get("phone") or m.get("phone") or "",
        "is_fondatore": bool(m.get("is_fondatore")),
        "joined_at": m.get("joined_at") or r.get("promoted_to_member_at") or "",
        "created_at": r.get("created_at") or "",
        "notes": m.get("notes") or "",
        "has_registration_data": bool(r.get("codice_fiscale")),
    }
    for f in _RECORD_REG_FIELDS:
        row[f] = r.get(f)
    return row

def _reg_rank(r: dict):
    return (0 if r.get("status") == "archived" else 1, 1 if r.get("status") == "approved" else 0, str(r.get("created_at") or ""))

@api_router.get("/admin/members/{member_id}/record", dependencies=[Depends(require_admin)])
async def admin_member_record(member_id: str):
    """Tutti i dati di un socio (anagrafica + modulo di iscrizione, se non ancora cancellato) per copiarli nel proprio Excel."""
    m = await db.members.find_one({"id": member_id}, {"_id": 0})
    if not m:
        raise HTTPException(status_code=404, detail="Socio non trovato")
    regs = []
    email = (m.get("email") or "").strip()
    if email:
        rx = re.compile(f"^{re.escape(email)}$", re.IGNORECASE)
        regs = await db.registrations.find({"email": rx}, {"_id": 0, "pdf_base64": 0}).to_list(100)
    reg = max(regs, key=_reg_rank) if regs else None
    if reg and reg.get("status") != "archived" and "consenso_telefono" not in reg:
        original = await db.registrations.find_one({"id": reg["id"]}, {"_id": 0, "pdf_base64": 1})
        reg.update(await _store_recovered_consents(reg["id"], (original or {}).get("pdf_base64")))
    return {"row": _member_record(m, reg)}

# ── Idee di eventi ────────────────────────────────────────────────────────────
# Definite prima della rotta generica di eliminazione, che altrimenti intercetterebbe /admin/event-ideas/{id}.

_IDEA_CATEGORIES = ("sede_rareca", "salute", "lab_creativi", "natura", "club", "altro")  # come nel calendario

class EventIdeaIn(BaseModel):
    title: str
    description: Optional[str] = ""
    date: Optional[str] = ""  # "YYYY-MM-DD"; vuota = nessuna data
    location: Optional[str] = ""
    category: Optional[str] = ""  # una delle categorie del calendario; vuota = nessuna
    month: Optional[str] = ""  # mese di riferimento "YYYY-MM"; con una data vale il mese della data

def _clean_event_idea(body: EventIdeaIn) -> dict:
    title = (body.title or "").strip()
    if not title:
        raise HTTPException(status_code=400, detail="Il titolo è obbligatorio")
    date = (body.date or "").strip()
    if date:
        try:
            datetime.strptime(date, "%Y-%m-%d")
        except ValueError:
            raise HTTPException(status_code=400, detail="Data non valida")
    category = (body.category or "").strip()
    if category and category not in _IDEA_CATEGORIES:
        raise HTTPException(status_code=400, detail="Categoria non valida")
    month = (body.month or "").strip()
    if month and not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", month):
        raise HTTPException(status_code=400, detail="Mese non valido")
    if date:
        month = date[:7]
    return {
        "title": title,
        "description": (body.description or "").strip(),
        "date": date,
        "location": (body.location or "").strip(),
        "category": category,
        "month": month,
    }

async def _sync_idea_calendar(idea: dict) -> Optional[str]:
    """Un'idea con data e luogo vive nel calendario come bozza ("in modifica"); un evento già ufficiale non viene toccato."""
    event = None
    if idea.get("event_id"):
        event = await db.events.find_one({"id": idea["event_id"]}, {"_id": 0, "id": 1, "is_draft": 1})
    if event is not None and event.get("is_draft") is not True:
        return idea["event_id"]
    if not (idea.get("date") and idea.get("location")):
        if event is not None:
            await db.events.delete_one({"id": event["id"]})
        return None
    fields = {
        "title": idea["title"],
        "date": idea["date"],
        "location": idea["location"],
        "description": idea.get("description") or "",
        "calendar_category": idea.get("category") or "altro",
        "calendar_notes": idea.get("description") or None,
    }
    if event is not None:
        await db.events.update_one({"id": event["id"]}, {"$set": fields})
        return event["id"]
    event_id = str(uuid.uuid4())
    await db.events.insert_one({
        "id": event_id,
        "slug": make_slug(idea["title"]) + "-" + event_id[-4:],
        "calendar_organizer": None,
        "calendar_status": "tentative",
        "is_draft": True,
        "idea_id": idea["id"],
        "time": "19:00",
        "emoji": "📅",
        "spots": 20,
        "max_participants": 20,
        "contributo": 0.0,
        "featured": False,
        "categories": [],
        "created_at": datetime.utcnow().isoformat(),
        **fields,
    })
    return event_id

@api_router.get("/admin/event-ideas", dependencies=[Depends(require_admin)])
async def list_event_ideas():
    ideas = await db.event_ideas.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    ids = [i["event_id"] for i in ideas if i.get("event_id")]
    events = {}
    if ids:
        found = await db.events.find({"id": {"$in": ids}}, {"_id": 0, "id": 1, "is_draft": 1, "date": 1}).to_list(1000)
        events = {e["id"]: e for e in found}
    for idea in ideas:
        event = events.get(idea.get("event_id"))
        if event is None:
            idea["event_state"] = "missing" if idea.get("event_id") else "none"
            idea["event_date"] = None
        else:
            idea["event_state"] = "draft" if event.get("is_draft") is True else "official"
            idea["event_date"] = (event.get("date") or "")[:10] or None
    return ideas

@api_router.post("/admin/event-ideas", dependencies=[Depends(require_admin)])
async def create_event_idea(body: EventIdeaIn):
    idea = {"id": str(uuid.uuid4()), **_clean_event_idea(body), "event_id": None, "created_at": datetime.utcnow().isoformat()}
    idea["event_id"] = await _sync_idea_calendar(idea)
    await db.event_ideas.insert_one(dict(idea))
    return idea

@api_router.put("/admin/event-ideas/{idea_id}", dependencies=[Depends(require_admin)])
async def update_event_idea(idea_id: str, body: EventIdeaIn):
    idea = await db.event_ideas.find_one({"id": idea_id}, {"_id": 0})
    if idea is None:
        raise HTTPException(status_code=404, detail="Idea non trovata")
    idea.update(_clean_event_idea(body))
    idea["event_id"] = await _sync_idea_calendar(idea)
    await db.event_ideas.update_one(
        {"id": idea_id},
        {"$set": {k: idea[k] for k in ("title", "description", "date", "location", "category", "month", "event_id")}},
    )
    return idea

@api_router.delete("/admin/event-ideas/{idea_id}", dependencies=[Depends(require_admin)])
async def delete_event_idea(idea_id: str):
    idea = await db.event_ideas.find_one({"id": idea_id}, {"_id": 0, "event_id": 1})
    if idea is None:
        raise HTTPException(status_code=404, detail="Idea non trovata")
    if idea.get("event_id"):
        await db.events.delete_one({"id": idea["event_id"], "is_draft": True})
    await db.event_ideas.delete_one({"id": idea_id})
    return {"ok": True}

@api_router.delete("/admin/{collection}/{doc_id}", dependencies=[Depends(require_admin)])
async def admin_delete(collection: str, doc_id: str):
    allowed = {
        "event-signups": "event_signups",
        "memberships": "memberships",
        "contacts": "contacts",
        "events": "events",
        "calendar-events": "events",
        "members": "members",
        "registrations": "registrations",
        "reviews": "reviews",
        "proposals": "proposals",
        "books": "books",
        "films": "films",
        "film-proposals": "film_proposals",
        "film-reviews": "film_reviews",
        "missions": "missions",
    }
    if collection not in allowed:
        raise HTTPException(status_code=400, detail="Collezione non valida")
    
    target_collection = allowed[collection]

    if target_collection == "event_signups":
        signup = await db.event_signups.find_one({"id": doc_id})
        if signup:
            if signup.get("confirmed") is True:
                # Restituisce tutti i posti della prenotazione (persona principale + accompagnatori)
                await db.events.update_one(
                    {"id": signup["event_id"]},
                    {"$inc": {"spots": signup.get("num_persone") or 1}}
                )
            # Non inviare email di cancellazione per le voci in lista di attesa
            if signup.get("email") and not signup.get("is_waitlist"):
                try:
                    event = await db.events.find_one({"id": signup.get("event_id", "")}, {"_id": 0})
                    email_svc = EmailService()
                    await email_svc.send_event_cancellation(
                        email=signup["email"],
                        name=signup.get("name", ""),
                        event_title=(event.get("title") if event else None) or signup.get("event_title", ""),
                        event_date=(event.get("date") if event else "") or "",
                        event_time=(event.get("time") if event else "") or "",
                        event_location=(event.get("location") if event else "") or "",
                    )
                except Exception as e:
                    logger.warning(f"Email cancellazione evento non inviata: {e}")

    res = await db[target_collection].delete_one({"id": doc_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Documento non trovato")
        
    return {"ok": True}

# ========== ADMIN: MEMBERS ==========
async def _migrate_archived_registrations():
    """Chi era già archiviato (dati sensibili cancellati) risulta con la pratica completa al 100%."""
    now_iso = datetime.now(timezone.utc).isoformat()
    async for reg in db.registrations.find(
        {"status": "archived", "completed_migrated": {"$ne": True}},
        {"_id": 0, "id": 1, "email": 1, "document_deleted_at": 1},
    ):
        email = (reg.get("email") or "").strip()
        if email:
            rx = re.compile(f"^{re.escape(email)}$", re.IGNORECASE)
            await db.members.update_many(
                {"email": rx, "completed": {"$ne": True}},
                {"$set": {
                    "checklist.visionato": True,
                    "checklist.tessera": True,
                    "checklist.pdf_scaricato": True,
                    "checklist.stampato": True,
                    "checklist.dati_cancellati": True,
                    "completed": True,
                    "completed_at": reg.get("document_deleted_at") or now_iso,
                }},
            )
        await db.registrations.update_one({"id": reg["id"]}, {"$set": {"completed_migrated": True}})

@api_router.get("/admin/members", dependencies=[Depends(require_admin)])
async def admin_get_members():
    try:
        await _migrate_archived_registrations()
    except Exception as e:
        logger.warning(f"Migrazione soci archiviati non riuscita: {e}")
    docs = await db.members.find({}, {"_id": 0}).sort("joined_at", -1).to_list(10000)
    return docs

_CHECKLIST_REQUIRED = {
    "visionato": "Visionato",
    "tessera": "Tessera assegnata",
    "pdf_scaricato": "PDF scaricato",
    "stampato": "Stampato",
}

class ChecklistUpdate(BaseModel):
    visionato: Optional[bool] = None
    tessera: Optional[bool] = None
    pdf_scaricato: Optional[bool] = None
    stampato: Optional[bool] = None
    modulo_firmato: Optional[bool] = None

@api_router.patch("/admin/members/{member_id}/checklist", dependencies=[Depends(require_admin)])
async def admin_update_member_checklist(member_id: str, payload: ChecklistUpdate):
    changes = {k: v for k, v in payload.model_dump().items() if v is not None}
    if not changes:
        raise HTTPException(status_code=400, detail="Niente da aggiornare")
    member = await db.members.find_one({"id": member_id}, {"_id": 0, "completed": 1})
    if member is None:
        raise HTTPException(status_code=404, detail="Socio non trovato")
    if member.get("completed") and any(k in _CHECKLIST_REQUIRED for k in changes):
        raise HTTPException(status_code=400, detail="Pratica già completata: si può modificare solo il modulo firmato.")
    await db.members.update_one({"id": member_id}, {"$set": {f"checklist.{k}": v for k, v in changes.items()}})
    return {"ok": True}

class CompleteMember(BaseModel):
    confirm_no_registration: bool = False

@api_router.post("/admin/members/{member_id}/complete", dependencies=[Depends(require_admin)])
async def admin_complete_member(member_id: str, payload: CompleteMember):
    """Pratica al 100%: cancella i dati sensibili dell'iscrizione e sposta il socio in 'Tesseramento completato'."""
    member = await db.members.find_one({"id": member_id}, {"_id": 0})
    if not member:
        raise HTTPException(status_code=404, detail="Socio non trovato")
    if member.get("completed"):
        return {"ok": True, "already_completed": True, "wiped": 0}
    checklist = member.get("checklist") or {}
    missing = [label for key, label in _CHECKLIST_REQUIRED.items() if not checklist.get(key)]
    if missing:
        raise HTTPException(status_code=400, detail="Prima di completare spunta: " + ", ".join(missing))

    regs = []
    email = (member.get("email") or "").strip()
    if email:
        rx = re.compile(f"^{re.escape(email)}$", re.IGNORECASE)
        regs = await db.registrations.find({"email": rx}, {"_id": 0, "pdf_base64": 0}).to_list(100)
    if not regs and not payload.confirm_no_registration:
        return {"ok": False, "needs_confirmation": True, "reason": "registration_not_found"}

    live = [r for r in regs if r.get("status") != "archived"]
    for reg in live:
        await _wipe_registration(reg)
    await db.members.update_one(
        {"id": member_id},
        {"$set": {
            "checklist.dati_cancellati": True,
            "completed": True,
            "completed_at": datetime.now(timezone.utc).isoformat(),
        }},
    )
    return {"ok": True, "wiped": len(live)}

@api_router.delete("/admin/members/{member_id}/purge", dependencies=[Depends(require_admin)])
async def admin_purge_member(member_id: str):
    """Elimina il socio e le sue iscrizioni (stessa email)."""
    member = await db.members.find_one({"id": member_id}, {"_id": 0, "email": 1})
    if member is None:
        raise HTTPException(status_code=404, detail="Socio non trovato")
    deleted = 0
    email = (member.get("email") or "").strip()
    if email:
        rx = re.compile(f"^{re.escape(email)}$", re.IGNORECASE)
        deleted = (await db.registrations.delete_many({"email": rx})).deleted_count
    await db.members.delete_one({"id": member_id})
    return {"ok": True, "registrations_deleted": deleted}

@api_router.post("/admin/members", response_model=Member, dependencies=[Depends(require_admin)])
async def admin_create_member(payload: MemberCreate):
    email = payload.email.lower()
    existing = await db.members.find_one({"email": email})
    if existing:
        raise HTTPException(status_code=409, detail="Esiste già un socio con questa email")
    tessera = (payload.tessera_number or "").strip()
    if tessera:
        await _raise_if_tessera_taken(tessera, email)
    obj = Member(**{**payload.model_dump(), "email": email})
    doc = obj.model_dump()
    doc["joined_at"] = doc["joined_at"].isoformat()
    await db.members.insert_one(doc)
    if tessera:
        await _set_tessera_everywhere(email, tessera)
    return obj

@api_router.put("/admin/members/{member_id}", response_model=Member, dependencies=[Depends(require_admin)])
async def admin_update_member(member_id: str, payload: MemberUpdate):
    update = {k: v for k, v in payload.model_dump().items() if v is not None}
    if "email" in update:
        update["email"] = update["email"].lower()
    if not update:
        raise HTTPException(status_code=400, detail="Niente da aggiornare")
    current = await db.members.find_one({"id": member_id}, {"_id": 0, "email": 1})
    if current is None:
        raise HTTPException(status_code=404, detail="Socio non trovato")
    if "tessera_number" in update:
        num = (update["tessera_number"] or "").strip()
        if num:
            await _raise_if_tessera_taken(num, current.get("email"))
        update["tessera_number"] = num or None
    await db.members.update_one({"id": member_id}, {"$set": update})
    if "tessera_number" in update:
        await _set_tessera_everywhere(update.get("email") or current.get("email"), update["tessera_number"])
    doc = await db.members.find_one({"id": member_id}, {"_id": 0})
    return doc

@api_router.post("/admin/members/from-request/{request_id}", response_model=Member, dependencies=[Depends(require_admin)])
async def admin_member_from_request(request_id: str, body: Optional[dict] = None):
    req = await db.memberships.find_one({"id": request_id}, {"_id": 0})
    if not req:
        raise HTTPException(status_code=404, detail="Richiesta non trovata")
    email = (req.get("email") or "").lower()
    existing = await db.members.find_one({"email": email})
    if existing:
        raise HTTPException(status_code=409, detail="Già nel registro tesserati")
    member = Member(
        first_name=req.get("first_name", ""),
        last_name=req.get("last_name", ""),
        email=email,
        phone=req.get("phone"),
        tessera_number=(body or {}).get("tessera_number") if body else None,
        notes=req.get("motivation"),
    )
    doc = member.model_dump()
    doc["joined_at"] = doc["joined_at"].isoformat()
    await db.members.insert_one(doc)
    return member

@api_router.post("/admin/event-signups/{signup_id}/confirm", dependencies=[Depends(require_admin)])
async def confirm_event_signup(signup_id: str):
    signup = await db.event_signups.find_one({"id": signup_id}, {"_id": 0})
    if not signup:
        raise HTTPException(status_code=404, detail="Iscrizione non trovata")
    
    event = await db.events.find_one({"id": signup["event_id"]}, {"_id": 0})
    if not event:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    
    num_persone = signup.get("num_persone", 1)
    if event.get("spots", 0) < num_persone:
        raise HTTPException(status_code=400, detail=f"Posti insufficienti (richiesti {num_persone}, disponibili {event.get('spots', 0)})")
    
    await db.events.update_one(
        {"id": signup["event_id"]},
        {"$inc": {"spots": -num_persone}}
    )
    await db.event_signups.update_one(
        {"id": signup_id},
        {"$set": {"confirmed": True}}
    )

    to_email = signup.get("email", "")
    event_title = event.get("title", signup.get("event_title", ""))
    event_date = event.get("date", "")
    event_time = event.get("time", "")
    event_location = event.get("location", "")
    cancel_url = f"https://www.tramavivaaps.com/cancella/{signup.get('cancel_token', '')}"
    try:
        email_svc = EmailService()
        await email_svc.send_event_confirmation(
            email=to_email,
            name=signup.get("name", ""),
            event_title=event_title,
            event_date=event_date,
            event_time=event_time,
            event_location=event_location,
            cancel_url=cancel_url,
            serata_url=_serata_url(event, signup),
        )
        logger.info(f"Email conferma evento inviata a {to_email}")
    except Exception as e:
        logger.error(f"Email conferma evento NON inviata a {to_email}: {e}", exc_info=True)

    for ospite in signup.get("ospiti", []):
        ospite_email = ospite.get("email", "")
        if not ospite_email:
            continue
        ospite_name = f"{ospite.get('nome', '')} {ospite.get('cognome', '')}".strip()
        try:
            email_svc = EmailService()
            await email_svc.send_event_confirmation(
                email=ospite_email,
                name=ospite_name,
                event_title=event_title,
                event_date=event_date,
                event_time=event_time,
                event_location=event_location,
            )
            logger.info(f"Email conferma evento inviata a ospite {ospite_email}")
        except Exception as e:
            logger.warning(f"Email conferma evento NON inviata a ospite {ospite_email}: {e}")

    return {"ok": True, "spots_remaining": event["spots"] - 1}

@api_router.patch("/admin/event-signups/{signup_id}/remove-guest", dependencies=[Depends(require_admin)])
async def remove_event_signup_guest(signup_id: str, body: dict):
    """Rimuove un accompagnatore dalla prenotazione per indice (0-based nell'array ospiti)."""
    guest_index = body.get("guest_index")
    if guest_index is None:
        raise HTTPException(status_code=400, detail="guest_index richiesto")
    signup = await db.event_signups.find_one({"id": signup_id}, {"_id": 0})
    if not signup:
        raise HTTPException(status_code=404, detail="Prenotazione non trovata")
    ospiti = signup.get("ospiti", [])
    if guest_index < 0 or guest_index >= len(ospiti):
        raise HTTPException(status_code=400, detail="Indice ospite non valido")
    ospiti.pop(guest_index)
    new_num = max(1, (signup.get("num_persone", 1) - 1))
    await db.event_signups.update_one(
        {"id": signup_id},
        {"$set": {"ospiti": ospiti, "num_persone": new_num}}
    )
    doc = await db.event_signups.find_one({"id": signup_id}, {"_id": 0})
    return doc

@api_router.post("/admin/events/{event_id}/send-reminder", dependencies=[Depends(require_admin)])
async def send_event_reminder(event_id: str):
    import asyncio as _asyncio
    event = await db.events.find_one({"id": event_id}, {"_id": 0, "image_data": 0})
    if not event:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    signups = await db.event_signups.find(
        {"event_id": event_id, "confirmed": True}, {"_id": 0}
    ).to_list(1000)
    if not signups:
        return {"ok": True, "sent": 0, "message": "Nessun iscritto confermato."}

    async def _send_one(s):
        try:
            await EmailService().send_event_reminder(
                email=s.get("email", ""),
                name=s.get("name", ""),
                event_title=event.get("title", ""),
                event_date=event.get("date", ""),
                event_time=event.get("time", ""),
                event_location=event.get("location", ""),
            )
            return True
        except Exception as e:
            logger.warning(f"Reminder non inviato a {s.get('email')}: {e}")
            return False

    semaphore = _asyncio.Semaphore(5)

    async def _send_one_limited(s):
        async with semaphore:
            return await _send_one(s)

    results = await _asyncio.gather(*[_send_one_limited(s) for s in signups])
    return {"ok": True, "sent": sum(results)}

class NotifyParticipantPayload(BaseModel):
    email: str
    name: str
    subject: str
    body_text: str
    notification_type: str

@api_router.post("/admin/events/{event_id}/notify-participant", dependencies=[Depends(require_admin)])
async def notify_event_participant(event_id: str, payload: NotifyParticipantPayload):
    event = await db.events.find_one({"id": event_id}, {"_id": 0, "image_data": 0})
    if not event:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    if not payload.email:
        raise HTTPException(status_code=400, detail="Email destinatario mancante")
    email_svc = EmailService()
    await email_svc.send_participant_notification(
        email=payload.email,
        name=payload.name,
        subject=payload.subject,
        body_text=payload.body_text,
        notification_type=payload.notification_type,
        event_title=event.get("title", ""),
    )
    return {"ok": True}

class BulkNotifyPayload(BaseModel):
    signup_ids: List[str]
    subject: str
    body_text: str
    notification_type: str

@api_router.post("/admin/events/{event_id}/notify-all", dependencies=[Depends(require_admin)])
async def bulk_notify_participants(event_id: str, payload: BulkNotifyPayload):
    import asyncio as _asyncio
    event = await db.events.find_one({"id": event_id}, {"_id": 0, "image_data": 0})
    if not event:
        raise HTTPException(status_code=404, detail="Evento non trovato")

    # Recupera tutti i signup in una sola query
    all_signups = await db.event_signups.find(
        {"id": {"$in": payload.signup_ids}}, {"_id": 0}
    ).to_list(len(payload.signup_ids))

    # Raccoglie tutti i destinatari (registranti + ospiti con email)
    recipients = []
    for s in all_signups:
        if s.get("email"):
            recipients.append({"email": s["email"], "name": s.get("name", "")})
        for ospite in s.get("ospiti", []):
            if ospite.get("email"):
                recipients.append({
                    "email": ospite["email"],
                    "name": f"{ospite.get('nome', '')} {ospite.get('cognome', '')}".strip(),
                })

    # Semaforo: max 5 connessioni SMTP simultanee per non saturare il server
    semaphore = _asyncio.Semaphore(5)

    async def _notify_one(recipient):
        async with semaphore:
            try:
                await EmailService().send_participant_notification(
                    email=recipient["email"], name=recipient["name"],
                    subject=payload.subject, body_text=payload.body_text,
                    notification_type=payload.notification_type, event_title=event.get("title", ""),
                )
                return True
            except Exception as e:
                logger.warning(f"Notifica non inviata a {recipient['email']}: {e}")
                return False

    results = await _asyncio.gather(*[_notify_one(r) for r in recipients])
    sent = sum(results)
    return {"ok": True, "sent": sent, "errors": len(results) - sent}

@api_router.post("/admin/event-signups/bulk-confirm", dependencies=[Depends(require_admin)])
async def bulk_confirm_signups(payload: BulkConfirmPayload):
    confirmed_count = 0
    for signup_id in payload.signup_ids:
        signup = await db.event_signups.find_one({"id": signup_id}, {"_id": 0})
        if not signup or signup.get("confirmed"):
            continue
        event = await db.events.find_one({"id": signup["event_id"]}, {"_id": 0})
        if not event:
            continue
        num_persone = signup.get("num_persone", 1)
        if event.get("spots", 0) < num_persone:
            continue
        await db.events.update_one({"id": signup["event_id"]}, {"$inc": {"spots": -num_persone}})
        await db.event_signups.update_one({"id": signup_id}, {"$set": {"confirmed": True}})
        bulk_title = event.get("title", signup.get("event_title", ""))
        bulk_date = event.get("date", "")
        bulk_time = event.get("time", "")
        bulk_location = event.get("location", "")
        bulk_cancel_url = f"https://www.tramavivaaps.com/cancella/{signup.get('cancel_token', '')}"
        try:
            email_svc = EmailService()
            await email_svc.send_event_confirmation(
                email=signup.get("email", ""),
                name=signup.get("name", ""),
                event_title=bulk_title,
                event_date=bulk_date,
                event_time=bulk_time,
                event_location=bulk_location,
                cancel_url=bulk_cancel_url,
                serata_url=_serata_url(event, signup),
            )
        except Exception as e:
            logger.warning(f"Email conferma non inviata: {e}")
        for ospite in signup.get("ospiti", []):
            ospite_email = ospite.get("email", "")
            if not ospite_email:
                continue
            ospite_name = f"{ospite.get('nome', '')} {ospite.get('cognome', '')}".strip()
            try:
                email_svc = EmailService()
                await email_svc.send_event_confirmation(
                    email=ospite_email,
                    name=ospite_name,
                    event_title=bulk_title,
                    event_date=bulk_date,
                    event_time=bulk_time,
                    event_location=bulk_location,
                )
            except Exception as e:
                logger.warning(f"Email conferma non inviata a ospite {ospite_email}: {e}")
        confirmed_count += 1
    return {"ok": True, "confirmed": confirmed_count}

@api_router.patch("/admin/event-signups/{signup_id}/payment-status", dependencies=[Depends(require_admin)])
async def admin_update_event_signup_payment(signup_id: str, payload: PaymentStatusUpdate):
    res = await db.event_signups.update_one(
        {"id": signup_id},
        {"$set": {"payment_completed": payload.payment_completed}}
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Richiesta non trovata")
    return {"ok": True}

class CollaboratoreUpdate(BaseModel):
    is_collaboratore: bool

@api_router.patch("/admin/event-signups/{signup_id}/collaboratore", dependencies=[Depends(require_admin)])
async def admin_update_event_signup_collaboratore(signup_id: str, payload: CollaboratoreUpdate):
    """Segna (o toglie) un partecipante come collaboratore dell'evento: in Gestione richieste compare in cima alla lista."""
    res = await db.event_signups.update_one(
        {"id": signup_id},
        {"$set": {"is_collaboratore": payload.is_collaboratore}}
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Richiesta non trovata")
    return {"ok": True}

@api_router.delete("/admin/event-signups/{signup_id}/donation", dependencies=[Depends(require_admin)])
async def admin_remove_event_signup_donation(signup_id: str):
    res = await db.event_signups.update_one(
        {"id": signup_id},
        {"$set": {"donazione_volontaria": None}}
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Richiesta non trovata")
    return {"ok": True}

@api_router.get("/admin/events/{event_id}/waitlist", dependencies=[Depends(require_admin)])
async def admin_get_waitlist(event_id: str):
    docs = await db.event_signups.find(
        {"event_id": event_id, "is_waitlist": True},
        {"_id": 0}
    ).sort("created_at", 1).to_list(200)
    return docs

@api_router.post("/admin/event-signups/{signup_id}/promote-from-waitlist", dependencies=[Depends(require_admin)])
async def promote_from_waitlist(signup_id: str):
    signup = await db.event_signups.find_one({"id": signup_id}, {"_id": 0})
    if not signup:
        raise HTTPException(status_code=404, detail="Prenotazione non trovata")
    if not signup.get("is_waitlist"):
        raise HTTPException(status_code=400, detail="Questa prenotazione non è in lista di attesa")
    event = await db.events.find_one({"id": signup["event_id"]}, {"_id": 0})
    if not event:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    num_persone = signup.get("num_persone", 1)
    if event.get("spots", 0) < num_persone:
        raise HTTPException(status_code=400, detail=f"Posti insufficienti (richiesti {num_persone}, disponibili {event.get('spots', 0)})")
    await db.events.update_one({"id": signup["event_id"]}, {"$inc": {"spots": -num_persone}})
    await db.event_signups.update_one({"id": signup_id}, {"$set": {"is_waitlist": False, "confirmed": True}})
    cancel_url = f"https://www.tramavivaaps.com/cancella/{signup.get('cancel_token', '')}"
    try:
        await EmailService().send_event_confirmation(
            email=signup.get("email", ""),
            name=signup.get("name", ""),
            event_title=event.get("title", signup.get("event_title", "")),
            event_date=event.get("date", ""),
            event_time=event.get("time", ""),
            event_location=event.get("location", ""),
            cancel_url=cancel_url,
            serata_url=_serata_url(event, signup),
        )
    except Exception as e:
        logger.warning(f"Email promozione lista attesa non inviata: {e}")
    return {"ok": True, "spots_remaining": event["spots"] - num_persone}

# ATTENZIONE: questa rotta non viene mai raggiunta. DELETE /admin/event-signups/{id} è preso prima dalla
# rotta generica /admin/{collection}/{doc_id} (più in alto), che restituisce i posti e manda l'email di cancellazione.
@api_router.delete("/admin/event-signups/{signup_id}", dependencies=[Depends(require_admin)])
async def admin_delete_event_signup(signup_id: str):
    signup = await db.event_signups.find_one({"id": signup_id}, {"_id": 0})
    if not signup:
        raise HTTPException(status_code=404, detail="Prenotazione non trovata")
    if signup.get("confirmed"):
        num_persone = signup.get("num_persone", 1)
        await db.events.update_one({"id": signup["event_id"]}, {"$inc": {"spots": num_persone}})
    await db.event_signups.delete_one({"id": signup_id})
    return {"ok": True}

# ========== ADMIN: EVENTS ==========
@api_router.get("/admin/events", dependencies=[Depends(require_admin)])
async def admin_get_events():
    docs = await db.events.find({"is_draft": {"$ne": True}}, {"_id": 0, "image_data": 0}).sort("date", 1).to_list(1000)
    return docs

class CatalogDetailsRequest(BaseModel):
    """Il risultato scelto fra quelli di /catalog/search, da completare con trama, genere e regista."""
    type: str = "book"
    source: str = Field(default="", max_length=20)
    id: str = Field(default="", max_length=60)
    title: str = Field(default="", max_length=300)
    author: str = Field(default="", max_length=300)
    year: str = Field(default="", max_length=10)
    cover_url: str = Field(default="", max_length=500)
    description: str = Field(default="", max_length=3000)
    genre: str = Field(default="", max_length=60)
    pages: Optional[int] = None
    isbns: List[str] = Field(default_factory=list, max_length=6)   # edizioni trovate nell'OPAC SBN
    ol_id: str = Field(default="", max_length=60)                  # la stessa opera su Open Library


@api_router.get("/catalog/search")
async def catalog_search(q: str, type: str = "book"):
    """Mentre il socio scrive il titolo: libri (Open Library, Google Books), film (TMDB) o giochi (Wikidata)."""
    q = (q or "").strip()[:120]
    if len(q) < 2:
        return {"results": []}
    try:
        if type == "movie":
            results = await catalog_service.search_movies(q)
            if results is None:
                raise HTTPException(status_code=503, detail="Ricerca film non configurata")
            return {"results": results}
        if type == "game":
            return {"results": await catalog_service.search_games(q) or []}
        return {"results": await catalog_service.search_books(q)}
    except HTTPException:
        raise
    except Exception as e:
        logger.warning(f"Ricerca nel catalogo non riuscita ({type}, {q!r}): {e}")
        return {"results": []}


@api_router.post("/catalog/details")
async def catalog_details(payload: CatalogDetailsRequest):
    """Tutti i dati del libro o film scelto, pronti per i campi del modulo."""
    try:
        if payload.type == "movie":
            data = await catalog_service.movie_details(payload.id)
        elif payload.type == "game":
            data = await catalog_service.game_details(payload.id)
        else:
            data = await catalog_service.book_details(payload.model_dump())
    except Exception as e:
        logger.warning(f"Dettagli dal catalogo non riusciti ({payload.type}, {payload.id}): {e}")
        data = None
    if not data:
        raise HTTPException(status_code=404, detail="Dettagli non trovati")
    return data


@api_router.get("/cover-search")
async def cover_search(q: str, type: str = "book"):
    import httpx, asyncio
    if type == "movie":
        tmdb_token = os.environ.get("TMDB_READ_TOKEN", "")
        if not tmdb_token:
            raise HTTPException(status_code=503, detail="TMDB non configurato")
        async with httpx.AsyncClient(timeout=8) as client:
            r = await client.get(
                "https://api.themoviedb.org/3/search/movie",
                params={"query": q, "language": "it-IT", "page": 1},
                headers={"Authorization": f"Bearer {tmdb_token}"}
            )
        results = []
        for item in r.json().get("results", [])[:12]:
            poster = item.get("poster_path")
            if poster:
                results.append({
                    "title": item.get("title", ""),
                    "year": (item.get("release_date", "") or "")[:4],
                    "thumb": f"https://image.tmdb.org/t/p/w200{poster}",
                    "image": f"https://image.tmdb.org/t/p/w500{poster}",
                })
        return {"results": results}

    # Books: Google Books + Open Library concurrently for best coverage
    async with httpx.AsyncClient(timeout=8) as client:
        try:
            gb_r, ol_r = await asyncio.gather(
                client.get("https://www.googleapis.com/books/v1/volumes",
                           params={"q": q, "maxResults": 15, "printType": "books"}),
                client.get("https://openlibrary.org/search.json",
                           params={"title": q, "limit": 15, "fields": "key,title,author_name,cover_i"}),
                return_exceptions=True
            )
        except Exception:
            return {"results": []}

    results = []
    seen: set = set()

    if not isinstance(gb_r, Exception) and gb_r.status_code == 200:
        for item in gb_r.json().get("items", []):
            info = item.get("volumeInfo", {})
            links = info.get("imageLinks", {})
            thumb = links.get("thumbnail") or links.get("smallThumbnail")
            if not thumb:
                continue
            thumb = thumb.replace("http://", "https://")
            image = thumb.replace("zoom=1", "zoom=3").replace("&edge=curl", "")
            title = info.get("title", "")
            key = title.lower()[:40]
            if key not in seen:
                seen.add(key)
                results.append({"title": title, "year": (info.get("publishedDate", "") or "")[:4], "thumb": thumb, "image": image})

    if not isinstance(ol_r, Exception) and ol_r.status_code == 200:
        for item in ol_r.json().get("docs", []):
            cover_i = item.get("cover_i")
            if not cover_i:
                continue
            title = item.get("title", "")
            key = title.lower()[:40]
            if key in seen:
                continue
            seen.add(key)
            results.append({
                "title": title,
                "year": "",
                "thumb": f"https://covers.openlibrary.org/b/id/{cover_i}-M.jpg",
                "image": f"https://covers.openlibrary.org/b/id/{cover_i}-L.jpg",
            })
            if len(results) >= 15:
                break

    return {"results": results}

@api_router.post("/admin/events/{event_id}/image", dependencies=[Depends(require_admin)])
async def admin_upload_event_image(event_id: str, payload: ImageUpload):
    source = payload.source_url or payload.image_data
    if not source:
        raise HTTPException(status_code=400, detail="Nessuna immagine fornita")
    image_url = await _upload_to_cloudinary(source, folder="tramaviva/events")
    if image_url:
        update = {"$set": {"has_image": True, "image_url": image_url}, "$unset": {"image_data": ""}}
    else:
        update = {"$set": {"image_data": payload.image_data, "has_image": True}}
    res = await db.events.update_one({"id": event_id}, update)
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    return {"ok": True, "image_url": image_url}

@api_router.delete("/admin/events/{event_id}/image", dependencies=[Depends(require_admin)])
async def admin_delete_event_image(event_id: str):
    res = await db.events.update_one(
        {"id": event_id},
        {"$set": {"has_image": False}, "$unset": {"image_data": "", "image_url": ""}}
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    return {"ok": True}

@api_router.post("/admin/events", response_model=Event, dependencies=[Depends(require_admin)])
async def admin_create_event(payload: EventCreate):
    data = payload.model_dump()
    data["id"] = str(uuid.uuid4())
    data["slug"] = (data.get("slug") or make_slug(data["title"])) + "-" + data["id"][:6]
    if data.get("max_participants") is None:
        data["max_participants"] = data["spots"]
    await db.events.insert_one(dict(data))
    return Event(**data)

@api_router.put("/admin/events/{event_id}", response_model=Event, dependencies=[Depends(require_admin)])
async def admin_update_event(event_id: str, payload: EventUpdate):
    update = {k: v for k, v in payload.model_dump().items() if v is not None}
    if not update:
        raise HTTPException(status_code=400, detail="Niente da aggiornare")
    if "max_participants" in update:
        pipeline = [
            {"$match": {"event_id": event_id, "confirmed": True}},
            {"$group": {"_id": None, "total": {"$sum": {"$ifNull": ["$num_persone", 1]}}}}
        ]
        result = await db.event_signups.aggregate(pipeline).to_list(1)
        confirmed_ppl = result[0]["total"] if result else 0
        update["spots"] = max(0, update["max_participants"] - confirmed_ppl)
    res = await db.events.update_one({"id": event_id}, {"$set": update})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    doc = await db.events.find_one({"id": event_id}, {"_id": 0})
    return doc

# ========== BOOKS: PUBLIC ==========

@api_router.get("/books")
async def get_books():
    docs = await db.books.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return docs

@api_router.get("/books/{book_id}")
async def get_book(book_id: str):
    doc = await db.books.find_one({"id": book_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Libro non trovato")
    return doc

@api_router.get("/bookshelf/rows")
async def bookshelf_rows():
    """La libreria del Club del Libro, come la ludoteca: tutti i libri proposti finora e quelli letti dal club,
    senza doppioni (stesso titolo), in una fila per ogni genere. I libri della biblioteca condivisa (le copie
    da prestare) non ci sono: hanno la loro sezione."""
    proposals = await db.proposals.find({}, {"_id": 0, "voters": 0, "pre_rush_voters": 0, "nome": 0, "cognome": 0}) \
        .sort("proposed_month", -1).to_list(5000)
    books = await db.books.find({"is_library_book": {"$ne": True}},
                                {"_id": 0, "id": 1, "title": 1, "author": 1, "cover_url": 1, "genre": 1, "description": 1,
                                 "status": 1, "reading_month": 1}).to_list(2000)
    shelf: Dict[str, dict] = {}

    def entry(title: str) -> Optional[dict]:
        key = _search_text(title)
        if not key:
            return None
        if key not in shelf:
            shelf[key] = {"key": key, "title": title.strip(), "author": "", "cover_url": "", "genre": "", "description": "",
                          "times_proposed": 0, "votes": 0, "months": [], "book_id": None, "status": None, "winner": False}
        return shelf[key]

    for b in books:  # i libri del club per primi: i loro dati sono quelli curati dall'admin
        e = entry(b.get("title") or "")
        if e is None:
            continue
        e.update({"book_id": b.get("id"), "status": b.get("status"), "title": (b.get("title") or "").strip()})
        for f in ("author", "cover_url", "genre", "description"):
            if b.get(f) and not e[f]:
                e[f] = b[f]
    for p in proposals:  # dalla più recente: i campi vuoti si completano con la proposta più nuova che li ha
        e = entry(p.get("title") or "")
        if e is None:
            continue
        e["times_proposed"] += 1
        e["votes"] += p.get("votes") or 0
        e["winner"] = e["winner"] or bool(p.get("is_winner"))
        if p.get("proposed_month") and p["proposed_month"] not in e["months"]:
            e["months"].append(p["proposed_month"])
        for f in ("author", "cover_url", "genre", "description"):
            if p.get(f) and not e[f]:
                e[f] = p[f]

    def order(e):  # prima i libri letti insieme, poi i più proposti e votati
        return (0 if e["book_id"] else 1, -e["times_proposed"], -e["votes"], e["title"].lower())

    by_genre: Dict[str, list] = {}
    for e in shelf.values():
        e["description"] = (e["description"] or "")[:600]
        by_genre.setdefault((e["genre"] or "").strip(), []).append(e)
    rows = [{"slug": make_slug(g) or "genere", "genre": g, "title": g, "total": len(items), "books": sorted(items, key=order)}
            for g, items in sorted(by_genre.items(), key=lambda kv: (-len(kv[1]), kv[0].lower())) if g]
    if by_genre.get(""):
        rows.append({"slug": "senza-genere", "genre": "", "title": "Senza genere", "total": len(by_genre[""]),
                     "books": sorted(by_genre[""], key=order)})
    return {"rows": rows, "total": len(shelf), "read": sum(1 for e in shelf.values() if e["book_id"])}

# ========== BOOK PROPOSALS: PUBLIC ==========

@api_router.get("/proposals")
async def get_proposals(month: Optional[str] = None):
    query = {"proposed_month": month} if month else {}
    docs = await db.proposals.find(query, {"_id": 0}).sort("votes", -1).to_list(1000)
    return docs

@api_router.post("/proposals")
async def create_proposal(payload: BookProposalCreate):
    if not payload.title.strip() or not payload.author.strip():
        raise HTTPException(status_code=400, detail="Titolo e autore sono obbligatori")
    month = payload.proposed_month or datetime.now(timezone.utc).strftime("%Y-%m")
    obj = BookProposal(
        title=payload.title.strip(),
        author=payload.author.strip(),
        cover_url=payload.cover_url or None,
        genre=payload.genre or None,
        description=payload.description or None,
        proposed_month=month,
        nome=payload.nome or None,
        cognome=payload.cognome or None,
        in_community_whatsapp=payload.in_community_whatsapp,
    )
    await db.proposals.insert_one(obj.model_dump())
    return obj.model_dump()

@api_router.post("/proposals/{proposal_id}/vote")
async def vote_proposal(proposal_id: str, voter: VoterCreate, force: bool = False):
    if voter.nome and voter.cognome and not force:
        proposal = await db.proposals.find_one({"id": proposal_id})
        if not proposal:
            raise HTTPException(status_code=404, detail="Proposta non trovata")
        nome_lower = voter.nome.strip().lower()
        cognome_lower = voter.cognome.strip().lower()
        existing = next(
            (v for v in proposal.get("voters", [])
             if v.get("nome", "").strip().lower() == nome_lower
             and v.get("cognome", "").strip().lower() == cognome_lower),
            None,
        )
        if existing:
            raise HTTPException(
                status_code=409,
                detail=f"DUPLICATE:{existing.get('nome', '')} {existing.get('cognome', '')}",
            )
    voter_data = {k: v for k, v in voter.model_dump().items() if v is not None}
    update_op = {"$inc": {"votes": 1}}
    if voter_data:
        update_op["$push"] = {"voters": voter_data}
    doc = await db.proposals.find_one_and_update(
        {"id": proposal_id},
        update_op,
        return_document=True,
    )
    if not doc:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    doc.pop("_id", None)
    return doc

@api_router.post("/proposals/{proposal_id}/unvote")
async def unvote_proposal(proposal_id: str, voter: VoterCreate):
    if not voter.nome or not voter.cognome:
        raise HTTPException(status_code=400, detail="Nome e cognome sono obbligatori per rimuovere il voto")
    proposal = await db.proposals.find_one({"id": proposal_id})
    if not proposal:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    nome_lower = voter.nome.strip().lower()
    cognome_lower = voter.cognome.strip().lower()
    voters = proposal.get("voters", [])
    # find index of first matching voter (case-insensitive)
    idx = next(
        (i for i, v in enumerate(voters)
         if v.get("nome", "").strip().lower() == nome_lower
         and v.get("cognome", "").strip().lower() == cognome_lower),
        None,
    )
    if idx is None:
        raise HTTPException(status_code=404, detail="Nessun voto trovato per questo nome")
    new_voters = [v for i, v in enumerate(voters) if i != idx]
    doc = await db.proposals.find_one_and_update(
        {"id": proposal_id},
        {"$set": {"voters": new_voters}, "$inc": {"votes": -1}},
        return_document=True,
    )
    if not doc:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    doc.pop("_id", None)
    return doc

@api_router.get("/admin/proposals", dependencies=[Depends(require_admin)])
async def admin_get_proposals():
    docs = await db.proposals.find({}, {"_id": 0}).sort("votes", -1).to_list(1000)
    return docs

@api_router.post("/admin/proposals/{proposal_id}/remove-anon-votes", dependencies=[Depends(require_admin)])
async def remove_anon_votes(proposal_id: str):
    proposal = await db.proposals.find_one({"id": proposal_id})
    if not proposal:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    named_voters = [v for v in proposal.get("voters", []) if v.get("nome") or v.get("cognome")]
    doc = await db.proposals.find_one_and_update(
        {"id": proposal_id},
        {"$set": {"voters": named_voters, "votes": len(named_voters)}},
        return_document=True,
    )
    doc.pop("_id", None)
    return doc

@api_router.put("/admin/proposals/{proposal_id}", dependencies=[Depends(require_admin)])
async def admin_update_proposal(proposal_id: str, payload: dict):
    allowed = {"title", "author", "genre", "cover_url", "description", "proposed_month"}
    update = {k: v for k, v in payload.items() if k in allowed}
    if not update:
        raise HTTPException(status_code=400, detail="Niente da aggiornare")
    res = await db.proposals.update_one({"id": proposal_id}, {"$set": update})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    return await db.proposals.find_one({"id": proposal_id}, {"_id": 0})

@api_router.delete("/admin/proposals/{proposal_id}", dependencies=[Depends(require_admin)])
async def admin_delete_proposal(proposal_id: str):
    res = await db.proposals.delete_one({"id": proposal_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    return {"ok": True}

# ========== REVIEWS: PUBLIC ==========

@api_router.get("/reviews")
async def get_reviews():
    docs = await db.reviews.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return docs

@api_router.post("/books/{book_id}/reviews")
async def submit_review(book_id: str, payload: ReviewCreate):
    if not payload.reviewer_name.strip() or not payload.content.strip():
        raise HTTPException(status_code=400, detail="Nome e testo sono obbligatori")
    book = await db.books.find_one({"id": book_id}, {"_id": 0})
    if not book:
        raise HTTPException(status_code=404, detail="Libro non trovato")
    review = Review(
        book_id=book_id,
        book_title=book.get("title", ""),
        reviewer_name=payload.reviewer_name.strip(),
        content=payload.content.strip(),
        rating=payload.rating,
    )
    await db.reviews.insert_one(review.model_dump())
    return review.model_dump()

# ========== ADMIN: REVIEWS ==========

@api_router.get("/admin/reviews", dependencies=[Depends(require_admin)])
async def admin_get_reviews():
    docs = await db.reviews.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return docs

@api_router.delete("/admin/reviews/{review_id}", dependencies=[Depends(require_admin)])
async def admin_delete_review(review_id: str):
    res = await db.reviews.delete_one({"id": review_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Recensione non trovata")
    return {"ok": True}

# ========== ADMIN: BOOKS ==========

@api_router.post("/admin/books", dependencies=[Depends(require_admin)])
async def admin_create_book(payload: BookCreate):
    obj = Book(**payload.model_dump())
    await db.books.insert_one(obj.model_dump())
    return obj.model_dump()

@api_router.put("/admin/books/{book_id}", dependencies=[Depends(require_admin)])
async def admin_update_book(book_id: str, payload: BookUpdate):
    update = {k: v for k, v in payload.model_dump(exclude_unset=True).items()}
    if not update:
        raise HTTPException(status_code=400, detail="Niente da aggiornare")
    res = await db.books.update_one({"id": book_id}, {"$set": update})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Libro non trovato")
    return await db.books.find_one({"id": book_id}, {"_id": 0})

@api_router.delete("/admin/books/{book_id}", dependencies=[Depends(require_admin)])
async def admin_delete_book(book_id: str):
    res = await db.books.delete_one({"id": book_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Libro non trovato")
    return {"ok": True}

# ========== FILMS: PUBLIC ==========

@api_router.get("/films")
async def get_films():
    docs = await db.films.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return docs

@api_router.get("/films/{film_id}")
async def get_film(film_id: str):
    doc = await db.films.find_one({"id": film_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Film non trovato")
    return doc

# ========== FILM PROPOSALS: PUBLIC ==========

@api_router.get("/film-proposals")
async def get_film_proposals(month: Optional[str] = None):
    query = {"proposed_month": month} if month else {}
    docs = await db.film_proposals.find(query, {"_id": 0}).sort("votes", -1).to_list(1000)
    return docs

@api_router.post("/film-proposals")
async def create_film_proposal(payload: FilmProposalCreate):
    if not payload.title.strip() or not payload.director.strip():
        raise HTTPException(status_code=400, detail="Titolo e regista sono obbligatori")
    month = payload.proposed_month or datetime.now(timezone.utc).strftime("%Y-%m")
    obj = FilmProposal(
        title=payload.title.strip(),
        director=payload.director.strip(),
        cover_url=payload.cover_url or None,
        genre=payload.genre or None,
        description=payload.description or None,
        trailer_url=payload.trailer_url or None,
        discussion_topics=payload.discussion_topics or None,
        external_reviews=payload.external_reviews or [],
        proposed_month=month,
        nome=payload.nome or None,
        cognome=payload.cognome or None,
        in_community_whatsapp=payload.in_community_whatsapp,
    )
    await db.film_proposals.insert_one(obj.model_dump())
    return obj.model_dump()

@api_router.post("/film-proposals/{proposal_id}/vote")
async def vote_film_proposal(proposal_id: str, voter: VoterCreate, force: bool = False):
    if voter.nome and voter.cognome and not force:
        proposal = await db.film_proposals.find_one({"id": proposal_id})
        if not proposal:
            raise HTTPException(status_code=404, detail="Proposta non trovata")
        nome_lower = voter.nome.strip().lower()
        cognome_lower = voter.cognome.strip().lower()
        existing = next(
            (v for v in proposal.get("voters", [])
             if v.get("nome", "").strip().lower() == nome_lower
             and v.get("cognome", "").strip().lower() == cognome_lower),
            None,
        )
        if existing:
            raise HTTPException(
                status_code=409,
                detail=f"DUPLICATE:{existing.get('nome', '')} {existing.get('cognome', '')}",
            )
    voter_data = {k: v for k, v in voter.model_dump().items() if v is not None}
    update_op = {"$inc": {"votes": 1}}
    if voter_data:
        update_op["$push"] = {"voters": voter_data}
    doc = await db.film_proposals.find_one_and_update(
        {"id": proposal_id},
        update_op,
        return_document=True,
    )
    if not doc:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    doc.pop("_id", None)
    return doc

@api_router.post("/film-proposals/{proposal_id}/unvote")
async def unvote_film_proposal(proposal_id: str, voter: VoterCreate):
    if not voter.nome or not voter.cognome:
        raise HTTPException(status_code=400, detail="Nome e cognome sono obbligatori per rimuovere il voto")
    proposal = await db.film_proposals.find_one({"id": proposal_id})
    if not proposal:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    nome_lower = voter.nome.strip().lower()
    cognome_lower = voter.cognome.strip().lower()
    voters = proposal.get("voters", [])
    idx = next(
        (i for i, v in enumerate(voters)
         if v.get("nome", "").strip().lower() == nome_lower
         and v.get("cognome", "").strip().lower() == cognome_lower),
        None,
    )
    if idx is None:
        raise HTTPException(status_code=404, detail="Nessun voto trovato per questo nome")
    new_voters = [v for i, v in enumerate(voters) if i != idx]
    doc = await db.film_proposals.find_one_and_update(
        {"id": proposal_id},
        {"$set": {"voters": new_voters}, "$inc": {"votes": -1}},
        return_document=True,
    )
    if not doc:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    doc.pop("_id", None)
    return doc

# ========== FILM REVIEWS: PUBLIC ==========

@api_router.get("/film-reviews")
async def get_film_reviews():
    docs = await db.film_reviews.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return docs

@api_router.post("/films/{film_id}/film-reviews")
async def submit_film_review(film_id: str, payload: FilmReviewCreate):
    if not payload.reviewer_name.strip() or not payload.content.strip():
        raise HTTPException(status_code=400, detail="Nome e testo sono obbligatori")
    film = await db.films.find_one({"id": film_id}, {"_id": 0})
    if not film:
        raise HTTPException(status_code=404, detail="Film non trovato")
    review = FilmReview(
        film_id=film_id,
        film_title=film.get("title", ""),
        reviewer_name=payload.reviewer_name.strip(),
        content=payload.content.strip(),
        rating=payload.rating,
    )
    await db.film_reviews.insert_one(review.model_dump())
    return review.model_dump()

# ========== ADMIN: FILM PROPOSALS ==========

@api_router.get("/admin/film-proposals", dependencies=[Depends(require_admin)])
async def admin_get_film_proposals():
    docs = await db.film_proposals.find({}, {"_id": 0}).sort("votes", -1).to_list(1000)
    return docs

@api_router.put("/admin/film-proposals/{proposal_id}", dependencies=[Depends(require_admin)])
async def admin_update_film_proposal(proposal_id: str, payload: dict):
    allowed = {"title", "director", "genre", "cover_url", "description", "trailer_url", "discussion_topics", "external_reviews", "proposed_month", "is_winner"}
    update = {k: v for k, v in payload.items() if k in allowed}
    if not update:
        raise HTTPException(status_code=400, detail="Niente da aggiornare")
    res = await db.film_proposals.update_one({"id": proposal_id}, {"$set": update})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    return await db.film_proposals.find_one({"id": proposal_id}, {"_id": 0})

async def _add_film_winners_to_catalog(winners: list, month: Optional[str]) -> list:
    """Mette i film vincitori nel catalogo del Cineforum come «in visione» (se non ci sono già):
    è da lì che la pagina e il riquadro dei club leggono «Stiamo guardando»."""
    created = []
    for w in winners:
        if not w or not w.get("id") or await db.films.find_one({"from_proposal_id": w["id"]}, {"_id": 0, "id": 1}):
            continue
        await db.films.insert_one({
            "id": str(uuid.uuid4()),
            "title": w.get("title", ""),
            "director": w.get("director", ""),
            "cover_url": w.get("cover_url"),
            "genre": w.get("genre"),
            "status": "in_visione",
            "screening_month": month,
            "description": w.get("description"),
            "trailer_url": w.get("trailer_url"),
            "discussion_topics": w.get("discussion_topics"),
            "external_reviews": w.get("external_reviews", []),
            "from_proposal_id": w["id"],
            "linked_event_ids": [],
            "created_at": datetime.now(timezone.utc).isoformat(),
        })
        created.append(w.get("title", ""))
    return created


@api_router.post("/admin/cineforum-config/{month}/proclaim-winner", dependencies=[Depends(require_admin)])
async def proclaim_film_winner_month(month: str):
    """Trova il film con più voti del mese, lo segna come vincitore e lo mette nel catalogo come «in visione»
    (idempotente). Se il mese era già proclamato, controlla solo che i vincitori siano nel catalogo."""
    config = await db.cineforum_config.find_one({"month": month})
    if config and config.get("winner_proclaimed"):
        ids = config.get("winner_ids") or ([config["winner_id"]] if config.get("winner_id") else [])
        winners = await db.film_proposals.find({"id": {"$in": ids}}, {"_id": 0}).to_list(20)
        created = await _add_film_winners_to_catalog(winners, month)
        return {"ok": True, "already_proclaimed": True, "created_in_catalog": created}

    rush_active = config.get("rush_finale_active", False) if config else False
    query = {"proposed_month": month}
    if rush_active:
        query["rush_excluded"] = {"$ne": True}

    proposals = await db.film_proposals.find(query, {"_id": 0}).to_list(1000)
    if not proposals:
        raise HTTPException(status_code=404, detail="Nessuna proposta trovata per questo mese")

    max_votes = max((p.get("votes", 0) for p in proposals), default=0)
    winners = [p for p in proposals if p.get("votes", 0) == max_votes]
    winner_ids = [w["id"] for w in winners]

    await db.film_proposals.update_many(
        {"id": {"$in": winner_ids}},
        {"$set": {"is_winner": True}}
    )
    await db.film_proposals.update_many(
        {"proposed_month": month, "id": {"$nin": winner_ids}},
        {"$set": {"is_winner": False}}
    )
    created = await _add_film_winners_to_catalog(winners, month)
    await db.cineforum_config.update_one(
        {"month": month},
        {"$set": {"month": month, "winner_proclaimed": True, "winner_ids": winner_ids}},
        upsert=True,
    )
    return {"ok": True, "winners": [w["title"] for w in winners], "created_in_catalog": created}

@api_router.post("/admin/film-proposals/{proposal_id}/mark-winner", dependencies=[Depends(require_admin)])
async def mark_film_winner(proposal_id: str):
    proposal = await db.film_proposals.find_one({"id": proposal_id}, {"_id": 0})
    if not proposal:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    month = proposal.get("proposed_month")
    if month:
        await db.film_proposals.update_many({"proposed_month": month}, {"$set": {"is_winner": False}})
    await db.film_proposals.update_one({"id": proposal_id}, {"$set": {"is_winner": True}})
    await _add_film_winners_to_catalog([proposal], month)
    if month:
        await db.cineforum_config.update_one(
            {"month": month},
            {"$set": {"month": month, "winner_proclaimed": True, "winner_id": proposal_id}},
            upsert=True,
        )
    return await db.film_proposals.find_one({"id": proposal_id}, {"_id": 0})

@api_router.delete("/admin/film-proposals/{proposal_id}", dependencies=[Depends(require_admin)])
async def admin_delete_film_proposal(proposal_id: str):
    res = await db.film_proposals.delete_one({"id": proposal_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    return {"ok": True}

# ========== ADMIN: FILM REVIEWS ==========

@api_router.get("/admin/film-reviews", dependencies=[Depends(require_admin)])
async def admin_get_film_reviews():
    docs = await db.film_reviews.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return docs

@api_router.delete("/admin/film-reviews/{review_id}", dependencies=[Depends(require_admin)])
async def admin_delete_film_review(review_id: str):
    res = await db.film_reviews.delete_one({"id": review_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Recensione non trovata")
    return {"ok": True}

# ========== ADMIN: FILMS ==========

@api_router.post("/admin/films", dependencies=[Depends(require_admin)])
async def admin_create_film(payload: FilmCreate):
    obj = Film(**payload.model_dump())
    await db.films.insert_one(obj.model_dump())
    return obj.model_dump()

@api_router.put("/admin/films/{film_id}", dependencies=[Depends(require_admin)])
async def admin_update_film(film_id: str, payload: FilmUpdate):
    update = {k: v for k, v in payload.model_dump(exclude_unset=True).items()}
    if not update:
        raise HTTPException(status_code=400, detail="Niente da aggiornare")
    res = await db.films.update_one({"id": film_id}, {"$set": update})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Film non trovato")
    return await db.films.find_one({"id": film_id}, {"_id": 0})

@api_router.delete("/admin/films/{film_id}", dependencies=[Depends(require_admin)])
async def admin_delete_film(film_id: str):
    res = await db.films.delete_one({"id": film_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Film non trovato")
    return {"ok": True}

_BOT_UA_KEYWORDS = [
    "bot", "crawler", "spider", "scraper", "lighthouse", "pagespeed",
    "gtmetrix", "pingdom", "uptimerobot", "monitoring", "check_http",
    "python-requests", "curl/", "wget/", "java/", "go-http", "headless",
    "prerender", "selenium", "phantomjs", "puppeteer", "playwright",
]
def _is_bot_ua(ua: str) -> bool:
    ua_l = ua.lower()
    return any(kw in ua_l for kw in _BOT_UA_KEYWORDS)

def _geo_from_headers(request: Request) -> dict:
    """Paese e città del visitatore, ricavati dalle intestazioni che Vercel aggiunge a ogni richiesta.
    Nessun indirizzo IP viene salvato né inviato a servizi esterni."""
    from urllib.parse import unquote
    code = (request.headers.get("x-vercel-ip-country") or "").strip().upper()
    if not code:
        return {}
    return {
        "country": code,
        "country_code": code,
        "region": (request.headers.get("x-vercel-ip-country-region") or "").strip(),
        "city": unquote(request.headers.get("x-vercel-ip-city") or "").strip(),
    }

# ========== BOOK CLUB CONFIG ==========
@api_router.get("/book-club-config/{month}")
async def get_book_club_config_public(month: str):
    doc = await db.book_club_config.find_one({"month": month}, {"_id": 0})
    if not doc:
        return {"month": month, "voting_ends_at": None, "rush_finale_active": False}
    return doc

@api_router.get("/admin/book-club-config/{month}", dependencies=[Depends(require_admin)])
async def get_book_club_config_admin(month: str):
    doc = await db.book_club_config.find_one({"month": month}, {"_id": 0})
    if not doc:
        return {"month": month, "voting_ends_at": None, "rush_finale_active": False}
    return doc

@api_router.put("/admin/book-club-config/{month}", dependencies=[Depends(require_admin)])
async def update_book_club_config(month: str, payload: BookClubConfigUpdate):
    upd = {"month": month, "voting_ends_at": payload.voting_ends_at, "proposals_ends_at": payload.proposals_ends_at}
    if payload.community_password is not None:
        upd["community_password"] = payload.community_password
    await db.book_club_config.update_one({"month": month}, {"$set": upd}, upsert=True)
    doc = await db.book_club_config.find_one({"month": month}, {"_id": 0})
    return doc

@api_router.post("/admin/book-club-config/{month}/rush-finale", dependencies=[Depends(require_admin)])
async def activate_rush_finale(month: str):
    proposals = await db.proposals.find(
        {"proposed_month": month}, {"_id": 0}
    ).sort("votes", -1).to_list(1000)
    if not proposals:
        raise HTTPException(status_code=404, detail="Nessuna proposta per questo mese")
    # top 3 libri fisici; se il 3° e il 4° hanno gli stessi voti, espandi (pari merito al confine)
    if len(proposals) <= 3:
        cutoff_votes = -1
    else:
        cutoff_votes = proposals[2].get("votes", 0)
    rush_ids = {p["id"] for p in proposals if p.get("votes", 0) >= cutoff_votes}
    now_str = datetime.now(timezone.utc).isoformat()
    in_rush = 0
    excluded = 0
    for p in proposals:
        if p["id"] in rush_ids:
            await db.proposals.update_one(
                {"id": p["id"]},
                {"$set": {
                    "rush_excluded": False,
                    "pre_rush_votes": p.get("votes", 0),
                    "pre_rush_voters": p.get("voters", []),
                    "votes": 0,
                    "voters": [],
                }}
            )
            in_rush += 1
        else:
            await db.proposals.update_one(
                {"id": p["id"]},
                {"$set": {"rush_excluded": True}}
            )
            excluded += 1
    await db.book_club_config.update_one(
        {"month": month},
        {"$set": {"month": month, "rush_finale_active": True, "rush_finale_activated_at": now_str}},
        upsert=True,
    )
    return {"ok": True, "rush_count": in_rush, "excluded_count": excluded}

@api_router.delete("/admin/book-club-config/{month}/rush-finale", dependencies=[Depends(require_admin)])
async def deactivate_rush_finale(month: str):
    proposals = await db.proposals.find(
        {"proposed_month": month}, {"_id": 0}
    ).to_list(1000)
    for p in proposals:
        if p.get("rush_excluded"):
            await db.proposals.update_one({"id": p["id"]}, {"$unset": {"rush_excluded": ""}})
        elif p.get("pre_rush_votes") is not None:
            await db.proposals.update_one(
                {"id": p["id"]},
                {
                    "$set": {"votes": p.get("pre_rush_votes", 0), "voters": p.get("pre_rush_voters", []), "rush_excluded": False},
                    "$unset": {"pre_rush_votes": "", "pre_rush_voters": ""},
                }
            )
    await db.book_club_config.update_one(
        {"month": month},
        {"$set": {"rush_finale_active": False}},
    )
    return {"ok": True}

@api_router.post("/book-club-config/{month}/proclaim-winner")
async def proclaim_book_winner(month: str):
    """Idempotente: trova il libro con più voti, lo marca winner e lo aggiunge al catalogo."""
    config = await db.book_club_config.find_one({"month": month})
    if config and config.get("winner_proclaimed"):
        return {"ok": True, "already_proclaimed": True}

    rush_active = config.get("rush_finale_active", False) if config else False
    query = {"proposed_month": month}
    if rush_active:
        query["rush_excluded"] = {"$ne": True}

    proposals = await db.proposals.find(query, {"_id": 0}).sort("votes", -1).to_list(1000)
    if not proposals:
        raise HTTPException(status_code=404, detail="Nessuna proposta per questo mese")

    max_votes = proposals[0].get("votes", 0)
    if max_votes == 0:
        raise HTTPException(status_code=400, detail="Nessun voto ancora registrato")

    winners = [p for p in proposals if p.get("votes", 0) == max_votes]
    winner_ids = [w["id"] for w in winners]

    # Marca i vincitori
    await db.proposals.update_many(
        {"id": {"$in": winner_ids}},
        {"$set": {"is_winner": True}}
    )

    # Aggiunge al catalogo libri (uno per ogni vincitore, idempotente via from_proposal_id)
    created_titles = []
    for w in winners:
        existing = await db.books.find_one({"from_proposal_id": w["id"]})
        if not existing:
            new_book = {
                "id": str(uuid.uuid4()),
                "title": w["title"],
                "author": w["author"],
                "cover_url": w.get("cover_url"),
                "genre": w.get("genre"),
                "status": "in_lettura",
                "reading_month": month,
                "description": w.get("description"),
                "from_proposal_id": w["id"],
                "linked_event_ids": [],
                "in_biblioteca": False,
                "is_lent": False,
                "is_library_book": False,
                "created_at": datetime.now(timezone.utc).isoformat(),
            }
            await db.books.insert_one(new_book)
            created_titles.append(w["title"])

    await db.book_club_config.update_one(
        {"month": month},
        {"$set": {"month": month, "winner_proclaimed": True, "winner_ids": winner_ids}},
        upsert=True,
    )

    return {"ok": True, "winners": [w["title"] for w in winners], "created_in_catalog": created_titles}


# ── Community library (libri condivisi club) ─────────────────────────────────

@api_router.post("/community-library/check-password")
async def check_community_password(body: dict):
    club = body.get("club", "club-del-libro")
    password = body.get("password", "")
    collection = db.book_club_config if club == "club-del-libro" else db.cineforum_config
    doc = await collection.find_one({"community_password": {"$exists": True, "$ne": ""}}, {"_id": 0, "community_password": 1})
    if not doc:
        return {"ok": False, "error": "Nessuna password configurata"}
    stored = doc.get("community_password", "")
    return {"ok": stored == password}

def _map_catalog_book_to_community(b):
    lent_to = (b.get("lent_to") or "").strip()
    parts = lent_to.split(" ", 1) if lent_to else []
    return {
        "id": b["id"],
        "title": b.get("title", ""),
        "author": b.get("author", ""),
        "cover_url": b.get("cover_url"),
        "status": "lent" if b.get("is_lent") else "available",
        "lent_to_name": parts[0] if parts else "",
        "lent_to_surname": parts[1] if len(parts) > 1 else "",
        "lent_date": b.get("lent_date"),
        "added_by": "",
        "added_at": "",
        "club": "club-del-libro",
        "source": "catalog",
    }

@api_router.get("/community-library")
async def get_community_books():
    community_books = await db.community_library.find({}, {"_id": 0}).sort("added_at", -1).to_list(500)
    catalog_books = await db.books.find({"in_biblioteca": True}, {"_id": 0}).to_list(500)
    community_titles = {b.get("title", "").lower() for b in community_books}
    extra = [_map_catalog_book_to_community(b) for b in catalog_books if b.get("title", "").lower() not in community_titles]
    return community_books + extra

@api_router.post("/community-library")
async def add_community_book(body: dict):
    club = body.get("club", "club-del-libro")
    password = body.get("password", "")
    collection = db.book_club_config if club == "club-del-libro" else db.cineforum_config
    doc = await collection.find_one({"community_password": {"$exists": True, "$ne": ""}}, {"_id": 0, "community_password": 1})
    if not doc or doc.get("community_password") != password:
        raise HTTPException(status_code=403, detail="Password errata")
    book = {
        "id": str(uuid.uuid4()),
        "club": club,
        "title": (body.get("title") or "").strip(),
        "author": (body.get("author") or "").strip(),
        "added_by": (body.get("added_by") or "").strip(),
        "added_at": datetime.utcnow().isoformat(),
        "status": "available",
        "lent_to_name": None,
        "lent_to_surname": None,
        "lent_date": None,
        "returned_date": None,
    }
    if not book["title"]:
        raise HTTPException(status_code=400, detail="Titolo obbligatorio")
    await db.community_library.insert_one(book)
    book.pop("_id", None)
    return book

@api_router.post("/community-library/{book_id}/take")
async def take_community_book(book_id: str, body: dict):
    password = body.get("password", "")
    doc = await db.community_library.find_one({"id": book_id}, {"_id": 0, "club": 1})
    if doc:
        if password:
            club = doc.get("club", "club-del-libro")
            collection = db.book_club_config if club == "club-del-libro" else db.cineforum_config
            cfg = await collection.find_one({"community_password": {"$exists": True, "$ne": ""}}, {"_id": 0, "community_password": 1})
            if cfg and cfg.get("community_password") and cfg.get("community_password") != password:
                raise HTTPException(status_code=403, detail="Password errata")
        await db.community_library.update_one({"id": book_id}, {"$set": {
            "status": "lent",
            "lent_to_name": (body.get("lent_to_name") or "").strip(),
            "lent_to_surname": (body.get("lent_to_surname") or "").strip(),
            "lent_date": body.get("lent_date") or datetime.utcnow().strftime("%Y-%m-%d"),
            "returned_date": None,
        }})
        book = await db.community_library.find_one({"id": book_id}, {"_id": 0})
        return book
    # Catalog book (db.books with in_biblioteca: True)
    catalog = await db.books.find_one({"id": book_id, "in_biblioteca": True}, {"_id": 0})
    if not catalog:
        raise HTTPException(status_code=404, detail="Libro non trovato")
    if password:
        cfg = await db.book_club_config.find_one({"community_password": {"$exists": True, "$ne": ""}}, {"_id": 0, "community_password": 1})
        if cfg and cfg.get("community_password") and cfg.get("community_password") != password:
            raise HTTPException(status_code=403, detail="Password errata")
    lent_to_name = (body.get("lent_to_name") or "").strip()
    lent_to_surname = (body.get("lent_to_surname") or "").strip()
    await db.books.update_one({"id": book_id}, {"$set": {
        "is_lent": True,
        "lent_to": f"{lent_to_name} {lent_to_surname}".strip(),
        "lent_date": body.get("lent_date") or datetime.utcnow().strftime("%Y-%m-%d"),
    }})
    updated = await db.books.find_one({"id": book_id}, {"_id": 0})
    return _map_catalog_book_to_community(updated)

@api_router.post("/community-library/{book_id}/return")
async def return_community_book(book_id: str, body: dict):
    password = body.get("password", "")
    doc = await db.community_library.find_one({"id": book_id}, {"_id": 0, "club": 1})
    if doc:
        if password:
            club = doc.get("club", "club-del-libro")
            collection = db.book_club_config if club == "club-del-libro" else db.cineforum_config
            cfg = await collection.find_one({"community_password": {"$exists": True, "$ne": ""}}, {"_id": 0, "community_password": 1})
            if cfg and cfg.get("community_password") and cfg.get("community_password") != password:
                raise HTTPException(status_code=403, detail="Password errata")
        returned_date = body.get("returned_date") or datetime.utcnow().strftime("%Y-%m-%d")
        await db.community_library.update_one({"id": book_id}, {"$set": {
            "status": "available",
            "returned_date": returned_date,
            "lent_to_name": None,
            "lent_to_surname": None,
            "lent_date": None,
        }})
        book = await db.community_library.find_one({"id": book_id}, {"_id": 0})
        return book
    # Catalog book
    catalog = await db.books.find_one({"id": book_id, "in_biblioteca": True}, {"_id": 0})
    if not catalog:
        raise HTTPException(status_code=404, detail="Libro non trovato")
    if password:
        cfg = await db.book_club_config.find_one({"community_password": {"$exists": True, "$ne": ""}}, {"_id": 0, "community_password": 1})
        if cfg and cfg.get("community_password") and cfg.get("community_password") != password:
            raise HTTPException(status_code=403, detail="Password errata")
    await db.books.update_one({"id": book_id}, {"$set": {
        "is_lent": False,
        "lent_to": None,
        "lent_date": None,
    }})
    updated = await db.books.find_one({"id": book_id}, {"_id": 0})
    return _map_catalog_book_to_community(updated)


# ── Admin Calendar Events ─────────────────────────────────────────────────────

class CalendarEventIn(BaseModel):
    title: str
    date: str  # "YYYY-MM-DD"
    category: str = "sede_rareca"
    organizer: Optional[str] = None
    notes: Optional[str] = None
    status: str = "confirmed"  # "confirmed" | "tentative"

class CalendarEventUpdate(BaseModel):
    title: Optional[str] = None
    date: Optional[str] = None
    category: Optional[str] = None
    organizer: Optional[str] = None
    notes: Optional[str] = None
    status: Optional[str] = None

@api_router.get("/admin/calendar-events", dependencies=[Depends(require_admin)])
async def get_admin_calendar_events(year: int, month: int):
    month_prefix = f"{year}-{month:02d}"
    raw = await db.events.find(
        {"date": {"$regex": f"^{month_prefix}"}},
        {"_id": 0, "id": 1, "title": 1, "date": 1, "slug": 1,
         "calendar_category": 1, "calendar_organizer": 1, "calendar_notes": 1, "calendar_status": 1}
    ).sort("date", 1).to_list(500)

    result = []
    for ev in raw:
        raw_date = ev.get("date", "")
        result.append({
            "id": ev.get("id"),
            "title": ev.get("title"),
            "date": raw_date[:10] if len(raw_date) >= 10 else raw_date,
            "slug": ev.get("slug"),
            "category": ev.get("calendar_category", "altro"),
            "organizer": ev.get("calendar_organizer"),
            "notes": ev.get("calendar_notes"),
            "status": ev.get("calendar_status", "confirmed"),
        })
    return result

@api_router.post("/admin/calendar-events", dependencies=[Depends(require_admin)])
async def create_calendar_event(body: CalendarEventIn):
    event_id = str(uuid.uuid4())
    slug = make_slug(body.title) + "-" + event_id[-4:]
    event = {
        "id": event_id,
        "title": body.title,
        "date": body.date,
        "slug": slug,
        "calendar_category": body.category,
        "calendar_organizer": body.organizer or None,
        "calendar_notes": body.notes or None,
        "calendar_status": body.status,
        "is_draft": body.status != "confirmed",
        "description": "",
        "time": "19:00",
        "location": "",
        "emoji": "📅",
        "spots": 20,
        "max_participants": 20,
        "contributo": 0.0,
        "featured": False,
        "categories": [],
        "created_at": datetime.utcnow().isoformat(),
    }
    await db.events.insert_one(event)
    event.pop("_id", None)
    return {
        "id": event["id"], "title": event["title"], "date": event["date"],
        "slug": event["slug"], "category": body.category,
        "organizer": body.organizer, "notes": body.notes, "status": body.status,
    }

@api_router.put("/admin/calendar-events/{event_id}", dependencies=[Depends(require_admin)])
async def update_calendar_event(event_id: str, body: CalendarEventUpdate):
    update = {}
    if body.title is not None: update["title"] = body.title
    if body.date is not None: update["date"] = body.date
    if body.category is not None: update["calendar_category"] = body.category
    if body.organizer is not None: update["calendar_organizer"] = body.organizer or None
    if body.notes is not None: update["calendar_notes"] = body.notes or None
    if body.status is not None:
        update["calendar_status"] = body.status
        update["is_draft"] = body.status != "confirmed"
    if not update:
        raise HTTPException(400, "Nessun campo da aggiornare")
    await db.events.update_one({"id": event_id}, {"$set": update})
    doc = await db.events.find_one({"id": event_id}, {"_id": 0, "id": 1, "title": 1, "date": 1, "slug": 1,
        "calendar_category": 1, "calendar_organizer": 1, "calendar_notes": 1, "calendar_status": 1})
    raw_date = doc.get("date", "")
    return {
        "id": doc.get("id"), "title": doc.get("title"),
        "date": raw_date[:10] if len(raw_date) >= 10 else raw_date,
        "slug": doc.get("slug"), "category": doc.get("calendar_category", "altro"),
        "organizer": doc.get("calendar_organizer"), "notes": doc.get("calendar_notes"),
        "status": doc.get("calendar_status", "confirmed"),
    }

@api_router.delete("/admin/calendar-events/{event_id}", dependencies=[Depends(require_admin)])
async def delete_calendar_event(event_id: str):
    await db.events.delete_one({"id": event_id})
    return {"ok": True}


# ── Cineforum config ─────────────────────────────────────────────────────────

@api_router.get("/cineforum-config/{month}")
async def get_cineforum_config_public(month: str):
    doc = await db.cineforum_config.find_one({"month": month}, {"_id": 0})
    if not doc:
        return {"month": month, "voting_ends_at": None, "rush_finale_active": False, "winner_proclaimed": False}
    return doc

@api_router.get("/admin/cineforum-config/{month}", dependencies=[Depends(require_admin)])
async def get_cineforum_config_admin(month: str):
    doc = await db.cineforum_config.find_one({"month": month}, {"_id": 0})
    if not doc:
        return {"month": month, "voting_ends_at": None, "rush_finale_active": False, "winner_proclaimed": False}
    return doc

@api_router.put("/admin/cineforum-config/{month}", dependencies=[Depends(require_admin)])
async def put_cineforum_config(month: str, body: BookClubConfigUpdate):
    update = {"month": month}
    if body.voting_ends_at is not None:
        update["voting_ends_at"] = body.voting_ends_at
    if body.proposals_ends_at is not None:
        update["proposals_ends_at"] = body.proposals_ends_at
    else:
        update["proposals_ends_at"] = None
    if body.community_password is not None:
        update["community_password"] = body.community_password
    await db.cineforum_config.update_one({"month": month}, {"$set": update}, upsert=True)
    doc = await db.cineforum_config.find_one({"month": month}, {"_id": 0})
    return doc

@api_router.post("/admin/cineforum-config/{month}/rush-finale", dependencies=[Depends(require_admin)])
async def activate_cineforum_rush_finale(month: str):
    proposals = await db.film_proposals.find(
        {"proposed_month": month}, {"_id": 0}
    ).sort("votes", -1).to_list(1000)
    if not proposals:
        raise HTTPException(status_code=404, detail="Nessuna proposta per questo mese")
    if len(proposals) <= 3:
        cutoff_votes = -1
    else:
        cutoff_votes = proposals[2].get("votes", 0)
    rush_ids = {p["id"] for p in proposals if p.get("votes", 0) >= cutoff_votes}
    now_str = datetime.now(timezone.utc).isoformat()
    in_rush = 0
    excluded = 0
    for p in proposals:
        if p["id"] in rush_ids:
            await db.film_proposals.update_one(
                {"id": p["id"]},
                {"$set": {
                    "rush_excluded": False,
                    "pre_rush_votes": p.get("votes", 0),
                    "pre_rush_voters": p.get("voters", []),
                    "votes": 0,
                    "voters": [],
                }}
            )
            in_rush += 1
        else:
            await db.film_proposals.update_one(
                {"id": p["id"]},
                {"$set": {"rush_excluded": True}}
            )
            excluded += 1
    await db.cineforum_config.update_one(
        {"month": month},
        {"$set": {"month": month, "rush_finale_active": True, "rush_finale_activated_at": now_str}},
        upsert=True,
    )
    return {"ok": True, "rush_count": in_rush, "excluded_count": excluded}

@api_router.delete("/admin/cineforum-config/{month}/rush-finale", dependencies=[Depends(require_admin)])
async def deactivate_cineforum_rush_finale(month: str):
    proposals = await db.film_proposals.find(
        {"proposed_month": month}, {"_id": 0}
    ).to_list(1000)
    for p in proposals:
        if p.get("pre_rush_votes") is not None:
            await db.film_proposals.update_one(
                {"id": p["id"]},
                {"$set": {
                    "votes": p["pre_rush_votes"],
                    "voters": p.get("pre_rush_voters", []),
                    "rush_excluded": False,
                    "pre_rush_votes": None,
                    "pre_rush_voters": [],
                }}
            )
        else:
            await db.film_proposals.update_one(
                {"id": p["id"]},
                {"$set": {"rush_excluded": False}}
            )
    await db.cineforum_config.update_one(
        {"month": month},
        {"$set": {"rush_finale_active": False}},
    )
    return {"ok": True}

@api_router.post("/cineforum-config/{month}/proclaim-winner")
async def proclaim_film_winner(month: str):
    """Idempotente: trova il film con più voti, lo marca winner e lo aggiunge al catalogo."""
    config = await db.cineforum_config.find_one({"month": month})
    if config and config.get("winner_proclaimed"):
        return {"ok": True, "already_proclaimed": True}

    rush_active = config.get("rush_finale_active", False) if config else False
    query = {"proposed_month": month}
    if rush_active:
        query["rush_excluded"] = {"$ne": True}

    proposals = await db.film_proposals.find(query, {"_id": 0}).sort("votes", -1).to_list(1000)
    if not proposals:
        raise HTTPException(status_code=404, detail="Nessuna proposta per questo mese")

    max_votes = proposals[0].get("votes", 0)
    if max_votes == 0:
        raise HTTPException(status_code=400, detail="Nessun voto ancora registrato")

    winners = [p for p in proposals if p.get("votes", 0) == max_votes]
    winner_ids = [w["id"] for w in winners]

    await db.film_proposals.update_many(
        {"id": {"$in": winner_ids}},
        {"$set": {"is_winner": True}}
    )

    created_titles = await _add_film_winners_to_catalog(winners, month)

    await db.cineforum_config.update_one(
        {"month": month},
        {"$set": {"month": month, "winner_proclaimed": True, "winner_ids": winner_ids}},
        upsert=True,
    )

    return {"ok": True, "winners": [w["title"] for w in winners], "created_in_catalog": created_titles}


@api_router.post("/heartbeat")
async def heartbeat(request: Request):
    body = await request.json()
    session_id = str(body.get("session_id", ""))[:64]
    if not session_id:
        return {"ok": True}
    # Filtra bot da User-Agent
    ua = request.headers.get("user-agent", "")
    if _is_bot_ua(ua):
        return {"ok": True}
    now = datetime.now(timezone.utc)
    # Aggiorna lo stato corrente (per il contatore live)
    await db.active_sessions.update_one(
        {"session_id": session_id},
        {"$set": {"session_id": session_id, "last_seen": now}},
        upsert=True,
    )
    # Log giornaliero in una sola operazione: la geo si scrive solo quando la riga
    # del giorno viene creata ($setOnInsert), poi si aggiorna soltanto last_seen.
    day_key = now.strftime("%Y-%m-%d")
    update = {"$set": {"last_seen": now}}
    geo = _geo_from_headers(request)
    if geo:
        update["$setOnInsert"] = geo
    await db.visitor_log.update_one(
        {"session_id": session_id, "day": day_key},
        update,
        upsert=True,
    )
    return {"ok": True}

@api_router.get("/admin/active-users", dependencies=[Depends(require_admin)])
async def get_active_users():
    # Il sito manda un heartbeat ogni 2 minuti (solo a scheda visibile): margine di 30 s.
    threshold = datetime.now(timezone.utc) - timedelta(seconds=150)
    count = await db.active_sessions.count_documents({"last_seen": {"$gte": threshold}})
    return {"count": count}

@api_router.get("/admin/visitor-stats", dependencies=[Depends(require_admin)])
async def get_visitor_stats():
    since_str = (datetime.now(timezone.utc) - timedelta(days=90)).strftime("%Y-%m-%d")
    pipeline = [
        {"$match": {"day": {"$gte": since_str}}},
        {"$group": {"_id": "$day", "visitors": {"$sum": 1}}},
        {"$sort": {"_id": 1}},
        {"$project": {"_id": 0, "date": "$_id", "visitors": 1}},
    ]
    return await db.visitor_log.aggregate(pipeline).to_list(90)

@api_router.get("/admin/visitor-geo", dependencies=[Depends(require_admin)])
async def get_visitor_geo():
    since_str = (datetime.now(timezone.utc) - timedelta(days=30)).strftime("%Y-%m-%d")
    pipeline = [
        {"$match": {"day": {"$gte": since_str}, "country": {"$exists": True, "$ne": ""}}},
        {"$group": {
            "_id": {"country": "$country", "country_code": "$country_code", "region": "$region", "city": "$city"},
            "count": {"$sum": 1},
        }},
        {"$sort": {"count": -1}},
        {"$limit": 30},
        {"$project": {
            "_id": 0,
            "country": "$_id.country",
            "country_code": "$_id.country_code",
            "region": "$_id.region",
            "city": "$_id.city",
            "count": 1,
        }},
    ]
    return await db.visitor_log.aggregate(pipeline).to_list(30)

app.include_router(api_router)

# CORS Middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["https://www.tramavivaaps.com", "https://tramavivaaps.com"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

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
