import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Dices, Plus, Search, Users, Clock, X, Loader2, Heart, HandHelping, PackageCheck } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { getBookingToken, onBookingChange, takeBookingFromUrl } from "../lib/bookings";
import { gamePath } from "./GameBits";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

const range = (a, b, unit = "") => (a && b && a !== b ? `${a}–${b}${unit}` : a || b ? `${a || b}${unit}` : "");
const gameFacts = (g) =>
  [g.players_min || g.players_max ? `${range(g.players_min, g.players_max)} giocatori` : "", range(g.playtime_min, g.playtime_max, " min")]
    .filter(Boolean)
    .join(" · ");
const nameOf = (p) => p.game?.title || p.free_name;

const Cover = ({ game, size = "w-10 h-14" }) =>
  game?.cover_cdn ? (
    <img src={game.cover_cdn} alt="" loading="lazy" className={`${size} object-cover rounded-lg shrink-0 bg-tv-green-deep/10`} />
  ) : (
    <span className={`${size} rounded-lg shrink-0 bg-tv-orange/25 flex items-center justify-center`} aria-hidden="true">
      <Dices size={16} className="text-tv-green-deep/70" />
    </span>
  );

// Ricerca nel catalogo: mentre si scrive compaiono i giochi; se non c'è, si aggiunge il nome a mano.
const GamePicker = ({ onPick, busy, label, placeholder }) => {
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
      axios.get(`${API}/boardgames/search`, { params: { q: term } }).then((r) => setResults(r.data)).catch(() => setResults([]));
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const close = (e) => { if (boxRef.current && !boxRef.current.contains(e.target)) setOpen(false); };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);

  const term = q.trim();
  const options = [
    ...results.map((g) => ({ key: g.slug, game: g })),
    ...(term.length >= 2 ? [{ key: "__free", free: term }] : []),
  ];
  const choose = async (opt) => {
    if (!opt || busy) return;
    const ok = await onPick(opt.game ? { game_slug: opt.game.slug } : { free_name: opt.free });
    if (ok) { setQ(""); setResults([]); setOpen(false); setActive(-1); }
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
      <label htmlFor={`${listId}-input`} className="sr-only">{label}</label>
      <div className="relative">
        <Search size={16} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-tv-green-deep/50" />
        <input
          id={`${listId}-input`}
          role="combobox"
          aria-expanded={open && options.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          autoComplete="off"
          value={q}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(-1); }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          className="w-full pl-11 pr-10 py-3 rounded-full bg-white border border-tv-green-deep/15 text-sm text-tv-green-deep placeholder:text-tv-green-deep/45 focus:outline-none focus:ring-2 focus:ring-tv-orange"
        />
        {busy && <Loader2 size={16} aria-hidden="true" className="absolute right-4 top-1/2 -translate-y-1/2 animate-spin text-tv-green-deep/60" />}
      </div>
      {open && options.length > 0 && (
        <ul id={listId} role="listbox" className="absolute z-20 left-0 right-0 mt-2 max-h-80 overflow-auto rounded-2xl bg-white border border-tv-green-deep/10 shadow-[0_18px_40px_-18px_rgba(5,47,23,0.45)] py-1">
          {options.map((opt, i) => (
            <li
              key={opt.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={active === i}
              onPointerDown={(e) => { e.preventDefault(); choose(opt); }}
              onPointerEnter={() => setActive(i)}
              className={`flex items-center gap-3 px-3 py-2 cursor-pointer ${active === i ? "bg-tv-orange/15" : ""}`}
            >
              {opt.game ? (
                <>
                  <Cover game={opt.game} size="w-8 h-11" />
                  <span className="min-w-0">
                    <span className="block text-sm font-bold text-tv-green-deep truncate">
                      {opt.game.title}{opt.game.year ? <span className="font-normal text-tv-green-deep/60"> · {opt.game.year}</span> : null}
                    </span>
                    <span className="block text-xs text-tv-green-deep/65">{gameFacts(opt.game)}</span>
                  </span>
                </>
              ) : (
                <>
                  <span className="w-8 h-11 rounded-lg border border-dashed border-tv-green-deep/25 flex items-center justify-center shrink-0" aria-hidden="true">
                    <Plus size={14} className="text-tv-green-deep/60" />
                  </span>
                  <span className="text-sm text-tv-green-deep">
                    Non è nell'elenco? Aggiungi <strong>«{opt.free}»</strong>
                  </span>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const LikeButton = ({ pledge, canLike, onToggle, busy, request }) => {
  const label = request ? "Anch'io" : "Mi piace";
  if (!canLike) {
    return pledge.likes > 0 ? (
      <span className="inline-flex items-center gap-1 text-xs font-bold text-tv-green-deep/60" aria-label={`${pledge.likes} ${pledge.likes === 1 ? "mi piace" : "mi piace"}`}>
        <Heart size={13} aria-hidden="true" /> {pledge.likes}
      </span>
    ) : null;
  }
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onToggle}
      aria-pressed={pledge.liked}
      aria-label={`${pledge.liked ? "Togli" : label}: ${nameOf(pledge)}${pledge.likes ? ` (${pledge.likes})` : ""}`}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border transition-colors disabled:opacity-50 ${
        pledge.liked ? "bg-tv-bordeaux text-tv-cream border-tv-bordeaux" : "bg-white text-tv-green-deep border-tv-green-deep/15 hover:border-tv-bordeaux/40 hover:text-tv-bordeaux"
      }`}
    >
      <Heart size={12} aria-hidden="true" className={pledge.liked ? "fill-current" : ""} />
      {pledge.likes > 0 ? pledge.likes : label}
    </button>
  );
};

// "Porto io": i giochi della serata. Chi è prenotato porta un gioco, ne chiede uno, mette mi piace;
// chi non è prenotato vede l'elenco senza nomi.
export const GamePledges = ({ eventId, title = "Giochi in arrivo", className = "", bookingHref = null }) => {
  const { user, token } = useAuth();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState("bring");
  const [bookingToken, setBookingToken] = useState(() => getBookingToken(eventId));

  useEffect(() => {
    takeBookingFromUrl(eventId);
    setBookingToken(getBookingToken(eventId));
    return onBookingChange(() => setBookingToken(getBookingToken(eventId)));
  }, [eventId]);

  const headers = useCallback(() => ({
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(bookingToken ? { "X-Booking-Token": bookingToken } : {}),
    },
  }), [token, bookingToken]);

  useEffect(() => {
    let alive = true;
    axios.get(`${API}/events/${encodeURIComponent(eventId)}/games`, headers())
      .then((r) => { if (alive) setData(r.data); })
      .catch(() => { if (alive) setData({ pledges: [], can_pledge: false, me: {}, error: true }); });
    return () => { alive = false; };
  }, [eventId, headers]);

  const act = async (fn, okMessage) => {
    setBusy(true);
    try {
      const r = await fn();
      setData(r.data);
      if (okMessage) toast.success(okMessage);
      return true;
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Non siamo riusciti a salvarlo. Riprova.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  const base = `${API}/events/${encodeURIComponent(eventId)}/games`;
  const pick = (body) => act(
    () => axios.post(base, { ...body, kind: mode }, headers()),
    mode === "bring" ? "Segnato! Grazie, lo diciamo agli altri." : "Richiesta pubblicata: vediamo chi ce l'ha!",
  );
  const like = (p) => act(() => axios.post(`${base}/${p.id}/like`, null, headers()));
  const bring = (p) => act(() => axios.post(`${base}/${p.id}/bring`, null, headers()), `Grande! Porti tu ${nameOf(p)}.`);
  const remove = (p) => act(() => axios.delete(`${base}/${p.id}`, headers()));

  if (!data || data.error) return null;
  const { pledges, can_pledge: canPledge, me = {} } = data;
  if (!canPledge && pledges.length === 0) return null;
  const participant = !!me.participant && canPledge;
  const brought = pledges.filter((p) => p.kind !== "request").sort((a, b) => b.likes - a.likes);
  // "In arrivo" diviso per categoria (la prima "di genere" del gioco); i giochi senza categoria in fondo
  const catTitles = Object.fromEntries((data.categories || []).map((c) => [c.slug, c.title]));
  const groups = [];
  brought.forEach((p) => {
    const key = p.category && catTitles[p.category] ? p.category : "_altri";
    let g = groups.find((x) => x.key === key);
    if (!g) { g = { key, title: key === "_altri" ? "Altri giochi" : catTitles[key], items: [] }; groups.push(g); }
    g.items.push(p);
  });
  const order = (data.categories || []).map((c) => c.slug);
  groups.sort((a, b) => (a.key === "_altri") - (b.key === "_altri") || order.indexOf(a.key) - order.indexOf(b.key));
  const showGroupTitles = groups.length > 1 || (groups[0] && groups[0].key !== "_altri");
  const wanted = pledges.filter((p) => p.kind === "request").sort((a, b) => b.likes - a.likes);
  const here = typeof window !== "undefined" ? window.location.pathname : "/la-trama-e-tratta";

  const Facts = ({ p }) => (p.game && gameFacts(p.game) ? (
    <div className="mt-0.5 flex items-center gap-1 text-xs text-tv-green-deep/65">
      {p.game.players_min || p.game.players_max ? <Users size={11} aria-hidden="true" /> : <Clock size={11} aria-hidden="true" />}
      {gameFacts(p.game)}
    </div>
  ) : null);

  const Title = ({ p }) => (
    <div className="text-sm font-bold text-tv-green-deep leading-tight truncate">
      {p.game ? (
        <Link to={gamePath(p.game.slug)} className="hover:underline underline-offset-2">{p.game.title}</Link>
      ) : nameOf(p)}
    </div>
  );

  const RemoveButton = ({ p }) => (p.mine && canPledge ? (
    <button
      type="button"
      disabled={busy}
      onClick={() => remove(p)}
      aria-label={`Togli ${nameOf(p)}`}
      className="p-1.5 rounded-full text-tv-green-deep/60 hover:text-tv-bordeaux hover:bg-tv-bordeaux/10 disabled:opacity-40"
    >
      <X size={15} aria-hidden="true" />
    </button>
  ) : null);

  return (
    <section id="porto-io" className={`scroll-mt-32 rounded-[2rem] bg-white border border-tv-green-deep/10 p-6 md:p-7 ${className}`} aria-label="Giochi della serata" data-testid="game-pledges">
      <div className="flex items-center gap-2 flex-wrap">
        <Dices size={18} aria-hidden="true" className="text-tv-orange" />
        <h3 className="font-display font-black text-xl text-tv-green-deep">{title}</h3>
        {participant && me.name && (
          <span className="ml-auto text-xs font-bold px-2.5 py-1 rounded-full bg-tv-orange/20 text-tv-green-deep">Sei prenotato/a, {me.name}</span>
        )}
      </div>

      {/* Giochi che arrivano */}
      <div className="mt-5">
        <div className="text-[11px] font-black uppercase tracking-widest text-tv-green-deep/60">In arrivo{brought.length ? ` · ${brought.length}` : ""}</div>
        {brought.length > 0 ? (
          <div className="mt-2.5 space-y-4">
            {groups.map((g) => (
              <div key={g.key}>
                {showGroupTitles && <div className="mb-2 text-xs font-bold text-tv-orange">{g.title}</div>}
                <ul className="grid sm:grid-cols-2 gap-3">
                {g.items.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 rounded-2xl bg-tv-green-deep/[0.035] p-2.5 pr-3">
                    <Cover game={p.game} />
                    <div className="min-w-0 flex-1">
                      <Title p={p} />
                      <Facts p={p} />
                      <div className="mt-0.5 text-xs text-tv-green-deep/75 truncate">
                        {p.mine ? <strong className="text-tv-orange">Lo porti tu</strong> : p.by ? <>Lo porta {p.by}</> : "Lo porta un partecipante"}
                        {p.requested_by && <span className="text-tv-green-deep/55"> · chiesto da {p.requested_by}</span>}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <RemoveButton p={p} />
                      <LikeButton pledge={p} canLike={participant && !p.mine} busy={busy} onToggle={() => like(p)} />
                    </div>
                  </li>
            ))}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-sm text-tv-green-deep/75">Ancora nessun gioco segnato{participant ? ": inizia tu!" : "."}</p>
        )}
      </div>

      {/* Giochi cercati */}
      {wanted.length > 0 && (
        <div className="mt-6">
          <div className="text-[11px] font-black uppercase tracking-widest text-tv-green-deep/60">Cercasi · qualcuno li ha?</div>
          <ul className="mt-2.5 grid sm:grid-cols-2 gap-3">
            {wanted.map((p) => (
              <li key={p.id} className="flex items-center gap-3 rounded-2xl border border-dashed border-tv-orange/60 bg-tv-orange/[0.07] p-2.5 pr-3">
                <Cover game={p.game} />
                <div className="min-w-0 flex-1">
                  <Title p={p} />
                  <div className="mt-0.5 text-xs text-tv-green-deep/75 truncate">
                    {p.mine ? <strong className="text-tv-orange">L'hai chiesto tu</strong> : p.by ? <>Lo cerca {p.by}</> : "Lo cerca un partecipante"}
                  </div>
                  {participant && !p.mine && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => bring(p)}
                      className="mt-1.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-tv-green-deep text-tv-cream hover:bg-tv-green-deep/85 disabled:opacity-50"
                    >
                      <PackageCheck size={12} aria-hidden="true" /> Lo porto io
                    </button>
                  )}
                </div>
                <div className="flex flex-col items-end gap-1.5 shrink-0">
                  <RemoveButton p={p} />
                  <LikeButton pledge={p} canLike={participant && !p.mine} busy={busy} onToggle={() => like(p)} request />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Cosa può fare chi guarda */}
      {canPledge && (
        <div className="mt-6 pt-5 border-t border-tv-green-deep/10">
          {participant ? (
            <>
              <div role="radiogroup" aria-label="Cosa vuoi fare" className="inline-flex p-1 rounded-full bg-tv-green-deep/[0.06] mb-3">
                {[
                  ["bring", "Porto un gioco", Dices],
                  ["request", "Cerco un gioco", HandHelping],
                ].map(([value, text, Icon]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={mode === value}
                    onClick={() => setMode(value)}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-bold transition-colors ${
                      mode === value ? "bg-white text-tv-green-deep shadow-sm" : "text-tv-green-deep/65 hover:text-tv-green-deep"
                    }`}
                  >
                    <Icon size={14} aria-hidden="true" /> {text}
                  </button>
                ))}
              </div>
              <p className="mb-2.5 text-xs text-tv-green-deep/65">
                {mode === "bring"
                  ? "Cerca il gioco che hai e aggiungilo: gli altri potranno mettere mi piace."
                  : "Ti piacerebbe giocare a qualcosa? Chiedilo: chi ce l'ha può rispondere «Lo porto io»."}
              </p>
              <GamePicker
                onPick={pick}
                busy={busy}
                label={mode === "bring" ? "Che gioco porti?" : "Che gioco cerchi?"}
                placeholder={mode === "bring" ? "Che gioco porti? Catan, Dixit, Uno…" : "Che gioco cerchi? Wingspan, Azul…"}
              />
            </>
          ) : (
            <div className="text-sm text-tv-green-deep/80 space-y-1.5">
              <p>
                <strong className="text-tv-green-deep">Partecipi alla serata?</strong> Da prenotato puoi dire che gioco porti,
                chiederne uno agli altri e mettere mi piace ai giochi in arrivo.
              </p>
              <p className="text-tv-green-deep/70">
                {bookingHref && (
                  <>
                    <a href={bookingHref} className="font-bold text-tv-green-deep underline underline-offset-4">Prenotati</a>
                    {" · "}
                  </>
                )}
                Già prenotato? Apri il link «La tua serata» nella mail di conferma
                {!user && (
                  <>
                    {" "}oppure{" "}
                    <Link to={`/login?next=${encodeURIComponent(here)}`} className="font-bold text-tv-green-deep underline underline-offset-4">accedi</Link>
                    {" "}con l'email della prenotazione
                  </>
                )}
                .
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
};

export default GamePledges;
