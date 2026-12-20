import React, { useEffect, useRef, useState } from "react";
import axios from "axios";
import { Link, Navigate, useParams } from "react-router-dom";
import {
  Wine, Mountain, Stethoscope, Laptop, Heart, Palette, Users, Sparkles, BookOpen, Scissors, ShieldPlus, Leaf, Film, Briefcase, Bus, Fish, UtensilsCrossed, Music, Lightbulb, Volleyball,
  ArrowLeft, ArrowRight, ExternalLink, Calendar as CalendarIcon, X, ChevronLeft, ChevronRight, Instagram,
} from "lucide-react";
import Navbar from "./Navbar";
import Footer from "./Footer";
import { isPast, EventCard } from "./Eventi";
import { fetchEvents } from "../lib/eventsApi";
import { cdnThumb } from "../lib/imageTools";
import { CLUBS_CONFIG } from "../clubsConfig";

import UramakiIcon from "./UramakiIcon";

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
  book: { label: "Libro", Icon: BookOpen },
  scissors: { label: "Forbici", Icon: Scissors },
  shield: { label: "Scudo", Icon: ShieldPlus },
  leaf: { label: "Foglia", Icon: Leaf },
  film: { label: "Pellicola", Icon: Film },
  briefcase: { label: "Valigetta", Icon: Briefcase },
  bus: { label: "Pullman", Icon: Bus },
  fish: { label: "Pesce", Icon: Fish },
  sushi: { label: "Uramaki", Icon: UramakiIcon },
  music: { label: "Musica", Icon: Music },
  volleyball: { label: "Pallone", Icon: Volleyball },
  utensils: { label: "Posate", Icon: UtensilsCrossed },
};

export const PROJECT_COLORS = {
  green: { label: "Verde", bg: "bg-tv-green", text: "text-tv-green-deep", chip: "bg-tv-green/25" },
  bordeaux: { label: "Bordeaux", bg: "bg-tv-bordeaux", text: "text-tv-cream", chip: "bg-tv-cream/15" },
  orange: { label: "Arancione", bg: "bg-tv-orange", text: "text-tv-green-deep", chip: "bg-tv-green-deep/10" },
  sky: { label: "Azzurro", bg: "bg-tv-sky", text: "text-tv-green-deep", chip: "bg-tv-green-deep/10" },
  deep: { label: "Verde scuro", bg: "bg-tv-green-deep", text: "text-tv-cream", chip: "bg-tv-cream/15" },
  mint: { label: "Menta", bg: "bg-tv-mint", text: "text-tv-green-deep", chip: "bg-tv-green-deep/10" },
};

// Dove porta la scheda: la pagina che il progetto ha già nel sito (es. /cineforum), altrimenti la sua pagina progetto
export const projectHref = (p) => (p.page_url && p.page_url.startsWith("/") && !p.page_url.startsWith("//") ? p.page_url : `/progetti/${p.slug}`);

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
  // eventi del progetto (categoria = nome del progetto) e quelli degli altri progetti o club che mostra
  const mine = (events || []).filter((e) => e.category === project?.title || cats.includes(e.category));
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

const pillLight =
  "inline-flex items-center gap-2 px-5 py-2.5 rounded-full font-bold text-sm bg-white text-tv-green-deep border border-tv-green-deep/15 hover:bg-tv-sky/30 transition-colors";
const pillDark =
  "inline-flex items-center gap-2 px-5 py-2.5 rounded-full font-bold text-sm bg-tv-green-deep text-tv-cream hover:bg-tv-green-deep/85 transition-colors";

const Shell = ({ children }) => (
  <div className="App bg-tv-cream min-h-screen">
    <Navbar />
    <main id="main" className="pt-32 pb-20 md:pt-40">
      <div className="mx-auto max-w-7xl px-6 md:px-10">{children}</div>
    </main>
    <Footer />
  </div>
);

// ---------- Elenco dei progetti per ambito: /progetti ----------
// Ogni ambito racconta cosa ci sta a cuore; sotto, i progetti con cui lo mettiamo in pratica.
// Un progetto compare per intero nel suo ambito principale (il primo) e come rimando negli altri.

// Scheda di un progetto dentro un ambito: foto (o colore) a sinistra, testo a destra
const ProjectCard = ({ p, events }) => {
  const Icon = iconOf(p.icon);
  const c = colorOf(p.color);
  // undefined = date non ancora arrivate (non si mostra nulla), null = nessuna data in programma.
  // Con gli eventi in secondo piano (es. la Bottega) la scheda non annuncia date.
  // Senza categorie di eventi collegate (es. i club con la loro pagina) non si parla di date.
  const hasEvents = (p.event_categories || []).length > 0 || (events || []).some((e) => e.category === p.title);
  const next = events && hasEvents && !p.events_secondary ? projectEvents(p, events).upcoming[0] || null : undefined;
  return (
    <Link
      to={projectHref(p)}
      data-testid={`project-card-${p.slug}`}
      className={`${c.bg} ${c.text} group flex flex-col rounded-[2rem] overflow-hidden transition-all hover:-translate-y-0.5 hover:shadow-[0_8px_30px_-12px_rgba(5,47,23,0.35)]`}
    >
      {p.cover_url && (
        <div className="h-32 overflow-hidden bg-tv-green-deep/10">
          <img
            src={cdnThumb(p.cover_url, 600)}
            alt=""
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
          />
        </div>
      )}
      <div className="flex-1 flex flex-col p-5 md:p-6">
        {p.tag && <span className="text-[11px] font-bold uppercase tracking-wider opacity-80">{p.tag}</span>}
        <div className={`${p.tag ? "mt-2" : ""} flex items-center gap-3`}>
          <span className={`w-10 h-10 rounded-xl ${c.chip} flex items-center justify-center shrink-0`}>
            <Icon size={20} strokeWidth={2.2} aria-hidden="true" />
          </span>
          <h4 className="font-display font-black text-xl leading-tight">{p.title}</h4>
        </div>
        {p.summary && <p className="mt-3 text-sm leading-snug">{p.summary}</p>}
        <div className="mt-auto pt-4 flex flex-wrap items-center justify-between gap-2">
          {next ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-bold opacity-85">
              <CalendarIcon size={13} aria-hidden="true" /> Prossimo: {fmtDay(next.date)}
            </span>
          ) : <span />}
          <span className="inline-flex items-center gap-1.5 text-sm font-bold">
            Scopri il progetto <ArrowRight size={14} aria-hidden="true" className="transition-transform group-hover:translate-x-0.5" />
          </span>
        </div>
      </div>
    </Link>
  );
};

// Scheda di un club: bianca, per distinguerla dai progetti colorati. Mostra la prossima data della sua categoria.
const ClubCard = ({ club, events }) => {
  const Icon = club.icon;
  const next = events
    ? events.filter((e) => e.category === club.eventCategory && !isPast(e.date)).sort(byDateAsc)[0] || null
    : undefined;
  return (
    <Link
      to={club.path}
      data-testid={`club-card-${club.key}`}
      className="group flex flex-col rounded-[2rem] bg-white border border-tv-green-deep/10 p-5 md:p-6 text-tv-green-deep transition-all hover:-translate-y-0.5 hover:border-tv-green-deep/25 hover:shadow-[0_8px_30px_-12px_rgba(5,47,23,0.18)]"
    >
      <div className="flex items-center gap-3">
        <span className="w-10 h-10 rounded-xl bg-tv-green-deep/[0.06] flex items-center justify-center shrink-0">
          <Icon size={20} className={club.iconColor} aria-hidden="true" />
        </span>
        <h4 className="font-display font-black text-xl leading-tight">{club.label}</h4>
      </div>
      {club.summary && <p className="mt-3 text-sm text-tv-green-deep/75 leading-snug">{club.summary}</p>}
      <div className="mt-auto pt-4 flex flex-wrap items-center justify-between gap-2">
        {next ? (
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-tv-green-deep/80">
            <CalendarIcon size={13} aria-hidden="true" /> Prossimo: {fmtDay(next.date)}
          </span>
        ) : <span />}
        <span className="inline-flex items-center gap-1.5 text-sm font-bold">
          Entra nel club <ArrowRight size={14} aria-hidden="true" className="transition-transform group-hover:translate-x-0.5" />
        </span>
      </div>
    </Link>
  );
};

// Un ambito: a sinistra cosa ci sta a cuore, a destra i progetti (misure concrete) e i club (gruppi di persone)
const AmbitoSection = ({ ambito, main, also, clubs, events }) => {
  const Icon = iconOf(ambito.icon);
  const c = colorOf(ambito.color);
  const headingId = `ambito-${ambito.slug}-titolo`;
  return (
    <section
      id={ambito.slug}
      aria-labelledby={headingId}
      data-testid={`ambito-${ambito.slug}`}
      className="scroll-mt-32 grid lg:grid-cols-12 gap-5 md:gap-6 lg:items-start"
    >
      <div className={`${c.bg} ${c.text} lg:col-span-5 lg:sticky lg:top-28 rounded-[2.5rem] p-7 md:p-10`}>
        <div className="flex items-center gap-3">
          <span className={`w-12 h-12 rounded-2xl ${c.chip} flex items-center justify-center`}>
            <Icon size={24} strokeWidth={2.2} aria-hidden="true" />
          </span>
          <h2 id={headingId} className="font-display font-black text-2xl md:text-3xl leading-none">{ambito.name}</h2>
        </div>
        {ambito.heart_title && (
          <>
            <div className="mt-8 text-[11px] font-bold uppercase tracking-[0.25em] opacity-80">Cosa ci sta a cuore</div>
            <p className="mt-2 font-display font-black text-2xl md:text-[1.75rem] leading-tight">{ambito.heart_title}</p>
          </>
        )}
        {ambito.heart_text && (
          <div className="mt-4 space-y-3 text-[15px] md:text-base leading-relaxed opacity-95">
            {paragraphs(ambito.heart_text).map((t, i) => <p key={i} className="whitespace-pre-line"><Linkified text={t} /></p>)}
          </div>
        )}
        {/* porta al modulo dei messaggi, con il messaggio già avviato */}
        <Link
          to="/#contatti"
          state={{ messaggio: `Ciao! Vorrei proporre un progetto per l'ambito «${ambito.name}»: ` }}
          data-testid={`ambito-${ambito.slug}-proponi`}
          className={`mt-7 inline-flex items-center gap-2 px-5 py-2.5 rounded-full font-bold text-sm transition-opacity hover:opacity-90 ${
            c.text === "text-tv-cream" ? "bg-tv-cream text-tv-green-deep" : "bg-tv-green-deep text-tv-cream"}`}
        >
          <Lightbulb size={15} aria-hidden="true" /> Proponi un progetto
        </Link>
      </div>

      <div className="lg:col-span-7">
        {main.length + clubs.length > 0 && (
          <h3 className="text-xs font-bold uppercase tracking-[0.3em] text-tv-bordeaux mb-4 lg:mt-3">I progetti</h3>
        )}
        {/* progetti (colorati) e club (bianchi) insieme, schede della stessa misura */}
        {main.length + clubs.length > 0 && (
          <div className="grid sm:grid-cols-2 gap-4" data-testid={`ambito-${ambito.slug}-schede`}>
            {main.map((p) => <ProjectCard key={p.id} p={p} events={events} />)}
            {clubs.map((cl) => <ClubCard key={cl.key} club={cl} events={events} />)}
          </div>
        )}
        {also.length > 0 && (
          <div className="mt-5">
            <div className="text-xs font-bold text-tv-green-deep/70 mb-2">Ne parliamo anche in</div>
            <div className="flex flex-wrap gap-2">
              {also.map((p) => {
                const PIcon = iconOf(p.icon);
                return (
                  <Link key={p.id} to={projectHref(p)} className={pillLight}>
                    <PIcon size={15} aria-hidden="true" /> {p.title} <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};

export const ProgettiPage = () => {
  const [projects, setProjects] = useState(null);
  const [ambiti, setAmbiti] = useState(null);
  const [error, setError] = useState(false);
  const [events, setEvents] = useState(null); // null = ancora in arrivo: le date non si mostrano

  useEffect(() => {
    // con un'ancora (/progetti#cultura) si arriva all'ambito, quando la pagina è pronta
    if (!window.location.hash) window.scrollTo(0, 0);
    axios.get(`${API}/projects`).then((r) => setProjects(r.data)).catch(() => setError(true));
    axios.get(`${API}/ambiti`).then((r) => setAmbiti(r.data)).catch(() => setAmbiti([]));
    fetchEvents().then((d) => setEvents(Array.isArray(d) ? d : [])).catch(() => setEvents([]));
  }, []);

  const ready = projects !== null && ambiti !== null;
  useEffect(() => {
    if (!ready || !window.location.hash) return;
    const el = document.getElementById(decodeURIComponent(window.location.hash.slice(1)));
    if (el) el.scrollIntoView();
  }, [ready]);

  const known = new Set((ambiti || []).map((a) => a.slug));
  const primaryOf = (p) => (p.ambiti || []).find((a) => known.has(a));
  const orphans = (projects || []).filter((p) => !primaryOf(p));

  return (
    <Shell>
      <div className="grid md:grid-cols-12 gap-x-10 gap-y-6 items-end mb-10">
        <div className="md:col-span-7">
          <div className="text-xs font-bold uppercase tracking-[0.3em] text-tv-bordeaux mb-4">Cosa facciamo</div>
          <h1 className="font-display font-black text-4xl md:text-5xl lg:text-6xl leading-[0.95] text-tv-green-deep">
            Ambiti e progetti
          </h1>
        </div>
        <p className="md:col-span-5 text-tv-green-deep/80 text-base md:text-lg leading-relaxed">
          Ci muoviamo in {ambiti && ambiti.length > 0 ? `${ambiti.length} ambiti` : "diversi ambiti"}. Per ognuno raccontiamo
          cosa ci sta a cuore e cosa facciamo in concreto: i progetti che realizziamo o promuoviamo e i club in cui i soci si ritrovano.
        </p>
      </div>

      {error ? (
        <p className="text-tv-green-deep/75">Non siamo riusciti a caricare i progetti. Riprova tra poco.</p>
      ) : !ready ? (
        // Blocchi vuoti della stessa forma: quando arrivano i dati la pagina non salta
        <div className="space-y-6" data-testid="progetti-loading">
          <span className="sr-only" role="status">Caricamento dei progetti…</span>
          {[0, 1].map((i) => (
            <div key={i} aria-hidden="true" className="grid lg:grid-cols-12 gap-6 animate-pulse">
              <div className="lg:col-span-5 rounded-[2.5rem] bg-tv-green-deep/[0.06] min-h-[300px]" />
              <div className="lg:col-span-7 rounded-[2rem] bg-tv-green-deep/[0.06] min-h-[200px] lg:mt-10" />
            </div>
          ))}
        </div>
      ) : (
        <>
          {/* Indice degli ambiti */}
          {ambiti.length > 0 && (
            <nav aria-label="Ambiti" className="mb-12 md:mb-16 flex flex-wrap gap-2" data-testid="ambiti-indice">
              {ambiti.map((a) => {
                const AIcon = iconOf(a.icon);
                const c = colorOf(a.color);
                return (
                  <a key={a.slug} href={`#${a.slug}`} className={`${c.bg} ${c.text} inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-sm font-bold transition-transform hover:-translate-y-0.5`}>
                    <AIcon size={15} aria-hidden="true" /> {a.name}
                  </a>
                );
              })}
            </nav>
          )}

          <div className="space-y-16 md:space-y-24" data-testid="progetti-griglia">
            {ambiti.map((a) => (
              <AmbitoSection
                key={a.slug}
                ambito={a}
                main={projects.filter((p) => primaryOf(p) === a.slug)}
                also={projects.filter((p) => primaryOf(p) !== a.slug && (p.ambiti || []).includes(a.slug))}
                clubs={CLUBS_CONFIG.filter((c) => (c.ambiti || []).includes(a.slug))}
                events={events}
              />
            ))}

            {/* Progetti non ancora collegati a un ambito: non spariscono */}
            {orphans.length > 0 && (
              <section aria-labelledby="altri-progetti-titolo">
                <h2 id="altri-progetti-titolo" className="font-display font-black text-2xl md:text-3xl text-tv-green-deep mb-6">
                  {ambiti.length > 0 ? "Altri progetti" : "I nostri progetti"}
                </h2>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  {orphans.map((p) => <ProjectCard key={p.id} p={p} events={events} />)}
                </div>
              </section>
            )}

            {projects.length === 0 && ambiti.length === 0 && (
              <p className="text-tv-green-deep/75">I progetti arrivano presto.</p>
            )}
          </div>
        </>
      )}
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

// Porta al modulo dei messaggi con il messaggio già avviato
const ProponiIdea = ({ project }) => (
  <Link
    to="/#contatti"
    state={{ messaggio: `Ciao! Ho un'idea per «${project.title}»: ` }}
    data-testid="progetto-proponi"
    className={pillDark}
  >
    <Lightbulb size={15} aria-hidden="true" /> Proponi la tua idea
  </Link>
);

const Appointments = ({ project, upcoming, last, title, secondary }) => (secondary && upcoming.length === 0 ? (
  // eventi in secondo piano e nessuna data: resta solo l'invito a proporre
  <section className="mt-16 md:mt-24 flex flex-wrap gap-3"><ProponiIdea project={project} /></section>
) : (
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
          <Link to="/iscrizione" className={pillLight}>
            Diventa socio <ArrowRight size={14} aria-hidden="true" />
          </Link>
          <ProponiIdea project={project} />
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
          <ProponiIdea project={project} />
          <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" className={pillLight}>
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
  const [ambiti, setAmbiti] = useState([]);
  const [events, setEvents] = useState(null); // null = ancora in arrivo

  useEffect(() => {
    window.scrollTo(0, 0);
    let alive = true;
    setProject(undefined);
    axios.get(`${API}/projects/${encodeURIComponent(slug)}`)
      .then((r) => { if (alive) setProject(r.data); })
      .catch(() => { if (alive) setProject(null); });
    axios.get(`${API}/projects`).then((r) => { if (alive) setOthers(r.data.filter((p) => p.slug !== slug)); }).catch(() => {});
    axios.get(`${API}/ambiti`).then((r) => { if (alive) setAmbiti(r.data); }).catch(() => {});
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

  if (projectHref(project) !== `/progetti/${project.slug}`) return <Navigate to={projectHref(project)} replace />;

  const Icon = iconOf(project.icon);
  const c = colorOf(project.color);
  const myAmbiti = (project.ambiti || []).map((sl) => ambiti.find((a) => a.slug === sl)).filter(Boolean);
  const topics = (project.topics || []).filter((t) => t.title || t.text || t.image_url);
  const { upcoming, past } = projectEvents(project, events || []);
  const cover = project.cover_url ? { src: cdnThumb(project.cover_url, 1400) } : null;
  // Eventi in secondo piano (es. la Bottega): prima gli argomenti, eventi e foto in fondo, nessun «Prossimo» in copertina
  const secondary = !!project.events_secondary;
  // Con date in programma la sezione sale subito dopo l'introduzione; senza, resta in fondo
  const appointments = events && (
    <Appointments project={project} upcoming={upcoming} last={past[0]} title={project.events_title} secondary={secondary} />
  );
  const eventsFirst = upcoming.length > 0 && !secondary;

  return (
    <Shell>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 mb-8">
        <Link
          to="/progetti"
          data-testid="progetto-back-link"
          className="inline-flex items-center gap-2 text-sm font-bold text-tv-green-deep/75 hover:text-tv-green-deep"
        >
          <ArrowLeft size={16} aria-hidden="true" /> Tutti i progetti
        </Link>
        {myAmbiti.length > 0 && (
          <div className="flex flex-wrap items-center gap-2" data-testid="progetto-ambiti">
            <span className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/70">{myAmbiti.length > 1 ? "Ambiti" : "Ambito"}</span>
            {myAmbiti.map((a) => {
              const AIcon = iconOf(a.icon);
              const ac = colorOf(a.color);
              return (
                <Link key={a.slug} to={`/progetti#${a.slug}`} className={`${ac.bg} ${ac.text} inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold hover:opacity-90`}>
                  <AIcon size={13} aria-hidden="true" /> {a.name}
                </Link>
              );
            })}
          </div>
        )}
      </div>

      {/* Copertina */}
      <section className={`${c.bg} ${c.text} rounded-[2.5rem] overflow-hidden grid ${cover ? "md:grid-cols-2" : ""}`}>
        <div className="p-8 md:p-12 flex flex-col justify-center">
          {project.tag && <span className="text-xs font-bold uppercase tracking-wider">{project.tag}</span>}
          <div className={`${project.tag ? "mt-4" : ""} flex items-center gap-4`}>
            <span className={`w-12 h-12 md:w-14 md:h-14 shrink-0 rounded-2xl ${c.chip} flex items-center justify-center`}>
              <Icon size={28} strokeWidth={2.2} aria-hidden="true" />
            </span>
            <h1 className="font-display font-black text-4xl md:text-5xl lg:text-6xl leading-[0.95]">{project.title}</h1>
          </div>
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
                  to={projectHref(p)}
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
