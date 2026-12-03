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


async def search_books(q: str) -> List[dict]:
    q = q.strip()
    cached = _cache_get(f"books:{q.lower()}")
    if cached is not None:
        return cached
    async with httpx.AsyncClient(timeout=TIMEOUT, headers={"User-Agent": USER_AGENT}) as client:
        google, ol = await asyncio.gather(_google_books(client, q), _open_library(client, q))
    results, seen = [], []
    for b in (google or []) + (ol or []):
        # stesso titolo e un nome in comune nell'autore ("Cesare Pavese" e "Pavese, Cesare") = doppione
        title_key, names = _norm(b["title"])[:40], set(_norm(b["author"]).split()) - {"di", "de", "la"}
        if not b["title"] or any(t == title_key and names & n for t, n in seen):
            continue
        seen.append((title_key, names))
        results.append(b)
        if len(results) >= 10:
            break
    if google is not None and ol is not None:  # se un catalogo non ha risposto, la prossima volta si riprova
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
        ol_task = _open_library_work(client, book.get("id", "")) if book.get("source") == "openlibrary" else asyncio.sleep(0, {})
        wiki, work = await asyncio.gather(wiki_task, ol_task)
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
        "cover_url": book.get("cover_url") or wiki.get("cover_url", ""),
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
