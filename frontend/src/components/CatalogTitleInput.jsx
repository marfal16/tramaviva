import React, { useEffect, useId, useRef, useState } from "react";
import { BookOpen, Dices, Film, Loader2, Check, Search } from "lucide-react";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

// Copertina nei suggerimenti: se il catalogo non ce l'ha (immagine che non si carica) resta l'icona
const Thumb = ({ src, Icon }) => {
  const [broken, setBroken] = useState(false);
  const box = "w-9 h-[3.25rem] rounded-md shrink-0 bg-tv-cream";
  return src && !broken
    ? <img src={src} alt="" loading="lazy" onError={() => setBroken(true)} className={`${box} object-cover`} />
    : <span className={`${box} flex items-center justify-center text-tv-green-deep/30`}><Icon size={16} aria-hidden="true" /></span>;
};

// Campo "Titolo" dei moduli di proposta: mentre il socio scrive, cerca il libro (Open Library, Wikipedia)
// o il film (TMDB) e, scelto il risultato giusto, passa a onPick tutti i dati per riempire il resto del modulo.
// missingOnly: modifica di una scheda già salvata; c'è il pulsante per cercare il titolo com'è e si completano
// solo i campi vuoti (lo fa onPick con fillFromCatalog, qui cambiano solo i testi).
const CatalogTitleInput = ({ id, type = "book", value, onChange, onPick, className = "", required = false, searchNow = false, missingOnly = false }) => {
  const [results, setResults] = useState([]);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [loadingPick, setLoadingPick] = useState(null);
  const [active, setActive] = useState(-1);
  const [picked, setPicked] = useState(null);
  const [typed, setTyped] = useState(searchNow); // si cerca quando il titolo l'ha scritto il socio (o già scritto altrove)
  const reqId = useRef(0);
  const listId = useId();
  const Icon = type === "movie" ? Film : type === "game" ? Dices : BookOpen;

  useEffect(() => {
    const q = (value || "").trim();
    if (!typed || q.length < 3) { setResults([]); setSearching(false); return undefined; }
    const id = ++reqId.current;
    setSearching(true);
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`${API}/catalog/search?type=${type}&q=${encodeURIComponent(q)}`);
        const d = r.ok ? await r.json() : { results: [] };
        if (id !== reqId.current) return;
        setResults(d.results || []);
        setActive(-1);
        setOpen(true);
      } catch {
        if (id === reqId.current) setResults([]);
      } finally {
        if (id === reqId.current) setSearching(false);
      }
    }, 450);
    return () => clearTimeout(t);
  }, [value, type, typed]);

  const choose = async (item) => {
    setLoadingPick(item.id || item.title);
    reqId.current++; // le ricerche ancora in corso non riaprono la tendina
    let data = { ...item };
    try {
      const r = await fetch(`${API}/catalog/details`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...item, type, year: String(item.year || "") }),
      });
      if (r.ok) data = await r.json();
    } catch { /* restano i dati del risultato */ }
    setLoadingPick(null);
    setOpen(false);
    setResults([]);
    setTyped(false);
    setSearching(false);
    setPicked(data.title || item.title);
    onPick(data);
  };

  const onKeyDown = (e) => {
    if (!open || results.length === 0) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (a + 1) % results.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (a <= 0 ? results.length - 1 : a - 1)); }
    else if (e.key === "Enter" && active >= 0) { e.preventDefault(); choose(results[active]); }
    else if (e.key === "Escape") { e.preventDefault(); setOpen(false); }
  };

  const showList = open && (value || "").trim().length >= 3;

  return (
    <div className="relative">
      <div className="relative">
        <input
          id={id}
          className={`${className} pr-10`}
          value={value}
          onChange={(e) => { onChange(e.target.value); setTyped(true); setPicked(null); }}
          onKeyDown={onKeyDown}
          onFocus={() => results.length > 0 && setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          required={required}
          autoComplete="off"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          placeholder="Scrivi il titolo, lo cerchiamo noi"
        />
        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-tv-green-deep/40" aria-hidden="true">
          {searching || loadingPick ? <Loader2 size={16} className="animate-spin" /> : <Icon size={16} />}
        </span>
      </div>

      {showList && (
        <ul id={listId} role="listbox"
          className="absolute z-30 left-0 right-0 mt-1.5 max-h-80 overflow-y-auto rounded-2xl bg-white border border-tv-green-deep/15 shadow-xl divide-y divide-tv-green-deep/5">
          {results.length === 0 && !searching && (
            <li className="px-4 py-3 text-xs text-tv-green-deep/70">
              Non l'abbiamo trovato: nessun problema, compila tu gli altri campi.
            </li>
          )}
          {results.map((r, i) => (
            <li key={`${r.source}-${r.id}-${i}`} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
              <button type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(r)}
                disabled={!!loadingPick}
                className={`w-full flex items-center gap-3 px-3 py-2 text-left transition-colors ${i === active ? "bg-tv-sky/25" : "hover:bg-tv-sky/15"}`}>
                <Thumb src={r.thumb} Icon={Icon} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold text-tv-green-deep line-clamp-2">{r.title}</span>
                  <span className="block text-xs text-tv-green-deep/70 truncate">
                    {[r.author || r.original_title || r.subtitle, r.year].filter(Boolean).join(" · ")}
                  </span>
                </span>
                {loadingPick === (r.id || r.title) && <Loader2 size={15} className="animate-spin text-tv-green-deep/60 shrink-0" aria-hidden="true" />}
              </button>
            </li>
          ))}
          {results.length > 0 && (
            <li>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(false)}
                className="w-full px-4 py-2.5 text-left text-xs font-bold text-tv-green-deep/60 hover:text-tv-green-deep">
                Non è nessuno di questi: compilo io
              </button>
            </li>
          )}
        </ul>
      )}

      {picked ? (
        <p className="mt-1.5 flex items-start gap-1.5 text-[11px] text-tv-green-deep/75" role="status">
          <Check size={13} className="mt-px shrink-0 text-tv-green" aria-hidden="true" />
          <span>
            {missingOnly ? "Abbiamo completato i campi vuoti" : "Abbiamo compilato gli altri campi"}
            {type === "movie" ? " con i dati di TMDB" : type === "game" ? " con i dati di Wikidata" : ""}: dai un'occhiata e correggi se serve.
          </span>
        </p>
      ) : !typed && (value || "").trim().length >= 2 ? (
        <button type="button" onClick={() => setTyped(true)}
          className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-bold text-tv-green-deep/70 hover:text-tv-green-deep underline underline-offset-2">
          <Search size={13} aria-hidden="true" />
          {missingOnly ? "Cerca i dati mancanti nel catalogo" : "Cerca questo titolo nel catalogo"}
        </button>
      ) : (
        <p className="mt-1.5 text-[11px] text-tv-green-deep/55">
          {type === "movie"
            ? "Scegli il film dall'elenco: regista, genere, trama, locandina e trailer si compilano da soli."
            : type === "game"
              ? "Scegli il gioco dall'elenco: giocatori, durata e foto si compilano da soli (quando Wikidata li conosce)."
              : "Scegli il libro dall'elenco: autore, genere, trama e copertina si compilano da soli."}
        </p>
      )}
    </div>
  );
};

// Copia nel modulo i dati del catalogo. fields: { campoDelModulo: campoDelCatalogo }.
// Il genere si usa solo se è fra quelli del menu; con onlyEmpty non si tocca quel che è già scritto
// (per modificare una scheda esistente senza perdere testi scritti a mano).
export const fillFromCatalog = (prev, data, fields, { genres = null, onlyEmpty = false } = {}) => {
  const next = { ...prev };
  Object.entries(fields).forEach(([formKey, dataKey]) => {
    let v = data?.[dataKey];
    if (formKey === "genre" && genres && !genres.includes(v)) return;
    if (v === undefined || v === null || v === "") return;
    if (onlyEmpty && String(prev[formKey] ?? "").trim()) return;
    next[formKey] = typeof v === "number" ? String(v) : v;
  });
  return next;
};

export default CatalogTitleInput;
