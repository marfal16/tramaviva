import React, { useEffect, useState, useRef } from "react";
import { useLocation, useNavigate, Link } from "react-router-dom";
import { Logo } from "./Logo";
import {
  Menu, X, User, LogOut, ChevronDown, Heart, ArrowRight,
  Wine, Mountain, Stethoscope, Laptop, Palette, Users, Sparkles, BookOpen, Scissors, ShieldPlus, Leaf, Film, Briefcase, Bus, Fish, UtensilsCrossed, Music, Volleyball,
} from "lucide-react";
import UramakiIcon from "./UramakiIcon";
import { useAuth } from "../context/AuthContext";
import { CLUBS_CONFIG } from "../clubsConfig";

const CLUBS = CLUBS_CONFIG.map(c => ({ to: c.path, label: c.label, icon: c.icon, color: c.iconColor }));

const NAVBAR_HEIGHT = 80;

const API = process.env.REACT_APP_BACKEND_URL;

// Stesse icone che si scelgono per i progetti nell'admin (non importate da Progetti.jsx per non creare un giro di import)
const PROJECT_ICON = { wine: Wine, mountain: Mountain, stethoscope: Stethoscope, laptop: Laptop, heart: Heart, palette: Palette, users: Users, sparkles: Sparkles,
  book: BookOpen, scissors: Scissors, shield: ShieldPlus, leaf: Leaf, film: Film, briefcase: Briefcase, bus: Bus, fish: Fish, sushi: UramakiIcon, utensils: UtensilsCrossed, music: Music, volleyball: Volleyball };
const PROJECT_ICON_COLOR = { green: "text-tv-green-deep", bordeaux: "text-tv-bordeaux", orange: "text-tv-orange", sky: "text-tv-sky", deep: "text-tv-green-deep", mint: "text-tv-mint" };

// I progetti cambiano di rado: una sola richiesta per visita, condivisa da tutte le pagine
let projectsCache = null;
const loadProjects = () => {
  if (!projectsCache) {
    projectsCache = fetch(`${API}/api/projects`)
      .then(r => (r.ok ? r.json() : []))
      .then(d => (Array.isArray(d) ? d.filter(p => p.published !== false) : []))
      .catch(() => { projectsCache = null; return []; });
  }
  return projectsCache;
};

const useProjects = () => {
  const [projects, setProjects] = useState([]);
  useEffect(() => {
    let alive = true;
    loadProjects().then(d => { if (alive) setProjects(d); });
    return () => { alive = false; };
  }, []);
  return projects;
};

// Voci delle tendine: "Progetti" (le iniziative, con il link alla pagina con tutti) e "Club" (i gruppi di soci)
const ProjectsMenuItems = ({ projects, onPick, compact, mostra = "progetti" }) => {
  const item = compact
    ? "flex items-center gap-2.5 px-3 py-2.5 rounded-2xl text-sm font-semibold text-tv-green-deep hover:bg-tv-mint/40"
    : "flex items-center gap-3 px-4 py-2.5 text-sm font-semibold text-tv-green-deep hover:bg-tv-mint/30 transition-colors";
  if (mostra === "club") {
    return (
      <>
        {CLUBS.map(({ to, label, icon: Icon, color }) => (
          <Link key={to} to={to} onClick={onPick} className={item}>
            <Icon size={compact ? 14 : 15} className={color} aria-hidden="true" />
            {label}
          </Link>
        ))}
      </>
    );
  }
  return (
    <>
      {projects.map(p => {
        const Icon = PROJECT_ICON[p.icon] || Sparkles;
        return (
          <Link key={p.slug} to={p.page_url && p.page_url.startsWith("/") && !p.page_url.startsWith("//") ? p.page_url : `/progetti/${p.slug}`} onClick={onPick} className={item}>
            <Icon size={compact ? 14 : 15} className={PROJECT_ICON_COLOR[p.color] || "text-tv-green-deep"} aria-hidden="true" />
            {p.title}
          </Link>
        );
      })}
      <Link
        to="/progetti"
        onClick={onPick}
        className={compact
          ? "flex items-center gap-1.5 px-3 py-2.5 rounded-2xl text-sm font-bold text-tv-green-deep/75 hover:bg-tv-mint/40"
          : "mt-1 flex items-center gap-1.5 px-4 py-3 text-sm font-bold text-tv-green-deep/75 hover:text-tv-green-deep hover:bg-tv-mint/30 border-t border-tv-green-deep/10 transition-colors"}
      >
        Tutti i progetti <ArrowRight size={13} aria-hidden="true" />
      </Link>
    </>
  );
};

export const Navbar = () => {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [mobileProjectsOpen, setMobileProjectsOpen] = useState(false);
  const [clubsOpen, setClubsOpen] = useState(false);
  const [mobileClubsOpen, setMobileClubsOpen] = useState(false);
  const clubsRef = useRef();
  const userMenuRef = useRef();
  const projectsRef = useRef();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const projects = useProjects();

  useEffect(() => {
    const handleClick = e => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) setUserMenuOpen(false);
      if (projectsRef.current && !projectsRef.current.contains(e.target)) setProjectsOpen(false);
      if (clubsRef.current && !clubsRef.current.contains(e.target)) setClubsOpen(false);
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  useEffect(() => {
    const onKey = e => {
      if (e.key !== "Escape") return;
      setOpen(false); setProjectsOpen(false); setUserMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const handleLogout = () => { logout(); navigate("/"); setUserMenuOpen(false); };

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 30);
    window.addEventListener("scroll", onScroll);
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const isFirstRender = useRef(true);
  useEffect(() => {
    // Vecchi link alla sezione "Diventa socio" della home: ora è nella pagina Supportaci
    if (location.pathname === "/" && location.hash === "#iscrizione") {
      navigate("/supportaci#associati", { replace: true });
      return;
    }
    if (location.pathname === "/" && location.hash) {
      const hash = location.hash;
      const firstMount = isFirstRender.current;
      isFirstRender.current = false;
      const doScroll = () => {
        const el = document.querySelector(hash);
        if (!el) return;
        const top = el.getBoundingClientRect().top + window.pageYOffset - NAVBAR_HEIGHT;
        window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
      };
      // on first load: wait for fonts AND at least 150ms for React + layout to settle
      if (firstMount) Promise.all([document.fonts.ready, new Promise(r => setTimeout(r, 150))]).then(doScroll);
      else setTimeout(doScroll, 50);
    } else {
      isFirstRender.current = false;
    }
  }, [location, navigate]);

  useEffect(() => { if (!open) setMobileProjectsOpen(false); }, [open]);

  const isDetailPage = location.pathname !== "/";

  const scrollTo = (href) => (e) => {
    e.preventDefault();
    setOpen(false);
    if (isDetailPage) { window.location.href = "/" + href; return; }
    const el = document.querySelector(href);
    if (el) {
      const top = el.getBoundingClientRect().top + window.pageYOffset - NAVBAR_HEIGHT;
      window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
    }
  };

  const closeAll = () => { setOpen(false); setProjectsOpen(false); setClubsOpen(false); setUserMenuOpen(false); };

  const desktopLink = "px-4 py-2 rounded-full text-sm font-semibold text-tv-green-deep/80 hover:text-tv-green-deep hover:bg-tv-mint/40 transition-colors";
  const dropdownButton = (isOpen) => `flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-semibold transition-colors ${
    isOpen ? "bg-tv-mint/50 text-tv-green-deep" : "text-tv-green-deep/80 hover:text-tv-green-deep hover:bg-tv-mint/40"
  }`;
  const dropdownPanel = (isOpen, extra) => `absolute top-full mt-2 bg-white rounded-2xl border border-tv-green-deep/10 shadow-lg overflow-hidden z-50 transition-all duration-150 origin-top ${extra} ${
    isOpen ? "opacity-100 scale-y-100 pointer-events-auto visible" : "opacity-0 scale-y-95 pointer-events-none invisible"
  }`;
  const mobileLink = "px-4 py-3 rounded-2xl text-base font-semibold text-tv-green-deep hover:bg-tv-mint/40";

  return (
    <header
      data-testid="navbar"
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-500 ${scrolled ? "py-2" : "py-4"}`}
    >
      {/* relative qui perché il menu mobile è absolute rispetto a questo container */}
      <div className="mx-auto max-w-7xl px-4 md:px-8 relative">
        <div
          className={`flex items-center justify-between rounded-full px-4 md:px-6 py-3 backdrop-blur-xl transition-all duration-500 ${
            scrolled
              ? "bg-tv-cream/85 shadow-[0_8px_30px_-10px_rgba(5,47,23,0.25)] border border-tv-green-deep/10"
              : "bg-tv-cream/50 border border-tv-green-deep/5"
          }`}
        >
          <a href="/" onClick={scrollTo("#hero")} data-testid="navbar-logo-link" aria-label="Trama Viva, vai all'inizio della pagina">
            <Logo size={36} />
          </a>

          {/* ── Desktop nav ── */}
          <nav className="hidden xl:flex items-center gap-1 whitespace-nowrap" aria-label="Principale">
            <a href="#chi-siamo" onClick={scrollTo("#chi-siamo")} data-testid="nav-link-chi-siamo" className={desktopLink}>
              Chi siamo
            </a>

            {/* Tendina "Progetti": le iniziative dell'associazione */}
            <div className="relative" ref={projectsRef}>
              <button
                onClick={() => setProjectsOpen(o => !o)}
                aria-expanded={projectsOpen}
                aria-controls="projects-menu"
                data-testid="nav-link-progetti"
                className={dropdownButton(projectsOpen)}
              >
                Progetti
                <ChevronDown size={13} aria-hidden="true" className={`transition-transform duration-200 ${projectsOpen ? "rotate-180" : ""}`} />
              </button>
              <div id="projects-menu" data-testid="nav-projects-menu" className={dropdownPanel(projectsOpen, "left-0 w-64 py-1")}>
                <ProjectsMenuItems projects={projects} onPick={closeAll} />
              </div>
            </div>

            {/* Tendina "Club": i gruppi di soci che si incontrano */}
            <div className="relative" ref={clubsRef}>
              <button
                onClick={() => setClubsOpen(o => !o)}
                aria-expanded={clubsOpen}
                aria-controls="clubs-menu"
                data-testid="nav-link-club"
                className={dropdownButton(clubsOpen)}
              >
                Club
                <ChevronDown size={13} aria-hidden="true" className={`transition-transform duration-200 ${clubsOpen ? "rotate-180" : ""}`} />
              </button>
              <div id="clubs-menu" data-testid="nav-clubs-menu" className={dropdownPanel(clubsOpen, "left-0 w-60 py-1")}>
                <ProjectsMenuItems projects={projects} onPick={closeAll} mostra="club" />
              </div>
            </div>

            <a href="#eventi" onClick={scrollTo("#eventi")} data-testid="nav-link-eventi" className={desktopLink}>
              Eventi
            </a>

            <a href="#contatti" onClick={scrollTo("#contatti")} className={desktopLink}>
              Contatti
            </a>

            {user ? (
              <div className="relative ml-2" ref={userMenuRef}>
                <button
                  onClick={() => setUserMenuOpen(o => !o)}
                  aria-expanded={userMenuOpen}
                  aria-label={`Menu di ${user.name || "account"}`}
                  className="flex items-center gap-2 px-3 py-2 rounded-full border border-tv-green-deep/15 text-tv-green-deep hover:bg-tv-mint/40 transition-colors"
                >
                  {user.has_avatar ? (
                    <img src={user.avatar_url || `${API}/api/users/${user.id}/avatar`} alt="" className="w-6 h-6 rounded-full object-cover" />
                  ) : (
                    <div className="w-6 h-6 rounded-full bg-tv-green-deep text-tv-cream flex items-center justify-center text-xs font-black">
                      {user.name?.charAt(0)?.toUpperCase()}
                    </div>
                  )}
                  <span className="text-sm font-semibold max-w-[100px] truncate">{user.name?.split(" ")[0]}</span>
                  <ChevronDown size={13} aria-hidden="true" className={`transition-transform ${userMenuOpen ? "rotate-180" : ""}`} />
                </button>
                {userMenuOpen && (
                  <div className="absolute right-0 top-full mt-2 w-44 bg-white rounded-2xl border border-tv-green-deep/10 shadow-lg overflow-hidden z-50">
                    <Link to="/area-soci" onClick={() => setUserMenuOpen(false)}
                      className="flex items-center gap-2 px-4 py-3 text-sm text-tv-green-deep hover:bg-tv-mint/30 transition-colors">
                      <User size={14} /> Area soci
                    </Link>
                    <button onClick={handleLogout}
                      className="w-full flex items-center gap-2 px-4 py-3 text-sm text-tv-bordeaux hover:bg-tv-bordeaux/5 transition-colors border-t border-tv-green-deep/8">
                      <LogOut size={14} /> Esci
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <Link to="/login"
                className="ml-2 px-4 py-2.5 rounded-full text-sm font-bold text-tv-green-deep border border-tv-green-deep/25 hover:bg-tv-green-deep/5 transition-colors">
                Area soci
              </Link>
            )}
            {/* "Supportaci": la pagina con Dona e Associati */}
            <Link
              to="/supportaci"
              onClick={closeAll}
              data-testid="nav-cta-supportaci"
              className="btn-tv ml-1 px-5 py-2.5 rounded-full text-sm font-bold bg-tv-green-deep text-tv-cream hover:bg-tv-green-deep/85"
            >
              Supportaci
            </Link>
          </nav>

          <button
            className="xl:hidden p-2 rounded-full bg-tv-green-deep text-tv-cream"
            onClick={() => setOpen(!open)}
            aria-label={open ? "Chiudi menu" : "Apri menu"}
            aria-expanded={open}
            aria-controls="mobile-menu"
            data-testid="nav-mobile-toggle"
          >
            {open ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}
          </button>
        </div>

        {/* ── Mobile menu — absolute per non estendere l'header e bloccare i click ── */}
        <nav
          id="mobile-menu"
          aria-label="Menu mobile"
          className={`xl:hidden absolute top-full left-0 right-0 md:left-auto md:right-8 md:w-80 mt-2 rounded-3xl bg-tv-cream border border-tv-green-deep/10 p-4 flex flex-col gap-1 max-h-[calc(100dvh-6.5rem)] overflow-y-auto overscroll-contain transition-all duration-200 origin-top ${
            open ? "opacity-100 scale-y-100 pointer-events-auto visible" : "opacity-0 scale-y-95 pointer-events-none invisible"
          }`}
          data-testid="nav-mobile-menu"
        >
          <a href="#chi-siamo" onClick={scrollTo("#chi-siamo")} className={mobileLink} data-testid="nav-mobile-link-chi-siamo">
            Chi siamo
          </a>

          {/* "Progetti" e "Club" apribili */}
          <button
            onClick={() => setMobileProjectsOpen(o => !o)}
            aria-expanded={mobileProjectsOpen}
            data-testid="nav-mobile-link-progetti"
            className={`flex items-center justify-between w-full text-left ${mobileLink}`}
          >
            Progetti
            <ChevronDown size={16} aria-hidden="true" className={`transition-transform duration-200 ${mobileProjectsOpen ? "rotate-180" : ""}`} />
          </button>
          {mobileProjectsOpen && (
            <div className="ml-3 flex flex-col gap-0.5 border-l-2 border-tv-green-deep/10 pl-3" data-testid="nav-mobile-projects">
              <ProjectsMenuItems projects={projects} onPick={closeAll} compact />
            </div>
          )}

          <button
            onClick={() => setMobileClubsOpen(o => !o)}
            aria-expanded={mobileClubsOpen}
            data-testid="nav-mobile-link-club"
            className={`flex items-center justify-between w-full text-left ${mobileLink}`}
          >
            Club
            <ChevronDown size={16} aria-hidden="true" className={`transition-transform duration-200 ${mobileClubsOpen ? "rotate-180" : ""}`} />
          </button>
          {mobileClubsOpen && (
            <div className="ml-3 flex flex-col gap-0.5 border-l-2 border-tv-green-deep/10 pl-3" data-testid="nav-mobile-clubs">
              <ProjectsMenuItems projects={projects} onPick={closeAll} compact mostra="club" />
            </div>
          )}

          <a href="#eventi" onClick={scrollTo("#eventi")} className={mobileLink} data-testid="nav-mobile-link-eventi">
            Eventi
          </a>

          <a href="#contatti" onClick={scrollTo("#contatti")} className={mobileLink}>
            Contatti
          </a>
          {user ? (
            <>
              <Link to="/area-soci" onClick={closeAll}
                className="flex items-center gap-2 px-4 py-3 rounded-2xl text-base font-semibold text-tv-green-deep hover:bg-tv-mint/40">
                <User size={16} /> Area soci
              </Link>
              <button onClick={handleLogout}
                className="flex items-center gap-2 px-4 py-3 rounded-2xl text-base font-semibold text-tv-bordeaux hover:bg-tv-bordeaux/5">
                <LogOut size={16} /> Esci
              </button>
            </>
          ) : (
            <>
              <Link to="/login" onClick={closeAll}
                className="px-4 py-3 rounded-2xl text-base font-semibold text-tv-green-deep hover:bg-tv-mint/40">
                Area soci — Accedi
              </Link>
            </>
          )}

          {/* Supportaci: donare o associarsi */}
          <div className="mt-2 rounded-2xl bg-tv-green-deep/[0.05] p-3" data-testid="nav-mobile-supportaci">
            <Link to="/supportaci" onClick={closeAll} className="block px-1 pb-2 text-[10px] font-black uppercase tracking-widest text-tv-green-deep/70 hover:text-tv-green-deep">
              Supportaci
            </Link>
            <div className="grid grid-cols-2 gap-2">
              <Link to="/supportaci#dona" onClick={closeAll}
                className="flex items-center justify-center px-3 py-3 rounded-2xl text-base font-bold bg-tv-bordeaux text-tv-cream hover:bg-tv-bordeaux/90">
                Dona
              </Link>
              <Link to="/supportaci#associati" onClick={closeAll} data-testid="nav-mobile-cta"
                className="flex items-center justify-center px-3 py-3 rounded-2xl text-base font-bold bg-tv-orange text-tv-green-deep hover:bg-tv-orange/90">
                Associati
              </Link>
            </div>
          </div>
        </nav>
      </div>
    </header>
  );
};

export default Navbar;
