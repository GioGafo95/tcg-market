// Regionales oficiales de Yu-Gi-Oh! en México: de la lista de sedes LATAM que publica KONAMI
// (https://www.yugioh-card.com/en/events/latam-regional-locations/). La página trae una tabla por formato
// (Avanzado y Genesys) con tienda organizadora, fecha y hora, sede, dirección, ciudad, país, Dragon Duel, cupo y correo.
export const LATAM_URL = 'https://www.yugioh-card.com/en/events/latam-regional-locations/';
const UA = 'MacaiTCG/1.0 (calendario de eventos)';

const decode = s => String(s || '').replace(/&#x27;|&#0?39;|&rsquo;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&([aeiou])acute;/gi, (_, v) => ({ a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', A: 'Á', E: 'É', I: 'Í', O: 'Ó', U: 'Ú' }[v]))
  .replace(/&ntilde;/g, 'ñ');
const text = html => decode(String(html).replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

// Ciudad (o abreviatura del estado en la dirección) → estado
const CITY_STATE = {
  'mexico city': 'Ciudad de México', cdmx: 'Ciudad de México', 'ciudad de mexico': 'Ciudad de México', monterrey: 'Nuevo León', 'san pedro garza garcia': 'Nuevo León',
  guadalajara: 'Jalisco', zapopan: 'Jalisco', puebla: 'Puebla', queretaro: 'Querétaro', tijuana: 'Baja California', mexicali: 'Baja California', ensenada: 'Baja California',
  irapuato: 'Guanajuato', leon: 'Guanajuato', celaya: 'Guanajuato', matamoros: 'Tamaulipas', reynosa: 'Tamaulipas', tampico: 'Tamaulipas', 'nuevo laredo': 'Tamaulipas',
  merida: 'Yucatán', cancun: 'Quintana Roo', toluca: 'Estado de México', aguascalientes: 'Aguascalientes', 'san luis potosi': 'San Luis Potosí', saltillo: 'Coahuila',
  torreon: 'Coahuila', chihuahua: 'Chihuahua', 'ciudad juarez': 'Chihuahua', hermosillo: 'Sonora', culiacan: 'Sinaloa', mazatlan: 'Sinaloa', morelia: 'Michoacán',
  oaxaca: 'Oaxaca', veracruz: 'Veracruz', xalapa: 'Veracruz', villahermosa: 'Tabasco', pachuca: 'Hidalgo', cuernavaca: 'Morelos', durango: 'Durango', zacatecas: 'Zacatecas',
  tepic: 'Nayarit', colima: 'Colima', 'tuxtla gutierrez': 'Chiapas', acapulco: 'Guerrero', tlaxcala: 'Tlaxcala', campeche: 'Campeche', 'la paz': 'Baja California Sur',
};
const ADDR_STATE = [[/\bN\.?\s?L\.?(\b|$)/, 'Nuevo León'], [/\bTamps?\b/i, 'Tamaulipas'], [/\bPue\b/i, 'Puebla'], [/\bB\.?\s?C\.?\s?S\b/, 'Baja California Sur'], [/\bB\.?\s?C\b/, 'Baja California'],
  [/\bGto\b/i, 'Guanajuato'], [/\bJal\b/i, 'Jalisco'], [/\bQro\b|Quer[eé]taro/i, 'Querétaro'], [/\bCDMX\b|Cuauht[eé]moc|Ciudad de M[eé]xico/i, 'Ciudad de México'],
  [/\bEdo\.? ?M[eé]x|Estado de M[eé]xico/i, 'Estado de México'], [/\bYuc\b/i, 'Yucatán'], [/\bQ\.? ?Roo\b/i, 'Quintana Roo'], [/\bCoah\b/i, 'Coahuila'], [/\bChih\b/i, 'Chihuahua'],
  [/\bSon\b\./, 'Sonora'], [/\bSin\b\./, 'Sinaloa'], [/\bMich\b/i, 'Michoacán'], [/\bVer\b\./, 'Veracruz'], [/\bHgo\b/i, 'Hidalgo'], [/\bMor\b\./, 'Morelos'], [/\bS\.?\s?L\.?\s?P\b/, 'San Luis Potosí'],
  [/\bAgs\b/i, 'Aguascalientes']];
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
export const stateOf = (city, address) => CITY_STATE[norm(city)] || ADDR_STATE.find(([re]) => re.test(address || ''))?.[1] || '';

// "10/24/2026 10:00AM" → { date: '2026-10-24', time: '10:00' }
function when(s) {
  const m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  if (!m) return null;
  const date = `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  const t = /(\d{1,2}):(\d{2})\s*([AP]M)/i.exec(s);
  let time = '';
  if (t) { let h = Number(t[1]) % 12; if (/pm/i.test(t[3])) h += 12; time = `${String(h).padStart(2, '0')}:${t[2]}`; }
  return { date, time };
}

// Lee la página y devuelve los regionales de México (todos los formatos)
export function parseLatam(html) {
  const out = [];
  const re = /<table[\s\S]*?<\/table>/gi;
  let m;
  while ((m = re.exec(html))) {
    // El formato y la temporada están en el texto justo antes de la tabla ("Beyond the Brave (BETB) Season - Genesys")
    const before = text(html.slice(Math.max(0, m.index - 2500), m.index));
    const seasons = [...before.matchAll(/([A-Z][\w'’:&!\- ]{2,60}?\([A-Z0-9]{2,6}\) Season)\s*-\s*(Advanced|Genesys|Traditional|Edison|Goat)/g)];
    const last = seasons.at(-1);
    const format = last ? { Advanced: 'Avanzado', Genesys: 'Genesys', Traditional: 'Tradicional' }[last[2]] || last[2] : 'Avanzado';
    const season = last ? last[1].trim() : '';
    const rows = m[0].match(/<tr[\s\S]*?<\/tr>/gi) || [];
    const cells = r => (r.match(/<t[hd][^>]*>[\s\S]*?<\/t[hd]>/gi) || []).map(text);
    const head = cells(rows[0] || '').map(h => h.toLowerCase());
    const col = name => head.findIndex(h => h.includes(name));
    const ix = { store: col('store'), date: col('date'), venue: col('venue name'), address: col('address'), city: col('city'), country: col('country'),
      dragon: col('dragon'), cap: col('cap'), email: col('email') };
    if (ix.date < 0 || ix.country < 0) continue;
    for (const r of rows.slice(1)) {
      const c = cells(r);
      if (!/^m[eé]xico$/i.test(c[ix.country] || '')) continue;
      const w = when(c[ix.date] || '');
      if (!w) continue;
      const city = c[ix.city] || '', address = c[ix.address] || '';
      const email = (c[ix.email] || '').match(/[\w.+-]+@[\w-]+\.[\w.-]+/)?.[0] || '';
      out.push({
        id: `konami-${w.date}-${norm(city).replace(/[^a-z0-9]+/g, '-')}-${format.toLowerCase()}`,
        title: `Regional${format === 'Avanzado' ? '' : ` ${format}`} de Yu-Gi-Oh! · ${city === 'Mexico City' ? 'Ciudad de México' : city}`,
        date: w.date, time: w.time, kind: 'regional', format, season,
        store: c[ix.store] || '', venue: c[ix.venue] || '', address, city: city === 'Mexico City' ? 'Ciudad de México' : city, state: stateOf(city, address),
        dragon_duel: /^y/i.test(c[ix.dragon] || ''), capacity: Number(String(c[ix.cap] || '').replace(/\D/g, '')) || null, email,
        url: LATAM_URL, official: true,
      });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export async function fetchLatamRegionals() {
  const r = await fetch(LATAM_URL, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`KONAMI respondió ${r.status}`);
  return parseLatam(await r.text());
}
