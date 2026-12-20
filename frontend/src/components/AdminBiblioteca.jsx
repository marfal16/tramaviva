import React, { useCallback, useEffect, useMemo, useState } from "react";
import axios from "axios";
import { toast } from "sonner";
import { BookOpen, Plus, Search, Pencil, Trash2, X } from "lucide-react";
import CatalogTitleInput, { fillFromCatalog } from "./CatalogTitleInput";
import { BOOK_GENRES } from "./ClubDelLibro";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

// Biblioteca del Club del Libro: tutti i libri letti, proposti dai soci e aggiunti dallo staff (anche dai cataloghi
// online), da sfogliare come in libreria: per genere, per autore, per titolo o per anno.

const VUOTO = { title: "", author: "", genre: "", year: "", publisher: "", cover_url: "", description: "" };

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

const ORDINI = {
  genere: {
    label: "Genere",
    gruppo: (b) => b.genre || "Senza genere",
    confronta: (a, b) => cognome(a.author).localeCompare(cognome(b.author)) || a.title.localeCompare(b.title),
    ordineGruppi: (a, b) => (a === "Senza genere") - (b === "Senza genere") || a.localeCompare(b),
  },
  autore: {
    label: "Autore",
    gruppo: (b) => (b.author ? iniziale(cognome(b.author)) : "Autore sconosciuto"),
    confronta: (a, b) => cognome(a.author).localeCompare(cognome(b.author)) || a.title.localeCompare(b.title),
    ordineGruppi: (a, b) => (a === "Autore sconosciuto") - (b === "Autore sconosciuto") || a.localeCompare(b),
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
    confronta: (a, b) => b.times_proposed - a.times_proposed || b.votes - a.votes || a.title.localeCompare(b.title),
    ordineGruppi: () => 0,
  },
};

const ORIGINI = {
  tutti: { label: "Tutti", filtro: () => true },
  letti: { label: "Letti dal club", filtro: (b) => !!b.book_id },
  proposti: { label: "Proposti dai soci", filtro: (b) => b.times_proposed > 0 },
  aggiunti: { label: "Aggiunti dallo staff", filtro: (b) => !!b.biblioteca_id && !b.book_id && !b.times_proposed },
};

const Copertina = ({ src }) => {
  const [rotta, setRotta] = useState(false);
  return src && !rotta
    ? <img src={src} alt="" loading="lazy" onError={() => setRotta(true)} className="w-14 h-20 object-cover rounded-lg shrink-0 border border-tv-green-deep/10" />
    : <div className="w-14 h-20 rounded-lg shrink-0 bg-tv-green-deep/[0.06] flex items-center justify-center text-tv-green-deep/30"><BookOpen size={18} aria-hidden="true" /></div>;
};

const SchedaLibro = ({ iniziale: valoreIniziale, nuovo, onSalva, onAnnulla }) => {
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
        <h3 className="font-display font-black text-lg text-tv-green-deep">{nuovo ? "Aggiungi un libro" : `Scheda di «${valoreIniziale.title}»`}</h3>
        <button type="button" onClick={onAnnulla} aria-label="Chiudi" className="p-1.5 rounded-lg text-tv-green-deep/60 hover:bg-tv-mint/30"><X size={16} /></button>
      </div>
      {nuovo && (
        <p className="text-sm text-tv-green-deep/70">
          Scrivi il titolo: scegliendo il libro dall'elenco (Open Library, Google Books, SBN) i dati si compilano da soli. Se non c'è, compila tu la scheda.
        </p>
      )}
      <label className="block">
        <div className={etichetta}>Titolo *</div>
        <div className="mt-1">
          {nuovo ? (
            <CatalogTitleInput id="biblioteca-titolo" type="book" className={campo} required value={f.title}
              onChange={(v) => set("title", v)}
              onPick={(d) => setF((x) => fillFromCatalog(x, d,
                { title: "title", author: "author", genre: "genre", year: "year", publisher: "publisher", cover_url: "cover_url", description: "description" },
                { genres: BOOK_GENRES }))} />
          ) : (
            <input value={f.title} disabled className={`${campo} opacity-70`} />
          )}
        </div>
      </label>
      <div className="grid sm:grid-cols-2 gap-4">
        <label>
          <div className={etichetta}>Autore</div>
          <input value={f.author} onChange={(e) => set("author", e.target.value)} className={`mt-1 ${campo}`} />
        </label>
        <label>
          <div className={etichetta}>Genere</div>
          <select value={f.genre} onChange={(e) => set("genre", e.target.value)} className={`mt-1 ${campo}`}>
            <option value="">—</option>
            {[...new Set([...BOOK_GENRES, f.genre].filter(Boolean))].map((g) => <option key={g} value={g}>{g}</option>)}
          </select>
        </label>
        <label>
          <div className={etichetta}>Anno</div>
          <input value={f.year} maxLength={10} onChange={(e) => set("year", e.target.value)} className={`mt-1 ${campo}`} />
        </label>
        <label>
          <div className={etichetta}>Editore</div>
          <input value={f.publisher} onChange={(e) => set("publisher", e.target.value)} className={`mt-1 ${campo}`} />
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
          {busy ? "Salvo…" : nuovo ? "Aggiungi alla Biblioteca" : "Salva"}
        </button>
        <button type="button" onClick={onAnnulla} className="px-5 py-2.5 rounded-full font-bold text-sm bg-white border border-tv-green-deep/15 text-tv-green-deep">Annulla</button>
      </div>
    </form>
  );
};

const Biblioteca = ({ token }) => {
  const headers = { Authorization: `Bearer ${token}` };
  const [libri, setLibri] = useState(null);
  const [q, setQ] = useState("");
  const [genere, setGenere] = useState("");
  const [origine, setOrigine] = useState("tutti");
  const [ordine, setOrdine] = useState("genere");
  const [scheda, setScheda] = useState(null); // { nuovo, valore, voce }

  const carica = useCallback(() => {
    axios.get(`${API}/admin/biblioteca`, { headers }).then((r) => setLibri(r.data.books)).catch(() => { setLibri([]); toast.error("Non riesco a leggere la Biblioteca."); });
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps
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
        const testo = norm(`${b.title} ${b.author} ${b.publisher} ${b.genre}`);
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
  }, [libri, q, genere, origine, ordine]);

  const salva = async (f) => {
    const corpo = { ...f, cover_url: f.cover_url || null };
    try {
      if (scheda.voce) await axios.put(`${API}/admin/biblioteca/libri/${scheda.voce}`, corpo, { headers });
      else await axios.post(`${API}/admin/biblioteca`, corpo, { headers });
      toast.success(scheda.nuovo ? `«${f.title}» è nella Biblioteca.` : "Scheda salvata.");
      setScheda(null);
      carica();
    } catch (e) {
      const d = e?.response?.data?.detail;
      toast.error(typeof d === "string" ? d : "Salvataggio non riuscito.");
    }
  };

  const togli = async (b) => {
    const resta = b.book_id || b.times_proposed > 0;
    const msg = resta
      ? `Togliere i dati aggiunti alla scheda di «${b.title}»? Il libro resta nella Biblioteca perché è stato letto o proposto.`
      : `Togliere «${b.title}» dalla Biblioteca?`;
    if (!window.confirm(msg)) return;
    try {
      await axios.delete(`${API}/admin/biblioteca/libri/${b.biblioteca_id}`, { headers });
      toast.success("Fatto.");
      carica();
    } catch { toast.error("Non sono riuscito a toglierlo."); }
  };

  const apri = (b) => setScheda({
    nuovo: false, voce: b.biblioteca_id,
    valore: { ...VUOTO, ...Object.fromEntries(Object.keys(VUOTO).map((k) => [k, b[k] || ""])) },
  });

  const selettore = "px-3 py-2 rounded-full bg-white border border-tv-green-deep/15 text-sm text-tv-green-deep focus:outline-none focus:ring-2 focus:ring-tv-orange";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display font-black text-xl text-tv-green-deep">Biblioteca</h3>
          <p className="mt-1 text-sm text-tv-green-deep/70 max-w-2xl">
            Tutti i libri letti dal club, proposti dai soci e aggiunti dallo staff dai cataloghi online. Sono gli stessi della libreria sul sito.
            {libri ? ` In tutto ${libri.length}.` : ""}
          </p>
        </div>
        {!scheda && (
          <button type="button" onClick={() => setScheda({ nuovo: true, voce: null, valore: { ...VUOTO } })}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-tv-green-deep text-tv-cream font-bold text-sm hover:bg-tv-green transition-colors">
            <Plus size={16} aria-hidden="true" /> Aggiungi libro
          </button>
        )}
      </div>

      {scheda && (
        <SchedaLibro key={scheda.voce || scheda.valore.title || "nuovo"} iniziale={scheda.valore} nuovo={scheda.nuovo}
          onSalva={salva} onAnnulla={() => setScheda(null)} />
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[14rem] max-w-md">
          <Search size={15} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-tv-green-deep/50" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cerca titolo, autore, editore…" aria-label="Cerca nella Biblioteca"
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
          {libri.length === 0 ? "La Biblioteca è vuota. Aggiungi il primo libro!" : "Nessun libro con questi filtri."}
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
                  <li key={b.key} className="flex gap-3 p-3 rounded-2xl bg-white border border-tv-green-deep/10">
                    <Copertina src={b.cover_url} />
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-sm text-tv-green-deep leading-snug line-clamp-2">{b.title}</p>
                      <p className="text-xs text-tv-green-deep/70 truncate">{b.author || "Autore sconosciuto"}</p>
                      <p className="text-[11px] text-tv-green-deep/55 truncate">{[b.genre, b.year, b.publisher].filter(Boolean).join(" · ")}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {b.book_id && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-tv-green/20 text-tv-green-deep">Letto{b.reading_month ? ` · ${mese(b.reading_month)}` : ""}</span>}
                        {b.times_proposed > 0 && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-tv-orange/15 text-tv-green-deep">Proposto {b.times_proposed === 1 ? "1 volta" : `${b.times_proposed} volte`}{b.winner ? " · vinto" : ""}</span>}
                        {b.biblioteca_id && !b.book_id && !b.times_proposed && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-tv-sky/40 text-tv-green-deep">Aggiunto</span>}
                      </div>
                    </div>
                    <div className="flex flex-col gap-1">
                      <button type="button" onClick={() => apri(b)} aria-label={`Modifica la scheda di ${b.title}`} title="Modifica la scheda"
                        className="p-1.5 rounded-lg text-tv-green-deep/50 hover:text-tv-green-deep hover:bg-tv-mint/30"><Pencil size={14} /></button>
                      {b.biblioteca_id && (
                        <button type="button" onClick={() => togli(b)} aria-label={`Togli ${b.title} dalla Biblioteca`} title="Togli dalla Biblioteca"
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

export default Biblioteca;
