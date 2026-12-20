import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import {
  ArrowRight, BookOpen, Briefcase, Laptop, Leaf, Scissors, ShieldPlus, Sparkles, Users, Heart, Palette, Mountain,
} from "lucide-react";

// «Di cosa ci occupiamo» sono gli ambiti d'azione della pagina Progetti (si cambiano dall'admin).
// Icone e colori come in Progetti.jsx, ripetuti qui per non caricare quella pagina nella home.
const ICONS = {
  users: Users, book: BookOpen, scissors: Scissors, shield: ShieldPlus, leaf: Leaf, laptop: Laptop,
  briefcase: Briefcase, heart: Heart, palette: Palette, mountain: Mountain,
};
const CHIPS = {
  green: "bg-tv-green text-tv-green-deep",
  bordeaux: "bg-tv-bordeaux text-tv-cream",
  orange: "bg-tv-orange text-tv-green-deep",
  sky: "bg-tv-sky text-tv-green-deep",
  deep: "bg-tv-cream/15 text-tv-cream",
  mint: "bg-tv-mint text-tv-green-deep",
};
// Prima che arrivino quelli veri (e se la richiesta non va)
const FALLBACK_AMBITI = [
  { slug: "socialita", name: "Socialità", icon: "users", color: "green" },
  { slug: "cultura", name: "Cultura", icon: "book", color: "bordeaux" },
  { slug: "artigianato", name: "Artigianato", icon: "scissors", color: "orange" },
  { slug: "salute-e-sicurezza", name: "Salute e Sicurezza", icon: "shield", color: "sky" },
  { slug: "ambiente-e-natura", name: "Ambiente e Natura", icon: "leaf", color: "deep" },
];

const useAmbiti = () => {
  const [ambiti, setAmbiti] = useState(FALLBACK_AMBITI);
  useEffect(() => {
    let alive = true;
    axios.get(`${process.env.REACT_APP_BACKEND_URL}/api/ambiti`)
      .then((r) => { if (alive && Array.isArray(r.data) && r.data.length) setAmbiti(r.data); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);
  return ambiti;
};

const AmbitiList = () => {
  const ambiti = useAmbiti();
  return (
    <ul className="space-y-2" data-testid="chi-siamo-ambiti">
      {ambiti.map((a) => {
        const Icon = ICONS[a.icon] || Sparkles;
        return (
          <li key={a.slug}>
            <Link
              to={`/progetti#${a.slug}`}
              className="group flex items-center gap-4 rounded-2xl px-3 py-2.5 -mx-3 transition-colors hover:bg-tv-cream/[0.07]"
            >
              <span className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${CHIPS[a.color] || CHIPS.green}`}>
                <Icon size={20} strokeWidth={2.2} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-display font-black text-lg leading-tight">{a.name}</span>
                {a.heart_title && <span className="block text-sm text-tv-cream/65 leading-snug truncate">{a.heart_title}</span>}
              </span>
              <ArrowRight size={16} aria-hidden="true" className="shrink-0 text-tv-cream/40 transition-all group-hover:text-tv-orange group-hover:translate-x-0.5" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
};

export const ChiSiamo = () => (
  <section
    id="chi-siamo"
    data-testid="chi-siamo-section"
    className="relative py-12 md:py-16 bg-tv-cream scroll-mt-20"
  >
    <div className="mx-auto max-w-7xl px-6 md:px-10">
      {/* Titolo e punto di partenza */}
      <div className="grid md:grid-cols-12 gap-x-10 gap-y-8 items-end">
        <div className="md:col-span-7">
          <div className="text-xs font-bold uppercase tracking-[0.3em] text-tv-bordeaux mb-4">
            Chi siamo
          </div>
          <h2 className="font-display font-black text-4xl md:text-5xl lg:text-6xl leading-[0.95] text-tv-green-deep">
            Un'APS che{" "}
            <span className="italic font-light text-tv-bordeaux">tesse</span>,
            non predica.
          </h2>
        </div>
      </div>

      {/* Missione e rimando ai progetti */}
      <div className="relative mt-8 md:mt-10 bg-tv-green-deep text-tv-cream rounded-[2.5rem] overflow-hidden" data-testid="chi-siamo-missione">
        {/* Fili decorativi */}
        <div className="absolute inset-0 opacity-[0.07] pointer-events-none" aria-hidden="true">
          <svg viewBox="0 0 1000 400" className="w-full h-full" preserveAspectRatio="none">
            <g stroke="#F9ECD4" strokeWidth="1.2" fill="none">
              {Array.from({ length: 12 }).map((_, i) => (
                <path key={i} d={`M0 ${i * 36} Q 500 ${i * 36 + 70} 1000 ${i * 36}`} />
              ))}
            </g>
          </svg>
        </div>
        <div className="absolute -top-24 -right-24 w-72 h-72 rounded-full bg-tv-orange/15 blur-3xl pointer-events-none" aria-hidden="true" />

        <div className="relative grid md:grid-cols-12 gap-8 md:gap-10 p-8 md:p-12">
          <div className="md:col-span-7 flex flex-col">
            <h3 className="text-xs font-bold uppercase tracking-[0.3em] text-tv-orange mb-4">La nostra missione</h3>
            <p className="font-display font-black text-2xl md:text-3xl leading-tight">
              Nessuno ci guadagna:{" "}
              <span className="italic font-light text-tv-orange">tutto torna alla comunità.</span>
            </p>
            <p className="mt-4 text-base md:text-lg leading-relaxed text-tv-cream/85">
              Trama Viva è un'associazione senza scopo di lucro: quote e contributi servono solo a far vivere
              le attività, organizzate soprattutto da volontari. Siamo un'<b className="text-tv-cream">APS</b>,
              cioè un'associazione di promozione sociale iscritta al Registro Unico Nazionale del Terzo Settore:
              un ente riconosciuto che lavora per la comunità, con attività culturali, ricreative e di benessere
              aperte a tutte le età.
            </p>
            <div className="mt-5 flex flex-wrap gap-2 text-xs font-bold">
              <span className="px-3 py-1.5 rounded-full bg-tv-cream/10 border border-tv-cream/15">APS senza scopo di lucro</span>
              <span className="px-3 py-1.5 rounded-full bg-tv-cream/10 border border-tv-cream/15">Iscritta al RUNTS</span>
              <span className="px-3 py-1.5 rounded-full bg-tv-cream/10 border border-tv-cream/15">Attività per tutte le età</span>
            </div>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link
                to="/progetti"
                data-testid="chi-siamo-progetti-link"
                className="btn-tv inline-flex items-center gap-2 px-6 py-3 rounded-full font-bold bg-tv-sky text-tv-green-deep hover:bg-tv-sky/85"
              >
                Scopri i nostri progetti <ArrowRight size={16} aria-hidden="true" />
              </Link>
              <Link
                to="/supportaci"
                className="btn-tv inline-flex items-center gap-2 px-6 py-3 rounded-full font-bold bg-tv-orange text-tv-green-deep hover:bg-tv-orange/85"
              >
                Supportaci
              </Link>
            </div>
          </div>

          <div className="md:col-span-5">
            <div className="h-full rounded-[2rem] bg-tv-cream/[0.06] border border-tv-cream/10 p-6 md:p-7">
              <h3 className="text-xs font-bold uppercase tracking-[0.3em] text-tv-cream/80 mb-3">Di cosa ci occupiamo</h3>
              <AmbitiList />
            </div>
          </div>
        </div>
      </div>

    </div>
  </section>
);

export default ChiSiamo;
