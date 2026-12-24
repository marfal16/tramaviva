import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import axios from "axios";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import { Logo } from "./Logo";
import { LogOut, Trash2, Mail, Users, Calendar, MessageSquare, Lock, ArrowLeft, Plus, Pencil, X, CalendarPlus, IdCard, UserCheck, Sparkles, Download, Loader2, ShieldOff, ChevronDown, ChevronUp, Search, LayoutDashboard, RefreshCw, Menu, PanelLeftClose, BookOpen, Trophy, Check, Heart, Copy, Film, Grid3x3, ChevronLeft, ChevronRight, Lightbulb, ShieldCheck, FolderKanban, Dices, Mountain, Printer, History, CheckCircle2, CreditCard } from "lucide-react";
import CoverSearchWidget from "./CoverSearchWidget";
import CatalogTitleInput, { fillFromCatalog } from "./CatalogTitleInput";
import PrivacyManager from "./AdminPrivacy";
import ProjectsManager from "./AdminProjects";
import { SentieriManager, SentieroField } from "./AdminSentieri";
import { PROJECT_ICONS, PROJECT_COLORS } from "./Progetti";
import Biblioteca, { Cineteca } from "./AdminBiblioteca";
import BoardGamesManager from "./AdminBoardGames";
import CineEveningsManager from "./AdminCine";
import EventGalleryEditor from "./AdminEventGallery";
import EventImageFraming from "./EventImageFraming";
import PrintSignupsModal from "./AdminPrintSignups";
import { eventImgStyle, eventImgFit } from "../lib/eventImage";
import { StaffRuoli, useApi } from "./Gestione";
import RegistroAttivita from "./AdminRegistro";
import { CLUBS_CONFIG } from "../clubsConfig";

// Progetti pubblicati, per il campo «Progetto o club» del modulo evento (una richiesta per visita)
let publicProjectsCache = null;
const loadPublicProjects = () => {
  if (!publicProjectsCache) {
    publicProjectsCache = axios.get(`${process.env.REACT_APP_BACKEND_URL}/api/projects`)
      .then((r) => (Array.isArray(r.data) ? r.data : []))
      .catch(() => { publicProjectsCache = null; return []; });
  }
  return publicProjectsCache;
};

// Nomi dei club che hanno eventi: sono anche la categoria dei loro eventi
const CLUB_CATEGORIES = CLUBS_CONFIG.filter((c) => c.eventCategory).map((c) => c.eventCategory);

// La categoria di un evento è il progetto o il club a cui appartiene. Sotto: dove compare nel sito
// (il suo progetto o club, più i progetti che mostrano anche i suoi eventi, come la Bottega coi Laboratori).
const EventCategoryField = ({ form, setForm }) => {
  const [projects, setProjects] = useState([]);
  useEffect(() => { loadPublicProjects().then(setProjects); }, []);
  const known = [...projects.map((p) => p.title), ...CLUB_CATEGORIES];
  const own = projects.find((p) => p.title === form.category);
  const club = CLUBS_CONFIG.find((c) => c.eventCategory && c.eventCategory === form.category);
  const also = projects.filter((p) => p.title !== form.category && (p.event_categories || []).includes(form.category));
  return (
    <label className="block sm:col-span-2">
      <div className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/70 mb-1">Progetto o club</div>
      <select value={form.category || ""} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
        className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 text-tv-green-deep outline-none">
        <option value="">— Scegli —</option>
        {form.category && projects.length > 0 && !known.includes(form.category) && (
          <option value={form.category}>{form.category} (non è più un progetto)</option>
        )}
        <optgroup label="Progetti">
          {projects.map((p) => <option key={p.slug} value={p.title}>{p.title}</option>)}
        </optgroup>
        <optgroup label="Club">
          {CLUB_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </optgroup>
      </select>
      <div className="mt-1 text-xs text-tv-green-deep/60">
        {own || club ? (
          <>Nel sito compare in <strong>{own ? `${own.title} (progetto)` : `${club.label} (club)`}</strong>
            {also.length > 0 && <> e anche in <strong>{also.map((p) => p.title).join(", ")}</strong></>}, oltre che nel calendario.</>
        ) : form.category ? "Questo progetto non è online: l'evento compare solo nel calendario."
          : "Scegli il progetto o il club a cui appartiene l'evento."}
      </div>
    </label>
  );
};

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;
const TOKEN_KEY = "tv_admin_token";

const fmtDate = (iso) => {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("it-IT", {
      day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
  } catch { return iso; }
};

const fmtDay = (iso) => {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    return d.toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" });
  } catch { return iso; }
};

const Login = ({ onLogin }) => {
  const [pwd, setPwd] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      await axios.post(`${API}/admin/login`, { token: pwd });
      localStorage.setItem(TOKEN_KEY, pwd);
      toast.success("Benvenut*!");
      onLogin(pwd);
    } catch (err) {
      // 429: troppi tentativi sbagliati, il server dice quanto aspettare
      toast.error(err?.response?.status === 429 ? err.response.data?.detail : "Password non valida.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-tv-cream flex items-center justify-center p-6">
      <form
        onSubmit={submit}
        data-testid="admin-login-form"
        className="w-full max-w-md bg-white rounded-[2rem] p-8 md:p-10 border border-tv-green-deep/10"
      >
        <div className="flex justify-center mb-6">
          <Logo variant="inline" size={52} />
        </div>
        <div className="text-center mb-6">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-tv-bordeaux">
            <Lock size={14} /> Area riservata
          </div>
          <h1 className="mt-3 font-display font-black text-3xl text-tv-green-deep">
            Dashboard amministratore
          </h1>
        </div>
        <label className="block">
          <div className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/70 mb-1">
            Password
          </div>
          <input
            data-testid="admin-password"
            type="password"
            value={pwd}
            onChange={(e) => setPwd(e.target.value)}
            required
            autoFocus
            className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep"
          />
        </label>
        <button
          type="submit"
          disabled={loading}
          data-testid="admin-login-submit"
          className="btn-tv w-full mt-5 px-5 py-4 rounded-full bg-tv-green-deep text-tv-cream font-bold disabled:opacity-60"
        >
          {loading ? "Accesso…" : "Accedi"}
        </button>
        <a
          href="/"
          className="mt-5 flex items-center justify-center gap-2 text-sm text-tv-green-deep/60 hover:text-tv-green-deep"
          data-testid="admin-back-home"
        >
          <ArrowLeft size={14} /> Torna al sito
        </a>
      </form>
    </div>
  );
};

const NAV_GROUPS = [
  { single: true, key: "home", label: "Dashboard", icon: LayoutDashboard },
  {
    group: true, groupKey: "events", label: "Eventi", icon: CalendarPlus,
    items: [
      { key: "events",        label: "Descrizione eventi", icon: CalendarPlus },
      { key: "event-signups", label: "Lista partecipanti", icon: Calendar },
      { key: "calendario",    label: "Pianificazione",   icon: Grid3x3 },
      { key: "idee",          label: "Proposte",         icon: Lightbulb },
    ],
  },
  {
    group: true, groupKey: "soci", label: "Soci", icon: Users,
    items: [
      { key: "libro-soci", label: "Registro Soci", icon: IdCard },
      { key: "missions",   label: "Missioni",      icon: Trophy },
    ],
  },
  {
    group: true, groupKey: "clubs", label: "Club", icon: BookOpen,
    items: [
      { key: "books",      label: "Club del Libro",    icon: BookOpen },
      { key: "cineforum",  label: "Cineforum",         icon: Film },
      { key: "boardgames", label: "La Trama è Tratta", icon: Dices },
      { key: "tramonti",   label: "TRAMonti",          icon: Mountain },
    ],
  },
  // I progetti sono iniziative per gli scopi dell'associazione; i club sono le persone che li portano avanti
  { single: true, key: "projects", label: "Progetti", icon: FolderKanban },
  {
    group: true, groupKey: "posta", label: "Posta del sito", icon: Mail,
    items: [
      { key: "contacts",  label: "Messaggi",  icon: MessageSquare },
      { key: "donations", label: "Donazioni", icon: Heart },
    ],
  },
  {
    group: true, groupKey: "amministrazione", label: "Amministrazione", icon: ShieldCheck,
    items: [
      { key: "staff",    label: "Staff e ruoli",     icon: UserCheck },
      { key: "registro", label: "Registro attività", icon: History },
      { key: "privacy",  label: "Privacy e dati",    icon: ShieldCheck },
    ],
  },
];
// Permessi che servono per vedere ogni sezione (uno qualsiasi basta). Devono corrispondere a backend/permessi.py:
// il backend controlla comunque ogni richiesta, qui si nasconde solo quello che non si può usare.
const SECTION_PERMS = {
  events: ["eventi.gestisci"],
  calendario: ["eventi.gestisci"],
  idee: ["eventi.gestisci"],
  "event-signups": ["prenotazioni.leggi", "prenotazioni.gestisci", "pagamenti.gestisci"],
  "libro-soci": ["soci.leggi", "soci.gestisci"],
  contacts: ["messaggi.gestisci"],
  missions: ["contenuti.gestisci"],
  books: ["club.libro"],
  cineforum: ["club.cinema"],
  boardgames: ["club.giochi"],
  tramonti: ["eventi.gestisci"],
  donations: ["pagamenti.gestisci"],
  projects: ["contenuti.gestisci"],
  privacy: ["privacy.gestisci"],
  staff: ["ruoli.gestisci"],
  registro: ["ruoli.gestisci"],
};
// Ricerca per persone: ogni parola scritta deve comparire (in qualsiasi ordine), senza badare
// a maiuscole e accenti. "annunziata francesca" trova "Francesca Annunziata".
const senzaAccenti = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const corrisponde = (q, ...campi) => {
  const testo = senzaAccenti(campi.join(" "));
  return senzaAccenti(q).split(/\s+/).filter(Boolean).every((p) => testo.includes(p));
};
const sectionAllowed = (permSet, key) => !SECTION_PERMS[key] || SECTION_PERMS[key].some((p) => permSet.has(p));

// flat list for compatibility (badge logic, etc.)
const NAV = NAV_GROUPS.flatMap(g => g.single ? [{ key: g.key, label: g.label, icon: g.icon }] : (g.items || []));


const fmtItDate = (v) => {
  if (!v) return "";
  const s = String(v);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : s;
};

const MEMBER_PAYMENT_LABELS = { contanti: "Contanti", bonifico: "Bonifico", elettronico: "Carta" };

const buildMembersSheet = (rows) => rows.map(r => {
  const hasData = !!r.has_registration_data;
  const yesNo = (v) => (!hasData ? "" : v === true ? "Sì" : v === false ? "No" : "Non registrato");
  return {
    "N° Tessera": r.tessera_number || "",
    "Nome": r.first_name || "",
    "Cognome": r.last_name || "",
    "Email": r.email || "",
    "Telefono": r.phone || "",
    "Cellulare": r.cellulare || "",
    "Data di nascita": fmtItDate(r.data_nascita),
    "Luogo di nascita": r.luogo_nascita || "",
    "Codice fiscale": r.codice_fiscale || "",
    "Cittadinanza": r.cittadinanza || "",
    "Indirizzo": r.indirizzo || "",
    "Comune": r.comune || "",
    "Provincia": r.provincia || "",
    "CAP": r.cap || "",
    "Documento - tipo": r.documento_tipo || "",
    "Documento - numero": r.documento_numero || "",
    "Documento - rilasciato da": r.documento_rilasciato || "",
    "Documento - data rilascio": fmtItDate(r.documento_data),
    "Minorenne": yesNo(r.is_minorenne),
    "Genitore/tutore - nome": r.genitore_nome || "",
    "Genitore/tutore - cognome": r.genitore_cognome || "",
    "Genitore/tutore - luogo di nascita": r.genitore_luogo_nascita || "",
    "Genitore/tutore - data di nascita": fmtItDate(r.genitore_data_nascita),
    "Genitore/tutore - codice fiscale": r.genitore_codice_fiscale || "",
    "Genitore/tutore - telefono": r.genitore_telefono || "",
    "Genitore/tutore - documento tipo": r.genitore_documento_tipo || "",
    "Genitore/tutore - documento numero": r.genitore_documento_numero || "",
    "Consenso comunicazioni": yesNo(r.consenso_comunicazioni),
    "Consenso pubblico": yesNo(r.consenso_pubblico),
    "Consenso telefono": yesNo(r.consenso_telefono),
    "Consenso chat": yesNo(r.consenso_chat),
    "Consenso privacy": yesNo(r.consenso_privacy),
    "Consenso trattamento dati": yesNo(r.consenso_dati),
    "Metodo pagamento": MEMBER_PAYMENT_LABELS[r.metodo_pagamento] || r.metodo_pagamento || "",
    "Pagamento ricevuto": hasData ? (r.payment_completed ? "Sì" : "No") : "",
    "Referral": r.referral || "",
    "Fondatore": r.is_fondatore ? "Sì" : "No",
    "Data richiesta": fmtItDate(r.created_at),
    "Data iscrizione socio": fmtItDate(r.joined_at),
    "Note": r.notes || "",
    "Modulo iscrizione": hasData ? "Completo" : "Non disponibile (inserito a mano o dati cancellati)",
  };
});

const COMPLETED_SECTION = "Tesseramento completato";

const CHECKLIST_ITEMS = [
  { key: "visionato", label: "Visionato" },
  { key: "tessera", label: "Tessera assegnata" },
  { key: "pdf_scaricato", label: "PDF scaricato" },
  { key: "stampato", label: "Stampato" },
];

const SECTION_LABELS = { pending: "In attesa", approved: "Approvato", completed: COMPLETED_SECTION };

const lc = (s) => (s || "").trim().toLowerCase();

// I fondatori non contano: possono anche non aver firmato il modulo
const isUnsignedMember = (r) => r.section === "completed" && !r.is_fondatore && !(r.checklist || {}).modulo_firmato;

// Un'unica lista di persone, ognuna in una sola sezione: richieste (iscrizioni senza socio), soci approvati, soci completi.
const buildSociList = (registrations, members) => {
  const membersByEmail = new Map(members.map(m => [lc(m.email), m]));
  const regsByEmail = new Map();
  registrations.forEach(r => {
    const k = lc(r.email);
    if (!regsByEmail.has(k)) regsByEmail.set(k, []);
    regsByEmail.get(k).push(r);
  });
  const rows = [];
  registrations.forEach(reg => {
    if (membersByEmail.has(lc(reg.email)) || reg.status === "archived") return;
    rows.push({ ...reg, key: `reg:${reg.id}`, section: "pending", registration_id: reg.id });
  });
  members.forEach(m => {
    const live = (regsByEmail.get(lc(m.email)) || [])
      .filter(r => r.status !== "archived")
      .sort((a, b) => (b.status === "approved") - (a.status === "approved") || new Date(b.created_at || 0) - new Date(a.created_at || 0))[0] || null;
    rows.push({
      ...(live || {}),
      key: `mem:${m.id}`,
      id: m.id,
      section: m.completed ? "completed" : "approved",
      member_id: m.id,
      registration_id: live ? live.id : null,
      has_registration: !!live,
      first_name: m.first_name,
      last_name: m.last_name,
      email: m.email,
      phone: m.phone || (live && live.phone) || "",
      cellulare: (live && live.cellulare) || "",
      tessera_number: m.tessera_number || "",
      is_fondatore: !!m.is_fondatore,
      checklist: m.checklist || {},
      created_at: (live && live.created_at) || m.joined_at,
      payment_completed: live ? !!live.payment_completed : true,
      status: "approved",
      is_member: true,
    });
  });
  return rows;
};

const tesseraNum = (r) => {
  const n = parseInt(r.tessera_number, 10);
  return Number.isNaN(n) ? null : n;
};

const compareSoci = (a, b, field, dir, section) => {
  const sign = dir === "asc" ? 1 : -1;
  const byName = (x, y) => (`${x.first_name || ""} ${x.last_name || ""}`).localeCompare(`${y.first_name || ""} ${y.last_name || ""}`, "it");
  const byDateDesc = (x, y) => new Date(y.created_at || 0) - new Date(x.created_at || 0);
  const tie = section === "pending" ? byDateDesc : byName;
  if (field === "tessera_number") {
    const ta = tesseraNum(a);
    const tb = tesseraNum(b);
    if (ta === null && tb === null) return tie(a, b);
    if (ta === null) return 1;
    if (tb === null) return -1;
    return (ta - tb) * sign || tie(a, b);
  }
  if (field === "name") return byName(a, b) * sign || byDateDesc(a, b);
  return (new Date(a.created_at || 0) - new Date(b.created_at || 0)) * sign || byName(a, b);
};

// Copia negli appunti: API moderna, con ripiego per browser/mobile che non la supportano
const copyText = async (text) => {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* ripiego sotto */ }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed";
  ta.style.top = "0";
  ta.style.left = "0";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { ok = false; }
  document.body.removeChild(ta);
  return ok;
};

const CheckItem = ({ checked, onChange, label, disabled }) => (
  <label className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border select-none text-[11px] font-bold transition-colors ${
    checked ? "bg-tv-green/15 border-tv-green/40 text-tv-green-deep" : "bg-white border-tv-green-deep/15 text-tv-green-deep/70"
  } ${disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"}`}>
    <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)}
      className="h-4 w-4 shrink-0 accent-tv-green" />
    {label}
  </label>
);

const SocioCard = ({
  row, busy, pdfLoadingId,
  onApprove, onReject, onPdf, onResend, onTogglePayment, onToggleFondatore,
  onToggleCheck, onCopy, onComplete, onEdit, onDelete,
}) => {
  const section = row.section;
  const name = `${row.first_name || ""} ${row.last_name || ""}`.trim() || "—";
  const phone = row.cellulare || row.phone;
  const checklist = row.checklist || {};
  const allFour = CHECKLIST_ITEMS.every(i => checklist[i.key]);
  const canEdit = section === "completed" || (section === "approved" && !row.has_registration);
  const btn = "inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-full text-[11px] font-bold transition-colors disabled:opacity-50";
  const btnLight = `${btn} bg-tv-sky/30 text-tv-green-deep hover:bg-tv-sky`;
  const tone = section === "pending" ? "bg-amber-50 border-tv-orange/25"
    : row.is_fondatore ? "bg-amber-50 border-amber-200"
    : section === "approved" ? "bg-white border-tv-green/25"
    : "bg-white border-tv-green-deep/10";

  return (
    <article className={`rounded-xl border p-3 ${tone}`} data-testid={`admin-row-${row.key}`}>
      <div className="flex items-start gap-2.5">
        <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-black text-xs shrink-0 ${
          row.is_fondatore ? "bg-amber-400 text-white" : section === "pending" ? "bg-tv-green-deep text-tv-cream" : "bg-tv-green text-tv-cream"
        }`}>{(name[0] || "?").toUpperCase()}</div>
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="font-semibold text-sm text-tv-green-deep break-words">{name}</div>
              <div className="mt-0.5 flex flex-wrap gap-1">
                {row.is_fondatore && <span className="text-[10px] font-bold bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full">★ Fondatore</span>}
                {row.is_minorenne && <span className="text-[10px] font-bold bg-tv-bordeaux/10 text-tv-bordeaux px-2 py-0.5 rounded-full">👶 Minorenne</span>}
                {row.is_manual && <span className="text-[10px] font-bold bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full">📋 Cartaceo</span>}
                {row.registration_id && row.metodo_pagamento && (
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${row.payment_completed ? "bg-tv-green/20 text-tv-green-deep" : "bg-tv-orange/25 text-tv-green-deep"}`}>
                    {row.metodo_pagamento === "elettronico" ? "💳" : row.metodo_pagamento === "bonifico" ? "🏦" : "💵"}{" "}
                    {row.metodo_pagamento === "elettronico"
                      ? (row.payment_completed ? "Pagato online" : "Verifica su SumUp")
                      : (row.payment_completed ? "Pagamento ricevuto" : "Da ricevere")}
                  </span>
                )}
                {row.referral && section === "pending" && <span className="text-[10px] font-bold bg-tv-sky/40 text-tv-green-deep px-2 py-0.5 rounded-full">{row.referral}</span>}
              </div>
            </div>
            {row.tessera_number && (
              <span className="shrink-0 inline-flex items-center justify-center min-w-[2rem] px-2 py-1 rounded-lg bg-tv-orange/25 text-tv-green-deep font-display font-black text-sm leading-none">
                {row.tessera_number}
              </span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-tv-green-deep/65">
            {row.email && <a href={`mailto:${row.email}`} className="hover:text-tv-bordeaux flex items-center gap-1 min-w-0"><Mail size={12} className="shrink-0" /><span className="break-all">{row.email}</span></a>}
            {phone && <span>{phone}</span>}
            {section === "pending" && row.created_at && <span className="text-tv-green-deep/45">{fmtDate(row.created_at)}</span>}
          </div>
        </div>
      </div>

      {section === "approved" && (
        <div className="mt-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {CHECKLIST_ITEMS.map(i => (
              <CheckItem key={i.key} label={i.label} checked={!!checklist[i.key]} disabled={busy}
                onChange={(v) => onToggleCheck(row, i.key, v)} />
            ))}
          </div>
          {!allFour && (
            <p className="mt-1.5 text-[10px] text-tv-green-deep/50">
              Spunta tutte e 4 le voci per poter copiare i dati e completare la pratica.
            </p>
          )}
        </div>
      )}

      {section === "completed" && (
        <div className="mt-2 max-w-[14rem]">
          <CheckItem label="Modulo cartaceo firmato" checked={!!checklist.modulo_firmato} disabled={busy}
            onChange={(v) => onToggleCheck(row, "modulo_firmato", v)} />
        </div>
      )}

      <div className="mt-2 flex flex-wrap gap-1.5">
        {section === "pending" && (
          <>
            <button onClick={() => onApprove(row)} disabled={busy} data-testid={`admin-promote-${row.id}`}
              className={`${btn} bg-tv-green text-tv-cream hover:bg-tv-green-deep`}>
              <Sparkles size={13} /> Approva
            </button>
            <button onClick={() => onReject(row)} disabled={busy} data-testid={`admin-reject-${row.id}`}
              className={`${btn} bg-tv-bordeaux/10 text-tv-bordeaux hover:bg-tv-bordeaux/20`}>
              <X size={13} /> Rifiuta
            </button>
          </>
        )}

        {section === "approved" && (
          <>
            {row.has_registration && (
              <button onClick={() => onPdf(row)} disabled={pdfLoadingId === row.registration_id} className={btnLight}>
                {pdfLoadingId === row.registration_id ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} Scarica PDF
              </button>
            )}
            {row.has_registration && row.metodo_pagamento && (
              <button onClick={() => onTogglePayment(row)} className={`${btn} ${row.payment_completed ? "bg-tv-green/20 text-tv-green-deep hover:bg-tv-bordeaux/10 hover:text-tv-bordeaux" : "bg-tv-orange/30 text-tv-green-deep hover:bg-tv-orange/50"}`}>
                {row.payment_completed ? "✓ Pagato" : (row.metodo_pagamento === "elettronico" ? "⏳ Verifica SumUp" : "⏳ Da ricevere")}
              </button>
            )}
            {canEdit && (
              <button onClick={() => onEdit(row)} className={btnLight}><Pencil size={13} /> Modifica</button>
            )}
          </>
        )}

        {section === "completed" && (
          <button onClick={() => onEdit(row)} className={btnLight}><Pencil size={13} /> Modifica</button>
        )}

        {section !== "pending" && row.email && (
          <button onClick={() => onResend(row)} className={btnLight} title="Reinvia email di conferma">
            <Mail size={13} /> Reinvia email
          </button>
        )}
        {section !== "pending" && (
          <button onClick={() => onToggleFondatore(row)} className={`${btn} ${row.is_fondatore ? "bg-amber-400/30 text-amber-700 hover:bg-amber-500 hover:text-white" : "bg-amber-100/60 text-amber-600 hover:bg-amber-300/50"}`}>
            ★ {row.is_fondatore ? "Fondatore" : "Segna come fondatore"}
          </button>
        )}

        {section === "approved" && allFour && (
          <>
            <button onClick={() => onCopy(row)} disabled={busy} className={`${btn} bg-tv-green-deep text-tv-cream hover:bg-tv-green-deep/85`}>
              <Copy size={13} /> Copia dati
            </button>
            <button onClick={() => onComplete(row)} disabled={busy} className={`${btn} bg-tv-bordeaux text-white hover:bg-tv-bordeaux/85`}>
              {busy ? <Loader2 size={13} className="animate-spin" /> : <ShieldOff size={13} />} Cancella dati e completa
            </button>
          </>
        )}

        {section !== "pending" && (
          <button onClick={() => onDelete(row)} disabled={busy} aria-label="Elimina" title="Elimina"
            className={`${btn} bg-tv-bordeaux/10 text-tv-bordeaux hover:bg-tv-bordeaux hover:text-tv-cream`}>
            <Trash2 size={13} /> Elimina
          </button>
        )}
      </div>
    </article>
  );
};

const CopyDataModal = ({ row, token, onClose }) => {
  const [record, setRecord] = useState(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    axios.get(`${API}/admin/members/${row.member_id}/record`, { headers: { Authorization: `Bearer ${token}` } })
      .then(res => { if (alive) setRecord(res.data.row); })
      .catch(err => { if (alive) setError(err?.response?.data?.detail || "Impossibile recuperare i dati del socio."); });
    return () => { alive = false; };
  }, [row.member_id, token]);

  const entries = record ? Object.entries(buildMembersSheet([record])[0]) : [];
  const line = entries.map(([, v]) => String(v ?? "").replace(/[\t\r\n]+/g, " ").trim()).join("\t");

  const handleCopy = async () => {
    const ok = await copyText(line);
    setCopied(ok);
    if (ok) toast.success("Dati copiati! Incollali nel tuo Excel.");
    else toast.error("Copia non riuscita: tocca il riquadro, seleziona tutto e copia a mano.");
  };

  return (
    <div className="fixed inset-0 z-[60] bg-tv-green-deep/70 backdrop-blur-sm flex items-start justify-center p-3 sm:p-4 overflow-y-auto" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-xl bg-tv-cream rounded-[2rem] p-5 md:p-8 my-4 md:my-8">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <div className="text-xs font-bold uppercase tracking-widest text-tv-bordeaux">Copia dati socio</div>
            <h3 className="mt-1 font-display font-black text-xl md:text-2xl text-tv-green-deep break-words">{row.first_name} {row.last_name}</h3>
          </div>
          <button type="button" onClick={onClose} aria-label="Chiudi" className="p-2.5 rounded-full bg-tv-green-deep text-tv-cream hover:bg-tv-green shrink-0"><X size={16} /></button>
        </div>

        {error ? (
          <p className="text-sm text-tv-bordeaux">{error}</p>
        ) : !record ? (
          <div className="flex items-center justify-center gap-2 py-10 text-tv-green-deep/50 text-sm"><Loader2 size={18} className="animate-spin" /> Recupero i dati…</div>
        ) : (
          <>
            <p className="text-sm text-tv-green-deep/70 mb-3">
              Premi <strong>Copia</strong> e incolla nella prima cella libera del tuo Excel: i valori si dispongono in colonna con la stessa struttura del file che usi.
            </p>
            <button type="button" onClick={handleCopy}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-4 rounded-full bg-tv-green-deep text-tv-cream font-bold text-sm hover:bg-tv-green-deep/85 transition-colors">
              {copied ? <Check size={16} /> : <Copy size={16} />} {copied ? "Copiato! Copia di nuovo" : "Copia dati negli appunti"}
            </button>
            <label className="block mt-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-tv-green-deep/60 mb-1">Se la copia non funziona: tocca il riquadro, seleziona tutto e copia</div>
              <textarea readOnly rows={3} value={line} onFocus={(e) => e.target.select()}
                className="w-full px-3 py-2 rounded-xl bg-white border border-tv-green-deep/15 text-[11px] font-mono text-tv-green-deep resize-none outline-none" />
            </label>
            <details className="mt-4">
              <summary className="cursor-pointer text-xs font-bold text-tv-green-deep/70 py-1">Anteprima dei campi copiati</summary>
              <dl className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
                {entries.filter(([, v]) => String(v ?? "").trim() !== "").map(([k, v]) => (
                  <div key={k} className="min-w-0">
                    <dt className="text-tv-green-deep/45">{k}</dt>
                    <dd className="font-semibold text-tv-green-deep break-words">{String(v)}</dd>
                  </div>
                ))}
              </dl>
            </details>
            <p className="mt-4 text-[11px] text-tv-green-deep/50">
              Quando hai finito, chiudi questa finestra e premi <strong>Cancella dati e completa</strong>.
            </p>
          </>
        )}
      </div>
    </div>
  );
};

const RegistrationsManager = ({
  list, pdfLoadingId, busyKey,
  onApprove, onReject, onPdf, onResend, onTogglePayment, onToggleFondatore,
  onToggleCheck, onCopy, onComplete, onEdit, onDelete,
  onAddManual, onSyncTessere, syncingTessere,
}) => {
  const [activeFilter, setActiveFilter] = useState("pending");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortField, setSortField] = useState("tessera_number");
  const [sortDir, setSortDir] = useState("asc");
  const [onlyUnsigned, setOnlyUnsigned] = useState(false);

  const exportRegistrations = (rows) => {
    try {
      if (!rows || rows.length === 0) { toast.error("Nessuna iscrizione da esportare nel filtro attivo."); return; }
      const fmtDay2 = (d) => { try { return new Date(d).toLocaleDateString("it-IT"); } catch { return d || ""; } };
      const sheet = rows.map(r => ({
        "Data richiesta": fmtDay2(r.created_at),
        "Nome": r.first_name || "",
        "Cognome": r.last_name || "",
        "Email": r.email || "",
        "Telefono": r.phone || "",
        "Stato": SECTION_LABELS[r.section] || "",
        "N° Tessera": r.tessera_number || "",
        "Pagamento": r.payment_completed ? "Sì" : "No",
        "Motivazione": r.motivation || "",
      }));
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(sheet);
      ws["!cols"] = Object.keys(sheet[0]).map(k => ({ wch: Math.min(Math.max(k.length, ...sheet.map(r => String(r[k] ?? "").length)) + 2, 50) }));
      XLSX.utils.book_append_sheet(wb, ws, "Richieste iscrizione");
      XLSX.writeFile(wb, `iscrizioni-${new Date().toISOString().slice(0, 10)}.xlsx`);
      toast.success(`Esportate ${sheet.length} richieste.`);
    } catch (e) {
      toast.error("Errore export: " + (e.message || e));
    }
  };

  const counts = useMemo(() => ({
    pending: list.filter(r => r.section === "pending").length,
    approved: list.filter(r => r.section === "approved").length,
    completed: list.filter(r => r.section === "completed").length,
    unsigned: list.filter(isUnsignedMember).length,
  }), [list]);

  // Quanti risultati della ricerca stanno nelle ALTRE sezioni (la ricerca guarda solo quella aperta).
  const altrove = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const nomi = { pending: "In attesa", approved: "Approvati", completed: COMPLETED_SECTION };
    return Object.keys(nomi).filter(k => k !== activeFilter).map(k => ({
      key: k, label: nomi[k],
      n: list.filter(r => r.section === k && (corrisponde(q, r.first_name, r.last_name, r.email) || String(r.tessera_number || "") === q)).length,
    })).filter(x => x.n > 0);
  }, [list, activeFilter, searchQuery]);

  const filteredList = useMemo(() => {
    let items = list.filter(r => r.section === activeFilter);
    if (activeFilter === "completed" && onlyUnsigned) items = items.filter(isUnsignedMember);
    const q = searchQuery.trim().toLowerCase();
    if (q) items = items.filter(r =>
      corrisponde(q, r.first_name, r.last_name, r.email) ||
      String(r.tessera_number || "") === q
    );
    return [...items].sort((a, b) => compareSoci(a, b, sortField, sortDir, activeFilter));
  }, [list, activeFilter, onlyUnsigned, searchQuery, sortField, sortDir]);

  const toggleSort = (field) => {
    if (sortField === field) setSortDir(d => (d === "asc" ? "desc" : "asc"));
    else { setSortField(field); setSortDir(field === "created_at" ? "desc" : "asc"); }
  };
  const SortArrow = ({ field }) => sortField === field
    ? (sortDir === "asc" ? <ChevronUp size={10} /> : <ChevronDown size={10} />)
    : null;

  if (list.length === 0) {
    return (
      <div className="rounded-[2rem] p-10 bg-white border border-tv-green-deep/10 text-center text-tv-green-deep/60" data-testid="admin-empty">
        Ancora niente qui. Quando qualcuno invierà un modulo, lo vedrai apparire.
      </div>
    );
  }

  const captions = {
    pending: "Richieste di iscrizione da valutare: puoi approvarle o rifiutarle.",
    approved: "Spunta le 4 voci man mano che procedi: quando sono tutte spuntate puoi copiare i dati e completare la pratica.",
    completed: "Pratiche chiuse al 100%: restano solo i dati principali, i dati sensibili sono stati cancellati.",
  };

  return (
    <div className="bg-white rounded-[2rem] border border-tv-green-deep/10 overflow-hidden" data-testid="admin-list">
      <div className="px-4 sm:px-5 py-4 border-b border-tv-green-deep/10 flex flex-wrap items-center gap-3">
        <div className="flex flex-wrap items-center gap-1 bg-tv-cream rounded-xl p-1">
          {[
            { key: "pending", label: `In attesa (${counts.pending})` },
            { key: "approved", label: `Approvati (${counts.approved})` },
            { key: "completed", label: `${COMPLETED_SECTION} (${counts.completed})` },
          ].map(f => (
            <button key={f.key} onClick={() => setActiveFilter(f.key)}
              className={`px-3 py-2 rounded-lg text-xs font-bold transition-all ${
                activeFilter === f.key ? "bg-tv-green-deep text-tv-cream shadow-sm" : "text-tv-green-deep/50 hover:text-tv-green-deep"
              }`}>{f.label}</button>
          ))}
        </div>
        <div className="relative flex-1 min-w-[180px]">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-tv-green-deep/35 pointer-events-none" />
          <input type="text" placeholder="Cerca nome, email o tessera…" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-8 pr-4 py-2 rounded-xl bg-tv-cream border border-tv-green-deep/15 focus:border-tv-green outline-none text-xs text-tv-green-deep" />
        </div>
        <div className="flex flex-wrap items-center gap-1 bg-tv-cream rounded-xl p-1 border border-tv-green-deep/10">
          <span className="text-[10px] text-tv-green-deep/40 px-2 font-bold uppercase tracking-wider">Ordina</span>
          {[{ key: "name", label: "Nome" }, { key: "tessera_number", label: "Tessera" }, { key: "created_at", label: "Data" }].map(s => (
            <button key={s.key} onClick={() => toggleSort(s.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap flex items-center gap-0.5 ${
                sortField === s.key ? "bg-tv-green-deep text-tv-cream" : "text-tv-green-deep/50 hover:text-tv-green-deep"
              }`}>
              {s.label}<SortArrow field={s.key} />
            </button>
          ))}
        </div>
        {onAddManual && (
          <button onClick={onAddManual}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-tv-green-deep text-tv-cream text-xs font-bold hover:bg-tv-green-deep/80 transition-colors whitespace-nowrap">
            + Cartaceo
          </button>
        )}
        <button onClick={() => exportRegistrations(filteredList)}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-tv-green-deep/15 text-tv-green-deep/70 hover:text-tv-green-deep hover:border-tv-green-deep/30 text-xs font-bold transition-all whitespace-nowrap">
          ⬇ Esporta XLSX
        </button>
        {onSyncTessere && (
          <button onClick={onSyncTessere} disabled={syncingTessere}
            title="Allinea il numero tessera tra iscrizioni e anagrafica soci (utile se un numero è stato aggiunto dopo l'approvazione)"
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-tv-green-deep/15 text-tv-green-deep/70 hover:text-tv-green-deep hover:border-tv-green-deep/30 text-xs font-bold transition-all whitespace-nowrap disabled:opacity-50">
            {syncingTessere ? "Riallineo…" : "🔄 Riallinea tessere"}
          </button>
        )}
      </div>
      <p className="px-4 sm:px-5 pt-3 text-xs text-tv-green-deep/55">{captions[activeFilter]}</p>
      {activeFilter === "completed" && (counts.unsigned > 0 || onlyUnsigned) && (
        <p className="px-4 sm:px-5 pt-1 text-xs text-tv-green-deep/55" data-testid="admin-unsigned-note">
          {counts.unsigned === 0
            ? "Nessun socio da far firmare."
            : counts.unsigned === 1
              ? "Resta 1 socio da far firmare."
              : `Restano ${counts.unsigned} soci da far firmare.`}{" "}
          <button type="button" onClick={() => setOnlyUnsigned(v => !v)}
            className="underline font-bold text-tv-bordeaux hover:text-tv-green-deep">
            {onlyUnsigned ? "Mostra tutti" : counts.unsigned === 1 ? "Clicca qui per visualizzarlo" : "Clicca qui per visualizzarli"}
          </button>
        </p>
      )}
      {altrove.length > 0 && (
        <p className="px-5 py-2.5 text-xs text-tv-green-deep/70 bg-tv-mint/20 border-b border-tv-green-deep/10">
          La ricerca trova anche:{" "}
          {altrove.map((x, i) => (
            <React.Fragment key={x.key}>
              {i > 0 && ", "}
              <button onClick={() => setActiveFilter(x.key)} className="font-bold underline">{x.n} in «{x.label}»</button>
            </React.Fragment>
          ))}
        </p>
      )}
      {filteredList.length === 0 ? (
        <div className="text-center py-16 text-tv-green-deep/40 text-sm">Nessun risultato.</div>
      ) : (
        <div className="space-y-2 p-2.5 sm:p-3">
          {filteredList.map(row => (
            <SocioCard key={row.key} row={row} busy={busyKey === row.key} pdfLoadingId={pdfLoadingId}
              onApprove={onApprove} onReject={onReject} onPdf={onPdf} onResend={onResend}
              onTogglePayment={onTogglePayment} onToggleFondatore={onToggleFondatore}
              onToggleCheck={onToggleCheck} onCopy={onCopy} onComplete={onComplete}
              onEdit={onEdit} onDelete={onDelete} />
          ))}
        </div>
      )}
    </div>
  );
};

const STATUS_LABELS = {
  in_lettura: { label: "In lettura", color: "bg-tv-green/20 text-tv-green-deep" },
  concluso:   { label: "Concluso",   color: "bg-tv-sky/30 text-tv-green-deep" },
  prossimamente: { label: "Prossimamente", color: "bg-tv-orange/30 text-tv-green-deep" },
};

const BOOK_GENRES = [
  "Romanzo", "Romanzo storico", "Romanzo contemporaneo", "Romanzo rosa", "Romanzo di formazione",
  "Distopico",
  "Giallo", "Thriller", "Mystery", "Horror",
  "Fantasy", "Fantascienza", "Avventura",
  "Classico", "Letteratura italiana", "Letteratura straniera",
  "Narrativa", "Raccolta di racconti",
  "Biografia", "Autobiografia", "Memorie",
  "Saggio", "Saggistica",
  "Self-help", "Crescita personale", "Benessere e Self-Help",
  "Psicologia", "Filosofia", "Spiritualità",
  "Storia", "Scienza", "Natura",
  "Economia", "Business",
  "Poesia", "Teatro",
  "Young Adult", "Graphic novel", "Fumetto",
  "Umorismo", "Satira",
  "Viaggio", "Arte", "Cucina",
  "Altro",
];

const FILM_GENRES = [
  "Azione", "Avventura", "Animazione", "Commedia", "Commedia romantica",
  "Drammatico", "Fantasy", "Fantascienza", "Horror", "Thriller",
  "Giallo / Noir", "Storico", "Biografico / Documentario", "Western",
  "Musical", "Guerra", "Romantico", "Arte / Surrealismo",
  "Cult", "Classico", "Cinema del mondo", "Altro",
];

const FILM_STATUS_LABELS = {
  in_visione:    { label: "In visione",    color: "bg-tv-sky/30 text-tv-green-deep" },
  concluso:      { label: "Concluso",      color: "bg-tv-green/20 text-tv-green-deep" },
  prossimamente: { label: "Prossimamente", color: "bg-tv-orange/15 text-tv-orange" },
};

const FILM_EMPTY = {
  title: "", director: "", cover_url: "", genre: "", status: "prossimamente",
  year: "", duration: "", screening_month: "", description: "", recensione: "",
  trailer_url: "", discussion_topics: "", external_reviews: [],
  linked_event_ids: [],
};

const BOOK_EMPTY = {
  title: "", author: "", cover_url: "", genre: "", status: "in_lettura",
  reading_month: "", start_date: "", end_date: "", description: "", recensione: "",
  pages: "", linked_event_ids: [], in_biblioteca: false, is_lent: false, is_to_find: false, quantity: 1, lent_to: "", lent_date: "",
};

const BookEditor = ({ book, events, onSave, onClose, token }) => {
  const isNew = !book.id;
  const [form, setForm] = useState({ ...BOOK_EMPTY, ...book });
  const [saving, setSaving] = useState(false);

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const submit = async (e) => {
    e.preventDefault();
    if (!form.title.trim() || !form.author.trim()) {
      toast.error("Titolo e autore sono obbligatori.");
      return;
    }
    setSaving(true);
    try {
      const authHeader = { headers: { Authorization: `Bearer ${token}` } };
      const payload = {
        title: form.title.trim(),
        author: form.author.trim(),
        cover_url: form.cover_url?.trim() || null,
        genre: form.genre?.trim() || null,
        status: form.status,
        reading_month: form.reading_month || null,
        start_date: form.start_date || null,
        end_date: form.end_date || null,
        description: form.description?.trim() || null,
        recensione: form.recensione?.trim() || null,
        linked_event_ids: form.linked_event_ids || [],
        pages: form.pages ? parseInt(form.pages, 10) : null,
        in_biblioteca: !!form.in_biblioteca,
        is_lent: !!form.is_lent,
        is_to_find: !!form.is_to_find,
        quantity: form.quantity ? parseInt(form.quantity, 10) : 1,
        lent_to: form.lent_to?.trim() || null,
        lent_date: form.lent_date || null,
      };
      if (isNew) {
        const res = await axios.post(`${API}/admin/books`, payload, authHeader);
        toast.success("Libro aggiunto!");
        onSave(res.data);
      } else {
        const res = await axios.put(`${API}/admin/books/${book.id}`, payload, authHeader);
        toast.success("Libro aggiornato!");
        onSave(res.data);
      }
      onClose();
    } catch { toast.error("Errore nel salvataggio."); }
    finally { setSaving(false); }
  };

  const fieldClass = "w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm";
  const labelClass = "block text-xs font-bold uppercase tracking-wider text-tv-green-deep/70 mb-1";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-tv-green-deep/50 p-4" onClick={onClose}>
      <div className="bg-tv-cream rounded-[2rem] w-full max-w-2xl max-h-[90vh] overflow-y-auto overflow-x-hidden shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-6 border-b border-tv-green-deep/10">
          <h2 className="font-display font-black text-xl text-tv-green-deep">
            {isNew ? "Aggiungi libro" : "Modifica libro"}
          </h2>
          <button onClick={onClose} className="p-2 rounded-full hover:bg-tv-green-deep/10"><X size={18} /></button>
        </div>
        <form onSubmit={submit} className="p-6 grid grid-cols-1 gap-4">
          <div>
            <label htmlFor="admin-book-title" className={labelClass}>Titolo *</label>
            <CatalogTitleInput id="admin-book-title" type="book" className={fieldClass} required missingOnly={!isNew}
              value={form.title} onChange={v => set("title", v)}
              onPick={d => setForm(f => fillFromCatalog(f, d,
                { ...(isNew ? { title: "title" } : {}), author: "author", genre: "genre", cover_url: "cover_url", description: "description", pages: "pages" },
                { genres: BOOK_GENRES, onlyEmpty: !isNew }))} />
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <label>
              <div className={labelClass}>Autore *</div>
              <input className={fieldClass} value={form.author} onChange={e => set("author", e.target.value)} required />
            </label>
            <label>
              <div className={labelClass}>Genere</div>
              <select className={fieldClass} value={form.genre || ""} onChange={e => set("genre", e.target.value)}>
                <option value="">— Seleziona —</option>
                {BOOK_GENRES.map(g => <option key={g} value={g}>{g}</option>)}
              </select>
            </label>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <label>
              <div className={labelClass}>Stato</div>
              <select className={fieldClass} value={form.status} onChange={e => set("status", e.target.value)}>
                <option value="in_lettura">In lettura</option>
                <option value="concluso">Concluso</option>
                <option value="prossimamente">Prossimamente</option>
              </select>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-4 items-end">
            <label className="min-w-0">
              <div className={labelClass}>Mese lettura</div>
              <input className={fieldClass} value={form.reading_month || ""} onChange={e => set("reading_month", e.target.value)} placeholder="es. 2025-07" />
            </label>
            <label className="min-w-0">
              <div className={labelClass}>Pagine</div>
              <input type="number" min="1" className={fieldClass} value={form.pages || ""} onChange={e => set("pages", e.target.value)} placeholder="es. 320" />
            </label>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <label className="min-w-0">
              <div className={labelClass}>Data inizio</div>
              <div className="w-full overflow-hidden rounded-2xl" style={{ clipPath: "inset(0)" }}>
                <input type="date" className="w-full px-2 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" value={form.start_date || ""} onChange={e => set("start_date", e.target.value)} />
              </div>
            </label>
            <label className="min-w-0">
              <div className={labelClass}>Data fine</div>
              <div className="w-full overflow-hidden rounded-2xl" style={{ clipPath: "inset(0)" }}>
                <input type="date" className="w-full px-2 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" value={form.end_date || ""} onChange={e => set("end_date", e.target.value)} />
              </div>
            </label>
          </div>
          <label>
            <div className={labelClass}>URL copertina</div>
            <div className="flex items-center gap-3">
              {form.cover_url && <img src={form.cover_url} alt="" className="w-12 h-[4.5rem] object-cover rounded-lg shrink-0 bg-white" />}
              <input className={fieldClass} value={form.cover_url || ""} onChange={e => set("cover_url", e.target.value)} placeholder="https://..." />
            </div>
            <CoverSearchWidget token={token} defaultType="book" onSelect={url => set("cover_url", url)} />
          </label>
          <label>
            <div className={labelClass}>Descrizione / perché lo leggiamo</div>
            <textarea className={`${fieldClass} resize-none`} rows={3} value={form.description || ""} onChange={e => set("description", e.target.value)} />
          </label>
          <label>
            <div className={labelClass}>Recensione redazione (dopo la lettura)</div>
            <textarea className={`${fieldClass} resize-none`} rows={4} value={form.recensione || ""} onChange={e => set("recensione", e.target.value)} />
          </label>

          {/* Biblioteca */}
          <div className="rounded-2xl border border-tv-green-deep/10 p-4 grid gap-3">
            <div className="text-xs font-black uppercase tracking-wider text-tv-green-deep/50">Biblioteca fisica</div>
            <label className="flex items-center gap-3 cursor-pointer">
              <input type="checkbox" checked={!!form.in_biblioteca} onChange={e => set("in_biblioteca", e.target.checked)} className="w-4 h-4 accent-tv-green-deep" />
              <span className="text-sm font-bold text-tv-green-deep">Disponibile in sede</span>
            </label>
            <label className="flex items-center gap-3 cursor-pointer">
              <input type="checkbox" checked={!!form.is_to_find} onChange={e => set("is_to_find", e.target.checked)} className="w-4 h-4 accent-tv-orange" />
              <span className="text-sm font-bold text-tv-orange">Da reperire in autonomia</span>
            </label>
            {(form.in_biblioteca || form.is_to_find) && (
              <label>
                <div className={labelClass}>Numero copie disponibili</div>
                <input type="number" min="1" className={fieldClass} value={form.quantity || 1} onChange={e => set("quantity", e.target.value)} placeholder="es. 1" />
              </label>
            )}
            {form.is_lent && (
              <div className="grid sm:grid-cols-2 gap-3">
                <label>
                  <div className={labelClass}>Prestato a</div>
                  <input className={fieldClass} value={form.lent_to || ""} onChange={e => set("lent_to", e.target.value)} placeholder="Nome del lettore" />
                </label>
                <label>
                  <div className={labelClass}>Data prestito</div>
                  <input type="date" className={fieldClass} value={form.lent_date || ""} onChange={e => set("lent_date", e.target.value)} />
                </label>
              </div>
            )}
          </div>

          {events && events.filter(ev => ev.title?.toLowerCase().includes("club del libro")).length > 0 && (
            <div>
              <div className={labelClass}>Collega a eventi</div>
              <div className="flex flex-col gap-1 max-h-32 overflow-y-auto">
                {events.filter(ev => ev.title?.toLowerCase().includes("club del libro")).map(ev => (
                  <label key={ev.id} className="flex items-center gap-2 text-sm text-tv-green-deep cursor-pointer">
                    <input
                      type="checkbox"
                      checked={(form.linked_event_ids || []).includes(ev.id)}
                      onChange={e => {
                        const ids = form.linked_event_ids || [];
                        set("linked_event_ids", e.target.checked ? [...ids, ev.id] : ids.filter(id => id !== ev.id));
                      }}
                    />
                    {ev.title}
                  </label>
                ))}
              </div>
            </div>
          )}
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose} className="flex-1 px-4 py-3 rounded-full border border-tv-green-deep/20 text-tv-green-deep font-bold text-sm hover:bg-tv-green-deep/5">
              Annulla
            </button>
            <button type="submit" disabled={saving} className="flex-1 px-4 py-3 rounded-full bg-tv-green-deep text-tv-cream font-bold text-sm disabled:opacity-60">
              {saving ? "Salvo…" : isNew ? "Aggiungi" : "Salva"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ── FilmEditor ───────────────────────────────────────────────────────────────
const FilmEditor = ({ film, events, onSave, onClose, token }) => {
  const isNew = !film.id;
  const [form, setForm] = useState({ ...FILM_EMPTY, ...film });
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  const submit = async (e) => {
    e.preventDefault();
    if (!form.title.trim() || !form.director.trim()) { toast.error("Titolo e regista sono obbligatori."); return; }
    setSaving(true);
    try {
      const authHeader = { headers: { Authorization: `Bearer ${token}` } };
      const payload = {
        title: form.title.trim(),
        director: form.director.trim(),
        cover_url: form.cover_url?.trim() || null,
        genre: form.genre?.trim() || null,
        status: form.status,
        year: form.year ? parseInt(form.year, 10) : null,
        duration: form.duration ? parseInt(form.duration, 10) : null,
        screening_month: form.screening_month || null,
        description: form.description?.trim() || null,
        recensione: form.recensione?.trim() || null,
        trailer_url: form.trailer_url?.trim() || null,
        discussion_topics: form.discussion_topics?.trim() || null,
        external_reviews: (form.external_reviews || []).filter(r => r.source?.trim()),
        linked_event_ids: form.linked_event_ids || [],
      };
      if (isNew) {
        const res = await axios.post(`${API}/admin/films`, payload, authHeader);
        toast.success("Film aggiunto!");
        onSave(res.data);
      } else {
        const res = await axios.put(`${API}/admin/films/${film.id}`, payload, authHeader);
        toast.success("Film aggiornato!");
        onSave(res.data);
      }
      onClose();
    } catch { toast.error("Errore nel salvataggio."); }
    finally { setSaving(false); }
  };

  const fieldClass = "w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm";
  const labelClass = "block text-xs font-bold uppercase tracking-wider text-tv-green-deep/70 mb-1";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-tv-green-deep/50 p-4" onClick={onClose}>
      <div className="bg-tv-cream rounded-[2rem] w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-6 border-b border-tv-green-deep/10">
          <h2 className="font-display font-black text-xl text-tv-green-deep">
            {isNew ? "Aggiungi film" : "Modifica film"}
          </h2>
          <button onClick={onClose} className="p-2 rounded-full hover:bg-tv-green-deep/10"><X size={18} /></button>
        </div>
        <form onSubmit={submit} className="p-6 grid gap-4">
          <div>
            <label htmlFor="admin-film-title" className={labelClass}>Titolo *</label>
            <CatalogTitleInput id="admin-film-title" type="movie" className={fieldClass} required missingOnly={!isNew}
              value={form.title} onChange={v => set("title", v)}
              onPick={d => setForm(f => fillFromCatalog(f, d,
                { ...(isNew ? { title: "title" } : {}), director: "director", genre: "genre", year: "year", duration: "runtime", cover_url: "cover_url", description: "description", trailer_url: "trailer_url" },
                { genres: FILM_GENRES, onlyEmpty: !isNew }))} />
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <label>
              <div className={labelClass}>Regista *</div>
              <input className={fieldClass} value={form.director} onChange={e => set("director", e.target.value)} required />
            </label>
            <label>
              <div className={labelClass}>Genere</div>
              <select className={fieldClass} value={form.genre || ""} onChange={e => set("genre", e.target.value)}>
                <option value="">— Seleziona —</option>
                {FILM_GENRES.map(g => <option key={g} value={g}>{g}</option>)}
              </select>
            </label>
          </div>
          <div className="grid sm:grid-cols-2 gap-4">
            <label>
              <div className={labelClass}>Stato</div>
              <select className={fieldClass} value={form.status} onChange={e => set("status", e.target.value)}>
                <option value="in_visione">In visione</option>
                <option value="concluso">Concluso</option>
                <option value="prossimamente">Prossimamente</option>
              </select>
            </label>
          </div>
          <div className="grid sm:grid-cols-3 gap-4">
            <label>
              <div className={labelClass}>Mese proiezione</div>
              <input className={fieldClass} value={form.screening_month || ""} onChange={e => set("screening_month", e.target.value)} placeholder="es. 2025-09" />
            </label>
            <label>
              <div className={labelClass}>Anno uscita</div>
              <input type="number" min="1900" max="2099" className={fieldClass} value={form.year || ""} onChange={e => set("year", e.target.value)} placeholder="es. 2023" />
            </label>
            <label>
              <div className={labelClass}>Durata (min)</div>
              <input type="number" min="1" className={fieldClass} value={form.duration || ""} onChange={e => set("duration", e.target.value)} placeholder="es. 120" />
            </label>
          </div>
          <label>
            <div className={labelClass}>URL locandina</div>
            <div className="flex items-center gap-3">
              {form.cover_url && <img src={form.cover_url} alt="" className="w-12 h-[4.5rem] object-cover rounded-lg shrink-0 bg-white" />}
              <input className={fieldClass} value={form.cover_url || ""} onChange={e => set("cover_url", e.target.value)} placeholder="https://..." />
            </div>
            <CoverSearchWidget token={token} defaultType="movie" onSelect={url => set("cover_url", url)} />
          </label>
          <label>
            <div className={labelClass}>Descrizione / perché lo guardiamo</div>
            <textarea className={`${fieldClass} resize-none`} rows={3} value={form.description || ""} onChange={e => set("description", e.target.value)} />
          </label>
          <label>
            <div className={labelClass}>Recensione redazione (dopo la proiezione)</div>
            <textarea className={`${fieldClass} resize-none`} rows={4} value={form.recensione || ""} onChange={e => set("recensione", e.target.value)} />
          </label>
          <label>
            <div className={labelClass}>Link trailer (YouTube o altro)</div>
            <input className={fieldClass} value={form.trailer_url || ""} onChange={e => set("trailer_url", e.target.value)} placeholder="https://youtube.com/watch?v=..." />
          </label>
          <label>
            <div className={labelClass}>Temi di discussione</div>
            <textarea className={`${fieldClass} resize-none`} rows={3} value={form.discussion_topics || ""} onChange={e => set("discussion_topics", e.target.value)} placeholder="Es. Il ruolo dell'identità, La redenzione, ..." />
          </label>
          <div className="rounded-2xl border border-tv-green-deep/10 p-4 grid gap-3">
            <div className={labelClass}>Recensioni della critica</div>
            {(form.external_reviews || []).map((r, i) => (
              <div key={i} className="flex gap-2 items-start">
                <input
                  value={r.source || ""}
                  onChange={e => { const arr = [...(form.external_reviews || [])]; arr[i] = { ...arr[i], source: e.target.value }; set("external_reviews", arr); }}
                  placeholder="Fonte (es. MyMovies)"
                  className="flex-1 text-sm border border-tv-green-deep/20 rounded-lg px-2 py-1.5 focus:outline-none"
                />
                <input
                  value={r.score || ""}
                  onChange={e => { const arr = [...(form.external_reviews || [])]; arr[i] = { ...arr[i], score: e.target.value }; set("external_reviews", arr); }}
                  placeholder="Voto (es. 7/10)"
                  className="w-24 text-sm border border-tv-green-deep/20 rounded-lg px-2 py-1.5 focus:outline-none"
                />
                <input
                  value={r.url || ""}
                  onChange={e => { const arr = [...(form.external_reviews || [])]; arr[i] = { ...arr[i], url: e.target.value }; set("external_reviews", arr); }}
                  placeholder="URL (opzionale)"
                  className="flex-1 text-sm border border-tv-green-deep/20 rounded-lg px-2 py-1.5 focus:outline-none"
                />
                <button type="button" onClick={() => set("external_reviews", (form.external_reviews || []).filter((_, j) => j !== i))}
                  className="p-1.5 rounded-full hover:bg-tv-bordeaux/10 text-tv-bordeaux shrink-0 mt-0.5"><X size={14} /></button>
              </div>
            ))}
            <button type="button"
              onClick={() => set("external_reviews", [...(form.external_reviews || []), { source: "", score: "", url: "" }])}
              className="text-xs font-bold text-tv-sky hover:text-tv-green-deep flex items-center gap-1">
              <Plus size={12} /> Aggiungi fonte critica
            </button>
          </div>
          {events && events.filter(ev => ev.title?.toLowerCase().includes("cineforum")).length > 0 && (
            <div>
              <div className={labelClass}>Collega a eventi</div>
              <div className="flex flex-col gap-1 max-h-32 overflow-y-auto">
                {events.filter(ev => ev.title?.toLowerCase().includes("cineforum")).map(ev => (
                  <label key={ev.id} className="flex items-center gap-2 text-sm text-tv-green-deep cursor-pointer">
                    <input
                      type="checkbox"
                      checked={(form.linked_event_ids || []).includes(ev.id)}
                      onChange={e => {
                        const ids = form.linked_event_ids || [];
                        set("linked_event_ids", e.target.checked ? [...ids, ev.id] : ids.filter(id => id !== ev.id));
                      }}
                    />
                    {ev.title}
                  </label>
                ))}
              </div>
            </div>
          )}
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose} className="flex-1 px-4 py-3 rounded-full border border-tv-green-deep/20 text-tv-green-deep font-bold text-sm hover:bg-tv-green-deep/5">
              Annulla
            </button>
            <button type="submit" disabled={saving} className="flex-1 px-4 py-3 rounded-full bg-tv-sky text-white font-bold text-sm disabled:opacity-60">
              {saving ? "Salvo…" : isNew ? "Aggiungi" : "Salva"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

// ── Sottosezione Prestiti ────────────────────────────────────────────────────
const LoanManager = ({ books, token, onReload }) => {
  const authHeader = { headers: { Authorization: `Bearer ${token}` } };
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ title: "", author: "", cover_url: "", lent_to: "", lent_date: "" });
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [savingEdit, setSavingEdit] = useState(false);

  const libraryBooks = books.filter(b => b.is_library_book || b.in_biblioteca);
  const availableBooks = libraryBooks.filter(b => !b.is_lent);
  const lentBooks = libraryBooks.filter(b => b.is_lent);

  const handleReturn = async (book) => {
    try {
      await axios.put(`${API}/admin/books/${book.id}`,
        { is_lent: false, lent_to: null, lent_date: null, is_library_book: true },
        authHeader
      );
      toast.success("Segnato come disponibile.");
      onReload();
    } catch { toast.error("Errore."); }
  };

  const handleDelete = async (book) => {
    if (!window.confirm(`Eliminare "${book.title}"?`)) return;
    try {
      await axios.delete(`${API}/admin/books/${book.id}`, authHeader);
      toast.success("Libro eliminato.");
      onReload();
    } catch { toast.error("Errore nell'eliminazione."); }
  };

  const startEdit = (book) => {
    setEditingId(book.id);
    setEditForm({ title: book.title || "", author: book.author || "", cover_url: book.cover_url || "", lent_to: book.lent_to || "", lent_date: book.lent_date || "" });
  };

  const handleSaveEdit = async (book) => {
    setSavingEdit(true);
    try {
      const lent_to = editForm.lent_to.trim();
      await axios.put(`${API}/admin/books/${book.id}`, {
        title: editForm.title.trim() || book.title,
        author: editForm.author.trim() || "—",
        cover_url: editForm.cover_url.trim() || null,
        lent_to: lent_to || null,
        lent_date: editForm.lent_date || null,
        is_lent: !!lent_to,
        is_library_book: true,
      }, authHeader);
      toast.success("Salvato.");
      setEditingId(null);
      onReload();
    } catch { toast.error("Errore nel salvataggio."); }
    finally { setSavingEdit(false); }
  };

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) { toast.error("Inserisci il titolo del libro."); return; }
    setSaving(true);
    try {
      const lent_to = form.lent_to.trim();
      await axios.post(`${API}/admin/books`, {
        title: form.title.trim(),
        author: form.author.trim() || "—",
        cover_url: form.cover_url.trim() || null,
        is_lent: !!lent_to,
        lent_to: lent_to || null,
        lent_date: form.lent_date || null,
        in_biblioteca: true,
        is_library_book: true,
      }, authHeader);
      toast.success("Libro aggiunto.");
      setForm({ title: "", author: "", cover_url: "", lent_to: "", lent_date: "" });
      setAdding(false);
      onReload();
    } catch { toast.error("Errore nel salvataggio."); }
    finally { setSaving(false); }
  };

  const fieldClass = "w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm";
  const editFieldClass = "w-full px-3 py-2 rounded-xl bg-tv-cream border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm";

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h3 className="font-display font-black text-xl text-tv-green-deep">Libro sospeso</h3>
        <button onClick={() => setAdding(a => !a)} className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-tv-bordeaux text-tv-cream font-bold text-sm hover:bg-tv-bordeaux/80 transition-colors">
          <Plus size={15} /> Aggiungi libro
        </button>
      </div>

      {adding && (
        <form onSubmit={handleAdd} className="rounded-2xl border border-tv-bordeaux/20 bg-tv-bordeaux/5 p-5 grid gap-4">
          <div className="text-sm font-black text-tv-bordeaux uppercase tracking-wider">Nuovo libro</div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="admin-library-title" className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">Titolo *</label>
              <CatalogTitleInput id="admin-library-title" type="book" className={fieldClass} required
                value={form.title} onChange={v => setForm(f => ({ ...f, title: v }))}
                onPick={d => setForm(f => fillFromCatalog(f, d, { title: "title", author: "author", cover_url: "cover_url" }))} />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">Autore</label>
              <input className={fieldClass} value={form.author} onChange={e => setForm(f => ({ ...f, author: e.target.value }))} placeholder="es. Elena Ferrante" />
            </div>
          </div>
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">URL copertina</label>
            <div className="flex items-center gap-3">
              {form.cover_url && <img src={form.cover_url} alt="" className="w-12 h-[4.5rem] object-cover rounded-lg shrink-0 bg-white" />}
              <input className={fieldClass} value={form.cover_url} onChange={e => setForm(f => ({ ...f, cover_url: e.target.value }))} placeholder="https://..." />
            </div>
            <CoverSearchWidget token={token} defaultType="book" onSelect={url => setForm(f => ({ ...f, cover_url: url }))} />
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">Prestato a <span className="text-tv-green-deep/30 normal-case font-normal">(vuoto = disponibile)</span></label>
              <input className={fieldClass} value={form.lent_to} onChange={e => setForm(f => ({ ...f, lent_to: e.target.value }))} placeholder="Nome e cognome del lettore" />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">Data prestito</label>
              <input type="date" className={fieldClass} value={form.lent_date} onChange={e => setForm(f => ({ ...f, lent_date: e.target.value }))} />
            </div>
          </div>
          <div className="flex gap-3">
            <button type="button" onClick={() => setAdding(false)} className="px-4 py-2.5 rounded-full border border-tv-green-deep/20 text-tv-green-deep font-bold text-sm">Annulla</button>
            <button type="submit" disabled={saving} className="px-5 py-2.5 rounded-full bg-tv-bordeaux text-tv-cream font-bold text-sm disabled:opacity-60">{saving ? "Salvo…" : "Conferma"}</button>
          </div>
        </form>
      )}

      {libraryBooks.length === 0 ? (
        <div className="rounded-2xl bg-white border border-tv-green-deep/10 p-8 text-center text-tv-green-deep/40">
          Nessun libro registrato.
        </div>
      ) : (
        <div className="space-y-6">
          {availableBooks.length > 0 && (
            <div>
              <div className="text-xs font-black uppercase tracking-widest text-tv-green-deep/50 mb-3">✅ Disponibili ({availableBooks.length})</div>
              <div className="grid gap-3">
                {availableBooks.map(book => renderLibraryBook(book))}
              </div>
            </div>
          )}
          {lentBooks.length > 0 && (
            <div>
              <div className="text-xs font-black uppercase tracking-widest text-tv-orange/70 mb-3">📤 In giro ({lentBooks.length})</div>
              <div className="grid gap-3">
                {lentBooks.map(book => renderLibraryBook(book))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );

  function renderLibraryBook(book) { return (
            <div key={book.id} className="bg-white rounded-2xl border border-tv-green-deep/10 overflow-hidden">
              <div className="p-4 flex items-center gap-4">
                {book.cover_url ? (
                  <img src={book.cover_url} alt={book.title} className="w-10 h-14 object-cover rounded-xl shrink-0" />
                ) : (
                  <div className="w-10 h-14 rounded-xl bg-tv-green-deep/8 flex items-center justify-center shrink-0">
                    <BookOpen size={16} className="text-tv-green-deep/25" />
                  </div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-tv-green-deep leading-tight truncate">{book.title}</div>
                  <div className="text-sm text-tv-green-deep/50">{book.author}</div>
                  <div className="mt-1 flex flex-wrap gap-2 text-xs">
                    {book.is_lent ? (
                      <>
                        <span className="text-tv-bordeaux font-bold">📤 In prestito</span>
                        {book.lent_to && <span className="text-tv-green-deep/60">👤 {book.lent_to}</span>}
                        {book.lent_date && <span className="text-tv-green-deep/60">📅 dal {fmtDay(book.lent_date)}</span>}
                      </>
                    ) : (
                      <span className="text-tv-green-deep/60 font-bold">✅ Disponibile</span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {book.is_lent && (
                    <button onClick={() => handleReturn(book)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-tv-green/20 text-tv-green-deep font-bold text-xs hover:bg-tv-green/40 transition-colors">
                      ✓ Restituito
                    </button>
                  )}
                  <button onClick={() => editingId === book.id ? setEditingId(null) : startEdit(book)} className="p-2 rounded-full hover:bg-tv-green-deep/8 text-tv-green-deep/40 hover:text-tv-green-deep transition-colors" title="Modifica">
                    <Pencil size={14} />
                  </button>
                  <button onClick={() => handleDelete(book)} className="p-2 rounded-full hover:bg-tv-bordeaux/10 text-tv-bordeaux/40 hover:text-tv-bordeaux transition-colors" title="Elimina">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
              {editingId === book.id && (
                <div className="border-t border-tv-green-deep/8 bg-tv-cream/60 p-4 grid gap-3">
                  <div className="grid sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40 mb-1">Titolo</label>
                      <input className={editFieldClass} value={editForm.title} onChange={e => setEditForm(f => ({ ...f, title: e.target.value }))} />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40 mb-1">Autore</label>
                      <input className={editFieldClass} value={editForm.author} onChange={e => setEditForm(f => ({ ...f, author: e.target.value }))} />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40 mb-1">URL copertina</label>
                    <input className={editFieldClass} value={editForm.cover_url} onChange={e => setEditForm(f => ({ ...f, cover_url: e.target.value }))} placeholder="https://..." />
                    <CoverSearchWidget token={token} defaultType="book" onSelect={url => setEditForm(f => ({ ...f, cover_url: url }))} />
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40 mb-1">Prestato a <span className="text-tv-green-deep/25 normal-case font-normal">(vuoto = disponibile)</span></label>
                      <input className={editFieldClass} value={editForm.lent_to} onChange={e => setEditForm(f => ({ ...f, lent_to: e.target.value }))} placeholder="Nome e cognome" />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40 mb-1">Data prestito</label>
                      <input type="date" className={editFieldClass} value={editForm.lent_date} onChange={e => setEditForm(f => ({ ...f, lent_date: e.target.value }))} />
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setEditingId(null)} className="px-3 py-1.5 rounded-full border border-tv-green-deep/20 text-tv-green-deep font-bold text-xs">Annulla</button>
                    <button type="button" onClick={() => handleSaveEdit(book)} disabled={savingEdit} className="px-4 py-1.5 rounded-full bg-tv-green-deep text-tv-cream font-bold text-xs disabled:opacity-60">{savingEdit ? "…" : "Salva"}</button>
                  </div>
                </div>
              )}
            </div>
  ); }
};

// ── ProposalAdminCard ─────────────────────────────────────────────────────────
const ProposalAdminCard = ({ p, onDelete, onReload, token }) => {
  const authHeader = { headers: { Authorization: `Bearer ${token}` } };
  const [showVoters, setShowVoters] = useState(false);
  const [clearingAnon, setClearingAnon] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [savingEdit, setSavingEdit] = useState(false);
  const voters = p.voters || [];
  const anonCount = p.votes - voters.length;

  const handleClearAnon = async () => {
    if (!window.confirm(`Rimuovere ${anonCount} vot${anonCount === 1 ? "o anonimo" : "i anonimi"}? Rimarranno solo i voti con nome registrato.`)) return;
    setClearingAnon(true);
    try {
      await axios.post(`${API}/admin/proposals/${p.id}/remove-anon-votes`, {}, authHeader);
      toast.success("Voti anonimi rimossi.");
      onReload();
    } catch { toast.error("Errore."); }
    finally { setClearingAnon(false); }
  };

  const startEdit = () => {
    setEditForm({ title: p.title || "", author: p.author || "", genre: p.genre || "", cover_url: p.cover_url || "", description: p.description || "", proposed_month: p.proposed_month || "" });
    setEditing(true);
  };

  const handleSaveEdit = async () => {
    setSavingEdit(true);
    try {
      await axios.put(`${API}/admin/proposals/${p.id}`, {
        title: editForm.title.trim() || p.title,
        author: editForm.author.trim() || p.author,
        genre: editForm.genre.trim() || null,
        cover_url: editForm.cover_url.trim() || null,
        description: editForm.description.trim() || null,
        proposed_month: editForm.proposed_month || p.proposed_month,
      }, authHeader);
      toast.success("Proposta aggiornata.");
      setEditing(false);
      onReload();
    } catch { toast.error("Errore nel salvataggio."); }
    finally { setSavingEdit(false); }
  };

  return (
    <div className="bg-white rounded-2xl border border-tv-green-deep/10 overflow-hidden">
      <div className="p-4 flex items-start gap-4">
        {p.cover_url ? (
          <img src={p.cover_url} alt={p.title} className="w-10 h-14 object-cover rounded-xl shrink-0" />
        ) : (
          <div className="w-10 h-14 rounded-xl bg-tv-green-deep/8 flex items-center justify-center shrink-0">
            <BookOpen size={16} className="text-tv-green-deep/25" />
          </div>
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="font-bold text-tv-green-deep">{p.title}</span>
            <span className="text-sm text-tv-green-deep/55">{p.author}</span>
            {p.genre && <span className="text-xs text-tv-green-deep/40 italic">{p.genre}</span>}
            <span className="text-xs font-black text-tv-orange">👍 {p.votes} voti</span>
            <span className="text-xs text-tv-green-deep/30">{p.proposed_month}</span>
          </div>
          {(p.nome || p.cognome) && (
            <div className="flex items-center gap-2 mt-1">
              <span className="text-xs text-tv-green-deep/55">Proposto da: <strong>{[p.nome, p.cognome].filter(Boolean).join(" ")}</strong></span>
              {p.in_community_whatsapp !== null && p.in_community_whatsapp !== undefined && (
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${p.in_community_whatsapp ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"}`}>
                  {p.in_community_whatsapp ? "Community" : "Non nella community"}
                </span>
              )}
            </div>
          )}
          {voters.length > 0 && (
            <button onClick={() => setShowVoters(v => !v)}
              className="mt-1.5 text-[11px] font-bold text-tv-sky hover:text-tv-green-deep transition-colors flex items-center gap-1">
              👥 {voters.length} {voters.length === 1 ? "votante" : "votanti"} {showVoters ? "▲" : "▼"}
            </button>
          )}
          {showVoters && voters.length > 0 && (
            <div className="mt-2 pl-2 border-l-2 border-tv-sky/30 grid gap-1">
              {voters.map((v, i) => (
                <div key={i} className="flex items-center gap-2 text-xs text-tv-green-deep/70">
                  <div className="w-5 h-5 rounded-full bg-tv-sky/30 text-tv-green-deep flex items-center justify-center font-black text-[9px] shrink-0">
                    {(v.nome?.[0] || "?").toUpperCase()}
                  </div>
                  <span className="font-medium">{[v.nome, v.cognome].filter(Boolean).join(" ") || "Anonimo"}</span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${v.in_community_whatsapp ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"}`}>
                    {v.in_community_whatsapp ? "Community" : "Non nella community"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="flex flex-col gap-1 shrink-0">
          {anonCount > 0 && (
            <button
              onClick={handleClearAnon}
              disabled={clearingAnon}
              title={`Rimuovi ${anonCount} vot${anonCount === 1 ? "o anonimo" : "i anonimi"}`}
              className="text-[10px] font-bold px-2 py-1 rounded-full bg-tv-green-deep/8 text-tv-green-deep/50 hover:bg-tv-orange/15 hover:text-tv-orange transition-colors disabled:opacity-50"
            >
              {clearingAnon ? "…" : `🕵 ${anonCount} anon.`}
            </button>
          )}
          <button onClick={startEdit} className="p-1.5 rounded-full hover:bg-tv-sky/10 text-tv-sky self-end" title="Modifica">
            <Pencil size={13} />
          </button>
          <button onClick={() => onDelete(p.id)} className="p-1.5 rounded-full hover:bg-tv-bordeaux/10 text-tv-bordeaux self-end" title="Elimina">
            <Trash2 size={13} />
          </button>
        </div>
      </div>
      {editing && (
        <div className="border-t border-tv-green-deep/10 bg-tv-cream/30 p-4 grid gap-2">
          <div className="grid grid-cols-2 gap-2">
            <div className="col-span-2">
              <label htmlFor={`edit-proposal-title-${p.id}`} className="block text-[10px] font-bold text-tv-green-deep/50 mb-1">Titolo</label>
              <CatalogTitleInput id={`edit-proposal-title-${p.id}`} type="book" missingOnly
                className="w-full text-sm border border-tv-green-deep/20 rounded-lg px-2 py-1 focus:outline-none focus:ring-1 focus:ring-tv-green-deep/30"
                value={editForm.title} onChange={v => setEditForm(f => ({ ...f, title: v }))}
                onPick={d => setEditForm(f => fillFromCatalog(f, d,
                  { author: "author", genre: "genre", cover_url: "cover_url", description: "description" }, { onlyEmpty: true }))} />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-tv-green-deep/50 mb-1">Autore</label>
              <input value={editForm.author} onChange={e => setEditForm(f => ({ ...f, author: e.target.value }))}
                className="w-full text-sm border border-tv-green-deep/20 rounded-lg px-2 py-1 focus:outline-none focus:ring-1 focus:ring-tv-green-deep/30" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-bold text-tv-green-deep/50 mb-1">Genere</label>
              <input value={editForm.genre} onChange={e => setEditForm(f => ({ ...f, genre: e.target.value }))}
                className="w-full text-sm border border-tv-green-deep/20 rounded-lg px-2 py-1 focus:outline-none focus:ring-1 focus:ring-tv-green-deep/30" />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-tv-green-deep/50 mb-1">URL Copertina</label>
              <input value={editForm.cover_url} onChange={e => setEditForm(f => ({ ...f, cover_url: e.target.value }))}
                className="w-full text-sm border border-tv-green-deep/20 rounded-lg px-2 py-1 focus:outline-none focus:ring-1 focus:ring-tv-green-deep/30" />
            </div>
          </div>
          <CoverSearchWidget token={token} defaultType="book" onSelect={url => setEditForm(f => ({ ...f, cover_url: url }))} />
          <div>
            <label className="block text-[10px] font-bold text-tv-green-deep/50 mb-1">Descrizione</label>
            <textarea value={editForm.description} onChange={e => setEditForm(f => ({ ...f, description: e.target.value }))} rows={2}
              className="w-full text-sm border border-tv-green-deep/20 rounded-lg px-2 py-1 focus:outline-none focus:ring-1 focus:ring-tv-green-deep/30 resize-none" />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-tv-green-deep/50 mb-1">Mese di riferimento</label>
            <input type="month" value={editForm.proposed_month} onChange={e => setEditForm(f => ({ ...f, proposed_month: e.target.value }))}
              className="w-full text-sm border border-tv-green-deep/20 rounded-lg px-2 py-1 focus:outline-none focus:ring-1 focus:ring-tv-green-deep/30" />
          </div>
          <div className="flex gap-2 justify-end">
            <button onClick={() => setEditing(false)} className="text-xs px-3 py-1 rounded-lg border border-tv-green-deep/20 text-tv-green-deep/50 hover:bg-tv-green-deep/5">Annulla</button>
            <button onClick={handleSaveEdit} disabled={savingEdit} className="text-xs px-3 py-1 rounded-lg bg-tv-green-deep text-white font-bold hover:bg-tv-green-deep/80 disabled:opacity-50">
              {savingEdit ? "Salvataggio…" : "Salva"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

// ── FilmProposalAdminCard ─────────────────────────────────────────────────────
const FilmProposalAdminCard = ({ p, onDelete, onReload, token }) => {
  const authHeader = { headers: { Authorization: `Bearer ${token}` } };
  const [showVoters, setShowVoters] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [savingEdit, setSavingEdit] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [markingWinner, setMarkingWinner] = useState(false);
  const voters = p.voters || [];

  const handleMarkWinner = async () => {
    setMarkingWinner(true);
    try {
      await axios.post(`${API}/admin/film-proposals/${p.id}/mark-winner`, {}, authHeader);
      toast.success(`🏆 «${p.title}» proclamato vincitore del mese!`);
      onReload();
    } catch { toast.error("Errore nel salvataggio."); }
    finally { setMarkingWinner(false); }
  };

  const startEdit = () => {
    setEditForm({ title: p.title || "", director: p.director || "", genre: p.genre || "", cover_url: p.cover_url || "", description: p.description || "", trailer_url: p.trailer_url || "", discussion_topics: p.discussion_topics || "", external_reviews: p.external_reviews || [], proposed_month: p.proposed_month || "" });
    setEditing(true);
  };

  const handleSaveEdit = async () => {
    setSavingEdit(true);
    try {
      await axios.put(`${API}/admin/film-proposals/${p.id}`, {
        title: editForm.title.trim() || p.title,
        director: editForm.director.trim() || p.director,
        genre: editForm.genre.trim() || null,
        cover_url: editForm.cover_url.trim() || null,
        description: editForm.description.trim() || null,
        trailer_url: editForm.trailer_url.trim() || null,
        discussion_topics: editForm.discussion_topics.trim() || null,
        external_reviews: (editForm.external_reviews || []).filter(r => r.source?.trim()),
        proposed_month: editForm.proposed_month || p.proposed_month,
      }, authHeader);
      toast.success("Proposta aggiornata.");
      setEditing(false);
      onReload();
    } catch { toast.error("Errore nel salvataggio."); }
    finally { setSavingEdit(false); }
  };

  return (
    <div className="bg-white rounded-2xl border border-tv-green-deep/10 overflow-hidden">
      <div className="p-4 flex items-start gap-4">
        {p.cover_url ? (
          <img src={p.cover_url} alt={p.title} className="w-10 h-14 object-cover rounded-xl shrink-0" />
        ) : (
          <div className="w-10 h-14 rounded-xl bg-tv-sky/10 flex items-center justify-center shrink-0">
            <Film size={16} className="text-tv-sky/50" />
          </div>
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="font-bold text-tv-green-deep">{p.title}</span>
            <span className="text-sm text-tv-green-deep/55">{p.director}</span>
            {p.genre && <span className="text-xs text-tv-green-deep/40 italic">{p.genre}</span>}
            <span className="text-xs font-black text-tv-orange">👍 {p.votes} voti</span>
            <span className="text-xs text-tv-green-deep/30">{p.proposed_month}</span>
          </div>
          {(p.nome || p.cognome) && (
            <div className="mt-1 text-xs text-tv-green-deep/55">
              Proposto da: <strong>{[p.nome, p.cognome].filter(Boolean).join(" ")}</strong>
              {p.in_community_whatsapp !== null && p.in_community_whatsapp !== undefined && (
                <span className={`ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full ${p.in_community_whatsapp ? "bg-green-100 text-green-700" : "bg-gray-100 text-gray-500"}`}>
                  {p.in_community_whatsapp ? "Community" : "Non nella community"}
                </span>
              )}
            </div>
          )}
          {voters.length > 0 && (
            <button onClick={() => setShowVoters(v => !v)}
              className="mt-1.5 text-[11px] font-bold text-tv-sky hover:text-tv-green-deep transition-colors flex items-center gap-1">
              👥 {voters.length} {voters.length === 1 ? "votante" : "votanti"} {showVoters ? "▲" : "▼"}
            </button>
          )}
          {showVoters && voters.length > 0 && (
            <div className="mt-2 pl-2 border-l-2 border-tv-sky/30 grid gap-1">
              {voters.map((v, i) => (
                <div key={i} className="flex items-center gap-2 text-xs text-tv-green-deep/70">
                  <div className="w-5 h-5 rounded-full bg-tv-sky/30 text-tv-green-deep flex items-center justify-center font-black text-[9px] shrink-0">
                    {(v.nome?.[0] || "?").toUpperCase()}
                  </div>
                  <span className="font-medium">{[v.nome, v.cognome].filter(Boolean).join(" ") || "Anonimo"}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="flex flex-col gap-1 shrink-0 items-end">
          <button onClick={startEdit} className="p-1.5 rounded-full hover:bg-tv-sky/10 text-tv-sky" title="Modifica">
            <Pencil size={13} />
          </button>
          {p.is_winner ? (
            <span className="text-[10px] font-black text-amber-500 px-2 py-1 rounded-full bg-amber-50 border border-amber-200">🏆 Vincitore</span>
          ) : (
            <button onClick={handleMarkWinner} disabled={markingWinner} className="p-1.5 rounded-full hover:bg-amber-50 text-amber-500" title="Segna come vincitore">
              <Trophy size={13} />
            </button>
          )}
          {confirmDelete ? (
            <div className="flex items-center gap-1">
              <button onClick={() => setConfirmDelete(false)} className="text-[10px] px-2 py-1 rounded-lg border border-tv-green-deep/20 text-tv-green-deep/50">No</button>
              <button onClick={() => { setConfirmDelete(false); onDelete(p.id); }} className="text-[10px] px-2 py-1 rounded-lg bg-tv-bordeaux text-white font-bold">Sì</button>
            </div>
          ) : (
            <button onClick={() => setConfirmDelete(true)} className="p-1.5 rounded-full hover:bg-tv-bordeaux/10 text-tv-bordeaux" title="Elimina">
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </div>
      {editing && (
        <div className="border-t border-tv-green-deep/10 bg-tv-cream/30 p-4 grid gap-2">
          <div className="grid grid-cols-2 gap-2">
            <div className="col-span-2">
              <label htmlFor={`edit-film-proposal-title-${p.id}`} className="block text-[10px] font-bold text-tv-green-deep/50 mb-1">Titolo</label>
              <CatalogTitleInput id={`edit-film-proposal-title-${p.id}`} type="movie" missingOnly
                className="w-full text-sm border border-tv-green-deep/20 rounded-lg px-2 py-1 focus:outline-none"
                value={editForm.title} onChange={v => setEditForm(f => ({ ...f, title: v }))}
                onPick={d => setEditForm(f => fillFromCatalog(f, d,
                  { director: "director", genre: "genre", cover_url: "cover_url", description: "description", trailer_url: "trailer_url" }, { onlyEmpty: true }))} />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-tv-green-deep/50 mb-1">Regista</label>
              <input value={editForm.director} onChange={e => setEditForm(f => ({ ...f, director: e.target.value }))}
                className="w-full text-sm border border-tv-green-deep/20 rounded-lg px-2 py-1 focus:outline-none" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] font-bold text-tv-green-deep/50 mb-1">Genere</label>
              <input value={editForm.genre} onChange={e => setEditForm(f => ({ ...f, genre: e.target.value }))}
                className="w-full text-sm border border-tv-green-deep/20 rounded-lg px-2 py-1 focus:outline-none" />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-tv-green-deep/50 mb-1">URL Locandina</label>
              <input value={editForm.cover_url} onChange={e => setEditForm(f => ({ ...f, cover_url: e.target.value }))}
                className="w-full text-sm border border-tv-green-deep/20 rounded-lg px-2 py-1 focus:outline-none" />
            </div>
          </div>
          <CoverSearchWidget token={token} defaultType="movie" onSelect={url => setEditForm(f => ({ ...f, cover_url: url }))} />
          <div>
            <label className="block text-[10px] font-bold text-tv-green-deep/50 mb-1">Descrizione</label>
            <textarea value={editForm.description} onChange={e => setEditForm(f => ({ ...f, description: e.target.value }))} rows={2}
              className="w-full text-sm border border-tv-green-deep/20 rounded-lg px-2 py-1 focus:outline-none resize-none" />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-tv-green-deep/50 mb-1">Trailer (URL YouTube)</label>
            <input value={editForm.trailer_url || ""} onChange={e => setEditForm(f => ({ ...f, trailer_url: e.target.value }))}
              className="w-full text-sm border border-tv-green-deep/20 rounded-lg px-2 py-1 focus:outline-none" placeholder="https://youtube.com/watch?v=..." />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-tv-green-deep/50 mb-1">Temi di discussione (separa con ;)</label>
            <textarea value={editForm.discussion_topics || ""} onChange={e => setEditForm(f => ({ ...f, discussion_topics: e.target.value }))} rows={2}
              className="w-full text-sm border border-tv-green-deep/20 rounded-lg px-2 py-1 focus:outline-none resize-none" placeholder="Es. Identità; Redenzione; La figura paterna" />
          </div>
          <div>
            <label className="block text-[10px] font-bold text-tv-green-deep/50 mb-1">Critica esterna</label>
            {(editForm.external_reviews || []).map((r, i) => (
              <div key={i} className="flex gap-1 mb-1">
                <input value={r.source || ""} onChange={e => { const arr = [...(editForm.external_reviews || [])]; arr[i] = { ...arr[i], source: e.target.value }; setEditForm(f => ({ ...f, external_reviews: arr })); }}
                  className="w-1/3 text-xs border border-tv-green-deep/20 rounded-lg px-2 py-1 focus:outline-none" placeholder="Fonte" />
                <input value={r.score || ""} onChange={e => { const arr = [...(editForm.external_reviews || [])]; arr[i] = { ...arr[i], score: e.target.value }; setEditForm(f => ({ ...f, external_reviews: arr })); }}
                  className="w-1/5 text-xs border border-tv-green-deep/20 rounded-lg px-2 py-1 focus:outline-none" placeholder="8/10" />
                <input value={r.url || ""} onChange={e => { const arr = [...(editForm.external_reviews || [])]; arr[i] = { ...arr[i], url: e.target.value }; setEditForm(f => ({ ...f, external_reviews: arr })); }}
                  className="flex-1 text-xs border border-tv-green-deep/20 rounded-lg px-2 py-1 focus:outline-none" placeholder="https://..." />
                <button type="button" onClick={() => setEditForm(f => ({ ...f, external_reviews: (f.external_reviews || []).filter((_, j) => j !== i) }))}
                  className="px-2 text-tv-bordeaux/60 hover:text-tv-bordeaux text-xs">✕</button>
              </div>
            ))}
            <button type="button" onClick={() => setEditForm(f => ({ ...f, external_reviews: [...(f.external_reviews || []), { source: "", score: "", url: "" }] }))}
              className="text-[10px] text-tv-sky font-bold mt-0.5">+ Aggiungi recensione</button>
          </div>
          <div>
            <label className="block text-[10px] font-bold text-tv-green-deep/50 mb-1">Mese di riferimento</label>
            <input type="month" value={editForm.proposed_month} onChange={e => setEditForm(f => ({ ...f, proposed_month: e.target.value }))}
              className="w-full text-sm border border-tv-green-deep/20 rounded-lg px-2 py-1 focus:outline-none" />
          </div>
          <div className="flex gap-2 justify-end">
            <button onClick={() => setEditing(false)} className="text-xs px-3 py-1 rounded-lg border border-tv-green-deep/20 text-tv-green-deep/50">Annulla</button>
            <button onClick={handleSaveEdit} disabled={savingEdit} className="text-xs px-3 py-1 rounded-lg bg-tv-sky text-white font-bold disabled:opacity-50">
              {savingEdit ? "Salvataggio…" : "Salva"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

const fmtMeseAnno = (ym) => {
  if (!ym || ym === "senza_mese") return "Senza mese";
  try { return new Date(ym + "-01").toLocaleDateString("it-IT", { month: "long", year: "numeric" }); }
  catch { return ym; }
};

const ProposalAccordion = ({ proposals, renderCard }) => {
  const months = useMemo(() => {
    const grouped = {};
    (proposals || []).forEach(p => {
      const m = p.proposed_month || "senza_mese";
      if (!grouped[m]) grouped[m] = [];
      grouped[m].push(p);
    });
    return Object.entries(grouped)
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([m, items]) => ({ m, items: [...items].sort((a, b) => b.votes - a.votes) }));
  }, [proposals]);

  const latestMonth = months[0]?.m;
  const [open, setOpen] = useState(() => latestMonth ? new Set([latestMonth]) : new Set());

  useEffect(() => {
    if (latestMonth) setOpen(new Set([latestMonth]));
  }, [latestMonth]);

  const toggle = (m) => setOpen(prev => {
    const next = new Set(prev);
    if (next.has(m)) next.delete(m); else next.add(m);
    return next;
  });

  if (months.length === 0) return null;

  return (
    <div className="space-y-2">
      {months.map(({ m, items }) => (
        <div key={m} className="rounded-2xl border border-tv-green-deep/10 overflow-hidden bg-white">
          <button onClick={() => toggle(m)}
            className="w-full flex items-center justify-between px-5 py-3 bg-tv-cream/60 hover:bg-tv-cream text-left transition-colors">
            <span className="font-bold text-sm text-tv-green-deep capitalize">{fmtMeseAnno(m)}</span>
            <div className="flex items-center gap-2">
              <span className="text-xs text-tv-green-deep/40">{items.length} {items.length === 1 ? "proposta" : "proposte"}</span>
              <ChevronDown size={14} className={`text-tv-green-deep/40 transition-transform ${open.has(m) ? "rotate-180" : ""}`} />
            </div>
          </button>
          {open.has(m) && (
            <div className="divide-y divide-tv-green-deep/[0.08]">
              {items.map(p => renderCard(p))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
};

// ── BookManager con sub-tab ──────────────────────────────────────────────────
const BookManager = ({ books, events, reviews, proposals, token, onReload }) => {
  const [subTab, setSubTab] = useState("catalogo");
  const [editor, setEditor] = useState(null);
  const [expandedReviews, setExpandedReviews] = useState(null);
  const [addingProposal, setAddingProposal] = useState(false);
  const defaultProposalMonth = (() => { const d = new Date(); d.setMonth(d.getMonth() + 1); return d.toISOString().slice(0, 7); })();
  const [proposalForm, setProposalForm] = useState({ title: "", author: "", genre: "", cover_url: "", description: "", proposed_month: defaultProposalMonth });
  const [savingProposal, setSavingProposal] = useState(false);

  // Config Club del Libro
  const [configMonth, setConfigMonth] = useState(() => { const d = new Date(); return d.toISOString().slice(0, 7); });
  const [clubConfig, setClubConfig] = useState(null);
  const [configForm, setConfigForm] = useState({ proposals_ends_at: "", proposals_deadline_enabled: false, voting_ends_at: "", countdown_enabled: false, community_password: "" });
  const [savingConfig, setSavingConfig] = useState(false);
  const [rushActivating, setRushActivating] = useState(false);
  const [proclaimingWinner, setProclaimingWinner] = useState(false);

  useEffect(() => {
    if (subTab !== "configurazione") return;
    setClubConfig(null);
    fetch(`${API}/admin/book-club-config/${configMonth}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => {
        setClubConfig(d);
        setConfigForm({
          proposals_deadline_enabled: !!(d.proposals_ends_at),
          proposals_ends_at: d.proposals_ends_at ? d.proposals_ends_at.slice(0, 16) : "",
          countdown_enabled: !!(d.voting_ends_at),
          voting_ends_at: d.voting_ends_at ? d.voting_ends_at.slice(0, 16) : "",
          community_password: d.community_password || "",
        });
      })
      .catch(() => { setClubConfig({}); setConfigForm({ proposals_deadline_enabled: false, proposals_ends_at: "", countdown_enabled: false, voting_ends_at: "" }); });
  }, [configMonth, subTab, token]);

  const saveConfig = async () => {
    setSavingConfig(true);
    try {
      const body = {
        proposals_ends_at: configForm.proposals_deadline_enabled && configForm.proposals_ends_at ? new Date(configForm.proposals_ends_at).toISOString() : null,
        voting_ends_at: configForm.countdown_enabled && configForm.voting_ends_at ? new Date(configForm.voting_ends_at).toISOString() : null,
        community_password: configForm.community_password || null,
      };
      await axios.put(`${API}/admin/book-club-config/${configMonth}`, body, { headers: { Authorization: `Bearer ${token}` } });
      toast.success("Configurazione salvata.");
      setClubConfig(prev => ({ ...prev, ...body }));
    } catch { toast.error("Errore nel salvataggio."); }
    finally { setSavingConfig(false); }
  };

  const activateRush = async () => {
    if (!window.confirm(`Attivare il Rush Finale per ${configMonth}? I voti verranno azzerati e i libri fuori dal podio ingrigiti.`)) return;
    setRushActivating(true);
    try {
      const res = await axios.post(`${API}/admin/book-club-config/${configMonth}/rush-finale`, {}, { headers: { Authorization: `Bearer ${token}` } });
      toast.success(`Rush Finale attivato! ${res.data.rush_count} libri in gara, ${res.data.excluded_count} esclusi.`);
      setClubConfig(prev => ({ ...prev, rush_finale_active: true }));
    } catch (err) {
      const detail = err?.response?.data?.detail || "Errore nell'attivazione.";
      toast.error(detail);
    }
    finally { setRushActivating(false); }
  };

  const deactivateRush = async () => {
    if (!window.confirm("Disattivare il Rush Finale e ripristinare i voti precedenti?")) return;
    setRushActivating(true);
    try {
      await axios.delete(`${API}/admin/book-club-config/${configMonth}/rush-finale`, { headers: { Authorization: `Bearer ${token}` } });
      toast.success("Rush Finale disattivato. Voti ripristinati.");
      setClubConfig(prev => ({ ...prev, rush_finale_active: false }));
    } catch { toast.error("Errore nella disattivazione."); }
    finally { setRushActivating(false); }
  };

  const handleProclaimBookWinner = async () => {
    if (!window.confirm(`Proclamare il vincitore per ${configMonth}? Il libro con più voti verrà segnato come vincitore del mese.`)) return;
    setProclaimingWinner(true);
    try {
      const res = await axios.post(`${API}/admin/book-club-config/${configMonth}/proclaim-winner`, {}, { headers: { Authorization: `Bearer ${token}` } });
      if (res.data.already_proclaimed) { toast.info("Vincitore già proclamato per questo mese."); return; }
      toast.success(`🏆 ${res.data.winners?.join(", ")} proclamato vincitore!`);
      setClubConfig(prev => ({ ...prev, winner_proclaimed: true }));
    } catch (err) { toast.error(err?.response?.data?.detail || "Errore."); }
    finally { setProclaimingWinner(false); }
  };

  const handleSave = () => onReload();

  const handleDelete = async (id) => {
    if (!window.confirm("Eliminare questo libro?")) return;
    try {
      await axios.delete(`${API}/admin/books/${id}`, { headers: { Authorization: `Bearer ${token}` } });
      toast.success("Libro eliminato.");
      onReload();
    } catch { toast.error("Errore nell'eliminazione."); }
  };

  const handleDeleteReview = async (reviewId) => {
    if (!window.confirm("Eliminare questa recensione?")) return;
    try {
      await axios.delete(`${API}/admin/reviews/${reviewId}`, { headers: { Authorization: `Bearer ${token}` } });
      toast.success("Recensione eliminata.");
      onReload();
    } catch (err) {
      console.error("Delete review error:", err?.response?.status, err?.response?.data);
      const msg = err?.response?.data?.detail || err?.message || "Errore nell'eliminazione.";
      toast.error(msg);
    }
  };

  const reviewsByBook = useMemo(() => {
    const map = {};
    (reviews || []).forEach(r => {
      if (!map[r.book_id]) map[r.book_id] = [];
      map[r.book_id].push(r);
    });
    return map;
  }, [reviews]);

  const lentCount = books.filter(b => b.is_lent).length;
  const proposalCount = proposals?.length || 0;

  const handleDeleteProposal = async (id) => {
    if (!window.confirm("Eliminare questa proposta?")) return;
    try {
      await axios.delete(`${API}/admin/proposals/${id}`, { headers: { Authorization: `Bearer ${token}` } });
      toast.success("Proposta eliminata.");
      onReload();
    } catch { toast.error("Errore nell'eliminazione."); }
  };

  const handleAddProposal = async (e) => {
    e.preventDefault();
    if (!proposalForm.title.trim() || !proposalForm.author.trim()) { toast.error("Titolo e autore sono obbligatori."); return; }
    setSavingProposal(true);
    try {
      await axios.post(`${API}/proposals`, {
        title: proposalForm.title.trim(),
        author: proposalForm.author.trim(),
        genre: proposalForm.genre || null,
        cover_url: proposalForm.cover_url.trim() || null,
        description: proposalForm.description.trim() || null,
        proposed_month: proposalForm.proposed_month || defaultProposalMonth,
      });
      toast.success("Proposta aggiunta.");
      setProposalForm({ title: "", author: "", genre: "", cover_url: "", description: "", proposed_month: defaultProposalMonth });
      setAddingProposal(false);
      onReload();
    } catch { toast.error("Errore nel salvataggio."); }
    finally { setSavingProposal(false); }
  };

  const tabBtn = (key, label, count) => (
    <button
      onClick={() => setSubTab(key)}
      className={`px-4 py-2 rounded-full text-sm font-bold transition-colors flex items-center gap-1.5 ${
        subTab === key ? "bg-tv-green-deep text-tv-cream" : "text-tv-green-deep/60 hover:bg-tv-green-deep/8"
      }`}
    >
      {label}
      {count > 0 && (
        <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-black ${subTab === key ? "bg-tv-cream/20" : "bg-tv-green-deep/10"}`}>
          {count}
        </span>
      )}
    </button>
  );

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-end mb-5 flex-wrap gap-3">
        {subTab === "catalogo" && (
          <button
            onClick={() => setEditor(BOOK_EMPTY)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-tv-green-deep text-tv-cream font-bold text-sm hover:bg-tv-green transition-colors"
          >
            <Plus size={16} /> Aggiungi libro
          </button>
        )}
      </div>

      {/* Sub-tab bar */}
      <div className="flex gap-1 mb-6 p-1 bg-tv-green-deep/5 rounded-2xl w-fit flex-wrap">
        {tabBtn("catalogo", "Libri già letti", 0)}
        {tabBtn("prestiti", "Libro sospeso", lentCount)}
        {tabBtn("proposte", "Proposte", proposalCount)}
        {tabBtn("biblioteca", "Biblioteca", 0)}
        {tabBtn("configurazione", "⚙ Configurazione", 0)}
      </div>

      {subTab === "biblioteca" && <Biblioteca token={token} />}

      {/* ── Catalogo ── */}
      {subTab === "catalogo" && (
        books.length === 0 ? (
          <div className="rounded-[2rem] p-10 bg-white border border-tv-green-deep/10 text-center text-tv-green-deep/60">
            Nessun libro ancora. Aggiungine uno!
          </div>
        ) : (
          <div className="grid gap-4">
            {books.filter(b => !b.is_lent && !b.is_library_book).map(book => {
              const st = STATUS_LABELS[book.status] || STATUS_LABELS.prossimamente;
              const linkedEvents = (book.linked_event_ids || [])
                .map(id => events.find(e => e.id === id)?.title).filter(Boolean);
              const bookReviews = reviewsByBook[book.id] || [];
              return (
                <div key={book.id} className="bg-white rounded-3xl border border-tv-green-deep/10 overflow-hidden">
                  <div className="flex gap-4 p-5">
                    {book.cover_url ? (
                      <img src={book.cover_url} alt={book.title} className="w-16 h-24 object-cover rounded-2xl shrink-0" />
                    ) : (
                      <div className="w-16 h-24 rounded-2xl bg-tv-green-deep/10 flex items-center justify-center shrink-0">
                        <BookOpen size={24} className="text-tv-green-deep/30" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <div>
                          <h3 className="font-display font-black text-lg text-tv-green-deep leading-tight">{book.title}</h3>
                          <div className="text-sm text-tv-green-deep/60">{book.author}{book.genre ? ` · ${book.genre}` : ""}</div>
                          {book.reading_month && <div className="text-xs text-tv-green-deep/40 mt-0.5">📅 {book.reading_month}</div>}
                        </div>
                        <div className="flex flex-wrap items-start gap-1 justify-end shrink-0">
                          <span className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full ${st.color}`}>
                            {st.label}
                          </span>
                          {book.in_biblioteca && (
                            <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full bg-tv-sky/30 text-tv-green-deep">
                              🏛 In sede
                            </span>
                          )}
                          {book.is_lent && (
                            <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full bg-tv-bordeaux/15 text-tv-bordeaux">
                              📤 In prestito
                            </span>
                          )}
                        </div>
                      </div>
                      {book.description && (
                        <p className="mt-2 text-sm text-tv-green-deep/65 line-clamp-2">{book.description}</p>
                      )}
                      {linkedEvents.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1">
                          {linkedEvents.map(t => (
                            <span key={t} className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-tv-sky/30 text-tv-green-deep">📅 {t}</span>
                          ))}
                        </div>
                      )}
                      <div className="mt-3 flex items-center gap-2 flex-wrap">
                        <button onClick={() => setEditor(book)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-tv-green-deep/20 text-tv-green-deep font-bold text-xs hover:bg-tv-green-deep/5">
                          <Pencil size={11} /> Modifica
                        </button>
                        <button onClick={() => handleDelete(book.id)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-tv-bordeaux/20 text-tv-bordeaux font-bold text-xs hover:bg-tv-bordeaux/5">
                          <Trash2 size={11} /> Elimina
                        </button>
                        {bookReviews.length > 0 && (
                          <button
                            onClick={() => setExpandedReviews(expandedReviews === book.id ? null : book.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-tv-sky/40 text-tv-green-deep font-bold text-xs hover:bg-tv-sky/10"
                          >
                            💬 {bookReviews.length} recension{bookReviews.length === 1 ? "e" : "i"}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  {expandedReviews === book.id && (
                    <div className="border-t border-tv-green-deep/8 px-5 py-4 bg-tv-sky/10 flex flex-col gap-3">
                      {bookReviews.map(r => (
                        <div key={r.id} className="flex items-start justify-between gap-3 bg-white rounded-2xl p-3">
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-black text-tv-green-deep">{r.reviewer_name}</div>
                            <div className="text-xs text-tv-green-deep/50 mt-0.5">{fmtDate(r.created_at)}</div>
                            <p className="text-sm text-tv-green-deep/75 mt-1 leading-snug">{r.content}</p>
                          </div>
                          <button onClick={() => handleDeleteReview(r.id)} className="p-1.5 rounded-full hover:bg-tv-bordeaux/10 text-tv-bordeaux shrink-0">
                            <Trash2 size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      )}

      {/* ── Prestiti ── */}
      {subTab === "prestiti" && (
        <LoanManager books={books} token={token} onReload={onReload} />
      )}

      {/* ── Proposte ── */}
      {subTab === "proposte" && (
        <div>
          <div className="flex items-center justify-between mb-5">
            <h3 className="font-display font-black text-xl text-tv-green-deep">Proposte dei lettori</h3>
            <button
              onClick={() => setAddingProposal(a => !a)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-tv-orange text-tv-green-deep font-bold text-sm hover:bg-tv-orange/80 transition-colors"
            >
              <Plus size={15} /> Aggiungi proposta
            </button>
          </div>
          {addingProposal && (
            <form onSubmit={handleAddProposal} className="rounded-2xl border border-tv-orange/20 bg-tv-orange/5 p-5 grid gap-4 mb-5">
              <div className="text-sm font-black text-tv-orange uppercase tracking-wider">Nuova proposta</div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label htmlFor="admin-book-proposal-title" className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">Titolo *</label>
                  <CatalogTitleInput id="admin-book-proposal-title" type="book" required
                    className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm"
                    value={proposalForm.title} onChange={v => setProposalForm(f => ({ ...f, title: v }))}
                    onPick={d => setProposalForm(f => fillFromCatalog(f, d,
                      { title: "title", author: "author", genre: "genre", cover_url: "cover_url", description: "description" }, { genres: BOOK_GENRES }))} />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">Autore *</label>
                  <input className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" value={proposalForm.author} onChange={e => setProposalForm(f => ({ ...f, author: e.target.value }))} required />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">Genere</label>
                <select className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" value={proposalForm.genre} onChange={e => setProposalForm(f => ({ ...f, genre: e.target.value }))}>
                  <option value="">— Seleziona un genere —</option>
                  {BOOK_GENRES.map(g => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">URL copertina</label>
                <input className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" value={proposalForm.cover_url} onChange={e => setProposalForm(f => ({ ...f, cover_url: e.target.value }))} placeholder="https://..." />
                <CoverSearchWidget token={token} defaultType="book" onSelect={url => setProposalForm(f => ({ ...f, cover_url: url }))} />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">Descrizione / trama</label>
                <textarea className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm resize-none" rows={3} value={proposalForm.description} onChange={e => setProposalForm(f => ({ ...f, description: e.target.value }))} />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">Mese di riferimento *</label>
                <input type="month" className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" value={proposalForm.proposed_month} onChange={e => setProposalForm(f => ({ ...f, proposed_month: e.target.value }))} required />
              </div>
              <div className="flex gap-3">
                <button type="button" onClick={() => setAddingProposal(false)} className="px-4 py-2.5 rounded-full border border-tv-green-deep/20 text-tv-green-deep font-bold text-sm">Annulla</button>
                <button type="submit" disabled={savingProposal} className="px-5 py-2.5 rounded-full bg-tv-orange text-tv-green-deep font-bold text-sm disabled:opacity-60">{savingProposal ? "Salvo…" : "Aggiungi proposta"}</button>
              </div>
            </form>
          )}
          {(proposals || []).length === 0 ? (
            <div className="rounded-2xl bg-white border border-tv-green-deep/10 p-8 text-center text-tv-green-deep/40">
              Nessuna proposta ancora.
            </div>
          ) : (
            <ProposalAccordion
              proposals={proposals}
              renderCard={(p) => <ProposalAdminCard key={p.id} p={p} onDelete={handleDeleteProposal} onReload={onReload} token={token} />}
            />
          )}
        </div>
      )}

      {/* ── Configurazione ── */}
      {subTab === "configurazione" && (
        <div className="max-w-lg flex flex-col gap-6">
          {/* Selettore mese */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1.5">Mese di riferimento</label>
            <input
              type="month"
              className="px-4 py-2.5 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm"
              value={configMonth}
              onChange={e => setConfigMonth(e.target.value)}
            />
          </div>

          {clubConfig === null ? (
            <div className="text-tv-green-deep/30 text-sm">Caricamento…</div>
          ) : (
            <>
              {/* Termine raccolta proposte */}
              <div className="bg-white rounded-3xl border border-tv-green-deep/10 p-5 flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-black text-tv-green-deep text-sm">Termine raccolta proposte</div>
                    <div className="text-xs text-tv-green-deep/50 mt-0.5">Dopo questa data il bottone "Proponi" scompare e rimangono solo le votazioni</div>
                  </div>
                  <button
                    onClick={() => setConfigForm(f => ({ ...f, proposals_deadline_enabled: !f.proposals_deadline_enabled }))}
                    className={`relative w-11 h-6 rounded-full transition-colors ${configForm.proposals_deadline_enabled ? "bg-tv-green" : "bg-tv-green-deep/20"}`}
                  >
                    <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${configForm.proposals_deadline_enabled ? "translate-x-5" : ""}`} />
                  </button>
                </div>
                {configForm.proposals_deadline_enabled && (
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">Data e ora chiusura proposte</label>
                    <input
                      type="datetime-local"
                      className="w-full px-4 py-2.5 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm"
                      value={configForm.proposals_ends_at}
                      onChange={e => setConfigForm(f => ({ ...f, proposals_ends_at: e.target.value }))}
                    />
                  </div>
                )}
              </div>

              {/* Countdown fine votazioni */}
              <div className="bg-white rounded-3xl border border-tv-green-deep/10 p-5 flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-black text-tv-green-deep text-sm">Countdown fine votazioni</div>
                    <div className="text-xs text-tv-green-deep/50 mt-0.5">Mostra il conto alla rovescia nella sezione proposte del mese</div>
                  </div>
                  <button
                    onClick={() => setConfigForm(f => ({ ...f, countdown_enabled: !f.countdown_enabled }))}
                    className={`relative w-11 h-6 rounded-full transition-colors ${configForm.countdown_enabled ? "bg-tv-green" : "bg-tv-green-deep/20"}`}
                  >
                    <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${configForm.countdown_enabled ? "translate-x-5" : ""}`} />
                  </button>
                </div>
                {configForm.countdown_enabled && (
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">Data e ora fine votazioni</label>
                    <input
                      type="datetime-local"
                      className="w-full px-4 py-2.5 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm"
                      value={configForm.voting_ends_at}
                      onChange={e => setConfigForm(f => ({ ...f, voting_ends_at: e.target.value }))}
                    />
                  </div>
                )}
              </div>

              <button
                onClick={saveConfig}
                disabled={savingConfig}
                className="self-start inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-tv-green-deep text-tv-cream font-bold text-sm disabled:opacity-60 hover:bg-tv-green transition-colors"
              >
                {savingConfig ? "Salvo…" : "Salva configurazione"}
              </button>

              {/* Rush Finale */}
              <div className={`rounded-3xl border p-5 flex flex-col gap-4 ${clubConfig.rush_finale_active ? "bg-tv-bordeaux/5 border-tv-bordeaux/20" : "bg-white border-tv-green-deep/10"}`}>
                <div>
                  <div className="font-black text-tv-green-deep text-sm flex items-center gap-2">
                    🏁 Rush Finale
                    {clubConfig.rush_finale_active && <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-tv-bordeaux/15 text-tv-bordeaux">Attivo</span>}
                  </div>
                  <div className="text-xs text-tv-green-deep/50 mt-0.5 leading-relaxed">
                    Azzera i voti e lascia in gara solo i libri nei primi 3 posti (pari merito inclusi). Gli altri vengono ingrigiti ma restano visibili.
                  </div>
                </div>
                {clubConfig.rush_finale_active ? (
                  <button
                    onClick={deactivateRush}
                    disabled={rushActivating}
                    className="self-start inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-tv-bordeaux/30 text-tv-bordeaux font-bold text-sm disabled:opacity-60 hover:bg-tv-bordeaux/5 transition-colors"
                  >
                    {rushActivating ? "Attendere…" : "Disattiva Rush Finale"}
                  </button>
                ) : (
                  <button
                    onClick={activateRush}
                    disabled={rushActivating}
                    className="self-start inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-tv-bordeaux text-white font-bold text-sm disabled:opacity-60 hover:bg-tv-bordeaux/80 transition-colors"
                  >
                    {rushActivating ? "Attivazione…" : "🏁 Attiva Rush Finale"}
                  </button>
                )}
              </div>

              {/* Proclama vincitore */}
              {clubConfig.winner_proclaimed ? (
                <div className="rounded-3xl bg-amber-50 border border-amber-200 p-4 text-amber-800 font-bold text-sm flex items-center gap-2">
                  🏆 Vincitore già proclamato per {configMonth}
                </div>
              ) : (
                <div className="rounded-3xl bg-amber-50 border border-amber-200 p-5 flex flex-col gap-3">
                  <div>
                    <div className="font-black text-amber-800 text-sm flex items-center gap-2">🏆 Proclama vincitore del mese</div>
                    <div className="text-xs text-amber-700/70 mt-0.5 leading-relaxed">Segna come vincitore il libro con più voti. Se il Rush Finale è attivo, viene considerato solo il podio. Operazione irreversibile.</div>
                  </div>
                  <button onClick={handleProclaimBookWinner} disabled={proclaimingWinner}
                    className="self-start inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-amber-500 text-white font-bold text-sm disabled:opacity-60 hover:bg-amber-600 transition-colors">
                    {proclaimingWinner ? "Salvo…" : "🏆 Proclama vincitore"}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {editor !== null && (
        <BookEditor
          book={editor}
          events={events}
          token={token}
          onSave={handleSave}
          onClose={() => setEditor(null)}
        />
      )}
    </div>
  );
};

// ── CineforumManager con sub-tab ─────────────────────────────────────────────
const CineforumManager = ({ films, events, filmReviews, filmProposals, token, onReload }) => {
  const [subTab, setSubTab] = useState("catalogo");
  const [editor, setEditor] = useState(null);
  const [expandedReviews, setExpandedReviews] = useState(null);
  const [addingProposal, setAddingProposal] = useState(false);
  const defaultFilmProposalMonth = (() => { const d = new Date(); d.setMonth(d.getMonth() + 1); return d.toISOString().slice(0, 7); })();
  const [proposalForm, setProposalForm] = useState({ title: "", director: "", genre: "", cover_url: "", description: "", trailer_url: "", discussion_topics: "", external_reviews: [], proposed_month: defaultFilmProposalMonth });
  const [savingProposal, setSavingProposal] = useState(false);

  // Config Cineforum
  const [cfConfigMonth, setCfConfigMonth] = useState(() => { const d = new Date(); return d.toISOString().slice(0, 7); });
  const [cfConfig, setCfConfig] = useState(null);
  const [cfConfigForm, setCfConfigForm] = useState({ proposals_ends_at: "", proposals_deadline_enabled: false, voting_ends_at: "", countdown_enabled: false, community_password: "" });
  const [savingCfConfig, setSavingCfConfig] = useState(false);
  const [cfRushActivating, setCfRushActivating] = useState(false);
  const [cfProclaimingWinner, setCfProclaimingWinner] = useState(false);

  useEffect(() => {
    if (subTab !== "configurazione") return;
    setCfConfig(null);
    fetch(`${API}/admin/cineforum-config/${cfConfigMonth}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.json())
      .then(d => {
        setCfConfig(d);
        setCfConfigForm({
          proposals_deadline_enabled: !!(d.proposals_ends_at),
          proposals_ends_at: d.proposals_ends_at ? d.proposals_ends_at.slice(0, 16) : "",
          countdown_enabled: !!(d.voting_ends_at),
          voting_ends_at: d.voting_ends_at ? d.voting_ends_at.slice(0, 16) : "",
          community_password: d.community_password || "",
        });
      })
      .catch(() => { setCfConfig({}); setCfConfigForm({ proposals_deadline_enabled: false, proposals_ends_at: "", countdown_enabled: false, voting_ends_at: "" }); });
  }, [cfConfigMonth, subTab, token]);

  const saveCfConfig = async () => {
    setSavingCfConfig(true);
    try {
      const body = {
        proposals_ends_at: cfConfigForm.proposals_deadline_enabled && cfConfigForm.proposals_ends_at ? new Date(cfConfigForm.proposals_ends_at).toISOString() : null,
        voting_ends_at: cfConfigForm.countdown_enabled && cfConfigForm.voting_ends_at ? new Date(cfConfigForm.voting_ends_at).toISOString() : null,
        community_password: cfConfigForm.community_password || null,
      };
      await axios.put(`${API}/admin/cineforum-config/${cfConfigMonth}`, body, { headers: { Authorization: `Bearer ${token}` } });
      toast.success("Configurazione salvata.");
      setCfConfig(prev => ({ ...prev, ...body }));
    } catch { toast.error("Errore nel salvataggio."); }
    finally { setSavingCfConfig(false); }
  };

  const activateCfRush = async () => {
    if (!window.confirm(`Attivare il Rush Finale per ${cfConfigMonth}? I voti verranno azzerati e i film fuori dal podio ingrigiti.`)) return;
    setCfRushActivating(true);
    try {
      const res = await axios.post(`${API}/admin/cineforum-config/${cfConfigMonth}/rush-finale`, {}, { headers: { Authorization: `Bearer ${token}` } });
      toast.success(`Rush Finale attivato! ${res.data.rush_count} film in gara, ${res.data.excluded_count} esclusi.`);
      setCfConfig(prev => ({ ...prev, rush_finale_active: true }));
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Errore nell'attivazione.");
    }
    finally { setCfRushActivating(false); }
  };

  const deactivateCfRush = async () => {
    if (!window.confirm("Disattivare il Rush Finale e ripristinare i voti precedenti?")) return;
    setCfRushActivating(true);
    try {
      await axios.delete(`${API}/admin/cineforum-config/${cfConfigMonth}/rush-finale`, { headers: { Authorization: `Bearer ${token}` } });
      toast.success("Rush Finale disattivato. Voti ripristinati.");
      setCfConfig(prev => ({ ...prev, rush_finale_active: false }));
    } catch { toast.error("Errore nella disattivazione."); }
    finally { setCfRushActivating(false); }
  };

  const handleProclaimCfWinner = async () => {
    if (!window.confirm(`Proclamare il vincitore del Cineforum per ${cfConfigMonth}? Il film con più voti verrà segnato come vincitore del mese.`)) return;
    setCfProclaimingWinner(true);
    try {
      const res = await axios.post(`${API}/admin/cineforum-config/${cfConfigMonth}/proclaim-winner`, {}, { headers: { Authorization: `Bearer ${token}` } });
      if (res.data.already_proclaimed) { toast.info("Vincitore già proclamato per questo mese."); return; }
      toast.success(`🏆 ${res.data.winners?.join(", ")} proclamato vincitore!`);
      setCfConfig(prev => ({ ...prev, winner_proclaimed: true }));
    } catch (err) { toast.error(err?.response?.data?.detail || "Errore."); }
    finally { setCfProclaimingWinner(false); }
  };

  const handleDelete = async (id) => {
    if (!window.confirm("Eliminare questo film?")) return;
    try {
      await axios.delete(`${API}/admin/films/${id}`, { headers: { Authorization: `Bearer ${token}` } });
      toast.success("Film eliminato.");
      onReload();
    } catch { toast.error("Errore nell'eliminazione."); }
  };

  const handleDeleteReview = async (reviewId) => {
    if (!window.confirm("Eliminare questa recensione?")) return;
    try {
      await axios.delete(`${API}/admin/film-reviews/${reviewId}`, { headers: { Authorization: `Bearer ${token}` } });
      toast.success("Recensione eliminata.");
      onReload();
    } catch { toast.error("Errore nell'eliminazione."); }
  };

  const reviewsByFilm = useMemo(() => {
    const map = {};
    (filmReviews || []).forEach(r => {
      if (!map[r.film_id]) map[r.film_id] = [];
      map[r.film_id].push(r);
    });
    return map;
  }, [filmReviews]);

  const handleDeleteProposal = async (id) => {
    try {
      await axios.delete(`${API}/admin/film-proposals/${id}`, { headers: { Authorization: `Bearer ${token}` } });
      toast.success("Proposta eliminata.");
      onReload();
    } catch (err) {
      const detail = err?.response?.data?.detail || err?.message || "Errore sconosciuto";
      toast.error(`Errore eliminazione: ${detail}`);
    }
  };

  const handleAddProposal = async (e) => {
    e.preventDefault();
    if (!proposalForm.title.trim() || !proposalForm.director.trim()) { toast.error("Titolo e regista sono obbligatori."); return; }
    setSavingProposal(true);
    try {
      await axios.post(`${API}/film-proposals`, {
        title: proposalForm.title.trim(),
        director: proposalForm.director.trim(),
        genre: proposalForm.genre || null,
        cover_url: proposalForm.cover_url.trim() || null,
        description: proposalForm.description.trim() || null,
        trailer_url: proposalForm.trailer_url.trim() || null,
        discussion_topics: proposalForm.discussion_topics.trim() || null,
        external_reviews: (proposalForm.external_reviews || []).filter(r => r.source?.trim()),
        proposed_month: proposalForm.proposed_month || defaultFilmProposalMonth,
      });
      toast.success("Proposta aggiunta.");
      setProposalForm({ title: "", director: "", genre: "", cover_url: "", description: "", trailer_url: "", discussion_topics: "", external_reviews: [], proposed_month: defaultFilmProposalMonth });
      setAddingProposal(false);
      onReload();
    } catch { toast.error("Errore nel salvataggio."); }
    finally { setSavingProposal(false); }
  };

  const tabBtn = (key, label, count) => (
    <button
      onClick={() => setSubTab(key)}
      className={`px-4 py-2 rounded-full text-sm font-bold transition-colors flex items-center gap-1.5 ${
        subTab === key ? "bg-tv-green-deep text-tv-cream" : "text-tv-green-deep/60 hover:bg-tv-green-deep/8"
      }`}
    >
      {label}
      {count > 0 && (
        <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-black ${subTab === key ? "bg-tv-cream/20" : "bg-tv-green-deep/10"}`}>
          {count}
        </span>
      )}
    </button>
  );

  return (
    <div>
      <div className="flex items-center justify-end mb-5 flex-wrap gap-3">
        {subTab === "catalogo" && (
          <button
            onClick={() => setEditor(FILM_EMPTY)}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-tv-green-deep text-tv-cream font-bold text-sm hover:bg-tv-green transition-colors"
          >
            <Plus size={16} /> Aggiungi film
          </button>
        )}
      </div>

      <div className="flex gap-1 mb-6 p-1 bg-tv-green-deep/5 rounded-2xl w-fit flex-wrap">
        {tabBtn("catalogo", "Film già visti", 0)}
        {tabBtn("proposte", "Proposte", filmProposals?.length || 0)}
        {tabBtn("cineteca", "Cineteca", 0)}
        {tabBtn("configurazione", "⚙ Configurazione", 0)}
      </div>

      {subTab === "cineteca" && <Cineteca token={token} />}

      {/* ── Catalogo ── */}
      {subTab === "catalogo" && (
        films.length === 0 ? (
          <div className="rounded-[2rem] p-10 bg-white border border-tv-green-deep/10 text-center text-tv-green-deep/60">
            Nessun film ancora. Aggiungine uno!
          </div>
        ) : (
          <div className="grid gap-4">
            {films.map(film => {
              const st = FILM_STATUS_LABELS[film.status] || FILM_STATUS_LABELS.prossimamente;
              const filmReviewsList = reviewsByFilm[film.id] || [];
              return (
                <div key={film.id} className="bg-white rounded-3xl border border-tv-green-deep/10 overflow-hidden">
                  <div className="flex gap-4 p-5">
                    {film.cover_url ? (
                      <img src={film.cover_url} alt={film.title} className="w-16 h-24 object-cover rounded-2xl shrink-0" />
                    ) : (
                      <div className="w-16 h-24 rounded-2xl bg-tv-sky/10 flex items-center justify-center shrink-0">
                        <Film size={24} className="text-tv-sky/40" />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2 flex-wrap">
                        <div>
                          <h3 className="font-display font-black text-lg text-tv-green-deep leading-tight">{film.title}</h3>
                          <div className="text-sm text-tv-green-deep/60">
                            {film.director}{film.genre ? ` · ${film.genre}` : ""}
                            {film.year ? ` · ${film.year}` : ""}
                            {film.duration ? ` · ${film.duration} min` : ""}
                          </div>
                          {film.screening_month && <div className="text-xs text-tv-green-deep/40 mt-0.5">📅 {film.screening_month}</div>}
                        </div>
                        <span className={`text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full shrink-0 ${st.color}`}>
                          {st.label}
                        </span>
                      </div>
                      {film.description && (
                        <p className="mt-2 text-sm text-tv-green-deep/65 line-clamp-2">{film.description}</p>
                      )}
                      <div className="mt-3 flex items-center gap-2 flex-wrap">
                        <button onClick={() => setEditor(film)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-tv-green-deep/20 text-tv-green-deep font-bold text-xs hover:bg-tv-green-deep/5">
                          <Pencil size={11} /> Modifica
                        </button>
                        <button onClick={() => handleDelete(film.id)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-tv-bordeaux/20 text-tv-bordeaux font-bold text-xs hover:bg-tv-bordeaux/5">
                          <Trash2 size={11} /> Elimina
                        </button>
                        {filmReviewsList.length > 0 && (
                          <button
                            onClick={() => setExpandedReviews(expandedReviews === film.id ? null : film.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-tv-sky/40 text-tv-green-deep font-bold text-xs hover:bg-tv-sky/10"
                          >
                            💬 {filmReviewsList.length} recension{filmReviewsList.length === 1 ? "e" : "i"}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  {expandedReviews === film.id && (
                    <div className="border-t border-tv-green-deep/8 px-5 py-4 bg-tv-sky/5 flex flex-col gap-3">
                      {filmReviewsList.map(r => (
                        <div key={r.id} className="flex items-start justify-between gap-3 bg-white rounded-2xl p-3">
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-black text-tv-green-deep">{r.reviewer_name}</div>
                            <div className="text-xs text-tv-green-deep/50 mt-0.5">{fmtDate(r.created_at)}</div>
                            <p className="text-sm text-tv-green-deep/75 mt-1 leading-snug">{r.content}</p>
                          </div>
                          <button onClick={() => handleDeleteReview(r.id)} className="p-1.5 rounded-full hover:bg-tv-bordeaux/10 text-tv-bordeaux shrink-0">
                            <Trash2 size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      )}

      {/* ── Proposte ── */}
      {subTab === "proposte" && (
        <div>
          <div className="flex items-center justify-between mb-5">
            <h3 className="font-display font-black text-xl text-tv-green-deep">Proposte dei cinefili</h3>
            <button
              onClick={() => setAddingProposal(a => !a)}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-tv-orange text-tv-green-deep font-bold text-sm hover:bg-tv-orange/80 transition-colors"
            >
              <Plus size={15} /> Aggiungi proposta
            </button>
          </div>
          {addingProposal && (
            <form onSubmit={handleAddProposal} className="rounded-2xl border border-tv-orange/20 bg-tv-orange/5 p-5 grid gap-4 mb-5">
              <div className="text-sm font-black text-tv-orange uppercase tracking-wider">Nuova proposta</div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label htmlFor="admin-film-proposal-title" className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">Titolo *</label>
                  <CatalogTitleInput id="admin-film-proposal-title" type="movie" required
                    className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm"
                    value={proposalForm.title} onChange={v => setProposalForm(f => ({ ...f, title: v }))}
                    onPick={d => setProposalForm(f => fillFromCatalog(f, d,
                      { title: "title", director: "director", genre: "genre", cover_url: "cover_url", description: "description", trailer_url: "trailer_url" },
                      { genres: FILM_GENRES }))} />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">Regista *</label>
                  <input className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" value={proposalForm.director} onChange={e => setProposalForm(f => ({ ...f, director: e.target.value }))} required />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">Genere</label>
                <select className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" value={proposalForm.genre} onChange={e => setProposalForm(f => ({ ...f, genre: e.target.value }))}>
                  <option value="">— Seleziona un genere —</option>
                  {FILM_GENRES.map(g => <option key={g} value={g}>{g}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">URL locandina</label>
                <input className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" value={proposalForm.cover_url} onChange={e => setProposalForm(f => ({ ...f, cover_url: e.target.value }))} placeholder="https://..." />
                <CoverSearchWidget token={token} defaultType="movie" onSelect={url => setProposalForm(f => ({ ...f, cover_url: url }))} />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">Descrizione / trama</label>
                <textarea className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm resize-none" rows={3} value={proposalForm.description} onChange={e => setProposalForm(f => ({ ...f, description: e.target.value }))} />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">Trailer (URL YouTube)</label>
                <input className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-sky outline-none text-tv-green-deep text-sm" value={proposalForm.trailer_url} onChange={e => setProposalForm(f => ({ ...f, trailer_url: e.target.value }))} placeholder="https://youtube.com/watch?v=..." />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">Temi di discussione (separa con ;)</label>
                <textarea className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-sky outline-none text-tv-green-deep text-sm resize-none" rows={2} value={proposalForm.discussion_topics} onChange={e => setProposalForm(f => ({ ...f, discussion_topics: e.target.value }))} placeholder="Es. Identità; Redenzione; La figura paterna" />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">Critica esterna</label>
                {(proposalForm.external_reviews || []).map((r, i) => (
                  <div key={i} className="flex gap-2 mb-2">
                    <input value={r.source || ""} onChange={e => { const arr = [...(proposalForm.external_reviews || [])]; arr[i] = { ...arr[i], source: e.target.value }; setProposalForm(f => ({ ...f, external_reviews: arr })); }}
                      className="w-1/3 px-3 py-2 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-sky outline-none text-tv-green-deep text-sm" placeholder="Fonte" />
                    <input value={r.score || ""} onChange={e => { const arr = [...(proposalForm.external_reviews || [])]; arr[i] = { ...arr[i], score: e.target.value }; setProposalForm(f => ({ ...f, external_reviews: arr })); }}
                      className="w-1/5 px-3 py-2 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-sky outline-none text-tv-green-deep text-sm" placeholder="8/10" />
                    <input value={r.url || ""} onChange={e => { const arr = [...(proposalForm.external_reviews || [])]; arr[i] = { ...arr[i], url: e.target.value }; setProposalForm(f => ({ ...f, external_reviews: arr })); }}
                      className="flex-1 px-3 py-2 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-sky outline-none text-tv-green-deep text-sm" placeholder="https://..." />
                    <button type="button" onClick={() => setProposalForm(f => ({ ...f, external_reviews: (f.external_reviews || []).filter((_, j) => j !== i) }))}
                      className="px-3 py-2 text-tv-bordeaux/60 hover:text-tv-bordeaux text-sm">✕</button>
                  </div>
                ))}
                <button type="button" onClick={() => setProposalForm(f => ({ ...f, external_reviews: [...(f.external_reviews || []), { source: "", score: "", url: "" }] }))}
                  className="text-xs text-tv-sky font-bold">+ Aggiungi recensione esterna</button>
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">Mese di riferimento *</label>
                <input type="month" className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-sky outline-none text-tv-green-deep text-sm" value={proposalForm.proposed_month} onChange={e => setProposalForm(f => ({ ...f, proposed_month: e.target.value }))} required />
              </div>
              <div className="flex gap-3">
                <button type="button" onClick={() => setAddingProposal(false)} className="px-4 py-2.5 rounded-full border border-tv-green-deep/20 text-tv-green-deep font-bold text-sm">Annulla</button>
                <button type="submit" disabled={savingProposal} className="px-5 py-2.5 rounded-full bg-tv-orange text-tv-green-deep font-bold text-sm disabled:opacity-60">{savingProposal ? "Salvo…" : "Aggiungi proposta"}</button>
              </div>
            </form>
          )}
          {(filmProposals || []).length === 0 ? (
            <div className="rounded-2xl bg-white border border-tv-green-deep/10 p-8 text-center text-tv-green-deep/40">
              Nessuna proposta ancora.
            </div>
          ) : (
            <ProposalAccordion
              proposals={filmProposals}
              renderCard={(p) => <FilmProposalAdminCard key={p.id} p={p} onDelete={handleDeleteProposal} onReload={onReload} token={token} />}
            />
          )}
        </div>
      )}

      {/* ── Configurazione Cineforum ── */}
      {subTab === "configurazione" && (
        <div className="max-w-lg flex flex-col gap-6">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1.5">Mese di riferimento</label>
            <input
              type="month"
              className="px-4 py-2.5 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm"
              value={cfConfigMonth}
              onChange={e => setCfConfigMonth(e.target.value)}
            />
          </div>

          {cfConfig === null ? (
            <div className="text-tv-green-deep/30 text-sm">Caricamento…</div>
          ) : (
            <>
              {/* Termine raccolta proposte */}
              <div className="bg-white rounded-3xl border border-tv-green-deep/10 p-5 flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-black text-tv-green-deep text-sm">Termine raccolta proposte</div>
                    <div className="text-xs text-tv-green-deep/50 mt-0.5">Dopo questa data il bottone "Proponi" scompare e rimangono solo le votazioni</div>
                  </div>
                  <button
                    onClick={() => setCfConfigForm(f => ({ ...f, proposals_deadline_enabled: !f.proposals_deadline_enabled }))}
                    className={`relative w-11 h-6 rounded-full transition-colors ${cfConfigForm.proposals_deadline_enabled ? "bg-tv-green" : "bg-tv-green-deep/20"}`}
                  >
                    <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${cfConfigForm.proposals_deadline_enabled ? "translate-x-5" : ""}`} />
                  </button>
                </div>
                {cfConfigForm.proposals_deadline_enabled && (
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">Data e ora chiusura proposte</label>
                    <input
                      type="datetime-local"
                      className="w-full px-4 py-2.5 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm"
                      value={cfConfigForm.proposals_ends_at}
                      onChange={e => setCfConfigForm(f => ({ ...f, proposals_ends_at: e.target.value }))}
                    />
                  </div>
                )}
              </div>

              <div className="bg-white rounded-3xl border border-tv-green-deep/10 p-5 flex flex-col gap-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-black text-tv-green-deep text-sm">Countdown fine votazioni</div>
                    <div className="text-xs text-tv-green-deep/50 mt-0.5">Mostra il conto alla rovescia nella sezione proposte del mese</div>
                  </div>
                  <button
                    onClick={() => setCfConfigForm(f => ({ ...f, countdown_enabled: !f.countdown_enabled }))}
                    className={`relative w-11 h-6 rounded-full transition-colors ${cfConfigForm.countdown_enabled ? "bg-tv-green" : "bg-tv-green-deep/20"}`}
                  >
                    <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${cfConfigForm.countdown_enabled ? "translate-x-5" : ""}`} />
                  </button>
                </div>
                {cfConfigForm.countdown_enabled && (
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 mb-1">Data e ora fine votazioni</label>
                    <input
                      type="datetime-local"
                      className="w-full px-4 py-2.5 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm"
                      value={cfConfigForm.voting_ends_at}
                      onChange={e => setCfConfigForm(f => ({ ...f, voting_ends_at: e.target.value }))}
                    />
                  </div>
                )}
              </div>

              <button
                onClick={saveCfConfig}
                disabled={savingCfConfig}
                className="self-start inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-tv-green-deep text-tv-cream font-bold text-sm disabled:opacity-60 hover:bg-tv-green transition-colors"
              >
                {savingCfConfig ? "Salvo…" : "Salva configurazione"}
              </button>

              <div className={`rounded-3xl border p-5 flex flex-col gap-4 ${cfConfig.rush_finale_active ? "bg-tv-bordeaux/5 border-tv-bordeaux/20" : "bg-white border-tv-green-deep/10"}`}>
                <div>
                  <div className="font-black text-tv-green-deep text-sm flex items-center gap-2">
                    🏁 Rush Finale
                    {cfConfig.rush_finale_active && <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-tv-bordeaux/15 text-tv-bordeaux">Attivo</span>}
                  </div>
                  <div className="text-xs text-tv-green-deep/50 mt-0.5 leading-relaxed">
                    Azzera i voti e lascia in gara solo i film nei primi 3 posti (pari merito inclusi). Gli altri vengono ingrigiti ma restano visibili.
                  </div>
                </div>
                {cfConfig.rush_finale_active ? (
                  <button
                    onClick={deactivateCfRush}
                    disabled={cfRushActivating}
                    className="self-start inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-tv-bordeaux/30 text-tv-bordeaux font-bold text-sm disabled:opacity-60 hover:bg-tv-bordeaux/5 transition-colors"
                  >
                    {cfRushActivating ? "Attendere…" : "Disattiva Rush Finale"}
                  </button>
                ) : (
                  <button
                    onClick={activateCfRush}
                    disabled={cfRushActivating}
                    className="self-start inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-tv-bordeaux text-white font-bold text-sm disabled:opacity-60 hover:bg-tv-bordeaux/80 transition-colors"
                  >
                    {cfRushActivating ? "Attivazione…" : "🏁 Attiva Rush Finale"}
                  </button>
                )}
              </div>

              {/* Proclama vincitore */}
              {cfConfig.winner_proclaimed ? (
                <div className="rounded-3xl bg-amber-50 border border-amber-200 p-4 text-amber-800 font-bold text-sm flex items-center gap-2">
                  🏆 Vincitore già proclamato per {cfConfigMonth}
                </div>
              ) : (
                <div className="rounded-3xl bg-amber-50 border border-amber-200 p-5 flex flex-col gap-3">
                  <div>
                    <div className="font-black text-amber-800 text-sm flex items-center gap-2">🏆 Proclama vincitore del mese</div>
                    <div className="text-xs text-amber-700/70 mt-0.5 leading-relaxed">Segna come vincitore il film con più voti. Se il Rush Finale è attivo, viene considerato solo il podio. Operazione irreversibile.</div>
                  </div>
                  <button onClick={handleProclaimCfWinner} disabled={cfProclaimingWinner}
                    className="self-start inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-amber-500 text-white font-bold text-sm disabled:opacity-60 hover:bg-amber-600 transition-colors">
                    {cfProclaimingWinner ? "Salvo…" : "🏆 Proclama vincitore"}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {editor !== null && (
        <FilmEditor
          film={editor}
          events={events}
          token={token}
          onSave={() => onReload()}
          onClose={() => setEditor(null)}
        />
      )}
    </div>
  );
};

const FLAG_URL = (cc) => `https://flagcdn.com/16x12/${(cc || "").toLowerCase()}.png`;
// Nome del paese in italiano a partire dal codice (i dati di posizione arrivano da Vercel come codice)
const countryLabel = (code, fallback) => {
  try {
    return new Intl.DisplayNames(["it"], { type: "region" }).of(String(code || "").toUpperCase()) || fallback || code;
  } catch { return fallback || code; }
};

// Arrotonda il massimo dell'asse a un numero "tondo" (1, 2, 5 × 10^n)
const niceMax = (v) => {
  if (v <= 5) return 5;
  const pow = Math.pow(10, Math.floor(Math.log10(v)));
  return [1, 2, 5, 10].map(m => m * pow).find(m => m >= v);
};

const fmtVisitDay = (iso, opts = { day: "numeric", month: "short" }) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("it-IT", { ...opts, timeZone: "UTC" });

const VisitorStat = ({ label, value, note }) => (
  <div className="rounded-xl bg-tv-cream/60 px-2.5 sm:px-3 py-2.5 min-w-0">
    <div className="text-xs font-bold text-tv-green-deep/60">{label}</div>
    <div className="mt-0.5 font-display font-black text-2xl leading-none text-tv-green-deep">{value}</div>
    <div className="mt-1 text-xs leading-tight text-tv-green-deep/50">{note || " "}</div>
  </div>
);

const VisitorChart = ({ visitorStats, activeUsers, visitorGeo }) => {
  const [view, setView] = useState(30);
  const loaded = Array.isArray(visitorStats);

  // Serie continua giorno per giorno (i giorni senza visite valgono 0), in UTC come sul server
  const byDate = Object.fromEntries((visitorStats || []).map(d => [d.date, d.visitors]));
  const now = new Date();
  const dayAt = (i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i)).toISOString().slice(0, 10);
  const shown = Array.from({ length: view }, (_, i) => {
    const date = dayAt(view - 1 - i);
    return { date, visitors: byDate[date] || 0 };
  });
  const todayKey = dayAt(0);
  const total = shown.reduce((s, d) => s + d.visitors, 0);
  const avg = Math.round(total / view);
  const best = shown.reduce((b, d) => (d.visitors > b.visitors ? d : b), shown[0]);
  const axisMax = niceMax(Math.max(...shown.map(d => d.visitors), 1));

  // Confronto con il periodo precedente di pari durata (i dati coprono 90 giorni)
  const prevTotal = view * 2 <= 90
    ? Array.from({ length: view }, (_, i) => byDate[dayAt(view + i)] || 0).reduce((s, v) => s + v, 0)
    : 0;
  const delta = prevTotal > 0 ? Math.round(((total - prevTotal) / prevTotal) * 100) : null;

  // La stessa città può arrivare più volte (regione scritta in modi diversi): si somma per città
  const geoByPlace = {};
  (visitorGeo || []).forEach(r => {
    const name = r.city || countryLabel(r.country_code, r.country) || "";
    const k = `${r.country_code || ""}|${name.toLowerCase()}`;
    if (!geoByPlace[k]) geoByPlace[k] = { name, country: r.country, country_code: r.country_code, count: 0 };
    geoByPlace[k].count += r.count;
  });
  const geoRows = Object.values(geoByPlace).sort((a, b) => b.count - a.count).slice(0, 6);
  const geoMax = geoRows[0]?.count || 1;
  const xTicks = [shown[0], shown[Math.floor((view - 1) / 2)], shown[view - 1]];

  return (
    <section className="mb-6 bg-white rounded-2xl border border-tv-green-deep/10 p-4 md:p-5" data-testid="admin-visitors">
      <div className="flex items-center gap-3 flex-wrap mb-4">
        <h3 className="font-display font-black text-base text-tv-green-deep">Visite al sito</h3>
        {activeUsers !== null && (
          <div className="inline-flex items-center gap-1.5 bg-tv-green/10 rounded-full px-2.5 py-1">
            <span className={`w-2 h-2 rounded-full flex-shrink-0 ${activeUsers > 0 ? "bg-tv-green animate-pulse" : "bg-tv-green-deep/25"}`} />
            <span className="text-xs font-bold text-tv-green-deep">
              {activeUsers === 0 ? "Nessuno online ora" : `${activeUsers} online ora`}
            </span>
          </div>
        )}
        <div className="ml-auto flex items-center gap-0.5 bg-tv-cream/70 rounded-full p-0.5" role="group" aria-label="Periodo">
          {[7, 30, 90].map(w => (
            <button key={w} onClick={() => setView(w)} aria-pressed={view === w}
              className={`px-3 py-1 rounded-full text-xs font-bold transition-colors ${view === w ? "bg-tv-green-deep text-tv-cream" : "text-tv-green-deep/60 hover:text-tv-green-deep"}`}>
              {w} giorni
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 min-w-0">
          <div className="grid grid-cols-3 gap-2 mb-4">
            <VisitorStat
              label="Visite"
              value={loaded ? total.toLocaleString("it-IT") : "—"}
              note={delta === null ? `in ${view} giorni` : `${delta > 0 ? "▲ +" : delta < 0 ? "▼ " : ""}${delta}% sul periodo prima`}
            />
            <VisitorStat label="Al giorno" value={loaded ? avg.toLocaleString("it-IT") : "—"} note="in media" />
            <VisitorStat
              label="Record"
              value={loaded && best.visitors > 0 ? best.visitors.toLocaleString("it-IT") : "—"}
              note={loaded && best.visitors > 0 ? fmtVisitDay(best.date, { weekday: "short", day: "numeric", month: "short" }) : ""}
            />
          </div>

          {/* Grafico: una barra per giorno, asse unico */}
          <div className="pl-9 pt-2">
            <div className="min-w-0">
              <div className="relative h-32">
                {[0, 50, 100].map(p => (
                  <div key={p} style={{ bottom: `${p}%` }} className={`absolute inset-x-0 border-t ${p === 0 ? "border-tv-green-deep/20" : "border-tv-green-deep/10 border-dashed"}`}>
                    <span className="absolute right-full mr-2 -translate-y-1/2 text-[11px] leading-none text-tv-green-deep/50 tabular-nums">{(axisMax * p) / 100}</span>
                  </div>
                ))}
                <div className={`absolute inset-0 flex items-end ${view > 30 ? "gap-px" : "gap-[2px]"}`}>
                  {shown.map((d, i) => {
                    const isToday = d.date === todayKey;
                    const tipSide = i < view / 3 ? "left-0" : i > (view * 2) / 3 ? "right-0" : "left-1/2 -translate-x-1/2";
                    return (
                      <div key={d.date} className="group relative flex-1 h-full flex items-end">
                        <div
                          style={{ height: `${(d.visitors / axisMax) * 100}%`, minHeight: d.visitors > 0 ? 2 : 0 }}
                          className={`w-full rounded-t-[4px] transition-colors ${isToday ? "bg-tv-green/45" : "bg-tv-green"} group-hover:bg-tv-green-deep`}
                        />
                        <div className={`absolute bottom-full mb-1 ${tipSide} bg-tv-green-deep text-tv-cream text-xs px-2 py-1 rounded-lg opacity-0 group-hover:opacity-100 pointer-events-none whitespace-nowrap z-10 shadow-lg`}>
                          <span className="capitalize">{fmtVisitDay(d.date, { weekday: "short", day: "numeric", month: "short" })}</span>
                          {" · "}<strong>{d.visitors}</strong> {d.visitors === 1 ? "visita" : "visite"}{isToday ? " (oggi, finora)" : ""}
                        </div>
                      </div>
                    );
                  })}
                </div>
                {loaded && total === 0 && (
                  <div className="absolute inset-0 flex items-center justify-center text-sm text-tv-green-deep/40">Nessuna visita registrata nel periodo</div>
                )}
              </div>
              <div className="flex justify-between mt-1.5 text-[11px] text-tv-green-deep/50">
                {xTicks.map((d, i) => <span key={i}>{i === 2 ? "oggi" : fmtVisitDay(d.date)}</span>)}
              </div>
            </div>
          </div>
        </div>

        {/* Provenienza */}
        <div className="min-w-0 lg:border-l lg:border-tv-green-deep/10 lg:pl-5">
          <div className="text-xs font-bold text-tv-green-deep/60 mb-3">Da dove arrivano · ultimi 30 giorni</div>
          {geoRows.length === 0 ? (
            <div className="text-sm text-tv-green-deep/40 py-4">Nessun dato di provenienza</div>
          ) : (
            <div className="space-y-2.5">
              {geoRows.map((r, i) => (
                <div key={i}>
                  <div className="flex items-center gap-2 text-xs mb-1">
                    {r.country_code && (
                      <img src={FLAG_URL(r.country_code)} alt="" title={countryLabel(r.country_code, r.country)} className="w-4 h-3 rounded-sm object-cover flex-shrink-0" />
                    )}
                    <span className="text-tv-green-deep font-semibold truncate flex-1">
                      {r.name}
                    </span>
                    <span className="font-black text-tv-green-deep flex-shrink-0 tabular-nums">{r.count}</span>
                  </div>
                  <div className="h-1.5 bg-tv-green-deep/10 rounded-full overflow-hidden">
                    <div style={{ width: `${(r.count / geoMax) * 100}%` }} className="h-full bg-tv-green rounded-full" />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};

const DashboardHome = ({ data, onNavigate, activeUsers, visitorStats, visitorGeo, canSee = () => true,
  nomeAccount = null, ruoliNomi = [], token, navGroups = [] }) => {
  const unreadContacts = data.contacts.length;
  const pendingRegBadge = (data.registrations || []).filter(r => !r.is_member && r.status !== "archived").length;
  const futureEventIds = new Set((data.events || []).filter(e => !isPast(e.date)).map(e => e.id));
  const toConfirmBadge = (data["event-signups"] || []).filter(s => !s.confirmed && futureEventIds.has(s.event_id)).length;

  // Pagamenti da verificare: prenotazioni di eventi futuri con un metodo di pagamento e non ancora pagate.
  // I contanti no: si incassano la sera dell'evento, prima non c'è niente da verificare
  const paymentsToCheck = (data["event-signups"] || []).filter(s =>
    s.metodo_pagamento && s.metodo_pagamento !== "contanti" && !s.payment_completed && !s.is_waitlist && futureEventIds.has(s.event_id)).length;
  const pendingDonations = (data.donations || []).filter(d => d.status === "pending").length;

  const daFare = [
    { key: "event-signups", n: toConfirmBadge, label: toConfirmBadge === 1 ? "prenotazione da confermare" : "prenotazioni da confermare", icon: Calendar, tone: "orange" },
    { key: "event-signups", n: paymentsToCheck, label: paymentsToCheck === 1 ? "pagamento da verificare" : "pagamenti da verificare", icon: CreditCard, tone: "orange", soloPagamenti: true },
    { key: "libro-soci", n: pendingRegBadge, label: pendingRegBadge === 1 ? "iscrizione in attesa" : "iscrizioni in attesa", icon: IdCard, tone: "green" },
    { key: "contacts", n: unreadContacts, label: unreadContacts === 1 ? "messaggio ricevuto" : "messaggi ricevuti", icon: MessageSquare, tone: "amber" },
    { key: "donations", n: pendingDonations, label: pendingDonations === 1 ? "donazione in attesa" : "donazioni in attesa", icon: Heart, tone: "bordeaux" },
  ].filter(x => canSee(x.key) && (!x.soloPagamenti || canSee("donations")) && x.n > 0);
  const TONI = {
    orange: "border-tv-orange/40 bg-tv-orange/5 text-tv-orange",
    green: "border-tv-green/40 bg-tv-green/5 text-tv-green-deep",
    amber: "border-amber-300 bg-amber-50 text-amber-700",
    bordeaux: "border-tv-bordeaux/30 bg-tv-bordeaux/5 text-tv-bordeaux",
  };
  const ora = new Date().getHours();
  const saluto = ora < 13 ? "Buongiorno" : ora < 18 ? "Buon pomeriggio" : "Buonasera";
  const nome = nomeAccount ? nomeAccount.split(" ")[0] : null;
  // Nel riquadro «Progetti» compaiono gli ambiti: un clic apre i progetti di quell'ambito
  const [ambiti, setAmbiti] = useState([]);
  const vedeProgetti = canSee("projects");
  useEffect(() => {
    if (!vedeProgetti) return;
    axios.get(`${API}/ambiti`).then(r => setAmbiti(Array.isArray(r.data) ? r.data : [])).catch(() => {});
  }, [vedeProgetti]);
  const sezioni = navGroups
    .filter(g => !(g.single && g.key === "home"))
    .map(g => (g.single ? { groupKey: g.key, label: g.label, icon: g.icon, items: [g] } : g));

  return (
    <div className="space-y-6">
      {/* Chi sei */}
      <div className="bg-tv-green-deep text-tv-cream rounded-[2rem] p-6 md:p-7 relative overflow-hidden">
        <div className="absolute -top-16 -right-16 w-56 h-56 rounded-full bg-tv-green/30 blur-3xl pointer-events-none" />
        <div className="relative">
          <div className="text-xs font-black uppercase tracking-[.2em] text-tv-cream/40">Pannello di gestione</div>
          <h2 className="font-display font-black text-2xl md:text-3xl mt-1">{saluto}{nome ? `, ${nome}` : ""}</h2>
          <div className="flex flex-wrap gap-1.5 mt-3">
            {(ruoliNomi.length ? ruoliNomi : ["Amministratore"]).map(r => (
              <span key={r} className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-tv-cream/10 text-tv-cream/80">{r}</span>
            ))}
            {!nomeAccount && <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-tv-orange/30 text-tv-cream">Accesso con password condivisa</span>}
          </div>
        </div>
      </div>

      {/* Da fare */}
      <section>
        <h3 className="text-xs font-bold uppercase tracking-widest text-tv-green-deep/50 mb-2">Da fare</h3>
        {daFare.length === 0 ? (
          <div className="bg-white rounded-2xl border border-tv-green-deep/10 p-4 flex items-center gap-3 text-sm text-tv-green-deep/70">
            <CheckCircle2 size={18} className="text-tv-green" /> Tutto in ordine: niente in sospeso nelle tue sezioni.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {daFare.map(x => (
              <button key={x.label} onClick={() => onNavigate(x.key)}
                className={`rounded-2xl border p-4 text-left flex items-center gap-3 transition-all hover:shadow-sm hover:-translate-y-0.5 ${TONI[x.tone]}`}>
                <x.icon size={20} className="shrink-0" />
                <span className="flex-1 min-w-0">
                  <span className="font-display font-black text-2xl leading-none mr-1.5">{x.n}</span>
                  <span className="text-sm font-bold text-tv-green-deep">{x.label}</span>
                </span>
                <ChevronRight size={16} className="text-tv-green-deep/40 shrink-0" />
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Le tue sezioni */}
      {sezioni.length > 0 && (
        <section>
          <h3 className="text-xs font-bold uppercase tracking-widest text-tv-green-deep/50 mb-2">Le tue sezioni</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2">
            {sezioni.map(g => (
              <div key={g.groupKey} className="bg-white rounded-2xl border border-tv-green-deep/10 p-3">
                <div className="flex items-center gap-2 text-[11px] font-black uppercase tracking-widest text-tv-green-deep/50 mb-1.5">
                  <g.icon size={12} /> {g.label}
                </div>
                <div className="flex flex-col">
                  {g.groupKey === "projects" && ambiti.length > 0 ? ambiti.map(a => {
                    const Icon = (PROJECT_ICONS[a.icon] || PROJECT_ICONS.sparkles).Icon;
                    const c = PROJECT_COLORS[a.color] || PROJECT_COLORS.green;
                    return (
                      <button key={a.slug} onClick={() => onNavigate("projects", a.slug)}
                        className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-sm font-bold text-tv-green-deep/80 hover:bg-tv-mint/30 hover:text-tv-green-deep text-left">
                        <span className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${c.bg} ${c.text}`}><Icon size={11} /></span> {a.name}
                      </button>
                    );
                  }) : g.items.map(it => (
                    <button key={it.key} onClick={() => onNavigate(it.key)}
                      className="flex items-center gap-2 px-2 py-1.5 rounded-lg text-sm font-bold text-tv-green-deep/80 hover:bg-tv-mint/30 hover:text-tv-green-deep text-left">
                      <it.icon size={14} className="text-tv-green-deep/50" /> {it.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Visite e partecipazione, affiancate */}
      <div className={`grid grid-cols-1 gap-5 ${canSee("event-signups") ? "lg:grid-cols-3" : ""}`}>
        <div className={canSee("event-signups") ? "lg:col-span-2 [&>section]:mb-0 [&>section]:h-full" : "[&>section]:mb-0"}>
          <VisitorChart activeUsers={activeUsers} visitorStats={visitorStats} visitorGeo={visitorGeo} />
        </div>
        {canSee("event-signups") && <PartecipazioneMese data={data} />}
      </div>
    </div>
  );
};

const PartecipazioneMese = ({ data }) => (
  <div className="bg-white rounded-2xl border border-tv-green-deep/10 p-4">
    <h3 className="font-display font-black text-base text-tv-green-deep">Partecipazione per mese</h3>
    <p className="text-xs text-tv-green-deep/50 mb-4">Persone confermate agli eventi degli ultimi 6 mesi</p>
    {(() => {
      // Ultimi 6 mesi, il più recente in alto: persone confermate per mese dell'evento
      const now = new Date();
      const months = Array.from({ length: 6 }, (_, i) => {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, label: d.toLocaleDateString("it-IT", { month: "long", year: "numeric" }), current: i === 0, people: 0, events: 0 };
      });
      const byKey = Object.fromEntries(months.map(m => [m.key, m]));
      const monthOfEvent = {};
      data.events.forEach(e => {
        const m = byKey[String(e.date || "").slice(0, 7)];
        if (m) { m.events += 1; monthOfEvent[e.id] = m; }
      });
      data["event-signups"].forEach(s => {
        const m = monthOfEvent[s.event_id];
        if (m && s.confirmed && !s.is_waitlist) m.people += (s.num_persone || 1);
      });
      const max = Math.max(...months.map(m => m.people), 1);
      return months.every(m => m.events === 0) ? (
        <div className="text-tv-green-deep/40 text-sm text-center py-6">Nessun dato disponibile</div>
      ) : (
        <div className="space-y-3">
          {months.map(({ key, label, current, people: count, events: evCount }) => (
            <div key={key}>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-tv-green-deep font-semibold truncate flex-1 mr-3 first-letter:uppercase">
                  {label}
                  <span className="font-normal text-tv-green-deep/50"> · {evCount} {evCount === 1 ? "evento" : "eventi"}{current ? " · in corso" : ""}</span>
                </span>
                <span className="font-black text-tv-green-deep shrink-0">{count}</span>
              </div>
              <div className="h-2 bg-tv-green-deep/10 rounded-full overflow-hidden">
                <div style={{ width: `${(count / max) * 100}%` }} className="h-full bg-tv-green rounded-full transition-all duration-700" />
              </div>
            </div>
          ))}
        </div>
      );
    })()}
  </div>
);

// ── Calendar ──────────────────────────────────────────────────────────────────

const CAL_CATS = {
  sede_rareca:  { label: "Sede",                  bg: "bg-orange-400",   text: "text-white" },
  salute:       { label: "Eventi Salute",          bg: "bg-sky-200",      text: "text-sky-900" },
  lab_creativi: { label: "Lab Creativi",           bg: "bg-amber-700",    text: "text-white" },
  natura:       { label: "Natura / Passeggiate",   bg: "bg-green-500",    text: "text-white" },
  club:         { label: "Club",                   bg: "bg-tv-green-deep", text: "text-tv-cream" },
  altro:        { label: "Altro",                  bg: "bg-gray-200",     text: "text-gray-700" },
};

const MONTHS_IT = ["Gennaio","Febbraio","Marzo","Aprile","Maggio","Giugno","Luglio","Agosto","Settembre","Ottobre","Novembre","Dicembre"];
const DAYS_SHORT = ["Lun","Mar","Mer","Gio","Ven","Sab","Dom"];

const CalendarManager = ({ token, onReload }) => {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);

  const auth = useMemo(() => ({ headers: { Authorization: `Bearer ${token}` } }), [token]);

  const load = async () => {
    setLoading(true);
    try {
      const r = await axios.get(`${API}/admin/calendar-events?year=${year}&month=${month}`, auth);
      setEvents(Array.isArray(r.data) ? r.data : []);
    } catch { toast.error("Errore caricamento calendario"); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, [year, month]); // eslint-disable-line react-hooks/exhaustive-deps

  const prevMonth = () => month === 1 ? (setYear(y => y - 1), setMonth(12)) : setMonth(m => m - 1);
  const nextMonth = () => month === 12 ? (setYear(y => y + 1), setMonth(1)) : setMonth(m => m + 1);

  const firstDow = (new Date(year, month - 1, 1).getDay() + 6) % 7; // Mon=0
  const daysInMonth = new Date(year, month, 0).getDate();
  const totalCells = Math.ceil((firstDow + daysInMonth) / 7) * 7;

  const byDate = {};
  events.forEach(ev => { (byDate[ev.date] = byDate[ev.date] || []).push(ev); });

  const todayStr = new Date().toISOString().slice(0, 10);

  const openAdd = (dateStr) => {
    setForm({ title: "", date: dateStr, category: "sede_rareca", organizer: "", notes: "", status: "confirmed" });
    setModal({ mode: "add" });
  };

  const openEdit = (ev, e) => {
    e.stopPropagation();
    setForm({ ...ev });
    setModal({ mode: "edit", event: ev });
  };

  const save = async () => {
    if (!form.title?.trim() || !form.date) { toast.error("Titolo e data obbligatori"); return; }
    setSaving(true);
    try {
      if (modal.mode === "add") {
        await axios.post(`${API}/admin/calendar-events`, form, auth);
        toast.success("Evento aggiunto");
      } else {
        await axios.put(`${API}/admin/calendar-events/${modal.event.id}`, form, auth);
        toast.success("Evento aggiornato");
      }
      setModal(null);
      load();
      if (onReload) onReload(true);
    } catch { toast.error("Errore nel salvataggio"); }
    finally { setSaving(false); }
  };

  const del = async () => {
    if (!window.confirm(`Eliminare "${modal.event.title}"?`)) return;
    try {
      await axios.delete(`${API}/admin/calendar-events/${modal.event.id}`, auth);
      toast.success("Eliminato");
      setModal(null);
      load();
      if (onReload) onReload(true);
    } catch (err) {
      const msg = err.response?.data?.detail || err.message || "Errore sconosciuto";
      toast.error(`Errore eliminazione: ${msg}`);
    }
  };

  return (
    <div className="space-y-4">
      {/* Month navigation */}
      <div className="flex items-center justify-between bg-white rounded-2xl border border-tv-green-deep/10 px-4 py-3">
        <button onClick={prevMonth} className="p-1.5 rounded-xl hover:bg-tv-green-deep/10 transition-colors">
          <ChevronLeft size={18} className="text-tv-green-deep" />
        </button>
        <div className="text-center">
          <div className="font-display font-black text-xl text-tv-green-deep uppercase tracking-wider">
            {MONTHS_IT[month - 1]}
          </div>
          <div className="text-xs text-tv-green-deep/50 font-bold">{year}</div>
        </div>
        <button onClick={nextMonth} className="p-1.5 rounded-xl hover:bg-tv-green-deep/10 transition-colors">
          <ChevronRight size={18} className="text-tv-green-deep" />
        </button>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-1.5 items-center">
        {Object.entries(CAL_CATS).map(([key, cat]) => (
          <span key={key} className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${cat.bg} ${cat.text} ${cat.border ? "border border-tv-green-deep/20" : ""}`}>
            {cat.label}
          </span>
        ))}
      </div>

      {/* Grid */}
      {loading ? (
        <div className="flex items-center gap-2 text-tv-green-deep/60 font-bold py-8">
          <Loader2 size={18} className="animate-spin" /> Caricamento...
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-tv-green-deep/10 overflow-hidden">
          <div className="grid grid-cols-7 border-b border-tv-green-deep/10">
            {DAYS_SHORT.map(d => (
              <div key={d} className="py-2 text-center text-[9px] font-black uppercase tracking-widest text-tv-green-deep/40">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {Array.from({ length: totalCells }).map((_, i) => {
              const dayNum = i - firstDow + 1;
              const valid = dayNum >= 1 && dayNum <= daysInMonth;
              const dateStr = valid ? `${year}-${String(month).padStart(2,"0")}-${String(dayNum).padStart(2,"0")}` : null;
              const dayEvs = dateStr ? (byDate[dateStr] || []) : [];
              const isToday = dateStr === todayStr;
              const isLastCol = i % 7 === 6;
              const isLastRow = i >= totalCells - 7;
              return (
                <div
                  key={i}
                  onClick={() => valid && openAdd(dateStr)}
                  className={`min-h-[55px] md:min-h-[80px] p-0.5 md:p-1 border-tv-green-deep/5
                    ${!isLastCol ? "border-r" : ""}
                    ${!isLastRow ? "border-b" : ""}
                    ${valid ? "cursor-pointer hover:bg-tv-green-deep/[0.02]" : "bg-tv-green-deep/[0.015]"}
                  `}
                >
                  {valid && (
                    <>
                      <div className={`text-[9px] md:text-[10px] font-black mb-0.5 w-4 h-4 md:w-5 md:h-5 flex items-center justify-center rounded-full
                        ${isToday ? "bg-tv-bordeaux text-white" : "text-tv-green-deep/50"}`}>
                        {dayNum}
                      </div>
                      <div className="flex flex-col gap-0.5">
                        {dayEvs.map((ev, j) => {
                          const cat = CAL_CATS[ev.category] || CAL_CATS.altro;
                          const isDraft = ev.status === "tentative";
                          const label = `${ev.title}${ev.organizer ? ` @${ev.organizer}` : ""}${isDraft ? " (???)" : ""}`;
                          return (
                            <button
                              key={j}
                              onClick={e => openEdit(ev, e)}
                              className={`text-left text-[9px] md:text-[10px] font-bold px-1 py-0.5 rounded truncate w-full ${cat.bg} ${cat.text} ${isDraft ? "border border-dashed border-current opacity-70" : ""}`}
                              title={label}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tip */}
      <p className="hidden md:block text-xs text-tv-green-deep/40 text-center">Clicca su un giorno per aggiungere · Clicca su un evento per modificarlo</p>

      {/* Modal */}
      {modal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setModal(null)}>
          <div className="bg-white rounded-t-3xl sm:rounded-3xl p-4 sm:p-5 w-full sm:max-w-sm shadow-2xl max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display font-black text-base text-tv-green-deep">
                {modal.mode === "add" ? "Aggiungi evento" : "Modifica evento"}
              </h3>
              <button onClick={() => setModal(null)} className="p-1.5 rounded-xl hover:bg-tv-green-deep/10">
                <X size={15} />
              </button>
            </div>

            <div className="space-y-2.5">
              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/60 mb-1 block">Titolo *</label>
                <input
                  value={form.title || ""}
                  onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-tv-green-deep/15 text-sm focus:border-tv-green outline-none"
                  placeholder="Es. Lab Cucito Tote Bag"
                  autoFocus
                />
              </div>

              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/60 mb-1 block">Data *</label>
                <input
                  type="date"
                  value={form.date || ""}
                  onChange={e => setForm(f => ({ ...f, date: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-tv-green-deep/15 text-sm focus:border-tv-green outline-none"
                />
              </div>

              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/60 mb-1 block">Categoria</label>
                <select
                  value={form.category || "sede_rareca"}
                  onChange={e => setForm(f => ({ ...f, category: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-tv-green-deep/15 text-sm focus:border-tv-green outline-none"
                >
                  {Object.entries(CAL_CATS).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/60 mb-1 block">Organizzatore</label>
                <input
                  value={form.organizer || ""}
                  onChange={e => setForm(f => ({ ...f, organizer: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-tv-green-deep/15 text-sm focus:border-tv-green outline-none"
                  placeholder="@marilena (opzionale)"
                />
              </div>

              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/60 mb-1 block">Note</label>
                <input
                  value={form.notes || ""}
                  onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-tv-green-deep/15 text-sm focus:border-tv-green outline-none"
                  placeholder="(opzionale)"
                />
              </div>

              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/60 mb-1 block">Stato</label>
                <div className="flex gap-2">
                  {[{ value: "confirmed", label: "✓ Confermato" }, { value: "tentative", label: "⚠ In modifica" }].map(opt => (
                    <button
                      key={opt.value}
                      onClick={() => setForm(f => ({ ...f, status: opt.value }))}
                      className={`flex-1 py-1.5 rounded-xl text-xs font-bold transition-colors
                        ${form.status === opt.value ? "bg-tv-green-deep text-tv-cream" : "bg-tv-green-deep/10 text-tv-green-deep"}`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex gap-2 mt-4">
              {modal.mode === "edit" && (
                <button onClick={del} className="px-3 py-2 rounded-2xl bg-tv-bordeaux/10 text-tv-bordeaux text-sm font-bold hover:bg-tv-bordeaux/20 transition-colors">
                  Elimina
                </button>
              )}
              <button
                onClick={save}
                disabled={saving}
                className="flex-1 px-4 py-2 rounded-2xl bg-tv-green-deep text-tv-cream text-sm font-bold hover:bg-tv-green transition-colors disabled:opacity-60"
              >
                {saving ? "Salvataggio…" : modal.mode === "add" ? "Aggiungi" : "Salva modifiche"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const Dashboard = ({ token, onLogout, permessi = [], nomeAccount = null, mioId = null, ruoliNomi = [] }) => {
  const [tab, setTab] = useState("home");
  // Ambito scelto dal pannello iniziale: la scheda Progetti si apre già filtrata
  const [projectsAmbito, setProjectsAmbito] = useState(null);
  useEffect(() => { if (tab !== "projects") setProjectsAmbito(null); }, [tab]);
  const apiStaff = useApi(token);
  const permSet = useMemo(() => new Set(permessi), [permessi]);
  const can = useCallback((...ps) => ps.some((p) => permSet.has(p)), [permSet]);
  const canSee = useCallback((key) => sectionAllowed(permSet, key), [permSet]);
  const navGroups = useMemo(() => NAV_GROUPS
    .map((g) => (g.single ? g : { ...g, items: (g.items || []).filter((i) => canSee(i.key)) }))
    .filter((g) => (g.single ? canSee(g.key) : g.items.length > 0)), [canSee]);
  const [data, setData] = useState({
    registrations: [], "event-signups": [], contacts: [], events: [], members: [], books: [], reviews: [], proposals: [],
    films: [], "film-reviews": [], "film-proposals": [],
  });
  const [loading, setLoading] = useState(true);
  const [pdfLoadingId, setPdfLoadingId] = useState(null);
  const [busyKey, setBusyKey] = useState(null);
  const [copyRow, setCopyRow] = useState(null);
  const [syncingTessere, setSyncingTessere] = useState(false);
  const [eventEditor, setEventEditor] = useState(null);
  const [memberEditor, setMemberEditor] = useState(null);
  const [tesseraModal, setTesseraModal] = useState(null);
  const [tesseraInput, setTesseraInput] = useState("");
  const [tesseraLoading, setTesseraLoading] = useState(false);
  const [manualModal, setManualModal] = useState(false);
  const [manualForm, setManualForm] = useState({ first_name: "", last_name: "", email: "", phone: "", tessera_number: "", data_nascita: "", codice_fiscale: "", indirizzo: "", comune: "", cap: "" });
  const [manualLoading, setManualLoading] = useState(false);
  const [activeUsers, setActiveUsers] = useState(null);
  const [visitorStats, setVisitorStats] = useState(null);
  const [visitorGeo, setVisitorGeo] = useState(null);

  const authHeader = useMemo(() => ({ headers: { Authorization: `Bearer ${token}` } }), [token]);

  useEffect(() => {
    if (!token) return;
    const fetchActive = () => {
      axios.get(`${API}/admin/active-users`, { headers: { Authorization: `Bearer ${token}` } })
        .then(r => setActiveUsers(r.data.count))
        .catch(() => {});
    };
    // Contatore "online ora": aggiornato ogni minuto e solo con la scheda visibile.
    let id = null;
    const start = () => {
      if (id || document.visibilityState !== "visible") return;
      fetchActive();
      id = setInterval(fetchActive, 60000);
    };
    const stop = () => { clearInterval(id); id = null; };
    const onVisibility = () => (document.visibilityState === "visible" ? start() : stop());
    document.addEventListener("visibilitychange", onVisibility);
    start();
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [token]);

  useEffect(() => {
    if (!token) return;
    axios.get(`${API}/admin/visitor-stats`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => setVisitorStats(r.data))
      .catch(() => {});
    axios.get(`${API}/admin/visitor-geo`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => setVisitorGeo(r.data))
      .catch(() => {});
  }, [token]);

  const loadAll = async (silent = false) => {
    if (!token) {
      setLoading(false);
      if (typeof onLogout === "function") onLogout();
      return;
    }

    if (!silent) setLoading(true);
    try {
      // Si chiede solo ciò che i permessi consentono; un rifiuto (403) dà una lista vuota invece di bloccare tutto.
      const get = (url, perms = null, config = authHeader) => (perms && !can(...perms))
        ? Promise.resolve({ data: [] })
        : axios.get(url, config).catch((e) => {
          if (e.response?.status === 403) return { data: [] };
          throw e;
        });
      const [r, es, c, ev, mem, bk, rv, pr, mis, don, fl, frv, fpr] = await Promise.all([
        get(`${API}/admin/registrations`, ["soci.gestisci"]),
        get(`${API}/admin/event-signups`, SECTION_PERMS["event-signups"]),
        get(`${API}/admin/contacts`, ["messaggi.gestisci"]),
        get(`${API}/admin/events`),
        get(`${API}/admin/members`, ["soci.leggi", "soci.gestisci"]),
        get(`${API}/books`, null, { ...authHeader, params: { _t: Date.now() } }),
        get(`${API}/admin/reviews`, ["club.libro"]),
        get(`${API}/admin/proposals`, ["club.libro"]),
        get(`${API}/admin/missions`, ["contenuti.gestisci"]),
        get(`${API}/admin/donations`, ["pagamenti.gestisci"]),
        get(`${API}/films`, null, { ...authHeader, params: { _t: Date.now() } }),
        get(`${API}/admin/film-reviews`, ["club.cinema"]),
        get(`${API}/admin/film-proposals`, ["club.cinema"]),
      ]);
      setData({
        registrations: r.data || [],
        "event-signups": es.data || [],
        contacts: c.data || [],
        events: ev.data || [],
        members: mem.data || [],
        books: bk.data || [],
        reviews: rv.data || [],
        proposals: pr.data || [],
        missions: mis.data || [],
        donations: don.data || [],
        films: fl.data || [],
        "film-reviews": frv.data || [],
        "film-proposals": fpr.data || [],
      });
    } catch (err) {
      if (err.response?.status === 401) {
        toast.error("Sessione scaduta, rifai login.");
        localStorage.removeItem(TOKEN_KEY);
        if (typeof onLogout === "function") onLogout();
      } else {
        toast.error(`Errore nel recupero dati: ${err.message || "Problema di connessione"}`);
      }
    } finally {
      // Viene eseguito sempre, impedendo il blocco infinito dell'interfaccia
      if (!silent) setLoading(false);
    }
  };

  // Esegue l'inizializzazione controllata evitando loop infiniti reattivi
  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const remove = async (collection, id) => {
    if (!window.confirm("Sei sicuro di voler eliminare?")) return;
    try {
      await axios.delete(`${API}/admin/${collection}/${id}`, authHeader);
      toast.success("Eliminato.");
      setData({ ...data, [collection]: data[collection].filter((d) => d.id !== id) });
    } catch { toast.error("Errore nell'eliminazione."); }
  };

  const exportXlsx = () => {
    const wb = XLSX.utils.book_new();
    const sheets = [
      ["Soci tesserati", data.members],
      ["Richieste iscrizione", data.registrations],
      ["Lista partecipanti", data["event-signups"]],
      ["Messaggi contatti", data.contacts],
      ["Eventi", data.events],
    ];
    let any = false;
    for (const [name, rows] of sheets) {
      if (!rows || rows.length === 0) continue;
      any = true;
      const ws = XLSX.utils.json_to_sheet(rows);
      const cols = Object.keys(rows[0] || {}).map((k) => ({
        wch: Math.min(Math.max(k.length, ...rows.map((r) => String(r[k] ?? "").length)) + 2, 50),
      }));
      ws["!cols"] = cols;
      XLSX.utils.book_append_sheet(wb, ws, name.slice(0, 31));
    }
    if (!any) return toast.error("Nessun dato da esportare.");
    const fileName = `tramaviva-${new Date().toISOString().slice(0, 10)}.xlsx`;
    XLSX.writeFile(wb, fileName);
    toast.success("Export Excel scaricato!");
  };

  const openTesseraModal = (id) => {
    const row = data.registrations.find(r => r.id === id);
    if (!row) return;
    setTesseraInput(row.tessera_number || "");
    setTesseraModal(row);
  };

  const confirmTesseraAndDownload = async () => {
    if (!tesseraModal) return;
    const row = tesseraModal;
    setTesseraLoading(true);
    try {
      const numChanged = tesseraInput.trim() && tesseraInput.trim() !== (row.tessera_number || "").trim();
      if (numChanged) {
        await axios.patch(`${API}/admin/registrations/${row.id}/tessera`,
          { tessera_number: tesseraInput.trim() },
          authHeader
        );
        setData(prev => ({
          ...prev,
          registrations: prev.registrations.map(r =>
            r.id === row.id ? { ...r, tessera_number: tesseraInput.trim() } : r
          ),
        }));
        loadAll(true);
      }
      setTesseraModal(null);
      await downloadPdf(row.id);
    } catch (err) {
      const msg = err?.response?.data?.detail || "Errore nell'assegnazione del numero tessera.";
      toast.error(msg);
    } finally {
      setTesseraLoading(false);
    }
  };

  const saveTesseraOnly = async () => {
    if (!tesseraModal || !tesseraInput.trim()) { setTesseraModal(null); return; }
    setTesseraLoading(true);
    try {
      const res = await axios.patch(`${API}/admin/registrations/${tesseraModal.id}/tessera`,
        { tessera_number: tesseraInput.trim() }, authHeader
      );
      setData(prev => ({
        ...prev,
        registrations: prev.registrations.map(r =>
          r.id === tesseraModal.id ? { ...r, tessera_number: tesseraInput.trim() } : r
        ),
      }));
      toast.success(res.data?.member_updated
        ? "Numero tessera aggiornato anche nell'anagrafica soci."
        : "Numero tessera aggiornato.");
      setTesseraModal(null);
      loadAll(true);
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Errore nell'aggiornamento.");
    } finally {
      setTesseraLoading(false);
    }
  };

  const submitManualRegistration = async () => {
    if (!manualForm.first_name || !manualForm.last_name || !manualForm.email) {
      toast.error("Nome, cognome ed email sono obbligatori.");
      return;
    }
    setManualLoading(true);
    try {
      const res = await axios.post(`${API}/admin/registrations`, manualForm, authHeader);
      setData(prev => ({ ...prev, registrations: [res.data, ...prev.registrations] }));
      toast.success("Socio aggiunto manualmente.");
      setManualModal(false);
      setManualForm({ first_name: "", last_name: "", email: "", phone: "", tessera_number: "", data_nascita: "", codice_fiscale: "", indirizzo: "", comune: "", cap: "" });
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Errore nell'inserimento.");
    } finally {
      setManualLoading(false);
    }
  };

  const downloadPdf = async (registrationId) => {
    setPdfLoadingId(registrationId);
    try {
      const response = await axios.get(`${API}/admin/registrations/${registrationId}/pdf`, authHeader);
      const { pdf_base64, filename } = response.data;

      if (!pdf_base64) {
        toast.error("File PDF non trovato.");
        return;
      }

      // Blob URL approach: funziona su desktop e su iOS Safari
      const bytes = atob(pdf_base64);
      const byteArray = new Uint8Array(bytes.length);
      for (let i = 0; i < bytes.length; i++) byteArray[i] = bytes.charCodeAt(i);
      const blob = new Blob([byteArray], { type: "application/pdf" });
      const blobUrl = URL.createObjectURL(blob);

      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = filename || `iscrizione_${registrationId}.pdf`;
      link.target = "_blank"; // fallback iOS: apre in nuova scheda
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 30000);

      toast.success("PDF aperto! Su iPhone usa il tasto Condividi per salvarlo.");
      // Aggiorna solo il flag document_downloaded senza ricaricare tutto
      setData(prev => ({
        ...prev,
        registrations: prev.registrations.map(r =>
          r.id === registrationId ? { ...r, document_downloaded: true } : r
        ),
      }));
    } catch (err) {
      toast.error("Errore nel recupero del file PDF.");
    } finally {
      setPdfLoadingId(null);
    }
  };

  const promoteToMember = async (req) => {
    if (!window.confirm(`Vuoi approvare la richiesta di ${req.first_name} ${req.last_name} e promuoverlo a socio?`)) return;
    try {
      await axios.post(`${API}/admin/registrations/${req.id}/approve`, {}, authHeader);
      toast.success("Richiesta approvata e aggiunta al registro dei soci!");
      loadAll(true);
    } catch (e) {
      toast.error(e.response?.data?.detail || "Errore durante l'approvazione");
    }
  };

  const togglePayment = async (row) => {
    const newValue = !row.payment_completed;
    try {
      await axios.patch(`${API}/admin/registrations/${row.registration_id || row.id}/payment-status`, { payment_completed: newValue }, authHeader);
      toast.success(newValue ? "Pagamento segnato come ricevuto!" : "Pagamento segnato come da ricevere.");
      loadAll(true);
    } catch { toast.error("Errore nell'aggiornamento del pagamento."); }
  };

  const syncTessere = async () => {
    if (syncingTessere) return;
    if (!window.confirm("Riallineare i numeri tessera tra iscrizioni e anagrafica soci?\n\nI soci senza numero ricevono quello già assegnato nella loro iscrizione; se i due numeri sono diversi vale quello del socio.")) return;
    setSyncingTessere(true);
    try {
      const res = await axios.post(`${API}/admin/members/sync-tessere`, {}, authHeader);
      const { members_fixed = 0, registrations_fixed = 0, conflicts = [] } = res.data || {};
      if (members_fixed + registrations_fixed === 0 && conflicts.length === 0) {
        toast.success("Tutti i numeri tessera erano già allineati.");
      } else {
        toast.success(`Riallineato: ${members_fixed} soci e ${registrations_fixed} iscrizioni aggiornati.`);
      }
      if (conflicts.length > 0) {
        toast.warning(`Non aggiornati per conflitto di numero:\n${conflicts.join("\n")}`, { duration: 20000 });
      }
      loadAll(true);
    } catch (e) {
      toast.error(e.response?.data?.detail || "Errore nel riallineamento delle tessere.");
    } finally {
      setSyncingTessere(false);
    }
  };

  const toggleEventPayment = async (row) => {
    const newValue = !row.payment_completed;
    try {
      await axios.patch(`${API}/admin/event-signups/${row.id}/payment-status`, { payment_completed: newValue }, authHeader);
      toast.success(newValue ? "Pagamento segnato come ricevuto!" : "Pagamento segnato come da ricevere.");
      loadAll();
    } catch { toast.error("Errore nell'aggiornamento del pagamento."); }
  };

  const resendEmail = async (row) => {
    try {
      await axios.post(`${API}/admin/registrations/${row.registration_id || row.member_id || row.id}/resend-confirmation`, {}, authHeader);
      toast.success("Email di conferma reinviata!");
    } catch (e) {
      toast.error(e.response?.data?.detail || "Errore nel reinvio email.");
    }
  };

  const rejectRequest = async (row) => {
    const name = `${row.first_name || ""} ${row.last_name || ""}`.trim();
    if (!window.confirm(`Rifiutare la richiesta di ${name}?\n\nLa richiesta e tutti i dati inseriti verranno eliminati.`)) return;
    try {
      await axios.delete(`${API}/admin/registrations/${row.id}`, authHeader);
      toast.success("Richiesta rifiutata.");
      loadAll(true);
    } catch (e) {
      toast.error(e.response?.data?.detail || "Errore nel rifiuto della richiesta.");
    }
  };

  const setLocalCheck = (memberId, key, value) => setData(prev => ({
    ...prev,
    members: prev.members.map(m => (
      m.id === memberId ? { ...m, checklist: { ...(m.checklist || {}), [key]: value } } : m
    )),
  }));

  const toggleChecklist = async (row, key, value) => {
    setLocalCheck(row.member_id, key, value);
    try {
      await axios.patch(`${API}/admin/members/${row.member_id}/checklist`, { [key]: value }, authHeader);
    } catch (e) {
      setLocalCheck(row.member_id, key, !value);
      toast.error(e.response?.data?.detail || "Errore nel salvataggio della spunta.");
    }
  };

  const completeSocio = async (row) => {
    const name = `${row.first_name || ""} ${row.last_name || ""}`.trim();
    const noRegistrationMsg = `Registrazione non trovata.\n\nProcedere comunque ad inserire il socio nella sezione "${COMPLETED_SECTION}"?`;
    const post = (confirmNoRegistration) => axios.post(
      `${API}/admin/members/${row.member_id}/complete`,
      { confirm_no_registration: confirmNoRegistration },
      authHeader
    );
    setBusyKey(row.key);
    try {
      let res;
      if (!row.has_registration) {
        if (!window.confirm(noRegistrationMsg)) return;
        res = await post(true);
      } else {
        if (!window.confirm(`Cancellare tutti i dati sensibili di ${name} e spostarlo in "${COMPLETED_SECTION}"?\n\nVerranno conservati solo nome, cognome, email, telefono e numero tessera. Il PDF verrà eliminato dal database.\n\nHai già copiato i dati nel tuo Excel?\n\n⚠️ Questa azione è irreversibile.`)) return;
        res = await post(false);
        if (res.data?.needs_confirmation) {
          if (!window.confirm(noRegistrationMsg)) return;
          res = await post(true);
        }
      }
      toast.success(`${name} spostato in "${COMPLETED_SECTION}".`);
      await loadAll(true);
    } catch (e) {
      toast.error(e.response?.data?.detail || "Errore nel completamento della pratica.");
    } finally {
      setBusyKey(null);
    }
  };

  const deleteSocio = async (row) => {
    const name = `${row.first_name || ""} ${row.last_name || ""}`.trim();
    if (!window.confirm(`Eliminare ${name} dal registro soci?\n\nVerranno eliminati il socio e le sue iscrizioni. L'operazione è irreversibile.`)) return;
    try {
      await axios.delete(`${API}/admin/members/${row.member_id}/purge`, authHeader);
      toast.success("Socio eliminato.");
      loadAll(true);
    } catch (e) {
      toast.error(e.response?.data?.detail || "Errore nell'eliminazione del socio.");
    }
  };

  const toggleFondatore = async (row) => {
    try {
      await axios.put(`${API}/admin/members/${row.member_id}`, { is_fondatore: !row.is_fondatore }, authHeader);
      toast.success(row.is_fondatore ? "Badge fondatore rimosso." : "Badge fondatore assegnato.");
      loadAll(true);
    } catch (e) {
      toast.error(e.response?.data?.detail || "Errore nell'aggiornamento.");
    }
  };

  const editSocio = (row) => setMemberEditor({
    id: row.member_id,
    first_name: row.first_name || "",
    last_name: row.last_name || "",
    email: row.email || "",
    phone: row.phone || "",
    tessera_number: row.tessera_number || "",
  });

  const confirmSignup = async (row) => {
    if (!window.confirm(`Confermi la presenza di ${row.name} e scali un posto da "${row.event_title}"?`)) return;
    try {
      await axios.post(`${API}/admin/event-signups/${row.id}/confirm`, {}, authHeader);
      toast.success("Presenza confermata, posto scalato!");
      loadAll(true);
    } catch (e) {
      toast.error(e.response?.data?.detail || "Errore nella conferma");
    }
  };

  const promoteFromWaitlist = async (row) => {
    if (!window.confirm(`Promuovi ${row.name} dalla lista di attesa? Verrà confermato e scalato un posto.`)) return;
    try {
      await axios.post(`${API}/admin/event-signups/${row.id}/promote-from-waitlist`, {}, authHeader);
      toast.success("Promosso dalla lista di attesa! Email di conferma inviata.");
      loadAll(true);
    } catch (e) {
      toast.error(e.response?.data?.detail || "Errore nella promozione");
    }
  };

  const removeFromWaitlist = async (row) => {
    if (!window.confirm(`Rimuovi ${row.name} dalla lista di attesa?\n\nNessuna email verrà inviata — questa persona era in attesa, non aveva ancora un posto confermato.`)) return;
    try {
      await axios.delete(`${API}/admin/event-signups/${row.id}`, authHeader);
      toast.success("Rimosso dalla lista di attesa.");
      loadAll(true);
    } catch { toast.error("Errore nella rimozione."); }
  };
    
  const [navDropdown, setNavDropdown] = useState(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const list = data[tab] || [];

  return (
    <div className="min-h-screen bg-tv-cream" onClick={() => setNavDropdown(null)}>
      {/* Top navbar */}
      <header className="sticky top-0 z-40 bg-tv-green-deep text-tv-cream shadow-lg">
        <div className="flex items-center h-16 px-4 md:px-6 gap-2">
          {/* Logo + Amministrazione */}
          <button
            onClick={() => { setTab("home"); setMobileMenuOpen(false); setNavDropdown(null); }}
            className="flex items-center gap-3 flex-shrink-0 hover:opacity-80 transition-opacity"
          >
            <Logo variant="inline" size={28} textColor="#e8d5a3" accentColor="#A7B94C" />
            <span className="hidden xl:block text-[8px] font-bold text-tv-cream/40 uppercase tracking-[0.2em]">Amm.</span>
          </button>

          <div className="hidden lg:block w-px h-6 bg-tv-cream/15 mx-2 flex-shrink-0" />

          {/* Desktop nav */}
          <nav className="hidden lg:flex items-center gap-0.5 flex-1">
            {navGroups.map((entry) => {
              if (entry.single) {
                if (entry.key === "home") return null;
                return (
                  <button
                    key={entry.key}
                    onClick={() => setTab(entry.key)}
                    data-testid={`admin-tab-${entry.key}`}
                    className={`flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold transition-all
                      ${tab === entry.key ? "bg-tv-cream/15 text-tv-cream" : "text-tv-cream/60 hover:text-tv-cream hover:bg-tv-cream/10"}`}
                  >
                    <entry.icon size={15} />
                    {entry.label}
                  </button>
                );
              }
              const { groupKey, label, icon: GroupIcon, items } = entry;
              const isOpen = navDropdown === groupKey;
              const hasActive = items.some(i => i.key === tab);
              return (
                <div key={groupKey} className="relative" onClick={e => e.stopPropagation()}>
                  <button
                    onClick={() => setNavDropdown(d => d === groupKey ? null : groupKey)}
                    className={`flex items-center gap-1.5 xl:gap-2 px-2 xl:px-3 py-2 rounded-xl text-sm font-bold transition-all whitespace-nowrap
                      ${hasActive || isOpen ? "bg-tv-cream/15 text-tv-cream" : "text-tv-cream/60 hover:text-tv-cream hover:bg-tv-cream/10"}`}
                  >
                    <GroupIcon size={15} />
                    {label}
                    <ChevronDown size={12} className={`transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`} />
                  </button>
                  {isOpen && (
                    <div className="absolute top-full left-0 mt-1.5 bg-tv-green-deep border border-tv-cream/10 rounded-2xl shadow-2xl py-2 min-w-[200px] z-50">
                      {items.map(item => {
                        const isActive = tab === item.key;
                        let dot = 0;
                        if (item.key === "libro-soci") dot = (data.registrations || []).filter(r => !r.is_member && r.status !== "archived").length;
                        else if (item.key === "event-signups") {
                          const futureIds = new Set((data.events || []).filter(e => !isPast(e.date)).map(e => e.id));
                          dot = (data["event-signups"] || []).filter(s => !s.confirmed && futureIds.has(s.event_id)).length;
                        }
                        else if (item.key === "contacts") dot = (data.contacts || []).length;
                        return (
                          <button
                            key={item.key}
                            onClick={() => { setTab(item.key); setNavDropdown(null); }}
                            data-testid={`admin-tab-${item.key}`}
                            className={`w-full flex items-center gap-3 px-4 py-2.5 text-sm font-bold transition-colors
                              ${isActive ? "bg-tv-cream/10 text-tv-cream" : "text-tv-cream/60 hover:text-tv-cream hover:bg-tv-cream/10"}`}
                          >
                            <span className="relative flex-shrink-0">
                              <item.icon size={15} />
                              {dot > 0 && <span className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-tv-bordeaux" />}
                            </span>
                            <span className="flex-1 text-left">{item.label}</span>
                            {data[item.key] && (
                              <span className="text-[10px] font-black text-tv-cream/40 bg-tv-cream/10 px-2 py-0.5 rounded-full">
                                {data[item.key]?.length ?? 0}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          {/* Right actions */}
          <div className="ml-auto flex items-center gap-1 flex-shrink-0">
            {loading && <Loader2 size={16} className="animate-spin text-tv-cream/40" />}
            <button
              onClick={loadAll}
              className="p-2 rounded-xl text-tv-cream/60 hover:text-tv-cream hover:bg-tv-cream/10 transition-colors"
              title="Aggiorna dati"
            >
              <RefreshCw size={15} />
            </button>
            <button
              onClick={exportXlsx}
              data-testid="admin-export-xlsx"
              className="hidden md:flex items-center gap-1.5 px-3 py-2 rounded-xl text-tv-cream/60 hover:text-tv-cream hover:bg-tv-cream/10 transition-colors text-xs font-bold"
            >
              <Download size={14} /> <span className="hidden xl:inline">Esporta</span>
            </button>
            <div className="hidden xl:flex flex-col items-end leading-tight px-2 max-w-[200px]">
              <span className="text-xs font-bold text-tv-cream truncate max-w-full">{nomeAccount || "Password condivisa"}</span>
              <span className="text-[10px] text-tv-cream/50 truncate max-w-full">{ruoliNomi.join(" · ") || "Amministratore"}</span>
            </div>
            {nomeAccount && (
              <a href="/area-soci" className="hidden lg:flex items-center gap-1.5 px-3 py-2 rounded-xl text-tv-cream/60 hover:text-tv-cream hover:bg-tv-cream/10 transition-colors text-xs font-bold" title="Torna alla tua area soci">
                <Users size={14} /> <span className="hidden xl:inline">Area soci</span>
              </a>
            )}
            <button
              onClick={onLogout}
              data-testid="admin-logout"
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-tv-cream/60 hover:text-tv-bordeaux/80 hover:bg-tv-bordeaux/20 transition-colors text-xs font-bold"
            >
              <LogOut size={14} />
              <span className="hidden sm:inline">Esci</span>
            </button>
            <button
              onClick={() => setMobileMenuOpen(o => !o)}
              className="lg:hidden p-2 rounded-xl text-tv-cream/60 hover:text-tv-cream hover:bg-tv-cream/10 transition-colors"
            >
              {mobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {/* Mobile menu */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-tv-cream/10 bg-tv-green-deep max-h-[80vh] overflow-y-auto">
            <div className="px-4 py-3 space-y-1">
              <div className="px-4 pb-2 mb-1 border-b border-tv-cream/10">
                <div className="text-sm font-bold text-tv-cream">{nomeAccount || "Password condivisa"}</div>
                <div className="text-xs text-tv-cream/50">{ruoliNomi.join(" · ") || "Amministratore"}</div>
                {nomeAccount && <a href="/area-soci" className="inline-block mt-1 text-xs font-bold text-tv-cream/70 underline">Torna all'area soci</a>}
              </div>
              {navGroups.map(entry => {
                if (entry.single) {
                  return (
                    <button
                      key={entry.key}
                      onClick={() => { setTab(entry.key); setMobileMenuOpen(false); }}
                      data-testid={`admin-tab-${entry.key}`}
                      className={`w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-sm font-bold transition-all
                        ${tab === entry.key ? "bg-tv-cream/15 text-tv-cream" : "text-tv-cream/60 hover:bg-tv-cream/10 hover:text-tv-cream"}`}
                    >
                      <entry.icon size={16} />
                      {entry.label}
                    </button>
                  );
                }
                const { groupKey, label, icon: GroupIcon, items } = entry;
                return (
                  <React.Fragment key={groupKey}>
                    <div className="px-4 pt-3 pb-1 flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-tv-cream/30">
                      <GroupIcon size={10} />{label}
                    </div>
                    {items.map(item => (
                      <button
                        key={item.key}
                        onClick={() => { setTab(item.key); setMobileMenuOpen(false); }}
                        data-testid={`admin-tab-${item.key}`}
                        className={`w-full flex items-center gap-3 pl-7 pr-4 py-2.5 rounded-2xl text-sm font-bold transition-all
                          ${tab === item.key ? "bg-tv-cream/15 text-tv-cream" : "text-tv-cream/60 hover:bg-tv-cream/10 hover:text-tv-cream"}`}
                      >
                        <item.icon size={15} />
                        {item.label}
                      </button>
                    ))}
                  </React.Fragment>
                );
              })}
              <div className="border-t border-tv-cream/10 pt-2 mt-2">
                <button
                  onClick={() => { exportXlsx(); setMobileMenuOpen(false); }}
                  className="w-full flex items-center gap-3 px-4 py-3 rounded-2xl text-sm font-bold text-tv-cream/60 hover:bg-tv-cream/10 hover:text-tv-cream transition-all"
                >
                  <Download size={15} /> Esporta XLSX
                </button>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Page title bar (shown on non-home pages) */}
      {tab !== "home" && (
        <div className="border-b border-tv-green-deep/10 bg-tv-cream px-4 md:px-8 py-4">
          <h1 className="font-display font-black text-xl md:text-2xl text-tv-green-deep">
            {NAV.find(n => n.key === tab)?.label ?? ""}
          </h1>
          <p className="text-xs text-tv-green-deep/50 mt-0.5">
            {new Date().toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
          </p>
        </div>
      )}

      {/* Main content */}
      <main>
        <div className="p-4 md:p-8">
          {tab === "home" ? (
            <DashboardHome data={data} onNavigate={(k, ambito) => { setTab(k); setProjectsAmbito(ambito || null); }} activeUsers={activeUsers} visitorStats={visitorStats} visitorGeo={visitorGeo} canSee={canSee}
              nomeAccount={nomeAccount} ruoliNomi={ruoliNomi} token={token} navGroups={navGroups} />
          ) : loading ? (
            <div className="text-tv-green-deep/60 flex items-center gap-2 font-bold" data-testid="admin-loading">
              <Loader2 className="animate-spin" size={18} /> Caricamento in corso...
            </div>
          ) : tab === "events" ? (
            <EventsManager
              events={data.events}
              onCreate={() => setEventEditor("new")}
              onEdit={(ev) => setEventEditor(ev)}
              onDelete={(id) => remove("events", id)}
              token={token}
              onReload={loadAll}
            />
          ) : tab === "calendario" || tab === "idee" ? (
            <EventsManager
              vista={tab}
              events={data.events}
              onCreate={() => setEventEditor("new")}
              onEdit={(ev) => setEventEditor(ev)}
              onDelete={(id) => remove("events", id)}
              token={token}
              onReload={loadAll}
            />
          ) : tab === "books" ? (
            <BookManager
              books={data.books}
              events={data.events}
              reviews={data.reviews}
              proposals={data.proposals}
              token={token}
              onReload={loadAll}
            />
          ) : tab === "cineforum" ? (
            <>
            <CineEveningsManager token={token} />
            <CineforumManager
              films={data.films || []}
              events={data.events || []}
              filmReviews={data["film-reviews"] || []}
              filmProposals={data["film-proposals"] || []}
              token={token}
              onReload={loadAll}
            />
            </>
          ) : tab === "missions" ? (
            <MissionsManager
              missions={data.missions || []}
              events={data.events || []}
              token={token}
              onReload={loadAll}
            />
          ) : tab === "donations" ? (
            <DonationsManager
              donations={data.donations || []}
              eventSignups={(data["event-signups"] || []).filter(s => s.donazione_volontaria > 0)}
              token={token}
              onReload={loadAll}
            />
          ) : tab === "boardgames" ? (
            <BoardGamesManager token={token} />
          ) : tab === "projects" ? (
            <ProjectsManager token={token} clubCategories={CLUB_CATEGORIES} ambitoIniziale={projectsAmbito} />
          ) : tab === "tramonti" ? (
            <TramontiAdmin
              token={token}
              uscite={
                <EventsManager
                  categoria="TRAMonti"
                  events={data.events}
                  onCreate={() => setEventEditor({ nuovo: true, category: "TRAMonti" })}
                  onEdit={(ev) => setEventEditor(ev)}
                  onDelete={(id) => remove("events", id)}
                  token={token}
                  onReload={loadAll}
                />
              }
            />
          ) : tab === "privacy" ? (
            <PrivacyManager token={token} />
          ) : tab === "staff" && can("ruoli.gestisci") ? (
            <div className="max-w-3xl"><StaffRuoli api={apiStaff} mioId={mioId} /></div>
          ) : tab === "registro" && can("ruoli.gestisci") ? (
            <RegistroAttivita token={token} />
          ) : tab === "libro-soci" ? (
            <RegistrationsManager
              list={buildSociList(data.registrations || [], data.members || [])}
              pdfLoadingId={pdfLoadingId}
              busyKey={busyKey}
              onApprove={promoteToMember}
              onReject={rejectRequest}
              onPdf={(row) => openTesseraModal(row.registration_id)}
              onResend={resendEmail}
              onTogglePayment={togglePayment}
              onToggleFondatore={toggleFondatore}
              onToggleCheck={toggleChecklist}
              onCopy={setCopyRow}
              onComplete={completeSocio}
              onEdit={editSocio}
              onDelete={deleteSocio}
              onAddManual={() => setManualModal(true)}
              onSyncTessere={syncTessere}
              syncingTessere={syncingTessere}
            />
          ) : tab === "event-signups" ? (
            <EventSignupsManager
              readOnly={!can("prenotazioni.gestisci")}
              canPay={can("pagamenti.gestisci", "prenotazioni.gestisci")}
              signups={data["event-signups"]}
              members={data.members}
              events={data.events}
              onConfirm={confirmSignup}
              onPromote={promoteFromWaitlist}
              onDelete={(id) => remove("event-signups", id)}
              onDeleteWaitlist={removeFromWaitlist}
              onTogglePayment={toggleEventPayment}
              token={token}
              onReload={() => loadAll(true)}
            />
          ) : list.length === 0 ? (
            <div className="rounded-[2rem] p-10 bg-white border border-tv-green-deep/10 text-center text-tv-green-deep/60" data-testid="admin-empty">
              Ancora niente qui. Quando qualcuno invierà un modulo, lo vedrai apparire.
            </div>
          ) : (
            <div className="grid gap-4" data-testid="admin-list">
              {list.map((row) => (
                <article
                  key={row.id}
                  className="bg-white rounded-3xl p-5 md:p-6 border border-tv-green-deep/10 flex flex-col md:flex-row md:items-center gap-4 justify-between"
                  data-testid={`admin-row-${row.id}`}
                >
                  <div className="flex-1">
                    <div className="flex items-center gap-3 flex-wrap">
                      <span className="font-display font-black text-lg text-tv-green-deep">
                        {row.first_name
                          ? `${row.first_name} ${row.last_name || ""}`
                          : row.name || row.event_title}
                      </span>
                      {row.is_member || row.status === "approved" ? (
                        <span
                          data-testid={`badge-member-${row.id}`}
                          className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider bg-tv-green text-tv-cream px-2.5 py-1 rounded-full"
                        >
                          <UserCheck size={11} /> Socio tesserato
                        </span>
                      ) : (row.email && (tab === "registrations" || tab === "event-signups")) ? (
                        <span
                          data-testid={`badge-not-member-${row.id}`}
                          className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider bg-tv-bordeaux/15 text-tv-bordeaux px-2.5 py-1 rounded-full"
                        >
                          {row.status === "pending" ? "In attesa" : "Non socio"}
                        </span>
                      ) : null}
                      {row.document_downloaded && (
                        <span className="inline-flex items-center text-[10px] font-bold uppercase tracking-wider bg-tv-sky/40 text-tv-green-deep px-2.5 py-1 rounded-full">
                          📥 PDF Scaricato
                        </span>
                      )}
                      {tab === "registrations" && row.metodo_pagamento && (
                        <span className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full ${
                          row.payment_completed
                            ? "bg-tv-green/20 text-tv-green-deep"
                            : row.metodo_pagamento === "elettronico"
                              ? "bg-red-100 text-red-700"
                              : "bg-tv-orange/30 text-tv-green-deep"
                        }`}>
                          {row.metodo_pagamento === "elettronico" ? "💳" : row.metodo_pagamento === "bonifico" ? "🏦" : "💵"}
                          {row.metodo_pagamento === "elettronico"
                            ? (row.payment_completed ? "Pagato online" : "Verifica su SumUp")
                            : (row.payment_completed ? "Pagamento ricevuto" : "Pagamento da ricevere")}
                        </span>
                      )}
                      {row.event_title && (
                        <span className="text-xs font-bold uppercase tracking-wider bg-tv-orange/30 text-tv-green-deep px-2.5 py-1 rounded-full">
                          {row.event_title}
                        </span>
                      )}
                      <span className="text-xs text-tv-green-deep/50">{fmtDate(row.created_at)}</span>
                    </div>
                    <div className="mt-2 text-sm text-tv-green-deep/80 flex flex-wrap gap-x-4 gap-y-1">
                      {row.email && (
                        <a href={`mailto:${row.email}`} className="inline-flex items-center gap-1 hover:text-tv-bordeaux">
                          <Mail size={13} /> {row.email}
                        </a>
                      )}
                      {row.phone && <span>📞 {row.phone}</span>}
                      {row.city && <span>📍 {row.city}</span>}
                      {row.referral && <span>✨ Origine: {row.referral}</span>}
                      {row.is_minorenne && <span className="text-tv-bordeaux font-bold">👶 Minorenne</span>}
                    </div>
                    {(row.motivation || row.message) && (
                      <p className="mt-3 text-sm text-tv-green-deep/70 italic">
                        "{row.motivation || row.message}"
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 self-start md:self-center">
                    {tab === "registrations" && (
                      <button
                        onClick={() => openTesseraModal(row.id)}
                        disabled={pdfLoadingId === row.id}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-tv-sky text-tv-green-deep font-bold text-xs hover:bg-tv-sky/80 transition-colors disabled:opacity-50"
                        title="Scarica il PDF del modulo d'iscrizione"
                      >
                        {pdfLoadingId === row.id ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <Download size={13} />
                        )}
                        Scarica PDF
                      </button>
                    )}
                    {tab === "registrations" && row.metodo_pagamento && !row.payment_completed && (
                      <button
                        onClick={() => togglePayment(row)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full font-bold text-xs transition-colors bg-tv-orange/30 text-tv-green-deep hover:bg-tv-green/20"
                        title={row.metodo_pagamento === "elettronico" ? "Segna come verificato su SumUp" : "Segna come pagato"}
                      >
                        {row.metodo_pagamento === "elettronico" ? "⏳ Verifica SumUp" : "⏳ Da ricevere"}
                      </button>
                    )}
                    {tab === "registrations" && row.metodo_pagamento && row.payment_completed && (
                      <button
                        onClick={() => togglePayment(row)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full font-bold text-xs transition-colors bg-tv-green/20 text-tv-green-deep hover:bg-tv-bordeaux/10 hover:text-tv-bordeaux"
                        title="Segna come non ancora pagato"
                      >
                        ✓ Pagato
                      </button>
                    )}
                    {tab === "registrations" && row.status !== "approved" && (
                      <button
                        onClick={() => promoteToMember(row)}
                        data-testid={`admin-promote-${row.id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-tv-green text-tv-cream font-bold text-xs hover:bg-tv-green-deep transition-colors"
                        title="Approva la richiesta e registra come socio"
                      >
                        <Sparkles size={13} /> Approva socio
                      </button>
                    )}
                    {tab === "event-signups" && (row.is_member || row.contributo === 0) && !row.confirmed && (
                      <button
                        onClick={() => confirmSignup(row)}
                        data-testid={`admin-confirm-${row.id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-tv-orange text-tv-green-deep font-bold text-xs hover:bg-tv-orange/80 transition-colors"
                        title="Conferma presenza e scala posto"
                      >
                        <UserCheck size={13} /> Conferma
                      </button>
                    )}
                    {row.confirmed && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider bg-tv-green/20 text-tv-green-deep px-2.5 py-1 rounded-full">
                        ✓ Confermato
                      </span>
                    )}
                    {tab === "contacts" && row.email && (
                      <a
                        href={`mailto:${row.email}?subject=${encodeURIComponent("Re: Il tuo messaggio a Trama Viva APS")}&body=${encodeURIComponent(`Ciao ${row.name || ""},\n\nAbbiamo letto il tuo messaggio:\n"${row.message || ""}"\n\n`)}`}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-full bg-tv-green-deep/10 text-tv-green-deep font-bold text-xs hover:bg-tv-green-deep hover:text-tv-cream transition-colors"
                        title="Rispondi via email"
                      >
                        <Mail size={13} /> Rispondi
                      </a>
                    )}
                    <button
                      onClick={() => remove(tab, row.id)}
                      data-testid={`admin-delete-${row.id}`}
                      className="p-2.5 rounded-full bg-tv-bordeaux/10 text-tv-bordeaux hover:bg-tv-bordeaux hover:text-tv-cream transition-colors"
                      aria-label="Elimina"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </main>

      {eventEditor && (
        <EventEditor
          token={token}
          initial={eventEditor === "new" || eventEditor.nuovo ? null : eventEditor}
          categoriaIniziale={eventEditor.nuovo ? eventEditor.category : ""}
          signups={data.signups || []}
          onClose={() => setEventEditor(null)}
          onSaved={() => { setEventEditor(null); loadAll(); }}
        />
      )}
      {tesseraModal && (() => {
        const membNums = (data.members || []).map(m => parseInt(m.tessera_number)).filter(n => !isNaN(n));
        const regNums = (data.registrations || [])
          .filter(r => r.tessera_number && r.id !== tesseraModal.id)
          .map(r => parseInt(r.tessera_number)).filter(n => !isNaN(n));
        const usedSet = new Set([...membNums, ...regNums]);
        const max = membNums.length > 0 ? Math.max(...membNums) : 0;
        const lacune = Array.from({ length: max }, (_, i) => i + 1).filter(n => !usedSet.has(n));
        const prossima = (max > 0 ? Math.max(...[...membNums, ...regNums].filter(n => !isNaN(n)), 0) : 0) + 1;
        return (
          <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-tv-cream rounded-[2rem] p-7 max-w-md w-full shadow-2xl">
              <div className="font-display font-black text-2xl text-tv-green-deep mb-1">🎫 Numero tessera</div>
              <p className="text-sm text-tv-green-deep/70 mb-4">
                Assegna un numero tessera a <strong>{tesseraModal.first_name} {tesseraModal.last_name}</strong> prima di scaricare il PDF (facoltativo).
              </p>
              {lacune.length > 0 && (
                <div className="mb-3 p-3 rounded-2xl bg-tv-orange/15 border border-tv-orange/30">
                  <div className="text-xs font-bold text-tv-green-deep/70 mb-1.5">Buchi disponibili — clicca per selezionare:</div>
                  <div className="flex flex-wrap gap-1.5">
                    {lacune.slice(0, 15).map(n => (
                      <button key={n} type="button" onClick={() => setTesseraInput(String(n))}
                        className={`text-xs font-bold px-2.5 py-1 rounded-full border-2 transition-all ${
                          tesseraInput === String(n)
                            ? "border-tv-green bg-tv-green text-tv-cream"
                            : "border-tv-orange/40 bg-tv-orange/20 text-tv-green-deep hover:bg-tv-orange/40"
                        }`}
                      >#{n}</button>
                    ))}
                  </div>
                </div>
              )}
              <div className="mb-4 flex items-center gap-2">
                <span className="text-xs text-tv-green-deep/60">Prossima nuova:</span>
                <button type="button" onClick={() => setTesseraInput(String(prossima))}
                  className={`text-xs font-bold px-2.5 py-1 rounded-full border-2 transition-all ${
                    tesseraInput === String(prossima)
                      ? "border-tv-green bg-tv-green text-tv-cream"
                      : "border-tv-sky/60 bg-tv-sky/30 text-tv-green-deep hover:bg-tv-sky/60"
                  }`}
                >#{prossima}</button>
              </div>
              <input
                type="number"
                min="1"
                step="1"
                placeholder="Inserisci numero tessera"
                value={tesseraInput}
                onChange={e => setTesseraInput(e.target.value)}
                className="w-full px-4 py-3 rounded-2xl bg-white border-2 border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-lg font-bold mb-5"
                autoFocus
              />
              <div className="flex gap-2 flex-wrap">
                <button
                  onClick={() => setTesseraModal(null)}
                  className="px-4 py-3 rounded-full border-2 border-tv-green-deep/20 text-tv-green-deep font-bold text-sm hover:bg-tv-green-deep/5 transition-colors"
                >
                  Annulla
                </button>
                <button
                  onClick={saveTesseraOnly}
                  disabled={tesseraLoading}
                  className="flex-1 px-4 py-3 rounded-full bg-tv-green/20 text-tv-green-deep font-bold text-sm hover:bg-tv-green/30 disabled:opacity-50 flex items-center justify-center gap-2 transition-colors"
                >
                  {tesseraLoading ? <Loader2 size={14} className="animate-spin" /> : null}
                  Solo salva
                </button>
                <button
                  onClick={confirmTesseraAndDownload}
                  disabled={tesseraLoading}
                  className="flex-1 px-4 py-3 rounded-full bg-tv-sky text-tv-green-deep font-bold text-sm hover:bg-tv-sky/80 disabled:opacity-50 flex items-center justify-center gap-2 transition-colors"
                >
                  {tesseraLoading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                  Salva e PDF
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      {manualModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-tv-cream rounded-[2rem] p-7 max-w-lg w-full shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="font-display font-black text-2xl text-tv-green-deep mb-1">📋 Aggiungi socio cartaceo</div>
            <p className="text-sm text-tv-green-deep/70 mb-5">Inserisci i dati del modulo cartaceo. Il socio verrà aggiunto in stato <b>pending</b>.</p>
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-tv-green-deep/60 uppercase tracking-wider mb-1 block">Nome *</label>
                  <input value={manualForm.first_name} onChange={e => setManualForm(f => ({...f, first_name: e.target.value}))}
                    className="w-full px-4 py-2.5 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" placeholder="Mario"/>
                </div>
                <div>
                  <label className="text-xs font-bold text-tv-green-deep/60 uppercase tracking-wider mb-1 block">Cognome *</label>
                  <input value={manualForm.last_name} onChange={e => setManualForm(f => ({...f, last_name: e.target.value}))}
                    className="w-full px-4 py-2.5 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" placeholder="Rossi"/>
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-tv-green-deep/60 uppercase tracking-wider mb-1 block">Email *</label>
                <input type="email" value={manualForm.email} onChange={e => setManualForm(f => ({...f, email: e.target.value}))}
                  className="w-full px-4 py-2.5 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" placeholder="mario@email.com"/>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-tv-green-deep/60 uppercase tracking-wider mb-1 block">Telefono</label>
                  <input value={manualForm.phone} onChange={e => setManualForm(f => ({...f, phone: e.target.value}))}
                    className="w-full px-4 py-2.5 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" placeholder="333 1234567"/>
                </div>
                <div>
                  <label className="text-xs font-bold text-tv-green-deep/60 uppercase tracking-wider mb-1 block">N° Tessera</label>
                  <input type="number" min="1" value={manualForm.tessera_number} onChange={e => setManualForm(f => ({...f, tessera_number: e.target.value}))}
                    className="w-full px-4 py-2.5 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm font-bold" placeholder="19"/>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-tv-green-deep/60 uppercase tracking-wider mb-1 block">Data nascita</label>
                  <input value={manualForm.data_nascita} onChange={e => setManualForm(f => ({...f, data_nascita: e.target.value}))}
                    className="w-full px-4 py-2.5 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" placeholder="01/01/1990"/>
                </div>
                <div>
                  <label className="text-xs font-bold text-tv-green-deep/60 uppercase tracking-wider mb-1 block">Codice fiscale</label>
                  <input value={manualForm.codice_fiscale} onChange={e => setManualForm(f => ({...f, codice_fiscale: e.target.value.toUpperCase()}))}
                    className="w-full px-4 py-2.5 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm font-mono" placeholder="RSSMRA90A01H501Z"/>
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-tv-green-deep/60 uppercase tracking-wider mb-1 block">Indirizzo</label>
                <input value={manualForm.indirizzo} onChange={e => setManualForm(f => ({...f, indirizzo: e.target.value}))}
                  className="w-full px-4 py-2.5 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" placeholder="Via Roma 1"/>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-tv-green-deep/60 uppercase tracking-wider mb-1 block">Comune</label>
                  <input value={manualForm.comune} onChange={e => setManualForm(f => ({...f, comune: e.target.value}))}
                    className="w-full px-4 py-2.5 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" placeholder="Milano"/>
                </div>
                <div>
                  <label className="text-xs font-bold text-tv-green-deep/60 uppercase tracking-wider mb-1 block">CAP</label>
                  <input value={manualForm.cap} onChange={e => setManualForm(f => ({...f, cap: e.target.value}))}
                    className="w-full px-4 py-2.5 rounded-2xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" placeholder="20121"/>
                </div>
              </div>
            </div>
            <div className="flex gap-3 mt-6">
              <button onClick={() => setManualModal(false)}
                className="flex-1 px-4 py-3 rounded-full border-2 border-tv-green-deep/20 text-tv-green-deep font-bold text-sm hover:bg-tv-green-deep/5 transition-colors">
                Annulla
              </button>
              <button onClick={submitManualRegistration} disabled={manualLoading}
                className="flex-1 px-4 py-3 rounded-full bg-tv-green-deep text-tv-cream font-bold text-sm hover:bg-tv-green-deep/80 disabled:opacity-50 flex items-center justify-center gap-2 transition-colors">
                {manualLoading ? <Loader2 size={14} className="animate-spin"/> : null}
                Aggiungi
              </button>
            </div>
          </div>
        </div>
      )}
      {memberEditor && (
        <MemberEditor
          token={token}
          initial={memberEditor === "new" ? null : memberEditor}
          basicOnly={memberEditor !== "new"}
          onClose={() => setMemberEditor(null)}
          onSaved={() => { setMemberEditor(null); loadAll(true); }}
        />
      )}
      {copyRow && (
        <CopyDataModal row={copyRow} token={token} onClose={() => setCopyRow(null)} />
      )}
    </div>
  );
};

const isPast = (dateStr) => {
  if (!dateStr) return false;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(dateStr);
  d.setHours(0, 0, 0, 0);
  return d < today;
};

// ─── Notifica partecipante ────────────────────────────────────────────────────

const NOTIFY_PRESETS = {
  reminder: {
    label: "📅 Reminder evento",
    subject: (t) => `📅 Reminder: ${t} — ci vediamo presto!`,
    body: (n, t, ev) => {
      const fmtDate = (d) => { try { return new Date(d).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long" }); } catch { return d; } };
      const lines = [`Ciao ${n},\n\nti scriviamo per ricordarti che **${t}** si avvicina — non vediamo l'ora di vederti!`];
      if (ev?.date) lines.push(`**📅 ${fmtDate(ev.date)}${ev.time ? ` alle ${ev.time}` : ""}**`);
      if (ev?.location) lines.push(`**📍 ${ev.location}**`);
      lines.push(`Se per qualsiasi motivo non riesci a venire, ti chiediamo gentilmente di avvisarci scrivendo a tramavivaaps@gmail.com.\n\nA presto,\nIl team di Trama Viva APS`);
      return lines.join("\n\n");
    },
  },
  cambio_location: {
    label: "📍 Cambio location",
    subject: (t) => `📍 Aggiornamento location: ${t}`,
    body: (n, t) => `Ciao ${n},\n\nAbbiamo un aggiornamento importante su **${t}**: l'evento si terrà in una nuova location!\n\n**📍 Nuova location: SCRIVI LA NUOVA LOCATION**\n\n[📍 Apri su Google Maps](https://maps.google.com/?q=scrivi+indirizzo)\n\nTutte le altre informazioni rimangono invariate. Non vediamo l'ora di vederti!\n\nA presto,\nIl team di Trama Viva APS`,
  },
  cambio_data: {
    label: "📅 Cambio data",
    subject: (t) => `📅 Cambio data: ${t}`,
    body: (n, t) => `Ciao ${n},\n\nTi scriviamo per informarti che la data di **${t}** è cambiata.\n\n**📅 Nuova data: SCRIVI LA NUOVA DATA**\n\nSperiamo di rivederti presto! Per qualsiasi domanda scrivici a tramavivaaps@gmail.com.\n\nA presto,\nIl team di Trama Viva APS`,
  },
  cambio_orario: {
    label: "🕐 Cambio orario",
    subject: (t) => `🕐 Cambio orario: ${t}`,
    body: (n, t) => `Ciao ${n},\n\nTi scriviamo per informarti che l'orario di **${t}** è cambiato.\n\n**🕐 Nuovo orario: SCRIVI IL NUOVO ORARIO**\n\nTutte le altre informazioni rimangono invariate. A presto!\n\nIl team di Trama Viva APS`,
  },
  annullamento: {
    label: "❌ Annullamento",
    subject: (t) => `Evento annullato: ${t}`,
    body: (n, t) => `Ciao ${n},\n\nPurtroppo dobbiamo comunicarti che **${t}** è stato annullato.\n\nCi dispiace molto — stiamo già lavorando per organizzare nuovi appuntamenti. Tienici d'occhio!\n\nA presto,\nIl team di Trama Viva APS`,
  },
  avviso_generico: {
    label: "📢 Avviso generico",
    subject: (t) => `Aggiornamento: ${t}`,
    body: (n, t) => `Ciao ${n},\n\nHai un messaggio da Trama Viva APS riguardo a **${t}**.\n\nSCRIVI QUI IL TUO MESSAGGIO\n\nA presto,\nIl team di Trama Viva APS`,
  },
};

const NotifyModal = ({ signup, event, token, onClose }) => {
  const name = signup.name || [signup.first_name, signup.last_name].filter(Boolean).join(" ") || "partecipante";
  const [type, setType] = useState("reminder");
  const [subject, setSubject] = useState(() => NOTIFY_PRESETS.reminder.subject(event.title));
  const [body, setBody] = useState(() => NOTIFY_PRESETS.reminder.body(name, event.title, event));
  const [sending, setSending] = useState(false);

  const handleTypeChange = (t) => {
    setType(t);
    setSubject(NOTIFY_PRESETS[t].subject(event.title));
    setBody(NOTIFY_PRESETS[t].body(name, event.title, event));
  };

  const handleSend = async () => {
    if (!signup.email) { toast.error("Questo partecipante non ha un'email registrata."); return; }
    setSending(true);
    try {
      await axios.post(`${API}/admin/events/${event.id}/notify-participant`, {
        email: signup.email, name, subject, body_text: body, notification_type: type,
      }, { headers: { Authorization: `Bearer ${token}` } });
      toast.success(`Notifica inviata a ${signup.email}`);
      onClose();
    } catch { toast.error("Errore nell'invio della notifica."); }
    finally { setSending(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="bg-white rounded-t-[2rem] sm:rounded-[2rem] w-full sm:max-w-lg shadow-2xl overflow-hidden max-h-[95vh] flex flex-col">
        <div className="bg-tv-green-deep px-6 py-4 flex items-center justify-between flex-shrink-0">
          <div className="min-w-0">
            <p className="text-tv-cream/60 text-[10px] font-bold uppercase tracking-wider">Notifica partecipante</p>
            <h2 className="text-tv-cream font-black text-base leading-tight truncate">{event.title}</h2>
          </div>
          <button onClick={onClose} className="p-2 rounded-full hover:bg-tv-cream/10 text-tv-cream/60 hover:text-tv-cream ml-3 shrink-0"><X size={16}/></button>
        </div>
        <div className="p-5 space-y-4 overflow-y-auto">
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40 mb-1.5">Destinatario</label>
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-tv-cream/60 border border-tv-green-deep/10">
              <Mail size={13} className="text-tv-green-deep/40 shrink-0"/>
              <span className="text-sm font-semibold text-tv-green-deep truncate">{name}</span>
              {signup.email && <><span className="text-tv-green-deep/30 shrink-0">·</span><span className="text-xs text-tv-green-deep/55 truncate">{signup.email}</span></>}
              {!signup.email && <span className="text-xs text-tv-bordeaux font-bold">nessuna email</span>}
            </div>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40 mb-1.5">Tipo avviso</label>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {Object.entries(NOTIFY_PRESETS).map(([key, preset]) => (
                <button key={key} onClick={() => handleTypeChange(key)}
                  className={`text-left px-3 py-2 rounded-xl border text-xs font-bold transition-all ${type === key ? "bg-tv-green-deep text-tv-cream border-tv-green-deep" : "bg-white border-tv-green-deep/15 text-tv-green-deep/60 hover:border-tv-green-deep/30 hover:bg-tv-cream/50"}`}>
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40 mb-1.5">Oggetto</label>
            <input value={subject} onChange={e => setSubject(e.target.value)}
              className="w-full text-sm border border-tv-green-deep/20 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-tv-green-deep/20"/>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40 mb-1.5">
              Testo email <span className="normal-case font-normal text-tv-green-deep/30">— modificabile</span>
            </label>
            <textarea value={body} onChange={e => setBody(e.target.value)} rows={9}
              className="w-full text-sm border border-tv-green-deep/20 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-tv-green-deep/20 resize-none leading-relaxed font-mono"/>
            <p className="mt-1.5 text-[10px] text-tv-green-deep/35">
              <code className="bg-tv-cream/80 px-1 rounded">**testo**</code> → <strong>grassetto colorato</strong>{"  ·  "}
              <code className="bg-tv-cream/80 px-1 rounded">[Label](https://url)</code> → bottone link
            </p>
          </div>
          <div className="flex gap-2 justify-end pt-1">
            <button onClick={onClose} className="px-4 py-2 rounded-xl border border-tv-green-deep/20 text-sm text-tv-green-deep/50 hover:bg-tv-cream/60">Annulla</button>
            <button onClick={handleSend} disabled={sending || !signup.email}
              className="px-5 py-2 rounded-xl bg-tv-green-deep text-tv-cream font-bold text-sm hover:bg-tv-green disabled:opacity-50 flex items-center gap-2">
              {sending ? <Loader2 size={14} className="animate-spin"/> : <Mail size={14}/>}
              {sending ? "Invio…" : "Invia notifica"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

const BulkNotifyModal = ({ signupIds, allItems, event, token, onClose }) => {
  const selectedSignups = allItems.filter(s => signupIds.has(s.id));
  const emailTargets = [];
  selectedSignups.forEach(s => {
    if (s.email) emailTargets.push({ name: s.name, email: s.email });
    (s.ospiti || []).forEach(o => {
      if (o.email) emailTargets.push({ name: `${o.nome || ""} ${o.cognome || ""}`.trim(), email: o.email });
    });
  });

  const [type, setType] = useState("reminder");
  const [subject, setSubject] = useState(() => NOTIFY_PRESETS.reminder.subject(event.title));
  const [body, setBody] = useState(() => NOTIFY_PRESETS.reminder.body("a tutte/i", event.title, event));
  const [sending, setSending] = useState(false);
  const [showEmails, setShowEmails] = useState(false);

  const handleTypeChange = (t) => {
    setType(t);
    setSubject(NOTIFY_PRESETS[t].subject(event.title));
    setBody(NOTIFY_PRESETS[t].body("a tutte/i", event.title, event));
  };

  const handleSend = async () => {
    if (emailTargets.length === 0) { toast.error("Nessun destinatario ha un'email registrata."); return; }
    if (!window.confirm(`Inviare la notifica a ${emailTargets.length} destinatari?`)) return;
    setSending(true);
    try {
      const res = await axios.post(`${API}/admin/events/${event.id}/notify-all`, {
        signup_ids: [...signupIds], subject, body_text: body, notification_type: type,
      }, { headers: { Authorization: `Bearer ${token}` } });
      toast.success(`Notifica inviata a ${res.data.sent} destinatari!`);
      onClose();
    } catch { toast.error("Errore nell'invio."); }
    finally { setSending(false); }
  };

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="bg-white rounded-t-[2rem] sm:rounded-[2rem] w-full sm:max-w-lg shadow-2xl overflow-hidden max-h-[95vh] flex flex-col">
        <div className="bg-tv-green-deep px-6 py-4 flex items-center justify-between flex-shrink-0">
          <div className="min-w-0">
            <p className="text-tv-cream/60 text-[10px] font-bold uppercase tracking-wider">Notifica di gruppo</p>
            <h2 className="text-tv-cream font-black text-base leading-tight truncate">{event.title}</h2>
          </div>
          <button onClick={onClose} className="p-2 rounded-full hover:bg-tv-cream/10 text-tv-cream/60 hover:text-tv-cream ml-3 shrink-0"><X size={16}/></button>
        </div>
        <div className="p-5 space-y-4 overflow-y-auto">
          <div>
            <button onClick={() => setShowEmails(v => !v)}
              className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-tv-cream/60 border border-tv-green-deep/10 text-left">
              <div className="flex items-center gap-2">
                <Mail size={13} className="text-tv-green-deep/40 shrink-0"/>
                <span className="text-sm font-semibold text-tv-green-deep">{emailTargets.length} destinatari</span>
                <span className="text-xs text-tv-green-deep/40">({signupIds.size} selezionati + eventuali ospiti)</span>
              </div>
              <span className="text-[10px] text-tv-green-deep/40 font-bold">{showEmails ? "▲" : "▼"}</span>
            </button>
            {showEmails && (
              <div className="mt-1 max-h-32 overflow-y-auto border border-tv-green-deep/10 rounded-xl divide-y divide-tv-green-deep/5">
                {emailTargets.length === 0
                  ? <p className="text-xs text-tv-green-deep/40 p-3">Nessuna email disponibile.</p>
                  : emailTargets.map((t, i) => (
                    <div key={i} className="flex items-center gap-2 px-3 py-1.5">
                      <span className="text-xs font-medium text-tv-green-deep truncate">{t.name}</span>
                      <span className="text-[10px] text-tv-green-deep/40 truncate">{t.email}</span>
                    </div>
                  ))
                }
              </div>
            )}
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40 mb-1.5">Tipo avviso</label>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {Object.entries(NOTIFY_PRESETS).map(([key, preset]) => (
                <button key={key} onClick={() => handleTypeChange(key)}
                  className={`text-left px-3 py-2 rounded-xl border text-xs font-bold transition-all ${type === key ? "bg-tv-green-deep text-tv-cream border-tv-green-deep" : "bg-white border-tv-green-deep/15 text-tv-green-deep/60 hover:border-tv-green-deep/30 hover:bg-tv-cream/50"}`}>
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40 mb-1.5">Oggetto</label>
            <input value={subject} onChange={e => setSubject(e.target.value)}
              className="w-full text-sm border border-tv-green-deep/20 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-tv-green-deep/20"/>
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40 mb-1.5">
              Testo email <span className="normal-case font-normal text-tv-green-deep/30">— uguale per tutti i destinatari</span>
            </label>
            <textarea value={body} onChange={e => setBody(e.target.value)} rows={9}
              className="w-full text-sm border border-tv-green-deep/20 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-tv-green-deep/20 resize-none leading-relaxed font-mono"/>
            <p className="mt-1.5 text-[10px] text-tv-green-deep/35">
              <code className="bg-tv-cream/80 px-1 rounded">**testo**</code> → <strong>grassetto colorato</strong>{"  ·  "}
              <code className="bg-tv-cream/80 px-1 rounded">[Label](https://url)</code> → bottone link
            </p>
          </div>
          <div className="flex gap-2 justify-end pt-1">
            <button onClick={onClose} className="px-4 py-2 rounded-xl border border-tv-green-deep/20 text-sm text-tv-green-deep/50 hover:bg-tv-cream/60">Annulla</button>
            <button onClick={handleSend} disabled={sending || emailTargets.length === 0}
              className="px-5 py-2 rounded-xl bg-tv-green-deep text-tv-cream font-bold text-sm hover:bg-tv-green disabled:opacity-50 flex items-center gap-2">
              {sending ? <Loader2 size={14} className="animate-spin"/> : <Mail size={14}/>}
              {sending ? "Invio in corso…" : `Invia a ${emailTargets.length} destinatari`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// ─── Event signups — master-detail con tabella compatta ──────────────────────

const SignupRow = ({ readOnly = false, canPay = false, row, founderEmails, isSelected, onToggleSelect, onConfirm, onPromote, onTogglePayment, onToggleCollaboratore, onDelete, onDeleteWaitlist, onNotify, isPastEvent, token, onReload }) => {
  const [showGuests, setShowGuests] = useState(false);
  const [removingGuest, setRemovingGuest] = useState(null);
  const hasGuests = (row.ospiti || []).length > 0;
  const isFounder = row.is_member && founderEmails.has((row.email || "").toLowerCase());

  const handleRemoveGuest = async (guestIndex) => {
    if (!window.confirm("Rimuovere questo accompagnatore dalla prenotazione?")) return;
    setRemovingGuest(guestIndex);
    try {
      await axios.patch(`${API}/admin/event-signups/${row.id}/remove-guest`, { guest_index: guestIndex }, { headers: { Authorization: `Bearer ${token}` } });
      toast.success("Accompagnatore rimosso.");
      onReload();
    } catch { toast.error("Errore nella rimozione."); }
    finally { setRemovingGuest(null); }
  };

  return (
    <>
      <tr className={`group border-b border-tv-green-deep/5 transition-colors ${
        isSelected ? "bg-tv-green/5"
        : row.is_collaboratore ? "bg-violet-50 hover:bg-violet-100/70 shadow-[inset_4px_0_0_0_#a78bfa]"
        : row.is_waitlist ? "bg-sky-50/70 hover:bg-sky-50"
        : !row.confirmed ? "bg-amber-50/50 hover:bg-amber-50/80"
        : "hover:bg-tv-cream/60"
      }`}>
        <td className="py-3 pl-4 pr-2 w-8">
          {!readOnly && (
            <input type="checkbox" checked={isSelected} onChange={() => onToggleSelect(row.id)}
              className="w-4 h-4 accent-tv-green cursor-pointer" />
          )}
        </td>
        <td className="py-3 pr-3">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-tv-green-deep text-tv-cream flex items-center justify-center font-black text-xs flex-shrink-0">
              {(row.name?.[0] || "?").toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-semibold text-sm text-tv-green-deep truncate">{row.name}</span>
                {row.is_collaboratore && <span className="text-[9px] font-bold uppercase bg-violet-500 text-white px-1.5 py-0.5 rounded-full">🤝 Collaboratore</span>}
                {row.is_waitlist && <span className="text-[9px] font-bold uppercase bg-sky-100 text-sky-700 border border-sky-200 px-1.5 py-0.5 rounded-full">Lista attesa</span>}
                {isFounder && <span className="text-[9px] font-bold uppercase bg-amber-400 text-amber-950 px-1.5 py-0.5 rounded-full">Fond.</span>}
                {row.is_member && !isFounder && <span className="text-[9px] font-bold uppercase bg-tv-green text-tv-cream px-1.5 py-0.5 rounded-full">Socio</span>}
              </div>
              {row.email && <a href={`mailto:${row.email}`} className="text-[11px] text-tv-green-deep/50 hover:text-tv-bordeaux truncate block max-w-[180px]">{row.email}</a>}
              {row.phone && <span className="text-[11px] text-tv-green-deep/40">{row.phone}</span>}
            </div>
          </div>
        </td>
        <td className="py-3 pr-3 text-center w-12">
          {row.num_persone > 1 ? (
            <button onClick={() => setShowGuests(v => !v)}
              className="inline-flex items-center gap-1 text-xs font-bold bg-tv-sky/30 text-tv-green-deep px-2 py-1 rounded-full hover:bg-tv-sky/50 transition-colors">
              👥 {row.num_persone} {hasGuests && (showGuests ? <ChevronUp size={10}/> : <ChevronDown size={10}/>)}
            </button>
          ) : <span className="text-sm text-tv-green-deep/40">1</span>}
        </td>
        <td className="py-3 pr-3">
          <span className="text-xs text-tv-green-deep/70">{row.opzione_scelta || <span className="text-tv-green-deep/25">—</span>}</span>
        </td>
        <td className="py-3 pr-3">
          <div className="space-y-1">
            {row.donazione_volontaria > 0 && (
              <span className="block text-[10px] font-bold bg-tv-green/15 text-tv-green-deep px-2 py-0.5 rounded-full">💚 {row.donazione_volontaria}€</span>
            )}
            {row.metodo_pagamento ? (
              row.payment_completed
                ? <span className="block text-[10px] font-bold bg-tv-green/15 text-tv-green-deep px-2 py-0.5 rounded-full">✓ {row.metodo_pagamento}</span>
                : <span className="block text-[10px] font-bold bg-tv-orange/20 text-tv-bordeaux px-2 py-0.5 rounded-full">⏳ {row.metodo_pagamento}</span>
            ) : <span className="text-tv-green-deep/25 text-xs">—</span>}
          </div>
        </td>
        <td className="py-3 pr-3 w-8 text-center">
          {row.confirmed
            ? <span title="Confermato" className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-tv-green/20 text-tv-green-deep text-xs font-bold">✓</span>
            : row.is_waitlist
            ? <span title="Lista di attesa" className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-tv-sky/20 text-tv-sky text-xs">⏳</span>
            : <span title="In attesa" className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-tv-orange/15 text-tv-bordeaux text-xs">⏳</span>}
        </td>
        <td className="py-3 pr-4 text-right">
          {(!readOnly || canPay) && (
          <div className="flex items-center justify-end gap-1 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 sm:transition-opacity">
            {!readOnly && <button onClick={() => onToggleCollaboratore(row)}
              title={row.is_collaboratore ? "Togli da collaboratori" : "Segna come collaboratore"}
              aria-pressed={!!row.is_collaboratore}
              className={`p-1.5 rounded-lg transition-colors text-xs ${
                row.is_collaboratore
                  ? "bg-violet-500 text-white hover:bg-violet-600"
                  : "bg-violet-100 text-violet-700 hover:bg-violet-500 hover:text-white"
              }`}>
              🤝
            </button>}
            {!readOnly && row.is_waitlist && !isPastEvent && (
              <button onClick={() => onPromote && onPromote(row)} title="Promuovi dalla lista di attesa"
                className="p-1.5 rounded-lg bg-tv-sky/20 text-tv-sky hover:bg-tv-sky hover:text-tv-cream transition-colors text-[10px] font-bold px-2">
                Promuovi
              </button>
            )}
            {!readOnly && !row.confirmed && !row.is_waitlist && !isPastEvent && (
              <button onClick={() => onConfirm(row)} title="Conferma"
                className="p-1.5 rounded-lg bg-tv-orange/20 text-tv-orange hover:bg-tv-orange hover:text-tv-cream transition-colors">
                <UserCheck size={13}/>
              </button>
            )}
            {row.metodo_pagamento && !row.payment_completed && (
              <button onClick={() => onTogglePayment(row)} title="Segna pagato"
                className="p-1.5 rounded-lg bg-tv-green/20 text-tv-green-deep hover:bg-tv-green hover:text-tv-cream transition-colors text-xs">
                💸
              </button>
            )}
            {row.metodo_pagamento && row.payment_completed && (
              <button onClick={() => onTogglePayment(row)} title="Annulla pagamento"
                className="p-1.5 rounded-lg bg-tv-green-deep/10 text-tv-green-deep/50 hover:bg-tv-bordeaux/20 hover:text-tv-bordeaux transition-colors text-xs">
                ↩
              </button>
            )}
            {!readOnly && row.email && (
              <button onClick={() => onNotify(row)} title="Invia notifica email"
                className="p-1.5 rounded-lg bg-tv-sky/20 text-tv-sky hover:bg-tv-sky hover:text-tv-cream transition-colors">
                <Mail size={13}/>
              </button>
            )}
            {!readOnly && <button onClick={() => row.is_waitlist ? (onDeleteWaitlist && onDeleteWaitlist(row)) : onDelete(row.id)} title={row.is_waitlist ? "Rimuovi da lista attesa" : "Elimina"}
              className="p-1.5 rounded-lg bg-tv-bordeaux/10 text-tv-bordeaux hover:bg-tv-bordeaux hover:text-tv-cream transition-colors">
              <Trash2 size={13}/>
            </button>}
          </div>
          )}
        </td>
      </tr>
      {showGuests && hasGuests && row.ospiti.map((g, i) => (
        <tr key={i} className="bg-tv-cream/50 border-b border-tv-green-deep/5">
          <td className="pl-4 pr-2"/>
          <td className="py-2 pr-4">
            <div className="flex items-center gap-2 pl-8">
              <div className="w-6 h-6 rounded-md bg-tv-green-deep/15 text-tv-green-deep flex items-center justify-center font-bold text-[10px]">
                {(g.nome?.[0] || "?").toUpperCase()}
              </div>
              <div>
                <span className="text-xs text-tv-green-deep/70">{g.nome} {g.cognome}</span>
                {g.email && <div className="text-[11px] text-tv-green-deep/40">{g.email}</div>}
              </div>
            </div>
          </td>
          <td className="py-2 pr-4 hidden md:table-cell">
            <span className="text-xs text-tv-green-deep/50">{g.phone || "—"}</span>
          </td>
          <td className="py-2 pr-4 text-center">
            <span className="text-[11px] text-tv-green-deep/35">—</span>
          </td>
          <td className="py-2 pr-4">
            <span className="text-xs text-tv-green-deep/60">{g.opzione_scelta || <span className="text-tv-green-deep/25">—</span>}</span>
          </td>
          <td colSpan={2} className="py-2 pr-4 text-[11px] text-tv-green-deep/35">accompagnatore</td>
          <td className="py-2 pr-4 text-right">
            {!readOnly && (
            <button
              onClick={() => handleRemoveGuest(i)}
              disabled={removingGuest === i}
              title="Rimuovi accompagnatore"
              className="p-1.5 rounded-lg bg-tv-bordeaux/10 text-tv-bordeaux hover:bg-tv-bordeaux hover:text-white transition-colors disabled:opacity-40"
            >
              <Trash2 size={12}/>
            </button>
            )}
          </td>
        </tr>
      ))}
    </>
  );
};

const EventSignupsManager = ({ readOnly = false, canPay = false, signups, members, events, onConfirm, onPromote, onDelete, onDeleteWaitlist, onTogglePayment, token, onReload }) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState("all");
  const [reminderLoading, setReminderLoading] = useState(null);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [bulkLoading, setBulkLoading] = useState(false);
  const [notifyTarget, setNotifyTarget] = useState(null);
  const [bulkNotifyOpen, setBulkNotifyOpen] = useState(false);
  const [printOpen, setPrintOpen] = useState(false);
  const [spotsEdit, setSpotsEdit] = useState(null);

  const eventById = useMemo(() => {
    const map = {};
    (events || []).forEach(ev => { map[ev.id] = ev; });
    return map;
  }, [events]);

  const groups = useMemo(() => {
    const map = {};
    (signups || []).forEach(s => {
      const evId = s.event_id;
      if (!evId || !eventById[evId]) return;
      if (!map[evId]) map[evId] = { ev: eventById[evId], items: [] };
      map[evId].items.push(s);
    });
    return Object.values(map).sort((a, b) => {
      const pa = isPast(a.ev.date), pb = isPast(b.ev.date);
      if (pa !== pb) return pa ? 1 : -1;
      return new Date(b.ev.date) - new Date(a.ev.date);
    });
  }, [signups, eventById]);

  const [selectedEventId, setSelectedEventId] = useState(null);

  useEffect(() => {
    setSelectedEventId(prev => {
      if (prev && groups.find(g => g.ev.id === prev)) return prev;
      return groups[0]?.ev.id ?? null;
    });
  }, [groups]);

  const selectedGroup = groups.find(g => g.ev.id === selectedEventId) ?? null;
  const isPastEvent = selectedGroup ? isPast(selectedGroup.ev.date) : false;

  const founderEmails = useMemo(() =>
    new Set((members || []).filter(m => m.is_fondatore).map(m => (m.email || "").toLowerCase())),
    [members]
  );

  const filteredItems = useMemo(() => {
    if (!selectedGroup) return [];
    // Per eventi conclusi: mostra solo i confermati
    const base = isPastEvent
      ? selectedGroup.items.filter(r => r.confirmed)
      : selectedGroup.items;
    const afterFilter = activeFilter === "pending"
      ? base.filter(r => !r.confirmed && !r.is_waitlist)
      : activeFilter === "confirmed"
      ? base.filter(r => r.confirmed)
      : activeFilter === "waitlist"
      ? base.filter(r => r.is_waitlist)
      : base;
    const q = searchQuery.trim().toLowerCase();
    const result = q
      ? afterFilter.filter(s => corrisponde(q, s.name, s.email))
      : afterFilter;
    return [...result].sort((a, b) => {
      // i collaboratori stanno sempre in cima: sono le persone a cui chiedere aiuto
      if (!!a.is_collaboratore !== !!b.is_collaboratore) return a.is_collaboratore ? -1 : 1;
      if (a.confirmed !== b.confirmed) return a.confirmed ? 1 : -1;
      return new Date(b.created_at || 0) - new Date(a.created_at || 0);
    });
  }, [selectedGroup, isPastEvent, activeFilter, searchQuery]);

  const toggleSelect = (id) => setSelectedIds(prev => {
    const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next;
  });

  const toggleCollaboratore = async (row) => {
    const newValue = !row.is_collaboratore;
    try {
      await axios.patch(`${API}/admin/event-signups/${row.id}/collaboratore`, { is_collaboratore: newValue }, { headers: { Authorization: `Bearer ${token}` } });
      toast.success(newValue ? `${row.name} è tra i collaboratori.` : `${row.name} non è più tra i collaboratori.`);
      if (typeof onReload === "function") onReload();
    } catch { toast.error("Errore nell'aggiornamento."); }
  };

  const selectAll = () => setSelectedIds(new Set(filteredItems.filter(r => !r.is_waitlist && !r.confirmed).map(r => r.id)));

  const exportGroup = (group) => {
    const rows = group.items.flatMap(s => {
      const main = {
        "Nome": s.name, "Email": s.email, "Telefono": s.phone || "",
        "N. Persone": s.num_persone || 1, "Opzione": s.opzione_scelta || "",
        "Donazione (€)": s.donazione_volontaria || "",
        "Pagamento": s.metodo_pagamento || "", "Pagato": s.payment_completed ? "Sì" : "No",
        "Confermato": s.confirmed ? "Sì" : "No", "Collaboratore": s.is_collaboratore ? "Sì" : "", "Note": s.message || "",
      };
      const guests = (s.ospiti || []).map(g => ({
        "Nome": `${g.nome} ${g.cognome}`, "Email": g.email || "", "Telefono": g.phone || "",
        "N. Persone": "(ospite)", "Opzione": "", "Donazione (€)": "", "Pagamento": "",
        "Pagato": "", "Confermato": "", "Collaboratore": "", "Note": "",
      }));
      return [main, ...guests];
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Partecipanti");
    const fname = group.ev.title.replace(/[^a-zA-Z0-9àèìòùÀÈÌÒÙ\s]/g, "").trim().replace(/\s+/g, "_");
    XLSX.writeFile(wb, `${fname}_partecipanti.xlsx`);
    toast.success(`Export "${group.ev.title}" scaricato!`);
  };

  const sendReminder = async (eventId, eventTitle) => {
    const confirmed = (signups || []).filter(s => s.event_id === eventId && s.confirmed).length;
    if (confirmed === 0) { toast.error("Nessun iscritto confermato per questo evento."); return; }
    if (!window.confirm(`Inviare email reminder a ${confirmed} iscritti confermati di "${eventTitle}"?`)) return;
    setReminderLoading(eventId);
    try {
      const res = await axios.post(`${API}/admin/events/${eventId}/send-reminder`, {}, { headers: { Authorization: `Bearer ${token}` } });
      toast.success(`Reminder inviato a ${res.data.sent} persone!`);
    } catch {
      toast.error("Errore nell'invio del reminder.");
    } finally {
      setReminderLoading(null);
    }
  };

  const bulkConfirm = async () => {
    if (selectedIds.size === 0) return;
    if (!window.confirm(`Confermare ${selectedIds.size} iscrizioni selezionate?`)) return;
    setBulkLoading(true);
    try {
      const res = await axios.post(
        `${API}/admin/event-signups/bulk-confirm`,
        { signup_ids: [...selectedIds] },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      toast.success(`${res.data.confirmed} iscrizioni confermate!`);
      setSelectedIds(new Set());
      if (typeof onReload === "function") onReload();
    } catch {
      toast.error("Errore nella conferma multipla.");
    } finally {
      setBulkLoading(false);
    }
  };

  const saveSpots = async (evId) => {
    const n = Number(spotsEdit);
    if (isNaN(n) || n < 0) return;
    try {
      await axios.put(`${API}/admin/events/${evId}`, { max_participants: n }, { headers: { Authorization: `Bearer ${token}` } });
      toast.success("Posti massimi aggiornati!");
      setSpotsEdit(null);
      if (typeof onReload === "function") onReload();
    } catch { toast.error("Errore nell'aggiornamento."); }
  };

  if (!signups || signups.length === 0 || groups.length === 0) {
    return (
      <div className="rounded-[2rem] p-10 bg-white border border-tv-green-deep/10 text-center text-tv-green-deep/60">
        Ancora nessuna richiesta evento.
      </div>
    );
  }

  return (
    <div className="rounded-[2rem] border border-tv-green-deep/10 bg-white overflow-hidden">

      {/* Mobile: dropdown evento */}
      <div className="block md:hidden px-4 py-3 border-b border-tv-green-deep/10 bg-tv-cream/40">
        <label className="text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40 block mb-1.5">
          {groups.length} {groups.length === 1 ? "evento" : "eventi"}
        </label>
        <select
          value={selectedEventId || ""}
          onChange={e => { setSelectedEventId(e.target.value); setSearchQuery(""); setSelectedIds(new Set()); setActiveFilter("all"); }}
          className="w-full px-3 py-2.5 rounded-xl bg-white border border-tv-green-deep/15 text-sm text-tv-green-deep outline-none focus:border-tv-green"
        >
          {(() => {
            const upcoming = groups.filter(({ ev }) => !isPast(ev.date));
            const past = groups.filter(({ ev }) => isPast(ev.date));
            const renderOpt = ({ ev, items }) => {
              const conf = items.filter(r => r.confirmed).reduce((s, r) => s + (r.num_persone || 1), 0);
              const tot = items.reduce((s, r) => s + (r.num_persone || 1), 0);
              return <option key={ev.id} value={ev.id}>{ev.title} — {conf}/{tot} conf.</option>;
            };
            return (
              <>
                {upcoming.length > 0 && <optgroup label="Prossimi eventi">{upcoming.map(renderOpt)}</optgroup>}
                {past.length > 0 && <optgroup label="Conclusi">{past.map(renderOpt)}</optgroup>}
              </>
            );
          })()}
        </select>
      </div>

      {/* ── Colonna destra: dettaglio ── */}
      <div className="md:flex md:h-[calc(100vh-200px)] md:min-h-[600px] md:overflow-hidden">
      {/* Sidebar verticale: lista eventi (solo desktop) */}
      <div className="hidden md:flex flex-shrink-0 w-60 xl:w-64 border-r border-tv-green-deep/10 bg-tv-cream/40 flex-col overflow-y-auto">
        <div className="px-4 py-3 border-b border-tv-green-deep/10 flex-shrink-0">
          <p className="text-[10px] font-bold uppercase tracking-widest text-tv-green-deep/40">
            {groups.length} {groups.length === 1 ? "evento" : "eventi"}
          </p>
        </div>
        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {(() => {
            const upcoming = groups.filter(({ ev }) => !isPast(ev.date));
            const past = groups.filter(({ ev }) => isPast(ev.date));
            const renderBtn = ({ ev, items }) => {
              const totalPeople = items.reduce((s, r) => s + (r.num_persone || 1), 0);
              const confirmedPpl = items.filter(r => r.confirmed).reduce((s, r) => s + (r.num_persone || 1), 0);
              const isPastEv = isPast(ev.date);
              const isSelected = selectedEventId === ev.id;
              const pct = totalPeople > 0 ? Math.round((confirmedPpl / totalPeople) * 100) : 0;
              return (
                <button
                  key={ev.id}
                  onClick={() => { setSelectedEventId(ev.id); setSearchQuery(""); setSelectedIds(new Set()); setActiveFilter("all"); setSpotsEdit(null); }}
                  className={`w-full text-left px-3 py-3 rounded-xl transition-all ${
                    isSelected
                      ? isPastEv ? "bg-gray-400/70 shadow-md" : "bg-tv-green-deep shadow-md"
                      : isPastEv ? "hover:bg-gray-200/60 opacity-60 hover:opacity-80" : "hover:bg-tv-green-deep/6"
                  }`}
                >
                  <div className={`font-semibold text-sm leading-snug mb-0.5 line-clamp-2 ${isSelected ? "text-white" : isPastEv ? "text-gray-400" : "text-tv-green-deep"}`}>{ev.title}</div>
                  <div className={`text-[10px] mb-2 truncate ${isSelected ? "text-white/60" : isPastEv ? "text-gray-400/70" : "text-tv-green-deep/45"}`}>{fmtDay(ev.date)}{isPastEv ? " · concluso" : ""}</div>
                  <div className={`h-1 rounded-full mb-1.5 ${isSelected ? "bg-white/20" : isPastEv ? "bg-gray-300/50" : "bg-tv-green-deep/10"}`}>
                    <div className={`h-1 rounded-full transition-all ${isPastEv ? (isSelected ? "bg-white/50" : "bg-gray-400/60") : pct === 100 ? "bg-tv-green" : isSelected ? "bg-tv-orange/80" : "bg-tv-orange"}`} style={{ width: `${pct}%` }}/>
                  </div>
                  <div className="flex items-center justify-between gap-1">
                    <div className={`text-[10px] font-bold ${isSelected ? "text-white/60" : isPastEv ? "text-gray-400/70" : "text-tv-green-deep/45"}`}>{confirmedPpl}/{totalPeople} conf.</div>
                    {!isPastEv && (
                      <div className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                        ev.spots <= 0 ? (isSelected ? "bg-white/20 text-white/70" : "bg-tv-bordeaux/15 text-tv-bordeaux")
                        : ev.spots <= 5 ? (isSelected ? "bg-tv-orange/40 text-white" : "bg-tv-orange/20 text-tv-orange")
                        : (isSelected ? "bg-white/15 text-white/60" : "bg-tv-green-deep/8 text-tv-green-deep/50")
                      }`}>
                        {ev.spots <= 0 ? "esauriti" : `${ev.spots} liberi`}
                      </div>
                    )}
                  </div>
                </button>
              );
            };
            return (
              <>
                {upcoming.map(renderBtn)}
                {past.length > 0 && upcoming.length > 0 && (
                  <div className="px-3 pt-3 pb-1">
                    <p className="text-[9px] font-bold uppercase tracking-widest text-tv-green-deep/30 border-t border-tv-green-deep/10 pt-2">Conclusi</p>
                  </div>
                )}
                {past.map(renderBtn)}
              </>
            );
          })()}
        </div>
      </div>
      <div className="md:flex-1 md:min-w-0 md:flex md:flex-col md:overflow-hidden">
        {selectedGroup ? (() => {
          const allItems = selectedGroup.items;
          const allItemsNotWaitlist = allItems.filter(r => !r.is_waitlist);
          const waitlistItems = allItems.filter(r => r.is_waitlist);
          const waitlistPpl = waitlistItems.length;
          const totalPeople = allItemsNotWaitlist.reduce((s, r) => s + (r.num_persone || 1), 0);
          const confirmedPpl = allItemsNotWaitlist.filter(r => r.confirmed).reduce((s, r) => s + (r.num_persone || 1), 0);
          const pendingPpl = totalPeople - confirmedPpl;
          const paidCount = allItemsNotWaitlist.filter(r => r.payment_completed).length;
          const unpaidCount = allItemsNotWaitlist.filter(r => r.metodo_pagamento && !r.payment_completed).length;
          const pendingCount = allItemsNotWaitlist.filter(r => !r.confirmed).length;
          const collaboratori = allItems.filter(r => r.is_collaboratore);
          return (
            <>
              {/* Header */}
              <div className="px-4 md:px-6 py-4 border-b border-tv-green-deep/10 flex-shrink-0">
                <div className="flex items-start gap-2 mb-3">
                  <div className="flex-1 min-w-0">
                    <h2 className="font-display font-black text-lg text-tv-green-deep leading-tight">{selectedGroup.ev.title}</h2>
                    <p className="text-xs text-tv-green-deep/45 mt-0.5">
                      {fmtDay(selectedGroup.ev.date)}{selectedGroup.ev.time ? ` · ${selectedGroup.ev.time}` : ""}{selectedGroup.ev.location ? ` · ${selectedGroup.ev.location}` : ""}
                      {isPastEvent && <span className="ml-2 px-1.5 py-0.5 bg-tv-green-deep/10 text-tv-green-deep/50 rounded text-[10px] font-bold uppercase">Concluso</span>}
                    </p>
                  </div>
                  <button onClick={() => exportGroup(selectedGroup)} title="Esporta XLSX"
                    className="p-2 rounded-xl hover:bg-tv-sky/20 text-tv-green-deep/40 hover:text-tv-green-deep transition-colors flex-shrink-0">
                    <Download size={15}/>
                  </button>
                  <button onClick={() => setPrintOpen(true)} title="Stampa elenco partecipanti" aria-label="Stampa elenco partecipanti"
                    className="p-2 rounded-xl hover:bg-tv-green/15 text-tv-green-deep/40 hover:text-tv-green-deep transition-colors flex-shrink-0">
                    <Printer size={15}/>
                  </button>
                  {!isPastEvent && !readOnly && (
                    <button onClick={() => sendReminder(selectedGroup.ev.id, selectedGroup.ev.title)}
                      disabled={reminderLoading === selectedGroup.ev.id} title="Invia reminder ai confermati"
                      className="p-2 rounded-xl hover:bg-tv-orange/20 text-tv-green-deep/40 hover:text-tv-orange transition-colors flex-shrink-0 disabled:opacity-40">
                      {reminderLoading === selectedGroup.ev.id ? <Loader2 size={15} className="animate-spin"/> : <Mail size={15}/>}
                    </button>
                  )}
                </div>
                {collaboratori.length > 0 && (
                  <div className="mb-2 flex items-start gap-2 rounded-xl bg-violet-50 border border-violet-200 px-3 py-2 text-xs text-violet-900">
                    <span>🤝</span>
                    <span>
                      <span className="font-bold">{collaboratori.length === 1 ? "Collaboratore" : `${collaboratori.length} collaboratori`}:</span>{" "}
                      {collaboratori.map(r => r.name).join(", ")}
                    </span>
                  </div>
                )}
                {/* Mobile: stats grid 2x2 */}
                <div className="grid grid-cols-2 gap-2 mt-2 md:hidden">
                  {[
                    { label: "Persone", value: totalPeople, cls: "text-tv-green-deep", bg: "bg-tv-sky/20" },
                    { label: "Confermati", value: confirmedPpl, cls: "text-tv-green-deep", bg: "bg-tv-green/15" },
                    ...(!isPastEvent && pendingPpl > 0 ? [{ label: "In attesa", value: pendingPpl, cls: "text-tv-bordeaux", bg: "bg-tv-orange/15" }] : []),
                    ...(paidCount > 0 ? [{ label: "Pagati", value: paidCount, cls: "text-tv-green-deep", bg: "bg-tv-mint/20" }] : []),
                  ].map(({ label, value, cls, bg }) => (
                    <div key={label} className={`${bg} rounded-xl px-3 py-2 text-center`}>
                      <div className={`font-black text-xl ${cls}`}>{value}</div>
                      <div className="text-[10px] text-tv-green-deep/40 uppercase tracking-wider">{label}</div>
                    </div>
                  ))}
                </div>
                {/* Desktop: chips */}
                <div className="hidden md:flex items-center gap-2 flex-wrap mt-2">
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-tv-sky/30 text-tv-green-deep px-2.5 py-1 rounded-full">
                    👥 {totalPeople} {totalPeople === 1 ? "persona" : "persone"}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-tv-green/20 text-tv-green-deep px-2.5 py-1 rounded-full">
                    ✓ {confirmedPpl} confermati
                  </span>
                  {!isPastEvent && pendingPpl > 0 && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-tv-orange/20 text-tv-bordeaux px-2.5 py-1 rounded-full">
                      ⏳ {pendingPpl} in attesa
                    </span>
                  )}
                  {!isPastEvent && waitlistPpl > 0 && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-tv-sky/20 text-tv-sky px-2.5 py-1 rounded-full">
                      ⏳ {waitlistPpl} lista attesa
                    </span>
                  )}
                  {paidCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-tv-mint/50 text-tv-green-deep px-2.5 py-1 rounded-full">
                      💸 {paidCount} pagati
                    </span>
                  )}
                  {unpaidCount > 0 && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-tv-orange/10 text-tv-bordeaux px-2.5 py-1 rounded-full">
                      ⚠️ {unpaidCount} da incassare
                    </span>
                  )}
                  {spotsEdit !== null ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold bg-tv-sky/30 text-tv-green-deep px-2 py-1 rounded-full">
                      🎟️ max
                      <input type="number" value={spotsEdit} min={confirmedPpl}
                        onChange={e => setSpotsEdit(e.target.value)}
                        onKeyDown={e => { if (e.key === "Enter") saveSpots(selectedGroup.ev.id); if (e.key === "Escape") setSpotsEdit(null); }}
                        className="w-12 text-center bg-white rounded px-1 outline-none border border-tv-green-deep/20 text-[11px]"
                        autoFocus />
                      <button onClick={() => saveSpots(selectedGroup.ev.id)} className="text-tv-green hover:text-tv-green-deep font-black">✓</button>
                      <button onClick={() => setSpotsEdit(null)} className="text-tv-green-deep/40 hover:text-tv-green-deep">✕</button>
                    </span>
                  ) : (
                    <button disabled={readOnly} onClick={() => setSpotsEdit(selectedGroup.ev.max_participants ?? (selectedGroup.ev.spots + confirmedPpl))}
                      className="inline-flex items-center gap-1 text-[11px] font-bold bg-tv-sky/30 text-tv-green-deep px-2.5 py-1 rounded-full hover:bg-tv-sky/50 transition-colors">
                      🎟️ {selectedGroup.ev.max_participants ?? (selectedGroup.ev.spots + confirmedPpl)} max
                    </button>
                  )}
                </div>
              </div>

              {/* Toolbar: filtri + search + bulk */}
              <div className="px-3 md:px-6 py-3 border-b border-tv-green-deep/10 md:flex-shrink-0 flex flex-col md:flex-row md:flex-wrap md:items-center gap-2 md:gap-3">
                {/* Mobile: filter select */}
                <div className="flex gap-2 md:hidden">
                  <select value={activeFilter} onChange={e => setActiveFilter(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-xl bg-tv-cream border border-tv-green-deep/15 text-sm text-tv-green-deep outline-none">
                    <option value="all">Tutti ({isPastEvent ? confirmedPpl : totalPeople})</option>
                    {!isPastEvent && <option value="pending">In attesa ({pendingPpl})</option>}
                    <option value="confirmed">Confermati ({confirmedPpl})</option>
                    {!isPastEvent && waitlistPpl > 0 && <option value="waitlist">Lista attesa ({waitlistPpl})</option>}
                  </select>
                  <div className="relative flex-1">
                    <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-tv-green-deep/35 pointer-events-none"/>
                    <input type="text" placeholder="Cerca…" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                      className="w-full pl-8 pr-3 py-2 rounded-xl bg-tv-cream border border-tv-green-deep/15 focus:border-tv-green outline-none text-sm text-tv-green-deep"/>
                  </div>
                </div>
                {/* Desktop: filter pills */}
                <div className="hidden md:block overflow-x-auto no-scrollbar">
                  <div className="flex items-center gap-1 bg-tv-cream rounded-xl p-1 w-max">
                    {[
                      { key: "all", label: `Tutti (${isPastEvent ? confirmedPpl : totalPeople})` },
                      ...(!isPastEvent ? [{ key: "pending", label: `In attesa (${pendingPpl})` }] : []),
                      { key: "confirmed", label: `Confermati (${confirmedPpl})` },
                      ...(!isPastEvent && waitlistPpl > 0 ? [{ key: "waitlist", label: `Lista attesa (${waitlistPpl})` }] : []),
                    ].map(f => (
                      <button key={f.key} onClick={() => setActiveFilter(f.key)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                          activeFilter === f.key ? "bg-tv-green-deep text-tv-cream shadow-sm" : "text-tv-green-deep/50 hover:text-tv-green-deep"
                        }`}>{f.label}</button>
                    ))}
                  </div>
                </div>
                <div className="relative flex-1 min-w-0 hidden md:block">
                  <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-tv-green-deep/35 pointer-events-none"/>
                  <input type="text" placeholder="Cerca nome o email…" value={searchQuery} onChange={e => setSearchQuery(e.target.value)}
                    className="w-full pl-8 pr-4 py-1.5 rounded-xl bg-tv-cream border border-tv-green-deep/15 focus:border-tv-green outline-none text-xs text-tv-green-deep"/>
                </div>
                {selectedIds.size > 0 && !readOnly ? (
                  <div className="flex items-center gap-2 bg-tv-green/10 border border-tv-green/25 rounded-xl px-3 py-1.5">
                    <span className="text-xs font-bold text-tv-green-deep">{selectedIds.size} sel.</span>
                    <button onClick={() => setSelectedIds(new Set())} className="text-[10px] text-tv-green-deep/50 hover:text-tv-bordeaux font-bold">✕</button>
                    <button onClick={bulkConfirm} disabled={bulkLoading}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-tv-green text-tv-cream font-bold text-[11px] hover:bg-tv-green-deep disabled:opacity-50">
                      {bulkLoading ? <Loader2 size={11} className="animate-spin"/> : <UserCheck size={11}/>} Conferma
                    </button>
                    <button onClick={() => setBulkNotifyOpen(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-tv-sky/80 text-tv-cream font-bold text-[11px] hover:bg-tv-sky">
                      <Mail size={11}/> Notifica
                    </button>
                  </div>
                ) : null}
              </div>

              {/* Tabella */}
              <div className="flex-1 min-w-0 overflow-y-auto">
                {filteredItems.length === 0 ? (
                  <div className="text-center text-tv-green-deep/35 py-16 text-sm">
                    {searchQuery ? "Nessun risultato per la ricerca." : isPastEvent ? "Nessun partecipante confermato per questo evento." : "Nessuna iscrizione."}
                  </div>
                ) : (
                  <>
                    {/* Desktop: tabella */}
                    <div className="hidden md:block">
                      <table className="w-full">
                        <thead className="sticky top-0 bg-tv-cream/95 backdrop-blur-sm z-10">
                          <tr className="text-left border-b border-tv-green-deep/10">
                            <th className="py-2.5 pl-4 pr-2 w-8">
                              {!readOnly && <input type="checkbox"
                                checked={filteredItems.length > 0 && filteredItems.every(r=>selectedIds.has(r.id))}
                                onChange={() => {
                                  if (filteredItems.every(r=>selectedIds.has(r.id))) setSelectedIds(new Set());
                                  else setSelectedIds(new Set(filteredItems.map(r=>r.id)));
                                }}
                                className="w-4 h-4 accent-tv-green cursor-pointer"
                              />}
                            </th>
                            <th className="py-2.5 pr-3 text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40">Partecipante</th>
                            <th className="py-2.5 pr-3 text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40 text-center w-12">N.</th>
                            <th className="py-2.5 pr-3 text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40">Opzione</th>
                            <th className="py-2.5 pr-3 text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40">Pagamento</th>
                            <th className="py-2.5 pr-3 text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40 w-8 text-center">Stato</th>
                            <th className="py-2.5 pr-3 w-24"/>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredItems.map(row => (
                            <SignupRow
                              readOnly={readOnly}
                              canPay={canPay}
                              key={row.id}
                              row={row}
                              founderEmails={founderEmails}
                              isSelected={selectedIds.has(row.id)}
                              onToggleSelect={toggleSelect}
                              onConfirm={onConfirm}
                              onPromote={onPromote}
                              onTogglePayment={onTogglePayment}
                              onToggleCollaboratore={toggleCollaboratore}
                              onDelete={onDelete}
                              onDeleteWaitlist={onDeleteWaitlist}
                              onNotify={(row) => setNotifyTarget({ signup: row, event: selectedGroup.ev })}
                              isPastEvent={isPastEvent}
                              token={token}
                              onReload={onReload}
                            />
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Mobile: card list */}
                    <div className="block md:hidden space-y-2 p-3 overflow-x-hidden">
                      {filteredItems.map(row => {
                        const isFounder = row.is_member && founderEmails.has((row.email || "").toLowerCase());
                        return (
                          <div key={row.id} className={`rounded-2xl border p-4 ${
                            selectedIds.has(row.id) ? "border-tv-green/50 bg-tv-green/5"
                            : row.is_collaboratore ? "bg-violet-50 border-violet-300 border-l-4 border-l-violet-400"
                            : row.is_waitlist ? "bg-sky-50/80 border-sky-200"
                            : row.confirmed ? "bg-white border-tv-green-deep/10"
                            : "bg-amber-50/60 border-tv-orange/20"
                          }`}>
                            {/* Top: nome + stato */}
                            <div className="flex items-start justify-between gap-2 mb-2">
                              <div className="flex items-center gap-2 min-w-0">
                                {!isPastEvent && !readOnly && (
                                  <input type="checkbox" checked={selectedIds.has(row.id)} onChange={() => toggleSelect(row.id)}
                                    className="w-4 h-4 accent-tv-green cursor-pointer shrink-0"/>
                                )}
                                <div className="w-9 h-9 rounded-xl bg-tv-green-deep text-tv-cream flex items-center justify-center font-black text-sm shrink-0">
                                  {(row.name?.[0] || "?").toUpperCase()}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="font-semibold text-sm text-tv-green-deep">{row.name}</span>
                                    {row.is_collaboratore && <span className="text-[9px] font-bold uppercase bg-violet-500 text-white px-1.5 py-0.5 rounded-full">🤝 Collaboratore</span>}
                                    {isFounder &&<span className="text-[9px] font-bold uppercase bg-amber-400 text-amber-950 px-1.5 py-0.5 rounded-full">Fondatore</span>}
                                    {row.is_member && !isFounder && <span className="text-[9px] font-bold uppercase bg-tv-green text-tv-cream px-1.5 py-0.5 rounded-full">Socio</span>}
                                  </div>
                                  <div className="flex items-center gap-2 text-[11px] text-tv-green-deep/50 mt-0.5">
                                    <span>👥 {row.num_persone || 1}</span>
                                    {row.opzione_scelta && <span className="truncate">{row.opzione_scelta}</span>}
                                  </div>
                                </div>
                              </div>
                              <div className="shrink-0">
                                {row.confirmed
                                  ? <span className="text-[10px] font-bold bg-tv-green/20 text-tv-green-deep px-2 py-0.5 rounded-full whitespace-nowrap">✓ Conf.</span>
                                  : row.is_waitlist
                                  ? <span className="text-[10px] font-bold bg-tv-sky/20 text-tv-sky px-2 py-0.5 rounded-full whitespace-nowrap">⏳ Lista att.</span>
                                  : <span className="text-[10px] font-bold bg-tv-orange/15 text-tv-bordeaux px-2 py-0.5 rounded-full whitespace-nowrap">⏳ Attesa</span>}
                              </div>
                            </div>
                            {/* Info secondarie */}
                            <div className="text-xs text-tv-green-deep/55 space-y-1 mb-3">
                              {row.email && <a href={`mailto:${row.email}`} className="flex items-center gap-1.5 hover:text-tv-bordeaux min-w-0"><Mail size={11} className="shrink-0"/><span className="truncate">{row.email}</span></a>}
                              {row.phone && <div>📞 {row.phone}</div>}
                              {row.message && <p className="italic text-tv-green-deep/40">"{row.message}"</p>}
                              {(row.ospiti || []).length > 0 && (
                                <div className="space-y-0.5">
                                  {row.ospiti.map((g, i) => (
                                    <div key={i} className="flex items-center gap-1.5">
                                      <div className="w-4 h-4 rounded bg-tv-green-deep/10 text-tv-green-deep flex items-center justify-center text-[9px] font-bold shrink-0">
                                        {(g.nome?.[0] || "?").toUpperCase()}
                                      </div>
                                      <span>{g.nome} {g.cognome}</span>
                                    </div>
                                  ))}
                                </div>
                              )}
                              {(row.metodo_pagamento || row.donazione_volontaria > 0) && (
                                <div className="flex flex-wrap gap-1 mt-1">
                                  {row.donazione_volontaria > 0 && <span className="text-[10px] font-bold bg-tv-green/15 text-tv-green-deep px-2 py-0.5 rounded-full">💚 {row.donazione_volontaria}€</span>}
                                  {row.metodo_pagamento && (row.payment_completed
                                    ? <span className="text-[10px] font-bold bg-tv-green/15 text-tv-green-deep px-2 py-0.5 rounded-full">✓ {row.metodo_pagamento}</span>
                                    : <span className="text-[10px] font-bold bg-tv-orange/20 text-tv-bordeaux px-2 py-0.5 rounded-full">⏳ {row.metodo_pagamento}</span>
                                  )}
                                </div>
                              )}
                            </div>
                            {/* Azioni */}
                            {(!readOnly || canPay) && (
                            <div className="flex items-center gap-1.5 flex-wrap pt-2.5 border-t border-tv-green-deep/8">
                              {!readOnly && <button onClick={() => toggleCollaboratore(row)} aria-pressed={!!row.is_collaboratore}
                                className={`flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-full transition-colors ${
                                  row.is_collaboratore
                                    ? "bg-violet-500 text-white hover:bg-violet-600"
                                    : "bg-violet-100 text-violet-700 hover:bg-violet-500 hover:text-white"
                                }`}>
                                🤝 {row.is_collaboratore ? "Collaboratore" : "Collab."}
                              </button>}
                              {!readOnly && row.is_waitlist && !isPastEvent && (
                                <button onClick={() => onPromote && onPromote(row)}
                                  className="flex items-center gap-1 px-2.5 py-1.5 bg-tv-sky/20 text-tv-sky text-[11px] font-bold rounded-full hover:bg-tv-sky hover:text-tv-cream transition-colors">
                                  ⬆ Promuovi
                                </button>
                              )}
                              {!readOnly && !row.confirmed && !row.is_waitlist && !isPastEvent && (
                                <button onClick={() => onConfirm(row)}
                                  className="flex items-center gap-1 px-2.5 py-1.5 bg-tv-orange/20 text-tv-orange text-[11px] font-bold rounded-full hover:bg-tv-orange hover:text-tv-cream transition-colors">
                                  <UserCheck size={11}/> Conferma
                                </button>
                              )}
                              {row.metodo_pagamento && !row.payment_completed && (
                                <button onClick={() => onTogglePayment(row)}
                                  className="flex items-center gap-1 px-2.5 py-1.5 bg-tv-green/20 text-tv-green-deep text-[11px] font-bold rounded-full hover:bg-tv-green hover:text-tv-cream transition-colors">
                                  💸 Pagamento
                                </button>
                              )}
                              {row.metodo_pagamento && row.payment_completed && (
                                <button onClick={() => onTogglePayment(row)}
                                  className="flex items-center gap-1 px-2.5 py-1.5 bg-tv-green-deep/10 text-tv-green-deep/50 text-[11px] font-bold rounded-full hover:bg-tv-bordeaux/20 hover:text-tv-bordeaux transition-colors">
                                  ↩ Annulla
                                </button>
                              )}
                              {!readOnly && row.email && (
                                <button onClick={() => setNotifyTarget({ signup: row, event: selectedGroup.ev })}
                                  className="flex items-center gap-1 px-2.5 py-1.5 bg-tv-sky/20 text-tv-green-deep text-[11px] font-bold rounded-full hover:bg-tv-sky hover:text-tv-cream transition-colors">
                                  <Mail size={11}/> Email
                                </button>
                              )}
                              {!readOnly && <button onClick={() => row.is_waitlist ? (onDeleteWaitlist && onDeleteWaitlist(row)) : onDelete(row.id)}
                                className="p-1.5 rounded-full bg-tv-bordeaux/10 text-tv-bordeaux hover:bg-tv-bordeaux hover:text-tv-cream transition-colors">
                                <Trash2 size={12}/>
                              </button>}
                            </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            </>
          );
        })() : (
          <div className="flex-1 flex items-center justify-center text-tv-green-deep/30 text-sm">
            Seleziona un evento dalla lista
          </div>
        )}
      </div>
      </div>
      {notifyTarget && (
        <NotifyModal
          signup={notifyTarget.signup}
          event={notifyTarget.event}
          token={token}
          onClose={() => setNotifyTarget(null)}
        />
      )}
      {bulkNotifyOpen && selectedGroup && (
        <BulkNotifyModal
          signupIds={selectedIds}
          allItems={selectedGroup.items}
          event={selectedGroup.ev}
          token={token}
          onClose={() => setBulkNotifyOpen(false)}
        />
      )}
      {printOpen && selectedGroup && (
        <PrintSignupsModal
          ev={selectedGroup.ev}
          items={selectedGroup.items}
          founderEmails={founderEmails}
          isPastEvent={isPastEvent}
          onClose={() => setPrintOpen(false)}
        />
      )}
    </div>
  );
};

// ─── Idee di eventi ───────────────────────────────────────────────────────────

const IDEA_EMPTY = { title: "", description: "", date: "", location: "", category: "", month: "" };

const ideaMonthLabel = (ym) => {
  const [y, m] = ym.split("-");
  return `${MONTHS_IT[Number(m) - 1]} ${y}`;
};

// Mesi selezionabili: i prossimi 18, più quello eventualmente già salvato
const ideaMonthOptions = (current) => {
  const now = new Date();
  const opts = Array.from({ length: 18 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  });
  if (current && !opts.includes(current)) opts.push(current);
  return opts.sort();
};

const IdeasManager = forwardRef(({ token }, ref) => {
  const auth = useMemo(() => ({ headers: { Authorization: `Bearer ${token}` } }), [token]);
  const [ideas, setIdeas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(null); // null | { id: string | null }
  const [form, setForm] = useState(IDEA_EMPTY);
  const [saving, setSaving] = useState(false);

  const openNew = useCallback(() => { setForm(IDEA_EMPTY); setModal({ id: null }); }, []);
  useImperativeHandle(ref, () => ({ openNew }), [openNew]);

  const load = async () => {
    try {
      const r = await axios.get(`${API}/admin/event-ideas`, auth);
      setIdeas(Array.isArray(r.data) ? r.data : []);
    } catch { toast.error("Errore nel caricamento delle idee."); }
    finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const openEdit = (idea) => {
    setForm({
      title: idea.title || "",
      description: idea.description || "",
      date: idea.event_date || idea.date || "",
      location: idea.location || "",
      category: idea.category || "",
      month: (idea.event_date || idea.date || "").slice(0, 7) || idea.month || "",
    });
    setModal({ id: idea.id });
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) { toast.error("Il titolo è obbligatorio."); return; }
    setSaving(true);
    try {
      if (modal.id) {
        await axios.put(`${API}/admin/event-ideas/${modal.id}`, form, auth);
        toast.success("Idea aggiornata.");
      } else {
        await axios.post(`${API}/admin/event-ideas`, form, auth);
        toast.success(form.date && form.location ? "Idea aggiunta e messa in calendario come bozza." : "Idea aggiunta.");
      }
      setModal(null);
      await load();
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Errore nel salvataggio dell'idea.");
    } finally { setSaving(false); }
  };

  const putCalendar = async (idea) => {
    try {
      await axios.put(`${API}/admin/event-ideas/${idea.id}`, {
        title: idea.title, description: idea.description, date: idea.date, location: idea.location, category: idea.category, month: idea.month,
      }, auth);
      toast.success("Idea rimessa in calendario come bozza.");
      await load();
    } catch (err) { toast.error(err?.response?.data?.detail || "Errore nel salvataggio."); }
  };

  const remove = async (idea) => {
    const warn = idea.event_state === "draft" ? "\n\nLa bozza in calendario verrà tolta." : idea.event_state === "official" ? "\n\nL'evento ufficiale resta in Lista." : "";
    if (!window.confirm(`Eliminare l'idea "${idea.title}"?${warn}`)) return;
    try {
      await axios.delete(`${API}/admin/event-ideas/${idea.id}`, auth);
      toast.success("Idea eliminata.");
      await load();
    } catch (err) { toast.error(err?.response?.data?.detail || "Errore nell'eliminazione."); }
  };

  const shownDate = (i) => i.event_date || i.date || "";
  const monthOf = (i) => shownDate(i).slice(0, 7) || i.month || "";
  const compareIdeas = (a, b) => {
    const oa = a.event_state === "official" ? 1 : 0;
    const ob = b.event_state === "official" ? 1 : 0;
    if (oa !== ob) return oa - ob;
    const da = shownDate(a);
    const dbd = shownDate(b);
    if (da && dbd) return da.localeCompare(dbd);
    if (da) return -1;
    if (dbd) return 1;
    return (b.created_at || "").localeCompare(a.created_at || "");
  };
  const groups = Object.entries(
    ideas.reduce((acc, i) => { (acc[monthOf(i)] = acc[monthOf(i)] || []).push(i); return acc; }, {})
  )
    .sort(([a], [b]) => (a === "" ? 1 : b === "" ? -1 : a.localeCompare(b)))
    .map(([key, items]) => ({ key, items: [...items].sort(compareIdeas) }));

  const renderIdea = (idea) => {
    const official = idea.event_state === "official";
    const cat = CAL_CATS[idea.category];
    const when = shownDate(idea);
    const meta = [when ? fmtDay(when) : "", idea.location || ""].filter(Boolean).join(" · ");
    const hint = idea.event_state === "none"
      ? (when && !idea.location ? "Aggiungi il luogo per metterla in calendario"
        : idea.location && !when ? "Aggiungi la data per metterla in calendario" : "")
      : "";
    return (
      <article key={idea.id} data-testid={`admin-idea-${idea.id}`}
        className={`flex items-stretch bg-white rounded-xl border border-tv-green-deep/10 overflow-hidden ${official ? "opacity-70" : ""}`}>
        <div className={`w-1.5 shrink-0 ${cat ? cat.bg : "bg-tv-green-deep/10"}`} />
        <div className="flex-1 min-w-0 px-3 py-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-display font-black text-sm text-tv-green-deep break-words">{idea.title}</h3>
            {cat && <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${cat.bg} ${cat.text}`}>{cat.label}</span>}
          </div>
          {idea.description && <p className="mt-0.5 text-xs text-tv-green-deep/60 line-clamp-2 whitespace-pre-line break-words">{idea.description}</p>}
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-tv-green-deep/50">
            {meta && <span>{meta}</span>}
            {idea.event_state === "draft" && <span className="font-bold text-amber-700">Bozza in calendario</span>}
            {official && <span className="font-bold text-tv-green">Evento ufficiale · completalo in Lista</span>}
            {idea.event_state === "missing" && (
              <>
                <span className="font-bold text-tv-bordeaux">Non più in calendario</span>
                <button onClick={() => putCalendar(idea)} className="underline font-bold text-tv-green-deep hover:text-tv-bordeaux">Rimetti in calendario</button>
              </>
            )}
            {hint && <span className="italic">{hint}</span>}
          </div>
        </div>
        <div className="flex items-center gap-1 pr-2.5 shrink-0">
          {!official && (
            <button onClick={() => openEdit(idea)} aria-label="Modifica" title="Modifica"
              className="p-2 rounded-full text-tv-green-deep/60 hover:bg-tv-sky/40 hover:text-tv-green-deep transition-colors">
              <Pencil size={14} />
            </button>
          )}
          <button onClick={() => remove(idea)} aria-label="Elimina" title="Elimina"
            className="p-2 rounded-full text-tv-bordeaux/70 hover:bg-tv-bordeaux/10 hover:text-tv-bordeaux transition-colors">
            <Trash2 size={14} />
          </button>
        </div>
      </article>
    );
  };

  const inputCls = "w-full px-3 py-2 rounded-xl border border-tv-green-deep/15 bg-white text-sm text-tv-green-deep focus:border-tv-green outline-none";
  const labelCls = "text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/60 mb-1 block";

  return (
    <div data-testid="admin-ideas-manager">
      {loading ? (
        <div className="flex items-center gap-2 text-tv-green-deep/60 font-bold py-6">
          <Loader2 size={18} className="animate-spin" /> Caricamento…
        </div>
      ) : ideas.length === 0 ? (
        <div className="rounded-[2rem] p-10 bg-white border border-tv-green-deep/10 text-center text-tv-green-deep/60">
          Nessuna idea ancora. Aggiungi la prima!
        </div>
      ) : (
        <div className="space-y-6 max-w-4xl">
          {groups.map(group => (
            <section key={group.key || "none"} data-testid={`admin-ideas-month-${group.key || "none"}`}>
              <div className="flex items-center gap-3 mb-2">
                <h2 className="text-[11px] font-black uppercase tracking-[0.2em] text-tv-green-deep/50">
                  {group.key ? ideaMonthLabel(group.key) : "Senza mese"}
                </h2>
                <span className="text-[10px] font-bold text-tv-green-deep/35">{group.items.length}</span>
                <div className="flex-1 border-t border-tv-green-deep/10" />
              </div>
              <div className="space-y-2">
                {group.items.map(renderIdea)}
              </div>
            </section>
          ))}
        </div>
      )}

      {modal && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={() => setModal(null)}>
          <form onSubmit={submit} onClick={e => e.stopPropagation()}
            className="bg-white rounded-t-3xl sm:rounded-3xl p-4 sm:p-5 w-full sm:max-w-md shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display font-black text-base text-tv-green-deep">{modal.id ? "Modifica idea" : "Nuova idea"}</h3>
              <button type="button" onClick={() => setModal(null)} aria-label="Chiudi" className="p-1.5 rounded-xl hover:bg-tv-green-deep/10"><X size={15} /></button>
            </div>
            <div className="space-y-2.5">
              <div>
                <label className={labelCls}>Titolo *</label>
                <input value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
                  className={inputCls} placeholder="Es. Serata giochi da tavolo" autoFocus />
              </div>
              <div>
                <label className={labelCls}>Descrizione</label>
                <textarea rows={3} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                  className={`${inputCls} resize-none`} placeholder="Di cosa si tratta, a chi è rivolto…" />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className={labelCls}>Data</label>
                  <input type="date" value={form.date}
                    onChange={e => setForm(f => ({ ...f, date: e.target.value, month: e.target.value ? e.target.value.slice(0, 7) : f.month }))}
                    className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Luogo</label>
                  <input value={form.location} onChange={e => setForm(f => ({ ...f, location: e.target.value }))}
                    className={inputCls} placeholder="Es. Sede" />
                </div>
              </div>
              <div>
                <label className={labelCls}>Mese di riferimento</label>
                <select value={form.date ? form.date.slice(0, 7) : form.month} disabled={!!form.date}
                  onChange={e => setForm(f => ({ ...f, month: e.target.value }))}
                  className={`${inputCls} disabled:bg-tv-green-deep/5 disabled:text-tv-green-deep/60`}>
                  <option value="">Nessun mese</option>
                  {ideaMonthOptions(form.date ? form.date.slice(0, 7) : form.month).map(ym => (
                    <option key={ym} value={ym}>{ideaMonthLabel(ym)}</option>
                  ))}
                </select>
                {form.date && <p className="mt-1 text-[10px] text-tv-green-deep/50">Con una data, il mese è quello della data.</p>}
              </div>
              <div>
                <label className={labelCls}>Categoria</label>
                <div className="flex flex-wrap gap-1.5">
                  {Object.entries(CAL_CATS).map(([key, c]) => (
                    <button key={key} type="button"
                      onClick={() => setForm(f => ({ ...f, category: f.category === key ? "" : key }))}
                      aria-pressed={form.category === key}
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-full transition-all ${c.bg} ${c.text} ${
                        form.category === key ? "ring-2 ring-tv-green-deep ring-offset-1" : form.category ? "opacity-40" : "opacity-90"
                      }`}>
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <p className="mt-3 text-[11px] text-tv-green-deep/55">
              Con data e luogo l'idea compare nel Calendario come bozza: confermala da lì per renderla ufficiale.
            </p>
            <div className="flex gap-2 mt-4">
              <button type="button" onClick={() => setModal(null)}
                className="px-4 py-2.5 rounded-2xl bg-tv-green-deep/10 text-tv-green-deep text-sm font-bold hover:bg-tv-green-deep/15 transition-colors">
                Annulla
              </button>
              <button type="submit" disabled={saving}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-2xl bg-tv-green-deep text-tv-cream text-sm font-bold hover:bg-tv-green transition-colors disabled:opacity-60">
                {saving ? <Loader2 size={14} className="animate-spin" /> : null} {modal.id ? "Salva modifiche" : "Aggiungi idea"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
});

// ─── Events manager con storico ───────────────────────────────────────────────

// Sezione TRAMonti: le uscite del club e il catalogo dei sentieri
const TramontiAdmin = ({ token, uscite }) => {
  const [vista, setVista] = useState("uscite");
  return (
    <div className="space-y-6">
      <div className="inline-flex p-1 rounded-full bg-white border border-tv-green-deep/10" role="tablist">
        {[["uscite", "Uscite"], ["sentieri", "Sentieri"]].map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={vista === k} onClick={() => setVista(k)}
            className={`px-5 py-2 rounded-full text-sm font-bold ${vista === k ? "bg-tv-green-deep text-tv-cream" : "text-tv-green-deep/70 hover:text-tv-green-deep"}`}>
            {l}
          </button>
        ))}
      </div>
      {vista === "uscite" ? uscite : <SentieriManager token={token} />}
    </div>
  );
};

const EventsManager = ({ events: tuttiGliEventi, onCreate, onEdit, onDelete, token, onReload, vista = "lista", categoria = null }) => {
  const view = vista;
  // Con «categoria» la lista mostra solo gli eventi di quel club (es. le uscite di TRAMonti)
  const events = categoria ? tuttiGliEventi.filter((ev) => ev.category === categoria) : tuttiGliEventi;
  const ideasRef = useRef(null);

  const fmtDay = (d) => {
    try { return new Date(d).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" }); }
    catch { return d; }
  };

  const upcoming = events.filter((ev) => !isPast(ev.date));
  const past = events.filter((ev) => isPast(ev.date));

  const renderEventCard = (ev) => (
    <article
      key={ev.id}
      data-testid={`admin-event-row-${ev.id}`}
      className="bg-white rounded-2xl border border-tv-green-deep/10 overflow-hidden
        flex items-center gap-3 p-3
        md:flex-col md:p-0 md:gap-0"
    >
      {/* Cover — mobile: piccola, desktop: full-width in cima */}
      <div className="w-14 h-14 rounded-xl overflow-hidden flex-shrink-0 md:w-full md:h-32 md:rounded-none">
        {ev.has_image
          ? <img src={ev.image_url || `${API}/events/${ev.id}/image`} alt="" style={eventImgStyle(ev)} className={`w-full h-full ${eventImgFit(ev)}`} />
          : <div className="w-full h-full bg-gradient-to-br from-tv-green/20 to-tv-sky/20 flex items-center justify-center text-3xl md:text-5xl">{ev.emoji}</div>
        }
      </div>
      {/* Info */}
      <div className="flex-1 min-w-0 md:p-3 md:w-full">
        <div className="flex items-center gap-1 flex-wrap">
          <span className="text-[9px] font-bold uppercase tracking-wider bg-tv-sky/40 text-tv-green-deep px-1.5 py-0.5 rounded-full">{ev.category}</span>
          {ev.featured && <span className="text-[9px] font-bold uppercase bg-tv-orange text-tv-green-deep px-1.5 py-0.5 rounded-full">⭐</span>}
          {ev.gold && <span className="text-[9px] font-bold uppercase bg-[#D4AF37] text-tv-green-deep px-1.5 py-0.5 rounded-full">Oro</span>}
        </div>
        <h3 className="mt-0.5 font-display font-black text-sm text-tv-green-deep leading-tight line-clamp-2">{ev.title}</h3>
        <div className="text-[11px] text-tv-green-deep/50 mt-0.5">{fmtDay(ev.date)} · {ev.time}</div>
        <div className="flex items-center justify-between mt-2">
          <span className="text-[10px] text-tv-green-deep/40 truncate">👥 {ev.max_participants ?? ev.spots} · {ev.contributo > 0 ? `${ev.contributo}€` : "Gratis"}</span>
          <div className="flex gap-1 flex-shrink-0">
            <button onClick={() => onEdit(ev)} data-testid={`admin-event-edit-${ev.id}`}
              className="p-1.5 rounded-full bg-tv-sky/30 text-tv-green-deep hover:bg-tv-sky transition-colors" aria-label="Modifica">
              <Pencil size={12} />
            </button>
            <button onClick={() => onDelete(ev.id)} data-testid={`admin-event-delete-${ev.id}`}
              className="p-1.5 rounded-full bg-tv-bordeaux/10 text-tv-bordeaux hover:bg-tv-bordeaux hover:text-tv-cream transition-colors" aria-label="Elimina">
              <Trash2 size={12} />
            </button>
          </div>
        </div>
      </div>
    </article>
  );

  const renderEventCardPast = (ev) => (
    <article
      key={ev.id}
      data-testid={`admin-event-row-${ev.id}`}
      className="bg-white rounded-2xl border border-tv-green-deep/10 overflow-hidden
        flex items-center gap-3 p-3
        md:flex-col md:p-0 md:gap-0"
    >
      <div className="w-12 h-12 rounded-xl overflow-hidden flex-shrink-0 md:w-full md:h-20 md:rounded-none">
        {ev.has_image
          ? <img src={ev.image_url || `${API}/events/${ev.id}/image`} alt="" style={eventImgStyle(ev)} className={`w-full h-full ${eventImgFit(ev)}`} />
          : <div className="w-full h-full bg-gradient-to-br from-tv-green/20 to-tv-sky/20 flex items-center justify-center text-2xl">{ev.emoji}</div>
        }
      </div>
      <div className="flex-1 min-w-0 md:p-2 md:w-full">
        <h3 className="font-display font-black text-xs text-tv-green-deep leading-tight line-clamp-2">{ev.title}</h3>
        <div className="text-[10px] text-tv-green-deep/50 mt-0.5">{fmtDay(ev.date)}</div>
        <div className="flex gap-1 mt-1.5 justify-end">
          <button onClick={() => onEdit(ev)} className="p-1 rounded-full bg-tv-sky/30 text-tv-green-deep hover:bg-tv-sky transition-colors" aria-label="Modifica">
            <Pencil size={10} />
          </button>
          <button onClick={() => onDelete(ev.id)} className="p-1 rounded-full bg-tv-bordeaux/10 text-tv-bordeaux hover:bg-tv-bordeaux hover:text-tv-cream transition-colors" aria-label="Elimina">
            <Trash2 size={10} />
          </button>
        </div>
      </div>
    </article>
  );

  return (
    <div data-testid="admin-events-manager">
      {view !== "calendario" && (
      <div className="flex flex-wrap items-center gap-3 mb-6">
        {view === "lista" && (
          <button
            onClick={onCreate}
            data-testid="admin-event-new"
            className="btn-tv inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-tv-green-deep text-tv-cream text-sm font-bold"
          >
            <Plus size={16} /> {categoria ? `Nuovo evento ${categoria}` : "Crea evento"}
          </button>
        )}
        {categoria && view === "lista" && (
          <p className="text-sm text-tv-green-deep/70">
            Gli eventi del club {categoria}: compaiono nella sua pagina del sito e nel calendario.
          </p>
        )}
        {view === "idee" && (
          <button
            onClick={() => ideasRef.current?.openNew()}
            data-testid="admin-idea-new"
            className="btn-tv inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-tv-green-deep text-tv-cream text-sm font-bold"
          >
            <Plus size={16} /> Aggiungi idea
          </button>
        )}
      </div>
      )}

      {view === "calendario" ? (
        <CalendarManager token={token} onReload={onReload} />
      ) : view === "idee" ? (
        <IdeasManager ref={ideasRef} token={token} />
      ) : events.length === 0 ? (
        <div className="rounded-[2rem] p-10 bg-white border border-tv-green-deep/10 text-center text-tv-green-deep/60">
          Nessun evento ancora. Crea il primo!
        </div>
      ) : (
        <>
          {upcoming.length === 0 && past.length > 0 && (
            <div className="rounded-2xl p-5 bg-tv-sky/20 border border-tv-green-deep/10 text-tv-green-deep/60 text-sm mb-6">
              Nessun evento in programma. Crea un nuovo evento o controlla lo storico qui sotto.
            </div>
          )}
          {upcoming.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {upcoming.map(renderEventCard)}
            </div>
          )}
          {past.length > 0 && (
            <>
              <div className="flex items-center gap-3 my-8">
                <span className="text-xs font-bold uppercase tracking-[0.25em] text-tv-green-deep/40">📁 Storico eventi</span>
                <div className="flex-1 border-t border-tv-green-deep/10" />
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 opacity-60">
                {past.map(renderEventCardPast)}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
};

const EventEditor = ({ token, initial, categoriaIniziale = "", signups = [], onClose, onSaved }) => {
  const isNew = !initial;
  const confirmedForEvent = !initial ? 0 : (signups || [])
    .filter(s => s.event_id === initial.id && s.confirmed)
    .reduce((sum, s) => sum + (s.num_persone || 1), 0);
  const [form, setForm] = useState(
    initial
      ? {
          ...initial,
          category: initial.category || "",
          maps_url: initial.maps_url || "",
          sentiero_id: initial.sentiero_id || "",
          image_pos_x: initial.image_pos_x ?? 50,
          image_pos_y: initial.image_pos_y ?? 50,
          image_fit: initial.image_fit || "cover",
          max_participants: initial.max_participants ?? ((initial.spots ?? 0) + confirmedForEvent),
        }
      : {
          title: "", category: categoriaIniziale, sentiero_id: "", date: "", time: "19:00",
          location: "", maps_url: "", description: "", emoji: "✨", spots: 20, max_participants: 20, featured: false, gold: false, contributo: 0,
          contributo_note: "", non_rimborsabile: false, solo_soci: false,
          contributo_volontario: false, consumazione_struttura: false, opzioni_label: "", opzioni_custom: "",
          image_pos_x: 50, image_pos_y: 50, image_fit: "cover",
        }
  );
  const startForm = useRef(JSON.stringify(form)); // com'era all'apertura: serve a capire se ci sono modifiche non salvate
  const downOnBackdrop = useRef(false);
  const [saving, setSaving] = useState(false);
  const [imageData, setImageData] = useState(null);
  const [imageRemoved, setImageRemoved] = useState(false);
  const [selectedCoverUrl, setSelectedCoverUrl] = useState(null);
  const [showCoverSearch, setShowCoverSearch] = useState(false);
  const [coverSearchQ, setCoverSearchQ] = useState("");
  const [coverSearchType, setCoverSearchType] = useState("book");
  const [coverResults, setCoverResults] = useState([]);
  const [coverSearching, setCoverSearching] = useState(false);
  const change = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  // Chiudere per sbaglio non deve far perdere il lavoro: se ci sono modifiche, prima si chiede conferma
  const dirty = JSON.stringify(form) !== startForm.current || !!imageData || !!selectedCoverUrl || imageRemoved;
  const requestClose = () => {
    if (!dirty || window.confirm("Hai modifiche non salvate. Chiudere senza salvare?")) onClose();
  };
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const currentImageSrc = imageData || selectedCoverUrl || (!imageRemoved && initial?.has_image ? (initial?.image_url || `${API}/events/${initial?.id}/image`) : null);

  const handleImageChange = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => { setImageData(ev.target.result); setSelectedCoverUrl(null); setImageRemoved(false); };
    reader.readAsDataURL(file);
  };

  const searchCovers = async () => {
    if (!coverSearchQ.trim()) return;
    setCoverSearching(true);
    setCoverResults([]);
    try {
      const res = await axios.get(`${API}/cover-search`, { params: { q: coverSearchQ.trim(), type: coverSearchType } });
      setCoverResults(res.data.results || []);
    } catch { toast.error("Errore nella ricerca copertine."); }
    finally { setCoverSearching(false); }
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!String(form.title || "").trim() || !form.date) {
      toast.error("Servono almeno il titolo e la data.");
      return;
    }
    if (!form.category) {
      toast.error("Scegli il progetto o il club a cui appartiene l'evento.");
      return;
    }
    setSaving(true);
    try {
      const maxP = Number(form.max_participants) >= 0 ? Number(form.max_participants) : 20;
      const maps = String(form.maps_url || "").trim();
      const payload = {
        ...form,
        maps_url: maps && !/^https?:\/\//i.test(maps) ? `https://${maps}` : maps,
        max_participants: maxP,
        spots: isNew ? maxP : form.spots,
      };
      const headers = { Authorization: `Bearer ${token}` };
      let eventId;
      if (isNew) {
        const res = await axios.post(`${API}/admin/events`, payload, { headers });
        eventId = res.data.id;
        toast.success("Evento creato!");
      } else {
        await axios.put(`${API}/admin/events/${initial.id}`, payload, { headers });
        eventId = initial.id;
        toast.success("Evento aggiornato!");
      }
      if (imageData) {
        await axios.post(`${API}/admin/events/${eventId}/image`, { image_data: imageData }, { headers });
      } else if (selectedCoverUrl) {
        await axios.post(`${API}/admin/events/${eventId}/image`, { source_url: selectedCoverUrl }, { headers });
      } else if (imageRemoved && !isNew) {
        await axios.delete(`${API}/admin/events/${eventId}/image`, { headers });
      }
      onSaved();
    } catch (err) {
      toast.error("Errore nel salvataggio.");
    } finally {
      setSaving(false);
    }
  };
  return (
    <div
      className="fixed inset-0 z-[60] bg-tv-green-deep/70 backdrop-blur-sm flex items-start justify-center p-4 overflow-y-auto"
      onMouseDown={(e) => { downOnBackdrop.current = e.target === e.currentTarget; }}
      onClick={(e) => { if (e.target === e.currentTarget && downOnBackdrop.current) requestClose(); }}
    >
      <form onClick={(e) => e.stopPropagation()} onSubmit={submit} className="w-full max-w-2xl bg-tv-cream rounded-[2rem] p-5 md:p-9 my-4 md:my-8 relative">
        <div className="flex items-center justify-between mb-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-tv-bordeaux">{isNew ? "Nuovo evento" : "Modifica evento"}</div>
            <h3 className="mt-1 font-display font-black text-xl md:text-3xl text-tv-green-deep">{isNew ? "Crea evento" : form.title}</h3>
          </div>
          <button type="button" onClick={requestClose} aria-label="Chiudi" className="p-2 rounded-full bg-tv-green-deep text-tv-cream hover:bg-tv-green"><X size={16} /></button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Titolo *" value={form.title} onChange={change("title")} required />
          <EventCategoryField form={form} setForm={setForm} />
          {form.category === "TRAMonti" && <SentieroField form={form} setForm={setForm} />}
          <Field label="Data *" type="date" value={form.date} onChange={change("date")} required />
          <Field label="Ora" type="time" value={form.time} onChange={change("time")} />
          <Field label="Luogo (nome del locale)" value={form.location} onChange={change("location")} />
          <Field label="Posti massimi" type="number" value={form.max_participants ?? form.spots ?? 20} onChange={change("max_participants")} />
          <label className="block sm:col-span-2">
            <div className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/70 mb-1">Indirizzo (link di Google Maps)</div>
            <input
              type="text"
              inputMode="url"
              autoComplete="off"
              value={form.maps_url ?? ""}
              onChange={change("maps_url")}
              placeholder="https://maps.app.goo.gl/…"
              data-testid="event-maps-url"
              className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 text-tv-green-deep outline-none"
            />
            <p className="mt-1 text-xs text-tv-green-deep/60">
              Su Google Maps premi «Condividi», copia il link e incollalo qui. Sul sito il nome del locale diventa cliccabile e porta alla mappa.
            </p>
          </label>
          <div className="sm:col-span-2">
            <label htmlFor="ev-contributo" className="block text-xs font-bold uppercase tracking-wider text-tv-green-deep/70 mb-1">Contributo (€)</label>
            <div className="flex items-center gap-3 flex-wrap">
              <input
                id="ev-contributo"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={form.contributo ?? 0}
                onChange={(e) => setForm({ ...form, contributo: parseFloat(e.target.value) || 0 })}
                className="w-28 px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 text-tv-green-deep outline-none"
              />
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Importi rapidi">
                {[0, 5, 10, 15, 20, 25, 30, 40, 50].map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={Number(form.contributo) === v}
                    onClick={() => setForm((f) => ({ ...f, contributo: v }))}
                    className={`px-3 py-1.5 rounded-full text-sm font-bold border transition-colors ${
                      Number(form.contributo) === v
                        ? "bg-tv-green-deep text-tv-cream border-tv-green-deep"
                        : "bg-white text-tv-green-deep/75 border-tv-green-deep/20 hover:border-tv-green-deep/50"
                    }`}
                  >
                    {v === 0 ? "Gratis" : `${v} €`}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <label className="block sm:col-span-2">
            <div className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/70 mb-1">Nota contributo</div>
            <input type="text" value={form.contributo_note ?? ""} onChange={change("contributo_note")} placeholder="Es. per prenotazione tavolo pic-nic" className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 text-tv-green-deep outline-none" />
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {["Da versare direttamente alla struttura"].map(preset => (
                <button key={preset} type="button"
                  onClick={() => setForm(f => ({ ...f, contributo_note: f.contributo_note === preset ? "" : preset }))}
                  className={`text-xs px-3 py-1 rounded-full border transition-colors ${
                    form.contributo_note === preset
                      ? "bg-tv-green-deep text-tv-cream border-tv-green-deep"
                      : "border-tv-green-deep/20 text-tv-green-deep/60 hover:border-tv-green-deep/40 hover:text-tv-green-deep"
                  }`}>
                  📍 {preset}
                </button>
              ))}
            </div>
          </label>
        </div>
        <label className="block mt-4">
          <div className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/70 mb-1">Descrizione</div>
          <textarea rows={4} value={form.description ?? ""} onChange={change("description")} className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 text-tv-green-deep resize-none outline-none" />
        </label>
        {/* Un'unica scelta per mettere in risalto l'evento */}
        <div className="mt-4" data-testid="admin-event-risalto">
          <div className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/70 mb-1">Mettere in risalto l'evento?</div>
          <div className="grid gap-2 sm:grid-cols-3">
            {[
              { key: "none", label: "No", hint: "Scheda normale", featured: false, gold: false },
              { key: "gold", label: "Cornice dorata", hint: "Cornice e pulsante dorati. Anche per più eventi insieme", featured: false, gold: true },
              { key: "featured", label: "⭐ In primo piano", hint: "Grande in cima alla lista eventi. Uno alla volta; nelle altre pagine ha la cornice dorata", featured: true, gold: false },
            ].map((opt) => {
              const current = form.featured ? "featured" : form.gold ? "gold" : "none";
              const active = current === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  aria-pressed={active}
                  data-testid={`admin-event-risalto-${opt.key}`}
                  onClick={() => setForm({ ...form, featured: opt.featured, gold: opt.gold })}
                  className={`text-left px-4 py-3 rounded-2xl border-2 transition-all ${
                    active
                      ? opt.key === "gold"
                        ? "border-[#D4AF37] bg-[#D4AF37]/10 text-tv-green-deep"
                        : opt.key === "featured"
                          ? "border-tv-orange bg-tv-orange/10 text-tv-green-deep"
                          : "border-tv-green-deep/40 bg-tv-green-deep/5 text-tv-green-deep"
                      : "border-tv-green-deep/15 bg-white text-tv-green-deep/60 hover:border-tv-green-deep/30"
                  }`}
                >
                  <span className="block font-bold text-sm">{opt.label}</span>
                  <span className="block text-xs opacity-80 leading-snug mt-0.5">{opt.hint}</span>
                </button>
              );
            })}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setForm({ ...form, non_rimborsabile: !form.non_rimborsabile })}
          className={`mt-3 w-full flex items-center justify-between px-5 py-3 rounded-2xl border-2 transition-all ${
            form.non_rimborsabile
              ? "border-tv-bordeaux bg-tv-bordeaux/10 text-tv-green-deep"
              : "border-tv-green-deep/15 bg-white text-tv-green-deep/50 hover:border-tv-green-deep/30"
          }`}
        >
          <span className="font-bold text-sm">⚠️ Contributo non rimborsabile</span>
          <span className={`text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full ${
            form.non_rimborsabile ? "bg-tv-bordeaux text-tv-cream" : "bg-tv-green-deep/10 text-tv-green-deep/50"
          }`}>
            {form.non_rimborsabile ? "Attivo" : "Non attivo"}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setForm({ ...form, solo_soci: !form.solo_soci })}
          className={`mt-3 w-full flex items-center justify-between px-5 py-3 rounded-2xl border-2 transition-all ${
            form.solo_soci
              ? "border-tv-sky bg-tv-sky/20 text-tv-green-deep"
              : "border-tv-green-deep/15 bg-white text-tv-green-deep/50 hover:border-tv-green-deep/30"
          }`}
        >
          <span className="font-bold text-sm">👥 Riservato ai soci tesserati</span>
          <span className={`text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full ${
            form.solo_soci ? "bg-tv-sky text-tv-green-deep" : "bg-tv-green-deep/10 text-tv-green-deep/50"
          }`}>
            {form.solo_soci ? "Attivo" : "Non attivo"}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setForm({ ...form, contributo_volontario: !form.contributo_volontario })}
          className={`mt-3 w-full flex items-center justify-between px-5 py-3 rounded-2xl border-2 transition-all ${
            form.contributo_volontario
              ? "border-tv-green bg-tv-green/10 text-tv-green-deep"
              : "border-tv-green-deep/15 bg-white text-tv-green-deep/50 hover:border-tv-green-deep/30"
          }`}
        >
          <span className="font-bold text-sm">💚 Contributo volontario all'associazione</span>
          <span className={`text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full ${
            form.contributo_volontario ? "bg-tv-green text-tv-cream" : "bg-tv-green-deep/10 text-tv-green-deep/50"
          }`}>
            {form.contributo_volontario ? "Attivo" : "Non attivo"}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setForm({ ...form, consumazione_struttura: !form.consumazione_struttura })}
          className={`mt-3 w-full flex items-center justify-between px-5 py-3 rounded-2xl border-2 transition-all ${
            form.consumazione_struttura
              ? "border-tv-mint bg-tv-mint/20 text-tv-green-deep"
              : "border-tv-green-deep/15 bg-white text-tv-green-deep/50 hover:border-tv-green-deep/30"
          }`}
        >
          <span className="font-bold text-sm">☕ Consumazione alla struttura</span>
          <span className={`text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded-full ${
            form.consumazione_struttura ? "bg-tv-mint text-tv-green-deep" : "bg-tv-green-deep/10 text-tv-green-deep/50"
          }`}>
            {form.consumazione_struttura ? "Attivo" : "Non attivo"}
          </span>
        </button>
        <div className="mt-4 p-4 rounded-2xl border border-tv-green-deep/15 bg-white space-y-3">
          <div className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/60">Domanda personalizzata (opzionale)</div>
          <input
            type="text"
            value={form.opzioni_label ?? ""}
            onChange={change("opzioni_label")}
            placeholder="Es. Come gestisci il pranzo?"
            className="w-full px-4 py-3 rounded-2xl bg-tv-cream/40 border border-tv-green-deep/15 text-tv-green-deep outline-none text-sm"
          />
          <textarea
            rows={2}
            value={form.opzioni_custom ?? ""}
            onChange={change("opzioni_custom")}
            placeholder="Opzioni separate da virgola&#10;Es. Porto pranzo autonomo, Partecipo al pranzo condiviso"
            className="w-full px-4 py-3 rounded-2xl bg-tv-cream/40 border border-tv-green-deep/15 text-tv-green-deep outline-none resize-none text-sm"
          />
        </div>
        <div className="mt-4">
          <div className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/70 mb-2">Immagine evento</div>
          {currentImageSrc && (
            <div className="mb-3">
              <EventImageFraming
                src={currentImageSrc}
                x={form.image_pos_x}
                y={form.image_pos_y}
                fit={form.image_fit}
                onChange={(patch) => setForm((f) => ({ ...f, ...patch }))}
                onRemove={() => { setImageData(null); setSelectedCoverUrl(null); setImageRemoved(true); }}
              />
            </div>
          )}
          <div className="flex gap-2">
            <label className="flex-1 flex items-center justify-center gap-2 px-4 py-3 rounded-2xl border-2 border-dashed border-tv-green-deep/20 text-tv-green-deep/60 text-sm cursor-pointer hover:border-tv-green-deep/40 hover:text-tv-green-deep/80 transition-colors">
              <input type="file" accept="image/*" className="hidden" onChange={handleImageChange} />
              📷 {currentImageSrc ? "Sostituisci" : "Carica immagine"}
            </label>
            <button type="button" onClick={() => { setShowCoverSearch(s => !s); setCoverResults([]); }}
              className="flex items-center gap-1.5 px-4 py-3 rounded-2xl border-2 border-dashed border-tv-green-deep/20 text-tv-green-deep/60 text-sm hover:border-tv-green-deep/40 hover:text-tv-green-deep/80 transition-colors">
              🔍 Cerca copertina
            </button>
          </div>
          {showCoverSearch && (
            <div className="mt-3 p-4 rounded-2xl bg-tv-cream/60 border border-tv-green-deep/10">
              <div className="flex gap-2 mb-3">
                <button type="button" onClick={() => setCoverSearchType("book")}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors ${coverSearchType === "book" ? "bg-tv-green-deep text-tv-cream border-tv-green-deep" : "bg-white text-tv-green-deep/60 border-tv-green-deep/20"}`}>
                  📚 Libro
                </button>
                <button type="button" onClick={() => setCoverSearchType("movie")}
                  className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors ${coverSearchType === "movie" ? "bg-tv-green-deep text-tv-cream border-tv-green-deep" : "bg-white text-tv-green-deep/60 border-tv-green-deep/20"}`}>
                  🎬 Film
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  type="text" value={coverSearchQ}
                  onChange={e => setCoverSearchQ(e.target.value)}
                  onKeyDown={e => e.key === "Enter" && (e.preventDefault(), searchCovers())}
                  placeholder={coverSearchType === "book" ? "Titolo libro..." : "Titolo film..."}
                  className="flex-1 px-3 py-2 rounded-xl border border-tv-green-deep/15 bg-white text-sm text-tv-green-deep outline-none focus:border-tv-green"
                />
                <button type="button" onClick={searchCovers} disabled={coverSearching}
                  className="px-4 py-2 rounded-xl bg-tv-green-deep text-tv-cream text-sm font-bold disabled:opacity-60">
                  {coverSearching ? "…" : "Cerca"}
                </button>
              </div>
              {coverResults.length > 0 && (
                <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-2 max-h-[min(32rem,65vh)] overflow-y-auto pr-1">
                  {coverResults.map((r, i) => (
                    <button key={i} type="button"
                      onClick={() => { setSelectedCoverUrl(r.image); setImageData(null); setImageRemoved(false); setShowCoverSearch(false); setCoverResults([]); }}
                      className="relative group rounded-xl overflow-hidden border-2 border-transparent hover:border-tv-green-deep transition-all"
                      title={`${r.title}${r.year ? ` (${r.year})` : ""}`}>
                      <img src={r.thumb} alt={r.title} loading="lazy" className="w-full aspect-[2/3] object-contain bg-white" />
                      <div className="absolute inset-0 bg-tv-green-deep/0 group-hover:bg-tv-green-deep/20 transition-colors" />
                    </button>
                  ))}
                </div>
              )}
              {!coverSearching && coverResults.length === 0 && coverSearchQ && (
                <p className="mt-3 text-xs text-tv-green-deep/40 text-center">Nessun risultato — prova con un altro titolo.</p>
              )}
            </div>
          )}
        </div>
        {!isNew && (
          <div className="mt-5 pt-5 border-t border-tv-green-deep/10">
            <EventGalleryEditor token={token} eventId={initial.id} initial={initial.gallery || []} />
          </div>
        )}
        <div className="mt-5 flex gap-3">
          <button type="submit" disabled={saving} className="btn-tv flex-1 px-5 py-4 rounded-full bg-tv-green-deep text-tv-cream font-bold disabled:opacity-60">{saving ? "Salvo…" : "Salva"}</button>
          <button type="button" onClick={requestClose} className="px-5 py-4 rounded-full bg-white border border-tv-green-deep/15 text-tv-green-deep font-bold">Annulla</button>
        </div>
      </form>
    </div>
  );
};

const Field = ({ label, type = "text", value, onChange, required }) => (
  <label className="block">
    <div className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/70 mb-1">{label}</div>
    <input type={type} value={value ?? ""} onChange={onChange} required={required} className="w-full h-[50px] px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 text-tv-green-deep outline-none appearance-none" />
  </label>
);

// ── MissionsManager ──────────────────────────────────────────────────────────

// ─── DonationsManager ─────────────────────────────────────────────────────────

const DONATION_STATUS_LABELS = {
  pending:   { label: "In attesa",  cls: "bg-tv-orange/15 text-tv-orange" },
  completed: { label: "Completata", cls: "bg-tv-mint/30 text-tv-green" },
  annullata: { label: "Annullata",  cls: "bg-tv-bordeaux/10 text-tv-bordeaux" },
  non_pagata: { label: "Mai pagata", cls: "bg-tv-green-deep/5 text-tv-green-deep/50" },
};

const DonationsManager = ({ donations, eventSignups = [], token, onReload }) => {
  const authHeader = { headers: { Authorization: `Bearer ${token}` } };
  const [filter, setFilter] = useState("all");
  const [editNote, setEditNote] = useState({});
  const [rechecking, setRechecking] = useState(false);

  // Chiede a SumUp lo stato vero di tutti i pagamenti con carta non ancora confermati
  const recheckSumup = async () => {
    setRechecking(true);
    try {
      const { data } = await axios.post(`${API}/admin/payments/recheck`, {}, authHeader);
      toast.success(
        `Controllati ${data.controllati} pagamenti: ${data.pagati} risultano pagati, ${data.non_pagati} donazioni mai pagate.` +
        (data.non_verificabili ? ` ${data.non_verificabili} non verificabili.` : ""),
        { duration: 8000 }
      );
      onReload();
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Ricontrollo su SumUp non riuscito");
    } finally {
      setRechecking(false);
    }
  };

  const setStatus = async (id, status) => {
    await axios.put(`${API}/admin/donations/${id}`, { status }, authHeader);
    toast.success("Aggiornato");
    onReload();
  };

  const saveNote = async (id) => {
    await axios.put(`${API}/admin/donations/${id}`, { note: editNote[id] ?? "" }, authHeader);
    toast.success("Nota salvata");
    setEditNote(prev => { const n = { ...prev }; delete n[id + "_open"]; return n; });
    onReload();
  };

  const del = async (id) => {
    if (!window.confirm("Eliminare questa donazione?")) return;
    await axios.delete(`${API}/admin/donations/${id}`, authHeader);
    toast.success("Eliminata");
    onReload();
  };

  const copy = (text) => { navigator.clipboard.writeText(text); toast.success("Copiato!"); };

  // Normalizza le donazioni da eventi nel formato comune
  const evDonations = eventSignups.map(s => ({
    _id: s.id,
    _type: "evento",
    _eventTitle: s.event_title || "",
    first_name: (s.name || "").split(" ")[0] || "",
    last_name: (s.name || "").split(" ").slice(1).join(" ") || "",
    email: s.email || "",
    amount: s.donazione_volontaria || 0,
    status: s.payment_completed ? "completed" : "pending",
    metodo_pagamento: s.metodo_pagamento || "",
    created_at: s.created_at,
  }));

  const toggleEventDonationPaid = async (id, paid) => {
    try {
      await axios.patch(`${API}/admin/event-signups/${id}/payment-status`, { payment_completed: paid }, authHeader);
      toast.success(paid ? "Donazione segnata come pagata" : "Donazione rimessa in attesa");
      onReload();
    } catch { toast.error("Errore nell'aggiornamento"); }
  };

  const removeEventDonation = async (id) => {
    if (!window.confirm("Rimuovere questa donazione? L'iscrizione all'evento resta, ma l'importo donato viene azzerato.")) return;
    try {
      await axios.delete(`${API}/admin/event-signups/${id}/donation`, authHeader);
      toast.success("Donazione rimossa");
      onReload();
    } catch { toast.error("Errore nella rimozione"); }
  };

  const allDonations = [
    ...donations.map(d => ({ ...d, _id: d.id, _type: "spontanea" })),
    ...evDonations,
  ].sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0));

  // "Mai pagata" = pagamento con carta iniziato e abbandonato: resta visibile solo nel suo filtro
  const realDonations = allDonations.filter(d => d.status !== "non_pagata");
  const filtered = filter === "all" ? realDonations : allDonations.filter(d => d.status === filter);
  const totalRaccolto = allDonations.filter(d => d.status === "completed").reduce((s, d) => s + (d.amount || 0), 0);

  return (
    <div className="flex flex-col gap-6">
      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: "Totali", value: realDonations.length, cls: "text-tv-green-deep" },
          { label: "In attesa", value: realDonations.filter(d => d.status === "pending").length, cls: "text-tv-orange" },
          { label: "Completate", value: allDonations.filter(d => d.status === "completed").length, cls: "text-tv-green" },
          { label: "Totale raccolto", value: `${totalRaccolto.toFixed(0)} €`, cls: "text-tv-bordeaux" },
        ].map(({ label, value, cls }) => (
          <div key={label} className="bg-white rounded-2xl p-4 border border-tv-green-deep/8 text-center">
            <div className={`font-black text-2xl ${cls}`}>{value}</div>
            <div className="text-xs text-tv-green-deep/40 uppercase tracking-wider mt-0.5">{label}</div>
          </div>
        ))}
      </div>

      {/* Filtri */}
      <div className="flex gap-2 flex-wrap">
        {[["all", "Tutte"], ["pending", "In attesa"], ["completed", "Completate"], ["annullata", "Annullate"],
          ["non_pagata", `Mai pagate (${allDonations.filter(d => d.status === "non_pagata").length})`]].map(([k, l]) => (
          <button key={k} onClick={() => setFilter(k)}
            className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all ${filter === k ? "bg-tv-green-deep text-tv-cream" : "bg-white border border-tv-green-deep/15 text-tv-green-deep/60 hover:text-tv-green-deep"}`}>
            {l}
          </button>
        ))}
        <button onClick={recheckSumup} disabled={rechecking}
          className="ml-auto px-4 py-1.5 rounded-full text-xs font-bold bg-tv-mint/30 text-tv-green hover:bg-tv-mint/50 disabled:opacity-50 transition-colors">
          {rechecking ? "Controllo in corso…" : "↻ Ricontrolla su SumUp"}
        </button>
      </div>
      <p className="-mt-3 text-xs text-tv-green-deep/50">
        Il totale conta solo le donazioni completate. Le donazioni con carta lasciate a metà finiscono in "Mai pagate" dopo il ricontrollo
        (pagamento fallito o non concluso entro 48 ore): non le contare.
      </p>

      {/* Lista unificata */}
      {filtered.length === 0 ? (
        <div className="text-center py-16 text-tv-green-deep/30">
          <Heart size={32} className="mx-auto mb-2 opacity-30" />
          <p className="text-sm">Nessuna donazione trovata.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map(d => {
            const isEvento = d._type === "evento";
            const st = DONATION_STATUS_LABELS[d.status] || DONATION_STATUS_LABELS.pending;
            const noteOpen = editNote[d._id + "_open"];
            return (
              <div key={d._id} className="bg-white rounded-2xl border border-tv-green-deep/8 p-4">
                {/* Header: nome + badge */}
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-black text-tv-green-deep">{d.first_name} {d.last_name}</span>
                    <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full ${st.cls}`}>{st.label}</span>
                    {isEvento
                      ? <>
                          <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-tv-bordeaux/10 text-tv-bordeaux">Da evento</span>
                          {d.metodo_pagamento && (
                            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-tv-sky/40 text-tv-green-deep">
                              {{ contanti: "Contanti", bonifico: "Bonifico", elettronico: "Carta" }[d.metodo_pagamento] || d.metodo_pagamento}
                            </span>
                          )}
                        </>
                      : (d.metodo_pagamento === "bonifico"
                          ? <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-tv-sky/40 text-tv-green-deep">Bonifico</span>
                          : <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-tv-mint/30 text-tv-green">SumUp</span>)
                    }
                  </div>
                  <div className="text-lg font-black text-tv-bordeaux shrink-0">{(d.amount || 0).toFixed(0)} €</div>
                </div>

                {/* Sottotitolo */}
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-tv-green-deep/50 mb-2">
                  <a href={`mailto:${d.email}`} className="hover:text-tv-green-deep">{d.email}</a>
                  {d.phone && <span>{d.phone}</span>}
                  {d.created_at && <span>{new Date(d.created_at).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" })}</span>}
                  {isEvento && d._eventTitle && <span className="font-medium text-tv-green-deep/70">· {d._eventTitle}</span>}
                </div>

                {/* Messaggio / note (solo donazioni spontanee) */}
                {!isEvento && d.message && (
                  <p className="mt-1 text-sm text-tv-green-deep/50 italic bg-tv-cream rounded-xl px-3 py-2">"{d.message}"</p>
                )}
                {!isEvento && d.note && !noteOpen && (
                  <p className="mt-1 text-xs text-tv-green-deep/40 bg-tv-green-deep/5 rounded-xl px-3 py-2">📝 {d.note}</p>
                )}
                {!isEvento && noteOpen && (
                  <div className="mt-2 flex gap-2">
                    <input value={editNote[d._id] ?? d.note ?? ""} onChange={e => setEditNote(p => ({ ...p, [d._id]: e.target.value }))}
                      placeholder="Aggiungi una nota…"
                      className="flex-1 px-3 py-1.5 rounded-xl border border-tv-green-deep/15 text-sm text-tv-green-deep focus:outline-none focus:border-tv-green" />
                    <button onClick={() => saveNote(d._id)} className="px-3 py-1.5 bg-tv-green-deep text-tv-cream text-xs font-bold rounded-xl">Salva</button>
                  </div>
                )}
                {!isEvento && d.status === "pending" && d.metodo_pagamento === "sumup" && (
                  <p className="mt-1 text-xs text-tv-orange">Pagamento con carta non ancora confermato da SumUp: usa "Ricontrolla su SumUp" prima di segnarla a mano.</p>
                )}
                {!isEvento && d.status === "pending" && d.metodo_pagamento === "bonifico" && (
                  <div className="mt-2 flex items-center gap-2 text-xs text-tv-green-deep/40">
                    <span>IBAN: <span className="font-mono font-bold">IT48E3688801600100000059432</span></span>
                    <button onClick={() => copy("IT48E3688801600100000059432")} className="p-0.5 hover:text-tv-green-deep"><Copy size={11} /></button>
                  </div>
                )}

                {/* Azioni donazioni da evento */}
                {isEvento && (
                  <div className="flex flex-wrap gap-2 mt-3">
                    {d.status !== "completed" ? (
                      <button onClick={() => toggleEventDonationPaid(d._id, true)}
                        className="flex items-center gap-1 px-3 py-1.5 bg-tv-mint/30 text-tv-green text-xs font-bold rounded-full hover:bg-tv-mint/50 transition-colors">
                        <Check size={12} /> Segna pagata
                      </button>
                    ) : (
                      <button onClick={() => toggleEventDonationPaid(d._id, false)}
                        className="flex items-center gap-1 px-3 py-1.5 bg-tv-green-deep/5 text-tv-green-deep/50 text-xs font-bold rounded-full hover:bg-tv-green-deep/10 transition-colors">
                        Rimetti in attesa
                      </button>
                    )}
                    <button onClick={() => removeEventDonation(d._id)}
                      className="flex items-center gap-1 px-3 py-1.5 bg-tv-bordeaux/8 text-tv-bordeaux text-xs font-bold rounded-full hover:bg-tv-bordeaux/15 transition-colors">
                      <Trash2 size={12} /> Rimuovi donazione
                    </button>
                  </div>
                )}

                {/* Azioni (solo donazioni spontanee) */}
                {!isEvento && (
                  <div className="flex flex-wrap gap-2 mt-3">
                    {d.status !== "completed" && (
                      <button onClick={() => setStatus(d._id, "completed")}
                        className="flex items-center gap-1 px-3 py-1.5 bg-tv-mint/30 text-tv-green text-xs font-bold rounded-full hover:bg-tv-mint/50 transition-colors">
                        <Check size={12} /> Confermata
                      </button>
                    )}
                    {d.status === "completed" && (
                      <button onClick={() => setStatus(d._id, "pending")}
                        className="flex items-center gap-1 px-3 py-1.5 bg-tv-green-deep/5 text-tv-green-deep/50 text-xs font-bold rounded-full hover:bg-tv-green-deep/10 transition-colors">
                        In attesa
                      </button>
                    )}
                    {d.status !== "annullata" ? (
                      <button onClick={() => setStatus(d._id, "annullata")}
                        className="flex items-center gap-1 px-3 py-1.5 bg-tv-orange/15 text-tv-orange text-xs font-bold rounded-full hover:bg-tv-orange/25 transition-colors">
                        Annulla
                      </button>
                    ) : (
                      <button onClick={() => setStatus(d._id, "pending")}
                        className="flex items-center gap-1 px-3 py-1.5 bg-tv-green-deep/5 text-tv-green-deep/50 text-xs font-bold rounded-full hover:bg-tv-green-deep/10 transition-colors">
                        Ripristina
                      </button>
                    )}
                    <button onClick={() => setEditNote(p => ({ ...p, [d._id + "_open"]: !p[d._id + "_open"], [d._id]: p[d._id] ?? d.note ?? "" }))}
                      className="flex items-center gap-1 px-3 py-1.5 bg-tv-sky/30 text-tv-green-deep text-xs font-bold rounded-full hover:bg-tv-sky/50 transition-colors">
                      📝 Nota
                    </button>
                    <button onClick={() => del(d._id)}
                      className="flex items-center gap-1 px-3 py-1.5 bg-tv-bordeaux/8 text-tv-bordeaux text-xs font-bold rounded-full hover:bg-tv-bordeaux/15 transition-colors">
                      <Trash2 size={12} /> Elimina
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ─── MissionsManager ──────────────────────────────────────────────────────────

const MISSION_EMPTY = { title: "", description: "", reward: "", required_events: 1, emoji: "🏆", event_id: "", event_title: "", category: "", order: 0, active: true };

const MissionsManager = ({ missions, events, token, onReload }) => {
  const authHeader = { headers: { Authorization: `Bearer ${token}` } };
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(MISSION_EMPTY);
  const [editing, setEditing] = useState(null); // mission id being edited inline
  const [editForm, setEditForm] = useState({});
  const [saving, setSaving] = useState(false);

  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));

  const availableCategories = [...new Set((events || []).map(e => e.category).filter(Boolean))].sort();
  const sortedEvents = [...(events || [])].sort((a, b) => new Date(b.date) - new Date(a.date));

  const handleCreate = async e => {
    e.preventDefault();
    setSaving(true);
    try {
      await axios.post(`${API}/admin/missions`, { ...form, required_events: Number(form.required_events), order: Number(form.order) }, authHeader);
      toast.success("Missione creata!");
      setForm(MISSION_EMPTY);
      setShowForm(false);
      onReload();
    } catch { toast.error("Errore nella creazione"); }
    finally { setSaving(false); }
  };

  const handleSaveEdit = async id => {
    setSaving(true);
    try {
      await axios.put(`${API}/admin/missions/${id}`, {
        ...editForm,
        required_events: Number(editForm.required_events),
        order: Number(editForm.order),
      }, authHeader);
      toast.success("Salvato!");
      setEditing(null);
      onReload();
    } catch { toast.error("Errore nel salvataggio"); }
    finally { setSaving(false); }
  };

  const handleDelete = async id => {
    if (!window.confirm("Eliminare questa missione?")) return;
    await axios.delete(`${API}/admin/missions/${id}`, authHeader);
    toast.success("Missione eliminata");
    onReload();
  };

  const toggleActive = async (m) => {
    await axios.put(`${API}/admin/missions/${m.id}`, { active: !m.active }, authHeader);
    onReload();
  };

  const fieldCls = "w-full px-3 py-2 rounded-xl border border-tv-green-deep/15 text-sm text-tv-green-deep bg-white outline-none focus:border-tv-green";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start sm:items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="font-display font-black text-2xl text-tv-green-deep">Missioni soci</h2>
          <p className="text-sm text-tv-green-deep/50 mt-0.5">I soci sbloccano i premi raggiungendo i traguardi di partecipazione agli eventi.</p>
        </div>
        <button onClick={() => setShowForm(s => !s)}
          className="flex items-center gap-2 px-4 py-2 rounded-full bg-tv-green-deep text-tv-cream text-sm font-bold hover:bg-tv-green transition-colors whitespace-nowrap">
          <Plus size={15} /> Nuova missione
        </button>
      </div>

      {/* Form nuova missione */}
      {showForm && (
        <form onSubmit={handleCreate} className="bg-white rounded-3xl border border-tv-green-deep/10 p-5 md:p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="col-span-1 sm:col-span-2 grid grid-cols-[60px_1fr] gap-3">
            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 block mb-1">Emoji</label>
              <input value={form.emoji} onChange={set("emoji")} className={fieldCls} maxLength={4} />
            </div>
            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 block mb-1">Titolo *</label>
              <input value={form.title} onChange={set("title")} required className={fieldCls} placeholder="Es. Primo filo" />
            </div>
          </div>
          <div className="col-span-1 sm:col-span-2">
            <label className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 block mb-1">Descrizione</label>
            <input value={form.description} onChange={set("description")} className={fieldCls} placeholder="Es. Hai partecipato al tuo primo evento!" />
          </div>
          <div className="col-span-1 sm:col-span-2">
            <label className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 block mb-1">Premio / Gadget *</label>
            <input value={form.reward} onChange={set("reward")} required className={fieldCls} placeholder="Es. Segnalibro Trama Viva" />
          </div>
          {/* Tipo condizione */}
          <div className="col-span-1 sm:col-span-2">
            <label className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 block mb-2">Condizione sblocco *</label>
            <div className="flex gap-2 mb-3">
              {[["all","Tutti gli eventi"],["event","Evento specifico"],["category","Tipologia"]].map(([v,l]) => {
                const active = v === "all" ? (!form.event_id && !form.category) : v === "event" ? !!form.event_id : !!form.category;
                return (
                  <button key={v} type="button"
                    onClick={() => setForm(f => ({ ...f, event_id: "", event_title: "", category: "" }))}
                    className={`flex-1 px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${active ? "bg-tv-green-deep text-tv-cream border-tv-green-deep" : "border-tv-green-deep/20 text-tv-green-deep/60 hover:border-tv-green-deep/40"}`}>
                    {l}
                  </button>
                );
              })}
            </div>
            {/* Evento specifico */}
            {form.event_id !== undefined && (
              <>
                <select value={form.event_id} onChange={e => {
                  const ev = sortedEvents.find(x => x.id === e.target.value);
                  setForm(f => ({ ...f, event_id: e.target.value, event_title: ev?.title || "", required_events: 1 }));
                }} className={fieldCls}>
                  <option value="">— seleziona evento specifico —</option>
                  {sortedEvents.map(ev => (
                    <option key={ev.id} value={ev.id}>{ev.title} ({ev.date ? new Date(ev.date).toLocaleDateString("it-IT", { day:"numeric", month:"short", year:"numeric" }) : ""})</option>
                  ))}
                </select>
                {form.event_id && (
                  <p className="text-[10px] text-tv-green-deep/40 mt-1">La missione si sblocca se il socio ha partecipato a questo evento.</p>
                )}
              </>
            )}
            {/* Tipologia */}
            {!form.event_id && availableCategories.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-1">
                {availableCategories.map(cat => (
                  <button key={cat} type="button"
                    onClick={() => setForm(f => ({ ...f, category: cat, event_id: "", event_title: "" }))}
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full border transition-colors ${form.category === cat ? "bg-tv-green-deep text-tv-cream border-tv-green-deep" : "border-tv-green-deep/20 text-tv-green-deep/60 hover:border-tv-green-deep/50"}`}>
                    {cat}
                  </button>
                ))}
              </div>
            )}
          </div>
          {/* Numero eventi (solo se non è evento specifico) */}
          {!form.event_id && (
            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 block mb-1">Eventi richiesti *</label>
              <input type="number" min={1} value={form.required_events} onChange={set("required_events")} required className={fieldCls} />
            </div>
          )}
          <div>
            <label className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/50 block mb-1">Ordine</label>
            <input type="number" min={0} value={form.order} onChange={set("order")} className={fieldCls} />
          </div>
          <div className="col-span-1 sm:col-span-2 flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-full border border-tv-green-deep/20 text-sm font-semibold text-tv-green-deep/60 hover:border-tv-green-deep/40 transition-colors">
              Annulla
            </button>
            <button type="submit" disabled={saving}
              className="px-5 py-2 rounded-full bg-tv-green-deep text-tv-cream text-sm font-bold hover:bg-tv-green transition-colors disabled:opacity-50 flex items-center gap-2">
              {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Crea missione
            </button>
          </div>
        </form>
      )}

      {/* Lista missioni */}
      {missions.length === 0 ? (
        <div className="bg-white rounded-3xl border border-tv-green-deep/10 p-10 text-center text-tv-green-deep/40">
          <Trophy size={32} className="mx-auto mb-2 opacity-30" />
          <p>Nessuna missione ancora. Creane una!</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {missions.map(m => (
            <div key={m.id} className={`bg-white rounded-3xl border overflow-hidden transition-opacity ${m.active ? "border-tv-green-deep/10" : "border-tv-green-deep/5 opacity-60"}`}>
              <div className="p-4">
                <div className="flex items-start gap-3 mb-3">
                  <span className="text-3xl leading-none shrink-0">{m.emoji}</span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap mb-1">
                      <span className="font-bold text-tv-green-deep">{m.title}</span>
                      {!m.active && <span className="text-[10px] font-bold text-tv-green-deep/40 italic bg-tv-green-deep/5 px-2 py-0.5 rounded-full">inattiva</span>}
                    </div>
                    <div className="flex flex-wrap gap-1.5 mb-1.5">
                      <span className="text-[10px] font-black uppercase tracking-wider bg-tv-orange/15 text-tv-orange px-2 py-0.5 rounded-full">
                        {m.required_events} {m.required_events === 1 ? "evento" : "eventi"}
                      </span>
                      {m.category && (
                        <span className="text-[10px] font-bold bg-tv-sky/20 text-tv-green-deep/60 px-2 py-0.5 rounded-full">
                          {m.category}
                        </span>
                      )}
                    </div>
                    {m.description && <p className="text-xs text-tv-green-deep/50 line-clamp-2">{m.description}</p>}
                    <p className="text-xs font-semibold text-tv-green-deep/70 mt-1">🎁 {m.reward}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 pt-3 border-t border-tv-green-deep/8">
                  <button onClick={() => toggleActive(m)}
                    className={`flex-1 py-2 rounded-full text-xs font-bold transition-colors ${m.active ? "bg-tv-mint/30 text-tv-green-deep hover:bg-tv-mint/50" : "bg-tv-green-deep/8 text-tv-green-deep/50 hover:bg-tv-green-deep/15"}`}>
                    {m.active ? "✓ Attiva" : "Attiva"}
                  </button>
                  <button onClick={() => { setEditing(m.id); setEditForm({ ...m }); }}
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-full bg-tv-sky/20 text-tv-green-deep text-xs font-bold hover:bg-tv-sky/40 transition-colors">
                    <Pencil size={12}/> Modifica
                  </button>
                  <button onClick={() => handleDelete(m.id)}
                    className="px-4 py-2 rounded-full bg-tv-bordeaux/10 text-tv-bordeaux text-xs font-bold hover:bg-tv-bordeaux/20 transition-colors flex items-center gap-1">
                    <Trash2 size={12}/>
                  </button>
                </div>
              </div>

              {/* Inline edit */}
              {editing === m.id && (
                <div className="border-t border-tv-green-deep/10 bg-tv-cream/30 p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="col-span-1 sm:col-span-2 grid grid-cols-[60px_1fr] gap-3">
                    <input value={editForm.emoji || ""} onChange={e => setEditForm(f => ({ ...f, emoji: e.target.value }))} className={fieldCls} maxLength={4} />
                    <input value={editForm.title || ""} onChange={e => setEditForm(f => ({ ...f, title: e.target.value }))} className={fieldCls} placeholder="Titolo" />
                  </div>
                  <div className="col-span-1 sm:col-span-2">
                    <input value={editForm.description || ""} onChange={e => setEditForm(f => ({ ...f, description: e.target.value }))} className={fieldCls} placeholder="Descrizione" />
                  </div>
                  <div className="col-span-1 sm:col-span-2">
                    <input value={editForm.reward || ""} onChange={e => setEditForm(f => ({ ...f, reward: e.target.value }))} className={fieldCls} placeholder="Premio / Gadget" />
                  </div>
                  <div className="col-span-1 sm:col-span-2">
                    <label className="text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40 block mb-1">Evento specifico</label>
                    <select value={editForm.event_id || ""} onChange={e => {
                      const ev = sortedEvents.find(x => x.id === e.target.value);
                      setEditForm(f => ({ ...f, event_id: e.target.value, event_title: ev?.title || "", category: e.target.value ? "" : f.category }));
                    }} className={fieldCls}>
                      <option value="">— nessun evento specifico —</option>
                      {sortedEvents.map(ev => (
                        <option key={ev.id} value={ev.id}>{ev.title}</option>
                      ))}
                    </select>
                    {!editForm.event_id && (
                      <>
                        <label className="text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40 block mt-2 mb-1">Oppure tipologia</label>
                        <div className="flex flex-wrap gap-1.5">
                          <button type="button" onClick={() => setEditForm(f => ({ ...f, category: "" }))}
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border transition-colors ${!editForm.category ? "bg-tv-green-deep text-tv-cream border-tv-green-deep" : "border-tv-green-deep/20 text-tv-green-deep/50"}`}>
                            Tutti
                          </button>
                          {availableCategories.map(cat => (
                            <button key={cat} type="button"
                              onClick={() => setEditForm(f => ({ ...f, category: cat }))}
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full border transition-colors ${editForm.category === cat ? "bg-tv-green-deep text-tv-cream border-tv-green-deep" : "border-tv-green-deep/20 text-tv-green-deep/60 hover:border-tv-green-deep/50"}`}>
                              {cat}
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                  <input type="number" min={1} value={editForm.required_events || 1} onChange={e => setEditForm(f => ({ ...f, required_events: e.target.value }))} className={fieldCls} />
                  <input type="number" min={0} value={editForm.order || 0} onChange={e => setEditForm(f => ({ ...f, order: e.target.value }))} className={fieldCls} placeholder="Ordine" />
                  <div className="col-span-1 sm:col-span-2 flex justify-end gap-2">
                    <button onClick={() => setEditing(null)}
                      className="px-4 py-1.5 rounded-full border border-tv-green-deep/20 text-sm font-semibold text-tv-green-deep/60 hover:border-tv-green-deep/40 transition-colors">
                      Annulla
                    </button>
                    <button onClick={() => handleSaveEdit(m.id)} disabled={saving}
                      className="px-4 py-1.5 rounded-full bg-tv-green-deep text-tv-cream text-sm font-bold hover:bg-tv-green transition-colors disabled:opacity-50 flex items-center gap-2">
                      {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Salva
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

const MembersManager = ({ members, registrations, onEdit, onDelete }) => {
  const fmtDay = (d) => {
    try { return new Date(d).toLocaleDateString("it-IT", { day: "numeric", month: "short", year: "numeric" }); }
    catch { return d; }
  };

  const [sortField, setSortField] = useState("tessera");
  const [memberSearch, setMemberSearch] = useState("");

  const founders = members.filter(m => !m.tessera_number);
  const numbered = members.filter(m => m.tessera_number);

  const sorted = useMemo(() => {
    let list = [...members];
    if (memberSearch.trim()) {
      const q = memberSearch.trim().toLowerCase();
      list = list.filter(m =>
        corrisponde(q, m.first_name, m.last_name, m.email) ||
        (m.tessera_number || "").includes(q)
      );
    }
    if (sortField === "name") return list.sort((a, b) => `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`, "it"));
    if (sortField === "date") return list.sort((a, b) => new Date(b.joined_at || 0) - new Date(a.joined_at || 0));
    // default: tessera — numbered first ascending, then founders alphabetically
    const num = list.filter(m => m.tessera_number).sort((a, b) => parseInt(a.tessera_number) - parseInt(b.tessera_number));
    const fnd = list.filter(m => !m.tessera_number).sort((a, b) => `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`, "it"));
    return [...num, ...fnd];
  }, [members, sortField, memberSearch]);

  const exportMembers = () => {
    try {
      if (!sorted || sorted.length === 0) { toast.error("Nessun socio da esportare."); return; }
      const fmtDate = (d) => { try { return new Date(d).toLocaleDateString("it-IT"); } catch { return d || ""; } };
      const rows = sorted.map(m => ({
        "N° Tessera": m.tessera_number || "Fondatore",
        "Nome": m.first_name || "",
        "Cognome": m.last_name || "",
        "Email": m.email || "",
        "Telefono": m.phone || "",
        "Data iscrizione": fmtDate(m.joined_at),
        "Note": m.notes || "",
      }));
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.json_to_sheet(rows);
      const colWidths = Object.keys(rows[0]).map(k => ({ wch: Math.min(Math.max(k.length, ...rows.map(r => String(r[k] ?? "").length)) + 2, 40) }));
      ws["!cols"] = colWidths;
      XLSX.utils.book_append_sheet(wb, ws, "Soci tesserati");
      XLSX.writeFile(wb, `soci-tesserati-${new Date().toISOString().slice(0, 10)}.xlsx`);
      toast.success(`Esportati ${rows.length} soci.`);
    } catch (e) {
      toast.error("Errore export: " + (e.message || e));
    }
  };

  const tessereNumeri = numbered.map(m => parseInt(m.tessera_number)).filter(n => !isNaN(n));
  const regRiservate = (registrations || [])
    .filter(r => r.tessera_number && r.status !== "approved")
    .map(r => parseInt(r.tessera_number)).filter(n => !isNaN(n));
  const maxTessera = tessereNumeri.length > 0 ? Math.max(...tessereNumeri) : 0;
  const tessereSet = new Set([...tessereNumeri, ...regRiservate]);
  const lacune = [];
  for (let i = 1; i <= maxTessera; i++) {
    if (!tessereSet.has(i)) lacune.push(i);
  }
  const prossimaLibera = tessereSet.size > 0 ? Math.max(...tessereSet) + 1 : 1;

  return (
    <div data-testid="admin-members-manager">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        {[
          { label: "Soci tesserati", value: numbered.length, cls: "text-tv-green-deep", icon: "🎫" },
          { label: "Fondatori", value: founders.length, cls: "text-amber-700", icon: "⭐" },
          { label: "Prossima tessera", value: `#${prossimaLibera}`, cls: "text-tv-sky", icon: "🔢" },
          { label: "Buchi da assegnare", value: lacune.length, cls: lacune.length > 0 ? "text-tv-bordeaux" : "text-tv-green-deep/30", icon: "🔍" },
        ].map(({ label, value, cls, icon }) => (
          <div key={label} className="bg-white rounded-2xl p-4 border border-tv-green-deep/8 text-center">
            <div className="text-xl mb-0.5">{icon}</div>
            <div className={`font-black text-xl ${cls}`}>{value}</div>
            <div className="text-[10px] text-tv-green-deep/40 uppercase tracking-wider mt-0.5 leading-tight">{label}</div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 mb-4">
        <div className="relative flex-1 min-w-[180px]">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-tv-green-deep/35 pointer-events-none"/>
          <input type="text" placeholder="Cerca per nome, email o tessera…" value={memberSearch} onChange={e => setMemberSearch(e.target.value)}
            className="w-full pl-8 pr-4 py-2 rounded-xl bg-white border border-tv-green-deep/15 focus:border-tv-green outline-none text-sm text-tv-green-deep"/>
        </div>
        <div className="flex items-center gap-1 bg-white rounded-xl p-1 border border-tv-green-deep/10 flex-1 sm:flex-none">
          <span className="text-[10px] text-tv-green-deep/40 px-2 font-bold uppercase tracking-wider">Ordina</span>
          {[{ key: "tessera", label: "Tessera" }, { key: "name", label: "Nome" }, { key: "date", label: "Data" }].map(s => (
            <button key={s.key} onClick={() => setSortField(s.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${sortField === s.key ? "bg-tv-green-deep text-tv-cream" : "text-tv-green-deep/50 hover:text-tv-green-deep"}`}>
              {s.label}
            </button>
          ))}
        </div>
        <button onClick={exportMembers}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-tv-green-deep/15 text-tv-green-deep/70 hover:text-tv-green-deep hover:border-tv-green-deep/30 text-xs font-bold transition-all whitespace-nowrap">
          ⬇ Esporta XLSX
        </button>
      </div>

      {members.length > 0 && (
        <div className="mb-5 bg-white rounded-2xl px-4 py-3 border border-tv-green-deep/10 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <span className="font-bold text-tv-green-deep shrink-0">📋 Tessere</span>
          {lacune.length > 0 && (
            <span className="flex items-center gap-1 flex-wrap">
              <span className="text-tv-green-deep/60 shrink-0">Buchi da riassegnare:</span>
              {lacune.slice(0, 12).map(n => (
                <span key={n} className="inline-block bg-tv-orange/30 text-tv-green-deep font-bold text-xs px-1.5 py-0.5 rounded">#{n}</span>
              ))}
              {lacune.length > 12 && <span className="text-tv-green-deep/40 text-xs">+{lacune.length - 12} altri</span>}
              <span className="text-tv-green-deep/30 mx-1">·</span>
            </span>
          )}
          {regRiservate.length > 0 && (
            <span className="flex items-center gap-1 flex-wrap">
              <span className="text-tv-green-deep/60 shrink-0">Riservate (in attesa):</span>
              {regRiservate.sort((a,b)=>a-b).map(n => (
                <span key={n} className="inline-block bg-tv-sky/40 text-tv-green-deep font-bold text-xs px-1.5 py-0.5 rounded">#{n}</span>
              ))}
              <span className="text-tv-green-deep/30 mx-1">·</span>
            </span>
          )}
          <span className="flex items-center gap-1.5">
            <span className="text-tv-green-deep/60">Prossima nuova:</span>
            <span className="inline-block bg-tv-sky/60 text-tv-green-deep font-bold text-xs px-2 py-0.5 rounded">#{prossimaLibera}</span>
          </span>
        </div>
      )}

      {members.length === 0 ? (
        <div className="rounded-[2rem] p-10 bg-white border border-tv-green-deep/10 text-center text-tv-green-deep/60">Nessun socio nel registro.</div>
      ) : (
        <div className="grid gap-3">
          {sorted.map((m) => {
            const isFounder = !m.tessera_number;
            return (
              <article key={m.id} className="bg-white rounded-3xl p-4 md:p-6 border border-tv-green-deep/10">
                <div className="flex items-start gap-3">
                  <div className={`w-11 h-11 rounded-2xl flex items-center justify-center font-display font-black text-lg shrink-0 ${isFounder ? "bg-amber-400 text-amber-950" : "bg-tv-green text-tv-cream"}`}>
                    {(m.first_name?.[0] || "?").toUpperCase()}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2 flex-wrap">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-display font-black text-base text-tv-green-deep">{m.first_name} {m.last_name}</span>
                          {isFounder ? (
                            <span className="text-[10px] font-bold uppercase tracking-wider bg-amber-400 text-amber-950 px-2 py-0.5 rounded-full">⭐ Fondatore</span>
                          ) : (
                            <span className="text-[10px] font-bold uppercase tracking-wider bg-tv-orange/30 text-tv-green-deep px-2 py-0.5 rounded-full">Tessera #{m.tessera_number}</span>
                          )}
                        </div>
                        <div className="mt-1 text-xs text-tv-green-deep/60 flex flex-wrap gap-x-3 gap-y-0.5">
                          <span className="text-tv-green-deep/40 text-[11px]">dal {fmtDay(m.joined_at)}</span>
                          {m.email && <a href={`mailto:${m.email}`} className="inline-flex items-center gap-1 hover:text-tv-bordeaux"><Mail size={11}/> {m.email}</a>}
                          {m.phone && <span>📞 {m.phone}</span>}
                        </div>
                        {m.notes && <p className="mt-1 text-[11px] text-tv-green-deep/40 italic truncate">{m.notes}</p>}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button onClick={() => onEdit(m)}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-tv-sky/30 text-tv-green-deep text-xs font-bold rounded-full hover:bg-tv-sky transition-colors">
                          <Pencil size={12}/> Modifica
                        </button>
                        <button onClick={() => onDelete(m.id)}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-tv-bordeaux/10 text-tv-bordeaux text-xs font-bold rounded-full hover:bg-tv-bordeaux hover:text-tv-cream transition-colors">
                          <Trash2 size={12}/>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

const MemberEditor = ({ token, initial, onClose, onSaved, basicOnly = false }) => {
  const isNew = !initial;
  const [form, setForm] = useState(
    initial || { first_name: "", last_name: "", email: "", phone: "", tessera_number: "", notes: "" }
  );
  const [saving, setSaving] = useState(false);
  const change = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    if (!form.first_name || !form.last_name) {
      toast.error("Nome e Cognome sono obbligatori.");
      return;
    }
    setSaving(true);
    try {
      const headers = { Authorization: `Bearer ${token}` };
      if (isNew) {
        await axios.post(`${API}/admin/members`, form, { headers });
        toast.success("Socio aggiunto!");
      } else {
        await axios.put(`${API}/admin/members/${initial.id}`, form, { headers });
        toast.success("Dati socio aggiornati!");
      }
      onSaved();
    } catch (err) {
      const detail = err?.response?.data?.detail;
      toast.error(typeof detail === "string" ? detail : "Errore durante il salvataggio.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-tv-green-deep/70 backdrop-blur-sm flex items-start justify-center p-4 overflow-y-auto" onClick={onClose}>
      <form onClick={(e) => e.stopPropagation()} onSubmit={submit} className="w-full max-w-xl bg-tv-cream rounded-[2rem] p-5 md:p-9 my-4 md:my-8 relative">
        <div className="flex items-center justify-between mb-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-widest text-tv-bordeaux">{isNew ? "Nuovo Socio" : "Modifica Socio"}</div>
            <h3 className="mt-1 font-display font-black text-xl md:text-2xl text-tv-green-deep">{isNew ? "Aggiungi al Registro" : `${form.first_name} ${form.last_name}`}</h3>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-full bg-tv-green-deep text-tv-cream hover:bg-tv-green"><X size={16} /></button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Nome *" value={form.first_name} onChange={change("first_name")} required />
          <Field label="Cognome *" value={form.last_name} onChange={change("last_name")} required />
          <Field label="Email" type="email" value={form.email} onChange={change("email")} />
          <Field label="Telefono" value={form.phone} onChange={change("phone")} />
          <Field label="Numero Tessera" value={form.tessera_number} onChange={change("tessera_number")} className="sm:col-span-2" />
        </div>
        {basicOnly ? (
          <p className="mt-4 text-[11px] text-tv-green-deep/55">
            Se cambi l'email, l'accesso del socio all'area soci (collegato alla vecchia email) potrebbe non riconoscerlo più.
          </p>
        ) : (
          <label className="block mt-4">
            <div className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/70 mb-1">Note / Annotazioni</div>
            <textarea rows={3} value={form.notes} onChange={change("notes")} className="w-full px-4 py-3 rounded-2xl bg-white border border-tv-green-deep/15 text-tv-green-deep resize-none outline-none" />
          </label>
        )}
        <div className="mt-5 flex gap-3">
          <button type="submit" disabled={saving} className="btn-tv flex-1 px-5 py-4 rounded-full bg-tv-green-deep text-tv-cream font-bold disabled:opacity-60">{saving ? "Salvo…" : "Salva Socio"}</button>
          <button type="button" onClick={onClose} className="px-5 py-4 rounded-full bg-white border border-tv-green-deep/15 text-tv-green-deep font-bold">Annulla</button>
        </div>
      </form>
    </div>
  );
};

// ─── Wrapper che gestisce autenticazione ───────────────────
// Si entra in due modi:
// - con la password condivisa (vale come Amministratore, finché esiste);
// - con il proprio account da socio, se si ha almeno un ruolo: si vedono solo le sezioni consentite.
const AdminPage = () => {
  const navigate = useNavigate();
  const { token: socioToken, loading: authLoading } = useAuth();
  const [pwdToken, setPwdToken] = useState(() => localStorage.getItem(TOKEN_KEY));
  const token = pwdToken || socioToken;
  const [io, setIo] = useState(undefined); // undefined = sto controllando; null = serve il login

  useEffect(() => {
    if (authLoading) return;
    if (!token) { setIo(null); return; }
    setIo(undefined);
    axios.get(`${API}/admin/ruoli`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => {
        const nomi = Object.fromEntries((r.data.ruoli || []).map((x) => [x.chiave, x.nome]));
        setIo({ ...r.data.io, ruoliNomi: (r.data.io.ruoli || []).map((k) => nomi[k] || k) });
      })
      .catch((e) => {
        if (e.response?.status === 403) { setIo({ senzaRuolo: true }); return; }
        if (pwdToken) { localStorage.removeItem(TOKEN_KEY); setPwdToken(null); }
        setIo(null);
      });
  }, [token, pwdToken, authLoading]);

  const handleLogin = (t) => {
    localStorage.setItem(TOKEN_KEY, t);
    setPwdToken(t);
  };

  const handleLogout = () => {
    if (pwdToken) {
      localStorage.removeItem(TOKEN_KEY);
      setPwdToken(null);
    } else {
      navigate("/area-soci");
    }
  };

  if (authLoading || io === undefined) {
    return <div className="min-h-screen bg-tv-cream flex items-center justify-center text-tv-green-deep/60">Caricamento…</div>;
  }
  if (io === null) {
    return <Login onLogin={handleLogin} />;
  }
  if (io.senzaRuolo) {
    return (
      <div className="min-h-screen bg-tv-cream flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-white rounded-[2rem] p-8 text-center border border-tv-green-deep/10">
          <Lock className="mx-auto text-tv-bordeaux" />
          <h1 className="mt-3 font-display font-black text-2xl text-tv-green-deep">Nessuna sezione da gestire</h1>
          <p className="mt-2 text-sm text-tv-green-deep/70">
            Il tuo account non ha un ruolo nel pannello di gestione. Se sei Partner di un evento,
            lo trovi nella tua area soci, nella scheda «Gestione».
          </p>
          <button onClick={() => navigate("/area-soci")} className="mt-5 px-5 py-3 rounded-full bg-tv-green-deep text-tv-cream font-bold text-sm">
            Vai all'area soci
          </button>
        </div>
      </div>
    );
  }

  return (
    <Dashboard
      token={token}
      onLogout={handleLogout}
      permessi={io.permessi || []}
      nomeAccount={io.tipo === "account" ? io.nome : null}
      mioId={io.id || null}
      ruoliNomi={io.ruoliNomi || []}
    />
  );
};

export default AdminPage;
