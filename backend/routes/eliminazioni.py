"""Cancellazione generica dall'admin (DELETE /api/admin/{collection}/{doc_id}). Vedi l'ordine in server.py."""
from fastapi import APIRouter, HTTPException, Depends
from email_service import EmailService
from auth import evento_della_prenotazione, puo_su_evento, richiede_accesso, verifica_permesso
from permessi import PERMESSO_PER_COLLEZIONE
from core import db, logger

router = APIRouter(prefix="/api")


@router.delete("/admin/{collection}/{doc_id}")
async def admin_delete(collection: str, doc_id: str, attore: dict = Depends(richiede_accesso)):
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
    # il permesso dipende da cosa si cancella (vedi permessi.PERMESSO_PER_COLLEZIONE);
    # le prenotazioni le può cancellare anche il referente o Partner dell'evento
    if collection == "event-signups":
        if not await puo_su_evento(attore, await evento_della_prenotazione(doc_id), {"prenotazioni.gestisci"}):
            raise HTTPException(status_code=403, detail="Non hai il permesso per questa operazione.")
    else:
        verifica_permesso(attore, PERMESSO_PER_COLLEZIONE[collection])
    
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
