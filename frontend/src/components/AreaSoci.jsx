import React, { useState, useEffect, useRef, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { toast } from "sonner";
import {
  LogOut, Camera, Edit2, Check, X, Calendar, ChevronRight,
  Loader2, Lock, Star, BookOpen, Film, MessageSquare, ThumbsUp, Award,
  Heart, Send, Trash2, ImagePlus, Users, Trophy, Gift, Plus, ShieldCheck
} from "lucide-react";
import Navbar from "./Navbar";
import CoverSearchWidget from "./CoverSearchWidget";
import CatalogTitleInput, { fillFromCatalog } from "./CatalogTitleInput";
import { BOOK_GENRES } from "./ClubDelLibro";
import { FILM_GENRES } from "../lib/films";
import Footer from "./Footer";
import { CLUBS_CONFIG } from "../clubsConfig";
import Gestione from "./Gestione";

const API = process.env.REACT_APP_BACKEND_URL;

const fmtDate = d => {
  try { return new Date(d).toLocaleDateString("it-IT", { day: "numeric", month: "long", year: "numeric" }); }
  catch { return d || "—"; }
};

const fmtMonth = m => {
  if (!m) return "—";
  try {
    const [y, mo] = m.split("-");
    return new Date(y, parseInt(mo) - 1).toLocaleDateString("it-IT", { month: "long", year: "numeric" });
  } catch { return m; }
};

// ─── Avatar ──────────────────────────────────────────────────────────────────

const Avatar = ({ user, onUpload, size = 96, hasGoldRing = false }) => {
  const inputRef = useRef();
  const [uploading, setUploading] = useState(false);

  const handleFile = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) { toast.error("Seleziona un'immagine"); return; }
    setUploading(true);
    const reader = new FileReader();
    reader.onload = async ev => {
      try {
        const r = await fetch(`${API}/api/auth/me/avatar`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("socio_token")}` },
          body: JSON.stringify({ image_data: ev.target.result }),
        });
        if (!r.ok) throw new Error();
        onUpload();
        toast.success("Foto profilo aggiornata!");
      } catch { toast.error("Errore nel caricamento"); }
      finally { setUploading(false); }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      {user.has_avatar ? (
        <img src={user.avatar_url || `${API}/api/users/${user.id}/avatar?t=${Date.now()}`} alt={user.name}
          className={`w-full h-full rounded-full object-cover border-4 shadow-lg ${hasGoldRing ? "border-amber-400" : "border-white"}`}
          style={hasGoldRing ? { boxShadow: "0 0 0 3px rgba(251,191,36,0.85), 0 0 18px rgba(251,191,36,0.35)" } : undefined} />
      ) : (
        <div className={`w-full h-full rounded-full bg-tv-green-deep flex items-center justify-center text-tv-cream font-black text-3xl shadow-lg border-4 ${hasGoldRing ? "border-amber-400" : "border-white"}`}
          style={hasGoldRing ? { boxShadow: "0 0 0 3px rgba(251,191,36,0.85), 0 0 18px rgba(251,191,36,0.35)" } : undefined}>
          {user.name?.charAt(0)?.toUpperCase() || "S"}
        </div>
      )}
      <button onClick={() => inputRef.current?.click()}
        className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-tv-orange text-tv-green-deep flex items-center justify-center shadow-md hover:bg-tv-orange/80 transition-colors">
        {uploading ? <Loader2 size={14} className="animate-spin" /> : <Camera size={14} />}
      </button>
      {hasGoldRing && (
        <div className="absolute -top-1 -right-1 w-6 h-6 rounded-full bg-amber-400 flex items-center justify-center shadow-md" title="Missione completata!">
          <Trophy size={12} className="text-amber-900" />
        </div>
      )}
      <input ref={inputRef} type="file" accept="image/*" className="hidden" onChange={handleFile} />
    </div>
  );
};

// ─── Editable field ───────────────────────────────────────────────────────────

// Campo modificabile sulla banda verde (nome, bio)
const CampoBanda = ({ value, onSave, multiline = false, placeholder, children, label }) => {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(value || "");
  const [saving, setSaving] = useState(false);
  const salva = async () => { setSaving(true); await onSave(val); setSaving(false); setEditing(false); };
  if (editing) {
    const cls = "flex-1 min-w-0 px-3 py-2 rounded-2xl bg-tv-cream/10 border border-tv-cream/30 focus:border-tv-cream focus:outline-none text-tv-cream placeholder:text-tv-cream/40";
    return (
      <div className="flex gap-2 items-start mt-1">
        {multiline
          ? <textarea aria-label={label} value={val} onChange={e => setVal(e.target.value)} rows={2} placeholder={placeholder} className={`${cls} text-sm resize-none`} />
          : <input aria-label={label} value={val} onChange={e => setVal(e.target.value)} className={`${cls} text-lg font-bold`} />}
        <button onClick={salva} disabled={saving} aria-label="Salva"
          className="p-2 rounded-xl bg-tv-cream text-tv-green-deep disabled:opacity-50">
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
        </button>
        <button aria-label="Annulla" onClick={() => { setVal(value || ""); setEditing(false); }}
          className="p-2 rounded-xl bg-tv-cream/10 text-tv-cream hover:bg-tv-cream/20">
          <X size={14} />
        </button>
      </div>
    );
  }
  return (
    <div className="group flex items-start gap-2">
      {children}
      <button onClick={() => { setVal(value || ""); setEditing(true); }} aria-label={`Modifica ${label}`} title={`Modifica ${label}`}
        className="mt-1 p-1.5 rounded-lg text-tv-cream/60 hover:text-tv-cream hover:bg-tv-cream/10 shrink-0">
        <Edit2 size={13} />
      </button>
    </div>
  );
};

// ─── Change password ──────────────────────────────────────────────────────────

const ChangePasswordForm = ({ token, sempreAperto = false, onChiudi }) => {
  const { user, login } = useAuth();
  const [form, setForm] = useState({ current: "", next: "", confirm: "" });
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const set = k => e => setForm(f => ({ ...f, [k]: e.target.value }));

  const handleSubmit = async e => {
    e.preventDefault();
    if (form.next !== form.confirm) { toast.error("Le nuove password non coincidono."); return; }
    if (form.next.length < 8) { toast.error("Min. 8 caratteri."); return; }
    setLoading(true);
    try {
      const r = await fetch(`${API}/api/auth/me/change-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ current_password: form.current, new_password: form.next }),
      });
      const data = await r.json();
      if (!r.ok) { toast.error(data.detail || "Errore"); return; }
      // Il cambio password fa scadere gli accessi precedenti: usiamo subito quello nuovo.
      if (data.token) login(data.token, user);
      toast.success("Password aggiornata!");
      setForm({ current: "", next: "", confirm: "" });
      setOpen(false);
      onChiudi && onChiudi();
    } catch { toast.error("Errore di connessione"); }
    finally { setLoading(false); }
  };

  return (
    <div className={sempreAperto ? "" : "border-t border-tv-green-deep/10 pt-4"}>
      {!sempreAperto && (
        <button onClick={() => setOpen(o => !o)}
          className="flex items-center gap-2 text-sm font-bold text-tv-green-deep/75 hover:text-tv-green-deep transition-colors">
          <Lock size={14} /> Cambia password
        </button>
      )}
      {(open || sempreAperto) && (
        <form onSubmit={handleSubmit} className="mt-3 flex flex-col gap-3">
          {[["Password attuale", "current"], ["Nuova password", "next"], ["Conferma", "confirm"]].map(([label, key]) => (
            <div key={key}>
              <label className="text-xs font-bold uppercase tracking-wider text-tv-green-deep/75 block mb-1">{label}</label>
              <input type="password" value={form[key]} onChange={set(key)} required
                className="w-full px-3 py-2.5 rounded-2xl border border-tv-green-deep/15 bg-tv-cream/40 focus:border-tv-green focus:outline-none text-sm text-tv-green-deep" />
            </div>
          ))}
          <button type="submit" disabled={loading}
            className="w-full px-5 py-2.5 rounded-full font-bold text-sm bg-tv-green-deep text-tv-cream hover:bg-tv-green-deep/85 transition-colors disabled:opacity-60 flex items-center justify-center gap-2">
            {loading ? <><Loader2 size={14} className="animate-spin" /> Salvo…</> : "Salva password"}
          </button>
        </form>
      )}
    </div>
  );
};

// ─── Missioni: card layout ────────────────────────────────────────────────────

const MissioniCards = ({ missionsData }) => {
  if (!missionsData) return (
    <div className="flex items-center justify-center py-16 text-tv-green-deep/75">
      <Loader2 size={24} className="animate-spin" />
    </div>
  );

  const missions = missionsData.missions || [];
  const unlocked = missions.filter(m => m.unlocked).length;
  const total = missions.length;
  const eventCount = missionsData.event_count || 0;
  const pctOverall = total > 0 ? Math.round((unlocked / total) * 100) : 0;

  return (
    <div className="flex flex-col gap-5">

      {/* Summary header */}
      <div className="bg-tv-green-deep rounded-[2rem] p-6 md:p-8 relative overflow-hidden text-tv-cream">
        <div className="absolute -top-20 -right-20 w-64 h-64 rounded-full bg-tv-green/20 blur-3xl pointer-events-none" />
        <div className="relative">
          <div className="text-xs font-black uppercase tracking-widest text-tv-cream/40 mb-3">Le tue missioni</div>
          <div className="flex flex-col sm:flex-row sm:items-end gap-4 sm:gap-10 mb-5">
            <div>
              <div className="font-display font-black text-4xl md:text-5xl text-tv-cream leading-none">
                {unlocked}<span className="text-tv-cream/30 text-2xl"> / {total}</span>
              </div>
              <p className="text-sm text-tv-cream/55 mt-1">
                {eventCount === 0
                  ? "Partecipa agli eventi per sbloccare le missioni."
                  : `${eventCount} event${eventCount === 1 ? "o" : "i"} frequentat${eventCount === 1 ? "o" : "i"}.`}
              </p>
            </div>
            {missionsData.is_fondatore && (
              <span className="text-[9px] font-black uppercase tracking-wider bg-amber-400 text-amber-950 px-2.5 py-1 rounded-full flex items-center gap-1 w-fit">
                <Award size={9} /> Socio fondatore
              </span>
            )}
          </div>
          {total > 0 && (
            <div>
              <div className="flex justify-between mb-1.5 text-[10px] font-bold uppercase tracking-wider text-tv-cream/30">
                <span>Avanzamento</span>
                <span>{pctOverall}%</span>
              </div>
              <div className="h-2 bg-white/8 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-tv-green to-tv-sky transition-all duration-700"
                  style={{ width: `${pctOverall}%` }}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Mission cards */}
      {total === 0 ? (
        <div className="bg-white rounded-[2rem] border border-tv-green-deep/8 p-12 text-center">
          <Trophy size={36} className="mx-auto mb-3 text-tv-green-deep/15" />
          <p className="text-sm text-tv-green-deep/75">Le missioni saranno presto disponibili.</p>
        </div>
      ) : (
        <div className="grid md:grid-cols-2 gap-4">
          {missions.map((m) => {
            const pct = m.required_events > 0 ? Math.min(100, (m.current_count / m.required_events) * 100) : 0;
            const remaining = m.required_events - m.current_count;
            return (
              <div
                key={m.id}
                className={`rounded-[1.75rem] border p-5 flex flex-col gap-4 transition-all ${
                  m.unlocked
                    ? "bg-white border-tv-green/25 shadow-[0_4px_24px_-8px_rgba(167,185,76,0.2)]"
                    : "bg-white/70 border-tv-green-deep/8"
                }`}
              >
                {/* Icon + title */}
                <div className="flex items-start gap-4">
                  <div className={`w-14 h-14 rounded-2xl flex items-center justify-center text-2xl shrink-0 transition-all ${
                    m.unlocked ? "bg-tv-green/15" : "bg-tv-green-deep/5 grayscale opacity-40"
                  }`}>
                    {m.emoji}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <h3 className={`font-display font-black text-base leading-tight ${m.unlocked ? "text-tv-green-deep" : "text-tv-green-deep/75"}`}>
                        {m.title}
                      </h3>
                      {m.unlocked && (
                        <span className="text-[9px] font-black uppercase tracking-wider bg-tv-green/20 text-tv-green-deep px-2 py-0.5 rounded-full inline-flex items-center gap-1 shrink-0">
                          <Check size={8} /> Completata
                        </span>
                      )}
                    </div>
                    <p className={`text-xs leading-relaxed ${m.unlocked ? "text-tv-green-deep/75" : "text-tv-green-deep/25"}`}>
                      {m.description}
                    </p>
                  </div>
                </div>

                {/* Progress bar (locked only) */}
                {!m.unlocked && (
                  <div>
                    <div className="flex justify-between mb-1.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-tv-green-deep/25">
                        {m.event_id ? "Evento speciale" : "Progressi"}
                      </span>
                      <span className="text-[10px] font-bold text-tv-green-deep/25">
                        {m.event_id ? "🔒" : `${m.current_count} / ${m.required_events}`}
                      </span>
                    </div>
                    <div className="h-1.5 bg-tv-green-deep/8 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-tv-green/40 rounded-full transition-all duration-700"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <p className="mt-1.5 text-[10px] text-tv-green-deep/20 font-medium">
                      {m.event_id
                        ? `Partecipa a "${m.event_title || "questo evento speciale"}" per sbloccare`
                        : remaining > 0
                          ? `Ancora ${remaining} event${remaining === 1 ? "o" : "i"}${m.category ? ` "${m.category}"` : ""} per sbloccare`
                          : "Presto sbloccata!"}
                    </p>
                  </div>
                )}

                {/* Footer: reward + status */}
                <div className={`flex items-center justify-between pt-3 border-t ${m.unlocked ? "border-tv-green/15" : "border-tv-green-deep/5"}`}>
                  <div className={`flex items-center gap-1.5 text-xs font-semibold ${m.unlocked ? "text-tv-green-deep/75" : "text-tv-green-deep/20"}`}>
                    <Gift size={12} /> {m.reward}
                  </div>
                  {m.unlocked ? (
                    <span className="text-[10px] font-bold text-tv-bordeaux/60 uppercase tracking-wider">Ritira in sede →</span>
                  ) : (
                    <span className="flex items-center gap-1 text-[10px] font-bold text-tv-green-deep/20">
                      <Lock size={9} /> Bloccata
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

// ─── Stars rating ─────────────────────────────────────────────────────────────

const Stars = ({ rating }) => (
  <span className="flex gap-0.5">
    {[1, 2, 3, 4, 5].map(i => (
      <Star key={i} size={11} className={i <= rating ? "text-tv-orange fill-tv-orange" : "text-tv-green-deep/20"} />
    ))}
  </span>
);

// ─── User initials avatar ─────────────────────────────────────────────────────

const UserBubble = ({ userId, userName, size = 32 }) => {
  const initial = (userName || "?").charAt(0).toUpperCase();
  const colors = ["bg-tv-green-deep", "bg-tv-bordeaux", "bg-tv-orange", "bg-tv-sky"];
  const colorIdx = userId ? userId.charCodeAt(0) % colors.length : 0;
  return (
    <div className={`${colors[colorIdx]} rounded-full flex items-center justify-center text-white font-black shrink-0`}
      style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {initial}
    </div>
  );
};

// ─── Post card ───────────────────────────────────────────────────────────────

const fmtTimeAgo = iso => {
  try {
    const diff = (Date.now() - new Date(iso).getTime()) / 1000;
    if (diff < 60) return "ora";
    if (diff < 3600) return `${Math.floor(diff / 60)} min fa`;
    if (diff < 86400) return `${Math.floor(diff / 3600)} ore fa`;
    if (diff < 604800) return `${Math.floor(diff / 86400)} giorni fa`;
    return new Date(iso).toLocaleDateString("it-IT", { day: "numeric", month: "short" });
  } catch { return ""; }
};

const PostCard = ({ post, currentUserId, token, onDelete, onLikeToggle }) => {
  const [showComments, setShowComments] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [comments, setComments] = useState(post.comments || []);
  const [sending, setSending] = useState(false);
  const liked = post.likes?.includes(currentUserId);
  const likeCount = post.likes?.length || 0;

  const handleLike = async () => {
    const r = await fetch(`${API}/api/posts/${post.id}/like`, {
      method: "POST", headers: { Authorization: `Bearer ${token}` }
    });
    if (r.ok) { const d = await r.json(); onLikeToggle(post.id, d.liked, currentUserId); }
  };

  const handleComment = async e => {
    e.preventDefault();
    if (!commentText.trim()) return;
    setSending(true);
    const r = await fetch(`${API}/api/posts/${post.id}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ content: commentText.trim() }),
    });
    if (r.ok) { const c = await r.json(); setComments(prev => [...prev, c]); setCommentText(""); }
    else toast.error("Errore nell'invio del commento");
    setSending(false);
  };

  const handleDeleteComment = async commentId => {
    const r = await fetch(`${API}/api/posts/${post.id}/comments/${commentId}`, {
      method: "DELETE", headers: { Authorization: `Bearer ${token}` }
    });
    if (r.ok) setComments(prev => prev.filter(c => c.id !== commentId));
  };

  return (
    <div className="bg-white rounded-3xl border border-tv-green-deep/8 overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-5 pt-5 pb-3">
        <div className="flex items-center gap-3">
          <UserBubble userId={post.user_id} userName={post.user_name} size={36} />
          <div>
            <p className="font-bold text-sm text-tv-green-deep">{post.user_name}</p>
            <p className="text-[10px] text-tv-green-deep/75">{fmtTimeAgo(post.created_at)}</p>
          </div>
        </div>
        {post.user_id === currentUserId && (
          <button onClick={() => onDelete(post.id)}
            className="p-1.5 rounded-full text-tv-green-deep/25 hover:text-tv-bordeaux hover:bg-tv-bordeaux/8 transition-colors">
            <Trash2 size={14} />
          </button>
        )}
      </div>

      {/* Content */}
      <div className="px-5 pb-3">
        <p className="text-sm text-tv-green-deep/80 leading-relaxed whitespace-pre-wrap">{post.content}</p>
      </div>

      {post.has_image && (
        <img src={post.image_url || post.image_data || `${API}/api/posts/${post.id}/image`}
          alt="post"
          className="w-full max-h-80 object-cover"
          loading="lazy"
        />
      )}

      {/* Actions */}
      <div className="flex items-center gap-4 px-5 py-3 border-t border-tv-green-deep/8">
        <button onClick={handleLike}
          className={`flex items-center gap-1.5 text-xs font-semibold transition-colors ${liked ? "text-tv-bordeaux" : "text-tv-green-deep/75 hover:text-tv-bordeaux"}`}>
          <Heart size={15} className={liked ? "fill-tv-bordeaux" : ""} />
          {likeCount > 0 && <span>{likeCount}</span>}
        </button>
        <button onClick={() => setShowComments(s => !s)}
          className="flex items-center gap-1.5 text-xs font-semibold text-tv-green-deep/75 hover:text-tv-green-deep transition-colors">
          <MessageSquare size={15} />
          {comments.length > 0 && <span>{comments.length}</span>}
        </button>
      </div>

      {/* Comments */}
      {showComments && (
        <div className="border-t border-tv-green-deep/8 bg-tv-cream/30 px-5 py-3 flex flex-col gap-3">
          {comments.map(c => (
            <div key={c.id} className="flex items-start gap-2">
              <UserBubble userId={c.user_id} userName={c.user_name} size={26} />
              <div className="flex-1 bg-white rounded-2xl px-3 py-2 min-w-0">
                <p className="text-xs font-bold text-tv-green-deep">{c.user_name}</p>
                <p className="text-xs text-tv-green-deep/75 mt-0.5">{c.content}</p>
              </div>
              {c.user_id === currentUserId && (
                <button aria-label="Elimina commento" onClick={() => handleDeleteComment(c.id)}
                  className="p-1 text-tv-green-deep/20 hover:text-tv-bordeaux transition-colors mt-1">
                  <X aria-hidden="true" size={11} />
                </button>
              )}
            </div>
          ))}
          <form onSubmit={handleComment} className="flex items-center gap-2 mt-1">
            <input value={commentText} onChange={e => setCommentText(e.target.value)}
              placeholder="Scrivi un commento…"
              className="flex-1 px-3 py-2 rounded-full text-xs border border-tv-green-deep/15 bg-white focus:border-tv-green focus:outline-none text-tv-green-deep" />
            <button type="submit" disabled={sending || !commentText.trim()}
              className="p-2 rounded-full bg-tv-green-deep text-tv-cream disabled:opacity-40 hover:bg-tv-green-deep/85 transition-colors">
              {sending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

// ─── Post composer ────────────────────────────────────────────────────────────

const PostComposer = ({ user, token, onPost }) => {
  const [text, setText] = useState("");
  const [imageData, setImageData] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);
  const [posting, setPosting] = useState(false);
  const fileRef = useRef();

  const handleImage = e => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) { toast.error("Seleziona un'immagine"); return; }
    const reader = new FileReader();
    reader.onload = ev => { setImageData(ev.target.result); setImagePreview(ev.target.result); };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async e => {
    e.preventDefault();
    if (!text.trim()) return;
    setPosting(true);
    const r = await fetch(`${API}/api/posts`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ content: text.trim(), image_data: imageData }),
    });
    if (r.ok) {
      const post = await r.json();
      onPost(post);
      setText("");
      setImageData(null);
      setImagePreview(null);
      toast.success("Post pubblicato!");
    } else toast.error("Errore nella pubblicazione");
    setPosting(false);
  };

  return (
    <form onSubmit={handleSubmit} className="bg-white rounded-3xl border border-tv-green-deep/8 p-5 flex flex-col gap-3">
      <div className="flex items-start gap-3">
        <UserBubble userId={user.id} userName={user.name} size={36} />
        <textarea value={text} onChange={e => setText(e.target.value)} rows={3}
          placeholder="Condividi qualcosa con gli altri soci…"
          className="flex-1 px-4 py-2.5 rounded-2xl border border-tv-green-deep/15 bg-tv-cream/40 focus:border-tv-green focus:outline-none text-sm text-tv-green-deep resize-none leading-relaxed" />
      </div>
      {imagePreview && (
        <div className="relative ml-12">
          <img src={imagePreview} alt="preview" className="max-h-40 rounded-2xl object-cover" />
          <button aria-label="Rimuovi immagine" type="button" onClick={() => { setImageData(null); setImagePreview(null); }}
            className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/50 text-white flex items-center justify-center hover:bg-black/70 transition-colors">
            <X aria-hidden="true" size={12} />
          </button>
        </div>
      )}
      <div className="flex items-center justify-between ml-12">
        <button type="button" onClick={() => fileRef.current?.click()}
          className="flex items-center gap-1.5 text-xs font-semibold text-tv-green-deep/75 hover:text-tv-green-deep transition-colors">
          <ImagePlus size={15} /> Foto
        </button>
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleImage} />
        <button type="submit" disabled={posting || !text.trim()}
          className="px-5 py-2 rounded-full text-sm font-bold bg-tv-green-deep text-tv-cream hover:bg-tv-green-deep/85 transition-colors disabled:opacity-40 flex items-center gap-2">
          {posting ? <><Loader2 size={13} className="animate-spin" /> Invio…</> : "Pubblica"}
        </button>
      </div>
    </form>
  );
};

// ─── Area Soci ────────────────────────────────────────────────────────────────

export const AreaSoci = () => {
  const { user, token, logout, setUser } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState("eventi");
  const [cambioPassword, setCambioPassword] = useState(false);

  const [eventsData, setEventsData] = useState(null);
  const [memberInfo, setMemberInfo] = useState(null);
  const [activeClub, setActiveClub] = useState(CLUBS_CONFIG[0].key);

  // Club del Libro
  const [reviews, setReviews] = useState([]);
  const [votes, setVotes] = useState([]);
  const [myProposals, setMyProposals] = useState([]);
  const [editingProposal, setEditingProposal] = useState(null);
  const [books, setBooks] = useState([]);

  // Cineforum
  const [films, setFilms] = useState([]);
  const [filmReviews, setFilmReviews] = useState([]);
  const [filmVotes, setFilmVotes] = useState([]);
  const [myFilmProposals, setMyFilmProposals] = useState([]);
  const [editingFilmProposal, setEditingFilmProposal] = useState(null);
  const [filmClubLoaded, setFilmClubLoaded] = useState(false);
  const [proposalModal, setProposalModal] = useState(null);

  const [loadingTab, setLoadingTab] = useState(false);

  // Gestione: eventi di cui si è staff, referente o Partner (la scheda compare solo se c'è qualcosa da gestire)
  const [eventiGestiti, setEventiGestiti] = useState([]);
  const caricaEventiGestiti = useCallback(() => {
    if (!token) return;
    fetch(`${API}/api/eventi-gestiti`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => (r.ok ? r.json() : []))
      .then(setEventiGestiti)
      .catch(() => setEventiGestiti([]));
  }, [token]);
  useEffect(() => { caricaEventiGestiti(); }, [caricaEventiGestiti]);

  // Missioni state
  const [missionsData, setMissionsData] = useState(null);

  // Feed state (bacheca nascosta ma codice mantenuto)
  const [posts, setPosts] = useState([]);
  const [postsTotal, setPostsTotal] = useState(0);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [postsLoaded, setPostsLoaded] = useState(false);

  useEffect(() => {
    if (!token) { navigate("/login"); return; }
    const h = { Authorization: `Bearer ${token}` };
    fetch(`${API}/api/auth/me/member-info`, { headers: h }).then(r => r.ok ? r.json() : {}).then(setMemberInfo);
    fetch(`${API}/api/auth/me/events`, { headers: h }).then(r => r.ok ? r.json() : null).then(setEventsData);
    fetch(`${API}/api/books`).then(r => r.ok ? r.json() : []).then(data => setBooks((data || []).filter(b => b.status === "concluso")));
    fetch(`${API}/api/films`).then(r => r.ok ? r.json() : []).then(data => setFilms((data || []).filter(f => f.status === "concluso")));
  }, [token, navigate]);

  useEffect(() => {
    if (tab !== "clubs") return;
    const h = { Authorization: `Bearer ${token}` };
    if (activeClub === "club-del-libro" && reviews.length === 0 && votes.length === 0) {
      setLoadingTab(true);
      Promise.all([
        fetch(`${API}/api/auth/me/reviews`, { headers: h }).then(r => r.ok ? r.json() : []),
        fetch(`${API}/api/auth/me/votes`, { headers: h }).then(r => r.ok ? r.json() : []),
        fetch(`${API}/api/auth/me/proposals`, { headers: h }).then(r => r.ok ? r.json() : []),
      ]).then(([rev, vot, prop]) => { setReviews(rev); setVotes(vot); setMyProposals(prop); setLoadingTab(false); });
    }
    if (activeClub === "cineforum" && !filmClubLoaded) {
      setLoadingTab(true);
      Promise.all([
        fetch(`${API}/api/auth/me/film-reviews`, { headers: h }).then(r => r.ok ? r.json() : []),
        fetch(`${API}/api/auth/me/film-votes`, { headers: h }).then(r => r.ok ? r.json() : []),
        fetch(`${API}/api/auth/me/film-proposals`, { headers: h }).then(r => r.ok ? r.json() : []),
      ]).then(([rev, vot, prop]) => { setFilmReviews(rev); setFilmVotes(vot); setMyFilmProposals(prop); setFilmClubLoaded(true); setLoadingTab(false); });
    }
  }, [tab, activeClub, token]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadPosts = useCallback(async (skip = 0) => {
    setLoadingPosts(true);
    const r = await fetch(`${API}/api/posts?skip=${skip}&limit=20`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (r.ok) {
      const d = await r.json();
      setPosts(prev => skip === 0 ? d.posts : [...prev, ...d.posts]);
      setPostsTotal(d.total);
    }
    setLoadingPosts(false);
    setPostsLoaded(true);
  }, [token]);

  const missionsFetchedRef = useRef(false);
  useEffect(() => {
    if (!token || missionsFetchedRef.current) return;
    missionsFetchedRef.current = true;
    fetch(`${API}/api/auth/me/missions`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.ok ? r.json() : null)
      .then(data => { if (data) setMissionsData(data); })
      .catch(() => {});
  }, [token]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (tab === "bacheca" && !postsLoaded) loadPosts(0);
  }, [tab, postsLoaded, loadPosts]);

  const handleNewPost = post => setPosts(prev => [post, ...prev]);

  const handleDeletePost = async postId => {
    const r = await fetch(`${API}/api/posts/${postId}`, {
      method: "DELETE", headers: { Authorization: `Bearer ${token}` }
    });
    if (r.ok) { setPosts(prev => prev.filter(p => p.id !== postId)); toast.success("Post eliminato"); }
    else toast.error("Errore nell'eliminazione");
  };

  const handleLikeToggle = (postId, liked, userId) => {
    setPosts(prev => prev.map(p => {
      if (p.id !== postId) return p;
      const likes = liked
        ? [...(p.likes || []), userId]
        : (p.likes || []).filter(id => id !== userId);
      return { ...p, likes };
    }));
  };

  const refreshUser = () => {
    fetch(`${API}/api/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.ok ? r.json() : null).then(u => u && setUser(u));
  };

  const saveField = field => async value => {
    const r = await fetch(`${API}/api/auth/me`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ [field]: value }),
    });
    if (r.ok) { const u = await r.json(); setUser(u); toast.success("Salvato!"); }
    else toast.error("Errore nel salvataggio");
  };

  if (!user) return null;

  const isFondatore = memberInfo?.is_fondatore || !memberInfo?.tessera_number;

  // La scheda "Missioni" è nascosta (il codice resta, per riattivarla basta rimetterla in questa lista).
  const oggiISO = new Date().toISOString().slice(0, 10);
  const prossimiGestiti = eventiGestiti.filter(e => !e.date || String(e.date).slice(0, 10) >= oggiISO);
  const tabs = [
    { key: "eventi",  label: "I miei eventi", short: "Eventi",  icon: Calendar },
    { key: "clubs",   label: "I miei Club",   short: "Club",    icon: BookOpen },
  ];
  if ((user.ruoli || []).length > 0 || prossimiGestiti.length > 0) {
    tabs.push({ key: "gestione", label: "Gestisci", short: "Gestisci", icon: ShieldCheck });
  }

  return (
    <div className="App bg-tv-cream min-h-screen">
      <Navbar />
      <main className="pt-28 pb-20 px-4 md:px-8 max-w-5xl mx-auto">

        {/* Header */}
        <div className="bg-tv-green-deep rounded-[2rem] p-7 md:p-10 text-tv-cream mb-6 relative overflow-hidden">
          <div className="absolute -top-16 -right-16 w-56 h-56 rounded-full bg-tv-green/30 blur-3xl pointer-events-none" />
          <div className="relative flex flex-col sm:flex-row items-start sm:items-center gap-6">
            <Avatar user={user} onUpload={refreshUser} size={88} hasGoldRing={missionsData?.missions?.some(m => m.unlocked)} />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap mb-1">
                <span className="text-xs font-black uppercase tracking-[.2em] text-tv-cream/40">Area soci</span>
                {isFondatore && memberInfo !== null && (
                  <span className="text-[9px] font-black uppercase tracking-wider bg-amber-400 text-amber-950 px-2 py-0.5 rounded-full flex items-center gap-1">
                    <Award size={9} /> Socio fondatore
                  </span>
                )}
              </div>
              <CampoBanda label="il nome" value={user.name} onSave={saveField("name")}>
                <h1 className="font-display font-black text-3xl md:text-4xl leading-tight min-w-0 break-words">{user.name}</h1>
              </CampoBanda>
              <p className="text-sm text-tv-cream/70 mt-1 break-all">
                {user.email}
                {memberInfo?.tessera_number && <span> · Tessera #{memberInfo.tessera_number}</span>}
                {memberInfo?.joined_at && <span> · Socio dal {fmtDate(memberInfo.joined_at)}</span>}
              </p>
              <CampoBanda label="la bio" value={user.bio} onSave={saveField("bio")} multiline placeholder="Scrivi qualcosa su di te…">
                <p className={`text-sm mt-2 max-w-xl ${user.bio ? "text-tv-cream/85" : "text-tv-cream/50 italic"}`}>
                  {user.bio || "Aggiungi una breve bio"}
                </p>
              </CampoBanda>
            </div>
            <div className="flex sm:flex-col gap-2 shrink-0">
              <button onClick={() => setCambioPassword(o => !o)} aria-expanded={cambioPassword}
                className="flex items-center gap-2 px-4 py-2 rounded-full border border-tv-cream/20 text-tv-cream/75 hover:text-tv-cream hover:border-tv-cream/50 text-sm font-semibold transition-all">
                <Lock size={14} /> Cambia password
              </button>
              <button onClick={() => { logout(); navigate("/"); }}
                className="flex items-center gap-2 px-4 py-2 rounded-full border border-tv-cream/20 text-tv-cream/75 hover:text-tv-cream hover:border-tv-cream/50 text-sm font-semibold transition-all">
                <LogOut size={14} /> Esci
              </button>
            </div>
          </div>
        </div>

        {cambioPassword && (
          <div className="bg-white rounded-[2rem] border border-tv-green-deep/8 p-6 mb-6 max-w-md">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display font-black text-lg text-tv-green-deep">Cambia password</h2>
              <button onClick={() => setCambioPassword(false)} aria-label="Chiudi" className="p-1.5 rounded-lg text-tv-green-deep/60 hover:bg-tv-mint/30">
                <X size={16} />
              </button>
            </div>
            <ChangePasswordForm token={token} sempreAperto onChiudi={() => setCambioPassword(false)} />
          </div>
        )}

        {/* Tab nav: da cellulare icona sopra ed etichetta breve sotto, sempre leggibili */}
        <nav aria-label="Sezioni dell'area soci"
          className="grid gap-1 bg-white rounded-2xl p-1.5 border border-tv-green-deep/8 mb-6 sticky top-20 z-20 shadow-sm sm:static sm:shadow-none"
          style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
          {tabs.map(({ key, label, short, icon: Icon }) => (
            <button key={key} onClick={() => setTab(key)} aria-current={tab === key ? "page" : undefined}
              className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 px-1 sm:px-3 py-2 rounded-xl font-bold transition-all ${tab === key ? "bg-tv-green-deep text-tv-cream shadow-sm" : "text-tv-green-deep/75 hover:text-tv-green-deep hover:bg-tv-mint/30"}`}>
              <Icon size={18} className="sm:w-[14px] sm:h-[14px]" />
              <span className="text-[11px] leading-tight sm:hidden">{short}</span>
              <span className="hidden sm:inline text-sm">{label}</span>
            </button>
          ))}
        </nav>

        {tab === "gestione" && (
          <Gestione token={token} user={user} eventi={prossimiGestiti} onRicarica={caricaEventiGestiti} />
        )}

        {/* ── Tab: eventi ── */}
        {tab === "eventi" && (
          <div className="bg-white rounded-[2rem] border border-tv-green-deep/8 p-6">
            <div className="flex items-center gap-2 mb-5">
              <h2 className="font-display font-black text-lg text-tv-green-deep">I miei eventi</h2>
              {isFondatore && memberInfo !== null && (
                <span className="text-[9px] font-black uppercase tracking-wider bg-amber-400/20 text-amber-800 px-2 py-0.5 rounded-full">
                  Fondatore — tutti gli eventi
                </span>
              )}
            </div>
            {!eventsData ? (
              <div className="flex items-center justify-center py-10 text-tv-green-deep/75"><Loader2 size={24} className="animate-spin" /></div>
            ) : (() => {
              const oggi = new Date(new Date().toDateString());
              const futuro = (d) => !d || new Date(d) >= oggi;
              const fondatore = eventsData.is_fondatore;
              const lista = fondatore ? eventsData.events : eventsData.signups;
              const dataDi = (ev) => fondatore ? ev.date : ev.event_date;
              const prossimi = lista.filter(ev => futuro(dataDi(ev))).sort((x, y) => String(dataDi(x)).localeCompare(String(dataDi(y))));
              const passati = lista.filter(ev => !futuro(dataDi(ev))).sort((x, y) => String(dataDi(y)).localeCompare(String(dataDi(x))));

              const rigaFondatore = (ev, passato) => (
                <Link key={ev.id} to={`/eventi/${ev.slug || ev.id}`}
                  className={`flex items-center gap-3 py-3 hover:bg-tv-mint/20 -mx-2 px-2 rounded-xl transition-colors ${passato ? "opacity-75" : ""}`}>
                  <span className="text-xl shrink-0">{ev.emoji}</span>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-sm text-tv-green-deep truncate">{ev.title}</p>
                    <p className="text-xs text-tv-green-deep/75">{fmtDate(ev.date)} · {ev.location}</p>
                  </div>
                  <ChevronRight size={14} className="text-tv-green-deep/25 shrink-0" />
                </Link>
              );

              const rigaPrenotazione = (ev, passato) => (
                <div key={ev.id} className={`flex items-center gap-3 py-3.5 -mx-2 px-2 ${passato ? "opacity-75" : ""}`}>
                  <Link to={`/eventi/${ev.event_slug || ev.event_id}`}
                    className="flex-1 min-w-0 flex items-center gap-3 hover:bg-tv-mint/20 rounded-xl transition-colors -mx-1 px-1 py-1">
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-sm text-tv-green-deep truncate">{ev.event_title}</p>
                      <p className="text-xs text-tv-green-deep/75 mt-0.5">
                        {ev.event_date && <span className="mr-2">📅 {fmtDate(ev.event_date)}</span>}
                        {!passato && <span>Iscrizione: {fmtDate(ev.created_at)}</span>}
                      </p>
                    </div>
                    {passato ? (
                      ev.confirmed && !ev.is_waitlist && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 bg-tv-green/15 text-tv-green-deep">Partecipato</span>
                      )
                    ) : (
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${ev.is_waitlist ? "bg-tv-orange/15 text-tv-orange" : ev.confirmed ? "bg-tv-green/15 text-tv-green-deep" : "bg-tv-orange/15 text-tv-orange"}`}>
                        {ev.is_waitlist ? "Lista attesa" : ev.confirmed ? "Confermato" : "In attesa"}
                      </span>
                    )}
                  </Link>
                  {!passato && (
                    <button
                      onClick={async () => {
                        if (!window.confirm("Vuoi davvero disdire questa prenotazione?")) return;
                        try {
                          await fetch(`${API}/api/auth/me/signups/${ev.id}`, {
                            method: "DELETE",
                            headers: { Authorization: `Bearer ${localStorage.getItem("socio_token")}` },
                          });
                          toast.success("Prenotazione disdetta.");
                          window.location.reload();
                        } catch {
                          toast.error("Errore nella disdetta. Riprova.");
                        }
                      }}
                      className="shrink-0 text-[11px] font-bold px-2.5 py-1 rounded-full border border-tv-bordeaux/25 text-tv-bordeaux/60 hover:bg-tv-bordeaux/8 hover:text-tv-bordeaux hover:border-tv-bordeaux/50 transition-all"
                      title="Disdici prenotazione"
                    >
                      Disdici
                    </button>
                  )}
                </div>
              );
              const riga = fondatore ? rigaFondatore : rigaPrenotazione;

              return (
                <div className="space-y-6">
                  <section>
                    <h3 className="text-xs font-black uppercase tracking-widest text-tv-green-deep/60 mb-1">
                      Prossimi eventi <span className="text-tv-green-deep/40">· {prossimi.length}</span>
                    </h3>
                    {prossimi.length === 0 ? (
                      <div className="text-center py-8 text-tv-green-deep/75">
                        <Calendar size={28} className="mx-auto mb-2 opacity-30" />
                        <p className="text-sm">{fondatore ? "Nessun evento in programma." : "Non sei prenotato a nessun prossimo evento."}</p>
                        <Link to="/#eventi" className="mt-3 inline-block text-sm font-bold text-tv-green-deep/75 hover:text-tv-green-deep transition-colors">Scopri gli eventi →</Link>
                      </div>
                    ) : (
                      <div className="flex flex-col divide-y divide-tv-green-deep/8">{prossimi.map(ev => riga(ev, false))}</div>
                    )}
                  </section>
                  <section className="border-t border-tv-green-deep/10 pt-5">
                    <h3 className="text-xs font-black uppercase tracking-widest text-tv-green-deep/60 mb-1">
                      Eventi passati <span className="text-tv-green-deep/40">· {passati.length}</span>
                    </h3>
                    {passati.length === 0 ? (
                      <p className="text-sm text-tv-green-deep/60 py-4">{fondatore ? "Nessun evento passato." : "Ancora nessun evento passato."}</p>
                    ) : (
                      <div className="flex flex-col divide-y divide-tv-green-deep/8">{passati.map(ev => riga(ev, true))}</div>
                    )}
                  </section>
                </div>
              );
            })()}
          </div>
        )}

        {/* ── Tab: missioni ── */}
        {tab === "missioni" && (
          <MissioniCards missionsData={missionsData} />
        )}

        {/* ── Tab: bacheca (nascosta, codice mantenuto) ── */}
        {tab === "bacheca" && (
          <div className="flex flex-col gap-4 max-w-2xl mx-auto w-full">
            <PostComposer user={user} token={token} onPost={handleNewPost} />

            {loadingPosts && posts.length === 0 ? (
              <div className="flex items-center justify-center py-10 text-tv-green-deep/75">
                <Loader2 size={24} className="animate-spin" />
              </div>
            ) : posts.length === 0 ? (
              <div className="text-center py-10 text-tv-green-deep/75">
                <Users size={32} className="mx-auto mb-2 opacity-30" />
                <p className="text-sm">Nessun post ancora. Sii il primo a condividere qualcosa!</p>
              </div>
            ) : (
              <>
                {posts.map(post => (
                  <PostCard key={post.id} post={post} currentUserId={user.id} token={token}
                    onDelete={handleDeletePost} onLikeToggle={handleLikeToggle} />
                ))}
                {posts.length < postsTotal && (
                  <button onClick={() => loadPosts(posts.length)} disabled={loadingPosts}
                    className="mx-auto px-6 py-2.5 rounded-full border border-tv-green-deep/20 text-sm font-semibold text-tv-green-deep/75 hover:text-tv-green-deep hover:border-tv-green-deep/40 transition-all disabled:opacity-40 flex items-center gap-2">
                    {loadingPosts ? <Loader2 size={14} className="animate-spin" /> : null}
                    Carica altri post
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {/* ── Tab: I nostri Club ── */}
        {tab === "clubs" && (
          <div className="flex flex-col gap-6">

            {/* Selettore club dinamico */}
            <div className="flex gap-2 p-1.5 bg-white rounded-2xl border border-tv-green-deep/8 w-fit">
              {CLUBS_CONFIG.filter((c) => c.areaSoci !== false).map(({ key, label, icon: Icon, iconColor }) => (
                <button
                  key={key}
                  onClick={() => setActiveClub(key)}
                  className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all ${
                    activeClub === key
                      ? "bg-tv-green-deep text-tv-cream shadow-sm"
                      : "text-tv-green-deep/75 hover:text-tv-green-deep hover:bg-tv-mint/30"
                  }`}
                >
                  <Icon size={14} className={activeClub === key ? "" : iconColor} />
                  {label}
                </button>
              ))}
            </div>

            {/* ── Club del Libro ── */}
            {activeClub === "club-del-libro" && (
              <>
                <div className="bg-white rounded-[2rem] border border-tv-green-deep/8 p-6">
                  <h2 className="font-display font-black text-lg text-tv-green-deep mb-4">Libri letti insieme</h2>
                  {books.length === 0 ? (
                    <p className="text-sm text-tv-green-deep/75 text-center py-6">Nessun libro concluso ancora.</p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                      {books.map(b => (
                        <Link key={b.id} to={`/club-del-libro/${b.id}`}
                          className="group flex flex-col gap-1.5 p-3 rounded-2xl hover:bg-tv-mint/30 transition-colors">
                          {b.cover_url ? (
                            <img src={b.cover_url} alt={b.title} className="w-full aspect-[2/3] object-cover rounded-xl shadow-sm" />
                          ) : (
                            <div className="w-full aspect-[2/3] bg-tv-green-deep/10 rounded-xl flex items-center justify-center">
                              <BookOpen size={24} className="text-tv-green-deep/75" />
                            </div>
                          )}
                          <p className="text-xs font-bold text-tv-green-deep leading-tight group-hover:text-tv-green transition-colors line-clamp-2">{b.title}</p>
                          <p className="text-[10px] text-tv-green-deep/75 truncate">{b.author}</p>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
                {loadingTab ? (
                  <div className="flex items-center justify-center py-10 text-tv-green-deep/75"><Loader2 size={24} className="animate-spin" /></div>
                ) : (
                  <>
                  <div className="bg-white rounded-[2rem] border border-tv-green-deep/8 p-6">
                    <div className="flex items-center gap-2 mb-4">
                      <MessageSquare size={16} className="text-tv-green-deep/75" />
                      <h2 className="font-display font-black text-lg text-tv-green-deep">Le mie recensioni</h2>
                    </div>
                    {reviews.length === 0 ? (
                      <p className="text-sm text-tv-green-deep/75 text-center py-4">Nessuna recensione ancora.</p>
                    ) : (
                      <div className="flex flex-col divide-y divide-tv-green-deep/8">
                        {reviews.map(r => (
                          <div key={r.id} className="py-3.5">
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-semibold text-sm text-tv-green-deep leading-tight">{r.book_title || "—"}</p>
                              <Stars rating={r.rating} />
                            </div>
                            {r.content && <p className="text-xs text-tv-green-deep/75 mt-1 line-clamp-2">{r.content}</p>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <button onClick={() => { setProposalModal("libri-votati"); setEditingProposal(null); }}
                      className="bg-white rounded-[2rem] border border-tv-green-deep/8 p-5 flex flex-col items-start gap-2 hover:border-tv-green-deep/20 hover:shadow-sm transition-all text-left">
                      <ThumbsUp size={20} className="text-tv-green-deep/75" />
                      <div className="font-display font-black text-3xl text-tv-green-deep">{votes.length}</div>
                      <div className="text-sm font-bold text-tv-green-deep/75">Proposte votate</div>
                      <span className="text-xs text-tv-green-deep/75">Apri →</span>
                    </button>
                    <button onClick={() => { setProposalModal("libri-proposti"); setEditingProposal(null); }}
                      className="bg-white rounded-[2rem] border border-tv-green-deep/8 p-5 flex flex-col items-start gap-2 hover:border-tv-green-deep/20 hover:shadow-sm transition-all text-left">
                      <Plus size={20} className="text-tv-green-deep/75" />
                      <div className="font-display font-black text-3xl text-tv-green-deep">{myProposals.length}</div>
                      <div className="text-sm font-bold text-tv-green-deep/75">Le mie proposte</div>
                      <span className="text-xs text-tv-green-deep/75">Apri →</span>
                    </button>
                  </div>
                  </>
                )}
              </>
            )}

            {/* ── Cineforum ── */}
            {activeClub === "cineforum" && (
              <>
                <div className="bg-white rounded-[2rem] border border-tv-green-deep/8 p-6">
                  <h2 className="font-display font-black text-lg text-tv-green-deep mb-4">Film visti insieme</h2>
                  {films.length === 0 ? (
                    <p className="text-sm text-tv-green-deep/75 text-center py-6">Nessun film concluso ancora.</p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                      {films.map(f => (
                        <div key={f.id} className="flex flex-col gap-1.5 p-3 rounded-2xl hover:bg-tv-sky/5 transition-colors">
                          {f.cover_url ? (
                            <img src={f.cover_url} alt={f.title} className="w-full aspect-[2/3] object-cover rounded-xl shadow-sm" />
                          ) : (
                            <div className="w-full aspect-[2/3] bg-tv-sky/10 rounded-xl flex items-center justify-center">
                              <Film size={24} className="text-tv-sky/40" />
                            </div>
                          )}
                          <p className="text-xs font-bold text-tv-green-deep leading-tight line-clamp-2">{f.title}</p>
                          <p className="text-[10px] text-tv-green-deep/75 truncate">{f.director}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                {loadingTab ? (
                  <div className="flex items-center justify-center py-10 text-tv-sky/40"><Loader2 size={24} className="animate-spin" /></div>
                ) : (
                  <>
                  <div className="bg-white rounded-[2rem] border border-tv-green-deep/8 p-6">
                    <div className="flex items-center gap-2 mb-4">
                      <MessageSquare size={16} className="text-tv-sky/60" />
                      <h2 className="font-display font-black text-lg text-tv-green-deep">Le mie recensioni</h2>
                    </div>
                    {filmReviews.length === 0 ? (
                      <p className="text-sm text-tv-green-deep/75 text-center py-4">Nessuna recensione ancora.</p>
                    ) : (
                      <div className="flex flex-col divide-y divide-tv-green-deep/8">
                        {filmReviews.map(r => (
                          <div key={r.id} className="py-3.5">
                            <div className="flex items-start justify-between gap-2">
                              <p className="font-semibold text-sm text-tv-green-deep leading-tight">{r.film_title || "—"}</p>
                              <Stars rating={r.rating} />
                            </div>
                            {r.content && <p className="text-xs text-tv-green-deep/75 mt-1 line-clamp-2">{r.content}</p>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <button onClick={() => { setProposalModal("film-votati"); setEditingFilmProposal(null); }}
                      className="bg-white rounded-[2rem] border border-tv-green-deep/8 p-5 flex flex-col items-start gap-2 hover:border-tv-sky/25 hover:shadow-sm transition-all text-left">
                      <ThumbsUp size={20} className="text-tv-sky/55" />
                      <div className="font-display font-black text-3xl text-tv-green-deep">{filmVotes.length}</div>
                      <div className="text-sm font-bold text-tv-green-deep/75">Proposte votate</div>
                      <span className="text-xs text-tv-green-deep/75">Apri →</span>
                    </button>
                    <button onClick={() => { setProposalModal("film-proposti"); setEditingFilmProposal(null); }}
                      className="bg-white rounded-[2rem] border border-tv-green-deep/8 p-5 flex flex-col items-start gap-2 hover:border-tv-sky/25 hover:shadow-sm transition-all text-left">
                      <Plus size={20} className="text-tv-sky/55" />
                      <div className="font-display font-black text-3xl text-tv-green-deep">{myFilmProposals.length}</div>
                      <div className="text-sm font-bold text-tv-green-deep/75">Le mie proposte</div>
                      <span className="text-xs text-tv-green-deep/75">Apri →</span>
                    </button>
                  </div>
                  </>
                )}
              </>
            )}

          </div>
        )}

        {/* ── Modal proposte ── */}
        {proposalModal && (
          <div className="fixed inset-0 z-50 flex items-start justify-center p-3 sm:p-6 bg-black/50 backdrop-blur-sm overflow-y-auto"
            onClick={e => e.target === e.currentTarget && setProposalModal(null)}>
            <div className="w-full max-w-2xl bg-tv-cream rounded-[2rem] shadow-2xl mt-8 mb-8 overflow-hidden">

              {/* Header */}
              <div className="flex items-center justify-between px-6 py-5 sm:px-8 border-b border-tv-green-deep/8">
                <h2 className="font-display font-black text-xl text-tv-green-deep">
                  {proposalModal === "libri-votati"   && "📚 Libri votati"}
                  {proposalModal === "film-votati"    && "🎬 Film votati"}
                  {proposalModal === "libri-proposti" && "📚 Libri proposti da me"}
                  {proposalModal === "film-proposti"  && "🎬 Film proposti da me"}
                </h2>
                <button aria-label="Chiudi" onClick={() => { setProposalModal(null); setEditingProposal(null); setEditingFilmProposal(null); }}
                  className="p-2 rounded-xl bg-tv-green-deep/10 text-tv-green-deep hover:bg-tv-green-deep/20 transition-colors">
                  <X aria-hidden="true" size={20} />
                </button>
              </div>

              {/* Body */}
              <div className="p-6 sm:p-8 max-h-[75vh] overflow-y-auto flex flex-col gap-4">

                {/* LIBRI VOTATI */}
                {proposalModal === "libri-votati" && (
                  votes.length === 0 ? (
                    <p className="text-sm text-tv-green-deep/75 text-center py-10">Nessun voto registrato.</p>
                  ) : (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-4">
                      {votes.map(p => {
                        const parts = (user.name || "").trim().split(" ");
                        const nome = parts[0] || ""; const cognome = parts.slice(1).join(" ") || "";
                        return (
                          <div key={p.id} className="flex flex-col gap-2">
                            {p.cover_url ? (
                              <img src={p.cover_url} alt={p.title} className="w-full aspect-[2/3] object-cover rounded-xl shadow-sm" />
                            ) : (
                              <div className="w-full aspect-[2/3] bg-tv-green-deep/10 rounded-xl flex items-center justify-center">
                                <BookOpen size={18} className="text-tv-green-deep/75" />
                              </div>
                            )}
                            <p className="text-[11px] font-bold text-tv-green-deep leading-tight line-clamp-2">{p.title}</p>
                            {p.author && <p className="text-[10px] text-tv-green-deep/75 truncate">{p.author}</p>}
                            <button onClick={async () => {
                              const r = await fetch(`${API}/api/proposals/${p.id}/unvote`, {
                                method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                                body: JSON.stringify({ nome, cognome })
                              });
                              if (r.ok) { setVotes(prev => prev.filter(v => v.id !== p.id)); toast.success("Voto rimosso!"); }
                              else toast.error("Errore nella rimozione del voto");
                            }} className="text-[10px] font-bold text-tv-bordeaux/60 hover:text-tv-bordeaux underline underline-offset-2 text-left">
                              ✕ Rimuovi voto
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )
                )}

                {/* FILM VOTATI */}
                {proposalModal === "film-votati" && (
                  filmVotes.length === 0 ? (
                    <p className="text-sm text-tv-green-deep/75 text-center py-10">Nessun voto registrato.</p>
                  ) : (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-4">
                      {filmVotes.map(p => {
                        const parts = (user.name || "").trim().split(" ");
                        const nome = parts[0] || ""; const cognome = parts.slice(1).join(" ") || "";
                        return (
                          <div key={p.id} className="flex flex-col gap-2">
                            {p.cover_url ? (
                              <img src={p.cover_url} alt={p.title} className="w-full aspect-[2/3] object-cover rounded-xl shadow-sm" />
                            ) : (
                              <div className="w-full aspect-[2/3] bg-tv-sky/10 rounded-xl flex items-center justify-center">
                                <Film size={18} className="text-tv-sky/40" />
                              </div>
                            )}
                            <p className="text-[11px] font-bold text-tv-green-deep leading-tight line-clamp-2">{p.title}</p>
                            {p.director && <p className="text-[10px] text-tv-green-deep/75 truncate">{p.director}</p>}
                            <button onClick={async () => {
                              const r = await fetch(`${API}/api/film-proposals/${p.id}/unvote`, {
                                method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                                body: JSON.stringify({ nome, cognome })
                              });
                              if (r.ok) { setFilmVotes(prev => prev.filter(v => v.id !== p.id)); toast.success("Voto rimosso!"); }
                              else toast.error("Errore nella rimozione del voto");
                            }} className="text-[10px] font-bold text-tv-bordeaux/60 hover:text-tv-bordeaux underline underline-offset-2 text-left">
                              ✕ Rimuovi voto
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )
                )}

                {/* LIBRI PROPOSTI */}
                {proposalModal === "libri-proposti" && (
                  myProposals.length === 0 ? (
                    <p className="text-sm text-tv-green-deep/75 text-center py-10">Nessuna proposta ancora.</p>
                  ) : (
                    <>
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-4">
                        {myProposals.map(p => (
                          <div key={p.id} className="flex flex-col gap-2">
                            {p.cover_url ? (
                              <img src={p.cover_url} alt={p.title} className="w-full aspect-[2/3] object-cover rounded-xl shadow-sm" />
                            ) : (
                              <div className="w-full aspect-[2/3] bg-tv-green-deep/10 rounded-xl flex items-center justify-center">
                                <BookOpen size={18} className="text-tv-green-deep/75" />
                              </div>
                            )}
                            <p className="text-[11px] font-bold text-tv-green-deep leading-tight line-clamp-2">{p.title}</p>
                            {p.author && <p className="text-[10px] text-tv-green-deep/75 truncate">{p.author}</p>}
                            <p className="text-[10px] text-tv-green-deep/75">{p.votes} voti</p>
                            <div className="flex gap-2">
                              <button onClick={() => setEditingProposal(ep => ep?.id === p.id ? null : { ...p })}
                                className={`text-[10px] font-bold underline underline-offset-2 ${editingProposal?.id === p.id ? "text-tv-green-deep" : "text-tv-green-deep/75 hover:text-tv-green-deep"}`}>
                                ✏️
                              </button>
                              <button onClick={async () => {
                                if (!window.confirm(`Eliminare "${p.title}"?`)) return;
                                const r = await fetch(`${API}/api/auth/me/proposals/${p.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
                                if (r.ok) { setMyProposals(prev => prev.filter(x => x.id !== p.id)); toast.success("Proposta eliminata!"); }
                                else toast.error("Errore nell'eliminazione");
                              }} className="text-[10px] font-bold text-tv-bordeaux/40 hover:text-tv-bordeaux underline underline-offset-2">
                                🗑️
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                      {editingProposal && myProposals.some(p => p.id === editingProposal.id) && (
                        <div className="p-4 bg-white rounded-2xl border border-tv-green-deep/12 flex flex-col gap-3">
                          <p className="text-xs font-black uppercase tracking-wider text-tv-green-deep/75 truncate">✏️ {editingProposal.title}</p>
                          <CatalogTitleInput id="my-proposal-title" type="book" missingOnly className="w-full px-3 py-2 rounded-xl border border-tv-green-deep/15 bg-tv-cream/40 text-sm text-tv-green-deep outline-none"
                            value={editingProposal.title} onChange={v => setEditingProposal(ep => ({ ...ep, title: v }))}
                            onPick={d => setEditingProposal(ep => fillFromCatalog(ep, d,
                              { author: "author", genre: "genre", cover_url: "cover_url", description: "description" }, { genres: BOOK_GENRES, onlyEmpty: true }))} />
                          <input className="w-full px-3 py-2 rounded-xl border border-tv-green-deep/15 bg-tv-cream/40 text-sm text-tv-green-deep outline-none" placeholder="Autore" value={editingProposal.author || ""} onChange={e => setEditingProposal(ep => ({ ...ep, author: e.target.value }))} />
                          <input className="w-full px-3 py-2 rounded-xl border border-tv-green-deep/15 bg-tv-cream/40 text-sm text-tv-green-deep outline-none" placeholder="URL copertina" value={editingProposal.cover_url || ""} onChange={e => setEditingProposal(ep => ({ ...ep, cover_url: e.target.value }))} />
                          <CoverSearchWidget defaultType="book" onSelect={url => setEditingProposal(ep => ({ ...ep, cover_url: url }))} />
                          <select className="w-full px-3 py-2 rounded-xl border border-tv-green-deep/15 bg-tv-cream/40 text-sm text-tv-green-deep outline-none" aria-label="Genere" value={editingProposal.genre || ""} onChange={e => setEditingProposal(ep => ({ ...ep, genre: e.target.value }))}>
                            <option value="">— Genere —</option>
                            {BOOK_GENRES.map(g => <option key={g} value={g}>{g}</option>)}
                          </select>
                          <textarea className="w-full px-3 py-2 rounded-xl border border-tv-green-deep/15 bg-tv-cream/40 text-sm text-tv-green-deep outline-none resize-y" rows={4} placeholder="Trama" aria-label="Trama" value={editingProposal.description || ""} onChange={e => setEditingProposal(ep => ({ ...ep, description: e.target.value }))} />
                          <div className="flex gap-2 mt-1">
                            <button className="flex-1 py-2 rounded-xl bg-tv-green-deep text-tv-cream text-sm font-bold" onClick={async () => {
                              const h = { Authorization: `Bearer ${token}` };
                              await fetch(`${API}/api/auth/me/proposals/${editingProposal.id}`, { method: "PATCH", headers: { ...h, "Content-Type": "application/json" }, body: JSON.stringify({ title: editingProposal.title, author: editingProposal.author, cover_url: editingProposal.cover_url, genre: editingProposal.genre || null, description: editingProposal.description || null }) });
                              setMyProposals(prev => prev.map(x => x.id === editingProposal.id ? { ...x, ...editingProposal } : x));
                              setEditingProposal(null); toast.success("Proposta aggiornata!");
                            }}>Salva</button>
                            <button className="px-4 py-2 rounded-xl border border-tv-green-deep/20 text-tv-green-deep text-sm font-bold" onClick={() => setEditingProposal(null)}>Annulla</button>
                          </div>
                        </div>
                      )}
                    </>
                  )
                )}

                {/* FILM PROPOSTI */}
                {proposalModal === "film-proposti" && (
                  myFilmProposals.length === 0 ? (
                    <p className="text-sm text-tv-green-deep/75 text-center py-10">Nessuna proposta ancora.</p>
                  ) : (
                    <>
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-4">
                        {myFilmProposals.map(p => (
                          <div key={p.id} className="flex flex-col gap-2">
                            {p.cover_url ? (
                              <img src={p.cover_url} alt={p.title} className="w-full aspect-[2/3] object-cover rounded-xl shadow-sm" />
                            ) : (
                              <div className="w-full aspect-[2/3] bg-tv-sky/10 rounded-xl flex items-center justify-center">
                                <Film size={18} className="text-tv-sky/40" />
                              </div>
                            )}
                            <p className="text-[11px] font-bold text-tv-green-deep leading-tight line-clamp-2">{p.title}</p>
                            {p.director && <p className="text-[10px] text-tv-green-deep/75 truncate">{p.director}</p>}
                            <p className="text-[10px] text-tv-green-deep/75">{p.votes} voti</p>
                            <div className="flex gap-2">
                              <button onClick={() => setEditingFilmProposal(ep => ep?.id === p.id ? null : { ...p })}
                                className={`text-[10px] font-bold underline underline-offset-2 ${editingFilmProposal?.id === p.id ? "text-tv-green-deep" : "text-tv-green-deep/75 hover:text-tv-green-deep"}`}>
                                ✏️
                              </button>
                              <button onClick={async () => {
                                if (!window.confirm(`Eliminare "${p.title}"?`)) return;
                                const r = await fetch(`${API}/api/auth/me/film-proposals/${p.id}`, { method: "DELETE", headers: { Authorization: `Bearer ${token}` } });
                                if (r.ok) { setMyFilmProposals(prev => prev.filter(x => x.id !== p.id)); toast.success("Proposta eliminata!"); }
                                else toast.error("Errore nell'eliminazione");
                              }} className="text-[10px] font-bold text-tv-bordeaux/40 hover:text-tv-bordeaux underline underline-offset-2">
                                🗑️
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                      {editingFilmProposal && myFilmProposals.some(p => p.id === editingFilmProposal.id) && (
                        <div className="p-4 bg-white rounded-2xl border border-tv-green-deep/12 flex flex-col gap-3">
                          <p className="text-xs font-black uppercase tracking-wider text-tv-green-deep/75 truncate">✏️ {editingFilmProposal.title}</p>
                          <CatalogTitleInput id="my-film-proposal-title" type="movie" missingOnly className="w-full px-3 py-2 rounded-xl border border-tv-green-deep/15 bg-tv-cream/40 text-sm text-tv-green-deep outline-none"
                            value={editingFilmProposal.title} onChange={v => setEditingFilmProposal(ep => ({ ...ep, title: v }))}
                            onPick={d => setEditingFilmProposal(ep => fillFromCatalog(ep, d,
                              { director: "director", genre: "genre", cover_url: "cover_url", description: "description", trailer_url: "trailer_url" }, { genres: FILM_GENRES, onlyEmpty: true }))} />
                          <input className="w-full px-3 py-2 rounded-xl border border-tv-green-deep/15 bg-tv-cream/40 text-sm text-tv-green-deep outline-none" placeholder="Regista" value={editingFilmProposal.director || ""} onChange={e => setEditingFilmProposal(ep => ({ ...ep, director: e.target.value }))} />
                          <input className="w-full px-3 py-2 rounded-xl border border-tv-green-deep/15 bg-tv-cream/40 text-sm text-tv-green-deep outline-none" placeholder="URL locandina" value={editingFilmProposal.cover_url || ""} onChange={e => setEditingFilmProposal(ep => ({ ...ep, cover_url: e.target.value }))} />
                          <CoverSearchWidget defaultType="movie" onSelect={url => setEditingFilmProposal(ep => ({ ...ep, cover_url: url }))} />
                          <select className="w-full px-3 py-2 rounded-xl border border-tv-green-deep/15 bg-tv-cream/40 text-sm text-tv-green-deep outline-none" aria-label="Genere" value={editingFilmProposal.genre || ""} onChange={e => setEditingFilmProposal(ep => ({ ...ep, genre: e.target.value }))}>
                            <option value="">— Genere —</option>
                            {FILM_GENRES.map(g => <option key={g} value={g}>{g}</option>)}
                          </select>
                          <textarea className="w-full px-3 py-2 rounded-xl border border-tv-green-deep/15 bg-tv-cream/40 text-sm text-tv-green-deep outline-none resize-y" rows={4} placeholder="Trama" aria-label="Trama" value={editingFilmProposal.description || ""} onChange={e => setEditingFilmProposal(ep => ({ ...ep, description: e.target.value }))} />
                          <input className="w-full px-3 py-2 rounded-xl border border-tv-green-deep/15 bg-tv-cream/40 text-sm text-tv-green-deep outline-none" placeholder="Trailer (URL YouTube)" aria-label="Trailer" value={editingFilmProposal.trailer_url || ""} onChange={e => setEditingFilmProposal(ep => ({ ...ep, trailer_url: e.target.value }))} />
                          <div className="flex gap-2 mt-1">
                            <button className="flex-1 py-2 rounded-xl bg-tv-green-deep text-tv-cream text-sm font-bold" onClick={async () => {
                              const h = { Authorization: `Bearer ${token}` };
                              await fetch(`${API}/api/auth/me/film-proposals/${editingFilmProposal.id}`, { method: "PATCH", headers: { ...h, "Content-Type": "application/json" }, body: JSON.stringify({ title: editingFilmProposal.title, director: editingFilmProposal.director, cover_url: editingFilmProposal.cover_url, genre: editingFilmProposal.genre || null, description: editingFilmProposal.description || null, trailer_url: editingFilmProposal.trailer_url || null }) });
                              setMyFilmProposals(prev => prev.map(x => x.id === editingFilmProposal.id ? { ...x, ...editingFilmProposal } : x));
                              setEditingFilmProposal(null); toast.success("Proposta aggiornata!");
                            }}>Salva</button>
                            <button className="px-4 py-2 rounded-xl border border-tv-green-deep/20 text-tv-green-deep text-sm font-bold" onClick={() => setEditingFilmProposal(null)}>Annulla</button>
                          </div>
                        </div>
                      )}
                    </>
                  )
                )}

              </div>
            </div>
          </div>
        )}

        {/* ── Tab: profilo ── */}
      </main>
      <Footer />
    </div>
  );
};

export default AreaSoci;
