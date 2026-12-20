"""Ricerca dei soci per nome, cognome o email (Staff e ruoli, Partner degli eventi).

Regole:
- il testo viene diviso in parole e ogni parola deve comparire (in qualsiasi ordine, maiuscole e accenti
  indifferenti): "Annunziata Francesca", "francesca ann" e "Francesca Annunziata" trovano la stessa persona;
- si cerca sia nel nome dell'account dell'area soci sia nel Registro soci (nome, cognome, email):
  chi è nel registro ma non ha ancora un account compare con `account: False`, così si capisce perché
  non gli si può dare un ruolo.
"""
import re
import unicodedata
from typing import List

from core import db

_ACCENTI = {
    "a": "aàáâä", "e": "eèéêë", "i": "iìíîï", "o": "oòóôö", "u": "uùúûü", "c": "cç", "n": "nñ",
}


def _parole(testo: str) -> List[str]:
    return [p for p in re.split(r"\s+", (testo or "").strip()[:100]) if p][:5]


def _rx(parola: str) -> re.Pattern:
    """Regex che trova la parola ignorando maiuscole e accenti."""
    base = "".join(c for c in unicodedata.normalize("NFD", parola.lower()) if unicodedata.category(c) != "Mn")
    pezzi = []
    for c in base:
        varianti = _ACCENTI.get(c)
        pezzi.append(f"[{varianti}]" if varianti else re.escape(c))
    return re.compile("".join(pezzi), re.IGNORECASE)


def _ogni_parola(parole: List[str], campi: List[str]) -> dict:
    return {"$and": [{"$or": [{c: _rx(p)} for c in campi]} for p in parole]}


async def cerca_persone(testo: str, limite: int = 20) -> list:
    """[{id, name, email, roles, account}]: prima gli account, poi i soci del registro senza account."""
    parole = _parole(testo)
    if not parole or len("".join(parole)) < 2:
        return []
    campi_user = {"_id": 0, "id": 1, "name": 1, "email": 1, "roles": 1}

    utenti = await db.users.find(_ogni_parola(parole, ["name", "email"]), campi_user).limit(limite).to_list(limite)
    soci = await db.members.find(_ogni_parola(parole, ["first_name", "last_name", "email"]),
                                 {"_id": 0, "first_name": 1, "last_name": 1, "email": 1}).limit(limite).to_list(limite)

    # Soci del registro trovati per nome: il loro account (se c'è) si ritrova dall'email.
    email_soci = {(s.get("email") or "").lower(): s for s in soci if s.get("email")}
    gia = {(u.get("email") or "").lower() for u in utenti}
    mancanti = [e for e in email_soci if e not in gia]
    if mancanti:
        rx_email = [re.compile(f"^{re.escape(e)}$", re.IGNORECASE) for e in mancanti]
        utenti += await db.users.find({"email": {"$in": rx_email}}, campi_user).to_list(len(rx_email))

    risultati, visti = [], set()
    for u in utenti:
        email = (u.get("email") or "").lower()
        if u["id"] in visti:
            continue
        visti.add(u["id"])
        s = email_soci.get(email)
        nome_registro = f"{s.get('first_name') or ''} {s.get('last_name') or ''}".strip() if s else ""
        risultati.append({"id": u["id"], "name": u.get("name") or nome_registro, "email": u.get("email"),
                          "roles": u.get("roles"), "account": True,
                          "nome_registro": nome_registro if nome_registro and nome_registro != u.get("name") else None})
    con_account = {(r["email"] or "").lower() for r in risultati}
    for email, s in email_soci.items():
        if email not in con_account:
            risultati.append({"id": None, "name": f"{s.get('first_name') or ''} {s.get('last_name') or ''}".strip(),
                              "email": s.get("email"), "roles": [], "account": False, "nome_registro": None})
    return risultati[:limite]
