"""Catalogo dei sentieri campani del club TRAMonti.

I dati di partenza vengono solo da fonti ufficiali e sono riportati come li scrive la fonte
(lunghezze, durate e difficoltà sono testi, non numeri ricalcolati): ogni sentiero porta il
link alla sua scheda e la data in cui è stata controllata. Quello che la fonte non dice resta
vuoto. Le uscite del club (eventi della categoria TRAMonti) si collegano a un sentiero con
il campo `sentiero_id` dell'evento.
"""
import re
import uuid
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, field_validator

from auth import richiede
from core import _clean_http_url, db, logger, make_slug

router = APIRouter(prefix="/api")

TRAMONTI_CATEGORY = "TRAMonti"
VERIFICATO_IL = "2026-12-20"

_PARCO_VESUVIO = "Parco Nazionale del Vesuvio"
_SENTIERO_ITALIA = "Sentiero Italia CAI"
_AVVISO_PARCO = ("La rete dei sentieri del Parco è in riqualificazione: prima di partire controlla "
                 "sulla scheda ufficiale se il sentiero è aperto.")


def _vesuvio(numero, nome, slug_pagina, difficolta, lunghezza, durata, quota_max, partenza, descrizione, avvisi=""):
    return {
        "codice": f"Sentiero {numero}",
        "nome": nome,
        "zona": "Vesuvio",
        "difficolta": difficolta,
        "lunghezza": lunghezza,
        "durata": durata,
        "dislivello": "",
        "quota_max": quota_max,
        "partenza": partenza,
        "descrizione": descrizione,
        "avvisi": " ".join(x for x in (avvisi, _AVVISO_PARCO) if x),
        "fonte_nome": _PARCO_VESUVIO,
        "fonte_url": f"https://www.parconazionaledelvesuvio.it/visita-il-parco/i-sentieri-del-vesuvio/{slug_pagina}/",
    }


def _tappa(codice, da_a, zona, km, durata, salita, discesa, quote, descrizione, avvisi=""):
    return {
        "codice": f"SI {codice}",
        "nome": da_a,
        "zona": zona,
        "difficolta": "",  # la scheda indica solo «Escursionismo»
        "lunghezza": f"{km} km",
        "durata": f"{durata} (andata)",
        "dislivello": f"+{salita} m / −{discesa} m",
        "quota_max": "",
        "partenza": f"Quota di partenza e arrivo: {quote} m",
        "descrizione": descrizione,
        "avvisi": avvisi,
        "fonte_nome": _SENTIERO_ITALIA,
        "fonte_url": f"https://sentieroitalia.cai.it/track/si-{codice.lower()}/",
    }


# Parco Nazionale del Vesuvio: schede dei singoli sentieri sul sito del Parco (lette il 20/12/2026).
_SENTIERI_VESUVIO = [
    _vesuvio(1, "La Valle dell'Inferno", "la-valle-dell-inferno", "Alta (percorso lungo)", "12.390 m a/r", "7 ore a/r",
             "1.000 m s.l.m.", "Ottaviano / Monte Somma",
             "Gli ambienti più rappresentativi del Parco, tra pineta, bosco misto e la Valle dell'Inferno.",
             "Il collegamento con il sentiero 6 è chiuso per lavori."),
    _vesuvio(2, "Lungo i Cognoli", "lungo-i-cognoli", "Alta", "8.134 m a/r", "8 ore a/r", "1.112 m s.l.m.",
             "Ottaviano / Monte Somma",
             "Percorso panoramico tra pineta, castagneto e macchia fino alla lava nuda.",
             "Il tratto verso Somma Vesuviana è indicato come temporaneamente non fruibile."),
    _vesuvio(3, "Il Monte Somma", "il-monte-somma", "Alta", "7.650 m a/r", "5 ore a/r", "1.132 m s.l.m.",
             "Somma Vesuviana",
             "Anello fino a Punta Nasone, la cima più alta del Monte Somma.",
             "Il tratto da Somma Vesuviana è indicato come temporaneamente non fruibile."),
    _vesuvio(4, "Attraverso la Riserva Tirone", "attraverso-la-riserva-tirone", "Media (percorso lungo e pendente)",
             "11.260 m a/r", "6 ore a/r", "625 m s.l.m.", "S.P. Ercolano-Vesuvio",
             "Percorso ampio e in gran parte pianeggiante nella Riserva Tirone-Alto Vesuvio, tra pinete e orchidee.",
             "Aperto il sabato e la domenica, dalle 9:00 alle 16:00 (ultimo ingresso alle 15:00)."),
    _vesuvio(5, "Il Gran Cono", "il-gran-cono", "Bassa (pendente, facile e breve)", "4.010 m a/r",
             "2 ore e mezza a/r", "1.175 m s.l.m.", "San Vito (Ercolano)",
             "La salita al cratere dal versante di Ercolano, con la vista sul Golfo di Napoli.",
             "Si entra solo con il biglietto comprato online. Al momento l'anello completo non è percorribile per lavori."),
    _vesuvio(6, "La Strada Matrone", "la-strada-matrone", "Media (pendente lungo, asfaltato)", "14.175 m a/r",
             "7 ore a/r", "1.060 m s.l.m.", "Via Cifelli (Trecase)",
             "L'antica strada dei fratelli Matrone verso il Gran Cono: prima asfaltata, poi sterrata."),
    _vesuvio(7, "Il Vallone della Profica", "il-vallone-della-profica", "Media", "4.382 m a/r", "3 ore a/r",
             "730 m s.l.m.", "San Giuseppe Vesuviano, località Santa Maria alla Scala",
             "Itinerario agricolo sul versante meno conosciuto del Monte Somma, tra frutteti e castagneti."),
    _vesuvio(8, "Il Trenino a Cremagliera", "il-trenino-a-cremagliera", "Media (percorso pendente)", "2.906 m a/r",
             "2 ore a/r", "538 m s.l.m.", "San Sebastiano al Vesuvio",
             "Il vecchio tracciato del trenino a cremagliera verso il Vesuvio.",
             "Indicato dal Parco come non fruibile, in attesa di manutenzione."),
    _vesuvio(9, "Il Fiume di Lava", "il-fiume-di-lava", "Bassa", "1.039 m a/r", "1 ora a/r", "568 m s.l.m.",
             "Via Contrada Osservatorio, Ercolano",
             "Una passeggiata breve su una colata lavica del 1944, vicino all'Osservatorio Vesuviano."),
    _vesuvio(10, "L'Olivella", "l-olivella", "Bassa", "3.730 m a/r", "2 ore e mezza a/r", "370 m s.l.m.",
             "Via Ulivella, Sant'Anastasia",
             "Uno stradello tra vigneti e frutteti fino alle sorgenti dell'Olivella.",
             "Indicato dal Parco come non fruibile, in attesa di manutenzione."),
    _vesuvio(11, "La Pineta di Terzigno", "la-pineta-di-terzigno-2", "Bassa", "1.500 m a/r", "30 minuti a/r",
             "211 m s.l.m.", "Via Vecchia Campitelli, Terzigno",
             "Una passerella in legno in piano dentro una pineta, adatta anche a chi ha difficoltà motorie."),
]

# Sentiero Italia CAI: tappe con «Regione: Campania» nelle schede ufficiali (lette il 20/12/2026).
# La zona è il massiccio o l'area che la tappa attraversa (come la descrive la scheda).
_TAPPE_SENTIERO_ITALIA = [
    _tappa("S02", "Sanza – Rifugio Cervati", "Cilento", "10,3", "4 h 30 min", "1.185", "119", "558 / 1.624",
           "Tappa breve e molto in salita, lungo il Vallone Secco fino al rifugio sotto il Monte Cervati."),
    _tappa("S03", "Rifugio Cervati – Piaggine", "Cilento", "16,0", "4 h 00 min", "348", "1.353", "1.626 / 621",
           "Quasi tutta in discesa dal rifugio a Piaggine, passando per il santuario e la grotta del Cervato."),
    _tappa("S04", "Piaggine – Casone Aresta", "Cilento", "35,1", "11 h 00 min", "1.898", "1.368", "634 / 1.163",
           "Tappa lunga e con forte dislivello che lambisce il Vallo di Diano, passando per Monte Motola."),
    _tappa("S05", "Casone Aresta – Sicignano degli Alburni", "Alburni", "14,3", "4 h 30 min", "743", "1.274",
           "1.159 / 627", "Tra le cime calcaree degli Alburni, sul Monte Panormo, poi giù fino a Sicignano."),
    _tappa("S06", "Sicignano degli Alburni – Contursi Terme", "Picentini", "20,1", "5 h 00 min", "472", "833",
           "614 / 253", "Dal Parco del Cilento verso quello dei Picentini, fino al centro storico di Contursi Terme."),
    _tappa("S07", "Contursi Terme – Senerchia", "Picentini", "16,4", "4 h 45 min", "671", "329", "248 / 591",
           "Lungo la via delle Terme e la località Mefita, poi risalita a Senerchia sotto il Monte Boscotiello."),
    _tappa("S08", "Senerchia – Acerno", "Picentini", "24,7", "8 h 00 min", "1.461", "1.342", "598 / 717",
           "Tappa lunga e impegnativa sui crinali fino al Monte Polveracchio, poi discesa ad Acerno."),
    _tappa("S09", "Acerno – Casa Rocchi", "Picentini", "16,0", "4 h 45 min", "749", "645", "713 / 817",
           "Nel cuore dei Picentini, con saliscendi sotto i 1000 metri e la Grotta dello Scalandrone."),
    _tappa("S10", "Bivio Casa Rocchi – Piano di Verteglia", "Picentini", "10,9", "3 h 45 min", "707", "318",
           "812 / 1.201", "Breve e quasi tutta in salita, dalla valle del Sabato al Piano di Verteglia."),
    _tappa("S11", "Piano di Verteglia – Serino", "Picentini", "13,6", "4 h 15 min", "670", "1.428", "1.203 / 444",
           "Dal Piano di Verteglia giù fino a Serino."),
    _tappa("S12", "Serino – Monteforte (Alvanella)", "Partenio", "22,5", "6 h 15 min", "866", "901", "443 / 408",
           "Tappa di trasferimento dai Picentini al Partenio, in un arco attorno ad Avellino."),
    _tappa("S13", "Monteforte (Alvanella) – Bivio Ospedaletto", "Partenio", "7,4", "3 h 00 min", "761", "178",
           "409 / 993", "Breve avvicinamento al Partenio, in salita verso il Santuario di Montevergine."),
    _tappa("S14", "Bivio Ospedaletto – Rifugio Piano di Lauro", "Partenio", "15,3", "5 h 00 min", "959", "702",
           "989 / 1.246", "Attraverso il Partenio dal Santuario di Montevergine fino al rifugio, tra saliscendi e crinale."),
    _tappa("S15", "Rifugio Piano di Lauro – Bucciano", "Partenio", "20,2", "4 h 45 min", "261", "1.161",
           "1.242 / 342", "Discesa nella Valle Caudina, passando per Montesarchio, fino a Bucciano."),
    _tappa("S16", "Bucciano – Piano di Prata", "Taburno Camposauro", "19,0", "6 h 30 min", "1.284", "750",
           "344 / 878", "Salita al Monte Taburno e saliscendi lungo il massiccio fino alla Piana di Prata."),
    _tappa("S17", "Piano di Prata – Telese", "Taburno Camposauro", "22,6", "5 h 30 min", "476", "1.283",
           "882 / 76", "Sotto il Camposauro e poi giù nella Valle Telesina."),
    _tappa("S18", "Telese – Faicchio", "Sannio", "12,9", "3 h 30 min", "444", "353", "79 / 170",
           "Attraverso la Valle Telesina, tra colline e San Salvatore Telesino, fino a Faicchio."),
    _tappa("S19", "Faicchio – San Potito Sannitico", "Sannio", "21,0", "7 h 15 min", "1.477", "1.400", "175 / 251",
           "L'ingresso nel Sannio, con Gioia Sannitica e il Monte Sant'Angiolillo.",
           "La scheda segnala alberi caduti nel tratto nel bosco."),
    _tappa("S20", "San Potito Sannitico – San Gregorio Matese", "Matese", "8,5", "3 h 00 min", "595", "105",
           "251 / 741", "Tappa non impegnativa da Piedimonte Matese a San Gregorio Matese.",
           "La scheda riporta un avviso del 2 settembre 2021 sulla percorribilità."),
    _tappa("S21", "San Gregorio Matese – Campitello Matese", "Matese", "13,1", "5 h 00 min", "1.162", "482",
           "751 / 1.432", "Mulattiera nella faggeta fino al Lago del Matese, poi su al passo e giù a Campitello.",
           "La scheda riporta un avviso del 2 settembre 2021 sulla percorribilità."),
    # Variante dei Monti Lattari
    _tappa("S13S", "Contrada – Mercato San Severino", "Monti Lattari", "14,7", "4 h 30 min", "756", "1.031",
           "426 / 151", "Prima tappa della variante dei Monti Lattari, verso Salerno, fino a Mercato San Severino."),
    _tappa("S14S", "Mercato San Severino – Varco della Foce", "Monti Lattari", "11,7", "4 h 00 min", "796", "430",
           "148 / 515", "Sul crinale tra la valle dell'Irno e la conca di Cava de' Tirreni.",
           "La scheda riporta un avviso del 28 luglio 2021 su vegetazione e orientamento."),
    _tappa("S15S", "Varco della Foce – Corpo di Cava", "Monti Lattari", "9,9", "3 h 00 min", "428", "597",
           "508 / 339", "Attorno alla conca di Cava de' Tirreni, verso Vietri sul Mare, poi su a Corpo di Cava."),
    _tappa("S16S", "Corpo di Cava – Avvocata", "Monti Lattari", "5,6", "2 h 30 min", "692", "151", "345 / 886",
           "Breve salita dalla sorgente Capodacqua alla sella di Avvocata, con la vista sulla Costiera."),
    _tappa("S17S", "Avvocata – Valico di Chiunzi", "Monti Lattari", "12,5", "4 h 15 min", "802", "1.065",
           "887 / 624", "Sul crinale dei Monti Lattari sopra la Costiera Amalfitana, con il Monte Finestra."),
    _tappa("S18S", "Valico di Chiunzi – Rifugio Santa Maria dei Monti", "Monti Lattari", "10,6", "4 h 00 min",
           "899", "501", "644 / 1.043", "Lungo il crinale fino al Monte Cerreto, poi discesa al rifugio."),
    _tappa("S19S", "Rifugio Santa Maria dei Monti – Faito", "Monti Lattari", "10,1", "3 h 15 min", "588", "451",
           "1.042 / 1.179", "Dal rifugio di Santa Maria dei Monti fino al Monte Faito."),
    _tappa("S20S", "Faito – Colli di Fontanelle", "Monti Lattari", "15,4", "4 h 45 min", "723", "1.588",
           "1.192 / 326", "Lungo la cresta sud della catena, dal Faito a Colli di San Pietro passando per il Monte Comune."),
    _tappa("S21S", "Colli di Fontanelle – Termini", "Monti Lattari", "16,9", "5 h 45 min", "1.092", "1.097",
           "329 / 325", "L'Alta Via dei Monti Lattari, un tratto impervio fino a Punta Campanella e Termini."),
]

SENTIERI_DI_PARTENZA = _SENTIERI_VESUVIO + _TAPPE_SENTIERO_ITALIA


def _slug_sentiero(s: dict) -> str:
    return make_slug(f"{s['codice']} {s['nome']}" if s.get("fonte_nome") == _SENTIERO_ITALIA else s["nome"])


async def ensure_sentieri_seed():
    """Carica una volta sola i sentieri di partenza (quelli già presenti, anche modificati, restano)."""
    if await db.app_meta.find_one({"_id": "sentieri_seed_v1"}):
        return
    try:
        await db.app_meta.insert_one({"_id": "sentieri_seed_v1", "at": datetime.now(timezone.utc).isoformat()})
    except Exception:
        return  # un'altra richiesta sta già caricando
    try:
        now = datetime.now(timezone.utc).isoformat()
        for order, s in enumerate(SENTIERI_DI_PARTENZA):
            slug = _slug_sentiero(s)
            if await db.sentieri.find_one({"slug": slug}):
                continue
            await db.sentieri.insert_one({
                **s, "id": str(uuid.uuid4()), "slug": slug, "order": order, "published": True,
                "verificato_il": VERIFICATO_IL, "cover_url": "", "maps_url": "",
                "created_at": now, "updated_at": now,
            })
    except Exception:
        logger.exception("Caricamento dei sentieri non riuscito")
        await db.app_meta.delete_one({"_id": "sentieri_seed_v1"})
        raise


class SentieroIn(BaseModel):
    nome: str
    codice: str = ""
    zona: str = ""
    difficolta: str = ""
    lunghezza: str = ""
    durata: str = ""
    dislivello: str = ""
    quota_max: str = ""
    partenza: str = ""
    descrizione: str = ""
    avvisi: str = ""
    fonte_nome: str = ""
    fonte_url: str = ""
    verificato_il: str = ""
    maps_url: str = ""
    cover_url: str = ""
    published: bool = True

    @field_validator("nome")
    @classmethod
    def _nome(cls, v):
        v = (v or "").strip()
        if not v:
            raise ValueError("Il nome è obbligatorio")
        return v[:140]

    @field_validator("codice", "zona", "difficolta", "lunghezza", "durata", "dislivello", "quota_max",
                     "fonte_nome", "verificato_il")
    @classmethod
    def _corti(cls, v):
        return (v or "").strip()[:120]

    @field_validator("partenza", "avvisi")
    @classmethod
    def _medi(cls, v):
        return (v or "").strip()[:600]

    @field_validator("descrizione")
    @classmethod
    def _lunghi(cls, v):
        return (v or "").strip()[:4000]

    @field_validator("fonte_url", "maps_url", "cover_url")
    @classmethod
    def _url(cls, v):
        v = (v or "").strip()
        if not v:
            return ""
        if len(v) > 600 or not re.match(r"^https?://", v, flags=re.I):
            raise ValueError("Il link deve iniziare con https://")
        return _clean_http_url(v) or v


def _pubblico(s: dict) -> dict:
    s = {k: v for k, v in s.items() if k != "_id"}
    return s


async def _uscite_per_sentiero(ids: List[str]) -> dict:
    """Uscite del club collegate ai sentieri: id sentiero -> elenco di {id, slug, title, date}."""
    out = {}
    if not ids:
        return out
    cur = db.events.find({"sentiero_id": {"$in": ids}},
                         {"_id": 0, "id": 1, "slug": 1, "title": 1, "date": 1, "sentiero_id": 1})
    for ev in await cur.to_list(2000):
        out.setdefault(ev["sentiero_id"], []).append(
            {"id": ev["id"], "slug": ev.get("slug"), "title": ev.get("title"), "date": ev.get("date")})
    for lst in out.values():
        lst.sort(key=lambda e: e.get("date") or "", reverse=True)
    return out


@router.get("/sentieri")
async def list_sentieri():
    await ensure_sentieri_seed()
    items = await db.sentieri.find({"published": True}, {"_id": 0}).sort("order", 1).to_list(1000)
    uscite = await _uscite_per_sentiero([s["id"] for s in items])
    for s in items:
        s["uscite"] = uscite.get(s["id"], [])
    return items


@router.get("/sentieri/{slug}")
async def get_sentiero(slug: str):
    await ensure_sentieri_seed()
    s = await db.sentieri.find_one({"slug": slug, "published": True}, {"_id": 0})
    if not s:
        raise HTTPException(status_code=404, detail="Sentiero non trovato")
    s["uscite"] = (await _uscite_per_sentiero([s["id"]])).get(s["id"], [])
    return s


# ---------- Admin ----------

@router.get("/admin/sentieri", dependencies=[Depends(richiede("eventi.gestisci"))])
async def admin_list_sentieri():
    await ensure_sentieri_seed()
    items = await db.sentieri.find({}, {"_id": 0}).sort("order", 1).to_list(1000)
    uscite = await _uscite_per_sentiero([s["id"] for s in items])
    for s in items:
        s["uscite"] = uscite.get(s["id"], [])
    return items


async def _slug_libero(nome: str, escludi_id: Optional[str] = None) -> str:
    base = make_slug(nome) or "sentiero"
    slug, n = base, 2
    while True:
        q = {"slug": slug}
        if escludi_id:
            q["id"] = {"$ne": escludi_id}
        if not await db.sentieri.find_one(q):
            return slug
        slug, n = f"{base}-{n}", n + 1


@router.post("/admin/sentieri", dependencies=[Depends(richiede("eventi.gestisci"))])
async def admin_create_sentiero(body: SentieroIn):
    now = datetime.now(timezone.utc).isoformat()
    last = await db.sentieri.find_one({}, {"_id": 0, "order": 1}, sort=[("order", -1)])
    doc = {**body.model_dump(), "id": str(uuid.uuid4()), "slug": await _slug_libero(body.nome),
           "order": (last or {}).get("order", -1) + 1, "created_at": now, "updated_at": now}
    await db.sentieri.insert_one(doc)
    return _pubblico(doc)


@router.put("/admin/sentieri/{sentiero_id}", dependencies=[Depends(richiede("eventi.gestisci"))])
async def admin_update_sentiero(sentiero_id: str, body: SentieroIn):
    old = await db.sentieri.find_one({"id": sentiero_id}, {"_id": 0})
    if not old:
        raise HTTPException(status_code=404, detail="Sentiero non trovato")
    update = {**body.model_dump(), "updated_at": datetime.now(timezone.utc).isoformat()}
    await db.sentieri.update_one({"id": sentiero_id}, {"$set": update})
    return {**old, **update}


@router.delete("/admin/sentieri/{sentiero_id}", dependencies=[Depends(richiede("eventi.gestisci"))])
async def admin_delete_sentiero(sentiero_id: str):
    res = await db.sentieri.delete_one({"id": sentiero_id})
    if not res.deleted_count:
        raise HTTPException(status_code=404, detail="Sentiero non trovato")
    # le uscite che lo usavano restano, senza sentiero
    await db.events.update_many({"sentiero_id": sentiero_id}, {"$set": {"sentiero_id": ""}})
    return {"ok": True}
