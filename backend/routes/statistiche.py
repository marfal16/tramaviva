"""Statistiche delle visite: heartbeat dal sito, utenti attivi, visite e provenienza."""
from fastapi import APIRouter, Depends, Request
from datetime import datetime, timezone, timedelta
from core import db
from auth import richiede_staff

router = APIRouter(prefix="/api")


_BOT_UA_KEYWORDS = [
    "bot", "crawler", "spider", "scraper", "lighthouse", "pagespeed",
    "gtmetrix", "pingdom", "uptimerobot", "monitoring", "check_http",
    "python-requests", "curl/", "wget/", "java/", "go-http", "headless",
    "prerender", "selenium", "phantomjs", "puppeteer", "playwright",
]

def _is_bot_ua(ua: str) -> bool:
    ua_l = ua.lower()
    return any(kw in ua_l for kw in _BOT_UA_KEYWORDS)

def _geo_from_headers(request: Request) -> dict:
    """Paese e città del visitatore, ricavati dalle intestazioni che Vercel aggiunge a ogni richiesta.
    Nessun indirizzo IP viene salvato né inviato a servizi esterni."""
    from urllib.parse import unquote
    code = (request.headers.get("x-vercel-ip-country") or "").strip().upper()
    if not code:
        return {}
    return {
        "country": code,
        "country_code": code,
        "region": (request.headers.get("x-vercel-ip-country-region") or "").strip(),
        "city": unquote(request.headers.get("x-vercel-ip-city") or "").strip(),
    }

@router.post("/heartbeat")
async def heartbeat(request: Request):
    body = await request.json()
    session_id = str(body.get("session_id", ""))[:64]
    if not session_id:
        return {"ok": True}
    # Filtra bot da User-Agent
    ua = request.headers.get("user-agent", "")
    if _is_bot_ua(ua):
        return {"ok": True}
    now = datetime.now(timezone.utc)
    # Aggiorna lo stato corrente (per il contatore live)
    await db.active_sessions.update_one(
        {"session_id": session_id},
        {"$set": {"session_id": session_id, "last_seen": now}},
        upsert=True,
    )
    # Log giornaliero in una sola operazione: la geo si scrive solo quando la riga
    # del giorno viene creata ($setOnInsert), poi si aggiorna soltanto last_seen.
    day_key = now.strftime("%Y-%m-%d")
    update = {"$set": {"last_seen": now}}
    geo = _geo_from_headers(request)
    if geo:
        update["$setOnInsert"] = geo
    await db.visitor_log.update_one(
        {"session_id": session_id, "day": day_key},
        update,
        upsert=True,
    )
    return {"ok": True}

@router.get("/admin/active-users", dependencies=[Depends(richiede_staff)])
async def get_active_users():
    # Il sito manda un heartbeat ogni 2 minuti (solo a scheda visibile): margine di 30 s.
    threshold = datetime.now(timezone.utc) - timedelta(seconds=150)
    count = await db.active_sessions.count_documents({"last_seen": {"$gte": threshold}})
    return {"count": count}

@router.get("/admin/visitor-stats", dependencies=[Depends(richiede_staff)])
async def get_visitor_stats():
    since_str = (datetime.now(timezone.utc) - timedelta(days=90)).strftime("%Y-%m-%d")
    pipeline = [
        {"$match": {"day": {"$gte": since_str}}},
        {"$group": {"_id": "$day", "visitors": {"$sum": 1}}},
        {"$sort": {"_id": 1}},
        {"$project": {"_id": 0, "date": "$_id", "visitors": 1}},
    ]
    return await db.visitor_log.aggregate(pipeline).to_list(90)

@router.get("/admin/visitor-geo", dependencies=[Depends(richiede_staff)])
async def get_visitor_geo():
    since_str = (datetime.now(timezone.utc) - timedelta(days=30)).strftime("%Y-%m-%d")
    pipeline = [
        {"$match": {"day": {"$gte": since_str}, "country": {"$exists": True, "$ne": ""}}},
        {"$group": {
            "_id": {"country": "$country", "country_code": "$country_code", "region": "$region", "city": "$city"},
            "count": {"$sum": 1},
        }},
        {"$sort": {"count": -1}},
        {"$limit": 30},
        {"$project": {
            "_id": 0,
            "country": "$_id.country",
            "country_code": "$_id.country_code",
            "region": "$_id.region",
            "city": "$_id.city",
            "count": 1,
        }},
    ]
    return await db.visitor_log.aggregate(pipeline).to_list(30)
