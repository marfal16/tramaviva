"""Eventi pubblici: elenco, scheda, immagine, calendario .ics, prenotazioni e annullamento."""
import base64
import re
from fastapi import APIRouter, HTTPException, Depends, Response
from typing import List
from datetime import datetime, timedelta
from email_service import EmailService
from schemas import Event, EventSignup, EventSignupCreate
from core import _stamp_privacy, db, logger, verify_recaptcha

router = APIRouter(prefix="/api")


EVENTS: List[dict] = [
    {
        "id": "evt-aperi-01",
        "title": "Aperitivo di Benvenuto",
        "category": "Incontri & Eventi",
        "date": "2026-06-13",
        "time": "19:00",
        "location": "Piazza Centrale, Milano",
        "description": "Un calice in mano e tante chiacchiere nuove. Vieni a conoscere la trama che stiamo tessendo insieme.",
        "emoji": "🍹",
        "spots": 30,
    },
    {
        "id": "evt-walk-01",
        "title": "Passeggiata al Parco Nord",
        "category": "TRAMonti",
        "date": "2026-06-21",
        "time": "10:00",
        "location": "Parco Nord, Ingresso Viale Suzzani",
        "description": "5 km di cammino lento tra alberi e storie. Porta scarpe comode e una domanda per il tuo vicino di filo.",
        "emoji": "🌿",
        "spots": 25,
    },
    {
        "id": "evt-screen-01",
        "title": "Giornata Screening Salute",
        "category": "Giornate di sensibilizzazione",
        "date": "2026-07-05",
        "time": "09:30",
        "location": "Centro Civico Zona 9",
        "description": "Controlli gratuiti su pressione, glicemia e benessere generale. Perché prendersi cura di sé è un atto politico.",
        "emoji": "💚",
        "spots": 40,
    },
    {
        "id": "evt-it-01",
        "title": "Corso IT Base — Lezione 1",
        "category": "Incontri & Eventi",
        "date": "2026-07-12",
        "time": "18:00",
        "location": "Sala Studio Trama Viva",
        "description": "Il computer non morde. Iniziamo dal basso: email, documenti, e sopravvivere allo SPID senza piangere.",
        "emoji": "💻",
        "spots": 15,
    },
    {
        "id": "evt-aperi-02",
        "title": "Aperitivo Tematico — Film cult italiani",
        "category": "Incontri & Eventi",
        "date": "2026-07-25",
        "time": "20:00",
        "location": "Bar Sociale, Via Padova",
        "description": "Spritz e citazioni a ripetizione. Chi dice 'Amici miei' offre il secondo giro.",
        "emoji": "🎬",
        "spots": 35,
    },
    {
        "id": "evt-walk-02",
        "title": "Trekking Urbano — Street Art Edition",
        "category": "TRAMonti",
        "date": "2026-09-19",
        "time": "15:00",
        "location": "Quartiere Isola",
        "description": "Muri che parlano, persone che ascoltano. 3 ore di murales e meraviglia.",
        "emoji": "🎨",
        "spots": 20,
    },
]

@router.get("/")
async def root():
    return {"message": "Trama Viva APS API", "tagline": "Ogni filo conta"}

@router.get("/events", response_model=List[Event])
async def get_events():
    try:
        from routes.progetti import ensure_categorie_eventi  # qui, per non importare i progetti all'avvio
        await ensure_categorie_eventi()
        docs = await db.events.find({"is_draft": {"$ne": True}}, {"_id": 0, "image_data": 0}).sort("date", 1).to_list(1000)
        return docs or []
    except Exception as e:
        logger.error(f"Errore nel caricamento eventi: {e}")
        return []

@router.get("/events/{event_id}/image")
async def get_event_image(event_id: str):
    from fastapi.responses import RedirectResponse
    doc = await db.events.find_one({"$or": [{"id": event_id}, {"slug": event_id}]}, {"image_data": 1, "image_url": 1, "_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Immagine non trovata")
    if doc.get("image_url"):
        return RedirectResponse(url=doc["image_url"], status_code=302)
    if not doc.get("image_data"):
        raise HTTPException(status_code=404, detail="Immagine non trovata")
    data_url = doc["image_data"]
    if "," in data_url:
        header, b64 = data_url.split(",", 1)
        content_type = header.split(":")[1].split(";")[0] if ":" in header else "image/jpeg"
    else:
        b64, content_type = data_url, "image/jpeg"
    return Response(content=base64.b64decode(b64), media_type=content_type)

@router.get("/events/{event_id}", response_model=Event)
async def get_event(event_id: str):
    doc = await db.events.find_one({"$or": [{"id": event_id}, {"slug": event_id}]}, {"_id": 0, "image_data": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    return doc

@router.get("/events/{event_id}/signups-count")
async def get_event_signups_count(event_id: str):
    doc = await db.events.find_one({"$or": [{"id": event_id}, {"slug": event_id}]}, {"id": 1})
    if not doc:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    pipeline = [
        {"$match": {"event_id": doc["id"]}},
        {"$group": {"_id": None, "total": {"$sum": {"$ifNull": ["$num_persone", 1]}}}}
    ]
    result = await db.event_signups.aggregate(pipeline).to_list(1)
    count = result[0]["total"] if result else 0
    return {"count": count}

@router.get("/events/{event_id}/check-signup")
async def check_event_signup(event_id: str, emails: str = ""):
    """Controlla se una o più email (separate da virgola) sono già iscritte all'evento."""
    doc = await db.events.find_one({"$or": [{"id": event_id}, {"slug": event_id}]}, {"id": 1})
    if not doc:
        return {"duplicates": []}
    real_id = doc["id"]
    email_list = [e.strip().lower() for e in emails.split(",") if e.strip()]
    if not email_list:
        return {"duplicates": []}
    duplicates = []
    for email in email_list:
        pattern = re.compile(f"^{re.escape(email)}$", re.IGNORECASE)
        existing = await db.event_signups.find_one({
            "event_id": real_id,
            "$or": [
                {"email": pattern},
                {"ospiti": {"$elemMatch": {"email": pattern}}}
            ]
        })
        if existing:
            duplicates.append(email)
    return {"duplicates": duplicates}

@router.get("/events/{event_id}/calendar.ics")
async def get_event_ics(event_id: str):
    from fastapi.responses import Response
    from datetime import datetime, timedelta
    import unicodedata, re
    doc = await db.events.find_one({"$or": [{"id": event_id}, {"slug": event_id}]}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    try:
        y, m, d = [int(x) for x in doc.get("date", "").split('-')]
        h, mi = [int(x) for x in (doc.get("time") or "19:00").split(':')]
        start = datetime(y, m, d, h, mi, 0)
        end = start + timedelta(hours=2)
        fmt = lambda dt: dt.strftime('%Y%m%dT%H%M%S')
        def esc(s):
            return (s or '').replace('\\', '\\\\').replace(',', '\\,').replace(';', '\\;').replace('\n', '\\n')
        lines = [
            'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Trama Viva APS//IT',
            'METHOD:PUBLISH',
            # VTIMEZONE required by RFC 5545 when TZID is used — without it Apple Calendar and Outlook reject the file
            'BEGIN:VTIMEZONE',
            'TZID:Europe/Rome',
            'BEGIN:STANDARD',
            'DTSTART:19701025T030000',
            'RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=10',
            'TZNAME:CET',
            'TZOFFSETFROM:+0200',
            'TZOFFSETTO:+0100',
            'END:STANDARD',
            'BEGIN:DAYLIGHT',
            'DTSTART:19700329T020000',
            'RRULE:FREQ=YEARLY;BYDAY=-1SU;BYMONTH=3',
            'TZNAME:CEST',
            'TZOFFSETFROM:+0100',
            'TZOFFSETTO:+0200',
            'END:DAYLIGHT',
            'END:VTIMEZONE',
            'BEGIN:VEVENT',
            f'DTSTART;TZID=Europe/Rome:{fmt(start)}', f'DTEND;TZID=Europe/Rome:{fmt(end)}',
            f'SUMMARY:{esc(doc.get("title",""))}',
            f'LOCATION:{esc(doc.get("location",""))}',
            f'DESCRIPTION:{esc(doc.get("description",""))}',
            f'UID:{doc.get("id", event_id)}-tramaviva@tramavivaaps.com',
            'END:VEVENT', 'END:VCALENDAR',
        ]
        content = '\r\n'.join(lines)
        raw_name = doc.get("title") or "evento"
        ascii_name = unicodedata.normalize('NFKD', raw_name).encode('ascii', 'ignore').decode('ascii')
        filename = re.sub(r'[^\w\-]', '_', ascii_name).strip('_') or "evento"
        return Response(
            content=content.encode("utf-8"),
            media_type="text/calendar; charset=utf-8",
            headers={"Content-Disposition": f"attachment; filename=\"{filename}.ics\""},
        )
    except Exception:
        raise HTTPException(status_code=500, detail="Errore generazione ICS")

async def _is_member_or_pending(email: str) -> bool:
    """Socio, oppure con una richiesta di iscrizione in corso."""
    if not email:
        return False
    rx = re.compile(f"^{re.escape(email)}$", re.IGNORECASE)
    return bool(await db.members.find_one({"email": rx}) or await db.registrations.find_one({"email": rx}))

async def _enforce_solo_soci(payload: EventSignupCreate):
    """Eventi riservati ai soci: devono esserlo la persona principale e ogni accompagnatore (con la propria email)."""
    main_email = (payload.email or "").lower().strip()
    if not await _is_member_or_pending(main_email):
        raise HTTPException(
            status_code=403,
            detail="Questo evento è riservato ai soci Trama Viva. Per partecipare devi essere socio o avere una richiesta di iscrizione in corso."
        )
    guests = payload.ospiti or []
    if (payload.num_persone or 1) > len(guests) + 1:
        raise HTTPException(
            status_code=400,
            detail="Inserisci i dati di tutti gli accompagnatori: per gli eventi riservati ai soci servono nome, cognome ed email di ciascuno."
        )
    seen = {main_email}
    non_soci = []
    for idx, guest in enumerate(guests, start=2):
        label = f"{guest.nome} {guest.cognome}".strip() or f"Persona {idx}"
        guest_email = (guest.email or "").lower().strip()
        if not guest_email:
            raise HTTPException(
                status_code=400,
                detail=f"Inserisci l'email di {label}: per gli eventi riservati ai soci è obbligatoria."
            )
        if guest_email in seen:
            raise HTTPException(
                status_code=400,
                detail=f"L'email di {label} deve essere diversa da quella della persona principale e degli altri accompagnatori."
            )
        seen.add(guest_email)
        if not await _is_member_or_pending(guest_email):
            non_soci.append(label)
    if non_soci:
        names = non_soci[0] if len(non_soci) == 1 else ", ".join(non_soci[:-1]) + " e " + non_soci[-1]
        message = (
            f"{names} non è socio e deve procedere all'iscrizione."
            if len(non_soci) == 1
            else f"{names} non sono soci e devono procedere all'iscrizione."
        )
        raise HTTPException(status_code=403, detail={"message": message, "guests_not_members": True})

@router.post("/event-signup", dependencies=[Depends(verify_recaptcha("event_signup"))])
async def create_event_signup(payload: EventSignupCreate):
    _stamp_privacy(payload)
    # Controllo accesso: eventi solo soci
    event_doc = await db.events.find_one({"id": payload.event_id})
    if event_doc and event_doc.get("solo_soci"):
        await _enforce_solo_soci(payload)

    num_persone_req = payload.num_persone or 1
    available_spots = event_doc.get("spots", num_persone_req) if event_doc else num_persone_req

    def _insert_doc(signup_obj):
        d = signup_obj.model_dump()
        d["created_at"] = d["created_at"].isoformat()
        return d

    def _ospiti_str(signup_obj):
        return "; ".join(
            f"{g.nome} {g.cognome}" + (f" ({g.email})" if g.email else "")
            for g in (signup_obj.ospiti or [])
        ) or None

    event_date_str = ""
    if event_doc and event_doc.get("date"):
        try:
            from datetime import datetime as _dt
            event_date_str = _dt.strptime(event_doc["date"], "%Y-%m-%d").strftime("%-d %B %Y")
        except Exception:
            event_date_str = event_doc.get("date", "")

    email_svc = EmailService()

    # Caso split parziale: alcuni posti disponibili ma non abbastanza per il gruppo
    if 0 < available_spots < num_persone_req:
        confirmed_num = available_spots
        waitlist_num = num_persone_req - available_spots
        ospiti_list = [o.model_dump() if hasattr(o, "model_dump") else o for o in (payload.ospiti or [])]
        confirmed_ospiti = ospiti_list[:confirmed_num - 1]
        waitlist_ospiti = ospiti_list[confirmed_num - 1:]

        conf_data = payload.model_dump()
        conf_data["num_persone"] = confirmed_num
        conf_data["ospiti"] = confirmed_ospiti
        conf_obj = EventSignup(**conf_data, is_waitlist=False)
        await db.event_signups.insert_one(_insert_doc(conf_obj))

        wait_data = payload.model_dump()
        wait_data["num_persone"] = waitlist_num
        wait_data["ospiti"] = waitlist_ospiti
        # La donazione volontaria resta solo sulla parte confermata, altrimenti comparirebbe due volte
        wait_data["donazione_volontaria"] = None
        wait_obj = EventSignup(**wait_data, is_waitlist=True)
        await db.event_signups.insert_one(_insert_doc(wait_obj))

        try:
            admin_info = {
                "Evento": conf_obj.event_title,
                "Data": event_date_str or "—",
                "Nome": conf_obj.name,
                "Email": conf_obj.email,
                "Telefono": conf_obj.phone or "—",
                "Stato": f"⚡ Split — {confirmed_num} in attesa di conferma + {waitlist_num} in lista d'attesa",
            }
            ostr = _ospiti_str(conf_obj)
            if ostr:
                admin_info["Accompagnatori (confermati)"] = ostr
            await email_svc.send_admin_notification(subject="Prenotazione parziale evento", info=admin_info)
        except Exception as e:
            logger.warning(f"Notifica admin evento non inviata: {e}")

        result = conf_obj.model_dump(mode="json")
        result["split"] = {"confirmed_num": confirmed_num, "waitlist_num": waitlist_num}
        return result

    # Caso normale: tutti confermati o tutti in lista d'attesa
    is_waitlist = available_spots <= 0
    obj = EventSignup(**payload.model_dump(), is_waitlist=is_waitlist)
    await db.event_signups.insert_one(_insert_doc(obj))
    try:
        admin_subject = "Lista di attesa evento" if is_waitlist else "Nuova richiesta evento"
        admin_info = {
            "Evento": obj.event_title,
            "Data": event_date_str or "—",
            "Nome": obj.name,
            "Email": obj.email,
            "Telefono": obj.phone or "—",
        }
        if is_waitlist:
            admin_info["Stato"] = "⏳ Lista di attesa"
        ostr = _ospiti_str(obj)
        if ostr:
            admin_info["Accompagnatori"] = ostr
        await email_svc.send_admin_notification(subject=admin_subject, info=admin_info)
    except Exception as e:
        logger.warning(f"Notifica admin evento non inviata: {e}")
    result = obj.model_dump(mode="json")
    result["split"] = None
    return result

@router.get("/cancel-signup/{token}")
async def get_cancel_signup_info(token: str):
    signup = await db.event_signups.find_one({"cancel_token": token}, {"_id": 0, "id": 1, "name": 1, "email": 1, "event_title": 1, "event_id": 1, "confirmed": 1, "is_waitlist": 1})
    if not signup:
        raise HTTPException(status_code=404, detail="Prenotazione non trovata o link non valido")
    event_doc = await db.events.find_one({"id": signup["event_id"]}, {"_id": 0, "date": 1, "time": 1, "location": 1})
    return {
        "name": signup.get("name", ""),
        "event_title": signup.get("event_title", ""),
        "event_date": event_doc.get("date", "") if event_doc else "",
        "event_time": event_doc.get("time", "") if event_doc else "",
        "event_location": event_doc.get("location", "") if event_doc else "",
        "confirmed": signup.get("confirmed", False),
        "is_waitlist": signup.get("is_waitlist", False),
    }

@router.post("/cancel-signup/{token}")
async def perform_cancel_signup(token: str):
    signup = await db.event_signups.find_one({"cancel_token": token}, {"_id": 0})
    if not signup:
        raise HTTPException(status_code=404, detail="Prenotazione non trovata o link non valido")
    # Se era confermata, rimette i posti
    if signup.get("confirmed"):
        num_persone = signup.get("num_persone", 1)
        await db.events.update_one({"id": signup["event_id"]}, {"$inc": {"spots": num_persone}})
    await db.event_signups.delete_one({"cancel_token": token})
    # Conta quanti in lista di attesa per notifica admin
    waitlist_count = await db.event_signups.count_documents({"event_id": signup["event_id"], "is_waitlist": True})
    try:
        admin_info = {
            "Evento": signup.get("event_title", ""),
            "Nome": signup.get("name", ""),
            "Email": signup.get("email", ""),
        }
        if waitlist_count > 0:
            admin_info["Lista di attesa"] = f"{waitlist_count} person{'a' if waitlist_count == 1 else 'e'}"
        await EmailService().send_admin_notification(subject="Cancellazione prenotazione evento", info=admin_info)
    except Exception as e:
        logger.warning(f"Notifica admin cancellazione non inviata: {e}")
    return {"ok": True}
