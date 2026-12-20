"""Staff: ruoli disponibili, chi ha un ruolo, assegnazione dei ruoli e registro delle azioni."""
import re
from datetime import datetime, timedelta, timezone
from typing import List

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from auth import richiede, richiede_staff
from core import db
from permessi import PERMESSI, RUOLI, ruoli_validi
from registro import AREE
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
async def registro_azioni(limit: int = 100, skip: int = 0, chi: str = "", area: str = "", cerca: str = "",
                          da: str = "", a: str = "", solo_rifiutate: bool = False):
    """Registro delle attività dello staff, dal più recente. Filtri: chi (id dell'account o "password"),
    area, testo libero (azione, oggetto, nome), intervallo di date (AAAA-MM-GG), solo le azioni rifiutate."""
    limit, skip = max(1, min(limit, 500)), max(0, skip)
    filtro: dict = {}
    if chi == "password":
        filtro["chi_tipo"] = "password"
    elif chi:
        filtro["chi_id"] = chi
    if area:
        filtro["area"] = area
    if solo_rifiutate:
        filtro["esito"] = {"$gte": 400}
    quando = {}
    try:
        if da:
            quando["$gte"] = datetime.fromisoformat(da).replace(tzinfo=timezone.utc)
        if a:
            quando["$lt"] = datetime.fromisoformat(a).replace(tzinfo=timezone.utc) + timedelta(days=1)
    except ValueError:
        raise HTTPException(status_code=400, detail="Data non valida (usa AAAA-MM-GG).")
    if quando:
        filtro["at"] = quando
    testo = cerca.strip()[:100]
    if testo:
        rx = re.compile(re.escape(testo), re.IGNORECASE)
        filtro["$or"] = [{"azione": rx}, {"oggetto": rx}, {"chi_nome": rx}, {"percorso": rx}]
    totale = await db.registro_azioni.count_documents(filtro)
    voci = await db.registro_azioni.find(filtro, {"_id": 0}).sort("at", -1).skip(skip).limit(limit).to_list(limit)
    for v in voci:
        if hasattr(v.get("at"), "isoformat"):
            at = v["at"] if v["at"].tzinfo else v["at"].replace(tzinfo=timezone.utc)
            v["at"] = at.isoformat()
        if not v.get("azione"):  # voci scritte prima del registro leggibile
            v["azione"] = f"{v.get('metodo', '')} {str(v.get('percorso', '')).replace('/api/', '')}".strip()
            v["area"] = v.get("area") or "Altro"
    # chi compare nel registro (per il filtro "chi")
    persone = await db.registro_azioni.aggregate([
        {"$group": {"_id": {"tipo": "$chi_tipo", "id": "$chi_id"}, "nome": {"$last": "$chi_nome"}}},
    ]).to_list(200)
    chi_elenco = sorted(({"id": "password" if p["_id"].get("tipo") == "password" else p["_id"].get("id"),
                          "nome": p.get("nome") or "—"} for p in persone), key=lambda x: str(x["nome"]).lower())
    return {"voci": voci, "totale": totale, "aree": AREE, "persone": chi_elenco}
