import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CalendarDays, Dices } from "lucide-react";
import Navbar from "./Navbar";
import Footer from "./Footer";
import { isPast, sortPastDesc } from "./Eventi";
import { GamePledges } from "./GamePledges";
import { GameCard } from "./GameBits";
import { fetchEvents } from "../lib/eventsApi";
import { GAMES_CATEGORY } from "../lib/eventCategories";
import { ClubBody, ClubHero, ClubSection, ClubNext, ClubNone, ClubNextSkeleton, ClubLater, ClubPast, byDateAsc, longDate } from "./ClubLayout";

export { GAMES_CATEGORY }; // categoria degli eventi = nome del club
export const WHATSAPP_TRAMA_TRATTA = "https://chat.whatsapp.com/Jcu4uGXykD4Gez3byMdTZP";
const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

const KINDS = ["Giochi da tavolo", "Party game", "Giochi di carte", "Bowling", "Laser tag", "…e tutto ciò che si gioca insieme"];
const TINT = "bg-tv-orange";
const GRUPPO = { href: WHATSAPP_TRAMA_TRATTA, label: "Entra nel gruppo WhatsApp", whatsapp: true };

// Pagina del club, con lo schema comune dei club (ClubLayout.jsx)
export const LaTramaETratta = () => {
  const [events, setEvents] = useState(null);
  const [giochi, setGiochi] = useState([]);

  useEffect(() => {
    window.scrollTo(0, 0);
    fetchEvents().then((d) => setEvents(Array.isArray(d) ? d : [])).catch(() => setEvents([]));
    // Dal catalogo: la prima fila della ludoteca (recensiti di recente, o i più conosciuti)
    fetch(`${API}/boardgames/rows?per_row=6`).then((r) => (r.ok ? r.json() : null))
      .then((d) => setGiochi(((d && d.rows && d.rows[0] && d.rows[0].games) || []).slice(0, 6)))
      .catch(() => {});
  }, []);

  const mine = (events || []).filter((e) => e.category === GAMES_CATEGORY);
  const upcoming = mine.filter((e) => !isPast(e.date)).sort(byDateAsc);
  const past = sortPastDesc(mine).slice(0, 8);
  const [next, ...later] = upcoming;

  return (
    <div className="App bg-tv-cream min-h-screen">
      <Navbar />
      <main id="main">
        <ClubBody>
          <ClubHero
            Icon={Dices} name="La Trama è Tratta" tint={TINT}
            titleStart="Il dado è tratto," titleEnd="la serata pure" titleEndClass="text-tv-orange"
            intro="Serate a tema gioco: si apre una scatola, si spiegano le regole e in dieci minuti al tavolo non ci sono più sconosciuti. Non servono esperienza né giochi tuoi: basta la voglia di giocare."
            kinds={KINDS} group={GRUPPO}
            catalog={{ to: "/la-trama-e-tratta/ludoteca", label: "La ludoteca", Icon: Dices }}
          />

          <section className="mt-16 md:mt-20" aria-labelledby="club-prossimo">
            <h2 id="club-prossimo" className="sr-only">Prossima serata</h2>
            {events === null ? <ClubNextSkeleton tint={TINT} /> : next ? (
              <>
                <ClubNext ev={next} label="Prossima serata" tint={TINT} />
                <GamePledges eventId={next.id} title="Porto io: i giochi della serata" className="mt-5" bookingHref={`/eventi/${next.slug || next.id}#prenota`} />
              </>
            ) : (
              <ClubNone Icon={Dices} title="Nuove serate in arrivo"
                text="Le date le annunciamo prima nel gruppo WhatsApp: entra e sarai tra i primi a saperlo."
                link={GRUPPO} />
            )}
          </section>

          <ClubLater events={later} title="Le serate successive" />

          {/* Il blocco proprio del club: come funziona «Porto io» */}
          <ClubSection id="club-porto-io" label="Porto io" title="Come funziona" dot="bg-tv-orange">
            <div className="grid md:grid-cols-3 gap-4">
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
            </div>
          </ClubSection>

          <ClubSection id="club-catalogo" label="Dal catalogo" title="La ludoteca" dot="bg-tv-orange"
            text="Centinaia di giochi divisi per categoria, con le recensioni di chi li ha provati."
            action={{ to: "/la-trama-e-tratta/ludoteca", label: "Sfoglia tutti i giochi" }}>
            {giochi.length > 0 && (
              <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {giochi.map((g) => <li key={g.slug} className="flex"><GameCard game={g} className="w-full" /></li>)}
              </ul>
            )}
          </ClubSection>

          <ClubPast events={past} title="Le serate che abbiamo giocato" />
        </ClubBody>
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
