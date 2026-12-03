import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Clapperboard, Crown, Film, Heart, Loader2, Plus, Search, X } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { getAllBookingTokens, getBookingToken, onBookingChange, takeBookingFromUrl } from "../lib/bookings";
import { recaptchaHeaders, useRecaptcha, antiSpamMessage } from "../lib/recaptcha";
import { FILM_GENRES } from "../lib/films";
import CoverSearchWidget from "./CoverSearchWidget";
import CatalogTitleInput from "./CatalogTitleInput";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
export const moviePath = (slug) => `/cineforum/film/${slug}`;
const fmtDeadline = (iso) =>
  new Date(iso).toLocaleString("it-IT", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

export const Poster = ({ movie, className = "w-12 h-[72px]" }) =>
  movie?.cover_url ? (
    <img src={movie.cover_url} alt="" loading="lazy" className={`${className} object-cover rounded-lg shrink-0 bg-tv-green-deep/10`} />
  ) : (
    <span className={`${className} rounded-lg shrink-0 bg-tv-sky/30 flex items-center justify-center`} aria-hidden="true">
      <Film size={18} className="text-tv-green-deep/60" />
    </span>
  );

const movieLine = (m) => [m?.director, m?.year].filter(Boolean).join(" · ");

// Ricerca nella cineteca; se il film non c'è, si apre il modulo per aggiungerlo
const MoviePicker = ({ onPick, onAddNew, busy }) => {
  const [q, setQ] = useState("");
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const boxRef = useRef(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setResults([]); return undefined; }
    const t = setTimeout(() => {
      axios.get(`${API}/movies/search`, { params: { q: term } }).then((r) => setResults(r.data)).catch(() => setResults([]));
    }, 200);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    const close = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);

  const term = q.trim();
  const options = [...results.map((m) => ({ key: m.slug, movie: m })), ...(term.length >= 2 ? [{ key: "__new", name: term }] : [])];
  const reset = () => { setQ(""); setResults([]); setOpen(false); setActive(-1); };
  const choose = async (opt) => {
    if (!opt || busy) return;
    if (!opt.movie) { onAddNew(opt.name); reset(); return; }
    if (await onPick(opt.movie.slug)) reset();
  };
  const onKeyDown = (e) => {
    if (!options.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((i) => (i + 1) % options.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => (i <= 0 ? options.length - 1 : i - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); choose(options[active >= 0 ? active : 0]); }
    else if (e.key === "Escape") { setOpen(false); setActive(-1); }
  };

  return (
    <div ref={boxRef} className="relative">
      <label htmlFor={`${listId}-in`} className="sr-only">Che film proponi?</label>
      <div className="relative">
        <Search size={16} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-tv-green-deep/50" />
        <input
          id={`${listId}-in`} role="combobox" aria-expanded={open && options.length > 0} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined} autoComplete="off" value={q}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(-1); }} onFocus={() => setOpen(true)} onKeyDown={onKeyDown}
          placeholder="Che film proponi? Cerca nella cineteca…"
          className="w-full pl-11 pr-10 py-3 rounded-full bg-white border border-tv-green-deep/15 text-sm text-tv-green-deep placeholder:text-tv-green-deep/45 focus:outline-none focus:ring-2 focus:ring-tv-sky"
        />
        {busy && <Loader2 size={16} aria-hidden="true" className="absolute right-4 top-1/2 -translate-y-1/2 animate-spin text-tv-green-deep/60" />}
      </div>
      {open && options.length > 0 && (
        <ul id={listId} role="listbox" className="absolute z-20 left-0 right-0 mt-2 max-h-80 overflow-auto rounded-2xl bg-white border border-tv-green-deep/10 shadow-[0_18px_40px_-18px_rgba(5,47,23,0.45)] py-1">
          {options.map((opt, i) => (
            <li key={opt.key} id={`${listId}-${i}`} role="option" aria-selected={active === i}
              onPointerDown={(e) => { e.preventDefault(); choose(opt); }} onPointerEnter={() => setActive(i)}
              className={`flex items-center gap-3 px-3 py-2 cursor-pointer ${active === i ? "bg-tv-sky/20" : ""}`}>
              {opt.movie ? (
                <>
                  <Poster movie={opt.movie} className="w-8 h-12" />
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-tv-green-deep truncate">{opt.movie.title}</span>
                    <span className="block text-xs text-tv-green-deep/65">{movieLine(opt.movie)}{opt.movie.watched ? " · già visto al cineforum" : ""}</span>
                  </span>
                </>
              ) : (
                <>
                  <span className="w-8 h-12 rounded-lg border border-dashed border-tv-green-deep/25 flex items-center justify-center shrink-0" aria-hidden="true"><Plus size={14} className="text-tv-green-deep/60" /></span>
                  <span className="text-sm text-tv-green-deep">Non è nella cineteca? Aggiungi <strong>«{opt.name}»</strong></span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

// Modulo per un film nuovo: gli stessi campi della proposta del voto mensile, locandina cercata su TMDB
const AddMovieForm = ({ initialTitle, authHeaders, onCreated, onCancel }) => {
  useRecaptcha();
  const [f, setF] = useState({ title: initialTitle, director: "", year: "", genre: "", cover_url: "", description: "", trailer_url: "" });
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  // film scelto da TMDB: riempie i campi, tenendo quelli che TMDB non conosce
  const pickFromCatalog = (d) => setF((x) => ({
    ...x,
    title: d.title || x.title,
    director: d.director || x.director,
    year: d.year || x.year,
    genre: FILM_GENRES.includes(d.genre) ? d.genre : x.genre,
    cover_url: d.cover_url || x.cover_url,
    description: d.description || x.description,
    trailer_url: d.trailer_url || x.trailer_url,
  }));
  const field = "w-full px-4 py-2.5 rounded-2xl bg-white border border-tv-green-deep/15 text-sm text-tv-green-deep focus:outline-none focus:ring-2 focus:ring-tv-sky";
  const label = "block text-xs font-bold text-tv-green-deep mb-1";
  const submit = async (e) => {
    e.preventDefault();
    if (!f.title.trim() || !f.director.trim()) { toast.error("Titolo e regista sono obbligatori."); return; }
    setBusy(true);
    try {
      const tokens = getAllBookingTokens();
      const r = await axios.post(`${API}/movies`, {
        title: f.title.trim(), director: f.director.trim(), year: f.year ? Number(f.year) : undefined, genre: f.genre || undefined,
        cover_url: f.cover_url.trim() || undefined, description: f.description.trim() || undefined, trailer_url: f.trailer_url.trim() || undefined,
      }, { headers: { ...authHeaders, ...(await recaptchaHeaders("add_movie")), ...(tokens.length ? { "X-Booking-Tokens": tokens.join(",") } : {}) } });
      if (r.data.existing) toast.info(`C'era già: ${r.data.movie.title}. Usiamo quello.`);
      await onCreated(r.data.movie);
    } catch (err) {
      toast.error(antiSpamMessage(err) || err?.response?.data?.detail || "Non siamo riusciti ad aggiungerlo. Riprova.");
    } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="mt-3 rounded-2xl border border-dashed border-tv-sky bg-tv-sky/[0.08] p-4 grid gap-3" aria-label="Aggiungi un film alla cineteca">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-sm font-bold text-tv-green-deep">Aggiungilo alla cineteca</div>
          <p className="text-xs text-tv-green-deep/65">Poi lo proponi per la serata. Lo troveranno anche gli altri.</p>
        </div>
        <button type="button" onClick={onCancel} aria-label="Annulla" className="p-1.5 rounded-full text-tv-green-deep/50 hover:bg-tv-green-deep/5"><X size={15} aria-hidden="true" /></button>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2">
          <label htmlFor="add-movie-title" className={label}>Titolo *</label>
          <CatalogTitleInput id="add-movie-title" type="movie" className={field} required searchNow
            value={f.title} onChange={(v) => set("title", v)} onPick={pickFromCatalog} />
        </div>
        <label><span className={label}>Regista *</span><input className={field} value={f.director} onChange={(e) => set("director", e.target.value)} required /></label>
      </div>
      <div className="grid grid-cols-[110px_1fr] gap-3">
        <label><span className={label}>Anno</span><input className={field} type="number" min="1880" max="2100" value={f.year} onChange={(e) => set("year", e.target.value)} /></label>
        <label><span className={label}>Genere</span>
          <select className={field} value={f.genre} onChange={(e) => set("genre", e.target.value)}>
            <option value="">— Seleziona —</option>
            {FILM_GENRES.map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </label>
      </div>
      <div>
        <span className={label}>Locandina</span>
        <div className="flex items-center gap-3">
          {f.cover_url && <img src={f.cover_url} alt="" className="w-10 h-14 object-cover rounded-lg" />}
          <input className={field} value={f.cover_url} onChange={(e) => set("cover_url", e.target.value)} placeholder="https://… oppure cercala qui sotto" aria-label="Indirizzo della locandina" />
        </div>
        <CoverSearchWidget defaultType="movie" onSelect={(url) => set("cover_url", url)} />
      </div>
      <label><span className={label}>Trama in breve</span><textarea className={`${field} resize-none`} rows={3} value={f.description} onChange={(e) => set("description", e.target.value)} /></label>
      <label><span className={label}>Trailer (YouTube, facoltativo)</span><input className={field} value={f.trailer_url} onChange={(e) => set("trailer_url", e.target.value)} placeholder="https://youtube.com/watch?v=…" /></label>
      <button type="submit" disabled={busy} className="inline-flex items-center gap-2 w-fit px-5 py-2.5 rounded-full font-bold text-sm bg-tv-green-deep text-tv-cream disabled:opacity-60">
        {busy && <Loader2 size={14} className="animate-spin" aria-hidden="true" />} Aggiungi e proponi
      </button>
    </form>
  );
};

// "Il film della serata": chi è prenotato propone un film e mette like; si chiude 2 giorni prima
export const MoviePicks = ({ eventId, className = "", bookingHref = null, title = "Il film della serata" }) => {
  const { user, token } = useAuth();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(null);
  const [bookingToken, setBookingToken] = useState(() => getBookingToken(eventId));

  useEffect(() => {
    takeBookingFromUrl(eventId);
    setBookingToken(getBookingToken(eventId));
    return onBookingChange(() => setBookingToken(getBookingToken(eventId)));
  }, [eventId]);
  const headers = useCallback(() => ({
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(bookingToken ? { "X-Booking-Token": bookingToken } : {}) },
  }), [token, bookingToken]);
  useEffect(() => {
    let alive = true;
    axios.get(`${API}/events/${encodeURIComponent(eventId)}/movies`, headers())
      .then((r) => { if (alive) setData(r.data); })
      .catch(() => { if (alive) setData({ error: true }); });
    return () => { alive = false; };
  }, [eventId, headers]);

  const base = `${API}/events/${encodeURIComponent(eventId)}/movies`;
  const act = async (fn, ok) => {
    setBusy(true);
    try { const r = await fn(); setData(r.data); if (ok) toast.success(ok); return true; }
    catch (e) { toast.error(e?.response?.data?.detail || "Non siamo riusciti a salvarlo. Riprova."); return false; }
    finally { setBusy(false); }
  };
  const propose = (slug) => act(() => axios.post(base, { movie_slug: slug }, headers()), "Proposta inviata! Ora tocca agli altri votare.");
  const like = (p) => act(() => axios.post(`${base}/${p.id}/like`, null, headers()));
  const remove = (p) => act(() => axios.delete(`${base}/${p.id}`, headers()));

  if (!data || data.error) return null;
  if (data.mode === "monthly") return null; // il rimando al voto del mese lo mostra la pagina dell'evento
  const { picks, open, deadline, winner, tie = [], me = {} } = data;
  if (!open && picks.length === 0) return null;
  const participant = !!me.participant && open;
  const mine = picks.find((p) => p.mine);
  const winnerPick = picks.find((p) => p.winner);
  const here = typeof window !== "undefined" ? window.location.pathname : "/cineforum";

  return (
    <section id="film-serata" className={`scroll-mt-32 rounded-[2rem] bg-white border border-tv-green-deep/10 p-6 md:p-7 ${className}`} aria-label="Il film della serata" data-testid="movie-picks">
      <div className="flex items-center gap-2 flex-wrap">
        <Clapperboard size={18} aria-hidden="true" className="text-tv-sky" />
        <h3 className="font-display font-black text-xl text-tv-green-deep">{title}</h3>
        {participant && me.name && <span className="ml-auto text-xs font-bold px-2.5 py-1 rounded-full bg-tv-sky/30 text-tv-green-deep">Sei prenotato/a, {me.name}</span>}
      </div>
      <p className="mt-1.5 text-sm text-tv-green-deep/70">
        {open
          ? <>Proposte e voti aperti fino a <strong className="text-tv-green-deep first-letter:uppercase">{fmtDeadline(deadline)}</strong>. Vince il film con più like.</>
          : winner ? "Il voto è chiuso: ecco il film scelto." : tie.length ? "Il voto è chiuso con un pareggio: il film lo sceglie lo staff a breve." : "Il voto è chiuso."}
      </p>

      {winnerPick && (
        <Link to={moviePath(winnerPick.movie.slug)} className="mt-4 flex gap-4 items-center rounded-2xl bg-tv-sky/20 p-3 pr-5 hover:bg-tv-sky/30">
          <Poster movie={winnerPick.movie} className="w-16 h-24" />
          <span className="min-w-0">
            <span className="inline-flex items-center gap-1 text-[11px] font-black uppercase tracking-widest text-tv-bordeaux"><Crown size={12} aria-hidden="true" /> Il film scelto</span>
            <span className="block font-display font-black text-xl leading-tight text-tv-green-deep">{winnerPick.movie.title}</span>
            <span className="block text-sm text-tv-green-deep/70">{movieLine(winnerPick.movie)} · {winnerPick.likes} like</span>
          </span>
        </Link>
      )}

      {picks.filter((p) => !p.winner).length > 0 ? (
        <ul className="mt-4 grid sm:grid-cols-2 gap-3">
          {picks.filter((p) => !p.winner).map((p) => (
            <li key={p.id} className="flex items-center gap-3 rounded-2xl bg-tv-green-deep/[0.035] p-2.5 pr-3">
              <Poster movie={p.movie} />
              <div className="min-w-0 flex-1">
                <Link to={moviePath(p.movie?.slug)} className="block text-sm font-bold text-tv-green-deep leading-tight truncate hover:underline">{p.movie?.title}</Link>
                <div className="text-xs text-tv-green-deep/65 truncate">{movieLine(p.movie)}</div>
                <div className="text-xs text-tv-green-deep/75">{p.mine ? <strong className="text-tv-sky">L'hai proposto tu</strong> : p.by ? <>Proposto da {p.by}</> : "Proposto da un partecipante"}</div>
              </div>
              <div className="flex flex-col items-end gap-1.5 shrink-0">
                {p.mine && open && (
                  <button type="button" disabled={busy} onClick={() => remove(p)} aria-label={`Togli la tua proposta ${p.movie?.title}`} className="p-1.5 rounded-full text-tv-green-deep/60 hover:text-tv-bordeaux hover:bg-tv-bordeaux/10"><X size={15} aria-hidden="true" /></button>
                )}
                {participant && !p.mine ? (
                  <button type="button" disabled={busy} onClick={() => like(p)} aria-pressed={p.liked}
                    aria-label={`${p.liked ? "Togli il like a" : "Mi piace"}: ${p.movie?.title}${p.likes ? ` (${p.likes})` : ""}`}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border ${p.liked ? "bg-tv-bordeaux text-tv-cream border-tv-bordeaux" : "bg-white text-tv-green-deep border-tv-green-deep/15 hover:text-tv-bordeaux"}`}>
                    <Heart size={12} aria-hidden="true" className={p.liked ? "fill-current" : ""} /> {p.likes > 0 ? p.likes : "Mi piace"}
                  </button>
                ) : p.likes > 0 ? (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-tv-green-deep/60"><Heart size={12} aria-hidden="true" /> {p.likes}</span>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : !winnerPick ? (
        <p className="mt-3 text-sm text-tv-green-deep/75">Ancora nessuna proposta{participant ? ": inizia tu!" : "."}</p>
      ) : null}

      {open && (
        <div className="mt-6 pt-5 border-t border-tv-green-deep/10">
          {participant ? (
            mine ? (
              <p className="text-sm text-tv-green-deep/75">Hai proposto <strong className="text-tv-green-deep">{mine.movie?.title}</strong>. Se cambi idea, toglilo e proponine un altro; intanto metti like ai film degli altri che ti andrebbe di vedere.</p>
            ) : (
              <>
                <p className="mb-2.5 text-xs text-tv-green-deep/65">Puoi proporre un film (uno a testa) e mettere like a tutti quelli che ti andrebbe di vedere.</p>
                <MoviePicker busy={busy} onPick={propose} onAddNew={(name) => setAdding(name)} />
                {adding !== null && (
                  <AddMovieForm key={adding} initialTitle={adding} authHeaders={headers().headers} onCancel={() => setAdding(null)}
                    onCreated={async (m) => { if (await propose(m.slug)) setAdding(null); }} />
                )}
              </>
            )
          ) : (
            <div className="text-sm text-tv-green-deep/80 space-y-1.5">
              <p><strong className="text-tv-green-deep">Vieni alla serata?</strong> Da prenotato puoi proporre il film e votare quelli degli altri.</p>
              <p className="text-tv-green-deep/70">
                {bookingHref && <><a href={bookingHref} className="font-bold text-tv-green-deep underline underline-offset-4">Prenotati</a>{" · "}</>}
                Già prenotato? Apri il link «La tua serata» nella mail di conferma
                {!user && <>{" "}oppure <Link to={`/login?next=${encodeURIComponent(here)}`} className="font-bold text-tv-green-deep underline underline-offset-4">accedi</Link> con l'email della prenotazione</>}.
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
};

export default MoviePicks;
