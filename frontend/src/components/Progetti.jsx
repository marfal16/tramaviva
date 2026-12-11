import React, { useEffect, useRef, useState } from "react";
import axios from "axios";
import { Link, useParams } from "react-router-dom";
import {
  Wine, Mountain, Stethoscope, Laptop, Heart, Palette, Users, Sparkles,
  ArrowLeft, ArrowRight, ExternalLink, Calendar as CalendarIcon, X, ChevronLeft, ChevronRight, Instagram,
} from "lucide-react";
import Navbar from "./Navbar";
import Footer from "./Footer";
import { isPast, EventCard } from "./Eventi";
import { fetchEvents } from "../lib/eventsApi";
import { cdnThumb } from "../lib/imageTools";
import { ClubDelLibroTeaser } from "./ClubDelLibro";
import { CineforumTeaser } from "./Cineforum";
import { LaTramaETrattaTeaser } from "./LaTramaETratta";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

// Icone e colori tra cui scegliere dall'admin. Le classi sono scritte per intero perché Tailwind le riconosca.
export const PROJECT_ICONS = {
  wine: { label: "Calice", Icon: Wine },
  mountain: { label: "Montagna", Icon: Mountain },
  stethoscope: { label: "Stetoscopio", Icon: Stethoscope },
  laptop: { label: "Computer", Icon: Laptop },
  heart: { label: "Cuore", Icon: Heart },
  palette: { label: "Tavolozza", Icon: Palette },
  users: { label: "Persone", Icon: Users },
  sparkles: { label: "Scintille", Icon: Sparkles },
};

export const PROJECT_COLORS = {
  green: { label: "Verde", bg: "bg-tv-green", text: "text-tv-green-deep", chip: "bg-tv-green/25" },
  bordeaux: { label: "Bordeaux", bg: "bg-tv-bordeaux", text: "text-tv-cream", chip: "bg-tv-cream/15" },
  orange: { label: "Arancione", bg: "bg-tv-orange", text: "text-tv-green-deep", chip: "bg-tv-green-deep/10" },
  sky: { label: "Azzurro", bg: "bg-tv-sky", text: "text-tv-green-deep", chip: "bg-tv-green-deep/10" },
};

const iconOf = (key) => (PROJECT_ICONS[key] || PROJECT_ICONS.sparkles).Icon;
const colorOf = (key) => PROJECT_COLORS[key] || PROJECT_COLORS.green;
const isHttp = (u) => typeof u === "string" && /^https?:\/\//i.test(u);
const paragraphs = (text) => String(text || "").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

const fmtDate = (iso) =>
  new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" });
const fmtDay = (iso) => new Date(iso).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short" });
const fmtLongDay = (iso) => new Date(iso).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" });

// Eventi del progetto (per categoria): i prossimi in ordine di data, i passati dal più recente.
// Le loro immagini non fanno da copertina al progetto: quasi sempre sono locandine con testo, che tagliate
// nella card diventano illeggibili e fuorvianti. La copertina si carica dall'admin.
const byDateAsc = (a, b) => new Date(a.date) - new Date(b.date) || String(a.time || "").localeCompare(String(b.time || ""));
const projectEvents = (project, events) => {
  const cats = project?.event_categories || [];
  const mine = (events || []).filter((e) => cats.includes(e.category));
  const upcoming = mine.filter((e) => !isPast(e.date)).sort(byDateAsc);
  const past = mine.filter((e) => isPast(e.date)).sort((a, b) => byDateAsc(b, a));
  return { upcoming, past };
};

// Nei testi scritti dall'admin email e indirizzi web diventano link cliccabili
const LINKIFY_RE = /([\w.+-]+@[\w-]+(?:\.[\w-]+)+|https?:\/\/[^\s<>"]+[^\s<>".,;:!?)»])/g;
const Linkified = ({ text }) =>
  String(text).split(LINKIFY_RE).map((part, i) => {
    if (i % 2 === 0) return part;
    const isMail = !/^https?:/i.test(part);
    return (
      <a
        key={i}
        href={isMail ? `mailto:${part}` : part}
        {...(isMail ? {} : { target: "_blank", rel: "noopener noreferrer" })}
        className="font-semibold underline underline-offset-4 decoration-2 decoration-tv-green-deep/30 hover:decoration-tv-green-deep break-words"
      >
        {part}
        {!isMail && <span className="sr-only"> (si apre in una nuova scheda)</span>}
      </a>
    );
  });

// Testo del pulsante di un argomento: quello scelto dall'admin, altrimenti il nome (la parte prima di " — ")
const topicLinkLabel = (t) => {
  if (t.link_label) return t.link_label;
  const name = String(t.title || "").split(/\s[—–-]\s|:\s/)[0].trim();
  return name && name.length <= 40 ? `Scopri ${name}` : "Scopri di più";
};

const Shell = ({ children }) => (
  <div className="App bg-tv-cream min-h-screen">
    <Navbar />
    <main id="main" className="pt-32 pb-20 md:pt-40">
      <div className="mx-auto max-w-7xl px-6 md:px-10">{children}</div>
    </main>
    <Footer />
  </div>
);

// ---------- Elenco dei progetti: /progetti ----------
export const ProgettiPage = () => {
  const [projects, setProjects] = useState(null);
  const [error, setError] = useState(false);
  const [events, setEvents] = useState(null); // null = ancora in arrivo: le date non si mostrano

  useEffect(() => {
    window.scrollTo(0, 0);
    axios.get(`${API}/projects`).then((r) => setProjects(r.data)).catch(() => setError(true));
    fetchEvents().then((d) => setEvents(Array.isArray(d) ? d : [])).catch(() => setEvents([]));
  }, []);

  return (
    <Shell>
      <div className="flex items-end justify-between flex-wrap gap-6 mb-12">
        <div>
          <div className="text-xs font-bold uppercase tracking-[0.3em] text-tv-bordeaux mb-4">Cosa facciamo</div>
          <h1 className="font-display font-black text-4xl md:text-5xl lg:text-6xl leading-[0.95] text-tv-green-deep">
            I nostri progetti
          </h1>
        </div>
        <p className="max-w-sm text-tv-green-deep/75 text-base">
          Le nostre attività variano, ma la trama resta la stessa: farti incontrare persone vere,
          fuori dallo schermo. Scegli un progetto per scoprire di più.
        </p>
      </div>

      {error ? (
        <p className="text-tv-green-deep/75">Non siamo riusciti a caricare i progetti. Riprova tra poco.</p>
      ) : projects === null ? (
        // Card vuote della stessa forma: quando arrivano i progetti la pagina non salta
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 md:gap-6" data-testid="progetti-loading">
          <span className="sr-only" role="status">Caricamento dei progetti…</span>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} aria-hidden="true" className="rounded-[2rem] bg-tv-green-deep/[0.06] min-h-[260px] p-7 md:p-8 flex flex-col animate-pulse">
              <div className="w-8 h-8 rounded-lg bg-tv-green-deep/10" />
              <div className="mt-6 h-7 w-2/3 rounded-full bg-tv-green-deep/10" />
              <div className="mt-4 h-4 w-full rounded-full bg-tv-green-deep/[0.07]" />
              <div className="mt-2 h-4 w-4/5 rounded-full bg-tv-green-deep/[0.07]" />
              <div className="mt-auto h-4 w-32 rounded-full bg-tv-green-deep/10" />
            </div>
          ))}
        </div>
      ) : projects.length === 0 ? (
        <p className="text-tv-green-deep/75">I progetti arrivano presto.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 md:gap-6" data-testid="progetti-griglia">
          {projects.map((p) => {
            const Icon = iconOf(p.icon);
            const c = colorOf(p.color);
            const cover = p.cover_url ? { src: cdnThumb(p.cover_url, 900) } : null;
            // undefined = date non ancora arrivate (non si mostra nulla), null = nessuna data in programma
            // Con gli eventi in secondo piano (es. la Bottega) la scheda non annuncia date
            const next = events && !p.events_secondary ? projectEvents(p, events).upcoming[0] || null : undefined;
            return (
              <Link
                key={p.id}
                to={`/progetti/${p.slug}`}
                data-testid={`project-card-${p.slug}`}
                className={`${c.bg} ${c.text} group rounded-[2rem] overflow-hidden flex flex-col min-h-[260px] transition-all duration-500 hover:-translate-y-1.5 hover:shadow-[0_18px_40px_-18px_rgba(5,47,23,0.45)]`}
              >
                {cover && (
                  <div className="h-44 md:h-52 overflow-hidden bg-tv-green-deep/10">
                    <img
                      src={cover.src}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                    />
                  </div>
                )}
                <div className="p-7 md:p-8 flex flex-col grow">
                  <div className="flex items-center justify-between gap-3">
                    <Icon size={32} strokeWidth={2.2} aria-hidden="true" />
                    {p.tag && <span className="text-xs font-bold uppercase tracking-wider text-right">{p.tag}</span>}
                  </div>
                  <h2 className="mt-6 font-display font-black text-2xl md:text-3xl leading-tight">{p.title}</h2>
                  {p.summary && <p className="mt-2 text-sm md:text-base leading-snug">{p.summary}</p>}
                  {next !== undefined && (
                    <span className={`mt-5 self-start inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold ${c.chip}`}>
                      <CalendarIcon size={13} aria-hidden="true" />
                      {next ? <>Prossimo: {fmtDay(next.date)}</> : "Nuove date in arrivo"}
                    </span>
                  )}
                  <span className="mt-auto pt-6 inline-flex items-center gap-2 font-bold text-sm">
                    Scopri il progetto
                    <ArrowRight size={16} aria-hidden="true" className="transition-transform group-hover:translate-x-1" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {/* I nostri club: gruppi con un appuntamento fisso */}
      <section className="mt-16 md:mt-20" data-testid="progetti-club">
        <div className="mb-8">
          <div className="flex items-center gap-2 mb-3">
            <span className="w-2.5 h-2.5 rounded-full bg-tv-bordeaux" />
            <span className="text-xs font-black uppercase tracking-widest text-tv-green-deep/75">I nostri club</span>
          </div>
          <h2 className="font-display font-black text-3xl md:text-4xl text-tv-green-deep leading-tight">
            Gruppi che si ritrovano, sempre:{" "}
            <span className="italic font-light text-tv-bordeaux">un libro, un film e una partita.</span>
          </h2>
          <p className="mt-2 text-tv-green-deep/75 max-w-xl">
            Non eventi isolati, ma comunità con un ritmo: incontri periodici, discussioni, un filo che lega ogni appuntamento al successivo.
          </p>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          <ClubDelLibroTeaser />
          <CineforumTeaser />
          <LaTramaETrattaTeaser />
        </div>
      </section>
    </Shell>
  );
};

// ---------- Foto degli eventi passati del progetto ----------
// Mosaico a 4 colonne (2 su telefono) con tessere di misure diverse. Le foto arrivano a gruppi di 6: ogni gruppo
// ha una composizione che riempie le righe senza buchi, anche se l'ultimo gruppo è incompleto.
const PHOTOS_PER_STEP = 6;
const TILE = {
  big: "lg:col-span-2 lg:row-span-2",
  one: "lg:col-span-1",
  wide: "lg:col-span-2",
  full: "lg:col-span-4",
};
const PATTERNS = {
  1: ["full"],
  2: ["wide", "wide"],
  3: ["big", "wide", "wide"],
  4: ["big", "one", "one", "wide"],
  5: ["big", "one", "one", "wide", "full"],
  6: ["big", "one", "one", "wide", "wide", "wide"],
};

// Classi di ogni foto: su telefono la prima del gruppo (e l'ultima, se resterebbe sola) occupa tutta la riga.
const tileClasses = (count, i) => {
  const mobileWide = i === 0 || (i === count - 1 && (count - 1) % 2 === 1) ? "col-span-2" : "";
  return `${mobileWide} ${TILE[PATTERNS[count][i]]}`;
};

// Le copertine più vecchie si servono dal server e arrivano come indirizzo relativo (/api/...)
const photoSrc = (url, width) =>
  cdnThumb(url.startsWith("/") ? `${process.env.REACT_APP_BACKEND_URL}${url}` : url, width);

const shortDate = (iso) =>
  new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" });

const ProjectPhotos = ({ slug }) => {
  const [photos, setPhotos] = useState([]);
  const [shown, setShown] = useState(PHOTOS_PER_STEP);
  const [open, setOpen] = useState(null); // posizione della foto ingrandita

  useEffect(() => {
    let alive = true;
    setShown(PHOTOS_PER_STEP);
    setOpen(null);
    axios.get(`${API}/projects/${encodeURIComponent(slug)}/photos`)
      .then((r) => { if (alive) setPhotos(r.data); })
      .catch(() => { if (alive) setPhotos([]); });
    return () => { alive = false; };
  }, [slug]);

  // Con la finestra aperta: frecce per scorrere, la pagina sotto non scorre
  useEffect(() => {
    if (open === null) return undefined;
    const onKey = (e) => {
      if (e.key === "ArrowRight") setOpen((i) => (i + 1) % photos.length);
      if (e.key === "ArrowLeft") setOpen((i) => (i - 1 + photos.length) % photos.length);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [open, photos.length]);

  // Le foto accanto a quella aperta si scaricano in anticipo, così scorrendo compaiono subito
  useEffect(() => {
    if (open === null || photos.length < 2) return;
    [open + 1, open - 1].forEach((i) => {
      const p = photos[(i + photos.length) % photos.length];
      if (p) new Image().src = photoSrc(p.url, 1800);
    });
  }, [open, photos]);

  // Su telefono si scorre col dito: un trascinamento orizzontale deciso cambia foto
  const touch = useRef(null);
  const onTouchStart = (e) => {
    const t = e.touches[0];
    touch.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e) => {
    const start = touch.current;
    touch.current = null;
    if (!start || photos.length < 2) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    setOpen((i) => (dx < 0 ? (i + 1) % photos.length : (i - 1 + photos.length) % photos.length));
  };

  if (photos.length === 0) return null;

  const visible = photos.slice(0, shown);
  const groups = [];
  for (let i = 0; i < visible.length; i += PHOTOS_PER_STEP) groups.push(visible.slice(i, i + PHOTOS_PER_STEP));
  const current = open !== null ? photos[open] : null;

  return (
    <section className="mt-16 md:mt-24" aria-labelledby="progetto-foto" data-testid="progetto-foto">
      <div className="text-xs font-bold uppercase tracking-[0.3em] text-tv-bordeaux mb-3">Dai nostri eventi</div>
      <h2 id="progetto-foto" className="font-display font-black text-2xl md:text-3xl text-tv-green-deep">
        Momenti che abbiamo vissuto
      </h2>

      <div className="mt-6 space-y-3 md:space-y-4">
        {groups.map((group, g) => (
          <div
            key={g}
            className="grid grid-cols-2 lg:grid-cols-4 grid-flow-dense gap-3 md:gap-4 auto-rows-[140px] sm:auto-rows-[170px] lg:auto-rows-[190px]"
          >
            {group.map((p, i) => {
              const index = g * PHOTOS_PER_STEP + i;
              const label = `${p.event_title}, ${shortDate(p.event_date)}`;
              return (
                <button
                  key={`${p.url}-${index}`}
                  type="button"
                  onClick={() => setOpen(index)}
                  aria-label={`Ingrandisci la foto: ${label}`}
                  className={`${tileClasses(group.length, i)} group relative overflow-hidden rounded-2xl bg-tv-green-deep/10 focus:outline-none focus-visible:ring-4 focus-visible:ring-tv-orange`}
                >
                  <img
                    src={photoSrc(p.url, group.length > 1 && i === 0 ? 1100 : 700)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    style={{ objectPosition: `${p.pos_x ?? 50}% ${p.pos_y ?? 50}%` }}
                    className="absolute inset-0 w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                  />
                  <span className="absolute inset-x-0 bottom-0 px-3 pt-8 pb-3 md:px-4 md:pb-4 text-left bg-gradient-to-t from-tv-green-deep/85 via-tv-green-deep/35 to-transparent text-tv-cream">
                    <span className="block font-display font-black text-sm md:text-base leading-tight line-clamp-2">{p.event_title}</span>
                    <span className="block mt-0.5 text-[11px] font-bold uppercase tracking-wider">{shortDate(p.event_date)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>

      {photos.length > shown && (
        <div className="mt-6 text-center">
          <button
            type="button"
            onClick={() => setShown((s) => s + PHOTOS_PER_STEP)}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-full font-bold text-sm bg-white text-tv-green-deep border border-tv-green-deep/15 hover:bg-tv-sky/30 transition-colors"
          >
            Mostra altre foto ({photos.length - shown})
          </button>
        </div>
      )}

      {current && (
        <div
          className="fixed inset-0 z-[70] bg-tv-green-deep/90 backdrop-blur-sm flex flex-col items-center justify-center p-4"
          onClick={() => setOpen(null)}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
        >
          <h3 className="sr-only">Foto dell'evento {current.event_title}</h3>
          <button
            type="button"
            aria-label="Chiudi"
            onClick={(e) => { e.stopPropagation(); setOpen(null); }}
            className="absolute top-4 right-4 p-3 rounded-full bg-tv-cream text-tv-green-deep hover:bg-white"
          >
            <X size={20} aria-hidden="true" />
          </button>
          {photos.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Foto precedente"
                onClick={(e) => { e.stopPropagation(); setOpen((i) => (i - 1 + photos.length) % photos.length); }}
                className="absolute left-2 md:left-6 top-1/2 -translate-y-1/2 p-3 rounded-full bg-tv-cream/90 text-tv-green-deep hover:bg-white"
              >
                <ChevronLeft size={22} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Foto successiva"
                onClick={(e) => { e.stopPropagation(); setOpen((i) => (i + 1) % photos.length); }}
                className="absolute right-2 md:right-6 top-1/2 -translate-y-1/2 p-3 rounded-full bg-tv-cream/90 text-tv-green-deep hover:bg-white"
              >
                <ChevronRight size={22} aria-hidden="true" />
              </button>
            </>
          )}
          <img
            src={photoSrc(current.url, 1800)}
            alt={`Foto dell'evento ${current.event_title}, ${shortDate(current.event_date)}`}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[75vh] max-w-full rounded-2xl object-contain"
          />
          <div className="mt-4 text-center text-tv-cream" onClick={(e) => e.stopPropagation()}>
            <div className="font-display font-black text-lg md:text-xl">{current.event_title}</div>
            <div className="text-xs font-bold uppercase tracking-wider">
              {shortDate(current.event_date)}
              {photos.length > 1 && <span aria-live="polite"> · Foto {open + 1} di {photos.length}</span>}
            </div>
            {current.event_slug && (
              <Link
                to={`/eventi/${current.event_slug}`}
                onClick={() => setOpen(null)}
                className="mt-2 inline-flex items-center gap-1.5 text-sm font-bold underline underline-offset-4 hover:text-tv-mint"
              >
                Vai alla pagina dell'evento <ArrowRight size={14} aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
      )}
    </section>
  );
};

// ---------- Pagina di un progetto: /progetti/:slug ----------
const INSTAGRAM_URL = "https://www.instagram.com/tramavivaaps/";
const pillLight =
  "inline-flex items-center gap-2 px-5 py-2.5 rounded-full font-bold text-sm bg-white text-tv-green-deep border border-tv-green-deep/15 hover:bg-tv-sky/30 transition-colors";
const pillDark =
  "inline-flex items-center gap-2 px-5 py-2.5 rounded-full font-bold text-sm bg-tv-green-deep text-tv-cream hover:bg-tv-green-deep/85 transition-colors";

// Riquadro nella copertina: la prima cosa che chi arriva vuole sapere è quando può esserci
const NextUp = ({ ev, total }) => {
  const d = new Date(ev.date);
  return (
    <div className="mt-8 max-w-xl">
      <Link
        to={`/eventi/${ev.slug || ev.id}`}
        data-testid="progetto-prossimo"
        className="group/next flex items-center gap-4 rounded-2xl bg-white text-tv-green-deep p-3 pr-5 shadow-[0_10px_30px_-18px_rgba(5,47,23,0.5)] transition-transform hover:-translate-y-0.5"
      >
        <span className="shrink-0 w-16 h-16 rounded-xl bg-tv-green-deep text-tv-cream flex flex-col items-center justify-center leading-none" aria-hidden="true">
          <span className="font-display font-black text-2xl">{d.getDate()}</span>
          <span className="mt-1 text-[10px] font-bold uppercase tracking-wider">
            {d.toLocaleDateString("it-IT", { month: "short" }).replace(".", "")}
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] font-bold uppercase tracking-wider text-tv-bordeaux">Prossimo appuntamento</span>
          <span className="block mt-0.5 font-display font-black text-lg leading-tight line-clamp-2">{ev.title}</span>
          <span className="block mt-0.5 text-sm text-tv-green-deep/75 first-letter:uppercase">
            {fmtLongDay(ev.date)}{ev.time ? ` · ${ev.time}` : ""}
          </span>
        </span>
        <ArrowRight size={18} aria-hidden="true" className="shrink-0 transition-transform group-hover/next:translate-x-1" />
      </Link>
      {total > 1 && (
        <a href="#appuntamenti" className="mt-3 inline-flex items-center gap-1.5 text-sm font-bold underline underline-offset-4 decoration-2">
          Tutte le date in programma ({total})
        </a>
      )}
    </div>
  );
};

const Appointments = ({ upcoming, last, title, secondary }) => (secondary && upcoming.length === 0 ? null : (
  <section id="appuntamenti" className="mt-16 md:mt-24 scroll-mt-32" data-testid="progetto-eventi">
    <h2 className="font-display font-black text-2xl md:text-3xl text-tv-green-deep">{title || "Prossimi appuntamenti"}</h2>
    {upcoming.length > 0 ? (
      <>
        <div className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {upcoming.slice(0, 6).map((ev) => <EventCard key={ev.id} ev={ev} />)}
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link to="/#eventi" className={pillLight}>
            {upcoming.length > 6 ? `Tutti gli eventi (${upcoming.length} per questo progetto)` : "Tutti gli eventi"}
            <ArrowRight size={14} aria-hidden="true" />
          </Link>
          <Link to="/iscrizione" className={pillDark}>
            Diventa socio <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </>
    ) : (
      // Nessuna data: invece di un vicolo cieco, si dice cosa è successo e dove arriveranno le novità
      <div className="mt-6 rounded-[2rem] bg-white border border-tv-green-deep/10 p-6 md:p-8 flex flex-col md:flex-row md:items-center md:justify-between gap-6">
        <div className="max-w-xl">
          <div className="font-display font-black text-xl md:text-2xl text-tv-green-deep">Nuove date in arrivo</div>
          <p className="mt-2 text-tv-green-deep/75 leading-relaxed">
            {last ? (
              <>
                L'ultimo appuntamento è stato{" "}
                <Link to={`/eventi/${last.slug || last.id}`} className="font-semibold text-tv-green-deep underline underline-offset-4">
                  {last.title.trim()}
                </Link>
                , il {fmtDate(last.date)}.{" "}
              </>
            ) : (
              "Stiamo preparando i prossimi appuntamenti. "
            )}
            Le nuove date le annunciamo prima su Instagram.
          </p>
        </div>
        <div className="flex flex-wrap gap-3 shrink-0">
          <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" className={pillDark}>
            <Instagram size={15} aria-hidden="true" /> Seguici su Instagram
            <span className="sr-only">(si apre in una nuova scheda)</span>
          </a>
          <Link to="/#eventi" className={pillLight}>
            Altri eventi <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </div>
    )}
  </section>
));

export const ProgettoDettaglio = () => {
  const { slug } = useParams();
  const [project, setProject] = useState(undefined); // undefined = sta caricando, null = non esiste
  const [others, setOthers] = useState([]);
  const [events, setEvents] = useState(null); // null = ancora in arrivo

  useEffect(() => {
    window.scrollTo(0, 0);
    let alive = true;
    setProject(undefined);
    axios.get(`${API}/projects/${encodeURIComponent(slug)}`)
      .then((r) => { if (alive) setProject(r.data); })
      .catch(() => { if (alive) setProject(null); });
    axios.get(`${API}/projects`).then((r) => { if (alive) setOthers(r.data.filter((p) => p.slug !== slug)); }).catch(() => {});
    fetchEvents()
      .then((d) => { if (alive) setEvents(Array.isArray(d) ? d : []); })
      .catch(() => { if (alive) setEvents([]); });
    return () => { alive = false; };
  }, [slug]);

  useEffect(() => {
    if (!project) return undefined;
    const previous = document.title;
    document.title = `${project.title} — APS Trama Viva`;
    return () => { document.title = previous; };
  }, [project]);

  if (project === undefined) {
    return <Shell><p className="text-tv-green-deep/75" data-testid="progetto-loading">Caricamento…</p></Shell>;
  }
  if (project === null) {
    return (
      <Shell>
        <h1 className="font-display font-black text-4xl text-tv-green-deep">Progetto non trovato</h1>
        <p className="mt-3 text-tv-green-deep/75">Forse l'indirizzo è sbagliato o il progetto non è più online.</p>
        <Link to="/progetti" className="mt-6 inline-flex items-center gap-2 font-bold text-tv-green-deep underline">
          <ArrowLeft size={16} aria-hidden="true" /> Tutti i progetti
        </Link>
      </Shell>
    );
  }

  const Icon = iconOf(project.icon);
  const c = colorOf(project.color);
  const topics = (project.topics || []).filter((t) => t.title || t.text || t.image_url);
  const { upcoming, past } = projectEvents(project, events || []);
  const cover = project.cover_url ? { src: cdnThumb(project.cover_url, 1400) } : null;
  // Eventi in secondo piano (es. la Bottega): prima gli argomenti, eventi e foto in fondo, nessun «Prossimo» in copertina
  const secondary = !!project.events_secondary;
  // Con date in programma la sezione sale subito dopo l'introduzione; senza, resta in fondo
  const appointments = events && (
    <Appointments upcoming={upcoming} last={past[0]} title={project.events_title} secondary={secondary} />
  );
  const eventsFirst = upcoming.length > 0 && !secondary;

  return (
    <Shell>
      <Link
        to="/progetti"
        data-testid="progetto-back-link"
        className="inline-flex items-center gap-2 text-sm font-bold text-tv-green-deep/75 hover:text-tv-green-deep mb-8"
      >
        <ArrowLeft size={16} aria-hidden="true" /> Tutti i progetti
      </Link>

      {/* Copertina */}
      <section className={`${c.bg} ${c.text} rounded-[2.5rem] overflow-hidden grid ${cover ? "md:grid-cols-2" : ""}`}>
        <div className="p-8 md:p-12 flex flex-col justify-center">
          <div className="flex items-center gap-3">
            <span className={`w-12 h-12 rounded-2xl ${c.chip} flex items-center justify-center`}>
              <Icon size={26} strokeWidth={2.2} aria-hidden="true" />
            </span>
            {project.tag && <span className="text-xs font-bold uppercase tracking-wider">{project.tag}</span>}
          </div>
          <h1 className="mt-6 font-display font-black text-4xl md:text-5xl lg:text-6xl leading-[0.95]">{project.title}</h1>
          {project.summary && <p className="mt-5 text-base md:text-lg max-w-xl leading-snug">{project.summary}</p>}
          {upcoming[0] && !secondary && <NextUp ev={upcoming[0]} total={upcoming.length} />}
        </div>
        {cover && (
          <img src={cover.src} alt="" className="w-full h-64 md:h-full min-h-[280px] object-cover" />
        )}
      </section>

      {/* Introduzione */}
      {(project.intro_title || project.intro_text) && (
        <section className="mt-14 md:mt-20 max-w-3xl">
          {project.intro_title && (
            <h2 className="font-display font-black text-3xl md:text-4xl leading-tight text-tv-green-deep">{project.intro_title}</h2>
          )}
          <div className="mt-5 space-y-4 text-tv-green-deep/85 text-base md:text-lg leading-relaxed">
            {paragraphs(project.intro_text).map((p, i) => (
              <p key={i} className="whitespace-pre-line"><Linkified text={p} /></p>
            ))}
          </div>
        </section>
      )}

      {eventsFirst && appointments}

      {/* Argomenti */}
      {topics.length > 0 && (
        <section className="mt-14 md:mt-20" data-testid="progetto-argomenti">
          {project.topics_title && (
            <h2 className="mb-8 md:mb-10 font-display font-black text-3xl md:text-4xl leading-tight text-tv-green-deep">{project.topics_title}</h2>
          )}
          <div className="space-y-14 md:space-y-20">
          {topics.map((t, i) => (
            <article key={t.id} className="grid md:grid-cols-2 gap-8 md:gap-12 items-center">
              {t.image_url && (
                <img
                  src={cdnThumb(t.image_url, 1100)}
                  alt={t.image_alt || ""}
                  loading="lazy"
                  decoding="async"
                  className={`w-full h-72 md:h-96 object-cover rounded-[2rem] ${i % 2 ? "md:order-2" : ""}`}
                />
              )}
              <div className={t.image_url ? "" : "md:col-span-2 max-w-3xl"}>
                {t.title && <h3 className="font-display font-black text-2xl md:text-3xl leading-tight text-tv-green-deep">{t.title}</h3>}
                <div className="mt-4 space-y-3 text-tv-green-deep/85 leading-relaxed">
                  {paragraphs(t.text).map((p, k) => <p key={k} className="whitespace-pre-line"><Linkified text={p} /></p>)}
                </div>
                {isHttp(t.link_url) && (
                  <a href={t.link_url} target="_blank" rel="noopener noreferrer" className={`mt-5 ${pillDark}`}>
                    {topicLinkLabel(t)}
                    <ExternalLink size={14} aria-hidden="true" />
                    <span className="sr-only">(si apre in una nuova scheda)</span>
                  </a>
                )}
              </div>
            </article>
          ))}
          </div>
        </section>
      )}

      {/* Foto degli eventi passati: con gli eventi in secondo piano vengono dopo gli appuntamenti */}
      {!secondary && <ProjectPhotos slug={project.slug} />}

      {!eventsFirst && appointments}

      {secondary && <ProjectPhotos slug={project.slug} />}

      {/* Altri progetti */}
      {others.length > 0 && (
        <section className="mt-16 md:mt-24" aria-labelledby="altri-progetti">
          <h2 id="altri-progetti" className="text-xs font-bold uppercase tracking-[0.3em] text-tv-green-deep/75">Scopri anche</h2>
          <div className="mt-4 flex flex-wrap gap-3">
            {others.map((p) => {
              const OIcon = iconOf(p.icon);
              return (
                <Link
                  key={p.id}
                  to={`/progetti/${p.slug}`}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-sm font-bold bg-white text-tv-green-deep border border-tv-green-deep/10 hover:bg-tv-sky/30 transition-colors"
                >
                  <OIcon size={15} aria-hidden="true" /> {p.title}
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </Shell>
  );
};

export default ProgettiPage;
