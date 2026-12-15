// Tier list de Pokémon y ficha de cada deck (mismo método que la de Yu-Gi-Oh!).
// Une las dos fuentes del metajuego de Limitless: los eventos oficiales de Play! Pokémon (lugares en el top cut)
// y los torneos online grandes (uso y win rate de miles de partidas). Los decks se emparejan por nombre.
const r1 = n => Math.round(n * 10) / 10;
// "N's Zoroark" y la clave "n-zoroark" quedan iguales ("n zoroark"): se ignora el posesivo
export const deckSlug = s => String(s || '').toLowerCase().replace(/['’]s\b/g, '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const LIMITLESS_IMG = 'https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpci';
const lgImage = (set, number) => (set && /^\d+$/.test(String(number)) ? `${LIMITLESS_IMG}/${set}/${set}_${String(number).padStart(3, '0')}_R_EN_LG.png` : '');

// Imagen grande de una carta: TCGdex (high.webp) si la tenemos; si no, la de Limitless
const BASIC_ENERGY = ['Grass', 'Fire', 'Water', 'Lightning', 'Psychic', 'Fighting', 'Darkness', 'Metal', 'Fairy'];
const BASIC_RE = /^(?:basic\s+)?(grass|fire|water|lightning|psychic|fighting|darkness|metal|fairy)\s+energy$/i;
export function cardImage(images, c, size = 'high') {
  // Energía básica: la imagen estándar (SVE), la misma que usa el editor de decks
  const basic = BASIC_RE.exec(c.name || '')?.[1];
  if (basic) { const n = BASIC_ENERGY.findIndex(t => t.toLowerCase() === basic.toLowerCase()) + 1; return size === 'high' ? lgImage('SVE', n) : lgImage('SVE', n).replace('_LG.png', '_SM.png'); }
  const t = images?.[`${c.set}-${c.number}`];
  if (t) return size === 'high' ? t.replace(/\/low\.webp$/, '/high.webp') : t;
  return size === 'high' ? lgImage(c.set, c.number) : lgImage(c.set, c.number).replace('_LG.png', '_SM.png');
}

// Carta que representa al deck (su arte va en la tarjeta): el Pokémon de su primer ícono, de preferencia el ex
function faceCard(arch, icons) {
  const pk = (arch?.cards || []).filter(c => c.category === 'pokemon');
  if (!pk.length) return null;
  for (const icon of icons || []) {
    const parts = String(icon).toLowerCase().split('-').filter(p => p !== 'mega' && p.length > 2);
    const hits = pk.filter(c => parts.every(p => deckSlug(c.name).split(' ').includes(p)));
    if (hits.length) return hits.sort((a, b) => (/\bex$/i.test(b.name) - /\bex$/i.test(a.name)) || (/^mega /i.test(b.name) - /^mega /i.test(a.name)) || b.pct - a.pct)[0];
  }
  return pk.find(c => /\bex$/i.test(c.name)) || pk[0];
}

// Lista de decks con su puntaje (0-100) y tier
export function buildDecks(meta, cards) {
  const OF = meta?.official?.decks || [], ON = meta?.online?.decks || [];
  const byName = new Map();
  const get = d => {
    const k = deckSlug(d.name);
    if (!byName.has(k)) byName.set(k, { name: d.name, icons: d.icons || [], official: null, online: null });
    return byName.get(k);
  };
  for (const d of OF) get(d).official = d;
  for (const d of ON) { const a = get(d); a.online = d; if (!a.icons.length) a.icons = d.icons || []; }
  // Mismo deck con otro nombre en cada fuente ("Hydrapple" en oficiales, "Ogerpon Meganium Hydrapple" online):
  // si un deck solo está en oficiales y hay UN solo deck solo-online que contiene todas sus palabras, se juntan
  const words = n => deckSlug(n).split(' ');
  for (const [k, a] of [...byName]) {
    if (!a.official || a.online) continue;
    const w = words(a.name);
    const cand = [...byName].filter(([, b]) => b.online && !b.official && w.every(x => words(b.name).includes(x)));
    if (cand.length !== 1) continue;
    a.online = cand[0][1].online; a.alias = cand[0][1].name;
    byName.delete(cand[0][0]); byName.set(k, a);
  }
  const arch = new Map((cards?.archetypes || []).map(a => [deckSlug(a.name), a]));
  // Puntos por resultados oficiales: 1.º = 4, top 8 = 2, resto del top cut = 1
  const pts = d => (d ? (d.wins1st || 0) * 4 + Math.max(0, (d.top8 || 0) - (d.wins1st || 0)) * 2 + Math.max(0, (d.topcut || 0) - (d.top8 || 0)) : 0);
  const all = [...byName.values()].filter(a => (a.official?.players || 0) >= 5 || (a.online?.players || 0) >= 10);
  const maxPts = Math.max(1, ...all.map(a => pts(a.official)));
  const maxShare = Math.max(1, ...all.map(a => a.online?.share || 0));
  for (const a of all) {
    const ev = a.official && pts(a.official) ? pts(a.official) / maxPts * 100 : null;
    const om = a.online ? a.online.share / maxShare * 100 : null;
    const wr = a.online?.winrate != null && a.online.games >= 300 ? Math.max(0, Math.min(1, (a.online.winrate - 46) / 8)) * 100 : null;
    let power;
    // Sin win rate confiable (menos de 300 partidas) cuenta como 25: un deck con poca muestra no sube por default
    if (ev != null && om != null) power = 0.5 * ev + 0.3 * om + 0.2 * (wr ?? 25);
    else if (om != null) power = (0.65 * om + 0.35 * (wr ?? 25)) * 0.8;   // solo torneos online: menos certeza
    else power = (ev ?? 0) * 0.85;                                          // solo oficiales
    a.power = r1(power);
    a.parts = { events: ev != null ? r1(ev) : null, online: om != null ? r1(om) : null, winrate: wr != null ? r1(wr) : null };
    const A = arch.get(deckSlug(a.name)) || (a.alias && arch.get(deckSlug(a.alias)));
    a.cards_name = A?.name || null;
    const f = faceCard(A, a.icons);
    a.face = f ? { name: f.name, set: f.set, number: f.number, img: cardImage(cards?.images, f) } : null;
  }
  all.sort((x, y) => y.power - x.power);
  const second = all[1]?.power || 0;
  for (const [i, a] of all.entries()) {
    // Con el puntaje redondeado (el que se ve en el sello)
    const p = Math.round(a.power);
    a.tier = i === 0 && p >= 85 && a.power >= second * 1.35 ? 0 : p >= 55 ? 1 : p >= 30 ? 2 : p >= 15 ? 3 : null;
  }
  const slim = d => (d ? { key: d.key, players: d.players, share: d.share, trend: d.trend, conversion: d.conversion, top8: d.top8 || 0, wins: d.wins1st || 0,
    topcut: d.topcut || 0, winrate: d.winrate, games: d.games || 0, weekly: d.weekly || [] } : null);
  return all.filter(a => a.power >= 3).slice(0, 40).map(a => ({
    name: a.name, alias: a.alias || null, icons: a.icons, face: a.face, power: a.power, tier: a.tier, parts: a.parts, cards_name: a.cards_name,
    official: slim(a.official), online: slim(a.online),
  }));
}

// Lista promedio de 60 cartas: las más jugadas con sus copias más comunes
export function suggestedList(arch) {
  const out = []; let n = 0;
  for (const c of [...(arch?.cards || [])].sort((a, b) => b.pct - a.pct || b.avg - a.avg)) {
    if (c.pct < 25 && n >= 60) break;
    const q = Math.min(Math.max(1, Math.round(c.avg)), 60 - n);
    if (q <= 0) break;
    out.push({ name: c.name, category: c.category, set: c.set, number: c.number, qty: q, pct: c.pct });
    n += q;
  }
  return n >= 50 ? out : null;
}

export function deckDetail(meta, cards, techs, name) {
  const list = buildDecks(meta, cards);
  const s = deckSlug(name);
  const a = list.find(x => deckSlug(x.name) === s) || list.find(x => x.alias && deckSlug(x.alias) === s);
  if (!a) return null;
  const names = new Set([deckSlug(a.name), a.alias && deckSlug(a.alias)].filter(Boolean));
  const rank = list.indexOf(a) + 1;
  const A = (cards?.archetypes || []).find(c => c.name === a.cards_name) || null;
  const img = cards?.images || {};
  // Enfrentamientos: eventos oficiales (Limitless Labs) y, si no hay, los torneos online
  const muOf = src => {
    const M = meta?.[src]?.matchups;
    const key = M?.decks?.find(d => names.has(deckSlug(d.name)))?.key;
    if (!key) return [];
    // Nombre del rival: la lista de la matriz, la de decks de la fuente o, si no, el código legible ("crustle-dri" → "Crustle")
    const nameOf = k => M.decks.find(d => d.key === k)?.name || meta[src].decks?.find(d => d.key === k)?.name
      || String(k).replace(/-(ex|[a-z]{3})$/i, '').split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
    const cells = M.cells || {};
    const rows = cells[key] ? Object.entries(cells[key]).map(([vs, m]) => ({ vs: nameOf(vs), games: m.games, wr: m.wr }))
      : Object.entries(cells).filter(([, row]) => row[key]).map(([vs, row]) => ({ vs: nameOf(vs), games: row[key].games, wr: r1(100 - row[key].wr) }));
    return rows.filter(m => m.games >= 30 && !names.has(deckSlug(m.vs))).sort((x, y) => y.wr - x.wr);
  };
  let mu_src = 'official', matchups = muOf('official');
  if (matchups.length < 4) { const on = muOf('online'); if (on.length > matchups.length) { matchups = on; mu_src = 'online'; } }
  // Tops recientes con este deck (oficiales y online)
  const tops = ['official', 'online'].flatMap(src => (meta?.[src]?.list || []).flatMap(ev => (ev.top || []).filter(x => names.has(deckSlug(x.deck?.name)))
    .map(x => ({ src, event_id: ev.id, event: ev.name, date: ev.date, players: ev.players, country: ev.country, placing: x.placing, player: x.name, url: ev.url }))))
    .sort((x, y) => (y.date || '').localeCompare(x.date || '') || x.placing - y.placing).slice(0, 12);
  const T = [...names].map(n => techs?.techs?.[n]).find(t => t?.length) || techs?.techs?.[a.name.toLowerCase()] || (a.alias && techs?.techs?.[a.alias.toLowerCase()]) || [];
  const withImg = c => ({ ...c, img: cardImage(img, c, 'low') });
  return {
    ...a, rank, total: list.length, weeks: { official: meta?.official?.weeks || [], online: meta?.online?.weeks || [] },
    cards: A ? { lists: A.lists, list: A.cards.map(withImg) } : null,
    suggested: A ? suggestedList(A)?.map(withImg) || null : null,
    matchups, mu_src, tops,
    techs_against: T.slice(0, 6).map(t => ({ name: t.name, cat: t.cat, lift: t.lift, set: t.set, number: t.number, img: cardImage(img, t, 'low') })),
  };
}
