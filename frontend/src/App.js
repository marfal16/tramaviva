import React, { Suspense, lazy, useEffect } from "react";
import "./App.css";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { Toaster, toast } from "sonner";
import Navbar from "./components/Navbar";
import Hero from "./components/Hero";
import ChiSiamo from "./components/ChiSiamo";
import Eventi from "./components/Eventi";
import { IscrizioneExpanded } from "./components/IscrizioneExpanded";
import Contatti from "./components/Contatti";
import Footer from "./components/Footer";
import { ClubDelLibro } from "./components/ClubDelLibro";
import { Cineforum } from "./components/Cineforum";
import { LibroDettaglio } from "./components/LibroDettaglio";
import { AuthProvider } from "./context/AuthContext";
import { Supportaci } from "./components/Donazioni";
import CookieBanner from "./components/CookieBanner";
import { initModalA11y } from "./lib/modalA11y";

// Pagine caricate solo quando servono: chi apre la home non scarica Admin (con la
// libreria Excel), Area Soci, login, pagine legali e dettagli. Restano nel bundle
// principale solo la home e ciò che la home usa.
//
// Dopo una nuova pubblicazione i file dei pezzi cambiano nome: chi aveva il sito già aperto (o una vecchia copia in
// memoria) chiede un file che non esiste più e la pagina resterebbe bianca. In quel caso si ricarica la pagina una
// volta, così il browser prende la versione nuova; se il problema resta, ci pensa ChunkErrorBoundary.
const RELOAD_KEY = "tv_chunk_reload";
const isChunkError = (err) =>
  /ChunkLoadError|Loading (CSS )?chunk|Unexpected token '<'|dynamically imported module/i.test(
    `${err?.name || ""} ${err?.message || ""}`
  );
const loadWithReload = (loader) =>
  loader().then(
    (m) => {
      try { sessionStorage.removeItem(RELOAD_KEY); } catch { /* storage non disponibile */ }
      return m;
    },
    (err) => {
      if (!isChunkError(err)) throw err;
      let alreadyTried = true;
      try {
        alreadyTried = sessionStorage.getItem(RELOAD_KEY) === "1";
        if (!alreadyTried) sessionStorage.setItem(RELOAD_KEY, "1");
      } catch { /* senza storage non si rischia un ciclo di ricariche */ }
      if (!alreadyTried) {
        window.location.reload();
        return new Promise(() => {}); // resta sul caricamento finché la pagina si ricarica
      }
      throw err;
    }
  );
const page = (loader) => lazy(() => loadWithReload(loader));
const named = (loader, name) => lazy(() => loadWithReload(loader).then((m) => ({ default: m[name] })));
const Admin = page(() => import("./components/Admin"));
const EventoDettaglio = page(() => import("./components/EventoDettaglio"));
const EventiArchivio = named(() => import("./components/EventiArchivio"), "EventiArchivio");
const ProgettiPage = named(() => import("./components/Progetti"), "ProgettiPage");
const ProgettoDettaglio = named(() => import("./components/Progetti"), "ProgettoDettaglio");
const LaTramaETratta = named(() => import("./components/LaTramaETratta"), "LaTramaETratta");
const Tramonti = named(() => import("./components/ClubSemplice"), "Tramonti");
const Ludoteca = named(() => import("./components/Ludoteca"), "Ludoteca");
const SentieriCatalogo = named(() => import("./components/Sentieri"), "SentieriCatalogo");
const SentieroScheda = named(() => import("./components/Sentieri"), "SentieroScheda");
const GiocoDettaglio = named(() => import("./components/GiocoDettaglio"), "GiocoDettaglio");
const Cineteca = named(() => import("./components/Cineteca"), "Cineteca");
const Libreria = named(() => import("./components/Libreria"), "Libreria");
const FilmScheda = named(() => import("./components/Cineteca"), "FilmScheda");
const LoginPage = named(() => import("./components/Auth"), "LoginPage");
const RegisterPage = named(() => import("./components/Auth"), "RegisterPage");
const ForgotPasswordPage = named(() => import("./components/Auth"), "ForgotPasswordPage");
const ResetPasswordPage = named(() => import("./components/Auth"), "ResetPasswordPage");
const AreaSoci = named(() => import("./components/AreaSoci"), "AreaSoci");
const CancellaPrenotazione = named(() => import("./components/CancellaPrenotazione"), "CancellaPrenotazione");
const PrivacyPolicy = named(() => import("./components/LegalPages"), "PrivacyPolicy");
const CookiePolicy = named(() => import("./components/LegalPages"), "CookiePolicy");
const ConditionsPage = named(() => import("./components/LegalPages"), "ConditionsPage");
const AccessibilityPage = named(() => import("./components/LegalPages"), "AccessibilityPage");

const PageFallback = () => (
  <div className="min-h-screen bg-tv-cream" aria-busy="true" aria-label="Caricamento pagina" />
);

// Se una pagina non si riesce a caricare (anche dopo la ricarica automatica) si mostra un messaggio con un pulsante,
// invece di una pagina bianca. Cambiando indirizzo l'errore si azzera, così la navigazione continua a funzionare.
class ChunkErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null, path: props.path };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  static getDerivedStateFromProps(props, state) {
    return props.path !== state.path ? { error: null, path: props.path } : null;
  }

  render() {
    if (!this.state.error) return this.props.children;
    const network = isChunkError(this.state.error);
    return (
      <div className="App bg-tv-cream min-h-screen flex items-center justify-center px-6">
        <main id="main" className="max-w-md text-center" role="alert">
          <h1 className="font-display font-black text-3xl md:text-4xl text-tv-green-deep">
            {network ? "Il sito è stato aggiornato" : "Qualcosa non ha funzionato"}
          </h1>
          <p className="mt-3 text-tv-green-deep/75">
            {network
              ? "Ricarica la pagina per vedere la versione più recente."
              : "Non siamo riusciti a mostrare questa pagina. Riprova tra un momento."}
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-6 py-3 rounded-full font-bold text-sm bg-tv-green-deep text-tv-cream hover:bg-tv-green-deep/85 transition-colors"
            >
              Ricarica la pagina
            </button>
            <a
              href="/"
              className="px-6 py-3 rounded-full font-bold text-sm bg-white text-tv-green-deep border border-tv-green-deep/15 hover:bg-tv-sky/30 transition-colors"
            >
              Torna alla home
            </a>
          </div>
        </main>
      </div>
    );
  }
}

const RouteErrorBoundary = ({ children }) => {
  const { pathname } = useLocation();
  return <ChunkErrorBoundary path={pathname}>{children}</ChunkErrorBoundary>;
};

const Home = () => {
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) e.target.classList.add("in-view");
        });
      },
      { threshold: 0.08 }
    );
    document.querySelectorAll(".reveal").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  return (
    <div className="App bg-tv-cream min-h-screen">
      <Navbar />
      <main id="main">
        <Hero />
        <ChiSiamo />
        <Eventi />
        <Contatti />
      </main>
      <Footer />
    </div>
  );
};

// Rileva il ritorno da SumUp (?paid=<id>) e conferma il pagamento solo se SumUp lo ha davvero incassato
const PaymentReturnHandler = () => {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paidId = params.get("paid");
    if (!paidId) return;

    // Rimuove il param dall'URL senza ricaricare la pagina
    const clean = new URL(window.location.href);
    clean.searchParams.delete("paid");
    window.history.replaceState({}, "", clean.toString());

    fetch(`${BACKEND_URL}/api/payments/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref_id: paidId }),
    })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error("verify failed"))))
      .then(data => {
        if (data.paid) {
          toast.success(
            data.kind === "registration"
              ? "Pagamento completato! La tua iscrizione è confermata."
              : "Pagamento completato! Grazie."
          );
        } else {
          toast.warning(
            "Il pagamento non risulta completato. Se hai interrotto l'operazione puoi riprovare; se invece hai pagato, scrivici e verificheremo.",
            { duration: 10000 }
          );
        }
      })
      .catch(() => {
        toast.warning(
          "Non siamo riusciti a verificare il pagamento. Se hai pagato, scrivici e verificheremo.",
          { duration: 10000 }
        );
      });
  }, []);
  return null;
};

const IscrizionePageWrapper = () => {
  useEffect(() => { window.scrollTo(0, 0); }, []);
  return (
    <div className="App bg-tv-cream min-h-screen">
      <Navbar />
      <main id="main"><IscrizioneExpanded /></main>
      <Footer />
    </div>
  );
};

const ClubDelLibroPageWrapper = () => {
  useEffect(() => { window.scrollTo(0, 0); }, []);
  return (
    <div className="App bg-tv-cream min-h-screen">
      <Navbar />
      <main id="main"><ClubDelLibro /></main>
      <Footer />
    </div>
  );
};

const CineforumPageWrapper = () => {
  useEffect(() => { window.scrollTo(0, 0); }, []);
  return (
    <div className="App bg-tv-cream min-h-screen">
      <Navbar />
      <main id="main"><Cineforum /></main>
      <Footer />
    </div>
  );
};

const LibroDettaglioPageWrapper = () => {
  useEffect(() => { window.scrollTo(0, 0); }, []);
  return (
    <div className="App bg-tv-cream min-h-screen">
      <Navbar />
      <main id="main"><LibroDettaglio /></main>
      <Footer />
    </div>
  );
};

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;

// Titolo della scheda per ogni pagina: chi usa uno screen reader lo sente a ogni cambio di pagina.
const DEFAULT_TITLE = document.title;
const ROUTE_TITLES = {
  "/eventi/archivio": "Archivio eventi",
  "/progetti": "Progetti",
  "/supportaci": "Supportaci",
  "/donazioni": "Supportaci",
  "/iscrizione": "Diventa socio",
  "/club-del-libro": "Club del Libro",
  "/cineforum": "Cineforum",
  "/cineforum/cineteca": "Cineteca · Cineforum",
  "/club-del-libro/libreria": "Libreria · Club del Libro",
  "/la-trama-e-tratta": "La Trama è Tratta",
  "/tramonti": "TRAMonti",
  "/tramonti/sentieri": "Sentieri campani · TRAMonti",
  "/la-trama-e-tratta/ludoteca": "Ludoteca · La Trama è Tratta",
  "/area-soci": "Area soci",
  "/login": "Accedi",
  "/registrati": "Crea il tuo account",
  "/password-dimenticata": "Password dimenticata",
  "/privacy-policy": "Informativa sulla privacy",
  "/cookie-policy": "Cookie policy",
  "/condizioni": "Condizioni di iscrizione e rimborso",
  "/accessibilita": "Dichiarazione di accessibilità",
};
const RouteTitle = () => {
  const { pathname } = useLocation();
  useEffect(() => {
    if (pathname === "/") document.title = DEFAULT_TITLE;
    else if (ROUTE_TITLES[pathname]) document.title = `${ROUTE_TITLES[pathname]} — APS Trama Viva`;
  }, [pathname]);
  return null;
};

function useHeartbeat() {
  useEffect(() => {
    // Identificativo casuale valido solo finché la scheda resta aperta (sessionStorage): non resta nel browser dopo la chiusura.
    let sessionId = null;
    try { sessionId = sessionStorage.getItem("tv_session_id"); } catch { /* storage non disponibile */ }
    if (!sessionId) {
      sessionId = Math.random().toString(36).slice(2) + Date.now().toString(36);
      try { sessionStorage.setItem("tv_session_id", sessionId); } catch { /* si usa solo in memoria */ }
    }
    // Ogni ping è un'invocazione della funzione serverless: si manda solo mentre la scheda
    // è visibile e qualcuno la sta usando, e al massimo ogni 2 minuti.
    const PING_MS = 120000;
    const IDLE_MS = 30 * 60 * 1000; // dopo 30 min senza interazioni la visita si considera finita
    let lastActivity = Date.now();
    let lastPing = 0;
    let timer = null;

    const isVisible = () => document.visibilityState === "visible";
    const send = () => {
      if (!isVisible() || Date.now() - lastActivity > IDLE_MS) return;
      lastPing = Date.now();
      fetch(`${BACKEND_URL}/api/heartbeat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_id: sessionId }),
      }).catch(() => {});
    };
    const start = () => {
      if (timer || !isVisible()) return;
      if (Date.now() - lastPing >= PING_MS) send();
      timer = setInterval(send, PING_MS);
    };
    const stop = () => {
      clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => (isVisible() ? start() : stop());
    const onActivity = () => {
      const wasIdle = Date.now() - lastActivity > IDLE_MS;
      lastActivity = Date.now();
      if (wasIdle && Date.now() - lastPing >= PING_MS) send();
    };

    const activityEvents = ["pointerdown", "keydown", "scroll", "touchstart"];
    document.addEventListener("visibilitychange", onVisibility);
    activityEvents.forEach((e) => window.addEventListener(e, onActivity, { passive: true }));
    start();
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
      activityEvents.forEach((e) => window.removeEventListener(e, onActivity));
    };
  }, []);
}

function App() {
  useHeartbeat();
  useEffect(() => initModalA11y(), []);
  return (
    <BrowserRouter>
      <AuthProvider>
        <a href="#main" className="skip-link">Salta al contenuto</a>
        <Toaster position="top-center" richColors />
        <PaymentReturnHandler />
        <RouteTitle />
        <CookieBanner />
        <RouteErrorBoundary>
        <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/progetti" element={<ProgettiPage />} />
          <Route path="/progetti/:slug" element={<ProgettoDettaglio />} />
          <Route path="/eventi/archivio" element={<EventiArchivio />} />
          <Route path="/eventi/:slug" element={<EventoDettaglio />} />
          <Route path="/iscrizione" element={<IscrizionePageWrapper />} />
          <Route path="/club-del-libro" element={<ClubDelLibroPageWrapper />} />
          <Route path="/club-del-libro/libreria" element={<Libreria />} />
          <Route path="/club-del-libro/:bookId" element={<LibroDettaglioPageWrapper />} />
          <Route path="/cineforum" element={<CineforumPageWrapper />} />
          <Route path="/cineforum/cineteca" element={<Cineteca />} />
          <Route path="/cineforum/film/:slug" element={<FilmScheda />} />
          <Route path="/la-trama-e-tratta" element={<LaTramaETratta />} />
          <Route path="/tramonti" element={<Tramonti />} />
          <Route path="/tramonti/sentieri" element={<SentieriCatalogo />} />
          <Route path="/tramonti/sentieri/:slug" element={<SentieroScheda />} />
          {/* Bar dello Sport era un club: ora è un progetto */}
          <Route path="/bar-dello-sport" element={<Navigate to="/progetti/bar-dello-sport" replace />} />
          <Route path="/la-trama-e-tratta/ludoteca" element={<Ludoteca />} />
          <Route path="/la-trama-e-tratta/giochi/:slug" element={<GiocoDettaglio />} />
          <Route path="/area-soci" element={<AreaSoci />} />
          <Route path="/supportaci" element={<Supportaci />} />
          <Route path="/donazioni" element={<Supportaci />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/registrati" element={<RegisterPage />} />
          <Route path="/password-dimenticata" element={<ForgotPasswordPage />} />
          <Route path="/reset-password/:token" element={<ResetPasswordPage />} />
          <Route path="/cancella/:token" element={<CancellaPrenotazione />} />
          <Route path="/privacy-policy" element={<PrivacyPolicy />} />
          <Route path="/cookie-policy" element={<CookiePolicy />} />
          <Route path="/condizioni" element={<ConditionsPage />} />
          <Route path="/accessibilita" element={<AccessibilityPage />} />
        </Routes>
        </Suspense>
        </RouteErrorBoundary>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
