import React, { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Calendar as CalendarIcon, MapPin, Clock, Users, ArrowRight, ChevronDown, X, LayoutGrid, CalendarDays, Star, Euro, Lock } from "lucide-react";
import { toast } from "sonner";
import { Calendar as DayCalendar } from "./ui/calendar";
import { it } from "date-fns/locale";
import { icsUrl, googleCalendarUrl } from "../utils/calendarUtils";
import { PrivacyCheckbox, RecaptchaNotice } from "./PrivacyCheckbox";
import { recaptchaHeaders, useRecaptcha, antiSpamMessage } from "../lib/recaptcha";
import { PRIVACY_VERSION } from "../lib/legal";
import { eventImgStyle, eventImgFit } from "../lib/eventImage";
import PlaceLink from "./PlaceLink";
import { fetchEvents } from "../lib/eventsApi";
import { rememberBooking } from "../lib/bookings";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const fmtDate = (iso) => {
  const d = new Date(iso);
  return d.toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" });
};

export const categoryColor = {
  "Laboratori Artistici": "bg-tv-orange text-tv-green-deep",
  "Eventi Sociali": "bg-tv-green text-tv-green-deep",
  "Passeggiate": "bg-tv-sky text-tv-green-deep",
  "Screening Salute": "bg-tv-bordeaux text-tv-cream",
  "Corsi IT": "bg-tv-sky text-tv-green-deep",
  // L'arancione è già dei laboratori: sulle card le serate giochi usano il verde scuro, la pagina del club l'arancione
  "Giochi": "bg-tv-green-deep text-tv-cream",
  "Cineforum": "bg-tv-sky text-tv-green-deep",
  // il bordeaux pieno è dello screening salute: il club del libro usa la sua versione chiara
  "Club del Libro": "bg-[#E8CDD2] text-tv-bordeaux",
};

// Colori del calendario: stessa palette delle etichette categoria sulle card
const categoryDot = {
  "Laboratori Artistici": "#F99C2C",
  "Eventi Sociali": "#A7B94C",
  "Passeggiate": "#92C8B9",
  "Screening Salute": "#5D1723",
  "Corsi IT": "#8FC2E5",
  "Giochi": "#2D3A18",
  "Cineforum": "#8FC2E5",
  "Club del Libro": "#B5838D",
};
// Categorie su fondo scuro: numero del giorno in crema invece che verde scuro
const darkCategories = new Set(["Screening Salute", "Giochi"]);

const sameDay = (a, b) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

export const isPast = (dateStr) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(dateStr);
  d.setHours(0, 0, 0, 0);
  return d < today;
};

// Eventi passati dal più recente al più vecchio (a parità di data, quello con l'orario più tardi prima)
export const sortPastDesc = (events) =>
  events
    .filter((e) => isPast(e.date))
    .sort((a, b) => new Date(b.date) - new Date(a.date) || String(b.time || "").localeCompare(String(a.time || "")));

// Quanti eventi passati mostrare in homepage; gli altri stanno nella pagina /eventi/archivio
const PAST_PREVIEW = 4;
// Quanti prossimi eventi mostrare prima del pulsante "Mostra tutti"
const UPCOMING_PREVIEW = 6;

export const Eventi = () => {
  const { user } = useAuth();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [doneEvent, setDoneEvent] = useState(null);
  const [form, setForm] = useState({ name: "", email: "", phone: "", message: "" });
  const [submitting, setSubmitting] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  useRecaptcha();
  const [soloSociError, setSoloSociError] = useState(false);
  const [view, setView] = useState("list");
  const [pickedDate, setPickedDate] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const data = await fetchEvents(); // condivisa con l'Hero: una sola chiamata in home
        setEvents(Array.isArray(data) ? data : []);
      } catch (e) {
        toast.error("Non siamo riusciti a caricare gli eventi.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const submit = async (e) => {
    e.preventDefault();
    if (!form.name || !form.email) {
      toast.error("Nome ed email sono obbligatori.");
      return;
    }
    if (!privacy) {
      toast.error("Per inviare la richiesta devi accettare l'informativa sulla privacy.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await axios.post(`${API}/event-signup`, {
        event_id: selected.id,
        event_title: selected.title,
        ...form,
        privacy_accepted: true,
        privacy_version: PRIVACY_VERSION,
      }, { headers: await recaptchaHeaders("event_signup") });
      rememberBooking(selected.id, res.data?.cancel_token);
      setDoneEvent(selected);
      setForm({ name: user?.name || "", email: user?.email || "", phone: "", message: "" });
      setPrivacy(false);
    } catch (err) {
      if (err?.response?.status === 403) {
        setSoloSociError(true);
      } else {
        toast.error(antiSpamMessage(err) || "Qualcosa è andato storto. Riprova.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    setSoloSociError(false);
    setPrivacy(false);
    setForm({ name: user?.name || "", email: user?.email || "", phone: "", message: "" });
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section
      id="eventi"
      data-testid="eventi-section"
      className="relative py-12 md:py-16 bg-tv-cream scroll-mt-20"
    >
      <div className="mx-auto max-w-7xl px-6 md:px-10">
        <div className="flex items-end justify-between flex-wrap gap-6 mb-8 md:mb-10">
          <div>
            <div className="text-xs font-bold uppercase tracking-[0.3em] text-tv-bordeaux mb-4">
                Prossimi eventi
            </div>
            <h2 className="font-display font-black text-4xl md:text-5xl lg:text-6xl leading-[0.95] text-tv-green-deep">
              Allora<br />
              <span className="italic font-light text-tv-bordeaux">ci sei per il </span> prossimo evento?
            </h2>
          </div>
          <div className="text-tv-green-deep/75 max-w-sm">
            Clicca su un evento per mandare la tua richiesta di partecipazione. Ti
            confermiamo noi entro 24h.
          </div>
        </div>

        {loading ? (
          <div className="text-tv-green-deep/75" data-testid="events-loading">Caricamento…</div>
        ) : (
          <>
            {/* View toggle */}
            <div className="flex items-center gap-2 mb-8" data-testid="eventi-view-toggle">
              <button
                onClick={() => setView("list")}
                data-testid="eventi-view-list"
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full font-bold text-sm transition-all ${
                  view === "list"
                    ? "bg-tv-green-deep text-tv-cream"
                    : "bg-white text-tv-green-deep/75 hover:bg-tv-sky/30 border border-tv-green-deep/10"
                }`}
              >
                <LayoutGrid size={16} /> Lista
              </button>
              <button
                onClick={() => setView("calendar")}
                data-testid="eventi-view-calendar"
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full font-bold text-sm transition-all ${
                  view === "calendar"
                    ? "bg-tv-green-deep text-tv-cream"
                    : "bg-white text-tv-green-deep/75 hover:bg-tv-sky/30 border border-tv-green-deep/10"
                }`}
              >
                <CalendarDays size={16} /> Calendario
              </button>
            </div>

            {view === "list" ? (
              <ListView events={events} onParticipate={setSelected} />
            ) : (
              <CalendarView
                events={events}
                pickedDate={pickedDate}
                setPickedDate={setPickedDate}
                onParticipate={setSelected}
              />
            )}
            <PastEvents events={events} />
          </>
        )}
      </div>

      {/* Participation modal */}
      {selected && (
        <div
          className="fixed inset-0 z-[60] bg-tv-green-deep/70 backdrop-blur-sm flex items-start justify-center p-4 overflow-y-auto"
          onClick={() => { setSelected(null); setDoneEvent(null); }}
          data-testid="event-modal"
        >
          {doneEvent ? (
            <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg bg-tv-green-deep text-tv-cream rounded-[2rem] p-7 md:p-9 relative my-4">
              <button aria-label="Chiudi" type="button" onClick={() => { setSelected(null); setDoneEvent(null); }}
                className="absolute top-5 right-5 p-2 rounded-full bg-tv-cream/20 hover:bg-tv-cream/30">
                <X aria-hidden="true" size={16} />
              </button>
              <div className="flex justify-center mb-5">
                <div className="w-16 h-16 rounded-full bg-tv-cream/20 flex items-center justify-center text-4xl">✅</div>
              </div>
              <div className="font-display font-black text-2xl text-center">Richiesta inviata!</div>
              <p className="mt-2 text-sm opacity-90 text-center">Ti confermiamo la partecipazione entro 24h via email.</p>
              <div className="my-5 border-t border-tv-cream/30" />
              <div className="space-y-2 text-sm">
                <div className="flex items-start gap-2"><span>📅</span><span className="font-semibold">{doneEvent.title}</span></div>
                {(doneEvent.date || doneEvent.time) && (
                  <div className="flex items-start gap-2"><span>🕐</span><span>{doneEvent.date ? new Date(doneEvent.date + 'T12:00:00').toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" }) : ""}{doneEvent.date && doneEvent.time ? " · " : ""}{doneEvent.time || ""}</span></div>
                )}
                {doneEvent.location && <div className="flex items-start gap-2"><span>📍</span><span>{doneEvent.location}</span></div>}
              </div>
              <p className="mt-4 text-xs opacity-70">Aggiungi al calendario:</p>
              <div className="mt-2 flex flex-wrap justify-center gap-2">
                <a href={icsUrl(doneEvent)} target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-tv-cream/20 hover:bg-tv-cream/30 text-tv-cream font-bold text-xs transition-colors">
                  🍎 Apple
                </a>
                <a href={googleCalendarUrl(doneEvent)} target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-tv-cream/20 hover:bg-tv-cream/30 text-tv-cream font-bold text-xs transition-colors">
                  G&nbsp; Google
                </a>
                <a href={icsUrl(doneEvent)} target="_blank" rel="noopener noreferrer"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-tv-cream/20 hover:bg-tv-cream/30 text-tv-cream font-bold text-xs transition-colors">
                  📧 Outlook
                </a>
              </div>
              <button onClick={() => { setSelected(null); setDoneEvent(null); }}
                className="mt-4 w-full px-4 py-3 rounded-full bg-tv-cream/10 hover:bg-tv-cream/20 text-tv-cream/80 font-bold text-sm transition-colors">
                Chiudi
              </button>
            </div>
          ) : (
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={submit}
            className="w-full max-w-lg bg-tv-cream rounded-[2rem] p-7 md:p-9 relative my-4"
          >
            <button aria-label="Chiudi"
              type="button"
              onClick={() => setSelected(null)}
              className="absolute top-5 right-5 p-2 rounded-full bg-tv-green-deep text-tv-cream hover:bg-tv-green-deep/85"
              data-testid="event-modal-close"
              aria-label="Chiudi"
            >
              <X aria-hidden="true" size={16} />
            </button>
            <div className="text-xs font-bold uppercase tracking-widest text-tv-bordeaux">
              Partecipa a
            </div>
            <h3 className="mt-2 font-display font-black text-2xl md:text-3xl text-tv-green-deep leading-tight">
              {selected.title}
            </h3>
            <p className="mt-1 text-sm text-tv-green-deep/75">
              {fmtDate(selected.date)} · {selected.time} · {selected.location}
            </p>

            {/* Info solo soci */}
            {selected.solo_soci && (
              <div className="mt-3 p-3 rounded-2xl bg-tv-sky/40 border border-tv-green-deep/10 text-xs text-tv-green-deep leading-relaxed">
                ℹ️ Evento riservato ai soci. Inserisci l'email con cui sei registrato/a — oppure{" "}
                <a href="https://www.tramavivaaps.com/iscrizione" target="_blank" rel="noreferrer" className="underline font-bold hover:text-tv-bordeaux">iscriviti qui</a>.
              </div>
            )}

            {/* Consumazione al locale */}
            {selected.consumazione_struttura && (
              <div className="mt-3 p-3 rounded-2xl bg-tv-mint/30 border border-tv-green-deep/10 text-xs text-tv-green-deep font-semibold">
                ☕ Consumazione da pagare direttamente alla struttura
              </div>
            )}

            {/* Contributo info */}
            {selected.contributo > 0 && (
              <div className="mt-3 p-3 rounded-2xl bg-tv-orange/20 border border-tv-orange/30 text-xs text-tv-green-deep">
                <div className="font-semibold">💶 Contributo: {selected.contributo}€{selected.non_rimborsabile ? " · ⚠️ non rimborsabile" : ""}</div>
                {selected.contributo_note && <div className="mt-1 font-normal italic">{selected.contributo_note}</div>}
                <div className="mt-1 font-normal">
                  <a href="/condizioni" target="_blank" rel="noopener noreferrer" className="underline font-bold hover:text-tv-bordeaux">
                    Condizioni di iscrizione, cancellazione e rimborso<span className="sr-only"> (si apre in una nuova scheda)</span>
                  </a>
                </div>
              </div>
            )}

            <div className="mt-6 space-y-3">
              <input
                data-testid="event-form-name"
                required
                aria-label="Nome e cognome"
                autoComplete="name"
                placeholder="Nome e cognome"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep"
              />
              <input
                data-testid="event-form-email"
                required
                type="email"
                aria-label="Email"
                autoComplete="email"
                placeholder="Email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep"
              />
              <input
                data-testid="event-form-phone"
                aria-label="Telefono (opzionale)"
                autoComplete="tel"
                placeholder="Telefono (opzionale)"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep"
              />
              <textarea
                data-testid="event-form-message"
                aria-label="Una nota per noi (opzionale)"
                placeholder="Una nota per noi (opzionale)"
                rows={3}
                value={form.message}
                onChange={(e) => setForm({ ...form, message: e.target.value })}
                className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep resize-none"
              />
                <input
                 data-testid="detail-form-referral"
                 aria-label="Come hai saputo dell'evento (opzionale)"
                 placeholder="Come hai saputo dell'evento/Chi ti ha consigliato? (opzionale)"
                 value={form.referral || ""}
                 onChange={(e) => setForm({ ...form, referral: e.target.value })}
                 className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep resize-none"
               />
            </div>
            <PrivacyCheckbox
              id="event-privacy"
              className="mt-5"
              checked={privacy}
              onChange={(e) => setPrivacy(e.target.checked)}
              purpose="gestire la mia richiesta di partecipazione a questo evento"
            />
            <button
              type="submit"
              disabled={submitting}
              data-testid="event-form-submit"
              className="btn-tv w-full mt-5 px-5 py-4 rounded-full bg-tv-green-deep text-tv-cream font-bold disabled:opacity-60"
            >
              {submitting ? "Invio in corso…" : "Invia richiesta"}
            </button>
            <RecaptchaNotice className="mt-3" />
            {soloSociError && (
              <div className="mt-3 p-4 rounded-2xl bg-tv-bordeaux/8 border border-tv-bordeaux/20 text-sm text-tv-green-deep leading-relaxed">
                <div className="font-bold text-tv-bordeaux mb-1">Evento riservato ai soci</div>
                <p className="text-xs text-tv-green-deep/75 mb-3">
                  La tua email non risulta tra i soci di Trama Viva. Per partecipare devi prima diventare socio.
                </p>
                <a
                  href="https://www.tramavivaaps.com/iscrizione"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block text-xs font-bold px-4 py-2 rounded-full bg-tv-bordeaux text-white hover:bg-tv-bordeaux/80 transition-colors"
                >
                  Richiedi l'iscrizione →
                </a>
              </div>
            )}
          </form>
          )}
        </div>
      )}
    </section>
  );
};

// Storico eventi in fondo alla sezione, sotto sia Lista sia Calendario (mobile e desktop)
const PastEvents = ({ events }) => {
  const past = sortPastDesc(events);
  if (past.length === 0) return null;
  return (
    <div data-testid="past-events" className="mt-16 md:mt-20 relative rounded-[2.5rem] bg-tv-green-deep/[0.04] border border-tv-green-deep/10 px-5 py-8 md:p-12 overflow-hidden">
      <svg className="absolute inset-0 w-full h-full opacity-[0.06] pointer-events-none" viewBox="0 0 1000 400" preserveAspectRatio="none" aria-hidden="true">
        <g stroke="#2D3A18" strokeWidth="1.3" fill="none">
          {Array.from({ length: 7 }).map((_, i) => (
            <path key={i} d={`M-20 ${40 + i * 55} C 300 ${-10 + i * 55}, 650 ${110 + i * 55}, 1020 ${20 + i * 55}`} />
          ))}
        </g>
      </svg>
      <div className="relative flex flex-col md:flex-row md:items-end md:justify-between gap-5 mb-8 md:mb-10">
        <div>
          <div className="text-xs font-bold uppercase tracking-[0.3em] text-tv-bordeaux mb-3">Storico eventi</div>
          <h3 className="font-display font-black text-3xl md:text-5xl leading-[0.95] text-tv-green-deep">
            Com'è <span className="italic font-light text-tv-bordeaux">andata</span>
          </h3>
          <p className="mt-3 text-tv-green-deep/75 max-w-md">
            Ad ogni evento la trama diventa più fitta.
          </p>
        </div>
        <div className="flex items-center gap-4 md:flex-col md:items-end">
          <div className="text-left md:text-right">
            <div className="font-display font-black text-4xl md:text-5xl text-tv-green-deep leading-none">{past.length}</div>
            <div className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/70 mt-1">appuntamenti già fatti</div>
          </div>
        </div>
      </div>
      <div className="relative grid grid-cols-2 md:grid-cols-4 gap-4 md:gap-6">
        {past.slice(0, PAST_PREVIEW).map((ev, i) => (
          <PastEventCard key={ev.id} ev={ev} tilt={i} />
        ))}
      </div>
      <div className="relative mt-10 text-center">
        <Link
          to="/eventi/archivio"
          data-testid="eventi-archivio-link"
          className="btn-tv inline-flex items-center gap-2 px-6 py-3 rounded-full font-bold text-sm bg-tv-green-deep text-tv-cream hover:bg-tv-green-deep/85"
        >
          {past.length > PAST_PREVIEW
            ? `Sfoglia tutti i ${past.length} eventi passati`
            : "Vedi l'archivio degli eventi"}{" "}
          <ArrowRight size={16} />
        </Link>
      </div>
    </div>
  );
};

// ---------- List view ----------
const ListView = ({ events, onParticipate }) => {
  const upcoming = events.filter((e) => !isPast(e.date));
  const featured = upcoming.find((e) => e.featured);
  const others = featured ? upcoming.filter((e) => e.id !== featured.id) : upcoming;
  const [showAll, setShowAll] = useState(false);
  const hiddenCount = Math.max(0, others.length - UPCOMING_PREVIEW);
  const visible = showAll ? others : others.slice(0, UPCOMING_PREVIEW);
  return (
    <>
      {featured && <FeaturedCard ev={featured} onParticipate={onParticipate} />}
      {others.length > 0 ? (
        <>
          <div id="eventi-grid" className="grid md:grid-cols-2 lg:grid-cols-3 gap-5 md:gap-6">
            {visible.map((ev) => (
              <EventCard key={ev.id} ev={ev} onParticipate={onParticipate} />
            ))}
          </div>
          {hiddenCount > 0 && (
            <div className="mt-8 text-center">
              <button
                type="button"
                onClick={() => setShowAll((v) => !v)}
                aria-expanded={showAll}
                aria-controls="eventi-grid"
                data-testid="eventi-show-all"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-full font-bold text-sm bg-tv-green-deep text-tv-cream hover:bg-tv-green-deep/85 transition-colors"
              >
                {showAll
                  ? "Mostra meno eventi"
                  : `Mostra tutti i prossimi eventi (altri ${hiddenCount})`}
                <ChevronDown size={16} aria-hidden="true" className={`transition-transform ${showAll ? "rotate-180" : ""}`} />
              </button>
            </div>
          )}
        </>
      ) : !featured && (
        <div className="rounded-[2rem] p-10 bg-white border border-tv-green-deep/10 text-center text-tv-green-deep/75">
          Nessun evento in programma al momento. Torna presto!
        </div>
      )}
    </>
  );
};

// Fascia sulla foto degli eventi pieni: li mette in risalto invece di spegnerli
const SoldOutRibbon = () => (
  <div className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-tv-bordeaux text-tv-cream text-[11px] font-black uppercase tracking-[.14em] shadow-lg">
    <Star size={11} fill="currentColor" aria-hidden="true" /> Tutto esaurito
  </div>
);

// Quanti giorni mancano all'evento, detto a parole
const daysToGo = (iso) => {
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const today = new Date();
  const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const diff = Math.round((new Date(y, m - 1, d) - t0) / 86400000);
  if (diff < 0) return null;
  if (diff === 0) return "È oggi!";
  if (diff === 1) return "Manca un giorno";
  return `Mancano ${diff} giorni`;
};

const FEATURED_MONTHS = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];

const FeaturedCard = ({ ev }) => {
  const soldOut = ev.spots <= 0;
  const detailUrl = `/eventi/${ev.slug || ev.id}`;
  const countdown = daysToGo(ev.date);
  const [, mm, dd] = (ev.date || "").split("-");
  return (
    // Cornice dorata attorno a tutta la scheda
    <div className="mb-6 md:mb-8 rounded-[2.75rem] p-[3px] bg-gradient-to-br from-[#F3D98B] via-[#B8892A] to-[#F3D98B] shadow-[0_30px_80px_-30px_rgba(166,124,27,0.6)]">
      <article
        data-testid={`event-featured-${ev.id}`}
        className="relative bg-tv-green-deep text-tv-cream rounded-[2.6rem] p-7 md:p-12 overflow-hidden grid md:grid-cols-12 gap-8 md:gap-10 items-center"
      >
        {/* Luci e fili sullo sfondo */}
        <div className="absolute -top-24 -right-16 w-96 h-96 rounded-full bg-[#D4AF37]/25 blur-3xl pointer-events-none" aria-hidden="true" />
        <div className="absolute -bottom-28 -left-20 w-96 h-96 rounded-full bg-tv-orange/20 blur-3xl pointer-events-none" aria-hidden="true" />
        <svg className="absolute inset-0 w-full h-full opacity-[0.09] pointer-events-none" viewBox="0 0 1000 500" preserveAspectRatio="none" aria-hidden="true">
          <g stroke="#F3D98B" strokeWidth="1.3" fill="none">
            {Array.from({ length: 9 }).map((_, i) => (
              <path key={i} d={`M-20 ${60 + i * 50} C 300 ${10 + i * 50}, 600 ${130 + i * 50}, 1020 ${40 + i * 50}`} />
            ))}
          </g>
        </svg>

        {/* Testo */}
        <div className="relative md:col-span-7 order-2 md:order-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-gradient-to-r from-[#F3D98B] via-[#D4AF37] to-[#B8892A] text-tv-green-deep text-[11px] font-black uppercase tracking-[.16em] shadow-[0_6px_18px_-8px_rgba(212,175,55,0.8)]">
              <Star size={12} fill="currentColor" aria-hidden="true" /> In primo piano
            </span>
            {ev.category && (
              <span className="px-3 py-1.5 rounded-full border border-tv-cream/25 text-[11px] font-bold uppercase tracking-wider text-tv-cream/85">
                {ev.category}
              </span>
            )}
          </div>

          <h3 className="mt-5 font-display font-black text-4xl md:text-6xl lg:text-7xl leading-[0.92] tracking-tight">
            <Link to={detailUrl} className="hover:text-[#F3D98B] transition-colors">{ev.title}</Link>
          </h3>

          {countdown && !soldOut && (
            <div className="mt-4 inline-flex items-center gap-2 text-[#F3D98B] font-display font-black text-lg md:text-xl italic">
              <span className="relative flex w-2.5 h-2.5" aria-hidden="true">
                <span className="absolute inline-flex w-full h-full rounded-full bg-[#F3D98B] opacity-60 animate-ping" />
                <span className="relative inline-flex w-2.5 h-2.5 rounded-full bg-[#F3D98B]" />
              </span>
              {countdown}
            </div>
          )}

          <div className="mt-6 flex flex-wrap gap-2 text-sm">
            <span className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-tv-cream/10 border border-tv-cream/15"><CalendarIcon size={15} aria-hidden="true" /> {fmtDate(ev.date)}</span>
            {ev.time && <span className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-tv-cream/10 border border-tv-cream/15"><Clock size={15} aria-hidden="true" /> {ev.time}</span>}
            {(ev.location || ev.maps_url) && (
              <span className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-tv-cream/10 border border-tv-cream/15"><MapPin size={15} aria-hidden="true" /> <PlaceLink place={ev.location} url={ev.maps_url} /></span>
            )}
            {ev.contributo > 0 && (
              <span className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-tv-cream/10 border border-tv-cream/15 font-semibold"><Euro size={15} aria-hidden="true" /> Contributo {ev.contributo} €</span>
            )}
          </div>

          {ev.spots > 0 && ev.spots <= 5 && (
            <div className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-tv-orange">
              <Users size={15} aria-hidden="true" />
              {ev.spots === 1 ? "Ultimo posto disponibile!" : `Ultimi ${ev.spots} posti!`}
            </div>
          )}

          <div className="mt-8">
            {soldOut ? (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <Link to={`${detailUrl}#prenota`} data-testid={`event-featured-waitlist-${ev.id}`}
                    className={`btn-tv inline-flex items-center gap-2 px-7 py-4 rounded-full font-bold text-base ${GOLD_BUTTON}`}>
                    Mettiti in lista d'attesa <ArrowRight size={18} />
                  </Link>
                  <Link to={detailUrl} data-testid={`event-featured-detail-${ev.id}`}
                    className="inline-flex items-center gap-2 px-5 py-3.5 rounded-full font-bold text-sm text-tv-cream border border-tv-cream/30 hover:border-tv-cream/60 transition-all">
                    Vedi dettagli
                  </Link>
                </div>
                <p className="text-sm text-tv-cream/75 max-w-md">Più persone si mettono in lista, più ci diamo da fare per aprire nuovi posti: una sala più grande, una seconda data, un turno in più.</p>
              </div>
            ) : (
              <Link to={detailUrl} data-testid={`event-featured-detail-${ev.id}`}
                className={`btn-tv inline-flex items-center gap-2 px-7 py-4 rounded-full font-bold text-base ${GOLD_BUTTON}`}>
                Prenota il tuo posto <ArrowRight size={18} />
              </Link>
            )}
          </div>
        </div>

        {/* Immagine con il "biglietto" della data */}
        <div className="relative md:col-span-5 order-1 md:order-2 flex items-center justify-center">
          <Link to={detailUrl} tabIndex={-1} aria-hidden="true" className="group relative block w-full max-w-[22rem]">
            <div className="absolute inset-0 rounded-[2rem] bg-gradient-to-br from-[#F3D98B] to-[#B8892A] rotate-3 scale-[1.02] opacity-80" />
            <div className="relative rounded-[2rem] overflow-hidden ring-4 ring-[#F3D98B]/70 -rotate-2 transition-transform duration-500 group-hover:rotate-0 shadow-[0_25px_60px_-20px_rgba(0,0,0,0.6)]">
              {ev.has_image ? (
                <img src={ev.image_url || `${API}/events/${ev.id}/image`} alt="" loading="lazy" style={eventImgStyle(ev)} className={`w-full aspect-square ${eventImgFit(ev)} transition-transform duration-700 group-hover:scale-105`} />
              ) : (
                <div className="w-full aspect-square bg-tv-cream/10 flex items-center justify-center text-[9rem] leading-none">{ev.emoji}</div>
              )}
              {soldOut && <SoldOutRibbon />}
            </div>
            {dd && (
              <div className="absolute -bottom-5 -left-4 md:-left-6 rotate-[-6deg] bg-tv-cream text-tv-green-deep rounded-2xl px-4 py-2.5 text-center shadow-xl border-2 border-[#D4AF37]">
                <div className="font-display font-black text-3xl leading-none">{Number(dd)}</div>
                <div className="text-[11px] font-black uppercase tracking-[.2em] text-tv-bordeaux">{FEATURED_MONTHS[Number(mm) - 1]}</div>
              </div>
            )}
          </Link>
        </div>
      </article>
    </div>
  );
};

// Eventi "in vetrina": cornice e pulsante dorati (si attiva dall'admin)
const GOLD_BUTTON = "bg-gradient-to-r from-[#F3D98B] via-[#D4AF37] to-[#B8892A] text-tv-green-deep shadow-[0_8px_24px_-10px_rgba(166,124,27,0.7)] hover:brightness-105";

export const EventCard = ({ ev, compact = false, past = false }) => {
  const soldOut = !past && ev.spots <= 0;
  // Anche l'evento "in primo piano" ha la cornice dorata quando compare come scheda (pagine dei progetti, o se ce n'è più d'uno)
  const gold = !past && (!!ev.gold || !!ev.featured);
  const detailUrl = `/eventi/${ev.slug || ev.id}`;
  return (
    <article
      data-testid={`event-card-${ev.id}`}
      className={`group bg-white border rounded-[2rem] overflow-hidden ${
        compact ? "p-5" : "p-6"
      } flex flex-col transition-all duration-500 ${
        past
          ? "border-tv-green-deep/10 hover:-translate-y-1 hover:shadow-[0_8px_30px_-10px_rgba(5,47,23,0.15)]"
          : gold
            ? "border-[3px] border-[#D4AF37] shadow-[0_0_0_5px_rgba(212,175,55,0.18),0_20px_50px_-20px_rgba(166,124,27,0.55)] hover:-translate-y-2 hover:shadow-[0_0_0_6px_rgba(212,175,55,0.25),0_24px_60px_-20px_rgba(166,124,27,0.6)]"
          : soldOut
            ? "border-2 border-tv-bordeaux shadow-[0_14px_40px_-18px_rgba(93,23,35,0.45)] hover:-translate-y-2 hover:shadow-[0_20px_50px_-18px_rgba(93,23,35,0.5)]"
            : "border-tv-green-deep/10 hover:-translate-y-2 hover:shadow-[0_20px_50px_-20px_rgba(5,47,23,0.25)]"
      }`}
    >
      {!compact && ev.has_image && (
        <Link to={detailUrl} tabIndex={-1} aria-hidden="true" className="-mx-6 -mt-6 mb-4 relative block overflow-hidden">
          <img src={ev.image_url || `${API}/events/${ev.id}/image`} alt="" loading="lazy" style={eventImgStyle(ev)} className={`w-full h-44 ${eventImgFit(ev)} transition-transform duration-500 group-hover:scale-[1.03]`} />
          {soldOut && <SoldOutRibbon />}
        </Link>
      )}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${
              categoryColor[ev.category] || "bg-tv-sky text-tv-green-deep"
            }`}
          >
            {ev.category}
          </span>
          {past && (
            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-tv-green-deep/10 text-tv-green-deep/75">
              Concluso
            </span>
          )}
          {soldOut && (
            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-[.12em] bg-tv-bordeaux text-tv-cream">
              Sold out
            </span>
          )}
          {!past && (ev.solo_soci ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-tv-bordeaux text-tv-cream">
              <Lock size={10} aria-hidden="true" /> Solo soci
            </span>
          ) : (
            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-tv-green-deep/[0.07] text-tv-green-deep">
              Aperto a tutti
            </span>
          ))}
        </div>
      </div>
      <h3 className="font-display font-black text-xl md:text-2xl text-tv-green-deep leading-tight">
        <Link to={detailUrl} className="hover:underline underline-offset-4 decoration-2">{ev.title}</Link>
      </h3>
      <div className="mt-4 space-y-1.5 text-sm text-tv-green-deep/80">
        <div className="flex items-center gap-2">
          <CalendarIcon size={14} /> {fmtDate(ev.date)}
        </div>
        {ev.time && (
          <div className="flex items-center gap-2">
            <Clock size={14} /> {ev.time}
          </div>
        )}
        {(ev.location || ev.maps_url) && (
          <div className="flex items-center gap-2">
            <MapPin size={14} /> <PlaceLink place={ev.location} url={ev.maps_url} />
          </div>
        )}
        {!past && (ev.contributo > 0 || ev.contributo_volontario) && (
          <div className="flex items-center gap-2 font-semibold text-tv-green-deep">
            <Euro size={14} aria-hidden="true" />
            {ev.contributo > 0 ? `Contributo ${ev.contributo} €` : "Offerta libera"}
            {ev.contributo > 0 && ev.contributo_note === "Da versare direttamente alla struttura" && (
              <span className="font-normal text-tv-green-deep/75">· alla struttura</span>
            )}
          </div>
        )}
        {!compact && !past && ev.spots <= 5 && (
          <div className="flex items-center gap-2">
            <Users size={14} />
            {ev.spots <= 0 ? (
              <span className="text-tv-bordeaux font-bold">Tutti i posti sono andati!</span>
            ) : ev.spots === 1 ? (
              <span className="text-orange-500 font-bold">⚡ Ultimo posto disponibile!</span>
            ) : (
              <span className="text-orange-500 font-bold">⚡ Ultimi {ev.spots} posti!</span>
            )}
          </div>
        )}
      </div>
      <div className="mt-auto pt-5">
        {soldOut ? (
          <div className="flex flex-col gap-2">
            <Link to={`/eventi/${ev.slug || ev.id}#prenota`} data-testid={`event-waitlist-${ev.id}`}
              className={`btn-tv inline-flex items-center justify-center gap-2 w-full px-5 py-3 rounded-full font-bold text-sm ${gold ? GOLD_BUTTON : "bg-tv-bordeaux text-tv-cream hover:bg-tv-bordeaux/90"}`}>
              Mettiti in lista d'attesa <ArrowRight size={16} />
            </Link>
            <p className="text-xs text-center text-tv-green-deep/70 leading-snug">
              Se la lista cresce, ci diamo da fare per aprire nuovi posti: una sala più grande, un'altra data, un turno in più.
            </p>
          </div>
        ) : (
          <Link
            to={`/eventi/${ev.slug || ev.id}`}
            data-testid={`event-detail-${ev.id}`}
            className={`inline-flex items-center justify-center gap-2 w-full px-5 py-3 rounded-full font-bold text-sm transition-all duration-300 ${
              past
                ? "bg-tv-green-deep/5 border border-tv-green-deep/15 text-tv-green-deep hover:bg-tv-green-deep hover:text-tv-cream"
                : gold
                  ? `btn-tv ${GOLD_BUTTON}`
                  : "btn-tv bg-tv-green-deep text-tv-cream hover:bg-tv-green-deep/85"
            }`}
          >
            {past ? "Vedi dettagli" : <>Vedi dettagli e Partecipa <ArrowRight size={16} /></>}
          </Link>
        )}
      </div>
    </article>
  );
};

// Inclinazioni alternate, come foto appoggiate sul tavolo (si raddrizzano al passaggio del mouse)
const PAST_TILTS = ["-rotate-2", "rotate-1", "-rotate-1", "rotate-2"];
const MONTHS_SHORT = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];

export const PastEventCard = ({ ev, tilt }) => {
  const [y, m, d] = String(ev.date || "").split("-");
  const photos = (ev.gallery || []).length;
  const tiltClass = tilt == null ? "" : PAST_TILTS[tilt % PAST_TILTS.length];
  return (
    <Link
      to={`/eventi/${ev.slug || ev.id}`}
      data-testid={`event-card-${ev.id}`}
      className={`group block bg-white rounded-2xl p-2.5 pb-4 shadow-[0_10px_30px_-14px_rgba(45,58,24,0.35)] border border-tv-green-deep/[0.06] transition-all duration-300 hover:rotate-0 hover:-translate-y-1.5 hover:shadow-[0_22px_45px_-18px_rgba(45,58,24,0.45)] ${tiltClass}`}
    >
      <div className="relative overflow-hidden rounded-xl aspect-[4/3] bg-tv-green-deep/[0.06]">
        {ev.has_image ? (
          <img
            src={ev.image_url || `${API}/events/${ev.id}/image`}
            alt=""
            loading="lazy"
            style={eventImgStyle(ev)}
            className={`w-full h-full ${eventImgFit(ev)} transition-transform duration-700 group-hover:scale-105`}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-5xl">{ev.emoji}</div>
        )}
        {d && (
          <div className="absolute top-2 left-2 bg-tv-cream/95 text-tv-green-deep rounded-lg px-2 py-1 text-center leading-none shadow">
            <div className="font-display font-black text-base">{Number(d)}</div>
            <div className="text-[9px] font-black uppercase tracking-wider text-tv-bordeaux mt-0.5">{MONTHS_SHORT[Number(m) - 1]} {String(y).slice(2)}</div>
          </div>
        )}
        {photos > 0 && (
          <div className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-tv-green-deep/85 text-tv-cream text-[10px] font-bold">
            {photos} foto
          </div>
        )}
      </div>
      <div className="px-1.5 pt-3">
        <span className={`inline-block max-w-full truncate align-top px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wide ${categoryColor[ev.category] || "bg-tv-sky text-tv-green-deep"}`}>
          {ev.category}
        </span>
        <h3 className="mt-1.5 font-display font-black text-sm md:text-base leading-tight text-tv-green-deep line-clamp-2">
          {ev.title}
        </h3>
        <div className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-tv-green-deep/60 group-hover:text-tv-bordeaux transition-colors">
          Rivivilo <ArrowRight size={12} className="group-hover:translate-x-0.5 transition-transform" />
        </div>
      </div>
    </Link>
  );
};

// ---------- Calendar view ----------
// Anteprima evento grande per la vista calendario: foto a sinistra, dettagli a destra
const CalendarPreviewCard = ({ ev }) => {
  const past = isPast(ev.date);
  const soldOut = !past && ev.spots <= 0;
  const excerpt = (ev.description || "").replace(/\*{1,3}([^*\n]+?)\*{1,3}/g, "$1").trim();
  return (
    <article
      data-testid={`calendar-preview-${ev.id}`}
      className="group bg-white border border-tv-green-deep/10 rounded-[2rem] overflow-hidden flex flex-col sm:flex-row transition-all duration-300 hover:-translate-y-1 hover:shadow-[0_20px_50px_-20px_rgba(5,47,23,0.25)]"
    >
      <Link to={`/eventi/${ev.slug || ev.id}`} className="sm:w-[42%] shrink-0 relative block bg-tv-green-deep/[0.05]" tabIndex={-1} aria-hidden="true">
        {ev.has_image ? (
          <img
            src={ev.image_url || `${API}/events/${ev.id}/image`}
            alt=""
            loading="lazy"
            style={eventImgStyle(ev)}
            className={`w-full h-52 sm:h-full sm:min-h-[240px] ${eventImgFit(ev)} ${past || soldOut ? "opacity-70 grayscale-[30%]" : ""}`}
          />
        ) : (
          <div className="w-full h-40 sm:h-full flex items-center justify-center text-6xl opacity-40">{ev.emoji}</div>
        )}
      </Link>
      <div className="flex-1 p-6 flex flex-col">
        <div className="flex items-center gap-2 flex-wrap mb-3">
          <span className={`px-3 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider ${categoryColor[ev.category] || "bg-tv-sky text-tv-green-deep"}`}>
            {ev.category}
          </span>
          {past && (
            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-tv-green-deep/10 text-tv-green-deep/75">Concluso</span>
          )}
          {soldOut && (
            <span className="px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-tv-bordeaux/10 text-tv-bordeaux">Sold out</span>
          )}
        </div>
        <h3 className="font-display font-black text-2xl text-tv-green-deep leading-tight">
          <Link to={`/eventi/${ev.slug || ev.id}`} className="hover:underline underline-offset-4">{ev.title}</Link>
        </h3>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-tv-green-deep/80">
          <span className="flex items-center gap-1.5"><CalendarIcon size={14} aria-hidden="true" /> {fmtDate(ev.date)}</span>
          {ev.time && <span className="flex items-center gap-1.5"><Clock size={14} aria-hidden="true" /> {ev.time}</span>}
          {(ev.location || ev.maps_url) && (
            <span className="flex items-center gap-1.5"><MapPin size={14} aria-hidden="true" /> <PlaceLink place={ev.location} url={ev.maps_url} /></span>
          )}
        </div>
        {excerpt && (
          <p className="mt-3 text-sm text-tv-green-deep/75 leading-relaxed line-clamp-3">{excerpt}</p>
        )}
        {!past && ev.spots > 0 && ev.spots <= 5 && (
          <div className="mt-3 flex items-center gap-1.5 text-sm font-bold text-tv-bordeaux">
            <Users size={14} aria-hidden="true" /> {ev.spots === 1 ? "Ultimo posto disponibile!" : `Ultimi ${ev.spots} posti!`}
          </div>
        )}
        <div className="mt-auto pt-5">
          <Link
            to={`/eventi/${ev.slug || ev.id}`}
            data-testid={`calendar-preview-detail-${ev.id}`}
            className={`inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full font-bold text-sm transition-colors ${
              past || soldOut
                ? "bg-tv-green-deep/5 border border-tv-green-deep/15 text-tv-green-deep hover:bg-tv-green-deep hover:text-tv-cream"
                : "bg-tv-green-deep text-tv-cream hover:bg-tv-green-deep/85"
            }`}
          >
            {past ? "Vedi dettagli" : soldOut ? "Vedi dettagli e lista d'attesa" : "Vedi dettagli e Partecipa"} <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </article>
  );
};

const CalendarView = ({ events, pickedDate, setPickedDate, onParticipate }) => {
  const eventDates = useMemo(
    () => events.map((e) => ({ date: new Date(e.date), category: e.category })),
    [events]
  );

  // Default month: month of the first upcoming event, or today
  const defaultMonth = useMemo(() => {
    const now = new Date();
    const upcoming = events
      .map((e) => new Date(e.date))
      .filter((d) => d >= new Date(now.getFullYear(), now.getMonth(), 1))
      .sort((a, b) => a - b);
    return upcoming[0] || now;
  }, [events]);

  const eventsForPicked = pickedDate
    ? events.filter((e) => sameDay(new Date(e.date), pickedDate))
    : [];
  // Senza giorno scelto: anteprima dei prossimi eventi
  const nextEvents = useMemo(
    () => events.filter((e) => !isPast(e.date)).sort((a, b) => new Date(a.date) - new Date(b.date)).slice(0, 3),
    [events]
  );

  // Modifiers for react-day-picker: one per category
  const modifiers = useMemo(() => {
    const m = { hasEvent: eventDates.map((e) => e.date) };
    Object.keys(categoryDot).forEach((cat) => {
      m[`cat-${cat}`] = eventDates.filter((e) => e.category === cat).map((e) => e.date);
    });
    return m;
  }, [eventDates]);

  // Giorno con eventi: casella piena col colore della categoria.
  // Più categorie nello stesso giorno → casella divisa in diagonale.
  const renderDay = (day, activeModifiers = {}) => {
    const dayEvents = events.filter((e) => sameDay(new Date(e.date), day));
    if (dayEvents.length === 0) return <span>{day.getDate()}</span>;

    const cats = [...new Set(dayEvents.map((e) => e.category))].slice(0, 3);
    const colors = cats.map((c) => categoryDot[c] || categoryDot["Eventi Sociali"]);
    const step = 100 / colors.length;
    const background = colors.length === 1
      ? colors[0]
      : `linear-gradient(135deg, ${colors.map((c, i) => `${c} ${i * step}% ${(i + 1) * step}%`).join(", ")})`;
    const past = isPast(dayEvents[0].date);
    // Giorni passati: colore attenuato ma numero ben leggibile
    const darkText = !past && cats.length === 1 && darkCategories.has(cats[0]);

    return (
      <span
        className="absolute inset-0 flex items-center justify-center rounded-xl overflow-hidden transition group-hover:brightness-95"
      >
        <span aria-hidden="true" className="absolute inset-0" style={{ background, opacity: past ? 0.35 : 1 }} />
        {activeModifiers.selected && (
          <span aria-hidden="true" className="absolute inset-0 rounded-xl shadow-[inset_0_0_0_3px_#2D3A18,inset_0_0_0_5px_#fff]" />
        )}
        <span
          className={`relative font-black ${darkText ? "text-tv-cream" : past ? "text-tv-green-deep/75" : "text-tv-green-deep"} ${
            activeModifiers.today ? "underline underline-offset-4 decoration-2" : ""
          }`}
        >
          {day.getDate()}
        </span>
      </span>
    );
  };

  return (
    <div className="grid md:grid-cols-12 gap-6 md:gap-8" data-testid="eventi-calendar">
      <div className="md:col-span-5 lg:col-span-4 self-start md:sticky md:top-28 bg-white rounded-[2rem] p-4 md:p-5 border border-tv-green-deep/10">
        <DayCalendar
          mode="single"
          locale={it}
          weekStartsOn={1}
          defaultMonth={defaultMonth}
          selected={pickedDate}
          onSelect={setPickedDate}
          modifiers={modifiers}
          modifiersClassNames={{
            hasEvent: "font-bold text-tv-green-deep",
          }}
          components={{ DayContent: ({ date, activeModifiers }) => renderDay(date, activeModifiers) }}
          className="tv-calendar mx-auto"
          classNames={{
            months: "flex flex-col items-center w-full",
            month: "space-y-4 w-full",
            caption: "flex justify-center pt-1 relative items-center mb-2",
            caption_label: "text-base font-display font-black text-tv-green-deep capitalize",
            nav: "space-x-1 flex items-center",
            nav_button:
              "h-8 w-8 bg-tv-sky/30 text-tv-green-deep hover:bg-tv-sky rounded-full inline-flex items-center justify-center transition-colors",
            nav_button_previous: "absolute left-1",
            nav_button_next: "absolute right-1",
            table: "w-full border-collapse",
            head_row: "flex w-full",
            head_cell:
              "flex-1 text-tv-green-deep/75 font-bold text-[11px] uppercase tracking-wider py-2",
            row: "flex w-full mt-1",
            cell: "flex-1 aspect-square text-center text-[13px] relative p-0.5",
            day: "group relative h-full w-full inline-flex items-center justify-center rounded-xl text-tv-green-deep hover:bg-tv-sky/40 transition-colors aria-selected:opacity-100",
            day_selected:
              "bg-tv-green-deep !text-tv-cream font-bold hover:bg-tv-green-deep hover:!text-tv-cream",
            day_today: "bg-tv-green-deep/10 font-bold",
            day_outside: "text-tv-green-deep/25",
            day_disabled: "text-tv-green-deep/25 opacity-50",
            day_hidden: "invisible",
          }}
        />
        {/* Legend */}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 justify-center">
          {Object.entries(categoryDot).map(([cat, color]) => (
            <div key={cat} className="flex items-center gap-1.5 text-xs text-tv-green-deep/75">
              <span className="block w-3 h-3 rounded" style={{ backgroundColor: color }} />
              {cat}
            </div>
          ))}
        </div>
      </div>

      <div className="md:col-span-7 lg:col-span-8 space-y-4" aria-live="polite">
        {!pickedDate ? (
          <>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="text-xs font-bold uppercase tracking-widest text-tv-bordeaux">In arrivo</div>
              <div className="text-xs text-tv-green-deep/75" data-testid="calendar-no-selection">
                Tocca un giorno colorato per vedere i suoi eventi.
              </div>
            </div>
            {nextEvents.length > 0 ? (
              nextEvents.map((ev) => <CalendarPreviewCard key={ev.id} ev={ev} />)
            ) : (
              <div className="rounded-[2rem] p-8 bg-white border border-tv-green-deep/10 text-tv-green-deep/75">
                Nessun evento in programma al momento. Torna presto!
              </div>
            )}
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="text-xs font-bold uppercase tracking-widest text-tv-bordeaux">
                {pickedDate.toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" })}
              </div>
              <button
                type="button"
                onClick={() => setPickedDate(undefined)}
                className="text-xs font-bold text-tv-green-deep underline underline-offset-4 hover:text-tv-bordeaux"
              >
                Mostra i prossimi eventi
              </button>
            </div>
            {eventsForPicked.length === 0 ? (
              <div className="rounded-[2rem] p-8 bg-white border border-tv-green-deep/10 text-tv-green-deep" data-testid="calendar-no-events">
                <div className="font-display font-black text-2xl leading-tight">Niente eventi questo giorno.</div>
                <div className="mt-2 text-sm text-tv-green-deep/75">
                  Ma se hai un'idea, proponicela: la prossima trama la tessiamo insieme.
                </div>
              </div>
            ) : (
              <div className="space-y-4" data-testid="calendar-events-list">
                {eventsForPicked.map((ev) => <CalendarPreviewCard key={ev.id} ev={ev} />)}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default Eventi;
