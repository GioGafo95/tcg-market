// Datos de cartas de Yu-Gi-Oh! (API pública v7 de YGOPRODeck): banlist TCG, ficha de cada carta, búsqueda ligera,
// sets y sus cartas. Todo se guarda en la base de datos (kv) para no pedirle lo mismo a YGOPRODeck a cada visita.
const API = 'https://db.ygoprodeck.com/api/v7';
const UA = 'MacaiTCG/1.0';

async function getJSON(url, timeout = 20000) {
  const res = await fetch(url, { headers: { Accept: 'application/json', 'User-Agent': UA }, signal: AbortSignal.timeout(timeout) });
  if (res.status === 400 || res.status === 404) return { data: [] };     // YGOPRODeck responde 400 cuando no hay resultados
  if (!res.ok) throw new Error(`YGOPRODeck respondió ${res.status}`);
  return res.json();
}
const num = v => { const n = parseFloat(v); return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : 0; };
export const ygoKind = c => (/fusion|synchro|xyz|link/i.test(c.frameType || '') ? 'extra' : /spell/i.test(c.type || c.frameType) ? 'spell'
  : /trap/i.test(c.type || c.frameType) ? 'trap' : 'monster');

// ---------- Banlist TCG ----------
// Límite de copias: 0 prohibida, 1 limitada, 2 semilimitada (3 = sin límite, no se guarda)
export const LIMIT_LABEL = { 0: 'Prohibida', 1: 'Limitada', 2: 'Semilimitada', 3: 'Sin límite' };
const limitOf = s => (/banned|forbidden/i.test(s) ? 0 : /semi/i.test(s) ? 2 : /limited/i.test(s) ? 1 : 3);

// { cards: { id: [nombre, límite, tipo] } }
export async function fetchBanlist() {
  const { data = [] } = await getJSON(`${API}/cardinfo.php?banlist=tcg`, 40000);
  const cards = {};
  for (const c of data) {
    const lim = limitOf(c.banlist_info?.ban_tcg);
    if (lim < 3) cards[String(c.id)] = [c.name, lim, ygoKind(c)];
  }
  if (Object.keys(cards).length < 20) throw new Error('La banlist llegó vacía');
  return { cards };
}

// Cambios entre dos banlists: [{ id, name, kind, from, to }] (3 = sin límite)
export function diffBanlist(prev, next) {
  const out = [];
  const ids = new Set([...Object.keys(prev || {}), ...Object.keys(next || {})]);
  for (const id of ids) {
    const a = prev?.[id], b = next?.[id];
    const from = a ? a[1] : 3, to = b ? b[1] : 3;
    if (from !== to) out.push({ id, name: (b || a)[0], kind: (b || a)[2], from, to });
  }
  return out.sort((x, y) => x.to - y.to || x.name.localeCompare(y.name));
}

// Mapa nombre (minúsculas) → límite, para validar decks (las artes alternativas tienen otro código pero el mismo nombre)
export const banlistByName = bl => Object.fromEntries(Object.values(bl?.cards || {}).map(([name, lim]) => [name.toLowerCase(), lim]));

// ---------- Ficha de una carta ----------
const FRAME_ES = { normal: 'Normal', effect: 'Efecto', ritual: 'Ritual', fusion: 'Fusión', synchro: 'Sincronía', xyz: 'Xyz', link: 'Link',
  spell: 'Mágica', trap: 'Trampa', token: 'Ficha', skill: 'Habilidad' };
export async function fetchCardDetail(id) {
  if (!/^\d{1,10}$/.test(String(id))) return null;
  const { data = [] } = await getJSON(`${API}/cardinfo.php?id=${id}&misc=yes`);
  const c = data[0];
  if (!c) return null;
  const misc = c.misc_info?.[0] || {};
  const frame = String(c.frameType || '').replace(/_pendulum$/, '');
  return {
    id: String(c.id), name: c.name, type: c.type || '', frame, frame_es: FRAME_ES[frame] || '', pendulum: /pendulum/.test(c.frameType || ''),
    kind: ygoKind(c), desc: String(c.desc || '').slice(0, 3000), race: c.race || '', attribute: c.attribute || '', archetype: c.archetype || '',
    atk: c.atk ?? null, def: c.def ?? null, level: c.level ?? null, linkval: c.linkval ?? null, scale: c.scale ?? null,
    linkmarkers: c.linkmarkers || [], tcg_date: misc.tcg_date || '', formats: misc.formats || [],
    image_url: c.card_images?.[0]?.image_url || '', image_small: c.card_images?.[0]?.image_url_small || '',
    alt_ids: (c.card_images || []).map(i => String(i.id)).filter(x => x !== String(c.id)).slice(0, 10),
    price_usd: num(c.card_prices?.[0]?.tcgplayer_price),
    sets: (c.card_sets || []).slice(0, 80).map(s => ({ set_name: String(s.set_name || '').replace(/&apos;/g, "'").replace(/&amp;/g, '&'), set_code: s.set_code, rarity: s.set_rarity, rarity_code: s.set_rarity_code || '', price_usd: num(s.set_price) })),
  };
}

// Búsqueda ligera (para el buscador general y el autocompletado): nombre, tipo y código. Inglés o español.
export async function searchLite(q, limit = 8) {
  q = String(q || '').trim().slice(0, 60);
  if (q.length < 2) return [];
  const pick = d => (d || []).slice(0, limit).map(c => ({ id: String(c.id), name: c.name, kind: ygoKind(c), type: c.type || '', archetype: c.archetype || '' }));
  let { data = [] } = await getJSON(`${API}/cardinfo.php?fname=${encodeURIComponent(q)}&num=${limit}&offset=0`, 10000);
  if (data.length) return pick(data);
  ({ data = [] } = await getJSON(`${API}/cardinfo.php?fname=${encodeURIComponent(q)}&language=es&num=${limit}&offset=0`, 10000).catch(() => ({ data: [] })));
  if (!data.length) return [];
  const en = await getJSON(`${API}/cardinfo.php?id=${data.map(c => c.id).join(',')}`, 10000).catch(() => ({ data: [] }));
  return pick(en.data?.length ? en.data : data);
}

// ---------- Sets ----------
export const setSlug = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);
// Lista de sets del TCG con fecha (del más nuevo al más viejo): [{ name, code, cards, date, slug }]
export async function fetchSets() {
  const data = await getJSON(`${API}/cardsets.php`, 30000);
  const list = (Array.isArray(data) ? data : []).filter(s => s.set_name && s.tcg_date)
    .map(s => ({ name: s.set_name, code: s.set_code || '', cards: Number(s.num_of_cards) || 0, date: s.tcg_date, slug: setSlug(s.set_name), img: !!s.set_image }));
  list.sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
  return list;
}
// Cartas de un set con la rareza y el precio de esa impresión: [{ id, name, kind, code, rarity, price_usd }]
export async function fetchSetCards(setName) {
  const { data = [] } = await getJSON(`${API}/cardinfo.php?cardset=${encodeURIComponent(setName)}`, 30000);
  const out = [];
  for (const c of data) for (const s of c.card_sets || []) {
    if (s.set_name !== setName) continue;
    out.push({ id: String(c.id), name: c.name, kind: ygoKind(c), code: s.set_code, rarity: s.set_rarity, price_usd: num(s.set_price) });
  }
  return out.sort((a, b) => a.code.localeCompare(b.code));
}

// Valor esperado de un sobre: precio promedio de cada rareza × cuántas salen por sobre (las tasas las elige el usuario;
// se proponen las de un sobre de 9 cartas de un set principal). Se usa en el servidor y en el navegador.
export function rarityStats(cards) {
  const by = new Map();
  for (const c of cards) {
    if (!by.has(c.rarity)) by.set(c.rarity, { rarity: c.rarity, cards: 0, priced: 0, sum: 0, top: null });
    const r = by.get(c.rarity); r.cards++;
    if (c.price_usd > 0) { r.priced++; r.sum += c.price_usd; if (!r.top || c.price_usd > r.top.price_usd) r.top = c; }
  }
  return [...by.values()].map(r => ({ rarity: r.rarity, cards: r.cards, avg_usd: r.priced ? Math.round(r.sum / r.priced * 100) / 100 : 0,
    top: r.top ? { id: r.top.id, name: r.top.name, price_usd: r.top.price_usd } : null })).sort((a, b) => a.avg_usd - b.avg_usd);
}
