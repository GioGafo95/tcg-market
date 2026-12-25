// Historial de la banlist de Yu-Gi-Oh! (YGOPRODeck guarda cada lista TCG desde 1999 y las de OCG) y "cartas en riesgo":
// qué cambió en cada banlist, cada cuánto sale una y qué cartas del meta actual tienen más papeletas para el próximo golpe.
const DATES = 'https://ygoprodeck.com/api/banlist/getBanListDates.php';
const LIST = (t, d) => `https://ygoprodeck.com/api/banlist/getBanList.php?list=${encodeURIComponent(t)}&date=${d}`;
const UA = { 'User-Agent': 'MacaiTCG/1.0 (historial de banlist)' };
const N_TCG = 17, N_OCG = 9;          // listas que se leen (una más que las comparaciones que se muestran)
const limitOf = s => (/forbidden|banned/i.test(s) ? 0 : /semi/i.test(s) ? 2 : /limited/i.test(s) ? 1 : 3);
const kindOf = c => (/fusion|synchro|xyz|link/i.test(c.type || '') ? 'extra' : c.card_type === 'spell' ? 'spell' : c.card_type === 'trap' ? 'trap' : 'monster');

async function getJSON(url) {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`YGOPRODeck respondió ${r.status}`);
  return r.json();
}

// Cambios entre dos listas { id: límite }: [{ id, from, to }] (3 = sin límite)
function diff(older, newer) {
  const out = [];
  for (const id of new Set([...Object.keys(older), ...Object.keys(newer)])) {
    const from = older[id] ?? 3, to = newer[id] ?? 3;
    if (from !== to) out.push({ id, from, to });
  }
  return out;
}

// prev: historial guardado (las listas pasadas no cambian: solo se descargan las nuevas)
export async function buildBanHistory(prev = null) {
  const dates = await getJSON(DATES);
  const names = { ...(prev?.names || {}) };
  const lists = { ...(prev?.lists || {}) };
  const want = type => dates.filter(d => d.type === type).map(d => d.date).sort().reverse().slice(0, type === 'TCG' ? N_TCG : N_OCG);
  const out = {};
  for (const [type, key] of [['TCG', 'tcg'], ['OCG', 'ocg']]) {
    const ds = want(type);
    const todo = ds.filter(d => !lists[`${key}:${d}`]);
    for (let i = 0; i < todo.length; i += 4) {
      await Promise.all(todo.slice(i, i + 4).map(async d => {
        const data = await getJSON(LIST(type, d));
        const m = {};
        for (const c of data) { m[String(c.id)] = limitOf(c.status_text); names[String(c.id)] = [c.name, kindOf(c)]; }
        if (Object.keys(m).length < 20) throw new Error(`La banlist ${type} ${d} llegó vacía`);
        lists[`${key}:${d}`] = m;
      }));
    }
    // Cada banlist con lo que cambió respecto a la anterior
    out[key] = ds.slice(0, -1).map((d, i) => {
      const changes = diff(lists[`${key}:${ds[i + 1]}`], lists[`${key}:${d}`]);
      return { date: d, prev: ds[i + 1], changes, hits: changes.filter(c => c.to < c.from).length, freed: changes.filter(c => c.to > c.from).length };
    });
  }
  // Solo se guardan las listas que siguen en la ventana
  const keep = new Set(['tcg', 'ocg'].flatMap(k => (out[k] || []).flatMap(r => [`${k}:${r.date}`, `${k}:${r.prev}`])));
  for (const k of Object.keys(lists)) if (!keep.has(k)) delete lists[k];
  const used = new Set(Object.values(lists).flatMap(m => Object.keys(m)));
  for (const id of Object.keys(names)) if (!used.has(id)) delete names[id];
  return { updated_at: new Date().toISOString(), tcg: out.tcg, ocg: out.ocg, lists, names, current: { tcg: `tcg:${out.tcg[0]?.date}`, ocg: `ocg:${out.ocg[0]?.date}` } };
}

// Cartas del TCG con más riesgo de bajar en la próxima banlist. Mezcla:
//   uso en torneos (55 %), si el OCG ya la tiene más restringida (25 %) y si es pieza de un deck dominante (20 %).
// tcg: foto del meta TCG ({ tournaments, cards }); hist: historial; arch: id → arquetipo (base de cartas)
export function riskList(hist, tcg, arch = () => '') {
  const cur = hist.lists[hist.current.tcg] || {}, ocg = hist.lists[hist.current.ocg] || {};
  const nm = id => hist.names[id]?.[0], kind = id => hist.names[id]?.[1];
  const use = new Map();
  for (const sec of ['main', 'extra', 'side']) for (const c of tcg?.cards?.[sec] || []) {
    const v = use.get(String(c.id)) || { pct: 0, name: c.name, kind: c.kind, side: 0, staple: false };
    if (c.staple) v.staple = true;
    if (sec === 'side') v.side = Math.max(v.side, c.pct); else v.pct = Math.max(v.pct, c.pct);
    use.set(String(c.id), v);
  }
  // Decks dominantes: % de listas del arquetipo y sus cartas núcleo
  const share = new Map((tcg?.tournaments?.decks || []).map(a => [a.name, a.share]));
  const coreOf = new Map();
  // (las staples que juega cualquier deck no cuentan como pieza de un arquetipo)
  const isStaple = id => !!use.get(String(id))?.staple;
  for (const a of tcg?.cards?.archetypes || []) for (const c of [...(a.main || []), ...(a.extra || [])]) if (c.pct >= 80 && !isStaple(c.id)) {
    const s = share.get(a.name) || 0;
    if (s > (coreOf.get(String(c.id))?.share || 0)) coreOf.set(String(c.id), { deck: a.name, share: s });
  }
  // Golpes recientes al mismo arquetipo (KONAMI suele volver sobre un deck que sigue dominando)
  const recentHits = new Map();
  for (const r of (hist.tcg || []).slice(0, 4)) for (const c of r.changes) if (c.to < c.from) { const a = arch(c.id); if (a) recentHits.set(a, (recentHits.get(a) || 0) + 1); }
  const ids = new Set([...use.keys(), ...coreOf.keys(), ...Object.keys(ocg).filter(id => ocg[id] < (cur[id] ?? 3))]);
  const out = [];
  for (const id of ids) {
    const now = cur[id] ?? 3;
    if (now === 0) continue;
    const u = use.get(id), core = coreOf.get(id), o = ocg[id] ?? 3;
    const usage = Math.min(1, (u?.pct || 0) / 60) * 0.85 + Math.min(1, (u?.side || 0) / 60) * 0.15;
    const ocgHit = o < now ? (now - o) / 3 + 0.4 : 0;
    const dom = core ? Math.min(1, core.share / 15) : 0;
    const score = Math.round(100 * Math.min(1, 0.55 * usage + 0.25 * Math.min(1, ocgHit) + 0.2 * dom));
    if (score < 15) continue;
    const a = arch(id);
    const why = [];
    if (u?.pct >= 10) why.push(`En el ${Math.round(u.pct)} % de las listas de torneo${u.staple ? ' (staple: la juegan muchos decks)' : ''}`);
    else if (u?.side >= 10) why.push(`En el side del ${Math.round(u.side)} %`);
    if (o < now) why.push(`OCG ya la tiene ${['prohibida', 'limitada', 'semilimitada'][o]}`);
    if (core && core.share >= 5) why.push(`Núcleo de ${core.deck} (${Math.round(core.share)} % de los tops)`);
    if (a && recentHits.get(a)) why.push(`Su arquetipo (${a}) ya recibió ${recentHits.get(a)} golpe${recentHits.get(a) === 1 ? '' : 's'} reciente${recentHits.get(a) === 1 ? '' : 's'}`);
    out.push({ id, name: nm(id) || u?.name || `Carta ${id}`, kind: kind(id) || u?.kind || '', now, ocg: o, score, use: Math.round(u?.pct || 0), side: Math.round(u?.side || 0), deck: core?.deck || null, why });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 40);
}

// Lo contrario: cartas restringidas en el TCG que podrían volver (el OCG ya las liberó o lleva años igual)
export function comebackList(hist) {
  const cur = hist.lists[hist.current.tcg] || {}, ocg = hist.lists[hist.current.ocg] || {};
  const since = id => { let d = null; for (const r of hist.tcg || []) { if (r.changes.some(c => c.id === id && c.to === cur[id])) { d = r.date; break; } } return d; };
  return Object.entries(cur).filter(([id, l]) => (ocg[id] ?? 3) > l).map(([id, l]) => ({ id, name: hist.names[id]?.[0] || `Carta ${id}`, kind: hist.names[id]?.[1] || '', now: l, ocg: ocg[id] ?? 3, since: since(id) }))
    .sort((a, b) => b.ocg - b.now - (a.ocg - a.now) || a.name.localeCompare(b.name)).slice(0, 40);
}
