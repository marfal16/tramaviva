import React, { useCallback, useEffect, useState } from "react";
import axios from "axios";
import { toast } from "sonner";
import { ArrowLeft, ExternalLink, Loader2, Pencil, Plus, Save, Search, Trash2 } from "lucide-react";

// Admin del catalogo «Sentieri campani» di TRAMonti. I dati tecnici si scrivono come li riporta la
// fonte ufficiale (con il link alla scheda e la data del controllo): niente stime.
const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

const VUOTO = {
  nome: "", codice: "", zona: "", difficolta: "", lunghezza: "", durata: "", dislivello: "", quota_max: "",
  partenza: "", descrizione: "", avvisi: "", fonte_nome: "", fonte_url: "", verificato_il: "", maps_url: "",
  cover_url: "", published: true,
};

const card = "bg-white rounded-2xl border border-tv-green-deep/10 p-5";
const inputCls = "w-full px-3 py-2 rounded-xl bg-white border border-tv-green-deep/15 text-tv-green-deep focus:outline-none focus:border-tv-green-deep/40";

const Campo = ({ label, hint, wide, children }) => (
  <label className={`block ${wide ? "sm:col-span-2" : ""}`}>
    <div className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/70 mb-1">{label}</div>
    {children}
    {hint && <div className="mt-1 text-xs text-tv-green-deep/60">{hint}</div>}
  </label>
);

const Editor = ({ token, sentiero, zone, onBack, onSaved }) => {
  const isNew = !sentiero;
  const [form, setForm] = useState(() => ({ ...VUOTO, ...(sentiero || {}) }));
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value }));
  const auth = { headers: { Authorization: `Bearer ${token}` } };

  const salva = async (e) => {
    e.preventDefault();
    if (!form.nome.trim()) { toast.error("Scrivi il nome del sentiero."); return; }
    setSaving(true);
    try {
      const body = Object.fromEntries(Object.keys(VUOTO).map((k) => [k, form[k]]));
      if (isNew) await axios.post(`${API}/admin/sentieri`, body, auth);
      else await axios.put(`${API}/admin/sentieri/${sentiero.id}`, body, auth);
      toast.success(isNew ? "Sentiero aggiunto" : "Sentiero salvato");
      onSaved();
    } catch (err) {
      const d = err?.response?.data?.detail;
      toast.error(Array.isArray(d) ? (d[0]?.msg || "Dati non validi").replace(/^Value error, /, "") : (d || "Salvataggio non riuscito."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={salva} className="space-y-5">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 text-sm font-bold text-tv-green-deep/75 hover:text-tv-green-deep">
        <ArrowLeft size={14} /> Tutti i sentieri
      </button>
      <h2 className="font-display font-black text-2xl text-tv-green-deep">{isNew ? "Nuovo sentiero" : form.nome}</h2>

      <div className={`${card} grid grid-cols-1 sm:grid-cols-2 gap-4`}>
        <Campo label="Nome *"><input className={inputCls} value={form.nome} onChange={set("nome")} required /></Campo>
        <Campo label="Codice" hint="Es. «Sentiero 5» o «SI S17S»"><input className={inputCls} value={form.codice} onChange={set("codice")} /></Campo>
        <Campo label="Zona" hint="Il massiccio o l'area: le schede del sito sono divise per zona">
          <input className={inputCls} value={form.zona} onChange={set("zona")} list="zone-sentieri" />
          <datalist id="zone-sentieri">{zone.map((z) => <option key={z} value={z} />)}</datalist>
        </Campo>
        <Campo label="Difficoltà" hint="Come la scrive la fonte (es. «E», «Media»)"><input className={inputCls} value={form.difficolta} onChange={set("difficolta")} /></Campo>
        <Campo label="Lunghezza"><input className={inputCls} value={form.lunghezza} onChange={set("lunghezza")} placeholder="12,5 km" /></Campo>
        <Campo label="Durata"><input className={inputCls} value={form.durata} onChange={set("durata")} placeholder="4 h 15 min" /></Campo>
        <Campo label="Dislivello"><input className={inputCls} value={form.dislivello} onChange={set("dislivello")} placeholder="+800 m / −600 m" /></Campo>
        <Campo label="Quota massima"><input className={inputCls} value={form.quota_max} onChange={set("quota_max")} /></Campo>
        <Campo label="Partenza" wide><input className={inputCls} value={form.partenza} onChange={set("partenza")} /></Campo>
        <Campo label="Descrizione" wide><textarea className={`${inputCls} min-h-[90px]`} value={form.descrizione} onChange={set("descrizione")} /></Campo>
        <Campo label="Avvisi" hint="Chiusure, orari, biglietti: compaiono in evidenza nella scheda" wide>
          <textarea className={`${inputCls} min-h-[70px]`} value={form.avvisi} onChange={set("avvisi")} />
        </Campo>
      </div>

      <div className={`${card} grid grid-cols-1 sm:grid-cols-2 gap-4`}>
        <Campo label="Fonte" hint="Chi pubblica i dati (es. Parco Nazionale del Vesuvio)"><input className={inputCls} value={form.fonte_nome} onChange={set("fonte_nome")} /></Campo>
        <Campo label="Controllata il"><input type="date" className={inputCls} value={form.verificato_il} onChange={set("verificato_il")} /></Campo>
        <Campo label="Link alla scheda ufficiale" wide><input className={inputCls} value={form.fonte_url} onChange={set("fonte_url")} placeholder="https://…" /></Campo>
        <Campo label="Link di Google Maps della partenza"><input className={inputCls} value={form.maps_url} onChange={set("maps_url")} placeholder="https://…" /></Campo>
        <Campo label="Foto (link)"><input className={inputCls} value={form.cover_url} onChange={set("cover_url")} placeholder="https://…" /></Campo>
        <label className="flex items-center gap-2 text-sm font-bold text-tv-green-deep sm:col-span-2">
          <input type="checkbox" checked={!!form.published} onChange={set("published")} /> Visibile nel sito
        </label>
      </div>

      <button type="submit" disabled={saving}
        className="inline-flex items-center gap-2 px-6 py-3 rounded-full bg-tv-green-deep text-tv-cream font-bold text-sm hover:bg-tv-green-deep/85 disabled:opacity-60">
        {saving ? <Loader2 size={15} className="animate-spin" /> : <Save size={15} />} Salva
      </button>
    </form>
  );
};

export const SentieriManager = ({ token }) => {
  const [items, setItems] = useState(null);
  const [editing, setEditing] = useState(null);
  const [q, setQ] = useState("");
  const auth = { headers: { Authorization: `Bearer ${token}` } };

  const load = useCallback(() => {
    axios.get(`${API}/admin/sentieri`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => setItems(Array.isArray(r.data) ? r.data : []))
      .catch(() => { setItems([]); toast.error("Non riesco a caricare i sentieri."); });
  }, [token]);
  useEffect(() => { load(); }, [load]);

  const zone = [...new Set((items || []).map((s) => s.zona).filter(Boolean))];

  if (items === null) return <div className="text-tv-green-deep/60 flex items-center gap-2 font-bold"><Loader2 className="animate-spin" size={18} /> Caricamento…</div>;
  if (editing) {
    return <Editor token={token} sentiero={editing === "new" ? null : editing} zone={zone}
      onBack={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />;
  }

  const elimina = async (s) => {
    if (!window.confirm(`Eliminare «${s.nome}» dal catalogo? Le uscite collegate restano, senza sentiero.`)) return;
    try {
      await axios.delete(`${API}/admin/sentieri/${s.id}`, auth);
      toast.success("Sentiero eliminato");
      load();
    } catch { toast.error("Eliminazione non riuscita."); }
  };

  const testo = (s) => [s.nome, s.codice, s.zona].join(" ").toLowerCase();
  const filtrati = items.filter((s) => !q.trim() || q.toLowerCase().split(/\s+/).every((w) => testo(s).includes(w)));
  const gruppi = [...new Set(filtrati.map((s) => s.zona || "Senza zona"))];

  return (
    <div className="space-y-5" data-testid="admin-sentieri">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => setEditing("new")}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-tv-green-deep text-tv-cream text-sm font-bold hover:bg-tv-green-deep/85">
          <Plus size={15} /> Nuovo sentiero
        </button>
        <label className="relative flex-1 max-w-sm">
          <span className="sr-only">Cerca</span>
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-tv-green-deep/50" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cerca per nome, codice o zona"
            className="w-full pl-9 pr-3 py-2 rounded-full bg-white border border-tv-green-deep/15 text-sm" />
        </label>
        <span className="text-sm text-tv-green-deep/60">{items.length} sentieri</span>
      </div>

      {gruppi.map((z) => (
        <section key={z}>
          <h3 className="text-xs font-black uppercase tracking-widest text-tv-green-deep/60 mb-2">{z}</h3>
          <ul className="bg-white rounded-2xl border border-tv-green-deep/10 divide-y divide-tv-green-deep/10">
            {filtrati.filter((s) => (s.zona || "Senza zona") === z).map((s) => (
              <li key={s.id} className="flex items-center gap-3 px-4 py-3">
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-tv-green-deep truncate">
                    {s.nome} {!s.published && <span className="ml-1 text-xs font-bold text-tv-bordeaux">bozza</span>}
                  </div>
                  <div className="text-xs text-tv-green-deep/60 truncate">
                    {[s.codice, s.lunghezza, s.durata, (s.uscite || []).length ? `${s.uscite.length} uscite` : null].filter(Boolean).join(" · ")}
                  </div>
                </div>
                {s.fonte_url && (
                  <a href={s.fonte_url} target="_blank" rel="noopener noreferrer" aria-label={`Fonte di «${s.nome}»`}
                    className="p-2 rounded-full hover:bg-tv-green-deep/10 text-tv-green-deep/70"><ExternalLink size={14} /></a>
                )}
                <button type="button" onClick={() => elimina(s)} aria-label={`Elimina «${s.nome}»`}
                  className="p-2 rounded-full hover:bg-tv-bordeaux/10 text-tv-bordeaux"><Trash2 size={14} /></button>
                <button type="button" onClick={() => setEditing(s)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-tv-green-deep text-tv-cream text-sm font-bold hover:bg-tv-green-deep/85">
                  <Pencil size={13} /> Modifica
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
};

// Campo del modulo evento: il sentiero di un'uscita di TRAMonti
export const SentieroField = ({ form, setForm }) => {
  const [list, setList] = useState([]);
  useEffect(() => {
    fetch(`${API}/sentieri`).then((r) => (r.ok ? r.json() : [])).then((d) => setList(Array.isArray(d) ? d : [])).catch(() => {});
  }, []);
  const zone = [...new Set(list.map((s) => s.zona || "Altre zone"))];
  return (
    <label className="block sm:col-span-2">
      <div className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/70 mb-1">Sentiero</div>
      <select value={form.sentiero_id || ""} onChange={(e) => setForm((f) => ({ ...f, sentiero_id: e.target.value }))}
        className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 text-tv-green-deep">
        <option value="">Nessun sentiero del catalogo</option>
        {zone.map((z) => (
          <optgroup key={z} label={z}>
            {list.filter((s) => (s.zona || "Altre zone") === z).map((s) => (
              <option key={s.id} value={s.id}>{s.codice ? `${s.codice} · ` : ""}{s.nome}</option>
            ))}
          </optgroup>
        ))}
      </select>
      <div className="mt-1 text-xs text-tv-green-deep/60">Compare nella pagina di TRAMonti e nella scheda del sentiero.</div>
    </label>
  );
};

export default SentieriManager;
