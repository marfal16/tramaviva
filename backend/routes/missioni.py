"""Missioni dei soci: gestione dall'admin."""
from fastapi import APIRouter, Depends
from auth import richiede
from core import db
from schemas import Mission, MissionUpdate

router = APIRouter(prefix="/api")


@router.get("/admin/missions", dependencies=[Depends(richiede("contenuti.gestisci"))])
async def admin_get_missions():
    return await db.missions.find({}, {"_id": 0}).sort("order", 1).to_list(100)

@router.post("/admin/missions", dependencies=[Depends(richiede("contenuti.gestisci"))], status_code=201)
async def admin_create_mission(body: Mission):
    await db.missions.insert_one(body.model_dump())
    return body

@router.put("/admin/missions/{mission_id}", dependencies=[Depends(richiede("contenuti.gestisci"))])
async def admin_update_mission(mission_id: str, body: MissionUpdate):
    update = {k: v for k, v in body.model_dump().items() if v is not None}
    if update:
        await db.missions.update_one({"id": mission_id}, {"$set": update})
    return await db.missions.find_one({"id": mission_id}, {"_id": 0})

@router.delete("/admin/missions/{mission_id}", dependencies=[Depends(richiede("contenuti.gestisci"))])
async def admin_delete_mission(mission_id: str):
    await db.missions.delete_one({"id": mission_id})
    return {"ok": True}
