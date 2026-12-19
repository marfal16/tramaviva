"""Pagamenti con carta via SumUp: creazione, verifica, webhook e ricontrollo dall'admin."""
import os
import uuid
import httpx
from fastapi import APIRouter, BackgroundTasks, HTTPException, Depends, Request
from pydantic import BaseModel
from typing import Optional
from datetime import datetime, timezone, timedelta
from email_service import EmailService
from core import FRONTEND_URL, _as_utc, db, logger
from auth import richiede

router = APIRouter(prefix="/api")


QUOTA_ASSOCIATIVA = 15.0

EVENTO_PAGA_IN_LOCO = "Da versare direttamente alla struttura"

SUMUP_CHECKOUTS_URL = "https://api.sumup.com/v0.1/checkouts"

# Una donazione con carta iniziata e mai pagata dopo questo tempo si considera abbandonata
SUMUP_ABBANDONO_ORE = 48

class SumUpError(Exception):
    """Errore nel creare un pagamento su SumUp: il messaggio è già adatto all'utente."""

def _sumup_configured() -> bool:
    return bool(os.environ.get("SUMUP_API_KEY") and os.environ.get("SUMUP_MERCHANT_CODE"))

def _sumup_webhook_url(request: Optional[Request]) -> Optional[str]:
    """Indirizzo pubblico a cui SumUp notifica i cambi di stato (solo https: SumUp non accetta altro)."""
    base = (os.environ.get("PUBLIC_API_URL") or (str(request.base_url) if request else "")).rstrip("/")
    if not base.startswith("https://"):
        return None
    return f"{base}/api/payments/sumup-webhook"

async def _sumup_create_checkout(
    amount: float, reference: str, description: str, redirect_url: str, request: Optional[Request] = None
) -> dict:
    """Crea un checkout SumUp e restituisce {id, checkout_url}. Solleva SumUpError se non è possibile."""
    if not _sumup_configured():
        logger.error("SumUp non configurato: mancano SUMUP_API_KEY o SUMUP_MERCHANT_CODE")
        raise SumUpError("Il pagamento con carta non è disponibile in questo momento.")
    amount = round(float(amount or 0), 2)
    if amount <= 0:
        raise SumUpError("Importo da pagare non valido.")
    checkout_data = {
        "merchant_code": os.environ["SUMUP_MERCHANT_CODE"],
        "amount": amount,
        "currency": "EUR",
        "checkout_reference": reference[:90],
        "description": description[:250],
        "redirect_url": redirect_url,
        "hosted_checkout": {"enabled": True},
    }
    webhook = _sumup_webhook_url(request)
    if webhook:
        checkout_data["return_url"] = webhook
    try:
        async with httpx.AsyncClient(timeout=15.0) as client_http:
            r = await client_http.post(
                SUMUP_CHECKOUTS_URL,
                json=checkout_data,
                headers={"Authorization": f"Bearer {os.environ['SUMUP_API_KEY']}", "Content-Type": "application/json"},
            )
    except Exception as exc:
        logger.error(f"SumUp non raggiungibile ({reference}): {exc}")
        raise SumUpError("Il servizio di pagamento non risponde. Riprova tra qualche minuto.")
    if r.status_code not in (200, 201):
        logger.error(f"SumUp ha rifiutato il checkout {reference} ({amount} €): HTTP {r.status_code} {r.text[:500]}")
        raise SumUpError("Il servizio di pagamento ha rifiutato la richiesta. Riprova o scegli il bonifico.")
    rj = r.json()
    if not rj.get("id") or not rj.get("hosted_checkout_url"):
        logger.error(f"Risposta SumUp senza link di pagamento ({reference}): {str(rj)[:500]}")
        raise SumUpError("Il servizio di pagamento non ha restituito il link. Riprova tra qualche minuto.")
    logger.info(f"Checkout SumUp creato: {reference} {amount} € -> {rj['id']}")
    return {"id": rj["id"], "checkout_url": rj["hosted_checkout_url"], "amount": amount}

async def _sumup_checkout_status(checkout_id: Optional[str]) -> Optional[str]:
    """Stato reale di un checkout SumUp (PENDING/PAID/FAILED/EXPIRED), None se non verificabile."""
    api_key = os.environ.get("SUMUP_API_KEY")
    if not api_key or not checkout_id:
        return None
    try:
        async with httpx.AsyncClient(timeout=10.0) as client_http:
            r = await client_http.get(
                f"{SUMUP_CHECKOUTS_URL}/{checkout_id}",
                headers={"Authorization": f"Bearer {api_key}"},
            )
        if r.status_code != 200:
            logger.warning(f"SumUp checkout lookup {checkout_id}: HTTP {r.status_code} {r.text[:300]}")
            return None
        return (r.json().get("status") or "").upper() or None
    except Exception as exc:
        logger.warning(f"SumUp checkout lookup error: {exc}")
        return None

def _event_payment_amount(event_doc: dict, signup: dict) -> float:
    """Quanto va pagato con carta per una prenotazione: contributo × persone confermate + donazione volontaria."""
    total = 0.0
    contributo = float(event_doc.get("contributo") or 0)
    if contributo > 0 and event_doc.get("contributo_note") != EVENTO_PAGA_IN_LOCO:
        total += contributo * (signup.get("num_persone") or 1)
    donazione = float(signup.get("donazione_volontaria") or 0)
    if donazione > 0:
        total += donazione
    return round(total, 2)

_PAYMENT_COLLECTIONS = (
    ("registration", "registrations"),
    ("event_signup", "event_signups"),
    ("donation", "donations"),
)

async def _find_payment_ref(field: str, value: str):
    """Cerca il documento che corrisponde a un pagamento (per id o per sumup_checkout_id)."""
    for kind, name in _PAYMENT_COLLECTIONS:
        coll = db[name]
        d = await coll.find_one({field: value}, {"_id": 0, "pdf_base64": 0})
        if d:
            return kind, d, coll
    return None, None, None

async def _mark_paid(kind: str, doc: dict, coll, background_tasks: Optional[BackgroundTasks]) -> bool:
    """Segna come pagato un documento già verificato su SumUp. True se è cambiato qualcosa."""
    ref_id = doc["id"]
    now_iso = datetime.now(timezone.utc).isoformat()
    if kind == "donation":
        res = await coll.update_one(
            {"id": ref_id, "status": {"$in": ["pending", "non_pagata"]}},
            {"$set": {"status": "completed", "payment_completed_at": now_iso}},
        )
        if res.modified_count:
            args = (doc.get("email", ""), doc.get("first_name", ""), doc.get("amount"))
            if background_tasks is not None:
                background_tasks.add_task(EmailService().send_donation_thank_you, *args)
            else:
                try:
                    await EmailService().send_donation_thank_you(*args)
                except Exception as e:
                    logger.warning(f"Email di ringraziamento non inviata ({ref_id}): {e}")
        changed = bool(res.modified_count)
    else:
        res = await coll.update_one(
            {"id": ref_id, "payment_completed": {"$ne": True}},
            {"$set": {"payment_completed": True, "payment_completed_at": now_iso}},
        )
        if kind == "registration":
            await coll.update_one({"id": ref_id, "status": "pending"}, {"$set": {"status": "completed"}})
        changed = bool(res.modified_count)
    if changed:
        logger.info(f"Pagamento confermato da SumUp: {kind} {ref_id}")
    return changed

async def _check_and_mark(kind: str, doc: dict, coll, background_tasks: Optional[BackgroundTasks]) -> Optional[str]:
    """Chiede a SumUp lo stato del checkout del documento e, se PAID, lo segna pagato. Restituisce lo stato."""
    status = await _sumup_checkout_status(doc.get("sumup_checkout_id"))
    if status == "PAID":
        await _mark_paid(kind, doc, coll, background_tasks)
    return status

class PaymentVerifyRequest(BaseModel):
    ref_id: str

@router.post("/payments/verify")
async def verify_payment(payload: PaymentVerifyRequest, background_tasks: BackgroundTasks):
    """Al ritorno da SumUp: segna come pagato SOLO se SumUp conferma lo stato PAID del checkout."""
    kind, doc, coll = await _find_payment_ref("id", payload.ref_id)
    if not doc:
        raise HTTPException(status_code=404, detail="Riferimento pagamento non trovato")
    already = doc.get("status") == "completed" if kind == "donation" else bool(doc.get("payment_completed"))
    if already and doc.get("sumup_checkout_id"):
        return {"paid": True, "kind": kind, "status": "PAID"}
    status = await _check_and_mark(kind, doc, coll, background_tasks)
    if status != "PAID":
        return {"paid": False, "kind": kind, "status": status or "UNKNOWN"}
    return {"paid": True, "kind": kind, "status": "PAID"}

@router.post("/payments/sumup-webhook")
async def sumup_webhook(request: Request):
    """Notifica di SumUp a ogni cambio di stato di un checkout.

    Il contenuto della notifica non è firmato, quindi non ci si fida: si usa solo l'id del checkout
    e si chiede a SumUp lo stato reale prima di segnare qualcosa come pagato.
    """
    try:
        body = await request.json()
    except Exception:
        body = {}
    checkout_id = str((body or {}).get("id") or "")
    if not checkout_id:
        return {"ok": True}
    kind, doc, coll = await _find_payment_ref("sumup_checkout_id", checkout_id)
    if not doc:
        logger.warning(f"Webhook SumUp per un checkout sconosciuto: {checkout_id}")
        return {"ok": True}
    status = await _check_and_mark(kind, doc, coll, None)
    logger.info(f"Webhook SumUp: {kind} {doc.get('id')} stato {status}")
    return {"ok": True}

class PaymentRequest(BaseModel):
    # L'importo e la descrizione li decide il server: i campi restano per compatibilità con le pagine già aperte.
    registration_id: str
    amount: Optional[float] = None
    email: Optional[str] = None
    description: Optional[str] = None

@router.post("/payments/create-checkout")
async def create_sumup_checkout(payload: PaymentRequest, request: Request):
    """Crea il pagamento con carta per un tesseramento o una prenotazione già salvati."""
    kind, doc, coll = await _find_payment_ref("id", payload.registration_id)
    if not doc or kind == "donation":
        raise HTTPException(status_code=404, detail="Richiesta da pagare non trovata.")
    if doc.get("payment_completed"):
        raise HTTPException(status_code=409, detail="Questo pagamento risulta già completato.")

    if kind == "registration":
        amount = QUOTA_ASSOCIATIVA
        description = f"Quota associativa Trama Viva APS - {doc.get('first_name', '')} {doc.get('last_name', '')}".strip()
    else:
        if doc.get("is_waitlist"):
            raise HTTPException(
                status_code=409,
                detail="Sei in lista d'attesa: pagherai solo quando si libera un posto per te.",
            )
        event_doc = await db.events.find_one({"id": doc.get("event_id")}, {"_id": 0})
        if not event_doc:
            raise HTTPException(status_code=404, detail="Evento non trovato.")
        amount = _event_payment_amount(event_doc, doc)
        if amount <= 0:
            raise HTTPException(status_code=400, detail="Per questa prenotazione non c'è nulla da pagare online.")
        description = f"{event_doc.get('contributo_note') or event_doc.get('title') or doc.get('event_title', '')} — {doc.get('name', '')}"

    if payload.amount is not None and abs(round(payload.amount, 2) - amount) >= 0.01:
        logger.warning(f"Importo dal browser diverso da quello calcolato ({kind} {doc['id']}): {payload.amount} invece di {amount}")

    try:
        checkout = await _sumup_create_checkout(
            amount=amount,
            reference=f"{'tes' if kind == 'registration' else 'evt'}-{doc['id']}-{uuid.uuid4().hex[:6]}",
            description=description,
            redirect_url=f"{FRONTEND_URL}/?paid={doc['id']}",
            request=request,
        )
    except SumUpError as e:
        raise HTTPException(status_code=502, detail=str(e))

    await coll.update_one(
        {"id": doc["id"]},
        {"$set": {"sumup_checkout_id": checkout["id"], "importo_pagamento": checkout["amount"]}},
    )
    return {"id": checkout["id"], "status": "PENDING", "checkout_url": checkout["checkout_url"], "amount": checkout["amount"]}

@router.post("/admin/payments/recheck", dependencies=[Depends(richiede("pagamenti.gestisci"))])
async def admin_recheck_payments(background_tasks: BackgroundTasks):
    """Ricontrolla su SumUp tutti i pagamenti con carta non ancora confermati.

    - pagati su SumUp → segnati come pagati (le donazioni ricevono anche l'email di ringraziamento);
    - donazioni con pagamento fallito, scaduto o mai concluso dopo SUMUP_ABBANDONO_ORE → "non_pagata".
    """
    if not _sumup_configured():
        raise HTTPException(status_code=400, detail="SumUp non è configurato sul server.")
    soglia = datetime.now(timezone.utc) - timedelta(hours=SUMUP_ABBANDONO_ORE)
    out = {"controllati": 0, "pagati": 0, "non_pagati": 0, "non_verificabili": 0}
    queries = {
        "registration": {"payment_completed": {"$ne": True}},
        "event_signup": {"payment_completed": {"$ne": True}},
        "donation": {"status": "pending"},
    }
    for kind, name in _PAYMENT_COLLECTIONS:
        coll = db[name]
        q = {**queries[kind], "sumup_checkout_id": {"$nin": [None, ""]}}
        docs = await coll.find(q, {"_id": 0, "pdf_base64": 0}).sort("created_at", -1).to_list(300)
        for doc in docs:
            out["controllati"] += 1
            status = await _check_and_mark(kind, doc, coll, background_tasks)
            if status == "PAID":
                out["pagati"] += 1
            elif status is None:
                out["non_verificabili"] += 1
            elif kind == "donation":
                created = _as_utc(doc.get("created_at"))
                if status in ("FAILED", "EXPIRED") or (created and created < soglia):
                    await coll.update_one(
                        {"id": doc["id"], "status": "pending"},
                        {"$set": {"status": "non_pagata", "sumup_status": status}},
                    )
                    out["non_pagati"] += 1
    logger.info(f"Ricontrollo pagamenti SumUp: {out}")
    return out
