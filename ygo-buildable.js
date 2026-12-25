// "¿Qué deck puedo armar con mi colección?" (Yu-Gi-Oh! TCG)
// Para cada arquetipo del meta compara la colección del usuario con:
//  - su núcleo: las cartas que van en la mitad o más de sus listas, con las copias más comunes
//  - cada lista de torneo real del explorador: la más cercana a lo que ya tienes
// y dice qué falta y cuánto cuesta. Las cartas se comparan por nombre (las artes alternativas tienen otra id).

const norm = s => String(s || '').toLowerCase().trim();

// collection: { id: { n, name } } · snap: foto del meta TCG · idx: índice del explorador (TCG)
// db: base de cartas (byId: id → { n, p }) · archInfo: arquetipos de la tier list ({ name, tier, power, face })
export function buildable({ collection, snap, idx, db, archInfo = [] }) {
  const nameOf = id => db?.byId?.get(String(id))?.n || null;
  const priceOf = id => db?.byId?.get(String(id))?.p || 0;
  // Lo que tengo, por nombre de carta
  const have = new Map();
  for (const [id, c] of Object.entries(collection || {})) {
    const k = norm(nameOf(id) || c.name);
    if (k) have.set(k, (have.get(k) || 0) + (c.n || 0));
  }
  const owned = n => have.get(norm(n)) || 0;

  // Compara una lista [{ id, name, qty, kind }] con la colección
  const compare = list => {
    let need = 0, got = 0, usd = 0;
    const missing = [];
    for (const x of list) {
      const h = Math.min(owned(x.name), x.qty);
      need += x.qty; got += h;
      if (h < x.qty) { const p = priceOf(x.id); usd += p * (x.qty - h); missing.push({ id: x.id, name: x.name, kind: x.kind, qty: x.qty - h, have: h, usd: Math.round(p * 100) / 100 }); }
    }
    missing.sort((a, b) => b.usd * b.qty - a.usd * a.qty || a.name.localeCompare(b.name));
    return { need, got, pct: need ? Math.round(got / need * 100) : 0, usd: Math.round(usd * 100) / 100, missing };
  };

  // Tier y poder del arquetipo (los nombres de la tier list y de YGOPRODeck pueden variar un poco)
  const words = s => new Set(norm(s).replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean));
  const infoOf = name => {
    const w = words(name);
    return archInfo.find(a => norm(a.name) === norm(name))
      || archInfo.find(a => { const v = words(a.name); return v.size && ([...v].every(x => w.has(x)) || [...w].every(x => v.has(x))); }) || null;
  };

  // Listas reales del explorador por arquetipo
  const ids = (idx?.cards || []).map(c => c[0]);
  const meta = new Map((idx?.cards || []).map(([id, n, k]) => [id, { name: n, k }]));
  const dec = s => (s || '').split(',').filter(Boolean).map(p => { const [i, n] = p.split('.'); const id = ids[Number(i)]; return { id, qty: Number(n) || 1, name: meta.get(id)?.name || nameOf(id) || '', kind: meta.get(id)?.k || 'm' }; });
  const lists = new Map();
  for (const d of idx?.decks || []) {
    if (!lists.has(d.a)) lists.set(d.a, []);
    lists.get(d.a).push(d);
  }

  const out = [];
  for (const a of snap?.cards?.archetypes || []) {
    const mode = c => { const d = c.dist || [0, 0, 0]; return d.indexOf(Math.max(...d)) + 1 || Math.round(c.avg) || 1; };
    const core = [...(a.main || []), ...(a.extra || [])].filter(c => c.pct >= 50).map(c => ({ id: String(c.id), name: c.name, kind: c.kind, qty: mode(c) }));
    if (core.length < 5) continue;
    const coreCmp = compare(core);
    // La lista ganadora más cercana (más cartas que ya tengo; a igualdad, mejor lugar y más reciente)
    let best = null;
    for (const d of lists.get(a.name) || []) {
      const cmp = compare([...dec(d.m), ...dec(d.x)]);
      if (!best || cmp.pct > best.cmp.pct || (cmp.pct === best.cmp.pct && (d.pn < best.d.pn || (d.pn === best.d.pn && String(d.d) > String(best.d.d))))) best = { d, cmp };
    }
    const inf = infoOf(a.name);
    out.push({
      name: a.name, cover: String(a.cover || inf?.face || ''), lists: a.lists, tier: inf?.tier ?? null, power: inf?.power != null ? Math.round(inf.power) : null,
      core: { ...coreCmp, cards: core.length },
      best: best ? { id: best.d.id, player: best.d.w, tournament: best.d.t, placement: best.d.pl, pn: best.d.pn, date: best.d.d, url: best.d.u, ...best.cmp } : null,
    });
  }
  // Orden: lo que más tienes del núcleo; a igualdad, el más fuerte
  out.sort((x, y) => y.core.pct - x.core.pct || (y.power ?? -1) - (x.power ?? -1));

  // Cartas que más decks desbloquean: faltan en el núcleo de varios decks del top 12
  const key = new Map();
  for (const a of out.slice(0, 12)) for (const m of a.core.missing) {
    const k = norm(m.name); const r = key.get(k) || { id: m.id, name: m.name, usd: m.usd, decks: [], qty: 0 };
    r.decks.push(a.name); r.qty = Math.max(r.qty, m.qty); key.set(k, r);
  }
  const keyCards = [...key.values()].filter(r => r.decks.length >= 2).sort((a, b) => b.decks.length - a.decks.length || a.usd - b.usd).slice(0, 12);
  return { archetypes: out, key_cards: keyCards, owned_cards: have.size, owned_copies: [...have.values()].reduce((a, b) => a + b, 0) };
}
