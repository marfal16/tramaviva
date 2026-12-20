import { BookOpen, Film, Dices, Mountain, Volleyball } from "lucide-react";

// Aggiungi qui i nuovi club: tutti i componenti li leggono da questo file.
// I club sono gruppi di persone con una passione in comune (i progetti, invece, sono misure concrete
// dell'associazione). Nella pagina «Ambiti e progetti» ogni club compare negli ambiti indicati in `ambiti`
// (lo slug dell'ambito, il primo è il principale), con `summary` e la prossima data degli eventi di `eventCategory`.
export const CLUBS_CONFIG = [
  {
    key: "club-del-libro",
    label: "Club del Libro",
    path: "/club-del-libro",
    icon: BookOpen,
    iconColor: "text-tv-green-deep",
    accent: "tv-green",
    ambiti: ["cultura"],
    eventCategory: "Club del Libro",
    summary: "Proponiamo e votiamo insieme la lettura del mese, poi ci ritroviamo per parlarne.",
  },
  {
    key: "cineforum",
    label: "Cineforum",
    path: "/cineforum",
    icon: Film,
    iconColor: "text-tv-sky",
    accent: "tv-sky",
    ambiti: ["cultura"],
    eventCategory: "Cineforum",
    summary: "Ogni mese un film scelto insieme, da guardare in compagnia e da commentare dopo i titoli di coda.",
  },
  {
    key: "la-trama-e-tratta",
    label: "La Trama è Tratta",
    path: "/la-trama-e-tratta",
    icon: Dices,
    iconColor: "text-tv-orange",
    accent: "tv-orange",
    // Nell'area soci non ha ancora una scheda propria (recensioni e voti sono solo di libri e film)
    areaSoci: false,
    ambiti: ["socialita"],
    eventCategory: "La Trama è Tratta",
    summary: "Serate a tema gioco: giochi da tavolo e party game, ma anche bowling e laser tag. Il dado è tratto.",
  },
  {
    key: "tramonti",
    label: "TRAMonti",
    path: "/tramonti",
    icon: Mountain,
    iconColor: "text-tv-green",
    accent: "tv-green",
    areaSoci: false,
    ambiti: ["ambiente-e-natura"],
    eventCategory: "TRAMonti",
    summary: "Il club delle passeggiate, dei trekking e di tutto quello che si fa all'aria aperta.",
  },
  {
    key: "bar-dello-sport",
    label: "Bar dello Sport",
    path: "/bar-dello-sport",
    icon: Volleyball,
    iconColor: "text-tv-sky",
    accent: "tv-sky",
    areaSoci: false,
    ambiti: ["salute-e-sicurezza"],
    eventCategory: "Bar dello Sport",
    summary: "Il gruppo WhatsApp in cui organizziamo insieme partite di calcetto, tennis, pallavolo, beach volley, padel e altro.",
  },
];
