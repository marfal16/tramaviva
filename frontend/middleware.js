// Solo i bot che generano anteprime dei link. I motori di ricerca (Googlebot, Bingbot...)
// NON stanno qui: devono ricevere la pagina vera, non una pagina vuota con redirect.
const BOT_RE = /facebookexternalhit|twitterbot|telegrambot|whatsapp|linkedinbot|slackbot|discordbot/i;

const BACKEND = process.env.REACT_APP_BACKEND_URL || process.env.BACKEND_URL || '';
const SITE = 'https://www.tramavivaaps.com';

function esc(s) {
  return (s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const STATIC_PAGES = {
  '/Cineforum': {
    title: 'Cineforum — Trama Viva APS',
    description: 'Proponi e vota i film del mese con la community di Trama Viva. Ogni mese un nuovo titolo scelto insieme.',
    image: `${SITE}/og-cineforum.jpg`,
  },
  '/cineforum': {
    title: 'Cineforum — Trama Viva APS',
    description: 'Proponi e vota i film del mese con la community di Trama Viva. Ogni mese un nuovo titolo scelto insieme.',
    image: `${SITE}/og-cineforum.jpg`,
  },
  '/club-del-libro': {
    title: 'Club del Libro — Trama Viva APS',
    description: 'Proponi e vota i libri del mese con la community di Trama Viva. Ogni mese una nuova lettura scelta insieme.',
    image: `${SITE}/og-clubdellibro.jpg`,
  },
  '/ClubDelLibro': {
    title: 'Club del Libro — Trama Viva APS',
    description: 'Proponi e vota i libri del mese con la community di Trama Viva. Ogni mese una nuova lettura scelta insieme.',
    image: `${SITE}/og-clubdellibro.jpg`,
  },
};

export const config = {
  matcher: ['/sitemap.xml', '/eventi/:slug*', '/Cineforum', '/cineforum', '/club-del-libro', '/ClubDelLibro'],
};

// Pagine pubbliche fisse da segnalare ai motori di ricerca
const SITEMAP_PAGES = [
  ['/', '1.0'],
  ['/progetti', '0.8'],
  ['/eventi/archivio', '0.6'],
  ['/club-del-libro', '0.8'],
  ['/club-del-libro/libreria', '0.5'],
  ['/cineforum', '0.8'],
  ['/cineforum/cineteca', '0.5'],
  ['/la-trama-e-tratta', '0.8'],
  ['/la-trama-e-tratta/ludoteca', '0.5'],
  ['/tramonti', '0.8'],
  ['/tramonti/sentieri', '0.6'],
  ['/iscrizione', '0.6'],
  ['/supportaci', '0.6'],
  ['/privacy-policy', '0.2'],
  ['/cookie-policy', '0.2'],
  ['/condizioni', '0.2'],
  ['/accessibilita', '0.2'],
];

async function fetchJson(path) {
  try {
    const res = await fetch(`${BACKEND}${path}`);
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch (_) {
    return [];
  }
}

async function sitemap() {
  const [events, projects, sentieri] = await Promise.all([fetchJson('/api/events'), fetchJson('/api/projects'), fetchJson('/api/sentieri')]);
  const urls = SITEMAP_PAGES.map(([path, priority]) => ({ loc: SITE + path, priority }));
  for (const p of projects) {
    if (p && p.slug) urls.push({ loc: `${SITE}/progetti/${encodeURIComponent(p.slug)}`, priority: '0.7' });
  }
  for (const s of sentieri) {
    if (s && s.slug) urls.push({ loc: `${SITE}/tramonti/sentieri/${encodeURIComponent(s.slug)}`, priority: '0.5' });
  }
  for (const ev of events) {
    const id = ev && (ev.slug || ev.id);
    if (!id) continue;
    urls.push({ loc: `${SITE}/eventi/${encodeURIComponent(id)}`, priority: '0.7' });
  }
  const body = urls.map((u) =>
    `  <url><loc>${esc(u.loc)}</loc><priority>${u.priority}</priority></url>`
  ).join('\n');
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  });
}

export default async function middleware(request) {
  const url = new URL(request.url);
  if (url.pathname === '/sitemap.xml') return sitemap();

  const ua = request.headers.get('user-agent') || '';
  if (!BOT_RE.test(ua)) return; // real user — pass through to SPA

  const pathname = url.pathname;

  // Pagine statiche (Cineforum, Club del Libro)
  if (STATIC_PAGES[pathname]) {
    const page = STATIC_PAGES[pathname];
    const finalImageUrl = page.image;
    const html = `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <title>${esc(page.title)}</title>
  <meta name="description" content="${esc(page.description)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Trama Viva APS">
  <meta property="og:title" content="${esc(page.title)}">
  <meta property="og:description" content="${esc(page.description)}">
  <meta property="og:image" content="${esc(finalImageUrl)}">
  <meta property="og:url" content="${esc(SITE + pathname)}">
  <meta property="og:locale" content="it_IT">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(page.title)}">
  <meta name="twitter:description" content="${esc(page.description)}">
  <meta name="twitter:image" content="${esc(finalImageUrl)}">
  <meta http-equiv="refresh" content="0; url=${esc(SITE + pathname)}">
</head>
<body></body>
</html>`;
    return new Response(html, {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
    });
  }

  // Pagine eventi dinamiche
  const parts = pathname.split('/').filter(Boolean);
  const slug = parts[1] || '';
  if (!slug) return;

  let title = 'Trama Viva APS — Evento';
  let description = 'Un evento di Trama Viva APS — Intrecciamo storie, persone e opportunità.';
  let imageUrl = `${SITE}/tramaviva-full.jpg`;
  const eventUrl = `${SITE}/eventi/${slug}`;

  try {
    const res = await fetch(`${BACKEND}/api/events/${slug}`, { cf: { cacheTtl: 60 } });
    if (res.ok) {
      const ev = await res.json();
      title = `${ev.title || 'Evento'} — Trama Viva APS`;
      description = (ev.description || description).replace(/\*{1,3}([^*\n]+?)\*{1,3}/g, '$1').slice(0, 250);
      if (ev.has_image) imageUrl = `${BACKEND}/api/events/${ev.id || slug}/image`;
    }
  } catch (_) { /* usa defaults */ }

  const html = `<!DOCTYPE html>
<html lang="it">
<head>
  <meta charset="UTF-8">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Trama Viva APS">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:image" content="${esc(imageUrl)}">
  <meta property="og:url" content="${esc(eventUrl)}">
  <meta property="og:locale" content="it_IT">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(description)}">
  <meta name="twitter:image" content="${esc(imageUrl)}">
  <meta http-equiv="refresh" content="0; url=${esc(eventUrl)}">
</head>
<body></body>
</html>`;

  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=60' },
  });
}
