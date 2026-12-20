"""Gestione eventi dall'admin: creazione, modifica, immagini e calendario interno."""
import uuid
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from typing import Optional
from datetime import datetime
from core import _upload_to_cloudinary, db, make_slug
from auth import richiede, richiede_staff, richiede_su_evento
from schemas import Event, EventCreate, EventUpdate, ImageUpload

router = APIRouter(prefix="/api")

@router.get("/admin/events", dependencies=[Depends(richiede_staff)])
async def admin_get_events():
    from routes.progetti import ensure_categorie_eventi  # le vecchie categorie diventano progetti e club
    await ensure_categorie_eventi()
    docs = await db.events.find({"is_draft": {"$ne": True}}, {"_id": 0, "image_data": 0}).sort("date", 1).to_list(1000)
    return docs

@router.post("/admin/events/{event_id}/image", dependencies=[Depends(richiede_su_evento("eventi.gestisci"))])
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

@router.delete("/admin/events/{event_id}/image", dependencies=[Depends(richiede_su_evento("eventi.gestisci"))])
async def admin_delete_event_image(event_id: str):
    res = await db.events.update_one(
        {"id": event_id},
        {"$set": {"has_image": False}, "$unset": {"image_data": "", "image_url": ""}}
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    return {"ok": True}

@router.post("/admin/events", response_model=Event, dependencies=[Depends(richiede("eventi.gestisci"))])
async def admin_create_event(payload: EventCreate):
    data = payload.model_dump()
    data["id"] = str(uuid.uuid4())
    data["slug"] = (data.get("slug") or make_slug(data["title"])) + "-" + data["id"][:6]
    if data.get("max_participants") is None:
        data["max_participants"] = data["spots"]
    await db.events.insert_one(dict(data))
    return Event(**data)

@router.put("/admin/events/{event_id}", response_model=Event, dependencies=[Depends(richiede_su_evento("eventi.gestisci"))])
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

@router.get("/admin/calendar-events", dependencies=[Depends(richiede_staff)])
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

@router.post("/admin/calendar-events", dependencies=[Depends(richiede("eventi.gestisci"))])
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

@router.put("/admin/calendar-events/{event_id}", dependencies=[Depends(richiede("eventi.gestisci"))])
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

@router.delete("/admin/calendar-events/{event_id}", dependencies=[Depends(richiede("eventi.gestisci"))])
async def delete_calendar_event(event_id: str):
    await db.events.delete_one({"id": event_id})
    return {"ok": True}
