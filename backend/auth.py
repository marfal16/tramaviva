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
from permessi import PERMESSI, permessi_di, permessi_sull_evento, ruoli_validi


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
    adesso = datetime.now(timezone.utc)
    return pyjwt.encode({"sub": user_id, "iat": int(adesso.timestamp()),
                         "exp": adesso + timedelta(days=JWT_EXPIRE_DAYS)},
                        JWT_SECRET, algorithm=JWT_ALGORITHM)


def password_cambiata_ora() -> dict:
    """Campo da salvare sull'utente quando cambia la password: gli accessi emessi prima smettono di valere."""
    return {"password_changed_at": int(datetime.now(timezone.utc).timestamp())}


def _token_superato(payload: dict, user: dict) -> bool:
    """True se il token è stato emesso prima dell'ultimo cambio password dell'utente.

    I token senza "iat" (emessi prima di questa regola) valgono finché la password non cambia.
    """
    cambiata = user.get("password_changed_at")
    return bool(cambiata) and int(payload.get("iat") or 0) < int(cambiata)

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
    if _token_superato(payload, user):
        raise HTTPException(status_code=401, detail="Sessione scaduta, effettua di nuovo il login")
    user.pop("password_changed_at", None)
    return user

# ========== STAFF: RUOLI E PERMESSI ==========
# Nell'area admin si entra in due modi:
# - con la vecchia password condivisa (ADMIN_TOKEN), che vale come Amministratore finché non verrà tolta;
# - con l'account da socio (token JWT) di chi ha almeno un ruolo (vedi permessi.py).
# Ogni rotta admin chiede un permesso con `richiede(...)`; le azioni che modificano qualcosa finiscono
# nel registro delle azioni (registra_azione, chiamata da un middleware in server.py).

_STAFF_USER_FIELDS = {"_id": 0, "id": 1, "name": 1, "email": 1, "roles": 1, "password_changed_at": 1}


async def _attore_staff(request: Request, authorization: Optional[str]) -> dict:
    """Chi sta usando l'area admin. 401 se il token manca o non è valido (e il tentativo viene contato)."""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Token mancante")
    await _check_auth_lockout("admin", request)
    token = authorization.split(" ", 1)[1].strip()
    if _admin_token_ok(token):
        attore = {"tipo": "password", "id": None, "nome": "Password condivisa",
                  "ruoli": ["amministratore"], "permessi": set(PERMESSI)}
    else:
        try:
            payload = pyjwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
            user_id = payload.get("sub")
        except pyjwt.ExpiredSignatureError:
            raise HTTPException(status_code=401, detail="Sessione scaduta, effettua di nuovo il login")
        except pyjwt.PyJWTError:
            payload, user_id = {}, None
        user = await db.users.find_one({"id": user_id}, _STAFF_USER_FIELDS) if user_id else None
        if not user:
            await _record_auth_failure("admin", request)
            raise HTTPException(status_code=401, detail="Token non valido")
        if _token_superato(payload, user):
            raise HTTPException(status_code=401, detail="Sessione scaduta, effettua di nuovo il login")
        ruoli = ruoli_validi(user.get("roles"))
        attore = {"tipo": "account", "id": user["id"], "nome": user.get("name") or user.get("email"),
                  "ruoli": ruoli, "permessi": permessi_di(ruoli)}
    request.state.attore = attore
    return attore


def richiede(*permessi: str):
    """Dipendenza per le rotte admin: passa chi ha ALMENO UNO dei permessi indicati.

    Senza permessi (`richiede()`, o `richiede_staff`) basta avere un ruolo qualsiasi.
    Restituisce l'attore: {"tipo", "id", "nome", "ruoli", "permessi"}.
    """
    for p in permessi:
        if p not in PERMESSI:
            raise ValueError(f"Permesso sconosciuto: {p}")

    async def _dipendenza(request: Request, authorization: Optional[str] = Header(default=None)) -> dict:
        attore = await _attore_staff(request, authorization)
        if not attore["ruoli"]:
            raise HTTPException(status_code=403, detail="Il tuo account non ha un ruolo nell'area admin.")
        if permessi and not (attore["permessi"] & set(permessi)):
            raise HTTPException(status_code=403, detail="Non hai il permesso per questa operazione.")
        return attore

    return _dipendenza


richiede_staff = richiede()


async def richiede_accesso(request: Request, authorization: Optional[str] = Header(default=None)) -> dict:
    """Basta un account valido, anche senza ruoli: i permessi si controllano dopo, evento per evento
    (es. i Partner di un evento, che possono essere soci senza ruoli)."""
    return await _attore_staff(request, authorization)


_EVENTO_PER_PERMESSI = {"_id": 0, "id": 1, "category": 1, "partner": 1}


async def evento_per_permessi(event_id: Optional[str]) -> Optional[dict]:
    if not event_id:
        return None
    return await db.events.find_one({"id": event_id}, _EVENTO_PER_PERMESSI)


async def evento_della_prenotazione(signup_id: Optional[str]) -> Optional[dict]:
    s = await db.event_signups.find_one({"id": signup_id}, {"_id": 0, "event_id": 1}) if signup_id else None
    return await evento_per_permessi((s or {}).get("event_id"))


async def puo_su_evento(attore: dict, evento: Optional[dict], permessi) -> bool:
    """True se chi chiede ha uno dei permessi su tutti gli eventi, o su questo evento (da referente o Partner)."""
    if attore["permessi"] & set(permessi):
        return True
    return bool(evento) and bool(permessi_sull_evento(attore, evento) & set(permessi))


def richiede_su_evento(*permessi: str, origine: str = "evento"):
    """Come `richiede`, ma vale anche chi ha quei permessi solo sull'evento della richiesta (referenti e Partner).

    origine="evento": l'evento è il parametro {event_id} dell'indirizzo;
    origine="prenotazione": è l'evento della prenotazione {signup_id}.
    """
    for p in permessi:
        if p not in PERMESSI:
            raise ValueError(f"Permesso sconosciuto: {p}")
    if origine not in ("evento", "prenotazione"):
        raise ValueError(origine)

    async def _dipendenza(request: Request, authorization: Optional[str] = Header(default=None)) -> dict:
        attore = await _attore_staff(request, authorization)
        if attore["permessi"] & set(permessi):
            return attore
        if origine == "evento":
            evento = await evento_per_permessi(request.path_params.get("event_id"))
        else:
            evento = await evento_della_prenotazione(request.path_params.get("signup_id"))
        if not await puo_su_evento(attore, evento, permessi):
            raise HTTPException(status_code=403, detail="Non hai il permesso per questa operazione.")
        return attore

    return _dipendenza


def verifica_permesso(attore: dict, permesso: str) -> None:
    """Per i controlli che dipendono dai dati della richiesta (es. la cancellazione generica)."""
    if permesso not in attore.get("permessi", set()):
        raise HTTPException(status_code=403, detail="Non hai il permesso per questa operazione.")


# ---- Registro delle azioni: chi ha modificato cosa nell'area admin ----
REGISTRO_AZIONI_GIORNI = 730  # dopo 2 anni le voci si cancellano da sole (indice TTL)
_registro_index_ready = False


async def registra_azione(attore: dict, metodo: str, percorso: str, esito: int) -> None:
    global _registro_index_ready
    try:
        if not _registro_index_ready:
            await db.registro_azioni.create_index("at", expireAfterSeconds=REGISTRO_AZIONI_GIORNI * 86400)
            _registro_index_ready = True
        await db.registro_azioni.insert_one({
            "at": datetime.now(timezone.utc),
            "chi_tipo": attore.get("tipo"),
            "chi_id": attore.get("id"),
            "chi_nome": attore.get("nome"),
            "metodo": metodo,
            "percorso": percorso,
            "esito": esito,
        })
    except Exception as e:  # il registro non deve mai far fallire l'operazione
        logger.warning(f"Registro azioni non aggiornato: {e}")


def _optional_user_id(authorization: Optional[str]) -> Optional[str]:
    """Id del socio se la richiesta ha un token valido, altrimenti None (senza errori: la pagina è pubblica)."""
    if not authorization or not authorization.startswith("Bearer "):
        return None
    try:
        return pyjwt.decode(authorization.split(" ", 1)[1].strip(), JWT_SECRET, algorithms=[JWT_ALGORITHM]).get("sub")
    except pyjwt.PyJWTError:
        return None
