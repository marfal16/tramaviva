// La categoria di un evento è il nome del progetto o del club a cui appartiene
// (vedi backend/routes/progetti.py e clubsConfig.js). Qui i colori con cui compare
// su etichette e calendario. Un progetto nuovo senza colore qui usa quello di riserva.
export const CATEGORY_STYLE = {
  // progetti
  "Incontri & Eventi": { chip: "bg-tv-green text-tv-green-deep", dot: "#A7B94C" },
  "TramaTravel": { chip: "bg-tv-sky text-tv-green-deep", dot: "#8FC2E5" },
  "TramaRoll": { chip: "bg-[#F4C6C2] text-tv-bordeaux", dot: "#E0857D" },
  "Enogastronomia": { chip: "bg-[#7A2E3B] text-tv-cream", dot: "#7A2E3B", dark: true },
  "TramaByte": { chip: "bg-tv-mint text-tv-green-deep", dot: "#7FC4AE" },
  "Nota Viva": { chip: "bg-[#D8C8EC] text-tv-green-deep", dot: "#B49AD6" },
  "Laboratori Artistici": { chip: "bg-tv-orange text-tv-green-deep", dot: "#F99C2C" },
  "Bottega Trama Viva": { chip: "bg-[#FBD3A4] text-tv-green-deep", dot: "#F5BE7E" },
  "Giornate di sensibilizzazione": { chip: "bg-tv-bordeaux text-tv-cream", dot: "#5D1723", dark: true },
  // club
  "Club del Libro": { chip: "bg-[#E8CDD2] text-tv-bordeaux", dot: "#B5838D" },
  "Cineforum": { chip: "bg-[#C9DDF0] text-tv-green-deep", dot: "#A9C9E8" },
  // L'arancione è già dei laboratori: sulle card le serate giochi usano il verde scuro, la pagina del club l'arancione
  "La Trama è Tratta": { chip: "bg-tv-green-deep text-tv-cream", dot: "#2D3A18", dark: true },
  "TRAMonti": { chip: "bg-[#92C8B9] text-tv-green-deep", dot: "#92C8B9" },
  "Bar dello Sport": { chip: "bg-tv-mint text-tv-green-deep", dot: "#5FA88F" },
};

const FALLBACK = { chip: "bg-tv-sky text-tv-green-deep", dot: "#8FC2E5" };

export const categoryStyle = (category) => CATEGORY_STYLE[category] || FALLBACK;
export const categoryChip = (category) => categoryStyle(category).chip;
export const categoryDot = (category) => categoryStyle(category).dot;

// Nomi dei club usati nel codice (le serate giochi hanno «Porto io», le serate film la votazione)
export const GAMES_CATEGORY = "La Trama è Tratta";
