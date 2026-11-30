// Techs contra cada deck de Pokémon, combinando dos fuentes:
//   - Torneos online de Limitless (listas y emparejamientos de los torneos grandes recientes).
//   - Torneos oficiales (Regionales e Internacionales) de Limitless Labs: listas de los jugadores que pasaron al
//     día 2 (los más fuertes; ~300-400 por evento) y todos sus emparejamientos contra el deck rival.
// Para cada rival B y carta C se compara el % de victorias contra B de las listas de un MISMO arquetipo que llevan
// C contra las del mismo arquetipo que no (así no cuenta que C la jueguen decks fuertes) y se combinan arquetipos y
// fuentes con un promedio ponderado por partidas.

const LABS = 'https://mew.limitlesstcg.com/labs/data/tcg';
const UA = 'MacaiTCG/1.0 (estadisticas de metajuego)';
const BASIC_E = /^(basic\s+)?(grass|fire|water|lightning|psychic|fighting|darkness|metal|fairy)\s+energy$/i;
const CATS = [['pokemon', 'p'], ['trainer', 't'], ['energy', 'e']];
export const deckKey = name => String(name || '').trim().toLowerCase();

async function get(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} en ${url}`);
  const j = await res.json();
  if (j && j.ok === false) throw new Error(j.message || 'labs');
  return j?.message ?? j;
}
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await Promise.resolve().then(() => fn(items[k], k)).catch(() => null); }
  }));
  return out;
}

// ---------- Cálculo común ----------
// players: Map(clave → { arch: nombre, cards: Set(nombres) }) — solo jugadores con lista
// opponents: función clave → nombre de arquetipo (también para jugadores sin lista)
// games: [{ a: clave, b: clave, score: 1 | 0.5 | 0 }] desde el punto de vista de a (a debe tener lista)
// cardMeta: Map(nombre → { cat, set, number })
export function techCandidates({ players, opponents, games, cardMeta, rivals }) {
  const archLists = new Map(), allLists = [];
  for (const p of players.values()) {
    allLists.push(p.cards);
    if (!archLists.has(p.arch)) archLists.set(p.arch, []);
    archLists.get(p.arch).push(p.cards);
  }
  const shareIn = (lists, name) => lists.reduce((n, l) => n + (l.has(name) ? 1 : 0), 0) / (lists.length || 1);
  const globalShare = new Map();
  for (const name of cardMeta.keys()) globalShare.set(name, shareIn(allLists, name));
  const rivalSet = new Set(rivals.map(deckKey));

  const stats = new Map();   // rival → arquetipo propio → { g, w, cards: Map(C → { g, w }) }
  for (const { a, b, score } of games) {
    const me = players.get(a); const oppArch = opponents(b);
    if (!me || !oppArch || deckKey(oppArch) === deckKey(me.arch) || !rivalSet.has(deckKey(oppArch))) continue;
    const R = deckKey(oppArch);
    const byB = stats.get(R) || stats.set(R, new Map()).get(R);
    const byA = byB.get(me.arch) || byB.set(me.arch, { g: 0, w: 0, cards: new Map() }).get(me.arch);
    byA.g++; byA.w += score;
    for (const c of me.cards) { const x = byA.cards.get(c) || byA.cards.set(c, { g: 0, w: 0 }).get(c); x.g++; x.w += score; }
  }

  const out = {};
  for (const [R, byB] of stats) {
    const agg = new Map();
    for (const [A, s] of byB) {
      const lists = archLists.get(A) || [];
      for (const [c, x] of s.cards) {
        const share = shareIn(lists, c);
        if (share < 0.05 || share > 0.85 || globalShare.get(c) > 0.6) continue;
        const gw = x.g, ww = x.w, gn = s.g - x.g, wn = s.w - x.w;
        if (gw < 3 || gn < 3) continue;
        const weight = (gw * gn) / (gw + gn);
        const r = agg.get(c) || agg.set(c, { num: 0, den: 0, gw: 0, ww: 0, gn: 0, wn: 0, archs: [] }).get(c);
        r.num += (ww / gw - wn / gn) * weight; r.den += weight; r.gw += gw; r.ww += ww; r.gn += gn; r.wn += wn;
        r.archs.push([A, Math.round(gw), Math.round(ww / gw * 100), Math.round(gn), Math.round(wn / gn * 100)]);
      }
    }
    // Candidatos (sin filtrar todavía: el filtro final se hace al combinar fuentes)
    out[R] = [...agg.entries()].filter(([, r]) => r.den >= 3).sort((x, y) => y[1].num / y[1].den - x[1].num / x[1].den).slice(0, 40)
      .map(([c, r]) => ({ name: c, ...cardMeta.get(c), num: r.num, den: r.den, gw: r.gw, ww: r.ww, gn: r.gn, wn: r.wn,
        archs: r.archs.sort((x, y) => y[1] + y[3] - x[1] - x[3]).slice(0, 4) }));
  }
  // Perfil del rival: cartas que casi siempre juega (para explicar por qué un tech funciona contra él)
  const profiles = {};
  for (const R of rivalSet) {
    const lists = [...archLists.entries()].filter(([A]) => deckKey(A) === R).flatMap(([, l]) => l);
    if (lists.length < 5) continue;
    profiles[R] = [...cardMeta.keys()].map(n => [n, shareIn(lists, n)]).filter(([, s]) => s >= 0.6)
      .sort((x, y) => y[1] - x[1]).slice(0, 18).map(([n, s]) => ({ name: n, cat: cardMeta.get(n).cat, share: Math.round(s * 100), lists: lists.length }));
  }
  return { cands: out, profiles };
}

const listCards = (list, cardMeta) => {
  const out = new Set();
  for (const [cat, code] of CATS) for (const c of list?.[cat] || []) {
    if (!c?.name || BASIC_E.test(c.name)) continue;
    out.add(c.name);
    if (!cardMeta.has(c.name)) cardMeta.set(c.name, { cat: code, set: c.set || '', number: String(c.number || '') });
  }
  return out;
};

// ---------- Fuente 1: torneos online (los datos ya vienen de meta.js) ----------
export function onlineTechs(online, rivals) {
  const cardMeta = new Map(), players = new Map(), arch = new Map();
  for (const t of online) for (const s of t.standings) {
    arch.set(`${t.id}|${s.player}`, s.deck.name);
    if (s.list) players.set(`${t.id}|${s.player}`, { arch: s.deck.name, cards: listCards(s.list, cardMeta) });
  }
  const games = [];
  for (const t of online) for (const p of t.pairings || []) {
    if (p.winner === undefined || p.winner === null || !p.player2) continue;
    const a = `${t.id}|${p.player1}`, b = `${t.id}|${p.player2}`;
    const s1 = p.winner === 0 ? 0.5 : p.winner === p.player1 ? 1 : 0;
    games.push({ a, b, score: s1 }, { a: b, b: a, score: 1 - s1 });
  }
  return techCandidates({ players, opponents: k => arch.get(k), games, cardMeta, rivals });
}

// ---------- Fuente 2: torneos oficiales (Limitless Labs) ----------
// Se guarda por evento (no cambia): jugadores y su deck, emparejamientos y las listas del día 2.
// Las listas se piden de a poco (hasta que se acaba el tiempo) y se completan en las siguientes actualizaciones.
export async function updateOfficialTechData({ getKV, putKV, deadline, maxEvents = 4, maxAgeDays = 150 }) {
  const index = (await getKV('labs-tech-index-v1').catch(() => null)) || { events: [] };
  const list = await get(`${LABS}/tournaments`).catch(() => []);
  const cutoff = Date.now() - maxAgeDays * 86400e3;
  const candidates = (Array.isArray(list) ? list : []).filter(t => t.completed && Date.parse(t.utc_start) >= cutoff && ['regional', 'international', 'special', 'worlds'].includes(t.type))
    .sort((a, b) => b.utc_start.localeCompare(a.utc_start));
  const chosen = [];
  for (const t of candidates) {
    if (chosen.length >= maxEvents || Date.now() > deadline) break;
    const pid = String(t.id).padStart(4, '0');
    const key = `labs-tech-${pid}`;
    let ev = await getKV(key).catch(() => null);
    if (!ev) {
      const info = await get(`${LABS}/tournament?id=${pid}&division=MA`).catch(() => null);
      if (!info?.decklists || !info.round) continue;              // Labs publica las listas días después
      const standings = await get(`${LABS}/standings?tournamentId=${pid}&division=MA`).catch(() => null);
      if (!Array.isArray(standings) || !standings.length) continue;
      const decks = [], deckIdx = new Map(), icons = {};
      const players = {};
      for (const s of standings) {
        if (!s.deck_name || s.deck_id === 'other') continue;
        if (!deckIdx.has(s.deck_name)) { deckIdx.set(s.deck_name, decks.length); decks.push(s.deck_name); icons[s.deck_name] = String(s.icons || '').split(' ').filter(Boolean); }
        players[s.tp_id] = deckIdx.get(s.deck_name);
      }
      const day2 = standings.filter(s => s.day2 && s.decklist && players[s.tp_id] !== undefined).map(s => s.tp_id);
      const kind = { regional: 'Regional', international: 'Internacional', special: 'Special Event', worlds: 'Mundial' }[t.type] || 'Evento';
      ev = { id: pid, name: `${kind} ${t.city}`, date: t.utc_start.slice(0, 10), rounds: info.round, decks, icons, players,
             day2, pending: [...day2], games: null, dict: [], lists: {} };
    }
    // Emparejamientos (una sola vez): solo las partidas en las que juega alguien del día 2
    if (!ev.games && Date.now() < deadline) {
      const rounds = await pool(Array.from({ length: ev.rounds }, (_, i) => i + 1), 4,
        r => (Date.now() > deadline ? null : get(`${LABS}/pairings?tournamentId=${ev.id}&division=MA&round=${r}`)));
      if (rounds.every(Array.isArray)) {
        const d2 = new Set(ev.day2);
        ev.games = rounds.flat().filter(p => p.completed && p.player2 && p.winner != null && (d2.has(p.player1) || d2.has(p.player2)))
          .map(p => [p.player1, p.player2, p.winner === 0 ? 0 : p.winner === p.player1 ? 1 : 2]);
      }
    }
    // Listas del día 2, de 6 en 6 hasta que se acabe el tiempo
    if (ev.pending.length && Date.now() < deadline) {
      const dictIdx = new Map(ev.dict.map((d, i) => [d[0], i]));
      const batch = ev.pending.slice(0, 400);
      const got = await pool(batch, 6, tp => (Date.now() > deadline ? null : get(`${LABS}/decklist?tournamentId=${ev.id}&playerId=${tp}&division=MA`)));
      batch.forEach((tp, i) => {
        const l = got[i]; if (!l || !l.pokemon) return;
        const idx = [];
        for (const [cat, code] of CATS) for (const c of l[cat] || []) {
          if (!c?.name || BASIC_E.test(c.name)) continue;
          if (!dictIdx.has(c.name)) { dictIdx.set(c.name, ev.dict.length); ev.dict.push([c.name, code, c.set || '', String(c.number || '')]); }
          idx.push(dictIdx.get(c.name));
        }
        ev.lists[tp] = idx;
      });
      const done = new Set(batch.filter((tp, i) => got[i]));
      ev.pending = ev.pending.filter(tp => !done.has(tp));
    }
    await putKV(key, ev).catch(() => {});
    chosen.push(ev);
  }
  index.events = chosen.map(e => ({ id: e.id, name: e.name, date: e.date, lists: Object.keys(e.lists).length, day2: e.day2.length, games: e.games?.length || 0 }));
  await putKV('labs-tech-index-v1', index).catch(() => {});
  return chosen;
}

export function officialTechs(events, rivals) {
  const cardMeta = new Map(), players = new Map(), arch = new Map();
  for (const ev of events) {
    for (const [tp, di] of Object.entries(ev.players)) arch.set(`${ev.id}|${tp}`, ev.decks[di]);
    for (const [tp, idx] of Object.entries(ev.lists)) {
      const cards = new Set();
      for (const i of idx) { const [name, cat, set, number] = ev.dict[i]; cards.add(name); if (!cardMeta.has(name)) cardMeta.set(name, { cat, set, number }); }
      players.set(`${ev.id}|${tp}`, { arch: ev.decks[ev.players[tp]], cards });
    }
  }
  const games = [];
  for (const ev of events) for (const [p1, p2, w] of ev.games || []) {
    const a = `${ev.id}|${p1}`, b = `${ev.id}|${p2}`;
    const s1 = w === 0 ? 0.5 : w === 1 ? 1 : 0;
    games.push({ a, b, score: s1 }, { a: b, b: a, score: 1 - s1 });
  }
  return techCandidates({ players, opponents: k => arch.get(k), games, cardMeta, rivals });
}

// ---------- Combinar fuentes y elegir los mejores techs ----------
// sources: [{ label, cands, profiles }]; rivalDecks: [{ key, name, icons }]
export function mergeTechs(sources, rivalDecks, { minEffective = 14, perDeck = 8 } = {}) {
  const techs = {}, profiles = {}, decks = [];
  for (const d of rivalDecks) {
    const R = deckKey(d.name);
    const agg = new Map();
    for (const src of sources) for (const c of src.cands?.[R] || []) {
      const r = agg.get(c.name) || agg.set(c.name, { meta: c, num: 0, den: 0, gw: 0, ww: 0, gn: 0, wn: 0, by: {}, archs: [] }).get(c.name);
      r.num += c.num; r.den += c.den; r.gw += c.gw; r.ww += c.ww; r.gn += c.gn; r.wn += c.wn;
      r.by[src.label] = (r.by[src.label] || 0) + c.gw + c.gn;
      r.archs.push(...c.archs.map(a => [...a, src.label]));
    }
    // Líneas evolutivas: cartas con exactamente las mismas partidas van juntas ("Dudunsparce" con "Dunsparce")
    const bySig = new Map();
    for (const [name, r] of agg) {
      const sig = [r.gw, r.ww, r.gn, r.wn].map(v => Math.round(v * 10)).join('|');
      const prev = bySig.get(sig);
      if (prev && r.meta.cat === 'p' && prev[1].meta.cat === 'p') {
        // Se queda la evolución (nombre más largo o el que contiene al otro) y se anota la otra carta
        const keepNew = name.toLowerCase().includes(prev[0].toLowerCase()) || name.length > prev[0].length;
        const [keep, drop] = keepNew ? [[name, r], prev] : [prev, [name, r]];
        keep[1].line = [...(keep[1].line || []), drop[0], ...(drop[1].line || [])];
        agg.delete(drop[0]); bySig.set(sig, keep);
      } else bySig.set(sig, [name, r]);
    }
    const list = [...agg.entries()]
      .filter(([, r]) => r.den >= minEffective && r.ww / r.gw >= r.wn / r.gn)
      .map(([name, r]) => ({ name, r, lift: (r.num / r.den) * (r.den / (r.den + 15)) }))
      .filter(x => x.lift >= 0.03)
      .sort((x, y) => y.lift - x.lift).slice(0, perDeck)
      .map(({ name, r, lift }) => ({
        name, cat: r.meta.cat, set: r.meta.set, number: r.meta.number,
        lift: Math.round(lift * 1000) / 10,
        with: { games: Math.round(r.gw), wr: Math.round(r.ww / r.gw * 1000) / 10 },
        without: { games: Math.round(r.gn), wr: Math.round(r.wn / r.gn * 1000) / 10 },
        sources: r.by,
        line: r.line || [],
        // Los arquetipos con más partidas: [deck, partidas con, % con, partidas sin, % sin, fuente]
        examples: r.archs.sort((x, y) => y[1] + y[3] - x[1] - x[3]).slice(0, 3),
      }));
    if (!list.length) continue;
    techs[d.key] = list;
    decks.push(d);
    // Perfil: la fuente con más listas del rival
    const prof = sources.map(s => s.profiles?.[R]).filter(Boolean).sort((a, b) => (b[0]?.lists || 0) - (a[0]?.lists || 0))[0];
    if (prof) profiles[d.key] = prof;
  }
  return { decks, techs, profiles };
}
