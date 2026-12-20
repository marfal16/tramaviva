"""Club del Libro: libri, proposte e voti, recensioni, configurazione mensile, libreria condivisa."""
import uuid
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel, Field
from typing import Dict, List, Optional
from datetime import datetime, timezone
from core import _clean_http_url, _search_text, db, make_slug
from schemas import Book, BookClubConfigUpdate, BookCreate, BookProposal, BookProposalCreate, BookUpdate, Review, ReviewCreate, VoterCreate
from auth import richiede

router = APIRouter(prefix="/api")


@router.get("/books")
async def get_books():
    docs = await db.books.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return docs

@router.get("/books/{book_id}")
async def get_book(book_id: str):
    doc = await db.books.find_one({"id": book_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Libro non trovato")
    return doc

_CAMPI_SCHEDA = ("author", "cover_url", "genre", "description", "year", "publisher")

async def _scaffale() -> Dict[str, dict]:
    """Tutti i libri della libreria, senza doppioni (stesso titolo): letti dal club, aggiunti alla Biblioteca dallo
    staff (anche dai cataloghi online) e proposti dai soci. I libri da prestare (Libro sospeso) hanno la loro sezione."""
    proposals = await db.proposals.find({}, {"_id": 0, "voters": 0, "pre_rush_voters": 0, "nome": 0, "cognome": 0}) \
        .sort("proposed_month", -1).to_list(5000)
    books = await db.books.find({"is_library_book": {"$ne": True}},
                                {"_id": 0, "id": 1, "title": 1, "author": 1, "cover_url": 1, "genre": 1, "description": 1,
                                 "status": 1, "reading_month": 1}).to_list(2000)
    voci = await db.biblioteca.find({}, {"_id": 0}).to_list(5000)
    shelf: Dict[str, dict] = {}

    def entry(title: str) -> Optional[dict]:
        key = _search_text(title)
        if not key:
            return None
        if key not in shelf:
            shelf[key] = {"key": key, "title": title.strip(), "author": "", "cover_url": "", "genre": "", "description": "",
                          "year": "", "publisher": "", "times_proposed": 0, "votes": 0, "months": [], "book_id": None,
                          "status": None, "winner": False, "biblioteca_id": None, "reading_month": None}
        return shelf[key]

    for b in books:  # i libri del club per primi: i loro dati sono quelli curati dall'admin
        e = entry(b.get("title") or "")
        if e is None:
            continue
        e.update({"book_id": b.get("id"), "status": b.get("status"), "title": (b.get("title") or "").strip(),
                  "reading_month": b.get("reading_month")})
        for f in ("author", "cover_url", "genre", "description"):
            if b.get(f) and not e[f]:
                e[f] = b[f]
    for v in voci:  # schede della Biblioteca: completano i libri del club e correggono i dati delle proposte
        e = entry(v.get("title") or "")
        if e is None:
            continue
        e["biblioteca_id"] = v.get("id")
        for f in _CAMPI_SCHEDA:
            if v.get(f) and not (e["book_id"] and e[f]):
                e[f] = v[f]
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
    return shelf

@router.get("/bookshelf/rows")
async def bookshelf_rows():
    """La libreria del Club del Libro, come la ludoteca: tutti i libri, in una fila per ogni genere."""
    shelf = await _scaffale()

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

@router.get("/proposals")
async def get_proposals(month: Optional[str] = None):
    query = {"proposed_month": month} if month else {}
    docs = await db.proposals.find(query, {"_id": 0}).sort("votes", -1).to_list(1000)
    return docs

@router.post("/proposals")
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

@router.post("/proposals/{proposal_id}/vote")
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

@router.post("/proposals/{proposal_id}/unvote")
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

@router.get("/admin/proposals", dependencies=[Depends(richiede("club.libro"))])
async def admin_get_proposals():
    docs = await db.proposals.find({}, {"_id": 0}).sort("votes", -1).to_list(1000)
    return docs

@router.post("/admin/proposals/{proposal_id}/remove-anon-votes", dependencies=[Depends(richiede("club.libro"))])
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

@router.put("/admin/proposals/{proposal_id}", dependencies=[Depends(richiede("club.libro"))])
async def admin_update_proposal(proposal_id: str, payload: dict):
    allowed = {"title", "author", "genre", "cover_url", "description", "proposed_month"}
    update = {k: v for k, v in payload.items() if k in allowed}
    if not update:
        raise HTTPException(status_code=400, detail="Niente da aggiornare")
    res = await db.proposals.update_one({"id": proposal_id}, {"$set": update})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    return await db.proposals.find_one({"id": proposal_id}, {"_id": 0})

@router.delete("/admin/proposals/{proposal_id}", dependencies=[Depends(richiede("club.libro"))])
async def admin_delete_proposal(proposal_id: str):
    res = await db.proposals.delete_one({"id": proposal_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    return {"ok": True}

@router.get("/reviews")
async def get_reviews():
    docs = await db.reviews.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return docs

@router.post("/books/{book_id}/reviews")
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

@router.get("/admin/reviews", dependencies=[Depends(richiede("club.libro"))])
async def admin_get_reviews():
    docs = await db.reviews.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return docs

@router.delete("/admin/reviews/{review_id}", dependencies=[Depends(richiede("club.libro"))])
async def admin_delete_review(review_id: str):
    res = await db.reviews.delete_one({"id": review_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Recensione non trovata")
    return {"ok": True}

@router.post("/admin/books", dependencies=[Depends(richiede("club.libro"))])
async def admin_create_book(payload: BookCreate):
    obj = Book(**payload.model_dump())
    await db.books.insert_one(obj.model_dump())
    return obj.model_dump()

@router.put("/admin/books/{book_id}", dependencies=[Depends(richiede("club.libro"))])
async def admin_update_book(book_id: str, payload: BookUpdate):
    update = {k: v for k, v in payload.model_dump(exclude_unset=True).items()}
    if not update:
        raise HTTPException(status_code=400, detail="Niente da aggiornare")
    res = await db.books.update_one({"id": book_id}, {"$set": update})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Libro non trovato")
    return await db.books.find_one({"id": book_id}, {"_id": 0})

@router.delete("/admin/books/{book_id}", dependencies=[Depends(richiede("club.libro"))])
async def admin_delete_book(book_id: str):
    res = await db.books.delete_one({"id": book_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Libro non trovato")
    return {"ok": True}

@router.get("/book-club-config/{month}")
async def get_book_club_config_public(month: str):
    doc = await db.book_club_config.find_one({"month": month}, {"_id": 0})
    if not doc:
        return {"month": month, "voting_ends_at": None, "rush_finale_active": False}
    return doc

@router.get("/admin/book-club-config/{month}", dependencies=[Depends(richiede("club.libro"))])
async def get_book_club_config_admin(month: str):
    doc = await db.book_club_config.find_one({"month": month}, {"_id": 0})
    if not doc:
        return {"month": month, "voting_ends_at": None, "rush_finale_active": False}
    return doc

@router.put("/admin/book-club-config/{month}", dependencies=[Depends(richiede("club.libro"))])
async def update_book_club_config(month: str, payload: BookClubConfigUpdate):
    upd = {"month": month, "voting_ends_at": payload.voting_ends_at, "proposals_ends_at": payload.proposals_ends_at}
    if payload.community_password is not None:
        upd["community_password"] = payload.community_password
    await db.book_club_config.update_one({"month": month}, {"$set": upd}, upsert=True)
    doc = await db.book_club_config.find_one({"month": month}, {"_id": 0})
    return doc

@router.post("/admin/book-club-config/{month}/rush-finale", dependencies=[Depends(richiede("club.libro"))])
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

@router.delete("/admin/book-club-config/{month}/rush-finale", dependencies=[Depends(richiede("club.libro"))])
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

@router.post("/book-club-config/{month}/proclaim-winner")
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

@router.post("/community-library/check-password")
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

@router.get("/community-library")
async def get_community_books():
    community_books = await db.community_library.find({}, {"_id": 0}).sort("added_at", -1).to_list(500)
    catalog_books = await db.books.find({"in_biblioteca": True}, {"_id": 0}).to_list(500)
    community_titles = {b.get("title", "").lower() for b in community_books}
    extra = [_map_catalog_book_to_community(b) for b in catalog_books if b.get("title", "").lower() not in community_titles]
    return community_books + extra

@router.post("/community-library")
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

@router.post("/community-library/{book_id}/take")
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

@router.post("/community-library/{book_id}/return")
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


# ---- Biblioteca (pannello) ----
class VoceBibliotecaIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    author: str = Field(default="", max_length=200)
    genre: str = Field(default="", max_length=80)
    year: str = Field(default="", max_length=10)
    publisher: str = Field(default="", max_length=120)
    cover_url: Optional[str] = Field(default=None, max_length=600)
    description: str = Field(default="", max_length=3000)

def _voce(body: VoceBibliotecaIn) -> dict:
    return {"title": " ".join(body.title.split()), "author": body.author.strip(), "genre": body.genre.strip(),
            "year": body.year.strip(), "publisher": body.publisher.strip(),
            "cover_url": _clean_http_url(body.cover_url) if body.cover_url else "", "description": body.description.strip()}

@router.get("/admin/biblioteca", dependencies=[Depends(richiede("club.libro"))])
async def admin_biblioteca():
    """Tutti i libri della Biblioteca, con da dove arrivano (letti, proposti, aggiunti dallo staff)."""
    shelf = await _scaffale()
    libri = sorted(shelf.values(), key=lambda e: e["title"].lower())
    for e in libri:
        e["description"] = (e["description"] or "")[:600]
    return {"books": libri, "total": len(libri)}

@router.post("/admin/biblioteca", dependencies=[Depends(richiede("club.libro"))])
async def admin_biblioteca_aggiungi(body: VoceBibliotecaIn):
    """Aggiunge un libro alla Biblioteca (da un catalogo online o a mano). Se c'è già una scheda con quel titolo,
    la aggiorna: così si possono anche completare i dati dei libri letti o proposti."""
    voce = _voce(body)
    key = _search_text(voce["title"])
    if not key:
        raise HTTPException(status_code=400, detail="Scrivi il titolo del libro.")
    now = datetime.now(timezone.utc).isoformat()
    for v in await db.biblioteca.find({}, {"_id": 0, "id": 1, "title": 1}).to_list(5000):
        if _search_text(v.get("title") or "") == key:
            await db.biblioteca.update_one({"id": v["id"]}, {"$set": {**voce, "updated_at": now}})
            return {"id": v["id"], "updated": True}
    doc = {"id": str(uuid.uuid4()), **voce, "created_at": now, "updated_at": now}
    await db.biblioteca.insert_one(dict(doc))
    return {"id": doc["id"], "updated": False}

@router.put("/admin/biblioteca/libri/{voce_id}", dependencies=[Depends(richiede("club.libro"))])
async def admin_biblioteca_modifica(voce_id: str, body: VoceBibliotecaIn):
    res = await db.biblioteca.update_one({"id": voce_id}, {"$set": {**_voce(body), "updated_at": datetime.now(timezone.utc).isoformat()}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Libro non trovato nella Biblioteca.")
    return {"ok": True}

@router.delete("/admin/biblioteca/libri/{voce_id}", dependencies=[Depends(richiede("club.libro"))])
async def admin_biblioteca_elimina(voce_id: str):
    """Toglie la scheda della Biblioteca. I libri letti o proposti restano: tornano con i loro dati."""
    res = await db.biblioteca.delete_one({"id": voce_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Libro non trovato nella Biblioteca.")
    return {"ok": True}
