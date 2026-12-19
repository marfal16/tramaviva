"""Modulo contatti del sito e lettura dei messaggi dall'admin."""
from fastapi import APIRouter, Depends
from email_service import EmailService
from schemas import Contact, ContactCreate
from core import _stamp_privacy, db, logger, verify_recaptcha
from auth import richiede

router = APIRouter(prefix="/api")


@router.post("/contact", response_model=Contact, dependencies=[Depends(verify_recaptcha("contact"))])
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

@router.get("/admin/contacts", dependencies=[Depends(richiede("messaggi.gestisci"))])
async def admin_contacts():
    docs = await db.contacts.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return docs
