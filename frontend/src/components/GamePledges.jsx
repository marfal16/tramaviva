import React, { useEffect, useId, useRef, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Dices, Plus, Search, Users, Clock, X, Loader2 } from "lucide-react";
import { useAuth } from "../context/AuthContext";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

const range = (a, b, unit = "") => (a && b && a !== b ? `${a}–${b}${unit}` : a || b ? `${a || b}${unit}` : "");
const gameFacts = (g) =>
  [g.players_min || g.players_max ? `${range(g.players_min, g.players_max)} giocatori` : "", range(g.playtime_min, g.playtime_max, " min")]
    .filter(Boolean)
    .join(" · ");

const Cover = ({ game, size = "w-10 h-14" }) =>
  game?.cover_cdn ? (
    <img src={game.cover_cdn} alt="" loading="lazy" className={`${size} object-cover rounded-lg shrink-0 bg-tv-green-deep/10`} />
  ) : (
    <span className={`${size} rounded-lg shrink-0 bg-tv-orange/25 flex items-center justify-center`} aria-hidden="true">
      <Dices size={16} className="text-tv-green-deep/70" />
    </span>
  );

// Ricerca nel catalogo: mentre si scrive compaiono i giochi; se non c'è, si aggiunge il nome a mano.
const GamePicker = ({ onPick, busy }) => {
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
      <label htmlFor={`${listId}-input`} className="text-sm font-bold text-tv-green-deep">Che gioco porti?</label>
      <div className="mt-2 relative">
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
          placeholder="Scrivi il nome: Catan, Dixit, Uno…"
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

// "Porto io": i giochi che i soci porteranno a una serata della categoria Giochi
export const GamePledges = ({ eventId, title = "Giochi in arrivo", className = "" }) => {
  const { user, token } = useAuth();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const auth = token ? { headers: { Authorization: `Bearer ${token}` } } : {};

  useEffect(() => {
    let alive = true;
    axios.get(`${API}/events/${encodeURIComponent(eventId)}/games`, auth)
      .then((r) => { if (alive) setData(r.data); })
      .catch(() => { if (alive) setData({ pledges: [], can_pledge: false, error: true }); });
    return () => { alive = false; };
  }, [eventId, token]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = async (body) => {
    setBusy(true);
    try {
      const r = await axios.post(`${API}/events/${encodeURIComponent(eventId)}/games`, body, auth);
      setData(r.data);
      toast.success("Segnato! Grazie, lo diciamo agli altri.");
      return true;
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Non siamo riusciti a salvarlo. Riprova.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const remove = async (pledge) => {
    setBusy(true);
    try {
      const r = await axios.delete(`${API}/events/${encodeURIComponent(eventId)}/games/${pledge.id}`, auth);
      setData(r.data);
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Non siamo riusciti a toglierlo. Riprova.");
    } finally {
      setBusy(false);
    }
  };

  if (!data || data.error) return null;
  const { pledges, can_pledge: canPledge } = data;
  if (!canPledge && pledges.length === 0) return null;
  const here = typeof window !== "undefined" ? window.location.pathname : "/la-trama-e-tratta";

  return (
    <section className={`rounded-[2rem] bg-white border border-tv-green-deep/10 p-6 md:p-7 ${className}`} aria-label="Giochi che portano i soci" data-testid="game-pledges">
      <div className="flex items-center gap-2">
        <Dices size={18} aria-hidden="true" className="text-tv-orange" />
        <h3 className="font-display font-black text-xl text-tv-green-deep">{title}</h3>
        {pledges.length > 0 && (
          <span className="ml-auto text-xs font-bold text-tv-green-deep/60">{pledges.length} {pledges.length === 1 ? "gioco" : "giochi"}</span>
        )}
      </div>

      {pledges.length > 0 ? (
        <ul className="mt-4 grid sm:grid-cols-2 gap-3">
          {pledges.map((p) => (
            <li key={p.id} className="flex items-center gap-3 rounded-2xl bg-tv-green-deep/[0.035] p-2.5 pr-3">
              <Cover game={p.game} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold text-tv-green-deep leading-tight truncate">
                  {p.game?.tramaroll_url ? (
                    <a href={p.game.tramaroll_url} target="_blank" rel="noopener noreferrer" className="hover:underline underline-offset-2">
                      {p.game.title}<span className="sr-only"> (scheda su TramaRoll, si apre in una nuova scheda)</span>
                    </a>
                  ) : (p.game?.title || p.free_name)}
                </div>
                {p.game && gameFacts(p.game) && (
                  <div className="mt-0.5 flex items-center gap-1 text-xs text-tv-green-deep/65">
                    {p.game.players_min || p.game.players_max ? <Users size={11} aria-hidden="true" /> : <Clock size={11} aria-hidden="true" />}
                    {gameFacts(p.game)}
                  </div>
                )}
                <div className="mt-0.5 text-xs text-tv-green-deep/75">
                  {p.mine ? <strong className="text-tv-orange">Lo porti tu</strong> : p.by ? <>Lo porta {p.by}</> : "Lo porta un socio"}
                </div>
              </div>
              {p.mine && canPledge && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => remove(p)}
                  aria-label={`Togli ${p.game?.title || p.free_name}`}
                  className="p-2 rounded-full text-tv-green-deep/60 hover:text-tv-bordeaux hover:bg-tv-bordeaux/10 disabled:opacity-40"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-tv-green-deep/75">Ancora nessun gioco segnato: inizia tu!</p>
      )}

      {canPledge && (
        <div className="mt-5 pt-5 border-t border-tv-green-deep/10">
          {user ? (
            <GamePicker onPick={pick} busy={busy} />
          ) : (
            <p className="text-sm text-tv-green-deep/80">
              Hai un gioco da portare?{" "}
              <Link to={`/login?next=${encodeURIComponent(here)}`} className="font-bold text-tv-green-deep underline underline-offset-4">
                Accedi
              </Link>{" "}
              e scegli dall'elenco: così gli altri sanno cosa troveranno.
            </p>
          )}
        </div>
      )}
    </section>
  );
};

export default GamePledges;
