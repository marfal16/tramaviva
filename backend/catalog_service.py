"""Ricerca di libri e film nei cataloghi online, per riempire da soli i moduli di proposta.

Libri: Open Library (sempre) e Google Books (solo se c'è GOOGLE_BOOKS_API_KEY: senza chiave Google
non risponde più); la trama in italiano arriva da Wikipedia quando c'è una voce sul libro.
Film: TMDB (TMDB_READ_TOKEN), con regista, generi, trama e trailer.

I generi restituiti sono già quelli dei menu del sito (BOOK_GENRES in ClubDelLibro.jsx,
FILM_GENRES in lib/films.js): se non ce n'è uno adatto il genere resta vuoto.
"""
import asyncio
import html
import os
import re
import time
import unicodedata
from typing import Dict, List, Optional, Tuple

import httpx

TIMEOUT = 8
# Wikipedia rifiuta le richieste dai programmi che non dicono chi sono e come contattarli
USER_AGENT = f"TramaVivaAPS/1.0 ({os.environ.get('FRONTEND_URL', 'https://www.tramavivaaps.com')})"

# ---- piccola cache in memoria: lo stesso titolo cercato più volte non rifà le chiamate ----
_CACHE: Dict[str, Tuple[float, object]] = {}
_CACHE_TTL = 6 * 3600
_CACHE_MAX = 300


def _cache_get(key: str):
    hit = _CACHE.get(key)
    if hit and time.time() - hit[0] < _CACHE_TTL:
        return hit[1]
    return None


def _cache_set(key: str, value):
    if len(_CACHE) >= _CACHE_MAX:
        for k in sorted(_CACHE, key=lambda k: _CACHE[k][0])[: _CACHE_MAX // 4]:
            _CACHE.pop(k, None)
    _CACHE[key] = (time.time(), value)


def _norm(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    s = re.sub(r"\(.*?\)", " ", s)
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def _clean_text(s: Optional[str], limit: int = 1500) -> str:
    if not s:
        return ""
    s = html.unescape(re.sub(r"<[^>]+>", " ", s))
    s = re.sub(r"\(\[source\]\[\d+\]\)|\[\d+\]", "", s)  # note di Open Library e Wikipedia
    s = re.sub(r"\s*\([^()]*[^\u0020-\u024F\u2018-\u201F()][^()]*\)", "", s)  # "(in ebraico ...)", altre scritture
    s = re.sub(r"[ \t]+", " ", s)
    s = re.sub(r"\s*\n\s*", "\n", s).strip()
    if len(s) > limit:
        cut = s[:limit]
        s = cut[: cut.rfind(". ") + 1] if ". " in cut else cut.rstrip() + "…"
    return s


# ---- Generi ----
# Parole chiave (in inglese dai cataloghi, in italiano da Wikipedia) → genere del sito. Conta l'ordine.
_BOOK_GENRE_RULES: List[Tuple[str, str]] = [
    # in italiano solo espressioni precise: nelle voci di Wikipedia "storia", "viaggio" o "teatro" possono
    # comparire nella trama di qualunque romanzo
    ("graphic novel|comics|fumett", "Graphic novel"),
    ("young adult|juvenile|per ragazzi", "Young Adult"),
    ("science fiction|fantascienza", "Fantascienza"),
    ("fantasy", "Fantasy"),
    ("horror|romanzo dell.orrore", "Horror"),
    ("thriller", "Thriller"),
    ("giall|detective|crime|noir|poliziesc", "Giallo"),
    ("mystery", "Mystery"),
    ("romance|love stor|romanzo rosa|romanzo d.amore", "Romanzo rosa"),
    ("historical fiction|romanzo storico|giallo storico", "Romanzo storico"),
    ("short stor|raccolta di racconti|racconti", "Raccolta di racconti"),
    ("autobiograph|autobiografia", "Autobiografia"),
    ("memoir|libro di memorie", "Memorie"),
    ("biograph|biografia|romanzo biografico", "Biografia"),
    ("poetry|poesie|raccolta poetica|silloge", "Poesia"),
    ("drama|opera teatrale|tragedia", "Teatro"),
    ("philosoph|saggio filosofico|trattato filosofico", "Filosofia"),
    ("psycholog|saggio di psicologia", "Psicologia"),
    ("self.help|crescita personale|manuale di", "Self-help"),
    ("religion|spiritual|body, mind", "Spiritualità"),
    ("humou?r|umoristic", "Umorismo"),
    ("cooking|ricettario|libro di cucina", "Cucina"),
    ("travel|diario di viaggio|letteratura di viaggio", "Viaggio"),
    ("business|economics|saggio di economia", "Economia"),
    (r"\bhistory\b|saggio storico|storiografi", "Storia"),
    (r"\bscience\b|divulgazione scientifica|saggio scientifico", "Scienza"),
    (r"\bnature\b", "Natura"),
    (r"\bart\b|storia dell.arte", "Arte"),
    ("saggio|saggistica|essay|nonfiction|non.fiction", "Saggio"),
    ("classic", "Classico"),
    ("fiction|romanzo|novel|narrativa", "Romanzo"),
]


def book_genre(*texts: str) -> str:
    """Il primo testo che dà un genere vince (va messa prima la fonte più precisa)."""
    for text in texts:
        t = (text or "").lower()
        if not t:
            continue
        for pattern, genre in _BOOK_GENRE_RULES:
            if re.search(pattern, t):
                return genre
    return ""


_TMDB_GENRES = {
    28: "Azione", 12: "Avventura", 16: "Animazione", 35: "Commedia", 80: "Giallo / Noir",
    99: "Biografico / Documentario", 18: "Drammatico", 14: "Fantasy", 36: "Storico", 27: "Horror",
    10402: "Musical", 9648: "Giallo / Noir", 10749: "Romantico", 878: "Fantascienza",
    53: "Thriller", 10752: "Guerra", 37: "Western",
}


def film_genre(genre_ids: List[int]) -> str:
    if 16 in genre_ids:
        return "Animazione"
    if 35 in genre_ids and 10749 in genre_ids:
        return "Commedia romantica"
    for gid in genre_ids:
        if gid in _TMDB_GENRES:
            return _TMDB_GENRES[gid]
    return ""


# ---- Libri ----
async def _google_books(client: httpx.AsyncClient, q: str) -> Optional[List[dict]]:
    key = os.environ.get("GOOGLE_BOOKS_API_KEY", "")
    if not key:
        return []
    try:
        r = await client.get("https://www.googleapis.com/books/v1/volumes",
                             params={"q": q, "maxResults": 12, "printType": "books", "langRestrict": "it", "key": key})
        if r.status_code != 200:
            return None  # errore: non va in cache
        items = r.json().get("items", [])
    except Exception:
        return None  # errore: non va in cache
    out = []
    for item in items:
        info = item.get("volumeInfo", {})
        links = info.get("imageLinks", {})
        thumb = (links.get("thumbnail") or links.get("smallThumbnail") or "").replace("http://", "https://")
        title = info.get("title", "")
        if info.get("subtitle"):
            title = f"{title}. {info['subtitle']}"
        out.append({
            "source": "google", "id": item.get("id", ""),
            "title": title, "author": ", ".join(info.get("authors", [])[:3]),
            "year": (info.get("publishedDate") or "")[:4],
            "thumb": thumb.replace("&edge=curl", ""),
            "cover_url": thumb.replace("&edge=curl", "").replace("zoom=1", "zoom=2") if thumb else "",
            "description": _clean_text(info.get("description")),
            "genre": book_genre(" ".join(info.get("categories", []))),
            "pages": info.get("pageCount"),
        })
    return out


async def _open_library(client: httpx.AsyncClient, q: str) -> Optional[List[dict]]:
    try:
        r = await client.get("https://openlibrary.org/search.json", params={
            "q": q, "lang": "it", "limit": 12,
            "fields": "key,title,author_name,first_publish_year,cover_i,subject,number_of_pages_median,"
                      "editions,editions.title,editions.language,editions.cover_i",
        })
        if r.status_code != 200:
            return None  # errore: non va in cache
        docs = r.json().get("docs", [])
    except Exception:
        return None  # errore: non va in cache
    out = []
    for d in docs:
        if not d.get("author_name"):
            continue
        title, cover_i = d.get("title", ""), d.get("cover_i")
        # il nome in caratteri latini, se c'è ("Haruki Murakami" e non "村上春樹")
        authors = [a for a in d["author_name"] if _norm(a)] or d["author_name"]
        ed = ((d.get("editions") or {}).get("docs") or [{}])[0]
        if "ita" in (ed.get("language") or []) and ed.get("title"):
            title = ed["title"]  # titolo dell'edizione italiana
            cover_i = ed.get("cover_i") or cover_i
        out.append({
            "source": "openlibrary", "id": d.get("key", ""),
            "title": title, "author": ", ".join(authors[:3]),
            "year": str(d.get("first_publish_year") or ""),
            "thumb": f"https://covers.openlibrary.org/b/id/{cover_i}-M.jpg" if cover_i else "",
            "cover_url": f"https://covers.openlibrary.org/b/id/{cover_i}-L.jpg" if cover_i else "",
            "description": "",
            "genre": book_genre(" | ".join(d.get("subject") or [])),
            "pages": d.get("number_of_pages_median"),
        })
    # prima i libri con la copertina, senza cambiare l'ordine di pertinenza fra gli altri
    return sorted(out, key=lambda b: 0 if b["thumb"] else 1)


# OPAC SBN, il catalogo del Servizio Bibliotecario Nazionale: quasi tutte le edizioni italiane, anche le più recenti.
# È l'indirizzo JSON usato dalla loro app (non documentato ufficialmente): se non risponde, restano gli altri cataloghi.
_SBN_SEARCH = "https://opac.sbn.it/opacmobilegw/search.json"


def _sbn_author(record: dict) -> str:
    name = (record.get("autorePrincipale") or "").strip()
    if name:
        if "," in name:  # "Eco, Umberto" -> "Umberto Eco"
            last, first = name.split(",", 1)
            name = f"{first.strip()} {last.strip()}".strip()
        return re.sub(r"\s*<.*?>", "", name).strip()
    # senza autore principale: quello scritto nel titolo dopo " / " ("La casa degli spiriti / Isabel Allende")
    resp = (record.get("titolo") or "").split(" / ", 1)
    if len(resp) == 2:
        first = re.split(r"\s*[;\[]", resp[1])[0]
        first = re.sub(r"^(di|a cura di|testo di)\s+", "", first.strip(), flags=re.I)
        return first.strip(" .,")
    return ""


def _sbn_title(record: dict) -> str:
    t = (record.get("titolo") or "").split(" / ", 1)[0]
    t = re.sub(r"^(?:vol(?:ume)?\.?\s*\d+|\[?\d+\]?)\s*[:.]\s*", "", t, flags=re.I)  # "1: L' amica geniale", "Vol. 2: ..."
    t = t.split(" : ")[0].split(": ")[0] if " : " in t or re.search(r"\w: ", t) else t  # senza sottotitolo
    t = re.sub(r"(\w)' (?=\w)", r"\1'", t)             # "L' amica" -> "L'amica"
    t = t.strip(" .;,/")
    return t[:1].upper() + t[1:] if t else t


async def _sbn(client: httpx.AsyncClient, q: str) -> Optional[List[dict]]:
    try:
        r = await client.get(_SBN_SEARCH, params={"any": q, "type": 0, "start": 0, "rows": 80})
        if r.status_code != 200:
            return None
        records = r.json().get("briefRecords") or []
    except Exception:
        return None
    groups: Dict[tuple, dict] = {}
    order: List[tuple] = []
    for rec in records:
        if rec.get("tipo") != "Testo a stampa" or rec.get("livello") not in (None, "Monografia"):
            continue
        title, author = _sbn_title(rec), _sbn_author(rec)
        if not title or not author:
            continue
        key = (_norm(title)[:40], _norm(author).split(" ")[-1] if author else "")
        pub = rec.get("pubblicazione") or ""
        years = re.findall(r"(1[5-9]\d\d|20\d\d)", pub)
        year = years[-1] if years else ""
        isbn = re.sub(r"[^0-9Xx]", "", rec.get("isbn") or "")
        publisher = ""
        m = re.search(r":\s*([^,:;\[\]]+?)\s*(?:,|$)", pub)
        if m:
            publisher = m.group(1).strip()
        g = groups.get(key)
        if g is None:
            g = groups[key] = {"source": "sbn", "id": rec.get("codiceIdentificativo", ""), "title": title, "author": author,
                               "year": year, "publisher": publisher, "isbns": [], "thumb": "", "cover_url": "",
                               "description": "", "genre": "", "pages": None, "_n": 0}
            order.append(key)
        g["_n"] += 1
        if isbn and isbn not in g["isbns"]:
            g["isbns"].append(isbn)
        # dell'opera teniamo l'edizione più recente con l'ISBN (è quella che si trova in libreria)
        if isbn and year and year >= (g.get("_isbn_year") or ""):
            g.update({"year": year, "publisher": publisher or g["publisher"], "_isbn_year": year})
    q_norm = _norm(q)
    out = []
    for pos, key in enumerate(order):
        g = groups[key]
        g.pop("_isbn_year", None)
        # prima gli ISBN delle edizioni italiane (978-88, 979-12): servono per la copertina
        g["isbns"] = sorted(g["isbns"], key=lambda i: not i.startswith(("97888", "97912", "88")))[:6]
        g["_pos"] = pos
        if g["isbns"]:
            g["thumb"] = f"https://covers.openlibrary.org/b/isbn/{g['isbns'][0]}-M.jpg?default=false"
        g["exact"] = _norm(g["title"]).startswith(q_norm) or q_norm.startswith(_norm(g["title"]))
        out.append(g)
    # prima i titoli che corrispondono a quello scritto; fra questi le opere con più edizioni nelle biblioteche
    # (il "Stoner" di John Williams prima di un omonimo), poi gli altri nell'ordine dell'OPAC
    out.sort(key=lambda g: (not g["exact"], -g["_n"] if g["exact"] else 0, g["_pos"]))
    for g in out:
        g.pop("_n", None)
        g.pop("_pos", None)
    return out[:10]


async def _cover_by_isbn(client: httpx.AsyncClient, isbns: List[str]) -> str:
    """La prima copertina che Open Library ha per una delle edizioni (molte edizioni italiane non ce l'hanno)."""
    for isbn in isbns[:4]:
        url = f"https://covers.openlibrary.org/b/isbn/{isbn}-L.jpg?default=false"
        try:
            r = await client.head(url, follow_redirects=True)
            if r.status_code == 200:
                return url.replace("?default=false", "")
        except Exception:
            continue
    return ""


async def search_books(q: str) -> List[dict]:
    q = q.strip()
    cached = _cache_get(f"books:{q.lower()}")
    if cached is not None:
        return cached
    async with httpx.AsyncClient(timeout=TIMEOUT, headers={"User-Agent": USER_AGENT}) as client:
        sbn, google, ol = await asyncio.gather(_sbn(client, q), _google_books(client, q), _open_library(client, q))
    # l'OPAC SBN per primo: titoli e autori delle edizioni italiane; dagli altri cataloghi copertina e trama
    sbn_exact = [b for b in (sbn or []) if b.get("exact")]
    sbn_other = [b for b in (sbn or []) if not b.get("exact")]
    results, seen = [], []
    for b in sbn_exact + (google or []) + (ol or []) + sbn_other:
        # stesso titolo e un nome in comune nell'autore ("Cesare Pavese" e "Pavese, Cesare") = doppione
        title_key, names = _norm(b["title"])[:40], set(_norm(b["author"]).split()) - {"di", "de", "la"}
        if not b["title"]:
            continue
        twin = next((r for (t, n), r in zip(seen, results) if t == title_key and names & n), None)
        if twin is not None:
            # stesso libro trovato in due cataloghi: si completano i dati che mancano
            if not twin.get("cover_url") and b.get("cover_url"):
                twin["thumb"], twin["cover_url"] = b.get("thumb", ""), b["cover_url"]
            for f in ("description", "genre", "pages"):
                if not twin.get(f) and b.get(f):
                    twin[f] = b[f]
            if b.get("source") == "openlibrary" and not twin.get("ol_id"):
                twin["ol_id"] = b.get("id")
            continue
        seen.append((title_key, names))
        results.append(dict(b))
        if len(results) >= 10:
            break
    for r in results:
        r.pop("exact", None)
    if sbn is not None and google is not None and ol is not None:  # se un catalogo non ha risposto, la prossima volta si riprova
        _cache_set(f"books:{q.lower()}", results)
    return results


def _is_italian(text: str) -> bool:
    words = re.findall(r"[a-zàèéìòù']+", (text or "").lower())
    it = sum(w in {"il", "di", "che", "è", "un", "una", "della", "nel", "per", "gli", "sono", "del", "le"} for w in words)
    other = sum(w in {"the", "and", "of", "is", "his", "her", "el", "los", "las", "y", "es", "der", "und", "est"} for w in words)
    return it > other


_PLOT_HEADINGS = r"trama|sinossi|contenuto|riassunto|argomento"


def _wiki_plot(full_text: str) -> Tuple[str, str]:
    """Dal testo della voce: l'introduzione e il primo paragrafo della sezione sulla trama."""
    parts = re.split(r"\n\s*(=+)\s*(.+?)\s*\1\s*\n", "\n" + full_text + "\n")
    lead = parts[0].strip()
    plot = ""
    for i in range(1, len(parts) - 2, 3):
        if re.match(_PLOT_HEADINGS, parts[i + 1].strip(), re.I):
            paragraphs = [p.strip() for p in parts[i + 2].split("\n") if p.strip()]
            plot = paragraphs[0] if paragraphs else ""
            break
    return lead, plot


async def _wikipedia_book(client: httpx.AsyncClient, title: str, author: str) -> dict:
    """La voce di Wikipedia in italiano sul libro, se esiste: trama, descrizione e copertina."""
    want = _norm(title)
    if not want:
        return {}
    try:
        r = await client.get("https://it.wikipedia.org/w/api.php", params={
            "action": "query", "list": "search", "format": "json", "srlimit": 5,
            "srsearch": f"{title} {author.split(',')[0]}".strip(),
        })
        hits = r.json().get("query", {}).get("search", [])
    except Exception:
        return None  # errore: non va in cache
    surname = _norm(author.split(",")[0]).split(" ")[-1] if author else ""
    for h in hits:
        page = h.get("title", "")
        base = _norm(page)
        # la voce del libro (anche col sottotitolo), non quella del film, della serie o dell'autore
        if not (base == want or base.startswith(want + " ") or want.startswith(base + " ")):
            continue
        if re.search(r"\((film|serie|miniserie|album|brano|singolo|opera|fumetto|videogioco)", page, re.I):
            continue
        try:
            s = await client.get("https://it.wikipedia.org/w/api.php", params={
                "action": "query", "format": "json", "redirects": 1, "titles": page,
                "prop": "extracts|pageimages|description", "explaintext": 1, "exsectionformat": "wiki",
                "piprop": "original",
            })
            data = next(iter(s.json().get("query", {}).get("pages", {}).values()), {})
        except Exception:
            continue
        full = data.get("extract") or ""
        desc = (data.get("description") or "").lower()
        lead, plot = _wiki_plot(full)
        image = (data.get("original") or {}).get("source", "")
        if surname and surname not in _norm(desc + " " + lead):
            continue  # stesso titolo, altro autore
        # per il genere: "romanzo scritto da…" e le prime frasi della voce, senza il titolo ("Il nome della rosa")
        opening = " ".join(re.split(r"(?<=\.)\s", lead)[:2])  # più avanti si parla d'altro ("elementi autobiografici")
        opening = re.sub(re.escape(page.split(" (")[0]), " ", opening, flags=re.I)
        # l'introduzione, e se è corta anche l'inizio della trama (solo il primo paragrafo, per non svelare il finale)
        text = lead
        if plot and len(lead) < 350:
            text = f"{lead}\n\n{plot}"
        return {
            "title": re.sub(r"\s*\(.*\)$", "", page),
            "exact": base == want,
            "description": _clean_text(text, limit=1100),
            "kind": f"{desc} {opening.lower()}",
            # l'immagine della voce è spesso un ritratto o un manoscritto: la usiamo solo se è la copertina
            "cover_url": image if re.search(r"copertin|cover|frontespizio|prima.edizione|first.edition", image, re.I) else "",
        }
    return {}


async def _open_library_work(client: httpx.AsyncClient, key: str) -> dict:
    if not re.fullmatch(r"/works/OL\d+W", key or ""):
        return {}
    try:
        r = await client.get(f"https://openlibrary.org{key}.json")
        d = r.json() if r.status_code == 200 else {}
    except Exception:
        return None  # errore: non va in cache
    desc = d.get("description")
    if isinstance(desc, dict):
        desc = desc.get("value")
    return {"description": _clean_text(desc), "subjects": " | ".join(d.get("subjects", [])[:30])}


async def book_details(book: dict) -> dict:
    """Completa un libro scelto fra i risultati: trama (meglio se in italiano) e genere."""
    title, author = (book.get("title") or "").strip(), (book.get("author") or "").strip()
    key = f"bookdet:{_norm(title)}:{_norm(author)}"
    cached = _cache_get(key)
    if cached is not None:
        return cached
    async with httpx.AsyncClient(timeout=TIMEOUT, headers={"User-Agent": USER_AGENT}) as client:
        wiki_task = _wikipedia_book(client, title, author)
        ol_key = book.get("id", "") if book.get("source") == "openlibrary" else book.get("ol_id", "")
        ol_task = _open_library_work(client, ol_key) if ol_key else asyncio.sleep(0, {})
        isbns = [i for i in (book.get("isbns") or []) if re.fullmatch(r"[0-9Xx]{10,13}", str(i))]
        cover_task = _cover_by_isbn(client, isbns) if isbns and not book.get("cover_url") else asyncio.sleep(0, "")
        wiki, work, isbn_cover = await asyncio.gather(wiki_task, ol_task, cover_task)
    failed = wiki is None or work is None
    wiki, work = wiki or {}, work or {}
    # la trama: Wikipedia, poi il catalogo, ma solo se è in italiano (Open Library ne ha spesso in inglese o spagnolo)
    description = wiki.get("description") or ""
    for other in (book.get("description"), work.get("description")):
        if not description and other and _is_italian(other):
            description = other
    out = {
        # dalla voce di Wikipedia prendiamo il titolo con le maiuscole giuste ("La casa degli spiriti")
        "title": wiki["title"] if wiki.get("exact") else title,
        "author": author, "year": book.get("year", ""),
        "cover_url": book.get("cover_url") or isbn_cover or wiki.get("cover_url", ""),
        "description": description,
        "genre": book_genre(wiki.get("kind", ""), book.get("genre", ""), work.get("subjects", "")),
        "pages": book.get("pages"),
    }
    # il genere già calcolato dal catalogo vale più di una parola trovata per caso nei soggetti
    if book.get("genre") and not book_genre(wiki.get("kind", "")):
        out["genre"] = book["genre"]
    if not failed:
        _cache_set(key, out)
    return out


# ---- Film ----
def _tmdb_headers() -> Optional[dict]:
    token = os.environ.get("TMDB_READ_TOKEN", "")
    return {"Authorization": f"Bearer {token}", "User-Agent": USER_AGENT} if token else None


async def search_movies(q: str) -> Optional[List[dict]]:
    """None se TMDB non è configurato."""
    headers = _tmdb_headers()
    if headers is None:
        return None
    q = q.strip()
    cached = _cache_get(f"movies:{q.lower()}")
    if cached is not None:
        return cached
    async with httpx.AsyncClient(timeout=TIMEOUT, headers=headers) as client:
        r = await client.get("https://api.themoviedb.org/3/search/movie",
                             params={"query": q, "language": "it-IT", "page": 1, "include_adult": "false"})
    items = r.json().get("results", []) if r.status_code == 200 else []
    # prima quelli con locandina e più conosciuti, rispettando l'ordine di TMDB fra pari
    items = sorted(items[:20], key=lambda m: (0 if m.get("poster_path") else 1))
    results = []
    for m in items[:10]:
        poster = m.get("poster_path")
        original = m.get("original_title") or ""
        results.append({
            "source": "tmdb", "id": str(m.get("id", "")),
            "title": m.get("title") or original,
            "original_title": original if original != m.get("title") else "",
            "year": (m.get("release_date") or "")[:4],
            "thumb": f"https://image.tmdb.org/t/p/w154{poster}" if poster else "",
        })
    _cache_set(f"movies:{q.lower()}", results)
    return results


def _pick_trailer(videos: List[dict]) -> str:
    yt = [v for v in videos if v.get("site") == "YouTube" and v.get("key")]
    for lang in ("it", "en", None):
        for kind in ("Trailer", "Teaser"):
            for v in yt:
                if v.get("type") == kind and (lang is None or v.get("iso_639_1") == lang):
                    return f"https://www.youtube.com/watch?v={v['key']}"
    return ""


async def movie_details(movie_id: str) -> Optional[dict]:
    headers = _tmdb_headers()
    if headers is None or not str(movie_id).isdigit():
        return None
    key = f"moviedet:{movie_id}"
    cached = _cache_get(key)
    if cached is not None:
        return cached
    async with httpx.AsyncClient(timeout=TIMEOUT, headers=headers) as client:
        r = await client.get(f"https://api.themoviedb.org/3/movie/{movie_id}", params={
            "language": "it-IT", "append_to_response": "credits,videos", "include_video_language": "it,en,null",
        })
        if r.status_code != 200:
            return None
        m = r.json()
        overview = m.get("overview") or ""
        if not overview:  # niente trama in italiano: quella in inglese è meglio di niente
            try:
                en = await client.get(f"https://api.themoviedb.org/3/movie/{movie_id}", params={"language": "en-US"})
                overview = en.json().get("overview") or ""
            except Exception:
                pass
    directors = [c.get("name") for c in (m.get("credits") or {}).get("crew", []) if c.get("job") == "Director"]
    poster = m.get("poster_path")
    out = {
        "title": m.get("title") or m.get("original_title") or "",
        "director": ", ".join(d for d in directors[:3] if d),
        "year": (m.get("release_date") or "")[:4],
        "genre": film_genre([g.get("id") for g in m.get("genres", [])]),
        "cover_url": f"https://image.tmdb.org/t/p/w500{poster}" if poster else "",
        "description": _clean_text(overview),
        "trailer_url": _pick_trailer((m.get("videos") or {}).get("results", [])),
        "runtime": m.get("runtime"),
    }
    _cache_set(key, out)
    return out


# ---- Giochi da tavolo ----
# Wikidata, libero e senza chiave: si cercano solo le voci che hanno un codice BoardGameGeek (P2339),
# cioè i giochi da tavolo e di carte. Le foto vengono da Wikimedia Commons e vanno citate (cover_credit).
_WD_API = "https://www.wikidata.org/w/api.php"
_WD_EXPANSION = "Q60474521"
_WD_MINUTE, _WD_HOUR = "Q7727", "Q25235"


def _wd_claims(entity: dict, prop: str) -> list:
    out = []
    for s in (entity.get("claims") or {}).get(prop, []):
        v = (s.get("mainsnak") or {}).get("datavalue", {}).get("value")
        if v is not None:
            out.append(v)
    return out


def _wd_label(entity: dict) -> str:
    labels = entity.get("labels") or {}
    return (labels.get("it") or labels.get("en") or next(iter(labels.values()), {})).get("value", "")


def _wd_desc(entity: dict) -> str:
    d = entity.get("descriptions") or {}
    return (d.get("it") or d.get("en") or {}).get("value", "")


def _wd_amount(v) -> Optional[int]:
    try:
        return int(round(float(v.get("amount")))) if isinstance(v, dict) else None
    except (TypeError, ValueError):
        return None


def _wd_year(entity: dict) -> str:
    for v in _wd_claims(entity, "P577"):
        t = v.get("time", "") if isinstance(v, dict) else ""
        m = re.match(r"[+-](\d{4})", t)
        if m:
            return m.group(1)
    return ""


def _commons_thumb(filename: str, width: int) -> str:
    from urllib.parse import quote
    return f"https://commons.wikimedia.org/wiki/Special:FilePath/{quote(filename.replace(' ', '_'))}?width={width}"


async def _wd_entities(client: httpx.AsyncClient, ids: List[str], props: str = "labels|descriptions|claims") -> dict:
    if not ids:
        return {}
    r = await client.get(_WD_API, params={"action": "wbgetentities", "ids": "|".join(ids[:50]), "props": props,
                                         "languages": "it|en", "format": "json"})
    return r.json().get("entities", {}) if r.status_code == 200 else {}


async def search_games(q: str) -> Optional[List[dict]]:
    """None se Wikidata non risponde (non va in cache)."""
    q = q.strip()
    cached = _cache_get(f"games:{q.lower()}")
    if cached is not None:
        return cached
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT, headers={"User-Agent": USER_AGENT}) as client:
            r = await client.get(_WD_API, params={"action": "query", "list": "search", "srlimit": 12, "format": "json",
                                                  "srsearch": f"{q} haswbstatement:P2339"})
            ids = [h["title"] for h in r.json().get("query", {}).get("search", [])]
            entities = await _wd_entities(client, ids)
    except Exception:
        return None
    results = []
    for i in ids:
        e = entities.get(i) or {}
        title = _wd_label(e)
        if not title:
            continue
        kinds = {v.get("id") for v in _wd_claims(e, "P31") if isinstance(v, dict)}
        desc = _wd_desc(e)
        expansion = _WD_EXPANSION in kinds or bool(re.search(r"espansion|expansion", desc, re.I))
        image = next((v for v in _wd_claims(e, "P18") if isinstance(v, str)), "")
        results.append({
            "source": "wikidata", "id": i, "title": title, "subtitle": desc[:80], "year": _wd_year(e),
            "thumb": _commons_thumb(image, 120) if image else "", "expansion": expansion,
        })
    # prima i giochi, poi le espansioni, rispettando la pertinenza della ricerca
    results.sort(key=lambda g: g["expansion"])
    results = results[:10]
    _cache_set(f"games:{q.lower()}", results)
    return results


async def _commons_credit(client: httpx.AsyncClient, filename: str) -> str:
    """"Foto di X · CC BY-SA 4.0 · Wikimedia Commons": le licenze delle foto chiedono di citare autore e licenza."""
    try:
        r = await client.get("https://commons.wikimedia.org/w/api.php", params={
            "action": "query", "titles": f"File:{filename}", "prop": "imageinfo", "iiprop": "extmetadata",
            "iiextmetadatafilter": "Artist|LicenseShortName", "format": "json"})
        page = next(iter(r.json().get("query", {}).get("pages", {}).values()), {})
        meta = ((page.get("imageinfo") or [{}])[0]).get("extmetadata") or {}
    except Exception:
        meta = {}
    artist = _clean_text((meta.get("Artist") or {}).get("value", ""), limit=80)
    license_name = (meta.get("LicenseShortName") or {}).get("value", "")
    parts = [f"Foto di {artist}" if artist else "Foto", license_name, "Wikimedia Commons"]
    return " · ".join(p for p in parts if p)


async def game_details(qid: str) -> Optional[dict]:
    if not re.fullmatch(r"Q\d{1,12}", qid or ""):
        return None
    key = f"gamedet:{qid}"
    cached = _cache_get(key)
    if cached is not None:
        return cached
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT, headers={"User-Agent": USER_AGENT}) as client:
            e = (await _wd_entities(client, [qid])).get(qid)
            if not e:
                return None
            designers_ids = [v.get("id") for v in _wd_claims(e, "P287") if isinstance(v, dict)][:4]
            image = next((v for v in _wd_claims(e, "P18") if isinstance(v, str)), "")
            names, credit = await asyncio.gather(
                _wd_entities(client, designers_ids, props="labels"),
                _commons_credit(client, image) if image else asyncio.sleep(0, ""),
            )
    except Exception:
        return None
    players_min = next((a for a in map(_wd_amount, _wd_claims(e, "P1872")) if a), None)
    players_max = next((a for a in map(_wd_amount, _wd_claims(e, "P1873")) if a), None)
    durations = []
    for v in _wd_claims(e, "P2047"):
        a = _wd_amount(v)
        if a:
            unit = str(v.get("unit", "")).rsplit("/", 1)[-1]
            durations.append(a * 60 if unit == _WD_HOUR else a)
    age = next((a for a in map(_wd_amount, _wd_claims(e, "P2899")) if a is not None), None)
    year = _wd_year(e)
    out = {
        "title": _wd_label(e),
        "year": int(year) if year else None,
        "players_min": players_min, "players_max": players_max,
        "playtime_min": min(durations) if durations else None, "playtime_max": max(durations) if durations else None,
        "age_min": age,
        "designers": [_wd_label(names[d]) for d in designers_ids if d in names and _wd_label(names[d])],
        "cover_url": _commons_thumb(image, 800) if image else "",
        "cover_credit": credit if image else "",
        "wikidata_id": qid,
    }
    _cache_set(key, out)
    return out
