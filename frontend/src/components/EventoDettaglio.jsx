import React, { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { GamePledges } from "./GamePledges";
import { MoviePicks } from "./MoviePicks";
import { EventPhotos } from "./EventPhotos";
import { usesMonthlyVote } from "../lib/films";
import { rememberBooking } from "../lib/bookings";
import axios from "axios";
import { toast } from "sonner";
import { icsUrl, googleCalendarUrl } from "../utils/calendarUtils";
import { Calendar as CalendarIcon, Clock, MapPin, Users, ArrowLeft, Share2, Send, Copy, MessageCircle, BookOpen, ArrowRight, Dices, Film } from "lucide-react";
import Navbar from "./Navbar";
import Footer from "./Footer";
import { eventImgStyle, eventImgFit } from "../lib/eventImage";
import PlaceLink from "./PlaceLink";
import { ThreadsBg } from "./ThreadsBg";
import { PrivacyCheckbox, RecaptchaNotice } from "./PrivacyCheckbox";
import { recaptchaHeaders, useRecaptcha, antiSpamMessage } from "../lib/recaptcha";
import { PRIVACY_VERSION } from "../lib/legal";
import { renderInlineFormat } from "../lib/inlineFormat";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const fmtDate = (iso) => {
  try {
    return new Date(iso).toLocaleDateString("it-IT", {
      weekday: "long", day: "numeric", month: "long", year: "numeric",
    });
  } catch { return iso; }
};

const categoryColor = {
  "Laboratori Artistici": { bg: "bg-tv-orange", text: "text-tv-green-deep" },
  "Eventi Sociali": { bg: "bg-tv-green", text: "text-tv-green-deep" },
  "Passeggiate": { bg: "bg-tv-mint", text: "text-tv-green-deep" },
  "Screening Salute": { bg: "bg-tv-bordeaux", text: "text-tv-cream" },
  "Corsi IT": { bg: "bg-tv-sky", text: "text-tv-green-deep" },
  "Giochi": { bg: "bg-tv-green-deep", text: "text-tv-cream" },
  "Cineforum": { bg: "bg-tv-sky", text: "text-tv-green-deep" },
  "Club del Libro": { bg: "bg-[#E8CDD2]", text: "text-tv-bordeaux" },
};

const isPast = (dateStr) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(dateStr);
  d.setHours(0, 0, 0, 0);
  return d < today;
};

export const EventoDettaglio = () => {
  const { slug } = useParams();
  const { user } = useAuth();
  const [event, setEvent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [form, setForm] = useState({ name: "", email: "", phone: "", message: "", referral: "", metodo_pagamento: "" });
  const [numPersone, setNumPersone] = useState(1);
  const [ospiti, setOspiti] = useState([]);
  const [opzioneScelta, setOpzioneScelta] = useState("");
  const [donazioneVolontaria, setDonazioneVolontaria] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [soloSociError, setSoloSociError] = useState(false);
  const [done, setDone] = useState(false);
  const [doneParziale, setDoneParziale] = useState(null); // {confirmed_num, waitlist_num}
  const [doneWaitlist, setDoneWaitlist] = useState(false);
  const [waitlistForm, setWaitlistForm] = useState({ name: "", email: "", phone: "" });
  const [submittingWaitlist, setSubmittingWaitlist] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [waitlistPrivacy, setWaitlistPrivacy] = useState(false);
  const [showNote, setShowNote] = useState(false);
  // Sul telefono la barra "Prenota" in basso sparisce quando il modulo è in vista o già passato
  const [bookingReached, setBookingReached] = useState(false);
  useRecaptcha();
  const [signupCount, setSignupCount] = useState(null);

  const handleNumPersone = (n) => {
    setNumPersone(n);
    setOspiti(prev => Array.from({ length: n - 1 }, (_, i) => prev[i] || { nome: "", cognome: "", phone: "", email: "", opzione_scelta: "" }));
  };

  const updateOspite = (i, field, val) => {
    setOspiti(prev => { const next = [...prev]; next[i] = { ...next[i], [field]: val }; return next; });
  };

  useEffect(() => {
    (async () => {
      try {
        const res = await axios.get(`${API}/events/${slug}`);
        setEvent(res.data);
        document.title = `${res.data.title} — APS Trama Viva`;
        // load social proof count (non-blocking)
        try {
          const c = await axios.get(`${API}/events/${slug}/signups-count`);
          setSignupCount(c.data.count);
        } catch {}
      } catch {
        setError(true);
      } finally {
        setLoading(false);
      }
    })();
    return () => { document.title = "APS Trama Viva — Intrecciamo storie, persone, opportunità"; };
  }, [slug]);

  useEffect(() => {
    if (user) setForm(f => ({
      ...f,
      name: f.name || user.name || "",
      email: f.email || user.email || "",
    }));
  }, [user]);

  const submit = async (e) => {
    e.preventDefault();
    if (!form.name || !form.email) {
      toast.error("Nome ed email sono obbligatori.");
      return;
    }
    if (!privacy) {
      toast.error("Per inviare la richiesta devi accettare l'informativa sulla privacy.");
      return;
    }
    const pagaInLoco = event.contributo_note === "Da versare direttamente alla struttura";
    const needsPayment = (event.contributo > 0 && !pagaInLoco) || (event.contributo_volontario && parseFloat(donazioneVolontaria) > 0);
    if (needsPayment && !form.metodo_pagamento) {
      toast.error("Seleziona il metodo di pagamento.");
      return;
    }
    if (event.opzioni_custom && !opzioneScelta) {
      toast.error("Seleziona un'opzione.");
      return;
    }
    if (numPersone > 1 && ospiti.some(g => !g.nome || !g.cognome)) {
      toast.error("Inserisci nome e cognome per ogni persona.");
      return;
    }
    if (event.opzioni_custom && numPersone > 1 && ospiti.some(g => !g.opzione_scelta)) {
      toast.error("Seleziona l'opzione per ogni accompagnatore.");
      return;
    }
    if (event.solo_soci && numPersone > 1) {
      const seen = new Set([form.email.trim().toLowerCase()]);
      const guests = ospiti.slice(0, numPersone - 1);
      for (let i = 0; i < guests.length; i++) {
        const label = `${guests[i].nome} ${guests[i].cognome}`.trim() || `Persona ${i + 2}`;
        const guestEmail = (guests[i].email || "").trim().toLowerCase();
        if (!guestEmail) {
          toast.error(`Inserisci l'email di ${label}: per gli eventi riservati ai soci è obbligatoria.`, { duration: 6000 });
          return;
        }
        if (seen.has(guestEmail)) {
          toast.error(`L'email di ${label} deve essere diversa da quella della persona principale e degli altri accompagnatori.`, { duration: 6000 });
          return;
        }
        seen.add(guestEmail);
      }
    }
    // Verifica iscrizione duplicata
    setSubmitting(true);
    try {
      const emailsToCheck = [form.email, ...ospiti.map(g => g.email).filter(Boolean)].join(",");
      const dupCheck = await axios.get(`${API}/events/${event.id}/check-signup?emails=${encodeURIComponent(emailsToCheck)}`);
      if (dupCheck.data.duplicates?.length > 0) {
        const dupes = dupCheck.data.duplicates;
        const isMain = dupes.some(e => e === form.email.toLowerCase());
        toast.error(isMain
          ? "Sei già iscritto a questo evento con questa email."
          : `L'email ${dupes[0]} è già registrata per questo evento.`,
          { duration: 6000 }
        );
        setSubmitting(false);
        return;
      }
    } catch { /* ignora errori di rete sul check, procedi comunque */ }
    setSoloSociError(false);
    try {
      const res = await axios.post(`${API}/event-signup`, {
        event_id: event.id,
        event_title: event.title,
        ...form,
        num_persone: numPersone,
        ospiti: ospiti.slice(0, numPersone - 1),
        opzione_scelta: opzioneScelta || null,
        donazione_volontaria: donazioneVolontaria ? parseFloat(donazioneVolontaria) : null,
        privacy_accepted: true,
        privacy_version: PRIVACY_VERSION,
      }, { headers: await recaptchaHeaders("event_signup") });
      const signupId = res.data.id;
      rememberBooking(event.id, res.data.cancel_token);

      // Si paga con carta solo per i posti confermati: chi è in lista d'attesa paga quando si libera un posto.
      // L'importo lo calcola il server (contributo × posti confermati + donazione volontaria).
      const inListaAttesa = res.data?.is_waitlist && !res.data?.split;
      if (form.metodo_pagamento === "elettronico" && !inListaAttesa) {
        try {
          toast.info("Generazione link di pagamento...");
          const payRes = await axios.post(`${API}/payments/create-checkout`, { registration_id: signupId });
          if (payRes.data.checkout_url) {
            window.location.href = payRes.data.checkout_url;
            return;
          }
        } catch (payErr) {
          const payStatus = payErr?.response?.status;
          const payDetail = payErr?.response?.data?.detail;
          // 400: per questa prenotazione non c'è nulla da pagare online (es. contributo da versare in loco)
          if (payStatus !== 400) {
            toast.error(
              `La prenotazione è salvata, ma il pagamento con carta non è partito${typeof payDetail === "string" ? `: ${payDetail}` : "."} Ti scriviamo noi per completarlo, oppure scrivici a tramavivaaps@gmail.com.`,
              { duration: 12000 }
            );
          }
        }
      }

      if (res.data?.split) {
        setDoneParziale(res.data.split);
        toast.success(`${res.data.split.confirmed_num} posti confermati, ${res.data.split.waitlist_num} in lista d'attesa.`);
      } else {
        setDone(true);
        toast.success("Richiesta inviata! Ti scriviamo presto.");
      }
      setSignupCount((c) => (typeof c === "number" ? c + 1 : c));
      setForm({ name: "", email: "", phone: "", message: "", referral: "", metodo_pagamento: "" });
      setNumPersone(1); setOspiti([]); setOpzioneScelta(""); setDonazioneVolontaria("");
    } catch (err) {
      const status = err?.response?.status;
      const detail = err?.response?.data?.detail;
      if (status === 403) {
        setSoloSociError(detail && typeof detail === "object" && detail.message ? detail.message : true);
      } else if (status === 400 && typeof detail === "string") {
        toast.error(detail, { duration: 6000 });
      } else {
        toast.error("Errore nell'invio. Riprova.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  // Chi arriva con un'ancora (es. #prenota) va a quel punto: il contenuto compare solo a caricamento finito
  const eventId = event?.id;
  useEffect(() => {
    if (loading || !eventId || !window.location.hash) return undefined;
    let alive = true;
    const id = window.location.hash.slice(1);
    // Si aspettano i caratteri e l'impaginazione: uno scorrimento avviato subito verrebbe interrotto
    Promise.all([document.fonts?.ready, new Promise((r) => setTimeout(r, 200))]).then(() => {
      if (alive) document.getElementById(id)?.scrollIntoView({ behavior: "instant" });
    });
    return () => { alive = false; };
  }, [eventId, loading]);

  useEffect(() => {
    if (loading || !eventId) return undefined;
    const el = document.getElementById("prenota");
    if (!el || typeof IntersectionObserver === "undefined") return undefined;
    const io = new IntersectionObserver(([entry]) => {
      setBookingReached(entry.isIntersecting || entry.boundingClientRect.top < 0);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [eventId, loading]);

  const submitWaitlist = async (e) => {
    e.preventDefault();
    if (!waitlistForm.name || !waitlistForm.email) {
      toast.error("Nome ed email sono obbligatori.");
      return;
    }
    const waitGuests = ospiti.slice(0, numPersone - 1);
    if (waitGuests.some(g => !g.nome || !g.cognome)) {
      toast.error("Inserisci nome e cognome di tutte le persone che vengono con te.");
      return;
    }
    if (event.solo_soci && waitGuests.some(g => !g.email)) {
      toast.error("Evento riservato ai soci: serve l'email con cui ogni accompagnatore è registrato come socio.");
      return;
    }
    if (!waitlistPrivacy) {
      toast.error("Per iscriverti devi accettare l'informativa sulla privacy.");
      return;
    }
    setSubmittingWaitlist(true);
    try {
      const resWait = await axios.post(`${API}/event-signup`, {
        event_id: event.id,
        event_title: event.title,
        name: waitlistForm.name,
        email: waitlistForm.email,
        phone: waitlistForm.phone || null,
        num_persone: numPersone,
        ospiti: waitGuests.map(g => ({ nome: g.nome, cognome: g.cognome, email: g.email || null, phone: g.phone || null })),
        privacy_accepted: true,
        privacy_version: PRIVACY_VERSION,
      }, { headers: await recaptchaHeaders("event_signup") });
      rememberBooking(event.id, resWait.data?.cancel_token);
      setDoneWaitlist(numPersone);
      toast.success(numPersone > 1 ? `Siete in lista d'attesa: ${numPersone} posti.` : "Iscritto alla lista di attesa!");
    } catch (err) {
      if (err?.response?.status === 403) {
        setSoloSociError(err?.response?.data?.detail?.message || true);
      } else {
        toast.error(antiSpamMessage(err) || "Errore nell'iscrizione. Riprova.");
      }
    } finally {
      setSubmittingWaitlist(false);
    }
  };

  const shareUrl = typeof window !== "undefined" ? window.location.href : "";

  const copyIban = async () => {
    const iban = "IT48E3688801600100000059432";
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(iban);
        toast.success("IBAN copiato!");
        return;
      }
    } catch {}
    window.prompt("Copia l'IBAN qui sotto:", iban);
  };

  const copy = async () => {
    // Try modern clipboard API first
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(shareUrl);
        toast.success("Link copiato!");
        return;
      }
    } catch {}
    // Fallback for iframes / older browsers
    try {
      const ta = document.createElement("textarea");
      ta.value = shareUrl;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      toast.success("Link copiato!");
    } catch {
      // Last resort: prompt user to copy manually
      window.prompt("Copia il link qui sotto:", shareUrl);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-tv-cream flex items-center justify-center">
        <Navbar />
        <div className="text-tv-green-deep/75">Caricamento…</div>
      </div>
    );
  }
  if (error || !event) {
    return (
      <div className="min-h-screen bg-tv-cream">
        <Navbar />
        <div className="mx-auto max-w-3xl px-6 py-32 text-center">
          <div className="text-6xl mb-4">🕸️</div>
          <h1 className="font-display font-black text-4xl text-tv-green-deep">Evento non trovato</h1>
          <p className="mt-3 text-tv-green-deep/75">
            Forse è stato annullato o l'URL è sbagliato. Torna agli eventi attivi.
          </p>
          <Link
            to="/"
            data-testid="event-not-found-back"
            className="btn-tv inline-flex items-center gap-2 mt-8 px-6 py-3 rounded-full bg-tv-green-deep text-tv-cream font-bold"
          >
            <ArrowLeft size={16} /> Torna alla home
          </Link>
        </div>
      </div>
    );
  }

  const cat = categoryColor[event.category] || { bg: "bg-tv-mint", text: "text-tv-green-deep" };
  const past = isPast(event.date);
  const inLoco = event.contributo_note === "Da versare direttamente alla struttura";
  const payNow = event.contributo > 0 && !inLoco;
  const soldOut = event.spots != null && event.spots <= 0;
  const shortDate = (() => {
    try {
      return new Date(event.date).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short" });
    } catch { return ""; }
  })();
  const whenShort = `${shortDate}${event.time ? ` · ${event.time}` : ""}`;
  const shareText = `${event.title} · ${whenShort}${event.location ? ` · ${event.location}` : ""}`;
  const canNativeShare = typeof navigator !== "undefined" && typeof navigator.share === "function";
  const nativeShare = async () => {
    try { await navigator.share({ title: event.title, text: shareText, url: shareUrl }); } catch {}
  };
  const showStickyCta = !past && !done && !doneParziale && !doneWaitlist;
  const goToBooking = (e) => {
    e.preventDefault();
    document.getElementById("prenota")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const urgency = soldOut
    ? "Sold out · lista d'attesa aperta"
    : event.spots === 1
      ? "⚡ Ultimo posto!"
      : event.spots != null && event.spots <= 5
        ? `⚡ Ultimi ${event.spots} posti`
        : null;

  return (
    <div className="min-h-screen bg-tv-cream">
      <Navbar />
      <article className="relative pt-28 pb-20 md:pt-40 overflow-hidden">
        <ThreadsBg className="absolute inset-0 w-full h-full" opacity={0.18} />
        <div className="relative mx-auto max-w-5xl px-5 md:px-10">
          <Link
            to="/#eventi"
            data-testid="event-back-link"
            className="inline-flex items-center gap-2 text-sm font-bold text-tv-green-deep/75 hover:text-tv-green-deep mb-6 md:mb-8"
          >
            <ArrowLeft size={16} /> Torna agli eventi
          </Link>

          {/* Sul telefono una sola colonna nell'ordine: foto e titolo, quando/dove, descrizione, prenotazione, extra.
              Dal tablet in su due colonne: racconto a sinistra, informazioni e modulo a destra. */}
          <div className="flex flex-col gap-8 md:grid md:grid-cols-12 md:gap-10 md:items-start">
            <div className="contents md:block md:col-span-7">
              <header className="order-1">
                {event.has_image && (
                  <img
                    src={event.image_url || `${API}/events/${event.id}/image`}
                    alt={event.title}
                    loading="eager"
                    fetchPriority="high"
                    decoding="async"
                    style={eventImgStyle(event)}
                    className={`w-full h-64 sm:h-72 md:h-80 ${eventImgFit(event)} rounded-[2rem] mb-6 shadow-[0_18px_40px_-24px_rgba(45,58,24,0.55)]`}
                  />
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`inline-block px-3 py-1.5 rounded-full text-[11px] font-bold uppercase tracking-wider ${cat.bg} ${cat.text}`}
                    data-testid="event-detail-category"
                  >
                    {event.category}
                  </span>
                  {event.solo_soci && (
                    <span className="inline-block px-3 py-1.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-white/70 border border-tv-green-deep/15 text-tv-green-deep">
                      Riservato ai soci
                    </span>
                  )}
                  {!past && urgency && (
                    <span className="inline-block px-3 py-1.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-tv-orange/20 border border-tv-orange/40 text-tv-green-deep">
                      {urgency}
                    </span>
                  )}
                </div>
                <h1
                  className="mt-4 font-display font-black text-[2.75rem] sm:text-5xl lg:text-6xl leading-[0.95] text-tv-green-deep text-balance"
                  data-testid="event-detail-title"
                >
                  {event.title}
                </h1>
              </header>

              <div className="order-3 md:mt-8">
                <p className="text-lg md:text-xl text-tv-green-deep/80 leading-relaxed whitespace-pre-wrap">
                  {renderInlineFormat(event.description)}
                </p>
                <EventPhotos event={event} past={past} className="mt-10" />
              </div>

              <div className="order-5 space-y-5 md:mt-10">

              {/* Club del Libro banner */}
              {event.title?.toLowerCase().includes("club del libro") && (
                <Link
                  to="/club-del-libro"
                  className="group flex items-center gap-4 rounded-[2rem] bg-tv-green-deep/[0.05] border border-tv-green-deep/12 px-5 py-4 hover:bg-tv-green-deep/10 hover:border-tv-green-deep/20 transition-colors"
                >
                  <div className="w-10 h-10 rounded-2xl bg-tv-green-deep flex items-center justify-center shrink-0">
                    <BookOpen size={18} className="text-tv-cream" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-[10px] font-black uppercase tracking-widest text-tv-green-deep/75 mb-0.5">Club del Libro · Trama Viva</div>
                    <div className="font-bold text-tv-green-deep text-sm leading-tight">
                      Questo è un evento del nostro club di lettura mensile.
                    </div>
                    <div className="text-xs text-tv-green-deep/75 mt-0.5">Proposte, recensioni, biblioteca condivisa — scopri come funziona.</div>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-tv-green-deep/75 group-hover:text-tv-green-deep transition-colors shrink-0">
                    Scopri il club <ArrowRight size={12} className="group-hover:translate-x-0.5 transition-transform" />
                  </span>
                </Link>
              )}

              {/* La Trama è Tratta: rimando al club e "Porto io" */}
              {event.category === "Giochi" && (
                <>
                  <Link
                    to="/la-trama-e-tratta"
                    className="group flex items-center gap-4 rounded-[2rem] bg-tv-orange/15 border border-tv-orange/30 px-5 py-4 hover:bg-tv-orange/25 transition-colors"
                  >
                    <div className="w-10 h-10 rounded-2xl bg-tv-orange flex items-center justify-center shrink-0" aria-hidden="true">
                      <Dices size={18} className="text-tv-green-deep" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[10px] font-black uppercase tracking-widest text-tv-green-deep/75 mb-0.5">La Trama è Tratta · Trama Viva</div>
                      <div className="font-bold text-tv-green-deep text-sm leading-tight">È una serata del nostro club del gioco.</div>
                      <div className="text-xs text-tv-green-deep/75 mt-0.5">Prossime serate, giochi portati dai soci e gruppo WhatsApp.</div>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-tv-green-deep/75 group-hover:text-tv-green-deep transition-colors shrink-0">
                      Scopri il club <ArrowRight size={12} aria-hidden="true" className="group-hover:translate-x-0.5 transition-transform" />
                    </span>
                  </Link>
                  <GamePledges eventId={event.id} title="Porto io: i giochi della serata" className="mt-5" bookingHref="#prenota" />
                </>
              )}

              {/* Cineforum: rimando al club e "Il film della serata" */}
              {event.category === "Cineforum" && (
                <>
                  <Link
                    to={usesMonthlyVote(event) && !isPast(event.date) ? "/cineforum#proposte" : "/cineforum"}
                    className="group flex items-center gap-4 rounded-[2rem] bg-tv-sky/20 border border-tv-sky/40 px-5 py-4 hover:bg-tv-sky/30 transition-colors"
                  >
                    <div className="w-10 h-10 rounded-2xl bg-tv-sky flex items-center justify-center shrink-0" aria-hidden="true">
                      <Film size={18} className="text-tv-green-deep" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[10px] font-black uppercase tracking-widest text-tv-green-deep/75 mb-0.5">Cineforum · Trama Viva</div>
                      <div className="font-bold text-tv-green-deep text-sm leading-tight">{isPast(event.date) ? "È stata una serata del nostro cineforum." : usesMonthlyVote(event) ? "Il film lo scegliamo insieme." : "Il film lo scelgono i prenotati."}</div>
                      <div className="text-xs text-tv-green-deep/75 mt-0.5">{isPast(event.date) ? "Guarda i film visti e le prossime serate." : usesMonthlyVote(event) ? "Vota il film del mese nella pagina del Cineforum." : "Proponi un film e vota quelli degli altri: si chiude 2 giorni prima."}</div>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-tv-green-deep/75 group-hover:text-tv-green-deep transition-colors shrink-0">
                      Il Cineforum <ArrowRight size={12} aria-hidden="true" className="group-hover:translate-x-0.5 transition-transform" />
                    </span>
                  </Link>
                  <MoviePicks eventId={event.id} className="mt-5" bookingHref="#prenota" />
                </>
              )}

              {/* Condivisione: il passaparola è il canale che porta più persone */}
              <div className="rounded-[2rem] bg-white/70 border border-tv-green-deep/10 p-5 md:p-6" data-testid="event-share">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-tv-bordeaux">
                  <Share2 size={14} aria-hidden="true" /> Condividi
                </div>
                <div className="mt-1.5 font-display font-black text-xl text-tv-green-deep leading-tight">
                  {past ? "Fallo sapere a chi se l'è perso" : "Vieni con qualcuno?"}
                </div>
                <p className="mt-1 text-sm text-tv-green-deep/75">
                  {past ? "Così la prossima volta ci siete anche voi." : "Mandagli l'evento: più fili ci sono, più la trama tiene."}
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <a
                    href={`https://api.whatsapp.com/send?text=${encodeURIComponent(`${shareText}\n${shareUrl}`)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    referrerPolicy="no-referrer"
                    data-testid="share-whatsapp"
                    className="btn-tv inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-tv-green text-tv-green-deep text-sm font-bold"
                  >
                    <MessageCircle size={15} aria-hidden="true" /> Invia su WhatsApp
                  </a>
                  {canNativeShare && (
                    <button
                      type="button"
                      onClick={nativeShare}
                      data-testid="share-native"
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white border border-tv-green-deep/15 hover:bg-tv-mint/30 text-sm font-semibold text-tv-green-deep"
                    >
                      <Send size={14} aria-hidden="true" /> Altre app
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={copy}
                    data-testid="share-copy"
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-white border border-tv-green-deep/15 hover:bg-tv-mint/30 text-sm font-semibold text-tv-green-deep"
                  >
                    <Copy size={14} aria-hidden="true" /> Copia link
                  </button>
                </div>
              </div>
              </div>
            </div>

            {/* Informazioni e prenotazione: sul telefono i due blocchi si inseriscono nel racconto (vedi order-*) */}
            <aside className="contents md:block md:col-span-5 md:space-y-5" aria-label="Riepilogo e prenotazione">
              <div className="order-2 bg-tv-green-deep text-tv-cream rounded-[2rem] p-7" data-testid="event-detail-info">
                <div className="text-xs font-bold uppercase tracking-widest opacity-75">Riepilogo</div>
                <div className="mt-1 font-display font-black text-2xl capitalize">
                  {fmtDate(event.date)}
                </div>
                <div className="mt-4 grid gap-2.5 text-sm">
                  {event.time && (
                    <div className="flex items-center gap-2">
                      <Clock size={15} /> {event.time}
                    </div>
                  )}
                  {(event.location || event.maps_url) && (
                    <div className="flex items-center gap-2">
                      <MapPin size={15} /> <PlaceLink place={event.location} url={event.maps_url} />
                    </div>
                  )}
                  {event.spots != null && !past && (
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center gap-2">
                        <Users size={15} />
                        {event.spots <= 0 ? (
                          <span className="text-[11px] font-black uppercase tracking-[.18em] text-tv-cream">Sold out</span>
                        ) : event.spots === 1 ? (
                          <span className="font-bold text-orange-300">⚡ Ultimo posto disponibile!</span>
                        ) : event.spots <= 5 ? (
                          <span className="font-bold text-orange-300">⚡ Ultimi {event.spots} posti!</span>
                        ) : (
                          <span className="opacity-80">{event.spots} posti disponibili</span>
                        )}
                      </div>
                      {event.spots > 0 && (
                        <p className="text-xs opacity-60 leading-snug pl-[19px]">
                          Se il tuo gruppo supera i posti disponibili, chi non rientra va automaticamente in lista d'attesa.
                        </p>
                      )}
                    </div>
                  )}
                  
                  {event.contributo > 0 ? (
                    <div className="flex flex-col gap-1">
                      <div className="flex items-center gap-2">
                        💶 Contributo: {event.contributo}€
                      </div>
                      {event.contributo_note && event.contributo_note !== "Da versare direttamente alla struttura" && (
                        <p className="text-xs opacity-75 leading-snug pl-[22px]" data-testid="event-detail-contributo-note">
                          {event.contributo_note}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      💚 Evento gratuito
                    </div>
                  )}
                  {event.consumazione_struttura && (
                    <div className="flex items-start gap-2">
                      <span>☕</span>
                      <span>Consumazione da pagare direttamente alla struttura</span>
                    </div>
                  )}

                </div>
                {typeof signupCount === "number" && signupCount >= 3 && (() => {
                  const pool = ["M","F","G","A","R","L","S","C","E","P","V","D","N","B","T","I","O","U"];
                  const colors = ["#5CB176","#92C8B9","#F59E0B","#E07B54","#7B9DD4","#D4A7B0","#6BAF8C","#C47F4E"];
                  const s = signupCount;
                  const avatars = [0,1,2].map(i => ({
                    letter: pool[(s * (i + 2) + i * 5 + 3) % pool.length],
                    bg: colors[(s + i * 3 + 1) % colors.length],
                  }));
                  return (
                    <div data-testid="event-social-proof" className="mt-5 pt-5 border-t border-tv-cream/15 flex items-center gap-3">
                      <div className="flex -space-x-2">
                        {avatars.map((av, i) => (
                          <div key={i} className="w-8 h-8 rounded-full border-2 border-tv-green-deep flex items-center justify-center text-xs font-bold"
                            style={{ background: av.bg, color: "#052F17" }}>
                            {av.letter}
                          </div>
                        ))}
                      </div>
                      <div className="text-sm font-semibold leading-tight">
                        {signupCount} {signupCount === 1 ? "persona ha" : "persone hanno"} già chiesto di esserci
                      </div>
                    </div>
                  );
                })()}
                {typeof signupCount === "number" && signupCount > 0 && signupCount < 3 && (
                  <div
                    data-testid="event-social-proof-early"
                    className="mt-5 pt-5 border-t border-tv-cream/15 text-sm opacity-90"
                  >
                    🌱 Sii tra i primi a chiedere di partecipare
                  </div>
                )}
              </div>

              <div id="prenota" className="order-4 scroll-mt-28">
              {past ? (
                <div className="bg-tv-green-deep/5 border border-tv-green-deep/15 rounded-[2rem] p-7 text-center" data-testid="event-detail-past">
                  <div className="text-4xl mb-3">📁</div>
                  <div className="font-display font-black text-2xl text-tv-green-deep">Evento concluso</div>
                  <p className="mt-2 text-sm text-tv-green-deep/75 leading-relaxed">
                    Questo evento si è già svolto. Resta aggiornato sui prossimi appuntamenti!
                  </p>
                  <Link
                    to="/#eventi"
                    className="btn-tv mt-5 inline-flex items-center gap-2 px-5 py-3 rounded-full bg-tv-green-deep text-tv-cream font-bold text-sm"
                  >
                    Vedi i prossimi eventi
                  </Link>
                </div>
              ) : event.spots <= 0 ? (
                <div data-testid="event-detail-soldout" className="flex flex-col gap-4">
                  {/* Sold out: in risalto, con l'invito alla lista d'attesa */}
                  <div className="relative overflow-hidden bg-tv-bordeaux text-tv-cream rounded-[2rem] p-6">
                    <div className="absolute -top-16 -right-16 w-48 h-48 rounded-full bg-tv-orange/25 blur-3xl pointer-events-none" aria-hidden="true" />
                    <span className="relative inline-flex px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-[.14em] bg-tv-cream text-tv-bordeaux">
                      Tutto esaurito
                    </span>
                    <p className="relative mt-3 font-display font-black text-2xl leading-tight">
                      Tutti i posti sono andati.{" "}
                      <span className="italic font-light text-tv-orange">Ma non è detta l'ultima parola.</span>
                    </p>
                    <p className="relative mt-2 text-sm text-tv-cream/85 leading-relaxed">
                      La lista d'attesa per noi è un segnale: ci dice quante persone vorrebbero esserci.
                      Quando cresce, ci attiviamo per ampliare i posti disponibili: chiediamo una sala più grande,
                      aggiungiamo una seconda data o un turno in più, cerchiamo altri volontari. Più siete in
                      lista, più è facile riuscirci. Bastano un minuto e il tuo nome.
                    </p>
                  </div>
                  {/* Waitlist form */}
                  <div className="bg-white border-2 border-tv-bordeaux/25 rounded-[2rem] p-6">
                    {doneWaitlist ? (
                      <div className="text-center py-4">
                        <div className="font-display font-black text-xl text-tv-green-deep">
                          {doneWaitlist > 1 ? `Siete in lista d'attesa: ${doneWaitlist} posti!` : "Sei in lista d'attesa!"}
                        </div>
                        <p className="mt-2 text-sm text-tv-green-deep/75">
                          Grazie: ci aiuti a capire quanti posti servono davvero. Appena riusciamo ad aprirne di nuovi, ti scriviamo.
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="font-display font-black text-lg text-tv-green-deep mb-1">Mettiti in lista d'attesa</div>
                        <p className="text-sm text-tv-green-deep/75 mb-4 leading-relaxed">
                          Non ti impegna a nulla: se si aprono nuovi posti ti scriviamo, e decidi tu se venire.
                        </p>
                        <form onSubmit={submitWaitlist} className="flex flex-col gap-3">
                          <input
                            type="text" required aria-label="Nome e cognome" autoComplete="name" placeholder="Nome e cognome *"
                            value={waitlistForm.name}
                            onChange={e => setWaitlistForm(f => ({ ...f, name: e.target.value }))}
                            className="w-full px-4 py-3 rounded-xl border border-tv-green-deep/15 bg-tv-cream/40 text-sm focus:outline-none focus:border-tv-green-deep/40"
                          />
                          <input
                            type="email" required aria-label="Email" autoComplete="email" placeholder="Email *"
                            value={waitlistForm.email}
                            onChange={e => setWaitlistForm(f => ({ ...f, email: e.target.value }))}
                            className="w-full px-4 py-3 rounded-xl border border-tv-green-deep/15 bg-tv-cream/40 text-sm focus:outline-none focus:border-tv-green-deep/40"
                          />
                          <input
                            type="tel" aria-label="Telefono (opzionale)" autoComplete="tel" placeholder="Telefono (opzionale)"
                            value={waitlistForm.phone}
                            onChange={e => setWaitlistForm(f => ({ ...f, phone: e.target.value }))}
                            className="w-full px-4 py-3 rounded-xl border border-tv-green-deep/15 bg-tv-cream/40 text-sm focus:outline-none focus:border-tv-green-deep/40"
                          />
                          <div className="pt-1" data-testid="waitlist-num-persone">
                            <div className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/75 mb-2">Quante persone siete?</div>
                            <div className="flex gap-2 flex-wrap">
                              {[1, 2, 3, 4, 5, 6].map(n => (
                                <button
                                  key={n}
                                  type="button"
                                  onClick={() => handleNumPersone(n)}
                                  aria-pressed={numPersone === n}
                                  className={`w-10 h-10 rounded-2xl border-2 font-bold text-sm transition-all ${
                                    numPersone === n
                                      ? "border-tv-bordeaux bg-tv-bordeaux/10 text-tv-bordeaux"
                                      : "border-tv-green-deep/15 text-tv-green-deep/75 hover:border-tv-green-deep/30"
                                  }`}
                                >{n}</button>
                              ))}
                            </div>
                          </div>
                          {ospiti.slice(0, numPersone - 1).map((g, i) => (
                            <div key={i} className="pt-3 border-t border-tv-green-deep/10 space-y-2">
                              <div className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/75">
                                {(g.nome || g.cognome) ? `${g.nome} ${g.cognome}`.trim() : `Persona ${i + 2}`}
                              </div>
                              <div className="grid grid-cols-2 gap-2">
                                <input required aria-label={`Nome persona ${i + 2}`} placeholder="Nome *" value={g.nome} onChange={e => updateOspite(i, "nome", e.target.value)}
                                  className="w-full px-4 py-3 rounded-xl border border-tv-green-deep/15 bg-tv-cream/40 text-sm focus:outline-none focus:border-tv-green-deep/40" />
                                <input required aria-label={`Cognome persona ${i + 2}`} placeholder="Cognome *" value={g.cognome} onChange={e => updateOspite(i, "cognome", e.target.value)}
                                  className="w-full px-4 py-3 rounded-xl border border-tv-green-deep/15 bg-tv-cream/40 text-sm focus:outline-none focus:border-tv-green-deep/40" />
                              </div>
                              <input type="email" required={!!event.solo_soci} aria-label={`Email persona ${i + 2}`}
                                placeholder={event.solo_soci ? "Email da socio/a *" : "Email (opzionale)"} value={g.email} onChange={e => updateOspite(i, "email", e.target.value)}
                                className="w-full px-4 py-3 rounded-xl border border-tv-green-deep/15 bg-tv-cream/40 text-sm focus:outline-none focus:border-tv-green-deep/40" />
                            </div>
                          ))}
                          <PrivacyCheckbox
                            id="waitlist-privacy"
                            checked={waitlistPrivacy}
                            onChange={e => setWaitlistPrivacy(e.target.checked)}
                            purpose="iscrivermi alla lista di attesa di questo evento"
                          />
                          <button type="submit" disabled={submittingWaitlist}
                            className="btn-tv w-full py-3 rounded-full bg-tv-bordeaux text-tv-cream font-bold text-sm flex items-center justify-center gap-2 hover:bg-tv-bordeaux/90 transition-colors disabled:opacity-50">
                            {submittingWaitlist ? <><span className="animate-spin inline-block w-4 h-4 border-2 border-tv-cream/40 border-t-tv-cream rounded-full" /> Iscrizione...</> : numPersone > 1 ? `Tienici ${numPersone} posti in lista` : "Tienimi un posto in lista"}
                          </button>
                          {soloSociError && (
                            <div className="mt-3 p-4 rounded-2xl bg-tv-bordeaux/8 border border-tv-bordeaux/20 text-sm text-tv-green-deep leading-relaxed">
                              <div className="font-bold text-tv-bordeaux mb-1">Evento riservato ai soci</div>
                              <p className="text-xs text-tv-green-deep/75 mb-3">
                                {typeof soloSociError === "string" ? soloSociError : "La tua email non risulta tra i soci di Trama Viva. Per partecipare devi prima diventare socio."}
                              </p>
                              <a
                                href="https://www.tramavivaaps.com/iscrizione"
                                target="_blank"
                                rel="noreferrer"
                                className="inline-block text-xs font-bold px-4 py-2 rounded-full bg-tv-bordeaux text-white hover:bg-tv-bordeaux/80 transition-colors"
                              >
                                Richiedi l'iscrizione →
                              </a>
                            </div>
                          )}
                        </form>
                      </>
                    )}
                  </div>
                </div>
              ) : doneParziale ? (
                <div className="flex flex-col gap-4" data-testid="event-detail-partial">
                  <div className="bg-tv-green-deep text-tv-cream rounded-[2rem] p-7">
                    <div className="flex justify-center mb-5">
                      <div className="w-16 h-16 rounded-full bg-tv-cream/20 flex items-center justify-center text-4xl">✅</div>
                    </div>
                    <div className="font-display font-black text-xl text-center">
                      {doneParziale.confirmed_num} {doneParziale.confirmed_num === 1 ? "posto prenotato" : "posti prenotati"}!
                    </div>
                    <p className="mt-2 text-sm opacity-90 text-center">
                      Ti confermiamo la partecipazione entro 24h via email.
                    </p>
                  </div>
                  <div className="bg-amber-50 border border-amber-200 rounded-[2rem] p-6 text-center">
                    <div className="text-3xl mb-2">⏳</div>
                    <div className="font-display font-black text-base text-amber-800">
                      {doneParziale.waitlist_num} {doneParziale.waitlist_num === 1 ? "persona in lista d'attesa" : "persone in lista d'attesa"}
                    </div>
                    <p className="mt-2 text-sm text-amber-700 leading-relaxed">
                      I posti disponibili non erano sufficienti per tutto il gruppo.
                      {doneParziale.waitlist_num === 1 ? " Chi resta" : " Chi resta"} in lista d'attesa verrà contattato appena si libera un posto.
                    </p>
                  </div>
                </div>
              ) : done ? (
                <div className="bg-tv-green-deep text-tv-cream rounded-[2rem] p-7" data-testid="event-detail-success">
                  <div className="flex justify-center mb-5">
                    <div className="w-16 h-16 rounded-full bg-tv-cream/20 flex items-center justify-center text-4xl">
                      ✅
                    </div>
                  </div>
                  <div className="font-display font-black text-2xl text-center">Richiesta inviata!</div>
                  <p className="mt-2 text-sm opacity-90 text-center">
                    Ti confermiamo la partecipazione entro 24h via email.
                  </p>
                  <div className="my-5 border-t border-tv-cream/30" />
                  <div className="space-y-2 text-sm">
                    <div className="flex items-start gap-2">
                      <span>📅</span>
                      <span className="font-semibold">{event.title}</span>
                    </div>
                    {(event.date || event.time) && (
                      <div className="flex items-start gap-2">
                        <span>🕐</span>
                        <span>
                          {event.date ? fmtDate(event.date) : ""}
                          {event.date && event.time ? " · " : ""}
                          {event.time || ""}
                        </span>
                      </div>
                    )}
                    {(event.location || event.maps_url) && (
                      <div className="flex items-start gap-2">
                        <span>📍</span>
                        <PlaceLink place={event.location} url={event.maps_url} />
                      </div>
                    )}
                  </div>
                  <p className="mt-5 text-xs opacity-75 leading-relaxed">
                    Nel frattempo, controlla la tua casella email per una copia della richiesta.
                  </p>
                  <p className="mt-4 text-xs opacity-70">Aggiungi al calendario:</p>
                  <div className="mt-2 flex flex-wrap justify-center gap-2">
                    <a href={icsUrl(event)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-tv-cream/20 hover:bg-tv-cream/30 text-tv-cream font-bold text-xs transition-colors">
                      🍎 Apple
                    </a>
                    <a href={googleCalendarUrl(event)} target="_blank" rel="noopener noreferrer"
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-tv-cream/20 hover:bg-tv-cream/30 text-tv-cream font-bold text-xs transition-colors">
                      G&nbsp; Google
                    </a>
                    <a href={icsUrl(event)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-tv-cream/20 hover:bg-tv-cream/30 text-tv-cream font-bold text-xs transition-colors">
                      📧 Outlook
                    </a>
                  </div>
                  <Link
                    to="/eventi"
                    className="mt-4 inline-flex items-center gap-2 px-5 py-3 rounded-full bg-tv-cream/20 hover:bg-tv-cream/30 text-tv-cream font-bold text-sm transition-colors"
                  >
                    Vedi altri eventi
                  </Link>
                </div>
              ) : (
                <form
                  onSubmit={submit}
                  data-testid="event-detail-form"
                  className="bg-white rounded-[2rem] p-5 sm:p-7 border border-tv-green-deep/10 shadow-[0_18px_40px_-28px_rgba(45,58,24,0.45)]"
                >
                  <div className="font-display font-black text-2xl text-tv-green-deep">
                    Prenota il tuo posto
                  </div>
                  <p className="mt-1 text-sm text-tv-green-deep/75">
                    Bastano nome ed email: ti confermiamo entro 24 ore.
                  </p>
                  {event.solo_soci && (
                    <div className="mt-3 p-3 rounded-2xl bg-tv-sky/40 border border-tv-green-deep/10 text-xs text-tv-green-deep leading-relaxed">
                      ℹ️ Evento riservato ai soci. Inserisci l'email con cui sei registrato/a — oppure{" "}
                      <a href="https://www.tramavivaaps.com/iscrizione" target="_blank" rel="noreferrer" className="underline font-bold hover:text-tv-bordeaux">iscriviti qui</a>.
                    </div>
                  )}
                  <div className="mt-5 space-y-3">
                    <input
                      data-testid="detail-form-name"
                      required
                      aria-label="Nome e cognome"
                      autoComplete="name"
                      placeholder="Nome e cognome"
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      className="w-full px-4 py-3 rounded-2xl bg-tv-cream/40 border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep"
                    />
                    <input
                      data-testid="detail-form-email"
                      required
                      type="email"
                      aria-label="Email"
                      autoComplete="email"
                      placeholder="Email"
                      value={form.email}
                      onChange={(e) => setForm({ ...form, email: e.target.value })}
                      className="w-full px-4 py-3 rounded-2xl bg-tv-cream/40 border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep"
                    />
                    <input
                      data-testid="detail-form-phone"
                      aria-label="Telefono (opzionale)"
                      autoComplete="tel"
                      placeholder="Telefono (opzionale)"
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      className="w-full px-4 py-3 rounded-2xl bg-tv-cream/40 border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep"
                    />
                    <input
                      data-testid="detail-form-referral"
                      aria-label="Chi ti ha parlato dell'evento? (opzionale)"
                      placeholder="Chi ti ha parlato dell'evento? (opzionale)"
                      value={form.referral || ""}
                      onChange={(e) => setForm({ ...form, referral: e.target.value })}
                      className="w-full px-4 py-3 rounded-2xl bg-tv-cream/40 border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep"
                    />
                    {showNote || form.message ? (
                      <textarea
                        data-testid="detail-form-message"
                        aria-label="Una nota per noi (opzionale)"
                        placeholder="Allergie, esigenze, domande… (opzionale)"
                        rows={3}
                        autoFocus={showNote && !form.message}
                        value={form.message}
                        onChange={(e) => setForm({ ...form, message: e.target.value })}
                        className="w-full px-4 py-3 rounded-2xl bg-tv-cream/40 border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep resize-none"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setShowNote(true)}
                        data-testid="detail-form-message-toggle"
                        className="text-sm font-bold text-tv-green-deep/75 hover:text-tv-green-deep underline underline-offset-4 decoration-tv-green-deep/30"
                      >
                        + Aggiungi una nota per noi
                      </button>
                    )}
                  </div>

                  {/* Opzione personalizzata evento — persona principale */}
                  {event.opzioni_custom && (
                    <div className="mt-4 pt-4 border-t border-tv-green-deep/10">
                      <div className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/75 mb-2">
                        {form.name ? `${form.name} — ` : ""}{event.opzioni_label || "Seleziona un'opzione"} *
                      </div>
                      <div className="flex flex-col gap-2">
                        {event.opzioni_custom.split(",").map(opt => opt.trim()).filter(Boolean).map(opt => (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setOpzioneScelta(opt)}
                            className={`px-4 py-3 rounded-2xl border-2 text-sm text-left transition-all ${
                              opzioneScelta === opt
                                ? "border-tv-green bg-tv-green/10 text-tv-green-deep font-bold"
                                : "border-tv-green-deep/15 bg-tv-cream/40 text-tv-green-deep/75 hover:border-tv-green-deep/30"
                            }`}
                          >
                            {opzioneScelta === opt ? "✓ " : ""}{opt}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Quante persone */}
                  <div className="mt-4 pt-4 border-t border-tv-green-deep/10">
                    <div className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/75 mb-2">Quante persone partecipano?</div>
                    <div className="flex gap-2 flex-wrap">
                      {[1,2,3,4,5,6].map(n => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => handleNumPersone(n)}
                          className={`w-10 h-10 rounded-2xl border-2 font-bold text-sm transition-all ${
                            numPersone === n
                              ? "border-tv-green bg-tv-green/10 text-tv-green-deep"
                              : "border-tv-green-deep/15 text-tv-green-deep/75 hover:border-tv-green-deep/30"
                          }`}
                        >{n}</button>
                      ))}
                    </div>
                  </div>

                  {/* Dati ospiti */}
                  {ospiti.map((g, i) => (
                    <div key={i} className="mt-4 pt-4 border-t border-tv-green-deep/10">
                      <div className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/75 mb-2">
                        {(g.nome || g.cognome) ? `${g.nome} ${g.cognome}`.trim() : `Persona ${i + 2}`}
                      </div>
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <input required placeholder="Nome *" value={g.nome} onChange={e => updateOspite(i, "nome", e.target.value)} className="px-4 py-3 rounded-2xl bg-tv-cream/40 border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" />
                          <input required placeholder="Cognome *" value={g.cognome} onChange={e => updateOspite(i, "cognome", e.target.value)} className="px-4 py-3 rounded-2xl bg-tv-cream/40 border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" />
                        </div>
                        <div>
                          <p className="text-[11px] text-tv-green-deep/75 mb-1.5 leading-snug">
                            {event.solo_soci
                              ? "Evento riservato ai soci: l'email dell'accompagnatore è obbligatoria e deve essere quella con cui è registrato/a come socio/a (diversa dalla tua). Se non è ancora socio/a, deve prima iscriversi."
                              : "Inserisci l'email dell'accompagnatore — riceverà tutte le informazioni sull'evento e gli aggiornamenti direttamente nella sua casella. Facoltativa, ma consigliata."}
                          </p>
                          <input required={!!event.solo_soci} placeholder={event.solo_soci ? "Email *" : "Email (opzionale)"} type="email" value={g.email} onChange={e => updateOspite(i, "email", e.target.value)} className="w-full px-4 py-3 rounded-2xl bg-tv-cream/40 border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" />
                        </div>
                        <input placeholder="Telefono (opzionale)" value={g.phone} onChange={e => updateOspite(i, "phone", e.target.value)} className="w-full px-4 py-3 rounded-2xl bg-tv-cream/40 border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep text-sm" />
                        {event.opzioni_custom && (
                          <div>
                            <div className="text-[11px] font-bold uppercase tracking-wider text-tv-green-deep/75 mb-1.5">
                              {(g.nome || g.cognome) ? `${g.nome} ${g.cognome}`.trim() : `Persona ${i + 2}`} — {event.opzioni_label || "Opzione"} *
                            </div>
                            <div className="flex flex-col gap-1.5">
                              {event.opzioni_custom.split(",").map(opt => opt.trim()).filter(Boolean).map(opt => (
                                <button key={opt} type="button"
                                  onClick={() => updateOspite(i, "opzione_scelta", opt)}
                                  className={`px-3 py-2 rounded-xl border-2 text-sm text-left transition-all ${
                                    g.opzione_scelta === opt
                                      ? "border-tv-green bg-tv-green/10 text-tv-green-deep font-bold"
                                      : "border-tv-green-deep/15 bg-tv-cream/40 text-tv-green-deep/75 hover:border-tv-green-deep/30"
                                  }`}>
                                  {g.opzione_scelta === opt ? "✓ " : ""}{opt}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}

                  {/* Contributo volontario */}
                  {event.contributo_volontario && (
                    <div className="mt-4 pt-4 border-t border-tv-green-deep/10">
                      <div className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/75 mb-1">Contributo volontario all'associazione</div>
                      <p className="text-xs text-tv-green-deep/75 mb-2">Facoltativo — ogni cifra è benvenuta 💚</p>
                      <div className="relative">
                        <input
                          type="number"
                          min="0"
                          step="1"
                          placeholder="Es. 5"
                          value={donazioneVolontaria}
                          onChange={e => setDonazioneVolontaria(e.target.value)}
                          className="w-full px-4 py-3 pr-10 rounded-2xl bg-tv-cream/40 border border-tv-green-deep/15 focus:border-tv-green outline-none text-tv-green-deep"
                        />
                        <span className="absolute right-4 top-1/2 -translate-y-1/2 text-tv-green-deep/75 font-bold">€</span>
                      </div>
                      {parseFloat(donazioneVolontaria) > 0 && (
                        <div className="mt-3">
                          <div className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/75 mb-2">Come vuoi pagare? *</div>
                          <div className="flex gap-2">
                            {[
                              { v: "bonifico", label: "🏦 Bonifico" },
                              { v: "elettronico", label: "💳 Carta" },
                            ].map(({ v, label }) => (
                              <button
                                key={v}
                                type="button"
                                onClick={() => setForm({ ...form, metodo_pagamento: v })}
                                className={`flex-1 px-2 py-2.5 rounded-2xl border-2 text-xs font-bold transition-all ${
                                  form.metodo_pagamento === v
                                    ? "border-tv-green bg-tv-green/10 text-tv-green-deep"
                                    : "border-tv-green-deep/15 bg-tv-cream/40 text-tv-green-deep/75 hover:border-tv-green-deep/30"
                                }`}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                          {form.metodo_pagamento === "bonifico" && (
                            <div className="mt-2 p-3 rounded-2xl bg-tv-cream border border-tv-green-deep/15">
                              <div className="text-xs font-bold text-tv-green-deep/75 mb-1">IBAN Trama Viva APS</div>
                              <div className="flex items-center gap-2">
                                <code className="text-xs font-mono text-tv-green-deep font-bold flex-1 break-all">IT48E3688801600100000059432</code>
                                <button type="button" onClick={copyIban} className="flex-shrink-0 p-1.5 rounded-xl bg-tv-green-deep/10 hover:bg-tv-green-deep/20 text-tv-green-deep transition-colors" title="Copia IBAN">
                                  <Copy size={13} />
                                </button>
                              </div>
                              <div className="text-xs text-tv-green-deep/75 mt-1">
                                Causale: Donazione {event.title}{form.name ? ` — ${form.name}` : ""}
                              </div>
                            </div>
                          )}
                          {form.metodo_pagamento === "elettronico" && (
                            <div className="mt-2 p-3 rounded-2xl bg-tv-cream border border-tv-green-deep/15">
                              <div className="text-xs font-bold text-tv-green-deep/75 mb-1">Pagamento sicuro via SumUp</div>
                              <div className="text-xs text-tv-green-deep/75">
                                Dopo aver inviato la richiesta, sarai reindirizzato al pagamento online.
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {event.contributo > 0 && (() => {
                    const inLoco = event.contributo_note === "Da versare direttamente alla struttura";
                    return (
                      <div className="pt-3 border-t border-tv-green-deep/10 space-y-3">
                        {inLoco ? (
                          <p className="text-sm text-tv-green-deep/75">
                            <span className="font-black text-tv-green-deep whitespace-nowrap">💶 {event.contributo}€</span>{" "}
                            a persona, da versare direttamente alla struttura
                          </p>
                        ) : null}
                        {event.non_rimborsabile && (
                          <div className="p-3 rounded-2xl bg-tv-orange/20 border border-tv-orange/40 text-xs text-tv-green-deep font-semibold">
                            ⚠️ Il contributo di {event.contributo}€ <strong>non è rimborsabile</strong>.
                          </div>
                        )}
                        {!inLoco && (
                          <div>
                            <div className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/75 mb-2">
                              Metodo di pagamento *
                            </div>
                            <div className="flex gap-2">
                              {[
                                { v: "contanti", label: "💵 Contanti" },
                                { v: "bonifico", label: "🏦 Bonifico" },
                                { v: "elettronico", label: "💳 Carta" },
                              ].map(({ v, label }) => (
                                <button
                                  key={v}
                                  type="button"
                                  onClick={() => setForm({ ...form, metodo_pagamento: v })}
                                  className={`flex-1 px-3 py-3 rounded-2xl border-2 text-sm font-bold transition-all ${
                                    form.metodo_pagamento === v
                                      ? "border-tv-green bg-tv-green/10 text-tv-green-deep"
                                      : "border-tv-green-deep/15 bg-tv-cream/40 text-tv-green-deep/75 hover:border-tv-green-deep/30"
                                  }`}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                        {form.metodo_pagamento === "bonifico" && (
                          <div className="p-3 rounded-2xl bg-tv-cream border border-tv-green-deep/15">
                            <div className="text-xs font-bold text-tv-green-deep/75 mb-1">IBAN Trama Viva APS</div>
                            <div className="flex items-center gap-2">
                              <code className="text-xs font-mono text-tv-green-deep font-bold flex-1 break-all">
                                IT48E3688801600100000059432
                              </code>
                              <button
                                type="button"
                                onClick={copyIban}
                                className="flex-shrink-0 p-1.5 rounded-xl bg-tv-green-deep/10 hover:bg-tv-green-deep/20 text-tv-green-deep transition-colors"
                                title="Copia IBAN"
                              >
                                <Copy size={13} />
                              </button>
                            </div>
                            <div className="text-xs text-tv-green-deep/75 mt-1">
                              Causale: {event.contributo_note || event.title}{form.name ? ` — ${form.name}` : ""}
                            </div>
                          </div>
                        )}
                        {form.metodo_pagamento === "elettronico" && (
                          <div className="p-3 rounded-2xl bg-tv-cream border border-tv-green-deep/15">
                            <div className="text-xs font-bold text-tv-green-deep/75 mb-1">Pagamento sicuro via SumUp</div>
                            <div className="text-xs text-tv-green-deep/75">
                              Dopo aver inviato la richiesta, sarai reindirizzato al pagamento online.
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                  <PrivacyCheckbox
                    id="detail-privacy"
                    className="mt-5"
                    checked={privacy}
                    onChange={e => setPrivacy(e.target.checked)}
                    purpose="gestire la mia prenotazione all'evento (e quella di eventuali accompagnatori, che ho informato)"
                  />
                  <button
                    type="submit"
                    disabled={submitting}
                    data-testid="detail-form-submit"
                    className="btn-tv w-full mt-4 px-5 py-4 rounded-full bg-tv-green-deep text-tv-cream font-bold disabled:opacity-60"
                  >
                    {submitting
                      ? "Invio…"
                      : `${numPersone > 1 ? `Richiedi ${numPersone} posti` : "Richiedi il mio posto"}${payNow ? ` · ${event.contributo * numPersone}€` : ""}`}
                  </button>
                  <RecaptchaNotice className="mt-3" />
                  {event.contributo > 0 && event.contributo_note !== "Da versare direttamente alla struttura" && (
                    <p className="mt-3 text-xs text-tv-green-deep/75 leading-relaxed">
                      Importo: {event.contributo}€ a persona, senza costi aggiuntivi. Per gli eventi con data fissa non è previsto il diritto di recesso (art. 59, comma 1, lettera n, Codice del consumo).
                      Prima di inviare leggi le{" "}
                      <a href="/condizioni" target="_blank" rel="noopener noreferrer" className="font-bold underline underline-offset-2">
                        condizioni di iscrizione, cancellazione e rimborso<span className="sr-only"> (si apre in una nuova scheda)</span>
                      </a>.
                    </p>
                  )}
                  {soloSociError && (
                    <div className="mt-3 p-4 rounded-2xl bg-tv-bordeaux/8 border border-tv-bordeaux/20 text-sm text-tv-green-deep leading-relaxed">
                      <div className="font-bold text-tv-bordeaux mb-1">Evento riservato ai soci</div>
                      <p className="text-xs text-tv-green-deep/75 mb-3">
                        {typeof soloSociError === "string" ? soloSociError : "La tua email non risulta tra i soci di Trama Viva. Per partecipare devi prima diventare socio."}
                      </p>
                      <a
                        href="https://www.tramavivaaps.com/iscrizione"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-block text-xs font-bold px-4 py-2 rounded-full bg-tv-bordeaux text-white hover:bg-tv-bordeaux/80 transition-colors"
                      >
                        Richiedi l'iscrizione →
                      </a>
                    </div>
                  )}
                </form>
              )}
              </div>
            </aside>
          </div>
        </div>
      </article>

      {/* Telefono: invito a prenotare sempre a portata di pollice, finché il modulo non è in vista */}
      {showStickyCta && (
        <div
          className={`md:hidden fixed inset-x-0 bottom-0 z-40 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] transition-transform duration-300 ease-out ${bookingReached ? "translate-y-[120%]" : "translate-y-0"}`}
          aria-hidden={bookingReached}
          data-testid="event-sticky-cta"
        >
          <div className="mx-auto max-w-md flex items-center gap-3 rounded-full bg-tv-orange text-tv-green-deep pl-5 pr-1.5 py-1.5 ring-1 ring-tv-green-deep/10 shadow-[0_12px_32px_-8px_rgba(160,90,10,0.55)]">
            <div className="min-w-0 flex-1 leading-tight">
              <div className="font-display font-black text-base">
                {event.contributo > 0 ? `${event.contributo}€` : "Gratis"}
                {event.contributo > 0 && <span className="ml-1 text-[11px] font-semibold opacity-80">a persona</span>}
              </div>
              <div className={`text-[11px] truncate ${urgency && !soldOut ? "font-bold" : "font-medium opacity-80"}`}>
                {urgency || whenShort}
              </div>
            </div>
            <a
              href="#prenota"
              onClick={goToBooking}
              tabIndex={bookingReached ? -1 : 0}
              className="btn-tv shrink-0 inline-flex items-center gap-1.5 rounded-full bg-tv-green-deep px-5 py-3 text-sm font-bold text-tv-cream"
            >
              {soldOut ? "Lista d'attesa" : "Prenota"} <ArrowRight size={15} aria-hidden="true" />
            </a>
          </div>
        </div>
      )}
      <Footer />
    </div>
  );
};

export default EventoDettaglio;
