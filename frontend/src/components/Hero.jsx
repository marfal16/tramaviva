import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ThreadsBg } from "./ThreadsBg";
import { ArrowDownRight, ArrowRight, Sparkles } from "lucide-react";
import { fetchEvents } from "../lib/eventsApi";

const MARQUEE_MAX_EVENTS = 6;

export const Hero = () => {
  const scrollTo = (href) => (e) => {
    e.preventDefault();
    const el = document.querySelector(href);
    if (el) el.scrollIntoView({ behavior: "smooth" });
  };

  // Prossimi eventi per il banner (stessa chiamata della sezione Eventi, in cache)
  const [events, setEvents] = useState([]);
  useEffect(() => {
    fetchEvents()
      .then((data) => setEvents(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, []);

  const [now, setNow] = useState(() => new Date());
  const upcoming = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return events
      .filter((ev) => ev.date && new Date(`${ev.date}T00:00:00`) >= today)
      .sort((a, b) => eventStart(a) - eventStart(b))
      .slice(0, MARQUEE_MAX_EVENTS);
  }, [events]);

  // Il countdown scorre solo se c'è almeno un evento da mostrare
  useEffect(() => {
    if (upcoming.length === 0) return undefined;
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, [upcoming.length]);

  return (
    <section
      id="hero"
      data-testid="hero-section"
      className="relative overflow-hidden pt-32 pb-8 md:pt-40 md:pb-10 bg-tv-cream"
    >
      <ThreadsBg className="absolute inset-0 w-full h-full" opacity={0.25} />
      {/* Decorative color blobs */}
      <div className="absolute -top-24 -right-24 w-[420px] h-[420px] rounded-full bg-tv-green/30 blur-3xl pointer-events-none" />
      <div className="absolute top-40 -left-24 w-[320px] h-[320px] rounded-full bg-tv-mint/50 blur-3xl pointer-events-none" />
      <div className="absolute bottom-10 right-1/3 w-[280px] h-[280px] rounded-full bg-tv-sky/25 blur-3xl pointer-events-none" />

      <div className="relative mx-auto max-w-7xl px-6 md:px-10 grid md:grid-cols-12 gap-10 items-start">
        <div className="md:col-span-8">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-tv-green-deep/90 text-tv-cream text-xs font-bold uppercase tracking-wider mb-8">
            <Sparkles size={14} />
            Associazione no profit · Area vesuviana
          </div>
          <h1 className="font-display font-black text-5xl sm:text-6xl lg:text-8xl leading-[0.95] tracking-tight text-tv-green-deep">
            Intrecciamo{" "}
            <span className="italic font-light text-tv-bordeaux">storie</span>,
            <br />
            persone e{" "}
            <span className="italic font-light text-tv-bordeaux">opportunità</span>.
          </h1>
          <p className="mt-8 max-w-xl text-lg md:text-xl text-tv-green-deep/75 font-medium">
            Siamo <b className="text-tv-green-deep">Trama Viva</b>: organizziamo laboratori, serate giochi,
            passeggiate, club del libro e cineforum nell'area vesuviana.
            Porta la tua comitiva o vieni da solo: a ogni attività la cerchia si allarga.
          </p>
          <div className="mt-10 flex flex-wrap gap-3">
            <a
              href="#eventi"
              onClick={scrollTo("#eventi")}
              data-testid="hero-cta-eventi"
              className="btn-tv inline-flex items-center gap-2 px-7 py-4 rounded-full bg-tv-green-deep text-tv-cream font-bold text-base hover:bg-tv-green-deep/85"
            >
              Scopri gli eventi
              <ArrowDownRight size={18} />
            </a>
            <Link
              to="/supportaci"
              data-testid="hero-cta-iscrizione"
              className="btn-tv inline-flex items-center gap-2 px-7 py-4 rounded-full bg-tv-orange text-tv-green-deep font-bold text-base hover:bg-tv-orange/90"
            >
              Supportaci
            </Link>
            {/* Porta alla sezione "Scrivici" in fondo alla home */}
            <Link
              to="/progetti"
              data-testid="hero-cta-progetti"
              className="btn-tv inline-flex items-center gap-2 px-7 py-4 rounded-full bg-tv-bordeaux text-tv-cream font-bold text-base hover:bg-tv-bordeaux/90"
            >
              Tanti progetti <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </div>

        </div>

        <div className="md:col-span-4 md:pb-4">
          {/* Il racconto: la solita serata e come la riscriviamo */}
          <div className="relative rounded-[2rem] p-7 bg-tv-green text-tv-green-deep shadow-[0_20px_60px_-20px_rgba(5,47,23,0.4)] rotate-[-2deg]" data-testid="hero-story">
            <div className="text-xs font-bold uppercase tracking-widest mb-3">
              La nostra trama
            </div>
            <p className="font-display font-black text-3xl leading-tight">
              Ogni filo conta.
            </p>
            <p className="mt-3 text-[15px] font-medium leading-relaxed">
              Lo conosci il copione del sabato sera? Stesso bar, stessa pizzeria, stessi discorsi:
              gli amici sono quelli giusti, è la serata che non sorprende più.
            </p>
            <p className="mt-3 text-[15px] font-medium leading-relaxed">
              Noi intrecciamo storie, passioni e persone: un laboratorio, una partita, un sentiero,
              un film da discutere. Momenti autentici in cui nascono legami veri, finché qualcuno
              che poche ore prima non conoscevi ti chiede:
            </p>
            <p className="mt-4 pr-12 font-display font-black italic text-2xl leading-tight text-tv-bordeaux">
              «Ci vediamo settimana prossima?»
            </p>
            <svg viewBox="0 0 100 100" className="absolute -bottom-6 -right-6 w-20 h-20 opacity-90">
              <circle cx="50" cy="50" r="44" fill="#F9ECD4" />
              <g stroke="#551118" strokeWidth="1.5" fill="none">
                <line x1="50" y1="10" x2="50" y2="90" />
                <line x1="10" y1="50" x2="90" y2="50" />
                <line x1="22" y1="22" x2="78" y2="78" />
                <line x1="78" y1="22" x2="22" y2="78" />
                <circle cx="50" cy="50" r="18" />
                <circle cx="50" cy="50" r="30" />
              </g>
              <circle cx="50" cy="50" r="4" fill="#551118" />
            </svg>
          </div>
          {/* Come funziona: i tre passi per partecipare a un evento */}
          <div className="mt-6 rounded-3xl p-6 bg-tv-cream border border-tv-green-deep/10 rotate-[1.5deg]" data-testid="hero-how">
            <div className="text-xs font-bold uppercase text-tv-bordeaux tracking-wider">
              Come funziona
            </div>
            <ol className="mt-3 space-y-2">
              {[
                "Scegli un evento",
                "Chiedi il tuo posto: bastano nome ed email",
                "Ti confermiamo entro 24 ore",
              ].map((step, i) => (
                <li key={step} className="flex items-baseline gap-3 text-sm font-medium text-tv-green-deep">
                  <span className="font-display font-black text-lg leading-none text-tv-bordeaux w-3 shrink-0">{i + 1}</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            <p className="mt-3 pt-3 border-t border-tv-green-deep/10 text-xs text-tv-green-deep/75">
              Agli eventi «Aperto a tutti» puoi venire anche se non sei socio.
            </p>
          </div>

        </div>
      </div>

      {/* Marquee: i prossimi eventi con il countdown; senza eventi, le nostre attività */}
      {upcoming.length > 0 ? (
        <UpcomingMarquee events={upcoming} now={now} />
      ) : (
      <div className="relative mt-14 md:mt-16 border-y border-tv-green-deep/15 py-3 overflow-hidden bg-tv-green-deep">
        <div aria-hidden="true" className="flex marquee-track whitespace-nowrap text-tv-cream font-display font-black text-xl md:text-2xl lg:text-3xl tracking-tight">
          {[...Array(2)].map((_, i) => (
            <div key={i} className="flex items-center gap-10 px-6">
              <span>Passeggiamo in gruppo</span>
              <span className="text-tv-orange">✦</span>
              <span>Chiacchieriamo al bar</span>
              <span className="text-tv-sky">✦</span>
              <span>Facciamo colazione insieme</span>
              <span className="text-tv-orange">✦</span>
              <span>Riqualifichiamo spazi</span>
              <span className="text-tv-sky">✦</span>
              <span>Formiamo sulla tecnologia</span>
              <span className="text-tv-orange">✦</span>
              <span>Esploriamo musei</span>
              <span className="text-tv-sky">✦</span>
              <span>Creiamo Musica</span>
              <span className="text-tv-orange">✦</span>
              <span>Abbiamo a cuore la salute</span>
              <span className="text-tv-sky">✦</span>
              <span className="italic font-light">Ogni filo conta</span>
              <span className="text-tv-orange">✦</span>
            </div>
          ))}
        </div>
      </div>
      )}

    </section>
  );
};

// ---------- Banner dei prossimi eventi ----------

// Data e ora di inizio dell'evento, nel fuso locale ("2026-12-06" + "18:30")
const eventStart = (ev) => {
  const d = new Date(`${ev.date}T00:00:00`);
  if (ev.time && /^\d{1,2}:\d{2}/.test(ev.time)) {
    const [h, m] = ev.time.split(":");
    d.setHours(parseInt(h, 10), parseInt(m, 10), 0, 0);
  }
  return d;
};

const pad = (n) => String(n).padStart(2, "0");

const countdownLabel = (start, now) => {
  const ms = start - now;
  if (ms <= 0) return "In corso";
  const days = Math.floor(ms / 86400000);
  const hours = Math.floor((ms % 86400000) / 3600000);
  const minutes = Math.floor((ms % 3600000) / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  return days > 0
    ? `tra ${days}g ${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`
    : `tra ${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
};

const UpcomingMarquee = ({ events, now }) => {
  // Con pochi eventi la lista si ripete, così il nastro resta pieno anche su schermi larghi
  const items = [];
  while (items.length < 4) items.push(...events);
  // Secondi per un giro completo: circa 3 secondi per evento (più basso = più veloce)
  const duration = Math.max(10, items.length * 3);

  const renderCopy = (copy) => (
    <div key={copy} className="flex items-center gap-10 px-6" aria-hidden={copy > 0 ? "true" : undefined}>
      {items.map((ev, i) => {
        const start = eventStart(ev);
        return (
          <React.Fragment key={`${ev.id}-${i}`}>
            <Link
              to={`/eventi/${ev.slug || ev.id}`}
              tabIndex={copy > 0 || i >= events.length ? -1 : undefined}
              className="group inline-flex items-center gap-4 hover:text-tv-orange focus-visible:text-tv-orange transition-colors"
            >
              <span className="font-sans text-xs md:text-sm font-bold uppercase tracking-widest text-tv-cream/70">
                {start.toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short" })}
              </span>
              <span>{ev.title}</span>
              <span className="font-sans text-sm md:text-base font-bold tabular-nums px-3 py-1 rounded-full bg-tv-cream/10 text-tv-orange">
                {countdownLabel(start, now)}
              </span>
            </Link>
            <span className={i % 2 ? "text-tv-sky" : "text-tv-orange"} aria-hidden="true">✦</span>
          </React.Fragment>
        );
      })}
    </div>
  );

  return (
    <div
      className="marquee-pausable relative mt-14 md:mt-16 border-y border-tv-green-deep/15 py-3 overflow-hidden bg-tv-green-deep"
      data-testid="hero-upcoming-marquee"
      aria-label="Prossimi eventi"
    >
      <div
        className="flex marquee-track whitespace-nowrap text-tv-cream font-display font-black text-xl md:text-2xl lg:text-3xl tracking-tight"
        style={{ animationDuration: `${duration}s` }}
      >
        {[0, 1].map(renderCopy)}
      </div>
    </div>
  );
};

export default Hero;
