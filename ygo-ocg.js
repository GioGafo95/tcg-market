// Yu-Gi-Oh! OCG (Japón y Asia en inglés): el meta que se juega allá meses antes de que lleguen las cartas al TCG.
// Fuente: listas de torneos OCG de YGOPRODeck (formatos "Tournament Meta Decks OCG" y "OCG (Asian-English)") y la
// base de cartas de YGOPRODeck con misc=yes (fechas de salida en OCG y TCG) y banlist=ocg.
// Se compara con la foto del meta TCG para marcar qué decks y cartas vienen en camino y qué cartas están en riesgo.
import { fetchYgoproDecks, fixCovers, ygoArchetypes, ygoCardUsage, placeNum, get, pool, slug } from './ygo-meta.js';

const API = 'https://db.ygoprodeck.com/api/v7';
const DECKS = 'https://ygoprodeck.com/api/decks/getDecks.php?format=';
const FORMATS = [['ocg', 'Tournament%20Meta%20Decks%20OCG', 8], ['ae', 'Tournament%20Meta%20Decks%20OCG%20(Asian-English)', 5]];
const r1 = n => Math.round(n * 10) / 10;
const limitOf = s => (/banned|forbidden/i.test(s || '') ? 0 : /semi/i.test(s || '') ? 2 : /limited/i.test(s || '') ? 1 : 3);
const kindOf = c => (/fusion|synchro|xyz|link/i.test(c.frameType || '') ? 'extra' : /spell/i.test(c.type || '') ? 'spell' : /trap/i.test(c.type || '') ? 'trap' : 'monster');

const STOP = new Set(['the', 'of', 'and', 'deck', 'ocg', 'tcg', 'build']);
const words = name => new Set(String(name || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(w => w && !STOP.has(w)));

// Quien sube la lista escribe el nombre a su manera: se juntan los nombres con las mismas palabras y los que comparten
// casi todo el núcleo (cartas en la mitad o más de sus listas). Queda el nombre del grupo con más listas.
function mergeArchetypes(decks) {
  const groups = new Map();
  for (const d of decks) { if (!groups.has(d.archetype)) groups.set(d.archetype, []); groups.get(d.archetype).push(d); }
  const g = [...groups].map(([name, l]) => {
    const cnt = new Map();
    for (const d of l) for (const id of new Set(d.main)) cnt.set(id, (cnt.get(id) || 0) + 1);
    return { name, l, key: [...words(name)].sort().join(' '), core: new Set([...cnt].filter(([, c]) => c >= l.length / 2).map(([id]) => id)) };
  }).sort((a, b) => b.l.length - a.l.length);
  const jac = (a, b) => { let i = 0; for (const x of a) if (b.has(x)) i++; return i / Math.max(1, a.size + b.size - i); };
  const into = new Map();
  for (let i = 0; i < g.length; i++) {
    if (into.has(g[i].name)) continue;
    for (let j = i + 1; j < g.length; j++) {
      if (into.has(g[j].name)) continue;
      if (g[i].key === g[j].key || jac(g[i].core, g[j].core) >= 0.6) into.set(g[j].name, g[i].name);
    }
  }
  for (const d of decks) d.archetype = into.get(d.archetype) || d.archetype;
}

// Nombre, tipo y fechas de salida (OCG/TCG) de cada carta, de a 40 por petición
async function cardMisc(ids) {
  const out = {};
  const todo = [...new Set(ids)].filter(Boolean);
  const batches = [];
  for (let i = 0; i < todo.length; i += 40) batches.push(todo.slice(i, i + 40));
  await pool(batches.slice(0, 40), 4, async b => {
    const { data = [] } = await get(`${API}/cardinfo.php?misc=yes&id=${b.join(',')}`);
    for (const c of data) {
      const m = c.misc_info?.[0] || {};
      const base = { name: c.name, kind: kindOf(c), canon: String(c.id), archetype: c.archetype || '', tcg: m.tcg_date || null, ocg: m.ocg_date || null,
        price: Math.round((parseFloat(c.card_prices?.[0]?.tcgplayer_price) || 0) * 100) / 100 };
      for (const img of c.card_images || [{ id: c.id }]) out[String(img.id)] = base;
    }
  });
  return out;
}

async function ocgBanlist() {
  const { data = [] } = await get(`${API}/cardinfo.php?banlist=ocg&misc=yes`);
  return data.map(c => ({ id: String(c.id), name: c.name, kind: kindOf(c), ocg: limitOf(c.banlist_info?.ban_ocg),
    tcg_ban: limitOf(c.banlist_info?.ban_tcg), in_tcg: !!c.misc_info?.[0]?.tcg_date }));
}

// tcg: foto del meta TCG ({ tournaments, cards }); tcgBan: { id: [nombre, límite, tipo] } de la banlist TCG vigente
export async function buildOcgSnapshot({ tcg = null, tcgBan = {}, known = new Map() } = {}) {
  const [lists, bans] = await Promise.all([
    Promise.all(FORMATS.map(([tag, f, n]) => fetchYgoproDecks(DECKS + f, n, tag, { known, budgetMs: 22000 }).catch(err => { console.error(`ocg ${tag}:`, err.message); return []; }))),
    ocgBanlist().catch(err => { console.error('ocg banlist:', err.message); return null; }),
  ]);
  const seen = new Set();
  const decks = lists.flat().filter(d => !seen.has(d.id) && seen.add(d.id))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).map((d, i) => ({ ...d, order: i }));
  if (decks.length < 10) throw new Error('YGOPRODeck no devolvió listas de OCG');

  const allIds = decks.flatMap(d => [...d.main, ...d.extra, ...d.side, d.cover]);
  const info = await cardMisc(allIds);
  const byName = new Map();
  for (const id of allIds) { const nm = info[id]?.name; if (nm && !byName.has(nm)) byName.set(nm, info[id].canon || id); }
  const canon = id => (info[id] ? byName.get(info[id].name) || info[id].canon || id : id);
  for (const d of decks) { d.main = d.main.map(canon); d.extra = d.extra.map(canon); d.side = d.side.map(canon); d.cover = canon(d.cover); }
  mergeArchetypes(decks);
  fixCovers(decks);

  const usage = ygoCardUsage(decks);
  const nameOf = id => info[id]?.name || `Carta ${id}`;
  // Uso en el TCG: % de listas de torneo por arquetipo y por carta
  // Mismo deck con otro nombre ("Harpie Amazoness" = "Amazoness Harpie"; "Mitsurugi" ⊂ "Mitsurugi Ritual"): se toma el mayor uso
  const tcgArchs = (tcg?.tournaments?.decks || []).map(a => ({ words: words(a.name), share: a.share }));
  const tcgShareOf = name => {
    const w = words(name); let best = null;
    for (const t of tcgArchs) if (t.words.size && [...t.words].every(x => w.has(x)) || [...w].every(x => t.words.has(x))) best = Math.max(best ?? 0, t.share);
    return best;
  };
  const tcgLists = tcg?.tournaments?.lists || 0;
  const tcgCard = new Map();
  for (const sec of ['main', 'extra', 'side']) for (const c of tcg?.cards?.[sec] || []) tcgCard.set(String(c.id), Math.max(tcgCard.get(String(c.id)) || 0, c.pct));
  const tcgCardName = new Map();
  for (const sec of ['main', 'extra', 'side']) for (const c of tcg?.cards?.[sec] || []) if (c.name) tcgCardName.set(c.name.toLowerCase(), c.pct);
  const tcgUse = (id, name) => tcgCard.get(String(id)) ?? tcgCardName.get(String(name || '').toLowerCase()) ?? 0;
  const notInTcg = id => !!info[id] && !info[id].tcg;

  // Cartas que solo existen en OCG (aún sin fecha TCG) y que ya se juegan allá
  const n = decks.length;
  const perCard = new Map();
  for (const d of decks) for (const id of new Set([...d.main, ...d.extra, ...d.side])) {
    if (!notInTcg(id)) continue;
    if (!perCard.has(id)) perCard.set(id, { lists: 0, archs: new Map() });
    const r = perCard.get(id); r.lists++; r.archs.set(d.archetype, (r.archs.get(d.archetype) || 0) + 1);
  }
  const incoming = [...perCard].map(([id, r]) => ({ id, name: nameOf(id), kind: info[id].kind, ocg_date: info[id].ocg, pct: r1(r.lists / n * 100),
    archetypes: [...r.archs].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([a]) => a) }))
    .filter(c => c.pct >= 2).sort((a, b) => b.pct - a.pct).slice(0, 40);

  // Tier por puntos de resultado (igual que en el TCG) y comparación con el TCG
  const archs = ygoArchetypes(decks);
  const byArch = new Map(usage.archetypes.map(a => [a.name, a]));
  const ranked = [...archs].sort((a, b) => b.points - a.points);
  const top = ranked[0]?.points || 1;
  const tierOf = p => (p >= top * 0.6 ? 1 : p >= top * 0.3 ? 2 : 3);
  const archList = ranked.slice(0, 30).map(a => {
    const u = byArch.get(a.name);
    const listsOf = decks.filter(d => d.archetype === a.name);
    const ocgOnly = new Map();
    for (const d of listsOf) for (const id of new Set([...d.main, ...d.extra])) if (notInTcg(id)) ocgOnly.set(id, (ocgOnly.get(id) || 0) + 1);
    const ts = tcgShareOf(a.name);
    const status = ts == null ? (tcgLists ? 'nuevo' : null) : a.share >= ts * 1.6 && a.share - ts >= 2 ? 'sube' : ts >= a.share * 1.6 && ts - a.share >= 2 ? 'baja' : 'igual';
    return {
      name: a.name, cover: a.cover, lists: a.lists, wins: a.wins, top4: a.top4, share: a.share, trend: a.trend, points: a.points,
      tier: tierOf(a.points), tcg_share: ts ?? null, status,
      new_cards: [...ocgOnly].map(([id, c]) => ({ id, name: nameOf(id), pct: r1(c / listsOf.length * 100), ocg_date: info[id].ocg }))
        .filter(c => c.pct >= 30).sort((x, y) => y.pct - x.pct).slice(0, 6),
      core: (u?.main || []).filter(c => c.pct >= 60).slice(0, 10).map(c => ({ id: c.id, name: nameOf(c.id), pct: c.pct, avg: c.avg, ocg_only: notInTcg(c.id) })),
      extra: (u?.extra || []).filter(c => c.pct >= 50).slice(0, 6).map(c => ({ id: c.id, name: nameOf(c.id), pct: c.pct, ocg_only: notInTcg(c.id) })),
    };
  });

  // Banlist: diferencias entre OCG y TCG. Más restringida en OCG = posible golpe en el TCG (sobre todo si se juega aquí)
  let banlist = null;
  if (bans) {
    const ocgIds = new Set(bans.map(b => b.id));
    const stricter = bans.filter(b => b.in_tcg && b.ocg < (tcgBan[b.id]?.[1] ?? 3))
      .map(b => ({ id: b.id, name: b.name, kind: b.kind, ocg: b.ocg, tcg: tcgBan[b.id]?.[1] ?? 3, tcg_use: tcgUse(b.id, b.name) }))
      .sort((a, b) => b.tcg_use - a.tcg_use || a.ocg - b.ocg || a.name.localeCompare(b.name));
    const looser = Object.entries(tcgBan).filter(([id, v]) => {
      const o = bans.find(b => b.id === id); return (o ? o.ocg : 3) > v[1];
    }).map(([id, v]) => ({ id, name: v[0], kind: v[2], tcg: v[1], ocg: bans.find(b => b.id === id)?.ocg ?? 3 }))
      .sort((a, b) => a.tcg - b.tcg || a.name.localeCompare(b.name));
    const ocgOnlyBans = bans.filter(b => !b.in_tcg && b.ocg < 3).length;
    banlist = { total: bans.length, stricter: stricter.slice(0, 60), looser: looser.slice(0, 60), ocg_only: ocgOnlyBans, known: ocgIds.size };
  }

  // Torneos recientes (ganador y top) como en los Resultados del TCG
  const byEvent = new Map();
  for (const d of decks) {
    const k = d.tournament || 'Torneo';
    if (!byEvent.has(k)) byEvent.set(k, { id: slug(k), name: k, players: d.players, date: d.date, src: d.src, top: [] });
    const ev = byEvent.get(k);
    if (d.date && (!ev.date || d.date > ev.date)) ev.date = d.date;
    ev.top.push({ placing: d.placement, place_n: placeNum(d.placement), name: d.player, archetype: d.archetype, cover: d.cover, url: d.url });
  }
  const events = [...byEvent.values()].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 20)
    .map(e => ({ ...e, top: e.top.sort((a, b) => a.place_n - b.place_n).slice(0, 8) }));

  const dates = decks.map(d => d.date).filter(Boolean).sort();
  return {
    updated_at: new Date().toISOString(),
    lists: n, by_format: Object.fromEntries(FORMATS.map(([t]) => [t, decks.filter(d => d.src === t).length])),
    since: dates[0] || null, until: dates[dates.length - 1] || null, tcg_lists: tcgLists,
    archetypes: archList, incoming, banlist, events,
    _index: { decks, info: Object.fromEntries(Object.entries(info).map(([id, v]) => [id, { name: v.name, kind: v.kind }])) },
  };
}
