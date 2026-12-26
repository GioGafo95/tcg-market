// Cartas reveladas de los próximos sets del TCG de Yu-Gi-Oh! (YGOPRODeck lista los sets anunciados con las cartas que
// ya se conocen). Por carta: si es nueva en el TCG o reimpresión, cuánto se juega ya en OCG (las nuevas casi siempre
// salieron antes en Japón) o en el TCG (las reimpresiones), y a qué decks del meta ayuda.
// Además: las cartas que más se juegan en OCG y todavía no tienen fecha en el TCG.
import { get, pool } from './ygo-meta.js';

const API = 'https://db.ygoprodeck.com/api/v7';
const DAY = 864e5;
const r1 = v => Math.round(v * 10) / 10;
const words = s => String(s || '').toLowerCase().replace(/[^a-z0-9@ ]+/g, ' ').split(/\s+/).filter(Boolean);
// Dos palabras seguidas del nombre del deck ("winter raven") dentro del nombre de la carta
const bigramIn = (deck, card) => { const w = words(deck), c = ` ${words(card).join(' ')} `; return w.slice(0, -1).some((x, i) => c.includes(` ${x} ${w[i + 1]} `)); };

const kindOf = t => (/Fusion|Synchro|XYZ|Link/i.test(t) ? 'extra' : /Spell/i.test(t) ? 'spell' : /Trap/i.test(t) ? 'trap' : 'monster');

// ocg: foto del OCG · tcgDecks: [{ name, tier, power, face }] · usage: id → { pct, decks } en las listas TCG · priceOf(id)
export async function buildReveals({ ocg, tcgDecks = [], usage = new Map(), priceOf = () => 0, now = Date.now() }) {
  const sets = await get(`${API}/cardsets.php`);
  const soon = (Array.isArray(sets) ? sets : []).filter(s => s.tcg_date && Date.parse(`${s.tcg_date}T12:00:00`) >= now - 45 * DAY)
    .sort((a, b) => a.tcg_date.localeCompare(b.tcg_date)).slice(0, 10);

  // Uso en OCG por carta: lista de "incoming" y núcleo/nuevas de cada arquetipo
  const ocgUse = new Map();
  for (const c of ocg?.incoming || []) ocgUse.set(String(c.id), { pct: c.pct, decks: c.archetypes || [] });
  for (const a of ocg?.archetypes || []) for (const c of [...(a.core || []), ...(a.extra || []), ...(a.new_cards || [])]) {
    const k = String(c.id), cur = ocgUse.get(k) || { pct: 0, decks: [] };
    if (!cur.decks.includes(a.name)) cur.decks.push(a.name);
    cur.pct = Math.max(cur.pct, r1((c.pct || 0) * (a.share || 0) / 100));     // % de todas las listas OCG (aprox.)
    ocgUse.set(k, cur);
  }
  // A qué decks del meta ayuda: su arquetipo (o una palabra de su nombre) está en el nombre del deck
  const helps = c => {
    const aw = words(c.archetype);
    const hit = name => { const dw = words(name); return (aw.length && aw.every(w => dw.includes(w))) || bigramIn(name, c.name); };
    const tcg = tcgDecks.filter(d => hit(d.name)).slice(0, 4)
      .map(d => ({ name: d.name, tier: d.tier ?? null }));
    const og = (ocg?.archetypes || []).filter(a => hit(a.name))
      .slice(0, 4).map(a => ({ name: a.name, tier: a.tier ?? null, share: a.share }));
    return { tcg, ocg: og };
  };

  const out = [];
  await pool(soon, 3, async s => {
    const r = await get(`${API}/cardinfo.php?cardset=${encodeURIComponent(s.set_name)}&misc=yes`).catch(() => null);
    const cards = (r?.data || []).map(c => {
      const misc = c.misc_info?.[0] || {};
      const first = misc.tcg_date || '';
      const prints = (c.card_sets || []).filter(x => x.set_name === s.set_name);
      const isNew = !first || first >= s.tcg_date;
      const ou = ocgUse.get(String(c.id)) || null;
      const tu = usage.get(String(c.id)) || null;
      const h = helps(c);
      // Impacto: nuevas que ya se juegan en OCG, o reimpresiones de cartas que el TCG ya juega mucho
      const impact = isNew ? (ou?.pct >= 8 || h.ocg.some(a => a.tier != null && a.tier <= 2) ? 'alto' : ou || h.tcg.length ? 'medio' : 'bajo')
        : tu?.pct >= 20 ? 'alto' : tu ? 'medio' : 'bajo';
      return { id: String(c.id), name: c.name, type: c.type, kind: kindOf(c.type), archetype: c.archetype || '', desc: String(c.desc || '').slice(0, 420),
        rarity: [...new Set(prints.map(x => x.set_rarity))], code: prints[0]?.set_code || '',
        new: isNew, first_tcg: first, ocg_date: misc.ocg_date || '', ocg: ou, tcg: tu, helps: h, impact, price: isNew ? 0 : priceOf(c.id) };
    });
    const order = { alto: 0, medio: 1, bajo: 2 };
    cards.sort((a, b) => order[a.impact] - order[b.impact] || (b.ocg?.pct || b.tcg?.pct || 0) - (a.ocg?.pct || a.tcg?.pct || 0) || a.name.localeCompare(b.name));
    out.push({ name: s.set_name, code: s.set_code || '', date: s.tcg_date, total: Number(s.num_of_cards) || cards.length, released: Date.parse(`${s.tcg_date}T12:00:00`) < now, cards });
  });
  out.sort((a, b) => a.date.localeCompare(b.date));

  // En OCG y sin fecha en el TCG: las más jugadas
  const inSets = new Set(out.flatMap(s => s.cards.map(c => c.id)));
  const waiting = (ocg?.incoming || []).filter(c => !inSets.has(String(c.id))).slice(0, 24)
    .map(c => ({ id: String(c.id), name: c.name, kind: c.kind, ocg_date: c.ocg_date, pct: c.pct, decks: (c.archetypes || []).slice(0, 3) }));
  return { updated_at: new Date(now).toISOString(), sets: out, waiting };
}
