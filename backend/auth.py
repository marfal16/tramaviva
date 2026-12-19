"""Accessi: password admin, limite ai tentativi, password e token (JWT) dei soci."""
import os
import hashlib
import hmac
import secrets
import jwt as pyjwt
from fastapi import HTTPException, Header, Request
from pydantic import BaseModel, Field, EmailStr
from typing import Optional
from datetime import datetime, timezone, timedelta
from core import PrivacyFields, _client_ip, db, logger


# Nessun valore di riserva: senza ADMIN_TOKEN l'area admin resta chiusa invece di aprirsi con una password nota.
ADMIN_TOKEN = os.environ.get("ADMIN_TOKEN", "")

if not ADMIN_TOKEN:
    logger.critical("ADMIN_TOKEN non impostata: l'area admin è disattivata.")
elif len(ADMIN_TOKEN) < 16:
    logger.warning("ADMIN_TOKEN è più corta di 16 caratteri: usa una password più lunga.")

# Dopo AUTH_MAX_FAILURES password sbagliate dallo stesso indirizzo IP in AUTH_WINDOW_MINUTES minuti,
# quell'indirizzo viene bloccato fino alla fine della finestra. I tentativi stanno in MongoDB (e non in memoria)
# perché su Vercel ogni richiesta può arrivare a un'istanza diversa; un indice TTL li cancella da solo.
AUTH_MAX_FAILURES = 10

AUTH_WINDOW_MINUTES = 15

_auth_index_ready = False

def _auth_key(scope: str, request: Request) -> str:
    return f"{scope}:{_client_ip(request)}"

async def _check_auth_lockout(scope: str, request: Request) -> None:
    since = datetime.now(timezone.utc) - timedelta(minutes=AUTH_WINDOW_MINUTES)
    failures = await db.auth_failures.count_documents({"key": _auth_key(scope, request), "at": {"$gte": since}})
    if failures >= AUTH_MAX_FAILURES:
        raise HTTPException(
            status_code=429,
            detail=f"Troppi tentativi non riusciti. Riprova tra {AUTH_WINDOW_MINUTES} minuti.",
        )

async def _record_auth_failure(scope: str, request: Request) -> None:
    global _auth_index_ready
    if not _auth_index_ready:
        try:
            await db.auth_failures.create_index("at", expireAfterSeconds=AUTH_WINDOW_MINUTES * 60)
        except Exception as e:
            logger.warning(f"Indice dei tentativi di accesso non creato: {e}")
        _auth_index_ready = True
    await db.auth_failures.insert_one({"key": _auth_key(scope, request), "at": datetime.now(timezone.utc)})
    logger.warning(f"Accesso non riuscito ({scope}) da {_client_ip(request)}")

def _admin_token_ok(token: str) -> bool:
    """Confronto a tempo costante: il tempo di risposta non rivela quanti caratteri sono giusti."""
    return bool(ADMIN_TOKEN) and hmac.compare_digest((token or "").encode(), ADMIN_TOKEN.encode())

JWT_SECRET = os.environ.get("JWT_SECRET", "tramaviva-secret-CHANGE-IN-PRODUCTION")

if JWT_SECRET == "tramaviva-secret-CHANGE-IN-PRODUCTION":
    logger.critical("JWT_SECRET non impostata: i login dei soci usano una chiave pubblica e falsificabile.")

JWT_ALGORITHM = "HS256"

JWT_EXPIRE_DAYS = 7

class SocioCreate(PrivacyFields):
    email: EmailStr
    password: str = Field(min_length=8)
    name: str

class SocioLogin(BaseModel):
    email: EmailStr
    password: str

class SocioUpdate(BaseModel):
    name: Optional[str] = None
    bio: Optional[str] = None

class PasswordChange(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8)

class PasswordResetRequest(BaseModel):
    email: EmailStr

class PasswordReset(BaseModel):
    token: str
    new_password: str = Field(min_length=8)

class AvatarUpload(BaseModel):
    image_data: str  # base64 dataURL

def _hash_password(password: str) -> str:
    salt = secrets.token_hex(32)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 260000)
    return f"pbkdf2:sha256:260000:{salt}:{dk.hex()}"

def _verify_password(plain: str, stored: str) -> bool:
    try:
        _, algo, iters, salt, key = stored.split(":")
        dk = hashlib.pbkdf2_hmac(algo, plain.encode(), salt.encode(), int(iters))
        return secrets.compare_digest(dk.hex(), key)
    except Exception:
        return False

def _create_access_token(user_id: str) -> str:
    expire = datetime.now(timezone.utc) + timedelta(days=JWT_EXPIRE_DAYS)
    return pyjwt.encode({"sub": user_id, "exp": expire}, JWT_SECRET, algorithm=JWT_ALGORITHM)

async def require_socio(authorization: Optional[str] = Header(default=None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Accesso riservato ai soci")
    token = authorization.split(" ", 1)[1].strip()
    try:
        payload = pyjwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        user_id = payload.get("sub")
        if not user_id:
            raise HTTPException(status_code=401, detail="Token non valido")
    except pyjwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Sessione scaduta, effettua di nuovo il login")
    except pyjwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Token non valido")
    user = await db.users.find_one({"id": user_id}, {"_id": 0, "password_hash": 0, "avatar_data": 0})
    if not user:
        raise HTTPException(status_code=401, detail="Utente non trovato")
    return user

async def require_admin(request: Request, authorization: Optional[str] = Header(default=None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Token mancante")
    await _check_auth_lockout("admin", request)
    token = authorization.split(" ", 1)[1].strip()
    if not _admin_token_ok(token):
        await _record_auth_failure("admin", request)
        raise HTTPException(status_code=401, detail="Token non valido")
    return True

def _optional_user_id(authorization: Optional[str]) -> Optional[str]:
    """Id del socio se la richiesta ha un token valido, altrimenti None (senza errori: la pagina è pubblica)."""
    if not authorization or not authorization.startswith("Bearer "):
        return None
    try:
        return pyjwt.decode(authorization.split(" ", 1)[1].strip(), JWT_SECRET, algorithms=[JWT_ALGORITHM]).get("sub")
    except pyjwt.PyJWTError:
        return None
