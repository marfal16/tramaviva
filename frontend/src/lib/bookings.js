// Prenotazioni fatte da questo browser: per ogni evento si ricorda il codice personale della prenotazione
// (lo stesso del link per disdire). Serve alle serate de La Trama è Tratta per riconoscere chi è prenotato
// senza chiedere un account. Arriva anche dal link "La tua serata" della mail (?prenotazione=...).
const KEY = (eventId) => `tv_booking_${eventId}`;
const EVENT = "tv-booking";

export const getBookingToken = (eventId) => {
  try { return localStorage.getItem(KEY(eventId)) || null; } catch { return null; }
};

export const rememberBooking = (eventId, token) => {
  if (!eventId || !token) return;
  try { localStorage.setItem(KEY(eventId), token); } catch { /* storage non disponibile */ }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { eventId } }));
};

export const onBookingChange = (handler) => {
  window.addEventListener(EVENT, handler);
  return () => window.removeEventListener(EVENT, handler);
};

// Se la pagina è stata aperta dal link della mail, si ricorda il codice e lo si toglie dall'indirizzo
export const takeBookingFromUrl = (eventId) => {
  try {
    const url = new URL(window.location.href);
    const token = url.searchParams.get("prenotazione");
    if (!token) return;
    rememberBooking(eventId, token);
    url.searchParams.delete("prenotazione");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  } catch { /* indirizzo non leggibile */ }
};

// Tutte le prenotazioni ricordate da questo browser: servono a verificare le recensioni ("giocato a una nostra serata")
export const getAllBookingTokens = () => {
  try {
    return Object.keys(localStorage).filter((k) => k.startsWith("tv_booking_")).map((k) => localStorage.getItem(k)).filter(Boolean);
  } catch { return []; }
};

// Codici delle recensioni scritte senza account ({ idRecensione: codice }): permettono di toglierle da questo browser
const REVIEW_KEY = "tv_review_tokens";
export const getReviewTokens = () => {
  try {
    const v = JSON.parse(localStorage.getItem(REVIEW_KEY) || "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch { return {}; }
};
export const rememberReviewToken = (reviewId, token) => {
  if (!reviewId || !token) return;
  try { localStorage.setItem(REVIEW_KEY, JSON.stringify({ ...getReviewTokens(), [reviewId]: token })); } catch { /* storage non disponibile */ }
};
export const forgetReviewToken = (reviewId) => {
  try {
    const all = getReviewTokens();
    delete all[reviewId];
    localStorage.setItem(REVIEW_KEY, JSON.stringify(all));
  } catch { /* storage non disponibile */ }
};
