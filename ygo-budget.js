// Versión económica de cada deck de Yu-Gi-Oh!
// Parte de la lista promedio y cambia las cartas caras que se pueden cambiar:
//  - Se quedan las esenciales: cartas del propio deck que van en el 85 % o más de sus listas (sin ellas no funciona).
//  - Las staples caras (hand traps, board breakers…) y las flexibles caras se cambian por cartas baratas:
//    primero otras que juega el mismo deck, luego staples baratas del meta. Mismo tipo cuando se puede.
// Dos niveles: económica (cada carta hasta US$3) y media (hasta US$10). Además, la lista real más barata que hizo top.

export const BUDGET_LEVELS = [
  { key: 'eco', label: 'Económica', max: 3 },
  { key: 'media', label: 'Intermedia', max: 10 },
];
const r2 = v => Math.round(v * 100) / 100;
const cost = list => r2(list.reduce((n, c) => n + c.qty * (c.price || 0), 0));

// arch: { main, extra } con { id, name, kind, pct, role, price, dist } · sug: lista promedio { main, extra }
// staples: cartas de todo el meta ({ main, extra } de snap.cards) · limit(id, name) → copias permitidas
export function budgetVersion({ arch, sug, staples, limit = () => 3, max, deck = '' }) {
  const byId = new Map([...(arch.main || []), ...(arch.extra || [])].map(c => [String(c.id), c]));
  // Cartas del propio deck: su nombre comparte una palabra con el del deck (Angelechy Shatranga en Angelechy Toon)
  const dw = String(deck).toLowerCase().split(/[^a-z0-9@]+/).filter(w => w.length >= 4);
  const own = n => dw.some(w => String(n || '').toLowerCase().includes(w));
  // Genéricas: staples del meta o cartas que juegan 6 o más decks distintos (se pueden cambiar aunque estén en casi todas sus listas)
  const stapleIds = new Set([...(staples.main || []), ...(staples.extra || [])].filter(c => c.staple || ((c.archetypes || 0) >= 6 && !own(c.name))).map(c => String(c.id)));
  const essential = c => { const a = byId.get(String(c.id)); return !!a && a.pct >= 85 && !stapleIds.has(String(c.id)); };

  const build = (sec, pool, size) => {
    const keep = [], swaps = [], dear = [];
    let free = 0;
    for (const c of sug[sec] || []) {
      if ((c.price || 0) <= max) keep.push({ ...c });
      else if (essential(c)) { keep.push({ ...c }); dear.push({ id: c.id, name: c.name, qty: c.qty, price: c.price }); }
      else { free += c.qty; swaps.push({ out: { id: c.id, name: c.name, kind: c.kind, qty: c.qty, price: c.price }, in: [] }); }
    }
    // Rellenar con lo más jugado y barato (respetando la banlist y máximo 3 copias)
    const used = new Map(keep.map(c => [String(c.id), c]));
    const want = swaps.flatMap(s => Array.from({ length: s.out.qty }, () => s));
    for (const s of want) {
      const kind = s.out.kind;
      const cand = pool.filter(c => (c.price || 0) <= max && (c.price || 0) > 0 && (used.get(String(c.id))?.qty || 0) < Math.min(3, limit(c.id, c.name)));
      const pick = cand.find(c => c.kind === kind) || (sec === 'main' ? cand[0] : null);
      if (!pick) continue;
      const cur = used.get(String(pick.id));
      if (cur) cur.qty++;
      else { const n = { id: String(pick.id), name: pick.name, kind: pick.kind, qty: 1, price: pick.price || 0, pct: pick.pct, added: true }; used.set(n.id, n); keep.push(n); }
      const r = s.in.find(x => x.id === String(pick.id));
      if (r) r.qty++; else s.in.push({ id: String(pick.id), name: pick.name, qty: 1, price: pick.price || 0 });
      free--;
    }
    // Si sobra espacio en el Main (no hubo reemplazo), se queda en 40 subiendo copias de lo barato que ya está
    if (sec === 'main') while (free > 0) {
      const c = keep.find(x => !x.added && (x.price || 0) <= max && x.qty < Math.min(3, limit(x.id, x.name)));
      if (!c) break; c.qty++; free--;
    }
    return { list: keep.filter(c => c.qty > 0), swaps: swaps.filter(s => s.out.qty), dear, size, short: Math.max(0, free) };
  };

  const pool = (own, glob) => [...own.filter(c => c.pct >= 10).sort((a, b) => b.pct - a.pct), ...glob.filter(c => c.staple).sort((a, b) => b.pct - a.pct)]
    .map(c => ({ ...c, id: String(c.id) }));
  const main = build('main', pool(arch.main || [], staples.main || []), 40);
  // Extra Deck: solo cartas que el mismo deck ya juega (otra Xyz/Synchro/Link genérica podría no poder invocarse)
  const extra = build('extra', pool(arch.extra || [], []), 15);
  return { main, extra, usd: r2(cost(main.list) + cost(extra.list)) };
}

// Listas reales del explorador de un arquetipo con su costo (Main + Extra), de la más barata a la más cara
export function topListCosts(idx, archNames, priceOf) {
  const ids = (idx?.cards || []).map(c => c[0]);
  const names = new Set(archNames);
  const sum = s => (s || '').split(',').filter(Boolean).reduce((n, p) => { const [i, q] = p.split('.'); return n + (Number(q) || 1) * (priceOf(ids[Number(i)]) || 0); }, 0);
  return (idx?.decks || []).filter(d => names.has(d.a)).map(d => ({ id: d.id, usd: r2(sum(d.m) + sum(d.x)), player: d.w, tournament: d.t, placement: d.pl, pn: d.pn, date: d.d, players: d.p }))
    .filter(d => d.usd > 0).sort((a, b) => a.usd - b.usd);
}
