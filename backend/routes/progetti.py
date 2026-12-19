"""Pagina Progetti e gallerie fotografiche degli eventi."""
import uuid
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel, Field, field_validator
from typing import List, Optional
from datetime import datetime, timezone
from core import _clean_http_url, _upload_to_cloudinary, db, make_slug
from auth import richiede, richiede_su_evento

router = APIRouter(prefix="/api")


# Ogni progetto ha una scheda (titolo, colore, icona, foto) e una pagina con introduzione e "argomenti"
# (titolo + testo + foto + link). Le foto sono su Cloudinary: nel database restano solo gli indirizzi.
PROJECT_ICONS = ["wine", "mountain", "stethoscope", "laptop", "heart", "palette", "users", "sparkles"]

PROJECT_COLORS = ["green", "bordeaux", "orange", "sky"]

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

@router.get("/projects")
async def list_projects():
    await _ensure_projects_seed()
    return await db.projects.find(
        {"published": True}, {"_id": 0, "topics": 0, "intro_text": 0}
    ).sort("order", 1).to_list(100)

@router.get("/projects/{slug}")
async def get_project(slug: str):
    await _ensure_projects_seed()
    doc = await db.projects.find_one({"slug": slug, "published": True}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Progetto non trovato")
    return doc

@router.get("/admin/projects", dependencies=[Depends(richiede("contenuti.gestisci"))])
async def admin_list_projects():
    await _ensure_projects_seed()
    return await db.projects.find({}, {"_id": 0}).sort("order", 1).to_list(100)

@router.post("/admin/projects/upload-image", dependencies=[Depends(richiede("contenuti.gestisci"))])
async def admin_project_upload_image(payload: ProjectImageIn):
    if not payload.image_data.startswith("data:image/"):
        raise HTTPException(status_code=400, detail="Il file non è un'immagine")
    url = await _upload_to_cloudinary(payload.image_data, folder="tramaviva/projects")
    if not url:
        raise HTTPException(status_code=503, detail="Caricamento foto non disponibile al momento: riprova, oppure incolla l'indirizzo di una foto già online.")
    return {"url": url}

@router.post("/admin/projects/reorder", dependencies=[Depends(richiede("contenuti.gestisci"))])
async def admin_reorder_projects(body: ProjectOrder):
    for i, pid in enumerate(body.ids):
        await db.projects.update_one({"id": pid}, {"$set": {"order": i}})
    return {"ok": True}

@router.post("/admin/projects", dependencies=[Depends(richiede("contenuti.gestisci"))])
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

@router.put("/admin/projects/{project_id}", dependencies=[Depends(richiede("contenuti.gestisci"))])
async def admin_update_project(project_id: str, body: ProjectIn):
    # l'indirizzo (slug) resta quello iniziale, così i link già condivisi continuano a funzionare
    update = {**body.model_dump(), "updated_at": datetime.now(timezone.utc).isoformat()}
    res = await db.projects.update_one({"id": project_id}, {"$set": update})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Progetto non trovato")
    return await db.projects.find_one({"id": project_id}, {"_id": 0})

@router.delete("/admin/projects/{project_id}", dependencies=[Depends(richiede("contenuti.gestisci"))])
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

@router.post("/admin/events/{event_id}/gallery", dependencies=[Depends(richiede_su_evento("contenuti.gestisci", "eventi.gestisci"))])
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

@router.put("/admin/events/{event_id}/gallery", dependencies=[Depends(richiede_su_evento("contenuti.gestisci", "eventi.gestisci"))])
async def admin_set_event_gallery(event_id: str, body: GalleryListIn):
    """Sostituisce l'elenco delle foto (serve per toglierne una)."""
    res = await db.events.update_one({"id": event_id}, {"$set": {"gallery": body.photos}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    return {"gallery": body.photos}

@router.get("/projects/{slug}/photos")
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

@router.get("/events/{event_id}/related-photos")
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
