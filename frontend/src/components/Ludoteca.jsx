import React, { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Dices, Search, X } from "lucide-react";
import Navbar from "./Navbar";
import Footer from "./Footer";
import { GameCard } from "./GameBits";
import ArrowRow from "./ArrowRow";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const PAGE = 48;

const PLAYERS = [["", "Quanti siete?"], ["2", "In 2"], ["3", "In 3"], ["4", "In 4"], ["5", "In 5"], ["6", "In 6"], ["8", "In 8 o più"]];
const TIMES = [["", "Qualsiasi durata"], ["short", "Fino a 30 min"], ["medium", "30–60 min"], ["long", "Oltre un'ora"]];

const chip = (active) =>
  `shrink-0 px-3.5 py-1.5 rounded-full text-sm font-semibold border transition-colors ${
    active ? "bg-tv-green-deep text-tv-cream border-tv-green-deep" : "bg-white text-tv-green-deep border-tv-green-deep/15 hover:border-tv-green-deep/40"
  }`;

// Una fila orizzontale della ludoteca: si scorre col dito o con la rotella, "Vedi tutti" apre la categoria
const Row = ({ row, onOpen }) => (
  <section className="mt-10" aria-labelledby={`row-${row.slug}`}>
    <div className="flex items-end justify-between gap-4 mb-3">
      <h2 id={`row-${row.slug}`} className="font-display font-black text-xl md:text-2xl text-tv-green-deep">
        {row.title} <span className="text-sm font-sans font-bold text-tv-green-deep/50">{row.total}</span>
      </h2>
      {row.slug !== "recensiti" && row.total > row.games.length && (
        <button type="button" onClick={() => onOpen(row.slug)} className="shrink-0 inline-flex items-center gap-1 text-sm font-bold text-tv-green-deep hover:text-tv-orange">
          Vedi tutti <ArrowRight size={14} aria-hidden="true" />
        </button>
      )}
    </div>
    <ArrowRow label={row.title} className="-mx-6 md:mx-0" listClassName="gap-3 pb-2 px-6 md:px-0">
      {row.games.map((g) => (
        <li key={g.slug} className="snap-start shrink-0 w-[44%] sm:w-[30%] md:w-[19%] lg:w-[15.5%] flex">
          <GameCard game={g} className="w-full" />
        </li>
      ))}
    </ArrowRow>
  </section>
);

export const Ludoteca = () => {
  const [params, setParams] = useSearchParams();
  const category = params.get("categoria") || "";
  const players = params.get("giocatori") || "";
  const time = params.get("durata") || "";
  const q = params.get("q") || "";
  const [text, setText] = useState(q);
  const [rows, setRows] = useState(null);
  const [list, setList] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const filtering = !!(category || players || time || q);

  useEffect(() => { window.scrollTo(0, 0); }, []);
  useEffect(() => {
    axios.get(`${API}/boardgames/rows`).then((r) => setRows(r.data)).catch(() => setRows({ rows: [], categories: [], total: 0 }));
  }, []);

  // Filtri nell'indirizzo: si possono condividere e il tasto Indietro funziona
  const setFilter = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    setParams(next, { replace: key === "q" });
  };
  useEffect(() => {
    const t = setTimeout(() => { if (text.trim() !== q) setFilter("q", text.trim()); }, 300);
    return () => clearTimeout(t);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!filtering) { setList(null); return undefined; }
    let alive = true;
    setList(null);
    axios.get(`${API}/boardgames`, { params: { category: category || undefined, players: players || undefined, time: time || undefined, q: q || undefined, limit: PAGE } })
      .then((r) => { if (alive) setList(r.data); })
      .catch(() => { if (alive) setList({ total: 0, games: [] }); });
    return () => { alive = false; };
  }, [category, players, time, q, filtering]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const r = await axios.get(`${API}/boardgames`, { params: { category: category || undefined, players: players || undefined, time: time || undefined, q: q || undefined, limit: PAGE, offset: list.games.length } });
      setList((l) => ({ total: r.data.total, games: [...l.games, ...r.data.games] }));
    } finally {
      setLoadingMore(false);
    }
  };

  const categories = useMemo(() => rows?.categories || [], [rows]);
  const categoryTitle = categories.find((c) => c.slug === category)?.title;

  return (
    <div className="App bg-tv-cream min-h-screen">
      <Navbar />
      <main id="main" className="pt-32 pb-20 md:pt-40">
        <div className="mx-auto max-w-7xl px-6 md:px-10">
          <Link to="/la-trama-e-tratta" className="inline-flex items-center gap-2 text-sm font-bold text-tv-green-deep/75 hover:text-tv-green-deep mb-6">
            <ArrowLeft size={16} aria-hidden="true" /> La Trama è Tratta
          </Link>
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-tv-orange text-tv-green-deep text-xs font-bold uppercase tracking-wider mb-5">
                <Dices size={13} aria-hidden="true" /> Ludoteca
              </div>
              <h1 className="font-display font-black text-4xl md:text-6xl leading-[0.95] text-tv-green-deep">
                {rows ? `${rows.total} giochi` : "I giochi"} <span className="italic font-light text-tv-orange">da scoprire</span>
              </h1>
              <p className="mt-4 max-w-xl text-tv-green-deep/75">
                Cerca un gioco, guarda per quanti è e quanto dura, leggi cosa ne pensa chi l'ha provato alle nostre serate e
                lascia la tua recensione.
              </p>
            </div>
          </div>

          {/* Ricerca e filtri */}
          <div className="mt-8 space-y-3">
            <div className="relative max-w-xl">
              <Search size={17} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-tv-green-deep/50" />
              <label htmlFor="ludo-q" className="sr-only">Cerca un gioco</label>
              <input
                id="ludo-q"
                type="search"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Cerca un gioco: Catan, Dixit, Uno…"
                className="w-full pl-11 pr-4 py-3 rounded-full bg-white border border-tv-green-deep/15 text-tv-green-deep placeholder:text-tv-green-deep/45 focus:outline-none focus:ring-2 focus:ring-tv-orange"
              />
            </div>
            <ArrowRow label="Categoria" size="sm" className="-mx-6 md:mx-0" listClassName="gap-2 py-0.5 px-6 md:px-0">
              <li className="shrink-0"><button type="button" className={chip(!category)} aria-pressed={!category} onClick={() => setFilter("categoria", "")}>Tutte</button></li>
              {categories.map((c) => (
                <li key={c.slug} className="shrink-0">
                  <button type="button" className={chip(category === c.slug)} aria-pressed={category === c.slug} onClick={() => setFilter("categoria", category === c.slug ? "" : c.slug)}>
                    {c.title}
                  </button>
                </li>
              ))}
            </ArrowRow>
            <div className="flex flex-wrap gap-2">
              <label className="sr-only" htmlFor="ludo-players">Numero di giocatori</label>
              <select id="ludo-players" value={players} onChange={(e) => setFilter("giocatori", e.target.value)} className="px-4 py-2 rounded-full bg-white border border-tv-green-deep/15 text-sm font-semibold text-tv-green-deep">
                {PLAYERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              <label className="sr-only" htmlFor="ludo-time">Durata</label>
              <select id="ludo-time" value={time} onChange={(e) => setFilter("durata", e.target.value)} className="px-4 py-2 rounded-full bg-white border border-tv-green-deep/15 text-sm font-semibold text-tv-green-deep">
                {TIMES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
              {filtering && (
                <button type="button" onClick={() => { setText(""); setParams(new URLSearchParams()); }} className="inline-flex items-center gap-1 px-4 py-2 rounded-full text-sm font-bold text-tv-bordeaux hover:bg-tv-bordeaux/10">
                  <X size={14} aria-hidden="true" /> Togli i filtri
                </button>
              )}
            </div>
          </div>

          {/* Risultati filtrati oppure file per categoria */}
          {filtering ? (
            <section className="mt-8" aria-live="polite">
              <h2 className="font-display font-black text-2xl text-tv-green-deep">
                {list ? `${list.total} ${list.total === 1 ? "gioco" : "giochi"}` : "Cerco…"}
                {categoryTitle && <span className="text-tv-green-deep/60"> · {categoryTitle}</span>}
              </h2>
              {list && list.games.length === 0 && (
                <p className="mt-3 text-tv-green-deep/75">Nessun gioco con questi filtri. Prova a toglierne qualcuno.</p>
              )}
              {list && list.games.length > 0 && (
                <ul className="mt-5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3" role="list">
                  {list.games.map((g) => <li key={g.slug} className="flex"><GameCard game={g} className="w-full" /></li>)}
                </ul>
              )}
              {list && list.games.length < list.total && (
                <div className="mt-6 text-center">
                  <button type="button" disabled={loadingMore} onClick={loadMore} className="px-6 py-3 rounded-full font-bold text-sm bg-white text-tv-green-deep border border-tv-green-deep/15 hover:bg-tv-sky/30 disabled:opacity-50">
                    {loadingMore ? "Carico…" : `Mostra altri (${list.total - list.games.length})`}
                  </button>
                </div>
              )}
            </section>
          ) : rows === null ? (
            <div className="mt-10 grid grid-cols-2 md:grid-cols-6 gap-3" aria-hidden="true">
              {Array.from({ length: 6 }).map((_, i) => <div key={i} className="aspect-[3/4] rounded-2xl bg-tv-green-deep/[0.06] animate-pulse" />)}
            </div>
          ) : (
            rows.rows.map((row) => <Row key={row.slug} row={row} onOpen={(slug) => setFilter("categoria", slug)} />)
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default Ludoteca;
