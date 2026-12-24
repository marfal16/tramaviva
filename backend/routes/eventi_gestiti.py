"""Eventi gestiti: gli eventi su cui una persona ha accesso, i loro partecipanti e i Partner.

- Chi ha permessi su tutti gli eventi (organizzatori, Accoglienza, Tesoreria, Amministratore) li vede tutti.
- I referenti di un club sono Partner degli eventi della categoria del loro club.
- I Partner nominati per un evento (anche soci senza ruoli) ne sono organizzatori: lo modificano e gestiscono
  le prenotazioni con le normali rotte /api/admin/..., che controllano il permesso evento per evento.
Le regole stanno in permessi.py (accesso_evento, permessi_sull_evento, puo_nominare_partner).
"""
from datetime import datetime, timedelta, timezone
from typing import List

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from auth import richiede_accesso
from core import db
from permessi import (PERMESSI_PARTNER, PERMESSI_VEDERE_PARTECIPANTI, accesso_evento, categorie_dei_club,
                      permessi_sull_evento, puo_nominare_partner)

from ricerca_persone import cerca_persone

router = APIRouter(prefix="/api")

# Solo quello che serve per gestire le persone: niente codice di annullamento, pagamenti online o consensi.
_PARTECIPANTE = {"_id": 0, "id": 1, "name": 1, "email": 1, "phone": 1, "num_persone": 1, "ospiti": 1,
                 "confirmed": 1, "is_waitlist": 1, "payment_completed": 1, "metodo_pagamento": 1,
                 "opzione_scelta": 1, "message": 1, "is_collaboratore": 1, "donazione_volontaria": 1,
                 "created_at": 1}
_EVENTO_ELENCO = {"_id": 0, "id": 1, "slug": 1, "title": 1, "date": 1, "time": 1, "location": 1, "category": 1,
                  "spots": 1, "max_participants": 1, "partner": 1}
GIORNI_DOPO_EVENTO = 30  # nell'elenco restano anche gli eventi passati da poco


def _filtro_eventi(attore: dict) -> dict:
    if attore["permessi"] & (PERMESSI_VEDERE_PARTECIPANTI | PERMESSI_PARTNER):
        return {}
    condizioni = []
    categorie = categorie_dei_club(attore["permessi"])
    if categorie:
        condizioni.append({"category": {"$in": sorted(categorie)}})
    if attore.get("id"):
        condizioni.append({"partner": attore["id"]})
    return {"$or": condizioni} if condizioni else {"id": {"$in": []}}


def _cosa_puo(attore: dict, ev: dict) -> dict:
    perms = permessi_sull_evento(attore, ev)
    return {
        "accesso": accesso_evento(attore, ev),
        "puo_modificare_evento": "eventi.gestisci" in perms,
        "puo_gestire_prenotazioni": "prenotazioni.gestisci" in perms,
        "puo_nominare_partner": puo_nominare_partner(attore, ev),
    }


@router.get("/eventi-gestiti")
async def eventi_gestiti(attore: dict = Depends(richiede_accesso)):
    """Gli eventi su cui chi chiede ha accesso (prossimi e passati da meno di 30 giorni).

    Quelli ancora "in modifica" nella Pianificazione non ci sono: compaiono quando vengono confermati.
    """
    da = (datetime.now(timezone.utc) - timedelta(days=GIORNI_DOPO_EVENTO)).strftime("%Y-%m-%d")
    filtro = {"$and": [_filtro_eventi(attore), {"date": {"$gte": da}, "is_draft": {"$ne": True}}]}
    eventi = await db.events.find(filtro, _EVENTO_ELENCO).sort([("date", 1), ("time", 1)]).to_list(500)
    out = []
    for ev in eventi:
        ev.update(_cosa_puo(attore, ev))
        ev.pop("partner", None)
        out.append(ev)
    return out


@router.get("/eventi-gestiti/{event_id}")
async def evento_gestito(event_id: str, attore: dict = Depends(richiede_accesso)):
    """Un evento con i suoi partecipanti e la lista d'attesa, per chi ha accesso a quell'evento."""
    ev = await db.events.find_one({"id": event_id}, {"_id": 0, "image_data": 0})
    if not ev:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    if not accesso_evento(attore, ev):
        raise HTTPException(status_code=403, detail="Non hai accesso a questo evento.")
    iscritti = await db.event_signups.find({"event_id": event_id}, _PARTECIPANTE).sort("created_at", 1).to_list(1000)
    partecipanti = [s for s in iscritti if not s.get("is_waitlist")]
    cosa_puo = _cosa_puo(attore, ev)
    ev["partner"] = await _persone(ev.get("partner") or []) if cosa_puo["puo_nominare_partner"] else None
    return {
        "evento": ev,
        **cosa_puo,
        "partecipanti": partecipanti,
        "lista_attesa": [s for s in iscritti if s.get("is_waitlist")],
        "persone_confermate": sum((s.get("num_persone") or 1) for s in partecipanti if s.get("confirmed")),
    }


# ---- Partner di un evento ----

async def _persone(user_ids: list) -> list:
    if not user_ids:
        return []
    users = await db.users.find({"id": {"$in": user_ids}}, {"_id": 0, "id": 1, "name": 1, "email": 1}).to_list(100)
    per_id = {u["id"]: u for u in users}
    return [per_id[i] for i in user_ids if i in per_id]


async def _evento_di_cui_nominare(event_id: str, attore: dict) -> dict:
    ev = await db.events.find_one({"id": event_id}, {"_id": 0, "id": 1, "category": 1, "partner": 1})
    if not ev:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    if not puo_nominare_partner(attore, ev):
        raise HTTPException(status_code=403, detail="Non puoi nominare i Partner di questo evento.")
    return ev


@router.get("/admin/events/{event_id}/partner")
async def elenco_partner(event_id: str, attore: dict = Depends(richiede_accesso)):
    ev = await _evento_di_cui_nominare(event_id, attore)
    return await _persone(ev.get("partner") or [])


@router.get("/admin/events/{event_id}/partner/cerca")
async def cerca_partner(event_id: str, q: str = "", attore: dict = Depends(richiede_accesso)):
    """Cerca tra gli account dei soci (per nome o email) chi nominare Partner di questo evento."""
    await _evento_di_cui_nominare(event_id, attore)
    return [{"id": p["id"], "name": p["name"], "email": p["email"], "account": p["account"],
             "nome_registro": p["nome_registro"]} for p in await cerca_persone(q, limite=10)]


class PartnerIn(BaseModel):
    user_ids: List[str] = Field(default_factory=list, max_length=20)


@router.put("/admin/events/{event_id}/partner")
async def imposta_partner(event_id: str, body: PartnerIn, attore: dict = Depends(richiede_accesso)):
    await _evento_di_cui_nominare(event_id, attore)
    ids = list(dict.fromkeys(body.user_ids))  # senza doppioni, nell'ordine dato
    persone = await _persone(ids)
    if len(persone) != len(ids):
        raise HTTPException(status_code=400, detail="Alcuni account non esistono.")
    await db.events.update_one({"id": event_id}, {"$set": {"partner": ids}})
    return persone
