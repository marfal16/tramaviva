import React, { useEffect, useState } from "react";
import axios from "axios";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, CalendarDays, Clapperboard, ExternalLink, Film, Search, Star, Users, X } from "lucide-react";
import Navbar from "./Navbar";
import Footer from "./Footer";
import { moviePath } from "./MoviePicks";
import ArrowRow from "./ArrowRow";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const PAGE = 48;
const fmtMonth = (ym) => {
  if (!ym) return "";
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("it-IT", { month: "long", year: "numeric" });
};
const fmtDate = (iso) => new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" });

const Shell = ({ children }) => (
  <div className="App bg-tv-cream min-h-screen">
    <Navbar />
    <main id="main" className="pt-32 pb-20 md:pt-40"><div className="mx-auto max-w-7xl px-6 md:px-10">{children}</div></main>
    <Footer />
  </div>
);

const MovieCard = ({ m, showGenre = false }) => (
  <Link to={moviePath(m.slug)} className="group w-full flex flex-col rounded-2xl bg-white border border-tv-green-deep/10 overflow-hidden hover:-translate-y-0.5 hover:shadow-[0_10px_28px_-14px_rgba(5,47,23,0.35)] transition-all">
    <div className="relative aspect-[2/3] bg-tv-sky/20 overflow-hidden">
      {m.cover_url ? (
        <img src={m.cover_url} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" />
      ) : (
        <div className="w-full h-full flex items-center justify-center" aria-hidden="true"><Film size={34} className="text-tv-green-deep/40" /></div>
      )}
      {m.watched && <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-tv-green-deep text-tv-cream">Visto</span>}
      {m.status === "provisional" && <span className="absolute top-2 right-2 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-tv-sky text-tv-green-deep">Nuovo</span>}
    </div>
    <div className="p-3">
      <div className="text-sm font-bold text-tv-green-deep leading-tight line-clamp-2">{m.title}</div>
      <div className="mt-0.5 text-[11px] text-tv-green-deep/65 truncate">{[m.director, m.year].filter(Boolean).join(" · ")}</div>
      {showGenre && m.genre && <div className="mt-1 inline-block px-2 py-0.5 rounded-full text-[10px] font-bold bg-tv-sky/30 text-tv-green-deep">{m.genre}</div>}
      {m.proposals_count > 0 && <div className="mt-1 text-[11px] text-tv-green-deep/55">Proposto {m.proposals_count} {m.proposals_count === 1 ? "volta" : "volte"}</div>}
    </div>
  </Link>
);

const chip = (active) => `shrink-0 px-3.5 py-1.5 rounded-full text-sm font-semibold border transition-colors ${
  active ? "bg-tv-green-deep text-tv-cream border-tv-green-deep" : "bg-white text-tv-green-deep border-tv-green-deep/15 hover:border-tv-green-deep/40"}`;

// Una fila della cineteca, come nella ludoteca: si scorre col dito o con la rotella, "Vedi tutti" apre il genere
const Row = ({ row, onOpen }) => (
  <section className="mt-10" aria-labelledby={`row-${row.slug}`}>
    <div className="flex items-end justify-between gap-4 mb-3">
      <h2 id={`row-${row.slug}`} className="font-display font-black text-xl md:text-2xl text-tv-green-deep">
        {row.title} <span className="text-sm font-sans font-bold text-tv-green-deep/50">{row.total}</span>
      </h2>
      {(row.genre || row.kind) && row.total > row.movies.length && (
        <button type="button" onClick={() => onOpen(row)} className="shrink-0 inline-flex items-center gap-1 text-sm font-bold text-tv-green-deep hover:text-tv-sky">
          Vedi tutti <ArrowRight size={14} aria-hidden="true" />
        </button>
      )}
    </div>
    <ArrowRow label={row.title} className="-mx-6 md:mx-0" listClassName="gap-3 pb-2 px-6 md:px-0">
      {row.movies.map((m) => (
        <li key={m.slug} className="snap-start shrink-0 w-[44%] sm:w-[30%] md:w-[19%] lg:w-[15.5%] flex">
          <MovieCard m={m} />
        </li>
      ))}
    </ArrowRow>
  </section>
);

// Cineteca: i film visti al Cineforum, quelli proposti dai soci e quelli aggiunti per le serate, divisi per genere
export const Cineteca = () => {
  const [params, setParams] = useSearchParams();
  const kind = params.get("tipo") || "tutti";
  const genre = params.get("genere") || "";
  const q = params.get("q") || "";
  const [text, setText] = useState(q);
  const [data, setData] = useState(null);
  const [rows, setRows] = useState(null);
  const [more, setMore] = useState(false);
  const filtering = !!(genre || q || kind !== "tutti");

  useEffect(() => { window.scrollTo(0, 0); }, []);
  const setFilter = (k, v) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    setParams(next, { replace: k === "q" });
  };
  useEffect(() => {
    const t = setTimeout(() => { if (text.trim() !== q) setFilter("q", text.trim()); }, 300);
    return () => clearTimeout(t);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    axios.get(`${API}/movies/rows`).then((r) => setRows(r.data)).catch(() => setRows({ rows: [], genres: [], total: 0, watched: 0 }));
  }, []);
  // Con un filtro o una ricerca: la griglia dei film che corrispondono; senza, le file per genere
  useEffect(() => {
    if (!filtering) { setData(null); return undefined; }
    let alive = true;
    setData(null);
    axios.get(`${API}/movies`, { params: { kind, genre: genre || undefined, q: q || undefined, limit: PAGE } })
      .then((r) => { if (alive) setData(r.data); }).catch(() => { if (alive) setData({ total: 0, movies: [], genres: [], counts: {} }); });
    return () => { alive = false; };
  }, [kind, genre, q, filtering]);
  const loadMore = async () => {
    setMore(true);
    try {
      const r = await axios.get(`${API}/movies`, { params: { kind, genre: genre || undefined, q: q || undefined, limit: PAGE, offset: data.movies.length } });
      setData((d) => ({ ...r.data, movies: [...d.movies, ...r.data.movies] }));
    } finally { setMore(false); }
  };

  return (
    <Shell>
      <Link to="/cineforum" className="inline-flex items-center gap-2 text-sm font-bold text-tv-green-deep/75 hover:text-tv-green-deep mb-6"><ArrowLeft size={16} aria-hidden="true" /> Cineforum</Link>
      <div>
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-tv-sky text-tv-green-deep text-xs font-bold uppercase tracking-wider mb-5">
          <Clapperboard size={13} aria-hidden="true" /> Cineteca
        </div>
      </div>
      <h1 className="font-display font-black text-4xl md:text-6xl leading-[0.95] text-tv-green-deep">
        {rows?.total ?? "I"} film <span className="italic font-light text-tv-sky">tra visti e desiderati</span>
      </h1>
      <p className="mt-4 max-w-2xl text-tv-green-deep/75">
        I film che abbiamo guardato insieme e tutti quelli che i soci hanno proposto, divisi per genere. Alla prossima
        serata di cineforum puoi proporne uno da qui, o aggiungerne uno nuovo.
      </p>

      <div className="mt-8 space-y-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Quali film">
          {[["tutti", "Tutti"], ["visti", `Visti al cineforum${rows?.watched ? ` (${rows.watched})` : ""}`], ["proposti", "Proposti dai soci"]].map(([v, l]) => (
            <button key={v} type="button" aria-pressed={kind === v} className={chip(kind === v)} onClick={() => setFilter("tipo", v === "tutti" ? "" : v)}>{l}</button>
          ))}
        </div>
        <div className="relative max-w-xl">
          <Search size={17} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-tv-green-deep/50" />
          <label htmlFor="cine-q" className="sr-only">Cerca un film</label>
          <input id="cine-q" type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Cerca un film o un regista…"
            className="w-full pl-11 pr-4 py-3 rounded-full bg-white border border-tv-green-deep/15 text-tv-green-deep placeholder:text-tv-green-deep/45 focus:outline-none focus:ring-2 focus:ring-tv-sky" />
        </div>
        {rows?.genres?.length > 0 && (
          <ArrowRow label="Genere" size="sm" className="-mx-6 md:mx-0" listClassName="gap-2 py-0.5 px-6 md:px-0">
            <li className="shrink-0"><button type="button" className={chip(!genre)} aria-pressed={!genre} onClick={() => setFilter("genere", "")}>Tutti i generi</button></li>
            {rows.genres.map((g) => (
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

      {!filtering ? (
        rows === null ? (
          <div className="mt-10 grid grid-cols-2 md:grid-cols-6 gap-3" aria-hidden="true">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="aspect-[2/3] rounded-2xl bg-tv-green-deep/[0.06] animate-pulse" />)}</div>
        ) : rows.rows.length === 0 ? (
          <p className="mt-8 text-tv-green-deep/75">Ancora nessun film nella cineteca.</p>
        ) : (
          rows.rows.map((row) => <Row key={row.slug} row={row} onOpen={(r) => setFilter(r.kind ? "tipo" : "genere", r.kind || r.genre)} />)
        )
      ) : (
      <section className="mt-8" aria-live="polite">
        {data === null ? (
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3" aria-hidden="true">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="aspect-[2/3] rounded-2xl bg-tv-green-deep/[0.06] animate-pulse" />)}</div>
        ) : data.movies.length === 0 ? (
          <p className="text-tv-green-deep/75">Nessun film con questi filtri.</p>
        ) : (
          <>
            <h2 className="font-display font-black text-2xl text-tv-green-deep mb-5">
              {data.total} film{genre && <span className="text-tv-green-deep/60"> · {genre}</span>}
            </h2>
            <ul className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3" role="list">
              {data.movies.map((m) => <li key={m.slug} className="flex"><MovieCard m={m} /></li>)}
            </ul>
            {data.movies.length < data.total && (
              <div className="mt-6 text-center">
                <button type="button" disabled={more} onClick={loadMore} className="px-6 py-3 rounded-full font-bold text-sm bg-white text-tv-green-deep border border-tv-green-deep/15 disabled:opacity-50">
                  {more ? "Carico…" : `Mostra altri (${data.total - data.movies.length})`}
                </button>
              </div>
            )}
          </>
        )}
      </section>
      )}
    </Shell>
  );
};

// Scheda del film: dati, quando l'abbiamo visto, in quali serate è stato proposto, recensioni del Cineforum
export const FilmScheda = () => {
  const { slug } = useParams();
  const [m, setM] = useState(undefined);
  const [ReviewForm, setReviewForm] = useState(null);
  const [reload, setReload] = useState(0);

  useEffect(() => { window.scrollTo(0, 0); }, [slug]);
  useEffect(() => {
    let alive = true;
    axios.get(`${API}/movies/${encodeURIComponent(slug)}`).then((r) => { if (alive) setM(r.data); }).catch(() => { if (alive) setM(null); });
    return () => { alive = false; };
  }, [slug, reload]);
  useEffect(() => {
    if (!m?.film_id) return;
    import("./Cineforum").then((mod) => setReviewForm(() => mod.FilmReviewForm)).catch(() => {});
  }, [m?.film_id]);
  useEffect(() => {
    if (!m) return undefined;
    const prev = document.title;
    document.title = `${m.title} — Cineforum Trama Viva`;
    return () => { document.title = prev; };
  }, [m]);

  if (m === undefined) return <Shell><p className="text-tv-green-deep/75">Caricamento…</p></Shell>;
  if (m === null) return <Shell><h1 className="font-display font-black text-4xl text-tv-green-deep">Film non trovato</h1><Link to="/cineforum/cineteca" className="mt-6 inline-block font-bold underline">Torna alla cineteca</Link></Shell>;

  const reviews = m.reviews || [];
  const avg = reviews.length ? reviews.reduce((s, r) => s + (r.rating || 0), 0) / reviews.length : 0;
  return (
    <Shell>
      <Link to="/cineforum/cineteca" className="inline-flex items-center gap-2 text-sm font-bold text-tv-green-deep/75 hover:text-tv-green-deep mb-8"><ArrowLeft size={16} aria-hidden="true" /> Cineteca</Link>
      <section className="grid md:grid-cols-[minmax(0,280px)_1fr] gap-8 md:gap-12 items-start">
        {m.cover_url ? (
          <img src={m.cover_url} alt="" className="w-full max-w-[280px] aspect-[2/3] object-cover rounded-[1.75rem] shadow-[0_18px_40px_-20px_rgba(5,47,23,0.5)]" />
        ) : (
          <div className="w-full max-w-[280px] aspect-[2/3] rounded-[1.75rem] bg-tv-sky/25 flex items-center justify-center" aria-hidden="true"><Film size={48} className="text-tv-green-deep/40" /></div>
        )}
        <div>
          <div className="flex flex-wrap gap-2">
            {m.watched && <span className="px-3 py-1 rounded-full text-xs font-bold bg-tv-green-deep text-tv-cream">Visto al cineforum{m.screening_month ? ` · ${fmtMonth(m.screening_month)}` : ""}</span>}
            {m.status === "provisional" && <span className="px-3 py-1 rounded-full text-xs font-bold bg-tv-sky text-tv-green-deep">Nuovo · aggiunto da un socio</span>}
            {m.genre && <Link to={`/cineforum/cineteca?genere=${encodeURIComponent(m.genre)}`} className="px-3 py-1 rounded-full text-xs font-bold bg-tv-sky/30 text-tv-green-deep">{m.genre}</Link>}
          </div>
          <h1 className="mt-4 font-display font-black text-4xl md:text-6xl leading-[0.95] text-tv-green-deep">{m.title}</h1>
          <div className="mt-2 text-tv-green-deep/65 font-semibold">{[m.director, m.year].filter(Boolean).join(" · ")}</div>
          {reviews.length > 0 && (
            <div className="mt-3 inline-flex items-center gap-1.5 text-sm text-tv-green-deep/75">
              <Star size={14} className="fill-tv-orange text-tv-orange" aria-hidden="true" /> {avg.toFixed(1).replace(".", ",")} · {reviews.length} {reviews.length === 1 ? "recensione" : "recensioni"}
            </div>
          )}
          {m.proposals_count > 0 && <p className="mt-3 inline-flex items-center gap-1.5 text-sm text-tv-green-deep/70"><Users size={14} aria-hidden="true" /> Proposto dai soci {m.proposals_count} {m.proposals_count === 1 ? "volta" : "volte"}</p>}
          {m.description && <p className="mt-5 max-w-2xl text-tv-green-deep/85 leading-relaxed whitespace-pre-line">{m.description}</p>}
          {m.discussion_topics && <p className="mt-4 max-w-2xl text-sm text-tv-green-deep/75"><strong className="text-tv-green-deep">Temi di discussione:</strong> {m.discussion_topics}</p>}
          {m.trailer_url && (
            <a href={m.trailer_url} target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex items-center gap-2 text-sm font-bold text-tv-green-deep underline underline-offset-4">
              Guarda il trailer <ExternalLink size={13} aria-hidden="true" /><span className="sr-only">(si apre in una nuova scheda)</span>
            </a>
          )}
        </div>
      </section>

      {(m.screenings?.length > 0 || m.evenings?.length > 0) && (
        <section className="mt-14" aria-labelledby="film-serate">
          <h2 id="film-serate" className="font-display font-black text-2xl text-tv-green-deep">Alle nostre serate</h2>
          <ul className="mt-4 flex flex-wrap gap-2">
            {[...(m.screenings || []).map((e) => ({ ...e, label: "proiettato" })), ...(m.evenings || []).filter((e) => !(m.screenings || []).some((s) => s.id === e.id)).map((e) => ({ ...e, label: e.movie_winner === m.slug ? "scelto" : "proposto" }))].map((ev) => (
              <li key={ev.id}>
                <Link to={`/eventi/${ev.slug || ev.id}`} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white border border-tv-green-deep/10 text-sm font-semibold text-tv-green-deep hover:bg-tv-sky/20">
                  <CalendarDays size={14} aria-hidden="true" /> {ev.title.trim()} · {fmtDate(ev.date)} <span className="text-tv-green-deep/55">· {ev.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {m.film_id && (
        <section className="mt-14 grid lg:grid-cols-[1fr_minmax(0,400px)] gap-8 items-start" aria-labelledby="film-recensioni">
          <div>
            <h2 id="film-recensioni" className="font-display font-black text-2xl text-tv-green-deep">Recensioni {reviews.length > 0 && <span className="text-tv-green-deep/50 text-lg">({reviews.length})</span>}</h2>
            {reviews.length === 0 ? <p className="mt-3 text-tv-green-deep/75">Ancora nessuna recensione.</p> : (
              <ul className="mt-4 space-y-3">
                {reviews.map((r) => (
                  <li key={r.id} className="rounded-2xl bg-white border border-tv-green-deep/10 p-5">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="inline-flex" aria-label={`${r.rating} su 5`}>{[1, 2, 3, 4, 5].map((i) => <Star key={i} size={13} aria-hidden="true" className={i <= r.rating ? "fill-tv-orange text-tv-orange" : "text-tv-green-deep/25"} />)}</span>
                      <strong className="text-tv-green-deep">{r.reviewer_name}</strong>
                      {r.created_at && <span className="text-xs text-tv-green-deep/50">{fmtDate(r.created_at)}</span>}
                    </div>
                    <p className="mt-2 text-sm text-tv-green-deep/85 whitespace-pre-line">{r.content}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {ReviewForm && <ReviewForm film={{ id: m.film_id, title: m.title }} onReviewAdded={() => setReload((n) => n + 1)} />}
        </section>
      )}
    </Shell>
  );
};

export default Cineteca;
