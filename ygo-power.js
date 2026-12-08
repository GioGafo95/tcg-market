// Tier list combinada de Yu-Gi-Oh! y ficha de cada arquetipo.
// Une las dos fuentes del metajuego: la ladder TCG de YGO Omega (uso y win rate de miles de partidas) y los
// resultados de torneos oficiales de YGOPRODeck (listas del top, ponderadas por lugar, tamaño y antigüedad).
// Los nombres de arquetipo no siempre coinciden ("Snake-Eye" en Omega, "Snake-Eye Fire King" en YGOPRODeck):
// se emparejan por nombre normalizado y, si no hay igual, porque uno contiene al otro.
export const archSlug = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const r1 = n => Math.round(n * 10) / 10;

function matcher(names) {
  const list = names.map(n => ({ n, s: archSlug(n) }));
  return name => {
    const s = archSlug(name);
    const exact = list.find(x => x.s === s);
    if (exact) return exact.n;
    const part = list.filter(x => x.s.length >= 4 && s.length >= 4 && (s.startsWith(x.s + ' ') || x.s.startsWith(s + ' ') || s.includes(` ${x.s}`) || x.s.includes(` ${s}`)))
      .sort((a, b) => b.s.length - a.s.length);
    return part[0]?.n || null;
  };
}

// Lista de arquetipos con su puntaje (0-100) y tier
export function buildArchetypes(snap) {
  const O = snap?.omega_ladder?.decks || [];
  const T = snap?.tournaments?.decks || [];
  const C = snap?.cards?.archetypes || [];
  const byName = new Map();
  for (const d of O) byName.set(d.name, { name: d.name, face: d.face ? String(d.face) : '', omega: d, events: null, ygopro: [] });
  const toOmega = matcher(O.map(d => d.name));
  for (const t of T) {
    const key = toOmega(t.name) || t.name;
    if (!byName.has(key)) byName.set(key, { name: key, face: t.cover ? String(t.cover) : '', omega: null, events: null, ygopro: [] });
    const a = byName.get(key);
    a.ygopro.push(t.name);
    const e = a.events || { lists: 0, wins: 0, top4: 0, points: 0, share: 0, trend: 0, cover: t.cover };
    e.lists += t.lists; e.wins += t.wins; e.top4 += t.top4; e.points += t.points ?? (t.lists + t.wins * 2 + t.top4); e.share = r1(e.share + t.share);
    e.trend = r1((e.trend || 0) + (t.trend || 0));
    a.events = e;
    if (!a.face && t.cover) a.face = String(t.cover);
  }
  // Uso de cartas: el nombre de YGOPRODeck con más listas de los que caen en este arquetipo
  for (const a of byName.values()) {
    const names = new Set([a.name, ...a.ygopro]);
    const hit = C.filter(c => names.has(c.name) || toOmega(c.name) === a.name).sort((x, y) => y.lists - x.lists)[0];
    a.cards_name = hit?.name || null;
  }
  const all = [...byName.values()];
  const maxPts = Math.max(1, ...all.map(a => a.events?.points || 0));
  const maxShare = Math.max(1, ...all.map(a => a.omega?.share || 0));
  for (const a of all) {
    const ev = a.events ? a.events.points / maxPts * 100 : null;
    const om = a.omega ? a.omega.share / maxShare * 100 : null;
    const wr = a.omega?.winrate != null && a.omega.games >= 500 ? Math.max(0, Math.min(1, (a.omega.winrate - 46) / 8)) * 100 : null;
    let power;
    if (ev != null && om != null) power = 0.5 * ev + 0.3 * om + 0.2 * (wr ?? 50);
    else if (om != null) power = (0.65 * om + 0.35 * (wr ?? 50)) * 0.8;   // solo ladder: menos certeza
    else power = ev * 0.85;                                                 // solo torneos
    a.power = r1(power);
    a.parts = { events: ev != null ? r1(ev) : null, ladder: om != null ? r1(om) : null, winrate: wr != null ? r1(wr) : null };
  }
  all.sort((x, y) => y.power - x.power);
  const second = all[1]?.power || 0;
  for (const [i, a] of all.entries()) {
    // Con el puntaje redondeado (el que se ve en el sello): un 14.6 se muestra como 15 y ya cuenta como Tier 3
    const p = Math.round(a.power);
    a.tier = i === 0 && p >= 85 && a.power >= second * 1.35 ? 0 : p >= 55 ? 1 : p >= 30 ? 2 : p >= 15 ? 3 : null;
  }
  return all.filter(a => a.power >= 3).slice(0, 40).map(a => ({
    name: a.name, face: a.face, power: a.power, tier: a.tier, parts: a.parts, ygopro: a.ygopro, cards_name: a.cards_name,
    omega: a.omega ? { share: a.omega.share, winrate: a.omega.winrate, wr_lo: a.omega.wr_lo, wr_hi: a.omega.wr_hi, first_wr: a.omega.first_wr,
      second_wr: a.omega.second_wr, trend: a.omega.trend, games: a.omega.games, tier: a.omega.tier, weekly: a.omega.weekly } : null,
    events: a.events,
  }));
}

// Copias más comunes de una carta (moda de la distribución 1×/2×/3×)
const modeCopies = c => (c.dist ? c.dist.indexOf(Math.max(...c.dist)) + 1 : Math.max(1, Math.round(c.avg)));

// Lista sugerida: el núcleo y los flexibles más jugados con sus copias más comunes, hasta llenar cada sección
export function suggestedList(arch) {
  const fill = (list, max, min = 0) => {
    const out = []; let n = 0;
    for (const c of [...(list || [])].sort((a, b) => b.pct - a.pct)) {
      if (c.pct < 30 && n >= min) break;
      const q = Math.min(modeCopies(c), max - n);
      if (q <= 0) break;
      out.push({ id: c.id, name: c.name, kind: c.kind, qty: q, price: c.price || 0, pct: c.pct });
      n += q;
    }
    return out;
  };
  return { main: fill(arch.main, 40, 40), extra: fill(arch.extra, 15), side: fill(arch.side, 15) };
}

export function archetypeDetail(snap, techs, name) {
  const list = buildArchetypes(snap);
  const a = list.find(x => x.name === name) || list.find(x => archSlug(x.name) === archSlug(name)) || list.find(x => x.ygopro.includes(name));
  if (!a) return null;
  const rank = list.indexOf(a) + 1;
  const C = (snap.cards?.archetypes || []).find(c => c.name === a.cards_name) || null;
  // Enfrentamientos (Omega): % de victorias de este arquetipo contra cada rival
  const cells = snap.omega_ladder?.matchups?.cells || {};
  let matchups = [];
  if (cells[a.name]) matchups = Object.entries(cells[a.name]).map(([vs, m]) => ({ vs, ...m }));
  else matchups = Object.entries(cells).filter(([, row]) => row[a.name]).map(([vs, row]) => ({ vs, games: row[a.name].games, wr: r1(100 - row[a.name].wr) }));
  matchups = matchups.filter(m => m.games >= 30).sort((x, y) => y.wr - x.wr);
  // Tops recientes con este arquetipo
  const names = new Set([a.name, ...a.ygopro]);
  const tops = (snap.tournaments?.list || []).flatMap(ev => ev.top.filter(x => names.has(x.archetype)).map(x => ({
    event_id: ev.id, event: ev.name, date: ev.date, players: ev.players, placing: x.placing, place_n: x.place_n, player: x.name, ref: x.ref, cover: x.cover,
  }))).sort((x, y) => (y.date || '').localeCompare(x.date || '') || x.place_n - y.place_n).slice(0, 12);
  const T = techs?.techs?.[a.name] || [];
  return {
    ...a, rank, total: list.length, weeks: snap.omega_ladder?.weeks || [],
    cards: C ? { lists: C.lists, main: C.main, extra: C.extra, side: C.side } : null,
    suggested: C ? suggestedList(C) : null,
    matchups, tops,
    techs_against: T.slice(0, 6).map(t => ({ id: t.id, name: t.name, lift: t.lift, kind: t.kind, wr_with: t.wr_with, wr_without: t.wr_without })),
    reference: techs?.samples?.[a.name] || null,
  };
}
