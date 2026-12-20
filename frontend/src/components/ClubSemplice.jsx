import React, { useEffect, useState } from "react";
import { Map as MapIcon, Mountain, Route } from "lucide-react";
import Navbar from "./Navbar";
import Footer from "./Footer";
import { isPast, sortPastDesc } from "./Eventi";
import { fetchEvents } from "../lib/eventsApi";
import { fetchSentieri, SentieroCard, SentieroMini } from "./Sentieri";
import {
  ClubBody, ClubHero, ClubSection, ClubNext, ClubNone, ClubNextSkeleton, ClubLater, ClubInvite, ClubPast,
  INSTAGRAM_URL, byDateAsc,
} from "./ClubLayout";

// Pagina del club TRAMonti, con lo schema comune dei club (ClubLayout.jsx).
// Le uscite sono gli eventi della categoria TRAMonti; ognuna può indicare un sentiero del catalogo.
const CATEGORY = "TRAMonti";
const TINT = "bg-tv-green";

export const Tramonti = () => {
  const [events, setEvents] = useState(null);
  const [sentieri, setSentieri] = useState([]);

  useEffect(() => {
    window.scrollTo(0, 0);
    fetchEvents().then((d) => setEvents(Array.isArray(d) ? d : [])).catch(() => setEvents([]));
    fetchSentieri().then(setSentieri);
  }, []);

  const mine = (events || []).filter((e) => e.category === CATEGORY);
  const upcoming = mine.filter((e) => !isPast(e.date)).sort(byDateAsc);
  const past = sortPastDesc(mine).slice(0, 8);
  const [next, ...later] = upcoming;
  const sentieroDi = (ev) => ev && sentieri.find((s) => s.id === ev.sentiero_id);

  // Dal catalogo: prima i sentieri dove siamo già stati, poi gli altri nell'ordine del catalogo
  const vetrina = [...sentieri].sort((a, b) => (b.uscite || []).length - (a.uscite || []).length).slice(0, 6);

  return (
    <div className="App bg-tv-cream min-h-screen">
      <Navbar />
      <main id="main">
        <ClubBody>
          <ClubHero
            Icon={Mountain} name="TRAMonti" tint={TINT}
            titleStart="Si parla meglio" titleEnd="quando si cammina"
            intro="TRAMonti è il club di chi ama stare all'aria aperta: passeggiate, trekking, sentieri del Vesuvio, tramonti al mare e picnic. Si va con un ritmo tranquillo, per godersi il percorso e la compagnia."
            kinds={["Passeggiate", "Trekking", "Escursioni sul Vesuvio", "Tramonti al mare", "Picnic", "…e tutto ciò che si fa all'aria aperta"]}
            group={{ href: INSTAGRAM_URL, label: "Seguici su Instagram" }}
            catalog={{ to: "/tramonti/sentieri", label: "Sentieri campani", Icon: MapIcon }}
          />

          <section className="mt-16 md:mt-20" aria-labelledby="club-prossimo">
            <h2 id="club-prossimo" className="sr-only">Prossima uscita</h2>
            {events === null ? <ClubNextSkeleton tint={TINT} /> : next ? (
              <ClubNext ev={next} label="Prossima uscita" tint={TINT}
                aside={sentieroDi(next) ? <SentieroMini s={sentieroDi(next)} /> : null} />
            ) : (
              <ClubNone Icon={Mountain} title="Nuove uscite in arrivo"
                text="Le prossime date le annunciamo prima su Instagram."
                link={{ href: INSTAGRAM_URL, label: "Seguici su Instagram" }} />
            )}
          </section>

          <ClubLater events={later} title="Le uscite successive" />

          <ClubInvite Icon={Route} tint={TINT}
            title="Proponi un sentiero"
            text="Conosci un percorso che vale la pena fare insieme? Scrivici: lo mettiamo in calendario."
            to="/#contatti" state={{ messaggio: "Ciao! Propongo un sentiero per TRAMonti: " }} label="Proponi" />

          {vetrina.length > 0 && (
            <ClubSection id="club-catalogo" label="Dal catalogo" title="Sentieri campani"
              text="Dal Vesuvio al Matese, con i dati delle schede ufficiali."
              action={{ to: "/tramonti/sentieri", label: "Vedi tutti i sentieri" }}>
              <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {vetrina.map((s) => <li key={s.id} className="flex"><SentieroCard s={s} className="w-full" /></li>)}
              </ul>
            </ClubSection>
          )}

          <ClubPast events={past} title="Dove siamo già stati" />
        </ClubBody>
      </main>
      <Footer />
    </div>
  );
};

export default Tramonti;
