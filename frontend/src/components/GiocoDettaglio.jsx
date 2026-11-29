import React, { useEffect, useState } from "react";
import axios from "axios";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, BadgeCheck, CalendarDays, Clock, ExternalLink, Loader2, Star, Trash2, Trophy, Users } from "lucide-react";
import Navbar from "./Navbar";
import Footer from "./Footer";
import { GameCover, RatingLine, Stars, playersText, timeText } from "./GameBits";
import { PrivacyCheckbox, RecaptchaNotice } from "./PrivacyCheckbox";
import { recaptchaHeaders, useRecaptcha, antiSpamMessage } from "../lib/recaptcha";
import { PRIVACY_VERSION } from "../lib/legal";
import { useAuth } from "../context/AuthContext";
import { forgetReviewToken, getAllBookingTokens, getReviewTokens, rememberReviewToken } from "../lib/bookings";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const COMPLEXITY = { low: "Facile da imparare", medium: "Media difficoltà", high: "Per giocatori esperti" };
const VERIFIED = { socio: "Socio Trama Viva", giocato: "Giocato a una nostra serata" };
const fmtDate = (iso) => new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" });

const StarInput = ({ value, onChange }) => (
  <div role="radiogroup" aria-label="Voto" className="flex gap-1">
    {[1, 2, 3, 4, 5].map((i) => (
      <button
        key={i}
        type="button"
        role="radio"
        aria-checked={value === i}
        aria-label={`${i} ${i === 1 ? "stella" : "stelle"}`}
        onClick={() => onChange(i)}
        className="p-1 rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-tv-orange"
      >
        <Star size={26} className={i <= value ? "fill-tv-orange text-tv-orange" : "text-tv-green-deep/25 hover:text-tv-orange/60"} />
      </button>
    ))}
  </div>
);

const ReviewForm = ({ slug, onSaved, existing }) => {
  const { user, token } = useAuth();
  const [rating, setRating] = useState(existing?.rating || 0);
  const [text, setText] = useState(existing?.text || "");
  const [name, setName] = useState("");
  const [privacy, setPrivacy] = useState(false);
  const [busy, setBusy] = useState(false);
  useRecaptcha();

  const submit = async (e) => {
    e.preventDefault();
    if (!rating) { toast.error("Scegli da 1 a 5 stelle."); return; }
    if (!user && name.trim().length < 2) { toast.error("Scrivi il tuo nome."); return; }
    if (!privacy) { toast.error("Per pubblicare devi accettare l'informativa sulla privacy."); return; }
    setBusy(true);
    try {
      const tokens = getAllBookingTokens();
      const r = await axios.post(`${API}/boardgames/${encodeURIComponent(slug)}/reviews`, {
        rating, text, author_name: user ? undefined : name.trim(), privacy_accepted: true, privacy_version: PRIVACY_VERSION,
      }, {
        headers: {
          ...(await recaptchaHeaders("game_review")),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(tokens.length ? { "X-Booking-Tokens": tokens.join(",") } : {}),
        },
      });
      if (r.data.edit_token) rememberReviewToken(r.data.id, r.data.edit_token);
      toast.success(r.data.updated ? "Recensione aggiornata, grazie!" : "Recensione pubblicata, grazie!");
      if (!r.data.updated) { setText(""); setRating(0); }
      setPrivacy(false);
      onSaved();
    } catch (err) {
      toast.error(antiSpamMessage(err) || err?.response?.data?.detail || "Non siamo riusciti a pubblicarla. Riprova.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="rounded-[2rem] bg-white border border-tv-green-deep/10 p-6 md:p-7 space-y-4" aria-label="Scrivi una recensione">
      <div>
        <h3 className="font-display font-black text-xl text-tv-green-deep">{existing ? "Modifica la tua recensione" : "Hai giocato a questo gioco?"}</h3>
        <p className="mt-1 text-sm text-tv-green-deep/70">
          Se sei socio o l'hai giocato a una nostra serata, la recensione avrà il bollino <strong>verificata</strong>.
        </p>
      </div>
      <StarInput value={rating} onChange={setRating} />
      <div>
        <label htmlFor="rev-text" className="text-sm font-bold text-tv-green-deep">Cosa ne pensi? <span className="font-normal text-tv-green-deep/60">(facoltativo)</span></label>
        <textarea
          id="rev-text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={2000}
          rows={4}
          placeholder="Per chi è adatto, cosa ti è piaciuto, se lo rigiocheresti…"
          className="mt-1.5 w-full px-4 py-3 rounded-2xl bg-tv-cream/50 border border-tv-green-deep/15 text-sm text-tv-green-deep focus:outline-none focus:ring-2 focus:ring-tv-orange"
        />
      </div>
      {user ? (
        <p className="text-xs text-tv-green-deep/65">Pubblichi come <strong>{user.name}</strong> (nome e iniziale del cognome).</p>
      ) : (
        <div>
          <label htmlFor="rev-name" className="text-sm font-bold text-tv-green-deep">Il tuo nome</label>
          <input
            id="rev-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
            autoComplete="given-name"
            placeholder="Nome e iniziale del cognome"
            className="mt-1.5 w-full px-4 py-2.5 rounded-full bg-tv-cream/50 border border-tv-green-deep/15 text-sm text-tv-green-deep focus:outline-none focus:ring-2 focus:ring-tv-orange"
          />
          <p className="mt-1 text-xs text-tv-green-deep/60">
            Hai un account? <Link to={`/login?next=${encodeURIComponent(window.location.pathname)}`} className="font-bold underline">Accedi</Link> per pubblicare con il tuo profilo.
          </p>
        </div>
      )}
      <PrivacyCheckbox id="rev-privacy" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} purpose="pubblicare la recensione con il nome indicato" />
      <button type="submit" disabled={busy} className="inline-flex items-center gap-2 px-6 py-3 rounded-full font-bold text-sm bg-tv-green-deep text-tv-cream hover:bg-tv-green-deep/85 disabled:opacity-60">
        {busy && <Loader2 size={15} className="animate-spin" aria-hidden="true" />} {existing ? "Aggiorna la recensione" : "Pubblica la recensione"}
      </button>
      <RecaptchaNotice />
    </form>
  );
};

export const GiocoDettaglio = () => {
  const { slug } = useParams();
  const { token } = useAuth();
  const [game, setGame] = useState(undefined);
  const [reload, setReload] = useState(0);

  useEffect(() => { window.scrollTo(0, 0); }, [slug]);
  useEffect(() => {
    let alive = true;
    const reviewTokens = Object.values(getReviewTokens());
    axios.get(`${API}/boardgames/${encodeURIComponent(slug)}`, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(reviewTokens.length ? { "X-Review-Tokens": reviewTokens.join(",") } : {}),
      },
    })
      .then((r) => { if (alive) setGame(r.data); })
      .catch(() => { if (alive) setGame(null); });
    return () => { alive = false; };
  }, [slug, token, reload]);

  useEffect(() => {
    if (!game) return undefined;
    const prev = document.title;
    document.title = `${game.title} — La Trama è Tratta`;
    return () => { document.title = prev; };
  }, [game]);

  const removeReview = async (r) => {
    try {
      const tokens = getReviewTokens();
      await axios.delete(`${API}/boardgames/${encodeURIComponent(slug)}/reviews/${r.id}`, {
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(tokens[r.id] ? { "X-Review-Token": tokens[r.id] } : {}) },
      });
      forgetReviewToken(r.id);
      toast.success("Recensione tolta.");
      setReload((n) => n + 1);
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Non siamo riusciti a toglierla.");
    }
  };

  const shell = (children) => (
    <div className="App bg-tv-cream min-h-screen">
      <Navbar />
      <main id="main" className="pt-32 pb-20 md:pt-40"><div className="mx-auto max-w-6xl px-6 md:px-10">{children}</div></main>
      <Footer />
    </div>
  );

  if (game === undefined) return shell(<p className="text-tv-green-deep/75">Caricamento…</p>);
  if (game === null) {
    return shell(
      <>
        <h1 className="font-display font-black text-4xl text-tv-green-deep">Gioco non trovato</h1>
        <Link to="/la-trama-e-tratta/ludoteca" className="mt-6 inline-flex items-center gap-2 font-bold text-tv-green-deep underline">
          <ArrowLeft size={16} aria-hidden="true" /> Torna alla ludoteca
        </Link>
      </>,
    );
  }

  const mine = game.reviews.find((r) => r.mine);
  const facts = [
    playersText(game) && { icon: Users, text: playersText(game) },
    timeText(game) && { icon: Clock, text: timeText(game) },
    game.age_min && { icon: null, text: `Dai ${game.age_min} anni` },
    game.complexity && { icon: null, text: COMPLEXITY[game.complexity] },
  ].filter(Boolean);

  return shell(
    <>
      <Link to="/la-trama-e-tratta/ludoteca" className="inline-flex items-center gap-2 text-sm font-bold text-tv-green-deep/75 hover:text-tv-green-deep mb-8">
        <ArrowLeft size={16} aria-hidden="true" /> Ludoteca
      </Link>

      <section className="grid md:grid-cols-[minmax(0,300px)_1fr] gap-8 md:gap-12 items-start">
        <GameCover game={game} className="w-full max-w-[300px] aspect-[3/4] rounded-[1.75rem] shadow-[0_18px_40px_-20px_rgba(5,47,23,0.5)]" />
        <div>
          <div className="flex flex-wrap gap-2">
            {game.status === "provisional" && (
              <span className="px-3 py-1 rounded-full text-xs font-bold bg-tv-orange text-tv-green-deep">Nuovo · aggiunto da un socio</span>
            )}
            {(game.categories || []).map((c, i) => (
              <Link key={c} to={`/la-trama-e-tratta/ludoteca?categoria=${c}`} className="px-3 py-1 rounded-full text-xs font-bold bg-tv-orange/20 text-tv-green-deep hover:bg-tv-orange/35">
                {game.category_titles?.[i] || c}
              </Link>
            ))}
          </div>
          <h1 className="mt-4 font-display font-black text-4xl md:text-6xl leading-[0.95] text-tv-green-deep">{game.title}</h1>
          {game.year && <div className="mt-2 text-tv-green-deep/60 font-semibold">{game.year}{game.designers?.length ? ` · ${game.designers.join(", ")}` : ""}</div>}
          <RatingLine rating={game.rating} className="mt-4 text-sm" />
          <ul className="mt-5 flex flex-wrap gap-2">
            {facts.map((f) => (
              <li key={f.text} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white border border-tv-green-deep/10 text-sm font-semibold text-tv-green-deep">
                {f.icon && <f.icon size={14} aria-hidden="true" />} {f.text}
              </li>
            ))}
          </ul>
          {(game.tags?.length > 0 || game.awards?.length > 0) && (
            <div className="mt-5 space-y-2 text-sm text-tv-green-deep/75">
              {game.tags?.length > 0 && <p><strong className="text-tv-green-deep">Meccaniche:</strong> {game.tags.join(", ")}</p>}
              {game.awards?.length > 0 && <p className="inline-flex items-center gap-1.5"><Trophy size={14} aria-hidden="true" className="text-tv-orange" /> {game.awards.join(", ")}</p>}
            </div>
          )}
          {game.tramaroll_url && (
            <a href={game.tramaroll_url} target="_blank" rel="noopener noreferrer" className="mt-6 inline-flex items-center gap-2 text-sm font-bold text-tv-green-deep underline underline-offset-4">
              Scheda completa su TramaRoll <ExternalLink size={13} aria-hidden="true" /><span className="sr-only">(si apre in una nuova scheda)</span>
            </a>
          )}
          {game.cover_credit && <p className="mt-2 text-[11px] text-tv-green-deep/45 line-clamp-2">Copertina: {game.cover_credit}</p>}
        </div>
      </section>

      {game.evenings?.length > 0 && (
        <section className="mt-14" aria-labelledby="gioco-serate">
          <h2 id="gioco-serate" className="font-display font-black text-2xl text-tv-green-deep">Alle nostre serate</h2>
          <ul className="mt-4 flex flex-wrap gap-2">
            {game.evenings.map((ev) => (
              <li key={ev.id}>
                <Link to={`/eventi/${ev.slug || ev.id}`} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white border border-tv-green-deep/10 text-sm font-semibold text-tv-green-deep hover:bg-tv-sky/30">
                  <CalendarDays size={14} aria-hidden="true" /> {ev.title.trim()} · {fmtDate(ev.date)}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-14 grid lg:grid-cols-[1fr_minmax(0,420px)] gap-8 items-start" aria-labelledby="gioco-recensioni">
        <div>
          <h2 id="gioco-recensioni" className="font-display font-black text-2xl text-tv-green-deep">
            Recensioni {game.reviews.length > 0 && <span className="text-tv-green-deep/50 text-lg">({game.reviews.length})</span>}
          </h2>
          {game.reviews.length === 0 ? (
            <p className="mt-3 text-tv-green-deep/75">Ancora nessuna recensione: sii il primo a dire la tua.</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {game.reviews.map((r) => (
                <li key={r.id} className="rounded-2xl bg-white border border-tv-green-deep/10 p-5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <Stars value={r.rating} size={14} />
                    <span className="sr-only">{r.rating} su 5</span>
                    <strong className="text-sm text-tv-green-deep">{r.author}</strong>
                    {r.verified && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-tv-green/25 text-tv-green-deep">
                        <BadgeCheck size={12} aria-hidden="true" /> Verificata · {VERIFIED[r.verified]}
                      </span>
                    )}
                    <span className="text-xs text-tv-green-deep/50">{r.created_at ? fmtDate(r.created_at) : ""}</span>
                    {r.mine && (
                      <button type="button" onClick={() => removeReview(r)} aria-label="Togli la tua recensione" className="ml-auto p-1.5 rounded-full text-tv-green-deep/50 hover:text-tv-bordeaux hover:bg-tv-bordeaux/10">
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  {r.text && <p className="mt-2 text-sm text-tv-green-deep/85 leading-relaxed whitespace-pre-line">{r.text}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <ReviewForm key={mine?.id || "new"} slug={game.slug} existing={token ? mine : null} onSaved={() => setReload((n) => n + 1)} />
      </section>
    </>,
  );
};

export default GiocoDettaglio;
