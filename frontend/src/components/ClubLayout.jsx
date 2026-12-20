import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CalendarDays, Clock, MapPin, MessageCircle, Users, Instagram } from "lucide-react";
import { EventCard, PastEventCard } from "./Eventi";
import { eventImgStyle, eventImgFit } from "../lib/eventImage";
import PlaceLink from "./PlaceLink";

// Lo schema comune delle pagine dei club (Cineforum, La Trama è Tratta, TRAMonti), dall'alto in basso:
// 1. apertura · 2. prossimo appuntamento · 3. in arrivo · 4. il blocco proprio del club ·
// 5. dal catalogo (Cineteca, Ludoteca, Sentieri) · 6. già fatto.
// Ogni pagina usa questi pezzi nello stesso ordine e cambia solo i contenuti.
const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
export const INSTAGRAM_URL = "https://www.instagram.com/tramavivaaps/";

export const byDateAsc = (a, b) => new Date(a.date) - new Date(b.date) || String(a.time || "").localeCompare(String(b.time || ""));
export const longDate = (iso) => new Date(iso).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" });

export const clubPill = "inline-flex items-center gap-2 px-5 py-2.5 rounded-full font-bold text-sm transition-colors shrink-0";

// Contenitore: stessa larghezza e stessi margini per tutte le sezioni
export const ClubBody = ({ children }) => (
  <div className="pt-32 pb-20 md:pt-40">
    <div className="mx-auto max-w-6xl px-6 md:px-10">{children}</div>
  </div>
);

// 1. Apertura: nome, titolo, racconto, cosa facciamo, gruppo e catalogo
export const ClubHero = ({ Icon, name, tint, titleStart, titleEnd, titleEndClass = "text-tv-bordeaux", intro, kinds = [], group, catalog }) => (
  <section>
    <div className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full ${tint} text-tv-green-deep text-xs font-bold uppercase tracking-wider mb-7`}>
      <Icon size={13} aria-hidden="true" /> {name} · Trama Viva APS
    </div>
    <h1 className="font-display font-black text-5xl md:text-6xl lg:text-7xl leading-[0.93] tracking-tight text-tv-green-deep">
      {titleStart} <span className={`italic font-light ${titleEndClass}`}>{titleEnd}</span>.
    </h1>
    {intro && <p className="mt-6 max-w-2xl text-lg text-tv-green-deep/75">{intro}</p>}
    {kinds.length > 0 && (
      <ul className="mt-6 flex flex-wrap gap-2" aria-label="Cosa facciamo">
        {kinds.map((k) => (
          <li key={k} className="px-3.5 py-1.5 rounded-full bg-white border border-tv-green-deep/10 text-sm font-semibold text-tv-green-deep">{k}</li>
        ))}
      </ul>
    )}
    <div className="mt-7 flex flex-wrap gap-3">
      {group && (
        <a href={group.href} target="_blank" rel="noopener noreferrer"
          className={`${clubPill} bg-tv-green-deep text-tv-cream hover:bg-tv-green-deep/85`}>
          {group.whatsapp ? <MessageCircle size={16} aria-hidden="true" /> : <Instagram size={16} aria-hidden="true" />} {group.label}
          <span className="sr-only">(si apre in una nuova scheda)</span>
        </a>
      )}
      {catalog && (
        <Link to={catalog.to} className={`${clubPill} bg-white border border-tv-green-deep/15 text-tv-green-deep hover:bg-tv-mint/30`}>
          <catalog.Icon size={16} aria-hidden="true" /> {catalog.label}
        </Link>
      )}
    </div>
  </section>
);

// Titolo di una sezione, con un link facoltativo a destra
export const ClubSection = ({ id, label, title, text, dot = "bg-tv-green", action, children, className = "" }) => (
  <section className={`mt-16 md:mt-20 ${className}`} aria-labelledby={id}>
    <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
      <div>
        {label && (
          <div className="flex items-center gap-2 mb-2">
            <span className={`w-2.5 h-2.5 rounded-full ${dot}`} aria-hidden="true" />
            <span className="text-xs font-black uppercase tracking-widest text-tv-green-deep/75">{label}</span>
          </div>
        )}
        <h2 id={id} className="font-display font-black text-3xl md:text-4xl text-tv-green-deep leading-tight">{title}</h2>
        {text && <p className="mt-1 text-tv-green-deep/75">{text}</p>}
      </div>
      {action && (
        <Link to={action.to} className="inline-flex items-center gap-1.5 text-sm font-bold text-tv-green-deep underline underline-offset-4 hover:text-tv-bordeaux">
          {action.label} <ArrowRight size={14} aria-hidden="true" />
        </Link>
      )}
    </div>
    {children}
  </section>
);

// 2. Il prossimo appuntamento, grande. «aside» è quello che si fa quel giorno (il film, il sentiero…)
export const ClubNext = ({ ev, label, tint, aside }) => {
  const img = ev.image_url || (ev.has_image ? `${API}/events/${ev.id}/image` : null);
  return (
    <article className={`rounded-[2.5rem] ${tint} text-tv-green-deep overflow-hidden grid md:grid-cols-5`}>
      <div className="p-7 md:p-10 md:col-span-3 flex flex-col">
        <div className="text-xs font-black uppercase tracking-widest">{label}</div>
        <h3 className="mt-3 font-display font-black text-3xl md:text-4xl leading-tight">{ev.title.trim()}</h3>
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
          <Link to={`/eventi/${ev.slug || ev.id}`}
            className={`${clubPill} px-6 py-3 bg-tv-green-deep text-tv-cream hover:bg-tv-green-deep/85`}>
            {ev.spots <= 0 ? "Vedi dettagli e lista d'attesa" : "Vedi dettagli e partecipa"} <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </div>
      {aside ? (
        <div className="md:col-span-2 p-5 md:p-6 md:pl-0 flex">{aside}</div>
      ) : img ? (
        <div className="md:col-span-2 bg-tv-green-deep/10 min-h-[220px]">
          <img src={img} alt="" loading="lazy" style={eventImgStyle(ev)} className={`w-full h-full max-h-[420px] ${eventImgFit(ev)}`} />
        </div>
      ) : null}
    </article>
  );
};

// Quando non c'è ancora una data
export const ClubNone = ({ Icon, title, text, link }) => (
  <div className="rounded-[2.5rem] bg-white border border-tv-green-deep/10 p-7 md:p-10 flex flex-col md:flex-row md:items-center gap-6">
    <span className="w-14 h-14 rounded-2xl bg-tv-green-deep/[0.06] flex items-center justify-center shrink-0" aria-hidden="true">
      <Icon size={26} className="text-tv-green-deep" />
    </span>
    <div className="flex-1">
      <div className="font-display font-black text-2xl text-tv-green-deep">{title}</div>
      <p className="mt-1 text-tv-green-deep/75">{text}</p>
    </div>
    {link && (
      <a href={link.href} target="_blank" rel="noopener noreferrer" className={`${clubPill} bg-tv-green-deep text-tv-cream hover:bg-tv-green-deep/85`}>
        {link.whatsapp ? <MessageCircle size={15} aria-hidden="true" /> : <Instagram size={15} aria-hidden="true" />} {link.label}
        <span className="sr-only">(si apre in una nuova scheda)</span>
      </a>
    )}
  </div>
);

export const ClubNextSkeleton = ({ tint }) => (
  <div className={`rounded-[2.5rem] ${tint} opacity-30 min-h-[260px] animate-pulse`} aria-hidden="true" />
);

// 3. In arrivo
export const ClubLater = ({ events, title, children }) => (events.length > 0 || children) ? (
  <ClubSection id="club-arrivo" label="In calendario" title={title}>
    {events.length > 0 && (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {events.slice(0, 6).map((ev) => <EventCard key={ev.id} ev={ev} />)}
      </div>
    )}
    {children}
  </ClubSection>
) : null;

// 4. Il blocco proprio del club, in un riquadro con un invito
export const ClubInvite = ({ Icon, title, text, to, state, label, tint = "bg-tv-green" }) => (
  <section className="mt-16 md:mt-20">
    <div className="rounded-[2.5rem] bg-white border border-tv-green-deep/10 p-7 md:p-10 flex flex-col md:flex-row md:items-center gap-6">
      <span className={`w-14 h-14 rounded-2xl ${tint} flex items-center justify-center shrink-0`} aria-hidden="true">
        <Icon size={26} className="text-tv-green-deep" />
      </span>
      <div className="flex-1">
        <h2 className="font-display font-black text-2xl md:text-3xl text-tv-green-deep">{title}</h2>
        <p className="mt-1 text-tv-green-deep/75">{text}</p>
      </div>
      <Link to={to} state={state} className={`${clubPill} bg-tv-green-deep text-tv-cream hover:bg-tv-green-deep/85`}>
        {label} <ArrowRight size={15} aria-hidden="true" />
      </Link>
    </div>
  </section>
);

// 6. Già fatto
export const ClubPast = ({ events, title }) => events.length > 0 ? (
  <ClubSection id="club-archivio" label="Archivio" title={title} dot="bg-tv-bordeaux">
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      {events.map((ev) => <PastEventCard key={ev.id} ev={ev} />)}
    </div>
  </ClubSection>
) : null;
