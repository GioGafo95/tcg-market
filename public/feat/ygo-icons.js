// Íconos propios (SVG a color) para los filtros de cartas de Yu-Gi-Oh!: tipo de carta, marco, tipo de monstruo,
// habilidad, atributo, nivel, Link, escala, ATK, DEF, ícono de Mágica/Trampa, banlist y "otros".
// Dibujados para Macai (no son los del videojuego); mismo vocabulario visual que el resto del grimorio.
const S = (body, vb = '0 0 48 48') => `<svg class="yi" viewBox="${vb}" aria-hidden="true" focusable="false">${body}</svg>`;
const card = (x, y, w, h, fill, r = 0, extra = '') =>
  `<g transform="rotate(${r} ${x + w / 2} ${y + h / 2})"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2.5" fill="${fill}" stroke="#2a1608" stroke-width="1.6"/>
   <rect x="${x + 2.5}" y="${y + 3}" width="${w - 5}" height="${h * .45}" rx="1" fill="#fff6dc" opacity=".55"/>${extra}</g>`;

export const YI = {
  // Tres cartas en abanico: monstruo, mágica y trampa
  cardtype: S(`${card(6, 12, 18, 26, '#c97b3a', -14)}${card(15, 9, 18, 26, '#1f9a86', 0)}${card(24, 12, 18, 26, '#b5457e', 14)}`),
  // Cartas apiladas con marcos de colores (Fusión, Synchro, Xyz, Link)
  frame: S(`${card(5, 6, 17, 24, '#8a5bb5')}${card(12, 11, 17, 24, '#e9e4d6')}${card(19, 16, 17, 24, '#2b2b33')}${card(26, 21, 17, 24, '#2f6fb8')}`),
  // Cabeza de criatura con cuernos (tipo de monstruo)
  race: S(`<path d="M10 10l7 9M38 10l-7 9" stroke="#2a1608" stroke-width="4" stroke-linecap="round"/><path d="M10 10l7 9M38 10l-7 9" stroke="#e8d3a2" stroke-width="2" stroke-linecap="round"/>
    <path d="M9 24c0-7 7-11 15-11s15 4 15 11v6c0 6-6 12-15 12S9 36 9 30z" fill="#4a3b6b" stroke="#2a1608" stroke-width="1.8"/>
    <path d="M15 25l6 2-6 3zM33 25l-6 2 6 3z" fill="#ffcf3f" stroke="#7a4a00" stroke-width=".8"/><path d="M19 36h10" stroke="#1c1430" stroke-width="2" stroke-linecap="round"/>`),
  // Estallido (habilidad: Cantante, Volteo, Géminis…)
  ability: S(`<path d="M24 3l4.5 10 10-5-3.5 10.5 11 1.5-9.5 6.5 7.5 8-11-.5 1 11-8.5-7-8.5 7 1-11-11 .5 7.5-8-9.5-6.5 11-1.5L9.5 8l10 5z" fill="#e8542a" stroke="#5a1a08" stroke-width="1.5" stroke-linejoin="round"/>
    <path d="M24 13l2.6 6 6-1.8-3.6 5 4.6 4-6-.3-.6 6.1-3-5.2-3 5.2-.6-6.1-6 .3 4.6-4-3.6-5 6 1.8z" fill="#ffe27a"/>`),
  // Seis esferas de colores (atributos)
  attribute: S(['#6b3fa0', '#f2c230', '#8a5a2b', '#2f86d6', '#d8432e', '#3fa65a'].map((c, i) => {
    const a = (i / 6) * Math.PI * 2 - Math.PI / 2, x = 24 + Math.cos(a) * 14, y = 24 + Math.sin(a) * 14;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7" fill="${c}" stroke="#1c1208" stroke-width="1.4"/><circle cx="${(x - 2).toFixed(1)}" cy="${(y - 2.2).toFixed(1)}" r="2" fill="#fff" opacity=".55"/>`;
  }).join('') + '<circle cx="24" cy="24" r="4" fill="#e8d3a2" stroke="#1c1208" stroke-width="1.2"/>'),
  // Estrella de nivel / rango
  level: S(`<circle cx="24" cy="24" r="19" fill="#c0392b" stroke="#4a0e08" stroke-width="2"/>
    <path d="M24 9l4.4 9.2 10 1.3-7.3 7 1.9 10L24 31.6l-9 4.9 1.9-10-7.3-7 10-1.3z" fill="#ffd34d" stroke="#7a4a00" stroke-width="1.3" stroke-linejoin="round"/>`),
  // Rombo con cuatro flechas (Link)
  link: S(`<path d="M24 6l7 7h-4v6h-6v-6h-4zM24 42l-7-7h4v-6h6v6h4zM6 24l7-7v4h6v6h-6v4zM42 24l-7 7v-4h-6v-6h6v-4z" fill="#3f8fe0" stroke="#0d2f5a" stroke-width="1.3" stroke-linejoin="round"/>
    <rect x="19.5" y="19.5" width="9" height="9" rx="1.5" fill="#bfe1ff" stroke="#0d2f5a" stroke-width="1.3"/>`),
  // Péndulo (escala)
  scale: S(`<path d="M8 8h32" stroke="#5a3d1a" stroke-width="3" stroke-linecap="round"/><path d="M24 8l-8 24" stroke="#5a3d1a" stroke-width="2"/>
    <path d="M11 40a17 17 0 0 0 26 0" fill="none" stroke="#b08a4a" stroke-width="1.6" stroke-dasharray="3 3"/>
    <circle cx="16" cy="33" r="7" fill="#2fb59a" stroke="#0d4a3e" stroke-width="1.6"/><circle cx="14" cy="31" r="2" fill="#fff" opacity=".6"/>`),
  // Espadas cruzadas (ATK)
  atk: S(`<g stroke="#2a1608" stroke-width="1.4" stroke-linejoin="round"><path d="M8 6l22 22-3 3L5 9z" fill="#d6dde6"/><path d="M40 6L18 28l3 3L43 9z" fill="#d6dde6"/>
    <path d="M24 30l-6 6 3 3 6-6M24 30l6 6-3 3-6-6" fill="#b03a2e"/><path d="M15 33l-7 7M33 33l7 7" stroke="#b03a2e" stroke-width="4" stroke-linecap="round"/></g>`),
  // Escudo (DEF)
  def: S(`<path d="M24 4l16 6v12c0 11-7 18-16 22C15 40 8 33 8 22V10z" fill="#5aa0e6" stroke="#0d2f5a" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M24 8l12 4.5V22c0 8.5-5 14-12 17.5z" fill="#bfe1ff" opacity=".7"/>`),
  // Ícono de Mágica / Trampa (rápida, continua…)
  icon: S(`<rect x="8" y="5" width="22" height="31" rx="2.5" fill="#1f9a86" stroke="#0b3f37" stroke-width="1.6" transform="rotate(-8 19 20)"/>
    <rect x="18" y="12" width="22" height="31" rx="2.5" fill="#b5457e" stroke="#4a0f2e" stroke-width="1.6" transform="rotate(8 29 27)"/>
    <path d="M30 20l-5 8h4l-2 7 6-9h-4z" fill="#ffe27a" stroke="#6a3a00" stroke-width=".8"/>`),
  // Prohibido (banlist)
  ban: S(`<circle cx="24" cy="24" r="18" fill="#fff4f2" stroke="#c0392b" stroke-width="5"/><path d="M11.5 11.5l25 25" stroke="#c0392b" stroke-width="5"/>`),
  // Grimorio (arquetipo, set y otros)
  other: S(`<path d="M8 10c5-2 11-2 16 1v30c-5-3-11-3-16-1z" fill="#8a5a2b" stroke="#3a2008" stroke-width="1.6"/><path d="M40 10c-5-2-11-2-16 1v30c5-3 11-3 16-1z" fill="#a8703a" stroke="#3a2008" stroke-width="1.6"/>
    <path d="M12 16c3-1 6-1 9 .5M12 21c3-1 6-1 9 .5M27 16.5c3-1.5 6-1.5 9-.5M27 21.5c3-1.5 6-1.5 9-.5" stroke="#f3dcae" stroke-width="1.3"/><circle cx="31.5" cy="30" r="3" fill="#ffd34d" stroke="#6a3a00"/>`),
  reset: S('<path d="M38 24a14 14 0 1 1-4.1-9.9" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><path d="M36 6v9h-9" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>'),
  search: S('<circle cx="21" cy="21" r="12" fill="none" stroke="currentColor" stroke-width="4"/><path d="M30 30l11 11" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>'),
};

// Atributo: esfera de su color con la inicial
export const ATTRS = [['DARK', 'Oscuridad', '#6b3fa0'], ['LIGHT', 'Luz', '#e0b020'], ['EARTH', 'Tierra', '#8a5a2b'], ['WATER', 'Agua', '#2f86d6'],
  ['FIRE', 'Fuego', '#d8432e'], ['WIND', 'Viento', '#3fa65a'], ['DIVINE', 'Divinidad', '#c9a227']];
export const attrOrb = (c, letter) => `<svg class="yi orb" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="13" fill="${c}" stroke="#1c1208" stroke-width="1.6"/>
  <circle cx="11.5" cy="10.5" r="3.5" fill="#fff" opacity=".45"/><text x="16" y="21" text-anchor="middle" font-size="13" font-weight="700" fill="#fff" font-family="Cinzel, Georgia, serif">${letter}</text></svg>`;
