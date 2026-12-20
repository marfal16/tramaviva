// Scheda "Gestione" dell'area soci: tutto quello che un socio può gestire in base a ruoli e Partner.
// - Pannello di gestione: per chi ha un ruolo, apre /admin con il proprio account (solo le sezioni consentite).
// - Eventi che gestisco: partecipanti, conferme, pagamenti, lista d'attesa, promemoria, modifica e Partner.
// - Staff e ruoli: per chi può assegnare i ruoli (Amministratore).
// I permessi veri li controlla il backend (backend/permessi.py): qui si nascondono solo i pulsanti inutili.
import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import {
  Calendar, ChevronLeft, Check, Clock, Edit2, ExternalLink, Mail, Phone, Search, Send, ShieldCheck,
  Trash2, UserMinus, UserPlus, Users, Wallet, X,
} from "lucide-react";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

const ACCESSO = {
  staff: { label: "Staff", cls: "bg-tv-green-deep/10 text-tv-green-deep" },
  referente: { label: "Referente del club", cls: "bg-tv-orange/20 text-tv-orange" },
  partner: { label: "Partner", cls: "bg-tv-bordeaux/10 text-tv-bordeaux" },
};

const fmtGiorno = (d) => {
  try {
    return new Date(`${d}T12:00:00`).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "long" });
  } catch { return d; }
};

export const useApi = (token) => useCallback(async (path, { method = "GET", body } = {}) => {
  const r = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try { data = await r.json(); } catch { /* risposta vuota */ }
  if (!r.ok) {
    const msg = typeof data?.detail === "string" ? data.detail : "Operazione non riuscita";
    throw Object.assign(new Error(msg), { status: r.status });
  }
  return data;
}, [token]);

const Card = ({ children, className = "" }) => (
  <div className={`bg-white rounded-[2rem] border border-tv-green-deep/8 p-5 md:p-6 ${className}`}>{children}</div>
);

const Titolo = ({ icon: Icon, children, sub }) => (
  <div className="mb-4">
    <h2 className="font-display font-black text-lg text-tv-green-deep flex items-center gap-2">
      {Icon && <Icon size={18} />} {children}
    </h2>
    {sub && <p className="text-sm text-tv-green-deep/60 mt-0.5">{sub}</p>}
  </div>
);

const Bottone = ({ children, onClick, disabled, tono = "chiaro", title, type = "button" }) => {
  const toni = {
    chiaro: "bg-white border border-tv-green-deep/15 text-tv-green-deep hover:bg-tv-mint/30",
    pieno: "bg-tv-green-deep text-tv-cream hover:opacity-90",
    rosso: "bg-white border border-tv-bordeaux/25 text-tv-bordeaux hover:bg-tv-bordeaux/5",
  };
  return (
    <button type={type} onClick={onClick} disabled={disabled} title={title}
      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-bold transition-all disabled:opacity-50 ${toni[tono]}`}>
      {children}
    </button>
  );
};

// ─── Dettaglio di un evento gestito ─────────────────────────────────────────

const ModificaEvento = ({ evento, api, onSalvato, onChiudi }) => {
  const [form, setForm] = useState({
    title: evento.title || "", date: evento.date || "", time: evento.time || "",
    location: evento.location || "", description: evento.description || "",
  });
  const [salvo, setSalvo] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const salva = async (e) => {
    e.preventDefault();
    setSalvo(true);
    try {
      await api(`/admin/events/${evento.id}`, { method: "PUT", body: form });
      toast.success("Evento aggiornato");
      onSalvato();
    } catch (err) { toast.error(err.message); } finally { setSalvo(false); }
  };
  const campo = "w-full px-4 py-2.5 rounded-2xl border border-tv-green-deep/15 bg-tv-cream/40 text-sm text-tv-green-deep";
  return (
    <form onSubmit={salva} className="space-y-3 mt-4 p-4 rounded-3xl bg-tv-cream/60">
      <input className={campo} value={form.title} onChange={set("title")} placeholder="Titolo" required />
      <div className="grid grid-cols-2 gap-3">
        <input className={campo} type="date" value={form.date} onChange={set("date")} required />
        <input className={campo} type="time" value={form.time} onChange={set("time")} required />
      </div>
      <input className={campo} value={form.location} onChange={set("location")} placeholder="Luogo" required />
      <textarea className={campo} rows={4} value={form.description} onChange={set("description")} placeholder="Descrizione" />
      <div className="flex gap-2">
        <Bottone type="submit" tono="pieno" disabled={salvo}>{salvo ? "Salvo…" : "Salva"}</Bottone>
        <Bottone onClick={onChiudi}>Annulla</Bottone>
      </div>
      <p className="text-xs text-tv-green-deep/50">Locandina, posti e contributo si cambiano dal pannello di gestione.</p>
    </form>
  );
};

const PartnerEvento = ({ evento, api, onCambiato }) => {
  const [q, setQ] = useState("");
  const [trovati, setTrovati] = useState([]);
  const partner = evento.partner || [];

  useEffect(() => {
    if (q.trim().length < 2) { setTrovati([]); return undefined; }
    const t = setTimeout(() => {
      api(`/admin/events/${evento.id}/partner/cerca?q=${encodeURIComponent(q.trim())}`)
        .then(setTrovati).catch(() => setTrovati([]));
    }, 300);
    return () => clearTimeout(t);
  }, [q, api, evento.id]);

  const salva = async (ids) => {
    try {
      await api(`/admin/events/${evento.id}/partner`, { method: "PUT", body: { user_ids: ids } });
      setQ("");
      onCambiato();
    } catch (err) { toast.error(err.message); }
  };

  return (
    <div className="mt-6">
      <h3 className="font-bold text-sm text-tv-green-deep mb-1 flex items-center gap-1.5"><UserPlus size={15} /> Partner dell'evento</h3>
      <p className="text-xs text-tv-green-deep/55 mb-3">
        I Partner organizzano solo questo evento: lo modificano e gestiscono le prenotazioni dalla loro area soci.
      </p>
      {partner.length === 0 && <p className="text-sm text-tv-green-deep/50 mb-3">Nessun Partner.</p>}
      <ul className="space-y-2 mb-3">
        {partner.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-2 p-3 rounded-2xl bg-tv-cream/60">
            <span className="text-sm"><b>{p.name}</b> <span className="text-tv-green-deep/50">{p.email}</span></span>
            <Bottone tono="rosso" onClick={() => salva(partner.filter((x) => x.id !== p.id).map((x) => x.id))}>
              <UserMinus size={13} /> Togli
            </Bottone>
          </li>
        ))}
      </ul>
      <div className="relative">
        <Search size={15} className="absolute left-3.5 top-3 text-tv-green-deep/40" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cerca un socio per nome o email…"
          className="w-full pl-10 pr-4 py-2.5 rounded-2xl border border-tv-green-deep/15 text-sm" />
      </div>
      {trovati.length > 0 && (
        <ul className="mt-2 border border-tv-green-deep/10 rounded-2xl overflow-hidden">
          {trovati.filter((u) => !u.id || !partner.some((p) => p.id === u.id)).map((u) => (
            <li key={u.id || u.email}>
              {u.account ? (
                <button type="button" onClick={() => salva([...partner.map((p) => p.id), u.id])}
                  className="w-full text-left px-4 py-2.5 text-sm hover:bg-tv-mint/30 flex items-center gap-2">
                  <UserPlus size={14} /> <RisultatoPersona u={u} />
                </button>
              ) : (
                <div className="px-4 py-2.5 text-sm text-tv-green-deep/60"><RisultatoPersona u={u} /></div>
              )}
            </li>
          ))}
        </ul>
      )}
      {q.trim().length >= 2 && trovati !== null && trovati.length === 0 && (
        <p className="text-xs text-tv-green-deep/50 mt-2">Nessun socio trovato.</p>
      )}
    </div>
  );
};

const Persona = ({ p, puoGestire, inAttesa, onAzione }) => {
  const ospiti = (p.ospiti || []).map((o) => `${o.nome || ""} ${o.cognome || ""}`.trim()).filter(Boolean);
  return (
    <li className="p-4 rounded-3xl border border-tv-green-deep/8 bg-white">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-bold text-tv-green-deep">
            {p.name} {(p.num_persone || 1) > 1 && <span className="text-tv-green-deep/50 font-semibold">· {p.num_persone} persone</span>}
          </p>
          {ospiti.length > 0 && <p className="text-xs text-tv-green-deep/60 mt-0.5">con {ospiti.join(", ")}</p>}
          <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5 text-xs text-tv-green-deep/60">
            {p.phone && <a href={`tel:${p.phone}`} className="inline-flex items-center gap-1 hover:text-tv-green-deep"><Phone size={12} />{p.phone}</a>}
            {p.email && <a href={`mailto:${p.email}`} className="inline-flex items-center gap-1 hover:text-tv-green-deep break-all"><Mail size={12} />{p.email}</a>}
          </div>
          {p.message && <p className="text-xs italic text-tv-green-deep/60 mt-1.5">"{p.message}"</p>}
        </div>
        <div className="flex flex-col items-end gap-1 shrink-0">
          {!inAttesa && (p.confirmed
            ? <span className="text-[10px] font-black uppercase bg-tv-green/20 text-tv-green-deep px-2 py-0.5 rounded-full">Confermato</span>
            : <span className="text-[10px] font-black uppercase bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">Da confermare</span>)}
          {p.payment_completed && <span className="text-[10px] font-black uppercase bg-tv-sky/30 text-tv-green-deep px-2 py-0.5 rounded-full">Pagato</span>}
        </div>
      </div>
      {puoGestire && (
        <div className="flex flex-wrap gap-1.5 mt-3">
          {inAttesa && <Bottone tono="pieno" onClick={() => onAzione("promuovi", p)}><Check size={13} /> Sposta tra i partecipanti</Bottone>}
          {!inAttesa && !p.confirmed && <Bottone tono="pieno" onClick={() => onAzione("conferma", p)}><Check size={13} /> Conferma</Bottone>}
          {!inAttesa && (
            <Bottone onClick={() => onAzione("pagato", p)}>
              <Wallet size={13} /> {p.payment_completed ? "Segna non pagato" : "Segna pagato"}
            </Bottone>
          )}
          <Bottone tono="rosso" onClick={() => onAzione("rimuovi", p)}><Trash2 size={13} /> Rimuovi</Bottone>
        </div>
      )}
    </li>
  );
};

const EventoGestito = ({ eventId, api, onIndietro }) => {
  const [dati, setDati] = useState(null);
  const [modifica, setModifica] = useState(false);

  const carica = useCallback(() => {
    api(`/eventi-gestiti/${eventId}`).then(setDati).catch((err) => { toast.error(err.message); onIndietro(); });
  }, [api, eventId, onIndietro]);
  useEffect(() => { carica(); }, [carica]);

  if (!dati) return <Card><p className="text-sm text-tv-green-deep/60">Carico…</p></Card>;
  const { evento } = dati;

  const azione = async (tipo, p) => {
    const chiamate = {
      conferma: () => api(`/admin/event-signups/${p.id}/confirm`, { method: "POST" }),
      promuovi: () => api(`/admin/event-signups/${p.id}/promote-from-waitlist`, { method: "POST" }),
      pagato: () => api(`/admin/event-signups/${p.id}/payment-status`, { method: "PATCH", body: { payment_completed: !p.payment_completed } }),
      rimuovi: () => api(`/admin/event-signups/${p.id}`, { method: "DELETE" }),
    };
    if (tipo === "rimuovi" && !window.confirm(`Rimuovere la prenotazione di ${p.name}? Riceverà un'email di annullamento.`)) return;
    try { await chiamate[tipo](); toast.success("Fatto"); carica(); } catch (err) { toast.error(err.message); }
  };

  const promemoria = async () => {
    if (!window.confirm("Mandare a tutti i partecipanti confermati l'email di promemoria?")) return;
    try {
      const r = await api(`/admin/events/${evento.id}/send-reminder`, { method: "POST" });
      toast.success(r?.sent !== undefined ? `Promemoria inviati: ${r.sent}` : "Promemoria inviati");
    } catch (err) { toast.error(err.message); }
  };

  return (
    <Card>
      <button type="button" onClick={onIndietro} className="text-sm font-bold text-tv-green-deep/60 hover:text-tv-green-deep flex items-center gap-1 mb-4">
        <ChevronLeft size={16} /> Tutti gli eventi
      </button>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full ${ACCESSO[dati.accesso]?.cls || ""}`}>{ACCESSO[dati.accesso]?.label}</span>
          <h2 className="font-display font-black text-2xl text-tv-green-deep mt-2">{evento.title}</h2>
          <p className="text-sm text-tv-green-deep/60 mt-1 flex items-center gap-1.5">
            <Calendar size={14} /> {fmtGiorno(evento.date)} · {evento.time} · {evento.location}
          </p>
          <p className="text-sm font-bold text-tv-green-deep mt-2 flex items-center gap-1.5">
            <Users size={14} /> {dati.persone_confermate} persone confermate
            {evento.max_participants ? ` su ${evento.max_participants} posti` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Link to={`/eventi/${evento.slug || evento.id}`} target="_blank"><Bottone><ExternalLink size={13} /> Pagina</Bottone></Link>
          {dati.puo_modificare_evento && !modifica && <Bottone onClick={() => setModifica(true)}><Edit2 size={13} /> Modifica</Bottone>}
          {dati.puo_gestire_prenotazioni && <Bottone onClick={promemoria}><Send size={13} /> Promemoria</Bottone>}
        </div>
      </div>

      {modifica && <ModificaEvento evento={evento} api={api} onChiudi={() => setModifica(false)} onSalvato={() => { setModifica(false); carica(); }} />}

      <h3 className="font-bold text-sm text-tv-green-deep mt-6 mb-2">Partecipanti ({dati.partecipanti.length})</h3>
      {dati.partecipanti.length === 0
        ? <p className="text-sm text-tv-green-deep/50">Ancora nessuna prenotazione.</p>
        : <ul className="space-y-2">{dati.partecipanti.map((p) => (
            <Persona key={p.id} p={p} puoGestire={dati.puo_gestire_prenotazioni} onAzione={azione} />
          ))}</ul>}

      {dati.lista_attesa.length > 0 && (
        <>
          <h3 className="font-bold text-sm text-tv-green-deep mt-6 mb-2 flex items-center gap-1.5"><Clock size={14} /> Lista d'attesa ({dati.lista_attesa.length})</h3>
          <ul className="space-y-2">{dati.lista_attesa.map((p) => (
            <Persona key={p.id} p={p} inAttesa puoGestire={dati.puo_gestire_prenotazioni} onAzione={azione} />
          ))}</ul>
        </>
      )}

      {dati.puo_nominare_partner && <PartnerEvento evento={evento} api={api} onCambiato={carica} />}
    </Card>
  );
};

// ─── Staff e ruoli (Amministratore) ─────────────────────────────────────────

export // Una riga dei risultati di ricerca: nome dell'account, nome del Registro soci se diverso, email,
// e un avviso per chi è nel registro ma non si è ancora registrato all'area soci.
const RisultatoPersona = ({ u }) => (
  <span>
    <b>{u.name}</b>
    {u.nome_registro && <span className="text-tv-green-deep/60"> ({u.nome_registro})</span>}{" "}
    <span className="text-tv-green-deep/50">{u.email}</span>
    {!u.account && (
      <span className="block text-xs text-tv-bordeaux mt-0.5">Non ha ancora un account nell'area soci: deve prima registrarsi.</span>
    )}
  </span>
);

export const StaffRuoli = ({ api, mioId }) => {
  const [ruoli, setRuoli] = useState([]);
  const [staff, setStaff] = useState([]);
  const [q, setQ] = useState("");
  const [trovati, setTrovati] = useState([]);
  const [inModifica, setInModifica] = useState(null); // {id, name, email, ruoli}
  const [registro, setRegistro] = useState(null);

  const carica = useCallback(() => {
    api("/admin/ruoli").then((r) => setRuoli(r.ruoli)).catch(() => {});
    api("/admin/staff").then(setStaff).catch(() => {});
  }, [api]);
  useEffect(() => { carica(); }, [carica]);

  useEffect(() => {
    if (q.trim().length < 2) { setTrovati([]); return undefined; }
    const t = setTimeout(() => api(`/admin/utenti?cerca=${encodeURIComponent(q.trim())}`).then(setTrovati).catch(() => {}), 300);
    return () => clearTimeout(t);
  }, [q, api]);

  const nomeRuolo = (k) => ruoli.find((r) => r.chiave === k)?.nome || k;

  const salva = async () => {
    try {
      await api(`/admin/utenti/${inModifica.id}/ruoli`, { method: "PUT", body: { ruoli: inModifica.ruoli } });
      toast.success("Ruoli aggiornati");
      setInModifica(null); setQ("");
      carica();
    } catch (err) { toast.error(err.message); }
  };

  const toggle = (k) => setInModifica((m) => ({
    ...m, ruoli: m.ruoli.includes(k) ? m.ruoli.filter((x) => x !== k) : [...m.ruoli, k],
  }));

  return (
    <Card>
      <Titolo icon={ShieldCheck} sub="Chi fa parte dello staff e con quale ruolo. I cambiamenti valgono subito.">Staff e ruoli</Titolo>

      {inModifica ? (
        <div className="p-4 rounded-3xl bg-tv-cream/60">
          <p className="font-bold text-tv-green-deep">{inModifica.name} <span className="font-normal text-tv-green-deep/50">{inModifica.email}</span></p>
          <div className="mt-3 space-y-2">
            {ruoli.map((r) => (
              <label key={r.chiave} className={`flex items-start gap-3 p-3 rounded-2xl bg-white border ${inModifica.ruoli.includes(r.chiave) ? "border-tv-green-deep/40" : "border-tv-green-deep/8"} cursor-pointer`}>
                <input type="checkbox" className="mt-1" checked={inModifica.ruoli.includes(r.chiave)} onChange={() => toggle(r.chiave)}
                  disabled={r.chiave === "amministratore" && inModifica.id === mioId} />
                <span>
                  <span className="font-bold text-sm text-tv-green-deep">{r.nome}</span>
                  <span className="block text-xs text-tv-green-deep/60">{r.descrizione}</span>
                </span>
              </label>
            ))}
          </div>
          <div className="flex gap-2 mt-4">
            <Bottone tono="pieno" onClick={salva}><Check size={13} /> Salva</Bottone>
            <Bottone onClick={() => setInModifica(null)}><X size={13} /> Annulla</Bottone>
          </div>
        </div>
      ) : (
        <>
          {staff.length === 0
            ? <p className="text-sm text-tv-green-deep/50 mb-4">Nessuno ha ancora un ruolo.</p>
            : (
              <ul className="space-y-2 mb-5">
                {staff.map((u) => (
                  <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-tv-cream/60">
                    <div>
                      <p className="text-sm font-bold text-tv-green-deep">{u.name} <span className="font-normal text-tv-green-deep/50">{u.email}</span></p>
                      <div className="flex flex-wrap gap-1 mt-1">
                        {u.ruoli.map((k) => <span key={k} className="text-[10px] font-bold bg-white px-2 py-0.5 rounded-full text-tv-green-deep">{nomeRuolo(k)}</span>)}
                      </div>
                    </div>
                    <Bottone onClick={() => setInModifica({ ...u })}><Edit2 size={13} /> Ruoli</Bottone>
                  </li>
                ))}
              </ul>
            )}
          <div className="relative">
            <Search size={15} className="absolute left-3.5 top-3 text-tv-green-deep/40" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Dai un ruolo a un socio: cerca per nome o email…"
              className="w-full pl-10 pr-4 py-2.5 rounded-2xl border border-tv-green-deep/15 text-sm" />
          </div>
          {trovati.length > 0 && (
            <ul className="mt-2 border border-tv-green-deep/10 rounded-2xl overflow-hidden">
              {trovati.map((u) => (
                <li key={u.id || u.email}>
                  {u.account ? (
                    <button type="button" onClick={() => setInModifica({ ...u })}
                      className="w-full text-left px-4 py-2.5 text-sm hover:bg-tv-mint/30">
                      <RisultatoPersona u={u} />
                      {u.ruoli.length > 0 && <span className="text-xs text-tv-green-deep/50"> · {u.ruoli.map(nomeRuolo).join(", ")}</span>}
                    </button>
                  ) : (
                    <div className="px-4 py-2.5 text-sm text-tv-green-deep/60"><RisultatoPersona u={u} /></div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {q.trim().length >= 2 && trovati.length === 0 && (
            <p className="text-xs text-tv-green-deep/50 mt-2">Nessun socio trovato.</p>
          )}
          <p className="text-xs text-tv-green-deep/50 mt-2">Si possono dare ruoli solo a chi si è registrato all'area soci.</p>

          <div className="mt-6">
            {registro === null
              ? <Bottone onClick={() => api("/admin/registro-azioni?limit=50").then(setRegistro).catch((e) => toast.error(e.message))}>Mostra il registro delle azioni</Bottone>
              : (
                <>
                  <h3 className="font-bold text-sm text-tv-green-deep mb-2">Ultime azioni nell'area di gestione</h3>
                  {registro.length === 0 && <p className="text-sm text-tv-green-deep/50">Nessuna azione registrata.</p>}
                  <ul className="text-xs space-y-1 max-h-80 overflow-y-auto">
                    {registro.map((v, i) => (
                      <li key={i} className="flex gap-2 py-1 border-b border-tv-green-deep/5">
                        <span className="text-tv-green-deep/50 shrink-0">{new Date(v.at).toLocaleString("it-IT", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
                        <span className="font-bold shrink-0">{v.chi_nome}</span>
                        <span className="text-tv-green-deep/70 break-all">{v.metodo} {v.percorso.replace(/^\/api/, "")}</span>
                        {v.esito >= 400 && <span className="text-tv-bordeaux shrink-0">({v.esito})</span>}
                      </li>
                    ))}
                  </ul>
                </>
              )}
          </div>
        </>
      )}
    </Card>
  );
};

// ─── Scheda Gestione ────────────────────────────────────────────────────────

const Gestione = ({ token, user, eventi, onRicarica }) => {
  const api = useApi(token);
  const [aperto, setAperto] = useState(null);
  const ruoli = user.ruoli || [];
  const permessi = user.permessi || [];

  if (aperto) return <EventoGestito eventId={aperto} api={api} onIndietro={() => { setAperto(null); onRicarica(); }} />;

  return (
    <div className="space-y-4">
      {ruoli.length > 0 && (
        <Card className="bg-tv-green-deep text-tv-cream border-0">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-black text-lg">Pannello di gestione</h2>
              <p className="text-sm text-tv-cream/70 mt-0.5">Le sezioni dell'associazione che ti sono affidate.</p>
            </div>
            <Link to="/admin" className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-tv-cream text-tv-green-deep font-bold text-sm">
              Apri il pannello <ExternalLink size={14} />
            </Link>
          </div>
        </Card>
      )}

      <Card>
        <Titolo icon={Calendar} sub="Gli eventi che organizzi o di cui segui le prenotazioni (prossimi e degli ultimi 30 giorni).">Eventi che gestisco</Titolo>
        {eventi.length === 0
          ? <p className="text-sm text-tv-green-deep/50">Nessun evento da gestire in questo momento.</p>
          : (
            <ul className="space-y-2">
              {eventi.map((ev) => (
                <li key={ev.id}>
                  <button type="button" onClick={() => setAperto(ev.id)}
                    className="w-full text-left p-4 rounded-3xl border border-tv-green-deep/8 hover:border-tv-green-deep/30 hover:bg-tv-mint/20 transition-all">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-bold text-tv-green-deep truncate">{ev.title}</p>
                        <p className="text-xs text-tv-green-deep/60 mt-0.5">{fmtGiorno(ev.date)} · {ev.time}</p>
                      </div>
                      <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full shrink-0 ${ACCESSO[ev.accesso]?.cls || ""}`}>
                        {ACCESSO[ev.accesso]?.label}
                      </span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
      </Card>

      {permessi.includes("ruoli.gestisci") && <StaffRuoli api={api} mioId={user.id} />}
    </div>
  );
};

export default Gestione;
