// Cartas más jugadas de Yu-Gi-Oh! TCG (Main, Extra y Side) a partir del índice del explorador de decks ganadores.
// Por carta: % de listas, copias más comunes, en cuántos decks distintos va y cuáles la juegan más, precio, banlist y
// si sube o baja (la mitad más reciente de las listas contra la anterior). En el Side además: contra qué decks sirve (datos de Omega).

const r1 = v => Math.round(v * 10) / 10;
const DAY = 864e5;

// idx: índice del explorador · opts: { days, top8 } · priceOf(id) · limitOf(id, name) · techs: ygo-techs-v1
export function topCards(idx, { days = 0, top8 = false } = {}, priceOf = () => 0, limitOf = () => 3, techs = null) {
  const ids = (idx?.cards || []).map(c => c[0]);
  const meta = (idx?.cards || []).map(([id, name, k]) => ({ id: String(id), name, k }));
  const all = (idx?.decks || []).filter(d => d.d && (!top8 || (d.pn || 99) <= 8));
  const last = all.reduce((m, d) => (d.d > m ? d.d : m), '');
  const t0 = last ? Date.parse(`${last}T12:00:00`) : Date.now();
  const age = d => (t0 - Date.parse(`${d.d}T12:00:00`)) / DAY;
  const decks = days ? all.filter(d => age(d) < days) : all;
  // Tendencia: la mitad más reciente de las listas contra la mitad anterior (por fecha)
  const byDate = [...decks].sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0));
  const half = Math.floor(byDate.length / 2);
  const recent = byDate.slice(0, half), prev = byDate.slice(half);

  const parse = s => (s || '').split(',').filter(Boolean).map(p => { const [i, n] = p.split('.'); return [Number(i), Number(n) || 1]; });
  const count = (list, sec) => {
    const m = new Map();
    for (const d of list) for (const [i, n] of parse(d[sec])) {
      let r = m.get(i);
      if (!r) m.set(i, (r = { lists: 0, copies: 0, dist: [0, 0, 0], arch: new Map() }));
      r.lists++; r.copies += n; r.dist[Math.min(3, n) - 1]++;
      r.arch.set(d.a, (r.arch.get(d.a) || 0) + 1);
    }
    return m;
  };
  const archLists = new Map();
  for (const d of decks) archLists.set(d.a, (archLists.get(d.a) || 0) + 1);
  const nArch = archLists.size || 1;

  // Contra qué decks sirve cada carta (las techs de Omega bajan el % de victorias del rival)
  const vs = new Map();
  for (const [deck, list] of Object.entries(techs?.techs || {})) for (const t of list || []) {
    if (!(t.lift >= 2)) continue;
    const k = String(t.name).toLowerCase();
    if (!vs.has(k)) vs.set(k, []);
    vs.get(k).push({ deck, lift: t.lift });
  }

  const section = (sec, limit) => {
    const cur = count(decks, sec), rc = count(recent, sec), pv = count(prev, sec);
    const n = decks.length || 1;
    return [...cur.entries()].map(([i, r]) => {
      const c = meta[i] || { id: String(ids[i]), name: '', k: 'm' };
      const pct = r1(r.lists / n * 100);
      const trend = recent.length >= 40 && prev.length >= 40 ? r1(((rc.get(i)?.lists || 0) / recent.length - (pv.get(i)?.lists || 0) / prev.length) * 100) : null;
      const mode = r.dist.indexOf(Math.max(...r.dist)) + 1;
      const top = [...r.arch.entries()].map(([a, k]) => ({ deck: a, lists: k, share: r1(k / (archLists.get(a) || 1) * 100) }))
        .sort((x, y) => y.lists - x.lists).slice(0, 4);
      return { id: c.id, name: c.name, kind: c.k, pct, lists: r.lists, avg: r1(r.copies / r.lists), mode, dist: r.dist,
        decks: r.arch.size, staple: r.arch.size / nArch >= 0.3 && r.arch.size >= 4, top, trend,
        price: priceOf(c.id) || 0, limit: limitOf(c.id, c.name), vs: sec === 's' ? (vs.get(String(c.name).toLowerCase()) || []).sort((a, b) => b.lift - a.lift).slice(0, 4) : undefined };
    }).filter(c => c.lists >= 2).sort((a, b) => b.pct - a.pct || b.lists - a.lists).slice(0, limit);
  };

  const main = section('m', 120), extra = section('x', 60), side = section('s', 80);
  const movers = [...main, ...extra, ...side].filter(c => c.trend != null && c.lists >= 4);
  const up = [...movers].sort((a, b) => b.trend - a.trend).filter(c => c.trend >= 3).slice(0, 6);
  const down = [...movers].sort((a, b) => a.trend - b.trend).filter(c => c.trend <= -3).slice(0, 6);
  // Guía de side: los decks más jugados y las techs que mejor les ganan
  const guide = [...archLists.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([deck, lists]) => {
    const key = Object.keys(techs?.techs || {}).find(k => k === deck) || Object.keys(techs?.techs || {}).find(k => deck.toLowerCase().includes(k.toLowerCase()) || k.toLowerCase().includes(deck.toLowerCase()));
    const t = key ? techs.techs[key].slice(0, 5).map(x => ({ id: String(x.id), name: x.name, lift: x.lift, kind: x.kind, reason: x.reasons?.[0] || '' })) : [];
    return { deck, lists, share: r1(lists / (decks.length || 1) * 100), techs: t };
  }).filter(g => g.techs.length);
  return { lists: decks.length, archetypes: nArch, from: decks.reduce((m, d) => (!m || d.d < m ? d.d : m), ''), to: last,
    trend_ok: recent.length >= 40 && prev.length >= 40, recent: recent.length, prev: prev.length,
    split: recent.length ? recent[recent.length - 1].d : '',
    main, extra, side, up, down, guide };
}
