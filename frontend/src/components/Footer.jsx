import React from "react";
import { Link } from "react-router-dom";
import { Logo } from "./Logo";
import { Instagram, Mail, Facebook } from "lucide-react";

export const Footer = () => (
  <footer
    data-testid="footer"
    className="relative bg-tv-bordeaux text-tv-cream overflow-hidden"
  >
    <div className="absolute inset-0 opacity-10 pointer-events-none">
      <svg viewBox="0 0 1000 400" className="w-full h-full" preserveAspectRatio="none">
        <g stroke="#F9ECD4" strokeWidth="1" fill="none">
          {Array.from({ length: 20 }).map((_, i) => (
            <path
              key={i}
              d={`M0 ${i * 20} Q 500 ${i * 20 + 50} 1000 ${i * 20}`}
            />
          ))}
        </g>
      </svg>
    </div>
    <div className="relative mx-auto max-w-7xl px-6 md:px-10 py-6 md:py-7">
      <div className="grid md:grid-cols-12 gap-6">
        {/* Logo, motto e dati ufficiali dell'associazione */}
        <div className="md:col-span-5">
          <div className="flex items-center gap-4">
            <div className="shrink-0 bg-tv-cream rounded-2xl p-1.5">
              <Logo variant="full" size={72} />
            </div>
            <div className="font-display font-black text-xl md:text-2xl leading-[1.05]">
              Intrecciamo storie, persone,{" "}
              <span className="italic font-light">opportunità.</span>
            </div>
          </div>
          <div className="mt-4 space-y-0.5 text-xs opacity-80 leading-relaxed">
            <p>
              <span className="font-bold">TRAMA VIVA APS</span> · Associazione di Promozione Sociale senza scopo di lucro
            </p>
            <p>Sede legale: Via Pastrengo 36, 80042 Boscotrecase (NA) · C.F. 90117290636</p>
            <p>Iscritta al RUNTS, sezione APS, rep. n. 181646</p>
          </div>
        </div>

        <div className="md:col-span-4">
          <div className="text-xs font-bold uppercase tracking-widest opacity-70 mb-2">
            Esplora
          </div>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            {[
              ["/#chi-siamo", "Chi siamo"],
              ["/progetti", "Progetti"],
              ["/#eventi", "Eventi"],
              ["/#contatti", "Contatti"],
            ].map(([h, l]) => (
              <li key={h}>
                <a href={h} className="hover:text-tv-mint transition-colors">{l}</a>
              </li>
            ))}
            {[
              ["/club-del-libro", "Club del Libro"],
              ["/cineforum", "Cineforum"],
              ["/la-trama-e-tratta", "La Trama è Tratta"],
              ["/tramonti", "TRAMonti"],
              ["/bar-dello-sport", "Bar dello Sport"],
              ["/area-soci", "Area soci"],
              ["/supportaci", "Supportaci"],
            ].map(([to, l]) => (
              <li key={to}>
                <Link to={to} className="hover:text-tv-mint transition-colors">{l}</Link>
              </li>
            ))}
          </ul>
        </div>

        <div className="md:col-span-3">
          <div className="text-xs font-bold uppercase tracking-widest opacity-70 mb-2">
            Seguici
          </div>
          <div className="space-y-1.5">
            <a
              href="https://www.instagram.com/tramavivaaps/"
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
              data-testid="footer-instagram"
              className="flex items-center gap-2 hover:text-tv-mint transition-colors text-sm"
            >
              <Instagram size={16} /> @tramavivaaps
            </a>
            <a
              href="https://www.facebook.com/share/1DfEqcoruN/?mibextid=wwXIfr"
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
              data-testid="footer-facebook"
              className="flex items-center gap-2 hover:text-tv-mint transition-colors text-sm"
            >
              <Facebook size={16} /> Trama Viva APS
            </a>
            <a
              href="https://www.tiktok.com/@tramavivaaps"
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
              data-testid="footer-tiktok"
              className="flex items-center gap-2 hover:text-tv-mint transition-colors text-sm"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 12a4 4 0 1 0 4 4V4a5 5 0 0 0 5 5"/>
              </svg>
              @tramavivaaps
            </a>
            <a
              href="mailto:tramavivaaps@gmail.com"
              data-testid="footer-email"
              className="flex items-center gap-2 hover:text-tv-mint transition-colors text-sm"
            >
              <Mail size={16} /> tramavivaaps@gmail.com
            </a>
          </div>
        </div>
      </div>

      {/* Link legali e copyright sulla stessa riga */}
      <div className="mt-5 pt-3 border-t border-tv-cream/15 flex flex-col md:flex-row md:items-center md:justify-between gap-2 text-xs">
        <nav aria-label="Informazioni legali" className="flex flex-wrap gap-x-4 gap-y-1">
          <Link to="/privacy-policy" className="underline underline-offset-2 hover:text-tv-mint transition-colors">Privacy Policy</Link>
          <Link to="/cookie-policy" className="underline underline-offset-2 hover:text-tv-mint transition-colors">Cookie Policy</Link>
          <Link to="/condizioni" className="underline underline-offset-2 hover:text-tv-mint transition-colors">Condizioni di iscrizione e rimborso</Link>
          <Link to="/accessibilita" className="underline underline-offset-2 hover:text-tv-mint transition-colors">Accessibilità</Link>
        </nav>
        <div className="opacity-80">© {new Date().getFullYear()} APS Trama Viva — Ogni filo conta. Fatto con cura, amore e qualche caffè.</div>
      </div>

      {/* Attribuzione richiesta dai termini d'uso dell'API TMDB (locandine film del Cineforum) */}
      <div className="mt-3 flex items-start gap-3 text-[11px] leading-snug opacity-70">
        <a
          href="https://www.themoviedb.org"
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
          className="inline-block shrink-0 bg-tv-cream rounded-md px-2 py-1 mt-0.5"
        >
          <img src="/tmdb-logo.svg" alt="The Movie Database (TMDB)" width="80" height="6" style={{ width: 80, height: "auto" }} className="block" />
          <span className="sr-only"> (si apre in una nuova scheda)</span>
        </a>
        <p>
          <span lang="en">This product uses the TMDB API but is not endorsed or certified by TMDB.</span>{" "}
          (Questo prodotto usa le API di TMDB ma non è approvato né certificato da TMDB.){" "}
          Copertine e locandine appartengono ai rispettivi titolari e sono mostrate a scopo illustrativo: per segnalazioni o richieste di rimozione scrivi a{" "}
          <a href="mailto:tramavivaaps@gmail.com" className="underline underline-offset-2 hover:text-tv-mint transition-colors">tramavivaaps@gmail.com</a>.
        </p>
      </div>
    </div>
  </footer>
);

export default Footer;
