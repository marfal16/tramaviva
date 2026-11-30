import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "sonner";
import { Crown, Heart, RefreshCw } from "lucide-react";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;
const fmt = (iso) => new Date(iso).toLocaleString("it-IT", { weekday: "short", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

// Cineforum per serata: proposte e like dei prenotati, scelta del film in caso di parità, film aggiunti dai soci
export const CineEveningsManager = ({ token }) => {
  const headers = { Authorization: `Bearer ${token}` };
  const [evenings, setEvenings] = useState(null);
  const [pending, setPending] = useState([]);
  const load = useCallback(() => {
    axios.get(`${API}/admin/cine-evenings`, { headers }).then((r) => setEvenings(r.data)).catch(() => setEvenings([]));
    axios.get(`${API}/admin/movies/pending`, { headers }).then((r) => setPending(r.data)).catch(() => setPending([]));
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const run = async (fn, ok) => {
    try { await fn(); toast.success(ok); load(); } catch (e) { toast.error(e?.response?.data?.detail || "Operazione non riuscita."); }
  };
  const choose = (ev, pick) => {
    if (!window.confirm(`Scegliere «${pick.movie?.title}» come film di «${ev.event.title}»?`)) return;
    run(() => axios.post(`${API}/admin/events/${ev.event.id}/movie-winner`, { movie_slug: pick.movie.slug }, { headers }), "Film della serata scelto.");
  };

  return (
    <div className="space-y-8 mb-10">
      <div>
        <div className="flex items-center gap-3">
          <h2 className="font-display font-black text-2xl text-tv-green-deep">Serate di cineforum</h2>
          <button type="button" onClick={() => run(() => axios.post(`${API}/admin/movies/sync`, null, { headers }), "Cineteca aggiornata.")}
            className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-white border border-tv-green-deep/15 text-tv-green-deep">
            <RefreshCw size={12} aria-hidden="true" /> Aggiorna la cineteca
          </button>
        </div>
        <p className="mt-1 text-sm text-tv-green-deep/70 max-w-2xl">
          Gli eventi della categoria «Cineforum»: i prenotati propongono un film (uno a testa) e mettono like. Il voto si chiude 2 giorni
          prima e vince il film con più like. In caso di parità, o se volete cambiarlo, lo scegliete qui.
        </p>
        {evenings === null ? <p className="mt-3 text-sm text-tv-green-deep/60">Caricamento…</p> : evenings.length === 0 ? (
          <p className="mt-3 text-sm text-tv-green-deep/60">Nessuna serata di cineforum in programma. Create un evento con categoria «Cineforum».</p>
        ) : (
          <ul className="mt-4 space-y-3">
            {evenings.map((ev) => (
              <li key={ev.event.id} className="rounded-2xl bg-white border border-tv-green-deep/10 p-4">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <strong className="text-tv-green-deep">{ev.event.title}</strong>
                  <span className="text-sm text-tv-green-deep/65">{new Date(ev.event.date).toLocaleDateString("it-IT", { day: "numeric", month: "long" })}{ev.event.time ? ` · ${ev.event.time}` : ""}</span>
                  <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${ev.open ? "bg-tv-sky/30 text-tv-green-deep" : ev.winner ? "bg-tv-green/30 text-tv-green-deep" : ev.tie.length ? "bg-tv-orange/30 text-tv-green-deep" : "bg-tv-green-deep/10 text-tv-green-deep"}`}>
                    {ev.mode === "monthly" ? "Voto del mese" : ev.open ? `Voto aperto fino a ${fmt(ev.deadline)}` : ev.winner ? "Film scelto" : ev.tie.length ? "Parità: scegli tu" : "Voto chiuso"}
                  </span>
                </div>
                {ev.picks.length === 0 ? <p className="mt-2 text-sm text-tv-green-deep/60">{ev.mode === "monthly" ? "Per le serate fino a dicembre 2026 il film si sceglie col voto del mese, qui sotto." : "Ancora nessuna proposta."}</p> : (
                  <ul className="mt-3 divide-y divide-tv-green-deep/10">
                    {ev.picks.map((p) => (
                      <li key={p.id} className="py-2 flex items-center gap-3">
                        {p.movie?.cover_url ? <img src={p.movie.cover_url} alt="" className="w-8 h-12 object-cover rounded" /> : <div className="w-8 h-12 rounded bg-tv-sky/30" />}
                        <div className="flex-1 min-w-0 text-sm">
                          <div className="font-bold text-tv-green-deep truncate">{p.winner && <Crown size={13} className="inline mr-1 text-tv-bordeaux" aria-label="Film scelto" />}{p.movie?.title}</div>
                          <div className="text-xs text-tv-green-deep/60">{[p.movie?.director, p.movie?.year].filter(Boolean).join(" · ")}</div>
                        </div>
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-tv-green-deep/70"><Heart size={12} aria-hidden="true" /> {p.likes}</span>
                        {!p.winner && (
                          <button type="button" onClick={() => choose(ev, p)} className="px-3 py-1.5 rounded-full text-xs font-bold bg-tv-green-deep text-tv-cream">Scegli questo</button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {pending.length > 0 && (
        <div>
          <h3 className="font-display font-black text-xl text-tv-green-deep">Film aggiunti dai soci <span className="text-tv-sky">({pending.length})</span></h3>
          <p className="mt-1 text-sm text-tv-green-deep/70">Se un film c'era già con un altro titolo, uniscilo; se è giusto, tienilo.</p>
          <ul className="mt-3 space-y-2">
            {pending.map((m) => (
              <li key={m.slug} className="rounded-2xl bg-white border border-tv-sky/50 p-3 flex flex-wrap items-center gap-3 text-sm">
                {m.cover_url ? <img src={m.cover_url} alt="" className="w-8 h-12 object-cover rounded" /> : <div className="w-8 h-12 rounded bg-tv-sky/30" />}
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-tv-green-deep">{m.title}</div>
                  <div className="text-xs text-tv-green-deep/60">{[m.director, m.year, m.genre].filter(Boolean).join(" · ")} · proposto in {m.picks} {m.picks === 1 ? "serata" : "serate"}</div>
                  {m.suggestions.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <span className="text-xs text-tv-green-deep/60">Forse è:</span>
                      {m.suggestions.map((s) => (
                        <button key={s.slug} type="button" className="px-2.5 py-1 rounded-full text-xs font-bold bg-tv-green/25 text-tv-green-deep"
                          onClick={() => window.confirm(`Unire «${m.title}» a «${s.title}»?`) && run(() => axios.post(`${API}/admin/movies/${m.slug}/merge`, { into: s.slug }, { headers }), `Unito a ${s.title}.`)}>
                          {s.title}{s.director ? ` (${s.director})` : ""}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <button type="button" onClick={() => run(() => axios.post(`${API}/admin/movies/${m.slug}/approve`, null, { headers }), `${m.title} resta nella cineteca.`)} className="px-3 py-1.5 rounded-full text-xs font-bold bg-tv-green-deep text-tv-cream">Va bene così</button>
                {m.picks === 0 && (
                  <button type="button" onClick={() => window.confirm(`Togliere «${m.title}»?`) && run(() => axios.delete(`${API}/admin/movies/${m.slug}`, { headers }), "Film tolto.")} className="px-3 py-1.5 rounded-full text-xs font-bold text-tv-bordeaux hover:bg-tv-bordeaux/10">Togli</button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

export default CineEveningsManager;
