import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

// Fila orizzontale stile catalogo Netflix: niente barra di scorrimento, frecce ai lati quando c'è altro da vedere.
// Col dito si scorre come prima. size "lg" per le file di copertine, "sm" per i bottoni dei generi.
const ArrowRow = ({ children, label, size = "lg", className = "", listClassName = "" }) => {
  const ref = useRef(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);

  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    setCanLeft(el.scrollLeft > 4);
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    Array.from(el.children).forEach((c) => ro.observe(c));
    return () => ro.disconnect();
  }, [update, children]);

  const scroll = (dir) => {
    const el = ref.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(el.clientWidth * 0.85, 120), behavior: "smooth" });
  };

  const big = size === "lg";
  const btn = (dir) => {
    const visible = dir < 0 ? canLeft : canRight;
    const Icon = dir < 0 ? ChevronLeft : ChevronRight;
    return (
      <button
        type="button"
        onClick={() => scroll(dir)}
        aria-label={`${dir < 0 ? "Indietro" : "Avanti"}${label ? `: ${label}` : ""}`}
        tabIndex={visible ? 0 : -1}
        className={`absolute z-10 top-0 bottom-0 ${dir < 0 ? "left-0" : "right-0"} flex items-center
          ${big ? "w-12 md:w-14" : "w-10"} transition-opacity duration-200
          ${visible ? "opacity-100" : "opacity-0 pointer-events-none"}
          ${dir < 0 ? "justify-start bg-gradient-to-r" : "justify-end bg-gradient-to-l"} from-tv-cream via-tv-cream/80 to-transparent`}
      >
        <span className={`flex items-center justify-center rounded-full bg-tv-green-deep text-tv-cream shadow-lg
          hover:scale-110 transition-transform ${big ? "w-10 h-10 md:w-11 md:h-11" : "w-7 h-7"}`}>
          <Icon size={big ? 22 : 16} aria-hidden="true" />
        </span>
      </button>
    );
  };

  return (
    <div className={`relative group/arrow ${className}`}>
      {btn(-1)}
      <ul ref={ref} onScroll={update} role="list" aria-label={label}
        className={`flex overflow-x-auto no-scrollbar scroll-smooth snap-x ${listClassName}`}>
        {children}
      </ul>
      {btn(1)}
    </div>
  );
};

export default ArrowRow;
