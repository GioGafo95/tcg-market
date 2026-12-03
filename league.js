// Liga con formato "Last Hero Standing" (3 decks por jugador), grupos todos contra todos y Top 8.
//
// Una serie: cada juego elimina el deck del perdedor; el deck ganador sigue en el siguiente juego y el
// perdedor elige otro de sus decks vivos. Gana la serie quien deja al rival sin decks (máximo 5 juegos).
// Puntos: 3 por serie ganada. Desempate: decks sobrantes → resultado entre ellos → diferencia de juegos.

export const DECKS = 3;
export const WIN_POINTS = 3;
export const STAGES = { group: 'Grupos', qf: 'Cuartos de final', sf: 'Semifinal', final: 'Final', third: 'Tercer lugar' };

export class LeagueError extends Error {}
const fail = msg => { throw new LeagueError(msg); };

// ---------- Calendario ----------

// Todos contra todos (método del círculo). Con número impar de jugadores, cada ronda alguien descansa (bye).
export function roundRobin(ids) {
  const p = [...ids];
  if (p.length < 2) return [];
  if (p.length % 2) p.push(null);
  const n = p.length, rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++) {
      const a = p[i], b = p[n - 1 - i];
      if (a == null || b == null) pairs.push([a ?? b, null]);
      else pairs.push(r % 2 ? [b, a] : [a, b]);         // alterna quién aparece primero
    }
    rounds.push(pairs);
    p.splice(1, 0, p.pop());                           // gira todos menos el primero
  }
  return rounds;
}

const addDays = (iso, d) => { const t = new Date(iso + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + d); return t.toISOString().slice(0, 10); };

// Dos rondas por semana: la impar de lunes a miércoles y la par de jueves a domingo (desde la fecha de inicio)
export function roundWindow(start, round) {
  const week = Math.floor((round - 1) / 2), first = (round - 1) % 2 === 0;
  const from = addDays(start, week * 7 + (first ? 0 : 3));
  return { round, week: week + 1, from, to: addDays(start, week * 7 + (first ? 2 : 6)) };
}

// Partidas de la fase de grupos: [{ id, stage, group, round, p1, p2 }]
export function groupSchedule(groups) {
  const out = [];
  for (const [g, ids] of Object.entries(groups)) {
    roundRobin(ids).forEach((pairs, r) => pairs.forEach(([a, b], t) => {
      out.push({ id: `g${g}-r${r + 1}-${t + 1}`, stage: 'group', group: g, round: r + 1, p1: a, p2: b,
                 result: b == null ? { type: 'bye', winner: 1, p1_wins: DECKS, p2_wins: 0 } : null });
    }));
  }
  return out;
}

// ---------- Series ----------

// games: [{ d1, d2, w }] — índice del deck de cada jugador (0-2) y quién ganó el juego (1 o 2)
export function seriesFromGames(games) {
  if (!Array.isArray(games) || !games.length) fail('Agrega los juegos de la serie.');
  if (games.length > 2 * DECKS - 1) fail(`Una serie dura máximo ${2 * DECKS - 1} juegos.`);
  const alive = { 1: new Set([0, 1, 2]), 2: new Set([0, 1, 2]) };
  const clean = [];
  games.forEach((g, i) => {
    const n = i + 1;
    if (!alive[1].size || !alive[2].size) fail(`La serie ya había terminado antes del juego ${n}.`);
    const d1 = Number(g?.d1), d2 = Number(g?.d2), w = Number(g?.w);
    if (![1, 2].includes(w)) fail(`Indica quién ganó el juego ${n}.`);
    if (!alive[1].has(d1) || !alive[2].has(d2)) fail(`En el juego ${n} se usó un deck que ya estaba eliminado o no existe.`);
    const prev = clean[i - 1];
    if (prev) {
      const keep = prev.w === 1 ? ['d1', d1] : ['d2', d2];
      if (prev[keep[0]] !== keep[1]) fail(`En el juego ${n}, el deck que ganó el juego ${i} debe seguir jugando.`);
    }
    alive[w === 1 ? 2 : 1].delete(w === 1 ? d2 : d1);
    clean.push({ d1, d2, w });
  });
  if (alive[1].size && alive[2].size) fail('La serie no ha terminado: alguno de los dos debe quedarse sin decks.');
  return { type: 'played', games: clean, winner: alive[2].size ? 2 : 1, p1_wins: DECKS - alive[2].size, p2_wins: DECKS - alive[1].size };
}

// Resultado que fija el admin cuando no se jugó: W.O. (gana uno 3-0) o doble derrota (en grupos)
export function adminResult(body, stage) {
  if (body.type === 'wo') {
    const w = Number(body.winner);
    if (![1, 2].includes(w)) fail('Indica quién gana por W.O.');
    return { type: 'wo', winner: w, p1_wins: w === 1 ? DECKS : 0, p2_wins: w === 2 ? DECKS : 0 };
  }
  if (body.type === 'dl') {
    if (stage !== 'group') fail('En eliminación directa siempre debe haber un ganador.');
    return { type: 'dl', winner: 0, p1_wins: 0, p2_wins: 0 };
  }
  fail('Resultado no válido.');
}

const winnerId = m => (m.result?.winner === 1 ? m.p1 : m.result?.winner === 2 ? m.p2 : null);
const loserId = m => (m.result?.winner === 1 ? m.p2 : m.result?.winner === 2 ? m.p1 : null);

// ---------- Tabla de un grupo ----------

export function standings(ids, matches) {
  const row = new Map(ids.map(id => [id, { id, played: 0, wins: 0, losses: 0, points: 0, decks_left: 0, diff: 0 }]));
  const ms = matches.filter(m => m.stage === 'group' && m.result);
  for (const m of ms) {
    const r = m.result, a = row.get(m.p1), b = m.p2 != null ? row.get(m.p2) : null;
    if (!a) continue;
    if (r.type === 'bye') { a.played++; a.wins++; a.points += WIN_POINTS; a.decks_left += DECKS; continue; }
    if (!b) continue;
    a.played++; b.played++;
    if (r.type === 'dl') { a.losses++; b.losses++; continue; }
    const [w, l, wg, lg] = r.winner === 1 ? [a, b, r.p1_wins, r.p2_wins] : [b, a, r.p2_wins, r.p1_wins];
    w.wins++; w.points += WIN_POINTS; w.decks_left += DECKS - lg; l.losses++;
    w.diff += wg - lg; l.diff += lg - wg;
  }
  const h2h = (x, y) => {
    const m = ms.find(k => k.p2 != null && ((k.p1 === x && k.p2 === y) || (k.p1 === y && k.p2 === x)) && k.result.winner);
    if (!m) return 0;
    return winnerId(m) === x ? -1 : 1;
  };
  return [...row.values()].sort((x, y) => y.points - x.points || y.decks_left - x.decks_left || h2h(x.id, y.id) || y.diff - x.diff)
    .map((r, i) => ({ ...r, place: i + 1 }));
}

// ---------- Top 8 ----------

// Cruces entre dos grupos (A1-B4, B2-A3, B1-A4, A2-B3); con otra cantidad de grupos, siembra general 1-8.
export function topCutSeeds(groupTables) {
  const keys = Object.keys(groupTables).sort();
  if (keys.length === 2 && groupTables[keys[0]].length >= 4 && groupTables[keys[1]].length >= 4) {
    const [A, B] = keys.map(k => groupTables[k].map(r => r.id));
    return [[A[0], B[3]], [B[1], A[2]], [B[0], A[3]], [A[1], B[2]]];
  }
  const all = keys.flatMap(k => groupTables[k]).sort((x, y) => x.place - y.place || y.points - x.points || y.decks_left - x.decks_left);
  if (all.length < 8) fail('Se necesitan al menos 8 jugadores para el Top 8.');
  const s = all.slice(0, 8).map(r => r.id);
  return [[s[0], s[7]], [s[3], s[4]], [s[1], s[6]], [s[2], s[5]]];
}

export function topCutMatches(seeds) {
  return seeds.map(([a, b], i) => ({ id: `qf-${i + 1}`, stage: 'qf', round: 1, p1: a, p2: b, result: null }));
}

// Cuando termina una ronda del Top 8 se arma la siguiente. Devuelve las partidas nuevas (o []).
export function nextTopCutMatches(matches) {
  const of = st => matches.filter(m => m.stage === st).sort((x, y) => x.id.localeCompare(y.id));
  const done = list => list.length && list.every(m => m.result?.winner);
  const qf = of('qf'), sf = of('sf');
  if (done(qf) && !sf.length) {
    return [0, 1].map(i => ({ id: `sf-${i + 1}`, stage: 'sf', round: 2, p1: winnerId(qf[i * 2]), p2: winnerId(qf[i * 2 + 1]), result: null }));
  }
  if (done(sf) && !of('final').length) {
    return [{ id: 'final-1', stage: 'final', round: 3, p1: winnerId(sf[0]), p2: winnerId(sf[1]), result: null },
            { id: 'third-1', stage: 'third', round: 3, p1: loserId(sf[0]), p2: loserId(sf[1]), result: null }];
  }
  return [];
}

export function podium(matches) {
  const f = matches.find(m => m.stage === 'final'), t = matches.find(m => m.stage === 'third');
  if (!f?.result?.winner) return null;
  return { first: winnerId(f), second: loserId(f), third: t?.result?.winner ? winnerId(t) : null };
}

// ---------- Análisis de decks (con los juegos reportados) ----------

const norm = s => String(s || '').trim().toLowerCase();
export function deckStats(matches, decksOf) {
  const stats = new Map(), pairs = new Map();
  const get = name => { const k = norm(name); if (!stats.has(k)) stats.set(k, { name, games: 0, wins: 0 }); return stats.get(k); };
  for (const m of matches) {
    if (m.result?.type !== 'played') continue;
    const D1 = decksOf(m.p1), D2 = decksOf(m.p2);
    for (const g of m.result.games) {
      const a = D1[g.d1]?.name, b = D2[g.d2]?.name;
      if (!a || !b) continue;
      const sa = get(a), sb = get(b);
      sa.games++; sb.games++;
      (g.w === 1 ? sa : sb).wins++;
      if (norm(a) !== norm(b)) {
        const [x, y, xWin] = norm(a) < norm(b) ? [a, b, g.w === 1] : [b, a, g.w === 2];
        const k = norm(x) + '|' + norm(y);
        if (!pairs.has(k)) pairs.set(k, { a: x, b: y, games: 0, a_wins: 0 });
        const p = pairs.get(k); p.games++; if (xWin) p.a_wins++;
      }
    }
  }
  return {
    decks: [...stats.values()].map(s => ({ ...s, winrate: Math.round(s.wins / s.games * 1000) / 10 })).sort((x, y) => y.games - x.games || y.winrate - x.winrate),
    matchups: [...pairs.values()].sort((x, y) => y.games - x.games).slice(0, 30),
  };
}
