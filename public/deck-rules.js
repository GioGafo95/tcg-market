// Reglas de construcción de decks. Lo usan el navegador (aviso en vivo) y el servidor (al guardar).
// Un deck se guarda aunque no sea legal: las reglas solo informan qué le falta o le sobra.
//
// Carta del deck: { ref_id, name, set_name, card_code, image, category, basic_energy, section, qty, price_usd }
//   Pokémon:   section 'main'; category pokemon | trainer | energy
//   Yu-Gi-Oh!: section main | extra | side; category monster | spell | trap | extra

export const DECK_GAMES = ['pokemon', 'yugioh'];
export const SECTIONS = { pokemon: ['main'], yugioh: ['main', 'extra', 'side'] };
export const SECTION_LABEL = { main: 'Deck principal', extra: 'Extra Deck', side: 'Side Deck' };
export const CATEGORY_LABEL = {
  pokemon: 'Pokémon', trainer: 'Entrenador', energy: 'Energía',
  monster: 'Monstruos', spell: 'Mágicas', trap: 'Trampas', extra: 'Extra Deck', '': 'Otras',
};
export const MAX_ENTRIES = 120;   // cartas distintas por deck
export const MAX_QTY = 60;        // copias de una misma carta (energía básica)

const sum = (cards, f = () => true) => cards.filter(f).reduce((n, c) => n + c.qty, 0);
const nameKey = n => String(n || '').trim().toLowerCase();

// banlist (Yu-Gi-Oh!): { 'nombre en minúsculas': 0 | 1 | 2 } — prohibida, limitada, semilimitada
export const BAN_LABEL = { 0: 'Prohibida', 1: 'Limitada', 2: 'Semilimitada' };
export function deckSummary(game, cards, { banlist = null } = {}) {
  const issues = [];
  const counts = {};
  for (const s of SECTIONS[game] || ['main']) counts[s] = sum(cards, c => (c.section || 'main') === s);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);

  // Copias por nombre (en Yu-Gi-Oh! cuentan principal + extra + side juntos)
  const byName = new Map();
  for (const c of cards) {
    if (game === 'pokemon' && c.basic_energy) continue;
    byName.set(nameKey(c.name), (byName.get(nameKey(c.name)) || { name: c.name, qty: 0 }));
    byName.get(nameKey(c.name)).qty += c.qty;
  }
  const maxCopies = game === 'pokemon' ? 4 : 3;
  const banned = [];
  for (const { name, qty } of byName.values()) {
    const lim = game === 'yugioh' && banlist ? banlist[nameKey(name)] : undefined;
    if (lim !== undefined && qty > lim) {
      banned.push(name);
      issues.push(lim === 0 ? `${name} está prohibida en la banlist TCG.` : `${name}: ${qty} copias (${BAN_LABEL[lim].toLowerCase()}: máximo ${lim}).`);
    } else if (qty > maxCopies) issues.push(`${name}: ${qty} copias (máximo ${maxCopies}).`);
  }

  if (game === 'pokemon') {
    if (counts.main !== 60) issues.push(`El deck debe tener exactamente 60 cartas (lleva ${counts.main}).`);
    const pokemon = sum(cards, c => c.category === 'pokemon');
    if (counts.main && !pokemon && cards.some(c => c.category)) issues.push('No tiene ninguna carta Pokémon.');
  } else {
    if (counts.main < 40) issues.push(`El deck principal necesita al menos 40 cartas (lleva ${counts.main}).`);
    if (counts.main > 60) issues.push(`El deck principal admite máximo 60 cartas (lleva ${counts.main}).`);
    if (counts.extra > 15) issues.push(`El Extra Deck admite máximo 15 cartas (lleva ${counts.extra}).`);
    if (counts.side > 15) issues.push(`El Side Deck admite máximo 15 cartas (lleva ${counts.side}).`);
    const misplaced = cards.filter(c => c.category === 'extra' && c.section === 'main');
    if (misplaced.length) issues.push(`Van en el Extra Deck: ${misplaced.map(c => c.name).join(', ')}.`);
  }

  const priced = cards.filter(c => c.price_usd > 0);
  return {
    total, counts, valid: issues.length === 0, issues, banned, banlist_checked: !!banlist,
    value_usd: Math.round(priced.reduce((n, c) => n + c.price_usd * c.qty, 0) * 100) / 100,
    priced_cards: sum(priced), unpriced_cards: total - sum(priced),
    cover: cards.find(c => c.image)?.image || '',
  };
}

// Lista en texto (compatible con el formato de exportar de Pokémon TCG Live: "4 Pikachu ex SVI 57")
export function deckToText(game, cards) {
  // La energía básica se escribe como la exporta TCG Live (Basic {R} Energy) para que se pueda importar allá tal cual
  const SYMBOL_OF = Object.fromEntries(Object.entries(ENERGY_SYMBOL).map(([k, v]) => [v.toLowerCase(), k]));
  const nameOut = c => { const t = c.basic_energy && BASIC_RE.exec(c.name)?.[1]; return t ? `Basic {${SYMBOL_OF[t.toLowerCase()]}} Energy` : c.name; };
  const line = c => [c.qty, nameOut(c), c.set_code_short || '', c.card_code || ''].filter(v => v !== '').join(' ');
  const groups = game === 'pokemon'
    ? [['pokemon', 'Pokémon'], ['trainer', 'Trainer'], ['energy', 'Energy'], ['', 'Otras']]
        .map(([k, label]) => [label, cards.filter(c => (c.category || '') === k)])
    : [['main', 'Main'], ['extra', 'Extra'], ['side', 'Side']]
        .map(([k, label]) => [label, cards.filter(c => (c.section || 'main') === k)]);
  return groups.filter(([, list]) => list.length)
    .map(([label, list]) => `${label}: ${sum(list)}\n${list.map(line).join('\n')}`).join('\n\n');
}

// ---------- Importación desde Pokémon TCG Live / Limitless ----------
// TCG Live escribe la energía básica con símbolos: "Basic {R} Energy SVE 2" o "Basic {D} Energy SVALT 137"
const ENERGY_SYMBOL = { G: 'Grass', R: 'Fire', W: 'Water', L: 'Lightning', P: 'Psychic', F: 'Fighting', D: 'Darkness', M: 'Metal', Y: 'Fairy' };
const BASIC_ENERGY = ['Grass', 'Fire', 'Water', 'Lightning', 'Psychic', 'Fighting', 'Darkness', 'Metal', 'Fairy'];
const BASIC_RE = /^(?:basic\s+)?(grass|fire|water|lightning|psychic|fighting|darkness|metal|fairy)\s+energy$/i;
// Imagen de la carta en la CDN de Limitless, con el código de expansión de TCG Live (TWM, SFA, 30C…)
const LIMITLESS_IMG = 'https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpci';
export const limitlessCardImage = (set, number, size = 'SM') => (/^[A-Z0-9]{2,6}$/.test(set || '') && /^\d{1,3}$/.test(String(number || ''))
  ? `${LIMITLESS_IMG}/${set}/${set}_${String(number).padStart(3, '0')}_R_EN_${size}.png` : '');
function normalizeEnergy(name) {
  const sym = /^basic\s+\{([A-Z])\}\s+energy$/i.exec(name);
  const type = sym ? ENERGY_SYMBOL[sym[1].toUpperCase()] : BASIC_RE.exec(name)?.[1];
  if (!type) return null;
  const t = type[0].toUpperCase() + type.slice(1).toLowerCase();
  return { name: `Basic ${t} Energy`, set: 'SVE', number: String(BASIC_ENERGY.indexOf(t) + 1) };
}

// Lee una lista en texto. Acepta encabezados ("Pokémon: 12", "Trainer", "Energy", "Main", "Extra", "Side")
// y líneas "4 Nombre de la carta [SET 123]". Devuelve cartas sin imagen ni precio (se pueden buscar después).
export function parseDeckText(game, text) {
  const cards = [];
  let section = 'main', category = '';
  const HEADERS = {
    'pokémon': ['main', 'pokemon'], pokemon: ['main', 'pokemon'], trainer: ['main', 'trainer'], trainers: ['main', 'trainer'],
    entrenador: ['main', 'trainer'], entrenadores: ['main', 'trainer'], energy: ['main', 'energy'], 'energía': ['main', 'energy'],
    main: ['main', ''], 'main deck': ['main', ''], principal: ['main', ''], extra: ['extra', 'extra'], 'extra deck': ['extra', 'extra'],
    side: ['side', ''], 'side deck': ['side', ''], 'pokémon trainer': ['main', 'trainer'], 'trainer cards': ['main', 'trainer'],
    'energies': ['main', 'energy'], 'energy cards': ['main', 'energy'],
    monster: ['main', 'monster'], monsters: ['main', 'monster'], 'monster cards': ['main', 'monster'], monstruos: ['main', 'monster'],
    spell: ['main', 'spell'], spells: ['main', 'spell'], 'spell cards': ['main', 'spell'], 'mágicas': ['main', 'spell'], magicas: ['main', 'spell'],
    trap: ['main', 'trap'], traps: ['main', 'trap'], 'trap cards': ['main', 'trap'], trampas: ['main', 'trap'],
    'extra deck cards': ['extra', 'extra'], 'side deck cards': ['side', ''],
  };
  for (const raw of String(text || '').split(/\r?\n/)) {
    const lineText = raw.trim();
    if (!lineText || lineText.startsWith('#') || lineText.startsWith('//')) continue;
    const header = HEADERS[lineText.replace(/[:\s]*\d*$/, '').trim().toLowerCase()];
    if (header) { [section, category] = header; if (game === 'pokemon') section = 'main'; continue; }
    // Yu-Gi-Oh!: "3 Nombre", "3x Nombre" o "Nombre x3" (sin código de expansión)
    const suffix = game === 'yugioh' && /^(.+?)\s+x\s?(\d{1,2})$/i.exec(lineText);
    const m = game === 'yugioh'
      ? (/^(\d{1,2})\s*x?\s+(.+)$/i.exec(lineText) || (suffix ? [lineText, suffix[2], suffix[1]] : null))
      : /^(?:\*\s*)?(\d{1,2})x?\s+(.+?)(?:\s+([A-Z0-9-]{2,6})\s+([A-Za-z0-9-]{1,8}))?(?:\s+PH)?$/.exec(lineText);
    if (!m) continue;
    let name = m[2].trim(), set = m[3] || '', number = m[4] || '';
    const isEnergy = category === 'energy' || /\benergy$/i.test(name);
    // Energía básica: nombre normal y la imagen estándar (SVE); se conserva el código original para exportar igual
    const basic = game === 'pokemon' && isEnergy ? normalizeEnergy(name) : null;
    if (basic) name = basic.name;
    const image = game === 'pokemon' ? (limitlessCardImage(set, number) && set !== 'SVALT' ? limitlessCardImage(set, number)
      : basic ? limitlessCardImage(basic.set, basic.number) : '') : '';
    cards.push({
      ref_id: '', name, set_name: '', card_code: number, set_code_short: set, image,
      image_large: image ? image.replace(/_SM\.png$/, '_LG.png') : '',
      category: game === 'pokemon' ? (category || (isEnergy ? 'energy' : '')) : category,
      basic_energy: !!basic,
      section: game === 'pokemon' ? 'main' : section, qty: Math.min(MAX_QTY, Number(m[1])), price_usd: 0,
    });
  }
  return mergeCards(cards);
}

// Junta entradas repetidas (misma carta y misma sección)
export function mergeCards(cards) {
  const out = [];
  for (const c of cards) {
    const k = (c.ref_id || `${nameKey(c.name)}|${c.set_code_short || ''}|${c.card_code || ''}`) + '|' + (c.section || 'main');
    const prev = out.find(x => ((x.ref_id || `${nameKey(x.name)}|${x.set_code_short || ''}|${x.card_code || ''}`) + '|' + (x.section || 'main')) === k);
    if (prev) prev.qty = Math.min(MAX_QTY, prev.qty + c.qty); else out.push({ ...c });
  }
  return out;
}

// ---------- Orden de un deck de Pokémon (como los constructores competitivos) ----------
// Pokémon por línea evolutiva (Básico → Fase 1 → Fase 2 juntos; primero las líneas con más copias),
// Entrenadores por tipo (Partidario, Objeto, Herramienta, Estadio) y Energía especial antes que la básica.
// Usa los datos stage / evolves_from / trainer_type / energy_type de cada carta; si faltan, ordena por copias.
export const TRAINER_TYPES = ['Supporter', 'Item', 'Tool', 'Stadium'];
export const TRAINER_LABEL = { Supporter: 'Partidarios', Item: 'Objetos', Tool: 'Herramientas', Stadium: 'Estadios', '': 'Otros entrenadores' };
const STAGE_ORDER = { Basic: 0, Stage1: 1, Stage2: 2, VMAX: 2, VSTAR: 2, MEGA: 2, BREAK: 3, LEVEL_UP: 3, 'LV.X': 3 };
const byCopies = (a, b) => b.qty - a.qty || a.name.localeCompare(b.name);
export function sortPokemonDeck(cards) {
  const pokemon = cards.filter(c => c.category === 'pokemon');
  const key = n => String(n || '').toLowerCase().replace(/\s+(ex|v|vmax|vstar|gx)$/i, '');
  const byName = new Map(pokemon.map(c => [key(c.name), c]));
  // Raíz de la línea: se sigue "evoluciona de" mientras esa carta esté en el deck
  const rootOf = (c) => { let cur = c, seen = 0; while (cur.evolves_from && byName.has(key(cur.evolves_from)) && seen++ < 4) cur = byName.get(key(cur.evolves_from)); return key(cur.name); };
  const lines = new Map();
  for (const c of pokemon) { const r = rootOf(c); if (!lines.has(r)) lines.set(r, []); lines.get(r).push(c); }
  const lineTotal = l => l.reduce((n, c) => n + c.qty, 0);
  const sortedPokemon = [...lines.values()]
    .sort((a, b) => lineTotal(b) - lineTotal(a) || (b.length - a.length) || key(a[0].name).localeCompare(key(b[0].name)))
    .flatMap(l => l.sort((a, b) => (STAGE_ORDER[a.stage] ?? 1) - (STAGE_ORDER[b.stage] ?? 1) || byCopies(a, b)));
  const trainers = cards.filter(c => c.category === 'trainer')
    .sort((a, b) => ((TRAINER_TYPES.indexOf(a.trainer_type) + 5) % 5) - ((TRAINER_TYPES.indexOf(b.trainer_type) + 5) % 5) || byCopies(a, b));
  const energy = cards.filter(c => c.category === 'energy')
    .sort((a, b) => (a.basic_energy ? 1 : 0) - (b.basic_energy ? 1 : 0) || byCopies(a, b));
  const rest = cards.filter(c => !['pokemon', 'trainer', 'energy'].includes(c.category)).sort(byCopies);
  return [...sortedPokemon, ...trainers, ...energy, ...rest];
}

// ---------- Yu-Gi-Oh!: orden, .ydk y ydke:// ----------
// Orden como YGOPRODeck: principal Monstruos → Mágicas → Trampas; Extra Fusión → Sincronía → Xyz → Link; Side igual que el principal.
// Dentro de cada tipo, primero las cartas con más copias.
export const YGO_FRAMES = ['fusion', 'synchro', 'xyz', 'link'];
export const YGO_FRAME_LABEL = { fusion: 'Fusión', synchro: 'Sincronía', xyz: 'Xyz', link: 'Link' };
const YGO_CAT_ORDER = ['monster', 'spell', 'trap', 'extra', ''];
export function sortYgoDeck(cards) {
  const sec = c => SECTIONS.yugioh.indexOf(c.section || 'main');
  const frame = c => (YGO_FRAMES.includes(c.frame) ? YGO_FRAMES.indexOf(c.frame) : 9);
  return [...cards].sort((a, b) => sec(a) - sec(b)
    || YGO_CAT_ORDER.indexOf(a.category || '') - YGO_CAT_ORDER.indexOf(b.category || '')
    || frame(a) - frame(b) || byCopies(a, b));
}
// Código (passcode) de una carta: es la primera parte de su ref_id ("14558127|SET-EN001|Ultra Rare")
export const ygoPasscode = c => (/^\d{1,10}(\||$)/.test(c.ref_id || '') ? c.ref_id.split('|')[0] : '');

// .ydk: "#main", "#extra", "!side" y un código por línea (una línea por copia)
export function parseYdk(text) {
  const out = { main: [], extra: [], side: [] };
  let sec = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    const l = raw.trim();
    if (/^#main/i.test(l)) sec = 'main'; else if (/^#extra/i.test(l)) sec = 'extra'; else if (/^!side/i.test(l)) sec = 'side';
    else if (sec && /^\d{1,10}$/.test(l)) out[sec].push(l);
  }
  return out;
}
export const looksLikeYdk = text => /^\s*#(main|created)/im.test(text || '') && /^\s*\d{3,10}\s*$/m.test(text || '');

// ydke://<main>!<extra>!<side>! — cada parte es base64 de códigos de 32 bits (little endian)
export function parseYdke(url) {
  const m = /ydke:\/\/([A-Za-z0-9+/=]*)!([A-Za-z0-9+/=]*)!([A-Za-z0-9+/=]*)!?/.exec(url || '');
  if (!m) return null;
  const dec = b64 => {
    if (!b64) return [];
    const bin = atob(b64), ids = [];
    for (let i = 0; i + 3 < bin.length; i += 4) ids.push(String((bin.charCodeAt(i) | (bin.charCodeAt(i + 1) << 8) | (bin.charCodeAt(i + 2) << 16) | (bin.charCodeAt(i + 3) << 24)) >>> 0));
    return ids;
  };
  try { return { main: dec(m[1]), extra: dec(m[2]), side: dec(m[3]) }; } catch { return null; }
}
const expand = (cards, s) => cards.filter(c => (c.section || 'main') === s && ygoPasscode(c)).flatMap(c => Array(c.qty).fill(ygoPasscode(c)));
export function deckToYdk(cards) {
  return ['#created by Macai TCG', '#main', ...expand(cards, 'main'), '#extra', ...expand(cards, 'extra'), '!side', ...expand(cards, 'side')].join('\n') + '\n';
}
export function deckToYdke(cards) {
  const enc = ids => { let bin = ''; for (const id of ids) { const n = Number(id) >>> 0; bin += String.fromCharCode(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255); } return btoa(bin); };
  return `ydke://${enc(expand(cards, 'main'))}!${enc(expand(cards, 'extra'))}!${enc(expand(cards, 'side'))}!`;
}
