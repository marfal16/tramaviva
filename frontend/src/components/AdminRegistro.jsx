import React, { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Search, Loader2, RefreshCw, AlertTriangle } from "lucide-react";

const API = process.env.REACT_APP_BACKEND_URL;
const PAGINA = 50;

const quando = (iso) => new Date(iso).toLocaleString("it-IT", {
  weekday: "short", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
});

const COLORI_AREA = {
  Eventi: "bg-tv-mint/40 text-tv-green-deep",
  Prenotazioni: "bg-sky-100 text-sky-900",
  Pagamenti: "bg-amber-100 text-amber-900",
  Soci: "bg-violet-100 text-violet-900",
  Staff: "bg-tv-bordeaux/10 text-tv-bordeaux",
  Privacy: "bg-tv-bordeaux/10 text-tv-bordeaux",
};

/** Una voce del registro: chi, quando, cosa, su cosa, dettagli ed esito. */
export const VoceRegistro = ({ v }) => {
  const rifiutata = v.esito >= 400;
  const dettagli = Object.entries(v.dettagli || {});
  return (
    <li className={`p-3 sm:p-4 rounded-2xl border ${rifiutata ? "border-tv-bordeaux/30 bg-tv-bordeaux/5" : "border-tv-green-deep/8 bg-white"}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-tv-green-deep/60">
        <span>{quando(v.at)}</span>
        <span>·</span>
        <span className="font-bold text-tv-green-deep">{v.chi_nome || "—"}</span>
        {v.area && <span className={`px-2 py-0.5 rounded-full font-bold ${COLORI_AREA[v.area] || "bg-tv-cream text-tv-green-deep/80"}`}>{v.area}</span>}
        {rifiutata && (
          <span className="flex items-center gap-1 px-2 py-0.5 rounded-full font-bold bg-tv-bordeaux text-white">
            <AlertTriangle size={11} /> {v.esito === 403 ? "Rifiutata: permesso mancante" : `Non riuscita (${v.esito})`}
          </span>
        )}
      </div>
      <div className="mt-1 text-sm text-tv-green-deep">
        <span className="font-bold">{v.azione}</span>
        {v.oggetto && <span>: {v.oggetto}</span>}
      </div>
      {dettagli.length > 0 && (
        <div className="mt-1 text-xs text-tv-green-deep/60 break-words">
          {dettagli.map(([k, val]) => `${k}: ${val}`).join(" · ")}
        </div>
      )}
    </li>
  );
};

/** Sezione "Registro attività" del pannello admin (solo Amministratori). */
const RegistroAttivita = ({ token }) => {
  const [filtri, setFiltri] = useState({ chi: "", area: "", cerca: "", da: "", a: "", solo_rifiutate: false });
  const [testo, setTesto] = useState("");
  const [dati, setDati] = useState({ voci: [], totale: 0, aree: [], persone: [] });
  const [caricamento, setCaricamento] = useState(false);

  const carica = useCallback(async (skip = 0) => {
    setCaricamento(true);
    try {
      const params = new URLSearchParams({ limit: PAGINA, skip });
      Object.entries(filtri).forEach(([k, v]) => { if (v) params.set(k, v); });
      const r = await fetch(`${API}/api/admin/registro-azioni?${params}`, { headers: { Authorization: `Bearer ${token}` } });
      const d = await r.json();
      if (!r.ok) throw new Error(typeof d.detail === "string" ? d.detail : "Registro non disponibile");
      setDati((prima) => (skip === 0 ? d : { ...d, voci: [...prima.voci, ...d.voci] }));
    } catch (e) {
      toast.error(e.message);
    } finally {
      setCaricamento(false);
    }
  }, [filtri, token]);

  useEffect(() => { carica(0); }, [carica]);
  // la ricerca libera parte quando si smette di scrivere
  useEffect(() => {
    const t = setTimeout(() => setFiltri((f) => (f.cerca === testo ? f : { ...f, cerca: testo })), 350);
    return () => clearTimeout(t);
  }, [testo]);

  const set = (k) => (e) => setFiltri((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const campo = "px-3 py-2 rounded-xl bg-tv-cream border border-tv-green-deep/15 text-xs text-tv-green-deep";

  return (
    <div className="max-w-4xl space-y-4">
      <div className="bg-white rounded-[2rem] border border-tv-green-deep/10 p-5">
        <p className="text-sm text-tv-green-deep/70">
          Ogni modifica fatta da chi gestisce il sito: chi l'ha fatta, quando, su cosa e con quale esito.
          Le consultazioni non vengono annotate. Le voci si cancellano da sole dopo due anni.
        </p>
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <div className="relative sm:col-span-2 lg:col-span-3">
            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-tv-green-deep/35" />
            <input value={testo} onChange={(e) => setTesto(e.target.value)} placeholder="Cerca: nome, evento, libro, azione…"
              className={`${campo} w-full pl-8`} />
          </div>
          <select value={filtri.chi} onChange={set("chi")} className={campo} aria-label="Chi">
            <option value="">Tutte le persone</option>
            {dati.persone.map((p) => <option key={p.id || p.nome} value={p.id || ""}>{p.nome}</option>)}
          </select>
          <select value={filtri.area} onChange={set("area")} className={campo} aria-label="Area">
            <option value="">Tutte le aree</option>
            {dati.aree.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <label className="flex items-center gap-2 text-xs text-tv-green-deep px-1">
            <input type="checkbox" checked={filtri.solo_rifiutate} onChange={set("solo_rifiutate")} />
            Solo le azioni rifiutate
          </label>
          <label className="flex items-center gap-2 text-xs text-tv-green-deep/70">
            Dal <input type="date" value={filtri.da} onChange={set("da")} className={`${campo} flex-1`} />
          </label>
          <label className="flex items-center gap-2 text-xs text-tv-green-deep/70">
            al <input type="date" value={filtri.a} onChange={set("a")} className={`${campo} flex-1`} />
          </label>
          <button onClick={() => carica(0)} className="flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-tv-green-deep text-tv-cream text-xs font-bold">
            <RefreshCw size={13} /> Aggiorna
          </button>
        </div>
      </div>

      <p className="text-xs text-tv-green-deep/60 px-1">
        {dati.totale === 1 ? "1 azione" : `${dati.totale} azioni`}
        {dati.voci.length < dati.totale && ` · mostrate le ultime ${dati.voci.length}`}
      </p>

      {dati.voci.length === 0 && !caricamento && (
        <div className="text-center py-12 text-sm text-tv-green-deep/50">Nessuna azione registrata con questi filtri.</div>
      )}
      <ul className="space-y-2">
        {dati.voci.map((v, i) => <VoceRegistro key={`${v.at}-${i}`} v={v} />)}
      </ul>

      {caricamento && <div className="flex justify-center py-4"><Loader2 className="animate-spin text-tv-green-deep/40" /></div>}
      {!caricamento && dati.voci.length < dati.totale && (
        <div className="flex justify-center">
          <button onClick={() => carica(dati.voci.length)} className="px-5 py-2.5 rounded-full border border-tv-green-deep/20 text-sm font-bold text-tv-green-deep">
            Mostra altre
          </button>
        </div>
      )}
    </div>
  );
};

export default RegistroAttivita;
