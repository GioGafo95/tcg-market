// Rutas de Yu-Gi-Oh!: banlist TCG, ficha de carta (texto, ediciones, precio, historial, uso en el meta y quién la
// vende en el mercado), búsqueda ligera y sets con su valor esperado.
import { fetchBanlist, diffBanlist, banlistByName, fetchCardDetail, searchLite, fetchSets, fetchSetCards, rarityStats, LIMIT_LABEL } from './ygo-data.js';
import { cacheRefImage } from './cards.js';
import { ensureImages } from './ygo-meta.js';
import { buildArchetypes, archetypeDetail } from './ygo-power.js';
import { priceSets } from './ygo-prices.js';
import { budgetVersion, topListCosts, BUDGET_LEVELS } from './ygo-budget.js';
import { topCards } from './ygo-topcards.js';

const BAN_KEY = 'ygo-banlist-v1';
const BAN_TTL = 12 * 3600e3;
const CARD_TTL = 12 * 3600e3;
const SETS_KEY = 'ygo-sets-v1';
const SETS_TTL = 24 * 3600e3;
const today = () => new Date().toISOString().slice(0, 10);
const normName = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

export function createYgo(ctx) {
  const { repo, HttpError, toMxn, fxInfo } = ctx;

  // ---------- Banlist (se revisa cada 12 h; cada cambio se guarda en el historial con su fecha) ----------
  let banMem = null, banBuilding = null;
  async function getBanlist() {
    if (banMem && Date.now() - Date.parse(banMem.updated_at) < BAN_TTL) return banMem;
    const cur = banMem || await repo.getKV(BAN_KEY).catch(() => null);
    if (cur && Date.now() - Date.parse(cur.updated_at) < BAN_TTL) return (banMem = cur);
    banBuilding ??= fetchBanlist().then(async ({ cards }) => {
      const changes = cur?.changes || [];
      const items = cur ? diffBanlist(cur.cards, cards) : [];
      if (items.length) changes.unshift({ date: today(), items });
      const next = { updated_at: new Date().toISOString(), since: cur?.since || today(), cards, changes: changes.slice(0, 12) };
      await repo.putKV(BAN_KEY, next).catch(() => {});
      return (banMem = next);
    }).catch(err => { console.error('banlist:', err.message); if (cur) return (banMem = { ...cur, stale: true }); throw err; })
      .finally(() => { banBuilding = null; });
    return banBuilding;
  }
  // Mapa nombre → límite (o null si no se pudo obtener: entonces no se valida la banlist)
  // Versión económica de un arquetipo (dos niveles) y sus listas reales de top más baratas
  async function budgetFor(snap, a, bl, fx, pre = {}) {
    const C = a.cards; if (!C || !a.suggested) return null;
    const idx = pre.idx !== undefined ? pre.idx : await repo.getKV('ygo-explorer-tcg-v1').catch(() => null);
    const db = pre.db !== undefined ? pre.db : await ctx.ygoDb?.load().catch(() => null);
    const lim = (id, name) => (bl ? limitFor(bl, id, name) : 3);
    const mx = v => toMxn(v, fx);
    const sug = { main: a.suggested.main, extra: a.suggested.extra };
    const full = Math.round([...sug.main, ...sug.extra].reduce((n, c) => n + c.qty * (c.price || 0), 0) * 100) / 100;
    const levels = {};
    for (const L of BUDGET_LEVELS) {
      const v = budgetVersion({ arch: C, sug, staples: snap.cards || {}, limit: lim, max: L.max, deck: a.name });
      const pack = x => ({ list: x.list.map(c => ({ ...c, mxn: mx(c.price) })), short: x.short,
        swaps: x.swaps.map(s => ({ out: { ...s.out, mxn: mx(s.out.price) }, in: s.in.map(i => ({ ...i, mxn: mx(i.price) })) })), dear: x.dear.map(d => ({ ...d, mxn: mx(d.price) })) });
      const m = pack(v.main), x = pack(v.extra);
      levels[L.key] = { label: L.label, max_usd: L.max, max_mxn: mx(L.max), usd: v.usd, mxn: mx(v.usd), main: m, extra: x,
        swaps: m.swaps.length + x.swaps.length, dear: [...m.dear, ...x.dear], saved_mxn: mx(Math.max(0, full - v.usd)) };
    }
    const priceOf = id => db?.byId?.get(String(id))?.p || 0;
    const tops = topListCosts(idx, [a.name, a.cards_name, ...(a.ygopro || [])].filter(Boolean), priceOf).slice(0, 5).map(t => ({ ...t, mxn: mx(t.usd) }));
    return { full: { usd: full, mxn: mx(full) }, levels, tops };
  }

  async function banMap() { return banlistByName(await getBanlist().catch(() => null)) || null; }
  const limitFor = (bl, id, name) => {
    const hit = bl?.cards?.[String(id)];
    if (hit) return hit[1];
    const lower = String(name || '').toLowerCase();
    const byName = Object.values(bl?.cards || {}).find(([n]) => n.toLowerCase() === lower);
    return byName ? byName[1] : 3;
  };

  // ---------- Ficha de carta (se guarda 12 h; cada consulta nueva anota el precio del día en el historial) ----------
  async function cardDetail(id) {
    const key = `ygo-card-${id}`;
    const cur = await repo.getKV(key).catch(() => null);
    if (cur && Date.now() - Date.parse(cur._at) < CARD_TTL) return cur;
    const c = await fetchCardDetail(id).catch(err => { console.error('ygo card:', err.message); return null; });
    if (!c) return cur || null;
    // Imágenes en nuestro almacenamiento (YGOPRODeck pide no enlazarlas)
    c.image = (await cacheRefImage('yugioh', c.image_url).catch(() => '')) || cur?.image || '';
    c.image_small = (await ensureImages([c.id], {}, 1).catch(() => ({})))[c.id] || cur?.image_small || '';
    delete c.image_url;
    c._at = new Date().toISOString();
    await repo.putKV(key, c).catch(() => {});
    if (c.price_usd) await recordPrice(c.id, c.price_usd);
    return c;
  }
  async function recordPrice(id, usd) {
    const key = `ygo-price-${id}`;
    const h = (await repo.getKV(key).catch(() => null)) || { points: [] };
    const d = today();
    if (h.points.at(-1)?.[0] === d) h.points[h.points.length - 1] = [d, usd];
    else h.points.push([d, usd]);
    h.points = h.points.slice(-400);
    await repo.putKV(key, h).catch(() => {});
    return h.points;
  }
  const priceChange = (points, days) => {
    if (!points?.length) return null;
    const last = points.at(-1);
    const since = new Date(Date.parse(last[0]) - days * 864e5).toISOString().slice(0, 10);
    const base = [...points].reverse().find(p => p[0] <= since);
    return base && base[1] ? Math.round((last[1] - base[1]) / base[1] * 1000) / 10 : null;
  };

  function mount(app) {
    app.get('/api/ygo/banlist', async (_req, res) => {
      const bl = await getBanlist().catch(() => null);
      if (!bl) throw new HttpError(502, 'No se pudo leer la banlist ahora. Intenta en unos minutos.');
      const snap = await ctx.getYgoSnapshot().catch(() => null);
      const img = snap?.images || {};
      res.set('Cache-Control', 'public, max-age=1800');
      res.json({
        updated_at: bl.updated_at, since: bl.since, stale: !!bl.stale, labels: LIMIT_LABEL,
        cards: Object.entries(bl.cards).map(([id, [name, limit, kind]]) => ({ id, name, limit, kind, image: img[id] || '' }))
          .sort((a, b) => a.limit - b.limit || a.name.localeCompare(b.name)),
        changes: bl.changes || [],
      });
    });

    // Ficha completa. ?lite=1: solo lo necesario para la vista previa (sin mercado ni metajuego)
    app.get('/api/ygo/card/:id', async (req, res) => {
      const id = String(req.params.id || '');
      if (!/^\d{1,10}$/.test(id)) throw new HttpError(400, 'Carta no válida.');
      const c = await cardDetail(id);
      if (!c) throw new HttpError(404, 'No encontramos esa carta.');
      const bl = await getBanlist().catch(() => null);
      const limit = limitFor(bl, c.id, c.name);
      // Precio por edición: TCGplayer (tcgcsv), no el de YGOPRODeck
      const priced = await priceSets(c.sets, { budgetMs: req.query.lite === '1' ? 2500 : 6000 });
      const card = { ...c, _at: undefined, limit, price_mxn: toMxn(c.price_usd, req.fx),
        sets: priced.map(s => ({ ...s, price_mxn: toMxn(s.price_usd, req.fx), first_mxn: toMxn(s.price_first, req.fx), unl_mxn: toMxn(s.price_unl, req.fx), lim_mxn: toMxn(s.price_lim, req.fx) })) };
      res.set('Cache-Control', 'public, max-age=600');
      if (req.query.lite === '1') {
        const { sets, ...lite } = card;
        return res.json({ card: { ...lite, cheapest_mxn: toMxn(Math.min(...sets.map(s => s.price_usd).filter(Boolean)), req.fx) } });
      }
      const [snap, techs, available, wants, hist] = await Promise.all([
        ctx.getYgoSnapshot().catch(() => null), repo.getKV('ygo-techs-v1').catch(() => null),
        repo.listListings({ onlyAvailable: true, kind: 'card' }).catch(() => []), repo.listWants({ status: 'open' }).catch(() => []),
        repo.getKV(`ygo-price-${c.id}`).catch(() => null),
      ]);
      const n = normName(c.name);
      const ids = new Set([c.id, ...(c.alt_ids || [])]);
      const same = x => ids.has(String(x.id)) || normName(x.name) === n;
      // Uso en torneos (YGOPRODeck): general y por arquetipo
      const C = snap?.cards;
      let meta = null;
      if (C) {
        const sec = ['main', 'extra', 'side'].map(s => [s, (C[s] || []).find(same)]).filter(([, x]) => x);
        const archetypes = (C.archetypes || []).map(a => {
          const hit = ['main', 'extra', 'side'].map(s => [s, (a[s] || []).find(same)]).find(([, x]) => x);
          return hit ? { name: a.name, lists: a.lists, section: hit[0], pct: hit[1].pct, avg: hit[1].avg, role: hit[1].role } : null;
        }).filter(Boolean).sort((a, b) => b.pct - a.pct);
        meta = { lists: C.lists, sections: sec.map(([s, x]) => ({ section: s, pct: x.pct, avg: x.avg, archetypes: x.archetypes, staple: x.staple })), archetypes };
      }
      // Omega: arquetipos contra los que esta carta es un tech
      const techAgainst = techs ? Object.entries(techs.techs || {}).flatMap(([deck, list]) => {
        const t = list.find(same); return t ? [{ deck, lift: t.lift, wr_with: t.wr_with, wr_without: t.wr_without }] : [];
      }).sort((a, b) => b.lift - a.lift) : [];
      const listings = available.filter(l => l.game === 'yugioh' && !l.seller_blocked && normName(l.card_name) === n)
        .sort((a, b) => a.price - b.price).slice(0, 24).map(l => ctx.listingOut(l, req.fx));
      const wanted = wants.filter(w => w.game === 'yugioh' && normName(w.card_name) === n);
      const points = hist?.points || [];
      res.set('Cache-Control', 'public, max-age=300');
      res.json({
        card, fx: fxInfo(req.fx), meta, tech_against: techAgainst, listings,
        wants: { count: wanted.length, max_price: wanted.reduce((m, w) => Math.max(m, w.max_price || 0), 0) || null },
        history: { points, change_7: priceChange(points, 7), change_30: priceChange(points, 30) },
      });
    });

    // Búsqueda ligera pública (buscador general): solo nombres; la imagen la trae la vista previa
    app.get('/api/ygo/search', async (req, res) => {
      const q = String(req.query.q || '').trim().slice(0, 60);
      if (q.length < 2) return res.json({ results: [] });
      // Con la base completa guardada se busca local (inglés y español, sin llamar a YGOPRODeck)
      const local = await ctx.ygoDb?.searchNames(q, 8).catch(() => null);
      const results = local ? local.map(c => ({ id: String(c.id), name: c.n, name_es: c.es || null, kind: c.k, type: c.t, archetype: c.ar || '' }))
        : await searchLite(q, 8).catch(() => null);
      if (!results) throw new HttpError(502, 'No se pudo consultar YGOPRODeck ahora.');
      res.set('Cache-Control', 'public, max-age=3600');
      res.json({ results });
    });

    // Tier list combinada (Omega + torneos) y ficha de cada arquetipo
    app.get('/api/meta/yugioh/archetypes', async (_req, res) => {
      const snap = await ctx.getYgoSnapshot().catch(() => null);
      if (!snap) throw new HttpError(502, 'Aún no hay datos de Yu-Gi-Oh!. Intenta en unos minutos.');
      const list = buildArchetypes(snap);
      const img = snap.images || {};
      res.set('Cache-Control', 'public, max-age=300');
      res.json({ updated_at: snap.updated_at, weeks: snap.omega_ladder?.weeks || [], ladder_at: snap.omega_ladder?.built_at || null, events_lists: snap.tournaments?.lists || 0, list, images: Object.fromEntries(list.filter(a => img[a.face]).map(a => [a.face, img[a.face]])) });
    });
    app.get('/api/meta/yugioh/archetype', async (req, res) => {
      const name = String(req.query.name || '').slice(0, 80);
      const [snap, techs] = await Promise.all([ctx.getYgoSnapshot().catch(() => null), repo.getKV('ygo-techs-v1').catch(() => null)]);
      if (!snap) throw new HttpError(502, 'Aún no hay datos de Yu-Gi-Oh!. Intenta en unos minutos.');
      const a = archetypeDetail(snap, techs, name);
      if (!a) throw new HttpError(404, 'Ese arquetipo no aparece en el metajuego reciente.');
      // La lista sugerida respeta la banlist vigente (sin prohibidas; limitadas y semilimitadas con su máximo)
      const bl = await getBanlist().catch(() => null);
      if (bl && a.suggested) for (const k of ['main', 'extra', 'side']) {
        a.suggested[k] = a.suggested[k].map(c => ({ ...c, qty: Math.min(c.qty, limitFor(bl, c.id, c.name)), limit: limitFor(bl, c.id, c.name) })).filter(c => c.qty > 0);
      }
      const img = { ...(techs?.images || {}), ...(snap.images || {}) };
      const ids = new Set([a.face, ...(a.cards ? [...a.cards.main, ...a.cards.extra, ...a.cards.side].map(c => c.id) : []),
        ...a.techs_against.map(t => t.id), ...a.tops.map(t => String(t.cover)), ...(a.reference || []).map(x => x[3])]);
      const sug = a.suggested;
      const usd = sug ? Math.round([...sug.main, ...sug.extra].reduce((n, c) => n + c.qty * (c.price || 0), 0) * 100) / 100 : 0;
      const budget = await budgetFor(snap, a, bl, req.fx).catch(() => null);
      res.set('Cache-Control', 'public, max-age=300');
      res.json({ updated_at: snap.updated_at, archetype: a, cost: { usd, mxn: toMxn(usd, req.fx) }, fx: fxInfo(req.fx), budget,
        images: Object.fromEntries([...ids].filter(id => img[id]).map(id => [id, img[id]])) });
    });
    // Cartas más jugadas (Main, Extra, Side) con tendencia y guía de side
    app.get('/api/meta/yugioh/top-cards', async (req, res) => {
      const days = [14, 30, 60].includes(Number(req.query.dias)) ? Number(req.query.dias) : 0;
      const top8 = req.query.lugar === 't8';
      const [idx, db, bl, techs] = await Promise.all([repo.getKV('ygo-explorer-tcg-v1').catch(() => null), ctx.ygoDb?.load().catch(() => null),
        getBanlist().catch(() => null), repo.getKV('ygo-techs-v1').catch(() => null)]);
      if (!idx?.decks?.length) throw new HttpError(503, 'Las listas de torneo se están actualizando; intenta en unos minutos.');
      const r = topCards(idx, { days, top8 }, id => db?.byId?.get(String(id))?.p || 0, (id, name) => (bl ? limitFor(bl, id, name) : 3), techs);
      const mx = v => toMxn(v, req.fx);
      const add = l => l.map(c => ({ ...c, mxn: mx(c.price) }));
      res.set('Cache-Control', 'public, max-age=600');
      res.json({ ...r, main: add(r.main), extra: add(r.extra), side: add(r.side), up: add(r.up), down: add(r.down), fx: fxInfo(req.fx) });
    });
    // Ranking de decks por costo: lista promedio, versión económica y la lista de top más barata
    app.get('/api/meta/yugioh/budget', async (req, res) => {
      const snap = await ctx.getYgoSnapshot().catch(() => null);
      if (!snap) throw new HttpError(502, 'Aún no hay datos de Yu-Gi-Oh!. Intenta en unos minutos.');
      const [bl, idx, db] = await Promise.all([getBanlist().catch(() => null), repo.getKV('ygo-explorer-tcg-v1').catch(() => null), ctx.ygoDb?.load().catch(() => null)]);
      const out = [];
      for (const b of buildArchetypes(snap)) {
        const a = archetypeDetail(snap, null, b.name);
        if (!a?.suggested || (a.cards?.lists || 0) < 3) continue;
        const r = await budgetFor(snap, a, bl, req.fx, { idx, db });
        if (!r) continue;
        out.push({ name: a.name, tier: a.tier, power: a.power != null ? Math.round(a.power) : null, face: String(a.face || ''), lists: a.cards.lists,
          full: r.full, eco: { usd: r.levels.eco.usd, mxn: r.levels.eco.mxn, swaps: r.levels.eco.swaps, dear: r.levels.eco.dear.length },
          media: { usd: r.levels.media.usd, mxn: r.levels.media.mxn }, cheapest: r.tops[0] || null });
      }
      res.set('Cache-Control', 'public, max-age=600');
      res.json({ updated_at: snap.updated_at, fx: fxInfo(req.fx), levels: BUDGET_LEVELS, decks: out });
    });

    // Qué cartas de una lista están en venta en el mercado (para "comprar lo que me falta"): por nombre, las
    // publicaciones disponibles de la más barata a la más cara (máx. 4 por carta)
    app.post('/api/market/availability', async (req, res) => {
      const game = ['pokemon', 'yugioh', 'magic'].includes(req.body.game) ? req.body.game : 'yugioh';
      const names = [...new Set((Array.isArray(req.body.names) ? req.body.names : []).slice(0, 120).map(n => normName(String(n || '').slice(0, 120))).filter(Boolean))];
      const want = new Set(names);
      const all = (await repo.listListings({ onlyAvailable: true, kind: 'card' })).filter(l => l.game === game && !l.seller_blocked && want.has(normName(l.card_name))
        && !(req.user && String(l.user_id) === String(req.user.id)));
      const out = {};
      for (const l of all.sort((a, b) => a.price - b.price)) {
        const k = normName(l.card_name);
        (out[k] ??= []);
        if (out[k].length < 4) out[k].push({ id: l.id, card_name: l.card_name, set_name: l.set_name, card_code: l.card_code, rarity: l.rarity, condition: l.condition,
          price: l.price, quantity: l.quantity, user_id: l.user_id, username: l.username, display_name: l.display_name, location: l.location || '',
          ...(req.user ? { contact: l.contact || '' } : {}) });
      }
      res.set('Cache-Control', 'no-store');
      res.json({ listings: out, logged_in: !!req.user });
    });

    // Sets del TCG (del más nuevo al más viejo)
    let setsBuilding = null;
    async function getSets() {
      const cur = await repo.getKV(SETS_KEY).catch(() => null);
      if (cur && Date.now() - Date.parse(cur.updated_at) < SETS_TTL) return cur;
      setsBuilding ??= fetchSets().then(async list => {
        const next = { updated_at: new Date().toISOString(), list: list.slice(0, 1500) };
        await repo.putKV(SETS_KEY, next).catch(() => {});
        return next;
      }).catch(err => { console.error('ygo sets:', err.message); if (cur) return cur; throw err; }).finally(() => { setsBuilding = null; });
      return setsBuilding;
    }
    app.get('/api/ygo/sets', async (_req, res) => {
      const s = await getSets().catch(() => null);
      if (!s) throw new HttpError(502, 'No se pudo leer la lista de sets ahora.');
      res.set('Cache-Control', 'public, max-age=3600');
      res.json({ updated_at: s.updated_at, sets: s.list.map(({ name, code, cards, date, slug, img }) => ({ name, code, cards, date, slug, img: img !== false })) });
    });
    app.get('/api/ygo/sets/:slug', async (req, res) => {
      const s = await getSets().catch(() => null);
      const set = s?.list.find(x => x.slug === String(req.params.slug));
      if (!set) throw new HttpError(404, 'Set no encontrado.');
      const key = `ygo-set-${set.slug}`;
      let data = await repo.getKV(key).catch(() => null);
      if (!data || Date.now() - Date.parse(data.updated_at) > SETS_TTL) {
        const cards = await fetchSetCards(set.name).catch(err => { console.error('ygo set:', err.message); return null; });
        if (cards?.length) { data = { updated_at: new Date().toISOString(), cards: cards.slice(0, 600) }; await repo.putKV(key, data).catch(() => {}); }
      }
      if (!data) throw new HttpError(502, 'No se pudieron leer las cartas de este set ahora.');
      const snap = await ctx.getYgoSnapshot().catch(() => null);
      const usage = new Map([...(snap?.cards?.main || []), ...(snap?.cards?.extra || []), ...(snap?.cards?.side || [])].map(c => [normName(c.name), c.pct]));
      const cards = await priceSets(data.cards, { codeField: 'code', budgetMs: 8000 });
      res.set('Cache-Control', 'public, max-age=1800');
      res.json({ set, updated_at: data.updated_at, fx: fxInfo(req.fx),
        cards: cards.map(c => ({ ...c, price_mxn: toMxn(c.price_usd, req.fx), meta_pct: usage.get(normName(c.name)) || 0 })),
        rarities: rarityStats(cards).map(r => ({ ...r, avg_mxn: toMxn(r.avg_usd, req.fx) })) });
    });
  }

  return { mount, getBanlist, banMap, cardDetail };
}
