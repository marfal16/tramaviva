"""Cineforum per serata: cineteca, proposte e like dei prenotati, film vincitore."""
import re
import uuid
import secrets
from fastapi import APIRouter, HTTPException, Depends, Header
from pydantic import BaseModel, Field, field_validator
from typing import Dict, Optional
from datetime import datetime, timezone, timedelta
from core import CINE_CATEGORY, _clean_http_url, _search_text, _similar_titles, _uses_monthly_vote, db, make_slug, verify_recaptcha
from auth import _optional_user_id, richiede
from schemas import Film
from routes.giochi import GameMergeIn, _games_participant

router = APIRouter(prefix="/api")


CINE_VOTE_CLOSE_HOURS = 48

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

@router.get("/movies/search")
async def search_movies(q: str = "", limit: int = 8):
    await _sync_movies()
    return await _find_movies(q, max(1, min(limit, 20)))

@router.get("/movies")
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

@router.get("/movies/rows")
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

@router.get("/movies/{slug}")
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

@router.post("/movies", dependencies=[Depends(verify_recaptcha("add_movie"))])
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

@router.get("/events/{event_id}/movies")
async def list_event_movies(event_id: str, authorization: Optional[str] = Header(default=None),
                            x_booking_token: Optional[str] = Header(default=None)):
    ev = await _cine_event(event_id)
    return await _picks_view(ev, await _games_participant(ev, authorization, x_booking_token))

@router.post("/events/{event_id}/movies")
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

@router.post("/events/{event_id}/movies/{pick_id}/like")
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

@router.delete("/events/{event_id}/movies/{pick_id}")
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

@router.get("/admin/cine-evenings", dependencies=[Depends(richiede("club.cinema"))])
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

@router.post("/admin/events/{event_id}/movie-winner", dependencies=[Depends(richiede("club.cinema"))])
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

@router.get("/admin/movies/pending", dependencies=[Depends(richiede("club.cinema"))])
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

@router.post("/admin/movies/{slug}/merge", dependencies=[Depends(richiede("club.cinema"))])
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

@router.post("/admin/movies/{slug}/approve", dependencies=[Depends(richiede("club.cinema"))])
async def admin_approve_movie(slug: str):
    res = await db.movies.update_one({"slug": slug, "status": "provisional"}, {"$set": {"status": "approved"}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Film non trovato tra quelli da sistemare.")
    return {"ok": True}

@router.delete("/admin/movies/{slug}", dependencies=[Depends(richiede("club.cinema"))])
async def admin_delete_movie(slug: str):
    if await db.movie_picks.find_one({"movie_slug": slug}, {"_id": 0, "id": 1}):
        raise HTTPException(status_code=400, detail="Il film è proposto in una serata: unisci invece di togliere.")
    res = await db.movies.delete_one({"slug": slug, "film_id": {"$in": [None, ""]}, "proposals_count": {"$in": [0, None]},
                                      "$or": [{"status": "provisional"}, {"source": "staff"}]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Si tolgono solo i film aggiunti dai soci o dallo staff, mai visti né proposti.")
    return {"ok": True}

@router.post("/admin/movies/sync", dependencies=[Depends(richiede("club.cinema"))])
async def admin_sync_movies():
    await _sync_movies(force=True)
    return {"total": await db.movies.count_documents({})}


# ---- Cineteca (pannello) ----
_CAMPI_FILM = ("director", "year", "genre", "cover_url", "description", "trailer_url")

@router.get("/admin/cineteca", dependencies=[Depends(richiede("club.cinema"))])
async def admin_cineteca():
    """Tutti i film della cineteca: visti al Cineforum, proposti dai soci e aggiunti dallo staff."""
    await _sync_movies(force=True)
    films = await db.movies.find({}, {"_id": 0, "slug": 1, "title": 1, "director": 1, "year": 1, "genre": 1, "cover_url": 1,
                                      "description": 1, "trailer_url": 1, "watched": 1, "screening_month": 1,
                                      "proposals_count": 1, "source": 1, "status": 1, "film_id": 1}).to_list(10000)
    for f in films:
        f["description"] = (f.get("description") or "")[:600]
    films.sort(key=lambda f: (f.get("title") or "").lower())
    return {"movies": films, "total": len(films)}

@router.post("/admin/movies", dependencies=[Depends(richiede("club.cinema"))])
async def admin_add_movie(body: MovieIn):
    """Lo staff aggiunge un film alla cineteca: scelto da TMDB o scritto a mano."""
    await _sync_movies()
    title = re.sub(r"\s+", " ", body.title).strip()
    k = _movie_key(title)
    if not k:
        raise HTTPException(status_code=400, detail="Scrivi il titolo del film.")
    existing = await db.movies.find_one({"key": k}, {"_id": 0, "title": 1})
    if existing:
        raise HTTPException(status_code=409, detail=f"«{existing['title']}» è già nella cineteca: modificalo invece di aggiungerlo.")
    now = datetime.now(timezone.utc).isoformat()
    doc = {"slug": await _new_movie_slug(title, body.year), "key": k, "title": title,
           "search_text": _search_text(title, body.director), "source": "staff", "status": "approved",
           "watched": False, "proposals_count": 0, "created_at": now,
           **{f: v for f, v in body.model_dump().items() if f != "title" and v not in (None, "")}}
    await db.movies.insert_one(dict(doc))
    return {"slug": doc["slug"]}

@router.put("/admin/movies/{slug}", dependencies=[Depends(richiede("club.cinema"))])
async def admin_edit_movie(slug: str, body: MovieIn):
    """Completa o corregge la scheda di un film della cineteca (il titolo resta quello)."""
    movie = await db.movies.find_one({"slug": slug}, {"_id": 0, "title": 1})
    if not movie:
        raise HTTPException(status_code=404, detail="Film non trovato.")
    dati = body.model_dump()
    upd = {f: dati.get(f) for f in _CAMPI_FILM}
    upd["search_text"] = _search_text(movie["title"], body.director)
    upd["updated_at"] = datetime.now(timezone.utc).isoformat()
    await db.movies.update_one({"slug": slug}, {"$set": upd})
    return {"ok": True}
