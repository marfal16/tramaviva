import React, { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { toast } from "sonner";
import { Upload, Image as ImageIcon, RefreshCw, Search, ExternalLink, Trash2, Star, BadgeCheck } from "lucide-react";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

const fmt = (iso) =>
  iso ? new Date(iso).toLocaleString("it-IT", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "mai";

const Stat = ({ label, value, tone = "" }) => (
  <div className="rounded-2xl bg-white border border-tv-green-deep/10 p-4">
    <div className="text-[11px] font-bold uppercase tracking-wider text-tv-green-deep/60">{label}</div>
    <div className={`mt-1 font-display font-black text-2xl text-tv-green-deep ${tone}`}>{value}</div>
  </div>
);

// Recensioni dei giochi: le ultime pubblicate, con la possibilità di toglierle
const ReviewsManager = ({ token }) => {
  const headers = { Authorization: `Bearer ${token}` };
  const [reviews, setReviews] = useState(null);
  const load = useCallback(() => {
    axios.get(`${API}/admin/game-reviews`, { headers }).then((r) => setReviews(r.data)).catch(() => setReviews([]));
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);
  const remove = async (r) => {
    if (!window.confirm(`Togliere la recensione di ${r.author_name} a ${r.game_title}?`)) return;
    try {
      await axios.delete(`${API}/admin/game-reviews/${r.id}`, { headers });
      toast.success("Recensione tolta.");
      load();
    } catch { toast.error("Non sono riuscito a toglierla."); }
  };
  return (
    <div>
      <h3 className="font-display font-black text-xl text-tv-green-deep">Recensioni dei giochi</h3>
      <p className="mt-1 text-sm text-tv-green-deep/70">Si pubblicano subito. Qui le vedi tutte e puoi togliere quelle fuori luogo.</p>
      {reviews === null ? (
        <p className="mt-3 text-sm text-tv-green-deep/60">Caricamento…</p>
      ) : reviews.length === 0 ? (
        <p className="mt-3 text-sm text-tv-green-deep/60">Ancora nessuna recensione.</p>
      ) : (
        <ul className="mt-3 divide-y divide-tv-green-deep/10 rounded-2xl bg-white border border-tv-green-deep/10 overflow-hidden">
          {reviews.map((r) => (
            <li key={r.id} className="p-4 flex gap-3">
              <div className="flex-1 min-w-0 text-sm">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <a href={`/la-trama-e-tratta/giochi/${r.game_slug}`} target="_blank" rel="noopener noreferrer" className="font-bold text-tv-green-deep hover:underline">{r.game_title}</a>
                  <span className="inline-flex items-center gap-0.5 text-tv-orange"><Star size={12} className="fill-current" aria-hidden="true" />{r.rating}</span>
                  <span className="text-tv-green-deep/70">{r.author_name}{r.user_id ? " · con account" : ""}</span>
                  {r.verified && <span className="inline-flex items-center gap-1 text-[11px] font-bold text-tv-green-deep"><BadgeCheck size={12} aria-hidden="true" />{r.verified === "socio" ? "socio" : "ha giocato"}</span>}
                  <span className="text-xs text-tv-green-deep/50">{fmt(r.created_at)}</span>
                </div>
                {r.text && <p className="mt-1 text-tv-green-deep/80 whitespace-pre-line line-clamp-4">{r.text}</p>}
              </div>
              <button type="button" onClick={() => remove(r)} aria-label={`Togli la recensione di ${r.author_name}`} className="self-start p-2 rounded-full text-tv-green-deep/50 hover:text-tv-bordeaux hover:bg-tv-bordeaux/10">
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

// Catalogo dei giochi da tavolo de La Trama è Tratta: si importa il file esportato da TramaRoll, poi si
// ricopiano le copertine su Cloudinary (a gruppi, perché ogni richiesta al server ha poco tempo a disposizione).
export const BoardGamesManager = ({ token }) => {
  const headers = { Authorization: `Bearer ${token}` };
  const [status, setStatus] = useState(null);
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState(null); // { done, total }
  const [q, setQ] = useState("");
  const [results, setResults] = useState([]);
  const stopRef = useRef(false);
  const fileRef = useRef(null);

  const load = useCallback(() => {
    axios.get(`${API}/admin/boardgames/status`, { headers }).then((r) => setStatus(r.data)).catch(() => toast.error("Non riesco a leggere lo stato del catalogo."));
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); return () => { stopRef.current = true; }; }, [load]);

  const importFile = async (file) => {
    if (!file) return;
    setBusy("import");
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data?.games)) throw new Error("Il file non contiene l'elenco «games» esportato da TramaRoll.");
      const r = await axios.post(`${API}/admin/boardgames/import`, { source: data.source || "tramaroll", games: data.games }, { headers });
      setStatus(r.data);
      toast.success(`Catalogo aggiornato: ${r.data.added} giochi nuovi, ${r.data.updated} aggiornati.`);
    } catch (e) {
      const detail = e?.response?.data?.detail;
      toast.error(typeof detail === "string" ? detail : e.message || "Importazione non riuscita.");
    } finally {
      setBusy("");
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const copyCovers = async (retryFailed = false) => {
    stopRef.current = false;
    setBusy("covers");
    const total = (status?.covers_pending || 0) + (retryFailed ? status?.covers_failed || 0 : 0);
    setProgress({ done: 0, total });
    let done = 0;
    let first = true;
    try {
      while (!stopRef.current) {
        const r = await axios.post(`${API}/admin/boardgames/covers`, null, {
          headers, params: { limit: 8, retry_failed: retryFailed && first },
        });
        first = false;
        done += r.data.copied + r.data.failed;
        setStatus(r.data);
        setProgress({ done, total: Math.max(total, done + r.data.covers_pending) });
        if (r.data.covers_pending === 0 || r.data.copied + r.data.failed === 0) break;
      }
      if (!stopRef.current) toast.success("Copertine copiate.");
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Copia interrotta: riprova, riparte da dove si era fermata.");
    } finally {
      setBusy("");
      setProgress(null);
    }
  };

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setResults([]); return undefined; }
    const t = setTimeout(() => {
      axios.get(`${API}/boardgames/search`, { params: { q: term } }).then((r) => setResults(r.data)).catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display font-black text-2xl text-tv-green-deep">Catalogo dei giochi da tavolo</h2>
        <p className="mt-2 text-sm text-tv-green-deep/75 max-w-2xl">
          È il catalogo da cui i soci scelgono i giochi che portano alle serate («Porto io»). Si copia da TramaRoll:
          lancia lì <code className="px-1.5 py-0.5 rounded bg-tv-green-deep/[0.07]">npm run catalog:export-boardgames:prod</code> e
          carica qui il file <code className="px-1.5 py-0.5 rounded bg-tv-green-deep/[0.07]">tramaroll-giochi.json</code>.
          Ricaricarlo aggiorna i giochi esistenti senza duplicarli.
        </p>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Stat label="Giochi in catalogo" value={status ? status.total : "…"} />
        <Stat label="Copertine copiate" value={status ? status.covers_done : "…"} />
        <Stat label="Da copiare" value={status ? status.covers_pending : "…"} tone={status?.covers_pending ? "text-tv-orange" : ""} />
        <Stat label="Non riuscite" value={status ? status.covers_failed : "…"} tone={status?.covers_failed ? "text-tv-bordeaux" : ""} />
      </div>
      <p className="text-xs text-tv-green-deep/60">Ultimo aggiornamento: {fmt(status?.last_import)}</p>

      <div className="flex flex-wrap gap-3">
        <label className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-full font-bold text-sm bg-tv-green-deep text-tv-cream cursor-pointer hover:bg-tv-green-deep/85 ${busy ? "opacity-50 pointer-events-none" : ""}`}>
          <Upload size={15} aria-hidden="true" />
          {busy === "import" ? "Importazione…" : "Carica il file da TramaRoll"}
          <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" onChange={(e) => importFile(e.target.files?.[0])} />
        </label>
        {busy === "covers" ? (
          <button type="button" onClick={() => { stopRef.current = true; }} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full font-bold text-sm bg-white border border-tv-green-deep/15 text-tv-green-deep">
            Ferma la copia
          </button>
        ) : (
          <button
            type="button"
            disabled={!!busy || !status?.covers_pending}
            onClick={() => copyCovers(false)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full font-bold text-sm bg-tv-orange text-tv-green-deep hover:bg-tv-orange/85 disabled:opacity-40"
          >
            <ImageIcon size={15} aria-hidden="true" /> Copia le copertine su Cloudinary
          </button>
        )}
        {!busy && status?.covers_failed > 0 && (
          <button type="button" onClick={() => copyCovers(true)} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full font-bold text-sm bg-white border border-tv-green-deep/15 text-tv-green-deep hover:bg-tv-sky/30">
            <RefreshCw size={15} aria-hidden="true" /> Riprova quelle non riuscite
          </button>
        )}
      </div>

      {progress && (
        <div role="status" className="max-w-xl">
          <div className="flex justify-between text-xs font-bold text-tv-green-deep/75">
            <span>Copia delle copertine…</span>
            <span>{progress.done} / {progress.total}</span>
          </div>
          <div className="mt-2 h-2 rounded-full bg-tv-green-deep/10 overflow-hidden">
            <div className="h-full bg-tv-orange transition-all" style={{ width: `${progress.total ? (100 * progress.done) / progress.total : 0}%` }} />
          </div>
          <p className="mt-2 text-xs text-tv-green-deep/60">Tieni aperta questa pagina finché non finisce. Se la chiudi, riprendi da qui: riparte da dove si era fermata.</p>
        </div>
      )}

      <div className="max-w-xl">
        <label htmlFor="bg-search" className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/75">Prova la ricerca</label>
        <div className="mt-2 relative">
          <Search size={15} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-tv-green-deep/50" />
          <input
            id="bg-search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Es. Catan, Dixit…"
            className="w-full pl-10 pr-4 py-2.5 rounded-full bg-white border border-tv-green-deep/15 text-sm text-tv-green-deep focus:outline-none focus:ring-2 focus:ring-tv-orange"
          />
        </div>
        {results.length > 0 && (
          <ul className="mt-3 divide-y divide-tv-green-deep/10 rounded-2xl bg-white border border-tv-green-deep/10 overflow-hidden">
            {results.map((g) => (
              <li key={g.slug} className="flex items-center gap-3 p-3">
                {g.cover_cdn ? <img src={g.cover_cdn} alt="" className="w-8 h-11 object-cover rounded" /> : <div className="w-8 h-11 rounded bg-tv-green-deep/10" />}
                <div className="flex-1 min-w-0 text-sm">
                  <div className="font-bold text-tv-green-deep truncate">{g.title}{g.year ? ` (${g.year})` : ""}</div>
                  <div className="text-xs text-tv-green-deep/60">{g.cover_cdn ? "Copertina copiata" : "Senza copertina"}</div>
                </div>
                {g.tramaroll_url && (
                  <a href={g.tramaroll_url} target="_blank" rel="noopener noreferrer" className="text-tv-green-deep/60 hover:text-tv-green-deep" aria-label={`Apri ${g.title} su TramaRoll`}>
                    <ExternalLink size={15} aria-hidden="true" />
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <ReviewsManager token={token} />
    </div>
  );
};

export default BoardGamesManager;
