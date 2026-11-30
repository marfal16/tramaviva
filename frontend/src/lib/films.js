// Generi dei film del Cineforum (stessi del modulo di proposta e della cineteca)
export const FILM_GENRES = [
  "Azione", "Avventura", "Animazione", "Commedia", "Commedia romantica",
  "Drammatico", "Fantasy", "Fantascienza", "Horror", "Thriller",
  "Giallo / Noir", "Storico", "Biografico / Documentario", "Western",
  "Musical", "Guerra", "Romantico", "Arte / Surrealismo",
  "Cult", "Classico", "Cinema del mondo", "Altro",
];

// Il voto per serata parte da gennaio 2027: prima si usa il voto del mese (tenere allineato a backend/server.py)
export const EVENING_VOTE_FROM = "2027-01-01";
export const LAST_MONTHLY_VOTE = "2026-12";
export const usesMonthlyVote = (ev) => String(ev?.date || "").slice(0, 10) < EVENING_VOTE_FROM;
