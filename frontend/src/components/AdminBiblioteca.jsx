import React, { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { toast } from "sonner";
import { BookOpen, Film, Plus, Search, Pencil, Trash2, X, RefreshCw } from "lucide-react";
import CatalogTitleInput, { fillFromCatalog } from "./CatalogTitleInput";
import { BOOK_GENRES } from "./ClubDelLibro";
import { FILM_GENRES } from "../lib/films";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

// Biblioteca del Club del Libro e Cineteca del Cineforum: tutti i libri (o film) letti/visti, proposti dai soci e
// aggiunti dallo staff (anche dai cataloghi online), da sfogliare come in libreria: per genere, autore, titolo o anno.
// Le due schermate sono la stessa: cambia solo la configurazione qui sotto.

const CONFIG = {
  libri: {
    titolo: "Biblioteca",
    intro: "Tutti i libri letti dal club, proposti dai soci e aggiunti dallo staff dai cataloghi online. Sono gli stessi della libreria sul sito.",
    nuovo: "Aggiungi libro", aggiunto: (t) => `«${t}» è nella Biblioteca.`, vuoto: "La Biblioteca è vuota. Aggiungi il primo libro!",
    Icona: BookOpen, catalogo: "book", generi: BOOK_GENRES, chiave: "key",
    autore: "author", autoreLabel: "Autore", sconosciuto: "Autore sconosciuto",
    extra: { campo: "publisher", label: "Editore" },
    vuotoScheda: { title: "", author: "", genre: "", year: "", publisher: "", cover_url: "", description: "" },
    riempi: { title: "title", author: "author", genre: "genre", year: "year", publisher: "publisher", cover_url: "cover_url", description: "description" },
    fonti: "Open Library, Google Books, SBN",
    elenco: async (api) => (await api.get("/admin/biblioteca")).data.books,
    salva: (api, voce, f, nuovo) => (voce ? api.put(`/admin/biblioteca/libri/${voce}`, f) : api.post("/admin/biblioteca", f)),
    voceDi: (b) => b.biblioteca_id,
    toglibile: (b) => !!b.biblioteca_id,
    togli: (api, b) => api.delete(`/admin/biblioteca/libri/${b.biblioteca_id}`),
    avvisoTogli: (b) => (b.book_id || b.times_proposed > 0
      ? `Togliere i dati aggiunti alla scheda di «${b.title}»? Il libro resta nella Biblioteca perché è stato letto o proposto.`
      : `Togliere «${b.title}» dalla Biblioteca?`),
    letto: (b) => !!b.book_id, lettoLabel: "Letto", meseLetto: (b) => b.reading_month,
    aggiuntoStaff: (b) => !!b.biblioteca_id && !b.book_id && !b.times_proposed,
    origini: { letti: "Letti dal club", proposti: "Proposti dai soci", aggiunti: "Aggiunti dallo staff" },
    corpo: (f) => ({ ...f, cover_url: f.cover_url || null }),
  },
  film: {
    titolo: "Cineteca",
    intro: "Tutti i film visti al Cineforum, proposti dai soci e aggiunti dallo staff dai cataloghi online. Sono gli stessi della cineteca sul sito.",
    nuovo: "Aggiungi film", aggiunto: (t) => `«${t}» è nella Cineteca.`, vuoto: "La Cineteca è vuota. Aggiungi il primo film!",
    Icona: Film, catalogo: "movie", generi: FILM_GENRES, chiave: "slug",
    autore: "director", autoreLabel: "Regista", sconosciuto: "Regista sconosciuto",
    extra: { campo: "trailer_url", label: "Trailer (indirizzo)", tipo: "url" },
    vuotoScheda: { title: "", director: "", genre: "", year: "", trailer_url: "", cover_url: "", description: "" },
    riempi: { title: "title", director: "director", genre: "genre", year: "year", trailer_url: "trailer_url", cover_url: "cover_url", description: "description" },
    fonti: "TMDB",
    elenco: async (api) => (await api.get("/admin/cineteca")).data.movies,
    salva: (api, voce, f, nuovo) => (nuovo ? api.post("/admin/movies", f) : api.put(`/admin/movies/${voce}`, f)),
    voceDi: (m) => m.slug,
    toglibile: (m) => (m.source === "staff" || m.status === "provisional") && !m.film_id && !m.proposals_count,
    togli: (api, m) => api.delete(`/admin/movies/${m.slug}`),
    avvisoTogli: (m) => `Togliere «${m.title}» dalla Cineteca?`,
    letto: (m) => !!m.watched, lettoLabel: "Visto", meseLetto: (m) => m.screening_month,
    aggiuntoStaff: (m) => m.source === "staff",
    origini: { letti: "Visti al Cineforum", proposti: "Proposti dai soci", aggiunti: "Aggiunti dallo staff" },
    corpo: (f) => {
      const n = parseInt(String(f.year || "").slice(0, 4), 10);
      return { ...f, year: Number.isFinite(n) ? n : null, cover_url: f.cover_url || null, trailer_url: f.trailer_url || null, genre: f.genre || null };
    },
    aggiorna: (api) => api.post("/admin/movies/sync"),
  },
};

const proposte = (b) => b.times_proposed ?? b.proposals_count ?? 0;

const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const mese = (ym) => {
  const [a, m] = String(ym || "").split("-");
  return m ? `${MESI[Number(m) - 1] || m} ${a}` : "";
};

// cognome dell'autore (l'ultima parola del primo autore), per ordinare come sugli scaffali
const cognome = (autore) => {
  const primo = String(autore || "").split(",")[0].trim();
  const parole = primo.split(/\s+/).filter(Boolean);
  return (parole[parole.length - 1] || "").toLowerCase();
};
const iniziale = (s) => {
  const c = String(s || "").trim().charAt(0).toUpperCase();
  return /[A-Z]/.test(c.normalize("NFD").replace(/[\u0300-\u036f]/g, "")) ? c.normalize("NFD").replace(/[\u0300-\u036f]/g, "") : "#";
};
const anno = (y) => {
  const n = parseInt(String(y || "").slice(0, 4), 10);
  return Number.isFinite(n) ? n : null;
};

const ordini = (A) => ({
  genere: {
    label: "Genere",
    gruppo: (b) => b.genre || "Senza genere",
    confronta: (a, b) => cognome(a[A]).localeCompare(cognome(b[A])) || a.title.localeCompare(b.title),
    ordineGruppi: (a, b) => (a === "Senza genere") - (b === "Senza genere") || a.localeCompare(b),
  },
  autore: {
    label: A === "director" ? "Regista" : "Autore",
    gruppo: (b) => (b[A] ? iniziale(cognome(b[A])) : (A === "director" ? "Regista sconosciuto" : "Autore sconosciuto")),
    confronta: (a, b) => cognome(a[A]).localeCompare(cognome(b[A])) || a.title.localeCompare(b.title),
    ordineGruppi: (a, b) => a.endsWith("sconosciuto") - b.endsWith("sconosciuto") || a.localeCompare(b),
  },
  titolo: {
    label: "Titolo",
    gruppo: (b) => iniziale(b.title),
    confronta: (a, b) => a.title.localeCompare(b.title),
    ordineGruppi: (a, b) => a.localeCompare(b),
  },
  anno: {
    label: "Anno",
    gruppo: (b) => (anno(b.year) ? `Anni ${Math.floor(anno(b.year) / 10) * 10}` : "Anno sconosciuto"),
    confronta: (a, b) => (anno(b.year) || 0) - (anno(a.year) || 0) || a.title.localeCompare(b.title),
    ordineGruppi: (a, b) => (a === "Anno sconosciuto") - (b === "Anno sconosciuto") || b.localeCompare(a),
  },
  proposti: {
    label: "Più proposti",
    gruppo: () => "",
    confronta: (a, b) => proposte(b) - proposte(a) || (b.votes || 0) - (a.votes || 0) || a.title.localeCompare(b.title),
    ordineGruppi: () => 0,
  },
});

const origini = (C) => ({
  tutti: { label: "Tutti", filtro: () => true },
  letti: { label: C.origini.letti, filtro: C.letto },
  proposti: { label: C.origini.proposti, filtro: (b) => proposte(b) > 0 },
  aggiunti: { label: C.origini.aggiunti, filtro: C.aggiuntoStaff },
});

const Copertina = ({ src, Icona }) => {
  const [rotta, setRotta] = useState(false);
  return src && !rotta
    ? <img src={src} alt="" loading="lazy" onError={() => setRotta(true)} className="w-14 h-20 object-cover rounded-lg shrink-0 border border-tv-green-deep/10" />
    : <div className="w-14 h-20 rounded-lg shrink-0 bg-tv-green-deep/[0.06] flex items-center justify-center text-tv-green-deep/30"><Icona size={18} aria-hidden="true" /></div>;
};

const SchedaLibro = ({ C, iniziale: valoreIniziale, nuovo, onSalva, onAnnulla }) => {
  const [f, setF] = useState(valoreIniziale);
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const campo = "w-full px-3 py-2 rounded-xl bg-white border border-tv-green-deep/15 text-sm text-tv-green-deep focus:outline-none focus:ring-2 focus:ring-tv-orange";
  const etichetta = "text-[11px] font-bold uppercase tracking-wider text-tv-green-deep/70";
  const salva = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { await onSalva(f); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={salva} className="rounded-2xl bg-white border border-tv-green-deep/10 p-4 md:p-5 space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="font-display font-black text-lg text-tv-green-deep">{nuovo ? C.nuovo : `Scheda di «${valoreIniziale.title}»`}</h3>
        <button type="button" onClick={onAnnulla} aria-label="Chiudi" className="p-1.5 rounded-lg text-tv-green-deep/60 hover:bg-tv-mint/30"><X size={16} /></button>
      </div>
      {nuovo && (
        <p className="text-sm text-tv-green-deep/70">
          Scrivi il titolo: scegliendolo dall'elenco ({C.fonti}) i dati si compilano da soli. Se non c'è, compila tu la scheda.
        </p>
      )}
      <label className="block">
        <div className={etichetta}>Titolo *</div>
        <div className="mt-1">
          {nuovo ? (
            <CatalogTitleInput id="scaffale-titolo" type={C.catalogo} className={campo} required value={f.title}
              onChange={(v) => set("title", v)}
              onPick={(d) => setF((x) => fillFromCatalog(x, d, C.riempi, { genres: C.generi }))} />
          ) : (
            <input value={f.title} disabled className={`${campo} opacity-70`} />
          )}
        </div>
      </label>
      <div className="grid sm:grid-cols-2 gap-4">
        <label>
          <div className={etichetta}>{C.autoreLabel}</div>
          <input value={f[C.autore]} onChange={(e) => set(C.autore, e.target.value)} className={`mt-1 ${campo}`} />
        </label>
        <label>
          <div className={etichetta}>Genere</div>
          <select value={f.genre} onChange={(e) => set("genre", e.target.value)} className={`mt-1 ${campo}`}>
            <option value="">—</option>
            {[...new Set([...C.generi, f.genre].filter(Boolean))].map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </label>
        <label>
          <div className={etichetta}>Anno</div>
          <input value={f.year} maxLength={10} onChange={(e) => set("year", e.target.value)} className={`mt-1 ${campo}`} />
        </label>
        <label>
          <div className={etichetta}>{C.extra.label}</div>
          <input type={C.extra.tipo || "text"} value={f[C.extra.campo]} onChange={(e) => set(C.extra.campo, e.target.value)} className={`mt-1 ${campo}`} />
        </label>
      </div>
      <label className="block">
        <div className={etichetta}>Copertina (indirizzo dell'immagine)</div>
        <input type="url" value={f.cover_url} placeholder="https://…" onChange={(e) => set("cover_url", e.target.value)} className={`mt-1 ${campo}`} />
      </label>
      <label className="block">
        <div className={etichetta}>Trama</div>
        <textarea rows={4} value={f.description} onChange={(e) => set("description", e.target.value)} className={`mt-1 ${campo} resize-y`} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className="px-5 py-2.5 rounded-full font-bold text-sm bg-tv-green-deep text-tv-cream disabled:opacity-50">
          {busy ? "Salvo…" : nuovo ? `Aggiungi alla ${C.titolo}` : "Salva"}
        </button>
        <button type="button" onClick={onAnnulla} className="px-5 py-2.5 rounded-full font-bold text-sm bg-white border border-tv-green-deep/15 text-tv-green-deep">Annulla</button>
      </div>
    </form>
  );
};

const Scaffale = ({ token, tipo }) => {
  const C = CONFIG[tipo];
  const api = useMemo(() => axios.create({ baseURL: API, headers: { Authorization: `Bearer ${token}` } }), [token]);
  const ORDINI = useMemo(() => ordini(C.autore), [C]);
  const ORIGINI = useMemo(() => origini(C), [C]);
  const [libri, setLibri] = useState(null);
  const [q, setQ] = useState("");
  const [genere, setGenere] = useState("");
  const [origine, setOrigine] = useState("tutti");
  const [ordine, setOrdine] = useState("genere");
  const [scheda, setScheda] = useState(null); // { nuovo, valore, voce }

  const carica = useCallback(() => {
    C.elenco(api).then(setLibri).catch(() => { setLibri([]); toast.error(`Non riesco a leggere la ${C.titolo}.`); });
  }, [api, C]);
  useEffect(() => { carica(); }, [carica]);

  const generi = useMemo(() => [...new Set((libri || []).map((b) => b.genre).filter(Boolean))].sort((a, b) => a.localeCompare(b)), [libri]);

  const gruppi = useMemo(() => {
    const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const parole = norm(q).split(/\s+/).filter(Boolean);
    const o = ORDINI[ordine];
    const visibili = (libri || [])
      .filter(ORIGINI[origine].filtro)
      .filter((b) => !genere || b.genre === genere)
      .filter((b) => {
        const testo = norm(`${b.title} ${b[C.autore] || ""} ${b[C.extra.campo] || ""} ${b.genre || ""}`);
        return parole.every((p) => testo.includes(p));
      })
      .sort(o.confronta);
    const mappa = new Map();
    visibili.forEach((b) => {
      const g = o.gruppo(b);
      if (!mappa.has(g)) mappa.set(g, []);
      mappa.get(g).push(b);
    });
    return { totale: visibili.length, elenco: [...mappa.entries()].sort((a, b) => o.ordineGruppi(a[0], b[0])) };
  }, [libri, q, genere, origine, ordine, ORDINI, ORIGINI, C]);

  const salva = async (f) => {
    try {
      await C.salva(api, scheda.voce, C.corpo(f), scheda.nuovo);
      toast.success(scheda.nuovo ? C.aggiunto(f.title) : "Scheda salvata.");
      setScheda(null);
      carica();
    } catch (e) {
      const d = e?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : "Salvataggio non riuscito.");
    }
  };

  const togli = async (b) => {
    if (!window.confirm(C.avvisoTogli(b))) return;
    try {
      await C.togli(api, b);
      toast.success("Fatto.");
      carica();
    } catch (e) {
      const d = e?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : "Non sono riuscito a toglierlo.");
    }
  };

  const aggiorna = async () => {
    try { await C.aggiorna(api); toast.success(`${C.titolo} aggiornata.`); carica(); }
    catch { toast.error("Aggiornamento non riuscito."); }
  };

  const apri = (b) => setScheda({
    nuovo: false, voce: C.voceDi(b),
    valore: { ...C.vuotoScheda, ...Object.fromEntries(Object.keys(C.vuotoScheda).map((k) => [k, b[k] ?? ""])) },
  });

  const selettore = "px-3 py-2 rounded-full bg-white border border-tv-green-deep/15 text-sm text-tv-green-deep focus:outline-none focus:ring-2 focus:ring-tv-orange";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display font-black text-xl text-tv-green-deep">{C.titolo}</h3>
          <p className="mt-1 text-sm text-tv-green-deep/70 max-w-2xl">
            {C.intro}{libri ? ` In tutto ${libri.length}.` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {C.aggiorna && (
            <button type="button" onClick={aggiorna}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full text-sm font-bold bg-white border border-tv-green-deep/15 text-tv-green-deep">
              <RefreshCw size={14} aria-hidden="true" /> Aggiorna
            </button>
          )}
          {!scheda && (
            <button type="button" onClick={() => setScheda({ nuovo: true, voce: null, valore: { ...C.vuotoScheda } })}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-tv-green-deep text-tv-cream font-bold text-sm hover:bg-tv-green transition-colors">
              <Plus size={16} aria-hidden="true" /> {C.nuovo}
            </button>
          )}
        </div>
      </div>

      {scheda && (
        <SchedaLibro key={scheda.voce || scheda.valore.title || "nuovo"} C={C} iniziale={scheda.valore} nuovo={scheda.nuovo}
          onSalva={salva} onAnnulla={() => setScheda(null)} />
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[14rem] max-w-md">
          <Search size={15} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-tv-green-deep/50" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Cerca titolo, ${C.autoreLabel.toLowerCase()}…`} aria-label={`Cerca nella ${C.titolo}`}
            className="w-full pl-10 pr-4 py-2 rounded-full bg-white border border-tv-green-deep/15 text-sm text-tv-green-deep focus:outline-none focus:ring-2 focus:ring-tv-orange" />
        </div>
        <label className="inline-flex items-center gap-2 text-sm text-tv-green-deep/70">
          Ordina per
          <select value={ordine} onChange={(e) => setOrdine(e.target.value)} className={selettore}>
            {Object.entries(ORDINI).map(([k, o]) => <option key={k} value={k}>{o.label}</option>)}
          </select>
        </label>
        <select value={genere} onChange={(e) => setGenere(e.target.value)} aria-label="Filtra per genere" className={selettore}>
          <option value="">Tutti i generi</option>
          {generi.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
        <select value={origine} onChange={(e) => setOrigine(e.target.value)} aria-label="Filtra per provenienza" className={selettore}>
          {Object.entries(ORIGINI).map(([k, o]) => <option key={k} value={k}>{o.label}</option>)}
        </select>
      </div>

      {libri === null ? (
        <p className="text-sm text-tv-green-deep/60">Caricamento…</p>
      ) : gruppi.totale === 0 ? (
        <div className="rounded-[2rem] p-10 bg-white border border-tv-green-deep/10 text-center text-tv-green-deep/60">
          {libri.length === 0 ? C.vuoto : "Niente con questi filtri."}
        </div>
      ) : (
        <div className="space-y-6">
          {gruppi.elenco.map(([nome, voci]) => (
            <section key={nome || "tutti"}>
              {nome && (
                <h4 className="mb-2 text-xs font-black uppercase tracking-widest text-tv-green-deep/60">
                  {nome} <span className="text-tv-green-deep/40">· {voci.length}</span>
                </h4>
              )}
              <ul className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
                {voci.map((b) => (
                  <li key={b[C.chiave]} className="flex gap-3 p-3 rounded-2xl bg-white border border-tv-green-deep/10">
                    <Copertina src={b.cover_url} Icona={C.Icona} />
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-sm text-tv-green-deep leading-snug line-clamp-2">{b.title}</p>
                      <p className="text-xs text-tv-green-deep/70 truncate">{b[C.autore] || C.sconosciuto}</p>
                      <p className="text-[11px] text-tv-green-deep/55 truncate">{[b.genre, b.year, tipo === "libri" ? b.publisher : null].filter(Boolean).join(" · ")}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {C.letto(b) && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-tv-green/20 text-tv-green-deep">{C.lettoLabel}{C.meseLetto(b) ? ` · ${mese(C.meseLetto(b))}` : ""}</span>}
                        {proposte(b) > 0 && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-tv-orange/15 text-tv-green-deep">Proposto {proposte(b) === 1 ? "1 volta" : `${proposte(b)} volte`}{b.winner ? " · vinto" : ""}</span>}
                        {C.aggiuntoStaff(b) && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-tv-sky/40 text-tv-green-deep">Aggiunto</span>}
                      </div>
                    </div>
                    <div className="flex flex-col gap-1">
                      <button type="button" onClick={() => apri(b)} aria-label={`Modifica la scheda di ${b.title}`} title="Modifica la scheda"
                        className="p-1.5 rounded-lg text-tv-green-deep/50 hover:text-tv-green-deep hover:bg-tv-mint/30"><Pencil size={14} /></button>
                      {C.toglibile(b) && (
                        <button type="button" onClick={() => togli(b)} aria-label={`Togli ${b.title} dalla ${C.titolo}`} title={`Togli dalla ${C.titolo}`}
                          className="p-1.5 rounded-lg text-tv-green-deep/50 hover:text-tv-bordeaux hover:bg-tv-bordeaux/10"><Trash2 size={14} /></button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
};

const Biblioteca = ({ token }) => <Scaffale token={token} tipo="libri" />;
export const Cineteca = ({ token }) => <Scaffale token={token} tipo="film" />;

export default Biblioteca;
