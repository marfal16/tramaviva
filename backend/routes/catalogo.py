"""Ricerca su cataloghi esterni (libri, film) e copertine, per i moduli dell'admin e dei soci."""
import os
import httpx
import catalog_service
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from typing import List, Optional
from core import logger

router = APIRouter(prefix="/api")


class CatalogDetailsRequest(BaseModel):
    """Il risultato scelto fra quelli di /catalog/search, da completare con trama, genere e regista."""
    type: str = "book"
    source: str = Field(default="", max_length=20)
    id: str = Field(default="", max_length=60)
    title: str = Field(default="", max_length=300)
    author: str = Field(default="", max_length=300)
    year: str = Field(default="", max_length=10)
    cover_url: str = Field(default="", max_length=500)
    description: str = Field(default="", max_length=3000)
    genre: str = Field(default="", max_length=60)
    pages: Optional[int] = None
    isbns: List[str] = Field(default_factory=list, max_length=6)   # edizioni trovate nell'OPAC SBN
    ol_id: str = Field(default="", max_length=60)                  # la stessa opera su Open Library

@router.get("/catalog/search")
async def catalog_search(q: str, type: str = "book"):
    """Mentre il socio scrive il titolo: libri (Open Library, Google Books), film (TMDB) o giochi (Wikidata)."""
    q = (q or "").strip()[:120]
    if len(q) < 2:
        return {"results": []}
    try:
        if type == "movie":
            results = await catalog_service.search_movies(q)
            if results is None:
                raise HTTPException(status_code=503, detail="Ricerca film non configurata")
            return {"results": results}
        if type == "game":
            return {"results": await catalog_service.search_games(q) or []}
        return {"results": await catalog_service.search_books(q)}
    except HTTPException:
        raise
    except Exception as e:
        logger.warning(f"Ricerca nel catalogo non riuscita ({type}, {q!r}): {e}")
        return {"results": []}

@router.post("/catalog/details")
async def catalog_details(payload: CatalogDetailsRequest):
    """Tutti i dati del libro o film scelto, pronti per i campi del modulo."""
    try:
        if payload.type == "movie":
            data = await catalog_service.movie_details(payload.id)
        elif payload.type == "game":
            data = await catalog_service.game_details(payload.id)
        else:
            data = await catalog_service.book_details(payload.model_dump())
    except Exception as e:
        logger.warning(f"Dettagli dal catalogo non riusciti ({payload.type}, {payload.id}): {e}")
        data = None
    if not data:
        raise HTTPException(status_code=404, detail="Dettagli non trovati")
    return data

@router.get("/cover-search")
async def cover_search(q: str, type: str = "book"):
    import httpx, asyncio
    if type == "movie":
        tmdb_token = os.environ.get("TMDB_READ_TOKEN", "")
        if not tmdb_token:
            raise HTTPException(status_code=503, detail="TMDB non configurato")
        async with httpx.AsyncClient(timeout=8) as client:
            r = await client.get(
                "https://api.themoviedb.org/3/search/movie",
                params={"query": q, "language": "it-IT", "page": 1},
                headers={"Authorization": f"Bearer {tmdb_token}"}
            )
        results = []
        for item in r.json().get("results", [])[:12]:
            poster = item.get("poster_path")
            if poster:
                results.append({
                    "title": item.get("title", ""),
                    "year": (item.get("release_date", "") or "")[:4],
                    "thumb": f"https://image.tmdb.org/t/p/w200{poster}",
                    "image": f"https://image.tmdb.org/t/p/w500{poster}",
                })
        return {"results": results}

    # Books: Google Books + Open Library concurrently for best coverage
    async with httpx.AsyncClient(timeout=8) as client:
        try:
            gb_r, ol_r = await asyncio.gather(
                client.get("https://www.googleapis.com/books/v1/volumes",
                           params={"q": q, "maxResults": 15, "printType": "books"}),
                client.get("https://openlibrary.org/search.json",
                           params={"title": q, "limit": 15, "fields": "key,title,author_name,cover_i"}),
                return_exceptions=True
            )
        except Exception:
            return {"results": []}

    results = []
    seen: set = set()

    if not isinstance(gb_r, Exception) and gb_r.status_code == 200:
        for item in gb_r.json().get("items", []):
            info = item.get("volumeInfo", {})
            links = info.get("imageLinks", {})
            thumb = links.get("thumbnail") or links.get("smallThumbnail")
            if not thumb:
                continue
            thumb = thumb.replace("http://", "https://")
            image = thumb.replace("zoom=1", "zoom=3").replace("&edge=curl", "")
            title = info.get("title", "")
            key = title.lower()[:40]
            if key not in seen:
                seen.add(key)
                results.append({"title": title, "year": (info.get("publishedDate", "") or "")[:4], "thumb": thumb, "image": image})

    if not isinstance(ol_r, Exception) and ol_r.status_code == 200:
        for item in ol_r.json().get("docs", []):
            cover_i = item.get("cover_i")
            if not cover_i:
                continue
            title = item.get("title", "")
            key = title.lower()[:40]
            if key in seen:
                continue
            seen.add(key)
            results.append({
                "title": title,
                "year": "",
                "thumb": f"https://covers.openlibrary.org/b/id/{cover_i}-M.jpg",
                "image": f"https://covers.openlibrary.org/b/id/{cover_i}-L.jpg",
            })
            if len(results) >= 15:
                break

    return {"results": results}
