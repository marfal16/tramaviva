"""Ruoli dello staff e permessi: chi può fare cosa nell'area admin.

Questo è l'unico posto dove si decidono ruoli e permessi. Per cambiare cosa può fare un ruolo basta
modificare RUOLI qui sotto: le rotte chiedono un permesso (es. "eventi.gestisci"), mai un ruolo.

- Un socio con account può avere più ruoli (campo `roles` nella collezione users).
- La vecchia password condivisa (ADMIN_TOKEN) vale come Amministratore finché non verrà tolta.
- Chi ha almeno un ruolo è "staff": può vedere le liste comuni (eventi, calendario, statistiche).
"""
import os


# ---- Permessi: azioni elementari ----
PERMESSI = {
    "eventi.gestisci": "Creare e modificare eventi, immagini, gallerie, calendario e idee per eventi",
    "prenotazioni.leggi": "Vedere chi partecipa a tutti gli eventi e la lista d'attesa, senza poter modificare nulla",
    "prenotazioni.gestisci": "Confermare e cancellare prenotazioni, lista d'attesa, promemoria e avvisi ai partecipanti",
    "pagamenti.gestisci": "Donazioni e stato dei pagamenti (quote, prenotazioni), ricontrollo dei pagamenti SumUp",
    "soci.leggi": "Vedere l'elenco dei soci (nome, email, tessera)",
    "soci.gestisci": "Registro soci completo: richieste d'iscrizione, documenti e PDF, tessere, schede dei soci",
    "messaggi.gestisci": "Leggere e cancellare i messaggi arrivati dal modulo contatti",
    "contenuti.gestisci": "Progetti, missioni e gallerie fotografiche",
    "club.libro": "Club del Libro: libri, proposte, voti, recensioni e configurazione del mese",
    "club.cinema": "Cineforum: film, proposte, voti, recensioni e film vincitore delle serate",
    "club.giochi": "La Trama è Tratta: catalogo dei giochi, recensioni e giochi da sistemare",
    "privacy.gestisci": "Consensi registrati e cancellazione dei dati scaduti",
    "ruoli.gestisci": "Assegnare i ruoli allo staff e leggere il registro delle azioni",
}

# ---- Ruoli: pacchetti di permessi ----
RUOLI = {
    "amministratore": {
        "nome": "Amministratore",
        "descrizione": "Può fare tutto, compreso assegnare i ruoli.",
        "permessi": set(PERMESSI),
    },
    "segreteria": {
        "nome": "Segreteria / Tesseramento",
        "descrizione": "Registro soci (anche i dati sensibili) e messaggi.",
        "permessi": {"soci.leggi", "soci.gestisci", "messaggi.gestisci"},
    },
    "tesoreria": {
        "nome": "Tesoreria",
        "descrizione": "Donazioni e pagamenti; vede l'elenco dei soci ma non i loro documenti.",
        "permessi": {"pagamenti.gestisci", "soci.leggi"},
    },
    "organizzatore_eventi": {
        "nome": "Organizzatore eventi",
        "descrizione": "Tutti gli eventi e le loro prenotazioni.",
        "permessi": {"eventi.gestisci", "prenotazioni.gestisci"},
    },
    "referente_libro": {
        "nome": "Referente Club del Libro",
        "descrizione": "Gestisce il Club del Libro ed è Partner degli eventi del club.",
        "permessi": {"club.libro"},
    },
    "referente_cinema": {
        "nome": "Referente Cineforum",
        "descrizione": "Gestisce il Cineforum ed è Partner delle serate di cineforum.",
        "permessi": {"club.cinema"},
    },
    "referente_giochi": {
        "nome": "Referente La Trama è Tratta",
        "descrizione": "Gestisce il catalogo dei giochi ed è Partner delle serate giochi.",
        "permessi": {"club.giochi"},
    },
    "accoglienza": {
        "nome": "Accoglienza",
        "descrizione": "Vede le prenotazioni di tutti gli eventi e la lista d'attesa, senza modificare nulla.",
        "permessi": {"prenotazioni.leggi"},
    },
    "comunicazione": {
        "nome": "Comunicazione",
        "descrizione": "Progetti, missioni e gallerie fotografiche.",
        "permessi": {"contenuti.gestisci"},
    },
}

# Nella cancellazione generica DELETE /api/admin/{collection}/{doc_id} il permesso dipende dalla collezione.
PERMESSO_PER_COLLEZIONE = {
    "event-signups": "prenotazioni.gestisci",
    "memberships": "soci.gestisci",
    "members": "soci.gestisci",
    "registrations": "soci.gestisci",
    "contacts": "messaggi.gestisci",
    "events": "eventi.gestisci",
    "calendar-events": "eventi.gestisci",
    "reviews": "club.libro",
    "proposals": "club.libro",
    "books": "club.libro",
    "films": "club.cinema",
    "film-proposals": "club.cinema",
    "film-reviews": "club.cinema",
    "missions": "contenuti.gestisci",
}

# ---- Partner: organizzatore di UN evento ----
# Non è un ruolo: vale evento per evento e dà, solo su quell'evento, i permessi dell'organizzatore
# (PERMESSI_PARTNER: modificare l'evento, gestire prenotazioni, lista d'attesa, promemoria e avvisi).
# - I referenti di un club sono Partner da sé degli eventi della categoria del loro club.
# - Chi gestisce gli eventi (e i referenti, per gli eventi del loro club) nomina i Partner di un evento,
#   anche soci senza ruoli: l'evento salva i loro id nel campo `partner`.
# - Un Partner non può nominare altri Partner né cancellare l'evento.
CATEGORIA_DEL_CLUB = {
    "club.libro": "Club del Libro",
    "club.cinema": "Cineforum",
    "club.giochi": "La Trama è Tratta",
}
PERMESSI_PARTNER = {"eventi.gestisci", "prenotazioni.gestisci"}
# chi vede i partecipanti (su tutti gli eventi, o su un evento se li ha solo lì)
PERMESSI_VEDERE_PARTECIPANTI = {"prenotazioni.leggi", "prenotazioni.gestisci", "pagamenti.gestisci"}
# chi può nominare i Partner di qualsiasi evento (i referenti possono farlo per gli eventi del loro club)
PERMESSI_NOMINA_PARTNER = {"eventi.gestisci", "prenotazioni.gestisci"}

assert set(CATEGORIA_DEL_CLUB) <= set(PERMESSI) and PERMESSI_PARTNER <= set(PERMESSI)

for _r in RUOLI.values():
    assert _r["permessi"] <= set(PERMESSI), _r
assert set(PERMESSO_PER_COLLEZIONE.values()) <= set(PERMESSI)


def permessi_di(ruoli) -> set:
    """Tutti i permessi dati da un elenco di ruoli (i nomi sconosciuti vengono ignorati)."""
    out = set()
    for r in ruoli or []:
        out |= RUOLI.get(r, {}).get("permessi", set())
    return out


# Il primo Amministratore: l'account con questa email diventa Amministratore quando completa il recupero
# della password, perché così dimostra di avere accesso alla casella (la registrazione non verifica l'email).
# Si può cambiare con la variabile d'ambiente AMMINISTRATORE_INIZIALE (vuota = nessuno).
AMMINISTRATORE_INIZIALE = os.environ.get("AMMINISTRATORE_INIZIALE", "martinss258@gmail.com").strip().lower()


def ruoli_validi(ruoli) -> list:
    return [r for r in RUOLI if r in set(ruoli or [])]


def categorie_dei_club(permessi_attore) -> set:
    """Categorie di eventi dei club di cui si è referenti."""
    return {cat for perm, cat in CATEGORIA_DEL_CLUB.items() if perm in permessi_attore}


def accesso_evento(attore: dict, evento: dict) -> str:
    """Perché qualcuno ha accesso a un evento: "staff" (permessi su tutti gli eventi), "referente", "partner" o ""."""
    perms = attore.get("permessi", set())
    if perms & (PERMESSI_VEDERE_PARTECIPANTI | PERMESSI_PARTNER):
        return "staff"
    if evento.get("category") in categorie_dei_club(perms):
        return "referente"
    if attore.get("id") and attore["id"] in (evento.get("partner") or []):
        return "partner"
    return ""


def permessi_sull_evento(attore: dict, evento: dict) -> set:
    """I permessi di qualcuno su un evento: i suoi, più quelli da Partner se è referente o Partner dell'evento."""
    perms = set(attore.get("permessi", set()))
    if accesso_evento(attore, evento) in ("referente", "partner"):
        perms |= PERMESSI_PARTNER
    return perms


def puo_nominare_partner(attore: dict, evento: dict) -> bool:
    perms = attore.get("permessi", set())
    return bool(perms & PERMESSI_NOMINA_PARTNER) or evento.get("category") in categorie_dei_club(perms)
