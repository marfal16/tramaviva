"""Donazioni: invio pubblico e gestione dall'admin."""
from fastapi import APIRouter, BackgroundTasks, HTTPException, Depends, Request
from email_service import EmailService
from schemas import Donation, DonationCreate
from core import FRONTEND_URL, _stamp_privacy, db, logger, verify_recaptcha
# Si passa dal modulo (pagamenti._sumup_create_checkout) e non da un import diretto,
# così i test che sostituiscono SumUp in routes.pagamenti valgono anche qui.
from routes import pagamenti
from routes.pagamenti import SumUpError
from auth import richiede

router = APIRouter(prefix="/api")


@router.post("/donations", dependencies=[Depends(verify_recaptcha("donation"))])
async def create_donation(payload: DonationCreate, request: Request):
    _stamp_privacy(payload)
    if payload.amount is not None and payload.amount <= 0:
        raise HTTPException(status_code=400, detail="Inserisci un importo valido.")
    if payload.metodo_pagamento == "sumup" and not payload.amount:
        raise HTTPException(status_code=400, detail="Per donare con carta indica un importo.")
    try:
        donation = Donation(**payload.model_dump())
        if donation.amount is not None:
            donation.amount = round(donation.amount, 2)
        checkout_url = None

        if donation.metodo_pagamento == "sumup":
            # Se SumUp non crea il pagamento la donazione NON viene salvata: niente donazioni fantasma in admin
            try:
                checkout = await pagamenti._sumup_create_checkout(
                    amount=donation.amount,
                    reference=f"don-{donation.id}",
                    description=f"Donazione Trama Viva - {donation.first_name} {donation.last_name}",
                    redirect_url=f"{FRONTEND_URL}/donazioni?grazie={donation.id}",
                    request=request,
                )
            except SumUpError as e:
                raise HTTPException(status_code=502, detail=str(e))
            checkout_url = checkout["checkout_url"]
            donation.sumup_checkout_id = checkout["id"]

        await db.donations.insert_one(donation.model_dump())
        return {"id": donation.id, "checkout_url": checkout_url}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Errore creazione donazione: {e}")
        raise HTTPException(status_code=400, detail=str(e))

@router.get("/admin/donations", dependencies=[Depends(richiede("pagamenti.gestisci"))])
async def list_donations():
    docs = await db.donations.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return docs

@router.put("/admin/donations/{donation_id}", dependencies=[Depends(richiede("pagamenti.gestisci"))])
async def update_donation(donation_id: str, data: dict, background_tasks: BackgroundTasks):
    allowed = {k: v for k, v in data.items() if k in ("status", "note")}
    if not allowed:
        return {"ok": True}
    current = await db.donations.find_one({"id": donation_id}, {"_id": 0})
    await db.donations.update_one({"id": donation_id}, {"$set": allowed})
    if (
        current
        and allowed.get("status") == "completed"
        and current.get("status") != "completed"
    ):
        email_svc = EmailService()
        background_tasks.add_task(
            email_svc.send_donation_thank_you,
            current.get("email", ""),
            current.get("first_name", ""),
            current.get("amount"),
        )
    return {"ok": True}

@router.delete("/admin/donations/{donation_id}", dependencies=[Depends(richiede("pagamenti.gestisci"))])
async def delete_donation(donation_id: str):
    await db.donations.delete_one({"id": donation_id})
    return {"ok": True}
