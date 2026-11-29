import React from "react";
import { Link } from "react-router-dom";
import { Dices, Star, Users, Clock } from "lucide-react";

// Pezzi in comune tra ludoteca, scheda del gioco e "Porto io"
export const range = (a, b, unit = "") => (a && b && a !== b ? `${a}–${b}${unit}` : a || b ? `${a || b}${unit}` : "");
export const playersText = (g) => (g.players_min || g.players_max ? `${range(g.players_min, g.players_max)} giocatori` : "");
export const timeText = (g) => range(g.playtime_min, g.playtime_max, " min");
export const gameFacts = (g) => [playersText(g), timeText(g)].filter(Boolean).join(" · ");
export const gamePath = (slug) => `/la-trama-e-tratta/giochi/${slug}`;

export const GameCover = ({ game, className = "w-10 h-14" }) =>
  game?.cover_cdn ? (
    <img src={game.cover_cdn} alt="" loading="lazy" decoding="async" className={`${className} object-cover rounded-lg shrink-0 bg-tv-green-deep/10`} />
  ) : (
    <span className={`${className} rounded-lg shrink-0 bg-tv-orange/25 flex items-center justify-center`} aria-hidden="true">
      <Dices size={18} className="text-tv-green-deep/70" />
    </span>
  );

export const Stars = ({ value, size = 13, className = "" }) => (
  <span className={`inline-flex items-center gap-0.5 ${className}`} aria-hidden="true">
    {[1, 2, 3, 4, 5].map((i) => (
      <Star key={i} size={size} className={i <= Math.round(value) ? "fill-tv-orange text-tv-orange" : "text-tv-green-deep/25"} />
    ))}
  </span>
);

export const RatingLine = ({ rating, className = "" }) =>
  rating?.count ? (
    <span className={`inline-flex items-center gap-1.5 text-xs text-tv-green-deep/75 ${className}`}>
      <Stars value={rating.avg} size={12} />
      <span>
        <span className="sr-only">Voto medio </span>{rating.avg.toString().replace(".", ",")}
        <span className="text-tv-green-deep/55"> ({rating.count} {rating.count === 1 ? "recensione" : "recensioni"})</span>
      </span>
    </span>
  ) : null;

// Card della ludoteca: copertina verticale, titolo, giocatori, durata, voto
export const GameCard = ({ game, className = "" }) => (
  <Link
    to={gamePath(game.slug)}
    className={`group flex flex-col rounded-2xl bg-white border border-tv-green-deep/10 overflow-hidden hover:-translate-y-0.5 hover:shadow-[0_10px_28px_-14px_rgba(5,47,23,0.35)] transition-all ${className}`}
  >
    <div className="relative aspect-[3/4] bg-tv-green-deep/[0.06] overflow-hidden">
      {game.status === "provisional" && (
        <span className="absolute top-2 left-2 z-10 px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-tv-orange text-tv-green-deep">Nuovo</span>
      )}
      {game.cover_cdn ? (
        <img src={game.cover_cdn} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-tv-orange/20" aria-hidden="true">
          <Dices size={34} className="text-tv-green-deep/50" />
        </div>
      )}
    </div>
    <div className="p-3 flex flex-col gap-1 flex-1">
      <div className="text-sm font-bold text-tv-green-deep leading-tight line-clamp-2">{game.title}</div>
      <div className="flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] text-tv-green-deep/65">
        {playersText(game) && <span className="inline-flex items-center gap-1"><Users size={10} aria-hidden="true" />{range(game.players_min, game.players_max)}</span>}
        {timeText(game) && <span className="inline-flex items-center gap-1"><Clock size={10} aria-hidden="true" />{timeText(game)}</span>}
      </div>
      <RatingLine rating={game.rating} className="mt-auto pt-1" />
    </div>
  </Link>
);
