import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import { X, ChevronLeft, ChevronRight, ArrowRight } from "lucide-react";
import { cdnThumb } from "../lib/imageTools";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

// Quante foto si vedono nella pagina: le altre si aprono dalla finestra a tutto schermo
const SHOWN_DESKTOP = 6;
const SHOWN_MOBILE = 8;

const shortDate = (iso) => {
  try {
    return new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" });
  } catch { return iso; }
};

/**
 * Foto nella pagina dell'evento, sotto la descrizione.
 * - Se l'evento ha foto sue (caricate dall'admin in "Foto dell'evento"): "Cosa ti aspetta" prima, "Com'è andata" dopo.
 * - Se non ne ha ed è ancora in arrivo: le foto delle edizioni passate della stessa categoria.
 * Sul telefono si scorrono di lato; dal tablet in su sono un mosaico. Un tocco apre la foto a tutto schermo.
 */
export const EventPhotos = ({ event, past, className = "" }) => {
  const own = (event?.gallery || []).map((url) => ({ url }));
  const [related, setRelated] = useState([]);
  const [open, setOpen] = useState(null);
  const closeRef = useRef(null);
  const lastFocus = useRef(null);

  const eventId = event?.id;
  const needsRelated = own.length === 0 && !past;
  useEffect(() => {
    if (!eventId || !needsRelated) return undefined;
    let alive = true;
    axios.get(`${API}/events/${encodeURIComponent(eventId)}/related-photos`, { params: { limit: 10 } })
      .then((r) => { if (alive) setRelated(Array.isArray(r.data) ? r.data : []); })
      .catch(() => { if (alive) setRelated([]); });
    return () => { alive = false; };
  }, [eventId, needsRelated]);

  const mode = own.length ? "own" : related.length ? "related" : null;
  const photos = mode === "own" ? own : related;
  const total = photos.length;

  // Finestra aperta: frecce per scorrere, Esc per chiudere, la pagina sotto non scorre
  useEffect(() => {
    if (open === null) return undefined;
    const onKey = (e) => {
      if (e.key === "ArrowRight") setOpen((i) => (i + 1) % total);
      if (e.key === "ArrowLeft") setOpen((i) => (i - 1 + total) % total);
      if (e.key === "Escape") setOpen(null);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    document.addEventListener("keydown", onKey);
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", onKey);
    };
  }, [open, total]);

  // Chiudendo, il fuoco torna alla foto da cui si era partiti
  useEffect(() => {
    if (open === null && lastFocus.current) {
      lastFocus.current.focus();
      lastFocus.current = null;
    }
  }, [open]);

  // Le foto accanto a quella aperta si scaricano in anticipo
  useEffect(() => {
    if (open === null || total < 2) return;
    [open + 1, open - 1].forEach((i) => {
      const p = photos[(i + total) % total];
      if (p) new Image().src = cdnThumb(p.url, 1800);
    });
  }, [open, photos, total]);

  const touch = useRef(null);
  const onTouchStart = (e) => {
    const t = e.touches[0];
    touch.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e) => {
    const start = touch.current;
    touch.current = null;
    if (!start || total < 2) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    setOpen((i) => (dx < 0 ? (i + 1) % total : (i - 1 + total) % total));
  };

  if (!mode) return null;

  const kicker = mode === "related" ? "Dalle edizioni passate" : "Foto dell'evento";
  const title = mode === "related" ? "Com'è andata le altre volte" : past ? "Com'è andata" : "Cosa ti aspetta";
  const shown = photos.slice(0, Math.max(SHOWN_DESKTOP, SHOWN_MOBILE));
  const current = open !== null ? photos[open] : null;
  const eventTitle = (event.title || "").trim();
  // Mosaico dal tablet in su: una foto grande e le altre a fianco e sotto, senza lasciare buchi
  const nDesk = Math.min(total, SHOWN_DESKTOP);
  const deskSpan = (i) => {
    if (i === 0) return nDesk === 1 ? "md:col-span-3 md:row-span-2" : "md:col-span-2 md:row-span-2";
    if (i === 1 && nDesk === 2) return "md:row-span-2";
    if (i === 3 && nDesk === 4) return "md:col-span-3";
    if (i === 4 && nDesk === 5) return "md:col-span-2";
    return "";
  };
  const openAt = (i) => (e) => { lastFocus.current = e.currentTarget; setOpen(i); };

  return (
    <section className={className} aria-labelledby="evento-foto" data-testid="event-photos">
      <div className="text-xs font-bold uppercase tracking-[0.25em] text-tv-bordeaux">{kicker}</div>
      <h2 id="evento-foto" className="mt-1 font-display font-black text-2xl md:text-3xl text-tv-green-deep">
        {title}
      </h2>

      {/* Telefono: striscia da scorrere di lato (la foto dopo si intravede). Dal tablet: mosaico. */}
      <div
        className="mt-5 -mx-5 px-5 flex gap-3 overflow-x-auto snap-x snap-mandatory scroll-pl-5 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden md:mx-0 md:px-0 md:pb-0 md:grid md:grid-cols-3 md:auto-rows-[9.5rem] md:overflow-visible"
      >
        {shown.map((p, i) => {
          const hideDesk = i >= SHOWN_DESKTOP;
          const hideMob = i >= SHOWN_MOBILE;
          const moreDesk = i === SHOWN_DESKTOP - 1 && total > SHOWN_DESKTOP ? total - SHOWN_DESKTOP : 0;
          const moreMob = i === SHOWN_MOBILE - 1 && total > SHOWN_MOBILE ? total - SHOWN_MOBILE : 0;
          const label = mode === "related"
            ? `${p.event_title}, ${shortDate(p.event_date)}`
            : `${eventTitle}, foto ${i + 1} di ${total}`;
          return (
            <button
              key={`${p.url}-${i}`}
              type="button"
              onClick={openAt(i)}
              aria-label={`Ingrandisci la foto: ${label}`}
              className={`group relative shrink-0 snap-start w-[78%] sm:w-[46%] aspect-[4/3] overflow-hidden rounded-2xl bg-tv-green-deep/10 focus:outline-none focus-visible:ring-4 focus-visible:ring-tv-orange md:w-auto md:aspect-auto ${deskSpan(i)} ${hideMob ? "hidden" : ""} ${hideDesk ? "md:hidden" : hideMob ? "md:block" : ""}`}
            >
              <img
                src={cdnThumb(p.url, i === 0 ? 1100 : 700)}
                alt=""
                loading="lazy"
                decoding="async"
                className="absolute inset-0 w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
              />
              {mode === "related" && (
                <span className="absolute inset-x-0 bottom-0 px-3 pt-8 pb-2.5 text-left bg-gradient-to-t from-tv-green-deep/85 via-tv-green-deep/30 to-transparent text-tv-cream">
                  <span className="block font-display font-black text-sm leading-tight line-clamp-1">{p.event_title}</span>
                  <span className="block text-[10px] font-bold uppercase tracking-wider">{shortDate(p.event_date)}</span>
                </span>
              )}
              {(moreDesk > 0 || moreMob > 0) && (
                <>
                  {moreMob > 0 && (
                    <span className="md:hidden absolute inset-0 flex items-center justify-center bg-tv-green-deep/60 text-tv-cream font-display font-black text-2xl">
                      +{moreMob}
                    </span>
                  )}
                  {moreDesk > 0 && (
                    <span className="hidden md:flex absolute inset-0 items-center justify-center bg-tv-green-deep/60 text-tv-cream font-display font-black text-2xl">
                      +{moreDesk}
                    </span>
                  )}
                </>
              )}
            </button>
          );
        })}
      </div>

      {current && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={mode === "related" ? `Foto di ${current.event_title}` : `Foto di ${eventTitle}`}
          className="fixed inset-0 z-[80] bg-tv-green-deep/90 backdrop-blur-sm flex flex-col items-center justify-center p-4"
          onClick={() => setOpen(null)}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
        >
          <button
            ref={closeRef}
            type="button"
            aria-label="Chiudi"
            onClick={(e) => { e.stopPropagation(); setOpen(null); }}
            className="absolute top-4 right-4 p-3 rounded-full bg-tv-cream text-tv-green-deep hover:bg-white"
          >
            <X size={20} aria-hidden="true" />
          </button>
          {total > 1 && (
            <>
              <button
                type="button"
                aria-label="Foto precedente"
                onClick={(e) => { e.stopPropagation(); setOpen((i) => (i - 1 + total) % total); }}
                className="absolute left-2 md:left-6 top-1/2 -translate-y-1/2 p-3 rounded-full bg-tv-cream/90 text-tv-green-deep hover:bg-white"
              >
                <ChevronLeft size={22} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Foto successiva"
                onClick={(e) => { e.stopPropagation(); setOpen((i) => (i + 1) % total); }}
                className="absolute right-2 md:right-6 top-1/2 -translate-y-1/2 p-3 rounded-full bg-tv-cream/90 text-tv-green-deep hover:bg-white"
              >
                <ChevronRight size={22} aria-hidden="true" />
              </button>
            </>
          )}
          <img
            src={cdnThumb(current.url, 1800)}
            alt={mode === "related"
              ? `Foto dell'evento ${current.event_title}, ${shortDate(current.event_date)}`
              : `Foto dell'evento ${eventTitle}`}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[75vh] max-w-full rounded-2xl object-contain"
          />
          <div className="mt-4 text-center text-tv-cream" onClick={(e) => e.stopPropagation()}>
            {mode === "related" && (
              <div className="font-display font-black text-lg md:text-xl">{current.event_title}</div>
            )}
            <div className="text-xs font-bold uppercase tracking-wider" aria-live="polite">
              {mode === "related" && <>{shortDate(current.event_date)} · </>}
              Foto {open + 1} di {total}
            </div>
            {mode === "related" && current.event_slug && (
              <Link
                to={`/eventi/${current.event_slug}`}
                onClick={() => setOpen(null)}
                className="mt-2 inline-flex items-center gap-1.5 text-sm font-bold underline underline-offset-4 hover:text-tv-mint"
              >
                Vai a quella serata <ArrowRight size={14} aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
      )}
    </section>
  );
};

export default EventPhotos;
