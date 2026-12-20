import React, { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Check, Clock, ExternalLink, MapPin, Mountain, Route, Search, TriangleAlert, TrendingUp, Ruler } from "lucide-react";
import Navbar from "./Navbar";
import Footer from "./Footer";

// Il catalogo dei sentieri campani del club TRAMonti. I dati vengono da fonti ufficiali (Parco
// Nazionale del Vesuvio, Sentiero Italia CAI): ogni scheda porta il link alla fonte e la data del controllo.
const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

let sentieriCache = null;
export const fetchSentieri = () => {
  if (!sentieriCache) {
    sentieriCache = fetch(`${API}/sentieri`).then((r) => (r.ok ? r.json() : [])).then((d) => (Array.isArray(d) ? d : []))
      .catch(() => { sentieriCache = null; return []; });
  }
  return sentieriCache;
};

const fmtDay = (iso) => {
  try { return new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" }); } catch { return iso; }
};

// Breve riassunto tecnico: solo i dati che la fonte riporta
const Dati = ({ s, small = false }) => {
  const items = [
    s.difficolta && { Icon: Mountain, label: "Difficoltà", v: s.difficolta },
    s.lunghezza && { Icon: Ruler, label: "Lunghezza", v: s.lunghezza },
    s.dislivello && { Icon: TrendingUp, label: "Dislivello", v: s.dislivello },
    s.durata && { Icon: Clock, label: "Durata", v: s.durata },
    s.quota_max && { Icon: Mountain, label: "Quota massima", v: s.quota_max },
  ].filter(Boolean);
  if (small) {
    return (
      <div className="flex flex-wrap gap-1.5">
        {items.slice(0, 3).map((x) => (
          <span key={x.label} className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-tv-green-deep/[0.06] text-tv-green-deep">{x.v}</span>
        ))}
      </div>
    );
  }
  return (
    <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3">
      {items.map(({ Icon, label, v }) => (
        <div key={label} className="rounded-2xl bg-white border border-tv-green-deep/10 p-4">
          <dt className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-widest text-tv-green-deep/60">
            <Icon size={12} aria-hidden="true" /> {label}
          </dt>
          <dd className="mt-1 font-bold text-tv-green-deep">{v}</dd>
        </div>
      ))}
    </dl>
  );
};

export const SentieroCard = ({ s, className = "" }) => (
  <Link to={`/tramonti/sentieri/${s.slug}`}
    className={`group flex flex-col rounded-[1.75rem] bg-white border border-tv-green-deep/10 p-5 hover:border-tv-green-deep/25 hover:shadow-[0_8px_30px_-12px_rgba(5,47,23,0.18)] transition-all ${className}`}>
    <div className="text-[11px] font-black uppercase tracking-widest text-tv-green-deep/60">{[s.zona, s.codice].filter(Boolean).join(" · ")}</div>
    <h3 className="mt-1.5 font-display font-black text-lg leading-tight text-tv-green-deep group-hover:text-tv-bordeaux transition-colors">{s.nome}</h3>
    <div className="mt-3"><Dati s={s} small /></div>
    <div className="mt-auto pt-4 flex items-center justify-between gap-2 text-xs">
      {(s.uscite || []).length > 0
        ? <span className="inline-flex items-center gap-1 font-bold text-tv-green-deep"><Check size={13} aria-hidden="true" /> {s.uscite.length === 1 ? "Ci siamo stati" : `Ci siamo stati ${s.uscite.length} volte`}</span>
        : <span className="text-tv-green-deep/60">Da scoprire</span>}
      <ArrowRight size={14} aria-hidden="true" className="text-tv-green-deep/40 group-hover:translate-x-0.5 transition-transform" />
    </div>
  </Link>
);

// Riquadro del sentiero dentro la prossima uscita
export const SentieroMini = ({ s }) => (
  <Link to={`/tramonti/sentieri/${s.slug}`}
    className="group w-full rounded-[2rem] bg-white/60 hover:bg-white/80 transition-colors p-5 flex flex-col">
    <div className="text-[11px] font-black uppercase tracking-widest text-tv-green-deep/70 flex items-center gap-1.5"><Route size={12} aria-hidden="true" /> Il sentiero</div>
    <div className="mt-1.5 font-display font-black text-xl leading-tight text-tv-green-deep">{s.nome}</div>
    <div className="text-sm text-tv-green-deep/70">{[s.zona, s.codice].filter(Boolean).join(" · ")}</div>
    <div className="mt-3"><Dati s={s} small /></div>
    <div className="mt-auto pt-4 text-xs font-bold text-tv-green-deep inline-flex items-center gap-1">
      Scheda e fonte <ArrowRight size={12} aria-hidden="true" className="group-hover:translate-x-0.5 transition-transform" />
    </div>
  </Link>
);

const Shell = ({ children }) => (
  <div className="App bg-tv-cream min-h-screen">
    <Navbar />
    <main id="main" className="pt-32 pb-20 md:pt-40">
      <div className="mx-auto max-w-6xl px-6 md:px-10">{children}</div>
    </main>
    <Footer />
  </div>
);

const senzaAccenti = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export const SentieriCatalogo = () => {
  const [items, setItems] = useState(null);
  const [q, setQ] = useState("");
  const [zona, setZona] = useState("");
  useEffect(() => { window.scrollTo(0, 0); fetchSentieri().then(setItems); }, []);

  const zone = useMemo(() => {
    const out = [];
    (items || []).forEach((s) => { const z = s.zona || "Altre zone"; if (!out.includes(z)) out.push(z); });
    return out;
  }, [items]);

  const filtrati = (items || []).filter((s) => {
    if (zona && (s.zona || "Altre zone") !== zona) return false;
    if (!q.trim()) return true;
    const testo = senzaAccenti([s.nome, s.codice, s.zona, s.partenza, s.descrizione].join(" "));
    return senzaAccenti(q).split(/\s+/).filter(Boolean).every((w) => testo.includes(w));
  });

  return (
    <Shell>
      <Link to="/tramonti" className="inline-flex items-center gap-1.5 text-sm font-bold text-tv-green-deep/75 hover:text-tv-green-deep">
        <ArrowLeft size={14} aria-hidden="true" /> TRAMonti
      </Link>
      <h1 className="mt-4 font-display font-black text-4xl md:text-6xl leading-[0.95] text-tv-green-deep">Sentieri campani</h1>
      <p className="mt-4 max-w-2xl text-lg text-tv-green-deep/75">
        I sentieri del Parco Nazionale del Vesuvio e le tappe campane del Sentiero Italia CAI, con i dati delle schede ufficiali.
        Prima di partire controlla sempre la scheda della fonte: aperture e percorsi possono cambiare.
      </p>

      <div className="mt-8 flex flex-col md:flex-row gap-3 md:items-center">
        <label className="relative flex-1 max-w-md">
          <span className="sr-only">Cerca un sentiero</span>
          <Search size={16} aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-tv-green-deep/50" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Gran Cono, Faito, Matese…"
            className="w-full pl-10 pr-4 py-3 rounded-full bg-white border border-tv-green-deep/15 text-tv-green-deep focus:outline-none focus:border-tv-green-deep/40" />
        </label>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Zona">
          {["", ...zone].map((z) => (
            <button key={z || "tutte"} type="button" onClick={() => setZona(z)} aria-pressed={zona === z}
              className={`px-3.5 py-1.5 rounded-full text-sm font-bold border transition-colors ${zona === z
                ? "bg-tv-green-deep text-tv-cream border-tv-green-deep"
                : "bg-white text-tv-green-deep border-tv-green-deep/15 hover:border-tv-green-deep/40"}`}>
              {z || "Tutte"}
            </button>
          ))}
        </div>
      </div>

      {items === null ? (
        <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => <div key={i} className="h-40 rounded-[1.75rem] bg-white/60 animate-pulse" aria-hidden="true" />)}
        </div>
      ) : filtrati.length === 0 ? (
        <p className="mt-10 rounded-[2rem] bg-white border border-tv-green-deep/10 p-6 text-tv-green-deep/75">Nessun sentiero corrisponde alla ricerca.</p>
      ) : (
        (zona ? [zona] : zone).map((z) => {
          const lista = filtrati.filter((s) => (s.zona || "Altre zone") === z);
          if (!lista.length) return null;
          return (
            <section key={z} className="mt-10" aria-labelledby={`zona-${senzaAccenti(z).replace(/\W+/g, "-")}`}>
              <h2 id={`zona-${senzaAccenti(z).replace(/\W+/g, "-")}`} className="mb-4 font-display font-black text-2xl text-tv-green-deep">
                {z} <span className="text-tv-green-deep/50 text-lg">({lista.length})</span>
              </h2>
              <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {lista.map((s) => <li key={s.id} className="flex"><SentieroCard s={s} className="w-full" /></li>)}
              </ul>
            </section>
          );
        })
      )}
    </Shell>
  );
};

export const SentieroScheda = () => {
  const { slug } = useParams();
  const [s, setS] = useState(undefined);
  useEffect(() => {
    window.scrollTo(0, 0);
    fetch(`${API}/sentieri/${encodeURIComponent(slug)}`).then((r) => (r.ok ? r.json() : null)).then(setS).catch(() => setS(null));
  }, [slug]);

  if (s === undefined) return <Shell><div className="h-64 rounded-[2rem] bg-white/60 animate-pulse" aria-hidden="true" /></Shell>;
  if (s === null) {
    return (
      <Shell>
        <h1 className="font-display font-black text-4xl text-tv-green-deep">Sentiero non trovato</h1>
        <Link to="/tramonti/sentieri" className="mt-6 inline-block font-bold underline">Torna ai sentieri</Link>
      </Shell>
    );
  }
  return (
    <Shell>
      <Link to="/tramonti/sentieri" className="inline-flex items-center gap-1.5 text-sm font-bold text-tv-green-deep/75 hover:text-tv-green-deep">
        <ArrowLeft size={14} aria-hidden="true" /> Sentieri campani
      </Link>
      <div className="mt-4 text-xs font-black uppercase tracking-widest text-tv-green-deep/60">{[s.zona, s.codice].filter(Boolean).join(" · ")}</div>
      <h1 className="mt-2 font-display font-black text-4xl md:text-6xl leading-[0.95] text-tv-green-deep">{s.nome}</h1>
      {s.descrizione && <p className="mt-5 max-w-2xl text-lg text-tv-green-deep/80">{s.descrizione}</p>}
      {s.cover_url && <img src={s.cover_url} alt="" className="mt-8 w-full max-h-[420px] object-cover rounded-[2rem]" />}

      <div className="mt-8"><Dati s={s} /></div>

      {s.partenza && (
        <p className="mt-5 flex items-start gap-2 text-tv-green-deep">
          <MapPin size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span><b>Partenza:</b> {s.partenza}
            {s.maps_url && <> · <a href={s.maps_url} target="_blank" rel="noopener noreferrer" className="font-bold underline">Apri in Maps<span className="sr-only"> (si apre in una nuova scheda)</span></a></>}
          </span>
        </p>
      )}

      {s.avvisi && (
        <div className="mt-6 rounded-[1.75rem] bg-tv-orange/15 border border-tv-orange/40 p-5 flex gap-3 text-tv-green-deep">
          <TriangleAlert size={20} aria-hidden="true" className="shrink-0 mt-0.5" />
          <p>{s.avvisi}</p>
        </div>
      )}

      {s.fonte_url && (
        <div className="mt-6 rounded-[1.75rem] bg-white border border-tv-green-deep/10 p-5 flex flex-col md:flex-row md:items-center gap-3 justify-between">
          <p className="text-sm text-tv-green-deep/80">
            Dati presi dalla scheda ufficiale di <b>{s.fonte_nome || "una fonte esterna"}</b>
            {s.verificato_il && <>, controllata il {fmtDay(s.verificato_il)}</>}.
          </p>
          <a href={s.fonte_url} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-tv-green-deep text-tv-cream text-sm font-bold hover:bg-tv-green-deep/85 shrink-0">
            Vai alla scheda ufficiale <ExternalLink size={14} aria-hidden="true" /><span className="sr-only"> (si apre in una nuova scheda)</span>
          </a>
        </div>
      )}

      <section className="mt-12" aria-labelledby="sentiero-uscite">
        <h2 id="sentiero-uscite" className="font-display font-black text-2xl text-tv-green-deep">Le nostre uscite qui</h2>
        {(s.uscite || []).length === 0 ? (
          <p className="mt-3 text-tv-green-deep/75">
            Non ci siamo ancora stati. <Link to="/#contatti" state={{ messaggio: `Ciao! Propongo un'uscita di TRAMonti: «${s.nome}». ` }} className="font-bold underline">Proponilo al club</Link>.
          </p>
        ) : (
          <ul className="mt-4 space-y-2">
            {s.uscite.map((u) => (
              <li key={u.id}>
                <Link to={`/eventi/${u.slug || u.id}`} className="flex items-center justify-between gap-3 rounded-2xl bg-white border border-tv-green-deep/10 px-5 py-3 hover:border-tv-green-deep/30">
                  <span className="font-bold text-tv-green-deep">{u.title}</span>
                  <span className="text-sm text-tv-green-deep/70 shrink-0">{fmtDay(u.date)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Shell>
  );
};

export default SentieriCatalogo;
