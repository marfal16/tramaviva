import React, { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { toast } from "sonner";
import { Image as ImageIcon, RefreshCw, Search, Trash2, Star, BadgeCheck, Plus, Pencil, X } from "lucide-react";
import CatalogTitleInput, { fillFromCatalog } from "./CatalogTitleInput";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

const fmt = (iso) =>
  iso ? new Date(iso).toLocaleString("it-IT", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "mai";

const Stat = ({ label, value, tone = "" }) => (
  <div className="rounded-2xl bg-white border border-tv-green-deep/10 p-4">
    <div className="text-[11px] font-bold uppercase tracking-wider text-tv-green-deep/60">{label}</div>
    <div className={`mt-1 font-display font-black text-2xl text-tv-green-deep ${tone}`}>{value}</div>
  </div>
);

// Scheda di un gioco: la usano l'aggiunta, la correzione e i giochi da sistemare
const VUOTO = { title: "", players_min: "", players_max: "", playtime_min: "", playtime_max: "", year: "", age_min: "",
  designers: "", categories: [], cover_url: "", cover_credit: "", image_data: "", wikidata_id: "", anteprima: "" };

export const schedaDaGioco = (g) => ({
  ...VUOTO,
  title: g.title || "",
  players_min: g.players_min ?? "", players_max: g.players_max ?? "",
  playtime_min: g.playtime_min ?? "", playtime_max: g.playtime_max ?? "",
  year: g.year ?? "", age_min: g.age_min ?? "",
  designers: (g.designers || []).join(", "),
  categories: g.categories || [],
  anteprima: g.cover_cdn || "",
});

const payload = (f) => {
  const num = (v) => (v === "" || v === null || v === undefined ? null : Number(v));
  return {
    title: f.title.trim(), players_min: num(f.players_min), players_max: num(f.players_max),
    playtime_min: num(f.playtime_min), playtime_max: num(f.playtime_max), year: num(f.year), age_min: num(f.age_min),
    designers: String(f.designers || "").split(",").map((d) => d.trim()).filter(Boolean).slice(0, 6),
    categories: f.categories || [],
    cover_url: f.image_data ? null : (f.cover_url || null), cover_credit: f.cover_credit || null,
    image_data: f.image_data || null, wikidata_id: f.wikidata_id || null,
  };
};

const SchedaGioco = ({ valore, onChange, categories, conCatalogo = false, onSalva, onAnnulla, salvaTesto = "Salva", busy = false }) => {
  const f = valore;
  const set = (k, v) => onChange({ ...f, [k]: v });
  const campo = "w-full px-3 py-2 rounded-xl bg-white border border-tv-green-deep/15 text-sm text-tv-green-deep focus:outline-none focus:ring-2 focus:ring-tv-orange";
  const corto = "w-24 px-3 py-2 rounded-xl bg-white border border-tv-green-deep/15 text-sm text-tv-green-deep";
  const etichetta = "text-[11px] font-bold uppercase tracking-wider text-tv-green-deep/70";
  const foto = (file) => {
    if (!file) return;
    if (file.size > 5_000_000) { toast.error("La foto è troppo grande (massimo 5 MB)."); return; }
    const r = new FileReader();
    r.onload = () => onChange({ ...f, image_data: r.result, anteprima: r.result, cover_url: "", cover_credit: "" });
    r.readAsDataURL(file);
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSalva(payload(f)); }} className="rounded-2xl bg-white border border-tv-green-deep/10 p-4 md:p-5 space-y-4">
      <div>
        <label htmlFor="gioco-nome" className={etichetta}>Nome del gioco *</label>
        <div className="mt-1">
          {conCatalogo ? (
            <CatalogTitleInput id="gioco-nome" type="game" className={campo} required value={f.title}
              onChange={(v) => set("title", v)}
              onPick={(d) => onChange({
                ...fillFromCatalog(f, d, { title: "title", players_min: "players_min", players_max: "players_max",
                  playtime_min: "playtime_min", playtime_max: "playtime_max", year: "year", age_min: "age_min",
                  cover_url: "cover_url", cover_credit: "cover_credit", wikidata_id: "wikidata_id" }),
                designers: (d.designers || []).join(", ") || f.designers,
                anteprima: d.cover_url || f.anteprima, image_data: "",
              })} />
          ) : (
            <input id="gioco-nome" required minLength={2} value={f.title} onChange={(e) => set("title", e.target.value)} className={campo} />
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-3">
        <div>
          <div className={etichetta}>Giocatori</div>
          <div className="mt-1 flex items-center gap-2">
            <input type="number" min="1" value={f.players_min} onChange={(e) => set("players_min", e.target.value)} className={corto} aria-label="Giocatori minimo" />–
            <input type="number" min="1" value={f.players_max} onChange={(e) => set("players_max", e.target.value)} className={corto} aria-label="Giocatori massimo" />
          </div>
        </div>
        <div>
          <div className={etichetta}>Durata (minuti)</div>
          <div className="mt-1 flex items-center gap-2">
            <input type="number" min="1" value={f.playtime_min} onChange={(e) => set("playtime_min", e.target.value)} className={corto} aria-label="Durata minima" />–
            <input type="number" min="1" value={f.playtime_max} onChange={(e) => set("playtime_max", e.target.value)} className={corto} aria-label="Durata massima" />
          </div>
        </div>
        <label>
          <div className={etichetta}>Anno</div>
          <input type="number" min="1000" max="2100" value={f.year} onChange={(e) => set("year", e.target.value)} className={`mt-1 ${corto}`} />
        </label>
        <label>
          <div className={etichetta}>Età minima</div>
          <input type="number" min="0" max="99" value={f.age_min} onChange={(e) => set("age_min", e.target.value)} className={`mt-1 ${corto}`} />
        </label>
      </div>
      <label className="block">
        <div className={etichetta}>Autori del gioco <span className="normal-case font-normal">(separati da virgola)</span></div>
        <input value={f.designers} onChange={(e) => set("designers", e.target.value)} className={`mt-1 ${campo}`} />
      </label>
      {categories.length > 0 && (
        <div>
          <div className={etichetta}>Categorie</div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {categories.map((c) => {
              const on = (f.categories || []).includes(c.slug);
              return (
                <button key={c.slug} type="button" aria-pressed={on}
                  onClick={() => set("categories", on ? f.categories.filter((x) => x !== c.slug) : [...(f.categories || []), c.slug])}
                  className={`px-2.5 py-1 rounded-full border text-xs ${on ? "bg-tv-green-deep text-tv-cream border-tv-green-deep" : "bg-white border-tv-green-deep/15 text-tv-green-deep"}`}>{c.title}</button>
              );
            })}
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-end gap-4">
        {f.anteprima ? <img src={f.anteprima} alt="" className="w-16 h-20 object-cover rounded-lg border border-tv-green-deep/10" />
          : <div className="w-16 h-20 rounded-lg bg-tv-green-deep/[0.06]" aria-hidden="true" />}
        <div className="flex-1 min-w-[14rem] space-y-2">
          <label className="block">
            <div className={etichetta}>Copertina: indirizzo dell'immagine</div>
            <input type="url" value={f.cover_url} placeholder="https://…" onChange={(e) => onChange({ ...f, cover_url: e.target.value, anteprima: e.target.value, image_data: "" })} className={`mt-1 ${campo}`} />
          </label>
          <label className="inline-flex items-center gap-2 text-xs font-bold text-tv-green-deep cursor-pointer">
            <ImageIcon size={14} aria-hidden="true" /> oppure carica una foto
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => foto(e.target.files?.[0])} />
          </label>
          {f.cover_credit && <p className="text-[11px] text-tv-green-deep/60">Foto: {f.cover_credit}</p>}
        </div>
      </div>
      <div className="flex flex-wrap gap-2 pt-1">
        <button type="submit" disabled={busy} className="px-5 py-2.5 rounded-full font-bold text-sm bg-tv-green-deep text-tv-cream disabled:opacity-50">{busy ? "Salvo…" : salvaTesto}</button>
        {onAnnulla && <button type="button" onClick={onAnnulla} className="px-5 py-2.5 rounded-full font-bold text-sm bg-white border border-tv-green-deep/15 text-tv-green-deep">Annulla</button>}
      </div>
    </form>
  );
};

// Giochi da sistemare: quelli aggiunti dai soci e i nomi scritti a mano nelle serate
const TargetSearch = ({ onChoose }) => {
  const [q, setQ] = useState("");
  const [res, setRes] = useState([]);
  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) { setRes([]); return undefined; }
    const h = setTimeout(() => axios.get(`${API}/boardgames/search`, { params: { q: t } }).then((r) => setRes(r.data.filter((g) => !g.slug.startsWith("tv-")))).catch(() => setRes([])), 250);
    return () => clearTimeout(h);
  }, [q]);
  return (
    <div className="relative">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cerca il gioco giusto nel catalogo…" aria-label="Cerca il gioco giusto nel catalogo"
        className="w-full px-3 py-2 rounded-full bg-white border border-tv-green-deep/15 text-xs text-tv-green-deep focus:outline-none focus:ring-2 focus:ring-tv-orange" />
      {res.length > 0 && (
        <ul className="absolute z-10 left-0 right-0 mt-1 rounded-xl bg-white border border-tv-green-deep/10 shadow-lg max-h-56 overflow-auto">
          {res.map((g) => (
            <li key={g.slug}>
              <button type="button" onClick={() => { onChoose(g); setQ(""); setRes([]); }} className="w-full text-left px-3 py-2 text-xs hover:bg-tv-orange/15">
                <strong>{g.title}</strong>{g.year ? ` · ${g.year}` : ""}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const PendingGames = ({ token, categories }) => {
  const headers = { Authorization: `Bearer ${token}` };
  const [data, setData] = useState(null);
  const [editing, setEditing] = useState(null);
  const load = useCallback(() => {
    axios.get(`${API}/admin/boardgames/pending`, { headers }).then((r) => setData(r.data)).catch(() => setData({ games: [], free_names: [] }));
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [load]);

  const run = async (fn, ok) => {
    try { await fn(); toast.success(ok); load(); } catch (e) { toast.error(e?.response?.data?.detail || "Operazione non riuscita."); }
  };
  const merge = (g, target) => {
    if (!window.confirm(`Unire «${g.title}» a «${target.title}»? Serate e recensioni passano su «${target.title}».`)) return;
    run(() => axios.post(`${API}/admin/boardgames/${g.slug}/merge`, { into: target.slug }, { headers }), `Unito a ${target.title}.`);
  };
  const approve = (g) => run(() => axios.post(`${API}/admin/boardgames/${g.slug}/approve`, null, { headers }), `${g.title} resta nel catalogo.`);
  const remove = (g) => {
    if (!window.confirm(`Togliere «${g.title}» dal catalogo? Nelle serate resterà come nome scritto a mano; le sue recensioni si cancellano.`)) return;
    run(() => axios.delete(`${API}/admin/boardgames/${g.slug}`, { headers }), "Gioco tolto.");
  };
  const linkFree = (f, target) => run(
    () => axios.post(`${API}/admin/boardgames/free-names/link`, { free_name: f.name, into: target?.slug }, { headers }),
    target ? `«${f.name}» ora è ${target.title}.` : `Creato il gioco «${f.name}».`,
  );
  const saveEdit = (dati) => run(() => axios.put(`${API}/admin/boardgames/${editing.slug}`, dati, { headers }), "Scheda aggiornata.")
    .then(() => setEditing(null));
  const apriModifica = async (g) => {
    if (editing?.slug === g.slug) { setEditing(null); return; }
    try {
      const r = await axios.get(`${API}/boardgames/${g.slug}`);
      setEditing({ slug: g.slug, scheda: schedaDaGioco(r.data) });
    } catch { setEditing({ slug: g.slug, scheda: schedaDaGioco(g) }); }
  };

  if (!data) return null;
  const empty = data.games.length === 0 && data.free_names.length === 0;
  return (
    <div>
      <h3 className="font-display font-black text-xl text-tv-green-deep">Aggiunti dai soci {!empty && <span className="text-tv-orange">({data.games.length + data.free_names.length})</span>}</h3>
      <p className="mt-1 text-sm text-tv-green-deep/70 max-w-2xl">
        Giochi aggiunti dai soci perché non erano nel catalogo, e nomi scritti a mano nelle serate. Se era già nel catalogo
        con un altro nome, uniscilo; se è giusto, tienilo, completandone la scheda se serve.
      </p>
      {empty ? (
        <p className="mt-3 text-sm text-tv-green-deep/60">Niente da sistemare. 🎉</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {data.games.map((g) => (
            <li key={g.slug} className="rounded-2xl bg-white border border-tv-orange/40 p-4">
              <div className="flex gap-3">
                {g.cover_cdn ? <img src={g.cover_cdn} alt="" className="w-12 h-16 object-cover rounded-lg" /> : <div className="w-12 h-16 rounded-lg bg-tv-orange/20" aria-hidden="true" />}
                <div className="flex-1 min-w-0 text-sm">
                  <div className="font-bold text-tv-green-deep">{g.title} <span className="ml-1 text-[10px] font-black uppercase tracking-wider text-tv-orange">Nuovo</span></div>
                  <div className="text-xs text-tv-green-deep/65">
                    {[g.players_min || g.players_max ? `${g.players_min || "?"}–${g.players_max || "?"} giocatori` : null, g.playtime_min ? `${g.playtime_min}–${g.playtime_max || "?"} min` : null].filter(Boolean).join(" · ") || "Senza dettagli"}
                    {` · ${g.pledges} ${g.pledges === 1 ? "serata" : "serate"} · ${g.reviews} ${g.reviews === 1 ? "recensione" : "recensioni"}`}
                  </div>
                  {g.suggestions.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="text-xs text-tv-green-deep/60">Forse è:</span>
                      {g.suggestions.map((s) => (
                        <button key={s.slug} type="button" onClick={() => merge(g, s)} className="px-2.5 py-1 rounded-full text-xs font-bold bg-tv-green/25 text-tv-green-deep hover:bg-tv-green/45">
                          {s.title}{s.year ? ` (${s.year})` : ""}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="mt-2 max-w-sm"><TargetSearch onChoose={(t) => merge(g, t)} /></div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" onClick={() => approve(g)} className="px-3 py-1.5 rounded-full text-xs font-bold bg-tv-green-deep text-tv-cream">Va bene così</button>
                    <button type="button" onClick={() => apriModifica(g)} className="px-3 py-1.5 rounded-full text-xs font-bold bg-white border border-tv-green-deep/15 text-tv-green-deep">Modifica</button>
                    <button type="button" onClick={() => remove(g)} className="px-3 py-1.5 rounded-full text-xs font-bold text-tv-bordeaux hover:bg-tv-bordeaux/10">Togli</button>
                  </div>
                  {editing?.slug === g.slug && (
                    <div className="mt-3">
                      <SchedaGioco valore={editing.scheda} onChange={(v) => setEditing({ ...editing, scheda: v })} categories={categories}
                        onSalva={saveEdit} onAnnulla={() => setEditing(null)} />
                    </div>
                  )}
                </div>
              </div>
            </li>
          ))}
          {data.free_names.map((f) => (
            <li key={f.name} className="rounded-2xl bg-white border border-dashed border-tv-green-deep/25 p-4 text-sm">
              <div className="font-bold text-tv-green-deep">«{f.name}» <span className="font-normal text-xs text-tv-green-deep/60">scritto a mano · {f.pledges} {f.pledges === 1 ? "volta" : "volte"}</span></div>
              {f.suggestions.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-tv-green-deep/60">Forse è:</span>
                  {f.suggestions.map((s) => (
                    <button key={s.slug} type="button" onClick={() => linkFree(f, s)} className="px-2.5 py-1 rounded-full text-xs font-bold bg-tv-green/25 text-tv-green-deep hover:bg-tv-green/45">{s.title}</button>
                  ))}
                </div>
              )}
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <div className="w-full max-w-sm"><TargetSearch onChoose={(t) => linkFree(f, t)} /></div>
                <button type="button" onClick={() => linkFree(f, null)} className="px-3 py-1.5 rounded-full text-xs font-bold bg-tv-green-deep text-tv-cream">Crea il gioco «{f.name}»</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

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
      <p className="mt-1 text-sm text-tv-green-deep/70">Si pubblicano subito: qui le vedi tutte e togli quelle fuori luogo.</p>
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

// Catalogo dei giochi da tavolo de La Trama è Tratta: si aggiungono giochi (da un catalogo online o a mano), si
// correggono quelli con dati sbagliati o incompleti e si moderano le recensioni.
const Scheda = ({ attiva, onClick, children }) => (
  <button type="button" onClick={onClick} aria-pressed={attiva}
    className={`px-4 py-2 rounded-full text-sm font-bold transition-colors ${attiva ? "bg-tv-green-deep text-tv-cream" : "text-tv-green-deep/60 hover:bg-tv-green-deep/8"}`}>
    {children}
  </button>
);

const AggiungiGioco = ({ token, categories, onAggiunto }) => {
  const [scheda, setScheda] = useState(VUOTO);
  const [giro, setGiro] = useState(0); // dopo ogni aggiunta il modulo riparte da zero
  const [busy, setBusy] = useState(false);
  const salva = async (dati) => {
    setBusy(true);
    try {
      await axios.post(`${API}/admin/boardgames`, dati, { headers: { Authorization: `Bearer ${token}` } });
      toast.success(`«${dati.title}» aggiunto al catalogo.`);
      setScheda({ ...VUOTO });
      setGiro((n) => n + 1);
      onAggiunto();
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Non sono riuscito ad aggiungerlo.");
    } finally { setBusy(false); }
  };
  return (
    <div className="max-w-3xl space-y-3">
      <div>
        <h3 className="font-display font-black text-xl text-tv-green-deep">Aggiungi un gioco</h3>
        <p className="mt-1 text-sm text-tv-green-deep/70">
          Scrivi il nome: se il gioco è nel catalogo online (Wikidata) sceglilo dall'elenco e i dati si compilano da soli.
          Se non c'è, compila tu la scheda.
        </p>
      </div>
      <SchedaGioco key={giro} valore={scheda} onChange={setScheda} categories={categories} conCatalogo onSalva={salva}
        salvaTesto="Aggiungi al catalogo" busy={busy} />
    </div>
  );
};

const CorreggiGioco = ({ token, categories }) => {
  const [q, setQ] = useState("");
  const [results, setResults] = useState([]);
  const [aperto, setAperto] = useState(null); // { slug, title, scheda }
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setResults([]); return undefined; }
    const t = setTimeout(() => {
      axios.get(`${API}/boardgames/search`, { params: { q: term, limit: 12 } }).then((r) => setResults(r.data)).catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  const apri = async (g) => {
    try {
      const r = await axios.get(`${API}/boardgames/${g.slug}`);
      setAperto({ slug: g.slug, title: r.data.title, scheda: schedaDaGioco(r.data) });
    } catch { toast.error("Non riesco ad aprire la scheda."); }
  };
  const salva = async (dati) => {
    setBusy(true);
    try {
      await axios.put(`${API}/admin/boardgames/${aperto.slug}`, dati, { headers: { Authorization: `Bearer ${token}` } });
      toast.success("Scheda corretta.");
      setAperto(null);
      setQ("");
    } catch (e) {
      toast.error(e?.response?.data?.detail || "Correzione non riuscita.");
    } finally { setBusy(false); }
  };
  return (
    <div className="max-w-3xl space-y-3">
      <div>
        <h3 className="font-display font-black text-xl text-tv-green-deep">Correggi un gioco del catalogo</h3>
        <p className="mt-1 text-sm text-tv-green-deep/70">Cerca il gioco con dati incompleti o sbagliati, aprilo e correggi la scheda.</p>
      </div>
      {aperto ? (
        <>
          <button type="button" onClick={() => setAperto(null)} className="inline-flex items-center gap-1 text-sm font-bold text-tv-green-deep/70 hover:text-tv-green-deep">
            <X size={14} aria-hidden="true" /> Chiudi «{aperto.title}»
          </button>
          <SchedaGioco valore={aperto.scheda} onChange={(v) => setAperto({ ...aperto, scheda: v })} categories={categories}
            onSalva={salva} onAnnulla={() => setAperto(null)} salvaTesto="Salva la correzione" busy={busy} />
        </>
      ) : (
        <div>
          <div className="relative">
            <Search size={15} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-tv-green-deep/50" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Es. Catan, Dixit…" aria-label="Cerca un gioco del catalogo"
              className="w-full pl-10 pr-4 py-2.5 rounded-full bg-white border border-tv-green-deep/15 text-sm text-tv-green-deep focus:outline-none focus:ring-2 focus:ring-tv-orange" />
          </div>
          {results.length > 0 && (
            <ul className="mt-3 divide-y divide-tv-green-deep/10 rounded-2xl bg-white border border-tv-green-deep/10 overflow-hidden">
              {results.map((g) => {
                const manca = [!g.cover_cdn && "copertina", !(g.players_min || g.players_max) && "giocatori", !g.playtime_min && "durata", !g.year && "anno"].filter(Boolean);
                return (
                  <li key={g.slug}>
                    <button type="button" onClick={() => apri(g)} className="w-full text-left flex items-center gap-3 p-3 hover:bg-tv-mint/20">
                      {g.cover_cdn ? <img src={g.cover_cdn} alt="" className="w-8 h-11 object-cover rounded" /> : <div className="w-8 h-11 rounded bg-tv-green-deep/10" />}
                      <div className="flex-1 min-w-0 text-sm">
                        <div className="font-bold text-tv-green-deep truncate">{g.title}{g.year ? ` (${g.year})` : ""}</div>
                        <div className={`text-xs ${manca.length ? "text-tv-orange" : "text-tv-green-deep/60"}`}>
                          {manca.length ? `Manca: ${manca.join(", ")}` : "Scheda completa"}
                        </div>
                      </div>
                      <Pencil size={14} aria-hidden="true" className="text-tv-green-deep/50" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

export const BoardGamesManager = ({ token }) => {
  const headers = { Authorization: `Bearer ${token}` };
  const [vista, setVista] = useState("aggiungi");
  const [status, setStatus] = useState(null);
  const [categories, setCategories] = useState([]);
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState(null); // { done, total }
  const stopRef = useRef(false);

  const load = useCallback(() => {
    axios.get(`${API}/admin/boardgames/status`, { headers }).then((r) => setStatus(r.data)).catch(() => toast.error("Non riesco a leggere lo stato del catalogo."));
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); return () => { stopRef.current = true; }; }, [load]);
  useEffect(() => {
    axios.get(`${API}/boardgames/rows`, { params: { per_row: 4 } }).then((r) => setCategories(r.data.categories || [])).catch(() => {});
  }, []);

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

  const copertineDaFare = (status?.covers_pending || 0) + (status?.covers_failed || 0);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display font-black text-2xl text-tv-green-deep">Catalogo dei giochi da tavolo</h2>
        <p className="mt-2 text-sm text-tv-green-deep/75 max-w-2xl">
          È il catalogo da cui i soci scelgono i giochi che portano alle serate («Porto io»).
          {status ? (status.total === 1 ? " Oggi c'è 1 gioco." : ` Oggi ci sono ${status.total} giochi.`) : ""}
        </p>
      </div>

      <div className="flex gap-1 p-1 bg-tv-green-deep/5 rounded-2xl w-fit flex-wrap">
        <Scheda attiva={vista === "aggiungi"} onClick={() => setVista("aggiungi")}><span className="inline-flex items-center gap-1.5"><Plus size={14} aria-hidden="true" />Aggiungi</span></Scheda>
        <Scheda attiva={vista === "correggi"} onClick={() => setVista("correggi")}><span className="inline-flex items-center gap-1.5"><Pencil size={14} aria-hidden="true" />Correggi</span></Scheda>
        <Scheda attiva={vista === "recensioni"} onClick={() => setVista("recensioni")}><span className="inline-flex items-center gap-1.5"><Star size={14} aria-hidden="true" />Recensioni</span></Scheda>
      </div>

      {vista === "aggiungi" && <AggiungiGioco token={token} categories={categories} onAggiunto={load} />}

      {vista === "correggi" && (
        <div className="space-y-10">
          <CorreggiGioco token={token} categories={categories} />
          <PendingGames token={token} categories={categories} />
          {copertineDaFare > 0 && (
            <div className="max-w-3xl">
              <h3 className="font-display font-black text-xl text-tv-green-deep">Copertine da copiare</h3>
              <p className="mt-1 text-sm text-tv-green-deep/70">
                {status.covers_pending} copertine non sono ancora copiate su Cloudinary{status.covers_failed ? `, ${status.covers_failed} non sono riuscite` : ""}.
              </p>
              <div className="mt-3 flex flex-wrap gap-3">
                {busy === "covers" ? (
                  <button type="button" onClick={() => { stopRef.current = true; }} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full font-bold text-sm bg-white border border-tv-green-deep/15 text-tv-green-deep">
                    Ferma la copia
                  </button>
                ) : (
                  <>
                    {status.covers_pending > 0 && (
                      <button type="button" disabled={!!busy} onClick={() => copyCovers(false)}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full font-bold text-sm bg-tv-orange text-tv-green-deep hover:bg-tv-orange/85 disabled:opacity-40">
                        <ImageIcon size={15} aria-hidden="true" /> Copia le copertine
                      </button>
                    )}
                    {status.covers_failed > 0 && (
                      <button type="button" onClick={() => copyCovers(true)} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full font-bold text-sm bg-white border border-tv-green-deep/15 text-tv-green-deep hover:bg-tv-sky/30">
                        <RefreshCw size={15} aria-hidden="true" /> Riprova quelle non riuscite
                      </button>
                    )}
                  </>
                )}
              </div>
              {progress && (
                <div role="status" className="mt-3 max-w-xl">
                  <div className="flex justify-between text-xs font-bold text-tv-green-deep/75">
                    <span>Copia delle copertine…</span>
                    <span>{progress.done} / {progress.total}</span>
                  </div>
                  <div className="mt-2 h-2 rounded-full bg-tv-green-deep/10 overflow-hidden">
                    <div className="h-full bg-tv-orange transition-all" style={{ width: `${progress.total ? (100 * progress.done) / progress.total : 0}%` }} />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {vista === "recensioni" && <ReviewsManager token={token} />}
    </div>
  );
};

export default BoardGamesManager;
