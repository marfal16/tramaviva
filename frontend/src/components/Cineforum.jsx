import React, { useEffect, useState, useMemo, useCallback, useRef } from "react";
import { Link } from "react-router-dom";
import { Film, Calendar, ArrowRight, Star, Plus, ThumbsUp, X, Lock, Play, ExternalLink, Send, MessageCircle } from "lucide-react";
import { AvgStars } from "./LibroDettaglio";
import CoverSearchWidget from "./CoverSearchWidget";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const WHATSAPP_CINEFORUM = "https://chat.whatsapp.com/IXeTAXUIfdK54NiJEaO7Pt";

import { FILM_GENRES } from "../lib/films";
import { MoviePicks } from "./MoviePicks";
export { FILM_GENRES };

const fmtDay = (iso) => {
  if (!iso) return "";
  try { return new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" }); }
  catch { return iso; }
};

const fmtMonthYear = (iso) => {
  if (!iso) return "";
  try { return new Date(iso + "-01").toLocaleDateString("it-IT", { month: "long", year: "numeric" }); }
  catch { return iso; }
};

const getUpcomingMonths = (count = 7) => {
  const months = [];
  const now = new Date();
  for (let i = 0; i < count; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    months.push(d.toISOString().slice(0, 7));
  }
  return months;
};

const getNextMonthTitle = () => {
  try {
    const d = new Date();
    d.setMonth(d.getMonth() + 1);
    return d.toLocaleDateString("it-IT", { month: "long" });
  } catch { return null; }
};

const getYouTubeId = (url) => {
  if (!url) return null;
  const m = url.match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|v\/))([\w-]{11})/);
  return m ? m[1] : null;
};

const splitTopics = (text) =>
  text ? text.split(";").map((t) => t.trim()).filter(Boolean) : [];

const StarInput = ({ value, onChange }) => {
  const [hovered, setHovered] = useState(0);
  return (
    <div className="flex gap-1">
      {[1, 2, 3, 4, 5].map((s) => (
        <button key={s} type="button"
          onClick={() => onChange(s)}
          onMouseEnter={() => setHovered(s)}
          onMouseLeave={() => setHovered(0)}
          className="text-3xl leading-none focus:outline-none transition-colors"
          style={{ color: (hovered || value) >= s ? "#E07B2A" : "#d1cfc3" }}
          aria-label={`${s} stelle`}>★</button>
      ))}
    </div>
  );
};

const StarDisplay = ({ rating }) => {
  const filled = Math.round(rating || 0);
  return (
    <span className="flex gap-0.5 text-base">
      {[1, 2, 3, 4, 5].map((s) => (
        <span key={s} style={{ color: filled >= s ? "#E07B2A" : "#d1cfc3" }}>★</span>
      ))}
    </span>
  );
};

const FilmReviewCard = ({ review }) => {
  const initials = (review.reviewer_name || "?").split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2);
  return (
    <div className="rounded-2xl bg-tv-green-deep/[0.04] border border-tv-green-deep/8 p-4">
      <div className="flex items-start gap-3 mb-2">
        <div className="w-8 h-8 rounded-xl bg-tv-bordeaux text-tv-cream flex items-center justify-center font-black text-xs shrink-0">{initials}</div>
        <div className="flex-1 min-w-0">
          <div className="font-bold text-tv-green-deep text-sm">{review.reviewer_name}</div>
          <StarDisplay rating={review.rating} />
        </div>
      </div>
      <p className="text-sm text-tv-green-deep/75 leading-relaxed">{review.content}</p>
    </div>
  );
};

// ── Trailer cinematico (grande, espandibile al click) ────────────────────────
const TrailerSection = ({ trailerUrl, coverUrl, title }) => {
  const [showEmbed, setShowEmbed] = useState(false);
  const ytId = getYouTubeId(trailerUrl);

  if (showEmbed && ytId) {
    return (
      <div className="rounded-2xl overflow-hidden bg-black aspect-video">
        <iframe
          className="w-full h-full"
          src={`https://www.youtube-nocookie.com/embed/${ytId}?autoplay=1`}
          allow="autoplay; encrypted-media; fullscreen"
          allowFullScreen
          title={title ? `Trailer — ${title}` : "Trailer"}
        />
      </div>
    );
  }

  if (showEmbed && !ytId) {
    return (
      <a href={trailerUrl} target="_blank" rel="noopener noreferrer"
        className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl bg-tv-sky text-tv-green-deep text-sm font-black hover:bg-tv-sky/80 transition-colors">
        <ExternalLink size={14} /> Apri trailer
      </a>
    );
  }

  return (
    <div
      onClick={() => setShowEmbed(true)}
      className="relative rounded-2xl overflow-hidden cursor-pointer group aspect-video bg-tv-green-deep"
    >
      {coverUrl && (
        <img src={coverUrl} alt={title || ""}
          className="absolute inset-0 w-full h-full object-cover opacity-35 group-hover:opacity-25 transition-opacity" />
      )}
      <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
        <div className="w-16 h-16 rounded-full bg-white/15 backdrop-blur-sm border-2 border-white/30 flex items-center justify-center group-hover:scale-110 transition-transform shadow-lg">
          <Play size={26} className="text-white ml-1" fill="white" />
        </div>
        <span className="text-white font-black text-xs uppercase tracking-widest opacity-90">Guarda il trailer</span>
      </div>
    </div>
  );
};

const SectionHeading = ({ dot, label, title, sub, labelSize = "text-xs" }) => (
  <div className="mb-8">
    <div className="flex items-center gap-2 mb-3">
      <span className={`w-2.5 h-2.5 rounded-full ${dot}`} />
      <span className={`${labelSize} font-black uppercase tracking-widest text-tv-green-deep/75`}>{label}</span>
    </div>
    <h2 className="font-display font-black text-3xl md:text-4xl text-tv-green-deep leading-tight">{title}</h2>
    {sub && <p className="mt-2 text-tv-green-deep/75">{sub}</p>}
  </div>
);

// ── Form recensione film (dentro il modal) ───────────────────────────────────
export const FilmReviewForm = ({ film, onReviewAdded }) => {
  const [name, setName] = useState("");
  const [content, setContent] = useState("");
  const [rating, setRating] = useState(5);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const fc = "w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-sky outline-none text-tv-green-deep text-sm";

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim() || !content.trim()) return;
    setSending(true);
    try {
      const res = await fetch(`${BACKEND_URL}/api/films/${film.id}/film-reviews`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reviewer_name: name.trim(), content: content.trim(), rating }),
      });
      if (!res.ok) throw new Error();
      const newReview = await res.json();
      setSent(true);
      setName(""); setContent(""); setRating(5);
      onReviewAdded(newReview);
    } catch { alert("Errore nell'invio. Riprova."); }
    finally { setSending(false); }
  };

  if (sent) return (
    <div className="rounded-2xl bg-tv-sky/10 border border-tv-sky/20 p-5 text-center">
      <div className="text-3xl mb-2">🎬</div>
      <div className="font-display font-black text-base text-tv-green-deep">Grazie per la recensione!</div>
      <button onClick={() => setSent(false)} className="mt-3 text-xs font-bold text-tv-sky">Scrivi un'altra</button>
    </div>
  );

  return (
    <form onSubmit={submit} className="rounded-2xl bg-tv-green-deep/[0.04] border border-tv-green-deep/8 p-4 grid gap-3">
      <div className="text-[10px] font-black uppercase tracking-widest text-tv-green-deep/75">La tua recensione</div>
      <StarInput value={rating} onChange={setRating} />
      <input className={fc} value={name} onChange={(e) => setName(e.target.value)} placeholder="Il tuo nome" required />
      <textarea className={`${fc} resize-none`} rows={3} value={content}
        onChange={(e) => setContent(e.target.value)}
        placeholder={`Cosa ti ha colpito di «${film.title}»?`} required />
      <button type="submit" disabled={sending}
        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-tv-green-deep text-tv-cream font-bold text-sm hover:bg-tv-green-deep/85 transition-colors disabled:opacity-60 w-fit">
        <Send size={13} /> {sending ? "Invio…" : "Pubblica"}
      </button>
    </form>
  );
};

// ── Modal dettaglio film (scheda completa) ──────────────────────────────────
const FilmDetailModal = ({ film, filmReviews, events = [], onClose }) => {
  const [localReviews, setLocalReviews] = useState(filmReviews);
  const evMap = Object.fromEntries(events.map((e) => [e.id, e]));
  const linked = (film.linked_event_ids || []).map((id) => evMap[id]).filter(Boolean);
  const topics = splitTopics(film.discussion_topics);
  const allReviews = localReviews;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4" onClick={onClose}>
      <div className="bg-tv-cream rounded-[2rem] w-full max-w-lg shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
      <div className="max-h-[90vh] overflow-y-auto">

        {/* Header cinematico */}
        <div className="relative bg-tv-green-deep overflow-hidden">
          {film.cover_url && (
            <div
              className="absolute inset-0 opacity-10 scale-110"
              style={{
                backgroundImage: `url(${film.cover_url})`,
                backgroundSize: "cover",
                backgroundPosition: "center",
                filter: "blur(20px)",
              }}
            />
          )}
          <div className="relative z-10 p-6 pr-14">
            <button aria-label="Chiudi"
              onClick={onClose}
              className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors"
            >
              <X aria-hidden="true" size={18} />
            </button>
            <div className="flex gap-5">
              {film.cover_url ? (
                <img src={film.cover_url} alt={film.title} className="w-24 h-36 object-cover rounded-2xl shadow-lg shrink-0" />
              ) : (
                <div className="w-24 h-36 rounded-2xl bg-white/5 flex items-center justify-center shrink-0">
                  <Film size={32} className="text-white/20" />
                </div>
              )}
              <div className="flex-1 min-w-0 pt-1">
                {film.status === "in_visione" && (
                  <div className="mb-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-tv-sky/30 text-tv-sky text-[9px] font-black uppercase tracking-wider">
                    <Film size={7} /> In visione
                  </div>
                )}
                <h2 className="font-display font-black text-xl text-white leading-tight">{film.title}</h2>
                <div className="text-sm text-white/60 mt-1">{film.director}</div>
                {film.genre && <div className="text-xs text-white/40 italic mt-0.5">{film.genre}</div>}
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-2 text-xs text-white/35">
                  {film.year && <span>{film.year}</span>}
                  {film.duration && <span>{film.duration} min</span>}
                  {film.screening_month && (
                    <span className="flex items-center gap-1">
                      <Calendar size={9} /> {fmtMonthYear(film.screening_month)}
                    </span>
                  )}
                </div>
                {allReviews.length > 0 && (
                  <div className="mt-2"><AvgStars reviews={allReviews} /></div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Corpo */}
        <div className="p-6 grid gap-5">

          {/* Trailer */}
          {film.trailer_url && (
            <TrailerSection trailerUrl={film.trailer_url} coverUrl={film.cover_url} title={film.title} />
          )}

          {/* Trama */}
          {film.description && (
            <div>
              <div className="text-[10px] font-black uppercase tracking-widest text-tv-green-deep/75 mb-2">Trama</div>
              <p className="text-sm text-tv-green-deep/75 leading-relaxed">{film.description}</p>
            </div>
          )}

          {/* Temi di discussione (splittati per ";") */}
          {topics.length > 0 && (
            <div className="rounded-2xl bg-tv-green-deep p-4">
              <div className="flex items-center gap-1.5 mb-3">
                <MessageCircle size={12} className="text-tv-sky shrink-0" />
                <span className="text-[10px] font-black uppercase tracking-widest text-tv-sky">Temi di discussione</span>
              </div>
              <ul className="grid gap-2">
                {topics.map((t, i) => (
                  <li key={i} className="flex items-start gap-2 text-tv-cream/85 text-sm">
                    <span className="text-tv-sky mt-0.5 shrink-0">▸</span>
                    <span>{t}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Critica esterna */}
          {film.external_reviews?.length > 0 && (
            <div>
              <div className="text-[10px] font-black uppercase tracking-widest text-tv-green-deep/75 mb-2">Cosa dice la critica</div>
              <div className="flex flex-wrap gap-2">
                {film.external_reviews.map((r, i) => (
                  r.url ? (
                    <a key={i} href={r.url} target="_blank" rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-tv-green-deep/5 border border-tv-green-deep/10 hover:border-tv-sky/40 hover:bg-tv-sky/5 transition-colors group">
                      <Star size={10} className="text-tv-orange fill-tv-orange" />
                      <span className="text-xs font-black text-tv-green-deep">{r.score}</span>
                      <span className="text-[10px] text-tv-green-deep/75 group-hover:text-tv-sky transition-colors">— {r.source}</span>
                      <ExternalLink size={9} className="text-tv-green-deep/75 group-hover:text-tv-sky transition-colors" />
                    </a>
                  ) : (
                    <span key={i} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-tv-green-deep/5 border border-tv-green-deep/10">
                      <Star size={10} className="text-tv-orange fill-tv-orange" />
                      <span className="text-xs font-black text-tv-green-deep">{r.score}</span>
                      <span className="text-[10px] text-tv-green-deep/75">— {r.source}</span>
                    </span>
                  )
                ))}
              </div>
            </div>
          )}

          {/* La nostra visione */}
          {film.recensione && (
            <div className="rounded-2xl bg-tv-mint/40 border-l-4 border-tv-sky p-4">
              <div className="text-[10px] font-black uppercase tracking-widest text-tv-green-deep/75 mb-2">La nostra visione</div>
              <p className="text-sm text-tv-green-deep/80 leading-relaxed">{film.recensione}</p>
            </div>
          )}

          {/* Serata collegata */}
          {linked.length > 0 && (
            <div className="pt-1">
              <div className="text-[10px] font-black uppercase tracking-widest text-tv-green-deep/75 mb-2">Serata collegata</div>
              {linked.map((ev) => (
                <Link key={ev.id} to={`/eventi/${ev.slug || ev.id}`} onClick={onClose}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-tv-green-deep/5 border border-tv-green-deep/10 text-xs font-bold text-tv-green-deep hover:border-tv-bordeaux/30 hover:text-tv-bordeaux transition-colors">
                  <Calendar size={11} /> {ev.title} <ArrowRight size={10} />
                </Link>
              ))}
            </div>
          )}

          {/* Recensioni utenti (solo per film conclusi) */}
          {film.status === "concluso" && (
            <div className="pt-2 border-t border-tv-green-deep/10">
              <div className="text-[10px] font-black uppercase tracking-widest text-tv-green-deep/75 mb-3">
                Recensioni ({allReviews.length})
              </div>
              {allReviews.length > 0 && (
                <div className="grid gap-3 mb-4">
                  {allReviews.map((r) => <FilmReviewCard key={r.id} review={r} />)}
                </div>
              )}
              <FilmReviewForm film={film} onReviewAdded={(r) => setLocalReviews((prev) => [...prev, r])} />
            </div>
          )}
        </div>
      </div>
      </div>
    </div>
  );
};

// ── Card film semplificata (click per aprire dettaglio) ─────────────────────
const FilmCard = ({ film, reviewsByFilm, events = [], poster = false }) => {
  const [showDetail, setShowDetail] = useState(false);
  const filmReviews = reviewsByFilm[film.id] || [];

  return (
    <>
      {poster ? (
        <button
          type="button"
          onClick={() => setShowDetail(true)}
          className="group block w-full text-left"
          title={`${film.title}${film.director ? ` — ${film.director}` : ""}`}
        >
          <div className="aspect-[2/3] rounded-xl overflow-hidden bg-tv-green-deep/[0.06] shadow-[0_6px_18px_-8px_rgba(5,47,23,0.35)] transition-transform duration-300 group-hover:-translate-y-1">
            {film.cover_url ? (
              <img src={film.cover_url} alt={film.title} loading="lazy" className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-2 text-center">
                <Film size={22} className="text-tv-green-deep/25" aria-hidden="true" />
                <span className="text-[11px] font-bold leading-tight text-tv-green-deep/75 line-clamp-3">{film.title}</span>
              </div>
            )}
          </div>
          <div className="mt-1.5 text-[11px] font-bold leading-tight text-tv-green-deep line-clamp-2 group-hover:text-tv-bordeaux transition-colors">{film.title}</div>
        </button>
      ) : (
      <article
        onClick={() => setShowDetail(true)}
        className="bg-white rounded-[2rem] border border-tv-green-deep/8 flex items-center gap-4 p-4 hover:shadow-[0_6px_24px_-8px_rgba(5,47,23,0.14)] transition-all cursor-pointer group"
      >
        {/* Poster */}
        <div className="shrink-0 w-14 h-20">
          {film.cover_url ? (
            <img src={film.cover_url} alt={film.title} className="w-full h-full object-cover rounded-xl shadow" />
          ) : (
            <div className="w-full h-full rounded-xl bg-tv-green-deep/8 flex items-center justify-center">
              <Film size={20} className="text-tv-green-deep/20" />
            </div>
          )}
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0">
          {film.status === "in_visione" && (
            <div className="mb-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-tv-sky/15 text-tv-sky text-[9px] font-black uppercase tracking-wider">
              <Film size={7} /> In visione
            </div>
          )}
          <h3 className="font-display font-black text-base leading-tight text-tv-green-deep group-hover:text-tv-bordeaux transition-colors line-clamp-2">
            {film.title}
          </h3>
          <div className="text-sm text-tv-green-deep/75 mt-0.5 truncate">
            {film.director}{film.genre && <span className="italic"> · {film.genre}</span>}
          </div>
          {filmReviews.length > 0 && (
            <div className="mt-1.5"><AvgStars reviews={filmReviews} /></div>
          )}
        </div>

        <ArrowRight size={15} className="text-tv-green-deep/20 group-hover:text-tv-bordeaux transition-colors shrink-0" />
      </article>
      )}

      {showDetail && (
        <FilmDetailModal
          film={film}
          filmReviews={filmReviews}
          events={events}
          onClose={() => setShowDetail(false)}
        />
      )}
    </>
  );
};

// ── Form proposta film ───────────────────────────────────────────────────────
const ProposalForm = ({ currentMonth, onSubmit, onClose, initialData }) => {
  const defaultMonth = (() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 1);
    const next = d.toISOString().slice(0, 7);
    return getUpcomingMonths().includes(currentMonth) ? currentMonth : next;
  })();
  const [form, setForm] = useState({
    title: initialData?.title || "",
    director: initialData?.director || "",
    genre: initialData?.genre || "",
    cover_url: initialData?.cover_url || "",
    description: initialData?.description || "",
    trailer_url: initialData?.trailer_url || "",
    discussion_topics: initialData?.discussion_topics || "",
    external_reviews: [],
    proposed_month: defaultMonth,
    nome: initialData?.nome || "",
    cognome: initialData?.cognome || "",
  });
  const [sending, setSending] = useState(false);
  const [pastProposals, setPastProposals] = useState(null);
  const [loadingPast, setLoadingPast] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const loadPastProposals = async () => {
    if (pastProposals !== null) { setPastProposals(null); return; }
    setLoadingPast(true);
    try {
      const res = await fetch(`${BACKEND_URL}/api/film-proposals`);
      const d = await res.json();
      const unique = Object.values(
        (Array.isArray(d) ? d : []).reduce((acc, p) => {
          if (!acc[p.title]) acc[p.title] = p;
          return acc;
        }, {})
      ).sort((a, b) => a.title.localeCompare(b.title));
      setPastProposals(unique);
    } catch {} finally { setLoadingPast(false); }
  };

  const pickPast = (p) => {
    setForm(f => ({
      ...f,
      title: p.title || "",
      director: p.director || "",
      genre: p.genre || "",
      cover_url: p.cover_url || "",
      description: p.description || "",
      trailer_url: p.trailer_url || "",
      discussion_topics: p.discussion_topics || "",
    }));
    setPastProposals(null);
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!form.title.trim() || !form.director.trim()) return;
    setSending(true);
    try {
      const res = await fetch(`${BACKEND_URL}/api/film-proposals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: form.title.trim(),
          director: form.director.trim(),
          genre: form.genre.trim() || null,
          cover_url: form.cover_url.trim() || null,
          description: form.description.trim() || null,
          trailer_url: form.trailer_url.trim() || null,
          discussion_topics: form.discussion_topics.trim() || null,
          external_reviews: (form.external_reviews || []).filter(r => r.source?.trim()),
          proposed_month: form.proposed_month || currentMonth,
          nome: form.nome.trim() || null,
          cognome: form.cognome.trim() || null,
        }),
      });
      if (!res.ok) throw new Error();
      onSubmit();
      onClose();
    } catch { alert("Errore nell'invio. Riprova."); }
    finally { setSending(false); }
  };

  const fieldClass = "w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-sky outline-none text-tv-green-deep text-sm";
  const labelClass = "block text-xs font-bold uppercase tracking-wider text-tv-green-deep/75 mb-1.5";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-tv-green-deep/50 p-4" onClick={onClose}>
      <div className="bg-tv-cream rounded-[2rem] w-full max-w-lg shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
      <div className="max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between p-6 border-b border-tv-green-deep/10">
          <h2 className="font-display font-black text-xl text-tv-green-deep">{initialData ? "Riproponi film" : "Proponi un film"}</h2>
          <button onClick={onClose} aria-label="Chiudi" className="p-2 rounded-full hover:bg-tv-green-deep/10"><X aria-hidden="true" size={18} /></button>
        </div>
        <form onSubmit={submit} className="p-6 grid gap-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <label>
              <div className={labelClass}>Il tuo nome *</div>
              <input className={fieldClass} value={form.nome} onChange={(e) => set("nome", e.target.value)} placeholder="es. Maria" required />
            </label>
            <label>
              <div className={labelClass}>Il tuo cognome *</div>
              <input className={fieldClass} value={form.cognome} onChange={(e) => set("cognome", e.target.value)} placeholder="es. Rossi" required />
            </label>
          </div>
          {/* Riproponi da precedenti */}
          <div>
            <button type="button" onClick={loadPastProposals}
              className="text-xs font-bold text-tv-bordeaux hover:text-tv-green-deep transition-colors flex items-center gap-1">
              {loadingPast ? "Caricamento…" : pastProposals !== null ? "↑ Chiudi" : "↩ Seleziona da proposte precedenti"}
            </button>
            {pastProposals !== null && (
              <div className="mt-2 max-h-40 overflow-y-auto rounded-2xl border border-tv-green-deep/10 bg-white divide-y divide-tv-green-deep/6">
                {pastProposals.length === 0
                  ? <p className="text-xs text-tv-green-deep/75 p-3">Nessuna proposta trovata.</p>
                  : pastProposals.map((p) => (
                    <button key={p.id} type="button" onClick={() => pickPast(p)}
                      className="w-full text-left px-4 py-2.5 hover:bg-tv-sky/20 transition-colors">
                      <div className="text-sm font-bold text-tv-green-deep line-clamp-1">{p.title}</div>
                      <div className="text-xs text-tv-green-deep/75">{p.director}</div>
                    </button>
                  ))
                }
              </div>
            )}
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <label>
              <div className={labelClass}>Titolo film *</div>
              <input className={fieldClass} value={form.title} onChange={(e) => set("title", e.target.value)} required />
            </label>
            <label>
              <div className={labelClass}>Regista *</div>
              <input className={fieldClass} value={form.director} onChange={(e) => set("director", e.target.value)} required />
            </label>
          </div>
          <label>
            <div className={labelClass}>Genere</div>
            <select className={fieldClass} value={form.genre} onChange={(e) => set("genre", e.target.value)}>
              <option value="">— Seleziona un genere —</option>
              {FILM_GENRES.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </label>
          <label>
            <div className={labelClass}>URL locandina (opzionale)</div>
            <input className={fieldClass} value={form.cover_url} onChange={(e) => set("cover_url", e.target.value)} placeholder="https://..." />
            <CoverSearchWidget defaultType="movie" onSelect={url => set("cover_url", url)} />
          </label>
          <label>
            <div className={labelClass}>Breve descrizione / trama</div>
            <textarea className={`${fieldClass} resize-none`} rows={3} value={form.description} onChange={(e) => set("description", e.target.value)} />
          </label>
          <label>
            <div className={labelClass}>Trailer (URL YouTube, opzionale)</div>
            <input className={fieldClass} value={form.trailer_url} onChange={(e) => set("trailer_url", e.target.value)} placeholder="https://youtube.com/watch?v=..." />
          </label>
          <label>
            <div className={labelClass}>Temi di discussione (opzionale)</div>
            <textarea className={`${fieldClass} resize-none`} rows={2} value={form.discussion_topics} onChange={(e) => set("discussion_topics", e.target.value)}
              placeholder="Es. Identità e cambiamento; Il peso dei sogni; La figura paterna — separa i temi con ;" />
          </label>
          <div>
            <div className={labelClass}>Critica esterna (opzionale)</div>
            {(form.external_reviews || []).map((r, i) => {
              const f2 = "w-full px-3 py-2.5 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-sky outline-none text-tv-green-deep text-sm";
              const upd = (field, val) => { const arr = [...(form.external_reviews || [])]; arr[i] = { ...arr[i], [field]: val }; set("external_reviews", arr); };
              return (
                <div key={i} className="mb-2 grid gap-2">
                  <div className="grid grid-cols-[1fr_80px] gap-2">
                    <input value={r.source || ""} onChange={(e) => upd("source", e.target.value)} className={f2} placeholder="Fonte" />
                    <input value={r.score || ""} onChange={(e) => upd("score", e.target.value)} className={f2} placeholder="8/10" />
                  </div>
                  <div className="flex gap-2">
                    <input value={r.url || ""} onChange={(e) => upd("url", e.target.value)} className={`flex-1 min-w-0 ${f2}`} placeholder="https://..." />
                    <button type="button" onClick={() => set("external_reviews", (form.external_reviews || []).filter((_, j) => j !== i))}
                      className="shrink-0 px-3 py-2 text-tv-bordeaux/60 hover:text-tv-bordeaux text-lg leading-none">✕</button>
                  </div>
                </div>
              );
            })}
            <button type="button" onClick={() => set("external_reviews", [...(form.external_reviews || []), { source: "", score: "", url: "" }])}
              className="text-xs text-tv-sky font-bold">+ Aggiungi recensione esterna</button>
          </div>
          <label>
            <div className={labelClass}>Mese di riferimento *</div>
            <select className={fieldClass} value={form.proposed_month} onChange={(e) => set("proposed_month", e.target.value)} required>
              {getUpcomingMonths().map((m) => (
                <option key={m} value={m}>{fmtMonthYear(m)}</option>
              ))}
            </select>
          </label>
          <div className="flex gap-3 pt-1">
            <button type="button" onClick={onClose} className="flex-1 px-4 py-3 rounded-full border border-tv-green-deep/20 text-tv-green-deep font-bold text-sm">Annulla</button>
            <button type="submit" disabled={sending} className="flex-1 px-4 py-3 rounded-full bg-tv-green-deep text-tv-cream font-bold text-sm disabled:opacity-60">
              {sending ? "Invio…" : "Proponi"}
            </button>
          </div>
        </form>
      </div>
      </div>
    </div>
  );
};

// ── Modal voto (raccoglie nome/cognome/whatsapp) ──────────────────────────────
const VoteModal = ({ proposal, onVote, onUnvote, onClose }) => {
  const [form, setForm] = useState({ nome: "", cognome: "", in_community_whatsapp: null });
  const [sending, setSending] = useState(false);
  const [duplicateOf, setDuplicateOf] = useState(null);
  const [unvoteError, setUnvoteError] = useState(null);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  const handleUnvote = async () => {
    setSending(true);
    setUnvoteError(null);
    try {
      await onUnvote(proposal.id, { nome: form.nome.trim(), cognome: form.cognome.trim() });
      onClose();
    } catch (err) {
      setUnvoteError(err?.message || "Errore nella rimozione del voto.");
    } finally { setSending(false); }
  };

  const vote = async (force = false) => {
    setSending(true);
    try {
      await onVote(proposal.id, { nome: form.nome.trim(), cognome: form.cognome.trim(), in_community_whatsapp: form.in_community_whatsapp }, force);
      onClose();
    } catch (err) {
      if (err?.isDuplicate) setDuplicateOf(err.duplicateName);
    } finally { setSending(false); }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!form.nome.trim() || !form.cognome.trim()) return;
    await vote(false);
  };

  const fieldClass = "w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-sky outline-none text-tv-green-deep text-sm";
  const labelClass = "block text-xs font-bold uppercase tracking-wider text-tv-green-deep/75 mb-1.5";

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-tv-green-deep/60 p-4" onClick={onClose}>
      <div className="bg-tv-cream rounded-[2rem] w-full max-w-sm shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-5 border-b border-tv-green-deep/10">
          <span className="font-bold text-tv-green-deep text-base">Vota «{proposal.title}»</span>
          <button onClick={onClose} aria-label="Chiudi" className="p-1.5 rounded-full hover:bg-tv-green-deep/10"><X aria-hidden="true" size={16} /></button>
        </div>
        <form onSubmit={submit} className="p-5 grid gap-3">
          {duplicateOf && (
            <div className="rounded-2xl bg-tv-orange/10 border border-tv-orange/30 p-4 grid gap-3">
              <p className="text-sm font-bold text-tv-green-deep">
                ⚠️ È già stato registrato un voto a nome <span className="text-tv-bordeaux">{duplicateOf}</span>.
              </p>
              {unvoteError && (
                <div className="rounded-xl bg-tv-bordeaux/10 border border-tv-bordeaux/20 p-2 text-xs text-tv-bordeaux">{unvoteError}</div>
              )}
              <div className="grid gap-2">
                <button type="button" onClick={handleUnvote} disabled={sending} className="w-full px-3 py-2 rounded-full bg-tv-green-deep text-tv-cream font-bold text-xs disabled:opacity-60">
                  {sending ? "…" : "Rimuovi il mio voto"}
                </button>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setDuplicateOf(null)} className="flex-1 px-3 py-2 rounded-full border border-tv-green-deep/20 text-tv-green-deep font-bold text-xs">
                    Annulla
                  </button>
                  <button type="button" onClick={() => vote(true)} disabled={sending} className="flex-1 px-3 py-2 rounded-full bg-tv-bordeaux text-tv-cream font-bold text-xs disabled:opacity-60">
                    {sending ? "…" : "Sono un omonimo"}
                  </button>
                </div>
              </div>
            </div>
          )}
          {!duplicateOf && (
            <>
              <p className="text-xs text-tv-green-deep/75">Lascia il tuo nome per registrare il voto.</p>
              <div className="grid grid-cols-2 gap-3">
                <label>
                  <div className={labelClass}>Nome *</div>
                  <input className={fieldClass} value={form.nome} onChange={(e) => set("nome", e.target.value)} placeholder="Maria" required />
                </label>
                <label>
                  <div className={labelClass}>Cognome *</div>
                  <input className={fieldClass} value={form.cognome} onChange={(e) => set("cognome", e.target.value)} placeholder="Rossi" required />
                </label>
              </div>
              <div className="flex gap-3 pt-1">
                <button type="button" onClick={onClose} className="flex-1 px-4 py-2.5 rounded-full border border-tv-green-deep/20 text-tv-green-deep font-bold text-sm">Annulla</button>
                <button type="submit" disabled={sending} className="flex-1 px-4 py-2.5 rounded-full bg-tv-orange text-tv-green-deep font-bold text-sm disabled:opacity-60 flex items-center justify-center gap-1.5">
                  <ThumbsUp size={13} /> {sending ? "…" : "Vota!"}
                </button>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
};


// ── Modal dettaglio proposta film ────────────────────────────────────────────
const FilmProposalDetailModal = ({ proposal, onVoteRequest, onClose }) => {
  const initials = [proposal.nome?.[0], proposal.cognome?.[0]].filter(Boolean).join("").toUpperCase();
  const topics = splitTopics(proposal.discussion_topics);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-tv-green-deep/50 p-4" onClick={onClose}>
      <div className="bg-tv-cream rounded-[2rem] w-full max-w-2xl shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
      <div className="max-h-[90vh] overflow-y-auto">

        {/* Header con poster */}
        <div className="relative bg-tv-green-deep overflow-hidden">
          {proposal.cover_url && (
            <div
              className="absolute inset-0 opacity-10 scale-110"
              style={{
                backgroundImage: `url(${proposal.cover_url})`,
                backgroundSize: "cover",
                backgroundPosition: "center",
                filter: "blur(20px)",
              }}
            />
          )}
          <div className="relative z-10 p-6 pr-14">
            <button aria-label="Chiudi" onClick={onClose} className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white transition-colors">
              <X aria-hidden="true" size={18} />
            </button>
            <div className="mb-3">
              <span className="text-[10px] font-black uppercase tracking-widest text-white/40">Proposta del mese</span>
            </div>
            <div className="flex gap-5">
              {proposal.cover_url ? (
                <img src={proposal.cover_url} alt={proposal.title} className="w-24 h-36 object-cover rounded-2xl shadow-lg shrink-0" />
              ) : (
                <div className="w-24 h-36 rounded-2xl bg-white/5 flex items-center justify-center shrink-0">
                  <Film size={32} className="text-white/20" />
                </div>
              )}
              <div className="flex-1 min-w-0 pt-1">
                <h3 className="font-display font-black text-xl text-white leading-tight">{proposal.title}</h3>
                <div className="text-sm text-white/60 mt-1">
                  {proposal.director}{proposal.genre && <span className="italic text-white/40"> · {proposal.genre}</span>}
                </div>
                {initials && (
                  <div className="mt-2 flex items-center gap-1.5">
                    <div className="w-6 h-6 rounded-full bg-tv-bordeaux/80 text-tv-cream flex items-center justify-center text-[10px] font-black shrink-0">{initials}</div>
                    <span className="text-xs text-white/40">{[proposal.nome, proposal.cognome].filter(Boolean).join(" ")}</span>
                  </div>
                )}
                <div className="mt-4">
                  <button
                    onClick={onVoteRequest}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm font-bold transition-colors bg-tv-orange text-tv-green-deep hover:bg-tv-orange/80"
                  >
                    <ThumbsUp size={14} /> Vota · {proposal.votes}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Corpo */}
        <div className="p-6 grid gap-5">
          {/* Trailer */}
          {proposal.trailer_url && (
            <TrailerSection trailerUrl={proposal.trailer_url} coverUrl={proposal.cover_url} title={proposal.title} />
          )}

          {proposal.description && (
            <div>
              <div className="text-[10px] font-black uppercase tracking-widest text-tv-green-deep/75 mb-2">Trama</div>
              <p className="text-sm text-tv-green-deep/75 leading-relaxed">{proposal.description}</p>
            </div>
          )}

          {/* Temi di discussione splittati per ";" */}
          {topics.length > 0 && (
            <div className="rounded-2xl bg-tv-green-deep p-4">
              <div className="flex items-center gap-1.5 mb-3">
                <MessageCircle size={11} className="text-tv-sky shrink-0" />
                <span className="text-[10px] font-black uppercase tracking-widest text-tv-sky">Temi di discussione</span>
              </div>
              <ul className="grid gap-2">
                {topics.map((t, i) => (
                  <li key={i} className="flex items-start gap-2 text-tv-cream/85 text-xs">
                    <span className="text-tv-sky mt-0.5 shrink-0">▸</span>
                    <span>{t}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Critica esterna */}
          {proposal.external_reviews?.length > 0 && (
            <div>
              <div className="text-[10px] font-black uppercase tracking-widest text-tv-green-deep/75 mb-2">Cosa dice la critica</div>
              <div className="flex flex-wrap gap-2">
                {proposal.external_reviews.map((r, i) => (
                  r.url ? (
                    <a key={i} href={r.url} target="_blank" rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-tv-green-deep/5 border border-tv-green-deep/10 hover:border-tv-sky/40 hover:bg-tv-sky/5 transition-colors group">
                      <Star size={10} className="text-tv-orange fill-tv-orange" />
                      <span className="text-xs font-black text-tv-green-deep">{r.score}</span>
                      <span className="text-[10px] text-tv-green-deep/75 group-hover:text-tv-sky transition-colors">— {r.source}</span>
                      <ExternalLink size={9} className="text-tv-green-deep/75 group-hover:text-tv-sky transition-colors" />
                    </a>
                  ) : (
                    <span key={i} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-tv-green-deep/5 border border-tv-green-deep/10">
                      <Star size={10} className="text-tv-orange fill-tv-orange" />
                      <span className="text-xs font-black text-tv-green-deep">{r.score}</span>
                      <span className="text-[10px] text-tv-green-deep/75">— {r.source}</span>
                    </span>
                  )
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      </div>
    </div>
  );
};

// ── Countdown fine votazioni Cineforum ───────────────────────────────────────
const VotingCountdown = ({ endsAt, onExpire }) => {
  const [now, setNow] = useState(() => new Date());
  const expiredRef = useRef(false);
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(id);
  }, []);
  const msLeft = Math.max(0, new Date(endsAt) - now);
  useEffect(() => {
    if (msLeft === 0 && !expiredRef.current && onExpire) {
      expiredRef.current = true;
      onExpire();
    }
  }, [msLeft, onExpire]);
  if (msLeft === 0) return null;
  const days = Math.floor(msLeft / 86400000);
  const hours = Math.floor((msLeft % 86400000) / 3600000);
  const minutes = Math.floor((msLeft % 3600000) / 60000);
  const seconds = Math.floor((msLeft % 60000) / 1000);
  const units = days === 0
    ? [{ v: hours, l: "hh" }, { v: minutes, l: "mm" }, { v: seconds, l: "ss" }]
    : [{ v: days, l: "gg" }, { v: hours, l: "hh" }, { v: minutes, l: "mm" }, { v: seconds, l: "ss" }];
  return (
    <div className="flex flex-wrap items-center gap-3 mb-6 bg-tv-orange/8 border border-tv-orange/20 rounded-2xl px-5 py-3">
      <span className="text-[10px] font-black uppercase tracking-widest text-tv-green-deep/75">⏱ Fine votazioni</span>
      <div className="flex gap-1.5">
        {units.map(({ v, l }) => (
          <div key={l} className="text-center bg-tv-green-deep/10 rounded-xl px-2.5 py-2 min-w-[44px]">
            <div className="font-display font-black text-xl leading-none tabular-nums text-tv-green-deep">{String(v).padStart(2, "0")}</div>
            <div className="text-[9px] uppercase text-tv-green-deep/75 mt-0.5">{l}</div>
          </div>
        ))}
      </div>
    </div>
  );
};

// ── Card proposta film nella griglia ─────────────────────────────────────────
const FilmProposalCard = ({ proposal, onVote, onUnvote, onReproponi, disabled, onVoteRequest }) => {
  const [showDetail, setShowDetail] = useState(false);
  const [showVoteModal, setShowVoteModal] = useState(false);
  const initials = [proposal.nome?.[0], proposal.cognome?.[0]].filter(Boolean).join("").toUpperCase();
  const openVote = () => onVoteRequest ? onVoteRequest(() => setShowVoteModal(true)) : setShowVoteModal(true);

  return (
    <>
      <div className={`flex flex-col rounded-[2rem] overflow-hidden transition-shadow border-2 ${proposal.is_winner ? "border-amber-400 shadow-[0_0_20px_-4px_rgba(251,191,36,0.5)]" : disabled ? "border-tv-green-deep/5 opacity-50 grayscale" : "border-tv-green-deep/8 hover:shadow-[0_8px_30px_-10px_rgba(5,47,23,0.12)] cursor-pointer group"} bg-white`}
           onClick={() => !disabled && setShowDetail(true)}>
        {/* Corona vincitore */}
        {proposal.is_winner && (
          <div className="bg-amber-400 text-amber-900 text-[11px] font-black uppercase tracking-widest text-center py-1.5 flex items-center justify-center gap-1.5">
            🏆 Vincitore del mese
          </div>
        )}
        {/* Cover */}
        <div className="relative bg-tv-green-deep/5">
          {proposal.cover_url ? (
            <img src={proposal.cover_url} alt={proposal.title}
                 className="w-full h-52 object-cover group-hover:scale-[1.02] transition-transform duration-300" />
          ) : (
            <div className="w-full h-52 flex items-center justify-center">
              <Film size={40} className="text-tv-green-deep/15" />
            </div>
          )}
          {/* Vote badge */}
          <div className="absolute top-3 right-3 flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-black shadow-sm bg-white/90 text-tv-green-deep/75">
            <ThumbsUp size={11} /> {proposal.votes}
          </div>
        </div>

        {/* Info */}
        <div className="p-4 flex-1 flex flex-col gap-2">
          <div>
            <div className="font-display font-black text-base leading-tight text-tv-green-deep group-hover:text-tv-bordeaux transition-colors line-clamp-2">
              {proposal.title}
            </div>
            <div className="text-sm text-tv-green-deep/75 mt-0.5 truncate">
              {proposal.director}{proposal.genre && <span className="italic"> · {proposal.genre}</span>}
            </div>
          </div>

          <div className="mt-auto flex items-center justify-between">
            {initials ? (
              <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
                <div className="w-5 h-5 rounded-full bg-tv-bordeaux/80 text-tv-cream flex items-center justify-center text-[9px] font-black shrink-0">{initials}</div>
                <span className="text-xs text-tv-green-deep/75 truncate">{[proposal.nome, proposal.cognome].filter(Boolean).join(" ")}</span>
              </div>
            ) : <span />}
            {onReproponi && (
              <button
                onClick={(e) => { e.stopPropagation(); e.preventDefault(); onReproponi(proposal); }}
                className="shrink-0 text-[10px] font-bold text-tv-green-deep/75 hover:text-tv-bordeaux transition-colors px-2 py-1 rounded-full hover:bg-tv-bordeaux/8"
                style={disabled ? { pointerEvents: "auto", opacity: 1, filter: "none" } : {}}
              >
                ↩ Riproponi
              </button>
            )}
          </div>
        </div>
      </div>

      {showDetail && !showVoteModal && (
        <FilmProposalDetailModal
          proposal={proposal}
          onVoteRequest={() => { setShowDetail(false); openVote(); }}
          onClose={() => setShowDetail(false)}
        />
      )}
      {showVoteModal && (
        <VoteModal
          proposal={proposal}
          onVote={onVote}
          onUnvote={onUnvote}
          onClose={() => setShowVoteModal(false)}
        />
      )}
    </>
  );
};

const CINEFORUM_PWD_KEY = "tv_cineforum_pwd";

const CineforumPasswordModal = ({ onSuccess, onClose }) => {
  const [pwd, setPwd] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (!pwd.trim()) return;
    setLoading(true); setError("");
    try {
      const res = await fetch(`${BACKEND_URL}/api/community-library/check-password`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ club: "cineforum", password: pwd.trim() }),
      });
      const d = await res.json();
      if (d.ok) { localStorage.setItem(CINEFORUM_PWD_KEY, pwd.trim()); onSuccess(pwd.trim()); }
      else setError("Password errata. Controllala nel gruppo WhatsApp.");
    } catch { setError("Errore di connessione. Riprova."); }
    finally { setLoading(false); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-tv-green-deep/50 p-4" onClick={onClose}>
      <div className="bg-tv-cream rounded-[2rem] w-full max-w-sm shadow-2xl p-6" onClick={e => e.stopPropagation()}>
        <div className="text-center mb-5">
          <Lock size={28} className="mx-auto mb-2 text-tv-green-deep/75" />
          <h2 className="font-display font-black text-xl text-tv-green-deep">Area community</h2>
          <p className="text-sm text-tv-green-deep/75 mt-1">Inserisci la password condivisa nel gruppo WhatsApp.</p>
        </div>
        <form onSubmit={submit} className="grid gap-3">
          <input type="text" autoFocus placeholder="Password…" value={pwd} onChange={e => setPwd(e.target.value)}
            className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" />
          {error && <p className="text-xs text-tv-bordeaux">{error}</p>}
          <div className="flex gap-3">
            <button type="button" onClick={onClose} className="flex-1 px-4 py-2.5 rounded-full border border-tv-green-deep/20 text-tv-green-deep font-bold text-sm">Annulla</button>
            <button type="submit" disabled={loading || !pwd.trim()} className="flex-1 px-4 py-2.5 rounded-full bg-tv-green-deep text-tv-cream font-bold text-sm disabled:opacity-60">
              {loading ? "…" : "Accedi"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ── Sezione proposte film ─────────────────────────────────────────────────────
const FilmProposalsSection = () => {
  const [proposals, setProposals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedMonth, setSelectedMonth] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [reproponiData, setReproponiData] = useState(null);
  const [cineforumConfig, setCineforumConfig] = useState(null);
  const [communityPwd, setCommunityPwd] = useState(() => localStorage.getItem(CINEFORUM_PWD_KEY) || "");
  const [showPwdModal, setShowPwdModal] = useState(false);
  const [pendingAction, setPendingAction] = useState(null);

  const load = useCallback(() => {
    if (!selectedMonth) return;
    setLoading(true);
    fetch(`${BACKEND_URL}/api/film-proposals?month=${selectedMonth}`)
      .then((r) => r.json())
      .then((d) => setProposals(Array.isArray(d) ? d : []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [selectedMonth]);

  const [allMonths, setAllMonths] = useState([]);
  const loadAllMonths = useCallback(() => {
    const nextMonthStr = (() => { const d = new Date(); d.setMonth(d.getMonth() + 1); return d.toISOString().slice(0, 7); })();
    fetch(`${BACKEND_URL}/api/film-proposals`)
      .then((r) => r.json())
      .then((d) => {
        const existingMonths = [...new Set((Array.isArray(d) ? d : []).map((p) => p.proposed_month).filter(Boolean))];
        // Includi sempre il mese futuro per permettere nuove proposte
        const months = [...new Set([...existingMonths, nextMonthStr])].sort().reverse();
        setAllMonths(months);
        // Default: mese più recente con proposte; mese futuro solo se già selezionato
        const defaultMonth = existingMonths.length > 0 ? [...existingMonths].sort().reverse()[0] : nextMonthStr;
        setSelectedMonth(prev => prev === null ? defaultMonth : (months.includes(prev) ? prev : defaultMonth));
      })
      .catch(() => {});
  }, []);
  useEffect(() => { loadAllMonths(); }, [loadAllMonths]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!selectedMonth) return;
    setCineforumConfig(null);
    fetch(`${BACKEND_URL}/api/cineforum-config/${selectedMonth}`)
      .then(r => r.json())
      .then(d => setCineforumConfig(d))
      .catch(() => {});
  }, [selectedMonth]);

  const handleVote = async (id, voterInfo, force = false) => {
    const url = `${BACKEND_URL}/api/film-proposals/${id}/vote${force ? "?force=true" : ""}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(voterInfo || {}),
    });
    if (res.status === 409) {
      const data = await res.json();
      const detail = data?.detail || "";
      const err = new Error("duplicate");
      err.isDuplicate = true;
      err.duplicateName = detail.startsWith("DUPLICATE:") ? detail.slice(10).trim() : "questo nome";
      throw err;
    }
    if (!res.ok) throw new Error("vote failed");
    const updated = await res.json();
    setProposals((prev) => prev.map((p) => (p.id === id ? updated : p)).sort((a, b) => b.votes - a.votes));
  };

  const handleUnvote = async (id, voterInfo) => {
    const res = await fetch(`${BACKEND_URL}/api/film-proposals/${id}/unvote`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(voterInfo || {}),
    });
    if (!res.ok) {
      let msg = "Nessun voto trovato per questo nome. Controlla di aver scritto nome e cognome esattamente come quando hai votato.";
      try { const data = await res.json(); if (data?.detail) msg = data.detail; } catch {}
      throw new Error(msg);
    }
    const updated = await res.json();
    setProposals((prev) => prev.map((p) => (p.id === id ? updated : p)).sort((a, b) => b.votes - a.votes));
  };

  const sectionTitle = (() => {
    const ym = selectedMonth || proposals[0]?.proposed_month;
    if (!ym) return "Cosa guardiamo dopo?";
    try {
      const mese = new Date(ym + "-01").toLocaleDateString("it-IT", { month: "long" });
      const prep = /^[aeiouAEIOU]/.test(mese) ? "ad" : "a";
      return `Cosa guardiamo ${prep} ${mese}`;
    } catch { return "Cosa guardiamo dopo?"; }
  })();

  return (
    <section id="proposte" className="py-14 md:py-20 px-6 md:px-10 bg-tv-green-deep/[0.03] scroll-mt-24">
      <div className="mx-auto max-w-5xl">
        {(() => {
          const proposalsClosed = cineforumConfig?.proposals_ends_at && new Date(cineforumConfig.proposals_ends_at) <= new Date();
          return (
            <>
              <div className="flex items-start justify-between gap-4 mb-6 flex-wrap">
                <SectionHeading
                  dot="bg-tv-orange"
                  label="Proposte del mese"
                  title={sectionTitle}
                  sub={proposalsClosed ? "Le votazioni sono aperte — scegli il tuo film preferito!" : "Proponi un film e vota i tuoi preferiti. I più votati diventano le prossime visioni."}
                />
                {!proposalsClosed && !cineforumConfig?.winner_proclaimed && (
                  <button
                    onClick={() => {
                      const needsPwd = cineforumConfig?.community_password;
                      if (needsPwd && !communityPwd) { setPendingAction("form"); setShowPwdModal(true); }
                      else setShowForm(true);
                    }}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-tv-orange text-tv-green-deep font-bold text-sm hover:bg-tv-orange/80 transition-colors shrink-0"
                  >
                    <Plus size={15} /> Proponi un film
                  </button>
                )}
              </div>
              {proposalsClosed && !cineforumConfig?.winner_proclaimed && (
                <div className="flex items-center gap-3 mb-6 bg-tv-sky/15 border border-tv-sky/40 rounded-2xl px-5 py-3">
                  <span className="text-lg">🗳️</span>
                  <div>
                    <div className="font-black text-sm text-tv-green-deep">Proposte chiuse — ora vota!</div>
                    <div className="text-xs text-tv-green-deep/75">La raccolta proposte è terminata. Esprimi le tue preferenze tra i film in lista.</div>
                  </div>
                </div>
              )}
            </>
          );
        })()}

        {/* Filtro mese */}
        {allMonths.length > 1 && (
          <div className="flex gap-2 mb-8 overflow-x-auto pb-1 no-scrollbar -mx-6 px-6 md:mx-0 md:px-0">
            {allMonths.map((m) => (
              <button
                key={m}
                onClick={() => setSelectedMonth(m)}
                className={`px-4 py-1.5 rounded-full text-xs font-bold shrink-0 transition-colors ${
                  selectedMonth === m ? "bg-tv-green-deep text-tv-cream" : "bg-white border border-tv-green-deep/15 text-tv-green-deep/75 hover:bg-tv-green-deep/5"
                }`}
              >
                {fmtMonthYear(m)}
              </button>
            ))}
          </div>
        )}

        {/* Countdown fine votazioni */}
        {cineforumConfig?.voting_ends_at && !cineforumConfig?.winner_proclaimed && (
          <VotingCountdown
            endsAt={cineforumConfig.voting_ends_at}
            onExpire={() => {
              fetch(`${BACKEND_URL}/api/cineforum-config/${selectedMonth}/proclaim-winner`, { method: "POST" })
                .then(() => {
                  load();
                  fetch(`${BACKEND_URL}/api/cineforum-config/${selectedMonth}`)
                    .then(r => r.json()).then(d => setCineforumConfig(d)).catch(() => {});
                })
                .catch(() => {});
            }}
          />
        )}

        {/* Banner vincitore */}
        {cineforumConfig?.winner_proclaimed && (
          <div className="flex items-center gap-3 mb-6 bg-amber-50 border-2 border-amber-400 rounded-2xl px-5 py-3">
            <span className="text-xl">🏆</span>
            <div>
              <div className="font-black text-sm text-amber-800">Votazioni chiuse — Vincitore proclamato!</div>
            </div>
          </div>
        )}

        {/* Banner Rush Finale */}
        {cineforumConfig?.rush_finale_active && !cineforumConfig?.winner_proclaimed && (
          <div className="flex items-center gap-3 mb-6 bg-tv-bordeaux/8 border border-tv-bordeaux/20 rounded-2xl px-5 py-3">
            <span className="text-lg">🏁</span>
            <div>
              <div className="font-black text-sm text-tv-bordeaux">Rush Finale in corso</div>
              <div className="text-xs text-tv-green-deep/75">I voti sono stati azzerati. Rivota solo tra i film finalisti!</div>
            </div>
          </div>
        )}

        {/* Griglia proposte */}
        {loading ? (
          <div className="text-tv-green-deep/75 text-sm py-8 text-center">Caricamento…</div>
        ) : proposals.length === 0 ? (
          <div className="rounded-[2rem] bg-white border border-tv-green-deep/8 p-10 text-center text-tv-green-deep/75">
            <Film size={36} className="mx-auto mb-3 opacity-20" />
            <p className="font-bold">Nessuna proposta per {fmtMonthYear(selectedMonth)}.</p>
            <p className="text-sm mt-1">Sii il primo a proporre un film!</p>
            <button onClick={() => setShowForm(true)} className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-tv-orange text-tv-green-deep font-bold text-sm hover:bg-tv-orange/80 transition-colors">
              <Plus size={14} /> Proponi
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
            {[...proposals].sort((a, b) => (a.rush_excluded ? 1 : 0) - (b.rush_excluded ? 1 : 0)).map((p) => (
              <FilmProposalCard key={p.id} proposal={p} onVote={handleVote} onUnvote={handleUnvote}
                disabled={!!p.rush_excluded}
                onReproponi={(prop) => { setReproponiData(prop); setShowForm(true); }}
                onVoteRequest={(proceed) => {
                  if (cineforumConfig?.community_password && !communityPwd) {
                    setPendingAction(() => proceed); setShowPwdModal(true);
                  } else { proceed(); }
                }} />
            ))}
          </div>
        )}
      </div>

      {showForm && (
        <ProposalForm currentMonth={selectedMonth} onSubmit={() => { loadAllMonths(); load(); }}
          onClose={() => { setShowForm(false); setReproponiData(null); }}
          initialData={reproponiData} />
      )}
      {showPwdModal && (
        <CineforumPasswordModal onClose={() => { setShowPwdModal(false); setPendingAction(null); }}
          onSuccess={(pwd) => {
            setCommunityPwd(pwd); setShowPwdModal(false);
            if (pendingAction === "form") setShowForm(true);
            else if (typeof pendingAction === "function") pendingAction();
            setPendingAction(null);
          }} />
      )}
    </section>
  );
};

// ── Pagina principale ────────────────────────────────────────────────────────
// Link al gruppo WhatsApp del cineforum
const WhatsAppCineforumLink = ({ className = "inline-flex" }) => (
  <a href={WHATSAPP_CINEFORUM} target="_blank" rel="noopener noreferrer"
     className={`${className} items-center gap-3 px-5 py-3 rounded-2xl bg-[#25D366]/10 border border-[#25D366]/25 hover:bg-[#25D366]/15 transition-colors group`}>
    <MessageCircle size={18} className="text-[#25D366] shrink-0" />
    <div className="min-w-0">
      <div className="text-[10px] font-black uppercase tracking-widest text-tv-green-deep/75 mb-0.5">Community WhatsApp</div>
      <div className="text-sm font-bold text-tv-green-deep leading-tight">Unisciti al gruppo del Cineforum</div>
    </div>
    <ArrowRight size={14} className="text-tv-green-deep/75 group-hover:translate-x-0.5 transition-transform shrink-0 ml-auto" />
  </a>
);

// Archivio compatto: locandine in griglia (desktop)
const POSTERS_PREVIEW = 12;
const WatchedPostersGrid = ({ films, reviewsByFilm, events }) => {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? films : films.slice(0, POSTERS_PREVIEW);
  return (
    <>
      <div className="grid grid-cols-3 gap-x-3 gap-y-4">
        {visible.map(f => <FilmCard key={f.id} film={f} reviewsByFilm={reviewsByFilm} events={events} poster />)}
      </div>
      {films.length > POSTERS_PREVIEW && (
        <button type="button" onClick={() => setShowAll(v => !v)} aria-expanded={showAll}
          className="mt-5 text-sm font-bold text-tv-green-deep underline underline-offset-4 hover:text-tv-bordeaux">
          {showAll ? "Mostra meno" : `Mostra tutti i ${films.length} film visti`}
        </button>
      )}
    </>
  );
};

const MONTHLY_VOTE_END = new Date(2027, 0, 1);

// La prossima serata di cineforum (categoria "Cineforum") con proposte e voti dei prenotati, e il link alla cineteca
const NextCineEvening = ({ events }) => {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const next = (events || []).filter((e) => e.category === "Cineforum" && new Date(e.date) >= today)
    .sort((a, b) => new Date(a.date) - new Date(b.date))[0];
  return (
    <section className="pb-14 md:pb-20 px-6 md:px-10">
      <div className="mx-auto max-w-5xl">
        <SectionHeading dot="bg-tv-sky" label="Prossima serata" title={next ? "Proponi e vota il film della serata" : "Si vota per serata"}
          sub={next ? undefined : "Da gennaio il film si sceglie per ogni serata: chi si prenota propone un film e vota quelli degli altri."} />
        {next && (
          <Link to={`/eventi/${next.slug || next.id}`} className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-2xl bg-tv-sky/20 px-5 py-4 hover:bg-tv-sky/30">
            <span className="font-display font-black text-xl text-tv-green-deep">{next.title.trim()}</span>
            <span className="text-sm text-tv-green-deep/75 first-letter:uppercase">{new Date(next.date).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" })}{next.time ? ` · ${next.time}` : ""}</span>
            <span className="ml-auto inline-flex items-center gap-1 text-sm font-bold text-tv-green-deep">Prenotati <ArrowRight size={14} aria-hidden="true" /></span>
          </Link>
        )}
        {next && <MoviePicks eventId={next.id} bookingHref={`/eventi/${next.slug || next.id}#prenota`} />}
        <Link to="/cineforum/cineteca" className="mt-5 group flex items-center gap-4 rounded-[2rem] bg-tv-green-deep text-tv-cream p-6 hover:bg-tv-green-deep/95">
          <span className="w-12 h-12 rounded-2xl bg-tv-sky flex items-center justify-center shrink-0" aria-hidden="true"><Film size={22} className="text-tv-green-deep" /></span>
          <span className="flex-1">
            <span className="block font-display font-black text-xl">La cineteca</span>
            <span className="block text-sm text-tv-cream/80">Tutti i film visti al cineforum e quelli proposti dai soci, per genere.</span>
          </span>
          <ArrowRight size={18} aria-hidden="true" className="text-tv-sky group-hover:translate-x-1 transition-transform" />
        </Link>
      </div>
    </section>
  );
};

export const Cineforum = () => {
  const [films, setFilms] = useState([]);
  const [events, setEvents] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      fetch(`${BACKEND_URL}/api/films`).then(r => r.json()),
      fetch(`${BACKEND_URL}/api/events`).then(r => r.json()),
      fetch(`${BACKEND_URL}/api/film-reviews`).then(r => r.json()),
    ])
      .then(([fl, ev, rv]) => {
        setFilms(Array.isArray(fl) ? fl : []);
        setEvents(Array.isArray(ev) ? ev : []);
        setReviews(Array.isArray(rv) ? rv : []);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const reviewsByFilm = useMemo(() => {
    const map = {};
    reviews.forEach(r => { if (!map[r.film_id]) map[r.film_id] = []; map[r.film_id].push(r); });
    return map;
  }, [reviews]);

  const inVisione   = films.filter(f => f.status === "in_visione");
  const conclusi    = films.filter(f => f.status === "concluso");
  const prossimi    = films.filter(f => f.status === "prossimamente");

  return (
    <div className="bg-tv-cream">
      {/* Hero */}
      <section className="pt-32 pb-6 md:pt-40 md:pb-8 px-6 md:px-10">
        <div className="mx-auto max-w-5xl">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-tv-sky/90 text-tv-green-deep text-xs font-bold uppercase tracking-wider mb-7">
            <Film size={13} /> Cineforum · Trama Viva APS
          </div>
          <h1 className="font-display font-black text-5xl md:text-6xl lg:text-7xl leading-[0.93] tracking-tight text-tv-green-deep">
            Stessa sala, <span className="italic font-light text-tv-sky">sguardi diversi</span>.
          </h1>
          <p className="mt-6 max-w-2xl text-lg text-tv-green-deep/75">
            Scegliamo un film, lo guardiamo, lo discutiamo. Dal voto dei titoli alla discussione finale, ogni proiezione è un pretesto per guardarsi — e guardare il mondo — con occhi nuovi.
          </p>
        </div>
      </section>

      {/* WhatsApp: in cima solo se non c'è niente da mettergli accanto */}
      {(loading || films.every(f => f.status !== "in_visione" && f.status !== "concluso")) && (
        <div className="px-6 md:px-10 pb-6 md:pb-8">
          <div className="mx-auto max-w-5xl">
            <WhatsAppCineforumLink />
          </div>
        </div>
      )}

      {loading ? (
        <div className="text-center text-tv-green-deep/75 py-24">Caricamento…</div>
      ) : (
        <>
          {/* In visione + WhatsApp a sinistra, archivio a locandine a destra (desktop) */}
          {(inVisione.length > 0 || conclusi.length > 0) && (
            <section className="pt-2 pb-14 md:pb-20 px-6 md:px-10">
              <div className="mx-auto max-w-5xl grid lg:grid-cols-12 gap-x-10 gap-y-10">
                <div className={conclusi.length > 0 ? "lg:col-span-7" : "lg:col-span-12"}>
                  {inVisione.length > 0 ? (
                    <>
                      <SectionHeading dot="bg-tv-sky" label="Ora in corso" title="Stiamo guardando" />
                      <div className="grid gap-4 mb-5">
                        {inVisione.map(f => <FilmCard key={f.id} film={f} reviewsByFilm={reviewsByFilm} events={events} />)}
                      </div>
                    </>
                  ) : (
                    <>
                      <SectionHeading dot="bg-tv-sky" label="Ora in corso" title="Il prossimo film lo scegliete voi" />
                      <div className="rounded-[2rem] bg-white border border-tv-green-deep/10 p-6 mb-5 flex flex-col sm:flex-row sm:items-center gap-4">
                        <div className="w-12 h-12 rounded-2xl bg-tv-sky/30 flex items-center justify-center shrink-0">
                          <Film size={22} className="text-tv-green-deep" aria-hidden="true" />
                        </div>
                        <p className="flex-1 text-sm text-tv-green-deep/80 leading-relaxed">
                          Al momento non c'è una proiezione in corso. Proponi un titolo o vota quelli degli altri: i più votati diventano la prossima visione.
                        </p>
                        <a href={new Date() < MONTHLY_VOTE_END ? "#proposte" : "#film-serata"} className="shrink-0 inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-tv-green-deep text-tv-cream font-bold text-sm hover:bg-tv-green-deep/85 transition-colors">
                          {new Date() < MONTHLY_VOTE_END ? "Vota i film del mese" : "Vota il film della serata"} <ArrowRight size={14} aria-hidden="true" />
                        </a>
                      </div>
                    </>
                  )}
                  <WhatsAppCineforumLink className="flex w-full" />
                </div>
                {conclusi.length > 0 && (
                  <div className="hidden lg:block lg:col-span-5">
                    <SectionHeading dot="bg-tv-bordeaux" label="Archivio" title="Film visti" sub={`${conclusi.length} film guardati e discussi insieme.`} />
                    <WatchedPostersGrid films={conclusi} reviewsByFilm={reviewsByFilm} events={events} />
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Prossima serata: il film lo scelgono i prenotati */}
          <NextCineEvening events={events} />

          {/* Proposte del mese: il voto mensile finisce con dicembre 2026, poi si vota per serata */}
          {new Date() < MONTHLY_VOTE_END ? <FilmProposalsSection /> : null}

          {/* Archivio */}
          {conclusi.length > 0 && (
            <section className="py-14 md:py-20 px-6 md:px-10 lg:hidden">
              <div className="mx-auto max-w-5xl">
                <SectionHeading dot="bg-tv-bordeaux" label="Archivio" title="Film visti" sub="I film che abbiamo guardato e discusso insieme." />
                <div className="grid md:grid-cols-2 gap-4">
                  {conclusi.map(f => <FilmCard key={f.id} film={f} reviewsByFilm={reviewsByFilm} events={events} />)}
                </div>
              </div>
            </section>
          )}

          {/* Prossimamente */}
          {prossimi.length > 0 && (
            <section className="py-14 md:py-20 px-6 md:px-10 bg-tv-green-deep/[0.03]">
              <div className="mx-auto max-w-5xl">
                <SectionHeading dot="bg-tv-orange" label="In arrivo" title="Prossime proiezioni selezionate" />
                <div className="grid md:grid-cols-2 gap-4">
                  {prossimi.map(f => <FilmCard key={f.id} film={f} reviewsByFilm={reviewsByFilm} events={events} />)}
                </div>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};

// ── Card cineforum per la sezione "I nostri club" in home ─────────────────────
export const CineforumTeaser = () => {
  const [current, setCurrent] = useState(null);

  useEffect(() => {
    fetch(`${BACKEND_URL}/api/films`)
      .then(r => r.json())
      .then(fl => {
        const films = Array.isArray(fl) ? fl : [];
        setCurrent(films.find(f => f.status === "in_visione") || null);
      })
      .catch(() => {});
  }, []);

  return (
    <Link
      to="/cineforum"
      className="group flex flex-col rounded-[2rem] bg-white border border-tv-green-deep/10 overflow-hidden hover:shadow-[0_8px_30px_-10px_rgba(5,47,23,0.12)] hover:border-tv-green-deep/20 transition-all"
    >
      <div className="h-1.5 bg-gradient-to-r from-tv-sky to-tv-sky/60" />
      <div className="p-6 flex-1 flex flex-col gap-5">
        <div>
          <div className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-tv-green-deep/75 mb-2">
            <Film size={11} /> Cineforum
          </div>
          <p className="text-sm text-tv-green-deep/75 leading-relaxed">
            Ogni mese un film, una serata insieme. Si guarda, si discute, si condivide — un frame alla volta.
          </p>
        </div>

        {current ? (
          <div className="flex gap-3 items-start rounded-2xl bg-tv-green-deep/[0.04] p-3">
            {current.cover_url ? (
              <img src={current.cover_url} alt={current.title} className="w-10 h-14 object-cover rounded-xl shrink-0 shadow-sm" />
            ) : (
              <div className="w-10 h-14 rounded-xl bg-tv-green-deep/10 flex items-center justify-center shrink-0">
                <Film size={16} className="text-tv-green-deep/75" />
              </div>
            )}
            <div className="min-w-0">
              <div className="text-[10px] font-black uppercase tracking-widest text-tv-green-deep/75 mb-0.5">Stiamo guardando</div>
              <div className="font-bold text-tv-green-deep text-sm leading-tight truncate">{current.title}</div>
              <div className="text-xs text-tv-green-deep/75 mt-0.5 truncate">{current.director}</div>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-tv-green-deep/[0.04] p-3 text-xs text-tv-green-deep/75 italic">
            Nessuna proiezione attiva — vota i tuoi film del mese!
          </div>
        )}

        <div className="mt-auto pt-1 flex items-center justify-between">
          <span className="text-xs text-tv-green-deep/75">Proposte · Recensioni · Proiezioni</span>
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-tv-green-deep group-hover:text-tv-sky transition-colors">
            Entra nel cineforum <ArrowRight size={12} className="group-hover:translate-x-0.5 transition-transform" />
          </span>
        </div>
      </div>
    </Link>
  );
};

export default Cineforum;
