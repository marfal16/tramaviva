"""Consensi registrati e conservazione dei dati (cancellazione automatica dopo i tempi previsti)."""
import os
import uuid
import hmac
from fastapi import APIRouter, HTTPException, Depends, Header
from typing import Optional
from datetime import datetime, timezone, timedelta
from auth import richiede
from core import db, logger

router = APIRouter(prefix="/api")


@router.get("/admin/consents", dependencies=[Depends(richiede("privacy.gestisci"))])
async def admin_list_consents(limit: int = 200):
    """Registro delle scelte cookie, dalla più recente."""
    limit = max(1, min(limit, 1000))
    items = await db.cookie_consents.find({}, {"_id": 0}).sort("created_at", -1).to_list(limit)
    total = await db.cookie_consents.count_documents({})
    accepted = await db.cookie_consents.count_documents({"analytics": True})
    return {"total": total, "analytics_accepted": accepted, "analytics_rejected": total - accepted, "items": items}

# Tempi dichiarati nell'informativa privacy (frontend/src/components/LegalPages.jsx, sezione
# "Per quanto tempo conserviamo i dati"). Se si cambiano qui vanno cambiati anche lì, e viceversa.
RETENTION_DAYS = {
    "contacts": 730,               # messaggi dal form contatti: 24 mesi
    "memberships": 730,            # richieste del modulo breve di adesione: 24 mesi
    "event_signups": 730,          # prenotazioni: 24 mesi dalla data dell'evento
    "registrations_pending": 365,  # iscrizioni online mai approvate: 12 mesi
    "donations": 3652,             # donazioni: 10 anni (obblighi contabili e fiscali)
    "cookie_consents": 1826,       # registro delle scelte sui cookie: 5 anni
    "visitor_log": 395,            # conteggio visite anonimo: 13 mesi
    "active_sessions": 2,          # visitatori online in questo momento: dato tecnico, 2 giorni
    "game_pledges": 365,           # "Porto io" delle serate giochi: 12 mesi dalla data della serata
    "movie_picks": 365,            # film proposti e like alle serate di cineforum: 12 mesi dalla serata
}

def _created_before(cutoff: datetime) -> dict:
    """created_at è salvato a volte come testo ISO e a volte come data: si confrontano entrambi i formati."""
    return {"$or": [{"created_at": {"$lt": cutoff}}, {"created_at": {"$lt": cutoff.isoformat()}}]}

async def _retention_run(apply: bool, trigger: str = "preview") -> dict:
    """Simula (apply=False) o applica (apply=True) la cancellazione dei dati scaduti.

    - Messaggi, richieste brevi, iscrizioni mai approvate, scelte cookie vecchie, token scaduti: cancellati.
    - Prenotazioni agli eventi e donazioni: resi anonimi (restano importi, date e conteggi per i conti e le statistiche).
    - Le iscrizioni socio approvate NON vengono toccate: i dati del modulo si cancellano da "Pratica al 100%" nel Registro Soci.
    """
    now = datetime.now(timezone.utc)
    cut = lambda days: now - timedelta(days=days)  # noqa: E731
    items: dict = {}

    async def _delete(key: str, coll, query: dict, label: str):
        n = await coll.count_documents(query)
        if apply and n:
            await coll.delete_many(query)
        items[key] = {"label": label, "action": "delete", "count": n}

    async def _anonymize(key: str, coll, query: dict, changes: dict, label: str, unset: Optional[dict] = None):
        n = await coll.count_documents(query)
        if apply and n:
            update = {"$set": changes}
            if unset:
                update["$unset"] = unset
            await coll.update_many(query, update)
        items[key] = {"label": label, "action": "anonymize", "count": n}

    not_done = {"anonymized_at": {"$exists": False}}
    stamp = now.isoformat()

    await _delete("contacts", db.contacts, _created_before(cut(RETENTION_DAYS["contacts"])),
                  "Messaggi dal form contatti (oltre 24 mesi)")
    await _delete("memberships", db.memberships, _created_before(cut(RETENTION_DAYS["memberships"])),
                  "Richieste del modulo breve di adesione (oltre 24 mesi)")
    await _delete("registrations_pending", db.registrations,
                  {"$and": [{"status": "pending"}, _created_before(cut(RETENTION_DAYS["registrations_pending"]))]},
                  "Iscrizioni online mai approvate (oltre 12 mesi)")
    await _delete("cookie_consents", db.cookie_consents, _created_before(cut(RETENTION_DAYS["cookie_consents"])),
                  "Registro scelte cookie (oltre 5 anni)")
    await _delete("password_reset_tokens", db.password_reset_tokens, {"expires_at": {"$lt": now}},
                  "Link di recupero password scaduti")
    await _delete("visitor_log", db.visitor_log, {"last_seen": {"$lt": cut(RETENTION_DAYS["visitor_log"])}},
                  "Conteggio visite anonimo (oltre 13 mesi)")
    await _delete("active_sessions", db.active_sessions, {"last_seen": {"$lt": cut(RETENTION_DAYS["active_sessions"])}},
                  "Sessioni tecniche dei visitatori online (oltre 2 giorni)")

    # Prenotazioni: 24 mesi dalla data dell'evento (o dalla data di invio se l'evento non esiste più)
    ev_cutoff = cut(RETENTION_DAYS["event_signups"])
    events = await db.events.find({}, {"_id": 0, "id": 1, "date": 1}).to_list(5000)
    live_ids = [e["id"] for e in events if e.get("id")]
    old_ids = [
        e["id"] for e in events
        if e.get("id") and isinstance(e.get("date"), str) and e["date"] < ev_cutoff.strftime("%Y-%m-%d")
    ]
    await _anonymize(
        "event_signups", db.event_signups,
        {"$and": [not_done, {"$or": [
            {"event_id": {"$in": old_ids}},
            {"$and": [{"event_id": {"$nin": live_ids}}, _created_before(ev_cutoff)]},
        ]}]},
        {"name": "Partecipante rimosso", "email": "", "phone": None, "message": None,
         "referral": None, "ospiti": [], "anonymized_at": stamp},
        "Prenotazioni a eventi passati da oltre 24 mesi (dati personali rimossi)",
        unset={"cancel_token": ""},
    )
    # "Porto io" delle serate giochi: 12 mesi dalla serata (o dalla scelta, se la serata non esiste più)
    gp_cutoff = cut(RETENTION_DAYS["game_pledges"])
    gp_old_ids = [
        e["id"] for e in events
        if e.get("id") and isinstance(e.get("date"), str) and e["date"] < gp_cutoff.strftime("%Y-%m-%d")
    ]
    await _delete("movie_picks", db.movie_picks,
                  {"$or": [{"event_id": {"$in": gp_old_ids}},
                           {"$and": [{"event_id": {"$nin": live_ids}}, _created_before(gp_cutoff)]}]},
                  "Film proposti e like alle serate di cineforum passate da oltre 12 mesi")
    await _delete("game_pledges", db.game_pledges,
                  {"$or": [{"event_id": {"$in": gp_old_ids}},
                           {"$and": [{"event_id": {"$nin": live_ids}}, _created_before(gp_cutoff)]}]},
                  "Giochi indicati con \"Porto io\" per serate passate da oltre 12 mesi")
    await _anonymize(
        "donations", db.donations,
        {"$and": [not_done, _created_before(cut(RETENTION_DAYS["donations"]))]},
        {"first_name": "Anonimo", "last_name": "", "email": "", "phone": None,
         "message": None, "note": None, "anonymized_at": stamp},
        "Donazioni di oltre 10 anni (dati personali rimossi, restano importi e date)",
    )

    warnings = []
    stale = await db.registrations.count_documents(
        {"$and": [{"status": "approved"}, _created_before(cut(365))]}
    )
    if stale:
        warnings.append({
            "key": "registrations_approved_open",
            "count": stale,
            "text": f"{stale} iscrizioni approvate da oltre 12 mesi hanno ancora i dati del modulo (documento, codice fiscale). "
                    "Chiudi la pratica da Registro Soci con «Pratica al 100%» per cancellarli.",
        })

    report = {"applied": apply, "trigger": trigger, "run_at": stamp, "items": items, "warnings": warnings}
    if apply:
        await db.retention_log.insert_one({
            "id": str(uuid.uuid4()), "run_at": stamp, "trigger": trigger,
            "counts": {k: v["count"] for k, v in items.items()},
        })
        logger.info(f"Conservazione dati ({trigger}): " + ", ".join(f"{k}={v['count']}" for k, v in items.items()))
    return report

@router.get("/admin/retention", dependencies=[Depends(richiede("privacy.gestisci"))])
async def admin_retention_preview():
    """Anteprima: cosa verrebbe cancellato adesso, ultime esecuzioni e stato della pianificazione automatica."""
    report = await _retention_run(apply=False)
    last_runs = await db.retention_log.find({}, {"_id": 0}).sort("run_at", -1).to_list(10)
    report["last_runs"] = last_runs
    report["cron_configured"] = bool(os.environ.get("CRON_SECRET"))
    report["days"] = RETENTION_DAYS
    return report

@router.post("/admin/retention/run", dependencies=[Depends(richiede("privacy.gestisci"))])
async def admin_retention_run():
    """Esegue subito la cancellazione dei dati scaduti."""
    return await _retention_run(apply=True, trigger="admin")

@router.get("/cron/retention")
async def cron_retention(authorization: Optional[str] = Header(default=None)):
    """Chiamata automatica settimanale di Vercel Cron. Vercel invia 'Authorization: Bearer <CRON_SECRET>'."""
    secret = os.environ.get("CRON_SECRET")
    if not secret:
        raise HTTPException(status_code=503, detail="Pianificazione non attiva: manca CRON_SECRET")
    expected = f"Bearer {secret}".encode()
    if not authorization or not hmac.compare_digest(authorization.encode(), expected):
        raise HTTPException(status_code=401, detail="Non autorizzato")
    return await _retention_run(apply=True, trigger="cron")
