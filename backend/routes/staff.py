"""Staff: ruoli disponibili, chi ha un ruolo, assegnazione dei ruoli e registro delle azioni."""
from typing import List

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from auth import richiede, richiede_staff
from core import db
from permessi import PERMESSI, RUOLI, ruoli_validi
from ricerca_persone import cerca_persone

router = APIRouter(prefix="/api")

_USER_PUBBLICO = {"_id": 0, "id": 1, "name": 1, "email": 1, "roles": 1}


def _utente(u: dict) -> dict:
    return {"id": u["id"], "name": u.get("name"), "email": u.get("email"), "ruoli": ruoli_validi(u.get("roles"))}


@router.get("/admin/ruoli")
async def elenco_ruoli(attore: dict = Depends(richiede_staff)):
    """Ruoli e permessi esistenti, e chi sta guardando (per mostrare solo le sezioni consentite)."""
    return {
        "ruoli": [
            {"chiave": k, "nome": r["nome"], "descrizione": r["descrizione"], "permessi": sorted(r["permessi"])}
            for k, r in RUOLI.items()
        ],
        "permessi": PERMESSI,
        "io": {"tipo": attore["tipo"], "id": attore["id"], "nome": attore["nome"], "ruoli": attore["ruoli"],
               "permessi": sorted(attore["permessi"])},
    }


@router.get("/admin/staff", dependencies=[Depends(richiede("ruoli.gestisci"))])
async def elenco_staff():
    """Account che hanno almeno un ruolo."""
    users = await db.users.find({"roles.0": {"$exists": True}}, _USER_PUBBLICO).sort("name", 1).to_list(500)
    return [_utente(u) for u in users if ruoli_validi(u.get("roles"))]


@router.get("/admin/utenti", dependencies=[Depends(richiede("ruoli.gestisci"))])
async def cerca_utenti(cerca: str = ""):
    """Cerca i soci (account e Registro soci) a cui dare un ruolo. Chi non ha un account ha id None."""
    return [{**_utente(p), "account": p["account"], "nome_registro": p["nome_registro"]} if p["account"]
            else {"id": None, "name": p["name"], "email": p["email"], "ruoli": [], "account": False, "nome_registro": None}
            for p in await cerca_persone(cerca)]


class RuoliIn(BaseModel):
    ruoli: List[str] = Field(default_factory=list, max_length=len(RUOLI))


@router.put("/admin/utenti/{user_id}/ruoli")
async def assegna_ruoli(user_id: str, body: RuoliIn, attore: dict = Depends(richiede("ruoli.gestisci"))):
    sconosciuti = sorted(set(body.ruoli) - set(RUOLI))
    if sconosciuti:
        raise HTTPException(status_code=400, detail=f"Ruoli sconosciuti: {', '.join(sconosciuti)}")
    if attore["id"] == user_id and "amministratore" in attore["ruoli"] and "amministratore" not in body.ruoli:
        raise HTTPException(status_code=400, detail="Non puoi togliere a te stesso il ruolo di Amministratore.")
    user = await db.users.find_one({"id": user_id}, _USER_PUBBLICO)
    if not user:
        raise HTTPException(status_code=404, detail="Account non trovato")
    ruoli = ruoli_validi(body.ruoli)
    await db.users.update_one({"id": user_id}, {"$set": {"roles": ruoli}})
    user["roles"] = ruoli
    return _utente(user)


@router.get("/admin/registro-azioni", dependencies=[Depends(richiede("ruoli.gestisci"))])
async def registro_azioni(limit: int = 200):
    """Ultime modifiche fatte dall'area admin: chi, quando, cosa, con quale esito."""
    limit = max(1, min(limit, 1000))
    voci = await db.registro_azioni.find({}, {"_id": 0}).sort("at", -1).limit(limit).to_list(limit)
    for v in voci:
        if hasattr(v.get("at"), "isoformat"):
            v["at"] = v["at"].isoformat()
    return voci
