import React, { useMemo, useState } from "react";
import { toast } from "sonner";
import { Printer, X } from "lucide-react";

// ─── Stampa partecipanti di un evento ────────────────────────────────────────
// Impagina l'elenco in una pagina A4 pensata per la carta (registro presenze all'ingresso):
// una riga per persona, gli accompagnatori subito sotto chi li ha prenotati, i dettagli utili affianco.
// La pagina si costruisce in un iframe nascosto e si apre la finestra di stampa del browser
// (da lì si può anche salvare in PDF).

const esc = (v) => String(v ?? "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const fmtLongDay = (iso) => {
  if (!iso) return "";
  try {
    const s = new Date(iso).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
    return s.charAt(0).toUpperCase() + s.slice(1);
  } catch { return iso; }
};

const fmtStamp = (iso) => {
  try {
    return new Date(iso).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  } catch { return ""; }
};

const statusOf = (s) => (s.is_waitlist ? "waitlist" : s.confirmed ? "confirmed" : "pending");

const SECTIONS = [
  { key: "confirmed", title: "Confermati" },
  { key: "pending", title: "Da confermare" },
  { key: "waitlist", title: "Lista d'attesa" },
];

const paymentText = (s) => {
  const parts = [];
  if (s.metodo_pagamento) parts.push(`${s.metodo_pagamento} · ${s.payment_completed ? "pagato" : "da incassare"}`);
  if (s.donazione_volontaria > 0) parts.push(`donazione ${s.donazione_volontaria} €`);
  return parts.join("<br>");
};

export const buildPrintHtml = ({ ev, items, founderEmails, opts }) => {
  const { include, cols, sort, orientation } = opts;
  const byName = (a, b) => (a.name || "").localeCompare(b.name || "", "it", { sensitivity: "base" });
  const byDate = (a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0);

  const colDefs = [
    cols.check && { key: "check", label: "", cls: "c-check" },
    { key: "n", label: "#", cls: "c-n" },
    { key: "name", label: "Nome e cognome", cls: "c-name" },
    cols.phone && { key: "phone", label: "Telefono", cls: "c-phone" },
    cols.email && { key: "email", label: "Email", cls: "c-email" },
    cols.option && { key: "option", label: esc(ev.opzioni_label || "Opzione"), cls: "c-opt" },
    cols.payment && { key: "payment", label: "Pagamento", cls: "c-pay" },
    cols.notes && { key: "notes", label: "Note", cls: "c-notes" },
    cols.signature && { key: "signature", label: "Firma", cls: "c-sign" },
  ].filter(Boolean);

  let counter = 0;
  const totals = { confirmed: 0, pending: 0, waitlist: 0 };
  let toCollect = 0;
  const row = (cls, cells) => `<tr class="${cls}">${colDefs.map(c => `<td class="${c.cls}">${cells[c.key] ?? ""}</td>`).join("")}</tr>`;
  const box = `<span class="box"></span>`;

  // Un'unica tabella per tutte le sezioni: le colonne restano allineate e l'intestazione si ripete a ogni pagina.
  const sectionsHtml = SECTIONS.filter(sec => include[sec.key]).map(sec => {
    const bookings = items.filter(s => statusOf(s) === sec.key).sort(sort === "date" ? byDate : byName);
    if (bookings.length === 0) return "";
    const rows = [];
    let people = 0;
    bookings.forEach(s => {
      const isFounder = s.is_member && founderEmails.has((s.email || "").toLowerCase());
      const tags = [
        s.is_collaboratore && `<span class="tag">Collaboratore</span>`,
        isFounder && `<span class="tag">Fondatore</span>`,
        s.is_member && !isFounder && `<span class="tag">Socio</span>`,
      ].filter(Boolean).join(" ");
      const guests = s.ospiti || [];
      // persone della prenotazione: di solito 1 + accompagnatori, ma num_persone fa fede se maggiore
      const extra = Math.max(0, (s.num_persone || 1) - 1 - guests.length);
      const party = guests.length || extra ? ` <span class="sub">· ${s.num_persone || 1} persone</span>` : "";
      if (s.metodo_pagamento && !s.payment_completed && sec.key !== "waitlist") toCollect++;

      counter++; people++;
      rows.push(row("main", {
        check: box,
        n: counter,
        name: `<span class="nm">${esc(s.name)}</span>${tags ? ` ${tags}` : ""}${party}`,
        phone: esc(s.phone),
        email: `<span class="mail">${esc(s.email)}</span>`,
        option: esc(s.opzione_scelta),
        payment: paymentText(s),
        notes: esc(s.message),
      }));
      guests.forEach(g => {
        counter++; people++;
        rows.push(row("guest-row", {
          check: box,
          n: counter,
          name: `<span class="nm guest">${esc(`${g.nome || ""} ${g.cognome || ""}`.trim())}</span> <span class="sub">con ${esc(s.name)}</span>`,
          phone: esc(g.phone),
          email: `<span class="mail">${esc(g.email)}</span>`,
          option: esc(g.opzione_scelta),
        }));
      });
      for (let i = 0; i < extra; i++) {
        counter++; people++;
        rows.push(row("guest-row", { check: box, n: counter, name: `<span class="nm guest">Accompagnatore</span> <span class="sub">con ${esc(s.name)}</span>` }));
      }
    });
    totals[sec.key] = people;
    return `
      <tbody>
        <tr class="sec"><th colspan="${colDefs.length}">${sec.title} <span class="count">${people} ${people === 1 ? "persona" : "persone"}</span></th></tr>
        ${rows.join("")}
      </tbody>`;
  }).join("");
  const tableHtml = sectionsHtml && `
    <table>
      <thead><tr>${colDefs.map(c => `<th class="${c.cls}">${c.label}</th>`).join("")}</tr></thead>
      ${sectionsHtml}
    </table>`;

  const maxP = ev.max_participants;
  const where = [ev.time, ev.location].filter(Boolean).map(esc).join(" · ");
  const summary = [
    include.confirmed && `<b>${totals.confirmed}</b> confermati`,
    include.pending && totals.pending > 0 && `<b>${totals.pending}</b> da confermare`,
    include.waitlist && totals.waitlist > 0 && `<b>${totals.waitlist}</b> in lista d'attesa`,
    maxP ? `posti <b>${maxP}</b>` : null,
    cols.payment && toCollect > 0 && `<b>${toCollect}</b> ${toCollect === 1 ? "pagamento" : "pagamenti"} da incassare`,
  ].filter(Boolean).join(" &nbsp;·&nbsp; ");
  const stamp = fmtStamp(new Date().toISOString());

  return `<!DOCTYPE html>
<html lang="it"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Partecipanti — ${esc(ev.title)}</title>
<style>
  @page { size: A4 ${orientation}; margin: 14mm 12mm 16mm; @bottom-right { content: "Pagina " counter(page) " di " counter(pages); font: 8pt sans-serif; color: #777; } }
  * { box-sizing: border-box; }
  /* foglio bianco, solo testo e linee sottili in nero/grigio: niente sfondi, colori o immagini che consumano inchiostro */
  html, body { background: #fff; }
  body { margin: 0; font-family: "Helvetica Neue", Arial, sans-serif; font-size: 9.5pt; color: #000; }
  header { display: flex; align-items: flex-start; gap: 14px; border-bottom: 1px solid #000; padding-bottom: 6px; margin-bottom: 10px; }
  header .t { flex: 1; min-width: 0; }
  header .org { font-size: 7.5pt; letter-spacing: .12em; text-transform: uppercase; color: #555; font-weight: 700; }
  header h1 { margin: 2px 0 2px; font-size: 16pt; line-height: 1.15; color: #000; }
  header .when { font-size: 10pt; color: #333; }
  header .meta { text-align: right; font-size: 8pt; color: #666; white-space: nowrap; }
  .summary { font-size: 9pt; color: #333; margin: 0 0 12px; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  thead th { text-align: left; font-size: 7.5pt; text-transform: uppercase; letter-spacing: .06em; color: #555; border-bottom: 1px solid #000; padding: 3px 6px; }
  tr.sec th { text-align: left; font-size: 11pt; color: #000; padding: 12px 6px 4px; border-bottom: 1px solid #000; }
  tbody:first-of-type tr.sec th { padding-top: 6px; }
  tr.sec .count { font-weight: 400; color: #666; font-size: 9pt; margin-left: 6px; }
  tr.sec { break-after: avoid; }
  td { border-bottom: .5px solid #bbb; padding: 4px 6px; vertical-align: top; line-height: 1.3; }
  tr { break-inside: avoid; }
  tr.guest-row td { border-bottom-style: dotted; }
  tr.guest-row .c-name { padding-left: 20px; }
  /* le colonne dei dettagli si stringono sul loro contenuto; nome (e note, se ci sono) prendono lo spazio che resta */
  .c-check, .c-n, .c-phone, .c-email, .c-opt, .c-pay { width: 1%; white-space: nowrap; }
  .c-check { padding-right: 2px; } td.c-n { color: #777; text-align: right; padding-left: 4px; }
  td.c-pay, td.c-notes, td.c-email { font-size: 8.5pt; }
  .c-notes { min-width: 40mm; }
  .c-sign { width: 38mm; }
  .box { display: inline-block; width: 11px; height: 11px; border: 1px solid #000; border-radius: 2px; vertical-align: -1px; }
  .nm { font-weight: 700; } .nm.guest { font-weight: 400; }
  .sub { font-size: 8pt; color: #666; }
  .tag { vertical-align: 1px; display: inline-block; font-size: 6.5pt; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; padding: 0 4px; border-radius: 6px; border: .5px solid #555; color: #333; }
  .empty { color: #777; font-style: italic; padding: 20px 0; }
  footer { margin-top: 14px; font-size: 7.5pt; color: #888; border-top: .6px solid #ccc; padding-top: 5px; }
  /* a schermo (es. smartphone, dove il foglio si apre in una scheda): barra con i pulsanti e tabella che scorre di lato */
  .bar { display: none; }
  @media screen {
    body { padding: 0 12px 24px; }
    .sheet { max-width: 277mm; margin: 0 auto; }
    .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; position: sticky; top: 0; z-index: 1; background: #fff; border-bottom: 1px solid #ddd; padding: 10px 0; margin-bottom: 12px; }
    .bar p { flex: 1 1 100%; margin: 0; font-size: 12px; color: #555; }
    .bar button { font: 600 15px/1 "Helvetica Neue", Arial, sans-serif; padding: 12px 16px; border-radius: 10px; border: 1px solid #052F17; background: #fff; color: #052F17; cursor: pointer; }
    .bar button.primary { background: #052F17; color: #fff; flex: 1; }
    .scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; }
    .c-name { min-width: 45mm; }
  }
  @media print { .bar { display: none !important; } }
</style></head>
<body>
  <div class="bar">
    <button class="primary" type="button" onclick="window.print()">Stampa o salva PDF</button>
    <button type="button" onclick="window.close()">Chiudi</button>
    <p>Nella finestra di stampa scegli la stampante oppure «Salva come PDF». Il foglio esce in A4 ${orientation === "landscape" ? "orizzontale" : "verticale"}.</p>
  </div>
  <div class="sheet">
  <header>
    <div class="t">
      <div class="org">APS Trama Viva · Elenco partecipanti</div>
      <h1>${esc((ev.title || "").trim())}</h1>
      <div class="when">${esc(fmtLongDay(ev.date))}${where ? ` · ${where}` : ""}</div>
    </div>
    <div class="meta">Stampato il<br>${esc(stamp)}</div>
  </header>
  <p class="summary">${summary}</p>
  ${tableHtml ? `<div class="scroll">${tableHtml}</div>` : `<p class="empty">Nessun partecipante da stampare con le scelte fatte.</p>`}
  <footer>Documento a uso interno dell'associazione: contiene dati personali, da non lasciare incustodito e da distruggere dopo l'evento.</footer>
  </div>
</body></html>`;
};

// Su smartphone e tablet la stampa da una cornice nascosta non funziona (iPhone e molti Android stampano
// tutta la pagina dell'admin): lì il foglio si apre in una scheda nuova, con i pulsanti per stampare o salvare il PDF.
export const isTouchDevice = () => {
  const ua = navigator.userAgent || "";
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
};

const openInTab = (html) => {
  const w = window.open("", "_blank");
  if (!w) return false;
  w.document.open(); w.document.write(html); w.document.close();
  return true;
};

const printInFrame = (html) => {
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  Object.assign(frame.style, { position: "fixed", right: "0", bottom: "0", width: "0", height: "0", border: "0" });
  document.body.appendChild(frame);
  const win = frame.contentWindow;
  win.document.open(); win.document.write(html); win.document.close();
  // la cornice si toglie solo a stampa finita (con un limite, se il browser non avvisa)
  let removed = false;
  const cleanup = () => { if (!removed) { removed = true; frame.remove(); } };
  win.addEventListener("afterprint", () => setTimeout(cleanup, 500));
  setTimeout(cleanup, 120000);
  try { win.focus(); win.print(); }
  catch { cleanup(); toast.error("Impossibile aprire la stampa."); }
};

// true se il foglio è partito (stampa o nuova scheda)
const printHtml = (html) => {
  if (isTouchDevice()) {
    if (openInTab(html)) return true;
    toast.error("Il browser ha bloccato la nuova scheda: consenti i pop-up per questo sito e riprova.");
    return false;
  }
  printInFrame(html);
  return true;
};

const Toggle = ({ checked, onChange, label, hint, disabled }) => (
  <label className={`flex items-start gap-2.5 px-3 py-2 rounded-xl border transition-colors ${disabled ? "opacity-40 cursor-not-allowed" : "cursor-pointer"} ${checked ? "bg-tv-green/10 border-tv-green/30" : "bg-white border-tv-green-deep/15 hover:bg-tv-cream/50"}`}>
    <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} className="mt-0.5 w-4 h-4 accent-tv-green shrink-0" />
    <span className="min-w-0">
      <span className="block text-sm font-semibold text-tv-green-deep leading-tight">{label}</span>
      {hint && <span className="block text-[11px] text-tv-green-deep/45 leading-tight mt-0.5">{hint}</span>}
    </span>
  </label>
);

export const PrintSignupsModal = ({ ev, items, founderEmails, isPastEvent, onClose }) => {
  const counts = useMemo(() => {
    const c = { confirmed: 0, pending: 0, waitlist: 0 };
    items.forEach(s => { c[statusOf(s)] += (s.num_persone || 1); });
    return c;
  }, [items]);
  const has = useMemo(() => ({
    option: !!ev.opzioni_label || items.some(s => s.opzione_scelta || (s.ospiti || []).some(g => g.opzione_scelta)),
    payment: ev.contributo > 0 || items.some(s => s.metodo_pagamento || s.donazione_volontaria > 0),
    notes: items.some(s => (s.message || "").trim()),
  }), [ev, items]);

  const [include, setInclude] = useState({
    confirmed: true,
    pending: !isPastEvent && counts.pending > 0,
    waitlist: false,
  });
  const [cols, setCols] = useState({
    check: true, phone: true, email: false,
    option: has.option, payment: has.payment, notes: has.notes, signature: false,
  });
  const [sort, setSort] = useState("name");
  const [orientation, setOrientation] = useState("portrait");

  const setInc = (k) => (v) => setInclude(p => ({ ...p, [k]: v }));
  const setCol = (k) => (v) => setCols(p => ({ ...p, [k]: v }));
  const nothing = !include.confirmed && !include.pending && !include.waitlist;
  const wideCols = ["email", "notes", "signature"].filter(k => cols[k]).length;
  const touch = useMemo(() => isTouchDevice(), []);

  const doPrint = () => {
    if (printHtml(buildPrintHtml({ ev, items, founderEmails, opts: { include, cols, sort, orientation } }))) onClose();
  };

  const seg = (value, current, set, label) => (
    <button type="button" onClick={() => set(value)}
      className={`flex-1 px-3 py-2 rounded-lg text-xs font-bold transition-all ${current === value ? "bg-tv-green-deep text-tv-cream shadow-sm" : "text-tv-green-deep/55 hover:text-tv-green-deep"}`}>
      {label}
    </button>
  );

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={e => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="print-title"
        className="bg-white rounded-t-[2rem] sm:rounded-[2rem] w-full sm:max-w-lg shadow-2xl overflow-hidden max-h-[92vh] supports-[height:100dvh]:max-h-[92dvh] flex flex-col">
        <div className="bg-tv-green-deep px-6 py-4 flex items-center justify-between flex-shrink-0">
          <div className="min-w-0">
            <p className="text-tv-cream/60 text-[10px] font-bold uppercase tracking-wider">Stampa partecipanti</p>
            <h2 id="print-title" className="text-tv-cream font-black text-base leading-tight truncate">{ev.title}</h2>
          </div>
          <button onClick={onClose} aria-label="Chiudi" className="p-2 rounded-full hover:bg-tv-cream/10 text-tv-cream/60 hover:text-tv-cream ml-3 shrink-0"><X size={16}/></button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto flex-1 min-h-0 overscroll-contain">
          <fieldset>
            <legend className="block text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40 mb-1.5">Chi stampare</legend>
            <div className="grid gap-1.5">
              <Toggle checked={include.confirmed} onChange={setInc("confirmed")} label={`Confermati (${counts.confirmed})`} />
              <Toggle checked={include.pending} onChange={setInc("pending")} label={`Da confermare (${counts.pending})`} disabled={counts.pending === 0} />
              <Toggle checked={include.waitlist} onChange={setInc("waitlist")} label={`Lista d'attesa (${counts.waitlist})`} disabled={counts.waitlist === 0} />
            </div>
          </fieldset>

          <fieldset>
            <legend className="block text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40 mb-1.5">Dettagli affianco al nome</legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              <Toggle checked={cols.check} onChange={setCol("check")} label="Casella presenza" hint="da spuntare all'ingresso" />
              <Toggle checked={cols.phone} onChange={setCol("phone")} label="Telefono" />
              <Toggle checked={cols.email} onChange={setCol("email")} label="Email" />
              <Toggle checked={cols.option} onChange={setCol("option")} label={ev.opzioni_label || "Opzione scelta"} />
              <Toggle checked={cols.payment} onChange={setCol("payment")} label="Pagamento" hint="metodo, pagato o da incassare, donazione" />
              <Toggle checked={cols.notes} onChange={setCol("notes")} label="Note" hint="messaggio lasciato prenotando" />
              <Toggle checked={cols.signature} onChange={setCol("signature")} label="Spazio per la firma" />
            </div>
            <p className="mt-2 text-[11px] text-tv-green-deep/45">Socio, fondatore e collaboratore compaiono sempre accanto al nome; gli accompagnatori sotto chi li ha prenotati.</p>
          </fieldset>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <p className="block text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40 mb-1.5">Ordine</p>
              <div className="flex bg-tv-cream rounded-xl p-1">
                {seg("name", sort, setSort, "Alfabetico")}
                {seg("date", sort, setSort, "Per prenotazione")}
              </div>
            </div>
            <div>
              <p className="block text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/40 mb-1.5">Foglio</p>
              <div className="flex bg-tv-cream rounded-xl p-1">
                {seg("portrait", orientation, setOrientation, "Verticale")}
                {seg("landscape", orientation, setOrientation, "Orizzontale")}
              </div>
              {orientation === "portrait" && wideCols >= 2 && (
                <p className="mt-1.5 text-[11px] text-tv-bordeaux">Con tante colonne il foglio orizzontale si legge meglio.</p>
              )}
            </div>
          </div>

        </div>

        {/* pulsanti sempre visibili in fondo, anche su schermi piccoli */}
        <div className="flex-shrink-0 border-t border-tv-green-deep/10 px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <div className="flex gap-2 justify-end">
            <button onClick={onClose} className="flex-1 sm:flex-none px-4 py-3 sm:py-2 rounded-xl border border-tv-green-deep/20 text-sm text-tv-green-deep/60 hover:bg-tv-cream/60">Annulla</button>
            <button onClick={doPrint} disabled={nothing}
              className="flex-[2] sm:flex-none px-5 py-3 sm:py-2 rounded-xl bg-tv-green-deep text-tv-cream font-bold text-sm hover:bg-tv-green disabled:opacity-50 flex items-center justify-center gap-2">
              <Printer size={14}/> {touch ? "Apri il foglio" : "Stampa"}
            </button>
          </div>
          <p className="mt-1.5 text-[11px] text-tv-green-deep/45 text-center sm:text-right">
            {touch ? "Si apre in una nuova scheda: da lì stampi o salvi il PDF." : "Dalla finestra di stampa puoi anche salvare in PDF."}
          </p>
        </div>
      </div>
    </div>
  );
};

export default PrintSignupsModal;
