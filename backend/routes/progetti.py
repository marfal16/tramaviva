"""Pagina Progetti e gallerie fotografiche degli eventi."""
import re
import uuid
from fastapi import APIRouter, HTTPException, Depends
from pydantic import BaseModel, Field, field_validator
from typing import List, Optional
from datetime import datetime, timezone
from core import _clean_http_url, _upload_to_cloudinary, db, make_slug
from auth import richiede, richiede_su_evento

router = APIRouter(prefix="/api")


# Ogni progetto ha una scheda (titolo, colore, icona, foto) e una pagina con introduzione e "argomenti"
# (titolo + testo + foto + link). Le foto sono su Cloudinary: nel database restano solo gli indirizzi.
PROJECT_ICONS = ["wine", "mountain", "stethoscope", "laptop", "heart", "palette", "users", "sparkles",
                 "book", "scissors", "shield", "leaf", "film", "briefcase", "bus", "fish", "sushi", "utensils", "music", "volleyball"]

PROJECT_COLORS = ["green", "bordeaux", "orange", "sky", "deep", "mint"]

class ProjectTopic(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()), max_length=64)
    title: str = Field(default="", max_length=120)
    text: str = Field(default="", max_length=4000)
    image_url: Optional[str] = Field(default=None, max_length=600)
    image_alt: str = Field(default="", max_length=200)  # descrizione della foto per chi usa lo screen reader
    link_url: Optional[str] = Field(default=None, max_length=600)
    link_label: Optional[str] = Field(default=None, max_length=60)

    @field_validator("image_url", "link_url")
    @classmethod
    def _check_url(cls, v):
        return _clean_http_url(v)

class ProjectIn(BaseModel):
    title: str = Field(min_length=1, max_length=100)
    tag: str = Field(default="", max_length=60)
    summary: str = Field(default="", max_length=400)
    icon: str = "sparkles"
    color: str = "green"
    cover_url: Optional[str] = Field(default=None, max_length=600)
    # Pagina del sito che ha già il progetto (es. /cineforum): se c'è, la scheda porta lì invece che a /progetti/slug
    page_url: Optional[str] = Field(default=None, max_length=200)
    intro_title: str = Field(default="", max_length=150)
    intro_text: str = Field(default="", max_length=8000)
    # Gli eventi del progetto sono quelli con categoria = nome del progetto. Qui si sceglie di mostrare in pagina
    # anche gli eventi di altri progetti o club (es. la Bottega mostra i Laboratori Artistici).
    event_categories: List[str] = Field(default_factory=list, max_length=10)
    # Ambiti d'azione a cui appartiene il progetto (slug): il primo è quello principale
    ambiti: List[str] = Field(default_factory=list, max_length=10)
    topics: List[ProjectTopic] = Field(default_factory=list, max_length=30)
    # Progetti come la Bottega, dove contano prima gli argomenti (le vetrine) e gli eventi sono un di più:
    # niente «Prossimo appuntamento» in copertina e nella scheda, eventi in fondo alla pagina.
    events_secondary: bool = False
    topics_title: str = Field(default="", max_length=80)   # titolo sopra gli argomenti, es. «In vetrina»
    events_title: str = Field(default="", max_length=80)   # titolo della sezione eventi, es. «Laboratori creativi»
    published: bool = True

    @field_validator("cover_url")
    @classmethod
    def _check_cover(cls, v):
        return _clean_http_url(v)

    @field_validator("page_url")
    @classmethod
    def _check_page(cls, v):
        # solo indirizzi interni al sito: /cineforum sì, //altrosito o https://... no
        v = (v or "").strip()
        if not v:
            return None
        if not re.fullmatch(r"/[A-Za-z0-9\-_/#?=&.%]*", v) or v.startswith("//"):
            raise ValueError("La pagina deve essere un indirizzo del sito che inizia con /, per esempio /cineforum")
        return v

    @field_validator("icon")
    @classmethod
    def _check_icon(cls, v):
        return v if v in PROJECT_ICONS else "sparkles"

    @field_validator("color")
    @classmethod
    def _check_color(cls, v):
        return v if v in PROJECT_COLORS else "green"

    @field_validator("ambiti")
    @classmethod
    def _check_ambiti(cls, v):
        out = []
        for a in v:
            a = str(a).strip()[:80]
            if a and a not in out:
                out.append(a)
        return out

class ProjectOrder(BaseModel):
    ids: List[str] = Field(max_length=100)

class ProjectImageIn(BaseModel):
    image_data: str = Field(max_length=8_000_000)

# Progetti di partenza (sono quelli che prima stavano nella sezione "Attività" della homepage).
# I testi di introduzione sono una bozza: si cambiano dall'admin, scheda Progetti.
_DEFAULT_PROJECTS = [
    {
        "slug": "laboratori-eventi-sociali", "title": "Laboratori & Eventi Sociali", "tag": "4 chiacchiere",
        "summary": "Hai trovato il posto perfetto per l'aperitivo dei tuoi sogni, ma cerchi amici che ti somiglino per andarci? Uniamo posti e persone belle per momenti di vera socialità.",
        "icon": "wine", "color": "green",
        "intro_title": "Stare insieme è un modo di prendersi cura",
        "intro_text": "Un aperitivo, un laboratorio creativo, una serata a tema: sono pretesti semplici per conoscersi davvero. Organizziamo momenti pensati perché chi arriva da solo trovi subito un posto a tavola.\n\nNon servono competenze né presentazioni: basta la voglia di esserci.",
        "event_categories": ["Eventi Sociali", "Laboratori Artistici"],
    },
    {
        "slug": "passeggiate-di-gruppo", "title": "Passeggiate di Gruppo", "tag": "Passo dopo passo",
        "summary": "Parchi, sentieri urbani, trekking brevi. Si parla meglio quando si cammina.",
        "icon": "mountain", "color": "bordeaux",
        "intro_title": "Si parla meglio quando si cammina",
        "intro_text": "Parchi, sentieri urbani, trekking brevi. Camminare insieme toglie la fretta e rende le conversazioni più facili, anche tra persone che non si sono mai viste.\n\nOgni uscita è pensata con un ritmo tranquillo, per godersi il percorso e la compagnia.",
        "event_categories": ["Passeggiate"],
    },
    {
        "slug": "prevenzione-e-salute", "title": "Prevenzione e Salute", "tag": "Fili di benessere",
        "summary": "Giornate con medici volontari. Prevenzione e benessere vicini alle persone.",
        "icon": "stethoscope", "color": "orange",
        "intro_title": "Pensiamo che la salute sia importante",
        "intro_text": "Prendersi cura di sé non dovrebbe essere un lusso né un pensiero da rimandare. Per questo organizziamo giornate di prevenzione con medici volontari, vicino alle persone.\n\nInformarsi, fare un controllo, scambiare due parole con un professionista: sono piccoli passi che possono fare una grande differenza. Qui raccontiamo quello che abbiamo fatto e quello che stiamo preparando.",
        "event_categories": ["Screening Salute"],
    },
    {
        "slug": "intelligenza-artificiale", "title": "Intelligenza Artificiale", "tag": "Zero paura del click",
        "summary": "Per chi vuole capire, senza sentirsi dire «ma come, non lo sai fare?» Ci siamo noi, con corsi e formazione sulle nuove tecnologie informatiche e non.",
        "icon": "laptop", "color": "sky",
        "intro_title": "Capire le nuove tecnologie, senza paura",
        "intro_text": "Per chi vuole capire come funzionano gli strumenti di oggi, senza sentirsi dire «ma come, non lo sai fare?». Con corsi e momenti di formazione spieghiamo con calma, partendo dalle domande di chi partecipa.\n\nSi va al ritmo di chi c'è, senza dare nulla per scontato.",
        "event_categories": ["Corsi IT"],
    },
]

async def _ensure_projects_seed():
    """Alla prima richiesta crea i 4 progetti di partenza. Si fa una volta sola: se poi li cancelli, non tornano."""
    if await db.app_meta.find_one({"_id": "projects_seeded"}):
        return
    try:
        await db.app_meta.insert_one({"_id": "projects_seeded", "at": datetime.now(timezone.utc).isoformat()})
    except Exception:  # qualcun altro lo sta già facendo
        return
    try:
        if await db.projects.count_documents({}) == 0:
            now = datetime.now(timezone.utc).isoformat()
            docs = []
            for i, p in enumerate(_DEFAULT_PROJECTS):
                docs.append({**p, "id": str(uuid.uuid4()), "order": i, "published": True,
                             "cover_url": None, "topics": [], "created_at": now, "updated_at": now})
            await db.projects.insert_many(docs)
    except Exception:
        await db.app_meta.delete_one({"_id": "projects_seeded"})
        raise

@router.get("/projects")
async def list_projects():
    await _ensure_ambiti_seed()
    await _ensure_cultura_v2()
    await _ensure_bar_dello_sport()
    await ensure_categorie_eventi()
    return await db.projects.find(
        {"published": True}, {"_id": 0, "topics": 0, "intro_text": 0}
    ).sort("order", 1).to_list(100)

@router.get("/projects/{slug}")
async def get_project(slug: str):
    await _ensure_projects_seed()
    doc = await db.projects.find_one({"slug": slug, "published": True}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Progetto non trovato")
    return doc

@router.get("/admin/projects", dependencies=[Depends(richiede("contenuti.gestisci"))])
async def admin_list_projects():
    await _ensure_ambiti_seed()
    await _ensure_cultura_v2()
    await _ensure_bar_dello_sport()
    await ensure_categorie_eventi()
    return await db.projects.find({}, {"_id": 0}).sort("order", 1).to_list(100)

@router.post("/admin/projects/upload-image", dependencies=[Depends(richiede("contenuti.gestisci"))])
async def admin_project_upload_image(payload: ProjectImageIn):
    if not payload.image_data.startswith("data:image/"):
        raise HTTPException(status_code=400, detail="Il file non è un'immagine")
    url = await _upload_to_cloudinary(payload.image_data, folder="tramaviva/projects")
    if not url:
        raise HTTPException(status_code=503, detail="Caricamento foto non disponibile al momento: riprova, oppure incolla l'indirizzo di una foto già online.")
    return {"url": url}

@router.post("/admin/projects/reorder", dependencies=[Depends(richiede("contenuti.gestisci"))])
async def admin_reorder_projects(body: ProjectOrder):
    for i, pid in enumerate(body.ids):
        await db.projects.update_one({"id": pid}, {"$set": {"order": i}})
    return {"ok": True}

@router.post("/admin/projects", dependencies=[Depends(richiede("contenuti.gestisci"))])
async def admin_create_project(body: ProjectIn):
    await _ensure_projects_seed()
    await _nome_libero(body.title)
    base = make_slug(body.title)
    slug, n = base, 2
    while await db.projects.find_one({"slug": slug}, {"_id": 0, "id": 1}):
        slug, n = f"{base}-{n}", n + 1
    last = await db.projects.find({}, {"_id": 0, "order": 1}).sort("order", -1).to_list(1)
    now = datetime.now(timezone.utc).isoformat()
    doc = {**body.model_dump(), "id": str(uuid.uuid4()), "slug": slug,
           "order": (last[0].get("order", 0) + 1) if last else 0, "created_at": now, "updated_at": now}
    await db.projects.insert_one(dict(doc))
    return doc

# Il nome di un progetto è anche la categoria dei suoi eventi: non può essere quello di un altro progetto o di un club
_NOMI_CLUB = {"club del libro", "cineforum", "la trama è tratta", "tramonti"}


async def _nome_libero(title: str, project_id: str = ""):
    t = (title or "").strip()
    if t.lower() in _NOMI_CLUB:
        raise HTTPException(status_code=400, detail="Questo nome è già di un club: scegline un altro")
    for p in await db.projects.find({"id": {"$ne": project_id}}, {"_id": 0, "title": 1}).to_list(200):
        if (p.get("title") or "").strip().lower() == t.lower():
            raise HTTPException(status_code=400, detail="C'è già un progetto con questo nome")


@router.put("/admin/projects/{project_id}", dependencies=[Depends(richiede("contenuti.gestisci"))])
async def admin_update_project(project_id: str, body: ProjectIn):
    # l'indirizzo (slug) resta quello iniziale, così i link già condivisi continuano a funzionare
    update = {**body.model_dump(), "updated_at": datetime.now(timezone.utc).isoformat()}
    before = await db.projects.find_one({"id": project_id}, {"_id": 0, "title": 1})
    if not before:
        raise HTTPException(status_code=404, detail="Progetto non trovato")
    if body.title != before.get("title"):
        await _nome_libero(body.title, project_id)
    res = await db.projects.update_one({"id": project_id}, {"$set": update})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Progetto non trovato")
    await _rinomina_categoria(before.get("title"), body.title)
    return await db.projects.find_one({"id": project_id}, {"_id": 0})

@router.delete("/admin/projects/{project_id}", dependencies=[Depends(richiede("contenuti.gestisci"))])
async def admin_delete_project(project_id: str):
    res = await db.projects.delete_one({"id": project_id})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Progetto non trovato")
    return {"ok": True}

# ----- Ambiti d'azione -----
# Gli ambiti dicono cosa sta a cuore all'associazione (Socialità, Cultura...); i progetti mostrano cosa facciamo
# in concreto in ciascuno. Nella pagina /progetti ogni ambito ha il suo racconto e, sotto, i suoi progetti.
class AmbitoIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    icon: str = "sparkles"
    color: str = "green"
    heart_title: str = Field(default="", max_length=150)   # «Cosa ci sta a cuore», in una frase
    heart_text: str = Field(default="", max_length=4000)

    @field_validator("icon")
    @classmethod
    def _check_icon(cls, v):
        return v if v in PROJECT_ICONS else "sparkles"

    @field_validator("color")
    @classmethod
    def _check_color(cls, v):
        return v if v in PROJECT_COLORS else "green"

# Testi di partenza: sono una bozza, si cambiano dall'admin (scheda Progetti, «Ambiti»).
_DEFAULT_AMBITI = [
    {
        "slug": "socialita", "name": "Socialità", "icon": "users", "color": "green",
        "heart_title": "Non immagini quante persone fantastiche abitano vicino a te",
        "heart_text": "Viviamo in un tempo pieno di connessioni e povero di incontri. Per noi le relazioni sono la prima forma di benessere: per questo creiamo occasioni semplici per ritrovarsi di persona, conoscersi e sentirsi parte di una comunità.\n\nCi sta a cuore che chi arriva da solo trovi subito un posto a tavola, e che giovani, meno giovani e chi sta nel mezzo possano stare insieme senza etichette.",
    },
    {
        "slug": "cultura", "name": "Cultura", "icon": "book", "color": "bordeaux",
        "heart_title": "La cultura si fa insieme",
        "heart_text": "Un libro, un film, una storia del nostro territorio: sono pretesti per pensare, confrontarsi e guardare il mondo con occhi diversi.\n\nCi sta a cuore una cultura accessibile, che non chiede titoli né competenze ma solo curiosità, e spazi dove ognuno possa portare la propria voce e ascoltare quella degli altri.",
    },
    {
        "slug": "artigianato", "name": "Artigianato", "icon": "scissors", "color": "orange",
        "heart_title": "Il valore di ciò che è fatto a mano",
        "heart_text": "Dietro ogni oggetto fatto a mano ci sono tempo, cura e saperi che rischiano di perdersi.\n\nCi sta a cuore dare visibilità agli artigiani e alle artigiane della nostra comunità e far passare questi saperi da una generazione all'altra, con laboratori, vetrine e incontri.",
    },
    {
        "slug": "salute-e-sicurezza", "name": "Salute e Sicurezza", "icon": "shield", "color": "sky",
        "heart_title": "Prendersi cura, prima che serva",
        "heart_text": "La salute non dovrebbe essere un lusso né un pensiero da rimandare. Ci sta a cuore portare prevenzione e informazione vicino alle persone, con professionisti volontari e parole semplici.\n\nE ci sta a cuore la sicurezza di tutti i giorni: sapere cosa fare in un'emergenza, conoscere i rischi, sentirsi più tranquilli a casa e per strada.",
    },
    {
        "slug": "ambiente-e-natura", "name": "Ambiente e Natura", "icon": "leaf", "color": "deep",
        "heart_title": "Il territorio è casa nostra",
        "heart_text": "Il mare, i sentieri, i boschi, i parchi e le strade dei nostri quartieri: ci sta a cuore viverli, conoscerli e prendercene cura.\n\nStare nella natura, insieme, è il primo passo per accorgersi della bellezza che abbiamo intorno e di quello che va protetto. Vogliamo che amare il territorio diventi un'abitudine condivisa, fatta di piccoli gesti e di tempo all'aria aperta.",
    },
]
# Occupazione per ora non c'è: quando partirà si crea dall'admin («Nuovo ambito»). Bozza del testo:
#   «Un lavoro stabile è il primo filo» — Senza un lavoro stabile è difficile fare progetti, costruire una famiglia,
#   restare nel proprio territorio. Ci sta a cuore l'occupazione nell'area vesuviana. Vogliamo osservarla da vicino,
#   capire dove mancano opportunità e promuovere un lavoro stabile e dignitoso, mettendo in rete persone e realtà
#   del territorio.

# A quali ambiti vanno i progetti già esistenti quando gli ambiti nascono (il primo è il principale).
# Vale solo per i progetti che non hanno ancora ambiti: dopo si sceglie dall'admin.
_DEFAULT_PROJECT_AMBITI = {
    "laboratori-eventi-sociali": ["socialita"],
    "passeggiate-di-gruppo": ["ambiente-e-natura", "socialita"],
    "prevenzione-e-salute": ["salute-e-sicurezza"],
    "bottega-trama-viva": ["artigianato", "cultura"],
    "intelligenza-artificiale": ["cultura"],
}

# Con gli ambiti la pagina mostra i progetti veri e propri. Queste vecchie schede (erano le attività della homepage)
# diventano bozze: restano nell'admin, con testi e foto, e si possono rimettere online o eliminare da lì.
_OLD_PROJECTS_TO_DRAFT = ["laboratori-eventi-sociali", "passeggiate-di-gruppo", "prevenzione-e-salute", "intelligenza-artificiale"]

# Progetti veri e propri: misure concrete che l'associazione realizza o promuove (i club sono un'altra cosa,
# vedi frontend/src/clubsConfig.js). Si creano solo se mancano (la Bottega c'è già sul sito online).
# La categoria di un evento è il nome del progetto o del club a cui appartiene: `link_events` porta lì
# gli eventi già fatti.
_REAL_PROJECTS = [
    {
        "slug": "bottega-trama-viva", "title": "Bottega Trama Viva", "tag": "Creazioni artigianali",
        "summary": "La vetrina online che Trama Viva dedica agli artigiani e alle artigiane della nostra comunità.",
        "icon": "scissors", "color": "orange", "page_url": None, "ambiti": ["artigianato", "cultura"],
        "events_secondary": True,
    },
    {
        "slug": "tramatravel", "title": "TramaTravel", "tag": "In viaggio insieme",
        "summary": "Gite di un giorno per scoprire posti nuovi in compagnia: si parte insieme, si torna con qualche amico in più.",
        "icon": "bus", "color": "sky", "ambiti": ["socialita"],
        "intro_title": "Si parte insieme, si torna amici",
        "intro_text": "TramaTravel è il nostro modo di viaggiare: gite di un giorno, organizzate per chi ha voglia di scoprire posti nuovi senza doversi organizzare da solo.\n\nFinora siamo stati alla sagra di Roccamonfina, in pullman, e al Parco del Grassano per un picnic.",
        "link_events": ["tramatravel-roccamonfina-3ecc89", "gita-parco-del-grassano-faf5cc"],
    },
    {
        "slug": "incontri-ed-eventi", "title": "Incontri & Eventi", "tag": "4 chiacchiere",
        "summary": "Social reading, cene eleganti, aperitivi, feste: occasioni pensate per conoscere persone nuove, anche se arrivi da solo.",
        "icon": "wine", "color": "green", "ambiti": ["socialita"],
        "intro_title": "Conoscersi è più facile con un buon pretesto",
        "intro_text": "Un libro da leggere insieme, una cena elegante, un aperitivo, una festa: sono pretesti semplici per incontrare persone nuove e sentirsi subito parte del gruppo.\n\nNon servono presentazioni né compagnia già fatta: chi arriva da solo trova sempre un posto a tavola.",
    },
    {
        "slug": "tramaroll", "title": "TramaRoll", "tag": "Giappone da vicino",
        "summary": "Alla scoperta della cultura giapponese attraverso la cucina, gli anime e i manga.",
        "icon": "sushi", "color": "bordeaux", "ambiti": ["cultura"],
        "intro_title": "Il Giappone, un boccone e una pagina alla volta",
        "intro_text": "TramaRoll nasce per esplorare la cultura giapponese da più lati: la cucina, con i suoi riti e i suoi sapori, e il mondo di anime e manga, che per tanti di noi è stato la prima finestra sul Giappone.\n\nSerate a tema, assaggi e chiacchiere tra appassionati e curiosi: non serve essere esperti, basta la voglia di scoprire.",
        "link_events": ["anime-manga-night-a12c60"],
    },
    {
        "slug": "enogastronomia", "title": "Enogastronomia", "tag": "Sapori e calici",
        "summary": "Vino, cucina e prodotti del territorio: il cibo come cultura, da conoscere e da condividere a tavola.",
        "icon": "utensils", "color": "orange", "ambiti": ["cultura"],
        "intro_title": "A tavola si impara",
        "intro_text": "Dietro un calice o un piatto ci sono storie, territori e saperi. Con degustazioni guidate e laboratori di cucina impariamo a riconoscerli, e intanto stiamo bene insieme.\n\nFinora abbiamo fatto, tra le altre cose, la Sommelier Experience «Dentro un calice» e un laboratorio di pizza.",
        "link_events": ["dentro-un-calice-33352e", "laboratorio-di-pizza-bfb207"],
    },
    {
        "slug": "laboratori-artistici", "title": "Laboratori Artistici", "tag": "Mani in pasta",
        "summary": "Pittura, cucito, calligrafia, decorazioni: laboratori creativi per imparare una tecnica e portare a casa qualcosa fatto con le proprie mani.",
        "icon": "palette", "color": "sky", "ambiti": ["artigianato"],
        "intro_title": "Imparare facendo",
        "intro_text": "Nei nostri laboratori si impara una tecnica passo dopo passo, con chi la conosce bene, e si torna a casa con qualcosa creato con le proprie mani.\n\nNon serve saper già fare: si parte dalle basi, al ritmo di chi partecipa.",
    },
    {
        "slug": "giornate-di-sensibilizzazione", "title": "Giornate di sensibilizzazione", "tag": "Informarsi fa bene",
        "summary": "Screening, incontri e passeggiate consapevoli per parlare di prevenzione, salute e violenza sulle donne.",
        "icon": "stethoscope", "color": "green", "ambiti": ["salute-e-sicurezza"],
        "intro_title": "Prendersi cura comincia dal sapere",
        "intro_text": "Giornate di screening con professionisti volontari, incontri per riconoscere la violenza e costruire rispetto, passeggiate consapevoli come Tessere & Trame: occasioni per informarsi, fare prevenzione e parlarne insieme.",
        "link_events": ["oltre-gli-stereotipi-riconoscere-la-violenza-costruire-rispetto-27b0ea"],
    },
]

# Informatica non è più un ambito a sé ma un progetto di Cultura; con lei la musica (per ora solo la scheda).
_CULTURA_V2 = [
    {
        "slug": "tramabyte", "title": "TramaByte", "tag": "Il digitale è di tutti",
        "summary": "Alfabetizzazione digitale per tutte le età: smartphone, computer e servizi online spiegati con calma, partendo dalle basi.",
        "icon": "laptop", "color": "mint", "ambiti": ["cultura"],
        "intro_title": "Nessuno resti indietro per paura del click",
        "intro_text": "Oggi tante cose passano da uno schermo: prenotare una visita, parlare con chi è lontano, cercare lavoro, chiedere un documento.\n\nCon TramaByte vogliamo accompagnare le persone a usare le nuove tecnologie con consapevolezza: si parte dalle basi, con calma, senza sentirsi dire «ma come, non lo sai fare?».",
    },
    {
        "slug": "nota-viva", "title": "Nota Viva", "tag": "Note in comune",
        "summary": "La musica come occasione per incontrarsi: da ascoltare, da suonare, da scoprire insieme.",
        "icon": "music", "color": "sky", "ambiti": ["cultura"],
        "intro_title": "Ogni filo ha il suo suono",
        "intro_text": "La musica unisce persone che magari non si sarebbero mai parlate. Con Nota Viva vogliamo creare occasioni per ascoltarla, suonarla e scoprirla insieme.\n\nIl progetto è appena nato: se suoni, canti o hai un'idea, scrivici.",
    },
]


# Il Bar dello Sport nasce come club ma è un progetto (Salute e Sicurezza). I suoi eventi hanno già
# categoria «Bar dello Sport», che è anche il nome del progetto: restano suoi.
_BAR_DELLO_SPORT = {
    "slug": "bar-dello-sport", "title": "Bar dello Sport", "tag": "Manca uno per la partita?",
    "summary": "Calcetto, tennis, pallavolo, beach volley, padel: organizziamo insieme le partite nel nostro gruppo WhatsApp.",
    "icon": "volleyball", "color": "mint", "ambiti": ["salute-e-sicurezza"],
    "intro_title": "Ci siamo noi",
    "intro_text": "Il Bar dello Sport è il gruppo WhatsApp in cui proviamo a organizzare insieme le partite: si propone un giorno, si contano i giocatori e si scende in campo.\n\nCalcetto, tennis, pallavolo, beach volley, padel e tutto ciò che si gioca in squadra. Non serve essere campioni, basta la voglia di muoversi in compagnia: per entrare nel gruppo scrivici e ti aggiungiamo noi.",
}


async def _insert_project(p: dict, order: int, now: str):
    await db.projects.insert_one({
        "intro_title": "", "intro_text": "", "event_categories": [], "page_url": None,
        "topics": [], "topics_title": "", "events_title": "", "events_secondary": False,
        **p, "id": str(uuid.uuid4()), "order": order, "published": True, "cover_url": None,
        "created_at": now, "updated_at": now,
    })


async def _ensure_cultura_v2():
    """Una volta sola: toglie l'ambito Informatica e crea TramaByte e Nota Viva in Cultura."""
    if await db.app_meta.find_one({"_id": "cultura_v2"}):
        return
    try:
        await db.app_meta.insert_one({"_id": "cultura_v2", "at": datetime.now(timezone.utc).isoformat()})
    except Exception:  # qualcun altro lo sta già facendo
        return
    try:
        await db.ambiti.delete_many({"slug": "informatica"})
        for p in await db.projects.find({"ambiti": "informatica"}, {"_id": 0, "id": 1, "ambiti": 1}).to_list(200):
            await db.projects.update_one({"id": p["id"]}, {"$set": {"ambiti": [a for a in p["ambiti"] if a != "informatica"]}})
        now = datetime.now(timezone.utc).isoformat()
        last = await db.projects.find({}, {"_id": 0, "order": 1}).sort("order", -1).to_list(1)
        order = (last[0].get("order", 0) + 1) if last else 0
        for p in [*_CULTURA_V2, _BAR_DELLO_SPORT]:
            if not await db.projects.find_one({"slug": p["slug"]}, {"_id": 0, "id": 1}):
                await _insert_project(dict(p), order, now)
                order += 1
    except Exception:
        await db.app_meta.delete_one({"_id": "cultura_v2"})
        raise


async def _ensure_bar_dello_sport():
    """Una volta sola, sul sito online (dove Cultura v2 è già passata): crea il progetto Bar dello Sport."""
    if await db.app_meta.find_one({"_id": "bar_dello_sport"}):
        return
    try:
        await db.app_meta.insert_one({"_id": "bar_dello_sport", "at": datetime.now(timezone.utc).isoformat()})
    except Exception:  # qualcun altro lo sta già facendo
        return
    try:
        if not await db.projects.find_one({"slug": _BAR_DELLO_SPORT["slug"]}, {"_id": 0, "id": 1}):
            last = await db.projects.find({}, {"_id": 0, "order": 1}).sort("order", -1).to_list(1)
            order = (last[0].get("order", 0) + 1) if last else 0
            await _insert_project(dict(_BAR_DELLO_SPORT), order, datetime.now(timezone.utc).isoformat())
    except Exception:
        await db.app_meta.delete_one({"_id": "bar_dello_sport"})
        raise


async def _ensure_ambiti_seed():
    """Alla prima richiesta crea i 5 ambiti di partenza e ci collega i progetti esistenti. Una volta sola."""
    if await db.app_meta.find_one({"_id": "ambiti_seeded"}):
        return
    try:
        await db.app_meta.insert_one({"_id": "ambiti_seeded", "at": datetime.now(timezone.utc).isoformat()})
    except Exception:  # qualcun altro lo sta già facendo
        return
    try:
        await _ensure_projects_seed()
        if await db.ambiti.count_documents({}) == 0:
            now = datetime.now(timezone.utc).isoformat()
            await db.ambiti.insert_many([
                {**a, "id": str(uuid.uuid4()), "order": i, "created_at": now, "updated_at": now}
                for i, a in enumerate(_DEFAULT_AMBITI)
            ])
        for slug, ambiti in _DEFAULT_PROJECT_AMBITI.items():
            await db.projects.update_one({"slug": slug, "ambiti": {"$exists": False}}, {"$set": {"ambiti": ambiti}})
        await db.projects.update_many({"slug": {"$in": _OLD_PROJECTS_TO_DRAFT}}, {"$set": {"published": False}})
        now = datetime.now(timezone.utc).isoformat()
        last = await db.projects.find({}, {"_id": 0, "order": 1}).sort("order", -1).to_list(1)
        order = (last[0].get("order", 0) + 1) if last else 0
        for p in _REAL_PROJECTS:
            p = dict(p)
            link_events = p.pop("link_events", [])
            # gli eventi già fatti entrano nel progetto: la loro categoria diventa il nome del progetto
            if link_events:
                await db.events.update_many({"slug": {"$in": link_events}}, {"$set": {"category": p["title"]}})
            if await db.projects.find_one({"slug": p["slug"]}, {"_id": 0, "id": 1}):
                continue
            await _insert_project(p, order, now)
            order += 1
    except Exception:
        await db.app_meta.delete_one({"_id": "ambiti_seeded"})
        raise


# ---------- Categorie degli eventi = progetti e club ----------
# Le vecchie categorie diventano il progetto o il club che le ha prese. Una volta sola, su eventi, missioni
# (sbloccate da N eventi di una categoria) e sugli «altri eventi da mostrare» dei progetti.
_VECCHIE_CATEGORIE = {
    "Eventi Sociali": "Incontri & Eventi",
    "Aperitivi Sociali": "Incontri & Eventi",
    "Passeggiate": "TRAMonti",
    "Screening Salute": "Giornate di sensibilizzazione",
    "Giochi": "La Trama è Tratta",
    "Sport": "Bar dello Sport",
}
_categorie_ok = False


async def ensure_categorie_eventi():
    global _categorie_ok
    if _categorie_ok:
        return
    if await db.app_meta.find_one({"_id": "categorie_progetti"}):
        _categorie_ok = True
        return
    try:
        await db.app_meta.insert_one({"_id": "categorie_progetti", "at": datetime.now(timezone.utc).isoformat()})
    except Exception:  # qualcun altro lo sta già facendo
        return
    try:
        # prima della migrazione, per qualche giorno, un evento poteva scegliere un progetto a parte
        projects = await db.projects.find({}, {"_id": 0, "slug": 1, "title": 1, "event_categories": 1}).to_list(200)
        titles = {p["slug"]: p["title"] for p in projects}
        for ev in await db.events.find({"progetto": {"$exists": True}}, {"_id": 0, "id": 1, "progetto": 1}).to_list(5000):
            upd = {"$unset": {"progetto": ""}}
            if titles.get(ev.get("progetto")):
                upd["$set"] = {"category": titles[ev["progetto"]]}
            await db.events.update_one({"id": ev["id"]}, upd)
        for old, new in _VECCHIE_CATEGORIE.items():
            await db.events.update_many({"category": old}, {"$set": {"category": new}})
            await db.missions.update_many({"category": old}, {"$set": {"category": new}})
        for p in projects:
            cats = []
            for c in p.get("event_categories") or []:
                c = _VECCHIE_CATEGORIE.get(c, c)
                if c != p["title"] and c not in cats:
                    cats.append(c)
            await db.projects.update_one({"slug": p["slug"]}, {"$set": {"event_categories": cats}})
        _categorie_ok = True
    except Exception:
        await db.app_meta.delete_one({"_id": "categorie_progetti"})
        raise


async def _rinomina_categoria(old: str, new: str):
    """Se un progetto cambia nome, i suoi eventi (e le missioni e gli altri progetti che li mostrano) lo seguono."""
    if not old or not new or old == new:
        return
    await db.events.update_many({"category": old}, {"$set": {"category": new}})
    await db.missions.update_many({"category": old}, {"$set": {"category": new}})
    for p in await db.projects.find({"event_categories": old}, {"_id": 0, "id": 1, "event_categories": 1}).to_list(200):
        cats = [new if c == old else c for c in p.get("event_categories") or []]
        await db.projects.update_one({"id": p["id"]}, {"$set": {"event_categories": cats}})

@router.get("/ambiti")
async def list_ambiti():
    await _ensure_ambiti_seed()
    await _ensure_cultura_v2()
    await _ensure_bar_dello_sport()
    await ensure_categorie_eventi()
    return await db.ambiti.find({}, {"_id": 0}).sort("order", 1).to_list(50)

@router.post("/admin/ambiti/reorder", dependencies=[Depends(richiede("contenuti.gestisci"))])
async def admin_reorder_ambiti(body: ProjectOrder):
    for i, aid in enumerate(body.ids):
        await db.ambiti.update_one({"id": aid}, {"$set": {"order": i}})
    return {"ok": True}

@router.post("/admin/ambiti", dependencies=[Depends(richiede("contenuti.gestisci"))])
async def admin_create_ambito(body: AmbitoIn):
    await _ensure_ambiti_seed()
    await _ensure_cultura_v2()
    await _ensure_bar_dello_sport()
    await ensure_categorie_eventi()
    base = make_slug(body.name)
    slug, n = base, 2
    while await db.ambiti.find_one({"slug": slug}, {"_id": 0, "id": 1}):
        slug, n = f"{base}-{n}", n + 1
    last = await db.ambiti.find({}, {"_id": 0, "order": 1}).sort("order", -1).to_list(1)
    now = datetime.now(timezone.utc).isoformat()
    doc = {**body.model_dump(), "id": str(uuid.uuid4()), "slug": slug,
           "order": (last[0].get("order", 0) + 1) if last else 0, "created_at": now, "updated_at": now}
    await db.ambiti.insert_one(dict(doc))
    return doc

@router.put("/admin/ambiti/{ambito_id}", dependencies=[Depends(richiede("contenuti.gestisci"))])
async def admin_update_ambito(ambito_id: str, body: AmbitoIn):
    # lo slug resta quello iniziale: è l'ancora dei link /progetti#slug e il collegamento con i progetti
    update = {**body.model_dump(), "updated_at": datetime.now(timezone.utc).isoformat()}
    res = await db.ambiti.update_one({"id": ambito_id}, {"$set": update})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Ambito non trovato")
    return await db.ambiti.find_one({"id": ambito_id}, {"_id": 0})

@router.delete("/admin/ambiti/{ambito_id}", dependencies=[Depends(richiede("contenuti.gestisci"))])
async def admin_delete_ambito(ambito_id: str):
    doc = await db.ambiti.find_one({"id": ambito_id}, {"_id": 0, "slug": 1})
    if not doc:
        raise HTTPException(status_code=404, detail="Ambito non trovato")
    await db.ambiti.delete_one({"id": ambito_id})
    # i progetti restano: perdono solo il collegamento a questo ambito
    await db.projects.update_many({"ambiti": doc["slug"]}, {"$pull": {"ambiti": doc["slug"]}})
    return {"ok": True}

# ----- Foto scattate durante gli eventi (si caricano dall'evento, compaiono nella pagina del progetto) -----
MAX_EVENT_PHOTOS = 24

class GalleryPhotoIn(BaseModel):
    image_data: str = Field(max_length=8_000_000)

class GalleryListIn(BaseModel):
    photos: List[str] = Field(max_length=MAX_EVENT_PHOTOS)

    @field_validator("photos")
    @classmethod
    def _check_photos(cls, v):
        return [u for u in (_clean_http_url(x) for x in v) if u]

@router.post("/admin/events/{event_id}/gallery", dependencies=[Depends(richiede_su_evento("contenuti.gestisci", "eventi.gestisci"))])
async def admin_add_event_photo(event_id: str, payload: GalleryPhotoIn):
    ev = await db.events.find_one({"id": event_id}, {"_id": 0, "gallery": 1})
    if ev is None:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    if len(ev.get("gallery") or []) >= MAX_EVENT_PHOTOS:
        raise HTTPException(status_code=400, detail=f"Al massimo {MAX_EVENT_PHOTOS} foto per evento")
    if not payload.image_data.startswith("data:image/"):
        raise HTTPException(status_code=400, detail="Il file non è un'immagine")
    url = await _upload_to_cloudinary(payload.image_data, folder="tramaviva/event-photos")
    if not url:
        raise HTTPException(status_code=503, detail="Caricamento foto non disponibile al momento: riprova tra poco.")
    await db.events.update_one({"id": event_id}, {"$push": {"gallery": url}})
    doc = await db.events.find_one({"id": event_id}, {"_id": 0, "gallery": 1})
    return {"gallery": (doc or {}).get("gallery") or []}

@router.put("/admin/events/{event_id}/gallery", dependencies=[Depends(richiede_su_evento("contenuti.gestisci", "eventi.gestisci"))])
async def admin_set_event_gallery(event_id: str, body: GalleryListIn):
    """Sostituisce l'elenco delle foto (serve per toglierne una)."""
    res = await db.events.update_one({"id": event_id}, {"$set": {"gallery": body.photos}})
    if res.matched_count == 0:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    return {"gallery": body.photos}

@router.get("/projects/{slug}/photos")
async def get_project_photos(slug: str, limit: int = 60):
    """Foto degli eventi passati delle categorie collegate al progetto. Per ogni evento c'è la foto di copertina (in
    automatico) e, se caricate, le foto aggiuntive. Si parte dagli eventi più recenti, una foto per evento alla volta
    (così nelle prime righe compaiono eventi diversi)."""
    await _ensure_projects_seed()
    await ensure_categorie_eventi()
    project = await db.projects.find_one({"slug": slug, "published": True}, {"_id": 0, "title": 1, "event_categories": 1})
    if not project:
        raise HTTPException(status_code=404, detail="Progetto non trovato")
    # gli eventi del progetto (categoria = nome del progetto) e quelli degli altri che mostra
    cats = [project["title"], *(project.get("event_categories") or [])]
    limit = max(1, min(limit, 100))
    events = await db.events.find(
        {"category": {"$in": cats}, "is_draft": {"$ne": True}},
        {"_id": 0, "id": 1, "slug": 1, "title": 1, "date": 1, "gallery": 1, "image_url": 1, "has_image": 1,
         "image_pos_x": 1, "image_pos_y": 1},
    ).sort("date", -1).to_list(500)
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    prepared = []
    for e in events:
        if not str(e.get("date", "")) < today:  # solo eventi già passati
            continue
        photos: list = []
        if e.get("image_url"):
            photos.append(e["image_url"])
        elif e.get("has_image"):
            photos.append(f"/api/events/{e['id']}/image")  # copertine vecchie, salvate nel database
        has_cover = bool(photos)
        photos += [u for u in (e.get("gallery") or []) if u not in photos]
        if photos:
            prepared.append({**e, "photos": photos, "has_cover": has_cover})
    events = prepared
    out: list = []
    rank = 0
    while len(out) < limit:
        added = False
        for e in events:
            photos = e["photos"]
            if rank < len(photos):
                is_cover = rank == 0 and e["has_cover"]  # l'inquadratura scelta vale solo per la copertina
                out.append({"url": photos[rank], "event_id": e.get("id"), "event_slug": e.get("slug"),
                            "event_title": e.get("title", ""), "event_date": e.get("date", ""),
                            "pos_x": e.get("image_pos_x", 50.0) if is_cover else 50.0,
                            "pos_y": e.get("image_pos_y", 50.0) if is_cover else 50.0})
                added = True
                if len(out) >= limit:
                    break
        if not added:
            break
        rank += 1
    return out

@router.get("/events/{event_id}/related-photos")
async def get_event_related_photos(event_id: str, limit: int = 10):
    """Foto delle edizioni passate della stessa categoria, per gli eventi che non hanno ancora foto proprie.
    Solo le foto caricate (non le locandine): una foto per evento alla volta, dagli eventi più recenti,
    così nelle prime posizioni compaiono serate diverse."""
    ev = await db.events.find_one({"$or": [{"id": event_id}, {"slug": event_id}]}, {"_id": 0, "id": 1, "category": 1})
    if not ev:
        raise HTTPException(status_code=404, detail="Evento non trovato")
    if not ev.get("category"):
        return []
    limit = max(1, min(limit, MAX_EVENT_PHOTOS))
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    events = await db.events.find(
        {"category": ev["category"], "id": {"$ne": ev["id"]}, "is_draft": {"$ne": True},
         "date": {"$lt": today}, "gallery.0": {"$exists": True}},
        {"_id": 0, "id": 1, "slug": 1, "title": 1, "date": 1, "gallery": 1},
    ).sort("date", -1).to_list(50)
    out: list = []
    rank = 0
    while len(out) < limit:
        added = False
        for e in events:
            photos = e.get("gallery") or []
            if rank < len(photos):
                out.append({"url": photos[rank], "event_slug": e.get("slug"),
                            "event_title": e.get("title", ""), "event_date": e.get("date", "")})
                added = True
                if len(out) >= limit:
                    break
        if not added:
            break
        rank += 1
    return out
