import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CalendarDays, Clock, MapPin, Mountain, Users, Instagram, MessageCircle, Volleyball } from "lucide-react";
import Navbar from "./Navbar";
import Footer from "./Footer";
import { EventCard, PastEventCard, isPast, sortPastDesc } from "./Eventi";
import { fetchEvents } from "../lib/eventsApi";
import { eventImgStyle, eventImgFit } from "../lib/eventImage";
import PlaceLink from "./PlaceLink";

// Pagina di un club «semplice»: presentazione, prossimo appuntamento, date successive e archivio.
// Gli appuntamenti sono gli eventi della categoria del club. Usata da TRAMonti e Bar dello Sport.
const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const INSTAGRAM_URL = "https://www.instagram.com/tramavivaaps/";

const CLUB_PAGES = {
  tramonti: {
    name: "TRAMonti",
    category: "TRAMonti",
    Icon: Mountain,
    tint: "bg-tv-green",
    titleStart: "Si parla meglio",
    titleEnd: "quando si cammina",
    intro: "TRAMonti è il club di chi ama stare all'aria aperta: passeggiate, trekking, sentieri del Vesuvio, tramonti al mare e picnic. Si va con un ritmo tranquillo, per godersi il percorso e la compagnia.",
    kinds: ["Passeggiate", "Trekking", "Escursioni sul Vesuvio", "Tramonti al mare", "Picnic", "…e tutto ciò che si fa all'aria aperta"],
    nextLabel: "Prossima uscita",
    noneTitle: "Nuove uscite in arrivo",
    laterTitle: "Le uscite successive",
    pastTitle: "Dove siamo già stati",
  },
  "bar-dello-sport": {
    name: "Bar dello Sport",
    category: "Bar dello Sport",
    Icon: Volleyball,
    tint: "bg-tv-sky",
    titleStart: "Manca uno per la partita?",
    titleEnd: "Ci siamo noi",
    intro: "Il Bar dello Sport è il gruppo WhatsApp in cui proviamo a organizzare insieme le partite: si propone un giorno, si contano i giocatori e si scende in campo. Non serve essere campioni, basta la voglia di muoversi in compagnia.",
    kinds: ["Calcetto", "Tennis", "Pallavolo", "Beach volley", "Padel", "…e tutto ciò che si gioca in squadra"],
    nextLabel: "Prossima partita",
    noneTitle: "Le partite si organizzano nel gruppo",
    noneText: "Per entrare nel gruppo WhatsApp del Bar dello Sport scrivici: ti aggiungiamo noi.",
    noneLink: { to: "/#contatti", label: "Scrivici", Icon: MessageCircle },
    laterTitle: "Le partite successive",
    pastTitle: "Le partite che abbiamo giocato",
  },
};

const byDateAsc = (a, b) => new Date(a.date) - new Date(b.date) || String(a.time || "").localeCompare(String(b.time || ""));
const longDate = (iso) => new Date(iso).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" });

const SectionHeading = ({ label, title, dot = "bg-tv-green" }) => (
  <div className="mb-6">
    <div className="flex items-center gap-2 mb-2">
      <span className={`w-2.5 h-2.5 rounded-full ${dot}`} aria-hidden="true" />
      <span className="text-xs font-black uppercase tracking-widest text-tv-green-deep/75">{label}</span>
    </div>
    <h2 className="font-display font-black text-3xl md:text-4xl text-tv-green-deep leading-tight">{title}</h2>
  </div>
);

const NextUp = ({ ev, label, tint }) => {
  const img = ev.image_url || (ev.has_image ? `${API}/events/${ev.id}/image` : null);
  return (
    <article className={`rounded-[2.5rem] ${tint} text-tv-green-deep overflow-hidden grid md:grid-cols-5`}>
      <div className="p-7 md:p-10 md:col-span-3 flex flex-col">
        <div className="text-xs font-black uppercase tracking-widest">{label}</div>
        <h3 className="mt-3 font-display font-black text-3xl md:text-4xl leading-tight">{ev.title}</h3>
        <div className="mt-5 space-y-1.5 text-sm md:text-base font-semibold">
          <div className="flex items-center gap-2">
            <CalendarDays size={16} aria-hidden="true" /> <span className="first-letter:uppercase">{longDate(ev.date)}</span>
          </div>
          {ev.time && <div className="flex items-center gap-2"><Clock size={16} aria-hidden="true" /> {ev.time}</div>}
          {(ev.location || ev.maps_url) && (
            <div className="flex items-center gap-2"><MapPin size={16} aria-hidden="true" /> <PlaceLink place={ev.location} url={ev.maps_url} /></div>
          )}
          {ev.spots > 0 && ev.spots <= 5 && (
            <div className="flex items-center gap-2"><Users size={16} aria-hidden="true" /> {ev.spots === 1 ? "Ultimo posto!" : `Ultimi ${ev.spots} posti!`}</div>
          )}
        </div>
        <div className="mt-auto pt-7">
          <Link
            to={`/eventi/${ev.slug || ev.id}`}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-full font-bold text-sm bg-tv-green-deep text-tv-cream hover:bg-tv-green-deep/85 transition-colors"
          >
            {ev.spots <= 0 ? "Vedi dettagli e lista d'attesa" : "Vedi dettagli e partecipa"} <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </div>
      {img && (
        <div className="md:col-span-2 bg-tv-green-deep/10 min-h-[220px]">
          <img src={img} alt="" loading="lazy" style={eventImgStyle(ev)} className={`w-full h-full max-h-[420px] ${eventImgFit(ev)}`} />
        </div>
      )}
    </article>
  );
};

export const ClubSemplice = ({ clubKey }) => {
  const c = CLUB_PAGES[clubKey];
  const [events, setEvents] = useState(null);

  useEffect(() => {
    window.scrollTo(0, 0);
    fetchEvents().then((d) => setEvents(Array.isArray(d) ? d : [])).catch(() => setEvents([]));
  }, [clubKey]);

  const mine = (events || []).filter((e) => e.category === c.category);
  const upcoming = mine.filter((e) => !isPast(e.date)).sort(byDateAsc);
  const past = sortPastDesc(mine).slice(0, 8);
  const [next, ...later] = upcoming;
  const { Icon } = c;
  const noneLink = c.noneLink || { href: INSTAGRAM_URL, label: "Seguici su Instagram", Icon: Instagram };
  const pill = "inline-flex items-center gap-2 px-5 py-2.5 rounded-full font-bold text-sm bg-tv-green-deep text-tv-cream hover:bg-tv-green-deep/85 transition-colors shrink-0";

  return (
    <div className="App bg-tv-cream min-h-screen">
      <Navbar />
      <main id="main" className="pt-32 pb-20 md:pt-40">
        <div className="mx-auto max-w-6xl px-6 md:px-10">
          <section>
            <div className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full ${c.tint} text-tv-green-deep text-xs font-bold uppercase tracking-wider mb-7`}>
              <Icon size={13} aria-hidden="true" /> {c.name} · Trama Viva APS
            </div>
            <h1 className="font-display font-black text-5xl md:text-6xl lg:text-7xl leading-[0.93] tracking-tight text-tv-green-deep">
              {c.titleStart} <span className="italic font-light text-tv-bordeaux">{c.titleEnd}</span>.
            </h1>
            <p className="mt-6 max-w-2xl text-lg text-tv-green-deep/75">{c.intro}</p>
            <ul className="mt-6 flex flex-wrap gap-2" aria-label="Cosa facciamo">
              {c.kinds.map((k) => (
                <li key={k} className="px-3.5 py-1.5 rounded-full bg-white border border-tv-green-deep/10 text-sm font-semibold text-tv-green-deep">{k}</li>
              ))}
            </ul>
          </section>

          <section className="mt-16 md:mt-20" aria-labelledby="club-prossimo">
            <h2 id="club-prossimo" className="sr-only">{c.nextLabel}</h2>
            {events === null ? (
              <div className={`rounded-[2.5rem] ${c.tint} opacity-30 min-h-[260px] animate-pulse`} aria-hidden="true" />
            ) : next ? (
              <NextUp ev={next} label={c.nextLabel} tint={c.tint} />
            ) : (
              <div className="rounded-[2.5rem] bg-white border border-tv-green-deep/10 p-7 md:p-10 flex flex-col md:flex-row md:items-center gap-6">
                <span className="w-14 h-14 rounded-2xl bg-tv-green-deep/[0.06] flex items-center justify-center shrink-0" aria-hidden="true">
                  <Icon size={26} className="text-tv-green-deep" />
                </span>
                <div className="flex-1">
                  <div className="font-display font-black text-2xl text-tv-green-deep">{c.noneTitle}</div>
                  <p className="mt-1 text-tv-green-deep/75">{c.noneText || "Le prossime date le annunciamo prima su Instagram."}</p>
                </div>
                {noneLink.to ? (
                  <Link to={noneLink.to} className={pill}><noneLink.Icon size={15} aria-hidden="true" /> {noneLink.label}</Link>
                ) : (
                  <a href={noneLink.href} target="_blank" rel="noopener noreferrer" className={pill}>
                    <noneLink.Icon size={15} aria-hidden="true" /> {noneLink.label}
                    <span className="sr-only">(si apre in una nuova scheda)</span>
                  </a>
                )}
              </div>
            )}
          </section>

          {later.length > 0 && (
            <section className="mt-16 md:mt-20">
              <SectionHeading label="In calendario" title={c.laterTitle} />
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {later.slice(0, 6).map((ev) => <EventCard key={ev.id} ev={ev} />)}
              </div>
            </section>
          )}

          {past.length > 0 && (
            <section className="mt-16 md:mt-20">
              <SectionHeading label="Archivio" title={c.pastTitle} dot="bg-tv-bordeaux" />
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {past.map((ev) => <PastEventCard key={ev.id} ev={ev} />)}
              </div>
            </section>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
};

export const Tramonti = () => <ClubSemplice clubKey="tramonti" />;
export const BarDelloSport = () => <ClubSemplice clubKey="bar-dello-sport" />;

export default ClubSemplice;
