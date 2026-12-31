// Metajuego competitivo de Yu-Gi-Oh! (formato TCG).
//
// Fuentes:
//  - YGO Omega (omega.duelistsunite.org): estadísticas de la ladder TCG (uso, tier, win rate esperado, efecto de ir
//    primero) y el % de victorias de cada arquetipo contra los demás. Las páginas son públicas; se leen pocas veces
//    al día (sus términos piden no sobrecargar el sitio).
//  - YGOPRODeck: listas de "Tournament Meta Decks" (torneos oficiales: WCQ Regionales, YCS…) con main, extra y side,
//    para el uso por arquetipo y las cartas más jugadas. Los datos de cartas vienen de su API pública (v7).
//
// Las imágenes de cartas se descargan una sola vez y se guardan en nuestro almacenamiento (YGOPRODeck pide no
// enlazarlas directamente).
import { putFile, publicUrl, fileExists } from './storage/index.js';

const OMEGA = 'https://omega.duelistsunite.org';
const YGOPRO_DECKS = 'https://ygoprodeck.com/api/decks/getDecks.php?format=Tournament%20Meta%20Decks';
const YGOPRO_API = 'https://db.ygoprodeck.com/api/v7';
const UA = 'MacaiTCG/1.0 (estadisticas de metajuego)';
const OMEGA_MATCHUP_DECKS = 12;   // arquetipos de los que se leen enfrentamientos, techs y lista de referencia (cada página ~600 KB)
const YGOPRO_PAGES = 12;          // 12 × 20 listas ≈ el último mes (YGOPRODeck sube ~400 listas al mes)
const IMAGE_BUDGET = 180;         // imágenes nuevas por actualización (pequeñas, ~15 KB)

export async function get(url, type = 'json') {
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
  if (res.status === 429) throw new Error('Demasiadas peticiones');
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
  return type === 'json' ? res.json() : type === 'buffer' ? Buffer.from(await res.arrayBuffer()) : res.text();
}
export async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await Promise.resolve().then(() => fn(items[k], k)).catch(() => null); }
  }));
  return out;
}
const decode = s => String(s || '').replace(/&#x27;|&#0?39;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const r1 = n => Math.round(n * 10) / 10;

// Contenido incrustado de las páginas Next.js de Omega (self.__next_f.push([1,"..."]))
function nextPayload(html) {
  const re = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g;
  let all = '', m;
  while ((m = re.exec(html))) { try { all += JSON.parse(`"${m[1]}"`); } catch { /* fragmento raro */ } }
  return all;
}
// Extrae el arreglo JSON que sigue a una clave ("decks":[...]) respetando corchetes y comillas
function jsonArrayAfter(text, key, from = 0) {
  const k = text.indexOf(`"${key}":[`, from);
  if (k < 0) return null;
  let i = text.indexOf('[', k), depth = 0, inStr = false;
  for (let j = i; j < text.length; j++) {
    const ch = text[j];
    if (inStr) { if (ch === '\\') j++; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true; else if (ch === '[') depth++; else if (ch === ']' && --depth === 0) {
      try { return JSON.parse(text.slice(i, j + 1)); } catch { return null; }
    }
  }
  return null;
}

// ---------- Omega: ladder TCG ----------
// Omega publica desde el 29 dic 2026 un JSON con los últimos 7 días de la ladder (formato 33 = TCG, 17 = Genesys):
// por familia de deck, apariciones (count), partidas, victorias y partidas decididas. Ya no da el uso por semana: se va
// guardando aquí (una columna por semana, hasta 12) para la gráfica y la tendencia.
const OMEGA_JSON = `${OMEGA}/omega-public`;
const weekOf = iso => { const d = new Date(iso || Date.now()); d.setUTCHours(12, 0, 0, 0); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10); };
// Intervalo de Wilson al 95 % para el % de victorias
const wilson = (w, n) => { if (!n) return [null, null]; const z = 1.96, p = w / n, c = p + z * z / (2 * n), m = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)), d = 1 + z * z / n; return [r1((c - m) / d * 100), r1((c + m) / d * 100)]; };

export async function fetchOmegaLadder(prev = null, format = '33') {
  const rep = await get(`${OMEGA_JSON}/stats.json`);
  const f = rep?.formats?.[format];
  if (!f?.decks?.length || !f.matches) throw new Error('Omega: reporte sin decks');
  const total = 2 * f.matches;
  const week = weekOf(rep.updated);
  const prevWeeks = prev?.weeks || [];
  const same = prevWeeks[prevWeeks.length - 1] === week;
  const weeks = (same ? prevWeeks : [...prevWeeks, week]);
  const prevBy = new Map((prev?.decks || []).map(d => [d.name, d.weekly || []]));
  const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
  const cut = Math.max(0, weeks.length - 12);
  const decks = f.decks.filter(d => d?.name && d.count > 0).sort((a, b) => b.count - a.count).slice(0, 40).map(d => {
    const share = r1(d.count / total * 100);
    const old = prevWeeks.map((_, i) => prevBy.get(d.name)?.[i] ?? 0);
    const weekly = (same ? [...old.slice(0, -1), share] : [...old, share]).slice(cut);
    const trend = weekly.length >= 4 ? r1(avg(weekly.slice(-2)) - avg(weekly.slice(-4, -2))) : weekly.length >= 2 ? r1(weekly[weekly.length - 1] - weekly[weekly.length - 2]) : null;
    const [lo, hi] = wilson(d.wins || 0, d.decided || 0);
    return { weekly, trend, key: String(d.key), name: d.name, face: d.face ? String(d.face) : null, tier: null, share, players: null, games: d.matches || 0,
      winrate: d.decided ? r1(d.wins / d.decided * 100) : null, wr_lo: lo, wr_hi: hi, first_wr: null, second_wr: null };
  });
  return { built_at: rep.updated || null, since: rep.since || null, weeks: weeks.slice(cut), decks, _families: Object.fromEntries(f.decks.map(d => [String(d.key), d.name])) };
}

// ---------- Omega: enfrentamientos, techs y lista de referencia de los arquetipos principales ----------
// Cada página de arquetipo trae:
//  - matchups: % de victorias contra cada rival (yendo primero y segundo)
//  - against: las cartas que más le juegan en contra, con su % de victorias cuando el rival la tiene y cuando no
//    (si baja, la carta le funciona al rival: es un tech contra este arquetipo)
//  - sampleDeck: la lista más representativa (main, extra y side)
async function fetchOmegaMatchups(decks, families = {}, format = '33') {
  const rep = await get(`${OMEGA_JSON}/matchups-${format}.json`);
  const rows = Array.isArray(rep?.rows) ? rep.rows : [];
  if (!rows.length) throw new Error('Omega: sin enfrentamientos');
  const ladder = new Set(decks.map(d => d.name));
  const acc = {};
  for (const [a, b, w, l, dr] of rows) {
    const na = families[String(a).split('-')[0]], nb = families[String(b).split('-')[0]];
    if (!na || !nb || na === nb || !ladder.has(na) || !ladder.has(nb)) continue;
    for (const [x, y, ww, ll] of [[na, nb, w, l], [nb, na, l, w]]) {
      const c = ((acc[x] ??= {})[y] ??= { w: 0, l: 0, d: 0 });
      c.w += ww || 0; c.l += ll || 0; c.d += dr || 0;
    }
  }
  const cells = {};
  for (const [x, row] of Object.entries(acc)) for (const [y, c] of Object.entries(row)) {
    if (c.w + c.l === 0) continue;
    (cells[x] ??= {})[y] = { games: c.w + c.l + c.d, wr: r1(c.w / (c.w + c.l) * 100), first: null, second: null };
  }
  const top = decks.slice(0, OMEGA_MATCHUP_DECKS);
  const seen = new Set([...Object.keys(cells), ...Object.values(cells).flatMap(c => Object.keys(c))]);
  const all = decks.filter(d => seen.has(d.name)).map(d => ({ name: d.name, face: d.face }));
  // Omega ya no publica las cartas que le ganan a cada deck ni una lista de muestra: los techs salen de las listas de torneo
  return { decks: top.map(d => ({ name: d.name, face: d.face })), all, cells, _against: {}, _samples: {} };
}

// ---------- YGOPRODeck: listas de torneos ----------
// YGOPRODeck da la fecha relativa ("2 days ago", "1 week ago", "a month ago"): se convierte a una fecha aproximada
function approxDate(v) {
  const m = /^(\d+|an?)\s+(minute|hour|day|week|month|year)s?\s+ago$/i.exec(String(v || '').trim());
  if (!m) { const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : null; }
  const n = /^an?$/i.test(m[1]) ? 1 : Number(m[1]);
  const ms = { minute: 60e3, hour: 3600e3, day: 86400e3, week: 7 * 86400e3, month: 30 * 86400e3, year: 365 * 86400e3 }[m[2].toLowerCase()];
  return new Date(Date.now() - n * ms).toISOString().slice(0, 10);
}
const parseIds = v => { try { return (Array.isArray(v) ? v : JSON.parse(v || '[]')).map(String); } catch { return []; } };

// Cartas de una lista desde su página (var maindeckjs = '["id",...]', extradeckjs, sidedeckjs)
export async function fetchDeckPage(prettyUrl) {
  const html = await get(`https://ygoprodeck.com/deck/${prettyUrl}`, 'html');
  const arr = name => { const m = new RegExp(`var ${name}\\s*=\\s*'(\\[[^']*\\])'`).exec(html); return m ? parseIds(m[1]) : []; };
  return { main: arr('maindeckjs'), extra: arr('extradeckjs'), side: arr('sidedeckjs') };
}

// Listas de torneo. Desde el 29 dic 2026 el listado de YGOPRODeck ya no trae el número ni las cartas de cada lista:
// el número sale de su dirección (…-751672) y las cartas de su página. Las que ya están en el índice del explorador
// (known: id → { main, extra, side }) no se vuelven a descargar; las nuevas se leen hasta agotar budgetMs y el resto
// queda para la siguiente actualización.
export async function fetchYgoproDecks(base = YGOPRO_DECKS, nPages = YGOPRO_PAGES, tag = null, { known = new Map(), budgetMs = 30000 } = {}) {
  const t0 = Date.now();
  const pages = await pool([...Array(nPages).keys()], 3, i => get(`${base}${i ? `&offset=${i * 20}` : ''}`));
  const seen = new Set();
  const idOf = d => String(d.deckNum || /-(\d+)$/.exec(d.pretty_url || '')?.[1] || '');
  const list = pages.flat().filter(Boolean).filter(d => { const id = idOf(d); return id && !seen.has(id) && seen.add(id); });
  if (pages.every(p => p == null)) throw new Error('YGOPRODeck no respondió');
  const lists = new Map();
  for (const d of list) {
    const id = idOf(d);
    if (d.main_deck) lists.set(id, { main: parseIds(d.main_deck), extra: parseIds(d.extra_deck), side: parseIds(d.side_deck) });
    else if (known.has(id)) lists.set(id, known.get(id));
  }
  const todo = list.filter(d => !lists.has(idOf(d)) && d.pretty_url);
  await pool(todo, 6, async d => {
    if (Date.now() - t0 > budgetMs) return;
    const l = await fetchDeckPage(d.pretty_url).catch(() => null);
    if (l?.main.length >= 40) lists.set(idOf(d), l);
  });
  return list.filter(d => lists.has(idOf(d))).map((d, idx) => ({
    id: idOf(d), order: idx, archetype: decode(d.deck_name || '').trim() || 'Sin nombre', date: approxDate(d.submit_date),
    tournament: decode(d.tournamentName || ''), placement: decode(d.tournamentPlacement || ''),
    players: Number(d.tournamentPlayerCount) || null, player: decode(d.tournamentPlayerName || ''),
    cover: String(d.cover_card || ''), url: d.pretty_url ? `https://ygoprodeck.com/deck/${d.pretty_url}` : null,
    ...lists.get(idOf(d)), ...(tag ? { src: tag } : {}),
  }));
}

// Lugar aproximado como número (Winner=1, Top 4=4, Top 8=8, "2nd"=2…)
export const placeNum = p => { const s = String(p).toLowerCase(); if (/winner|1st|champ/.test(s)) return 1; if (/2nd|finalist|runner/.test(s)) return 2;
  const t = /top\s*(\d+)/.exec(s); if (t) return Number(t[1]); const n = parseInt(s, 10); return Number.isFinite(n) ? n : 99; };

// La portada de una lista la elige quien la sube y a veces es una carta genérica (Ash Blossom, Maxx "C"…).
// Genérica = la juegan listas de 3 o más arquetipos, o es portada en 2 o más arquetipos.
// Esas portadas se cambian por la carta más representativa del arquetipo.
export function fixCovers(decks) {
  const playedBy = new Map(), coverOf = new Map();
  const add = (m, id, a) => { if (!id) return; if (!m.has(id)) m.set(id, new Set()); m.get(id).add(a); };
  for (const d of decks) { for (const id of new Set([...d.main, ...d.extra])) add(playedBy, id, d.archetype); add(coverOf, d.cover, d.archetype); }
  const generic = id => !id || (playedBy.get(id)?.size || 0) >= 3 || (coverOf.get(id)?.size || 0) >= 2;
  const groups = new Map();
  for (const d of decks) { if (!groups.has(d.archetype)) groups.set(d.archetype, []); groups.get(d.archetype).push(d); }
  for (const l of groups.values()) {
    const votes = new Map();
    for (const d of l) if (!generic(d.cover)) votes.set(d.cover, (votes.get(d.cover) || 0) + 1);
    let face = [...votes].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!face) {
      // Nadie puso una portada propia: la carta exclusiva del arquetipo que más listas juegan
      const n = new Map();
      for (const d of l) for (const id of new Set(d.main)) if ((playedBy.get(id)?.size || 0) === 1) n.set(id, (n.get(id) || 0) + 1);
      face = [...n].sort((a, b) => b[1] - a[1])[0]?.[0];
    }
    if (face) for (const d of l) if (generic(d.cover)) d.cover = face;
  }
}

export function ygoArchetypes(decks) {
  const n = decks.length || 1;
  const half = Math.floor(decks.length / 2);          // las listas vienen de la más nueva a la más vieja
  const map = new Map();
  for (const d of decks) {
    if (!map.has(d.archetype)) map.set(d.archetype, { name: d.archetype, cover: d.cover, lists: 0, wins: 0, top4: 0, recent: 0, prev: 0, points: 0 });
    const a = map.get(d.archetype);
    a.lists++; const p = placeNum(d.placement);
    if (p === 1) a.wins++; if (p <= 4) a.top4++;
    // Puntos de resultado (para la tier list): mejor lugar, torneo más grande y más reciente = más puntos
    const place = p === 1 ? 4 : p === 2 ? 3 : p <= 4 ? 2.5 : p <= 8 ? 2 : 1;
    const size = d.players ? Math.min(1.5, Math.max(0.5, Math.log2(d.players) / 6)) : 1;
    a.points += place * size * (d.order < half ? 1 : 0.6);
    if (d.order < half) a.recent++; else a.prev++;
  }
  return [...map.values()].map(a => ({
    ...a, points: r1(a.points), share: r1(a.lists / n * 100),
    trend: half ? r1(a.recent / Math.max(1, half) * 100 - a.prev / Math.max(1, decks.length - half) * 100) : null,
  })).sort((a, b) => b.lists - a.lists);
}

export function ygoCardUsage(decks) {
  const n = decks.length || 1;
  const sections = { main: new Map(), extra: new Map(), side: new Map() };
  const archOf = new Map();                            // carta → arquetipos que la usan (para detectar "staples")
  for (const d of decks) for (const sec of Object.keys(sections)) {
    const counts = new Map();
    d[sec].forEach(id => counts.set(id, (counts.get(id) || 0) + 1));
    for (const [id, c] of counts) {
      const m = sections[sec];
      if (!m.has(id)) m.set(id, { id, decks: 0, copies: 0 });
      const r = m.get(id); r.decks++; r.copies += c;
      if (!archOf.has(id)) archOf.set(id, new Set()); archOf.get(id).add(d.archetype);
    }
  }
  const nArch = new Set(decks.map(d => d.archetype)).size || 1;
  const fmt = (m, limit) => [...m.values()].map(r => ({ id: r.id, pct: r1(r.decks / n * 100), avg: r1(r.copies / r.decks),
    archetypes: archOf.get(r.id)?.size || 0, staple: (archOf.get(r.id)?.size || 0) / nArch >= 0.3 }))
    .sort((a, b) => b.pct - a.pct).slice(0, limit);
  // Por arquetipo (los 12 con más listas): núcleo, flexibles y techs
  const groups = new Map();
  decks.forEach(d => { if (!groups.has(d.archetype)) groups.set(d.archetype, []); groups.get(d.archetype).push(d); });
  const archetypes = [...groups].filter(([, l]) => l.length >= 2).sort((a, b) => b[1].length - a[1].length).slice(0, 16).map(([name, l]) => {
    const per = { main: new Map(), extra: new Map(), side: new Map() };
    for (const d of l) for (const sec of Object.keys(per)) {
      const counts = new Map(); d[sec].forEach(id => counts.set(id, (counts.get(id) || 0) + 1));
      for (const [id, c] of counts) {
        if (!per[sec].has(id)) per[sec].set(id, { id, decks: 0, copies: 0, dist: [0, 0, 0] });
        const r = per[sec].get(id); r.decks++; r.copies += c; r.dist[Math.min(3, c) - 1]++;
      }
    }
    // dist: en cuántas listas va con 1, 2 y 3 copias (para las proporciones "3× en el 80 %")
    const pack = (m, lim) => [...m.values()].map(r => { const pct = r1(r.decks / l.length * 100); return { id: r.id, pct, avg: r1(r.copies / r.decks), dist: r.dist, role: pct >= 85 ? 'core' : pct >= 30 ? 'flex' : 'tech' }; })
      .sort((a, b) => b.pct - a.pct).slice(0, lim);
    return { name, lists: l.length, cover: l[0].cover, main: pack(per.main, 30), extra: pack(per.extra, 15), side: pack(per.side, 15) };
  });
  return { lists: decks.length, main: fmt(sections.main, 80), extra: fmt(sections.extra, 40), side: fmt(sections.side, 50), archetypes };
}

// Nombres y tipos de las cartas (API v7 de YGOPRODeck, de a 40 ids por petición)
export async function cardInfo(ids, known = {}) {
  const out = { ...known };
  const todo = [...new Set(ids)].filter(id => id && (!out[id] || out[id].price === undefined));
  const batches = [];
  for (let i = 0; i < todo.length; i += 40) batches.push(todo.slice(i, i + 40));
  await pool(batches.slice(0, 40), 4, async b => {
    const { data = [] } = await get(`${YGOPRO_API}/cardinfo.php?id=${b.join(',')}`);
    for (const c of data) {
      const kind = /spell/i.test(c.type) ? 'spell' : /trap/i.test(c.type) ? 'trap' : /fusion|synchro|xyz|link/i.test(c.frameType || '') ? 'extra' : 'monster';
      const price = Math.round((parseFloat(c.card_prices?.[0]?.tcgplayer_price) || 0) * 100) / 100;
      const base = { name: c.name, kind, frame: String(c.frameType || '').replace(/_pendulum$/, ''), archetype: c.archetype || '', canon: String(c.id), price };
      out[String(c.id)] = base;
      // Las artes alternativas comparten datos y apuntan a la misma id canónica
      for (const img of c.card_images || []) out[String(img.id)] = base;
    }
  });
  return out;
}

// Descarga la imagen pequeña de cada carta una vez y la guarda en nuestro almacenamiento
async function cacheImages(ids, known = {}) {
  const out = { ...known };
  const todo = [...new Set(ids)].filter(id => id && !out[id]).slice(0, IMAGE_BUDGET);
  await pool(todo, 4, async id => {
    const buf = await get(`https://images.ygoprodeck.com/images/cards_small/${id}.jpg`, 'buffer');
    const key = `ref/ygo-small-${id}.jpg`;
    await putFile(key, buf, 'image/jpeg');
    out[id] = publicUrl(key);
  });
  return out;
}

// Imágenes de una lista (al pedirla): las que ya están guardadas se reconocen sin descargarlas otra vez
export async function ensureImages(ids, known = {}, budget = 60) {
  const out = {};
  const todo = [...new Set(ids)].filter(Boolean);
  let left = budget;
  await pool(todo, 6, async id => {
    if (known[id]) { out[id] = known[id]; return; }
    const key = `ref/ygo-small-${id}.jpg`;
    if (await fileExists(key)) { out[id] = publicUrl(key); return; }
    if (left-- <= 0) return;
    const buf = await get(`https://images.ygoprodeck.com/images/cards_small/${id}.jpg`, 'buffer');
    await putFile(key, buf, 'image/jpeg');
    out[id] = publicUrl(key);
  });
  return out;
}

// ---------- Techs contra cada arquetipo ----------
// Datos de juego y texto de las cartas (para explicar por qué un tech funciona contra la lista del rival)
async function cardDetails(ids, maxBatches = 12) {
  const out = {};
  const todo = [...new Set(ids)].filter(id => /^\d+$/.test(id));
  const batches = [];
  for (let i = 0; i < todo.length; i += 40) batches.push(todo.slice(i, i + 40));
  await pool(batches.slice(0, maxBatches), maxBatches > 12 ? 3 : 2, async b => {
    const { data = [] } = await get(`${YGOPRO_API}/cardinfo.php?id=${b.join(',')}`);
    for (const c of data) {
      const d = { name: c.name, type: c.type || '', frame: String(c.frameType || '').replace(/_pendulum$/, ''), race: c.race || '', attribute: c.attribute || '', archetype: c.archetype || '', desc: String(c.desc || '').slice(0, 900) };
      out[String(c.id)] = d;
      for (const img of c.card_images || []) out[String(img.id)] = d;
    }
  });
  return out;
}

const FRAME_ES = { fusion: 'Fusión', synchro: 'Sincronía', xyz: 'Xyz', link: 'Link' };
const ATTR_ES = { LIGHT: 'LUZ', DARK: 'OSCURIDAD', FIRE: 'FUEGO', WATER: 'AGUA', EARTH: 'TIERRA', WIND: 'VIENTO', DIVINE: 'DIVINO' };
const list2 = arr => (arr.length <= 1 ? (arr[0] || '') : `${arr.slice(0, -1).join(', ')} y ${arr.at(-1)}`);
const few = (arr, n = 3) => list2([...new Set(arr)].slice(0, n));

// Qué hace la lista del rival: busca, invoca desde el Deck, usa el Cementerio, juega Mágicas/Trampas que se quedan…
function rivalProfile(sample, det) {
  const withDet = list => list.map(c => ({ ...c, ...(det[c.id] || {}), name: c.name || det[c.id]?.name || '' }));
  const main = withDet(sample.main), extra = withDet(sample.extra);
  const isMon = c => /monster/i.test(c.type || '');
  const byCount = list => [...list].sort((a, b) => b.count - a.count).map(c => c.name);
  const frames = {};
  for (const c of extra) if (FRAME_ES[c.frame]) frames[c.frame] = (frames[c.frame] || 0) + c.count;
  const attrs = {};
  for (const c of main.filter(isMon)) if (c.attribute) attrs[c.attribute] = (attrs[c.attribute] || 0) + c.count;
  // Monstruos propios del deck (de su arquetipo y sin contar hand traps genéricas como Ash Blossom)
  const archCount = {};
  for (const c of [...main, ...extra]) if (c.archetype) archCount[c.archetype] = (archCount[c.archetype] || 0) + c.count;
  const coreArch = Object.entries(archCount).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const handTrap = c => /(discard this card|send this card from your hand|from your hand to the GY)/i.test(c.desc || '') && !(coreArch && c.archetype === coreArch);
  const own = main.filter(c => isMon(c) && !/normal monster/i.test(c.type || '') && !handTrap(c));
  own.sort((a, b) => (b.archetype === coreArch) - (a.archetype === coreArch) || b.count - a.count);
  return {
    searchers: byCount(main.filter(c => /add (1|one|up to \w+|\d+|a)\b[^.]{0,90}from your (Deck|GY)[^.]{0,30}to your hand/i.test(c.desc || ''))),
    deckSummons: byCount([...main, ...extra].filter(c => /Special Summon[^.]{0,90}from your (Deck|hand or Deck)/i.test(c.desc || ''))),
    deckSends: byCount(main.filter(c => /send[^.]{0,60}from your Deck to the (GY|Graveyard)/i.test(c.desc || ''))),
    graveyard: byCount([...main, ...extra].filter(c => isMon(c) && /((in|from) your (GY|Graveyard)|is sent to the (GY|Graveyard)|banish this card from your (GY|Graveyard))/i.test(c.desc || ''))),
    spellsTraps: main.filter(c => /spell|trap/i.test(c.type || '')).reduce((n, c) => n + c.count, 0),
    lingering: byCount(main.filter(c => /spell|trap/i.test(c.type || '') && /continuous|field|equip/i.test(c.race || ''))),
    monsters: own.map(c => c.name),
    extraTotal: extra.reduce((n, c) => n + c.count, 0), frames,
    bosses: byCount(extra).slice(0, 3),
    attrs,
  };
}
const extraSummary = P => Object.entries(P.frames).sort((a, b) => b[1] - a[1]).map(([f, n]) => `${n} ${FRAME_ES[f]}`).join(', ');

// Razones concretas: lo que hace la carta (texto oficial) cruzado con lo que juega el rival
function techReasons(d, P, R) {
  const t = d?.desc || '', out = [];
  const push = s => { if (s && !out.includes(s)) out.push(s); };
  if (/(add a card from the Deck to the hand|Special Summon from the Deck|send a card from the Deck to the GY)/i.test(t)) {
    if (P.searchers.length) push(`${R} busca cartas de su Deck todo el tiempo (${few(P.searchers)}), y esta carta niega esos efectos.`);
    else if (P.deckSummons.length) push(`${R} invoca desde el Deck (${few(P.deckSummons)}), y esta carta niega ese efecto.`);
  } else if (/added from (the|either player's) (Main )?Deck to (the|your opponent's) hand|added from the Main Deck/i.test(t) && P.searchers.length >= 2)
    push(`${R} encadena varias búsquedas en el mismo turno (${few(P.searchers)}): después de la primera, ya no puede añadir más cartas a la mano.`);
  const negatesMonsters = /negate/i.test(t) && /(monster effect|effects? of (that|the) (card|monster)|its effects)/i.test(t) && !/(Spell\/Trap|Spell or Trap)/i.test(t);
  if (negatesMonsters && P.monsters.length) push(`Niega a los monstruos clave de ${R} (${few(P.monsters)}) justo cuando activan su efecto.`);
  if (/destroy that card/i.test(t) && /activated|activates/i.test(t) && !negatesMonsters && !/that includes an effect that Special Summons/i.test(t)) {
    if (P.lingering.length) push(`${R} deja cartas en el campo que activan su efecto (${few(P.lingering)}), y esta carta las destruye al activarse.`);
    else if (P.monsters.length) push(`Destruye a los monstruos de ${R} que activan su efecto en el campo (${few(P.monsters)}).`);
  }
  if (/banish/i.test(t) && /(opponent's GY|either GY|in the GY|sent to the GY|leave the GY|from the GY|cards? in (the|your opponent's) Graveyard)/i.test(t) && P.graveyard.length >= 2)
    push(`${R} saca ventaja de su Cementerio (${few(P.graveyard)}), y esta carta destierra o corta esos efectos.`);
  if (/LIGHT or DARK/i.test(t)) {
    const n = (P.attrs.LIGHT || 0) + (P.attrs.DARK || 0);
    if (n >= 4) push(`${n} monstruos del main deck de ${R} son de LUZ u OSCURIDAD: casi siempre tendrás objetivo.`);
  } else {
    const a = /\b(LIGHT|DARK|FIRE|WATER|EARTH|WIND)\b/.exec(t)?.[1];
    if (a && (P.attrs[a] || 0) >= 6) push(`${R} juega sobre todo monstruos de ${ATTR_ES[a]} (${P.attrs[a]} en su main deck), justo a los que afecta.`);
  }
  if (/(5 or more|fifth|5th)[^.]{0,40}Summon/i.test(t) || /(can only|cannot)[^.]{0,30}Special Summon[^.]{0,30}(once|more than)/i.test(t))
    push(`${R} hace muchas invocaciones en un turno${P.deckSummons.length ? ` (desde el Deck con ${few(P.deckSummons, 2)})` : ''}${P.extraTotal ? ` y usa ${P.extraTotal} monstruos de Extra Deck (${extraSummary(P)})` : ''}.`);
  if (/Special Summons?[\s\S]{0,120}draw/i.test(t) && !/5 or more/i.test(t) && (P.deckSummons.length || P.extraTotal >= 10))
    push(`${R} invoca seguido desde el Deck y el Extra Deck${P.deckSummons.length ? ` (${few(P.deckSummons, 2)})` : ''}: cada invocación te da cartas.`);
  if (/(that includes an effect that Special Summons|negate[^.]{0,60}Special Summon)/i.test(t) && (P.deckSummons.length || P.extraTotal >= 10))
    push(`${R} arma su jugada con efectos que invocan${P.deckSummons.length ? ` (${few(P.deckSummons)})` : ''}, y esta carta niega uno de esos efectos.`);
  if (/(Spell\/Trap|Spell or Trap|Spells?\/Traps?|Spell and Trap)/i.test(t) && /(destroy|banish|return|negate)/i.test(t) && (P.lingering.length || P.spellsTraps >= 10) && !out.some(r => r.includes('deja cartas en el campo')))
    push(`${R} se apoya en Mágicas y Trampas (${P.spellsTraps} en su lista${P.lingering.length ? `; se quedan en el campo: ${few(P.lingering)}` : ''}).`);
  if (/((destroy|banish|send|return) all[^.]{0,60}(your opponent controls|on the field|opponent's field))|Tribute 1 monster your opponent controls|to your opponent's field/i.test(t) && P.bosses.length)
    push(`Sirve para romper el tablero de ${R}: sus jefes del Extra Deck (${few(P.bosses)}) salen del campo.`);
  if (/(cannot|can't) Special Summon[^.]{0,50}from the Extra Deck/i.test(t) && P.extraTotal >= 10)
    push(`${R} saca su fuerza del Extra Deck (${extraSummary(P)}), y esta carta le impide invocar de ahí.`);
  // Quitar una carta del campo (MST, Fallen & Virtuous, Little Knight…): ¿qué le quitas al rival?
  if (!out.length && /(target|destroy|banish|return)[^.;]{0,25}\b(1|one|2|two|up to \w+) (face-up )?(card|cards|monster|monsters)\b[^.;]{0,30}(on the field|from the field|your opponent controls|either GY)/i.test(t)) {
    const targets = [...P.lingering, ...P.bosses];
    if (targets.length) push(`Quita del campo las piezas clave de ${R}: ${few(targets)}.`);
  }
  return out.slice(0, 3);
}

// Tipo de carta en español (para la etiqueta del tech)
function kindEs(d) {
  if (!d) return '';
  const ty = d.type || '';
  if (/spell/i.test(ty)) return { 'Quick-Play': 'Mágica rápida', Continuous: 'Mágica continua', Field: 'Mágica de campo', Equip: 'Mágica de equipo', Ritual: 'Mágica de ritual' }[d.race] || 'Mágica';
  if (/trap/i.test(ty)) return { Continuous: 'Trampa continua', Counter: 'Trampa de contraefecto' }[d.race] || 'Trampa';
  if (/(discard this card|send this card from your hand|reveal this card in your hand|from your hand to the GY)/i.test(d.desc || '') && /monster/i.test(ty)) return 'Hand trap';
  return FRAME_ES[d.frame] ? `Monstruo de ${FRAME_ES[d.frame]}` : 'Monstruo';
}

function buildYgoTechs(decks, against, samples, det) {
  const techs = {}, avoid = {}, outSamples = {};
  for (const d of decks) {
    const ag = against[d.name];
    if (!ag?.length) continue;
    const P = samples[d.name] ? rivalProfile(samples[d.name], det) : rivalProfile({ main: [], extra: [] }, det);
    const enrich = c => ({ ...c, kind: kindEs(det[c.id]), desc: det[c.id]?.desc || '', reasons: techReasons(det[c.id], P, d.name) });
    techs[d.name] = ag.filter(c => c.lift >= 1).sort((a, b) => b.lift - a.lift).slice(0, 8).map(enrich);
    avoid[d.name] = ag.filter(c => c.lift <= -1).sort((a, b) => a.lift - b.lift).slice(0, 4).map(c => ({ id: c.id, name: c.name, lift: c.lift, rate: c.rate, games: c.games }));
    // Lista de referencia en el mismo formato que las listas de torneo: [copias, nombre, m|s|t|x|d, id]
    if (samples[d.name]) {
      const letter = c => (/spell/i.test(det[c.id]?.type || '') ? 's' : /trap/i.test(det[c.id]?.type || '') ? 't' : 'm');
      const S = samples[d.name];
      outSamples[d.name] = [...S.main.map(c => [c.count, c.name, letter(c), c.id]), ...S.extra.map(c => [c.count, c.name, 'x', c.id]), ...S.side.map(c => [c.count, c.name, 'd', c.id])];
    }
  }
  return { decks: decks.filter(d => techs[d.name]), techs, avoid, samples: outSamples };
}

export const slug = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'torneo';
const CAT_LETTER = { monster: 'm', spell: 's', trap: 't', extra: 'x' };

export async function buildYgoSnapshot(previous = null, { known = new Map() } = {}) {
  const [ladder0, decks0] = await Promise.all([
    fetchOmegaLadder(previous?.omega_ladder?.decks?.length ? previous.omega_ladder : null).catch(err => { console.error('ygo omega ladder:', err.message); return null; }),
    fetchYgoproDecks(YGOPRO_DECKS, YGOPRO_PAGES, null, { known, budgetMs: 30000 }).catch(err => { console.error('ygo ygoprodeck:', err.message); return null; }),
  ]);
  // Una fuente que responde pero sin datos cuenta como caída: se conserva lo último bueno (no se guarda una foto vacía)
  const ladder = ladder0?.decks?.length ? ladder0 : null;
  const decks = decks0?.length >= 20 ? decks0 : null;
  if (!ladder && !decks && previous) return { ...previous, stale: true };
  if (!ladder && !decks) throw new Error('Omega y YGOPRODeck sin datos');
  const families = ladder?._families || {};
  if (ladder) delete ladder._families;
  const mu = ladder ? await fetchOmegaMatchups(ladder.decks, families).catch(err => { console.error('ygo matchups:', err.message); return null; }) : null;
  const { _against, _samples, ...matchups } = mu || {};

  // Techs contra cada arquetipo (cartas que le bajan el % de victorias cuando el rival las tiene) con sus razones
  let techs = null;
  if (_against && Object.keys(_against).length) {
    const ids = new Set();
    for (const l of Object.values(_against)) l.forEach(c => ids.add(c.id));
    for (const s of Object.values(_samples || {})) [...s.main, ...s.extra].forEach(c => ids.add(c.id));
    const det = await cardDetails([...ids]).catch(err => { console.error('ygo card details:', err.message); return {}; });
    techs = buildYgoTechs(matchups.decks, _against, _samples || {}, det);
  }

  let tournaments = previous?.tournaments || { lists: 0, decks: [], list: [] };
  let cards = previous?.cards || null;
  let info = previous?._info || {};
  let decklists = null;
  if (decks) {
    // Primero los nombres de todas las cartas; luego se unifican las artes alternativas y se cuentan los usos
    const allIds = decks.flatMap(d => [...d.main, ...d.extra, ...d.side, d.cover]);
    info = await cardInfo(allIds, info).catch(() => info);
    // Misma carta = mismo nombre (hay reimpresiones con otra id y artes alternativas)
    const byName = new Map();
    for (const id of allIds) { const nm = info[id]?.name; if (nm && !byName.has(nm)) byName.set(nm, info[id].canon || id); }
    const canon = id => (info[id] ? byName.get(info[id].name) || info[id].canon || id : id);
    for (const d of decks) { d.main = d.main.map(canon); d.extra = d.extra.map(canon); d.side = d.side.map(canon); d.cover = canon(d.cover); }
    fixCovers(decks);
    const usage = ygoCardUsage(decks);
    const named = list => list.map(c => ({ ...c, name: info[c.id]?.name || `Carta ${c.id}`, kind: info[c.id]?.kind || '', price: info[c.id]?.price || 0 }));
    cards = { lists: usage.lists, main: named(usage.main), extra: named(usage.extra), side: named(usage.side),
              archetypes: usage.archetypes.map(a => ({ ...a, main: named(a.main), extra: named(a.extra), side: named(a.side) })) };
    // Eventos (agrupados por torneo) con el top y la referencia de la lista de cada jugador
    const byEvent = new Map();
    for (const d of decks) {
      const k = d.tournament || 'Torneo';
      if (!byEvent.has(k)) byEvent.set(k, { id: slug(k), name: k, players: d.players, date: d.date, top: [] });
      const ev = byEvent.get(k);
      if (d.date && (!ev.date || d.date > ev.date)) ev.date = d.date;
      ev.top.push({ ref: String(d.id), placing: d.placement, place_n: placeNum(d.placement), name: d.player, archetype: d.archetype, cover: d.cover, url: d.url });
    }
    const list = [...byEvent.values()].slice(0, 24).map(e => ({ ...e, top: e.top.sort((a, b) => a.place_n - b.place_n).slice(0, 8) }));
    tournaments = { lists: decks.length, decks: ygoArchetypes(decks), list };
    // Listas completas de los jugadores que aparecen en los tops: [copias, nombre, m|s|t|x|d, id]
    const shown = new Set(list.flatMap(e => e.top.map(x => x.ref)));
    const compact = (ids, side) => {
      const counts = new Map(); ids.forEach(id => counts.set(id, (counts.get(id) || 0) + 1));
      return [...counts].map(([id, n]) => [n, info[id]?.name || `Carta ${id}`, side ? 'd' : CAT_LETTER[info[id]?.kind] || 'm', id]);
    };
    decklists = Object.fromEntries(decks.filter(d => shown.has(String(d.id))).map(d => [String(d.id), {
      list: [...compact(d.main), ...compact(d.extra).map(x => (x[2] === 'd' ? x : [x[0], x[1], 'x', x[3]])), ...compact(d.side, true)],
      url: d.url, archetype: d.archetype, player: d.player,
    }]));
  }

  // Imágenes: caras de arquetipo, techs y portadas primero; luego cartas más usadas y listas de referencia
  const imgIds = [
    ...(ladder?.decks || previous?.omega_ladder?.decks || []).map(d => String(d.face || '')),
    ...((matchups?.decks) || []).map(d => String(d.face || '')),
    ...(techs ? Object.values(techs.techs).flat().map(c => c.id) : []),
    ...tournaments.decks.map(d => d.cover),
    ...(cards ? [...cards.main.slice(0, 40), ...cards.extra.slice(0, 20), ...cards.side.slice(0, 25)].map(c => c.id) : []),
    ...(techs ? Object.values(techs.samples).flatMap(l => l.map(x => x[3])) : []),
    ...(cards ? cards.archetypes.flatMap(a => [...a.main, ...a.extra, ...a.side].map(c => c.id)) : []),
  ];
  const images = await cacheImages(imgIds, previous?.images || {}).catch(() => previous?.images || {});

  // Mantener solo los nombres que se usan (para que la foto no crezca sin límite)
  const used = new Set(imgIds.concat(cards ? [...cards.main, ...cards.extra, ...cards.side].map(c => c.id) : []));
  const infoSlim = Object.fromEntries(Object.entries(info).filter(([id]) => used.has(id)));

  return {
    updated_at: new Date().toISOString(),
    omega_ladder: ladder ? { ...ladder, matchups: mu ? matchups : previous?.omega_ladder?.matchups || null } : previous?.omega_ladder || { decks: [] },
    tournaments, cards, images, _info: infoSlim,
    _techs: techs ? { ...techs, images: (() => {
      const want = new Set([...techs.decks.map(d => String(d.face || '')), ...Object.values(techs.techs).flat().map(c => c.id),
        ...Object.values(techs.samples).flatMap(l => l.map(x => x[3]))]);
      return Object.fromEntries([...want].filter(id => images[id]).map(id => [id, images[id]]));
    })() } : null,
    _decklists: decklists,
    // Para el explorador de decks: todas las listas con los nombres de sus cartas
    _index: decks ? { decks, info: Object.fromEntries([...new Set(decks.flatMap(d => [...d.main, ...d.extra, ...d.side]))].map(id => [id, { name: info[id]?.name, kind: info[id]?.kind }])) } : null,
    partial: !ladder || !decks,
  };
}

// ---------- Techs para todos los decks de la tier list ----------
// Combina dos fuentes:
//  - Omega (comprobado): cartas que le bajan el % de victorias al arquetipo en la ladder (los 12 principales vienen de la
//    foto del metajuego; aquí se leen hasta 12 más).
//  - Su lista (sugerido): el texto de las cartas más jugadas en el side cruzado con lo que hace la lista del rival
//    (busca en el Deck, usa el Cementerio, depende del Extra Deck…). Sirve para los decks que Omega no cubre.
const OMEGA_EXTRA_DECKS = 12;
const EXTRA_TTL = 20 * 3600e3;

function parseOmegaArch(page) {
  const payload = nextPayload(page);
  const cardsOf = list => (Array.isArray(list) ? list : []).filter(c => c?.id).map(c => ({ id: String(c.id), name: decode(c.name || ''), count: Number(c.count) || 1 }));
  const ag = (jsonArrayAfter(payload, 'against') || []).filter(c => c?.id && c.games >= 200 && c.winRate != null && c.winRateWithout != null)
    .map(c => ({ id: String(c.id), name: decode(c.name || ''), games: c.games, rate: r1(c.rate * 100),
      wr_with: r1(c.winRate * 100), wr_without: r1(c.winRateWithout * 100), lift: r1((c.winRateWithout - c.winRate) * 100) }));
  const s = payload.indexOf('"sampleDeck":{');
  let sample = null;
  if (s >= 0) {
    const main = cardsOf(jsonArrayAfter(payload, 'main', s)), extra = cardsOf(jsonArrayAfter(payload, 'extra', s)), side = cardsOf(jsonArrayAfter(payload, 'side', s));
    if (main.length) sample = { main, extra, side };
  }
  return { against: ag, sample };
}

// Puntos débiles del deck (para la ficha): lo que el side puede castigar
function weakPoints(P) {
  // Qué tan marcado es cada rasgo (1 = típico de un deck que vive de eso); se muestran los 3 más fuertes
  const all = [
    { k: 'deck', t: 'Busca en su Deck', d: few(P.searchers), v: P.searchers.length / 5 },
    { k: 'summon', t: 'Invoca desde el Deck', d: few(P.deckSummons), v: P.deckSummons.length / 4 },
    { k: 'gy', t: 'Usa el Cementerio', d: few(P.graveyard), v: P.graveyard.length / 6 },
    { k: 'extra', t: 'Depende del Extra Deck', d: extraSummary(P), v: P.extraTotal / 15 },
    { k: 'st', t: 'Mágicas y Trampas', d: P.lingering.length ? `se quedan en el campo: ${few(P.lingering)}` : `${P.spellsTraps} en su lista`, v: Math.max(P.spellsTraps / 18, P.lingering.length / 3) },
  ];
  return all.filter(x => x.v >= 1).sort((a, b) => b.v - a.v).slice(0, 3).map(({ v, ...x }) => x);
}

export async function buildYgoTechsWide({ snap, archs, base, prevExtra = null, budgetMs = 22000 }) {
  const t0 = Date.now();
  const ladderDecks = snap?.omega_ladder?.decks || [];
  const baseTechs = base?.techs || {}, baseAvoid = base?.avoid || {}, baseSamples = base?.samples || {};
  // 1) Omega: los siguientes 12 arquetipos de la ladder (se guardan; se vuelven a leer cada ~20 h)
  let extra = prevExtra && Date.now() - Date.parse(prevExtra.at || 0) < EXTRA_TTL ? prevExtra : null;
  if (!extra) {
    const todo = ladderDecks.filter(d => d.key && !baseTechs[d.name]).slice(0, OMEGA_EXTRA_DECKS);
    const pages = await pool(todo, 3, d => (Date.now() - t0 < budgetMs * 0.5 ? get(`${OMEGA}/statistics/archetypes/${encodeURIComponent(d.key)}?ladder=tcg`, 'html') : null));
    extra = { at: new Date().toISOString(), against: {}, samples: {} };
    todo.forEach((d, i) => {
      if (!pages[i]) return;
      const r = parseOmegaArch(pages[i]);
      if (r.against.length) extra.against[d.name] = r.against;
      if (r.sample) extra.samples[d.name] = r.sample;
    });
    if (!Object.keys(extra.against).length && prevExtra) extra = prevExtra;
  }

  // 2) Lista de cada deck: la de referencia de Omega o la de sus listas de torneo (copias promedio de lo que más se juega)
  const fromCompact = l => ({ main: l.filter(x => ['m', 's', 't'].includes(x[2])).map(x => ({ id: String(x[3]), name: x[1], count: x[0] })),
    extra: l.filter(x => x[2] === 'x').map(x => ({ id: String(x[3]), name: x[1], count: x[0] })), side: [] });
  const fromTourney = a => ({ main: a.main.filter(c => c.pct >= 25).map(c => ({ id: String(c.id), name: c.name, count: Math.max(1, Math.round(c.avg)) })),
    extra: a.extra.filter(c => c.pct >= 25).map(c => ({ id: String(c.id), name: c.name, count: Math.max(1, Math.round(c.avg)) })), side: [] });
  const tourneyArchs = snap?.cards?.archetypes || [];
  const sourceOf = a => {
    if (baseSamples[a.name]?.length) return { sample: fromCompact(baseSamples[a.name]), from: 'omega' };
    if (extra.samples[a.name]) return { sample: extra.samples[a.name], from: 'omega' };
    const names = new Set([a.name, ...(a.ygopro || []), a.cards_name].filter(Boolean));
    const t = tourneyArchs.find(x => names.has(x.name));
    return t ? { sample: fromTourney(t), from: 'torneos', lists: t.lists } : null;
  };
  // Cartas candidatas: lo que más se juega en el side de los torneos y las hand traps genéricas del main
  const sidePct = new Map((snap?.cards?.side || []).map(c => [String(c.id), c.pct]));
  // (solo las que juegan 2+ arquetipos: así no se cuelan cartas de soporte de un solo deck)
  const poolCards = [...(snap?.cards?.side || []).filter(c => (c.archetypes || 0) >= 2).slice(0, 50), ...(snap?.cards?.main || []).filter(c => c.staple && c.pct >= 8).slice(0, 25)]
    .map(c => ({ id: String(c.id), name: c.name }));

  const plan = archs.map(a => ({ a, src: sourceOf(a), omega: baseTechs[a.name] ? null : (extra.against[a.name] || null) })).filter(x => x.src || x.omega || baseTechs[x.a.name]);
  const ids = new Set(poolCards.map(c => c.id));
  for (const { src, omega } of plan) {
    for (const c of [...(src?.sample.main || []), ...(src?.sample.extra || [])]) ids.add(c.id);
    for (const c of omega || []) ids.add(c.id);
  }
  const det = await cardDetails([...ids], 30).catch(() => ({}));

  // Cartas de soporte de un deck del meta (p. ej. Artmage Impasto): no son techs genéricos. Las hand traps sí cuentan.
  const deckWords = new Set(archs.flatMap(a => String(a.name).toLowerCase().split(/\s*\/\s*/)));
  const deckCard = d => d.archetype && deckWords.has(d.archetype.toLowerCase()) && kindEs(d) !== 'Hand trap';
  const decks = [], techs = {}, avoid = {}, samples = {};
  for (const { a, src, omega } of plan) {
    const P = rivalProfile(src?.sample || { main: [], extra: [] }, det);
    const own = new Set((src?.sample.main || []).map(c => det[c.id]?.name || c.name));
    // Comprobadas en Omega (ya enriquecidas en la foto o recién leídas)
    const verified = (baseTechs[a.name] || (omega || []).filter(c => c.lift >= 1).sort((x, y) => y.lift - x.lift).slice(0, 8)
      .map(c => ({ ...c, kind: kindEs(det[c.id]), desc: det[c.id]?.desc || '', reasons: techReasons(det[c.id], P, a.name) })));
    const bad = new Set([...(baseAvoid[a.name] || []), ...(omega || []).filter(c => c.lift <= -1)].map(c => c.id));
    const by = new Map(verified.map(c => [c.id, { ...c, verified: true, score: 100 + c.lift * 5 + (c.reasons?.length || 0) * 4 }]));
    if (src) for (const c of poolCards) {
      if (by.has(c.id) || bad.has(c.id) || !det[c.id] || own.has(det[c.id].name) || deckCard(det[c.id])) continue;
      const reasons = techReasons(det[c.id], P, a.name);
      if (!reasons.length) continue;
      by.set(c.id, { id: c.id, name: det[c.id].name || c.name, kind: kindEs(det[c.id]), desc: det[c.id].desc || '', reasons, verified: false,
        score: reasons.length * 12 + (sidePct.get(c.id) || 0) });
    }
    const list = [...by.values()].sort((x, y) => y.score - x.score).slice(0, 10).map(({ score, ...c }) => c);
    if (list.length < 2) continue;
    techs[a.name] = list;
    avoid[a.name] = baseAvoid[a.name] || (omega || []).filter(c => c.lift <= -1).sort((x, y) => x.lift - y.lift).slice(0, 4)
      .map(c => ({ id: c.id, name: c.name, lift: c.lift, rate: c.rate, games: c.games }));
    if (baseSamples[a.name]) samples[a.name] = baseSamples[a.name];
    else if (src) {
      const letter = c => (/spell/i.test(det[c.id]?.type || '') ? 's' : /trap/i.test(det[c.id]?.type || '') ? 't' : 'm');
      samples[a.name] = [...src.sample.main.map(c => [c.count, c.name, letter(c), c.id]), ...src.sample.extra.map(c => [c.count, c.name, 'x', c.id]),
        ...(src.sample.side || []).map(c => [c.count, c.name, 'd', c.id])];
    }
    decks.push({ name: a.name, face: a.face, tier: a.tier, power: a.power, from: src?.from || 'omega', lists: src?.lists || 0,
      weak: src ? weakPoints(P) : [], verified: list.filter(c => c.verified).length });
  }
  return { result: { decks, techs, avoid, samples, wide: true, omega_decks: Object.keys(baseTechs).length + Object.keys(extra.against).length }, extra };
}
