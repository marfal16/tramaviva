"""Registro soci: iscrizioni, tessere, PDF, schede dei soci e loro dati."""
import re
import uuid
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel
from typing import Optional
from datetime import datetime, timezone
from pdf_service import PDFService
from email_service import EmailService
from auth import richiede
from core import db, logger
from schemas import Member, MemberCreate, MemberUpdate, PaymentStatusUpdate

router = APIRouter(prefix="/api")


@router.get("/admin/memberships", dependencies=[Depends(richiede("soci.leggi", "soci.gestisci"))])
async def admin_memberships():
    docs = await db.memberships.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    member_emails = await _get_member_emails()
    for d in docs:
        d["is_member"] = (d.get("email") or "").lower() in member_emails
    return docs

class AdminRegistrationCreate(BaseModel):
    first_name: str
    last_name: str
    email: str
    phone: Optional[str] = ""
    tessera_number: Optional[str] = None
    data_nascita: Optional[str] = ""
    codice_fiscale: Optional[str] = ""
    indirizzo: Optional[str] = ""
    comune: Optional[str] = ""
    cap: Optional[str] = ""
    note: Optional[str] = None

@router.post("/admin/registrations", dependencies=[Depends(richiede("soci.gestisci"))])
async def admin_create_registration(payload: AdminRegistrationCreate):
    reg = {
        "id": str(uuid.uuid4()),
        "first_name": payload.first_name.strip(),
        "last_name": payload.last_name.strip(),
        "email": payload.email.lower().strip(),
        "phone": payload.phone or "",
        "cellulare": payload.phone or "",
        "tessera_number": payload.tessera_number.strip() if payload.tessera_number else None,
        "data_nascita": payload.data_nascita or "",
        "codice_fiscale": payload.codice_fiscale or "",
        "indirizzo": payload.indirizzo or "",
        "comune": payload.comune or "",
        "cap": payload.cap or "",
        "documento_tipo": "CI",
        "consenso_privacy": True,
        "consenso_dati": True,
        "consenso_comunicazioni": False,
        "consenso_pubblico": False,
        "status": "pending",
        "payment_completed": True,
        "document_downloaded": False,
        "is_manual": True,
        "note": payload.note,
        "created_at": datetime.now(timezone.utc),
    }
    await db.registrations.insert_one(reg)
    reg.pop("_id", None)
    return reg

@router.get("/admin/registrations", dependencies=[Depends(richiede("soci.gestisci"))])
async def admin_get_registrations():
    docs = await db.registrations.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    member_emails = await _get_member_emails()
    for doc in docs:
        doc.pop("pdf_base64", None)
        doc["is_member"] = (doc.get("email") or "").lower() in member_emails
    return docs

class TesseraAssign(BaseModel):
    tessera_number: str

@router.patch("/admin/registrations/{registration_id}/tessera", dependencies=[Depends(richiede("soci.gestisci"))])
async def assign_registration_tessera(registration_id: str, payload: TesseraAssign):
    num = payload.tessera_number.strip()
    reg = await db.registrations.find_one({"id": registration_id}, {"_id": 0, "email": 1})
    if not reg:
        raise HTTPException(status_code=404, detail="Richiesta non trovata")
    await _raise_if_tessera_taken(num, reg.get("email"))
    synced = await _set_tessera_everywhere(reg.get("email"), num)
    return {"ok": True, "member_updated": synced["members"] > 0}

async def _raise_if_tessera_taken(num: str, own_email: Optional[str]):
    """409 se il numero è di un'altra persona; la stessa persona (stessa email) in soci/iscrizioni non è un conflitto."""
    own = (own_email or "").strip().lower()
    for kind, coll in (("member", db.members), ("registration", db.registrations)):
        async for d in coll.find({"tessera_number": num}, {"_id": 0, "first_name": 1, "last_name": 1, "email": 1}):
            if (d.get("email") or "").strip().lower() == own:
                continue
            name = f"{d.get('first_name', '')} {d.get('last_name', '')}".strip()
            if kind == "member":
                raise HTTPException(status_code=409, detail=f"Il numero #{num} è già assegnato al socio {name}. Consulta i numeri disponibili nella sezione Soci tesserati.")
            raise HTTPException(status_code=409, detail=f"Il numero #{num} è già riservato a {name}.")

async def _set_tessera_everywhere(email: Optional[str], num: Optional[str]) -> dict:
    """Il numero tessera vive in members (letto dall'area soci) e in registrations: va scritto in entrambe."""
    rx = re.compile(f"^{re.escape((email or '').strip())}$", re.IGNORECASE)
    m = await db.members.update_many({"email": rx}, {"$set": {"tessera_number": num}})
    r = await db.registrations.update_many(
        {"email": rx, "status": {"$ne": "archived"}}, {"$set": {"tessera_number": num}}
    )
    return {"members": m.matched_count, "registrations": r.matched_count}

@router.post("/admin/members/sync-tessere", dependencies=[Depends(richiede("soci.gestisci"))])
async def admin_sync_tessere():
    """Riallinea i numeri tessera già salvati in modo incoerente: la tessera del socio (members) prevale, se manca si prende da registrations."""
    members = await db.members.find({}, {"_id": 0}).to_list(10000)
    members_fixed, registrations_fixed, conflicts = 0, 0, []
    for m in members:
        email = (m.get("email") or "").strip()
        if not email:
            continue
        rx = re.compile(f"^{re.escape(email)}$", re.IGNORECASE)
        mine = (m.get("tessera_number") or "").strip()
        if not mine:
            reg = await db.registrations.find_one(
                {"email": rx, "status": {"$ne": "archived"}, "tessera_number": {"$exists": True, "$nin": [None, ""]}},
                {"_id": 0, "tessera_number": 1},
            )
            if not reg:
                continue
            candidate = str(reg["tessera_number"]).strip()
            try:
                await _raise_if_tessera_taken(candidate, email)
            except HTTPException as e:
                conflicts.append(f"{m.get('first_name', '')} {m.get('last_name', '')}: {e.detail}".strip())
                continue
            await db.members.update_one({"id": m["id"]}, {"$set": {"tessera_number": candidate}})
            members_fixed += 1
            mine = candidate
        res = await db.registrations.update_many(
            {"email": rx, "status": {"$ne": "archived"}, "tessera_number": {"$ne": mine}},
            {"$set": {"tessera_number": mine}},
        )
        registrations_fixed += res.modified_count
    return {"members_fixed": members_fixed, "registrations_fixed": registrations_fixed, "conflicts": conflicts}

@router.patch("/admin/registrations/{registration_id}/payment-status", dependencies=[Depends(richiede("soci.gestisci", "pagamenti.gestisci"))])
async def admin_update_payment_status(registration_id: str, payload: PaymentStatusUpdate):
    res = await db.registrations.update_one(
        {"id": registration_id},
        {"$set": {"payment_completed": payload.payment_completed}}
    )
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Registrazione non trovata")
    return {"ok": True}

# AGGIUNTO: Endpoint fondamentale per scaricare il PDF compilato dall'Admin
@router.get("/admin/registrations/{registration_id}/pdf", dependencies=[Depends(richiede("soci.gestisci"))])
async def admin_download_pdf(registration_id: str):
    try:
        registration = await db.registrations.find_one(
            {"id": registration_id},
            {"_id": 0, "pdf_base64": 0}
        )
        if not registration:
            raise HTTPException(status_code=404, detail="Registrazione non trovata")

        if "consenso_telefono" not in registration:
            original = await db.registrations.find_one({"id": registration_id}, {"_id": 0, "pdf_base64": 1})
            registration.update(await _store_recovered_consents(registration_id, (original or {}).get("pdf_base64")))

        # Rigenera il PDF al volo così ogni download usa le impostazioni correnti
        pdf_base64 = PDFService.generate_pdf_from_registration(registration)
        if not pdf_base64:
            raise HTTPException(status_code=500, detail="Errore nella generazione del PDF")

        await db.registrations.update_one(
            {"id": registration_id},
            {"$set": {"document_downloaded": True, "document_downloaded_at": datetime.now(timezone.utc).isoformat()}}
        )
        return {
            "pdf_base64": pdf_base64,
            "filename": f"iscrizione_{registration['first_name']}_{registration['last_name']}_{registration_id[:8]}.pdf"
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Errore nel download PDF: {e}")
        raise HTTPException(status_code=400, detail=str(e))

@router.post("/admin/registrations/{registration_id}/resend-confirmation", dependencies=[Depends(richiede("soci.gestisci"))])
async def admin_resend_confirmation(registration_id: str):
    try:
        reg = await db.registrations.find_one({"id": registration_id}, {"_id": 0})
        if not reg:
            # l'id può essere anche di un socio senza modulo di iscrizione online
            reg = await db.members.find_one({"id": registration_id}, {"_id": 0})
        if not reg:
            raise HTTPException(status_code=404, detail="Registrazione non trovata")
        email_svc = EmailService()
        await email_svc.send_registration_confirmation(
            email=reg["email"],
            first_name=reg.get("first_name", ""),
            registration_id=registration_id,
        )
        return {"ok": True, "message": "Email di conferma reinviata."}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Errore reinvio email: {e}")
        raise HTTPException(status_code=500, detail=str(e))

async def _wipe_registration(reg: dict):
    """Cancella i dati sensibili di un'iscrizione e il PDF; restano solo i dati principali e il numero tessera."""
    cleaned = {
        "id": reg["id"],
        "first_name": reg.get("first_name", ""),
        "last_name": reg.get("last_name", ""),
        "email": reg.get("email", ""),
        "phone": reg.get("phone", ""),
        "referral": reg.get("referral"),
        "tessera_number": reg.get("tessera_number"),
        "promoted_to_member_at": reg.get("promoted_to_member_at"),
        "status": "archived",
        "created_at": reg.get("created_at"),
        "document_downloaded": True,
        "document_deleted_at": datetime.now(timezone.utc).isoformat(),
        "completed_migrated": True,
    }
    await db.registrations.replace_one({"id": reg["id"]}, cleaned)

# AGGIUNTO: Endpoint per approvare ufficialmente e tesserare l'utente inserendolo in "members"
@router.post("/admin/registrations/{registration_id}/approve", dependencies=[Depends(richiede("soci.gestisci"))])
async def admin_approve_registration(registration_id: str):
    try:
        registration = await db.registrations.find_one({"id": registration_id}, {"_id": 0})
        if not registration:
            raise HTTPException(status_code=404, detail="Registrazione non trovata")
        
        tessera_num = registration.get("tessera_number")
        if tessera_num:
            conflict = await db.members.find_one({"tessera_number": tessera_num}, {"_id": 0, "first_name": 1, "last_name": 1})
            if conflict:
                name = f"{conflict.get('first_name', '')} {conflict.get('last_name', '')}".strip()
                raise HTTPException(status_code=409, detail=f"Il numero tessera #{tessera_num} è già assegnato a {name}. Aggiorna il numero prima di approvare.")
        member = Member(
            first_name=registration["first_name"],
            last_name=registration["last_name"],
            email=registration["email"].lower(),
            phone=registration.get("phone"),
            tessera_number=tessera_num,
            notes=f"Iscritto via Form Iscrizione Soci. Tipo: {registration.get('referral', 'Non specificato')}"
        )
        member_doc = member.model_dump()
        member_doc["joined_at"] = member_doc["joined_at"].isoformat()
        
        await db.members.insert_one(member_doc)
        await db.registrations.update_one(
            {"id": registration_id},
            {"$set": {"status": "approved", "promoted_to_member_at": datetime.now(timezone.utc).isoformat()}}
        )
        return {"ok": True, "message": f"Socio {member.first_name} creato correttamente."}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Errore nell'approvazione: {e}")
        raise HTTPException(status_code=400, detail=str(e))

async def _get_member_emails() -> set:
    try:
        cursor = db.members.find({}, {"email": 1, "_id": 0})
        docs = await cursor.to_list(10000)
        return {(d.get("email") or "").lower() for d in docs if d.get("email")}
    except:
        return set()

async def _store_recovered_consents(registration_id: str, pdf_base64: Optional[str]) -> dict:
    """Le iscrizioni vecchie non hanno salvato i consensi telefono/chat: si rileggono dal PDF originale e si salvano."""
    consents = (
        PDFService.read_consents(pdf_base64)
        if pdf_base64
        else {"consenso_telefono": None, "consenso_chat": None}
    )
    await db.registrations.update_one({"id": registration_id}, {"$set": consents})
    return consents

_RECORD_REG_FIELDS = (
    "data_nascita", "luogo_nascita", "codice_fiscale", "cittadinanza", "cellulare",
    "indirizzo", "comune", "provincia", "cap",
    "documento_tipo", "documento_numero", "documento_rilasciato", "documento_data",
    "is_minorenne", "genitore_nome", "genitore_cognome", "genitore_luogo_nascita",
    "genitore_data_nascita", "genitore_codice_fiscale", "genitore_telefono",
    "genitore_documento_tipo", "genitore_documento_numero",
    "consenso_comunicazioni", "consenso_pubblico", "consenso_telefono", "consenso_chat",
    "consenso_privacy", "consenso_dati", "metodo_pagamento", "payment_completed", "referral",
)

def _member_record(m: Optional[dict], r: Optional[dict]) -> dict:
    """Riga completa di un socio: dati principali dal socio, dati del modulo dall'iscrizione (se ancora presenti)."""
    m, r = m or {}, r or {}
    row = {
        "tessera_number": m.get("tessera_number") or r.get("tessera_number") or "",
        "first_name": m.get("first_name") or r.get("first_name") or "",
        "last_name": m.get("last_name") or r.get("last_name") or "",
        "email": m.get("email") or r.get("email") or "",
        "phone": r.get("phone") or m.get("phone") or "",
        "is_fondatore": bool(m.get("is_fondatore")),
        "joined_at": m.get("joined_at") or r.get("promoted_to_member_at") or "",
        "created_at": r.get("created_at") or "",
        "notes": m.get("notes") or "",
        "has_registration_data": bool(r.get("codice_fiscale")),
    }
    for f in _RECORD_REG_FIELDS:
        row[f] = r.get(f)
    return row

def _reg_rank(r: dict):
    return (0 if r.get("status") == "archived" else 1, 1 if r.get("status") == "approved" else 0, str(r.get("created_at") or ""))

@router.get("/admin/members/{member_id}/record", dependencies=[Depends(richiede("soci.gestisci"))])
async def admin_member_record(member_id: str):
    """Tutti i dati di un socio (anagrafica + modulo di iscrizione, se non ancora cancellato) per copiarli nel proprio Excel."""
    m = await db.members.find_one({"id": member_id}, {"_id": 0})
    if not m:
        raise HTTPException(status_code=404, detail="Socio non trovato")
    regs = []
    email = (m.get("email") or "").strip()
    if email:
        rx = re.compile(f"^{re.escape(email)}$", re.IGNORECASE)
        regs = await db.registrations.find({"email": rx}, {"_id": 0, "pdf_base64": 0}).to_list(100)
    reg = max(regs, key=_reg_rank) if regs else None
    if reg and reg.get("status") != "archived" and "consenso_telefono" not in reg:
        original = await db.registrations.find_one({"id": reg["id"]}, {"_id": 0, "pdf_base64": 1})
        reg.update(await _store_recovered_consents(reg["id"], (original or {}).get("pdf_base64")))
    return {"row": _member_record(m, reg)}

async def _migrate_archived_registrations():
    """Chi era già archiviato (dati sensibili cancellati) risulta con la pratica completa al 100%."""
    now_iso = datetime.now(timezone.utc).isoformat()
    async for reg in db.registrations.find(
        {"status": "archived", "completed_migrated": {"$ne": True}},
        {"_id": 0, "id": 1, "email": 1, "document_deleted_at": 1},
    ):
        email = (reg.get("email") or "").strip()
        if email:
            rx = re.compile(f"^{re.escape(email)}$", re.IGNORECASE)
            await db.members.update_many(
                {"email": rx, "completed": {"$ne": True}},
                {"$set": {
                    "checklist.visionato": True,
                    "checklist.tessera": True,
                    "checklist.pdf_scaricato": True,
                    "checklist.stampato": True,
                    "checklist.dati_cancellati": True,
                    "completed": True,
                    "completed_at": reg.get("document_deleted_at") or now_iso,
                }},
            )
        await db.registrations.update_one({"id": reg["id"]}, {"$set": {"completed_migrated": True}})

@router.get("/admin/members", dependencies=[Depends(richiede("soci.leggi", "soci.gestisci"))])
async def admin_get_members():
    try:
        await _migrate_archived_registrations()
    except Exception as e:
        logger.warning(f"Migrazione soci archiviati non riuscita: {e}")
    docs = await db.members.find({}, {"_id": 0}).sort("joined_at", -1).to_list(10000)
    return docs

_CHECKLIST_REQUIRED = {
    "visionato": "Visionato",
    "tessera": "Tessera assegnata",
    "pdf_scaricato": "PDF scaricato",
    "stampato": "Stampato",
}

class ChecklistUpdate(BaseModel):
    visionato: Optional[bool] = None
    tessera: Optional[bool] = None
    pdf_scaricato: Optional[bool] = None
    stampato: Optional[bool] = None
    modulo_firmato: Optional[bool] = None

@router.patch("/admin/members/{member_id}/checklist", dependencies=[Depends(richiede("soci.gestisci"))])
async def admin_update_member_checklist(member_id: str, payload: ChecklistUpdate):
    changes = {k: v for k, v in payload.model_dump().items() if v is not None}
    if not changes:
        raise HTTPException(status_code=400, detail="Niente da aggiornare")
    member = await db.members.find_one({"id": member_id}, {"_id": 0, "completed": 1})
    if member is None:
        raise HTTPException(status_code=404, detail="Socio non trovato")
    if member.get("completed") and any(k in _CHECKLIST_REQUIRED for k in changes):
        raise HTTPException(status_code=400, detail="Pratica già completata: si può modificare solo il modulo firmato.")
    await db.members.update_one({"id": member_id}, {"$set": {f"checklist.{k}": v for k, v in changes.items()}})
    return {"ok": True}

class CompleteMember(BaseModel):
    confirm_no_registration: bool = False

@router.post("/admin/members/{member_id}/complete", dependencies=[Depends(richiede("soci.gestisci"))])
async def admin_complete_member(member_id: str, payload: CompleteMember):
    """Pratica al 100%: cancella i dati sensibili dell'iscrizione e sposta il socio in 'Tesseramento completato'."""
    member = await db.members.find_one({"id": member_id}, {"_id": 0})
    if not member:
        raise HTTPException(status_code=404, detail="Socio non trovato")
    if member.get("completed"):
        return {"ok": True, "already_completed": True, "wiped": 0}
    checklist = member.get("checklist") or {}
    missing = [label for key, label in _CHECKLIST_REQUIRED.items() if not checklist.get(key)]
    if missing:
        raise HTTPException(status_code=400, detail="Prima di completare spunta: " + ", ".join(missing))

    regs = []
    email = (member.get("email") or "").strip()
    if email:
        rx = re.compile(f"^{re.escape(email)}$", re.IGNORECASE)
        regs = await db.registrations.find({"email": rx}, {"_id": 0, "pdf_base64": 0}).to_list(100)
    if not regs and not payload.confirm_no_registration:
        return {"ok": False, "needs_confirmation": True, "reason": "registration_not_found"}

    live = [r for r in regs if r.get("status") != "archived"]
    for reg in live:
        await _wipe_registration(reg)
    await db.members.update_one(
        {"id": member_id},
        {"$set": {
            "checklist.dati_cancellati": True,
            "completed": True,
            "completed_at": datetime.now(timezone.utc).isoformat(),
        }},
    )
    return {"ok": True, "wiped": len(live)}

@router.delete("/admin/members/{member_id}/purge", dependencies=[Depends(richiede("soci.gestisci"))])
async def admin_purge_member(member_id: str):
    """Elimina il socio e le sue iscrizioni (stessa email)."""
    member = await db.members.find_one({"id": member_id}, {"_id": 0, "email": 1})
    if member is None:
        raise HTTPException(status_code=404, detail="Socio non trovato")
    deleted = 0
    email = (member.get("email") or "").strip()
    if email:
        rx = re.compile(f"^{re.escape(email)}$", re.IGNORECASE)
        deleted = (await db.registrations.delete_many({"email": rx})).deleted_count
    await db.members.delete_one({"id": member_id})
    return {"ok": True, "registrations_deleted": deleted}

@router.post("/admin/members", response_model=Member, dependencies=[Depends(richiede("soci.gestisci"))])
async def admin_create_member(payload: MemberCreate):
    email = payload.email.lower()
    existing = await db.members.find_one({"email": email})
    if existing:
        raise HTTPException(status_code=409, detail="Esiste già un socio con questa email")
    tessera = (payload.tessera_number or "").strip()
    if tessera:
        await _raise_if_tessera_taken(tessera, email)
    obj = Member(**{**payload.model_dump(), "email": email})
    doc = obj.model_dump()
    doc["joined_at"] = doc["joined_at"].isoformat()
    await db.members.insert_one(doc)
    if tessera:
        await _set_tessera_everywhere(email, tessera)
    return obj

@router.put("/admin/members/{member_id}", response_model=Member, dependencies=[Depends(richiede("soci.gestisci"))])
async def admin_update_member(member_id: str, payload: MemberUpdate):
    update = {k: v for k, v in payload.model_dump().items() if v is not None}
    if "email" in update:
        update["email"] = update["email"].lower()
    if not update:
        raise HTTPException(status_code=400, detail="Niente da aggiornare")
    current = await db.members.find_one({"id": member_id}, {"_id": 0, "email": 1})
    if current is None:
        raise HTTPException(status_code=404, detail="Socio non trovato")
    if "tessera_number" in update:
        num = (update["tessera_number"] or "").strip()
        if num:
            await _raise_if_tessera_taken(num, current.get("email"))
        update["tessera_number"] = num or None
    await db.members.update_one({"id": member_id}, {"$set": update})
    if "tessera_number" in update:
        await _set_tessera_everywhere(update.get("email") or current.get("email"), update["tessera_number"])
    doc = await db.members.find_one({"id": member_id}, {"_id": 0})
    return doc

@router.post("/admin/members/from-request/{request_id}", response_model=Member, dependencies=[Depends(richiede("soci.gestisci"))])
async def admin_member_from_request(request_id: str, body: Optional[dict] = None):
    req = await db.memberships.find_one({"id": request_id}, {"_id": 0})
    if not req:
        raise HTTPException(status_code=404, detail="Richiesta non trovata")
    email = (req.get("email") or "").lower()
    existing = await db.members.find_one({"email": email})
    if existing:
        raise HTTPException(status_code=409, detail="Già nel registro tesserati")
    member = Member(
        first_name=req.get("first_name", ""),
        last_name=req.get("last_name", ""),
        email=email,
        phone=req.get("phone"),
        tessera_number=(body or {}).get("tessera_number") if body else None,
        notes=req.get("motivation"),
    )
    doc = member.model_dump()
    doc["joined_at"] = doc["joined_at"].isoformat()
    await db.members.insert_one(doc)
    return member
