// Consulta de bases de datos públicas de cartas y precios de mercado.
//  - Pokémon:   api.tcgdex.net (precio "market" de TCGplayer, USD; nombres en español); si falla, api.pokemontcg.io
//  - Yu-Gi-Oh!: db.ygoprodeck.com  (precio de TCGplayer por edición/set, USD)
//  - Magic:     api.scryfall.com    (precio de TCGplayer por impresión, USD)
// Collectr no ofrece una API pública, por eso se usa TCGplayer como referencia de mercado.
import { createHash } from 'node:crypto';
import { putFile, fileExists, publicUrl } from './storage/files.js';

const cache = new Map();
const CACHE_MS = 10 * 60 * 1000;

// Reintenta una vez si el servicio responde 5xx (pokemontcg.io devuelve 502 con frecuencia)
async function getJSON(url, { retries = 1, timeout = 10000 } = {}) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.t < CACHE_MS) return hit.data;
  for (let attempt = 0; ; attempt++) {
    // Scryfall pide identificar al cliente (User-Agent y Accept)
    const res = await fetch(url, { signal: AbortSignal.timeout(timeout), headers: { Accept: 'application/json', 'User-Agent': 'MacaiTCG/1.0' } });
    if (res.status === 400 || res.status === 404) return { data: [] }; // ygoprodeck responde 400 cuando no hay resultados
    if (res.status >= 500 && attempt < retries) { await new Promise(r => setTimeout(r, 400)); continue; }
    if (!res.ok) throw new Error(`Error ${res.status} al consultar ${new URL(url).host}`);
    const data = await res.json();
    cache.set(url, { t: Date.now(), data });
    return data;
  }
}

const PAGE = 24;

// Separa la búsqueda en nombre y número de carta: "Pikachu 25", "Charizard ex 199/165", "025"
function parseQuery(q) {
  const words = q.split(/\s+/).filter(Boolean);
  const numIdx = words.findIndex(w => /^#?\d{1,3}(\/\d{1,3})?$/.test(w));
  const number = numIdx >= 0 ? String(parseInt(words[numIdx].replace('#', ''), 10)) : '';
  const name = words.filter((_, i) => i !== numIdx).join(' ');
  return { name, number };
}

const round2 = n => (Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null);

// ---------- Pokémon ----------

const PKM_FIELDS = 'id,name,number,rarity,set,images,tcgplayer,supertype,subtypes';

// Tipo de carta para armar decks: pokemon | trainer | energy, y si es energía básica (sin límite de copias).
// Si la fuente no lo dice, se deduce del nombre ("Fire Energy", "Basic Fire Energy").
const BASIC_ENERGY_RE = /^(basic\s+)?(grass|fire|water|lightning|psychic|fighting|darkness|metal|fairy)\s+energy$/i;
function pokemonKind(category, name, basicFlag) {
  const c = String(category || '').toLowerCase();
  const kind = c.startsWith('pok') ? 'pokemon' : c === 'trainer' ? 'trainer' : c === 'energy' ? 'energy'
    : BASIC_ENERGY_RE.test(name || '') ? 'energy' : '';
  return { category: kind, basic_energy: kind === 'energy' && (basicFlag ?? BASIC_ENERGY_RE.test(name || '')) };
}
const PKM_VARIANTS = ['holofoil', 'normal', 'reverseHolofoil', '1stEditionHolofoil', 'unlimitedHolofoil', '1stEditionNormal', 'unlimited', '1stEdition'];

function pokemonPrice(c) {
  const prices = c.tcgplayer?.prices || {};
  for (const v of [...PKM_VARIANTS, ...Object.keys(prices)]) {
    const p = prices[v];
    const value = round2(p?.market ?? p?.mid);
    if (value) return value;
  }
  return null;
}

const mapPokemon = c => ({
  ref_id: c.id,
  card_name: c.name,
  set_name: c.set?.name || '',
  card_code: c.set?.printedTotal ? `${c.number}/${c.set.printedTotal}` : c.number,
  rarity: c.rarity || '',
  image_url: c.images?.large || c.images?.small || '',
  image_small: c.images?.small || '',
  market_price: pokemonPrice(c),
  market_source: 'TCGplayer',
  ...pokemonKind(c.supertype, c.name, c.supertype === 'Energy' ? (c.subtypes || []).includes('Basic') : undefined),
});

// TCGdex (fuente principal de Pokémon; también trae precios de TCGplayer). Sus ids llevan el prefijo "tcgdex:".
const TCGDEX = 'https://api.tcgdex.net/v2/en';

function tcgdexPrice(c) {
  const tp = c.pricing?.tcgplayer || {};
  for (const v of ['holofoil', 'normal', 'reverse-holofoil', '1st-edition-holofoil', ...Object.keys(tp)]) {
    const value = round2(tp[v]?.marketPrice ?? tp[v]?.midPrice);
    if (value) return value;
  }
  return null;
}

const mapTcgdex = c => ({
  ref_id: `tcgdex:${c.id}`,
  card_name: c.name,
  set_name: c.set?.name || '',
  card_code: c.set?.cardCount?.official ? `${c.localId}/${c.set.cardCount.official}` : c.localId,
  rarity: c.rarity && c.rarity !== 'None' ? c.rarity : '',
  image_url: c.image ? `${c.image}/high.png` : '',
  image_small: c.image ? `${c.image}/low.webp` : '',
  market_price: tcgdexPrice(c),
  market_source: 'TCGplayer',
  ...pokemonKind(c.category, c.name, c.category === 'Energy' && c.energyType ? c.energyType === 'Normal' : undefined),
});

// Cartas solo digitales de Pokémon TCG Pocket: no existen físicamente, se excluyen
const isPocket = c => /\/tcgp\//.test(c.image || '') || /^(A\d|B\d|P-[AB]-)/.test(c.id);

// Expansiones de TCGdex con su fecha de salida (GraphQL, una sola consulta; caché de 6 h).
// La API de cartas no ordena por fecha, así que el orden "más nuevas primero" se calcula aquí.
let setsCache = { t: 0, data: null };
async function tcgdexSets() {
  if (setsCache.data && Date.now() - setsCache.t < 6 * 3600e3) return setsCache.data;
  const res = await fetch('https://api.tcgdex.net/v2/graphql', {
    method: 'POST', signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query: '{ sets { id name releaseDate } }' }),
  });
  if (!res.ok) throw new Error(`Error ${res.status} al consultar las expansiones de TCGdex`);
  const sets = (await res.json()).data?.sets || [];
  const data = new Map(sets.map(s => [s.id, { name: s.name, date: s.releaseDate || '' }]));
  setsCache = { t: Date.now(), data };
  return data;
}
// El id de carta es "<set>-<número>" (el set puede llevar guiones: "tk-hs-r-2")
const setIdOf = cardId => cardId.slice(0, cardId.lastIndexOf('-'));

// Búsqueda principal de Pokémon en TCGdex. Trae todas las coincidencias (solo id, nombre e imagen), las ordena de
// la expansión más nueva a la más vieja y pide el detalle (expansión, rareza, precio) solo de la página pedida.
// lang 'es' busca por el nombre en español; el detalle se lee en inglés con el mismo id y se conserva el nombre.
// setWords: "Charizard Obsidian Flames" → nombre "Charizard" dentro de expansiones cuyo nombre contenga "Obsidian Flames".
async function searchTcgdex({ name, number, setWords = '' }, page, lang = 'en') {
  const params = new URLSearchParams();
  if (name) params.set('name', name);
  if (number) params.set('localId', number);
  const [raw, sets] = await Promise.all([
    getJSON(`https://api.tcgdex.net/v2/${lang}/cards?${params}`),
    tcgdexSets().catch(() => new Map()),   // sin fechas: se conserva el orden de la API
  ]);
  const wanted = setWords.toLowerCase();
  const all = (Array.isArray(raw) ? raw : [])
    .filter(c => !isPocket(c) && (!number || parseInt(c.localId, 10) === Number(number)))
    .filter(c => !wanted || (sets.get(setIdOf(c.id))?.name || '').toLowerCase().includes(wanted))
    .map((c, i) => ({ c, i, date: sets.get(setIdOf(c.id))?.date || '' }))
    .sort((a, b) => b.date.localeCompare(a.date) || a.i - b.i)
    .map(x => x.c);
  const items = all.slice((page - 1) * PAGE, page * PAGE);
  const detail = id => getJSON(`${TCGDEX}/cards/${encodeURIComponent(id)}`).catch(() => null);
  const cards = await Promise.all(items.map(async it => {
    // El listado de TCGdex no trae el tipo de carta: viene en el detalle (se reintenta una vez si falla)
    let c = await detail(it.id);
    if (!c?.id) c = await detail(it.id);
    const card = c?.id ? mapTcgdex(c)
      : mapTcgdex({ ...it, image: it.image?.replace('/es/', '/en/'), set: { name: sets.get(setIdOf(it.id))?.name } });
    return lang === 'en' ? card : { ...card, card_name: it.name };
  }));
  // Si un detalle no llegó, la carta se queda sin tipo ("Otras"): se toma de otra impresión con el mismo nombre
  const kindByName = new Map(cards.filter(x => x.category).map(x => [x.card_name.toLowerCase(), x]));
  for (const x of cards) {
    const twin = !x.category && kindByName.get(x.card_name.toLowerCase());
    if (twin) { x.category = twin.category; x.basic_energy = twin.basic_energy; }
  }
  return { results: cards, has_more: all.length > page * PAGE, total: all.length, source: lang === 'en' ? 'tcgdex' : 'tcgdex-es' };
}

// Respaldo: pokemontcg.io (ya ordena por fecha). Se usa si TCGdex no responde.
async function searchPokemontcg({ name, number }, page, retries = 1) {
  const clean = s => s.replace(/["*\\]/g, '');
  const words = clean(name).split(' ');
  const run = async parts => {
    const q = encodeURIComponent(parts.filter(Boolean).join(' '));
    const out = await getJSON(`https://api.pokemontcg.io/v2/cards?q=${q}&page=${page}&pageSize=${PAGE}` +
      `&orderBy=-set.releaseDate&select=${PKM_FIELDS}`, { retries });
    return { results: (out.data || []).map(mapPokemon), has_more: page * PAGE < (out.totalCount || 0), source: 'pokemontcg' };
  };
  const r = await run([name && `name:"${clean(name)}*"`, number && `number:${number}`]);
  if (r.results.length || words.length < 2) return r;
  return run([`name:"${words[0]}*"`, `set.name:"${words.slice(1).join(' ')}*"`, number && `number:${number}`]);
}

// source: la fuente que dio la página 1 ('tcgdex' | 'tcgdex-es' | 'tcgdex-set' | 'pokemontcg'). Las páginas
// siguientes la respetan para que no se mezclen ni se repitan cartas entre fuentes.
async function searchPokemon(query, page, source = '') {
  const { name, number } = parseQuery(query);
  const words = name.split(' ').filter(Boolean);
  const bySet = () => searchTcgdex({ name: words[0], number, setWords: words.slice(1).join(' ') }, page);

  if (source === 'tcgdex') return searchTcgdex({ name, number }, page);
  if (source === 'tcgdex-es') return searchTcgdex({ name, number }, page, 'es');
  if (source === 'tcgdex-set') return { ...(await bySet()), source: 'tcgdex-set' };
  if (source === 'pokemontcg') return searchPokemontcg({ name, number }, page, 3);
  try {
    const en = await searchTcgdex({ name, number }, page);
    if (en.results.length || page > 1) return en;
    const es = await searchTcgdex({ name, number }, page, 'es');           // nombre en español
    if (es.results.length || words.length < 2) return es;
    return { ...(await bySet()), source: 'tcgdex-set' };                    // "Charizard Obsidian Flames"
  } catch (err) {
    console.warn('TCGdex no disponible, usando pokemontcg.io:', err.message);
    return searchPokemontcg({ name, number }, page);
  }
}

// ---------- Yu-Gi-Oh! ----------
// Una carta tiene muchas ediciones (sets); cada edición es un resultado distinto con su propio precio.

function mapYugioh(c, set) {
  const general = round2(parseFloat(c.card_prices?.[0]?.tcgplayer_price));
  return {
    ref_id: `${c.id}|${set?.set_code || ''}|${set?.set_rarity || ''}`,
    card_name: c.name,
    set_name: set?.set_name || '',
    card_code: set?.set_code || '',
    rarity: set?.set_rarity || '',
    image_url: c.card_images?.[0]?.image_url || '',
    image_small: c.card_images?.[0]?.image_url_small || '',
    // El precio de la edición se completa con TCGplayer (withYgoPrices); el de YGOPRODeck por edición no es confiable
    market_price: general,
    market_source: 'TCGplayer',
    // Para decks: fusión, sincronía, XYZ y link van al Extra Deck; el resto (monstruo, mágica, trampa) al principal
    category: /fusion|synchro|xyz|link/i.test(c.frameType || '') ? 'extra'
      : c.frameType === 'spell' ? 'spell' : c.frameType === 'trap' ? 'trap' : 'monster',
    frame: String(c.frameType || '').replace(/_pendulum$/, ''),
  };
}

// ---------- API pública del módulo ----------

// Yu-Gi-Oh!: por código de edición ("LOB-EN001", "MRD-060") o por nombre (todas las ediciones de cada carta)
const YGO_CARDS_PER_PAGE = 6;
async function searchYugioh(query, page) {
  if (/^[a-z0-9]{2,6}-[a-z]{0,2}\d{2,3}$/i.test(query)) {
    const info = await getJSON(`https://db.ygoprodeck.com/api/v7/cardsetsinfo.php?setcode=${encodeURIComponent(query.toUpperCase())}`);
    if (!info?.id) return { results: [], has_more: false };
    const { data = [] } = await getJSON(`https://db.ygoprodeck.com/api/v7/cardinfo.php?id=${info.id}`);
    const c = data[0];
    if (!c) return { results: [], has_more: false };
    const sets = (c.card_sets || []).filter(s => s.set_code.toUpperCase() === query.toUpperCase());
    return { results: await withYgoPrices((sets.length ? sets : [info]).map(s => mapYugioh(c, s))), has_more: false };
  }
  let out = await getJSON(`https://db.ygoprodeck.com/api/v7/cardinfo.php?fname=${encodeURIComponent(query)}` +
    `&num=${YGO_CARDS_PER_PAGE}&offset=${(page - 1) * YGO_CARDS_PER_PAGE}`);
  // Sin resultados en inglés: se busca por el nombre en español ("Mago Oscuro") y se traen esas cartas en inglés
  // (el nombre en inglés es el que usan las tiendas, TCGplayer y los torneos)
  if (!out.data?.length) {
    const es = await getJSON(`https://db.ygoprodeck.com/api/v7/cardinfo.php?fname=${encodeURIComponent(query)}&language=es` +
      `&num=${YGO_CARDS_PER_PAGE}&offset=${(page - 1) * YGO_CARDS_PER_PAGE}`).catch(() => ({ data: [] }));
    const ids = (es.data || []).map(c => c.id).filter(Boolean);
    if (ids.length) out = { ...(await getJSON(`https://db.ygoprodeck.com/api/v7/cardinfo.php?id=${ids.join(',')}`)), meta: es.meta };
  }
  const results = [];
  const seen = new Set();
  for (const c of out.data || []) {
    const sets = c.card_sets?.length ? c.card_sets : [null];
    for (const s of sets) {
      const r = mapYugioh(c, s);
      if (!seen.has(r.ref_id)) { seen.add(r.ref_id); results.push(r); }
    }
  }
  return { results: await withYgoPrices(results), has_more: !!out.meta?.next_page };
}

// Precio real de cada edición (TCGplayer vía tcgcsv); si no se encuentra, queda el precio general de la carta
async function withYgoPrices(results) {
  const { priceSets } = await import('./ygo-prices.js');
  const priced = await priceSets(results, { codeField: 'card_code', budgetMs: 5000 }).catch(() => results);
  return priced.map(({ price_usd, price_first, price_unl, price_lim, ...r }) => ({ ...r, market_price: price_usd || r.market_price }));
}

// Devuelve { results, has_more } para la página pedida (1, 2, 3…)
export async function searchCards(game, query, page = 1, source = '') {
  query = query.trim().replace(/\s+/g, ' ');
  if (query.length < 2) return { results: [], has_more: false };
  return game === 'pokemon' ? searchPokemon(query, page, source) : game === 'magic' ? searchMagic(query, page) : searchYugioh(query, page);
}

// Vuelve a consultar una carta concreta por su ref_id (al guardar, para no confiar en el precio que mande el navegador)
// Datos para ordenar un deck: tipo, fase, de qué evoluciona y tipo de entrenador / energía.
// Se usa la impresión más reciente con ese nombre exacto (o la indicada por ref_id de TCGdex).
const infoOf = c => ({
  category: pokemonKind(c.category, c.name).category,
  stage: c.stage || '', evolves_from: c.evolveFrom || '', trainer_type: c.trainerType || '', energy_type: c.energyType || '',
});
export async function pokemonCardInfo(name, refId = '') {
  if (refId.startsWith('tcgdex:') && /^[\w.-]+$/.test(refId.slice(7))) {
    const c = await getJSON(`${TCGDEX}/cards/${refId.slice(7)}`).catch(() => null);
    if (c?.id) return infoOf(c);
  }
  const list = await tcgdexTry(`${TCGDEX}/cards?name=eq:${encodeURIComponent(name)}`);
  const prints = (Array.isArray(list) ? list : []).filter(c => !isPocket(c));
  if (!prints.length) return null;
  const sets = await tcgdexSets().catch(() => new Map());
  const newest = [...prints].sort((a, b) => (sets.get(setIdOf(b.id))?.date || '').localeCompare(sets.get(setIdOf(a.id))?.date || ''))[0];
  const c = await tcgdexTry(`${TCGDEX}/cards/${encodeURIComponent(newest.id)}`);
  return c?.id ? infoOf(c) : null;
}

// TCGdex a veces falla un momento: cada consulta se reintenta una vez antes de rendirse
const tcgdexTry = async (url) => { for (let i = 0; i < 2; i++) { const r = await getJSON(url).catch(() => null); if (r && (Array.isArray(r) ? r.length : r.id)) return r; if (!i) await new Promise(ok => setTimeout(ok, 1000)); } return null; };

export async function pokemonCardText(name) {
  const list = await tcgdexTry(`${TCGDEX}/cards?name=eq:${encodeURIComponent(name)}`);
  const prints = (Array.isArray(list) ? list : []).filter(c => !isPocket(c));
  if (!prints.length) return null;
  const sets = await tcgdexSets().catch(() => new Map());
  const newest = [...prints].sort((a, b) => (sets.get(setIdOf(b.id))?.date || '').localeCompare(sets.get(setIdOf(a.id))?.date || ''))[0];
  const c = await tcgdexTry(`${TCGDEX}/cards/${encodeURIComponent(newest.id)}`);
  if (!c?.id) return null;
  const parts = [];
  if (c.effect) parts.push(c.effect);
  for (const a of c.abilities || []) parts.push(`[${a.type || 'Ability'}] ${a.name}: ${a.effect || ''}`);
  for (const a of c.attacks || []) parts.push(`[Ataque] ${a.name}${a.damage ? ` (${a.damage})` : ''}${a.effect ? `: ${a.effect}` : ''}`);
  return { text: parts.join('\n').slice(0, 900), category: pokemonKind(c.category, c.name).category, trainer_type: c.trainerType || '', stage: c.stage || '', hp: c.hp || null,
    types: c.types || [], weaknesses: (c.weaknesses || []).map(w => w.type), abilities: (c.abilities || []).map(a => a.name),
    attacks: (c.attacks || []).map(a => ({ name: a.name, damage: parseInt(a.damage, 10) || 0 })) };
}

// ---------- Magic: The Gathering (api.scryfall.com) ----------
// Cada impresión es un resultado con su precio de TCGplayer (USD). Las impresiones en español no traen precio,
// así que una búsqueda en español se traduce primero a los nombres en inglés y luego se listan sus ediciones.
const SCRY = 'https://api.scryfall.com';
const SCRY_PAGE = 175;   // resultados por página de Scryfall
const MTG_RARITY = { common: 'Común', uncommon: 'Infrecuente', rare: 'Rara', mythic: 'Mítica rara', special: 'Especial', bonus: 'Bonus' };
const scryImg = (c, size) => c.image_uris?.[size] || c.card_faces?.[0]?.image_uris?.[size] || '';
const scryPrice = c => round2(parseFloat(c.prices?.usd ?? c.prices?.usd_foil ?? c.prices?.usd_etched));

function mapMagic(c) {
  return {
    ref_id: `scry:${c.id}`,
    card_name: c.name,
    set_name: c.set_name || '',
    card_code: `${String(c.set || '').toUpperCase()} ${c.collector_number || ''}`.trim(),
    rarity: MTG_RARITY[c.rarity] || c.rarity || '',
    image_url: scryImg(c, 'normal'),
    image_small: scryImg(c, 'small'),
    market_price: scryPrice(c),
    market_source: 'TCGplayer',
  };
}

const scrySearch = (q, page = 1) =>
  getJSON(`${SCRY}/cards/search?q=${encodeURIComponent(q)}&unique=prints&order=released&dir=desc&page=${page}`);

async function searchMagic(query, page) {
  // Código de edición y número: "LEA 161", "2XM-129"
  const code = /^([a-z0-9]{2,6})[\s-]+(\d+[a-z★]?)$/i.exec(query);
  if (code) {
    const c = await getJSON(`${SCRY}/cards/${code[1].toLowerCase()}/${encodeURIComponent(code[2])}`);
    if (c?.id) return { results: [mapMagic(c)], has_more: false };
  }
  // Se busca en inglés y, al mismo tiempo, entre los nombres impresos en español
  const plain = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const exactName = names => `(${names.map(n => `!"${n.replace(/"/g, '')}"`).join(' or ')}) game:paper`;
  let q = `${query} game:paper`;
  const [en, es] = await Promise.all([
    scrySearch(q, 1),
    getJSON(`${SCRY}/cards/search?q=${encodeURIComponent(`${query} lang:es`)}&unique=cards&include_multilingual=true`).catch(() => ({ data: [] })),
  ]);
  let first = en;
  // Traducción exacta ("Rayo" → Lightning Bolt): solo esa carta, aunque en inglés haya coincidencias parciales
  const exact = [...new Set((es.data || []).filter(c => plain(c.printed_name) === plain(query)).map(c => c.name))];
  const esNames = [...new Set((es.data || []).map(c => c.name))].slice(0, 6);
  if (exact.length) { q = exactName(exact); first = await scrySearch(q, 1); }
  else if ((en.total_cards || 0) < 10 && esNames.length) {
    // Pocas coincidencias en inglés: se suman las ediciones de las cartas con ese nombre en español
    q = `(${en.data?.length ? `(${query}) or ` : ''}${exactName(esNames).replace(/ game:paper$/, '')}) game:paper`;
    first = await scrySearch(q, 1);
  }
  // Nuestras páginas son de 24; se recortan de las páginas de 175 de Scryfall
  const offset = (page - 1) * PAGE, sp = Math.floor(offset / SCRY_PAGE) + 1, start = offset % SCRY_PAGE;
  const cur = sp === 1 ? first : await scrySearch(q, sp);
  let list = (cur.data || []).slice(start, start + PAGE);
  let more = start + PAGE < (cur.data || []).length || !!cur.has_more;
  if (list.length < PAGE && cur.has_more) {
    const next = await scrySearch(q, sp + 1);
    const need = PAGE - list.length;
    list = list.concat((next.data || []).slice(0, need));
    more = need < (next.data || []).length || !!next.has_more;
  }
  return { results: list.filter(c => c.id).map(mapMagic), has_more: more };
}

export async function getCardByRef(game, refId) {
  if (!refId) return null;
  if (game === 'magic') {
    const id = refId.startsWith('scry:') ? refId.slice(5) : '';
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const c = await getJSON(`${SCRY}/cards/${id}`);
    return c?.id ? mapMagic(c) : null;
  }
  if (game === 'pokemon' && refId.startsWith('tcgdex:')) {
    const id = refId.slice(7);
    if (!/^[\w.-]+$/.test(id)) return null;
    const c = await getJSON(`${TCGDEX}/cards/${id}`);
    return c?.id ? mapTcgdex(c) : null;
  }
  if (game === 'pokemon') {
    if (!/^[\w.-]+$/.test(refId)) return null;
    const { data } = await getJSON(`https://api.pokemontcg.io/v2/cards/${refId}?select=${PKM_FIELDS}`);
    return data && !Array.isArray(data) ? mapPokemon(data) : null;
  }
  const [id, setCode = '', setRarity = ''] = refId.split('|');
  if (!/^\d+$/.test(id)) return null;
  const { data = [] } = await getJSON(`https://db.ygoprodeck.com/api/v7/cardinfo.php?id=${id}`);
  const c = data[0];
  if (!c) return null;
  const set = c.card_sets?.find(s => s.set_code === setCode && s.set_rarity === setRarity)
           || c.card_sets?.find(s => s.set_code === setCode) || null;
  return set ? (await withYgoPrices([mapYugioh(c, set)]))[0] : mapYugioh(c, set);
}

// Guarda una copia local de la imagen oficial (YGOPRODeck pide no enlazar sus imágenes directamente)
export async function cacheRefImage(game, url) {
  if (!/^https:\/\/(images\.pokemontcg\.io|images\.ygoprodeck\.com|assets\.tcgdex\.net|cards\.scryfall\.io)\//.test(url || '')) return '';
  const ext = url.endsWith('.png') ? '.png' : url.endsWith('.webp') ? '.webp' : '.jpg';
  const key = `ref/${game}-${createHash('sha1').update(url).digest('hex').slice(0, 20)}${ext}`;
  if (!(await fileExists(key))) {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !type.startsWith('image/')) return '';
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 5 * 1024 * 1024) return '';
    await putFile(key, buf, type);
  }
  return publicUrl(key);
}

// Yu-Gi-Oh!: datos de cartas por código (passcode de un .ydk / ydke://) o por nombre exacto (listas en texto),
// para importar decks con su tipo, sección e imagen. De a 40 por consulta.
const ygoCat = c => (/fusion|synchro|xyz|link/i.test(c.frameType || '') ? 'extra' : c.frameType === 'spell' ? 'spell' : c.frameType === 'trap' ? 'trap' : 'monster');
const ygoEntry = c => ({
  ref_id: `${c.id}||`, card_name: c.name, category: ygoCat(c), frame: String(c.frameType || '').replace(/_pendulum$/, ''),
  image_small: c.card_images?.[0]?.image_url_small || '', image_url: c.card_images?.[0]?.image_url || '',
  market_price: round2(parseFloat(c.card_prices?.[0]?.tcgplayer_price)) || 0,
});
export async function ygoResolve({ ids = [], names = [] }) {
  const byId = {}, byName = {};
  const idList = [...new Set(ids.map(String).filter(id => /^\d{1,10}$/.test(id)))].slice(0, 120);
  const nameList = [...new Set(names.map(n => String(n).trim()).filter(n => n && n.length <= 100 && !n.includes('|')))].slice(0, 120);
  const jobs = [];
  for (let i = 0; i < idList.length; i += 40) jobs.push(`id=${idList.slice(i, i + 40).join(',')}`);
  for (let i = 0; i < nameList.length; i += 25) jobs.push(`name=${encodeURIComponent(nameList.slice(i, i + 25).join('|'))}`);
  await Promise.all(jobs.map(async q => {
    const { data = [] } = await getJSON(`https://db.ygoprodeck.com/api/v7/cardinfo.php?${q}`).catch(() => ({ data: [] }));
    for (const c of data) {
      const e = ygoEntry(c);
      byName[c.name.toLowerCase()] = e;
      // Las artes alternativas tienen otro código pero son la misma carta (se conserva la imagen de ese arte)
      for (const im of c.card_images || []) byId[String(im.id)] = { ...e, image_small: im.image_url_small || e.image_small, image_url: im.image_url || e.image_url };
    }
  }));
  return { byId, byName };
}
