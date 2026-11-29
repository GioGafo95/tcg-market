// Fondo decorativo: dorsos de cartas difuminados sobre el abismo para que la página no se sienta vacía.
// Diseños originales del tema "grimorio" (naipes ocultistas con marco art déco de latón); no reproducen dorsos oficiales.

// Marco común: borde de latón doble, esquinas con abanico art déco y filete interior
const frame = (bg, inner) => `
  <rect width="126" height="176" rx="7" fill="#05100a"/>
  <rect x="3" y="3" width="120" height="170" rx="5" fill="${bg}"/>
  <rect x="8" y="8" width="110" height="160" rx="2" fill="none" stroke="#d2a65c" stroke-width="1.6"/>
  <rect x="12" y="12" width="102" height="152" rx="1" fill="${inner}" stroke="#d2a65c" stroke-width=".7" opacity=".95"/>
  <g fill="none" stroke="#d2a65c" stroke-width=".9" opacity=".9">
    <path d="M12 26a14 14 0 0 0 14-14M12 33a21 21 0 0 0 21-21M114 26a14 14 0 0 1-14-14M114 33a21 21 0 0 1-21-21"/>
    <path d="M12 150a14 14 0 0 1 14 14M12 143a21 21 0 0 1 21 21M114 150a14 14 0 0 0-14 14M114 143a21 21 0 0 0-21 21"/>
  </g>
  <g fill="#d2a65c"><path d="M63 15l3 4-3 4-3-4zM63 153l3 4-3 4-3-4z"/></g>`;

// Rayos desde un centro (para el ojo y la luna)
const rays = (cx, cy, r0, r1, n, w = .7) => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * Math.PI * 2;
  return `<line x1="${(cx + Math.cos(a) * r0).toFixed(1)}" y1="${(cy + Math.sin(a) * r0).toFixed(1)}" x2="${(cx + Math.cos(a) * r1).toFixed(1)}" y2="${(cy + Math.sin(a) * r1).toFixed(1)}" stroke-width="${w}"/>`;
}).join('');

const BACKS = {
  // Ojo dentro de un triángulo con rayos (azul abismo y latón)
  eye: `${frame('#0b2029', '#0f2a35')}
    <g stroke="#d2a65c" opacity=".55">${rays(63, 92, 30, 46, 32)}</g>
    <path d="M63 58l30 52H33z" fill="#0b2029" stroke="#d9854a" stroke-width="2"/>
    <path d="M45 94s7-10 18-10 18 10 18 10-7 10-18 10-18-10-18-10z" fill="#e9dcbf" stroke="#d9854a" stroke-width="1.4"/>
    <circle cx="63" cy="94" r="5.5" fill="#1b4a52"/><circle cx="63" cy="94" r="2.2" fill="#05100a"/>`,
  // Pulpo de cobre en un medallón (verdín y cobre)
  octopus: `${frame('#0d2a2c', '#123638')}
    <circle cx="63" cy="88" r="38" fill="#0d2a2c" stroke="#d2a65c" stroke-width="1.4"/>
    <circle cx="63" cy="88" r="33" fill="none" stroke="#d2a65c" stroke-width=".6" stroke-dasharray="2 3"/>
    <g fill="none" stroke="#d9854a" stroke-width="2.4" stroke-linecap="round">
      <path d="M50 84a13 13 0 0 1 26 0c0 4-1.6 7-4 9"/><path d="M54 93c-2.4-2-4-5-4-9"/>
      <path d="M54 93c-3 5-8 6-12 4 3.5-.5 5-2.5 5-5M58.5 95c-.8 6-4 10-9 11.5 2.5-2.5 3-5 2.5-7.5"/>
      <path d="M67.5 95c.8 6 4 10 9 11.5-2.5-2.5-3-5-2.5-7.5M72 93c3 5 8 6 12 4-3.5-.5-5-2.5-5-5"/>
    </g>
    <circle cx="58" cy="83" r="1.8" fill="#e9dcbf"/><circle cx="68" cy="83" r="1.8" fill="#e9dcbf"/>`,
  // Luna creciente con anillos y estrellas (negro azulado y pergamino)
  moon: `${frame('#081620', '#0c1f2b')}
    <g fill="none" stroke="#d2a65c" opacity=".7"><circle cx="63" cy="88" r="40" stroke-width=".8"/><circle cx="63" cy="88" r="46" stroke-width=".5" stroke-dasharray="1.5 3"/></g>
    <g stroke="#d2a65c" opacity=".35">${rays(63, 88, 26, 38, 24, .6)}</g>
    <path d="M70 62a26 26 0 1 0 0 52 21 21 0 1 1 0-52z" fill="#e9dcbf"/>
    <g fill="#e9dcbf"><circle cx="34" cy="50" r="1.2"/><circle cx="94" cy="58" r="1.6"/><circle cx="88" cy="126" r="1.2"/><circle cx="38" cy="122" r="1.6"/></g>`,
  // Rombo con filigrana sobre carmesí oscuro (carmesí y latón)
  rune: `${frame('#2a0f0d', '#3a1512')}
    <path d="M63 40l34 48-34 48-34-48z" fill="none" stroke="#d2a65c" stroke-width="1.6"/>
    <path d="M63 52l25 36-25 36-25-36z" fill="#2a0f0d" stroke="#d2a65c" stroke-width=".8"/>
    <g fill="none" stroke="#d9854a" stroke-width="1.6" stroke-linecap="round">
      <path d="M63 66v44M51 88h24M55 76c4 4 12 4 16 0M55 100c4-4 12-4 16 0"/>
    </g>
    <circle cx="63" cy="88" r="4" fill="#d9854a"/>`,
};

// Posición (% de la pantalla), giro, escala y tipo de cada carta
const LAYOUT = [
  [4, 14, -18, 1.1, 'eye'], [86, 8, 14, 1, 'octopus'], [70, 44, -8, .9, 'rune'], [10, 58, 10, 1.05, 'moon'],
  [46, 76, -14, .95, 'octopus'], [90, 70, 20, 1.1, 'eye'], [28, 32, 6, .8, 'rune'], [58, 12, 24, .85, 'moon'],
  [2, 88, -6, .9, 'rune'], [76, 92, -20, .95, 'moon'],
];

export function mountCardBackground() {
  if (document.querySelector('.bg-cards')) return;
  const el = document.createElement('div');
  el.className = 'bg-cards';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = LAYOUT.map(([x, y, r, s, type], i) => `
    <svg class="bg-card c${i}" viewBox="0 0 126 176" style="left:${x}%;top:${y}%;--r:${r}deg;--s:${s}">${BACKS[type]}</svg>`).join('');
  document.body.prepend(el);
}
