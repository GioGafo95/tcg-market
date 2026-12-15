// Sets de Pokémon TCG (TCGdex): calendario de lanzamientos y cartas de cada set.
// La lista de sets de TCGdex no trae la fecha: se pide el detalle de cada set de las series recientes (se guarda 24 h).
const BASE = 'https://api.tcgdex.net/v2/en';
const SERIES = ['me', 'sv', 'swsh', 'sm'];   // Mega Evolución, Escarlata y Púrpura, Espada y Escudo, Sol y Luna

async function get(path) {
  const r = await fetch(`${BASE}${path}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`TCGdex ${r.status}`);
  return r.json();
}

// Tipo de producto: expansión principal, set especial (los ".5" como 151 o Paldean Fates), promos y otros (energías, kits)
export function pkmSetType(s) {
  if (/promo/i.test(s.name) || /p$/.test(s.id)) return 'promo';
  if (/energy|trainer kit|mcdonald|trick or trade|futsal|world championship|deck/i.test(s.name) || (s.cards || 0) < 30) return 'other';
  if (/\.5[a-z]?$/.test(s.id) || /^(cel25|sv03\.5|pgo|swsh12\.5|swsh4\.5|sm3\.5|sm7\.5|sm11\.5|sm115|det1)$/i.test(s.id) || /fates|151|celebration|classic collection|shining|hidden|crown zenith|go$/i.test(s.name)) return 'special';
  return 'main';
}

export async function fetchPkmSets(prev = null, deadline = Date.now() + 20000) {
  const known = new Map((prev?.sets || []).map(s => [s.id, s]));
  const series = (await Promise.all(SERIES.map(id => get(`/series/${id}`).catch(() => null)))).filter(Boolean);
  const brief = series.flatMap(se => (se.sets || []).map(s => ({ ...s, serie: se.name })));
  const out = [];
  let i = 0;
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (i < brief.length && Date.now() < deadline) {
      const b = brief[i++];
      // Los sets ya conocidos con fecha pasada no cambian: solo se vuelven a pedir los nuevos o los recientes (pueden crecer)
      const old = known.get(b.id);
      if (old?.date && Date.parse(old.date) < Date.now() - 60 * 864e5) { out.push(old); continue; }
      const d = await get(`/sets/${b.id}`).catch(() => null);
      if (!d) { if (old) out.push(old); continue; }
      const s = {
        id: d.id, name: d.name, serie: b.serie, date: d.releaseDate || '', code: d.abbreviation?.official || '',
        cards: d.cardCount?.official || d.cardCount?.total || 0, total: d.cardCount?.total || 0,
        logo: d.logo ? `${d.logo}.png` : '', symbol: d.symbol ? `${d.symbol}.png` : '',
        standard: !!d.legal?.standard, art: (d.cards || []).find(c => c.image && /ex$/i.test(c.name))?.image || (d.cards || []).find(c => c.image)?.image || '',
      };
      s.type = pkmSetType(s);
      out.push(s);
    }
  }));
  // Si se acabó el tiempo, los que faltan se conservan de la versión anterior
  for (const b of brief) if (!out.some(s => s.id === b.id) && known.has(b.id)) out.push(known.get(b.id));
  return out.filter(s => s.date).sort((a, b) => b.date.localeCompare(a.date));
}

export async function fetchPkmSet(id) {
  const d = await get(`/sets/${encodeURIComponent(id)}`);
  return {
    set: { id: d.id, name: d.name, date: d.releaseDate || '', code: d.abbreviation?.official || '', serie: d.serie?.name || '', cards: d.cardCount?.official || 0, total: d.cardCount?.total || 0,
      logo: d.logo ? `${d.logo}.png` : '', symbol: d.symbol ? `${d.symbol}.png` : '', standard: !!d.legal?.standard },
    cards: (d.cards || []).map(c => ({ id: c.id, n: c.localId, name: c.name, img: c.image ? `${c.image}/low.webp` : '' })),
  };
}
