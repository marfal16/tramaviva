"""Cineforum mensile (prima del voto per serata): film, proposte, voti, recensioni e configurazione."""
import uuid
from fastapi import APIRouter, HTTPException, Depends
from typing import Optional
from datetime import datetime, timezone
from core import db
from schemas import BookClubConfigUpdate, Film, FilmCreate, FilmProposal, FilmProposalCreate, FilmReview, FilmReviewCreate, FilmUpdate, VoterCreate
from auth import richiede

router = APIRouter(prefix="/api")


@router.get("/films")
async def get_films():
    docs = await db.films.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return docs

@router.get("/films/{film_id}")
async def get_film(film_id: str):
    doc = await db.films.find_one({"id": film_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Film non trovato")
    return doc

@router.get("/film-proposals")
async def get_film_proposals(month: Optional[str] = None):
    query = {"proposed_month": month} if month else {}
    docs = await db.film_proposals.find(query, {"_id": 0}).sort("votes", -1).to_list(1000)
    return docs

@router.post("/film-proposals")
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

@router.post("/film-proposals/{proposal_id}/vote")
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

@router.post("/film-proposals/{proposal_id}/unvote")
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

@router.get("/film-reviews")
async def get_film_reviews():
    docs = await db.film_reviews.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return docs

@router.post("/films/{film_id}/film-reviews")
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

@router.get("/admin/film-proposals", dependencies=[Depends(richiede("club.cinema"))])
async def admin_get_film_proposals():
    docs = await db.film_proposals.find({}, {"_id": 0}).sort("votes", -1).to_list(1000)
    return docs

@router.put("/admin/film-proposals/{proposal_id}", dependencies=[Depends(richiede("club.cinema"))])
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

@router.post("/admin/cineforum-config/{month}/proclaim-winner", dependencies=[Depends(richiede("club.cinema"))])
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

@router.post("/admin/film-proposals/{proposal_id}/mark-winner", dependencies=[Depends(richiede("club.cinema"))])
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

@router.delete("/admin/film-proposals/{proposal_id}", dependencies=[Depends(richiede("club.cinema"))])
async def admin_delete_film_proposal(proposal_id: str):
    res = await db.film_proposals.delete_one({"id": proposal_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    return {"ok": True}

@router.get("/admin/film-reviews", dependencies=[Depends(richiede("club.cinema"))])
async def admin_get_film_reviews():
    docs = await db.film_reviews.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return docs

@router.delete("/admin/film-reviews/{review_id}", dependencies=[Depends(richiede("club.cinema"))])
async def admin_delete_film_review(review_id: str):
    res = await db.film_reviews.delete_one({"id": review_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Recensione non trovata")
    return {"ok": True}

@router.post("/admin/films", dependencies=[Depends(richiede("club.cinema"))])
async def admin_create_film(payload: FilmCreate):
    obj = Film(**payload.model_dump())
    await db.films.insert_one(obj.model_dump())
    return obj.model_dump()

@router.put("/admin/films/{film_id}", dependencies=[Depends(richiede("club.cinema"))])
async def admin_update_film(film_id: str, payload: FilmUpdate):
    update = {k: v for k, v in payload.model_dump(exclude_unset=True).items()}
    if not update:
        raise HTTPException(status_code=400, detail="Niente da aggiornare")
    res = await db.films.update_one({"id": film_id}, {"$set": update})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Film non trovato")
    return await db.films.find_one({"id": film_id}, {"_id": 0})

@router.delete("/admin/films/{film_id}", dependencies=[Depends(richiede("club.cinema"))])
async def admin_delete_film(film_id: str):
    res = await db.films.delete_one({"id": film_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Film non trovato")
    return {"ok": True}

@router.get("/cineforum-config/{month}")
async def get_cineforum_config_public(month: str):
    doc = await db.cineforum_config.find_one({"month": month}, {"_id": 0})
    if not doc:
        return {"month": month, "voting_ends_at": None, "rush_finale_active": False, "winner_proclaimed": False}
    return doc

@router.get("/admin/cineforum-config/{month}", dependencies=[Depends(richiede("club.cinema"))])
async def get_cineforum_config_admin(month: str):
    doc = await db.cineforum_config.find_one({"month": month}, {"_id": 0})
    if not doc:
        return {"month": month, "voting_ends_at": None, "rush_finale_active": False, "winner_proclaimed": False}
    return doc

@router.put("/admin/cineforum-config/{month}", dependencies=[Depends(richiede("club.cinema"))])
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

@router.post("/admin/cineforum-config/{month}/rush-finale", dependencies=[Depends(richiede("club.cinema"))])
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

@router.delete("/admin/cineforum-config/{month}/rush-finale", dependencies=[Depends(richiede("club.cinema"))])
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

@router.post("/cineforum-config/{month}/proclaim-winner")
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
