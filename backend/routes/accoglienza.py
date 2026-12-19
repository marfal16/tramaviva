"""Accoglienza: vedere i partecipanti di un evento senza modificare nulla, e nominare i co-organizzatori.

Chi può vedere i partecipanti di un evento lo decide permessi.puo_vedere_partecipanti:
- chi gestisce prenotazioni o pagamenti (tutti gli eventi);
- i referenti di un club, per gli eventi della categoria del loro club;
- i co-organizzatori nominati per quell'evento (anche soci senza ruoli).
"""
from datetime import datetime, timedelta, timezone
from typing import List

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from auth import richiede_staff, utente_area_riservata
from core import db
from permessi import (PERMESSI_PARTECIPANTI_TUTTI, categorie_dei_club, puo_nominare_coorganizzatori,
                      puo_vedere_partecipanti)

router = APIRouter(prefix="/api")

_EVENTO = {"_id": 0, "id": 1, "slug": 1, "title": 1, "date": 1, "time": 1, "location": 1, "category": 1,
           "spots": 1, "max_participants": 1, "co_organizzatori": 1}
# Solo quello che serve per accogliere le persone: niente codice di annullamento, pagamenti online o consensi.
_PARTECIPANTE = {"_id": 0, "id": 1, "name": 1, "email": 1, "phone": 1, "num_persone": 1, "ospiti": 1,
                 "confirmed": 1, "is_waitlist": 1, "payment_completed": 1, "metodo_pagamento": 1,
                 "opzione_scelta": 1, "message": 1, "is_collaboratore": 1, "created_at": 1}
GIORNI_DOPO_EVENTO = 30  # nell'elenco restano anche gli eventi passati da poco


def _filtro_eventi_visibili(attore: dict) -> dict:
    if attore["permessi"] & PERMESSI_PARTECIPANTI_TUTTI:
        return {}
    condizioni = []
    categorie = categorie_dei_club(attore["permessi"])
    if categorie:
        condizioni.append({"category": {"$in": sorted(categorie)}})
    if attore.get("id"):
        condizioni.append({"co_organizzatori": attore["id"]})
    return {"$or": condizioni} if condizioni else {"id": {"$in": []}}


def _perche(attore: dict, ev: dict) -> str:
    if attore["permessi"] & PERMESSI_PARTECIPANTI_TUTTI:
        return "staff"
    if ev.get("category") in categorie_dei_club(attore["permessi"]):
        return "referente"
    return "co-organizzatore"


@router.get("/accoglienza/eventi")
async def eventi_accoglienza(attore: dict = Depends(utente_area_riservata)):
    """Gli eventi di cui chi chiede può vedere i partecipanti (prossimi e passati da meno di 30 giorni)."""
    da = (datetime.now(timezone.utc) - timedelta(days=GIORNI_DOPO_EVENTO)).strftime("%Y-%m-%d")
    filtro = {"$and": [_filtro_eventi_visibili(attore), {"date": {"$gte": da}}, {"is_draft": {"$ne": True}}]}
    eventi = await db.events.find(filtro, _EVENTO).sort([("date", 1), ("time", 1)]).to_list(500)
    for ev in eventi:
        ev["accesso"] = _perche(attore, ev)
        ev.pop("co_organizzatori", None)
    return eventi


@router.get("/accoglienza/eventi/{event_id}/partecipanti")
async def partecipanti_evento(event_id: str, attore: dict = Depends(utente_area_riservata)):
    ev = await db.events.find_one({"id": event_id}, _EVENTO)
    if not ev:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    if not puo_vedere_partecipanti(attore, ev):
        raise HTTPException(status_code=403, detail="Non puoi vedere i partecipanti di questo evento.")
    iscritti = await db.event_signups.find({"event_id": event_id}, _PARTECIPANTE).sort("created_at", 1).to_list(1000)
    ev.pop("co_organizzatori", None)
    partecipanti = [s for s in iscritti if not s.get("is_waitlist")]
    return {
        "evento": ev,
        "partecipanti": partecipanti,
        "lista_attesa": [s for s in iscritti if s.get("is_waitlist")],
        "persone_confermate": sum((s.get("num_persone") or 1) for s in partecipanti if s.get("confirmed")),
    }


# ---- Co-organizzatori di un evento ----

async def _evento_da_gestire(event_id: str, attore: dict) -> dict:
    ev = await db.events.find_one({"id": event_id}, _EVENTO)
    if not ev:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    if not puo_nominare_coorganizzatori(attore, ev):
        raise HTTPException(status_code=403, detail="Non puoi nominare i co-organizzatori di questo evento.")
    return ev


async def _persone(user_ids: list) -> list:
    if not user_ids:
        return []
    users = await db.users.find({"id": {"$in": user_ids}}, {"_id": 0, "id": 1, "name": 1, "email": 1}).to_list(100)
    per_id = {u["id"]: u for u in users}
    return [per_id[i] for i in user_ids if i in per_id]


@router.get("/admin/events/{event_id}/co-organizzatori")
async def elenco_coorganizzatori(event_id: str, attore: dict = Depends(richiede_staff)):
    ev = await _evento_da_gestire(event_id, attore)
    return await _persone(ev.get("co_organizzatori") or [])


class CoOrganizzatoriIn(BaseModel):
    user_ids: List[str] = Field(default_factory=list, max_length=20)


@router.put("/admin/events/{event_id}/co-organizzatori")
async def imposta_coorganizzatori(event_id: str, body: CoOrganizzatoriIn, attore: dict = Depends(richiede_staff)):
    await _evento_da_gestire(event_id, attore)
    ids = list(dict.fromkeys(body.user_ids))  # senza doppioni, nell'ordine dato
    persone = await _persone(ids)
    mancanti = sorted(set(ids) - {p["id"] for p in persone})
    if mancanti:
        raise HTTPException(status_code=400, detail="Alcuni account non esistono.")
    await db.events.update_one({"id": event_id}, {"$set": {"co_organizzatori": ids}})
    return persone
