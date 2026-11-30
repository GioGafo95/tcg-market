// Próximos torneos de Pokémon TCG (League Challenges y League Cups) en México, del calendario comunitario
// de pokedata.ovh (https://www.pokedata.ovh/events/apiv2/help), que a su vez enlaza a las páginas oficiales de
// pokemon.com. Solo es un calendario: no trae resultados ni listas.
//
// Se guardan solo los datos públicos útiles para encontrar el torneo. Los correos y teléfonos de contacto que
// trae la API no se guardan ni se muestran.

const API = 'https://pokedata.ovh/events/apiv2';
const UA = 'tcg-market (calendario de torneos)';
const MAX_PAGES = 10;            // 100 torneos por página; México suele tener 4-5 páginas

const clean = v => (v == null ? '' : String(v).trim());
const num = v => { const n = Number(v); return Number.isFinite(n) && n !== 0 ? n : null; };
// Solo enlaces http(s); cualquier otra cosa se descarta
const safeUrl = v => (/^https?:\/\/[^\s"'<>]+$/i.test(clean(v)) ? clean(v) : '');

async function page(country, n) {
  const res = await fetch(`${API}/_tcg/cups/challenges/_country/${country}/_page/${n}/`, {
    headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`pokedata HTTP ${res.status}`);
  const text = await res.text();
  // A veces la respuesta empieza con un aviso de PHP antes del JSON
  const start = text.indexOf('{');
  if (start < 0) throw new Error('pokedata: respuesta sin JSON');
  return JSON.parse(text.slice(start));
}

function toEvent(e) {
  const type = clean(e.type);
  return {
    id: clean(e.guid),
    type: /cup/i.test(type) ? 'cup' : 'challenge',
    name: clean(e.name).slice(0, 140),
    when: clean(e.when) || `${clean(e.date)} ${clean(e.time)}`.trim(),   // hora local de la tienda
    date: clean(e.date),
    shop: clean(e.shop).slice(0, 120),
    address: clean(e.street_address).slice(0, 200),
    city: clean(e.city),
    state: clean(e.state),
    lat: num(e.latitude), lng: num(e.longitude),
    cost: clean(e.Admission || e.Admission_Masters).slice(0, 30),
    url: safeUrl(e.pokemon_url),
    register: safeUrl(e.Third_party_registration_website || e.Event_website),
  };
}

export async function fetchUpcoming(country = 'MX') {
  const first = await page(country, 1);
  const pages = Math.min(MAX_PAGES, Number(first.metadata?.total_pages) || 1);
  const rest = [];
  for (let n = 2; n <= pages; n++) rest.push(await page(country, n).catch(() => null));   // de una en una: es un servicio pequeño
  const today = new Date().toISOString().slice(0, 10);
  const seen = new Set();
  return [first, ...rest].filter(Boolean).flatMap(p => p.events || []).map(toEvent)
    .filter(e => e.id && e.date >= today && !seen.has(e.id) && seen.add(e.id))
    .sort((a, b) => a.when.localeCompare(b.when));
}
