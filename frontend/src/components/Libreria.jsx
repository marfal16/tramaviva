import React, { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, BookOpen, Library, Search, ThumbsUp, X } from "lucide-react";
import Navbar from "./Navbar";
import Footer from "./Footer";
import ArrowRow from "./ArrowRow";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

const fmtMonth = (ym) => {
  if (!ym) return "";
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("it-IT", { month: "long", year: "numeric" });
};
const norm = (s) => (s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();

const chip = (active) => `shrink-0 px-3.5 py-1.5 rounded-full text-sm font-semibold border transition-colors ${
  active ? "bg-tv-green-deep text-tv-cream border-tv-green-deep" : "bg-white text-tv-green-deep border-tv-green-deep/15 hover:border-tv-green-deep/40"}`;

const Cover = ({ b }) => (
  <div className="relative aspect-[2/3] bg-tv-orange/10 overflow-hidden">
    {b.cover_url ? (
      <img src={b.cover_url} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" />
    ) : (
      <div className="w-full h-full flex items-center justify-center" aria-hidden="true"><BookOpen size={34} className="text-tv-green-deep/40" /></div>
    )}
    {b.book_id && (
      <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-tv-green-deep text-tv-cream">
        {b.status === "concluso" ? "Letto" : b.status === "prossimamente" ? "Prossimo" : "In lettura"}
      </span>
    )}
  </div>
);

// I libri letti dal club hanno la loro pagina; gli altri aprono una scheda con trama e quando sono stati proposti
const BookCard = ({ b, onOpen }) => {
  const cls = "group w-full flex flex-col text-left rounded-2xl bg-white border border-tv-green-deep/10 overflow-hidden hover:-translate-y-0.5 hover:shadow-[0_10px_28px_-14px_rgba(5,47,23,0.35)] transition-all";
  const body = (
    <>
      <Cover b={b} />
      <div className="p-3">
        <div className="text-sm font-bold text-tv-green-deep leading-tight line-clamp-2">{b.title}</div>
        {b.author && <div className="mt-0.5 text-[11px] text-tv-green-deep/65 truncate">{b.author}</div>}
        {b.times_proposed > 0 && (
          <div className="mt-1 text-[11px] text-tv-green-deep/55">Proposto {b.times_proposed} {b.times_proposed === 1 ? "volta" : "volte"}</div>
        )}
      </div>
    </>
  );
  return b.book_id
    ? <Link to={`/club-del-libro/${b.book_id}`} className={cls}>{body}</Link>
    : <button type="button" onClick={() => onOpen(b)} className={cls}>{body}</button>;
};

const Row = ({ row, onOpen, onAll }) => (
  <section className="mt-10" aria-labelledby={`row-${row.slug}`}>
    <div className="flex items-end justify-between gap-4 mb-3">
      <h2 id={`row-${row.slug}`} className="font-display font-black text-xl md:text-2xl text-tv-green-deep">
        {row.title} <span className="text-sm font-sans font-bold text-tv-green-deep/50">{row.total}</span>
      </h2>
      {row.genre && row.total > 6 && (
        <button type="button" onClick={() => onAll(row.genre)} className="shrink-0 inline-flex items-center gap-1 text-sm font-bold text-tv-green-deep hover:text-tv-orange">
          Vedi tutti <ArrowRight size={14} aria-hidden="true" />
        </button>
      )}
    </div>
    <ArrowRow label={row.title} className="-mx-6 md:mx-0" listClassName="gap-3 pb-2 px-6 md:px-0">
      {row.books.map((b) => (
        <li key={b.key} className="snap-start shrink-0 w-[44%] sm:w-[30%] md:w-[19%] lg:w-[15.5%] flex">
          <BookCard b={b} onOpen={onOpen} />
        </li>
      ))}
    </ArrowRow>
  </section>
);

const BookSheet = ({ b, onClose }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-tv-green-deep/50 p-4" onClick={onClose}>
    <div className="bg-tv-cream rounded-[2rem] w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl" onClick={(e) => e.stopPropagation()}>
      <div className="flex justify-end p-3">
        <button type="button" onClick={onClose} aria-label="Chiudi" className="p-2 rounded-full hover:bg-tv-green-deep/10"><X size={18} aria-hidden="true" /></button>
      </div>
      <div className="px-6 pb-8 grid sm:grid-cols-[160px_1fr] gap-6">
        {b.cover_url
          ? <img src={b.cover_url} alt="" className="w-40 aspect-[2/3] object-cover rounded-2xl shadow-lg" />
          : <div className="w-40 aspect-[2/3] rounded-2xl bg-tv-orange/10 flex items-center justify-center" aria-hidden="true"><BookOpen size={40} className="text-tv-green-deep/40" /></div>}
        <div>
          {b.genre && <span className="inline-block px-3 py-1 rounded-full text-xs font-bold bg-tv-orange/20 text-tv-green-deep">{b.genre}</span>}
          <h2 className="mt-3 font-display font-black text-3xl leading-tight text-tv-green-deep">{b.title}</h2>
          {b.author && <div className="mt-1 font-semibold text-tv-green-deep/70">{b.author}</div>}
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-tv-green-deep/70">
            <span>Proposto {b.times_proposed} {b.times_proposed === 1 ? "volta" : "volte"}</span>
            {b.votes > 0 && <span className="inline-flex items-center gap-1"><ThumbsUp size={13} aria-hidden="true" /> {b.votes} {b.votes === 1 ? "voto" : "voti"}</span>}
          </div>
          {b.months?.length > 0 && (
            <p className="mt-1 text-sm text-tv-green-deep/60">Nelle proposte di {[...b.months].sort().map(fmtMonth).join(", ")}</p>
          )}
          {b.description && <p className="mt-4 text-tv-green-deep/85 leading-relaxed whitespace-pre-line">{b.description}</p>}
          <Link to="/club-del-libro" className="mt-6 inline-flex items-center gap-2 text-sm font-bold text-tv-green-deep underline underline-offset-4">
            Riproponilo nel voto del mese <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </div>
  </div>
);

// Libreria del Club del Libro: tutti i libri proposti finora e quelli letti insieme, una fila per ogni genere
export const Libreria = () => {
  const [params, setParams] = useSearchParams();
  const genre = params.get("genere") || "";
  const q = params.get("q") || "";
  const [text, setText] = useState(q);
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(null);

  useEffect(() => { window.scrollTo(0, 0); }, []);
  useEffect(() => {
    axios.get(`${API}/bookshelf/rows`).then((r) => setData(r.data)).catch(() => setData({ rows: [], total: 0, read: 0 }));
  }, []);
  const setFilter = (k, v) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    setParams(next, { replace: k === "q" });
  };
  useEffect(() => {
    const t = setTimeout(() => { if (text.trim() !== q) setFilter("q", text.trim()); }, 250);
    return () => clearTimeout(t);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtering = !!(genre || q);
  const genres = useMemo(() => (data?.rows || []).filter((r) => r.genre).map((r) => ({ name: r.genre, total: r.total }))
    .sort((a, b) => a.name.localeCompare(b.name, "it")), [data]);
  const found = useMemo(() => {
    if (!data || !filtering) return [];
    const needle = norm(q);
    return data.rows.filter((r) => !genre || r.genre === genre).flatMap((r) => r.books)
      .filter((b) => !needle || norm(`${b.title} ${b.author}`).includes(needle));
  }, [data, filtering, genre, q]);

  return (
    <div className="App bg-tv-cream min-h-screen">
      <Navbar />
      <main id="main" className="pt-32 pb-20 md:pt-40">
        <div className="mx-auto max-w-7xl px-6 md:px-10">
          <Link to="/club-del-libro" className="inline-flex items-center gap-2 text-sm font-bold text-tv-green-deep/75 hover:text-tv-green-deep mb-6">
            <ArrowLeft size={16} aria-hidden="true" /> Club del Libro
          </Link>
          <div>
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-tv-orange text-tv-green-deep text-xs font-bold uppercase tracking-wider mb-5">
              <Library size={13} aria-hidden="true" /> Libreria
            </div>
          </div>
          <h1 className="font-display font-black text-4xl md:text-6xl leading-[0.95] text-tv-green-deep">
            {data ? `${data.total} libri` : "I libri"} <span className="italic font-light text-tv-orange">proposti dai soci</span>
          </h1>
          <p className="mt-4 max-w-2xl text-tv-green-deep/75">
            Tutti i libri proposti finora nel Club del Libro e quelli che abbiamo letto insieme, divisi per genere.
            Tocca un libro per leggerne la trama.
          </p>

          <div className="mt-8 space-y-3">
            <div className="relative max-w-xl">
              <Search size={17} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-tv-green-deep/50" />
              <label htmlFor="libreria-q" className="sr-only">Cerca un libro</label>
              <input id="libreria-q" type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Cerca un titolo o un autore…"
                className="w-full pl-11 pr-4 py-3 rounded-full bg-white border border-tv-green-deep/15 text-tv-green-deep placeholder:text-tv-green-deep/45 focus:outline-none focus:ring-2 focus:ring-tv-orange" />
            </div>
            {genres.length > 0 && (
              <ArrowRow label="Genere" size="sm" className="-mx-6 md:mx-0" listClassName="gap-2 py-0.5 px-6 md:px-0">
                <li className="shrink-0"><button type="button" className={chip(!genre)} aria-pressed={!genre} onClick={() => setFilter("genere", "")}>Tutti i generi</button></li>
                {genres.map((g) => (
                  <li key={g.name} className="shrink-0">
                    <button type="button" className={chip(genre === g.name)} aria-pressed={genre === g.name} onClick={() => setFilter("genere", genre === g.name ? "" : g.name)}>
                      {g.name} <span className="opacity-60">{g.total}</span>
                    </button>
                  </li>
                ))}
              </ArrowRow>
            )}
            {filtering && (
              <button type="button" onClick={() => { setText(""); setParams(new URLSearchParams()); }} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-sm font-bold text-tv-bordeaux hover:bg-tv-bordeaux/10">
                <X size={14} aria-hidden="true" /> Togli i filtri
              </button>
            )}
          </div>

          {data === null ? (
            <div className="mt-10 grid grid-cols-2 md:grid-cols-6 gap-3" aria-hidden="true">
              {Array.from({ length: 6 }).map((_, i) => <div key={i} className="aspect-[2/3] rounded-2xl bg-tv-green-deep/[0.06] animate-pulse" />)}
            </div>
          ) : filtering ? (
            <section className="mt-8" aria-live="polite">
              <h2 className="font-display font-black text-2xl text-tv-green-deep">
                {found.length} {found.length === 1 ? "libro" : "libri"}{genre && <span className="text-tv-green-deep/60"> · {genre}</span>}
              </h2>
              {found.length === 0
                ? <p className="mt-3 text-tv-green-deep/75">Nessun libro con questi filtri.</p>
                : (
                  <ul className="mt-5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3" role="list">
                    {found.map((b) => <li key={b.key} className="flex"><BookCard b={b} onOpen={setOpen} /></li>)}
                  </ul>
                )}
            </section>
          ) : data.rows.length === 0 ? (
            <p className="mt-8 text-tv-green-deep/75">Ancora nessun libro proposto.</p>
          ) : (
            data.rows.map((row) => <Row key={row.slug} row={row} onOpen={setOpen} onAll={(g) => setFilter("genere", g)} />)
          )}
        </div>
      </main>
      <Footer />
      {open && <BookSheet b={open} onClose={() => setOpen(null)} />}
    </div>
  );
};

export default Libreria;
