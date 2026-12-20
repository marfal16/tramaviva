"""Modelli dei dati (Pydantic) condivisi da più aree del sito."""
import re
import uuid
from pydantic import BaseModel, Field, EmailStr, ConfigDict, field_validator
from typing import Dict, List, Optional
from datetime import datetime, timezone
from core import PrivacyFields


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
    sentiero_id: str = ""  # uscite di TRAMonti: il sentiero del catalogo (routes/sentieri.py)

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
    sentiero_id: str = ""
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
    sentiero_id: Optional[str] = None  # "" = nessun sentiero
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
