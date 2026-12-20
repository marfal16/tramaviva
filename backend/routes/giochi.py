"""La Trama è Tratta: catalogo dei giochi da tavolo, "Porto io" alle serate, recensioni."""
import re
import uuid
import secrets
from fastapi import APIRouter, HTTPException, Depends, Header
from pydantic import BaseModel, Field, field_validator
from typing import List, Optional
from datetime import datetime, timezone
from core import _CLOUDINARY_ENABLED, CINE_CATEGORY, GAMES_CATEGORY, PrivacyFields, _clean_http_url, _search_text, _similar_titles, _stamp_privacy, _upload_to_cloudinary, _uses_monthly_vote, db, logger, make_slug, verify_recaptcha
from auth import _optional_user_id, richiede

router = APIRouter(prefix="/api")


GAME_COMPLEXITY = {"low", "medium", "high"}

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

@router.post("/admin/boardgames/import", dependencies=[Depends(richiede("club.giochi"))])
async def admin_import_boardgames(body: BoardGameImport):
    """Aggiunge o aggiorna i giochi (per slug). Un gioco già importato tiene la copertina su Cloudinary se la
    copertina di TramaRoll non è cambiata; i giochi spariti da TramaRoll restano, perché un socio può averli scelti."""
    from pymongo import UpdateOne
    existing = {g["slug"]: g for g in await db.boardgames.find(
        {}, {"_id": 0, "slug": 1, "cover_url": 1, "corretto_a_mano": 1}).to_list(20000)}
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
        elif old.get("corretto_a_mano"):  # le correzioni fatte nel pannello non si perdono
            for campo in _CAMPI_CORREGGIBILI:
                doc.pop(campo, None)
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

@router.get("/admin/boardgames/status", dependencies=[Depends(richiede("club.giochi"))])
async def admin_boardgames_status():
    total = await db.boardgames.count_documents({})
    with_cover = await db.boardgames.count_documents({"cover_cdn": {"$exists": True}})
    pending = await db.boardgames.count_documents(
        {"cover_url": {"$ne": None}, "cover_cdn": {"$exists": False}, "cover_failed": {"$exists": False}})
    failed = await db.boardgames.count_documents({"cover_failed": {"$exists": True}})
    last = await db.boardgames.find({}, {"_id": 0, "updated_at": 1}).sort("updated_at", -1).to_list(1)
    return {"total": total, "covers_done": with_cover, "covers_pending": pending, "covers_failed": failed,
            "last_import": last[0]["updated_at"] if last else None}

@router.post("/admin/boardgames/covers", dependencies=[Depends(richiede("club.giochi"))])
async def admin_copy_boardgame_covers(limit: int = 8, retry_failed: bool = False):
    """Ricopia su Cloudinary un gruppo di copertine (Cloudinary le scarica direttamente da TramaRoll).
    L'admin chiama questo indirizzo più volte finché non restano copertine da copiare."""
    if not _CLOUDINARY_ENABLED:
        raise HTTPException(status_code=503, detail="Cloudinary non è configurato.")
    import asyncio
    import cloudinary.uploader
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

@router.get("/boardgames/search")
async def search_boardgames(q: str = "", limit: int = 8):
    """Giochi che corrispondono a quello che si sta scrivendo: prima chi inizia così, poi i più conosciuti."""
    return await _find_games(q, max(1, min(limit, 20)))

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

@router.get("/events/{event_id}/games")
async def list_event_games(event_id: str, authorization: Optional[str] = Header(default=None),
                           x_booking_token: Optional[str] = Header(default=None)):
    ev = await _games_event(event_id)
    return await _pledges_view(ev, await _games_participant(ev, authorization, x_booking_token))

@router.post("/events/{event_id}/games")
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

@router.post("/events/{event_id}/games/{pledge_id}/like")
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

@router.post("/events/{event_id}/games/{pledge_id}/bring")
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

@router.delete("/events/{event_id}/games/{pledge_id}")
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

@router.get("/boardgames")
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

@router.get("/boardgames/rows")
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

@router.get("/boardgames/{slug}")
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

@router.post("/boardgames/{slug}/reviews", dependencies=[Depends(verify_recaptcha("game_review"))])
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

@router.delete("/boardgames/{slug}/reviews/{review_id}")
async def delete_boardgame_review(slug: str, review_id: str, authorization: Optional[str] = Header(default=None),
                                  x_review_token: Optional[str] = Header(default=None)):
    r = await db.game_reviews.find_one({"id": review_id, "game_slug": slug}, {"_id": 0, "user_id": 1, "edit_token": 1})
    me = _optional_user_id(authorization)
    if not r or not ((me and r.get("user_id") == me) or (x_review_token and r.get("edit_token") == x_review_token)):
        raise HTTPException(status_code=404, detail="Recensione non trovata tra le tue.")
    await db.game_reviews.delete_one({"id": review_id})
    return {"ok": True}

@router.get("/admin/game-reviews", dependencies=[Depends(richiede("club.giochi"))])
async def admin_list_game_reviews(limit: int = 100):
    reviews = await db.game_reviews.find({}, {"_id": 0, "edit_token": 0}).sort("created_at", -1).to_list(max(1, min(limit, 500)))
    titles = {g["slug"]: g["title"] for g in await db.boardgames.find(
        {"slug": {"$in": list({r["game_slug"] for r in reviews})}}, {"_id": 0, "slug": 1, "title": 1}).to_list(500)}
    for r in reviews:
        r["game_title"] = titles.get(r["game_slug"], r["game_slug"])
    return reviews

@router.delete("/admin/game-reviews/{review_id}", dependencies=[Depends(richiede("club.giochi"))])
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

@router.post("/boardgames", dependencies=[Depends(verify_recaptcha("add_game"))])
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
    year: Optional[int] = Field(default=None, ge=1000, le=2100)
    age_min: Optional[int] = Field(default=None, ge=0, le=99)
    designers: List[str] = Field(default_factory=list, max_length=6)
    # copertina: un indirizzo (anche da Wikimedia Commons) o una foto caricata; se mancano resta quella di prima
    cover_url: Optional[str] = Field(default=None, max_length=600)
    cover_credit: Optional[str] = Field(default=None, max_length=300)
    image_data: Optional[str] = Field(default=None, max_length=8_000_000)
    wikidata_id: Optional[str] = Field(default=None, pattern=r"^Q\d{1,12}$")

# campi che lo staff può correggere: un nuovo import da TramaRoll non li sovrascrive
_CAMPI_CORREGGIBILI = ("title", "players_min", "players_max", "playtime_min", "playtime_max", "categories",
                       "year", "age_min", "designers", "search_text")

async def _copertina_staff(body) -> tuple:
    """Copertina scelta dallo staff: foto caricata o indirizzo, copiata su Cloudinary quando si può."""
    if body.image_data:
        if not body.image_data.startswith("data:image/"):
            raise HTTPException(status_code=400, detail="La foto non è un'immagine.")
        cover = await _upload_to_cloudinary(body.image_data, folder="tramaviva/boardgames-soci")
        if not cover:
            raise HTTPException(status_code=503, detail="Caricamento della foto non riuscito.")
        return cover, None
    url = _clean_http_url(body.cover_url) if body.cover_url else None
    if url:
        cover = await _upload_to_cloudinary(url, folder="tramaviva/boardgames-soci") or url
        return cover, (body.cover_credit or "").strip()[:300] or None
    return None, None

def _campi_gioco(body, title: str) -> dict:
    pmin, pmax = body.players_min, body.players_max
    if pmin and pmax and pmin > pmax:
        pmin, pmax = pmax, pmin
    tmin, tmax = body.playtime_min, body.playtime_max
    if tmin and tmax and tmin > tmax:
        tmin, tmax = tmax, tmin
    return {"title": title, "search_text": _search_text(title), "players_min": pmin, "players_max": pmax,
            "playtime_min": tmin, "playtime_max": tmax, "year": body.year, "age_min": body.age_min,
            "designers": [d.strip()[:80] for d in body.designers if d.strip()]}

@router.get("/admin/boardgames/pending", dependencies=[Depends(richiede("club.giochi"))])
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

@router.post("/admin/boardgames/{slug}/merge", dependencies=[Depends(richiede("club.giochi"))])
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

@router.post("/admin/boardgames/{slug}/approve", dependencies=[Depends(richiede("club.giochi"))])
async def admin_approve_boardgame(slug: str):
    """"Va bene così": il gioco resta nel catalogo del sito, senza l'etichetta Nuovo."""
    res = await db.boardgames.update_one({"slug": slug, "source": "local"}, {"$set": {"status": "approved"}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Gioco non trovato tra quelli aggiunti sul sito.")
    return {"ok": True}

@router.post("/admin/boardgames", dependencies=[Depends(richiede("club.giochi"))])
async def admin_add_boardgame(body: LocalGameEditIn):
    """Lo staff aggiunge un gioco al catalogo: scelto da un catalogo online (Wikidata) o scritto a mano."""
    title = re.sub(r"\s+", " ", body.title).strip()
    if len(_search_text(title)) < 2:
        raise HTTPException(status_code=400, detail="Scrivi il nome del gioco.")
    existing = await _same_title_game(_search_text(title))
    if existing:
        raise HTTPException(status_code=409, detail=f"«{existing['title']}» è già nel catalogo: correggilo invece di aggiungerlo.")
    cats = {c["slug"] for c in await _game_categories()}
    cover, credit = await _copertina_staff(body)
    base = make_slug(title)[:60].strip("-") or "gioco"
    slug = f"tv-{base}"
    while await db.boardgames.find_one({"slug": slug}, {"_id": 0, "slug": 1}):
        slug = f"tv-{base}-{secrets.token_hex(2)}"
    now = datetime.now(timezone.utc).isoformat()
    doc = {**_campi_gioco(body, title), "slug": slug, "alt_titles": [], "source": "local", "status": "approved",
           "categories": [c for c in body.categories if c in cats], "popularity": 0, "cover_cdn": cover,
           "cover_credit": credit, "wikidata_id": body.wikidata_id, "added_by": "staff",
           "created_at": now, "updated_at": now}
    await db.boardgames.insert_one(dict(doc))
    return {"game": {k: doc.get(k) for k in _GAME_PUBLIC if k != "_id"}}

@router.put("/admin/boardgames/{slug}", dependencies=[Depends(richiede("club.giochi"))])
async def admin_edit_boardgame(slug: str, body: LocalGameEditIn):
    """Corregge un gioco del catalogo (anche uno arrivato da TramaRoll) con dati incompleti o sbagliati."""
    game = await db.boardgames.find_one({"slug": slug}, {"_id": 0, "source": 1, "original_title": 1, "alt_titles": 1})
    if not game:
        raise HTTPException(status_code=404, detail="Gioco non trovato.")
    title = re.sub(r"\s+", " ", body.title).strip()
    cats = {c["slug"] for c in await _game_categories()}
    upd = {**_campi_gioco(body, title), "categories": [c for c in body.categories if c in cats],
           "updated_at": datetime.now(timezone.utc).isoformat()}
    # la ricerca trova il gioco anche con il titolo originale e quelli alternativi
    upd["search_text"] = _search_text(title, game.get("original_title"), *(game.get("alt_titles") or []))
    if game.get("source") != "local":
        upd["corretto_a_mano"] = True
    cover, credit = await _copertina_staff(body)
    if cover:
        upd.update({"cover_cdn": cover, "cover_credit": credit, "cover_failed": False})
    if body.wikidata_id:
        upd["wikidata_id"] = body.wikidata_id
    await db.boardgames.update_one({"slug": slug}, {"$set": upd})
    return {"ok": True}

@router.delete("/admin/boardgames/{slug}", dependencies=[Depends(richiede("club.giochi"))])
async def admin_delete_local_boardgame(slug: str):
    """Toglie un gioco aggiunto per sbaglio. Nelle serate resta come nome scritto a mano."""
    g = await db.boardgames.find_one({"slug": slug, "source": "local"}, {"_id": 0, "title": 1})
    if not g:
        raise HTTPException(status_code=404, detail="Si tolgono qui solo i giochi aggiunti sul sito.")
    await db.game_pledges.update_many({"game_slug": slug}, {"$set": {"game_slug": None, "free_name": g["title"]}})
    await db.game_reviews.delete_many({"game_slug": slug})
    await db.boardgames.delete_one({"slug": slug})
    return {"ok": True}

@router.post("/admin/boardgames/free-names/link", dependencies=[Depends(richiede("club.giochi"))])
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
