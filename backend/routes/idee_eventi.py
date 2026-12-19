"""Idee per eventi (bozze del direttivo) e loro riflesso nel calendario admin."""
import re
import uuid
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from typing import Optional
from datetime import datetime
from core import db, make_slug
from auth import richiede

router = APIRouter(prefix="/api")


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

@router.get("/admin/event-ideas", dependencies=[Depends(richiede("eventi.gestisci"))])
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

@router.post("/admin/event-ideas", dependencies=[Depends(richiede("eventi.gestisci"))])
async def create_event_idea(body: EventIdeaIn):
    idea = {"id": str(uuid.uuid4()), **_clean_event_idea(body), "event_id": None, "created_at": datetime.utcnow().isoformat()}
    idea["event_id"] = await _sync_idea_calendar(idea)
    await db.event_ideas.insert_one(dict(idea))
    return idea

@router.put("/admin/event-ideas/{idea_id}", dependencies=[Depends(richiede("eventi.gestisci"))])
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

@router.delete("/admin/event-ideas/{idea_id}", dependencies=[Depends(richiede("eventi.gestisci"))])
async def delete_event_idea(idea_id: str):
    idea = await db.event_ideas.find_one({"id": idea_id}, {"_id": 0, "event_id": 1})
    if idea is None:
        raise HTTPException(status_code=404, detail="Idea non trovata")
    if idea.get("event_id"):
        await db.events.delete_one({"id": idea["event_id"], "is_draft": True})
    await db.event_ideas.delete_one({"id": idea_id})
    return {"ok": True}
