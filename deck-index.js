// Índice del explorador de decks ganadores: todas las listas de torneo (TCG u OCG) en un solo registro compacto.
// Se acumula entre actualizaciones (YGOPRODeck solo da el último mes) hasta MAX listas o ~340 KB (un registro de
// DynamoDB admite 400 KB). Formato guardado:
//   { updated_at, cards: [[id, nombre, m|s|t|x]], decks: [{ id, a, d, t, p, pl, pn, w, c, u, m, x, s }] }
//   m / x / s = "i.n,i.n" (i = posición de la carta en `cards`, n = copias)
const CAT = { monster: 'm', spell: 's', trap: 't', extra: 'x' };
const MAX = 600, MAX_BYTES = 340000;

const countIds = ids => { const m = new Map(); for (const id of ids) if (id) m.set(String(id), (m.get(String(id)) || 0) + 1); return [...m]; };

// Listas del índice guardado con ids en vez de posiciones
function decode(idx) {
  if (!idx?.decks) return [];
  const ids = idx.cards.map(c => c[0]);
  const dec = s => (s ? s.split(',').map(p => { const [i, n] = p.split('.'); return [ids[Number(i)], Number(n) || 1]; }).filter(([id]) => id) : []);
  return idx.decks.map(d => ({ ...d, m: dec(d.m), x: dec(d.x), s: dec(d.s) }));
}

// decks: listas nuevas ({ id, archetype, date, tournament, players, placement, player, cover, url, main, extra, side })
// info: { id: { name, kind } } · placeNum: lugar como número
export function mergeDeckIndex(prev, decks, info, placeNum) {
  const names = new Map((prev?.cards || []).map(([id, n, k]) => [id, [n, k]]));
  for (const [id, v] of Object.entries(info || {})) if (v?.name) names.set(id, [v.name, CAT[v.kind] || 'm']);
  const byId = new Map(decode(prev).map(d => [d.id, d]));
  for (const d of decks || []) {
    byId.set(String(d.id), {
      id: String(d.id), a: d.archetype, d: d.date || null, t: d.tournament || '', p: d.players || null, pl: d.placement || '',
      pn: placeNum(d.placement), w: d.player || '', c: String(d.cover || ''), u: d.url || null,
      m: countIds(d.main), x: countIds(d.extra), s: countIds(d.side),
    });
  }
  let all = [...byId.values()].sort((a, b) => String(b.d || '').localeCompare(String(a.d || '')) || Number(b.id) - Number(a.id)).slice(0, MAX);
  const encode = list => {
    const pos = new Map(), cards = [];
    const ix = id => { if (!pos.has(id)) { pos.set(id, cards.length); const nm = names.get(id); cards.push([id, nm?.[0] || `Carta ${id}`, nm?.[1] || 'm']); } return pos.get(id); };
    const enc = l => l.map(([id, n]) => `${ix(id)}.${n}`).join(',');
    return { updated_at: new Date().toISOString(), cards, decks: list.map(d => ({ ...d, m: enc(d.m), x: enc(d.x), s: enc(d.s) })) };
  };
  let out = encode(all);
  while (JSON.stringify(out).length > MAX_BYTES && all.length > 100) { all = all.slice(0, Math.floor(all.length * 0.9)); out = encode(all); }
  return out;
}

// Una lista del índice en el formato de las listas del sitio: [copias, nombre, m|s|t|x|d, id]
export function deckFromIndex(idx, id) {
  const d = decode(idx).find(x => x.id === String(id));
  if (!d) return null;
  const meta = new Map(idx.cards.map(([cid, n, k]) => [cid, [n, k]]));
  const row = ([cid, n], side) => [n, meta.get(cid)?.[0] || `Carta ${cid}`, side ? 'd' : meta.get(cid)?.[1] || 'm', cid];
  return { deck: d, list: [...d.m.map(x => row(x)), ...d.x.map(x => { const r = row(x); r[2] = 'x'; return r; }), ...d.s.map(x => row(x, true))] };
}

// Cartas (ids, una por copia) de cada lista que ya está en el índice: id → { main, extra, side }.
// YGOPRODeck ya no manda las cartas en su listado; así solo se descargan las páginas de las listas nuevas.
export function knownLists(idx) {
  const out = new Map();
  const ids = (idx?.cards || []).map(c => String(c[0]));
  const expand = s => (s || '').split(',').filter(Boolean).flatMap(p => { const [i, n] = p.split('.'); const id = ids[Number(i)]; return id ? Array(Number(n) || 1).fill(id) : []; });
  for (const d of idx?.decks || []) {
    const main = expand(d.m);
    if (main.length >= 40) out.set(String(d.id), { main, extra: expand(d.x), side: expand(d.s) });
  }
  return out;
}
