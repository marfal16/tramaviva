"""Area soci: profilo, avatar, prenotazioni, recensioni, voti, proposte e missioni del socio."""
import base64
import re
from fastapi import APIRouter, HTTPException, Depends, Response
from datetime import datetime, timezone
from email_service import EmailService
from auth import AvatarUpload, PasswordChange, SocioUpdate, _create_access_token, _hash_password, _verify_password, password_cambiata_ora, require_socio
from permessi import permessi_di, ruoli_validi
from core import _upload_to_cloudinary, db, logger

router = APIRouter(prefix="/api")


@router.get("/auth/me")
async def socio_me(user=Depends(require_socio)):
    # ruoli e permessi nell'area admin (vuoti per chi non fa parte dello staff)
    ruoli = ruoli_validi(user.pop("roles", None))
    return {**user, "ruoli": ruoli, "permessi": sorted(permessi_di(ruoli))}

@router.put("/auth/me")
async def socio_update_profile(payload: SocioUpdate, user=Depends(require_socio)):
    update = {}
    if payload.name is not None:
        update["name"] = payload.name.strip()
    if payload.bio is not None:
        update["bio"] = payload.bio.strip() or None
    if update:
        await db.users.update_one({"id": user["id"]}, {"$set": update})
    updated = await db.users.find_one({"id": user["id"]}, {"_id": 0, "password_hash": 0, "avatar_data": 0})
    return updated

@router.post("/auth/me/change-password")
async def socio_change_password(payload: PasswordChange, user=Depends(require_socio)):
    full_user = await db.users.find_one({"id": user["id"]})
    if not _verify_password(payload.current_password, full_user.get("password_hash", "")):
        raise HTTPException(status_code=400, detail="Password attuale non corretta.")
    await db.users.update_one({"id": user["id"]}, {"$set": {"password_hash": _hash_password(payload.new_password),
                                                             **password_cambiata_ora()}})
    # Gli altri accessi scadono; a chi ha cambiato la password diamo subito un accesso nuovo.
    return {"ok": True, "token": _create_access_token(user["id"])}

@router.post("/auth/me/avatar")
async def socio_upload_avatar(payload: AvatarUpload, user=Depends(require_socio)):
    if not payload.image_data.startswith("data:image/"):
        raise HTTPException(status_code=400, detail="Formato immagine non valido.")
    avatar_url = await _upload_to_cloudinary(payload.image_data, folder="tramaviva/avatars")
    if avatar_url:
        await db.users.update_one({"id": user["id"]}, {"$set": {"avatar_url": avatar_url, "has_avatar": True}, "$unset": {"avatar_data": ""}})
    else:
        await db.users.update_one({"id": user["id"]}, {"$set": {"avatar_data": payload.image_data, "has_avatar": True}})
    return {"ok": True, "avatar_url": avatar_url}

@router.get("/users/{user_id}/avatar")
async def get_user_avatar(user_id: str):
    from fastapi.responses import RedirectResponse
    user = await db.users.find_one({"id": user_id}, {"avatar_data": 1, "avatar_url": 1, "_id": 0})
    if not user:
        raise HTTPException(status_code=404, detail="Avatar non trovato")
    if user.get("avatar_url"):
        return RedirectResponse(url=user["avatar_url"], status_code=302)
    if not user.get("avatar_data"):
        raise HTTPException(status_code=404, detail="Avatar non trovato")
    data_url = user["avatar_data"]
    if "," in data_url:
        header, b64 = data_url.split(",", 1)
        content_type = header.split(":")[1].split(";")[0] if ":" in header else "image/jpeg"
    else:
        b64, content_type = data_url, "image/jpeg"
    return Response(content=base64.b64decode(b64), media_type=content_type)

@router.get("/auth/me/events")
async def socio_my_events(user=Depends(require_socio)):
    member = await db.members.find_one({"email": re.compile(f"^{re.escape(user['email'])}$", re.IGNORECASE)})
    is_fondatore = (member.get("is_fondatore", False) or not member.get("tessera_number")) if member else False
    if is_fondatore:
        # I fondatori partecipano a tutto: eventi in programma e passati (l'area soci li divide)
        events = await db.events.find(
            {"is_draft": {"$ne": True}},
            {"_id": 0, "id": 1, "title": 1, "date": 1, "location": 1, "category": 1, "emoji": 1, "slug": 1}
        ).sort("date", -1).to_list(500)
        return {"is_fondatore": True, "events": events, "signups": []}
    email_regex = re.compile(f"^{re.escape(user['email'])}$", re.IGNORECASE)
    # Prenotazioni dove l'utente è il registrante principale
    signups_main = await db.event_signups.find(
        {"email": email_regex},
        {"_id": 0, "id": 1, "event_id": 1, "event_title": 1, "created_at": 1, "confirmed": 1, "num_persone": 1, "is_waitlist": 1, "cancel_token": 1}
    ).sort("created_at", -1).to_list(200)
    # Prenotazioni dove l'utente è ospite (accompagnatore) di qualcun altro
    signups_guest = await db.event_signups.find(
        {"ospiti.email": email_regex},
        {"_id": 0, "id": 1, "event_id": 1, "event_title": 1, "created_at": 1, "confirmed": 1, "num_persone": 1, "is_waitlist": 1, "cancel_token": 1}
    ).sort("created_at", -1).to_list(200)
    # Unisce evitando duplicati (stesso signup_id)
    seen_ids = {s["id"] for s in signups_main}
    signups = signups_main + [s for s in signups_guest if s["id"] not in seen_ids]
    event_ids = list({s["event_id"] for s in signups if s.get("event_id")})
    events_map = {}
    if event_ids:
        evs = await db.events.find({"id": {"$in": event_ids}}, {"_id": 0, "id": 1, "date": 1, "slug": 1}).to_list(len(event_ids))
        events_map = {e["id"]: e for e in evs}
    for s in signups:
        ev = events_map.get(s.get("event_id"), {})
        s["event_date"] = ev.get("date")
        s["event_slug"] = ev.get("slug")
    return {"is_fondatore": False, "events": [], "signups": signups}

@router.delete("/auth/me/signups/{signup_id}")
async def cancel_my_signup(signup_id: str, user=Depends(require_socio)):
    email_regex = re.compile(f"^{re.escape(user['email'])}$", re.IGNORECASE)
    signup = await db.event_signups.find_one({"id": signup_id, "email": email_regex}, {"_id": 0})
    if not signup:
        raise HTTPException(status_code=404, detail="Prenotazione non trovata")
    if signup.get("confirmed"):
        num_persone = signup.get("num_persone", 1)
        await db.events.update_one({"id": signup["event_id"]}, {"$inc": {"spots": num_persone}})
    await db.event_signups.delete_one({"id": signup_id})
    waitlist_count = await db.event_signups.count_documents({"event_id": signup["event_id"], "is_waitlist": True})
    try:
        admin_info = {
            "Evento": signup.get("event_title", ""),
            "Nome": signup.get("name", ""),
            "Email": signup.get("email", ""),
            "Motivo": "Autocancellazione da Area Soci",
        }
        if waitlist_count > 0:
            admin_info["Lista di attesa"] = f"{waitlist_count} person{'a' if waitlist_count == 1 else 'e'}"
        await EmailService().send_admin_notification(subject="Cancellazione prenotazione evento", info=admin_info)
    except Exception as e:
        logger.warning(f"Notifica admin cancellazione non inviata: {e}")
    return {"ok": True}

@router.get("/auth/me/member-info")
async def socio_member_info(user=Depends(require_socio)):
    member = await db.members.find_one(
        {"email": re.compile(f"^{re.escape(user['email'])}$", re.IGNORECASE)},
        {"_id": 0, "first_name": 1, "last_name": 1, "tessera_number": 1, "joined_at": 1, "is_fondatore": 1, "phone": 1}
    )
    return member or {}

@router.get("/auth/me/reviews")
async def socio_my_reviews(user=Depends(require_socio)):
    name = user.get("name", "").strip()
    reviews = await db.reviews.find(
        {"reviewer_name": re.compile(f"^{re.escape(name)}$", re.IGNORECASE)},
        {"_id": 0}
    ).sort("created_at", -1).to_list(100)
    return reviews

@router.get("/auth/me/votes")
async def socio_my_votes(user=Depends(require_socio)):
    name_parts = user.get("name", "").strip().split()
    if len(name_parts) < 2:
        return []
    nome = name_parts[0]
    cognome = " ".join(name_parts[1:])
    proposals = await db.proposals.find(
        {"voters": {"$elemMatch": {
            "nome": re.compile(f"^{re.escape(nome)}$", re.IGNORECASE),
            "cognome": re.compile(f"^{re.escape(cognome)}$", re.IGNORECASE)
        }}},
        {"_id": 0, "id": 1, "title": 1, "author": 1, "votes": 1, "proposed_month": 1, "cover_url": 1}
    ).sort("proposed_month", -1).to_list(100)
    return proposals

@router.get("/auth/me/film-reviews")
async def socio_my_film_reviews(user=Depends(require_socio)):
    name = user.get("name", "").strip()
    reviews = await db.film_reviews.find(
        {"reviewer_name": re.compile(f"^{re.escape(name)}$", re.IGNORECASE)},
        {"_id": 0}
    ).sort("created_at", -1).to_list(100)
    return reviews

@router.get("/auth/me/film-votes")
async def socio_my_film_votes(user=Depends(require_socio)):
    name_parts = user.get("name", "").strip().split()
    if len(name_parts) < 2:
        return []
    nome = name_parts[0]
    cognome = " ".join(name_parts[1:])
    proposals = await db.film_proposals.find(
        {"voters": {"$elemMatch": {
            "nome": re.compile(f"^{re.escape(nome)}$", re.IGNORECASE),
            "cognome": re.compile(f"^{re.escape(cognome)}$", re.IGNORECASE)
        }}},
        {"_id": 0, "id": 1, "title": 1, "director": 1, "votes": 1, "proposed_month": 1, "cover_url": 1}
    ).sort("proposed_month", -1).to_list(100)
    return proposals

@router.get("/auth/me/proposals")
async def socio_my_proposals(user=Depends(require_socio)):
    name_parts = user.get("name", "").strip().split()
    if len(name_parts) < 2:
        return []
    nome = name_parts[0]
    cognome = " ".join(name_parts[1:])
    docs = await db.proposals.find(
        {"nome": re.compile(f"^{re.escape(nome)}$", re.IGNORECASE),
         "cognome": re.compile(f"^{re.escape(cognome)}$", re.IGNORECASE)},
        {"_id": 0}
    ).sort("proposed_month", -1).to_list(100)
    return docs

@router.patch("/auth/me/proposals/{proposal_id}")
async def socio_edit_proposal(proposal_id: str, payload: dict, user=Depends(require_socio)):
    name_parts = user.get("name", "").strip().split()
    if len(name_parts) < 2:
        raise HTTPException(status_code=403, detail="Non autorizzato")
    nome, cognome = name_parts[0], " ".join(name_parts[1:])
    doc = await db.proposals.find_one({"id": proposal_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    if not (re.match(f"^{re.escape(nome)}$", doc.get("nome", ""), re.IGNORECASE) and
            re.match(f"^{re.escape(cognome)}$", doc.get("cognome", ""), re.IGNORECASE)):
        raise HTTPException(status_code=403, detail="Non autorizzato")
    allowed = {k: v for k, v in payload.items() if k in ("title", "author", "cover_url", "genre", "description")}
    if not allowed:
        raise HTTPException(status_code=400, detail="Nessun campo valido")
    await db.proposals.update_one({"id": proposal_id}, {"$set": allowed})
    return {"ok": True}

@router.get("/auth/me/film-proposals")
async def socio_my_film_proposals(user=Depends(require_socio)):
    name_parts = user.get("name", "").strip().split()
    if len(name_parts) < 2:
        return []
    nome = name_parts[0]
    cognome = " ".join(name_parts[1:])
    docs = await db.film_proposals.find(
        {"nome": re.compile(f"^{re.escape(nome)}$", re.IGNORECASE),
         "cognome": re.compile(f"^{re.escape(cognome)}$", re.IGNORECASE)},
        {"_id": 0}
    ).sort("proposed_month", -1).to_list(100)
    return docs

@router.patch("/auth/me/film-proposals/{proposal_id}")
async def socio_edit_film_proposal(proposal_id: str, payload: dict, user=Depends(require_socio)):
    name_parts = user.get("name", "").strip().split()
    if len(name_parts) < 2:
        raise HTTPException(status_code=403, detail="Non autorizzato")
    nome, cognome = name_parts[0], " ".join(name_parts[1:])
    doc = await db.film_proposals.find_one({"id": proposal_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    if not (re.match(f"^{re.escape(nome)}$", doc.get("nome", ""), re.IGNORECASE) and
            re.match(f"^{re.escape(cognome)}$", doc.get("cognome", ""), re.IGNORECASE)):
        raise HTTPException(status_code=403, detail="Non autorizzato")
    allowed = {k: v for k, v in payload.items() if k in ("title", "director", "cover_url", "genre", "description", "trailer_url")}
    if not allowed:
        raise HTTPException(status_code=400, detail="Nessun campo valido")
    await db.film_proposals.update_one({"id": proposal_id}, {"$set": allowed})
    return {"ok": True}

@router.delete("/auth/me/proposals/{proposal_id}")
async def socio_delete_proposal(proposal_id: str, user=Depends(require_socio)):
    name_parts = user.get("name", "").strip().split()
    if len(name_parts) < 2:
        raise HTTPException(status_code=403, detail="Non autorizzato")
    nome, cognome = name_parts[0], " ".join(name_parts[1:])
    doc = await db.proposals.find_one({"id": proposal_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    if not (re.match(f"^{re.escape(nome)}$", doc.get("nome", ""), re.IGNORECASE) and
            re.match(f"^{re.escape(cognome)}$", doc.get("cognome", ""), re.IGNORECASE)):
        raise HTTPException(status_code=403, detail="Non autorizzato")
    await db.proposals.delete_one({"id": proposal_id})
    return {"ok": True}

@router.delete("/auth/me/film-proposals/{proposal_id}")
async def socio_delete_film_proposal(proposal_id: str, user=Depends(require_socio)):
    name_parts = user.get("name", "").strip().split()
    if len(name_parts) < 2:
        raise HTTPException(status_code=403, detail="Non autorizzato")
    nome, cognome = name_parts[0], " ".join(name_parts[1:])
    doc = await db.film_proposals.find_one({"id": proposal_id})
    if not doc:
        raise HTTPException(status_code=404, detail="Proposta non trovata")
    if not (re.match(f"^{re.escape(nome)}$", doc.get("nome", ""), re.IGNORECASE) and
            re.match(f"^{re.escape(cognome)}$", doc.get("cognome", ""), re.IGNORECASE)):
        raise HTTPException(status_code=403, detail="Non autorizzato")
    await db.film_proposals.delete_one({"id": proposal_id})
    return {"ok": True}

@router.get("/auth/me/missions")
async def socio_my_missions(user=Depends(require_socio)):
    member = await db.members.find_one({"email": re.compile(f"^{re.escape(user['email'])}$", re.IGNORECASE)})
    is_fondatore = (member.get("is_fondatore", False) or not member.get("tessera_number")) if member else False

    if is_fondatore:
        all_events = await db.events.find({}, {"_id": 0, "id": 1, "category": 1}).to_list(2000)
        attended_ids: set = {e["id"] for e in all_events}
        total_count = len(all_events)
        category_counts: dict = {}
        for ev in all_events:
            cat = (ev.get("category") or "").strip()
            if cat:
                category_counts[cat] = category_counts.get(cat, 0) + 1
    else:
        email_re = re.compile(f"^{re.escape(user['email'])}$", re.IGNORECASE)
        signups = await db.event_signups.find(
            {"email": email_re, "confirmed": True},
            {"_id": 0, "event_id": 1}
        ).to_list(2000)
        attended_ids: set = {s["event_id"] for s in signups}
        total_count = len(attended_ids)
        category_counts: dict = {}
        if attended_ids:
            events = await db.events.find(
                {"id": {"$in": list(attended_ids)}},
                {"_id": 0, "id": 1, "category": 1}
            ).to_list(2000)
            for ev in events:
                cat = (ev.get("category") or "").strip()
                if cat:
                    category_counts[cat] = category_counts.get(cat, 0) + 1

    missions = await db.missions.find({"active": True}, {"_id": 0}).sort("order", 1).to_list(100)
    for m in missions:
        eid = m.get("event_id")
        cat = (m.get("category") or "").strip()
        if eid:
            # Missione legata a evento specifico — binario
            current = 1 if eid in attended_ids else 0
            m["current_count"] = current
            m["unlocked"] = current >= 1
        elif cat:
            current = category_counts.get(cat, 0)
            m["current_count"] = current
            m["unlocked"] = current >= m["required_events"]
        else:
            m["current_count"] = total_count
            m["unlocked"] = total_count >= m["required_events"]

    return {"event_count": total_count, "category_counts": category_counts, "is_fondatore": is_fondatore, "missions": missions}
