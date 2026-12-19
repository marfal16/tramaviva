"""Prenotazioni agli eventi lato admin: conferme, lista d'attesa, pagamenti, promemoria e avvisi."""
import re
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from typing import List
from email_service import EmailService
from routes.registro_soci import _get_member_emails
from auth import evento_della_prenotazione, puo_su_evento, richiede, richiede_accesso, richiede_su_evento
from core import db, logger
from routes.giochi import _serata_url
from schemas import BulkConfirmPayload, PaymentStatusUpdate

router = APIRouter(prefix="/api")


# Chi ha solo "prenotazioni.leggi" non riceve i dati che permettono di agire sulla prenotazione:
# con il codice di annullamento chiunque può annullarla dal link pubblico /cancella/<codice>.
_CAMPI_SOLO_GESTIONE = ("cancel_token", "sumup_checkout_id")


def _per_chi_legge(docs: list, attore: dict) -> list:
    if attore["permessi"] & {"prenotazioni.gestisci", "pagamenti.gestisci"}:
        return docs
    for d in docs:
        for campo in _CAMPI_SOLO_GESTIONE:
            d.pop(campo, None)
    return docs


@router.get("/admin/event-signups")
async def admin_event_signups(attore: dict = Depends(richiede("prenotazioni.leggi", "prenotazioni.gestisci", "pagamenti.gestisci"))):
    docs = await db.event_signups.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    member_emails = await _get_member_emails()
    events = await db.events.find({}, {"_id": 0, "id": 1, "contributo": 1}).to_list(1000)
    events_map = {e["id"]: e for e in events}
    for d in docs:
        d["is_member"] = (d.get("email") or "").lower() in member_emails
        event = events_map.get(d.get("event_id"), {})
        d["contributo"] = event.get("contributo", 0)
    return _per_chi_legge(docs, attore)

@router.post("/admin/event-signups/{signup_id}/confirm", dependencies=[Depends(richiede_su_evento("prenotazioni.gestisci", origine="prenotazione"))])
async def confirm_event_signup(signup_id: str):
    signup = await db.event_signups.find_one({"id": signup_id}, {"_id": 0})
    if not signup:
        raise HTTPException(status_code=404, detail="Iscrizione non trovata")
    
    event = await db.events.find_one({"id": signup["event_id"]}, {"_id": 0})
    if not event:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    
    num_persone = signup.get("num_persone", 1)
    if event.get("spots", 0) < num_persone:
        raise HTTPException(status_code=400, detail=f"Posti insufficienti (richiesti {num_persone}, disponibili {event.get('spots', 0)})")
    
    await db.events.update_one(
        {"id": signup["event_id"]},
        {"$inc": {"spots": -num_persone}}
    )
    await db.event_signups.update_one(
        {"id": signup_id},
        {"$set": {"confirmed": True}}
    )

    to_email = signup.get("email", "")
    event_title = event.get("title", signup.get("event_title", ""))
    event_date = event.get("date", "")
    event_time = event.get("time", "")
    event_location = event.get("location", "")
    cancel_url = f"https://www.tramavivaaps.com/cancella/{signup.get('cancel_token', '')}"
    try:
        email_svc = EmailService()
        await email_svc.send_event_confirmation(
            email=to_email,
            name=signup.get("name", ""),
            event_title=event_title,
            event_date=event_date,
            event_time=event_time,
            event_location=event_location,
            cancel_url=cancel_url,
            serata_url=_serata_url(event, signup),
        )
        logger.info(f"Email conferma evento inviata a {to_email}")
    except Exception as e:
        logger.error(f"Email conferma evento NON inviata a {to_email}: {e}", exc_info=True)

    for ospite in signup.get("ospiti", []):
        ospite_email = ospite.get("email", "")
        if not ospite_email:
            continue
        ospite_name = f"{ospite.get('nome', '')} {ospite.get('cognome', '')}".strip()
        try:
            email_svc = EmailService()
            await email_svc.send_event_confirmation(
                email=ospite_email,
                name=ospite_name,
                event_title=event_title,
                event_date=event_date,
                event_time=event_time,
                event_location=event_location,
            )
            logger.info(f"Email conferma evento inviata a ospite {ospite_email}")
        except Exception as e:
            logger.warning(f"Email conferma evento NON inviata a ospite {ospite_email}: {e}")

    return {"ok": True, "spots_remaining": event["spots"] - 1}

@router.patch("/admin/event-signups/{signup_id}/remove-guest", dependencies=[Depends(richiede_su_evento("prenotazioni.gestisci", origine="prenotazione"))])
async def remove_event_signup_guest(signup_id: str, body: dict):
    """Rimuove un accompagnatore dalla prenotazione per indice (0-based nell'array ospiti)."""
    guest_index = body.get("guest_index")
    if guest_index is None:
        raise HTTPException(status_code=400, detail="guest_index richiesto")
    signup = await db.event_signups.find_one({"id": signup_id}, {"_id": 0})
    if not signup:
        raise HTTPException(status_code=404, detail="Prenotazione non trovata")
    ospiti = signup.get("ospiti", [])
    if guest_index < 0 or guest_index >= len(ospiti):
        raise HTTPException(status_code=400, detail="Indice ospite non valido")
    ospiti.pop(guest_index)
    new_num = max(1, (signup.get("num_persone", 1) - 1))
    await db.event_signups.update_one(
        {"id": signup_id},
        {"$set": {"ospiti": ospiti, "num_persone": new_num}}
    )
    doc = await db.event_signups.find_one({"id": signup_id}, {"_id": 0})
    return doc

@router.post("/admin/events/{event_id}/send-reminder", dependencies=[Depends(richiede_su_evento("prenotazioni.gestisci"))])
async def send_event_reminder(event_id: str):
    import asyncio as _asyncio
    event = await db.events.find_one({"id": event_id}, {"_id": 0, "image_data": 0})
    if not event:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    signups = await db.event_signups.find(
        {"event_id": event_id, "confirmed": True}, {"_id": 0}
    ).to_list(1000)
    if not signups:
        return {"ok": True, "sent": 0, "message": "Nessun iscritto confermato."}

    async def _send_one(s):
        try:
            await EmailService().send_event_reminder(
                email=s.get("email", ""),
                name=s.get("name", ""),
                event_title=event.get("title", ""),
                event_date=event.get("date", ""),
                event_time=event.get("time", ""),
                event_location=event.get("location", ""),
            )
            return True
        except Exception as e:
            logger.warning(f"Reminder non inviato a {s.get('email')}: {e}")
            return False

    semaphore = _asyncio.Semaphore(5)

    async def _send_one_limited(s):
        async with semaphore:
            return await _send_one(s)

    results = await _asyncio.gather(*[_send_one_limited(s) for s in signups])
    return {"ok": True, "sent": sum(results)}

class NotifyParticipantPayload(BaseModel):
    email: str
    name: str
    subject: str
    body_text: str
    notification_type: str

@router.post("/admin/events/{event_id}/notify-participant")
async def notify_event_participant(event_id: str, payload: NotifyParticipantPayload,
                                   attore: dict = Depends(richiede_su_evento("prenotazioni.gestisci"))):
    event = await db.events.find_one({"id": event_id}, {"_id": 0, "image_data": 0})
    if not event:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    if not payload.email:
        raise HTTPException(status_code=400, detail="Email destinatario mancante")
    if "prenotazioni.gestisci" not in attore["permessi"]:
        # referenti e Partner scrivono solo a chi è prenotato a questo evento (o è suo accompagnatore)
        email_rx = re.compile(f"^{re.escape(payload.email.strip())}$", re.IGNORECASE)
        if not await db.event_signups.find_one(
                {"event_id": event_id, "$or": [{"email": email_rx}, {"ospiti.email": email_rx}]}, {"_id": 0, "id": 1}):
            raise HTTPException(status_code=400, detail="Puoi scrivere solo a chi partecipa a questo evento.")
    email_svc = EmailService()
    await email_svc.send_participant_notification(
        email=payload.email,
        name=payload.name,
        subject=payload.subject,
        body_text=payload.body_text,
        notification_type=payload.notification_type,
        event_title=event.get("title", ""),
    )
    return {"ok": True}

class BulkNotifyPayload(BaseModel):
    signup_ids: List[str]
    subject: str
    body_text: str
    notification_type: str

@router.post("/admin/events/{event_id}/notify-all", dependencies=[Depends(richiede_su_evento("prenotazioni.gestisci"))])
async def bulk_notify_participants(event_id: str, payload: BulkNotifyPayload):
    import asyncio as _asyncio
    event = await db.events.find_one({"id": event_id}, {"_id": 0, "image_data": 0})
    if not event:
        raise HTTPException(status_code=404, detail="Evento non trovato")

    # Recupera tutti i signup in una sola query
    # solo prenotazioni di questo evento (gli id arrivano dal browser)
    all_signups = await db.event_signups.find(
        {"id": {"$in": payload.signup_ids}, "event_id": event_id}, {"_id": 0}
    ).to_list(len(payload.signup_ids))

    # Raccoglie tutti i destinatari (registranti + ospiti con email)
    recipients = []
    for s in all_signups:
        if s.get("email"):
            recipients.append({"email": s["email"], "name": s.get("name", "")})
        for ospite in s.get("ospiti", []):
            if ospite.get("email"):
                recipients.append({
                    "email": ospite["email"],
                    "name": f"{ospite.get('nome', '')} {ospite.get('cognome', '')}".strip(),
                })

    # Semaforo: max 5 connessioni SMTP simultanee per non saturare il server
    semaphore = _asyncio.Semaphore(5)

    async def _notify_one(recipient):
        async with semaphore:
            try:
                await EmailService().send_participant_notification(
                    email=recipient["email"], name=recipient["name"],
                    subject=payload.subject, body_text=payload.body_text,
                    notification_type=payload.notification_type, event_title=event.get("title", ""),
                )
                return True
            except Exception as e:
                logger.warning(f"Notifica non inviata a {recipient['email']}: {e}")
                return False

    results = await _asyncio.gather(*[_notify_one(r) for r in recipients])
    sent = sum(results)
    return {"ok": True, "sent": sent, "errors": len(results) - sent}

@router.post("/admin/event-signups/bulk-confirm")
async def bulk_confirm_signups(payload: BulkConfirmPayload, attore: dict = Depends(richiede_accesso)):
    # referenti e Partner possono confermare solo le prenotazioni dei loro eventi
    for signup_id in payload.signup_ids:
        if not await puo_su_evento(attore, await evento_della_prenotazione(signup_id), {"prenotazioni.gestisci"}):
            raise HTTPException(status_code=403, detail="Non hai il permesso per questa operazione.")
    confirmed_count = 0
    for signup_id in payload.signup_ids:
        signup = await db.event_signups.find_one({"id": signup_id}, {"_id": 0})
        if not signup or signup.get("confirmed"):
            continue
        event = await db.events.find_one({"id": signup["event_id"]}, {"_id": 0})
        if not event:
            continue
        num_persone = signup.get("num_persone", 1)
        if event.get("spots", 0) < num_persone:
            continue
        await db.events.update_one({"id": signup["event_id"]}, {"$inc": {"spots": -num_persone}})
        await db.event_signups.update_one({"id": signup_id}, {"$set": {"confirmed": True}})
        bulk_title = event.get("title", signup.get("event_title", ""))
        bulk_date = event.get("date", "")
        bulk_time = event.get("time", "")
        bulk_location = event.get("location", "")
        bulk_cancel_url = f"https://www.tramavivaaps.com/cancella/{signup.get('cancel_token', '')}"
        try:
            email_svc = EmailService()
            await email_svc.send_event_confirmation(
                email=signup.get("email", ""),
                name=signup.get("name", ""),
                event_title=bulk_title,
                event_date=bulk_date,
                event_time=bulk_time,
                event_location=bulk_location,
                cancel_url=bulk_cancel_url,
                serata_url=_serata_url(event, signup),
            )
        except Exception as e:
            logger.warning(f"Email conferma non inviata: {e}")
        for ospite in signup.get("ospiti", []):
            ospite_email = ospite.get("email", "")
            if not ospite_email:
                continue
            ospite_name = f"{ospite.get('nome', '')} {ospite.get('cognome', '')}".strip()
            try:
                email_svc = EmailService()
                await email_svc.send_event_confirmation(
                    email=ospite_email,
                    name=ospite_name,
                    event_title=bulk_title,
                    event_date=bulk_date,
                    event_time=bulk_time,
                    event_location=bulk_location,
                )
            except Exception as e:
                logger.warning(f"Email conferma non inviata a ospite {ospite_email}: {e}")
        confirmed_count += 1
    return {"ok": True, "confirmed": confirmed_count}

@router.patch("/admin/event-signups/{signup_id}/payment-status", dependencies=[Depends(richiede_su_evento("pagamenti.gestisci", "prenotazioni.gestisci", origine="prenotazione"))])
async def admin_update_event_signup_payment(signup_id: str, payload: PaymentStatusUpdate):
    res = await db.event_signups.update_one(
        {"id": signup_id},
        {"$set": {"payment_completed": payload.payment_completed}}
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Richiesta non trovata")
    return {"ok": True}

class CollaboratoreUpdate(BaseModel):
    is_collaboratore: bool

@router.patch("/admin/event-signups/{signup_id}/collaboratore", dependencies=[Depends(richiede_su_evento("prenotazioni.gestisci", origine="prenotazione"))])
async def admin_update_event_signup_collaboratore(signup_id: str, payload: CollaboratoreUpdate):
    """Segna (o toglie) un partecipante come collaboratore dell'evento: in Gestione richieste compare in cima alla lista."""
    res = await db.event_signups.update_one(
        {"id": signup_id},
        {"$set": {"is_collaboratore": payload.is_collaboratore}}
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Richiesta non trovata")
    return {"ok": True}

@router.delete("/admin/event-signups/{signup_id}/donation", dependencies=[Depends(richiede("pagamenti.gestisci"))])
async def admin_remove_event_signup_donation(signup_id: str):
    res = await db.event_signups.update_one(
        {"id": signup_id},
        {"$set": {"donazione_volontaria": None}}
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Richiesta non trovata")
    return {"ok": True}

@router.get("/admin/events/{event_id}/waitlist")
async def admin_get_waitlist(event_id: str, attore: dict = Depends(richiede_su_evento("prenotazioni.leggi", "prenotazioni.gestisci", "pagamenti.gestisci"))):
    docs = await db.event_signups.find(
        {"event_id": event_id, "is_waitlist": True},
        {"_id": 0}
    ).sort("created_at", 1).to_list(200)
    return _per_chi_legge(docs, attore)

@router.post("/admin/event-signups/{signup_id}/promote-from-waitlist", dependencies=[Depends(richiede_su_evento("prenotazioni.gestisci", origine="prenotazione"))])
async def promote_from_waitlist(signup_id: str):
    signup = await db.event_signups.find_one({"id": signup_id}, {"_id": 0})
    if not signup:
        raise HTTPException(status_code=404, detail="Prenotazione non trovata")
    if not signup.get("is_waitlist"):
        raise HTTPException(status_code=400, detail="Questa prenotazione non è in lista di attesa")
    event = await db.events.find_one({"id": signup["event_id"]}, {"_id": 0})
    if not event:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    num_persone = signup.get("num_persone", 1)
    if event.get("spots", 0) < num_persone:
        raise HTTPException(status_code=400, detail=f"Posti insufficienti (richiesti {num_persone}, disponibili {event.get('spots', 0)})")
    await db.events.update_one({"id": signup["event_id"]}, {"$inc": {"spots": -num_persone}})
    await db.event_signups.update_one({"id": signup_id}, {"$set": {"is_waitlist": False, "confirmed": True}})
    cancel_url = f"https://www.tramavivaaps.com/cancella/{signup.get('cancel_token', '')}"
    try:
        await EmailService().send_event_confirmation(
            email=signup.get("email", ""),
            name=signup.get("name", ""),
            event_title=event.get("title", signup.get("event_title", "")),
            event_date=event.get("date", ""),
            event_time=event.get("time", ""),
            event_location=event.get("location", ""),
            cancel_url=cancel_url,
            serata_url=_serata_url(event, signup),
        )
    except Exception as e:
        logger.warning(f"Email promozione lista attesa non inviata: {e}")
    return {"ok": True, "spots_remaining": event["spots"] - num_persone}

# ATTENZIONE: questa rotta non viene mai raggiunta. DELETE /admin/event-signups/{id} è preso prima dalla
# rotta generica /admin/{collection}/{doc_id} (più in alto), che restituisce i posti e manda l'email di cancellazione.
@router.delete("/admin/event-signups/{signup_id}", dependencies=[Depends(richiede_su_evento("prenotazioni.gestisci", origine="prenotazione"))])
async def admin_delete_event_signup(signup_id: str):
    signup = await db.event_signups.find_one({"id": signup_id}, {"_id": 0})
    if not signup:
        raise HTTPException(status_code=404, detail="Prenotazione non trovata")
    if signup.get("confirmed"):
        num_persone = signup.get("num_persone", 1)
        await db.events.update_one({"id": signup["event_id"]}, {"$inc": {"spots": num_persone}})
    await db.event_signups.delete_one({"id": signup_id})
    return {"ok": True}
