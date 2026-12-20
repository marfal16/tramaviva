import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CalendarDays, Clock, Dices, MapPin, MessageCircle, Users } from "lucide-react";
import Navbar from "./Navbar";
import Footer from "./Footer";
import { EventCard, PastEventCard, isPast, sortPastDesc } from "./Eventi";
import { GamePledges } from "./GamePledges";
import { fetchEvents } from "../lib/eventsApi";
import { eventImgStyle, eventImgFit } from "../lib/eventImage";
import PlaceLink from "./PlaceLink";
import { GAMES_CATEGORY } from "../lib/eventCategories";

export { GAMES_CATEGORY }; // categoria degli eventi = nome del club
export const WHATSAPP_TRAMA_TRATTA = "https://chat.whatsapp.com/Jcu4uGXykD4Gez3byMdTZP";
const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

const KINDS = ["Giochi da tavolo", "Party game", "Giochi di carte", "Bowling", "Laser tag", "…e tutto ciò che si gioca insieme"];

const byDateAsc = (a, b) => new Date(a.date) - new Date(b.date) || String(a.time || "").localeCompare(String(b.time || ""));
const longDate = (iso) => new Date(iso).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" });

const WhatsAppLink = ({ className = "inline-flex" }) => (
  <a
    href={WHATSAPP_TRAMA_TRATTA}
    target="_blank"
    rel="noopener noreferrer"
    className={`${className} items-center gap-3 px-5 py-3 rounded-2xl bg-[#25D366]/10 border border-[#25D366]/25 hover:bg-[#25D366]/15 transition-colors group`}
  >
    <MessageCircle size={18} className="text-[#25D366] shrink-0" aria-hidden="true" />
    <span className="min-w-0">
      <span className="block text-[10px] font-black uppercase tracking-widest text-tv-green-deep/75 mb-0.5">Community WhatsApp</span>
      <span className="block text-sm font-bold text-tv-green-deep leading-tight">Entra nel gruppo de La Trama è Tratta</span>
    </span>
    <ArrowRight size={14} aria-hidden="true" className="text-tv-green-deep/75 group-hover:translate-x-0.5 transition-transform shrink-0 ml-auto" />
    <span className="sr-only">(si apre in una nuova scheda)</span>
  </a>
);

const SectionHeading = ({ label, title, dot = "bg-tv-orange" }) => (
  <div className="mb-6">
    <div className="flex items-center gap-2 mb-2">
      <span className={`w-2.5 h-2.5 rounded-full ${dot}`} aria-hidden="true" />
      <span className="text-xs font-black uppercase tracking-widest text-tv-green-deep/75">{label}</span>
    </div>
    <h2 className="font-display font-black text-3xl md:text-4xl text-tv-green-deep leading-tight">{title}</h2>
  </div>
);

// La prossima serata, grande: dettagli a sinistra, "Porto io" sotto
const NextEvening = ({ ev }) => {
  const img = ev.image_url || (ev.has_image ? `${API}/events/${ev.id}/image` : null);
  return (
    <article className="rounded-[2.5rem] bg-tv-orange text-tv-green-deep overflow-hidden grid md:grid-cols-5">
      <div className="p-7 md:p-10 md:col-span-3 flex flex-col">
        <div className="text-xs font-black uppercase tracking-widest">Prossima serata</div>
        <h3 className="mt-3 font-display font-black text-3xl md:text-4xl leading-tight">{ev.title}</h3>
        <div className="mt-5 space-y-1.5 text-sm md:text-base font-semibold">
          <div className="flex items-center gap-2 first-letter:uppercase">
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

export const LaTramaETratta = () => {
  const [events, setEvents] = useState(null);

  useEffect(() => {
    window.scrollTo(0, 0);
    fetchEvents().then((d) => setEvents(Array.isArray(d) ? d : [])).catch(() => setEvents([]));
  }, []);

  const mine = (events || []).filter((e) => e.category === GAMES_CATEGORY);
  const upcoming = mine.filter((e) => !isPast(e.date)).sort(byDateAsc);
  const past = sortPastDesc(mine).slice(0, 8);
  const [next, ...later] = upcoming;

  return (
    <div className="App bg-tv-cream min-h-screen">
      <Navbar />
      <main id="main" className="pt-32 pb-20 md:pt-40">
        <div className="mx-auto max-w-6xl px-6 md:px-10">
          {/* Apertura */}
          <section>
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-tv-orange text-tv-green-deep text-xs font-bold uppercase tracking-wider mb-7">
              <Dices size={13} aria-hidden="true" /> La Trama è Tratta · Trama Viva APS
            </div>
            <h1 className="font-display font-black text-5xl md:text-6xl lg:text-7xl leading-[0.93] tracking-tight text-tv-green-deep">
              Il dado è tratto, <span className="italic font-light text-tv-orange">la serata pure</span>.
            </h1>
            <p className="mt-6 max-w-2xl text-lg text-tv-green-deep/75">
              Serate a tema gioco: si apre una scatola, si spiegano le regole e in dieci minuti al tavolo non ci sono più
              sconosciuti. Non servono esperienza né giochi tuoi: basta la voglia di giocare.
            </p>
            <ul className="mt-6 flex flex-wrap gap-2" aria-label="Cosa facciamo">
              {KINDS.map((k) => (
                <li key={k} className="px-3.5 py-1.5 rounded-full bg-white border border-tv-green-deep/10 text-sm font-semibold text-tv-green-deep">{k}</li>
              ))}
            </ul>
            <div className="mt-7 max-w-md">
              <WhatsAppLink className="flex w-full" />
            </div>
          </section>

          {/* Prossima serata + Porto io */}
          <section className="mt-16 md:mt-20" aria-labelledby="ltt-prossima">
            <h2 id="ltt-prossima" className="sr-only">Prossima serata</h2>
            {events === null ? (
              <div className="rounded-[2.5rem] bg-tv-orange/30 min-h-[260px] animate-pulse" aria-hidden="true" />
            ) : next ? (
              <>
                <NextEvening ev={next} />
                <GamePledges eventId={next.id} title="Porto io: i giochi della serata" className="mt-5" bookingHref={`/eventi/${next.slug || next.id}#prenota`} />
              </>
            ) : (
              <div className="rounded-[2.5rem] bg-white border border-tv-green-deep/10 p-7 md:p-10 flex flex-col md:flex-row md:items-center gap-6">
                <span className="w-14 h-14 rounded-2xl bg-tv-orange/25 flex items-center justify-center shrink-0" aria-hidden="true">
                  <Dices size={26} className="text-tv-green-deep" />
                </span>
                <div className="flex-1">
                  <div className="font-display font-black text-2xl text-tv-green-deep">Nuove serate in arrivo</div>
                  <p className="mt-1 text-tv-green-deep/75">Le date le annunciamo prima nel gruppo WhatsApp: entra e sarai tra i primi a saperlo.</p>
                </div>
              </div>
            )}
          </section>

          {/* Come funziona Porto io */}
          <section className="mt-16 md:mt-20 grid md:grid-cols-3 gap-4" aria-label="Come funziona">
            {[
              ["Scegli una serata", "Ti prenoti dalla pagina dell'evento, come per tutte le attività di Trama Viva."],
              ["Porta, chiedi, vota", "Da prenotato dici che gioco porti, chiedi quello che vorresti provare e metti mi piace ai giochi degli altri."],
              ["Si gioca", "Arrivi e trovi i tavoli pronti. Le regole le spiega chi conosce il gioco: nessuno resta a guardare."],
            ].map(([t, d], i) => (
              <div key={t} className="rounded-[2rem] bg-white border border-tv-green-deep/10 p-6">
                <div className="w-9 h-9 rounded-full bg-tv-orange text-tv-green-deep font-display font-black flex items-center justify-center" aria-hidden="true">{i + 1}</div>
                <h3 className="mt-4 font-display font-black text-xl text-tv-green-deep">{t}</h3>
                <p className="mt-1.5 text-sm text-tv-green-deep/75 leading-relaxed">{d}</p>
              </div>
            ))}
          </section>

          {/* Ludoteca */}
          <section className="mt-16 md:mt-20">
            <Link
              to="/la-trama-e-tratta/ludoteca"
              className="group flex flex-col md:flex-row md:items-center gap-5 rounded-[2.5rem] bg-tv-green-deep text-tv-cream p-7 md:p-10 hover:bg-tv-green-deep/95 transition-colors"
            >
              <span className="w-14 h-14 rounded-2xl bg-tv-orange flex items-center justify-center shrink-0" aria-hidden="true">
                <Dices size={26} className="text-tv-green-deep" />
              </span>
              <span className="flex-1">
                <span className="block font-display font-black text-2xl md:text-3xl">La ludoteca</span>
                <span className="block mt-1 text-tv-cream/80">
                  Centinaia di giochi divisi per categoria: cooperativi, party game, gestionali, per due… Leggi le recensioni di chi li ha provati e scrivi la tua.
                </span>
              </span>
              <span className="inline-flex items-center gap-2 font-bold text-tv-orange">
                Sfoglia i giochi <ArrowRight size={16} aria-hidden="true" className="group-hover:translate-x-1 transition-transform" />
              </span>
            </Link>
          </section>

          {/* Altre date */}
          {later.length > 0 && (
            <section className="mt-16 md:mt-20">
              <SectionHeading label="In calendario" title="Le serate successive" />
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {later.slice(0, 6).map((ev) => <EventCard key={ev.id} ev={ev} />)}
              </div>
            </section>
          )}

          {/* Serate passate */}
          {past.length > 0 && (
            <section className="mt-16 md:mt-20">
              <SectionHeading label="Archivio" title="Le serate che abbiamo giocato" dot="bg-tv-bordeaux" />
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

// Card per la sezione "I nostri club" della pagina Progetti
export const LaTramaETrattaTeaser = () => {
  const [next, setNext] = useState(undefined);

  useEffect(() => {
    fetchEvents()
      .then((d) => setNext((Array.isArray(d) ? d : []).filter((e) => e.category === GAMES_CATEGORY && !isPast(e.date)).sort(byDateAsc)[0] || null))
      .catch(() => setNext(null));
  }, []);

  return (
    <Link
      to="/la-trama-e-tratta"
      className="group flex flex-col rounded-[2rem] bg-white border border-tv-green-deep/10 overflow-hidden hover:shadow-[0_8px_30px_-10px_rgba(5,47,23,0.12)] hover:border-tv-green-deep/20 transition-all"
    >
      <div className="h-1.5 bg-gradient-to-r from-tv-orange to-tv-orange/60" />
      <div className="p-6 flex-1 flex flex-col gap-5">
        <div>
          <div className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-tv-green-deep/75 mb-2">
            <Dices size={11} aria-hidden="true" /> La Trama è Tratta
          </div>
          <p className="text-sm text-tv-green-deep/75 leading-relaxed">
            Serate a tema gioco: giochi da tavolo e party game, ma anche bowling e laser tag. Il dado è tratto.
          </p>
        </div>
        {next ? (
          <div className="flex gap-3 items-center rounded-2xl bg-tv-green-deep/[0.04] p-3">
            <span className="w-10 h-10 rounded-xl bg-tv-orange flex items-center justify-center shrink-0" aria-hidden="true">
              <CalendarDays size={16} className="text-tv-green-deep" />
            </span>
            <div className="min-w-0">
              <div className="text-[10px] font-black uppercase tracking-widest text-tv-green-deep/75 mb-0.5">Prossima serata</div>
              <div className="font-bold text-tv-green-deep text-sm leading-tight truncate">{next.title}</div>
              <div className="text-xs text-tv-green-deep/75 mt-0.5 first-letter:uppercase">{longDate(next.date)}</div>
            </div>
          </div>
        ) : next === null ? (
          <div className="rounded-2xl bg-tv-green-deep/[0.04] p-3 text-xs text-tv-green-deep/75 italic">Nuove serate in arrivo: seguici nel gruppo WhatsApp!</div>
        ) : (
          <div className="rounded-2xl bg-tv-green-deep/[0.04] h-16 animate-pulse" aria-hidden="true" />
        )}
        <div className="mt-auto pt-1 flex items-center justify-between">
          <span className="text-xs text-tv-green-deep/75">Serate · Porto io · Archivio</span>
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-tv-green-deep group-hover:text-tv-orange transition-colors">
            Entra nel club <ArrowRight size={12} aria-hidden="true" className="group-hover:translate-x-0.5 transition-transform" />
          </span>
        </div>
      </div>
    </Link>
  );
};

export default LaTramaETratta;
