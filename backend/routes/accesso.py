"""Accesso: login admin, registrazione e login dei soci, recupero password."""
import re
import uuid
from fastapi import APIRouter, HTTPException, Depends, Request
from datetime import datetime, timezone, timedelta
from email_service import EmailService
from auth import PasswordReset, PasswordResetRequest, SocioCreate, SocioLogin, _admin_token_ok, _check_auth_lockout, _create_access_token, _hash_password, _record_auth_failure, _verify_password, password_cambiata_ora
from core import FRONTEND_URL, _stamp_privacy, db, logger, verify_recaptcha
from permessi import AMMINISTRATORE_INIZIALE

router = APIRouter(prefix="/api")


@router.post("/admin/login")
async def admin_login(payload: dict, request: Request):
    await _check_auth_lockout("admin", request)
    token = (payload or {}).get("token", "")
    if not isinstance(token, str) or not _admin_token_ok(token):
        await _record_auth_failure("admin", request)
        raise HTTPException(status_code=401, detail="Password non valida")
    return {"ok": True}

@router.post("/auth/register", dependencies=[Depends(verify_recaptcha("register"))])
async def socio_register(payload: SocioCreate):
    _stamp_privacy(payload)
    email = payload.email.lower().strip()
    member = await db.members.find_one({"email": re.compile(f"^{re.escape(email)}$", re.IGNORECASE)})
    if not member:
        raise HTTPException(status_code=403, detail="Email non trovata nel registro soci. Contatta l'associazione per diventare socio.")
    existing = await db.users.find_one({"email": email})
    if existing:
        raise HTTPException(status_code=409, detail="Esiste già un account con questa email.")
    user_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    await db.users.insert_one({
        "id": user_id,
        "email": email,
        "name": payload.name.strip(),
        "password_hash": _hash_password(payload.password),
        "bio": None,
        "has_avatar": False,
        "created_at": now,
        "privacy_accepted": True,
        "privacy_version": payload.privacy_version,
        "privacy_accepted_at": payload.privacy_accepted_at,
    })
    token = _create_access_token(user_id)
    return {"token": token, "user": {"id": user_id, "email": email, "name": payload.name.strip(), "bio": None, "has_avatar": False}}

@router.post("/auth/login", dependencies=[Depends(verify_recaptcha("login"))])
async def socio_login(payload: SocioLogin, request: Request):
    await _check_auth_lockout("socio", request)
    email = payload.email.lower().strip()
    user = await db.users.find_one({"email": email})
    if not user or not _verify_password(payload.password, user.get("password_hash", "")):
        await _record_auth_failure("socio", request)
        raise HTTPException(status_code=401, detail="Email o password non corretti.")
    token = _create_access_token(user["id"])
    return {"token": token, "user": {"id": user["id"], "email": user["email"], "name": user["name"], "bio": user.get("bio"), "has_avatar": user.get("has_avatar", False)}}

@router.post("/auth/forgot-password", dependencies=[Depends(verify_recaptcha("forgot_password"))])
async def socio_forgot_password(payload: PasswordResetRequest):
    email = payload.email.lower().strip()
    user = await db.users.find_one({"email": email})
    if user:
        token = str(uuid.uuid4())
        expires_at = datetime.now(timezone.utc) + timedelta(minutes=30)
        await db.password_reset_tokens.delete_many({"user_id": user["id"]})
        await db.password_reset_tokens.insert_one({
            "token": token, "user_id": user["id"], "email": email, "expires_at": expires_at,
        })
        reset_url = f"{FRONTEND_URL}/reset-password/{token}"
        try:
            email_svc = EmailService()
            await email_svc.send_password_reset(email, user.get("name", ""), reset_url)
        except Exception as e:
            logger.error(f"Errore invio email reset: {e}")
    return {"ok": True}

@router.post("/auth/reset-password")
async def socio_reset_password(payload: PasswordReset):
    record = await db.password_reset_tokens.find_one({"token": payload.token})
    if not record:
        raise HTTPException(status_code=400, detail="Link non valido o già utilizzato.")
    expires = record["expires_at"]
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    if datetime.now(timezone.utc) > expires:
        raise HTTPException(status_code=400, detail="Link scaduto. Richiedine uno nuovo.")
    aggiornamento = {"$set": {"password_hash": _hash_password(payload.new_password),
                              "email_verificata_at": datetime.now(timezone.utc).isoformat(),
                              **password_cambiata_ora()}}
    if AMMINISTRATORE_INIZIALE and (record.get("email") or "").lower() == AMMINISTRATORE_INIZIALE:
        aggiornamento["$addToSet"] = {"roles": "amministratore"}
        logger.warning(f"{AMMINISTRATORE_INIZIALE} ha completato il recupero password: ora è Amministratore")
    await db.users.update_one({"id": record["user_id"]}, aggiornamento)
    await db.password_reset_tokens.delete_one({"token": payload.token})
    return {"ok": True}
