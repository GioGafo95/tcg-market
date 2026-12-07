// Precios de Yu-Gi-Oh! por impresión (código + rareza) tomados de TCGplayer a través de tcgcsv.com (se actualiza a diario).
// El precio por edición de YGOPRODeck (set_price) casi siempre viene en 0 o con valores viejos, así que no se usa.
//
// Se guarda un registro por abreviatura de set ("RA01", "MP22"…): { at, p: { "RA01-EN008|quartercenturysecretrare": [1ª ed., ilimitada, limitada, más bajo] } }
// La actualización completa la hace el flujo de metajuego por partes (refreshPrices); si a una carta le falta un set,
// se descarga al momento (con un tiempo límite) y queda guardado.
import { repo } from './storage/index.js';

const BASE = 'https://tcgcsv.com/tcgplayer/2';
const GROUPS_KEY = 'ygo-px-groups';
const CURSOR_KEY = 'ygo-px-cursor';
const ALIAS_KEY = 'ygo-px-alias';   // prefijo del código de la carta → abreviatura del set en TCGplayer (LC5D → LC05)
const DAY = 24 * 3600e3;
const UA = { 'User-Agent': 'MacaiTCG/1.0' };

const normRarity = r => String(r || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const keyOf = (code, rarity) => `${String(code || '').toUpperCase().trim()}|${normRarity(rarity)}`;
export const setAbbr = code => String(code || '').toUpperCase().split('-')[0];

async function getJSON(url, ms = 15000) {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`tcgcsv ${res.status}`);
  return res.json();
}

// Grupos (sets) de TCGplayer: abreviatura → ids de grupo (hay abreviaturas repetidas). Se guarda un día.
let groupsMem = null;
async function groups() {
  if (groupsMem && Date.now() - groupsMem.t < 3600e3) return groupsMem.v;
  let cur = await repo.getKV(GROUPS_KEY).catch(() => null);
  if (!cur || Date.now() - Date.parse(cur.at) > DAY) {
    const fresh = await getJSON(`${BASE}/groups`).catch(() => null);
    if (fresh?.results?.length) {
      const by = {};
      for (const g of fresh.results) if (g.abbreviation) (by[g.abbreviation.toUpperCase()] ??= []).push(g.groupId);
      cur = { at: new Date().toISOString(), by };
      await repo.putKV(GROUPS_KEY, cur).catch(() => {});
    }
  }
  if (!cur) throw new Error('No se pudo leer la lista de sets de TCGplayer.');
  groupsMem = { t: Date.now(), v: cur };
  return cur;
}

// Descarga productos y precios de los grupos de una abreviatura y arma el mapa código|rareza → precios
async function buildAbbr(abbr, gids) {
  const p = {};
  for (const gid of gids) {
    const [prod, prices] = await Promise.all([getJSON(`${BASE}/${gid}/products`), getJSON(`${BASE}/${gid}/prices`)]);
    const keyById = new Map();
    for (const x of prod.results || []) {
      const ext = Object.fromEntries((x.extendedData || []).map(e => [e.name, e.value]));
      if (ext.Number && ext.Rarity) keyById.set(x.productId, keyOf(ext.Number, ext.Rarity));
    }
    for (const r of prices.results || []) {
      const k = keyById.get(r.productId); if (!k) continue;
      const v = Math.round((r.marketPrice || r.midPrice || r.lowPrice || 0) * 100) / 100;
      if (!v) continue;
      const row = (p[k] ??= [0, 0, 0, 0]);
      const i = /1st/i.test(r.subTypeName) ? 0 : /limited/i.test(r.subTypeName) && !/unlimited/i.test(r.subTypeName) ? 2 : 1;
      row[i] = row[i] ? Math.min(row[i], v) : v;
      const low = Math.round((r.lowPrice || 0) * 100) / 100;
      if (low && (!row[3] || low < row[3])) row[3] = low;
    }
  }
  return { at: new Date().toISOString(), p };
}

let aliasMem = null;
async function aliases() {
  if (aliasMem && Date.now() - aliasMem.t < 3600e3) return aliasMem.v;
  const v = (await repo.getKV(ALIAS_KEY).catch(() => null)) || {};
  aliasMem = { t: Date.now(), v };
  return v;
}

const mem = new Map();   // abreviatura → { t, v }
async function loadAbbr(abbr, { fetchIfMissing = true, maxAge = 2 * DAY } = {}) {
  const m = mem.get(abbr);
  if (m && Date.now() - m.t < 3600e3) return m.v;
  let cur = await repo.getKV(`ygo-px-${abbr}`).catch(() => null);
  if ((!cur || Date.now() - Date.parse(cur.at) > maxAge) && fetchIfMissing) {
    const g = await groups();
    let gids = g.by[abbr];
    if (!gids?.length) {
      // TCGplayer le puso otra abreviatura al set: se usa el registro de esa abreviatura
      const alias = (await aliases())[abbr];
      if (alias && alias !== abbr) { const v = await loadAbbr(alias, { fetchIfMissing, maxAge }); if (v) mem.set(abbr, { t: Date.now(), v }); return v; }
    }
    if (gids?.length) {
      const fresh = await buildAbbr(abbr, gids).catch(err => { console.error('tcgcsv', abbr, err.message); return null; });
      if (fresh) { cur = fresh; await repo.putKV(`ygo-px-${abbr}`, cur).catch(() => {}); }
    } else if (!cur) cur = { at: new Date().toISOString(), p: {} };
  }
  if (cur) mem.set(abbr, { t: Date.now(), v: cur });
  return cur;
}

// Precio de una impresión: { usd (el más barato entre ediciones), first, unl, lim } o null si TCGplayer no la tiene
function pick(map, code, rarity) {
  // Variantes de nombre: TCGplayer llama "Prismatic Collector's/Ultimate Rare" a las de las Rarity Collection,
  // y los sets viejos van sin "EN" en el código (LOB-005 en vez de LOB-EN005)
  const codes = [code, String(code).replace(/-EN(?=\d)/i, '-')];
  const rars = [rarity, `Prismatic ${rarity}`];
  let row = null;
  for (const c of codes) for (const r of rars) row ??= map?.[keyOf(c, r)];
  if (!row && map) {
    // Rareza escrita distinto: si ese código tiene una sola rareza en TCGplayer, es esa
    const pre = `${String(code).toUpperCase()}|`;
    const hits = Object.keys(map).filter(k => k.startsWith(pre));
    if (hits.length === 1) row = map[hits[0]];
  }
  if (!row) return null;
  const opts = row.slice(0, 3).filter(v => v > 0);
  return opts.length ? { usd: Math.min(...opts), first: row[0] || 0, unl: row[1] || 0, lim: row[2] || 0 } : null;
}

// Agrega el precio a una lista de impresiones [{ code|set_code, rarity }]. Los sets que falten se descargan
// al momento hasta `budgetMs`; los que no alcancen quedan sin precio (mejor vacío que equivocado).
export async function priceSets(items, { budgetMs = 6000, codeField = 'set_code' } = {}) {
  const abbrs = [...new Set(items.map(s => setAbbr(s[codeField])).filter(Boolean))];
  const maps = new Map();
  const deadline = Date.now() + budgetMs;
  let i = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (i < abbrs.length) {
      const a = abbrs[i++];
      const left = deadline - Date.now();
      const v = left > 500
        ? await Promise.race([loadAbbr(a).catch(() => null), new Promise(r => setTimeout(() => r(undefined), left))])
        : await loadAbbr(a, { fetchIfMissing: false, maxAge: Infinity }).catch(() => null);
      if (v === undefined) maps.set(a, (await loadAbbr(a, { fetchIfMissing: false, maxAge: Infinity }).catch(() => null))?.p);
      else maps.set(a, v?.p);
    }
  }));
  return items.map(s => {
    const px = pick(maps.get(setAbbr(s[codeField])), s[codeField], s.rarity);
    return { ...s, price_usd: px?.usd || 0, price_first: px?.first || 0, price_unl: px?.unl || 0, price_lim: px?.lim || 0 };
  });
}

// Actualización por partes (la llama el flujo de metajuego): recorre todos los sets una vez al día.
export async function refreshPrices(budgetMs = 20000) {
  const deadline = Date.now() + budgetMs;
  const g = await groups();
  const all = Object.keys(g.by).sort();
  let cur = await repo.getKV(CURSOR_KEY).catch(() => null);
  if (!cur || (cur.i >= all.length && Date.now() - Date.parse(cur.started) > 20 * 3600e3)) cur = { started: new Date().toISOString(), i: 0 };
  let done = 0, failed = 0;
  while (cur.i < all.length && Date.now() < deadline - 3000) {
    const batch = all.slice(cur.i, cur.i + 6);
    const found = {};
    const res = await Promise.all(batch.map(a => buildAbbr(a, g.by[a]).then(async v => {
      await repo.putKV(`ygo-px-${a}`, v); mem.set(a, { t: Date.now(), v });
      for (const k of Object.keys(v.p)) { const pre = k.split('-')[0]; if (/^[A-Z0-9]{2,6}$/.test(pre) && pre !== a && !g.by[pre]) found[pre] = a; }
      return true;
    }).catch(err => { console.error('tcgcsv', a, err.message); return false; })));
    done += res.filter(Boolean).length; failed += res.filter(x => !x).length;
    if (Object.keys(found).length) {
      const al = { ...(await repo.getKV(ALIAS_KEY).catch(() => null)), ...found };
      await repo.putKV(ALIAS_KEY, al).catch(() => {}); aliasMem = { t: Date.now(), v: al };
    }
    cur.i += batch.length;
    await repo.putKV(CURSOR_KEY, cur).catch(() => {});
  }
  return { sets: all.length, position: cur.i, updated: done, failed, done: cur.i >= all.length };
}

// Precio de una sola impresión (para la referencia de una publicación)
export async function priceOf(code, rarity) {
  const [r] = await priceSets([{ set_code: code, rarity }], { budgetMs: 5000 });
  return r.price_usd || 0;
}
