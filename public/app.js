// Macai TCG — SPA en JavaScript puro con rutas por hash (#/...)
import { sceneSVG, emblemSVG } from './scene.js';
import { rsz, imgAttrs, bucket } from './img.js';
import { SECTIONS, SECTION_LABEL, CATEGORY_LABEL, MAX_QTY, deckSummary, deckToText, parseDeckText, mergeCards, sortPokemonDeck, TRAINER_TYPES, TRAINER_LABEL, limitlessCardImage,
  sortYgoDeck, YGO_FRAMES, YGO_FRAME_LABEL, parseYdk, parseYdke, looksLikeYdk, deckToYdk, deckToYdke, ygoPasscode } from './deck-rules.js';
import { parseLog, analyze, guessDeck, turnSummary } from './ptcgl-log.js';
import { parseDuelingbook, cardsOf, guessYgoDeck, gamesFor } from './ygo-log.js';
import { mountCardBackground } from './bg-cards.js';
import { installIconReplacer, iconSVG } from './icons.js';
import { startRoundTimer, applyTimer, clockHTML, alertsEnabled, enableAlerts, disableAlerts } from './round-timer.js';
import { viewLeague } from './league.js';
import { viewWanted } from './wanted.js';
import { installCardPreview, banBadge } from './card-preview.js';

mountCardBackground();
installIconReplacer(document.body); // emojis de la interfaz → íconos grabados del tema

// Efecto holográfico: la carta se inclina en 3D y el brillo sigue al ratón
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
document.addEventListener('pointermove', (e) => {
  if (reduceMotion || e.pointerType !== 'mouse') return;
  const card = e.target.closest?.('.card, .gallery-main, .floater');
  document.querySelectorAll('.holo-on').forEach(c => { if (c !== card) resetHolo(c); });
  if (!card) return;
  const r = card.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
  card.classList.add('holo-on');
  card.style.setProperty('--rx', `${(0.5 - y) * 14}deg`);
  card.style.setProperty('--ry', `${(x - 0.5) * 16}deg`);
  card.style.setProperty('--mx', `${x * 100}%`);
  card.style.setProperty('--my', `${y * 100}%`);
});
function resetHolo(c) {
  c.classList.remove('holo-on');
  ['--rx', '--ry', '--mx', '--my'].forEach(p => c.style.removeProperty(p));
}

const $app = document.getElementById('app');
const $nav = document.getElementById('nav');
let currentUser = null;

// ---------- Celular: menú desplegable, tablas como tarjetas y altura de la barra ----------
const $topbar = document.querySelector('.topbar');


// El aviso de partida se pega justo debajo de la barra, mida lo que mida
const syncTopbar = () => document.documentElement.style.setProperty('--topbar-h', `${$topbar.offsetHeight}px`);
new ResizeObserver(syncTopbar).observe($topbar);

// En pantallas angostas cada fila de tabla se ve como tarjeta: cada celda lleva el nombre de su columna
function labelTables(root = $app) {
  root.querySelectorAll('table.mine').forEach(t => {
    const heads = [...t.querySelectorAll('thead th')].map(th => th.textContent.trim());
    t.querySelectorAll('tbody tr').forEach(tr => [...tr.children].forEach((td, i) => {
      if (heads[i] && !td.dataset.label) td.dataset.label = heads[i];
      td.classList.toggle('no-label', !heads[i]);
    }));
  });
}
new MutationObserver(() => { labelTables(); crispImages(); }).observe($app, { childList: true, subtree: true });

// Imágenes nítidas en las cartas de la portada y del catálogo. Las imágenes oficiales vienen grandes (~800 px) y se
// muestran a ~200 px dentro de elementos girados/inclinados en 3D: al reducirlas así, el navegador usa un filtrado
// pobre y se ven pixeleadas. Aquí se reducen una sola vez, por mitades y con calidad alta, al tamaño exacto en
// pantalla (× densidad de píxeles), y se dibujan en un <canvas> que ocupa el lugar de la imagen.
function sharpenImage(img) {
  const box = img.parentElement;
  const w = box?.clientWidth, h = box?.clientHeight;
  const nw = img.naturalWidth, nh = img.naturalHeight;
  if (!w || !h || !nw || !nh) return;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const tw = Math.round(w * dpr), th = Math.round(h * dpr);
  if (nw < tw * 1.5) return; // ya viene casi del tamaño final: el navegador la reduce bien
  // Recorte tipo "cover" (como object-fit: cover)
  const ir = nw / nh, br = w / h;
  let sx = 0, sy = 0, sw = nw, sh = nh;
  if (ir > br) { sw = nh * br; sx = (nw - sw) / 2; } else { sh = nw / br; sy = (nh - sh) / 2; }
  try {
    let src = img, cx = sx, cy = sy, cw = sw, ch = sh;
    while (cw / 2 > tw) {
      const c = document.createElement('canvas');
      c.width = Math.round(cw / 2); c.height = Math.round(ch / 2);
      const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
      x.drawImage(src, cx, cy, cw, ch, 0, 0, c.width, c.height);
      src = c; cx = 0; cy = 0; cw = c.width; ch = c.height;
    }
    const out = document.createElement('canvas');
    out.width = tw; out.height = th;
    const o = out.getContext('2d'); o.imageSmoothingQuality = 'high';
    o.drawImage(src, cx, cy, cw, ch, 0, 0, tw, th);
    out.className = 'crisp';
    out.setAttribute('role', 'img');
    out.setAttribute('aria-label', img.alt || '');
    img.replaceWith(out);
  } catch { /* si el navegador no puede dibujarla, se queda la imagen normal */ }
}
function crispImages(root = $app) {
  root.querySelectorAll('.floater img:not([data-crisp]), .card-img img:not([data-crisp])').forEach(img => {
    img.dataset.crisp = '1';
    if (img.complete && img.naturalWidth) sharpenImage(img);
    else img.addEventListener('load', () => sharpenImage(img), { once: true });
  });
}

const GAME_LABEL = { pokemon: 'Pokémon', yugioh: 'Yu-Gi-Oh!', magic: 'Magic', any: 'Universal' };
// Accesorios (mismas claves que el servidor)
const ACC_CATEGORIES = {
  sleeves: { label: 'Micas y protectores', icon: '🛡️' },
  deckbox: { label: 'Deck box', icon: '📦' },
  playmat: { label: 'Tapetes', icon: '🟪' },
  binder: { label: 'Carpetas', icon: '📒' },
  toploader: { label: 'Toploaders y estuches', icon: '💎' },
  dice: { label: 'Dados y marcadores', icon: '🎲' },
  storage: { label: 'Cajas y organizadores', icon: '🗃️' },
  other: { label: 'Otros', icon: '✨' },
};
const ACC_CONDITIONS = { NEW: 'Nuevo (sellado)', LIKE_NEW: 'Como nuevo', USED: 'Usado' };
// Ayudas del buscador de cartas según el juego
const SEARCH_HINT = {
  pokemon: { ph: 'ej. Charizard ex 199 · Pikachu 25', tip: 'Tip: agrega el número ("Pikachu 25") para encontrarla más rápido.', none: 'Prueba con el nombre en inglés o agrega el número (ej. "Pikachu 25").' },
  yugioh: { ph: 'ej. Dark Magician · LOB-EN001', tip: 'Tip: escribe el código de edición (ej. "LOB-EN001") para ir directo a tu carta.', none: 'Prueba con el nombre en inglés o el código de edición (ej. "LOB-EN001").' },
  magic: { ph: 'ej. Lightning Bolt · Relámpago · LEA 161', tip: 'Tip: busca en inglés o en español, o escribe el código de edición y el número (ej. "LEA 161").', none: 'Prueba con el nombre en inglés o el código de edición y número (ej. "LEA 161").' },
};
const ACC_GAMES = { any: 'Cualquier juego', pokemon: 'Pokémon', yugioh: 'Yu-Gi-Oh!', magic: 'Magic' };
const isAcc = (l) => l.kind === 'accessory';
const condLabel = (l) => (isAcc(l) ? ACC_CONDITIONS[l.condition] || l.condition : l.condition);
const CONDITIONS = {
  NM: 'Near Mint', LP: 'Lightly Played', MP: 'Moderately Played', HP: 'Heavily Played', DMG: 'Dañada',
};
const LANGUAGES = ['Español', 'Inglés', 'Japonés', 'Portugués', 'Francés', 'Alemán', 'Italiano', 'Coreano', 'Chino'];

// ---------- Utilidades ----------

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Precios en pesos mexicanos: "$1,250 MXN" (sin centavos si el monto es entero)
const money = (n) => {
  const v = Number(n) || 0;
  const d = Number.isInteger(v) ? 0 : 2;
  return `${new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: d, maximumFractionDigits: d }).format(v)} MXN`;
};
const usd = (n) => `US${new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n)}`;
// Texto del tipo de cambio usado para convertir el precio de mercado
const fxNote = (fx) => (fx ? `tipo de cambio ${fx.rate.toFixed(2)} MXN por dólar (${esc(fx.source)}, ${esc(fx.date || '')})` : '');
const safeImg = (url) => (/^(https?:\/\/|\/uploads\/|\/img\/)/i.test(url || '') ? url : '');
const MAX_PHOTOS = 6;
// Fecha corta (ej. 24/11/2026). Acepta ISO con zona o 'YYYY-MM-DD HH:MM:SS' en UTC sin zona.
const fmtDay = (v) => {
  if (!v) return '—';
  const s = String(v);
  const d = new Date(/(?:[zZ]|[+-]\d\d:?\d\d)$/.test(s) ? s : s.replace(' ', 'T') + 'Z');
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('es-MX');
};

// Botones para llamar o escribir por WhatsApp al vendedor (números de 10 dígitos se toman como de México, +52)
function contactButtons(contact, cardName) {
  const digits = String(contact).replace(/\D/g, '');
  if (digits.length < 8) return '';
  const intl = digits.length === 10 ? `52${digits}` : digits;
  const msg = encodeURIComponent(`Hola, vi tu carta "${cardName}" en Macai TCG. ¿Sigue disponible?`);
  return `<div class="contact-btns">
    <a class="btn small" href="tel:+${intl}">📞 Llamar</a>
    <a class="btn small whatsapp" href="https://wa.me/${intl}?text=${msg}" target="_blank" rel="noopener">💬 WhatsApp</a>
  </div>`;
}

// Imagen que representa la carta en el catálogo: la oficial si existe, si no la primera foto real
const coverImg = (l) => safeImg(l.image_url) || safeImg(l.cover_photo);

// Comparación del precio del vendedor con el precio estimado de mercado
function marketCompare(price, market) {
  if (!market) return '';
  const diff = Math.round(((price - market) / market) * 100);
  if (Math.abs(diff) < 3) return '<span class="cmp eq">≈ precio de mercado</span>';
  return diff < 0
    ? `<span class="cmp low">${-diff}% bajo mercado</span>`
    : `<span class="cmp high">${diff}% sobre mercado</span>`;
}

// Reduce las fotos en el navegador antes de subirlas (máx. 1400 px, JPEG)
async function compressImage(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  return canvas.toDataURL('image/jpeg', 0.82);
}

// Llaves de organizador de los torneos creados sin cuenta en este navegador: { [id]: llave }
const tKeys = {
  all() { try { return JSON.parse(localStorage.getItem('macai-tkeys') || '{}'); } catch { return {}; } },
  get(id) { return this.all()[String(id)] || ''; },
  set(id, key) { const a = this.all(); a[String(id)] = key; try { localStorage.setItem('macai-tkeys', JSON.stringify(a)); } catch { /* sin almacenamiento */ } },
};
async function api(path, { method = 'GET', body } = {}) {
  const tid = /^\/api\/(?:tournaments\/([^/?]+)|users-search\?(?:.*&)?t=([^&]+))/.exec(path);
  const tkey = tid ? tKeys.get(tid[1] || tid[2]) : '';
  const res = await fetch(path, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(tkey ? { 'X-Tournament-Key': tkey } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  // Sin conexión, el service worker responde con la última copia guardada de los datos públicos
  if (res.headers.get('X-From-Cache') && !api.offlineWarned) { api.offlineWarned = true; setTimeout(() => toast('Sin conexión: mostrando los últimos datos guardados'), 300); }
  return data;
}

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 2500);
}

const go = (hash) => { location.hash = hash; };
const formData = (form) => Object.fromEntries(new FormData(form).entries());

// Abre un formulario de búsqueda de carta (vender / busco) ya con el juego y el nombre (enlaces desde la ficha de carta)
function prefillLookup(params) {
  const game = params.get('game'), q = params.get('name') || params.get('q');
  if (!game && !q) return;
  document.querySelector(`#gameTabs .tab[data-game="${game}"], #wGame .tab[data-game="${game}"]`)?.click();
  const input = document.querySelector('#app input[name="card_name"]');
  if (input && q) { input.value = q; document.querySelector('#lookup, #wLookup')?.click(); }
}

// Mi colección (Yu-Gi-Oh!): copias que tengo de cada carta, para saber qué me falta de un deck
const collection = {
  data: null,
  async all(force = false) {
    if (!currentUser) return {};
    if (!this.data || force) this.data = (await api('/api/collection').catch(() => ({ cards: {} }))).cards || {};
    return this.data;
  },
  async qty(id) { return (await this.all())[id]?.n || 0; },
  async add(card, delta) {
    const { n } = await api(`/api/collection/${encodeURIComponent(card.id)}`, { method: 'PUT', body: { delta, name: card.name, kind: card.kind } });
    const all = await this.all();
    if (n > 0) all[card.id] = { ...(all[card.id] || {}), n, name: card.name, kind: card.kind }; else delete all[card.id];
    toast(delta > 0 ? `Agregada a tu colección (${n})` : `Quedan ${n} en tu colección`);
    return n;
  },
};

// ---------- Navegación ----------

// Secciones principales: en computadora van en la barra superior; en celular, en la barra inferior
const GAMES_FAV = ['pokemon', 'yugioh', 'magic'];
// Guarda el juego favorito: lo usan el catálogo, la sección Competitivo y el buscador
function setFavGame(g) {
  localStorage.setItem('favGame', g);
  if (g === 'pokemon' || g === 'yugioh') localStorage.setItem('compGame', g);
  sessionStorage.setItem('favApplied', '1');
  renderNav();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-fav]'); if (!b) return;
  setFavGame(b.dataset.fav);
  toast(b.dataset.fav === 'all' ? 'Listo: verás cartas de todos los juegos' : `Listo: te mostraremos primero ${GAME_LABEL[b.dataset.fav]}`);
  if (location.hash.startsWith('#/perfil')) { b.parentElement.querySelectorAll('[data-fav]').forEach(x => x.classList.toggle('on', x === b)); return; }
  go(GAMES_FAV.includes(b.dataset.fav) ? `#/?game=${b.dataset.fav}` : '#/');
});
const SECTIONS_NAV = [
  { key: '', href: '#/', icon: '🛒', label: 'Mercado' },          // comprar, vender y la colección
  { key: 'competitivo', href: '#/competitivo', icon: '🏆', label: 'Meta' },   // lo que se juega (del juego elegido)
  { key: 'decks', href: '#/decks', icon: '📚', label: 'Decks' },             // armar y probar el deck
  { key: 'torneos', href: '#/torneos', icon: '⚔️', label: 'Torneos' },       // calendario, torneos de la app, partidas y ranking
];
// Juego para Competitivo y Torneos: se elige una vez en el encabezado (no en cada barra)
const curGame = () => localStorage.getItem('compGame') === 'yugioh' ? 'yugioh' : 'pokemon';
const GAME_SHORT = { pokemon: 'PKMN', yugioh: 'YGO' };
const gameChip = () => {
  const g = curGame();
  return `<div class="menu game-menu">
    <button type="button" class="game-btn g-${g}" data-menu aria-haspopup="true" aria-expanded="false" title="Juego de Competitivo y Torneos" aria-label="Juego: ${GAME_LABEL[g]}">
      <i class="gdot" aria-hidden="true"></i><span class="g-full">${GAME_LABEL[g]}</span><span class="g-short">${GAME_SHORT[g]}</span><span class="caret">▾</span></button>
    <div class="menu-pop right" role="menu">
      <div class="menu-head"><b>¿Qué juegas?</b><small>Cambia el meta, los decks y los torneos que ves</small></div>
      ${['pokemon', 'yugioh'].map(x => `<button type="button" role="menuitemradio" aria-checked="${x === g}" data-game="${x}" class="${x === g ? 'on' : ''}"><i class="gdot g-${x}" aria-hidden="true"></i><div><b>${GAME_LABEL[x]}</b></div></button>`).join('')}
    </div></div>`;
};
// Lleva la página actual a su equivalente del otro juego
function setGame(g) {
  if (g === curGame()) return;
  localStorage.setItem('compGame', g);
  if (['pokemon', 'yugioh'].includes(localStorage.getItem('favGame'))) localStorage.setItem('favGame', g);
  const h = location.hash;
  let to = null;
  if (/^#\/(competitivo\/proximos|competitivo\/yugioh\/eventos|liga)/.test(h)) to = g === 'yugioh' ? '#/competitivo/yugioh/eventos' : '#/competitivo/proximos';
  else if (/^#\/(decks$|decks\?|yugioh\/(decks|cartas|carta))/.test(h)) to = decksHref(g);
  else if (/^#\/(yugioh|pokemon)\/sets/.test(h)) to = g === 'yugioh' ? '#/yugioh/sets' : '#/pokemon/sets';
  else if (/^#\/(competitivo|yugioh\/(deck|sets))/.test(h)) to = g === 'yugioh' ? '#/competitivo/yugioh' : '#/competitivo';
  else if (h.startsWith('#/ranking')) to = `#/ranking?juego=${g}`;
  else if (/^#\/partidas\/nueva/.test(h)) to = `#/partidas/nueva?tipo=fisica&juego=${g}`;
  else if (/^#\/partidas/.test(h)) to = '#/partidas';
  renderNav();
  if (to && to !== h) go(to);
  else if (/^#\/(torneos|partidas)/.test(h)) router();   // la barra de Torneos depende del juego
}
function syncGameChip() {
  const b = document.querySelector('.game-btn');
  if (b && !b.classList.contains(`g-${curGame()}`)) renderNav();
}
const initials = (u) => {
  const [a = '', b = ''] = (u.first_name ? [u.first_name, u.last_name || ''] : String(u.display_name || u.username || '?').split(' '));
  return ((a[0] || '?') + (b[0] || '')).toUpperCase();
};
const sellMenu = (cls = '') => `
  <div class="menu ${cls}">
    <button type="button" class="btn primary small" data-menu aria-haspopup="true" aria-expanded="false">＋ Vender</button>
    <div class="menu-pop" role="menu">
      <a role="menuitem" href="#/vender"><span>🃏</span><div><b>Una carta</b><small>Pokémon, Yu-Gi-Oh! o Magic</small></div></a>
      <a role="menuitem" href="#/vender-accesorio"><span>🎒</span><div><b>Un accesorio</b><small>Micas, deck box, tapetes…</small></div></a>
      <a role="menuitem" href="#/busco/nueva"><span>🔎</span><div><b>Una carta que busco</b><small>Que la comunidad sepa qué necesitas</small></div></a>
    </div>
  </div>`;

const navSec = key => SECTIONS_NAV.find(s => s.key === key);
function renderNav() {
  const u = currentUser;
  const compHref = curGame() === 'yugioh' ? '#/competitivo/yugioh' : '#/competitivo';
  SECTIONS_NAV.find(s => s.key === 'competitivo').href = compHref;
  navSec('decks').href = decksHref();
  const link = s => `<a class="nav-link" data-sec="${s.key}" href="${s.href}">${s.label}</a>`;
  // Mercado sirve para los dos juegos; Meta, Decks y Torneos van juntos con el juego que los controla
  $nav.innerHTML = `
    <div class="nav-links">${link(navSec(''))}
      <div class="nav-game">${gameChip()}${['competitivo', 'decks', 'torneos'].map(k => link(navSec(k))).join('')}</div></div>
    <div class="nav-right">
      <span class="only-mobile">${gameChip()}</span>
      <button type="button" class="search-btn" id="gsBtn" aria-label="Buscar (Ctrl+K)" title="Buscar (Ctrl+K)">🔍<span class="only-desktop">Buscar</span><kbd class="only-desktop">Ctrl K</kbd></button>
      ${u ? `${sellMenu('only-desktop')}
        <div class="menu bell-menu">
          <button type="button" class="bell-btn" data-menu aria-haspopup="true" aria-expanded="false" aria-label="Avisos" id="bellBtn">🔔<span class="bell-n" hidden></span></button>
          <div class="menu-pop right notif-pop" role="menu" id="notifPop"><div class="notif-empty">Cargando…</div></div>
        </div>
        <div class="menu">
          <button type="button" class="account-btn" data-menu aria-haspopup="true" aria-expanded="false" aria-label="Mi cuenta">
            <span class="avatar">${esc(initials(u))}</span><span class="account-name">${esc(u.first_name || u.username)}</span><span class="caret">▾</span>
          </button>
          <div class="menu-pop right" role="menu">
            <div class="menu-head"><b>${esc(u.display_name)}</b><small>@${esc(u.username)}</small></div>
            <div class="menu-sec">Jugador</div>
            <a role="menuitem" href="${decksHref()}"><span>📚</span><div><b>Mis decks</b></div></a>
            <a role="menuitem" href="#/partidas"><span>📝</span><div><b>Mis partidas</b></div></a>
            <a role="menuitem" href="#/torneos"><span>⚔️</span><div><b>Mis torneos</b></div></a>
            <div class="menu-sec">Coleccionista</div>
            <a role="menuitem" href="#/coleccion"><span>📒</span><div><b>Mi colección</b></div></a>
            <a role="menuitem" href="#/mis-cartas"><span>🏷️</span><div><b>Mis publicaciones</b></div></a>
            <a role="menuitem" href="#/busco?ver=mias"><span>🔎</span><div><b>Mis búsquedas</b></div></a>
            <div class="menu-sec"></div>
            <a role="menuitem" href="#/perfil"><span>👤</span><div><b>Mi perfil</b></div></a>
            ${u.is_admin ? '<a role="menuitem" href="#/admin"><span>🛡️</span><div><b>Administración</b></div></a>' : ''}
            <button type="button" role="menuitem" id="logout"><span>🚪</span><div><b>Cerrar sesión</b></div></button>
          </div>
        </div>`
      : `<a class="btn small ghost" href="#/login">Entrar</a><a class="btn primary small" href="#/registro">Crear cuenta</a>`}
    </div>`;

  // Barra inferior (celular): secciones + botón central para vender
  const tab = (s) => `<a class="tab-item" data-sec="${s.key}" href="${s.href}"><span class="ti-icon">${s.icon}</span><span>${s.label}</span></a>`;
  document.getElementById('tabbar').innerHTML = `
    ${tab(navSec(''))}${tab(navSec('competitivo'))}
    <div class="menu up tab-sell">
      <button type="button" class="sell-fab" data-menu aria-haspopup="true" aria-expanded="false" aria-label="Vender"><span>＋</span></button>
      <div class="menu-pop" role="menu">
        <a role="menuitem" href="#/vender"><span>🃏</span><div><b>Vender una carta</b></div></a>
        <a role="menuitem" href="#/vender-accesorio"><span>🎒</span><div><b>Vender un accesorio</b></div></a>
        <a role="menuitem" href="#/busco"><span>🔎</span><div><b>Cartas que buscan</b></div></a>
        <a role="menuitem" href="#/busco/nueva"><span>📝</span><div><b>Publicar una carta que busco</b></div></a>
      </div>
    </div>
    ${tab(navSec('decks'))}${tab(navSec('torneos'))}`;

  document.querySelectorAll('[data-game]').forEach(b => b.addEventListener('click', () => { closeMenus(); setGame(b.dataset.game); }));
  document.getElementById('bellBtn')?.addEventListener('click', openNotifications);
  refreshBell(true);
  document.getElementById('logout')?.addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' });
    currentUser = null; renderNav(); refreshMatchBanner(); toast('Sesión cerrada'); go('#/');
  });
  markActiveNav();
}

// Avisos (alguien publicó una carta que busco, reseñas…): número de no leídos en la campana
let bellAt = 0;
async function refreshBell(force = false) {
  if (!currentUser || (!force && Date.now() - bellAt < 60e3)) return;
  bellAt = Date.now();
  const r = await api('/api/notifications').catch(() => null);
  const n = document.querySelector('.bell-n');
  if (r && n) { n.hidden = !r.unread; n.textContent = r.unread > 9 ? '9+' : r.unread; }
}
async function openNotifications() {
  const pop = document.getElementById('notifPop');
  const r = await api('/api/notifications').catch(() => ({ items: [] }));
  pop.innerHTML = r.items.length ? `<div class="menu-head"><b>Avisos</b></div>${r.items.slice(0, 20).map(x => `
    <a role="menuitem" href="${esc(x.href || '#/')}" class="notif ${r.unread && x === r.items[0] ? '' : ''}"><span>${{ want: '🔎', review: '⭐', match: '⚔️' }[x.kind] || '🔔'}</span>
      <div><b>${esc(x.text)}</b><small>${new Date(x.at).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}</small></div></a>`).join('')}`
    : '<div class="notif-empty">No tienes avisos. Publica en <a href="#/busco/nueva">Busco</a> las cartas que necesitas y te avisaremos cuando alguien las venda.</div>';
  if (r.unread) { api('/api/notifications/seen', { method: 'POST' }).catch(() => {}); document.querySelector('.bell-n').hidden = true; }
}

// Resalta la sección actual en las dos barras
function markActiveNav() {
  const h = location.hash.slice(2), first = h.split(/[/?]/)[0];
  const sec = /^coleccion\/armar/.test(h) ? 'decks' : ['carta', 'vendedor', 'accesorios', 'busco', 'coleccion', 'mis-cartas', 'vender', 'vender-accesorio'].includes(first) ? ''
    : ['torneo', 'torneos', 'partidas', 'ranking', 'liga'].includes(first) || /^competitivo\/(proximos|yugioh\/eventos)/.test(h) ? 'torneos'
    : ['decks', 'herramientas'].includes(first) || /^yugioh\/(decks|cartas|carta)/.test(h) ? 'decks'
    : ['yugioh', 'competitivo', 'pokemon'].includes(first) ? 'competitivo' : first;
  document.querySelectorAll('[data-sec]').forEach(a => a.classList.toggle('active', a.dataset.sec === sec));
}

// Menús desplegables (Vender, Mi cuenta): se abren con clic y se cierran al elegir, al tocar fuera o con Esc
function closeMenus(except) {
  document.querySelectorAll('.menu.open').forEach(m => {
    if (m === except) return;
    m.classList.remove('open'); m.querySelector('[data-menu]')?.setAttribute('aria-expanded', 'false');
  });
}
document.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-menu]');
  if (btn) {
    const menu = btn.closest('.menu');
    const open = !menu.classList.contains('open');
    closeMenus(menu);
    menu.classList.toggle('open', open); btn.setAttribute('aria-expanded', String(open));
    return;
  }
  if (e.target.closest('.menu-pop a, .menu-pop button') || !e.target.closest('.menu')) closeMenus();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenus(); });
// Buscador global: Ctrl/⌘+K en cualquier página, o "/" si no se está escribiendo en un campo
const openGlobalSearch = () => import('./feat/search.js').then(m => m.openSearch(featCtx())).catch(err => console.error(err));
document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
  if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing)) { e.preventDefault(); openGlobalSearch(); }
});
document.addEventListener('click', (e) => { if (e.target.closest('#gsBtn')) openGlobalSearch(); });
window.addEventListener('hashchange', () => { closeMenus(); markActiveNav(); });

function cardTile(l, { showSeller = true } = {}) {
  const img = coverImg(l);
  const acc = isAcc(l);
  const cat = ACC_CATEGORIES[l.category];
  return `
    <a class="card ${acc ? 'acc' : ''}" href="#/carta/${l.id}">
      <div class="card-img">${img ? `<img ${imgAttrs(img, 230, { sizes: '(max-width: 600px) 46vw, 230px' })} alt="${esc(l.card_name)}" loading="lazy" decoding="async">`
                                  : `<span class="placeholder">${acc ? cat?.icon || '✨' : '✦'}</span>`}
        ${l.photo_count ? `<span class="photo-badge" title="Fotos reales del vendedor">📷 ${l.photo_count}</span>` : ''}</div>
      <div class="card-body">
        <div class="tile-badges">${acc ? `<span class="badge acc-cat">${esc(cat?.label || 'Accesorio')}</span>` : `<span class="badge ${l.game}">${GAME_LABEL[l.game] || ''}</span>`}
             <span class="badge cond" title="${esc(acc ? condLabel(l) : CONDITIONS[l.condition])}">${esc(acc ? condLabel(l) : l.condition)}</span></div>
        <div class="card-name" title="${esc(l.card_name)}">${esc(l.card_name)}</div>
        <div class="card-meta one-line">${esc((acc ? [l.set_name || ACC_GAMES[l.game]] : [l.set_name, l.card_code]).filter(Boolean).join(' · ')) || '&nbsp;'}</div>
        <div class="card-foot">
          <span class="price">${money(l.price)}</span>
          ${l.quantity > 1 ? `<span class="qty-pill" title="Disponibles">×${l.quantity}</span>` : ''}
        </div>
        <div class="tile-market">${l.market_price_mxn ? marketCompare(l.price, l.market_price_mxn) : ""}</div>
        ${showSeller ? `<div class="tile-seller one-line">@${esc(l.username)}${l.location ? ' · 📍 ' + esc(l.location) : ''}</div>` : ''}
      </div>
    </a>`;
}

// ---------- Vistas ----------

// Filtros del catálogo que viajan en la dirección (#/?game=…&seller=…): búsqueda y orden quedan siempre a la vista,
// el resto vive en el panel "Filtros"
const CATALOG_FILTERS = ['game', 'set', 'seller', 'condition', 'min_price', 'max_price', 'photos'];

// Filtros activos como etiquetas que se pueden quitar ({ keys: parámetros que borra, label })
function activeFilters(f) {
  const out = [];
  if (f.game) out.push({ keys: ['game', 'set'], label: GAME_LABEL[f.game] || f.game });
  if (f.set) out.push({ keys: ['set'], label: `Expansión: ${f.set}` });
  if (f.seller) out.push({ keys: ['seller'], label: `Vendedor: @${f.seller}` });
  if (f.condition) out.push({ keys: ['condition'], label: `Estado: ${f.condition}` });
  if (f.min_price || f.max_price) {
    const fmt = v => money(Number(v)).replace(' MXN', '');
    out.push({ keys: ['min_price', 'max_price'], label: f.min_price && f.max_price ? `Precio: ${fmt(f.min_price)} – ${fmt(f.max_price)}`
      : f.min_price ? `Precio: desde ${fmt(f.min_price)}` : `Precio: hasta ${fmt(f.max_price)}` });
  }
  if (f.photos === '1') out.push({ keys: ['photos'], label: 'Con fotos reales' });
  return out;
}

// Panel "Filtros": juego, expansión, vendedor, estado, precio y fotos. En celular se abre como hoja inferior.
// Al cambiar de juego se vuelven a pedir las opciones (expansiones y vendedores de ese juego).
function setupFilterPanel(f, facets, update) {
  const btn = document.getElementById('filterBtn');
  const panel = document.getElementById('filterPanel');
  const st = { ...f };
  let fc = facets;
  let backdrop = null;

  const isPhone = () => matchMedia('(max-width: 760px)').matches;
  const open = (yes) => {
    panel.hidden = !yes;
    btn.setAttribute('aria-expanded', String(yes));
    document.body.classList.toggle('filters-open', yes && isPhone());
    if (yes && isPhone()) {
      // En celular la hoja va sobre todo (fuera del contenido de la página), con una capa oscura detrás
      backdrop ??= Object.assign(document.createElement('div'), { className: 'fp-backdrop' });
      backdrop.onclick = () => open(false);
      document.body.append(backdrop, panel);
    } else if (backdrop) { backdrop.remove(); backdrop = null; }
    if (yes) render();
  };
  const onKey = (e) => { if (e.key === 'Escape' && !panel.hidden) open(false); };
  document.addEventListener('keydown', onKey);
  // Al salir del catálogo se retira el panel aunque se haya movido fuera de la página
  window.addEventListener('hashchange', () => {
    document.removeEventListener('keydown', onKey);
    document.body.classList.remove('filters-open');
    backdrop?.remove();
    if (panel.parentElement === document.body) panel.remove();
  }, { once: true });

  function render() {
    const sets = [...fc.sets];
    if (st.set && !sets.some(s => s.name.toLowerCase() === st.set.toLowerCase())) sets.unshift({ name: st.set, count: 0 });
    const sellers = [...fc.sellers];
    if (st.seller && !sellers.some(s => s.username.toLowerCase() === st.seller.toLowerCase())) sellers.unshift({ username: st.seller, name: st.seller, count: 0 });
    const chip = (attr, val, label, on) => `<button type="button" class="chip ${on ? 'active' : ''}" data-${attr}="${esc(val)}">${label}</button>`;
    panel.innerHTML = `
      <div class="fp-head"><h3>Filtros</h3><button type="button" class="fp-close" aria-label="Cerrar filtros">✕</button></div>
      <div class="fp-grid">
        <div class="fp-field fp-wide"><label>Juego</label><div class="chips">
          ${[['', 'Todos'], ['pokemon', 'Pokémon'], ['yugioh', 'Yu-Gi-Oh!'], ['magic', 'Magic']].map(([v, t]) => chip('fp-game', v, t, st.game === v)).join('')}
        </div></div>
        <div class="fp-field"><label for="fpSet">Expansión</label>
          <select id="fpSet"><option value="">Todas las expansiones</option>
            ${sets.map(s => `<option value="${esc(s.name)}" ${st.set.toLowerCase() === s.name.toLowerCase() ? 'selected' : ''}>${esc(s.name)} (${s.count})</option>`).join('')}
          </select></div>
        <div class="fp-field"><label for="fpSeller">Vendedor</label>
          <select id="fpSeller"><option value="">Todos los vendedores</option>
            ${sellers.map(s => `<option value="${esc(s.username)}" ${st.seller.toLowerCase() === s.username.toLowerCase() ? 'selected' : ''}>${esc(s.name)} · @${esc(s.username)} (${s.count})</option>`).join('')}
          </select></div>
        <div class="fp-field fp-wide"><label>Estado de la carta</label><div class="chips">
          ${chip('fp-cond', '', 'Cualquiera', !st.condition)}
          ${Object.keys(CONDITIONS).map(c => { const n = fc.conditions.find(x => x.code === c)?.count || 0;
            return n || st.condition === c ? chip('fp-cond', c, `${c} <small>${n}</small>`, st.condition === c) : ''; }).join('')}
        </div></div>
        <div class="fp-field"><label>Precio (MXN)</label><div class="fp-range">
          <input id="fpMin" type="number" inputmode="decimal" min="0" placeholder="${fc.price ? `Desde ${fc.price.min}` : 'Mínimo'}" value="${esc(st.min_price)}">
          <span>—</span>
          <input id="fpMax" type="number" inputmode="decimal" min="0" placeholder="${fc.price ? `Hasta ${fc.price.max}` : 'Máximo'}" value="${esc(st.max_price)}">
        </div></div>
        <div class="fp-field"><label>Fotos</label>
          <label class="fp-check"><input id="fpPhotos" type="checkbox" ${st.photos === '1' ? 'checked' : ''}> Solo con fotos reales${fc.with_photos != null ? ` <small>(${fc.with_photos})</small>` : ''}</label></div>
      </div>
      <div class="fp-actions">
        <button type="button" class="btn" id="fpClear">Limpiar</button>
        <button type="button" class="btn primary" id="fpApply">Ver resultados</button>
      </div>`;

    const read = () => {
      st.set = panel.querySelector('#fpSet').value;
      st.seller = panel.querySelector('#fpSeller').value;
      st.min_price = panel.querySelector('#fpMin').value;
      st.max_price = panel.querySelector('#fpMax').value;
      st.photos = panel.querySelector('#fpPhotos').checked ? '1' : '';
    };
    panel.querySelector('.fp-close').addEventListener('click', () => open(false));
    panel.querySelectorAll('[data-fp-game]').forEach(b => b.addEventListener('click', async () => {
      read();
      st.game = b.dataset.fpGame;
      fc = await api(`/api/listings/facets?${new URLSearchParams({ game: st.game })}`).catch(() => fc);
      // La expansión o el vendedor elegidos pueden no existir en el otro juego
      if (st.set && !fc.sets.some(s => s.name.toLowerCase() === st.set.toLowerCase())) st.set = '';
      if (st.seller && !fc.sellers.some(s => s.username.toLowerCase() === st.seller.toLowerCase())) st.seller = '';
      render();
    }));
    panel.querySelectorAll('[data-fp-cond]').forEach(b => b.addEventListener('click', () => { read(); st.condition = b.dataset.fpCond; render(); }));
    panel.querySelector('#fpClear').addEventListener('click', () => update(Object.fromEntries(CATALOG_FILTERS.map(k => [k, '']))));
    panel.querySelector('#fpApply').addEventListener('click', () => {
      read();
      if (st.min_price && st.max_price && Number(st.min_price) > Number(st.max_price)) [st.min_price, st.max_price] = [st.max_price, st.min_price];
      update(Object.fromEntries(CATALOG_FILTERS.map(k => [k, st[k] || ''])));
    });
  }

  btn.addEventListener('click', () => open(panel.hidden));
}

async function viewCatalog(params) {
  // "¿Qué juegas?": la primera vez en la sesión, el catálogo abre filtrado en el juego favorito
  const fav = localStorage.getItem('favGame') || '';
  if (GAMES_FAV.includes(fav) && ![...params.keys()].length && !sessionStorage.getItem('favApplied')) {
    sessionStorage.setItem('favApplied', '1');
    return go(`#/?game=${fav}`);
  }
  const f = Object.fromEntries(['q', 'sort', ...CATALOG_FILTERS].map(k => [k, params.get(k) || '']));
  const { game, q, sort } = f;

  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v));
  // Las cifras del mercado (cartas en venta y vendedores) solo las ven los administradores
  const isAdminUser = !!currentUser?.is_admin;
  const [{ listings }, stats, facets] = await Promise.all([
    api(`/api/listings?${qs}`), isAdminUser ? api('/api/stats').catch(() => null) : null,
    api(`/api/listings/facets?${new URLSearchParams({ game })}`).catch(() => ({ sets: [], sellers: [], conditions: [] })),
  ]);
  const g = Object.fromEntries((stats?.byGame || []).map(r => [r.game, r]));
  const pk = g.pokemon?.cards ?? 0, yg = g.yugioh?.cards ?? 0, mg = g.magic?.cards ?? 0;

  // Hasta tres cartas reales flotando en la portada (o dorsos decorativos si aún no hay)
  const showcase = listings.filter(coverImg).slice(0, 3);
  const floaters = [0, 1, 2].map(i => showcase[i]
    ? `<a class="floater f${i}" href="#/carta/${showcase[i].id}"><img ${imgAttrs(coverImg(showcase[i]), 160)} alt="${esc(showcase[i].card_name)}" decoding="async"></a>`
    : `<div class="floater f${i} back"><span>✦</span></div>`).join('');

  // Con sesión iniciada la portada es más baja y muestra accesos rápidos; sin sesión, la portada completa
  const u = currentUser;
  $app.innerHTML = `
    ${mercadoNav('cartas')}
    <section class="scene ${u ? 'compact' : ''}">
      ${sceneSVG()}
      <div class="scene-content">
        <div class="hero-copy">
          ${u ? `
          <span class="kicker">✦ Hola, ${esc(u.first_name || u.username)} ✦</span>
          <h1>¿Qué carta buscas <span class="grad">hoy?</span></h1>
          <div class="hero-games">${[['pokemon', 'Pokémon'], ['yugioh', 'Yu-Gi-Oh!'], ['magic', 'Magic']].map(([g, t]) => `<a class="hg ${g}" href="#/?game=${g}">${t}</a>`).join('<span>✦</span>')}</div>
          <div class="quick-actions">
            <a class="qa" href="#/vender"><span>🃏</span>Vender carta</a>
            <a class="qa" href="#/decks/nuevo"><span>📚</span>Armar deck</a>
            <a class="qa" href="#/busco"><span>🔎</span>Busco cartas</a>
            <a class="qa" href="#/mis-cartas"><span>🏷️</span>Mis ventas</a>
            <a class="qa" href="#/torneos/nuevo"><span>⚔️</span>Crear torneo</a>
          </div>` : `
          <span class="kicker">✦ Pokémon · Yu-Gi-Oh! · Magic ✦</span>
          <h1>Cada carta tiene una historia.<br><span class="grad">Encuentra la tuya.</span></h1>
          <div class="hero-games">${[['pokemon', 'Pokémon'], ['yugioh', 'Yu-Gi-Oh!'], ['magic', 'Magic']].map(([g, t]) => `<a class="hg ${g}" href="#/?game=${g}">${t}</a>`).join('<span>✦</span>')}</div>
          <p>El mercado donde los coleccionistas del reino intercambian sus tesoros. Fotos reales, precios de referencia y vendedores de tu zona.</p>
          <div class="hero-cta">
            <a class="btn primary big" href="#catalogo" id="exploreBtn">Explorar cartas</a>
            <a class="btn ghost big" href="#/registro">Crear cuenta gratis</a>
          </div>`}
          ${stats ? `
          <div class="stats admin-only" title="Solo los administradores ven estas cifras">
            <div class="stat"><b>${pk}</b><span>cartas Pokémon</span></div>
            <div class="stat"><b>${yg}</b><span>cartas Yu-Gi-Oh!</span></div>
            <div class="stat"><b>${mg}</b><span>cartas Magic</span></div>
            <div class="stat"><b>${stats.sellers}</b><span>vendedores</span></div>
          </div>` : ''}
        </div>
        <div class="floaters" aria-hidden="true">${floaters}</div>
      </div>
    </section>
    ${fav ? '' : `<div class="fav-ask panel" id="favAsk"><b>¿Qué juegas?</b><span class="muted">Así te mostramos primero lo tuyo (puedes cambiarlo en tu perfil).</span>
      <div class="fav-opts">${[['pokemon', 'Pokémon'], ['yugioh', 'Yu-Gi-Oh!'], ['magic', 'Magic'], ['all', 'De todo']].map(([g, t]) => `<button type="button" class="chip" data-fav="${g}">${t}</button>`).join('')}</div></div>`}
    <div class="section-head" id="catalogo">
      <h2>Cartas en circulación</h2>
      <span class="muted">${listings.length} ${listings.length === 1 ? 'resultado' : 'resultados'}</span>
    </div>
    <div class="catalog-bar">
      <form class="filters cat-filters" id="filters">
        <input name="q" type="search" placeholder="Buscar por nombre, expansión o código…" value="${esc(q)}">
        <select name="sort" aria-label="Ordenar">
          ${[['', 'Más recientes'], ['price_asc', 'Precio: menor a mayor'], ['price_desc', 'Precio: mayor a menor'], ['name', 'Nombre A-Z']]
            .map(([v, t]) => `<option value="${v}" ${sort === v ? 'selected' : ''}>${t}</option>`).join('')}
        </select>
        <button type="button" class="btn filter-btn" id="filterBtn" aria-expanded="false" aria-controls="filterPanel">
          ${iconSVG('sliders')} Filtros${activeFilters(f).length ? ` <span class="filter-count">${activeFilters(f).length}</span>` : ''}
        </button>
      </form>
      ${activeFilters(f).length ? `<div class="filter-chips">
        ${activeFilters(f).map(a => `<button type="button" class="chip on" data-clear="${a.keys.join(',')}" title="Quitar filtro">${esc(a.label)} <span aria-hidden="true">✕</span></button>`).join('')}
        <button type="button" class="link-btn" data-clear="${CATALOG_FILTERS.join(',')}">Limpiar todo</button>
      </div>` : ''}
    </div>
    <div class="filter-panel" id="filterPanel" role="dialog" aria-label="Filtros" hidden></div>
    ${listings.length
      ? `<div class="grid">${listings.map(l => cardTile(l)).join('')}</div>`
      : `<div class="empty">No hay cartas que coincidan.${currentUser ? ' <a href="#/vender">¡Publica la primera!</a>'
                                                                     : ' <a href="#/registro">Crea una cuenta</a> para vender.'}</div>`}
  `;

  const update = (patch) => {
    const next = new URLSearchParams({ ...f, ...formData(document.getElementById('filters')), ...patch });
    for (const [k, v] of [...next]) if (!v) next.delete(k);
    go(`#/?${next}`);
  };
  const form = document.getElementById('filters');
  form.addEventListener('submit', e => { e.preventDefault(); update({}); });
  form.sort.addEventListener('change', () => update({}));
  form.q.addEventListener('search', () => update({})); // al pulsar la X de limpiar
  // Quitar un filtro (o todos) desde las etiquetas
  $app.querySelectorAll('[data-clear]').forEach(b => b.addEventListener('click', () =>
    update(Object.fromEntries(b.dataset.clear.split(',').map(k => [k, ''])))));
  setupFilterPanel(f, facets, update);
  document.getElementById('exploreBtn')?.addEventListener('click', e => {
    e.preventDefault(); document.getElementById('catalogo').scrollIntoView({ behavior: 'smooth' });
  });
}

// Tienda de accesorios: micas, deck box, tapetes, carpetas… (filtros por categoría, juego, búsqueda y orden)
async function viewAccessories(params) {
  const category = params.get('category') || '';
  const game = params.get('game') || '';
  const q = params.get('q') || '';
  const sort = params.get('sort') || '';
  const { listings } = await api(`/api/listings?${new URLSearchParams({ kind: 'accessory', category, game, q, sort })}`);

  $app.innerHTML = `
    ${mercadoNav('accesorios')}
    <div class="acc-hero">
      <div>
        <span class="kicker">🎒 Accesorios TCG</span>
        <h1>La armería del coleccionista</h1>
        <p class="muted">Micas, deck boxes, tapetes, carpetas y todo lo que protege tus cartas. Compra y vende con otros jugadores de tu zona.</p>
      </div>
      <a class="btn primary" href="${currentUser ? '#/vender-accesorio' : '#/registro'}">${currentUser ? '+ Vender accesorio' : 'Crea tu cuenta para vender'}</a>
    </div>
    <div class="chips scroll" id="accCats">
      <button class="chip ${!category ? 'active' : ''}" data-cat="">Todos</button>
      ${Object.entries(ACC_CATEGORIES).map(([k, c]) => `<button class="chip ${category === k ? 'active' : ''}" data-cat="${k}">${c.icon} ${c.label}</button>`).join('')}
    </div>
    <div class="section-head">
      <div class="tabs">
        ${[['', 'Todos'], ['pokemon', 'Pokémon'], ['yugioh', 'Yu-Gi-Oh!'], ['magic', 'Magic'], ['any', 'Universal']].map(([v, t]) =>
          `<button class="tab ${game === v ? 'active' : ''}" data-game="${v}">${t}</button>`).join('')}
      </div>
      <span class="muted">${listings.length} ${listings.length === 1 ? 'accesorio' : 'accesorios'}</span>
    </div>
    <form class="filters acc-filters" id="filters">
      <input name="q" type="search" placeholder="Buscar por nombre o marca…" value="${esc(q)}">
      <select name="sort">
        ${[['', 'Más recientes'], ['price_asc', 'Precio: menor a mayor'], ['price_desc', 'Precio: mayor a menor'], ['name', 'Nombre A-Z']]
          .map(([v, t]) => `<option value="${v}" ${sort === v ? 'selected' : ''}>${t}</option>`).join('')}
      </select>
    </form>
    ${listings.length
      ? `<div class="grid">${listings.map(l => cardTile(l)).join('')}</div>`
      : `<div class="empty">Todavía no hay accesorios${category ? ` en ${esc(ACC_CATEGORIES[category]?.label || '')}` : ''}.${currentUser
          ? ' <a href="#/vender-accesorio">¡Publica el primero!</a>' : ' <a href="#/registro">Crea una cuenta</a> para vender.'}</div>`}`;

  const update = (patch) => {
    const next = new URLSearchParams({ category, game, ...formData(document.getElementById('filters')), ...patch });
    for (const [k, v] of [...next]) if (!v) next.delete(k);
    go(`#/accesorios${next.toString() ? `?${next}` : ''}`);
  };
  $app.querySelectorAll('#accCats .chip').forEach(b => b.addEventListener('click', () => update({ category: b.dataset.cat })));
  $app.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => update({ game: b.dataset.game })));
  const form = document.getElementById('filters');
  form.addEventListener('submit', e => { e.preventDefault(); update({}); });
  form.sort.addEventListener('change', () => update({}));
  form.q.addEventListener('search', () => update({}));
}

async function viewListing(id) {
  const { listing: l } = await api(`/api/listings/${id}`);
  const mine = currentUser?.id === l.user_id;
  // Galería: primero las fotos reales del vendedor, al final la imagen oficial como referencia
  const gallery = [
    ...l.photos.map((p, i) => ({ url: p.url, label: `Foto real ${i + 1} de ${l.photos.length}`, real: true })),
    ...(safeImg(l.image_url) ? [{ url: l.image_url, label: 'Imagen oficial de referencia', real: false }] : []),
  ];
  const first = gallery[0];
  const acc = isAcc(l);
  const cat = ACC_CATEGORIES[l.category];
  $app.innerHTML = `
    <p>${acc ? '<a href="#/accesorios">← Volver a accesorios</a>' : '<a href="#/">← Volver al catálogo</a>'}</p>
    <div class="detail ${acc ? 'acc' : ''}">
      <div>
        <div class="gallery-main">
          ${first ? `<img id="mainImg" src="${esc(first.url)}" alt="${esc(l.card_name)}">` : `<span class="placeholder">${acc ? cat?.icon || '✨' : '✦'}</span>`}
          ${first ? `<span class="gallery-label ${first.real ? 'real' : ''}" id="mainLabel">${esc(first.label)}</span>
                     <span class="zoom-hint" aria-hidden="true">🔍 Ampliar</span>` : ''}
        </div>
        ${gallery.length > 1 ? `<div class="thumbs">${gallery.map((g, i) => `
          <button type="button" class="thumb ${i === 0 ? 'active' : ''}" data-i="${i}" title="${esc(g.label)}">
            <img src="${esc(g.url)}" alt="" loading="lazy"><span>${g.real ? '📷' : 'Oficial'}</span>
          </button>`).join('')}</div>` : ''}
        ${l.photos.length ? `<p class="card-meta">📷 ${l.photos.length} foto(s) real(es) subidas por el vendedor.</p>`
          : acc ? '<p class="card-meta">El vendedor no subió fotos (son opcionales en accesorios de bajo valor); pídeselas si las necesitas.</p>'
          : '<p class="card-meta">Sin fotos reales: en cartas de bajo valor son opcionales. La imagen es la oficial de referencia; pide fotos al vendedor si las necesitas.</p>'}
      </div>
      <div>
        ${acc ? `<span class="badge acc-cat">${cat?.icon || ''} ${esc(cat?.label || 'Accesorio')}</span>` : ''}
        <span class="badge ${l.game}">${GAME_LABEL[l.game] || ''}</span>
        ${l.status === 'sold' ? `<span class="badge sold">${acc ? 'Vendido' : 'Vendida'}</span>` : ''}
        <h1>${esc(l.card_name)}</h1>
        <div class="price" style="font-size:1.8rem">${money(l.price)}</div>
        ${l.market_price_mxn ? `
          <div class="market-box">
            <div><span class="muted">Precio estimado de mercado</span> <b>${money(l.market_price_mxn)}</b> ${marketCompare(l.price, l.market_price_mxn)}</div>
            <div class="card-meta">${esc(l.market_source)}: ${usd(l.market_price_usd)} (consultado el ${new Date(l.market_updated).toLocaleDateString('es-MX')}),
              convertido con ${fxNote(l.fx)}. Es una referencia, no un precio garantizado.</div>
          </div>` : ''}
        <dl class="specs">${acc ? `
          <dt>Categoría</dt><dd>${esc(cat?.label || '—')}</dd>
          <dt>Marca</dt><dd>${esc(l.set_name) || '—'}</dd>
          <dt>Para</dt><dd>${esc(ACC_GAMES[l.game] || '—')}</dd>
          <dt>Estado</dt><dd>${esc(condLabel(l))}</dd>` : `
          <dt>Expansión</dt><dd>${esc(l.set_name) || '—'}</dd>
          <dt>Código</dt><dd>${esc(l.card_code) || '—'}</dd>
          <dt>Rareza</dt><dd>${esc(l.rarity) || '—'}</dd>
          <dt>Estado</dt><dd>${esc(l.condition)} — ${esc(CONDITIONS[l.condition])}</dd>
          <dt>Idioma</dt><dd>${esc(l.language)}</dd>`}
          <dt>Disponibles</dt><dd>${l.quantity}</dd>
          <dt>Publicada</dt><dd>${fmtDay(l.created_at)}</dd>
        </dl>
        ${l.notes ? `<p>${esc(l.notes).replace(/\n/g, '<br>')}</p>` : ''}
        <div class="panel seller-box">
          <div class="muted">Vendedor</div>
          <div><a href="#/vendedor/${encodeURIComponent(l.username)}"><b>${esc(l.display_name)}</b> @${esc(l.username)}</a></div>
          ${l.location ? `<div class="muted">📍 ${esc(l.location)}</div>` : ''}
          ${l.contact ? `<div>Contacto: ${esc(l.contact)}</div>${contactButtons(l.contact, l.card_name)}` : '<div class="muted">El vendedor no ha dejado un contacto.</div>'}
        </div>
        ${!mine && l.status !== 'sold' && contactButtons(l.contact || '', l.card_name) ? `
          <div class="buy-bar">
            <div><span class="price">${money(l.price)}</span><small>${esc(l.display_name || '@' + l.username)}</small></div>
            ${contactButtons(l.contact, l.card_name).replace('<div class="contact-btns">', '<div class="contact-btns compact">')}
          </div>` : ''}
        ${mine ? `<p style="margin-top:1rem"><a class="btn" href="#/editar/${l.id}">Editar mi publicación</a></p>`
          : currentUser?.is_admin ? `
          <div class="admin-note" style="margin-top:1rem">🛡 Administración
            ${l.seller_blocked ? '<span class="badge sold">Cuenta suspendida: no se ve en el catálogo</span>' : ''}
            <div class="t-actions" style="margin-top:.5rem">
              <a class="btn small" href="#/editar/${l.id}">Editar</a>
              <button class="btn small" id="admToggle">${l.status === 'sold' ? 'Reactivar' : 'Marcar vendida'}</button>
              <button class="btn small danger" id="admDelete">Borrar</button>
            </div>
          </div>` : ''}
      </div>
    </div>`;

  let current = 0;
  const show = (i) => {
    current = i;
    const g = gallery[i];
    document.getElementById('mainImg').src = g.url;
    const label = document.getElementById('mainLabel');
    label.textContent = g.label; label.classList.toggle('real', g.real);
    $app.querySelectorAll('.thumb').forEach(x => x.classList.toggle('active', Number(x.dataset.i) === i));
  };
  $app.querySelectorAll('.thumb').forEach(b => b.addEventListener('click', () => show(Number(b.dataset.i))));
  // Tocar la foto la abre a pantalla completa (con zoom); al cerrar, la galería queda en la última foto vista
  document.querySelector('.gallery-main')?.addEventListener('click', () => {
    if (gallery.length) openLightbox(gallery, current, show);
  });
  document.getElementById('admToggle')?.addEventListener('click', async () => {
    await api(`/api/listings/${l.id}/status`, { method: 'PATCH', body: { status: l.status === 'sold' ? 'available' : 'sold' } });
    toast('Publicación actualizada'); viewListing(l.id);
  });
  document.getElementById('admDelete')?.addEventListener('click', async () => {
    if (!confirm(`¿Borrar la publicación "${l.card_name}" de @${l.username}? No se puede deshacer.`)) return;
    await api(`/api/listings/${l.id}`, { method: 'DELETE' });
    toast('Publicación borrada'); go('#/admin?tab=listings');
  });
}

// ---------- Visor de fotos a pantalla completa ----------
// items: [{ url, label, real }]. Tocar/clic = acercar ahí (o alejar); arrastrar = mover la foto ampliada;
// rueda del ratón o pellizco = zoom; deslizar o flechas = foto anterior/siguiente; Esc, ✕ o fondo = cerrar.
function openLightbox(items, startIndex = 0, onChange = () => {}) {
  let i = startIndex, scale = 1, tx = 0, ty = 0;
  const MAX = 4;
  const box = document.createElement('div');
  box.className = 'lightbox';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.innerHTML = `
    <div class="lb-stage"><img class="lb-img" alt="" draggable="false"></div>
    <button type="button" class="lb-btn lb-close" aria-label="Cerrar">✕</button>
    ${items.length > 1 ? `<button type="button" class="lb-btn lb-prev" aria-label="Foto anterior">‹</button>
                          <button type="button" class="lb-btn lb-next" aria-label="Foto siguiente">›</button>` : ''}
    <div class="lb-caption"><span class="lb-label"></span><span class="lb-count"></span>
      <span class="lb-tip">Toca para acercar · arrastra para mover</span></div>`;
  document.body.appendChild(box);
  document.body.classList.add('lb-open');
  const img = box.querySelector('.lb-img'), stage = box.querySelector('.lb-stage');

  const apply = (animate = true) => {
    img.style.transition = animate ? 'transform .25s ease' : 'none';
    img.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
    box.classList.toggle('zoomed', scale > 1);
  };
  // Evita que la foto ampliada se salga de la pantalla al moverla
  const clamp = () => {
    const w = img.offsetWidth * scale, h = img.offsetHeight * scale;
    const mx = Math.max(0, (w - stage.clientWidth) / 2), my = Math.max(0, (h - stage.clientHeight) / 2);
    tx = Math.min(mx, Math.max(-mx, tx)); ty = Math.min(my, Math.max(-my, ty));
  };
  // Zoom manteniendo fijo el punto (cx, cy) de la pantalla
  const zoomAt = (next, cx, cy, animate = true) => {
    next = Math.min(MAX, Math.max(1, next));
    const r = stage.getBoundingClientRect();
    const px = cx - (r.left + r.width / 2), py = cy - (r.top + r.height / 2);
    tx = px - (px - tx) * (next / scale); ty = py - (py - ty) * (next / scale);
    scale = next;
    if (scale === 1) { tx = 0; ty = 0; }
    clamp(); apply(animate);
  };
  const go = (n) => {
    if (items.length < 2) return;
    i = (n + items.length) % items.length;
    scale = 1; tx = 0; ty = 0;
    render(); onChange(i);
  };
  const render = () => {
    const it = items[i];
    img.src = it.url; img.alt = it.label;
    box.querySelector('.lb-label').textContent = it.label;
    box.querySelector('.lb-label').classList.toggle('real', !!it.real);
    box.querySelector('.lb-count').textContent = items.length > 1 ? `${i + 1} / ${items.length}` : '';
    apply(false);
  };
  const close = () => {
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('hashchange', close);
    document.body.classList.remove('lb-open');
    box.remove();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowLeft') go(i - 1);
    else if (e.key === 'ArrowRight') go(i + 1);
  };
  document.addEventListener('keydown', onKey);
  window.addEventListener('hashchange', close);
  box.querySelector('.lb-close').addEventListener('click', close);
  box.querySelector('.lb-prev')?.addEventListener('click', () => go(i - 1));
  box.querySelector('.lb-next')?.addEventListener('click', () => go(i + 1));

  // Gestos con punteros (ratón, dedo o lápiz): toque, arrastre, deslizar y pellizco
  const pts = new Map();
  let start = null, pinch = null, moved = false;
  stage.addEventListener('pointerdown', (e) => {
    try { stage.setPointerCapture(e.pointerId); } catch { /* sin captura el gesto sigue funcionando */ }
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved = false;
    if (pts.size === 1) start = { x: e.clientX, y: e.clientY, tx, ty, t: Date.now() };
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), scale };
    }
  });
  stage.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pts.size === 2) {
      const [a, b] = [...pts.values()];
      moved = true;
      zoomAt(pinch.scale * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2, false);
      return;
    }
    if (!start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    if (Math.hypot(dx, dy) > 6) moved = true;
    if (scale > 1) { tx = start.tx + dx; ty = start.ty + dy; clamp(); apply(false); }
  });
  const end = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (pts.size < 2) pinch = null;
    if (pts.size > 0 || !start) return;
    const dx = e.clientX - start.x, dy = e.clientY - start.y;
    const s = start; start = null;
    if (e.type === 'pointercancel') return;
    if (!moved) {
      // Toque sin moverse: sobre la foto acerca/aleja; fuera de la foto (sin zoom) cierra
      // (con la captura del puntero el evento llega al escenario, así que se mira si el punto cae sobre la foto)
      // (se calcula con el zoom actual, no con getBoundingClientRect, que durante la animación aún da el tamaño anterior)
      const sr = stage.getBoundingClientRect();
      const halfW = img.offsetWidth * scale / 2, halfH = img.offsetHeight * scale / 2;
      const cx = sr.left + sr.width / 2 + tx, cy = sr.top + sr.height / 2 + ty;
      const onImg = Math.abs(e.clientX - cx) <= halfW && Math.abs(e.clientY - cy) <= halfH;
      if (onImg) zoomAt(scale > 1 ? 1 : 2.5, e.clientX, e.clientY);
      else if (scale > 1) zoomAt(1, e.clientX, e.clientY);
      else close();
    } else if (scale === 1 && Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) && Date.now() - s.t < 600) {
      go(dx < 0 ? i + 1 : i - 1);   // deslizar sin zoom: cambiar de foto
    }
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    zoomAt(scale * (e.deltaY < 0 ? 1.25 : 0.8), e.clientX, e.clientY, false);
  }, { passive: false });

  render();
  box.querySelector('.lb-close').focus();
}

async function viewSeller(username) {
  const { user, listings, decks } = await api(`/api/users/${encodeURIComponent(username)}`);
  $app.innerHTML = `
    <p><a href="#/">← Volver al catálogo</a></p>
    <h1>${esc(user.display_name)} <span class="muted">@${esc(user.username)}</span></h1>
    <p class="muted">${user.location ? '📍 ' + esc(user.location) + ' · ' : ''}Miembro desde ${fmtDay(user.created_at)}
      ${user.contact ? ' · Contacto: ' + esc(user.contact) : ''}</p>
    <h2>${listings.length} carta(s) a la venta</h2>
    ${listings.length ? `<div class="grid">${listings.map(l => cardTile(l, { showSeller: false })).join('')}</div>`
                      : '<div class="empty">Este usuario no tiene cartas a la venta.</div>'}
    ${decks?.length ? `<h2 style="margin-top:2rem">Decks públicos</h2><div class="deck-grid">${decks.map(deckTile).join('')}</div>` : ''}
    <div id="profileExtras" style="margin-top:2rem"></div>`;
  import('./feat/players.js').then(m => m.mountProfileExtras(featCtx(), user, document.getElementById('profileExtras'))).catch(err => console.error(err));
}

// Campos de perfil obligatorios (registro y "Mi perfil"): nombre, apellidos, zona y teléfono
function profileFields(u) {
  // Cuentas antiguas solo tienen el nombre completo: se reparte entre los dos campos
  const [first = '', ...rest] = (u.first_name ? [] : (u.display_name || '').split(' '));
  const firstName = u.first_name || first;
  const lastName = u.last_name || rest.join(' ');
  return `
    <div class="row">
      <div class="field"><label>Nombre</label>
        <input name="first_name" required minlength="2" maxlength="40" autocomplete="given-name" value="${esc(firstName)}" placeholder="ej. Ash"></div>
      <div class="field"><label>Apellidos</label>
        <input name="last_name" required minlength="2" maxlength="60" autocomplete="family-name" value="${esc(lastName)}" placeholder="ej. Ketchum"></div>
    </div>
    <div class="row">
      <div class="field"><label>Ciudad / zona</label>
        <input name="location" required minlength="2" maxlength="80" value="${esc(u.location)}" placeholder="ej. Ciudad de México"></div>
      <div class="field"><label>Contacto</label>
        <input name="contact" type="tel" required maxlength="30" autocomplete="tel" inputmode="tel"
               pattern="\\+?[0-9\\s\\(\\)\\.\\-]{8,25}" title="Número de teléfono: 8 a 15 dígitos, puede empezar con +"
               value="${esc(u.contact)}" placeholder="Número de teléfono"></div>
    </div>`;
}

function viewRegister() {
  $app.innerHTML = `
    <div class="panel auth">
      <h1>Crear cuenta</h1>
      <p class="muted">Regístrate para publicar las cartas que vendes.</p>
      <form id="f">
        <div class="field"><label>Usuario</label><input name="username" required minlength="3" maxlength="30" pattern="[A-Za-z0-9_]+" autocomplete="username" placeholder="ej. ash_ketchum"></div>
        ${profileFields({})}
        <div class="field"><label>Correo electrónico</label><input name="email" type="email" required autocomplete="email"></div>
        <div class="field"><label>Contraseña (mín. 8 caracteres)</label><input name="password" type="password" required minlength="8" autocomplete="new-password"></div>
        <div class="error" id="err"></div>
        <button class="btn primary" style="width:100%">Crear cuenta</button>
      </form>
      <p class="muted">¿Ya tienes cuenta? <a href="#/login">Inicia sesión</a></p>
    </div>`;
  bindAuthForm('/api/auth/register', '¡Cuenta creada! Bienvenido/a');
}

function viewLogin() {
  $app.innerHTML = `
    <div class="panel auth">
      <h1>Iniciar sesión</h1>
      <form id="f">
        <div class="field"><label>Usuario o correo</label><input name="login" required autocomplete="username"></div>
        <div class="field"><label>Contraseña</label><input name="password" type="password" required autocomplete="current-password"></div>
        <div class="error" id="err"></div>
        <button class="btn primary" style="width:100%">Entrar</button>
      </form>
      <p class="muted">¿No tienes cuenta? <a href="#/registro">Créala aquí</a></p>
    </div>`;
  bindAuthForm('/api/auth/login', 'Sesión iniciada');
}

function bindAuthForm(endpoint, okMsg) {
  const f = document.getElementById('f');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = f.querySelector('button'); btn.disabled = true;
    try {
      const { user } = await api(endpoint, { method: 'POST', body: formData(f) });
      currentUser = user; renderNav(); toast(okMsg); go('#/mis-cartas');
    } catch (err) {
      document.getElementById('err').textContent = err.message;
    } finally { btn.disabled = false; }
  });
}

async function viewMine(params = new URLSearchParams()) {
  if (!requireLogin()) return;
  const { listings: all } = await api('/api/listings/mine');
  // Filtro por estado de venta (pestañas con conteo)
  const show = ['available', 'sold'].includes(params.get('estado')) ? params.get('estado') : '';
  const listings = show ? all.filter(l => l.status === show) : all;
  const nAvail = all.filter(l => l.status !== 'sold').length, nSold = all.length - nAvail;
  const stTab = (v, t, n) => `<a class="tab ${show === v ? 'active' : ''}" href="#/mis-cartas${v ? '?estado=' + v : ''}">${t} <span class="tab-n">${n}</span></a>`;
  $app.innerHTML = `
    <div class="page-head">
      <div><h1>Mis publicaciones</h1><p class="muted">Administra las cartas y accesorios que tienes a la venta.</p></div>
      <div class="t-actions"><a class="btn" href="#/vender-accesorio">+ Vender accesorio</a><a class="btn primary" href="#/vender">+ Vender carta</a></div>
    </div>
    ${all.length ? `<div class="tabs status-tabs">${stTab('', 'Todas', all.length)}${stTab('available', 'Disponibles', nAvail)}${stTab('sold', 'Vendidas', nSold)}</div>` : ''}
    ${listings.length ? `
      <div class="panel" style="overflow-x:auto">
        <table class="mine">
          <thead><tr><th></th><th>Publicación</th><th>Juego</th><th>Estado</th><th>Precio</th><th>Cant.</th><th>Venta</th><th></th></tr></thead>
          <tbody>${listings.map(l => `
            <tr>
              <td>${coverImg(l) ? `<img ${imgAttrs(coverImg(l), 60)} alt="" loading="lazy" decoding="async">` : ''}</td>
              <td><a href="#/carta/${l.id}">${esc(l.card_name)}</a><div class="card-meta">${isAcc(l) ? `${ACC_CATEGORIES[l.category]?.icon || ''} ${esc(ACC_CATEGORIES[l.category]?.label || 'Accesorio')}${l.set_name ? ' · ' + esc(l.set_name) : ''}` : esc([l.set_name, l.card_code].filter(Boolean).join(' · '))}</div></td>
              <td><span class="badge ${l.game}">${GAME_LABEL[l.game] || ''}</span></td>
              <td>${esc(condLabel(l))}</td>
              <td class="price">${money(l.price)}</td>
              <td>${l.quantity}</td>
              <td>${l.status === 'sold' ? '<span class="badge sold">Vendida</span>' : '<span class="badge cond">Disponible</span>'}</td>
              <td class="actions">
                <a class="btn small" href="#/editar/${l.id}">Editar</a>
                <button class="btn small" data-toggle="${l.id}">${l.status === 'sold' ? 'Reactivar' : 'Marcar vendida'}</button>
                <button class="btn small danger" data-del="${l.id}">Borrar</button>
              </td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>` : all.length ? `<div class="empty small">No hay publicaciones en esta pestaña.</div>` : `<div class="empty">Aún no tienes publicaciones. <a href="#/vender">Vende una carta</a> o <a href="#/vender-accesorio">un accesorio</a>.</div>`}`;

  $app.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('¿Borrar esta publicación? No se puede deshacer.')) return;
    await api(`/api/listings/${b.dataset.del}`, { method: 'DELETE' });
    toast('Publicación borrada'); viewMine(new URLSearchParams(location.hash.split('?')[1] || ''));
  }));
  $app.querySelectorAll('[data-toggle]').forEach(b => b.addEventListener('click', async () => {
    const l = listings.find(x => String(x.id) === b.dataset.toggle);
    await api(`/api/listings/${l.id}/status`, { method: 'PATCH', body: { status: l.status === 'sold' ? 'available' : 'sold' } });
    toast('Publicación actualizada'); viewMine(new URLSearchParams(location.hash.split('?')[1] || ''));
  }));
}

// Selector de fotos reales (formularios de cartas y de accesorios): pinta #photoGrid y usa #photoInput
function setupPhotos(initial = [], onChange = () => {}) {
  const keep = initial.map(p => ({ ...p }));
  const added = []; // data URLs comprimidas en el navegador
  const input = document.getElementById('photoInput');
  function render() {
    const total = keep.length + added.length;
    document.getElementById('photoGrid').innerHTML = `
      ${keep.map((p, i) => `<div class="photo"><img src="${esc(p.url)}" alt=""><button type="button" data-keep="${i}" title="Quitar">✕</button></div>`).join('')}
      ${added.map((p, i) => `<div class="photo"><img src="${p}" alt=""><button type="button" data-new="${i}" title="Quitar">✕</button></div>`).join('')}
      ${total < MAX_PHOTOS ? `<button type="button" class="photo add" id="addPhoto">＋<span>${total ? 'Añadir otra' : 'Subir fotos'}</span></button>` : ''}`;
    document.getElementById('addPhoto')?.addEventListener('click', () => input.click());
    document.querySelectorAll('[data-keep]').forEach(b => b.addEventListener('click', () => { keep.splice(b.dataset.keep, 1); render(); }));
    document.querySelectorAll('[data-new]').forEach(b => b.addEventListener('click', () => { added.splice(b.dataset.new, 1); render(); }));
    onChange();
  }
  input.addEventListener('change', async () => {
    const files = [...input.files].slice(0, MAX_PHOTOS - keep.length - added.length);
    input.value = '';
    for (const file of files) {
      try { added.push(await compressImage(file)); }
      catch { toast(`No se pudo leer ${file.name}`); }
    }
    render();
  });
  render();
  return { count: () => keep.length + added.length, added: () => added, keepIds: () => keep.map(p => p.id),
           first: () => keep[0]?.url || added[0] || '' };
}

// Formulario de accesorio: nombre, categoría, marca, para qué juego, estado, precio y fotos
function renderAccessoryForm(l, id, fxInfo) {
  const PHOTO_MIN_USD = fxInfo.photos?.min_usd ?? 2.5;
  const usdRate = fxInfo.fx?.rate || fxInfo.photos?.fallback_rate || 17;
  const game = l.game || 'any';
  $app.innerHTML = `
    <p><a href="#/accesorios">← Accesorios</a></p>
    <div class="panel form-wide">
      <h1>${id ? 'Editar accesorio' : 'Vender un accesorio'}</h1>
      <form id="f" novalidate>
        <h2 class="step">1. ¿Qué accesorio vendes?</h2>
        <div class="field"><label>Categoría</label>
          <div class="chips" id="catChips">
            ${Object.entries(ACC_CATEGORIES).map(([k, c]) => `<button type="button" class="chip ${l.category === k ? 'active' : ''}" data-cat="${k}">${c.icon} ${c.label}</button>`).join('')}
          </div>
          <input type="hidden" name="category" value="${esc(l.category || '')}">
        </div>
        <div class="field"><label>Nombre</label>
          <input name="card_name" required maxlength="120" value="${esc(l.card_name)}" placeholder="ej. Micas Dragon Shield Matte (100) negras"></div>
        <div class="row">
          <div class="field"><label>Marca</label><input name="set_name" maxlength="120" value="${esc(l.set_name)}" placeholder="ej. Ultra Pro, Dragon Shield"></div>
          <div class="field"><label>Para</label><select name="game">
            ${Object.entries(ACC_GAMES).map(([k, v]) => `<option value="${k}" ${game === k ? 'selected' : ''}>${v}</option>`).join('')}
          </select></div>
        </div>

        <h2 class="step">2. Fotos reales <span class="req" id="photoReq"></span></h2>
        <p class="card-meta" style="margin-top:-.4rem">Sube hasta ${MAX_PHOTOS} fotos del accesorio (empaque, estado, medidas). <span id="photoRule"></span></p>
        <div class="photo-grid" id="photoGrid"></div>
        <input type="file" id="photoInput" accept="image/jpeg,image/png,image/webp" multiple hidden>

        <h2 class="step">3. Estado y precio</h2>
        <div class="row">
          <div class="field"><label>Estado</label><select name="condition">
            ${Object.entries(ACC_CONDITIONS).map(([k, v]) => `<option value="${k}" ${(l.condition || 'NEW') === k ? 'selected' : ''}>${v}</option>`).join('')}
          </select></div>
          <div class="field"><label>Precio (MXN)</label><input name="price" type="number" inputmode="decimal" min="0" step="0.01" required value="${esc(l.price)}"></div>
          <div class="field"><label>Cantidad</label><input name="quantity" type="number" inputmode="numeric" min="0" max="999" step="1" required value="${esc(l.quantity ?? 1)}"></div>
        </div>
        <div class="field"><label>Notas para el comprador</label><textarea name="notes" rows="3" maxlength="1000" placeholder="Medidas, color, cuántas piezas, envío…">${esc(l.notes)}</textarea></div>
        <div class="error" id="err"></div>
        <div class="actions">
          <button class="btn primary" id="submitBtn">${id ? 'Guardar cambios' : 'Publicar accesorio'}</button>
          <a class="btn" href="#/accesorios">Cancelar</a>
        </div>
      </form>
    </div>`;

  const f = document.getElementById('f');
  document.querySelectorAll('#catChips .chip').forEach(b => b.addEventListener('click', () => {
    f.category.value = b.dataset.cat;
    document.querySelectorAll('#catChips .chip').forEach(x => x.classList.toggle('active', x === b));
  }));
  const photos = setupPhotos(l.photos);
  const photosNeeded = () => (Number(f.price.value) || 0) / usdRate > PHOTO_MIN_USD;
  function updatePhotoRule() {
    const need = photosNeeded();
    const req = document.getElementById('photoReq');
    req.textContent = need ? 'obligatorio' : 'opcional';
    req.classList.toggle('optional', !need);
    document.getElementById('photoRule').textContent = need
      ? `Como vale más de US$${PHOTO_MIN_USD.toFixed(2)}, necesitas al menos una foto.`
      : `Opcionales en accesorios de hasta US$${PHOTO_MIN_USD.toFixed(2)} (unos ${money(Math.round(PHOTO_MIN_USD * usdRate))}).`;
  }
  f.price.addEventListener('input', updatePhotoRule);
  updatePhotoRule();

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = document.getElementById('err');
    const body = { ...formData(f), kind: 'accessory' };
    if (!body.category) { err.textContent = 'Elige la categoría del accesorio.'; return; }
    if (!body.card_name.trim()) { err.textContent = 'Escribe el nombre del accesorio.'; return; }
    if (body.price === '' || Number(body.price) < 0) { err.textContent = 'Indica un precio válido.'; return; }
    if (photos.count() < 1 && photosNeeded()) { err.textContent = `Vale más de US$${PHOTO_MIN_USD.toFixed(2)}: sube al menos una foto real.`; return; }
    body.price = Number(body.price); body.quantity = Number(body.quantity);
    body.new_photos = photos.added();
    if (id) body.keep_photos = photos.keepIds();
    const btn = document.getElementById('submitBtn');
    btn.disabled = true; btn.textContent = 'Subiendo…'; err.textContent = '';
    try {
      const { listing } = await api(id ? `/api/listings/${id}` : '/api/listings', { method: id ? 'PUT' : 'POST', body });
      toast(id ? 'Cambios guardados' : '¡Accesorio publicado!'); go(`#/carta/${listing.id}`);
    } catch (e2) {
      err.textContent = e2.message;
      btn.disabled = false; btn.textContent = id ? 'Guardar cambios' : 'Publicar accesorio';
    }
  });
}

async function viewListingForm(id, kind = 'card', params = null) {
  if (!requireLogin()) return;
  const [l, fxInfo] = await Promise.all([
    id ? api(`/api/listings/${id}`).then(r => r.listing)
       : kind === 'accessory' ? { game: 'any', condition: 'NEW', quantity: 1, price: '' }
       : { game: 'pokemon', condition: 'NM', language: 'Español', quantity: 1, price: '' },
    api('/api/fx').catch(() => ({})),
  ]);
  const othersListing = id && String(l.user_id) !== String(currentUser.id);
  if (othersListing && !currentUser.is_admin) { $app.innerHTML = '<div class="empty">Esta publicación no es tuya.</div>'; return; }
  if ((id ? l.kind : kind) === 'accessory') renderAccessoryForm(l, id, fxInfo);
  else { renderCardForm(l, id, fxInfo); if (!id && params) prefillLookup(params); }
  // Un administrador editando la publicación de otra persona: aviso arriba del formulario
  if (othersListing) $app.querySelector('.sell-main, .form-wide')?.insertAdjacentHTML('afterbegin',
    `<div class="admin-note">🛡 Estás editando como administrador la publicación de <b>@${esc(l.username)}</b>. Los cambios se guardan a su nombre. <a href="#/admin?tab=listings">Volver al panel</a></div>`);
}

function renderCardForm(l, id, fxInfo) {
  // Fotos obligatorias solo si la carta vale más de US$2.50 (mercado o precio del vendedor; el servidor lo vuelve a revisar)
  const PHOTO_MIN_USD = fxInfo.photos?.min_usd ?? 2.5;
  const usdRate = fxInfo.fx?.rate || fxInfo.photos?.fallback_rate || 17;

  // Estado del formulario: carta de referencia elegida y fotos
  // ref.market_price está en MXN (convertido en el servidor); ref.usd es el valor original de TCGplayer
  let ref = l.ref_id ? { ref_id: l.ref_id, image: l.image_url, market_price: l.market_price_mxn, usd: l.market_price_usd,
                         market_source: l.market_source, fx: l.fx } : null;
  // Diseño: pasos en tarjetas a la izquierda y, a la derecha (fija al bajar), la vista previa con el botón de publicar
  $app.innerHTML = `
    <p><a href="#/mis-cartas">← Mis publicaciones</a></p>
    <div class="page-head"><div>
      <h1>${id ? 'Editar carta' : 'Vender una carta'}</h1>
      <p class="muted">Elige tu carta, sube fotos y pon tu precio. Te sugerimos el precio de mercado.</p>
    </div></div>
    <form id="f" class="sell-layout" novalidate>
      <div class="sell-main">
        <section class="panel step-card">
          <div class="step-title"><span class="step-num">1</span><div><h2>¿Qué carta vendes?</h2>
            <p class="card-meta">Busca y elige tu edición exacta: llenamos los datos, la imagen oficial y el precio de mercado.</p></div></div>
          <div class="tabs" id="gameTabs">
            ${['pokemon', 'yugioh', 'magic'].map(g => `<button type="button" class="tab ${l.game === g ? 'active' : ''}" data-game="${g}">${GAME_LABEL[g]}</button>`).join('')}
          </div>
          <input type="hidden" name="game" value="${esc(l.game)}">
          <div class="search-row">
            <input name="card_name" required maxlength="120" value="${esc(l.card_name)}" placeholder="${esc(SEARCH_HINT[l.game]?.ph || SEARCH_HINT.pokemon.ph)}" autocomplete="off" aria-label="Nombre de la carta">
            <button type="button" class="btn primary" id="lookup">Buscar</button>
          </div>
          <p class="card-meta hint" id="searchTip">${esc(SEARCH_HINT[l.game]?.tip || SEARCH_HINT.pokemon.tip)}</p>
          <div class="lookup-results" id="results"></div>
          <div id="refBox"></div>
          <details class="manual" id="manual" ${!l.ref_id && (l.set_name || l.card_code) ? 'open' : ''}>
            <summary>Datos de la carta <span class="card-meta">(se llenan solos al elegirla · edítalos si hace falta)</span></summary>
            <div class="row">
              <div class="field"><label>Expansión / set</label><input name="set_name" maxlength="120" value="${esc(l.set_name)}"></div>
              <div class="field"><label>Código / número</label><input name="card_code" maxlength="40" value="${esc(l.card_code)}" placeholder="ej. 199/165 · LOB-005"></div>
              <div class="field"><label>Rareza</label><input name="rarity" maxlength="60" value="${esc(l.rarity)}"></div>
            </div>
          </details>
        </section>

        <section class="panel step-card">
          <div class="step-title"><span class="step-num">2</span><div><h2>Fotos reales <span class="req" id="photoReq"></span></h2>
            <p class="card-meta">Hasta ${MAX_PHOTOS} fotos de <b>tu</b> carta (frente y reverso, con buena luz). <span id="photoRule"></span></p></div></div>
          <div class="photo-grid" id="photoGrid"></div>
          <input type="file" id="photoInput" accept="image/jpeg,image/png,image/webp" multiple hidden>
        </section>

        <section class="panel step-card">
          <div class="step-title"><span class="step-num">3</span><div><h2>Estado y precio</h2>
            <p class="card-meta">Sé honesto con el estado: evita malos entendidos con el comprador.</p></div></div>
          <div class="field"><label>Estado</label>
            <div class="cond-picker" id="condPicker">
              ${Object.entries(CONDITIONS).map(([k, v]) => `<label class="cond-opt"><input type="radio" name="condition" value="${k}" ${l.condition === k ? 'checked' : ''}><span><b>${k}</b><small>${v}</small></span></label>`).join('')}
            </div>
          </div>
          <div class="row">
            <div class="field"><label>Precio (MXN)</label>
              <div class="price-input"><span>$</span><input name="price" type="number" inputmode="decimal" min="0" step="0.01" required value="${esc(l.price)}" placeholder="0"></div>
              <div class="card-meta" id="priceHint"></div></div>
            <div class="field"><label>Cantidad</label><input name="quantity" type="number" inputmode="numeric" min="0" max="999" step="1" required value="${esc(l.quantity)}"></div>
            <div class="field"><label>Idioma</label><select name="language">
              ${LANGUAGES.map(x => `<option ${l.language === x ? 'selected' : ''}>${x}</option>`).join('')}
            </select></div>
          </div>
          <div class="field"><label>Notas para el comprador <span class="card-meta">(opcional)</span></label><textarea name="notes" rows="3" maxlength="1000" placeholder="Detalles, envío, intercambios…">${esc(l.notes)}</textarea></div>
        </section>
      </div>

      <aside class="sell-side">
        <div class="panel preview-panel">
          <div class="card-meta preview-label">Así se verá tu publicación</div>
          <div id="preview"></div>
          <ul class="checklist" id="checklist"></ul>
          <div class="error" id="err"></div>
          <button class="btn primary big" id="submitBtn">${id ? 'Guardar cambios' : 'Publicar carta'}</button>
          <a class="btn" href="#/mis-cartas">Cancelar</a>
        </div>
      </aside>
    </form>`;

  const f = document.getElementById('f');
  const box = document.getElementById('results');
  let photos = null;

  // Vista previa en vivo (misma tarjeta del catálogo) y lista de lo que falta
  function renderPreview() {
    const price = Number(f.price.value) || 0;
    const fake = {
      id: 'preview', kind: 'card', game: f.game.value, card_name: f.card_name.value.trim() || 'Nombre de la carta',
      set_name: f.set_name.value, card_code: f.card_code.value, condition: f.condition.value || 'NM',
      price, quantity: Number(f.quantity.value) || 1, photo_count: photos?.count() || 0,
      image_url: photos?.first() ? '' : ref?.image || '', cover_photo: photos?.first() || '',
      market_price_mxn: ref?.market_price || null, username: currentUser.username, location: currentUser.location,
    };
    document.getElementById('preview').innerHTML = cardTile(fake).replace('<a ', '<div ').replace(/<\/a>\s*$/, '</div>');
    const items = [
      [!!ref, ref ? 'Carta elegida con su imagen oficial' : 'Elige tu carta en el buscador'],
      [!photosNeeded() || photos?.count() > 0, photos?.count() ? `${photos.count()} foto(s) real(es)` : photosNeeded() ? 'Falta al menos una foto' : 'Fotos opcionales'],
      [price > 0, price > 0 ? `Precio: ${money(price)}` : 'Pon tu precio'],
    ];
    document.getElementById('checklist').innerHTML = items.map(([ok, t]) => `<li class="${ok ? 'ok' : ''}">${ok ? '✔' : '○'} ${esc(t)}</li>`).join('');
  }
  f.addEventListener('input', () => renderPreview());
  f.addEventListener('change', () => renderPreview());

  // --- Carta de referencia y precio estimado ---
  function renderRef() {
    const el = document.getElementById('refBox');
    if (!ref) { el.innerHTML = ''; renderPriceHint(); renderPreview(); return; }
    el.innerHTML = `
      <div class="ref-box">
        ${safeImg(ref.image) ? `<img src="${esc(ref.image)}" alt="">` : ''}
        <div style="flex:1">
          <div class="card-meta">Carta seleccionada · imagen oficial</div>
          <div><b>${esc(f.card_name.value)}</b></div>
          <div class="card-meta">${esc([f.set_name.value, f.card_code.value, f.rarity.value].filter(Boolean).join(' · '))}</div>
          ${ref.market_price
            ? `<div class="est">Precio estimado de mercado: <b>${money(ref.market_price)}</b></div>
               <div class="card-meta">${esc(ref.market_source || 'TCGplayer')}: ${usd(ref.usd)} · ${fxNote(ref.fx)}</div>
               <button type="button" class="btn small" id="usePrice">Usar este precio</button>`
            : ref.usd
              ? `<div class="card-meta">Precio en ${esc(ref.market_source || 'TCGplayer')}: ${usd(ref.usd)} (no se pudo obtener el tipo de cambio ahora).</div>`
              : '<div class="card-meta">No hay precio de mercado disponible para esta edición.</div>'}
          <button type="button" class="btn small" id="clearRef">Quitar selección</button>
        </div>
      </div>`;
    document.getElementById('usePrice')?.addEventListener('click', () => { f.price.value = Math.round(ref.market_price); renderPriceHint(); });
    document.getElementById('clearRef').addEventListener('click', () => { ref = null; renderRef(); });
    renderPriceHint(); renderPreview();
  }
  function renderPriceHint() {
    const hint = document.getElementById('priceHint');
    const price = Number(f.price.value);
    hint.innerHTML = ref?.market_price
      ? `Mercado: ${money(ref.market_price)}${f.price.value ? ' · ' + marketCompare(price, ref.market_price) : ''}`
      : '';
    updatePhotoRule(); // el precio o la carta elegida cambian si las fotos son obligatorias
    renderPreview();
  }
  f.price.addEventListener('input', renderPriceHint);

  // Resultados acumulados de la búsqueda actual (se agregan páginas con "Ver más")
  let found = [], foundFx = null, foundSource = '';
  const resultBtn = (r, i) => `
    <button type="button" data-i="${i}">
      ${safeImg(r.image_small) ? `<img src="${esc(r.image_small)}" alt="" loading="lazy">` : '<span class="no-img">✦</span>'}
      <b>${esc(r.card_name)}</b><br>
      <span class="muted">${esc(r.set_name)} ${esc(r.card_code)}</span><br>
      <span class="muted">${esc(r.rarity)}</span>
      ${r.market_price_mxn ? `<div class="est-chip">${money(r.market_price_mxn)}</div>`
        : r.market_price ? `<div class="est-chip">${usd(r.market_price)}</div>` : ''}
    </button>`;

  async function search(page = 1) {
    const name = f.card_name.value.trim();
    if (name.length < 2) { box.innerHTML = ''; return; }
    const game = f.game.value;
    const more = document.getElementById('moreResults');
    if (page === 1) { found = []; foundSource = ''; box.innerHTML = '<span class="muted">Buscando…</span>'; }
    else if (more) { more.disabled = true; more.textContent = 'Cargando…'; }
    try {
      const qs = new URLSearchParams({ game, q: name, page, ...(page > 1 && foundSource ? { source: foundSource } : {}) });
      const { results, fx, has_more, source } = await api(`/api/lookup?${qs}`);
      if (f.game.value !== game || f.card_name.value.trim() !== name) return; // llegó una búsqueda más nueva
      if (page === 1) foundSource = source || '';
      // Sin duplicados al juntar páginas
      const seen = new Set(found.map(r => r.ref_id));
      found.push(...results.filter(r => !seen.has(r.ref_id)));
      foundFx = fx;
      if (!found.length) {
        box.innerHTML = `<span class="muted">Sin resultados. ${esc(SEARCH_HINT[game]?.none || SEARCH_HINT.pokemon.none)} También puedes rellenar los datos a mano.</span>`;
        return;
      }
      box.innerHTML = `
        <div class="lookup-count muted">${found.length}${has_more ? '+' : ''} resultado(s) · elige tu edición exacta</div>
        ${found.map(resultBtn).join('')}
        ${has_more ? `<button type="button" class="btn small more" id="moreResults" data-page="${page + 1}">Ver más resultados</button>` : ''}`;
      box.querySelectorAll('button[data-i]').forEach(b => b.addEventListener('click', () => {
        const r = found[b.dataset.i];
        for (const k of ['card_name', 'set_name', 'card_code', 'rarity']) f[k].value = r[k] || '';
        ref = { ref_id: r.ref_id, image: r.image_small || r.image_url, market_price: r.market_price_mxn, usd: r.market_price,
                market_source: r.market_source, fx: foundFx };
        box.innerHTML = ''; document.getElementById('manual').open = false; renderRef();
        if (!f.price.value && r.market_price_mxn) { f.price.value = Math.round(r.market_price_mxn); renderPriceHint(); }
      }));
      document.getElementById('moreResults')?.addEventListener('click', e => search(Number(e.currentTarget.dataset.page)));
    } catch (err) {
      if (page === 1) box.innerHTML = `<span class="muted">${esc(err.message)}</span>`;
      else if (more) { more.disabled = false; more.textContent = 'Reintentar'; toast(err.message); }
    }
  }
  let t;
  f.card_name.addEventListener('input', () => {
    if (ref) { ref = null; renderRef(); } // cambió el nombre: la selección anterior ya no aplica
    clearTimeout(t); t = setTimeout(search, 450);
  });
  f.card_name.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); clearTimeout(t); search(); } });
  document.getElementById('lookup').addEventListener('click', () => { clearTimeout(t); search(); });

  document.querySelectorAll('#gameTabs .tab').forEach(b => b.addEventListener('click', () => {
    if (f.game.value === b.dataset.game) return;
    f.game.value = b.dataset.game;
    document.querySelectorAll('#gameTabs .tab').forEach(x => x.classList.toggle('active', x === b));
    const hint = SEARCH_HINT[b.dataset.game] || SEARCH_HINT.pokemon;
    f.card_name.placeholder = hint.ph; document.getElementById('searchTip').textContent = hint.tip;
    ref = null; renderRef(); box.innerHTML = '';
    if (f.card_name.value.trim().length >= 2) search();
  }));

  // --- Fotos reales ---
  photos = setupPhotos(l.photos, () => renderPreview());

  // ¿Hacen falta fotos? Si la carta vale más de US$2.50 (precio de mercado o el precio que pones)
  function photosNeeded() {
    const sellerUsd = (Number(f.price.value) || 0) / usdRate;
    return Math.max(Number(ref?.usd) || 0, sellerUsd) > PHOTO_MIN_USD;
  }
  function updatePhotoRule() {
    const need = photosNeeded();
    const req = document.getElementById('photoReq');
    req.textContent = need ? 'obligatorio' : 'opcional';
    req.classList.toggle('optional', !need);
    document.getElementById('photoRule').textContent = need
      ? `Como la carta vale más de US$${PHOTO_MIN_USD.toFixed(2)}, necesitas al menos una foto.`
      : `Las fotos son opcionales en cartas de hasta US$${PHOTO_MIN_USD.toFixed(2)} (unos ${money(Math.round(PHOTO_MIN_USD * usdRate))}); si no subes, se muestra la imagen oficial.`;
  }
  renderRef();
  updatePhotoRule();
  renderPreview();

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = document.getElementById('err');
    const body = formData(f);
    if (!body.card_name.trim()) { err.textContent = 'Escribe el nombre de la carta.'; return; }
    if (photos.count() < 1 && photosNeeded()) {
      err.textContent = `Esta carta vale más de US$${PHOTO_MIN_USD.toFixed(2)}: sube al menos una foto real de tu carta.`; return;
    }
    if (body.price === '' || Number(body.price) < 0) { err.textContent = 'Indica un precio válido.'; return; }
    body.price = Number(body.price); body.quantity = Number(body.quantity);
    body.ref_id = ref?.ref_id || '';
    body.new_photos = photos.added();
    if (id) body.keep_photos = photos.keepIds();
    const btn = document.getElementById('submitBtn');
    btn.disabled = true; btn.textContent = 'Subiendo…'; err.textContent = '';
    try {
      const { listing } = await api(id ? `/api/listings/${id}` : '/api/listings', { method: id ? 'PUT' : 'POST', body });
      toast(id ? 'Cambios guardados' : '¡Carta publicada!'); go(`#/carta/${listing.id}`);
    } catch (e2) {
      err.textContent = e2.message;
      btn.disabled = false; btn.textContent = id ? 'Guardar cambios' : 'Publicar carta';
    }
  });
}

function viewProfile() {
  if (!requireLogin()) return;
  const u = currentUser;
  $app.innerHTML = `
    <div class="panel auth">
      <h1>Mi perfil</h1>
      <p class="muted">Lo que pongas aquí lo verán los compradores. <a href="#/vendedor/${encodeURIComponent(u.username)}">Ver mi perfil público</a></p>
      <form id="f">
        ${profileFields(u)}
        <div class="error" id="err"></div>
        <button class="btn primary">Guardar</button>
      </form>
    </div>
    <div class="panel auth">
      <h2>🎴 ¿Qué juegas?</h2>
      <p class="muted">El catálogo, la sección Competitivo y el buscador te muestran primero este juego (se guarda en este dispositivo).</p>
      <div class="fav-opts">${[['pokemon', 'Pokémon'], ['yugioh', 'Yu-Gi-Oh!'], ['magic', 'Magic'], ['all', 'De todo']].map(([g, t]) => `<button type="button" class="chip ${(localStorage.getItem('favGame') || 'all') === g ? 'on' : ''}" data-fav="${g}">${t}</button>`).join('')}</div>
    </div>
    <div class="panel auth">
      <h2>⚔ Torneos</h2>
      <p class="muted">Tus IDs de jugador solo los ven quienes organizan los torneos en los que te inscribes. <a href="#/torneos">Ir a torneos</a></p>
      ${pokemonIdForm(u.pokemon_id || '')}
      <hr class="soft">
      ${konamiIdForm(u.konami_id || '')}
    </div>`;
  bindPokemonIdForm(viewProfile);
  bindKonamiIdForm(viewProfile);
  const f = document.getElementById('f');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      ({ user: currentUser } = await api('/api/auth/me', { method: 'PUT', body: formData(f) }));
      renderNav(); toast('Perfil actualizado');
    } catch (err) { document.getElementById('err').textContent = err.message; }
  });
}

// ---------- Torneos ----------

const T_STATUS = { registration: 'Inscripciones abiertas', running: 'En curso', finished: 'Terminado' };
const RES_LABEL = { W: 'V', L: 'D', T: 'E' };
const fmtDate = (s) => new Date(s).toLocaleString('es-MX', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const record = (r) => (r ? `${r.wins}-${r.losses}-${r.ties}` : '0-0-0');
const pills = (last = []) => `<span class="pills">${last.map(r => `<span class="pill ${r}">${RES_LABEL[r]}</span>`).join('')}</span>`;

function streakText(s) {
  if (!s?.current) return 'Sin partidas todavía';
  const n = s.current.count;
  return { W: `🔥 ${n} ${n === 1 ? 'victoria' : 'victorias seguidas'}`,
           L: `💀 ${n} ${n === 1 ? 'derrota' : 'derrotas seguidas'}`,
           T: `🤝 ${n} ${n === 1 ? 'empate' : 'empates seguidos'}` }[s.current.type];
}

// Tarjeta "contra quién vas" de la ronda en curso
function vsCard(m, tournament) {
  const head = `${tournament ? `<a href="#/torneo/${tournament.id}">${esc(tournament.name)}</a> · ` : ''}Ronda ${m.round}`;
  if (m.bye) return `
    <div class="vs-card">
      <div class="vs-head">${head}</div>
      <div class="vs-bye">Tienes <b>bye</b> esta ronda: cuenta como victoria. ¡Descansa, guerrero!</div>
    </div>`;
  const done = m.result ? `<div class="vs-result ${m.result}">${{ W: 'Ganaste', L: 'Perdiste', T: 'Empate' }[m.result]}</div>` : '';
  return `
    <div class="vs-card">
      <div class="vs-head">${head} · <b>Mesa ${m.table_no}</b></div>
      <div class="vs-body">
        <div class="vs-player me"><span class="muted">Tú</span><b>${esc(currentUser.display_name)}</b><span>${record(m.my_record)}</span></div>
        <div class="vs-sword">⚔</div>
        <div class="vs-player"><span class="muted">Rival</span>
          <b>${esc(m.opponent?.display_name || '—')}</b>
          <span>${m.opponent?.username ? `@${esc(m.opponent.username)} · ` : ''}${record(m.opponent?.record)}${m.opponent?.record ? ` · ${m.opponent.record.place}º` : ''}</span></div>
      </div>
      ${done}
    </div>`;
}

// Aviso fijo bajo la cabecera cuando tienes una partida en curso
async function refreshMatchBanner() {
  const $b = document.getElementById('matchBanner');
  if (!currentUser) { $b.hidden = true; return; }
  try {
    const { active } = await api('/api/tournaments/me');
    const pending = active.filter(m => !m.result);
    $b.hidden = !pending.length || location.hash.startsWith('#/torneo');
    $b.innerHTML = pending.map(m => `<a href="#/torneo/${m.tournament.id}">⚔ <b>${esc(m.tournament.name)}</b> · Ronda ${m.round}: ${
      m.bye ? 'tienes bye' : `mesa ${m.table_no} contra <b>${esc(m.opponent?.display_name)}</b> (${record(m.opponent?.record)})`}</a>`).join('');
  } catch { $b.hidden = true; }
}

function pokemonIdForm(id) {
  return `
    <form id="pidForm" class="pid-form">
      <label for="pid">ID de jugador Pokémon (Play! Pokémon)</label>
      <div class="pid-row">
        <input id="pid" name="pokemon_id" inputmode="numeric" pattern="[0-9]{4,10}" maxlength="10" placeholder="ej. 1234567" value="${esc(id)}">
        <button class="btn primary">${id ? 'Actualizar' : 'Vincular'}</button>
        ${id ? '<button type="button" class="btn" id="pidUnlink">Desvincular</button>' : ''}
      </div>
      <div class="card-meta">Es el número de tu Play! Pokémon ID (aparece en tu cuenta del Club de Entrenadores Pokémon). Lo necesitas para inscribirte en torneos.</div>
      <div class="error" id="pidErr"></div>
    </form>`;
}

function konamiIdForm(id) {
  return `
    <form id="kidForm" class="pid-form">
      <label for="kid">KONAMI CARD GAME ID (Yu-Gi-Oh!)</label>
      <div class="pid-row">
        <input id="kid" name="konami_id" inputmode="numeric" pattern="[0-9]{10}" maxlength="10" placeholder="10 dígitos" value="${esc(id)}">
        <button class="btn primary">${id ? 'Actualizar' : 'Vincular'}</button>
        ${id ? '<button type="button" class="btn" id="kidUnlink">Desvincular</button>' : ''}
      </div>
      <div class="card-meta">Tu CARD GAME ID de 10 dígitos (antes COSSY ID; lo ves en la app NEURON vinculada a tu KONAMI ID). Lo necesitas para torneos de Yu-Gi-Oh!.</div>
      <div class="error" id="kidErr"></div>
    </form>`;
}
function bindKonamiIdForm(after) {
  const f = document.getElementById('kidForm');
  if (!f) return;
  const save = async (value) => {
    try {
      ({ user: currentUser } = await api('/api/auth/me/konami-id', { method: 'PUT', body: { konami_id: value } }));
      toast(value ? 'CARD GAME ID vinculado' : 'CARD GAME ID desvinculado'); after();
    } catch (err) { document.getElementById('kidErr').textContent = err.message; }
  };
  f.addEventListener('submit', e => { e.preventDefault(); save(f.konami_id.value.trim()); });
  document.getElementById('kidUnlink')?.addEventListener('click', () => save(''));
}

function bindPokemonIdForm(after) {
  const f = document.getElementById('pidForm');
  if (!f) return;
  const save = async (value) => {
    try {
      ({ user: currentUser } = await api('/api/auth/me/pokemon-id', { method: 'PUT', body: { pokemon_id: value } }));
      toast(value ? 'ID de jugador vinculado' : 'ID de jugador desvinculado'); after();
    } catch (err) { document.getElementById('pidErr').textContent = err.message; }
  };
  f.addEventListener('submit', e => { e.preventDefault(); save(f.pokemon_id.value.trim()); });
  document.getElementById('pidUnlink')?.addEventListener('click', () => save(''));
}

function tournamentTile(t) {
  return `
    <a class="t-tile" href="#/torneo/${t.id}">
      <span><span class="badge ${t.game === 'yugioh' ? 'yugioh' : 'pokemon'}">${t.game === 'yugioh' ? 'Yu-Gi-Oh!' : 'Pokémon'}</span>
        <span class="badge t-${t.status}">${T_STATUS[t.status]}${t.status === 'running' ? ` · ronda ${t.current_round}${t.phase === 'top' ? ' (top cut)' : ''}` : ''}</span>
        ${t.source === 'tdf' ? '<span class="badge t-tom" title="Importado del archivo oficial de TOM">TOM</span>' : ''}</span>
      <div class="card-name">${esc(t.name)}</div>
      <div class="card-meta">📅 ${fmtDate(t.starts_at)}</div>
      ${t.location ? `<div class="card-meta">📍 ${esc(t.location)}</div>` : ''}
      <div class="card-meta">👥 ${t.player_count} jugador(es)${t.rounds ? ` · ${t.rounds} rondas` : ''} · ${t.source === 'tdf' ? 'importado por' : 'organiza'} ${t.organizer_username ? `@${esc(t.organizer_username)}` : esc(t.organizer_host || '—')}</div>
    </a>`;
}

async function viewTournaments() {
  const [{ tournaments }, me] = await Promise.all([
    api('/api/tournaments'), currentUser ? api('/api/tournaments/me') : Promise.resolve(null),
  ]);
  const group = (st) => tournaments.filter(t => t.status === st);
  const section = (title, list, empty) => `
    <h2>${title}</h2>
    ${list.length ? `<div class="t-grid">${list.map(tournamentTile).join('')}</div>` : `<p class="muted">${empty}</p>`}`;
  const o = me?.overall;

  $app.innerHTML = `
    ${torneosNav('torneos')}
    <div class="t-hero">
      ${emblemSVG()}
      <div>
        <span class="kicker">⚔ Torneos locales · Pokémon y Yu-Gi-Oh! ⚔</span>
        <h1>La arena del reino</h1>
        <p class="muted">Vincula tus IDs de jugador, inscríbete en torneos de tu zona y entérate al instante de contra quién juegas cada ronda.</p>
      </div>
      <div class="t-actions">
        ${currentUser ? '<a class="btn" href="#/torneos/importar">⬆ Importar TDF de TOM</a>' : ''}
        <a class="btn primary" href="#/torneos/nuevo">+ Organizar torneo</a></div>
    </div>

    ${me ? `
      <div class="panel player-card">
        <div class="player-top">
          <div>
            <h2>Mi ficha de jugador</h2>
            <p class="muted id-line"><span>Pokémon: ${me.pokemon_id ? `<b>${esc(me.pokemon_id)}</b>` : '<i>sin vincular</i>'}</span>
              <span>KONAMI: ${currentUser.konami_id ? `<b>${esc(currentUser.konami_id)}</b>` : '<i>sin vincular</i>'}</span></p>
          </div>
          <div class="stat-row">
            <div class="tstat win"><b>${o.wins}</b><span>Victorias</span></div>
            <div class="tstat loss"><b>${o.losses}</b><span>Derrotas</span></div>
            <div class="tstat"><b>${o.ties}</b><span>Empates</span></div>
            <div class="tstat"><b>${o.best_win_streak}</b><span>Mejor racha</span></div>
          </div>
        </div>
        <p class="streak-line"><b>Racha actual:</b> ${streakText(o)} ${pills(o.last)}</p>
        <div class="id-forms">
          <div>${pokemonIdForm(me.pokemon_id)}</div>
          <div>${konamiIdForm(currentUser.konami_id || '')}</div>
        </div>
      </div>
      ${me.active.length ? `<h2>⚔ Tus partidas ahora</h2><div class="vs-list">${me.active.map(m => vsCard(m, m.tournament)).join('')}</div>` : ''}
      ${me.history.length ? `
        <h2>Mi historial</h2>
        <div class="panel" style="overflow-x:auto">
          <table class="mine"><thead><tr><th>Torneo</th><th>Fecha</th><th>Estado</th><th>Récord</th><th>Lugar</th><th>Últimas</th></tr></thead>
          <tbody>${me.history.map(h => `<tr>
            <td><a href="#/torneo/${h.id}">${esc(h.name)}</a>${h.source === 'tdf' ? ' <span class="badge t-tom">TOM</span>' : ''}</td><td>${fmtDate(h.starts_at)}</td>
            <td><span class="badge t-${h.status}">${T_STATUS[h.status]}</span></td>
            <td><b>${record(h)}</b></td><td>${h.place && h.status !== 'registration' ? `${h.place}º de ${h.player_count}` : '—'}</td>
            <td>${pills(h.last)}</td></tr>`).join('')}</tbody></table>
        </div>` : ''}`
    : `<div class="empty"><a href="#/login">Inicia sesión</a> o <a href="#/registro">crea una cuenta</a> para vincular tu ID de jugador y entrar a torneos.</div>`}

    ${(hosted => hosted.length ? section('🔑 Organizas desde este navegador', hosted, '') : '')(tournaments.filter(t => tKeys.get(t.id) && !t.organizer_username))}
    ${section('En curso', group('running'), 'No hay torneos en curso.')}
    ${section('Próximos', [...group('registration')].reverse(), 'No hay torneos con inscripciones abiertas.')}
    ${section('Terminados', group('finished'), 'Aún no hay torneos terminados.')}`;

  bindPokemonIdForm(viewTournaments);
  bindKonamiIdForm(viewTournaments);
}

// Campos de configuración (crear y editar)
function tournamentFields(t = {}) {
  const c = t.config || {};
  const game = t.game || 'pokemon';
  const top = c.top_cut ?? 'auto';
  return `
    <div class="field"><label>Juego</label>
      <div class="segmented" id="tGame">${[['pokemon', 'Pokémon'], ['yugioh', 'Yu-Gi-Oh!']].map(([k, n]) => `<button type="button" data-game="${k}" class="${game === k ? 'active' : ''}">${n}</button>`).join('')}</div>
      <input type="hidden" name="game" value="${esc(game)}">
      <p class="card-meta" id="rulesHint">${game === 'yugioh' ? 'Reglas KONAMI (como KTS): V 3 / D 0, sin empates (tiempo = doble derrota), desempate AABBBCCCDDD.' : 'Reglas Play! Pokémon (como TOM): V 3 / E 1 / D 0, desempates % de rivales (mín. 25 %) y % de rivales de rivales.'}</p></div>
    <div class="field"><label>Nombre</label><input name="name" required minlength="3" maxlength="80" value="${esc(t.name || '')}" placeholder="ej. Liga de la Tienda · Noviembre"></div>
    <div class="field"><label>Lugar</label><input name="location" maxlength="80" value="${esc(t.location || '')}" placeholder="ej. Tienda Dragón, Col. Roma"></div>
    <div class="row">
      <div class="field"><label>Fecha y hora</label><input name="starts_at" type="datetime-local" required value="${esc(t.starts_at || '')}"></div>
      <div class="field"><label>Rondas de suizo</label><select name="rounds">
        <option value="0" ${!t.rounds ? 'selected' : ''}>Automático (según jugadores)</option>
        ${[...Array(15).keys()].map(i => `<option value="${i + 1}" ${t.rounds === i + 1 ? 'selected' : ''}>${i + 1}</option>`).join('')}</select></div>
    </div>
    <div class="row">
      <div class="field"><label>Top cut</label><select name="top_cut">
        ${[['auto', 'Automático (tabla oficial)'], ['0', 'Sin top cut'], ['2', 'Top 2'], ['4', 'Top 4'], ['8', 'Top 8'], ['16', 'Top 16'], ['32', 'Top 32']]
          .map(([v, n]) => `<option value="${v}" ${String(top) === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="field"><label>Formato de partida</label><select name="best_of">
        <option value="3" ${c.best_of !== 1 ? 'selected' : ''}>Mejor de 3</option><option value="1" ${c.best_of === 1 ? 'selected' : ''}>A 1 juego</option></select></div>
      <div class="field"><label>Minutos por ronda</label><input name="round_minutes" type="number" min="10" max="120" value="${esc(c.round_minutes || 50)}"></div>
    </div>
    <label class="switch"><input type="checkbox" name="open_registration" ${c.open_registration !== false ? 'checked' : ''}><span class="switch-ui"></span>
      <span><b>Inscripción abierta</b><small>Los jugadores se inscriben solos. Si la apagas, solo tú agregas a los jugadores (con o sin cuenta).</small></span></label>
    <label class="switch"><input type="checkbox" name="require_id" ${c.require_id !== false ? 'checked' : ''}><span class="switch-ui"></span>
      <span><b>Pedir ID oficial</b><small>Play! Pokémon ID o KONAMI CARD GAME ID vinculado en el perfil para inscribirse (recomendado para torneos oficiales). No aplica a los jugadores sin cuenta que agregas tú.</small></span></label>`;
}
function tournamentBody(f) {
  const d = formData(f);
  return { name: d.name, location: d.location, starts_at: d.starts_at, game: d.game, rounds: Number(d.rounds) || 0,
    config: { top_cut: d.top_cut, best_of: Number(d.best_of), round_minutes: Number(d.round_minutes),
              open_registration: !!f.open_registration.checked, require_id: !!f.require_id.checked } };
}
function bindTournamentFields(f) {
  f.querySelector('#tGame').addEventListener('click', e => {
    const b = e.target.closest('[data-game]'); if (!b) return;
    f.game.value = b.dataset.game;
    f.querySelectorAll('#tGame button').forEach(x => x.classList.toggle('active', x === b));
    f.querySelector('#rulesHint').textContent = b.dataset.game === 'yugioh'
      ? 'Reglas KONAMI (como KTS): V 3 / D 0, sin empates (tiempo = doble derrota), desempate AABBBCCCDDD.'
      : 'Reglas Play! Pokémon (como TOM): V 3 / E 1 / D 0, desempates % de rivales (mín. 25 %) y % de rivales de rivales.';
  });
}

function viewTournamentForm() {
  $app.innerHTML = `
    ${torneosNav('torneos')}
    <p><a href="#/torneos">← Torneos</a></p>
    <div class="panel form-wide">
      <h1>Organizar torneo</h1>
      <p class="muted">Suizo con las reglas oficiales de cada juego. Las rondas y el top cut se calculan solos según los jugadores (puedes cambiarlos).</p>
      <form id="f" class="t-form">
        ${currentUser ? '' : `<div class="guest-host">
          <p><b>Organiza sin cuenta.</b> Al crearlo te damos un <b>enlace de organizador</b> para administrarlo (se guarda en este navegador).
            Los jugadores pueden ir sin cuenta: los agregas con su nombre. <a href="#/login">¿Tienes cuenta? Inicia sesión</a>.</p>
          <div class="field"><label>Tu nombre (organizador)</label><input name="host_name" required minlength="2" maxlength="60" placeholder="ej. Tienda Dragón o Ana López"></div>
        </div>`}
        ${tournamentFields()}
        <div class="error" id="err"></div>
        <button class="btn primary">Crear torneo</button>
      </form>
    </div>`;
  const f = document.getElementById('f');
  bindTournamentFields(f);
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const body = tournamentBody(f);
      if (!currentUser) body.host_name = f.host_name.value;
      const { tournament, manage_key } = await api('/api/tournaments', { method: 'POST', body });
      if (manage_key) { tKeys.set(tournament.id, manage_key); viewTournament.fresh = String(tournament.id); }
      toast('¡Torneo creado!'); go(`#/torneo/${tournament.id}`);
    } catch (err) { document.getElementById('err').textContent = err.message; }
  });
}

async function viewTournament(id) {
  const d = await api(`/api/tournaments/${id}`);
  const t = d.tournament, me = d.me;
  const isTdf = t.source === 'tdf';
  // En torneos de TOM los jugadores se identifican por su ID de jugador Pokémon
  const myKey = isTdf ? me.key : currentUser?.id;
  const isMe = (p) => p && myKey != null && String(p.user_id) === String(myKey);
  const multiCat = isTdf && (t.categories || []).length > 1;
  const nameOf = (p) => (p ? `${p.username ? `<a href="#/vendedor/${encodeURIComponent(p.username)}">${esc(p.display_name)}</a> <span class="muted">@${esc(p.username)}</span>`
                                           : `${esc(p.display_name)}${p.guest ? ' <span class="guest-tag" title="Jugador sin cuenta, agregado por quien organiza">sin cuenta</span>' : ''}`}` : '—');
  // Ronda en curso de cada categoría (en un TDF cada categoría numera sus rondas)
  const lastRound = {};
  for (const r of d.rounds) lastRound[r.category || ''] = Math.max(lastRound[r.category || ''] || 0, r.round);
  const r_isTop = (round) => d.rounds.some(r => r.round === round && r.topcut);
  const editRounds = viewTournament.editing?.id === id ? viewTournament.editing.rounds : new Set();
  const resultCell = (m, round) => {
    if (m.bye) return '<span class="badge cond">Bye</span>';
    if (!isTdf && d.can_manage && t.status !== 'registration' && (editRounds.has(round) || (round === t.current_round && t.status === 'running'))) {
      const opts = [['', 'Pendiente'], ['p1', `Gana ${m.player1.display_name}`], ['p2', `Gana ${m.player2.display_name}`],
        ...(r_isTop(round) ? [] : [...(d.rules?.ties ? [['tie', 'Empate']] : []), ['dl', 'Doble derrota']])];
      return `<select data-res="${round}/${m.table_no}" class="${m.result ? 'done' : ''}">
        ${opts.map(([v, txt]) => `<option value="${v}" ${(m.result || '') === v ? 'selected' : ''}>${esc(txt)}</option>`).join('')}
      </select>`;
    }
    if (!m.result) return '<span class="muted">En juego</span>';
    return m.result === 'tie' ? 'Empate' : m.result === 'dl' ? 'Doble derrota' : `Gana ${esc((m.result === 'p1' ? m.player1 : m.player2)?.display_name)}`;
  };

  const standingsHTML = t.status === 'registration' ? '' : `
      <h2>${t.status === 'finished' ? '🏆 Clasificación final' : 'Clasificación'}</h2>
      <div class="panel" style="overflow-x:auto">
        ${isTdf ? '<p class="card-meta">Lugar oficial calculado por TOM. Récord con top cut incluido; puntos y % de rivales solo del suizo.</p>' : ''}
        ${!isTdf ? `<p class="card-meta">${d.rules.game === 'yugioh' ? 'Desempate KTS: puntos · % de victorias de rivales (OMW) · % de los rivales de rivales (OOMW) · suma de cuadrados de rondas perdidas. Número KTS = AABBBCCCDDD.' : 'Desempates Play! Pokémon: puntos · % de victorias de rivales (mín. 25 %) · % de rivales de rivales · enfrentamiento directo.'}${d.tournament.phase === 'top' || d.rounds.some(r => r.topcut) ? ' Los primeros lugares salen del top cut.' : ''}</p>` : ''}
        <table class="mine"><thead><tr><th>#</th><th>Jugador</th>${multiCat ? '<th>Categoría</th>' : ''}<th>Récord</th><th>Puntos</th><th>${d.rules?.game === 'yugioh' ? 'OMW' : '% rivales'}</th>${!isTdf ? `<th>${d.rules?.game === 'yugioh' ? 'OOMW' : '% riv. de riv.'}</th>` : ''}${d.rules?.game === 'yugioh' ? '<th>KTS</th>' : ''}</tr></thead>
        <tbody>${d.standings.map(s => `<tr class="${isMe(s) ? 'mine-row' : ''}${s.dropped ? ' dropped' : ''}">
          <td>${s.place}${s.place === 1 && t.status === 'finished' ? ' 👑' : ''}</td><td>${nameOf(s)}${s.dropped ? ` <span class="badge cond">Retirado R${s.dropped}</span>` : ''}</td>${multiCat ? `<td>${esc(s.category)}</td>` : ''}
          <td>${record(s)}</td><td><b>${s.points}</b></td><td>${s.opp_win_pct}%</td>${!isTdf ? `<td>${s.oopp_win_pct ?? '—'}%</td>` : ''}${d.rules?.game === 'yugioh' ? `<td class="mono">${esc(s.kts || '')}</td>` : ''}</tr>`).join('')}</tbody></table>
      </div>`;

  $app.innerHTML = `
    ${torneosNav('torneos')}
    <p><a href="#/torneos">← Torneos</a></p>
    <div class="t-hero">
      ${emblemSVG()}
      <div>
        ${!isTdf ? `<span class="badge ${d.rules?.game || 'pokemon'}">${d.rules?.game === 'yugioh' ? 'Yu-Gi-Oh!' : 'Pokémon'}</span>` : ''}
        <span class="badge t-${t.status}">${T_STATUS[t.status]}${t.status !== 'registration' && !isTdf ? (t.phase === 'top' ? ' · top cut' : ` · ronda ${t.current_round}${t.rounds ? ` de ${t.rounds}` : ''}`) : ''}</span>
        ${isTdf ? `<span class="badge t-tom">Importado de TOM</span> ${(t.categories || []).map(c => `<span class="badge cond">${esc(c)}</span>`).join(' ')}` : ''}
        <h1>${esc(t.name)}</h1>
        <p class="muted">📅 ${fmtDate(t.starts_at)}${t.location ? ` · 📍 ${esc(t.location)}` : ''} · 👥 ${t.player_count} jugador(es) ·
          ${isTdf ? `organiza ${esc(t.organizer_tom || '—')} · importado por @${esc(t.organizer_username)}` : `organiza ${t.organizer_username ? `@${esc(t.organizer_username)}` : esc(t.organizer_host || '—')}`}</p>
      </div>
      <div class="t-actions">
        ${t.status === 'registration' && currentUser
          ? (me.joined ? '<button class="btn" id="leave">Salir del torneo</button>' : d.tournament.config?.open_registration === false ? '<span class="badge cond">El organizador agrega a los jugadores</span>' : '<button class="btn primary" id="join">Inscribirme</button>')
          : ''}
        ${!currentUser && t.status === 'registration' && !d.can_manage ? '<a class="btn primary" href="#/login">Inicia sesión para inscribirte</a>' : ''}
      </div>
    </div>
    <div class="error" id="err"></div>

    ${!isTdf && t.status === 'running' && d.timer ? timerPanel(d, id) : ''}

    ${currentUser && !isTdf && t.status === 'registration' && !me.joined && d.tournament.config?.require_id !== false
      && !(d.rules?.game === 'yugioh' ? currentUser.konami_id : currentUser.pokemon_id)
      ? `<div class="panel">${d.rules?.game === 'yugioh' ? konamiIdForm('') : pokemonIdForm('')}</div>` : ''}

    ${me.joined ? `
      ${me.match ? vsCard(me.match) : ''}
      ${me.match && !me.match.bye && !me.match.result && me.self_report ? `<div class="panel self-report" id="selfReport">
        <h3>Reporta tu resultado · Mesa ${me.match.table_no}</h3>
        ${me.match.report?.conflict ? '<p class="error-msg">⚠️ Tu rival reportó algo distinto. Corrígelo aquí o avísale a quien organiza.</p>'
          : me.match.report?.mine ? '<p class="muted">✔ Ya reportaste. Falta que tu rival lo confirme (puedes cambiarlo mientras tanto).</p>'
          : me.match.report?.count ? '<p class="muted">🔔 Tu rival ya reportó: confirma el resultado.</p>' : '<p class="muted">Cuando los dos reporten lo mismo, el resultado se guarda solo.</p>'}
        <div class="t-actions">${[['win', '🏆 Gané'], ['loss', 'Perdí'], ...(d.rules?.ties && !r_isTop(me.match.round) ? [['tie', 'Empate']] : []), ...(!r_isTop(me.match.round) ? [['dl', 'Doble derrota']] : [])]
          .map(([k, t2]) => `<button type="button" class="btn ${k === 'win' ? 'primary' : ''}" data-report="${k}">${t2}</button>`).join('')}</div></div>` : ''}
      <div class="panel player-card">
        <div class="player-top">
          <div><h2>Tu torneo</h2><p class="streak-line"><b>Racha:</b> ${streakText(me)} ${pills(me.last)}</p></div>
          <div class="stat-row">
            <div class="tstat win"><b>${me.wins}</b><span>Victorias</span></div>
            <div class="tstat loss"><b>${me.losses}</b><span>Derrotas</span></div>
            <div class="tstat"><b>${me.ties}</b><span>Empates</span></div>
          </div>
        </div>
        ${!isTdf ? `<form class="my-deck-form" id="myDeckForm">
          <label>🃏 Mi deck en este torneo <span class="card-meta">(alimenta el metajuego de la página)</span></label>
          <div class="search-row"><select name="deck_id" id="myDeckSel"><option value="">Cargando tus decks…</option></select>
            <button class="btn small" type="submit">Guardar</button></div>
          <p class="card-meta" id="myDeckHint">${me.deck ? `Registrado: <b>${esc(me.deck)}</b>` : 'Elige uno de tus decks guardados.'}</p>
        </form>` : ''}
      </div>` : ''}

    ${d.can_manage && isTdf ? `
      <div class="panel organizer">
        <h2>Torneo importado de TOM</h2>
        <p class="muted">${t.status === 'running'
          ? 'Para que los jugadores vean su siguiente rival, sube el TDF actualizado cada vez que emparejes una ronda en TOM.'
          : 'Si corregiste algo en TOM, sube el TDF de nuevo y se reemplazan las rondas y resultados.'}</p>
        <div class="t-actions">
          <label class="btn primary" for="tdfUpdate">⬆ Actualizar con TDF nuevo</label>
          <input type="file" id="tdfUpdate" accept=".tdf,.xml" hidden>
          <button class="btn danger" id="del">Quitar torneo</button>
        </div>
      </div>` : ''}

    ${d.can_manage && !isTdf && tKeys.get(id) && !t.organizer_username ? `<div class="panel host-link${viewTournament.fresh === String(id) ? ' fresh' : ''}">
      <h3>🔑 Tu enlace de organizador</h3>
      <p class="muted">Organizas este torneo sin cuenta: este enlace es la llave para administrarlo. Guárdalo (o mándatelo por WhatsApp) para abrirlo desde otro teléfono o computadora. No lo compartas con los jugadores.</p>
      <div class="search-row"><input id="hostLink" readonly value="${esc(`${location.origin}${location.pathname}#/torneo/${id}?llave=${encodeURIComponent(tKeys.get(id))}`)}">
        <button type="button" class="btn small primary" id="copyHost">Copiar</button></div>
      <p class="card-meta">Para el público, comparte el enlace normal del torneo: <b>${esc(`${location.origin}${location.pathname}#/torneo/${id}`)}</b></p>
    </div>` : ''}
    ${d.can_manage && !isTdf ? organizerPanel(d) : ''}

    ${t.status === 'finished' ? standingsHTML : ''}

    ${d.rounds.length && t.status === 'running' ? `<div class="find-table"><label>🔎 ¿Dónde me toca? <input type="search" id="findMe" placeholder="Escribe tu nombre o usuario…" autocomplete="off"></label><span id="findOut" class="muted"></span></div>` : ''}
    ${d.rounds.length ? [...d.rounds].reverse().map(r => `
      <div class="round-head"><h2>${esc(r.label || `Ronda ${r.round}`)}${multiCat ? ` · ${esc(r.category)}` : ''}${r.round === lastRound[r.category || ''] && t.status === 'running' ? ' <span class="badge t-running">en curso</span>' : ''}</h2>
        ${!isTdf && d.can_manage && !(r.round === t.current_round && t.status === 'running')
          ? `<button type="button" class="btn small ${editRounds.has(r.round) ? 'primary' : ''}" data-edit-round="${r.round}">${editRounds.has(r.round) ? '✔ Listo' : '✏️ Corregir resultados'}</button>` : ''}</div>
      <div class="panel" style="overflow-x:auto">
        <table class="mine pairings"><thead><tr><th>Mesa</th><th>Jugador 1</th><th></th><th>Jugador 2</th><th>Resultado</th></tr></thead>
        <tbody>${r.matches.map(m => `<tr class="${[m.player1, m.player2].some(isMe) ? 'mine-row' : ''}">
          <td>${m.table_no}</td><td>${nameOf(m.player1)}</td><td class="muted">vs</td>
          <td>${m.bye ? '<span class="muted">— bye —</span>' : nameOf(m.player2)}</td><td>${resultCell(m, r.round)}${m.report ? ` <small class="rep ${m.report.conflict ? 'bad' : ''}">${m.report.conflict ? '⚠️ reportes distintos' : '1 de 2 reportó'}</small>` : ''}</td></tr>`).join('')}</tbody></table>
      </div>`).join('') : ''}

    ${t.status !== 'finished' ? standingsHTML : ''}

    <h2>${isTdf ? 'Jugadores' : 'Jugadores inscritos'} (${d.players.length})</h2>
    ${isTdf ? '<p class="muted">Los jugadores con cuenta en la app aparecen con su usuario; los demás, con nombre e inicial del apellido.</p>' : ''}
    ${d.players.length ? `<div class="panel" style="overflow-x:auto">
      <table class="mine"><thead><tr><th>Jugador</th>${isTdf ? '<th>Categoría</th>' : '<th>Zona</th><th>Deck</th>'}${d.can_manage ? `<th>${d.rules?.game === 'yugioh' ? 'CARD GAME ID' : 'ID Pokémon'}</th>` : ''}${d.can_manage && !isTdf ? '<th></th>' : ''}</tr></thead>
      <tbody>${d.players.map(p => `<tr class="${isMe(p) ? 'mine-row' : ''}${p.dropped ? ' dropped' : ''}"><td>${nameOf(p)}${p.dropped ? ` <span class="badge cond">Retirado R${p.dropped}</span>` : ''}</td><td>${esc((isTdf ? p.category : p.location) || '—')}</td>${isTdf ? '' : `<td>${esc(p.deck || '—')}</td>`}${d.can_manage ? `<td class="mono">${p.guest ? '<span class="muted">—</span>' : esc((d.rules?.game === 'yugioh' ? p.konami_id : p.pokemon_id) || '—')}</td>` : ''}${d.can_manage && !isTdf ? `<td class="actions">${t.status === 'registration' ? `<button class="btn small" data-rm="${esc(p.user_id)}">Quitar</button>` : p.dropped ? `<button class="btn small" data-undrop="${esc(p.user_id)}">Reactivar</button>` : t.status === 'running' ? `<button class="btn small" data-drop="${esc(p.user_id)}">Dar de baja</button>` : ''}</td>` : ''}</tr>`).join('')}</tbody></table>
    </div>` : '<p class="muted">Todavía no hay jugadores inscritos.</p>'}`;

  const reload = () => viewTournament(id);
  // Reporte de resultado por el jugador
  document.getElementById('selfReport')?.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-report]'); if (!b) return;
    if (b.dataset.report !== 'win' && !confirm(`¿Confirmas: ${b.textContent.trim()}?`)) return;
    try {
      const r = await api(`/api/tournaments/${id}/report`, { method: 'POST', body: { outcome: b.dataset.report } });
      toast({ confirmed: '✔ Resultado confirmado por los dos', waiting: 'Reportado: falta que tu rival confirme', conflict: '⚠️ No coincide con lo que reportó tu rival' }[r.status]);
      reload();
    } catch (err) { toast(err.message); }
  });
  // ¿Dónde me toca?: busca al jugador en la ronda en curso
  const findMe = document.getElementById('findMe');
  if (findMe) {
    const cur = d.rounds.filter(r => r.round === t.current_round);
    const norm2 = x => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    findMe.addEventListener('input', () => {
      const q = norm2(findMe.value.trim());
      $app.querySelectorAll('.pairings tr.found').forEach(tr => tr.classList.remove('found'));
      if (q.length < 2) { document.getElementById('findOut').textContent = ''; return; }
      const hits = [];
      for (const r of cur) for (const m of r.matches) for (const [pl, vs] of [[m.player1, m.player2], [m.player2, m.player1]]) {
        if (pl && norm2(`${pl.display_name} ${pl.username || ''}`).includes(q)) hits.push(m.bye ? `${pl.display_name}: bye` : `${pl.display_name}: mesa ${m.table_no} vs ${vs?.display_name || '—'}`);
      }
      document.getElementById('findOut').textContent = hits.slice(0, 3).join(' · ') || 'No encontrado en la ronda en curso';
      const tables = new Set(cur.flatMap(r => r.matches.filter(m => [m.player1, m.player2].some(pl => pl && norm2(`${pl.display_name} ${pl.username || ''}`).includes(q))).map(m => m.table_no)));
      const first = [...$app.querySelectorAll('.pairings')][0];
      first?.querySelectorAll('tbody tr').forEach(tr => { if (tables.has(Number(tr.cells[0].textContent))) tr.classList.add('found'); });
      first?.querySelector('tr.found')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  }
  const act = (elId, fn) => document.getElementById(elId)?.addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try { await fn(); } catch (err) { document.getElementById('err').textContent = err.message; e.currentTarget.disabled = false; }
  });
  // Mi deck en este torneo (sugerencias: metajuego y mis decks guardados)
  const deckForm = document.getElementById('myDeckForm');
  if (deckForm) {
    const game = d.rules?.game || 'pokemon';
    api('/api/decks').then(({ decks }) => {
      const mine = decks.filter(x => x.game === game);
      const sel = document.getElementById('myDeckSel');
      if (!mine.length) {
        sel.innerHTML = '<option value="">No tienes decks de este juego</option>'; sel.disabled = true;
        document.getElementById('myDeckHint').innerHTML = `${me.deck ? `Registrado: <b>${esc(me.deck)}</b> · ` : ''}<a href="#/decks/nuevo">Arma y guarda tu deck</a> para poder registrarlo.`;
        deckForm.querySelector('button').disabled = true;
        return;
      }
      sel.innerHTML = `<option value="">— Elige tu deck —</option>${mine.map(x => `<option value="${esc(x.id)}" ${x.name === me.deck ? 'selected' : ''}>${esc(x.name)} · ${x.summary.total} cartas${x.summary.valid ? ' ✔' : ''}</option>`).join('')}`;
    }).catch(() => { document.getElementById('myDeckSel').innerHTML = '<option value="">No se pudieron cargar tus decks</option>'; });
    deckForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await api(`/api/tournaments/${id}/deck`, { method: 'PUT', body: { deck_id: deckForm.deck_id.value } }); toast('Deck registrado'); reload(); }
      catch (err) { document.getElementById('err').textContent = err.message; }
    });
  }
  act('join', async () => { await api(`/api/tournaments/${id}/join`, { method: 'POST' }); toast('¡Inscrito! Suerte en la arena'); reload(); });
  act('leave', async () => { await api(`/api/tournaments/${id}/leave`, { method: 'POST' }); toast('Saliste del torneo'); reload(); });
  act('nextRound', async () => { const { round } = await api(`/api/tournaments/${id}/rounds`, { method: 'POST' }); toast(`Ronda ${round} emparejada`); reload(); });
  act('finish', async () => {
    if (!confirm('¿Finalizar el torneo? Ya no se podrán generar más rondas.')) { document.getElementById('finish').disabled = false; return; }
    await api(`/api/tournaments/${id}/finish`, { method: 'POST' }); toast('Torneo finalizado'); reload();
  });
  act('del', async () => {
    const msg = isTdf ? '¿Quitar este torneo importado? Podrás volver a importarlo con el TDF.' : '¿Borrar este torneo con todas sus rondas y resultados? No se puede deshacer.';
    if (!confirm(msg)) { document.getElementById('del').disabled = false; return; }
    await api(`/api/tournaments/${id}`, { method: 'DELETE' }); toast(isTdf ? 'Torneo quitado' : 'Torneo borrado'); go('#/torneos');
  });
  document.getElementById('tdfUpdate')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      await uploadTdf(file);
      toast('Torneo actualizado con el TDF nuevo'); reload();
    } catch (err) { document.getElementById('err').textContent = err.message; }
  });
  $app.querySelectorAll('[data-res]').forEach(s => s.addEventListener('change', async () => {
    try {
      await api(`/api/tournaments/${id}/matches/${s.dataset.res}`, { method: 'PUT', body: { result: s.value } });
      toast('Resultado guardado'); reload();
    } catch (err) { document.getElementById('err').textContent = err.message; }
  }));
  $app.querySelectorAll('[data-edit-round]').forEach(b => b.addEventListener('click', () => {
    if (viewTournament.editing?.id !== id) viewTournament.editing = { id, rounds: new Set() };
    const r = Number(b.dataset.editRound);
    viewTournament.editing.rounds.has(r) ? viewTournament.editing.rounds.delete(r) : viewTournament.editing.rounds.add(r);
    reload();
  }));
  bindPokemonIdForm(reload);
  bindKonamiIdForm(reload);
  if (d.can_manage && !isTdf) bindOrganizer(d, id, reload);
  document.getElementById('copyHost')?.addEventListener('click', async () => {
    const inp = document.getElementById('hostLink');
    try { await navigator.clipboard.writeText(inp.value); } catch { inp.select(); document.execCommand('copy'); }
    toast('Enlace de organizador copiado');
  });
  viewTournament.fresh = null;
  if (!isTdf && t.status === 'running' && d.timer) bindTimer(d, id, reload);
}

// ---------- Reloj de la ronda ----------
function timerControls(d) {
  if (!d.can_manage) return '';
  const min = d.tournament.config?.round_minutes || 50;
  return `<div class="timer-controls">
    <button type="button" class="btn small primary only-idle" data-tact="start">▶ Iniciar ${min} min</button>
    <button type="button" class="btn small only-running" data-tact="pause">⏸ Pausar</button>
    <button type="button" class="btn small primary only-paused" data-tact="resume">▶ Reanudar</button>
    <button type="button" class="btn small not-idle not-ended" data-tact="add" data-min="-1">−1 min</button>
    <button type="button" class="btn small not-idle" data-tact="add" data-min="1">+1 min</button>
    <button type="button" class="btn small not-idle" data-tact="add" data-min="5">+5 min</button>
    <button type="button" class="btn small not-idle" data-tact="start" data-confirm="1">↺ Reiniciar</button>
  </div>`;
}
const alertsLabel = () => alertsEnabled() ? '🔔 Avisos activados' : '🔕 Activar avisos';

function timerPanel(d, id) {
  const t = d.tournament;
  return `<div class="panel timer-panel" data-timer-host data-state="${d.timer.status}">
    <div class="tp-head">
      <div><h2>⏱ ${t.phase === 'top' ? 'Top cut · ' : ''}Ronda ${t.current_round}</h2>
        <p class="card-meta">${d.timer.status === 'idle' ? 'El reloj arranca al generar la ronda.' : 'Al llegar a cero suena una alarma en los teléfonos con los avisos activados.'}</p></div>
      <div class="tp-links">
        <button type="button" class="btn small" data-alerts>${alertsLabel()}</button>
        <a class="btn small" href="#/torneo/${id}/reloj">🖥 Pantalla grande</a>
      </div>
    </div>
    ${clockHTML()}
    ${timerControls(d)}
  </div>`;
}

function bindTimer(d, id, reload) {
  const t = d.tournament;
  startRoundTimer({ id, timer: d.timer, serverNow: d.server_now, game: d.rules?.game || 'pokemon', name: t.name,
                    round: t.current_round, onRoundChange: reload });
  $app.querySelectorAll('[data-alerts]').forEach(b => b.addEventListener('click', async () => {
    if (alertsEnabled()) { disableAlerts(); toast('Avisos desactivados'); }
    else {
      await enableAlerts();
      toast('Notification' in window && Notification.permission === 'denied'
        ? 'Sonará la alarma, pero el navegador bloqueó las notificaciones' : 'Te avisaremos a los 5 minutos y al terminar la ronda');
    }
    $app.querySelectorAll('[data-alerts]').forEach(x => { x.textContent = alertsLabel(); });
  }));
  $app.querySelectorAll('[data-tact]').forEach(b => b.addEventListener('click', async () => {
    if (b.dataset.confirm && !confirm('¿Reiniciar el reloj de la ronda desde el tiempo completo?')) return;
    b.disabled = true;
    try {
      const r = await api(`/api/tournaments/${id}/timer`, { method: 'POST', body: { action: b.dataset.tact, minutes: Number(b.dataset.min) || undefined } });
      applyTimer(r);
    } catch (err) { toast(err.message); }
    b.disabled = false;
  }));
}

// Reloj a pantalla completa para proyectarlo en la tienda
async function viewTournamentClock(id) {
  const d = await api(`/api/tournaments/${id}`);
  const t = d.tournament;
  if (t.source === 'tdf' || t.status !== 'running' || !d.timer) {
    $app.innerHTML = `<div class="empty">El reloj aparece cuando el torneo tiene una ronda en curso. <br><a href="#/torneo/${id}">Volver al torneo</a></div>`;
    return;
  }
  document.body.classList.add('clock-mode');
  window.addEventListener('hashchange', () => document.body.classList.remove('clock-mode'), { once: true });
  $app.innerHTML = `<div class="big-clock" data-timer-host data-state="${d.timer.status}">
    <div class="bc-top"><a href="#/torneo/${id}">← ${esc(t.name)}</a>
      <div class="tp-links"><button type="button" class="btn small" data-alerts>${alertsLabel()}</button>
        <button type="button" class="btn small" id="fullscreen">⛶ Pantalla completa</button></div></div>
    <h1>${t.phase === 'top' ? 'Top cut · ' : ''}Ronda ${t.current_round}${t.rounds && t.phase !== 'top' ? ` <span>de ${t.rounds}</span>` : ''}</h1>
    ${clockHTML({ big: true })}
    ${timerControls(d)}
  </div>`;
  document.getElementById('fullscreen').addEventListener('click', () => {
    document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {});
  });
  bindTimer(d, id, () => viewTournamentClock(id));
}

// ---------- Panel de organizador (torneos de la app) ----------
function organizerPanel(d) {
  const t = d.tournament, R = d.rules;
  const swissDone = t.rounds && t.current_round >= t.rounds && t.phase !== 'top';
  const curPlayers = t.current_round ? (d.rounds.find(r => r.round === t.current_round)?.matches || [])
    .flatMap(m => [m.player1, m.player2]).filter(Boolean) : [];
  const topRound = d.rounds.filter(r => r.topcut).slice(-1)[0];
  const topDone = topRound && topRound.matches.length === 1 && topRound.matches[0].result;
  return `
    <div class="panel organizer">
      <div class="panel-title"><h2>🛠️ Panel de organizador</h2><span class="badge ${R.game}">${esc(R.label)}</span></div>
      <div class="org-stats">
        <div><span>Jugadores activos</span><b>${d.players.filter(p => !p.dropped).length}</b></div>
        <div><span>Rondas de suizo</span><b>${t.current_round && t.phase !== 'top' ? `${t.current_round} / ` : ''}${R.rounds || '—'}</b><small>${t.rounds ? 'fijadas' : `automático: ${R.recommended.rounds || '—'}`}</small></div>
        <div><span>Top cut</span><b>${R.top_cut ? `Top ${R.top_cut}` : 'Ninguno'}</b><small>${t.config?.top_cut === 'auto' || t.config?.top_cut === undefined ? 'según la tabla oficial' : 'elegido'}</small></div>
        <div><span>Partidas</span><b>${t.config?.best_of === 1 ? 'A 1 juego' : 'Mejor de 3'}</b><small>${t.config?.round_minutes || 50} min por ronda</small></div>
      </div>
      <p class="muted">${t.status === 'registration' ? 'Agrega o espera a los jugadores. Al generar la ronda 1 se cierran las inscripciones y se emparejan al azar.'
        : t.phase === 'top' ? 'Top cut en curso: captura al ganador de cada partida y genera la siguiente ronda hasta la final.'
        : t.status === 'running' ? (swissDone ? `Terminó el suizo. ${R.top_cut ? `Inicia el top ${R.top_cut} o finaliza el torneo.` : 'Ya puedes finalizar el torneo.'}`
          : 'Captura los resultados; cuando estén completos genera la siguiente ronda (suizo por puntos, sin revanchas).')
        : 'Torneo terminado. Puedes reabrirlo para corregir algo.'}</p>
      <div class="t-actions">
        ${t.status !== 'finished' && !swissDone && !(t.phase === 'top' && topDone)
          ? `<button class="btn primary" id="nextRound" ${t.status === 'running' && !d.round_complete ? 'disabled' : ''}>${t.status === 'registration' ? 'Empezar · generar ronda 1' : t.phase === 'top' ? 'Siguiente ronda del top cut' : `Generar ronda ${t.current_round + 1}`}</button>` : ''}
        ${t.status === 'running' && swissDone && R.top_cut ? `<button class="btn primary" id="startTop" ${d.round_complete ? '' : 'disabled'}>Iniciar top ${R.top_cut}</button>` : ''}
        ${t.status === 'running' ? `<button class="btn" id="finish" ${d.round_complete ? '' : 'disabled'}>Finalizar torneo</button>` : ''}
        ${t.status === 'finished' ? '<button class="btn" id="reopen">Reabrir torneo</button>' : ''}
      </div>
      ${t.current_round ? `
      <details class="manual org-tools"><summary>🔧 Corregir la ronda ${t.current_round}</summary>
        <div class="t-actions">
          ${t.phase !== 'top' ? '<button class="btn small" id="repair">Rehacer emparejamientos</button>' : ''}
          <button class="btn small danger" id="undoRound">Deshacer ronda ${t.current_round}</button>
        </div>
        <p class="card-meta">Rehacer vuelve a emparejar la ronda actual (borra sus resultados). Deshacer la quita por completo y regresa a la ronda anterior.</p>
        ${curPlayers.length > 2 ? `<div class="swap-row"><label>Intercambiar de lugar a</label>
          <select id="swapA">${curPlayers.map(p => `<option value="${esc(p.user_id)}">${esc(p.display_name)}</option>`).join('')}</select>
          <span>con</span><select id="swapB">${curPlayers.map((p, i) => `<option value="${esc(p.user_id)}" ${i === 1 ? 'selected' : ''}>${esc(p.display_name)}</option>`).join('')}</select>
          <button class="btn small" id="swap">Intercambiar</button></div>` : ''}
        <p class="card-meta">Para cambiar el resultado de una ronda pasada, usa el botón <b>✏️ Corregir resultados</b> junto a esa ronda; la clasificación se recalcula sola.</p>
      </details>` : ''}
      ${t.status !== 'finished' ? `
      <div class="add-player">
        <h3>➕ Agregar jugadores${t.status === 'running' ? ' <small class="muted">(entran desde la siguiente ronda)</small>' : ''}</h3>
        <div class="segmented" id="addMode"><button type="button" data-mode="guest" class="active">Sin cuenta</button><button type="button" data-mode="user">Con cuenta en Macai</button></div>
        <form id="guestForm" class="add-mode" data-mode="guest">
          <textarea name="names" rows="3" maxlength="4000" placeholder="Escribe un nombre por renglón&#10;ej. Ana López&#10;Carlos R."></textarea>
          <div class="t-actions"><button class="btn primary small">Agregar</button><span class="card-meta">Solo se pide el nombre. Sus resultados los capturas tú.</span></div>
        </form>
        <div class="add-mode" data-mode="user" hidden>
          <div class="search-row"><input id="playerSearch" type="search" placeholder="Busca por usuario o nombre…" autocomplete="off"></div>
          <div id="playerResults" class="player-results"></div>
          <p class="card-meta">Los jugadores con cuenta ven su mesa, reportan su resultado y suman al ranking.</p>
        </div>
      </div>` : ''}
      <details class="manual org-tools"><summary>⚙️ Configuración del torneo</summary>
        <form id="tEdit" class="t-form">${tournamentFields({ ...t, starts_at: String(t.starts_at).slice(0, 16) })}
          <div class="t-actions"><button class="btn primary small">Guardar cambios</button><button type="button" class="btn small danger" id="del">Borrar torneo</button></div>
        </form>
      </details>
    </div>`;
}

function bindOrganizer(d, id, reload) {
  const call = async (path, opts, msg) => {
    try { await api(`/api/tournaments/${id}${path}`, opts); toast(msg); reload(); }
    catch (err) { document.getElementById('err').textContent = err.message; toast(err.message); }
  };
  const on = (elId, fn) => document.getElementById(elId)?.addEventListener('click', fn);
  on('startTop', () => call('/topcut', { method: 'POST', body: {} }, `Top ${d.rules.top_cut} emparejado`));
  on('reopen', () => call('/reopen', { method: 'POST' }, 'Torneo reabierto'));
  on('repair', () => confirm('¿Rehacer los emparejamientos de la ronda actual? Se borran sus resultados.') && call('/rounds/current/repair', { method: 'POST' }, 'Ronda emparejada de nuevo'));
  on('undoRound', () => confirm(`¿Deshacer la ronda ${d.tournament.current_round}? Se borran sus emparejamientos y resultados.`) && call('/rounds/current', { method: 'DELETE' }, 'Ronda deshecha'));
  on('swap', () => call('/rounds/current/swap', { method: 'POST', body: { a: document.getElementById('swapA').value, b: document.getElementById('swapB').value } }, 'Jugadores intercambiados'));
  $app.querySelectorAll('[data-rm]').forEach(b => b.addEventListener('click', () => confirm('¿Quitar a este jugador del torneo?') && call(`/players/${b.dataset.rm}`, { method: 'DELETE' }, 'Jugador quitado')));
  $app.querySelectorAll('[data-drop]').forEach(b => b.addEventListener('click', () => confirm('¿Dar de baja a este jugador? Ya no se le empareja; su récord se conserva.') && call(`/players/${b.dataset.drop}`, { method: 'DELETE' }, 'Jugador dado de baja')));
  $app.querySelectorAll('[data-undrop]').forEach(b => b.addEventListener('click', () => call(`/players/${b.dataset.undrop}?undo=1`, { method: 'DELETE' }, 'Jugador reactivado')));

  // Agregar jugadores: sin cuenta (por nombre) o registrados (búsqueda)
  document.getElementById('addMode')?.addEventListener('click', e => {
    const b = e.target.closest('[data-mode]'); if (!b) return;
    $app.querySelectorAll('#addMode button').forEach(x => x.classList.toggle('active', x === b));
    $app.querySelectorAll('.add-mode').forEach(x => { x.hidden = x.dataset.mode !== b.dataset.mode; });
    $app.querySelector(`.add-mode[data-mode="${b.dataset.mode}"] textarea, .add-mode[data-mode="${b.dataset.mode}"] input`)?.focus();
  });
  document.getElementById('guestForm')?.addEventListener('submit', async e => {
    e.preventDefault();
    const names = e.target.names.value.split('\n').map(x => x.trim()).filter(Boolean);
    if (!names.length) return;
    try {
      const r = await api(`/api/tournaments/${id}/players`, { method: 'POST', body: { guest_names: names } });
      toast(r.added === 1 ? 'Jugador agregado' : `${r.added} jugadores agregados`); reload();
    } catch (err) { toast(err.message); document.getElementById('err').textContent = err.message; }
  });
  const input = document.getElementById('playerSearch'), out = document.getElementById('playerResults');
  let timer;
  input?.addEventListener('input', () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2) { out.innerHTML = ''; return; }
    timer = setTimeout(async () => {
      const { users } = await api(`/api/users-search?q=${encodeURIComponent(q)}&t=${encodeURIComponent(id)}`);
      const inT = new Set(d.players.map(p => String(p.user_id)));
      const needId = d.tournament.config?.require_id !== false;
      out.innerHTML = users.map(u => {
        const has = d.rules.game === 'yugioh' ? u.has_konami_id : u.has_pokemon_id;
        return `<div class="pr-row"><span><b>${esc(u.display_name)}</b> <span class="muted">@${esc(u.username)}${u.location ? ' · ' + esc(u.location) : ''}</span>
          ${has ? '<span class="badge legal">ID vinculado</span>' : '<span class="badge cond">Sin ID</span>'}</span>
          ${inT.has(String(u.id)) ? '<span class="card-meta">Ya inscrito</span>' : `<button class="btn small" data-add="${esc(u.id)}" ${needId && !has ? 'title="Necesita vincular su ID"' : ''}>Agregar</button>`}</div>`;
      }).join('') || '<p class="card-meta">Sin coincidencias. Si no tiene cuenta, agrégalo en <b>Sin cuenta</b> solo con su nombre.</p>';
      out.querySelectorAll('[data-add]').forEach(b => b.addEventListener('click', () => call('/players', { method: 'POST', body: { user_id: b.dataset.add } }, 'Jugador agregado')));
    }, 250);
  });

  // Configuración
  const f = document.getElementById('tEdit');
  if (f) {
    bindTournamentFields(f);
    f.addEventListener('submit', e => { e.preventDefault(); call('', { method: 'PUT', body: tournamentBody(f) }, 'Configuración guardada'); });
  }
}

// Lee el archivo TDF en el navegador y lo manda al servidor (que lo valida y lo interpreta)
async function uploadTdf(file) {
  if (file.size > 4 * 1024 * 1024) throw new Error('El archivo es demasiado grande para ser un TDF.');
  const tdf = await file.text();
  if (!/<tournament\b/.test(tdf)) throw new Error('Ese archivo no parece un TDF de TOM.');
  return api('/api/tournaments/import-tdf', { method: 'POST', body: { tdf } });
}

function viewTdfImport() {
  if (!requireLogin()) return;
  const pid = currentUser.pokemon_id;
  $app.innerHTML = `
    <p><a href="#/torneos">← Torneos</a></p>
    <div class="panel form-wide">
      <h1>Importar torneo de TOM</h1>
      <p class="muted">Sube el archivo <b>.tdf</b> que genera TOM (Tournament Operations Manager), el mismo que se sube a Play! Tools.
        El torneo queda con todas sus rondas, resultados y la clasificación oficial, y aparece en el historial de cada jugador
        que tenga su ID de jugador vinculado en la app.</p>
      <ul class="card-meta tdf-notes">
        <li>Lo puede subir el organizador o cualquier jugador que aparezca en el archivo (tu ID debe estar en el TDF).</li>
        <li>Si el torneo ya existe, se actualiza: súbelo después de emparejar cada ronda para que los jugadores vean su siguiente rival.</li>
        <li>No se guardan las fechas de nacimiento del archivo. Quien no tenga cuenta aparece con nombre e inicial del apellido.</li>
      </ul>
      ${pid ? `
        <label class="drop" id="drop" for="tdfFile">
          <span class="drop-icon">⬆</span>
          <b>Elige o arrastra aquí el archivo .tdf</b>
          <span class="card-meta">Tu ID de jugador vinculado: ${esc(pid)}</span>
        </label>
        <input type="file" id="tdfFile" accept=".tdf,.xml" hidden>`
      : `<p><b>Primero vincula tu ID de jugador Pokémon:</b></p>${pokemonIdForm('')}`}
      <div class="error" id="err"></div>
    </div>`;
  bindPokemonIdForm(viewTdfImport);
  const input = document.getElementById('tdfFile');
  if (!input) return;
  const send = async (file) => {
    const err = document.getElementById('err');
    const drop = document.getElementById('drop');
    err.textContent = ''; drop.classList.add('busy');
    try {
      const { tournament, updated } = await uploadTdf(file);
      toast(updated ? 'Torneo actualizado' : '¡Torneo importado!'); go(`#/torneo/${tournament.id}`);
    } catch (e) { err.textContent = e.message; drop.classList.remove('busy'); }
  };
  input.addEventListener('change', () => { if (input.files[0]) send(input.files[0]); input.value = ''; });
  const drop = document.getElementById('drop');
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) send(e.dataTransfer.files[0]); });
}

// ---------- Decks ----------

const deckValue = (s) => (s.value_mxn ? money(s.value_mxn) : s.value_usd ? usd(s.value_usd) : '');
const deckStatus = (s, game) => (s.valid
  ? '<span class="badge legal">✔ Completo</span>'
  : `<span class="badge cond">${s.total} / ${game === 'pokemon' ? 60 : '40-60'}</span>`);

function deckTile(d) {
  const s = d.summary;
  return `
    <a class="deck-tile" href="#/decks/${d.id}">
      <div class="deck-cover">${safeImg(s.cover) ? `<img src="${esc(s.cover)}" alt="" loading="lazy">` : '<span class="placeholder">🃏</span>'}</div>
      <div class="deck-info">
        <div><span class="badge ${d.game}">${GAME_LABEL[d.game]}</span> ${deckStatus(s, d.game)}
          ${d.is_public ? '<span class="badge cond" title="Cualquiera con el enlace puede verlo">🌐 Público</span>' : ''}</div>
        <div class="card-name">${esc(d.name)}</div>
        <div class="card-meta">${s.total} cartas${deckValue(s) ? ` · ≈ ${deckValue(s)}` : ''} · ${fmtDay(d.updated_at)}</div>
      </div>
    </a>`;
}

async function viewDecks() {
  if (!requireLogin()) return;
  const { decks } = await api('/api/decks');
  $app.innerHTML = `
    ${sectionBar('decks', 'misdecks', curGame())}
    <div class="page-head">
      <div><h1>🃏 Mis decks</h1><p class="muted">Arma tus decks de Pokémon y Yu-Gi-Oh!, guárdalos y compártelos si quieres.</p></div>
      <div class="t-actions"><a class="btn" href="#/decks/comunidad">🌐 Decks de la comunidad</a><a class="btn primary" href="#/decks/nuevo">+ Nuevo deck</a></div>
    </div>
    ${decks.length ? `<div class="deck-grid">${decks.map(deckTile).join('')}</div>`
      : `<div class="empty">Aún no tienes decks. <a href="#/decks/nuevo">Arma el primero</a>: busca cartas y agrégalas,
         o pega una lista exportada de Pokémon TCG Live.</div>`}`;
}

// Fila de una carta dentro de un deck (constructor y vista)
const deckThumb = (c) => (safeImg(c.image)
  ? `<img src="${esc(c.image)}" alt="" loading="lazy">` : `<span class="no-img">${c.category === 'energy' ? '⚡' : '✦'}</span>`);

// Grupos para mostrar: Pokémon por tipo de carta; Yu-Gi-Oh! por sección (y dentro, por tipo)
function deckGroups(game, cards) {
  if (game === 'pokemon') {
    const sorted = sortPokemonDeck(cards);
    return ['pokemon', 'trainer', 'energy', '']
      .map(k => ({ key: k, label: k === 'trainer' ? 'Entrenadores' : CATEGORY_LABEL[k], cards: sorted.filter(c => (c.category || '') === k) }))
      .filter(g => g.cards.length);
  }
  const sorted = sortYgoDeck(cards);
  return SECTIONS.yugioh.map(s => ({ key: s, label: SECTION_LABEL[s], cards: sorted.filter(c => (c.section || 'main') === s) }))
    .filter(g => g.cards.length);
}

// Yu-Gi-Oh!: "18 monstruos · 14 mágicas · 8 trampas" (principal y side) o "6 Fusión · 4 Xyz · 5 Link" (Extra)
function ygoBreakdown(list, sec) {
  const n = f => list.filter(f).reduce((a, c) => a + c.qty, 0);
  const parts = sec === 'extra'
    ? YGO_FRAMES.map(f => [n(c => c.frame === f), YGO_FRAME_LABEL[f]])
    : [[n(c => c.category === 'monster' || c.category === 'extra'), 'monstruos'], [n(c => c.category === 'spell'), 'mágicas'], [n(c => c.category === 'trap'), 'trampas']];
  const shown = parts.filter(([k]) => k);
  return shown.length ? `<small class="tr-break">${shown.map(([k, t]) => `${k} ${t}`).join(' · ')}</small>` : '';
}

// "8 partidarios · 18 objetos · 4 estadios" (solo con las cartas que ya traen su tipo de entrenador)
function trainerBreakdown(list) {
  const parts = TRAINER_TYPES.map(t => [t, list.filter(c => c.trainer_type === t).reduce((n, c) => n + c.qty, 0)]).filter(([, n]) => n);
  return parts.length ? `<small class="tr-break">${parts.map(([t, n]) => `${n} ${TRAINER_LABEL[t].toLowerCase()}`).join(' · ')}</small>` : '';
}

function summaryBox(game, s, fx) {
  const counts = game === 'pokemon' ? `<b>${s.total}</b> / 60 cartas`
    : `Principal <b>${s.counts.main}</b> · Extra <b>${s.counts.extra}</b> · Side <b>${s.counts.side}</b>`;
  return `
    <div class="deck-summary ${s.valid ? 'ok' : ''}">
      <div class="deck-count">${counts} ${s.valid ? '<span class="badge legal">✔ Deck completo</span>' : ''}</div>
      <div class="meter"><span style="width:${Math.min(100, Math.round(((game === 'pokemon' ? s.total : s.counts.main) / (game === 'pokemon' ? 60 : 40)) * 100))}%"></span></div>
      ${s.issues.length ? `<ul class="deck-issues">${s.issues.map(i => `<li>${esc(i)}</li>`).join('')}</ul>` : ''}
      ${s.value_usd ? `<div class="card-meta">Valor estimado: <b>${s.value_mxn ? money(s.value_mxn) : usd(s.value_usd)}</b>
        (${usd(s.value_usd)} en TCGplayer${fx ? `, ${fxNote(fx)}` : ''})${s.unpriced_cards ? ` · ${s.unpriced_cards} carta(s) sin precio` : ''}</div>` : ''}
    </div>`;
}

async function viewDeck(id) {
  const [{ deck: d, can_edit }, viewBan] = await Promise.all([api(`/api/decks/${id}`), loadBanMap()]);
  const s = d.summary;
  const groups = deckGroups(d.game, d.cards);
  const flat = groups.flatMap(g => g.cards);
  $app.innerHTML = `
    <p>${can_edit ? '<a href="#/decks">← Mis decks</a>' : `<a href="#/vendedor/${encodeURIComponent(d.username)}">← Perfil de @${esc(d.username)}</a>`}</p>
    <div class="page-head">
      <div>
        <div><span class="badge ${d.game}">${GAME_LABEL[d.game]}</span> ${d.is_public ? '<span class="badge cond">🌐 Público</span>' : '<span class="badge cond">🔒 Privado</span>'}</div>
        <h1>${esc(d.name)}</h1>
        <p class="muted">De <a href="#/vendedor/${encodeURIComponent(d.username)}">@${esc(d.username)}</a> · actualizado ${fmtDay(d.updated_at)}</p>
        ${d.description ? `<p>${esc(d.description).replace(/\n/g, '<br>')}</p>` : ''}
      </div>
      <div class="t-actions">
        ${can_edit ? `<a class="btn primary" href="#/decks/${d.id}/editar">Editar</a>` : ''}
        <span id="deckSocial" class="t-actions"></span>
        <button class="btn" id="copyList">📋 Copiar lista</button>
        ${d.is_public ? '<button class="btn" id="shareDeck">🔗 Compartir</button>' : ''}
        ${can_edit || currentUser?.is_admin ? '<button class="btn danger" id="delDeck">Borrar</button>' : ''}
      </div>
    </div>
    <div class="panel">${summaryBox(d.game, s, s.fx)}
      ${groups.map(g => `
        <h2 class="deck-group">${esc(g.label)} <span class="muted">(${g.cards.reduce((n, c) => n + c.qty, 0)})</span>${g.key === 'trainer' ? trainerBreakdown(g.cards) : d.game === 'yugioh' ? ygoBreakdown(g.cards, g.key) : ''}</h2>
        <div class="deck-view-grid">${g.cards.map(c => `
          <button type="button" class="deck-card" data-i="${flat.indexOf(c)}" title="${esc(c.name)}" ${d.game === 'yugioh' && ygoPasscode(c) ? `data-ygo="${ygoPasscode(c)}"` : ''}>
            ${deckThumb(c)}<span class="qty">×${c.qty}</span>${d.game === 'yugioh' ? banBadge(banOf(viewBan, c), true) : ''}
            ${safeImg(c.image) ? '' : `<span class="deck-card-name">${esc(c.name)}</span>`}
          </button>`).join('')}</div>`).join('') || '<div class="empty">Este deck aún no tiene cartas.</div>'}
    </div>
    <div id="deckTools"></div>`;
  // Herramientas (cargan aparte): qué me falta según mi colección y dónde comprarlo, probabilidades, imagen
  if (d.is_public) import('./feat/community.js').then(m => m.mountDeckSocial(featCtx(), d, document.getElementById('deckSocial'))).catch(err => console.error(err));
  if (d.cards.length) import('./feat/deck-tools.js').then(m => m.mountDeckTools(featCtx(), d, { can_edit })).catch(err => console.error(err));

  // Tocar una carta la abre en grande (solo las que tienen imagen)
  const withImg = flat.filter(c => safeImg(c.image));
  const items = withImg.map(c => ({ url: safeImg(c.image_large) || c.image, label: `${c.qty}× ${c.name}${c.card_code ? ` · ${c.card_code}` : ''}` }));
  $app.querySelectorAll('.deck-card').forEach(b => b.addEventListener('click', () => {
    const at = withImg.indexOf(flat[b.dataset.i]);
    if (at >= 0) openLightbox(items, at);
  }));
  document.getElementById('copyList').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(deckToText(d.game, d.cards)); toast('Lista copiada'); }
    catch { prompt('Copia la lista:', deckToText(d.game, d.cards)); }
  });
  document.getElementById('shareDeck')?.addEventListener('click', async () => {
    const url = location.href;
    if (navigator.share) { navigator.share({ title: d.name, url }).catch(() => {}); return; }
    try { await navigator.clipboard.writeText(url); toast('Enlace copiado'); } catch { prompt('Copia el enlace:', url); }
  });
  document.getElementById('delDeck')?.addEventListener('click', async () => {
    if (!confirm(`¿Borrar el deck "${d.name}"? No se puede deshacer.`)) return;
    await api(`/api/decks/${d.id}`, { method: 'DELETE' });
    toast('Deck borrado'); go(can_edit ? '#/decks' : '#/');
  });
}

// Banlist TCG como mapa nombre → límite (se pide una vez por visita)
let banCache = null;
function loadBanMap() {
  banCache ??= api('/api/ygo/banlist').then(r => Object.fromEntries(r.cards.map(c => [c.name.toLowerCase(), c.limit]))).catch(() => { banCache = null; return null; });
  return banCache;
}
const banOf = (map, c) => map?.[String(c.name || '').toLowerCase()];

async function viewDeckEditor(id, newGame = 'pokemon') {
  if (!requireLogin()) return;
  const deck = id ? (await api(`/api/decks/${id}`)).deck : { name: '', game: newGame, description: '', is_public: false, cards: [] };
  if (id && String(deck.user_id) !== String(currentUser.id)) { $app.innerHTML = '<div class="empty">Este deck no es tuyo.</div>'; return; }
  let cards = deck.cards.map(c => ({ ...c }));
  let game = deck.game;
  let dirty = false;
  let fx = deck.summary?.fx || null;
  let view = localStorage.getItem('dbView') || 'grid';
  const history = [];                       // deshacer (Ctrl+Z): copias del deck antes de cada cambio
  const LIMIT = () => (game === 'pokemon' ? 4 : 3);
  const goal = () => (game === 'pokemon' ? 60 : 40);
  const back = id ? `#/decks/${id}` : newGame === 'yugioh' ? '#/yugioh/decks' : '#/decks';
  let banMap = null;
  loadBanMap().then(m => { banMap = m; if (m && document.getElementById('db')) paint(); });

  // Diseño (como los constructores modernos): barra con nombre y acciones; el deck a la izquierda como cuadrícula
  // de cartas y el buscador a la derecha. Se arrastran cartas entre los dos. En el teléfono, pestañas Deck / Buscar.
  $app.innerHTML = `
    <div class="db" id="db" data-pane="${cards.length ? 'deck' : 'search'}">
      <div class="db-top panel">
        <a class="db-back" href="${back}" data-cancel aria-label="Volver">←</a>
        <input id="dName" class="db-name" maxlength="60" value="${esc(deck.name)}" placeholder="Nombre del deck" aria-label="Nombre del deck">
        <div class="segmented db-game" id="dGame">${['pokemon', 'yugioh'].map(g => `<button type="button" class="${game === g ? 'active' : ''}" data-game="${g}">${GAME_LABEL[g]}</button>`).join('')}</div>
        <div class="db-actions">
          <button type="button" class="btn small" id="dbUndo" title="Deshacer (Ctrl+Z)" disabled>↶</button>
          <button type="button" class="btn small" id="dbSort" title="Ordenar (S)">⇅ Ordenar</button>
          <button type="button" class="btn small" id="dbView" title="Cambiar vista">${view === 'grid' ? '☰ Lista' : '▦ Cartas'}</button>
          <button type="button" class="btn small" id="dbImport">⬇ Importar</button>
          <button type="button" class="btn small" id="dbExport">⬆ Exportar</button>
          <button type="button" class="btn small" id="dbHand" title="Robar una mano de prueba">🎴 Mano</button>
          <button type="button" class="btn small" id="dbHelp" title="Atajos (H)">?</button>
          <button type="button" class="btn primary small" data-save>${id ? 'Guardar' : 'Guardar deck'}</button>
        </div>
        <details class="db-more">
          <summary>Notas y visibilidad</summary>
          <div class="db-more-body">
            <textarea id="dDesc" maxlength="1000" rows="2" placeholder="Estrategia, cambios pendientes, para qué torneo…">${esc(deck.description)}</textarea>
            <label class="switch"><input type="checkbox" id="dPublic" ${deck.is_public ? 'checked' : ''}><span class="switch-ui"></span>
              <span><b>Público</b><small>Visible con el enlace y en tu perfil</small></span></label>
          </div>
        </details>
      </div>
      <p class="error" id="dErr"></p>
      <div class="db-main">
        <section class="db-deck panel" id="dbDeck" aria-label="Tu deck">
          <div id="dSummary"></div>
          <div id="dList" class="db-list"></div>
          <details class="db-prob" id="dProb" hidden><summary>🎲 Probabilidades de tu mano inicial <small>starters, hand traps y bricks</small></summary><div id="dProbBody"></div></details>
        </section>
        <aside class="db-search panel" id="dbSearch" aria-label="Buscar cartas">
          <form id="dSearch" class="db-search-form">
            <input id="dq" type="search" placeholder="Buscar carta: Dragapult ex, Ultra Ball…" autocomplete="off" aria-label="Buscar cartas">
            <button class="btn primary small" type="submit">Buscar</button>
          </form>
          <div class="chips result-filter" id="dFilter"></div>
          <div class="db-results" id="dResults"><div class="db-empty-search">
            <b>Busca cartas para tu deck</b>
            <span>Toca una carta para agregarla, o arrástrala al deck.</span>
            <span class="only-desktop-inline">Clic derecho: +1 · Ctrl + clic derecho: +4 · Arrastra una carta del deck aquí para quitarla.</span>
          </div></div>
          <div class="db-trash">🗑 Suelta aquí para quitarla del deck</div>
        </aside>
      </div>
      <nav class="db-tabs" aria-label="Constructor">
        <button type="button" data-pane="deck">🃏 Deck <b id="dockCount">0/${goal()}</b></button>
        <button type="button" data-pane="search">🔍 Buscar</button>
        <button type="button" class="db-tab-save" data-save>💾</button>
      </nav>
    </div>`;

  const $db = document.getElementById('db'), $list = document.getElementById('dList'), $sum = document.getElementById('dSummary');
  const $res = document.getElementById('dResults'), $deckPane = document.getElementById('dbDeck'), $searchPane = document.getElementById('dbSearch');

  // ---------- Estado del deck ----------
  const snapshot = () => { history.push(JSON.stringify(cards)); if (history.length > 60) history.shift(); document.getElementById('dbUndo').disabled = false; };
  const touch = () => { dirty = true; paint(); };
  const copiesOf = (name) => cards.filter(c => c.name.toLowerCase() === name.toLowerCase()).reduce((n, c) => n + c.qty, 0);
  const sectionFor = (r, wanted) => (game === 'yugioh' ? (wanted || (r.category === 'extra' ? 'extra' : 'main')) : 'main');
  function addCopies(r, n = 1, wanted) {
    const section = sectionFor(r, wanted);
    const name = r.card_name || r.name;
    const basic = game === 'pokemon' && !!r.basic_energy;
    const room = basic ? n : Math.max(0, Math.min(n, LIMIT() - copiesOf(name)));
    if (!room) { toast(`Máximo ${LIMIT()} copias de ${name}`); return false; }
    snapshot();
    const existing = cards.find(c => (r.ref_id ? c.ref_id === r.ref_id : c.name === name && c.card_code === (r.card_code || '')) && c.section === section);
    if (existing) existing.qty = Math.min(MAX_QTY, existing.qty + room);
    else cards.push(r.card_name ? {
      ref_id: r.ref_id, name, set_name: r.set_name, card_code: r.card_code, set_code_short: r.set_code_short || '',
      image: r.image_small || r.image_url, image_large: r.image_url, category: r.category || '', basic_energy: basic,
      ...(game === 'yugioh' ? { frame: r.frame || '' } : {}),
      section, qty: room, price_usd: r.market_price || 0,
    } : { ...r, section, qty: room });
    if (room < n) toast(`Máximo ${LIMIT()} copias de ${name}`);
    touch(); return true;
  }
  function changeQty(i, delta) {
    const c = cards[i]; if (!c) return;
    if (delta > 0 && !(game === 'pokemon' && c.basic_energy) && copiesOf(c.name) >= LIMIT()) { toast(`Máximo ${LIMIT()} copias de ${c.name}`); return; }
    snapshot();
    c.qty = Math.min(MAX_QTY, c.qty + delta);
    if (c.qty < 1) cards.splice(i, 1);
    touch();
  }
  function setQty(i, n) {
    const c = cards[i]; if (!c) return;
    const max = game === 'pokemon' && c.basic_energy ? MAX_QTY : LIMIT() - (copiesOf(c.name) - c.qty);
    snapshot();
    if (n <= 0) cards.splice(i, 1); else c.qty = Math.min(n, max);
    touch();
  }
  function removeAll(i) { if (!cards[i]) return; snapshot(); cards.splice(i, 1); touch(); }
  // Datos de orden (fase, evolución, tipo de entrenador) para las cartas que aún no los tienen
  async function fillCardInfo() {
    const needs = cards.filter(c => !c.category || (c.category === 'pokemon' && !c.stage) || (c.category === 'trainer' && !c.trainer_type));
    if (!needs.length) return;
    try {
      const { info } = await api('/api/decks/card-info', { method: 'POST', body: { cards: needs.map(c => ({ name: c.name, ref_id: c.ref_id || '' })) } });
      for (const c of cards) {
        const i = info[c.name.trim().toLowerCase()]; if (!i) continue;
        if (!c.category && i.category) c.category = i.category;
        for (const f of ['stage', 'evolves_from', 'trainer_type', 'energy_type']) if (!c[f] && i[f]) c[f] = i[f];
      }
    } catch { /* sin conexión: se ordena con lo que haya */ }
  }
  // Yu-Gi-Oh!: completa tipo, marco (Fusión, Xyz…), imagen y código de las cartas importadas o guardadas sin esos datos
  async function fillYgoInfo() {
    const needs = cards.filter(c => !c.frame || !c.category || !c.image || !ygoPasscode(c));
    if (!needs.length) return;
    try {
      const { byId, byName } = await api('/api/decks/ygo-resolve', { method: 'POST', body: {
        ids: needs.map(ygoPasscode).filter(Boolean), names: needs.filter(c => !ygoPasscode(c)).map(c => c.name) } });
      for (const c of cards) {
        const r = byId[ygoPasscode(c)] || byName[c.name.trim().toLowerCase()];
        if (!r) continue;
        if (!c.frame) c.frame = r.frame;
        if (!c.category || (c.category !== r.category && !(c.section === 'side'))) c.category = r.category;
        if (!c.image) { c.image = r.image_small; c.image_large = r.image_url; }
        if (!ygoPasscode(c)) { c.ref_id = r.ref_id; c.name = r.card_name; }
        if (!c.price_usd && r.market_price) c.price_usd = r.market_price;
        // Una carta de Extra Deck que llegó al principal (lista en texto sin encabezados) se pasa al Extra
        if (r.category === 'extra' && (c.section || 'main') === 'main') c.section = 'extra';
      }
    } catch { /* sin conexión: se queda con lo que haya */ }
  }
  async function sortDeck({ quiet = false } = {}) {
    if (!cards.length) return;
    if (game === 'yugioh') {
      const btn = document.getElementById('dbSort'); btn.disabled = true;
      await fillYgoInfo();
      btn.disabled = false;
      snapshot();
      cards = mergeCards(sortYgoDeck(cards));
      touch(); if (!quiet) toast('Deck ordenado: monstruos, mágicas y trampas; Extra por Fusión, Sincronía, Xyz y Link');
      return;
    }
    if (game === 'pokemon') {
      const btn = document.getElementById('dbSort'); btn.disabled = true;
      await fillCardInfo();
      btn.disabled = false;
      snapshot();
      cards = sortPokemonDeck(cards);
      touch(); if (!quiet) toast('Deck ordenado: líneas evolutivas, entrenadores por tipo y energía');
      return;
    }
    snapshot();
    const order = ['pokemon', 'trainer', 'energy', 'monster', 'spell', 'trap', 'extra', ''];
    cards.sort((a, b) => (SECTIONS[game].indexOf(a.section || 'main') - SECTIONS[game].indexOf(b.section || 'main'))
      || order.indexOf(a.category || '') - order.indexOf(b.category || '') || b.qty - a.qty || a.name.localeCompare(b.name));
    touch(); toast('Deck ordenado');
  }

  // Grupos en el orden del deck (así se respeta el orden manual al arrastrar)
  function groupsInOrder() {
    if (game === 'pokemon') {
      return ['pokemon', 'trainer', 'energy', ''].map(k => ({ key: k, sec: 'main', label: k === 'trainer' ? 'Entrenadores' : k ? CATEGORY_LABEL[k] : 'Otras', items: cards.map((c, i) => [c, i]).filter(([c]) => (c.category || '') === k) }))
        .filter(g => g.items.length);
    }
    return SECTIONS.yugioh.map(s => ({ key: s, sec: s, label: SECTION_LABEL[s], items: cards.map((c, i) => [c, i]).filter(([c]) => (c.section || 'main') === s) }))
      .filter(g => g.items.length || game === 'yugioh');
  }
  const cardImg = (c) => (safeImg(c.image) ? `<img src="${esc(c.image)}" alt="${esc(c.name)}" loading="lazy" draggable="false" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'db-noimg',textContent:this.alt}))">`
    : `<span class="db-noimg">${esc(c.name)}</span>`);

  // Probabilidades de la mano inicial (solo Yu-Gi-Oh!): se recalculan con el deck que estás armando
  const $prob = document.getElementById('dProb');
  const paintProb = () => {
    $prob.hidden = game !== 'yugioh';
    if ($prob.hidden || !$prob.open) return;
    import('./feat/deck-tools.js').then(m => m.mountProb(featCtx(), document.getElementById('dProbBody'), { id: deck.id || 'nuevo', game, cards }));
  };
  $prob.addEventListener('toggle', paintProb);
  function paint() {
    paintProb();
    const s = deckSummary(game, cards, { banlist: game === 'yugioh' ? banMap : null });
    if (fx && s.value_usd) s.value_mxn = Math.round(s.value_usd * fx.rate * 100) / 100;
    $sum.innerHTML = summaryBox(game, s, fx);
    const main = game === 'pokemon' ? s.total : s.counts.main;
    document.getElementById('dockCount').textContent = `${main}/${goal()}${s.valid ? ' ✔' : ''}`;
    document.getElementById('dbUndo').disabled = !history.length;
    const groups = groupsInOrder();
    $list.className = `db-list db-view-${view}`;
    $list.innerHTML = cards.length || game === 'yugioh' ? groups.map(g => `
      <div class="db-group" data-sec="${g.sec}">
        <h3>${esc(g.label)} <span>${g.items.reduce((n, [c]) => n + c.qty, 0)}</span>${g.key === 'trainer' ? trainerBreakdown(g.items.map(([c]) => c)) : game === 'yugioh' ? ygoBreakdown(g.items.map(([c]) => c), g.key) : ''}</h3>
        <div class="db-cards">${g.items.map(([c, i]) => view === 'grid' ? `
          <div class="db-card" draggable="true" data-i="${i}" tabindex="0" title="${esc(c.name)}${c.set_code_short ? ` · ${esc(c.set_code_short)} ${esc(c.card_code || '')}` : ''}" ${game === 'yugioh' && ygoPasscode(c) ? `data-ygo="${ygoPasscode(c)}"` : ''}>
            ${cardImg(c)}${game === 'yugioh' ? banBadge(banOf(banMap, c), true) : ''}
            <b class="db-qty">${c.qty}</b>
            <div class="db-hover">
              <button type="button" data-act="dec" aria-label="Quitar una copia de ${esc(c.name)}">−</button>
              <button type="button" data-act="zoom" aria-label="Ver ${esc(c.name)} en grande">🔍</button>
              <button type="button" data-act="inc" aria-label="Agregar una copia de ${esc(c.name)}">+</button>
            </div>
          </div>` : `
          <div class="db-row" draggable="true" data-i="${i}" tabindex="0">
            <span class="db-row-img">${cardImg(c)}</span>
            <span class="db-row-name"><b>${esc(c.name)}</b><small>${esc([c.set_name || c.set_code_short, c.card_code].filter(Boolean).join(' · '))}</small></span>
            <span class="db-row-qty"><button type="button" data-act="dec" aria-label="Quitar una">−</button><b>${c.qty}</b><button type="button" data-act="inc" aria-label="Agregar una">+</button></span>
          </div>`).join('') || '<div class="db-drop-hint">Arrastra cartas aquí</div>'}</div>
      </div>`).join('')
      : `<div class="db-dropzone"><b>Tu deck está vacío</b><span>Arrastra cartas desde el buscador, tócalas para agregarlas o importa una lista de TCG Live.</span>
         <button type="button" class="btn small" id="dbImport2">⬇ Importar lista</button></div>`;
    document.getElementById('dbImport2')?.addEventListener('click', openImport);
    refreshResultBadges();
  }

  // ---------- Clics, clic derecho y teclado en el deck ----------
  const idxOf = (el) => Number(el.closest('[data-i]')?.dataset.i);
  $list.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const i = idxOf(b); if (Number.isNaN(i)) return;
    if (b.dataset.act === 'inc') changeQty(i, 1);
    else if (b.dataset.act === 'dec') changeQty(i, -1);
    else if (b.dataset.act === 'zoom') zoomDeck(i);
  });
  $list.addEventListener('contextmenu', (e) => {
    const el = e.target.closest('[data-i]'); if (!el) return;
    e.preventDefault();
    const i = idxOf(el);
    if (e.altKey) changeQty(i, 1); else if (e.ctrlKey || e.metaKey) removeAll(i); else changeQty(i, -1);
  });
  function zoomDeck(i) {
    const list = cards.filter(c => safeImg(c.image_large || c.image));
    const at = list.indexOf(cards[i]);
    if (at >= 0) openLightbox(list.map(c => ({ url: c.image_large || c.image, label: `${c.qty}× ${c.name}` })), at);
  }

  // Tarjeta bajo el cursor (para los atajos de teclado)
  let hovered = null;
  const trackHover = (e) => { hovered = e.target.closest('[data-i], .db-result') || null; };
  $list.addEventListener('mouseover', trackHover); $res.addEventListener('mouseover', trackHover);
  $list.addEventListener('mouseleave', () => { hovered = null; }); $res.addEventListener('mouseleave', () => { hovered = null; });
  const onKey = (e) => {
    if (!document.body.contains($db)) { document.removeEventListener('keydown', onKey); return; }
    if (document.querySelector('.lightbox, .db-modal')) { if (e.key === 'Escape') document.querySelector('.db-modal')?.remove(); return; }
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); undo(); return; }
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (k === '/' ) { e.preventDefault(); document.getElementById('dq').focus(); document.getElementById('dq').select(); return; }
    if (k.toLowerCase() === 's') { sortDeck(); return; }
    if (k.toLowerCase() === 'h' || k === '?') { openHelp(); return; }
    const target = hovered && document.body.contains(hovered) ? hovered : (document.activeElement?.closest?.('[data-i], .db-result') || null);
    if (!target) return;
    if (target.dataset.i !== undefined) {
      const i = Number(target.dataset.i);
      if (k === '+' || k === 'a' || k === '=') changeQty(i, 1);
      else if (k === '-' || k === 'r') changeQty(i, -1);
      else if (/^[0-9]$/.test(k)) setQty(i, Number(k));
      else if (k === 'Enter') zoomDeck(i);
      else return;
    } else {
      const r = found[Number(target.dataset.idx)]; if (!r) return;
      if (k === '+' || k === 'a' || k === '=' || k === 'Enter') addCopies(r, 1);
      else if (k === '-' || k === 'r') subResult(r);
      else if (/^[0-9]$/.test(k)) { const cur = inDeck(r); if (Number(k) > cur) addCopies(r, Number(k) - cur); else for (let n = cur; n > Number(k); n--) subResult(r); }
      else return;
    }
    e.preventDefault();
  };
  document.addEventListener('keydown', onKey);
  function undo() {
    if (!history.length) return;
    cards = JSON.parse(history.pop()); dirty = true; paint(); toast('Cambio deshecho');
  }

  // ---------- Arrastrar y soltar ----------
  // Del buscador al deck: agrega (Ctrl/Cmd = 4). Del deck al buscador: quita todas (Ctrl/Cmd = una).
  // Dentro del deck: reordena; en Yu-Gi-Oh! soltar en otra sección la mueve (Main / Extra / Side).
  let drag = null;
  document.getElementById('db').addEventListener('dragstart', (e) => {
    const res = e.target.closest?.('.db-result'), own = e.target.closest?.('[data-i]');
    if (res) drag = { from: 'search', idx: Number(res.dataset.idx) };
    else if (own) drag = { from: 'deck', i: Number(own.dataset.i) };
    else return;
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('text/plain', 'card');
    const img = (res || own).querySelector('img'); if (img) e.dataTransfer.setDragImage(img, img.width / 2, img.height / 2);
    $db.classList.add(drag.from === 'search' ? 'dragging-in' : 'dragging-out');
  });
  document.getElementById('db').addEventListener('dragend', () => { drag = null; $db.classList.remove('dragging-in', 'dragging-out'); document.querySelectorAll('.drop-before').forEach(x => x.classList.remove('drop-before')); });
  $deckPane.addEventListener('dragover', (e) => {
    if (!drag) return; e.preventDefault();
    document.querySelectorAll('.drop-before').forEach(x => x.classList.remove('drop-before'));
    const over = e.target.closest('[data-i]'); if (over && drag.from === 'deck') over.classList.add('drop-before');
    e.dataTransfer.dropEffect = drag.from === 'search' ? 'copy' : 'move';
  });
  $deckPane.addEventListener('drop', (e) => {
    if (!drag) return; e.preventDefault();
    const sec = e.target.closest('.db-group')?.dataset.sec;
    if (drag.from === 'search') { const r = found[drag.idx]; if (r) addCopies(r, e.ctrlKey || e.metaKey ? 4 : 1, sec); return; }
    const over = e.target.closest('[data-i]'); const from = drag.i;
    if (!cards[from]) return;
    snapshot();
    const moved = cards[from];
    if (game === 'yugioh' && sec && sec !== (moved.section || 'main')) moved.section = sec;
    if (over && Number(over.dataset.i) !== from) {
      const to = Number(over.dataset.i);
      cards.splice(from, 1);
      cards.splice(to > from ? to - 1 : to, 0, moved);
    }
    cards = mergeCards(cards); touch();
  });
  $searchPane.addEventListener('dragover', (e) => { if (drag?.from === 'deck') { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } });
  $searchPane.addEventListener('drop', (e) => {
    if (drag?.from !== 'deck') return; e.preventDefault();
    if (e.ctrlKey || e.metaKey) changeQty(drag.i, -1); else removeAll(drag.i);
  });

  // ---------- Barra de acciones ----------
  document.getElementById('dbUndo').addEventListener('click', undo);
  document.getElementById('dbSort').addEventListener('click', sortDeck);
  document.getElementById('dbView').addEventListener('click', (e) => {
    view = view === 'grid' ? 'list' : 'grid'; localStorage.setItem('dbView', view);
    e.currentTarget.textContent = view === 'grid' ? '☰ Lista' : '▦ Cartas'; paint();
  });
  document.getElementById('dbImport').addEventListener('click', openImport);
  document.getElementById('dbExport').addEventListener('click', openExport);
  document.getElementById('dbHand').addEventListener('click', openHand);
  document.getElementById('dbHelp').addEventListener('click', openHelp);
  $db.querySelectorAll('.db-tabs [data-pane]').forEach(b => b.addEventListener('click', () => { $db.dataset.pane = b.dataset.pane; if (b.dataset.pane === 'search') document.getElementById('dq').focus(); }));

  function modal(title, body) {
    document.querySelector('.db-modal')?.remove();
    const m = document.createElement('div');
    m.className = 'db-modal'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true');
    m.innerHTML = `<div class="db-modal-card panel"><div class="db-modal-head"><h2>${title}</h2><button type="button" class="btn small" data-close aria-label="Cerrar">✕</button></div>${body}</div>`;
    m.addEventListener('click', (e) => { if (e.target === m || e.target.closest('[data-close]')) m.remove(); });
    document.body.appendChild(m);
    return m;
  }
  // Yu-Gi-Oh!: un .ydk o un enlace ydke:// traen códigos de carta; se piden sus datos al servidor
  async function ygoFromIds(parts) {
    const all = [...parts.main, ...parts.extra, ...parts.side];
    const { byId } = await api('/api/decks/ygo-resolve', { method: 'POST', body: { ids: [...new Set(all)] } });
    const out = [];
    for (const sec of SECTIONS.yugioh) {
      const counts = new Map(); parts[sec].forEach(id => counts.set(id, (counts.get(id) || 0) + 1));
      for (const [id, n] of counts) {
        const r = byId[id];
        out.push(r ? { ref_id: `${id}||`, name: r.card_name, set_name: '', card_code: '', set_code_short: '', image: r.image_small, image_large: r.image_url,
          category: r.category, frame: r.frame, basic_energy: false, section: sec, qty: Math.min(MAX_QTY, n), price_usd: r.market_price || 0 }
          : { ref_id: `${id}||`, name: `Carta ${id}`, set_name: '', card_code: '', set_code_short: '', image: '', image_large: '', category: '', frame: '', basic_energy: false, section: sec, qty: Math.min(MAX_QTY, n), price_usd: 0 });
      }
    }
    return out;
  }
  function openImport() {
    const ygo = game === 'yugioh';
    const m = modal('⬇ Importar lista', ygo ? `
      <p class="card-meta">Pega un enlace <b>ydke://</b> (EDOPro, Omega, Duelingbook), el contenido de un archivo <b>.ydk</b> o una lista en texto
        ("3 Ash Blossom & Joyous Spring", con encabezados Main / Extra / Side). También puedes subir el archivo .ydk.</p>
      <textarea id="dImport" rows="12" placeholder="ydke://…&#10;&#10;o&#10;&#10;#main&#10;14558127&#10;…&#10;#extra&#10;…&#10;!side&#10;…&#10;&#10;o&#10;&#10;Main&#10;3 Ash Blossom & Joyous Spring&#10;…&#10;Extra&#10;1 Accesscode Talker"></textarea>
      <label class="btn small db-file">📄 Subir archivo .ydk<input type="file" id="dImportFile" accept=".ydk,.txt,text/plain" hidden></label>
      <p class="card-meta" id="dImportInfo"></p>
      <div class="t-actions"><button type="button" class="btn primary" data-mode="replace">Reemplazar el deck</button>
        <button type="button" class="btn" data-mode="add">Agregar a lo que ya tengo</button></div>` : `
      <p class="card-meta">Pega la lista tal como la exporta <b>Pokémon TCG Live</b> (Mi colección → Mazos → Exportar) o Limitless:
        "Pokémon: 10", "4 Dreepy TWM 128", "3 Basic {R} Energy SVE 2"… Las cartas con código de expansión traen su imagen.</p>
      <textarea id="dImport" rows="12" placeholder="Pokémon: 10&#10;4 Dreepy TWM 128&#10;…&#10;&#10;Trainer: 14&#10;4 Ultra Ball 30C 128&#10;…&#10;&#10;Energy: 3&#10;3 Basic {R} Energy SVE 2"></textarea>
      <p class="card-meta" id="dImportInfo"></p>
      <div class="t-actions"><button type="button" class="btn primary" data-mode="replace">Reemplazar el deck</button>
        <button type="button" class="btn" data-mode="add">Agregar a lo que ya tengo</button></div>`);
    const ta = m.querySelector('#dImport'), info = m.querySelector('#dImportInfo');
    // Qué formato se pegó y cuántas cartas trae
    const read = () => {
      const v = ta.value;
      if (ygo && /ydke:\/\//i.test(v)) { const p = parseYdke(v); return p ? { kind: 'ids', parts: p, label: 'enlace ydke://' } : null; }
      if (ygo && looksLikeYdk(v)) return { kind: 'ids', parts: parseYdk(v), label: 'archivo .ydk' };
      return { kind: 'text', cards: parseDeckText(game, v) };
    };
    const describe = () => {
      const r = read();
      if (!r) { info.textContent = 'El enlace ydke:// no es válido.'; return; }
      if (r.kind === 'ids') { const p = r.parts; info.textContent = `${r.label}: principal ${p.main.length} · Extra ${p.extra.length} · Side ${p.side.length}.`; return; }
      const p = r.cards;
      info.textContent = p.length ? `Se leen ${p.reduce((n, c) => n + c.qty, 0)} cartas (${p.length} distintas)${p.some(c => !c.image) && game === 'pokemon' ? ` · ${p.filter(c => !c.image).length} sin imagen (sin código de expansión)` : ''}.` : '';
    };
    ta.focus();
    ta.addEventListener('input', describe);
    m.querySelector('#dImportFile')?.addEventListener('change', async e => {
      const f = e.target.files?.[0]; if (!f) return;
      if (f.size > 200000) { toast('El archivo es demasiado grande'); return; }
      ta.value = await f.text(); describe();
    });
    m.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', async () => {
      const r = read();
      let parsed = [];
      if (r?.kind === 'ids') {
        if (![...r.parts.main, ...r.parts.extra, ...r.parts.side].length) { toast('La lista no trae cartas'); return; }
        b.disabled = true; info.textContent = 'Buscando las cartas…';
        try { parsed = await ygoFromIds(r.parts); } catch (err) { toast(err.message); b.disabled = false; return; }
      } else parsed = r?.cards || [];
      if (!parsed.length) { toast(ygo ? 'No se reconoció ninguna línea ("3 Nombre de la carta")' : 'No se reconoció ninguna línea ("4 Nombre de la carta SET 123")'); return; }
      snapshot();
      cards = b.dataset.mode === 'replace' ? parsed : mergeCards([...cards, ...parsed]);
      m.remove(); $db.dataset.pane = 'deck';
      toast(`${parsed.reduce((n, c) => n + c.qty, 0)} cartas importadas`); touch();
      sortDeck({ quiet: true });
    }));
  }
  function openExport() {
    if (!cards.length) { toast('El deck está vacío'); return; }
    if (game === 'yugioh') return openYgoExport();
    const text = deckToText(game, cards) + (game === 'pokemon' ? `\n\nTotal Cards: ${cards.reduce((n, c) => n + c.qty, 0)}` : '');
    const m = modal('⬆ Exportar lista', `
      <p class="card-meta">Formato de Pokémon TCG Live / Limitless. ${cards.some(c => !c.set_code_short) ? 'Las cartas agregadas desde el buscador salen sin código de expansión; en TCG Live puede que tengas que elegir la versión.' : 'Cópiala y pégala en TCG Live para importarla.'}</p>
      <textarea readonly rows="14">${esc(text)}</textarea>
      <div class="t-actions"><button type="button" class="btn primary" id="dCopy">📋 Copiar</button></div>`);
    m.querySelector('#dCopy').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(text); toast('Lista copiada'); }
      catch { m.querySelector('textarea').select(); document.execCommand('copy'); toast('Lista copiada'); }
    });
  }
  // Yu-Gi-Oh!: texto, enlace ydke:// (EDOPro, Omega, Duelingbook) y archivo .ydk
  function openYgoExport() {
    const text = deckToText(game, sortYgoDeck(cards));
    const noCode = cards.filter(c => !ygoPasscode(c));
    const ydke = deckToYdke(cards);
    const m = modal('⬆ Exportar lista', `
      <p class="card-meta">Copia el enlace <b>ydke://</b> para EDOPro, YGO Omega o Duelingbook, descarga el archivo <b>.ydk</b> o copia la lista en texto.
        ${noCode.length ? `<br>⚠ ${noCode.length} carta(s) sin código (${esc(noCode.slice(0, 3).map(c => c.name).join(', '))}${noCode.length > 3 ? '…' : ''}): no van en el .ydk ni en el enlace. Toca «Ordenar» para buscarlas.` : ''}</p>
      <div class="t-actions"><button type="button" class="btn primary" id="dYdke">🔗 Copiar ydke://</button>
        <button type="button" class="btn" id="dYdk">📄 Descargar .ydk</button>
        <button type="button" class="btn" id="dCopy">📋 Copiar texto</button></div>
      <textarea readonly rows="12">${esc(text)}</textarea>`);
    const copy = async (v, msg) => { try { await navigator.clipboard.writeText(v); toast(msg); } catch { prompt('Copia:', v); } };
    m.querySelector('#dYdke').addEventListener('click', () => copy(ydke, 'Enlace ydke:// copiado'));
    m.querySelector('#dCopy').addEventListener('click', () => copy(text, 'Lista copiada'));
    m.querySelector('#dYdk').addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([deckToYdk(cards)], { type: 'text/plain' }));
      a.download = `${(document.getElementById('dName').value || 'deck').replace(/[^\w\- ]+/g, '').trim() || 'deck'}.ydk`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    });
  }
  // Mano de prueba: baraja el deck principal y roba 7 (Pokémon) o 5 (Yu-Gi-Oh!)
  function openHand() {
    const pool = cards.filter(c => (c.section || 'main') === 'main').flatMap(c => Array(c.qty).fill(c));
    if (pool.length < 7) { toast('Agrega más cartas para robar una mano'); return; }
    const n = game === 'pokemon' ? 7 : 5;
    const draw = () => { const d = [...pool]; for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [d[i], d[j]] = [d[j], d[i]]; } return d; };
    const m = modal('🎴 Mano de prueba', '<div class="db-hand" id="dHand"></div><p class="card-meta" id="dHandInfo"></p><div class="t-actions"><button type="button" class="btn primary" id="dRedraw">🔄 Otra mano</button></div>');
    const show = () => {
      const d = draw(), hand = d.slice(0, n);
      m.querySelector('#dHand').innerHTML = hand.map(c => `<figure class="db-hand-card">${cardImg(c)}</figure>`).join('');
      m.querySelector('#dHandInfo').textContent = game === 'pokemon'
        ? `Premios: ${d.slice(n, n + 6).map(c => c.name).join(', ')}` : '';
    };
    m.querySelector('#dRedraw').addEventListener('click', show); show();
  }
  function openHelp() {
    modal('⌨️ Atajos del constructor', `<ul class="db-help">
      <li><b>Tocar</b> una carta del buscador: agrega una copia</li>
      <li><b>Arrastrar</b> del buscador al deck: agrega una (con <kbd>Ctrl</kbd>: cuatro)</li>
      <li><b>Arrastrar</b> del deck al buscador: quita todas (con <kbd>Ctrl</kbd>: una)</li>
      <li><b>Arrastrar</b> dentro del deck: cambia el orden${game === 'yugioh' ? ' o la mueve entre Principal, Extra y Side' : ''}</li>
      <li><b>Clic derecho</b> en el buscador: +1 (<kbd>Ctrl</kbd>: +4) · en el deck: −1 (<kbd>Ctrl</kbd>: todas, <kbd>Alt</kbd>: +1)</li>
      <li>Con el cursor sobre una carta: <kbd>+</kbd>/<kbd>A</kbd> agrega, <kbd>−</kbd>/<kbd>R</kbd> quita, <kbd>0</kbd>–<kbd>9</kbd> fija las copias, <kbd>Enter</kbd> la ve en grande</li>
      <li><kbd>/</kbd> buscar · <kbd>S</kbd> ordenar · <kbd>Ctrl</kbd>+<kbd>Z</kbd> deshacer · <kbd>H</kbd> esta ayuda</li></ul>`);
  }

  // Cambiar de juego vacía el deck (las cartas de un juego no sirven en el otro)
  document.getElementById('dGame').addEventListener('click', (e) => {
    const b = e.target.closest('[data-game]'); if (!b || b.dataset.game === game) return;
    if (cards.length && !confirm('Cambiar de juego vacía el deck. ¿Continuar?')) return;
    snapshot();
    game = b.dataset.game; cards = []; found = []; catFilter = ''; renderFilter(); renderResults();
    document.querySelectorAll('#dGame button').forEach(t => t.classList.toggle('active', t === b));
    touch();
  });

  // ---------- Buscador (búsqueda al escribir, con "Ver más" y filtro por tipo) ----------
  let found = [], query = '', source = '', hasMore = false, lastPage = 1, catFilter = '', searchSeq = 0;
  const FILTERS = { pokemon: ['pokemon', 'trainer', 'energy'], yugioh: ['monster', 'spell', 'trap', 'extra'] };
  const inDeck = (r) => cards.filter(c => (r.ref_id ? c.ref_id === r.ref_id : false)).reduce((n, c) => n + c.qty, 0);
  function subResult(r) {
    const c = [...cards].reverse().find(x => x.ref_id === r.ref_id);
    if (c) changeQty(cards.indexOf(c), -1);
  }
  function renderFilter() {
    const cats = FILTERS[game].filter(k => found.some(r => r.category === k));
    document.getElementById('dFilter').innerHTML = cats.length > 1
      ? [['', 'Todas'], ...cats.map(k => [k, CATEGORY_LABEL[k]])].map(([k, t]) =>
          `<button type="button" class="chip ${catFilter === k ? 'active' : ''}" data-cat="${k}">${t}</button>`).join('')
      : '';
  }
  function renderResults() {
    if (!query) return;
    const list = found.map((c, i) => [c, i]).filter(([c]) => !catFilter || c.category === catFilter);
    $res.innerHTML = found.length ? `
      <div class="lookup-count muted">${list.length}${hasMore && !catFilter ? '+' : ''} resultado(s)</div>
      <div class="db-result-grid">${list.map(([c, i]) => `
        <button type="button" class="db-result" draggable="true" data-idx="${i}" data-ref="${esc(c.ref_id)}" title="${esc(c.card_name)} · ${esc([c.set_name, c.card_code].filter(Boolean).join(' '))}">
          ${safeImg(c.image_small || c.image_url) ? `<img src="${esc(c.image_small || c.image_url)}" alt="${esc(c.card_name)}" loading="lazy" draggable="false">` : `<span class="db-noimg">${esc(c.card_name)}</span>`}
          <span class="db-qty" hidden></span>
          <span class="db-res-name">${esc(c.card_name)}<small>${esc([c.set_name, c.card_code].filter(Boolean).join(' · '))}</small></span>
        </button>`).join('')}</div>
      ${hasMore ? `<button type="button" class="btn small more" data-more="${lastPage + 1}">Ver más resultados</button>` : ''}`
      : '<div class="lookup-count muted">Sin resultados. Prueba con el nombre en inglés o con el número de la carta.</div>';
    refreshResultBadges();
  }
  function refreshResultBadges() {
    $res.querySelectorAll('.db-result').forEach(el => {
      const r = found[Number(el.dataset.idx)]; if (!r) return;
      const n = inDeck(r), q = el.querySelector('.db-qty');
      q.hidden = !n; q.textContent = n;
      el.classList.toggle('in-deck', n > 0);
    });
  }
  async function search(page) {
    const seq = ++searchSeq;
    if (page === 1) { found = []; catFilter = ''; $res.innerHTML = '<div class="lookup-count muted">Buscando…</div>'; renderFilter(); }
    try {
      const qs = new URLSearchParams({ game, q: query, page, ...(page > 1 && source ? { source } : {}) });
      const r = await api(`/api/lookup?${qs}`);
      if (seq !== searchSeq) return;               // llegó una búsqueda más nueva
      if (page === 1) source = r.source || '';
      if (r.fx) fx = r.fx;
      const seen = new Set(found.map(x => x.ref_id));
      found.push(...r.results.filter(x => !seen.has(x.ref_id)));
      hasMore = r.has_more; lastPage = page;
      renderFilter(); renderResults();
    } catch (err) { if (seq === searchSeq) $res.innerHTML = `<div class="lookup-count error">${esc(err.message)}</div>`; }
  }
  let typeTimer;
  const runSearch = () => { const q = document.getElementById('dq').value.trim(); if (q.length < 2 || q === query) return; query = q; search(1); };
  document.getElementById('dq').addEventListener('input', () => { clearTimeout(typeTimer); typeTimer = setTimeout(runSearch, 450); });
  document.getElementById('dSearch').addEventListener('submit', (e) => {
    e.preventDefault(); clearTimeout(typeTimer);
    const q = document.getElementById('dq').value.trim();
    if (q.length < 2) { toast('Escribe al menos 2 letras'); return; }
    query = q; search(1);
  });
  document.getElementById('dFilter').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat]'); if (!b) return;
    catFilter = b.dataset.cat; renderFilter(); renderResults();
  });
  $res.addEventListener('click', (e) => {
    const more = e.target.closest('[data-more]');
    if (more) { more.disabled = true; more.textContent = 'Cargando…'; search(Number(more.dataset.more)); return; }
    const b = e.target.closest('.db-result'); if (!b) return;
    const r = found[Number(b.dataset.idx)];
    if (r && addCopies(r, e.shiftKey ? 4 : 1)) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
  });
  $res.addEventListener('contextmenu', (e) => {
    const b = e.target.closest('.db-result'); if (!b) return;
    e.preventDefault();
    const r = found[Number(b.dataset.idx)]; if (r) addCopies(r, e.ctrlKey || e.metaKey ? 4 : 1);
  });

  // ---------- Guardar ----------
  ['dName', 'dDesc'].forEach(k => document.getElementById(k).addEventListener('input', () => { dirty = true; }));
  document.getElementById('dPublic').addEventListener('change', () => { dirty = true; });
  document.querySelectorAll('[data-cancel]').forEach(a => a.addEventListener('click', (e) => {
    if (dirty && !confirm('Tienes cambios sin guardar. ¿Salir sin guardar?')) e.preventDefault();
  }));
  document.querySelectorAll('[data-save]').forEach(btn => btn.addEventListener('click', async () => {
    const err = document.getElementById('dErr');
    const btns = document.querySelectorAll('[data-save]');
    btns.forEach(b => (b.disabled = true)); err.textContent = '';
    try {
      const body = { name: document.getElementById('dName').value, game, description: document.getElementById('dDesc').value,
                     is_public: document.getElementById('dPublic').checked, cards };
      const { deck: saved } = await api(id ? `/api/decks/${id}` : '/api/decks', { method: id ? 'PUT' : 'POST', body });
      dirty = false;
      toast(id ? 'Deck guardado' : '¡Deck creado!'); go(`#/decks/${saved.id}`);
    } catch (e2) {
      err.textContent = e2.message; toast(e2.message);
      btns.forEach(b => (b.disabled = false));
      if (!document.getElementById('dName').value.trim()) document.getElementById('dName').focus();
    }
  }));

  paint();
}

// ---------- Competitivo: metajuego, torneos y registro de partidas ----------

// Paleta categórica validada (orden fijo; ver guía de gráficas) para series sobre fondo claro
const SERIES = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300'];
let metaCache = null, metaCacheAt = 0;
async function loadMeta() {
  if (metaCache && Date.now() - metaCacheAt < 5 * 60e3) return metaCache;
  metaCache = await api('/api/meta'); metaCacheAt = Date.now();
  return metaCache;
}

// Barras de cada sección. Las secciones siguen lo que hace un jugador que compite y colecciona:
//   Mercado (comprar, vender y su colección) · Meta (qué se juega) · Decks (armar el suyo) · Torneos (ir a jugar)
// '|' separa grupos dentro de la barra.
const SECTION_TABS = {
  mercado: () => [['cartas', 'Cartas', '#/', '🃏', 'Compra y vende cartas sueltas'], ['accesorios', 'Accesorios', '#/accesorios', '🎒', 'Micas, deck boxes y tapetes'],
    ['busco', 'Se busca', '#/busco', '🔎', 'Cartas que piden los jugadores'], '|', ['coleccion', 'Mi colección', '#/coleccion', '📒', 'Lo que tienes y cuánto vale']],
  meta: g => g === 'yugioh'
    ? [['tier', 'Tier list', '#/competitivo/yugioh', '📊', 'Los decks más fuertes hoy'], ['resultados', 'Resultados', '#/competitivo/yugioh/torneos', '🏆', 'Top cuts y listas ganadoras'],
       ['enfrentamientos', 'Matchups', '#/competitivo/yugioh/enfrentamientos', '⚔️', 'Cómo ganarle a cada deck'],
       ['explorador', 'Explorador', '#/competitivo/yugioh/explorador', '🔎', 'Filtra todas las listas ganadoras'],
       ['masjugadas', 'Cartas', '#/competitivo/yugioh/cartas', '🃏', 'Las más jugadas y el side'],
       ['banlist', 'Banlist', '#/yugioh/banlist', '⚖️', 'Historial y cartas en riesgo'],
       ['ocg', 'OCG', '#/competitivo/yugioh/ocg', '🔮', 'Lo que ya gana en Japón'],
       '|', ['sets', 'Sets', '#/yugioh/sets', '📦', 'Próximos lanzamientos del TCG']]   // lanzamientos del TCG de Yu-Gi-Oh!
    : [['meta', 'Tier list', '#/competitivo', '📊', 'Los decks más fuertes hoy'], ['resultados', 'Resultados', '#/competitivo/oficiales', '🏆', 'Top cuts y listas ganadoras'],
       ['enfrentamientos', 'Matchups y techs', '#/competitivo/enfrentamientos', '⚔️', 'Cómo ganarle a cada deck'],
       '|', ['sets', 'Calendario de sets', '#/pokemon/sets', '📦', 'Lanzamientos del TCG']],   // lanzamientos del TCG de Pokémon
  decks: g => [['misdecks', 'Mis decks', g === 'yugioh' ? '#/yugioh/decks' : '#/decks', '📚', 'Arma, importa y exporta'],
    ...(g === 'yugioh' ? [['db', 'Cartas y banlist', '#/yugioh/cartas', '🛡️', 'Busca cartas y su estado'],
      ['armar', '¿Qué puedo armar?', '#/coleccion/armar', '🧩', 'Decks del meta con tus cartas']] : []), '|',
    ['probabilidad', 'Probabilidades', '#/herramientas', '🎲', 'Calcula tus manos iniciales']],
};
const SECTION_OF = { cartas: 'mercado', accesorios: 'mercado', busco: 'mercado', coleccion: 'mercado',
  misdecks: 'decks', db: 'decks', carta: 'decks', armar: 'decks', probabilidad: 'decks', comunidad: 'decks' };
const TAB_ALIAS = { oficiales: 'resultados', online: 'resultados', carta: 'db', comunidad: 'misdecks' };
const decksHref = (g = curGame()) => g === 'yugioh' ? '#/yugioh/decks' : '#/decks';
// Barra de sección: tarjetas que llenan el ancho (ícono, nombre y qué hay ahí); '|' separa grupos
function navCards(items, key, label, cls) {
  // En pantallas angostas la barra se desliza: deja visible la pestaña actual
  setTimeout(() => document.querySelector('.sec-nav a.active')?.scrollIntoView({ block: 'nearest', inline: 'center' }), 0);
  let grp = false;
  const cards = items.map(t => {
    if (t === '|') { grp = true; return ''; }
    const [k, title, href, icon, sub] = t, on = k === key, cl = [on ? 'active' : '', grp ? 'grp' : ''].join(' ').trim();
    grp = false;
    return `<a class="${cl}" href="${href}"${on ? ' aria-current="page"' : ''}><span class="sc-ico" aria-hidden="true">${icon}</span>
      <span class="sc-txt"><b>${title}</b><small>${sub}</small></span></a>`;
  }).join('');
  return `<div class="comp-top sec-bar ${cls}"><nav class="sec-nav" aria-label="${label}">${cards}</nav></div>`;
}
function sectionBar(sec, active, game) {
  return navCards(SECTION_TABS[sec](game), TAB_ALIAS[active] ?? active, { mercado: 'Mercado', meta: 'Meta', decks: 'Decks' }[sec], `sec-${sec}`);
}
// compNav(pestaña, juego): pinta la barra de la sección a la que pertenece la pestaña
function compNav(active, game) {
  const sec = SECTION_OF[active] || 'meta';
  // La calculadora de probabilidades sirve para los dos juegos: no cambia el juego elegido
  game = active === 'probabilidad' ? curGame() : game || curGame();
  // Meta y Decks dependen del juego elegido; Mi colección y los sets son de Yu-Gi-Oh! sin cambiar el juego elegido
  if (sec !== 'mercado') localStorage.setItem('compGame', game);
  document.body.classList.toggle('ygo-theme', game === 'yugioh');
  setTimeout(syncGameChip, 0);
  return sectionBar(sec, active, game);
}
const mercadoNav = active => sectionBar('mercado', active, curGame());

// Apartado Torneos (Pokémon y Yu-Gi-Oh!): torneos organizados en la app, registro de partidas y ranking Elo
function torneosNav(active, game) {
  if (game) localStorage.setItem('compGame', game);
  game = curGame();
  // Las páginas de un solo juego (calendario y ranking) llevan su estilo; las de los dos juegos, el general
  document.body.classList.toggle('ygo-theme', game === 'yugioh' && ['proximos', 'ranking', 'partidas'].includes(active));
  setTimeout(syncGameChip, 0);
  const tabs = [['torneos', 'Torneos en la app', '#/torneos', '⚔️', 'Organiza o inscríbete'],
    ['proximos', 'Calendario', game === 'yugioh' ? '#/competitivo/yugioh/eventos' : '#/competitivo/proximos', '📅', 'Torneos oficiales cerca de ti'],
    ...(game === 'pokemon' ? [['liga', 'Liga El Lobby', '#/liga', '👑', 'La liga de la tienda']] : []), '|',
    ['partidas', 'Mis partidas', '#/partidas', '📝', 'Registra y mejora tu juego'], ['ranking', 'Ranking', `#/ranking?juego=${game}`, '🏅', 'Rating Elo de los jugadores']];
  return navCards(tabs, active, 'Torneos', 'sec-torneos');
}

// Sub-pestañas dentro de una sección (p. ej. Resultados: Oficiales / Online)
const subTabs = (items, active) => `<nav class="sub-tabs" aria-label="Ver">${items.map(([k, h, t]) => `<a class="${k === active ? 'active' : ''}" href="${h}" ${k === active ? 'aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`;

// Íconos de Pokémon de un deck (sprites de PokeAPI resueltos en el servidor)
function deckIcons(deck, sprites = {}) {
  const icons = (deck.icons || []).slice(0, 2);
  if (!icons.length) return `<span class="deck-ico fallback">${esc((deck.name || '?')[0])}</span>`;
  return `<span class="deck-icons">${icons.map(i => sprites[i] ? `<img src="${esc(sprites[i])}" alt="${esc(i)}" loading="lazy">`
    : `<span class="deck-ico fallback" title="${esc(i)}">${esc(i[0].toUpperCase())}</span>`).join('')}</span>`;
}
const pct = (n, d = 1) => (n == null ? '—' : `${Number(n).toFixed(d)}%`);
function trendBadge(t) {
  if (t == null) return '<span class="trend flat">—</span>';
  if (Math.abs(t) < 0.5) return `<span class="trend flat" title="Sin cambio relevante">→ ${t > 0 ? '+' : ''}${t.toFixed(1)}</span>`;
  return t > 0 ? `<span class="trend up" title="Sube en las últimas 2 semanas">▲ +${t.toFixed(1)}</span>`
               : `<span class="trend down" title="Baja en las últimas 2 semanas">▼ ${t.toFixed(1)}</span>`;
}
const fmtShort = (d) => new Date(d + (d.length === 10 ? 'T12:00:00' : '')).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' });

// Gráfica de líneas en SVG con leyenda, etiquetas al final de cada línea y tooltip con cruz al pasar el cursor
function lineChart(id, { labels, series, yFmt = v => `${v}%`, height = 260, yMax = null, highlight = -1 }) {
  const W = 760, H = height, L = 40, R = 150, T = 14, B = 30;
  const max = Math.max(5, ...series.flatMap(s => s.values.filter(v => v != null)));
  const top = yMax || Math.ceil(max / 5) * 5;
  const x = i => L + (labels.length < 2 ? 0 : i * (W - L - R) / (labels.length - 1));
  const y = v => T + (H - T - B) * (1 - v / top);
  const ticks = [0, top / 2, top];
  const path = vals => vals.map((v, i) => v == null ? '' : `${i && vals[i - 1] != null ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  // Etiquetas finales sin encimarse (separación mínima 13 px)
  const ends = series.map((s, k) => ({ k, v: s.values[s.values.length - 1] ?? 0 })).sort((a, b) => y(a.v) - y(b.v));
  let lastY = -99; ends.forEach(e => { e.y = Math.max(y(e.v), lastY + 13); lastY = e.y; });
  const svg = `
    <svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="Uso semanal de los decks principales">
      ${ticks.map(t => `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" class="grid"/><text x="${L - 6}" y="${y(t) + 4}" class="tick" text-anchor="end">${yFmt(t)}</text>`).join('')}
      ${labels.map((lb, i) => (i % Math.ceil(labels.length / 7) === 0 || i === labels.length - 1)
        ? `<text x="${x(i)}" y="${H - 8}" class="tick" text-anchor="middle">${esc(lb)}</text>` : '').join('')}
      ${series.map((s, k) => ({ s, k })).sort((a, b) => (a.k === highlight) - (b.k === highlight)).map(({ s, k }) => `<path d="${path(s.values)}" fill="none" stroke="${SERIES[k]}" stroke-width="${k === highlight ? 4 : 2}" stroke-linejoin="round" stroke-linecap="round" ${highlight >= 0 && k !== highlight ? 'opacity="0.3"' : ''}/>`).join('')}
      ${ends.map(e => `<text x="${W - R + 8}" y="${e.y + 4}" class="end-label${e.k === highlight ? ' hl' : ''}" ${highlight >= 0 && e.k !== highlight ? 'opacity="0.45"' : ''}><tspan fill="${SERIES[e.k]}">●</tspan> ${esc(series[e.k].name.length > 19 ? series[e.k].name.slice(0, 18) + '…' : series[e.k].name)}</text>`).join('')}
      <line class="cross" x1="0" x2="0" y1="${T}" y2="${H - B}" visibility="hidden"/>
      ${series.map((s, k) => `<circle class="dot" data-k="${k}" r="4.5" fill="${SERIES[k]}" stroke="#fffaf2" stroke-width="2" visibility="hidden"/>`).join('')}
      <rect class="hit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}" fill="transparent"/>
    </svg>
    <div class="chart-tip" hidden></div>`;
  requestAnimationFrame(() => {
    const host = document.getElementById(id); if (!host) return;
    const el = host.querySelector('svg'), tip = host.querySelector('.chart-tip');
    const move = (ev) => {
      const r = el.getBoundingClientRect();
      const px = (ev.clientX - r.left) * W / r.width;
      const i = Math.max(0, Math.min(labels.length - 1, Math.round((px - L) / ((W - L - R) / Math.max(1, labels.length - 1)))));
      el.querySelector('.cross').setAttribute('x1', x(i)); el.querySelector('.cross').setAttribute('x2', x(i));
      el.querySelector('.cross').setAttribute('visibility', 'visible');
      el.querySelectorAll('.dot').forEach(d => {
        const v = series[d.dataset.k].values[i];
        d.setAttribute('visibility', v == null ? 'hidden' : 'visible');
        if (v != null) { d.setAttribute('cx', x(i)); d.setAttribute('cy', y(v)); }
      });
      const rows = series.map((s, k) => [s.name, s.values[i], k]).filter(r => r[1] != null).sort((a, b) => b[1] - a[1]);
      tip.innerHTML = `<b>${esc(labels[i])}</b>${rows.map(([n, v, k]) => `<div><span style="color:${SERIES[k]}">●</span> ${esc(n)} <b>${yFmt(v)}</b></div>`).join('')}`;
      tip.hidden = false;
      const left = (x(i) / W) * r.width;
      tip.style.left = `${Math.min(r.width - 190, Math.max(0, left + 12))}px`;
    };
    el.querySelector('.hit').addEventListener('pointermove', move);
    el.querySelector('.hit').addEventListener('pointerleave', () => {
      tip.hidden = true; el.querySelector('.cross').setAttribute('visibility', 'hidden');
      el.querySelectorAll('.dot').forEach(d => d.setAttribute('visibility', 'hidden'));
    });
  });
  return `<div class="chart" id="${id}">${svg}</div>
    <div class="chart-legend">${series.map((s, k) => `<span class="${k === highlight ? 'hl' : ''}"><i style="background:${SERIES[k]}"></i>${esc(s.name)}</span>`).join('')}</div>`;
}

async function viewMeta(params) {
  // Cada fuente usa solo sus propios datos: "Oficiales" eventos Play! Pokémon y "Online" torneos de Limitless
  const src = params.get('fuente') === 'online' ? 'online' : 'oficial';
  const m = await loadMeta();
  const data = (src === 'oficial' ? m.official : m.online) || {};
  const sprites = m.sprites || {};
  const decks = data.decks || [];
  const risers = decks.filter(d => d.trend != null && d.players >= 10).sort((a, b) => b.trend - a.trend).slice(0, 4);
  const fallers = decks.filter(d => d.trend != null && d.players >= 10).sort((a, b) => a.trend - b.trend).slice(0, 4);
  const top5 = decks.slice(0, 5);
  const withWeekly = decks.filter(d => d.weekly?.length);
  const weeks = (data.weeks || []).slice(-10);
  const srcLabel = src === 'oficial' ? 'Torneos oficiales' : 'Torneos online (Limitless)';
  // Mejor rendimiento: conversión a top cut (oficiales) o win rate (online), solo entre decks con muestra suficiente
  const perf = d => (src === 'oficial' ? d.conversion : d.winrate);
  const best = decks.filter(d => d.players >= 15 && perf(d) != null).sort((a, b) => perf(b) - perf(a))[0];
  const preds = data.predictions || [];
  const fav = preds[0];
  const mu = data.matchups?.decks?.length ? data.matchups : null;
  const RANK_VISIBLE = 10;

  // Orden pensado para el jugador competitivo: lo esencial → ranking → qué se viene → enfrentamientos → tendencias
  $app.innerHTML = `
    ${compNav('meta', 'pokemon')}
    <div class="page-head">
      <div><h1>📊 Metajuego de Pokémon TCG</h1>
        <p class="muted">Formato Estándar · ${esc(srcLabel)} · ${data.events || 0} torneos · ${(data.total || 0).toLocaleString('es-MX')} jugadores con deck conocido
          · actualizado ${new Date(m.updated_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}
          ${m.partial || m.stale ? ' · <span class="warn-text">algunos datos no se pudieron actualizar</span>' : ''}</p></div>
      <div class="segmented dark" id="srcSel">
        ${[['oficial', 'Oficiales'], ['online', 'Online']].map(([k, t]) => `<button type="button" class="${src === k ? 'active' : ''}" data-src="${k}">${t}</button>`).join('')}
      </div>
    </div>

    <!-- 1. Lo esencial -->
    <div class="stat-tiles">
      <div class="stat-tile"><span>El deck a vencer</span><b class="tile-deck">${decks[0] ? `${deckIcons(decks[0], sprites)} ${esc(decks[0].name)}` : '—'}</b><small>${decks[0] ? `el más jugado · ${pct(decks[0].share)} de los jugadores` : ''}</small></div>
      <div class="stat-tile"><span>Mejor rendimiento</span><b class="tile-deck">${best ? `${deckIcons(best, sprites)} ${esc(best.name)}` : '—'}</b><small>${best ? (src === 'oficial' ? `${pct(best.conversion)} de sus jugadores llega al top cut` : `${pct(best.winrate)} de victorias`) : 'sin datos suficientes'}</small></div>
      <div class="stat-tile"><span>El que más sube</span><b class="tile-deck">${risers[0] && risers[0].trend > 0 ? `${deckIcons(risers[0], sprites)} ${esc(risers[0].name)}` : '—'}</b><small>${risers[0] && risers[0].trend > 0 ? `+${risers[0].trend.toFixed(1)} puntos en 2 semanas` : 'sin datos suficientes'}</small></div>
      ${fav ? `<div class="stat-tile"><span>Favorito para el próximo torneo</span><b class="tile-deck">${deckIcons(fav, sprites)} ${esc(fav.name)}</b><small>uso esperado ${pct(fav.predicted)}</small></div>` : ''}
    </div>

    <!-- 2. Ranking de decks -->
    <section class="panel">
      <div class="panel-title"><h2>🏆 Ranking de decks</h2>
        <input type="search" id="deckFilter" class="mini-search" placeholder="Filtrar deck…" aria-label="Filtrar deck"></div>
      ${decks.length ? `<div class="table-wrap"><table class="meta-table">
        <thead><tr><th>#</th><th>Deck</th><th>Uso</th><th title="Cambio de uso: últimas 2 semanas contra las 2 anteriores">Tendencia</th>
          ${src === 'oficial' ? '<th title="% de sus jugadores que llegaron al top cut (12.5 % mejor)">Conversión</th><th>Top 8</th><th>🏆</th>'
            : '<th title="Victorias ÷ partidas (empate = 1/3)">Win rate</th><th>Top 8</th><th>🏆</th>'}</tr></thead>
        <tbody>${decks.slice(0, 40).map((d, i) => `
          <tr data-name="${esc(d.name.toLowerCase())}" ${i >= RANK_VISIBLE ? 'class="rank-more" hidden' : ''}>
            <td class="rank">${i + 1}</td>
            <td><div class="deck-cell">${deckIcons(d, sprites)}<b>${esc(d.name)}</b></div></td>
            <td class="share-cell"><span class="share-bar"><i style="width:${Math.min(100, d.share * (100 / Math.max(1, decks[0].share)))}%"></i></span>${pct(d.share)}<small> · ${d.players}</small></td>
            <td>${trendBadge(d.trend)}</td>
            <td>${src === 'oficial' ? pct(d.conversion) : d.winrate != null ? pct(d.winrate) : '—'}</td>
            <td>${d.top8 || 0}</td><td>${d.wins1st || 0}</td>
          </tr>`).join('')}</tbody></table></div>
        ${Math.min(decks.length, 40) > RANK_VISIBLE ? `<button type="button" class="btn small rank-toggle" id="rankToggle">Ver los ${Math.min(decks.length, 40)}</button>` : ''}`
        : '<div class="empty small">Sin datos por ahora.</div>'}
    </section>

    ${preds.length ? `
    <section class="panel">
      <div class="panel-title"><h2>🔮 Predicción para los próximos torneos</h2>
        <span class="card-meta">Solo con ${src === 'oficial' ? 'eventos oficiales' : 'torneos online'}, con más peso a lo reciente</span></div>
      <div class="pred-grid">${preds.slice(0, 8).map((p, i) => `
        <div class="pred-card ${p.outlook}">
          <span class="pred-rank">${i + 1}</span>
          ${deckIcons(p, sprites)}
          <div class="pred-info"><b class="one-line">${esc(p.name)}</b>
            <span class="card-meta">Uso esperado <b>${pct(p.predicted)}</b> · ahora ${pct(p.share)}</span>
            <span class="pred-tags">
              ${p.outlook === 'up' ? '<span class="trend up">▲ Al alza</span>' : p.outlook === 'down' ? '<span class="trend down">▼ A la baja</span>' : '<span class="trend flat">→ Estable</span>'}
              ${p.strength >= 1.15 ? '<span class="tag-strong" title="Llega al top cut más de lo que su uso haría esperar">💪 Convierte bien</span>' : p.strength <= 0.85 ? '<span class="tag-weak" title="Llega al top cut menos de lo esperado">Convierte poco</span>' : ''}
            </span></div>
        </div>`).join('')}</div>
      <details class="manual method"><summary>¿Cómo se calcula?</summary>
        <p class="card-meta">Para cada deck (las variantes van por separado, p. ej. «Dragapult» y «Dragapult Dusknoir»): <b>1)</b> su uso en los torneos recientes, donde cada torneo pesa menos mientras más viejo es (la mitad cada 10 días);
        <b>2)</b> la tendencia de las últimas semanas (si sube o baja de forma constante); <b>3)</b> su fuerza: qué tanto llega al top cut (12.5 % mejor) comparado con lo que su uso haría esperar.
        Es una estimación estadística para prepararte, no una certeza: un deck nuevo o un cambio de cartas puede moverlo todo.</p></details>
    </section>` : ''}

    <!-- 4. Enfrentamientos: cómo le va a tu deck -->
    <section class="panel cta-panel">
      <div><h2>⚔️ Enfrentamientos y techs</h2>
        <p class="card-meta">Cómo le va a cada deck contra los demás, compara tu deck contra un rival y descubre qué cartas te ayudan contra el deck que más te preocupa.</p></div>
      <a class="btn primary" href="#/competitivo/enfrentamientos?fuente=${src === 'online' ? 'online' : 'oficial'}">Ver enfrentamientos y techs →</a>
    </section>

    <!-- 5. Tendencias -->
    ${risers.length ? `
    <div class="two-cols">
      <section class="panel"><h2 class="panel-h">▲ En ascenso</h2>${moverList(risers, sprites)}</section>
      <section class="panel"><h2 class="panel-h">▼ En caída</h2>${moverList(fallers, sprites)}</section>
    </div>` : ''}

    ${weeks.length >= 2 && top5.length ? `
    <section class="panel">
      <div class="panel-title"><h2>📈 Uso semanal de los 5 decks principales</h2>
        <label class="chart-follow"><span>Seguir un deck</span>
          <select id="followDeck" aria-label="Agregar un deck a la gráfica">
            <option value="">— Solo los 5 principales —</option>
            ${withWeekly.map(d => `<option value="${esc(d.key || d.name)}">${esc(d.name)}${top5.includes(d) ? ' (top 5)' : ''}</option>`).join('')}
          </select></label></div>
      <p class="card-meta chart-note">% de jugadores por semana · ${esc(srcLabel)}. Elige un deck para resaltarlo; si no está en el top 5 se agrega a la gráfica.</p>
      <div id="metaChartBox"></div>
    </section>` : ''}

    <!-- 6. Contexto -->
    <p class="card-meta source-note">Fuente: <a href="https://limitlesstcg.com" target="_blank" rel="noopener">Limitless TCG</a> (${src === 'oficial' ? 'resultados de eventos oficiales Play! Pokémon: Regionales, Internacionales y Special Events; enfrentamientos de <a href="https://labs.limitlesstcg.com" target="_blank" rel="noopener">Limitless Labs</a>' : 'torneos online en play.limitlesstcg.com de las últimas 4 semanas, de 24+ jugadores'}).</p>`;

  document.getElementById('srcSel').addEventListener('click', e => {
    const b = e.target.closest('[data-src]'); if (b) go(`#/competitivo?fuente=${b.dataset.src}`);
  });
  bindMatchupFinder();
  // Ranking: top 10 a la vista; "Ver los 40" despliega el resto. El filtro busca entre todos.
  // Gráfica de uso semanal: top 5 + el deck que quieras seguir (resaltado)
  const chartBox = document.getElementById('metaChartBox');
  if (chartBox) {
    const keyOf = d => d.key || d.name;
    const seriesOf = d => ({ name: d.name, values: weeks.map(w => d.weekly.find(p => p.week === w)?.share ?? null) });
    const followKey = `metaFollow:${src}`;
    const sel = document.getElementById('followDeck');
    const draw = () => {
      const chosen = withWeekly.find(d => keyOf(d) === sel.value) || null;
      const list = chosen && !top5.includes(chosen) ? [...top5, chosen] : top5;
      chartBox.innerHTML = lineChart('metaChart', { labels: weeks.map(fmtShort), series: list.map(seriesOf), highlight: chosen ? list.indexOf(chosen) : -1 });
    };
    if (withWeekly.some(d => keyOf(d) === sessionStorage.getItem(followKey))) sel.value = sessionStorage.getItem(followKey);
    sel.addEventListener('change', () => { sessionStorage.setItem(followKey, sel.value); draw(); });
    draw();
  }
  const toggle = document.getElementById('rankToggle');
  const toggleLabel = toggle?.textContent;
  let expanded = false;
  const applyRank = () => {
    const q = (document.getElementById('deckFilter')?.value || '').trim().toLowerCase();
    $app.querySelectorAll('.meta-table tbody tr').forEach(tr => {
      tr.hidden = q ? !tr.dataset.name.includes(q) : (!expanded && tr.classList.contains('rank-more'));
    });
    if (toggle) { toggle.hidden = !!q; toggle.textContent = expanded ? 'Ver solo el top 10' : toggleLabel; }
  };
  toggle?.addEventListener('click', () => { expanded = !expanded; applyRank(); });
  document.getElementById('deckFilter')?.addEventListener('input', applyRank);
}

// ---------- Comparador de enfrentamientos: tu deck contra un rival ----------
let muState = null;
// % de A contra B: dato directo o, si solo existe el contrario, su complemento
function muLookup(a, b) {
  const { cells } = muState;
  const d = cells?.[a]?.[b];
  if (d) return { ...d, direct: true };
  const r = cells?.[b]?.[a];
  if (r) return { games: r.games, wr: Math.round((100 - r.wr) * 10) / 10, first: r.second != null ? Math.round((100 - r.second) * 10) / 10 : null,
                  second: r.first != null ? Math.round((100 - r.first) * 10) / 10 : null, direct: false };
  return null;
}
const muTone = wr => { const d = wr - 50; return Math.abs(d) < 3 ? 'even' : d > 0 ? (d >= 10 ? 'good2' : 'good') : (d <= -10 ? 'bad2' : 'bad'); };
const MU_VERDICT = { good2: 'Muy favorable', good: 'Favorable', even: 'Parejo', bad: 'Desfavorable', bad2: 'Muy desfavorable' };

function matchupFinderHTML() {
  const { all, keyOf, game } = muState;
  const saved = JSON.parse(sessionStorage.getItem(`muPick:${game}`) || 'null');
  const has = k => all.some(d => keyOf(d) === k);
  const a = saved && has(saved.a) ? saved.a : keyOf(all[0]);
  const b = saved && has(saved.b) && saved.b !== a ? saved.b : keyOf(all.find(d => keyOf(d) !== a) || all[0]);
  const opts = sel => all.map(d => `<option value="${esc(keyOf(d))}" ${keyOf(d) === sel ? 'selected' : ''}>${esc(d.name)}</option>`).join('');
  return `<section class="panel mu-finder" id="muFinder">
    <div class="panel-title"><h2>🎯 ¿Qué tan bien le va a tu deck?</h2><span class="card-meta">Elige tu deck y el rival · ${all.length} decks con datos</span></div>
    <div class="muf-pick">
      <label><span>Tu deck</span><select id="mufA">${opts(a)}</select></label>
      <button type="button" class="muf-swap" id="mufSwap" title="Intercambiar" aria-label="Intercambiar decks">⇄</button>
      <label><span>Contra</span><select id="mufB">${opts(b)}</select></label>
    </div>
    <div id="mufResult" aria-live="polite"></div>
  </section>`;
}

function renderMatchupFinder() {
  const { all, keyOf, iconOf, minGames, game } = muState;
  const A = document.getElementById('mufA'), B = document.getElementById('mufB'), out = document.getElementById('mufResult');
  if (!A || !out) return;
  const a = all.find(d => keyOf(d) === A.value), b = all.find(d => keyOf(d) === B.value);
  sessionStorage.setItem(`muPick:${game}`, JSON.stringify({ a: A.value, b: B.value }));
  let main;
  if (a === b) main = '<div class="muf-empty">Es un espejo: el mismo deck de los dos lados (50 %).</div>';
  else {
    const r = muLookup(keyOf(a), keyOf(b));
    if (!r) main = `<div class="muf-empty">Todavía no hay partidas registradas de <b>${esc(a.name)}</b> contra <b>${esc(b.name)}</b>.</div>`;
    else {
      const tone = muTone(r.wr);
      main = `<div class="muf-duel">
        <div class="muf-side">${iconOf(a)}<b>${esc(a.name)}</b></div>
        <div class="muf-score ${tone}"><strong>${r.wr.toFixed(1)}%</strong><span>${MU_VERDICT[tone]}</span></div>
        <div class="muf-side right">${iconOf(b)}<b>${esc(b.name)}</b></div>
      </div>
      <div class="muf-bar" role="img" aria-label="${esc(a.name)} ${r.wr}% contra ${esc(b.name)} ${(100 - r.wr).toFixed(1)}%">
        <i class="win" style="width:${r.wr}%"></i><i class="loss" style="width:${100 - r.wr}%"></i></div>
      <div class="muf-bar-labels"><span>${r.wr.toFixed(1)}%</span><span>${(100 - r.wr).toFixed(1)}%</span></div>
      <p class="muf-text">De cada 10 partidas, <b>${esc(a.name)}</b> gana unas <b>${Math.round(r.wr / 10)}</b> contra <b>${esc(b.name)}</b> ·
        ${r.games.toLocaleString('es-MX')} partidas${r.direct ? '' : ' (calculado desde el lado del rival)'}.</p>
      ${r.first != null && r.games >= minGames ? `<div class="muf-turns"><div><span>Yendo primero</span><b class="${muTone(r.first)}">${r.first.toFixed(1)}%</b></div>
        <div><span>Yendo segundo</span><b class="${muTone(r.second)}">${r.second.toFixed(1)}%</b></div></div>` : ''}
      ${r.games < minGames ? `<p class="muf-warn">⚠ Solo ${r.games} partidas: tómalo como tendencia, no como dato firme.</p>` : ''}`;
    }
  }
  // Mejores y peores enfrentamientos del deck elegido (con suficientes partidas)
  const rows = all.filter(d => d !== a).map(d => ({ d, r: muLookup(keyOf(a), keyOf(d)) })).filter(x => x.r && x.r.games >= minGames);
  const best = [...rows].sort((x, y) => y.r.wr - x.r.wr).slice(0, 4);
  const worst = [...rows].sort((x, y) => x.r.wr - y.r.wr).filter(x => !best.includes(x)).slice(0, 4);
  const list = (items, title) => `<div><h3>${title}</h3>${items.length ? `<ul>${items.map(({ d, r }) => `
    <li><button type="button" data-muf-pick="${esc(keyOf(d))}">${iconOf(d)}<span class="one-line">${esc(d.name)}</span><b class="${muTone(r.wr)}">${Math.round(r.wr)}%</b></button></li>`).join('')}</ul>`
    : '<p class="card-meta">Sin datos suficientes.</p>'}</div>`;
  out.innerHTML = `${main}<div class="muf-lists">${list(best, `✅ Donde mejor le va a ${esc(a.name)}`)}${list(worst, `⛔ Donde peor le va`)}</div>`;
  out.querySelectorAll('[data-muf-pick]').forEach(btn => btn.addEventListener('click', () => { B.value = btn.dataset.mufPick; renderMatchupFinder(); }));
}

function bindMatchupFinder() {
  if (!muState || !document.getElementById('muFinder')) return;
  const A = document.getElementById('mufA'), B = document.getElementById('mufB');
  A.addEventListener('change', renderMatchupFinder);
  B.addEventListener('change', renderMatchupFinder);
  document.getElementById('mufSwap').addEventListener('click', () => { [A.value, B.value] = [B.value, A.value]; renderMatchupFinder(); });
  $app.querySelectorAll('[data-mu-a]').forEach(td => td.addEventListener('click', () => {
    A.value = td.dataset.muA; B.value = td.dataset.muB; renderMatchupFinder();
    document.getElementById('muFinder').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  renderMatchupFinder();
}

// ---------- Enfrentamientos y techs (Pokémon) ----------
// Techs: cartas que hacen que el MISMO deck gane más contra el rival elegido (torneos online con listas).
// "Por qué": la ventaja medida + lo que hace la carta (texto oficial en inglés) con pistas de su efecto.
const TECH_HINTS = [
  [/stage 2/i, 'castiga a los Pokémon de Fase 2'],
  [/retreat cost|switch your active|switch it with|switch in/i, 'da movilidad para cambiar de Pokémon activo sin perder energía'],
  [/(have no abilities|can't use any abilities|abilities.{0,40}(no effect|can't be used))/i, 'anula habilidades'],
  [/discard an energy from (1 of )?your opponent|discard .{0,30}energy attached to (1 of )?your opponent/i, 'le quita energía al rival'],
  [/(opponent|each player) shuffles (his or her|their) hand|shuffle .{0,20}hand.{0,40}opponent/i, 'interrumpe la mano del rival'],
  [/(\d+ damage|damage counters?) .{0,50}(to|on) (\d+ of )?(your opponent's |each of your opponent's )?bench/i, 'hace daño a la banca del rival'],
  [/more damage to your opponent's active pokémon ex|more damage to .{0,30}pokémon ex/i, 'pega más fuerte a los Pokémon ex'],
  [/knock(ed)? out .{0,60}(take|draw) .{0,20}(more|extra) prize/i, 'toma premios extra'],
  [/prevent all (damage|effects)/i, 'protege de sus ataques'],
  [/\+\d+ hp|gets \+\d+ hp/i, 'da PS extra para aguantar un golpe más'],
  [/heal/i, 'cura daño'],
  [/for each prize card your opponent has taken|prize cards your opponent has taken/i, 'se fortalece cuando vas perdiendo en premios'],
  [/takes? \d+ fewer prize/i, 'hace que el rival tome un premio menos'],
  [/look at the (top|bottom) \d+ cards of your deck.{0,60}pokémon/i, 'te ayuda a encontrar el Pokémon que necesitas'],
  [/draw (\d+ )?cards?/i, 'te da robo para reponerte'],
  [/search your deck/i, 'busca cartas clave de tu deck'],
  [/your opponent's active pokémon is now (asleep|confused|paralyzed|poisoned|burned)/i, 'deja al rival con una condición especial'],
  [/item cards? .{0,40}(can't|cannot) (play|be played)/i, 'bloquea objetos del rival'],
];
const techHints = text => TECH_HINTS.filter(([re]) => re.test(text || '')).map(([, t]) => t).slice(0, 3);

async function viewMatchups(params) {
  const src = params.get('fuente') === 'online' ? 'online' : 'oficial';
  const [m, techs, tl, usage] = await Promise.all([loadMeta(), api('/api/meta/techs').catch(() => null), api('/api/meta/pokemon/decks').catch(() => ({ list: [] })), loadCards('pokemon').catch(() => null)]);
  const data = (src === 'oficial' ? m.official : m.online) || {};
  const sprites = m.sprites || {};
  const mu = data.matchups?.decks?.length ? data.matchups : null;
  // Cada deck rival con su tier y el arte de la tier list (mismo diseño que Yu-Gi-Oh!)
  const slug = v => String(v || '').toLowerCase().replace(/['’]s\b/g, '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const tierBy = new Map();
  for (const a of tl.list || []) for (const n of [a.name, a.alias].filter(Boolean)) tierBy.set(slug(n), a);
  const tdecks = (techs?.decks || []).map(d => ({ ...d, tl: tierBy.get(slug(d.name)) || null }));
  const tierLabel = d => (d.tl?.tier != null ? `Tier ${d.tl.tier}` : 'Rogue');
  const faceImg = d => (d.tl?.face?.img ? `<img src="${esc(d.tl.face.img)}" alt="" loading="lazy" decoding="async">` : deckIcons(d, sprites));
  let pick = tdecks.find(d => d.key === (params.get('deck') ? tdecks.find(x => slug(x.name) === slug(params.get('deck')))?.key : sessionStorage.getItem('techVs'))) || tdecks[0];
  const img = usage?.images || {};
  const cardImgUrl = c => img[`${c.set}-${c.number}`] || limitlessCardImage(c.set, c.number);
  // Staples del formato: lo que más se juega en todas las listas, por tipo de carta
  const STAPLE_COLS = [['trainer', 'Entrenadores', 'Lo que casi todos los decks llevan'], ['pokemon', 'Pokémon', 'Pokémon de apoyo que van en muchos decks'], ['energy', 'Energía', 'Energías especiales y básicas más usadas']];
  const staples = (usage?.overall || []).length ? STAPLE_COLS.map(([k, t, hint]) => [k, t, hint, usage.overall.filter(c => c.category === k).slice(0, 10)]).filter(x => x[3].length) : [];
  const stapleRow = c => { const u = cardImgUrl(c); return `<li ${u ? `data-zoom-card="${esc(u.replace('/low.webp', '/high.webp').replace('_SM.png', '_LG.png'))}" data-label="${esc(c.name)}"` : ''}>
      <span class="st-img">${u ? `<img src="${esc(u)}" alt="" loading="lazy" decoding="async" onerror="this.style.display='none'">` : ''}</span>
      <span class="st-name"><b class="one-line">${esc(c.name)}</b><small>×${c.avg} por lista</small></span>
      <span class="st-pct"><b>${Math.round(c.pct)} %</b><i style="--w:${Math.min(100, c.pct)}%"></i></span></li>`; };
  // Techs contra el meta: lo que cada carta le sube al deck que la usa contra cada rival, pesado por cuánto se juega el rival
  const metaTechs = (() => {
    if (!techs) return [];
    const by = new Map();
    const shareOf = d => d.tl?.official?.share || d.tl?.online?.share || 0;
    const totalShare = tdecks.reduce((a, d) => a + shareOf(d), 0) || 1;
    for (const d of tdecks) for (const t of (techs.techs[d.key] || []).filter(x => x.lift > 0)) {
      const c = by.get(t.name) || by.set(t.name, { name: t.name, set: t.set, number: t.number, cat: t.cat, score: 0, cover: 0, beats: [] }).get(t.name);
      c.score += shareOf(d) * t.lift; c.cover += shareOf(d); c.beats.push({ d, lift: t.lift });
    }
    return [...by.values()].filter(c => c.beats.length).sort((a, b) => b.score - a.score).slice(0, 8)
      .map(c => ({ ...c, coverPct: Math.round(c.cover / totalShare * 100), avg: c.beats.reduce((a, x) => a + x.lift, 0) / c.beats.length }));
  })();
  const CAT_ES = { p: 'Pokémon', t: 'Entrenador', e: 'Energía' };

  $app.innerHTML = `
    ${compNav('enfrentamientos', 'pokemon')}
    <div class="page-head"><div><h1>⚔️ Matchups y techs</h1>
      <p class="muted">Prepárate para el torneo: qué cartas rinden contra más decks del meta, cuáles conviene contra el deck que te preocupa y cómo le va a cada deck contra los demás.</p></div></div>

    ${metaTechs.length ? `<section class="panel ms-panel">
      <div class="panel-title"><h2>🛡️ Techs contra el meta</h2><span class="card-meta">Las ${metaTechs.length} cartas que más % de victorias suman contra el metajuego completo</span></div>
      <p class="card-meta ms-intro">Se suma lo que cada carta le ayuda al deck que la juega contra cada rival principal, pesado por cuánto se juega ese rival. Arriba: las que rinden contra más decks.</p>
      <div class="ms-grid">${metaTechs.map((c, i) => { const u = limitlessCardImage(c.set, c.number); return `<article class="ms-card">
        <div class="ms-img">${u ? `<img src="${esc(u)}" alt="${esc(c.name)}" loading="lazy" data-zoom="${esc(u.replace(/_SM\.png$/, '_LG.png'))}">` : `<span class="db-noimg">${esc(c.name)}</span>`}<span class="tech-rank">${i + 1}</span></div>
        <div class="ms-body">
          <b class="ms-name">${esc(c.name)}</b>
          ${CAT_ES[c.cat] ? `<span class="tech-kind">${CAT_ES[c.cat]}</span>` : ''}
          <div class="ms-cover"><b>${c.coverPct} %</b><span>del meta le juega peor<br><small>${c.beats.length} deck${c.beats.length === 1 ? '' : 's'} · +${c.avg.toFixed(1)} pts en promedio</small></span></div>
          <div class="ms-decks">${c.beats.sort((a, b) => b.lift - a.lift).map(({ d, lift }) => `<button type="button" class="ms-deck good" data-go-rival="${esc(d.key)}" title="+${lift.toFixed(1)} pts contra ${esc(d.name)}">${deckIcons(d, sprites)}<span>+${lift.toFixed(1)}</span></button>`).join('')}</div>
        </div></article>`; }).join('')}</div>
    </section>` : ''}

    ${staples.length ? `<section class="panel st-panel" id="staples">
      <div class="panel-title"><h2>📜 Staples del formato</h2><span class="card-meta">En las ${(usage.lists || 0).toLocaleString('es-MX')} listas recientes de torneos online grandes · % de listas que la juegan</span></div>
      <div class="st-grid">${staples.map(([k, t, hint, list]) => `<div class="st-col ${k}"><h3>${t}</h3><p class="card-meta">${hint}</p><ul>${list.map(stapleRow).join('')}</ul></div>`).join('')}</div>
      <p class="card-meta st-foot">Las cartas de cada deck (núcleo, flexibles y techs) están en su página: elígelo en la <a href="#/competitivo">tier list</a>.</p>
    </section>` : ''}

    ${tdecks.length ? `<section class="panel tech-panel" id="techPanel">
      <div class="panel-title"><h2>🎯 Techs contra un deck</h2><span class="card-meta" id="techSources">${tdecks.length} decks del meta · elige el que te preocupa</span></div>
      <nav class="tw-pick" aria-label="Elige el deck rival">${tdecks.map(d => `
        <button type="button" class="tw-deck pkm ${d === pick ? 'active' : ''}" data-vs="${esc(d.key)}" aria-pressed="${d === pick}" title="${esc(d.name)}">
          <span class="tw-art">${faceImg(d)}</span>
          <span class="tw-name"><b>${esc(d.name)}</b><small>${tierLabel(d)}</small></span></button>`).join('')}</nav>
      <div class="tp-detail" id="techList" aria-live="polite"></div>
      <details class="manual method"><summary>¿Cómo se calcula?</summary>
        <p class="card-meta">Con dos fuentes de Limitless: los <b>torneos oficiales</b> recientes (Regionales e Internacionales; listas de los jugadores que pasaron al día 2 y todas sus partidas) y los <b>torneos online</b> grandes (listas y emparejamientos). Para cada carta se compara el % de victorias contra el rival
        de las listas de un mismo deck que la llevan contra las del mismo deck que no la llevan (así no cuenta que la jueguen decks fuertes), y se combinan
        todos los decks. Solo aparecen cartas que no son base de su deck y con suficientes partidas; con pocas partidas la ventaja se reduce. Las razones y los puntos débiles cruzan el texto oficial de las cartas con lo que casi
        siempre juega el rival (tipos, debilidades, PS, habilidades, Fase 2). Es una pista estadística para tu preparación: pruébala en tu lista antes de un torneo.</p></details>
    </section>` : '<div class="empty small">Los techs aparecen después de la próxima actualización del metajuego.</div>'}

    <div class="section-head"><h2>📈 Enfrentamientos</h2>
      <div class="segmented dark" id="srcSel">${[['oficial', 'Oficiales'], ['online', 'Online']].map(([k, t]) => `<button type="button" class="${src === k ? 'active' : ''}" data-src="${k}">${t}</button>`).join('')}</div></div>
    ${mu ? matchupMatrix({ decks: mu.decks, all: mu.all, cells: mu.cells, game: 'pokemon', keyOf: d => d.key, iconOf: d => deckIcons(d, sprites),
      note: src === 'oficial'
        ? `Partidas de ${mu.events?.length ? mu.events.map(e => esc(e.name)).join(', ') : 'eventos oficiales recientes'} (Limitless Labs, sin espejos)`
        : 'Partidas de torneos online de Limitless (sin espejos)' }) : '<div class="empty small">Sin datos de enfrentamientos para esta fuente.</div>'}`;

  document.getElementById('srcSel').addEventListener('click', e => { const b = e.target.closest('[data-src]'); if (b) go(`#/competitivo/enfrentamientos?fuente=${b.dataset.src}`); });
  $app.querySelectorAll('[data-zoom-card]').forEach(li => li.addEventListener('click', () => openLightbox([{ url: li.dataset.zoomCard, label: li.dataset.label }], 0)));
  $app.querySelectorAll('.ms-img img[data-zoom]').forEach(im => im.addEventListener('click', () => openLightbox([{ url: im.dataset.zoom, label: im.alt }], 0)));
  bindMatchupFinder();
  if (!pick) return;
  const srcBox = document.getElementById('techSources');
  if (srcBox && techs.sources) {
    const on = techs.sources.online, off = techs.sources.official?.events || [];
    const parts = [];
    if (off.length) parts.push(`${off.length} eventos oficiales (${off.reduce((n, e) => n + e.lists, 0).toLocaleString('es-MX')} listas del día 2)`);
    if (on) parts.push(`${on.events} torneos online grandes (${(on.lists || 0).toLocaleString('es-MX')} listas)`);
    srcBox.textContent = `${tdecks.length} decks del meta · ${parts.length ? `fuentes: ${parts.join(' + ')}` : 'elige el que te preocupa'}`;
  }
  // % de A contra B en los enfrentamientos (oficiales y, si no hay, online), por nombre de deck
  const muAll = ['official', 'online'].map(k => m[k]?.matchups).filter(x => x?.decks?.length);
  const wrVs = (aName, bName) => {
    for (const M of muAll) {
      const ka = M.decks.find(d => slug(d.name) === slug(aName))?.key, kb = M.decks.find(d => slug(d.name) === slug(bName))?.key;
      if (!ka || !kb) continue;
      const d = M.cells?.[ka]?.[kb]; if (d) return d;
      const r = M.cells?.[kb]?.[ka]; if (r) return { games: r.games, wr: 100 - r.wr };
    }
    return null;
  };
  const muNames = [...new Map(muAll.flatMap(M => M.decks).map(d => [slug(d.name), d])).values()];

  const archName = id => techs.archNames?.[id] || id;
  const TYPE_ES = { Grass: 'Planta', Fire: 'Fuego', Water: 'Agua', Lightning: 'Rayo', Psychic: 'Psíquico', Fighting: 'Lucha', Darkness: 'Oscuridad', Metal: 'Metal', Dragon: 'Dragón', Colorless: 'Incoloro', Fairy: 'Hada' };
  const SRC_ES = { online: 'Online', oficial: 'Oficiales' };
  const list2 = arr => arr.length <= 1 ? (arr[0] || '') : `${arr.slice(0, -1).join(', ')} y ${arr.at(-1)}`;
  // Razones concretas: lo que hace el tech cruzado con lo que juega el rival (sus cartas que casi siempre lleva)
  function contextReasons(t, info, rival, profile, rinfo) {
    const out = [], text = info.text || '';
    const core = profile.filter(p => p.cat === 'p').map(p => ({ ...p, ...(rinfo[p.name] || {}) }));
    const exs = core.filter(p => / ex$/i.test(p.name)).map(p => p.name);
    const stage2 = core.filter(p => p.stage === 'Stage2').map(p => p.name);
    const withAbility = core.filter(p => p.abilities?.length).map(p => `${p.name} (${p.abilities[0]})`);
    const special = profile.filter(p => p.cat === 'e').map(p => p.name);
    const tools = profile.filter(p => p.cat === 't' && (rinfo[p.name]?.trainer_type === 'Tool')).map(p => p.name);
    const attackers = core.filter(p => p.hp && p.stage !== 'Basic' || / ex$/i.test(p.name));
    if (/stage 2/i.test(text) && stage2.length) out.push(`${rival} depende de Pokémon de Fase 2 (${list2(stage2.slice(0, 3))}) y esta carta los castiga.`);
    if (/abilit/i.test(text) && /(no abilities|can't use|have no|is blocked|their abilities)/i.test(text) && withAbility.length) out.push(`${rival} usa habilidades clave: ${list2(withAbility.slice(0, 3))}.`);
    if (/pokémon ex/i.test(text) && exs.length) out.push(`Sus Pokémon principales son ex (${list2(exs.slice(0, 3))}), justo a los que afecta esta carta.`);
    if (/special energy/i.test(text) && special.length) out.push(`${rival} juega Energía especial (${list2(special.slice(0, 2))}).`);
    if (/pokémon tool/i.test(text) && tools.length) out.push(`${rival} usa Herramientas (${list2(tools.slice(0, 2))}).`);
    if (/prize cards? your opponent has taken|for each prize card/i.test(text) && exs.length) out.push(`${rival} toma premios rápido con sus ex, y esta carta se vuelve más fuerte mientras vas perdiendo.`);
    if (/(damage counters?|\d+ damage).{0,50}bench/i.test(text)) {
      const fragile = core.filter(p => p.stage === 'Basic' && p.hp && p.hp <= 70).map(p => `${p.name} (${p.hp} PS)`);
      if (fragile.length) out.push(`Sus básicos en banca tienen pocos PS: ${list2(fragile.slice(0, 3))}.`);
    }
    // Efectos que nombran un tipo con símbolo ({N} = Dragón…): ¿el rival juega Pokémon de ese tipo?
    const SYM = { G: 'Grass', R: 'Fire', W: 'Water', L: 'Lightning', P: 'Psychic', F: 'Fighting', D: 'Darkness', M: 'Metal', N: 'Dragon', Y: 'Fairy', C: 'Colorless' };
    const target = /opponent's \{([A-Z])\} Pokémon/.exec(text)?.[1];
    if (target && SYM[target]) {
      const hit = core.filter(p => p.types?.includes(SYM[target])).map(p => p.name);
      const newWeak = /weakness .{0,60}is now \{([A-Z])\}/i.exec(text)?.[1];
      if (hit.length) out.push(`Afecta a los Pokémon de tipo ${TYPE_ES[SYM[target]]} del rival (${list2(hit.slice(0, 3))})${newWeak && SYM[newWeak] ? ` y los vuelve débiles a ${TYPE_ES[SYM[newWeak]]}: con un atacante de ese tipo les haces el doble de daño` : ''}.`);
    }
    if (/takes? \d+ fewer prize/i.test(text) && exs.length) out.push(`${rival} gana tomando premios con sus ataques; con esta carta toma un premio menos al noquear.`);
    if (/damage counters on your opponent's benched|on your benched pokémon|to your benched/i.test(rinfo[core[0]?.name]?.text || '') && /benched pokémon.{0,40}(prevent|can't|isn't affected|no damage)/i.test(text)) out.push(`Protege tu banca del daño que reparte ${rival}.`);
    // Debilidad: el tipo del tech coincide con la debilidad de los Pokémon clave del rival
    if (info.category === 'pokemon' && info.types?.length) {
      const weak = core.filter(p => p.weaknesses?.some(w => info.types.includes(w))).map(p => p.name);
      if (weak.length) out.push(`Es de tipo ${TYPE_ES[info.types[0]] || info.types[0]} y ${list2(weak.slice(0, 2))} ${weak.length > 1 ? 'son débiles' : 'es débil'} a ese tipo (doble daño).`);
      // ¿Noquea de un golpe a algún Pokémon clave?
      const big = Math.max(0, ...(info.attacks || []).map(a => a.damage));
      const kos = attackers.filter(p => p.hp && big >= p.hp).map(p => `${p.name} (${p.hp} PS)`);
      if (big && kos.length) out.push(`Su ataque de ${big} de daño noquea de un golpe a ${list2(kos.slice(0, 2))}.`);
    }
    return out.slice(0, 3);
  }

  // Puntos débiles del rival: lo que casi siempre juega (Pokémon, energía, herramientas) cruzado con el texto de esas cartas
  const WEAK_IC = { weak: '🎯', stage2: '🪜', prize: '🏅', ability: '✨', bench: '💥', energy: '⚡', tool: '🔧' };
  const TYPE_ES2 = { Grass: 'Planta', Fire: 'Fuego', Water: 'Agua', Lightning: 'Rayo', Psychic: 'Psíquico', Fighting: 'Lucha', Darkness: 'Oscuridad', Metal: 'Metal', Dragon: 'Dragón', Colorless: 'Incoloro', Fairy: 'Hada' };
  const weakPoints = (profile, rinfo) => {
    const core = profile.filter(p => p.cat === 'p' && p.share >= 60).map(p => ({ ...p, ...(rinfo[p.name] || {}) }));
    const out = [];
    // Sus atacantes: los Pokémon de su ícono (p. ej. Dragapult ex) y sus evoluciones; no los ex de apoyo (Fezandipiti ex, Meowth ex)
    const iconWords = (pick.icons || []).flatMap(i => String(i).split('-')).filter(w => w !== 'mega' && w.length > 2);
    const main = core.filter(p => iconWords.some(w => slug(p.name).split(' ').includes(w)) || p.stage === 'Stage2' || p.stage === 'Stage1');
    const wk = new Map();
    for (const p of main) for (const w of p.weaknesses || []) wk.set(w, [...(wk.get(w) || []), p.name]);
    const topW = [...wk].sort((a, b) => b[1].length - a[1].length)[0];
    if (topW) out.push({ k: 'weak', t: `Débil a ${TYPE_ES2[topW[0]] || topW[0]}`, d: `${topW[1].slice(0, 2).join(' y ')} recibe${topW[1].length > 1 ? 'n' : ''} el doble de daño de ese tipo`, n: 3 + topW[1].length });
    const s2 = core.filter(p => p.stage === 'Stage2').map(p => p.name);
    if (s2.length) out.push({ k: 'stage2', t: 'Depende de evolucionar a Fase 2', d: `${s2.slice(0, 2).join(' y ')}: castiga sus básicos antes de que evolucione`, n: 4 });
    const megas = core.filter(p => /^mega /i.test(p.name)).map(p => p.name), exs = core.filter(p => / ex$/i.test(p.name) && !/^mega /i.test(p.name)).map(p => p.name);
    if (megas.length || exs.length >= 2) out.push({ k: 'prize', t: megas.length ? 'Sus Mega ex dan 3 premios' : 'Juega con varios ex (2 premios)', d: `${(megas.length ? megas : exs).slice(0, 2).join(' y ')}: noquéalos para cerrar rápido`, n: megas.length ? 5 : 2 });
    const ab = core.filter(p => p.abilities?.length && p.share >= 80).map(p => `${p.name} (${p.abilities[0]})`);
    if (ab.length) out.push({ k: 'ability', t: 'Depende de habilidades', d: ab.slice(0, 2).join(' · '), n: 2 + ab.length });
    const fragile = core.filter(p => p.stage === 'Basic' && p.hp && p.hp <= 70 && !/ ex$/i.test(p.name)).map(p => `${p.name} (${p.hp} PS)`);
    if (fragile.length) out.push({ k: 'bench', t: 'Básicos frágiles en la banca', d: fragile.slice(0, 2).join(' · '), n: 1 + fragile.length });
    const special = profile.filter(p => p.cat === 'e' && p.share >= 50 && !/^(basic )?(grass|fire|water|lightning|psychic|fighting|darkness|metal|fairy) energy$/i.test(p.name)).map(p => p.name);
    if (special.length) out.push({ k: 'energy', t: 'Usa Energía especial', d: special.slice(0, 2).join(' · '), n: 2 });
    return out.sort((a, b) => b.n - a.n).slice(0, 3);
  };
  const header = (weak, loading) => {
    const R = esc(pick.name), T = pick.tl;
    const counters = muNames.filter(d => slug(d.name) !== slug(pick.name)).map(d => ({ d, r: wrVs(d.name, pick.name) })).filter(x => x.r && x.r.games >= 30 && x.r.wr >= 52)
      .sort((a, b) => b.r.wr - a.r.wr).slice(0, 3);
    const counterHTML = counters.length ? `<li><i>⚔️</i><span><b>Decks que le ganan</b><span class="tph-chips">${counters.map(({ d, r }) => (tdecks.some(x => slug(x.name) === slug(d.name))
      ? `<button type="button" class="tph-chip" data-go-rival-mu="${esc(tdecks.find(x => slug(x.name) === slug(d.name)).key)}">${esc(d.name)} <em>${Math.round(r.wr)} %</em></button>`
      : `<span class="tph-chip off">${esc(d.name)} <em>${Math.round(r.wr)} %</em></span>`)).join('')}</span></span></li>` : '';
    const top = (techs.techs[pick.key] || [])[0];
    const techTip = top ? `<li><i>🃏</i><span><b>Su mejor tech: ${esc(top.name)}</b><small>el mismo deck gana +${top.lift.toFixed(1)} pts contra ${R} cuando la incluye</small></span></li>` : '';
    const page = T ? `<li><i>📖</i><span><b><a href="#/competitivo/deck/${encodeURIComponent(T.name)}">Ver su lista y sus cartas</a></b><small>lo que juega, sus mejores y peores enfrentamientos</small></span></li>` : '';
    return `<header class="tph">
        <div class="tph-top">
          <div class="tph-art pkm">${faceImg(pick)}</div>
          <div class="tph-title"><h3>${deckIcons(pick, sprites)} ${R}</h3><span class="tp-tier t${T?.tier ?? 'r'}">${tierLabel(pick)}</span>
            <p class="card-meta">${[T?.official ? `${T.official.share.toFixed(1)} % de los jugadores en eventos oficiales` : '', T?.online?.winrate != null ? `gana el ${pct(T.online.winrate)} de sus partidas online` : ''].filter(Boolean).join(' · ')}</p></div>
        </div>
        <div class="tph-cols">
          <section class="tph-col"><h4>Sus puntos débiles</h4>${weak.length ? `<ul class="tph-list weak">${weak.map(w => `<li title="${esc(w.d)}"><i>${WEAK_IC[w.k] || '•'}</i><span><b>${esc(w.t)}</b><small>${esc(w.d)}</small></span></li>`).join('')}</ul>`
            : `<p class="card-meta">${loading ? 'Revisando sus cartas…' : 'Sin puntos débiles claros en su lista.'}</p>`}</section>
          <section class="tph-col"><h4>Cómo jugarle</h4><ul class="tph-list">${counterHTML}${techTip}${page}</ul></section>
        </div>
      </header>`;
  };
  const renderTechs = async () => {
    const list = techs.techs[pick.key] || [];
    const profile = techs.profiles?.[pick.key] || [];
    const box = document.getElementById('techList');
    box.innerHTML = header([], true) + (list.length ? `<p class="tech-intro">Cartas que ayudan contra <b>${esc(pick.name)}</b>, de la que más a la que menos:</p>
      <div class="tech-grid">${list.map((t, i) => {
        const img = limitlessCardImage(t.set, t.number);
        const games = t.with.games + t.without.games;
        const srcs = Object.entries(t.sources || {}).filter(([, n]) => n).map(([k, n]) => `<span class="tech-src ${k}">${SRC_ES[k] || k} · ${n.toLocaleString('es-MX')} partidas</span>`).join('');
        const ex = (t.examples || []).filter(e => e[1] >= 5 && e[3] >= 5).slice(0, 2);
        return `<article class="tech-card">
          <div class="tech-img">${img ? `<img src="${esc(img)}" alt="${esc(t.name)}" loading="lazy" data-zoom="${esc(img.replace(/_SM\.png$/, '_LG.png'))}">` : `<span class="db-noimg">${esc(t.name)}</span>`}<span class="tech-rank">${i + 1}</span></div>
          <div class="tech-body">
            <div class="tech-top"><b>${esc(t.name)}${t.line?.length ? `<small> con ${esc(t.line.join(', '))}</small>` : ''}</b><span class="tech-lift" title="Puntos de % de victorias de más para el mismo deck">+${t.lift.toFixed(1)} pts</span></div>
            <div class="tech-srcs">${srcs}</div>
            <div class="tech-why" data-why="${esc(t.name)}"><span class="tech-loading">Revisando qué hace la carta…</span></div>
            ${ex.length ? `<ul class="tech-ex">${ex.map(e => `<li><b>${esc(archName(e[0]))}</b>: ${e[2]}% de victorias con la carta vs ${e[4]}% sin ella <small>(${e[1] + e[3]} partidas, ${SRC_ES[e[5]] || e[5]})</small></li>`).join('')}</ul>` : ''}
            <p class="tech-stat">En total, el mismo deck gana <b>${t.lift.toFixed(1)} puntos más</b> contra ${esc(pick.name)} cuando la incluye (${games.toLocaleString('es-MX')} partidas).</p>
            <details class="tech-text"><summary>Texto de la carta (inglés)</summary><p data-text="${esc(t.name)}">Cargando…</p></details>
          </div>
        </article>`;
      }).join('')}</div>` : `<div class="empty small">Todavía no hay suficientes partidas para recomendar techs contra ${esc(pick.name)}.</div>`);
    const bindHead = () => box.querySelectorAll('[data-go-rival-mu]').forEach(b => b.addEventListener('click', () => selectRival(b.dataset.goRivalMu)));
    bindHead();
    box.querySelectorAll('.tech-img [data-zoom]').forEach(im => im.addEventListener('click', () => openLightbox([{ url: im.dataset.zoom, label: im.alt }], 0)));
    // Texto de los techs y de las cartas clave del rival (para cruzar lo que hace cada tech con lo que juega el rival)
    const rivalNames = profile.filter(p => p.cat === 'p' || p.cat === 'e').slice(0, 8).map(p => p.name);
    const names = [...new Set([...rivalNames, ...list.map(t => t.name)])].slice(0, 18);
    const { cards } = await api(`/api/meta/card-text?names=${encodeURIComponent(names.join('|'))}`).catch(() => ({ cards: {} }));
    if (!document.body.contains(box)) return;
    const rinfo = Object.fromEntries(rivalNames.map(n => [n, cards[n] || {}]));
    const head = box.querySelector('.tph');
    if (head) { head.outerHTML = header(weakPoints(profile, rinfo), false); bindHead(); }
    for (const t of list) {
      const info = cards[t.name] || {};
      const hints = techHints(info.text);
      const ctx = contextReasons(t, info, pick.name, profile, rinfo);
      const kind = info.category === 'pokemon' ? `Pokémon${info.stage === 'Basic' ? ' básico' : info.stage ? ` (${info.stage.replace('Stage', 'Fase ')})` : ''}` : info.trainer_type ? ({ Supporter: 'Partidario', Item: 'Objeto', Tool: 'Herramienta', Stadium: 'Estadio' }[info.trainer_type] || 'Entrenador') : info.category === 'energy' ? 'Energía especial' : '';
      const why = box.querySelector(`[data-why="${CSS.escape(t.name)}"]`);
      if (why) why.innerHTML = `${kind ? `<span class="tech-kind">${esc(kind)}</span> ` : ''}${ctx.length
        ? `<b>Por qué contra ${esc(pick.name)}:</b><ul class="tech-reasons">${ctx.map(r => `<li>${esc(r)}</li>`).join('')}</ul>${hints.length ? `<small class="tech-does">Qué hace: ${esc(hints.join('; '))}.</small>` : ''}`
        : hints.length ? `<b>Qué hace:</b> ${esc(hints.join('; '))}.`
        : `<b>Por qué:</b> los resultados muestran que rinde mejor contra ${esc(pick.name)} que la carta que reemplaza (revisa su texto).`}`;
      const txt = box.querySelector(`[data-text="${CSS.escape(t.name)}"]`);
      if (txt) txt.textContent = info.text || 'Sin texto disponible todavía.';
    }
  };
  const selectRival = key => {
    const d = tdecks.find(x => x.key === key); if (!d) return;
    pick = d; sessionStorage.setItem('techVs', pick.key);
    document.querySelectorAll('.tw-deck').forEach(x => { const on = x.dataset.vs === key; x.classList.toggle('active', on); x.setAttribute('aria-pressed', on); if (on) x.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
    renderTechs();
  };
  document.querySelector('.tw-pick').addEventListener('click', e => { const b = e.target.closest('[data-vs]'); if (b) { selectRival(b.dataset.vs); document.getElementById('techList').scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
  document.querySelectorAll('[data-go-rival]').forEach(b => b.addEventListener('click', () => {
    selectRival(b.dataset.goRival); document.getElementById('techPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  renderTechs();
}

// Enfrentamientos y techs de Yu-Gi-Oh! (ladder de YGO Omega)
// Techs: cartas que, cuando el rival las tiene, le bajan el % de victorias al arquetipo elegido.
async function viewYgoMatchups() {
  const [m, techs, usage] = await Promise.all([loadYgo(), api('/api/meta/yugioh/techs').catch(() => null), loadCards('yugioh').catch(() => null)]);
  const img = { ...(m.images || {}), ...(techs?.images || {}), ...(usage?.images || {}) };
  const L = m.omega_ladder || {};
  const tdecks = techs?.decks || [];
  const info = techs?.card_info || {};
  // Staples del formato (todas las listas de torneo): lo que juegan muchos arquetipos en el main, el side y el Extra
  const staples = usage ? [
    ['main', 'Main Deck', 'Las que juegan muchos arquetipos distintos', (usage.main || []).filter(c => c.staple).slice(0, 10)],
    ['side', 'Side Deck', 'Lo que más se mete en el side', (usage.side || []).slice(0, 10)],
    ['extra', 'Extra Deck', 'Monstruos genéricos que van en cualquier Extra', (usage.extra || []).filter(c => c.staple).slice(0, 10)],
  ].filter(x => x[3].length) : [];
  const stapleRow = c => `<li data-ygo="${esc(c.id)}" data-ygo-link>
      <span class="st-img"><img src="${esc(img[c.id] || `/img/ygo/small/${c.id}.jpg`)}" alt="" loading="lazy" decoding="async" onerror="this.style.display='none'"></span>
      <span class="st-name"><b class="one-line">${esc(c.name)}</b><small>${c.archetypes ? `${c.archetypes} arquetipos · ` : ''}×${c.avg}</small></span>
      <span class="st-pct"><b>${Math.round(c.pct)} %</b><i style="--w:${Math.min(100, c.pct)}%"></i></span></li>`;
  const ladder = new Map((L.decks || []).map(d => [d.name, d]));
  const cells = L.matchups?.cells || {};
  // % de A contra B (dato directo o el complemento del rival)
  const wrVs = (a, b) => { const d = cells[a]?.[b]; if (d) return d; const r = cells[b]?.[a]; return r ? { games: r.games, wr: 100 - r.wr } : null; };
  let pick = tdecks.find(d => d.name === sessionStorage.getItem('techVs:ygo')) || tdecks[0];
  const cardImg = (id, name) => (img[id] || /^\d+$/.test(String(id)) ? `<img src="${esc(img[id] || `/img/ygo/small/${id}.jpg`)}" alt="${esc(name)}" loading="lazy">` : `<span class="db-noimg">${esc(name)}</span>`);
  const tierChip = d => (d?.tier ? `<span class="tp-tier t${d.tier}">Tier ${d.tier}</span>` : '');
  const tierLabel = d => (d.tier != null ? `Tier ${d.tier}` : 'Rogue');
  const WEAK_IC = { deck: '🔍', summon: '✨', gy: '⚰️', extra: '🌀', st: '📜' };
  const tourney = id => {
    const x = info[id]; if (!x) return '';
    const bits = [x.side ? `en el side del <b>${Math.round(x.side)} %</b> de las listas de torneo` : '', x.main ? `en el main del <b>${Math.round(x.main)} %</b>` : '', x.price_mxn ? `desde <b>${money(x.price_mxn)}</b>` : ''].filter(Boolean);
    return bits.length ? `<p class="tech-tourney">🏆 ${bits.join(' · ')}</p>` : '';
  };

  // ---- Side contra el meta: cartas que más le quitan al metajuego completo (lo que le baja a cada deck × cuánto se juega) ----
  const metaSide = (() => {
    const by = new Map();
    const shareOf = n => ladder.get(n)?.share || 0;
    const totalShare = tdecks.reduce((a, d) => a + shareOf(d.name), 0) || 1;
    for (const d of tdecks) {
      for (const t of (techs.techs[d.name] || []).filter(x => x.verified !== false && x.lift != null)) {
        const c = by.get(t.id) || by.set(t.id, { id: t.id, name: t.name, kind: t.kind, score: 0, cover: 0, beats: [], backfires: [] }).get(t.id);
        c.score += shareOf(d.name) * t.lift; c.cover += shareOf(d.name); c.beats.push({ d, lift: t.lift });
      }
      for (const a of techs.avoid?.[d.name] || []) {
        const c = by.get(a.id) || by.set(a.id, { id: a.id, name: a.name, kind: '', score: 0, cover: 0, beats: [], backfires: [] }).get(a.id);
        c.score -= shareOf(d.name) * Math.abs(a.lift); c.backfires.push({ d, lift: a.lift });
      }
    }
    return [...by.values()].filter(c => c.score > 0 && c.beats.length).sort((a, b) => b.score - a.score).slice(0, 8)
      .map(c => ({ ...c, coverPct: Math.round(c.cover / totalShare * 100), avg: c.beats.reduce((a, x) => a + x.lift, 0) / c.beats.length }));
  })();

  $app.innerHTML = `
    ${compNav('enfrentamientos', 'yugioh')}
    <div class="page-head"><div><h1>⚔️ Matchups y techs</h1>
      <p class="muted">Arma tu side: qué cartas frenan a más decks del meta, cuáles conviene contra el deck que te preocupa y cómo le va a cada arquetipo contra los demás.</p></div></div>

    ${metaSide.length ? `<section class="panel ms-panel">
      <div class="panel-title"><h2>🛡️ Side contra el meta</h2><span class="card-meta">Las ${metaSide.length} cartas que más % de victorias le quitan al metajuego completo</span></div>
      <p class="card-meta ms-intro">Se suma lo que cada carta le baja a cada deck principal, pesado por cuánto se juega ese deck en la ladder. Arriba: las que rinden contra más rivales.</p>
      <div class="ms-grid">${metaSide.map((c, i) => `<article class="ms-card">
        <div class="ms-img" data-ygo="${esc(c.id)}">${cardImg(c.id, c.name)}<span class="tech-rank">${i + 1}</span></div>
        <div class="ms-body">
          <a class="ms-name" href="#/yugioh/carta/${esc(c.id)}"><b>${esc(c.name)}</b></a>
          ${c.kind ? `<span class="tech-kind">${esc(c.kind)}</span>` : ''}
          <div class="ms-cover"><b>${c.coverPct} %</b><span>del meta pierde más con ella<br><small>${c.beats.length} deck${c.beats.length === 1 ? '' : 's'} · +${c.avg.toFixed(1)} pts en promedio</small></span></div>
          <div class="ms-decks">${c.beats.sort((a, b) => b.lift - a.lift).map(({ d, lift }) => `<button type="button" class="ms-deck good" data-go-rival="${esc(d.name)}" title="Le baja ${lift.toFixed(1)} pts a ${esc(d.name)}">${ygoFace(d.face, img, d.name)}<span>+${lift.toFixed(1)}</span></button>`).join('')}
            ${c.backfires.map(({ d, lift }) => `<button type="button" class="ms-deck bad" data-go-rival="${esc(d.name)}" title="Contra ${esc(d.name)} no sirve: gana ${Math.abs(lift).toFixed(1)} pts más cuando la tienes">${ygoFace(d.face, img, d.name)}<span>✕</span></button>`).join('')}</div>
          ${tourney(c.id)}
        </div></article>`).join('')}</div>
    </section>` : ''}

    ${staples.length ? `<section class="panel st-panel" id="staples">
      <div class="panel-title"><h2>📜 Staples del formato</h2><span class="card-meta">En las ${usage.lists} listas de torneo recientes de YGOPRODeck · % de listas que la juegan</span></div>
      <div class="st-grid">${staples.map(([k, t, hint, list]) => `<div class="st-col ${k}"><h3>${t}</h3><p class="card-meta">${hint}</p><ul>${list.map(stapleRow).join('')}</ul></div>`).join('')}</div>
      <p class="card-meta st-foot">Las cartas de cada deck (núcleo, flexibles y techs) están en su página: elígelo en la <a href="#/competitivo/yugioh">tier list</a>.</p>
    </section>` : ''}

    ${tdecks.length ? `<section class="panel tech-panel" id="techPanel">
      <div class="panel-title"><h2>🎯 Techs contra un deck</h2><span class="card-meta">${tdecks.length} decks de la tier list · elige el que te preocupa</span></div>
      <nav class="tw-pick" aria-label="Elige el deck rival">${tdecks.map(d => `
        <button type="button" class="tw-deck ${d === pick ? 'active' : ''}" data-vs="${esc(d.name)}" aria-pressed="${d === pick}" title="${esc(d.name)}">
          <span class="tw-art">${ygoFace(d.face, img, d.name)}</span>
          <span class="tw-name"><b>${esc(d.name)}</b><small>${tierLabel(d)}</small></span></button>`).join('')}</nav>
      <div class="tp-detail" id="techList" aria-live="polite"></div>
      <details class="manual method"><summary>¿Cómo se calcula?</summary>
        <p class="card-meta"><b>✓ Comprobado en la ladder:</b> YGO Omega registra, para cada arquetipo, su % de victorias en las partidas donde el rival tenía la carta y en las que no.
        Si baja cuando la tiene, la carta le funciona al rival. Datos de jugadores de rating Oro o más.</p>
        <p class="card-meta"><b>Sugerido por su lista:</b> para cubrir todos los decks, también se revisan las cartas que más se juegan en el side de los torneos y se cruza su texto oficial con lo que hace la lista del rival
        (qué busca, qué invoca desde el Deck, qué usa del Cementerio, cuánto depende del Extra Deck, qué Mágicas y Trampas deja en el campo). La lista sale de Omega o de las ${techs.tourney_lists || 'últimas'} listas de torneo de YGOPRODeck.
        Son pistas: pruébalas en tu side antes de un torneo.</p></details>
    </section>` : '<div class="empty small">Los techs aparecen después de la próxima actualización del metajuego.</div>'}

    <div class="section-head"><h2>📈 Enfrentamientos</h2></div>
    ${L.matchups?.decks?.length ? matchupMatrix({ decks: L.matchups.decks, all: L.matchups.all, cells: L.matchups.cells, game: 'yugioh', keyOf: d => d.name,
      iconOf: d => ygoFace(d.face, img, d.name), minGames: 30, note: `Partidas de la ladder TCG de YGO Omega (${L.matchups.decks.length} arquetipos principales)` })
      : '<div class="empty small">Sin datos de enfrentamientos por ahora.</div>'}`;
  bindMatchupFinder();
  if (!pick) return;

  const renderTechs = () => {
    const list = techs.techs[pick.name] || [];
    const avoid = techs.avoid?.[pick.name] || [];
    const sample = techs.samples?.[pick.name] || [];
    const box = document.getElementById('techList');
    const R = esc(pick.name);
    const l = ladder.get(pick.name);
    // Primero o segundo: se elige el turno en el que al rival le va peor
    let turn = '';
    if (l?.first_wr != null && l?.second_wr != null && Math.abs(l.first_wr - l.second_wr) >= 2) {
      const goFirst = l.first_wr > l.second_wr;
      turn = `<li><i>${goFirst ? '⚡' : '🛡️'}</i><span><b>Si ganas el dado, ve ${goFirst ? 'primero' : 'segundo'}</b>
        <small>${R} gana el ${pct(l.first_wr)} cuando abre y el ${pct(l.second_wr)} cuando va segundo</small></span></li>`;
    }
    // Decks que mejor le ganan (de la ladder, con suficientes partidas)
    const counters = tdecks.concat((L.matchups?.all || []).filter(a => !tdecks.some(d => d.name === a.name)))
      .filter(d => d.name !== pick.name).map(d => ({ d, r: wrVs(d.name, pick.name) })).filter(x => x.r && x.r.games >= 30 && x.r.wr >= 52)
      .sort((a, b) => b.r.wr - a.r.wr).slice(0, 3);
    const counterHTML = counters.length ? `<li><i>⚔️</i><span><b>Decks que le ganan</b><span class="tph-chips">${counters.map(({ d, r }) => (tdecks.some(x => x.name === d.name)
      ? `<button type="button" class="tph-chip" data-go-rival-mu="${esc(d.name)}">${esc(d.name)} <em>${Math.round(r.wr)} %</em></button>`
      : `<span class="tph-chip off">${esc(d.name)} <em>${Math.round(r.wr)} %</em></span>`)).join('')}</span></span></li>` : '';
    box.innerHTML = `<header class="tph">
        <div class="tph-top">
          <div class="tph-art">${ygoFace(pick.face, img, pick.name)}</div>
          <div class="tph-title"><h3>${R}</h3><span class="tp-tier t${pick.tier ?? 'r'}">${tierLabel(pick)}</span>
            <p class="card-meta">${l ? `${l.share.toFixed(1)} % de la ladder${l.winrate != null ? ` · gana el ${pct(l.winrate)} de sus partidas` : ''}` : pick.lists ? `${pick.lists} listas de torneo recientes` : ''}</p></div>
        </div>
        ${pick.weak?.length || turn || counterHTML ? `<div class="tph-cols">
          ${pick.weak?.length ? `<section class="tph-col"><h4>Sus puntos débiles</h4><ul class="tph-list weak">${pick.weak.map(w => `<li title="${esc(w.d)}"><i>${WEAK_IC[w.k] || '•'}</i><span><b>${esc(w.t)}</b><small>${esc(w.d)}</small></span></li>`).join('')}</ul></section>` : ''}
          ${turn || counterHTML ? `<section class="tph-col"><h4>Cómo jugarle</h4><ul class="tph-list">${turn}${counterHTML}</ul></section>` : ''}
        </div>` : ''}
      </header>
      ${list.length ? `<p class="tech-intro">Cartas para tu side contra <b>${R}</b>: primero las <b>comprobadas en la ladder</b>, luego las que su lista sugiere.</p>
      <div class="tech-grid">${list.map((t, i) => `<article class="tech-card">
          <div class="tech-img" data-ygo="${esc(t.id)}">${cardImg(t.id, t.name)}<span class="tech-rank">${i + 1}</span></div>
          <div class="tech-body">
            <div class="tech-top"><a href="#/yugioh/carta/${esc(t.id)}"><b>${esc(t.name)}</b></a>${t.verified !== false && t.lift != null ? `<span class="tech-lift" title="Puntos de % de victorias que ganas contra ${R} cuando tienes esta carta">+${t.lift.toFixed(1)} pts</span>` : ''}</div>
            <div class="tech-srcs">${t.kind ? `<span class="tech-kind">${esc(t.kind)}</span>` : ''}${t.verified !== false && t.games
              ? `<span class="tech-src ok">✓ Comprobado · ${Number(t.games).toLocaleString('es-MX')} partidas</span>` : '<span class="tech-src sug">Sugerido por su lista</span>'}</div>
            <div class="tech-why">${t.reasons?.length ? `<b>Por qué contra ${R}:</b><ul class="tech-reasons">${t.reasons.map(r => `<li>${esc(r)}</li>`).join('')}</ul>`
              : `<b>Por qué:</b> los resultados muestran que ${R} pierde más cuando el rival la tiene (revisa su texto).`}</div>
            ${t.wr_with != null ? `<p class="tech-stat">${R} gana <b>${pct(t.wr_with)}</b> cuando el rival tiene esta carta y <b>${pct(t.wr_without)}</b> cuando no. Se la juegan en el ${pct(t.rate, 0)} de sus partidas.</p>` : ''}
            ${tourney(t.id)}
            ${t.desc ? `<details class="tech-text"><summary>Texto de la carta (inglés)</summary><p>${esc(t.desc)}</p></details>` : ''}
          </div>
        </article>`).join('')}</div>`
      : `<div class="empty small">No encontramos techs claros contra ${R}: es un deck difícil de frenar con el side.</div>`}
      ${avoid.length ? `<div class="tech-avoid"><h3>⚠️ Populares, pero no le hacen nada</h3>
        <p class="card-meta">Muchos jugadores las usan contra ${R}, pero ${R} gana <b>más</b> cuando el rival las tiene. Piénsalo antes de meterlas en el side:</p>
        <ul>${avoid.map(c => `<li>${ygoFace(c.id, img, c.name)}<span class="one-line"><b>${esc(c.name)}</b><small>en el ${pct(c.rate, 0)} de sus partidas</small></span><b class="wr good">+${Math.abs(c.lift).toFixed(1)} pts para ${R}</b></li>`).join('')}</ul></div>` : ''}
      ${sample.length ? `<details class="tech-sample"><summary>📋 Lista de referencia de ${R} <small>(${pick.from === 'torneos' ? 'lo que más juega en torneos' : 'la más jugada en la ladder'})</small></summary>
        ${champListHTML(sample.map(([n, name, cat, id]) => [n, name, cat, img[id] || `/img/ygo/small/${id}.jpg`, id]))}</details>` : ''}`;
    box.querySelectorAll('.tech-img img').forEach(im => im.addEventListener('click', () => openLightbox([{ url: ygoFull(im.src), label: im.alt }], 0)));
    box.querySelectorAll('[data-go-rival-mu]').forEach(b => b.addEventListener('click', () => selectRival(b.dataset.goRivalMu)));
  };
  const selectRival = name => {
    const d = tdecks.find(x => x.name === name); if (!d) return;
    pick = d; sessionStorage.setItem('techVs:ygo', pick.name);
    document.querySelectorAll('.tw-deck').forEach(x => { const on = x.dataset.vs === name; x.classList.toggle('active', on); x.setAttribute('aria-pressed', on); if (on) x.scrollIntoView({ block: 'nearest', inline: 'nearest' }); });
    renderTechs();
  };
  document.querySelector('.tw-pick').addEventListener('click', e => { const b = e.target.closest('[data-vs]'); if (b) { selectRival(b.dataset.vs); document.getElementById('techList').scrollIntoView({ behavior: 'smooth', block: 'start' }); } });
  document.querySelectorAll('[data-go-rival]').forEach(b => b.addEventListener('click', () => {
    selectRival(b.dataset.goRival); document.getElementById('techPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }));
  renderTechs();
}

// % de victorias de cada deck (fila) contra cada rival (columna). Verde = favorable, rojo = desfavorable.
// Con pocas partidas el número se atenúa (menos confiable).
function matchupMatrix({ decks, all, cells, keyOf, iconOf, minGames = 10, note, game = 'pokemon' }) {
  if (!decks?.length) return '';
  all = all?.length ? all : decks;
  muState = { all, cells, keyOf, iconOf, minGames, game };
  const cell = (a, b) => {
    if (keyOf(a) === keyOf(b)) return '<td class="mu mirror" title="Espejo">—</td>';
    const c = cells?.[keyOf(a)]?.[keyOf(b)];
    if (!c) return '<td class="mu none">·</td>';
    const diff = c.wr - 50;
    const tone = Math.abs(diff) < 3 ? 'even' : diff > 0 ? (diff >= 10 ? 'good2' : 'good') : (diff <= -10 ? 'bad2' : 'bad');
    return `<td class="mu ${tone}${c.games < minGames ? ' low' : ''}" data-mu-a="${esc(keyOf(a))}" data-mu-b="${esc(keyOf(b))}" title="${esc(a.name)} contra ${esc(b.name)}: ${c.wr}% en ${c.games} partidas${c.first != null ? ` · yendo 1.º ${c.first}% / 2.º ${c.second}%` : ''}">
      <b>${Math.round(c.wr)}%</b><small>${c.games}</small></td>`;
  };
  return `
    ${matchupFinderHTML()}
    <section class="panel">
      <div class="panel-title"><h2>⚔️ Enfrentamientos: % de victorias</h2><span class="card-meta">${note} · toca una casilla para verla en el comparador</span></div>
      <div class="table-wrap"><table class="mu-table">
        <thead><tr><th class="mu-corner">Deck ＼ Rival</th>${decks.map(b => `<th title="${esc(b.name)}"><div class="mu-head">${iconOf(b)}<span>${esc(b.name)}</span></div></th>`).join('')}</tr></thead>
        <tbody>${decks.map(a => `<tr><th class="mu-row"><div class="deck-cell">${iconOf(a)}<b>${esc(a.name)}</b></div></th>${decks.map(b => cell(a, b)).join('')}</tr>`).join('')}</tbody>
      </table></div>
      <p class="card-meta mu-legend"><span class="mu-chip good2"></span> muy favorable (60 %+) <span class="mu-chip good"></span> favorable <span class="mu-chip even"></span> parejo <span class="mu-chip bad"></span> desfavorable <span class="mu-chip bad2"></span> muy desfavorable (40 % o menos) · número pequeño = partidas · atenuado = menos de ${minGames} partidas</p>
    </section>`;
}

const moverList = (list, sprites) => `<ul class="movers">${list.map(d => `
  <li>${deckIcons(d, sprites)}<span class="one-line">${esc(d.name)}</span>${trendBadge(d.trend)}<small>${pct(d.recent_share ?? d.share)}</small></li>`).join('')}</ul>`;

// Resultados de Pokémon: eventos oficiales de Play! Pokémon y los torneos online más grandes de Limitless en una sola
// lista (como los de Yu-Gi-Oh!): filtro por deck, por tipo de torneo y accesos a los decks que más llegan al top.
const PKM_EV_TYPES = [['internacional', 'Internacionales', /\b(NA|EU|LA|OC)IC\b|International|Internacional|World/i], ['special', 'Special Events', /Special Event/i],
  ['regional', 'Regionales', /Regional/i], ['online', 'Online', /^$/]];
const pkmEvType = (name, src) => (src === 'online' ? 'online' : (PKM_EV_TYPES.find(([k, , re]) => k !== 'online' && re.test(name || ''))?.[0] || 'regional'));
async function viewCompEvents(kind, params = new URLSearchParams()) {
  const [m, tl] = await Promise.all([loadMeta(), api('/api/meta/pokemon/decks').catch(() => ({ list: [] }))]);
  const sprites = m.sprites || {};
  // Tier de cada deck (con su nombre online si es distinto) para colorear el resumen del top
  const slug = v => String(v || '').toLowerCase().replace(/['’]s\b/g, '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const tierOf = new Map();
  for (const a of tl.list || []) for (const n of [a.name, a.alias].filter(Boolean)) if (a.tier != null) tierOf.set(slug(n), a.tier);
  const tierCls = n => `t${tierOf.get(slug(n)) ?? 'x'}`;
  const online = [...(m.online?.list || [])].sort((a, b) => b.players - a.players).slice(0, 10);
  const events = [...(m.official?.list || []).map(ev => ({ ...ev, src: 'official' })), ...online.map(ev => ({ ...ev, src: 'online' }))]
    .filter(ev => ev.top?.length).map(ev => ({ ...ev, type: pkmEvType(ev.name, ev.src), top: ev.top.map(x => ({ ...x, place_n: x.placing })) }));
  const week = d => (d ? Math.floor((Date.parse(d) / 86400e3 + 3) / 7) : 0);
  events.sort((a, b) => week(b.date) - week(a.date) || (a.src === b.src ? 0 : a.src === 'official' ? -1 : 1) || (b.players || 0) - (a.players || 0));
  const VISIBLE = 6;
  const icon = d => deckIcons(d, sprites);
  const archStats = new Map();
  for (const ev of events) for (const x of ev.top) {
    const k = x.deck?.name; if (!k) continue;
    const a = archStats.get(k) || { name: k, icons: x.deck.icons, tops: 0, wins: 0 };
    a.tops++; if (x.placing === 1) a.wins++;
    archStats.set(k, a);
  }
  const archList = [...archStats.values()].sort((a, b) => b.tops - a.tops || b.wins - a.wins);
  for (const ev of events) {
    const cnt = new Map();
    for (const x of ev.top) if (x.deck?.name) { const c = cnt.get(x.deck.name) || { d: x.deck, n: 0, best: 99 }; c.n++; c.best = Math.min(c.best, x.placing || 99); cnt.set(x.deck.name, c); }
    const parts = [...cnt.values()].sort((a, b) => b.n - a.n || a.best - b.best);
    const total = parts.reduce((a, c) => a + c.n, 0) || 1;
    ev.topbar = `<div class="ev-topbar" aria-label="Decks del top">
      <div class="etb-bar">${parts.map(c => `<i class="${tierCls(c.d.name)}" style="flex:${c.n}" title="${esc(c.d.name)}: ${c.n} de ${total}"></i>`).join('')}</div>
      <div class="etb-legend">${parts.map(c => `<span class="etb-item ${tierCls(c.d.name)}">${icon(c.d)}<b>${esc(c.d.name)}</b>${c.n > 1 ? `<small>×${c.n}</small>` : ''}</span>`).join('')}</div></div>`;
  }
  const typeCount = Object.fromEntries(PKM_EV_TYPES.map(([k]) => [k, events.filter(ev => ev.type === k).length]));
  const f = { deck: params.get('deck') || '', tipo: params.get('tipo') || (kind === 'online' ? 'online' : '') };
  $app.innerHTML = `
    ${compNav('resultados', 'pokemon')}
    <div class="page-head"><div><h1>🏟️ Resultados de Pokémon TCG</h1>
      <p class="muted">Tops de los eventos oficiales de Play! Pokémon (Regionales, Internacionales y Special Events) y de los torneos online más grandes de Limitless. Toca a cualquier jugador para ver su lista.</p></div></div>
    <section class="panel ev-filters" aria-label="Filtrar torneos">
      <div class="evf-row">
        <label class="evf-search">🔎<input type="search" id="evDeck" list="evDeckList" value="${esc(f.deck)}" placeholder="Buscar deck (p. ej. Dragapult)…" aria-label="Deck"></label>
        <datalist id="evDeckList">${archList.map(a => `<option value="${esc(a.name)}">`).join('')}</datalist>
        <div class="segmented" id="evType" role="group" aria-label="Tipo de torneo"><button type="button" data-t="">Todos <small>${events.length}</small></button>${PKM_EV_TYPES.filter(([k]) => typeCount[k]).map(([k, t]) => `<button type="button" data-t="${k}">${t} <small>${typeCount[k]}</small></button>`).join('')}</div>
      </div>
      <div class="evf-archs" id="evArchs"><span class="evf-label">Más vistos en los tops:</span>${archList.slice(0, 12).map(a => `<button type="button" class="evf-arch" data-deck="${esc(a.name)}">${icon(a)}<b>${esc(a.name)}</b><small>${a.tops}${a.wins ? ` · ${a.wins} 🏆` : ''}</small></button>`).join('')}</div>
    </section>
    <p class="ev-count" id="evCount" aria-live="polite"></p>
    <div class="ev-feed" id="evFeed"></div>
    <p class="card-meta source-note">Fuente: <a href="https://limitlesstcg.com" target="_blank" rel="noopener">Limitless TCG</a> (eventos oficiales del formato Estándar y los 10 torneos online con más jugadores de las últimas 4 semanas).</p>`;
  const feed = document.getElementById('evFeed'), count = document.getElementById('evCount'), deckIn = document.getElementById('evDeck');
  const norm = v => String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  const render = () => {
    const q = norm(f.deck);
    const focus = q ? x => norm(x.deck?.name).includes(q) : null;
    const list = events.filter(ev => (!f.tipo || ev.type === f.tipo) && (!focus || ev.top.some(focus)));
    const hits = focus ? list.flatMap(ev => ev.top.filter(focus)) : [];
    count.innerHTML = list.length ? `<b>${list.length}</b> torneo${list.length === 1 ? '' : 's'}${focus ? ` con <b>${esc(f.deck)}</b> en el top · ${hits.length} lugar${hits.length === 1 ? '' : 'es'} en el top · ${hits.filter(x => x.placing === 1).length} 🏆` : ''}${f.deck || f.tipo ? ' · <button type="button" class="link-btn" id="evClear">Quitar filtros</button>' : ''}` : '';
    let lastWeek = null;
    const weekLabel = d => { const t = new Date(d + 'T12:00:00'); t.setDate(t.getDate() - ((t.getDay() + 6) % 7)); return `Semana del ${t.toLocaleDateString('es-MX', { day: 'numeric', month: 'long' })}`; };
    feed.innerHTML = list.map((ev, i) => {
      const w = ev.date ? week(ev.date) : null;
      const head = w !== lastWeek && ev.date ? `<h3 class="ev-week" ${i >= VISIBLE ? 'hidden' : ''}>${weekLabel(ev.date)}</h3>` : '';
      lastWeek = w;
      return head + eventCard({ ...ev, name: ev.src === 'online' ? `${ev.name}` : ev.name, tag: ev.src === 'online' ? 'Online' : '' }, sprites, i >= VISIBLE, ev.src, icon, focus);
    }).join('')
      + (list.length > VISIBLE ? `<button type="button" class="btn ev-more" id="evMore">Ver ${list.length - VISIBLE} torneos más</button>` : '')
      || `<div class="empty">Ningún torneo reciente coincide con esos filtros.${f.deck || f.tipo ? ' <button type="button" class="link-btn" id="evClear">Quitar filtros</button>' : ''}</div>`;
    document.querySelectorAll('#evType [data-t]').forEach(b => { const on = b.dataset.t === f.tipo; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
    document.querySelectorAll('#evArchs [data-deck]').forEach(b => b.classList.toggle('active', norm(b.dataset.deck) === q));
    const p = new URLSearchParams(Object.entries(f).filter(([, v]) => v));
    history.replaceState(null, '', `#/competitivo/oficiales${p.toString() ? `?${p}` : ''}`);
    bindEventPicks();
    document.getElementById('evMore')?.addEventListener('click', e => {
      feed.querySelectorAll('.ev-week[hidden]').forEach(h => { h.hidden = false; });
      feed.querySelectorAll('.ev-card[hidden]').forEach(c => { c.hidden = false; if (c.querySelector('.ev-list-body .ev-loading')) c.querySelector('.ev-pick.is-active')?.click(); });
      e.currentTarget.remove();
    });
    document.querySelectorAll('#evClear').forEach(b => b.addEventListener('click', () => { f.deck = f.tipo = ''; deckIn.value = ''; render(); }));
  };
  let t;
  deckIn.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { f.deck = deckIn.value.trim(); render(); }, 250); });
  document.getElementById('evType').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) { f.tipo = b.dataset.t; render(); } });
  document.getElementById('evArchs').addEventListener('click', e => {
    const b = e.target.closest('[data-deck]'); if (!b) return;
    f.deck = norm(b.dataset.deck) === norm(f.deck) ? '' : b.dataset.deck; deckIn.value = f.deck; render();
  });
  render();
}

// Tocar a cualquier jugador del top 8 muestra su lista en la misma tarjeta (se pide al servidor la primera vez)
const deckListCache = new Map();
function bindEventPicks() {
  const choose = async (row, auto = false) => {
    const card = row.closest('.ev-card'), wrap = card.querySelector('.ev-list-wrap');
    const { ev, src } = wrap.dataset, ref = row.dataset.pick;
    card.querySelectorAll('.ev-pick').forEach(x => { x.classList.toggle('is-active', x === row); x.setAttribute('aria-pressed', x === row ? 'true' : 'false'); });
    wrap.querySelector('.ev-list-head').innerHTML = `<span>Lista de</span> <b>${esc(row.dataset.who)}</b> · ${esc(row.dataset.deck)}`;
    const body = wrap.querySelector('.ev-list-body');
    const key = `${src}:${ev}:${ref}`;
    // En el teléfono la lista queda arriba de la fila tocada: se lleva a la vista
    // (al crecer la lista el navegador mantiene a la vista las filas: por eso se vuelve a llamar cuando termina de cargar)
    const showList = () => { const r = wrap.getBoundingClientRect(); if (r.top < 70 || r.top > innerHeight - 120) wrap.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
    const paintList = v => { body.innerHTML = champListHTML(Array.isArray(v) ? v : v.list, 'Este jugador no publicó su lista.');
      if (src === 'ygo' && v.list) mountYgoListTools(body, v.list, row.dataset.deck, row.dataset.who);
      else if (src !== 'ygo') mountPkmListTools(body, Array.isArray(v) ? v : v.list, row.dataset.deck, row.dataset.who); };
    if (deckListCache.has(key)) { paintList(deckListCache.get(key)); if (!auto) showList(); return; }
    body.innerHTML = '<div class="ev-list ev-loading" aria-busy="true"><span></span><span></span><span></span><p>Cargando la lista…</p></div>';
    if (!auto) showList();
    try {
      const { list, url } = await api(`/api/meta/decklist?src=${src}&event=${encodeURIComponent(ev)}&ref=${encodeURIComponent(ref)}`);
      const val = url ? { list, url } : list;
      deckListCache.set(key, val);
      if (row.classList.contains('is-active')) { paintList(val); if (!auto) showList(); }
    } catch (err) {
      if (row.classList.contains('is-active')) body.innerHTML = `<div class="ev-list empty small">${esc(err.message)}</div>`;
    }
  };
  $app.querySelectorAll('.ev-pick').forEach(row => {
    row.addEventListener('click', () => choose(row));
    row.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(row); } });
  });
  // Pokémon: la lista que ya viene con la página (la del campeón) también lleva su barra de herramientas
  $app.querySelectorAll('.ev-list-wrap:not([data-src="ygo"])').forEach(wrap => {
    const row = wrap.closest('.ev-card').querySelector('.ev-pick.is-active');
    const cached = row && deckListCache.get(`${wrap.dataset.src}:${wrap.dataset.ev}:${row.dataset.pick}`);
    if (cached && !wrap.querySelector('.ls-bar')) mountPkmListTools(wrap.querySelector('.ev-list-body'), Array.isArray(cached) ? cached : cached.list, row.dataset.deck, row.dataset.who);
  });
  // Listas que no vienen con la página (Yu-Gi-Oh!): la del campeón se pide sola en los torneos visibles
  $app.querySelectorAll('.ev-pick[data-autoload]').forEach(row => choose(row, true));
}

// Un torneo: encabezado, campeón con su lista completa y el resto del top 8
function eventCard(ev, sprites, hidden, src, iconOf = d => deckIcons(d, sprites), focus = null) {
  const champ = ev.top.find(x => x.placing === 1);
  const rest = ev.top.filter(x => x.placing !== 1);
  // Sin campeón publicado: la lista que se muestra de entrada es la del mejor lugar que sí tiene lista
  // Con un filtro de arquetipo (focus), la lista que se abre es la del jugador mejor colocado con ese arquetipo
  const lead = (focus && (ev.top.find(x => focus(x) && (x.ref || (x === champ && ev.champion_list?.length))))) || champ || rest.find(x => x.ref) || null;
  const rec = r => (r ? ` · ${r.wins}-${r.losses}-${r.ties}` : '');
  if (champ && ev.champion_list?.length) deckListCache.set(`${src}:${ev.id}:${champ.ref || ''}`, ev.champion_list);
  // Atributos para que la fila se pueda tocar (solo si hay una lista que pedir)
  const pick = (x, active) => (x.ref || (x === champ && ev.champion_list?.length)
    ? `role="button" tabindex="0" aria-pressed="${active}" data-pick="${esc(x.ref || '')}" data-who="${esc(x.name)}" data-deck="${esc(x.deck.name)}" title="Ver la lista de ${esc(x.name)}"${active && !ev.champion_list?.length && !hidden ? ' data-autoload' : ''}`
    : 'title="Lista no publicada"');
  return `
    <article class="panel ev-card" ${hidden ? 'hidden' : ''}>
      <header class="ev-head">
        <div><h2>${ev.country ? `<span class="flag-chip">${esc(ev.country)}</span> ` : ''}${ev.tag ? `<span class="flag-chip online">${esc(ev.tag)}</span> ` : ''}${esc(ev.name)}</h2>
          <span class="card-meta">${ev.date ? `📅 ${fmtShort(ev.date)}` : ''}${ev.date && ev.players ? ' · ' : ''}${ev.players ? `👥 ${Number(ev.players).toLocaleString('es-MX')} jugadores` : ''}</span></div>
        ${ev.url ? `<a class="ev-ext" href="${esc(ev.url)}" target="_blank" rel="noopener">Resultados ↗</a>` : ''}
      </header>
      ${ev.topbar || ''}
      <div class="ev-body">
          ${champ ? `<div class="ev-champ ${champ.ref || ev.champion_list?.length ? `ev-pick${lead === champ ? ' is-active' : ''}` : ''}${focus?.(champ) ? ' ev-match' : ''}" ${pick(champ, lead === champ)}>
            <span class="ev-crown">🏆 Campeón</span>
            <div class="ev-champ-deck">${iconOf(champ.deck)}<div><b>${esc(champ.deck.name)}</b>
              <small>${esc(champ.name)}${rec(champ.record)}</small></div></div>
          </div>` : ''}
          ${rest.length ? `<ol class="ev-rest">${rest.map(x => `
            <li class="${x.ref ? `ev-pick${x === lead ? ' is-active' : ''}` : 'no-list'}${focus?.(x) ? ' ev-match' : ''}" ${pick(x, x === lead)}><span class="place">${x.placing}</span>${iconOf(x.deck)}
              <span class="one-line"><b>${esc(x.deck.name)}</b><small>${esc(x.name)}${rec(x.record)}</small></span></li>`).join('')}</ol>` : ''}
        <div class="ev-list-wrap" data-ev="${esc(String(ev.id))}" data-src="${src}">
          ${lead ? `<div class="ev-list-head"><span>Lista de</span> <b>${esc(lead.name)}</b> · ${esc(lead.deck.name)}</div>` : '<div class="ev-list-head"></div>'}
          <div class="ev-list-body">${lead?.ref && !(lead === champ && ev.champion_list?.length) ? '<div class="ev-list ev-loading" aria-busy="true"><span></span><span></span><span></span><p>Cargando la lista…</p></div>' : champListHTML(ev.champion_list)}</div>
          ${ev.top.filter(x => x.ref).length > 1 ? `<p class="ev-hint">Toca a cualquier jugador del top para ver su lista.</p>` : ''}
        </div>
      </div>
    </article>`;
}

// Lista del campeón agrupada por tipo: [[copias, nombre, categoría p|t|e, imagen]]
// Cartas de Yu-Gi-Oh! en las listas: siempre la imagen grande (421 px), para que se vean nítidas en cualquier pantalla
const ygoFull = img => { const m = /\/img\/ygo\/(?:small|full)(?:\/w\d+)?\/(\d{1,10})\.(?:jpg|webp)/.exec(img || ''); return m ? rsz(`/img/ygo/full/${m[1]}.jpg`, 800) : (img || ''); };
// Carta de Yu-Gi-Oh! en una cuadrícula: la grande (813 px) reducida a ~90 px se ve granulada en pantallas normales,
// así que el navegador elige la miniatura (168 px) cuando le basta y la grande solo en pantallas de alta densidad.
const ygoSrcset = (img, sizes = '(max-width: 700px) 80px, 120px') => {
  const m = /^\/img\/ygo\/(?:small|full)\/(\d{1,10})\.jpg$/.exec(img || '');
  return m ? imgAttrs(`/img/ygo/small/${m[1]}.jpg`, 120, { sizes }) : `src="${esc(img)}"`;
};
// Si una imagen no carga: un respaldo con el nombre de la carta (no el ícono roto del navegador)
// Imagen de carta que falló por un error pasajero del servidor: se reintenta 2 veces; si sigue, queda el reverso
// Las miniaturas de Yu-Gi-Oh! (168 px) se ven borrosas cuando la carta se muestra a buen tamaño o en pantallas de alta
// densidad: la pequeña carga primero (vista previa rápida) y, si hace falta, se cambia por la imagen grande ya decodificada.
document.addEventListener('load', ev => {
  const im = ev.target;
  if (!(im instanceof HTMLImageElement) || im.dataset.hq || im.srcset) return;
  const m = /\/img\/ygo\/(small|art)\/(\d{1,10})\.jpg/.exec(im.currentSrc || im.src);
  // Solo se cambia cuando se mostraría bastante más grande que la imagen que cargó; se pide el ancho justo en WebP
  const need = im.clientWidth * (window.devicePixelRatio || 1);
  if (!m || need < im.naturalWidth * 1.15) return;
  im.dataset.hq = '1';
  const hi = new Image();
  hi.src = rsz(`/img/ygo/${m[1] === 'small' ? 'full' : 'art'}/${m[2]}.jpg`, Math.min(need, 800));
  hi.decode().then(() => { if (im.isConnected) im.src = hi.src; }).catch(() => {});
}, true);
window.ygoImgRetry = im => {
  const n = Number(im.dataset.retry || 0);
  if (n >= 2) { im.parentNode.classList.add('fail'); im.style.visibility = 'hidden'; return; }
  im.dataset.retry = n + 1;
  setTimeout(() => { im.src = `${im.src.split('?')[0]}?r=${n + 1}`; }, 2500 * (n + 1));
};
document.addEventListener('error', e => {
  const im = e.target;
  if (!(im instanceof HTMLImageElement) || !im.closest('.ev-cardimg, .vcard')) return;
  const fig = im.parentNode;
  fig.classList.add('noimg');
  im.replaceWith(Object.assign(document.createElement('span'), { className: 'ci-fallback', textContent: im.alt || '' }));
}, true);

function champListHTML(list, emptyMsg = 'La lista del campeón aún no está publicada.') {
  if (!list?.length) return `<div class="ev-list empty small">${emptyMsg}</div>`;
  const ygo = list.some(x => ['m', 's', 'x', 'd'].includes(x[2]));
  const groups = ygo ? [['m', 'Monstruos'], ['s', 'Mágicas'], ['t', 'Trampas'], ['x', 'Extra Deck'], ['d', 'Side Deck']]
    : [['p', 'Pokémon'], ['t', 'Entrenadores'], ['e', 'Energía']];
  return `${ygo ? ygoListSummary(list) : ''}<div class="ev-list${ygo ? ' ygo' : ''}">${groups.map(([c, label]) => {
    const cards = list.filter(x => x[2] === c);
    if (!cards.length) return '';
    // Yu-Gi-Oh!: como la lee un jugador: más copias primero y, en monstruos, el motor antes que las hand traps
    if (ygo) cards.sort((a, b) => (c === 'm' ? (a[5]?.ht || 0) - (b[5]?.ht || 0) : 0) || b[0] - a[0] || a[1].localeCompare(b[1]));
    return `<div class="ev-group"><h3>${label} <span>${cards.reduce((a, x) => a + x[0], 0)}</span></h3>
      <div class="ev-cards">${cards.map(([n, name, , img, id, inf]) => {
        // Yu-Gi-Oh!: al tocar la carta se abre su detalle (como en el resto del sitio); la imagen es la grande
        const y = id ? ` data-ygo="${esc(id)}" data-ygo-link title="${n}× ${esc(name)}"` : ` title="${n}× ${esc(name)}"`;
        const ban = inf && inf.l < 3 ? banBadge(inf.l, true) : '';
        return img
          ? `<figure class="ev-cardimg"${y}><img ${ygo ? ygoSrcset(img) : imgAttrs(img, 120, { sizes: '(max-width: 700px) 80px, 120px' })} alt="${esc(name)}" loading="lazy" decoding="async">${ban}<b>${n}</b></figure>`
          : `<figure class="ev-cardimg noimg"${y}><span>${esc(name)}</span>${ban}<b>${n}</b></figure>`; }).join('')}</div></div>`;
  }).join('')}</div>`;
}

// Resumen de una lista de Yu-Gi-Oh!: tamaño de cada parte, hand traps y cartas de la banlist
function ygoListSummary(list) {
  const sum = cats => list.filter(x => cats.includes(x[2])).reduce((a, x) => a + x[0], 0);
  const ht = list.filter(x => x[5]?.ht && x[2] !== 'x').reduce((a, x) => a + x[0], 0);
  const htMain = list.filter(x => x[5]?.ht && 'mst'.includes(x[2])).reduce((a, x) => a + x[0], 0);
  const banned = list.filter(x => x[5] && x[5].l < 3);
  const chip = (label, v, cls = '') => (v ? `<span class="ls-chip ${cls}"><b>${v}</b>${label}</span>` : '');
  return `<div class="ls-summary">
    ${chip('Main', sum('mst'))}${chip('monstruos', sum('m'), 'k-monster')}${chip('mágicas', sum('s'), 'k-spell')}${chip('trampas', sum('t'), 'k-trap')}
    ${chip('Extra', sum('x'), 'k-extra')}${sum('d') ? chip('Side', sum('d')) : ''}
    ${ht ? `<span class="ls-chip ht" title="Hand traps: ${htMain} en el Main y ${ht - htMain} en el Side"><b>${htMain}</b>hand traps${ht > htMain ? ` <small>+${ht - htMain} side</small>` : ''}</span>` : ''}
    ${banned.length ? `<span class="ls-chip ban" title="${esc(banned.map(x => x[1]).join(', '))}"><b>${banned.length}</b>limitada${banned.length === 1 ? '' : 's'}</span>` : ''}
  </div>`;
}

// Barra de una lista de Yu-Gi-Oh!: copiar a mis decks, exportar .ydk y comparar con la lista promedio del arquetipo.
// La comparación ocupa todo el ancho de la tarjeta del torneo, debajo del top y la lista.
let fxRateP = null;
function mountYgoListTools(body, list, deckName, who) {
  const cards = list.filter(x => x[4]);
  if (!cards.length || !cards.some(x => ['m', 's', 'x'].includes(x[2]))) return;
  const card = body.closest('.ev-card');
  const section = c => (c === 'x' ? 'extra' : c === 'd' ? 'side' : 'main');
  const cid = x => x[5]?.c || x[4];
  const usd = cards.filter(x => x[2] !== 'd').reduce((a, x) => a + (x[5]?.p || 0) * x[0], 0);
  const bar = document.createElement('div');
  bar.className = 'ls-bar';
  bar.innerHTML = `<div class="ls-actions" role="group" aria-label="Acciones de la lista">
      <button type="button" class="ls-btn" data-act="cmp" aria-expanded="false">${iconSVG('sliders')}<span>Comparar con la lista promedio</span></button>
      <button type="button" class="ls-btn" data-act="ydk">${iconSVG('download')}<span>Exportar .ydk</span></button>
      <button type="button" class="ls-btn main" data-act="copy">${iconSVG('books')}<span>Copiar a mis decks</span></button>
    </div>
    ${usd ? '<span class="ls-cost" title="Main + Extra, precio más bajo de TCGplayer"><small>Costo aprox.</small><b>…</b></span>' : ''}`;
  body.append(bar);
  const closeCmp = btn => { card.querySelector('.ev-cmp')?.remove(); btn?.setAttribute('aria-expanded', 'false'); btn?.classList.remove('on'); };
  closeCmp();
  if (usd) {
    fxRateP ??= api('/api/fx').then(r => r.fx?.rate || 0).catch(() => 0);
    fxRateP.then(rate => { bar.querySelector('.ls-cost b').textContent = rate ? money(Math.round(usd * rate)) : `US$${usd.toFixed(0)}`; });
  }
  bar.querySelector('.ls-actions').addEventListener('click', async ev => {
    const b = ev.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act;
    if (act === 'copy') {
      if (!currentUser) return go('#/login');
      b.disabled = true;
      try {
        const deck = await deckFromIds(`${deckName} · ${who}`, cards.map(x => ({ id: cid(x), qty: x[0], section: section(x[2]) })));
        toast('Deck creado'); go(`#/decks/${deck.id}/editar`);
      } catch (err) { toast(err.message); b.disabled = false; }
    } else if (act === 'ydk') {
      const ids = c => cards.filter(x => section(x[2]) === c).flatMap(x => Array(x[0]).fill(cid(x))).join('\n');
      const txt = `#created by Macai TCG\n#main\n${ids('main')}\n#extra\n${ids('extra')}\n!side\n${ids('side')}\n`;
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([txt], { type: 'text/plain' })), download: `${`${deckName} ${who}`.replace(/[^\w\- ]+/g, '').trim() || 'deck'}.ydk` });
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      toast('Lista exportada: ábrela en YGO Omega, Master Duel o EDOPro');
    } else if (act === 'cmp') {
      // Segundo toque: se cierra
      if (card.querySelector('.ev-cmp')) return closeCmp(b);
      const box = document.createElement('section');
      box.className = 'ev-cmp';
      box.innerHTML = '<p class="cmp-wait">Comparando con las listas de torneo de este arquetipo…</p>';
      card.querySelector('.ev-body').after(box);
      b.setAttribute('aria-expanded', 'true'); b.classList.add('on');
      try {
        const { archetype: A } = await api(`/api/meta/yugioh/archetype?name=${encodeURIComponent(deckName)}`);
        box.innerHTML = compareHTML(cards, A, who);
      } catch (err) { box.innerHTML = `<p class="cmp-wait">${esc(err.message)}</p>`; }
      box.querySelector('[data-cmp-close]')?.addEventListener('click', () => closeCmp(b));
      box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  });
}

// Qué trae esta lista que la mayoría no juega (techs), qué deja fuera del núcleo y dónde cambia el número de copias
// Barra de una lista de Pokémon: copiar a mis decks, copiar para TCG Live y comparar con la lista promedio del deck
// (mismas herramientas que las listas de Yu-Gi-Oh!)
const pkmCode = img => { const m = /\/tpci\/([A-Z0-9-]+)\/\1_0*(\d+)_R_/.exec(img || ''); return m ? ` ${m[1]} ${m[2]}` : ''; };
const pkmListText = list => [['p', 'Pokémon'], ['t', 'Trainer'], ['e', 'Energy']].map(([c, t]) => {
  const xs = list.filter(x => x[2] === c);
  return xs.length ? `${t}: ${xs.reduce((n, x) => n + x[0], 0)}\n${xs.map(x => `${x[0]} ${x[1]}${pkmCode(x[3])}`).join('\n')}` : '';
}).filter(Boolean).join('\n\n');
function mountPkmListTools(body, list, deckName, who) {
  if (!list?.length || list.some(x => ['m', 's', 'x', 'd'].includes(x[2]))) return;
  const card = body.closest('.ev-card');
  const bar = document.createElement('div');
  bar.className = 'ls-bar';
  bar.innerHTML = `<div class="ls-actions" role="group" aria-label="Acciones de la lista">
      <button type="button" class="ls-btn" data-act="cmp" aria-expanded="false">${iconSVG('sliders')}<span>Comparar con la lista promedio</span></button>
      <button type="button" class="ls-btn" data-act="txt">${iconSVG('download')}<span>Copiar para TCG Live</span></button>
      <button type="button" class="ls-btn main" data-act="copy">${iconSVG('books')}<span>Copiar a mis decks</span></button>
    </div>`;
  body.append(bar);
  const closeCmp = btn => { card.querySelector('.ev-cmp')?.remove(); btn?.setAttribute('aria-expanded', 'false'); btn?.classList.remove('on'); };
  closeCmp();
  bar.querySelector('.ls-actions').addEventListener('click', async ev => {
    const b = ev.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act;
    if (act === 'copy') {
      if (!currentUser) return go('#/login');
      b.disabled = true;
      try {
        const { deck } = await api('/api/decks', { method: 'POST', body: { name: `${deckName} · ${who}`.slice(0, 60), game: 'pokemon', description: '', is_public: false, cards: parseDeckText('pokemon', pkmListText(list)) } });
        toast('Deck creado'); go(`#/decks/${deck.id}/editar`);
      } catch (err) { toast(err.message); b.disabled = false; }
    } else if (act === 'txt') {
      const txt = pkmListText(list);
      try { await navigator.clipboard.writeText(txt); toast('Lista copiada: pégala en TCG Live (Importar)'); } catch { prompt('Copia la lista:', txt); }
    } else if (act === 'cmp') {
      if (card.querySelector('.ev-cmp')) return closeCmp(b);
      const box = document.createElement('section');
      box.className = 'ev-cmp';
      box.innerHTML = '<p class="cmp-wait">Comparando con las listas recientes de este deck…</p>';
      card.querySelector('.ev-body').after(box);
      b.setAttribute('aria-expanded', 'true'); b.classList.add('on');
      try {
        const { deck: A } = await api(`/api/meta/pokemon/deck?name=${encodeURIComponent(deckName)}`);
        box.innerHTML = pkmCompareHTML(list, A, who);
      } catch (err) { box.innerHTML = `<p class="cmp-wait">${esc(err.message)}</p>`; }
      box.querySelector('[data-cmp-close]')?.addEventListener('click', () => closeCmp(b));
      box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  });
}
function pkmCompareHTML(list, A, who) {
  const ref = A.cards?.list || [];
  if (!ref.length) return '<p class="cmp-wait">Este deck no tiene suficientes listas recientes para comparar.</p>';
  const k = n => String(n || '').toLowerCase().replace(/^basic\s+/, '');
  const byName = new Map(ref.map(c => [k(c.name), c]));
  const mineNames = new Set(list.map(x => k(x[1])));
  const techs = list.map(x => ({ x, r: byName.get(k(x[1])) })).filter(({ r }) => !r || r.pct < 30).sort((a, b) => (a.r?.pct || 0) - (b.r?.pct || 0));
  const cut = ref.filter(c => c.pct >= 65 && !mineNames.has(k(c.name))).sort((a, b) => b.pct - a.pct);
  const copies = list.map(x => ({ x, r: byName.get(k(x[1])) })).filter(({ x, r }) => r?.pct >= 65 && Math.abs(x[0] - r.avg) >= 0.8);
  const item = (img, name, tag, note) => `<li>${img ? `<img src="${esc(img)}" alt="" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">` : '<span></span>'}
    <div><b>${esc(name)}</b><small>${note}</small></div><span class="cmp-tag">${tag}</span></li>`;
  const col = (cls, icon, title, hint, items) => `<div class="cmp-col ${cls}"><header>${iconSVG(icon)}<div><h4>${title} <span>${items.length}</span></h4><p>${hint}</p></div></header>
    ${items.length ? `<ul class="cmp-list">${items.join('')}</ul>` : '<p class="cmp-none">Ninguna: aquí coincide con lo normal.</p>'}</div>`;
  return `<header class="cmp-top"><div><h3>Lista de ${esc(who)} contra la lista promedio</h3>
      <p>Comparada con <b>${A.cards?.lists || 'las'}</b> listas recientes de <a href="#/competitivo/deck/${encodeURIComponent(A.name)}">${esc(A.name)}</a></p></div>
      <button type="button" class="cmp-close" data-cmp-close aria-label="Cerrar la comparación">✕</button></header>
    <div class="cmp-grid">
      ${col('techs', 'target', 'Sus techs', 'Cartas que pocas listas juegan', techs.map(({ x, r }) => item(x[3], x[1], `×${x[0]}`, r ? `solo el ${Math.round(r.pct)} % la juega` : 'nadie más la juega')))}
      ${col('cut', 'forbid', 'Lo que dejó fuera', 'Cartas que la mayoría sí juega', cut.map(c => item(c.img, c.name, `${Math.round(c.pct)} %`, 'de las listas la juegan')))}
      ${col('copies', 'refresh', 'Copias distintas', 'Del núcleo, con otro número de copias', copies.map(({ x, r }) => item(x[3], x[1], `×${x[0]}`, `lo común es ×${Math.round(r.avg)}`)))}
    </div>`;
}

function compareHTML(cards, A, who) {
  const ref = [...(A.cards?.main || []), ...(A.cards?.extra || [])];
  if (!ref.length) return '<p class="cmp-wait">Este arquetipo no tiene suficientes listas recientes para comparar.</p>';
  const byName = new Map(ref.map(c => [c.name.toLowerCase(), c]));
  const mine = cards.filter(x => x[2] !== 'd');
  const mineNames = new Set(mine.map(x => x[1].toLowerCase()));
  const mode = r => r.dist.indexOf(Math.max(...r.dist)) + 1;
  const techs = mine.map(x => ({ x, r: byName.get(x[1].toLowerCase()) })).filter(({ r }) => !r || r.pct < 30).sort((a, b) => (a.r?.pct || 0) - (b.r?.pct || 0));
  const cut = ref.filter(c => c.pct >= 65 && !mineNames.has(c.name.toLowerCase())).sort((a, b) => b.pct - a.pct);
  const copies = mine.map(x => ({ x, r: byName.get(x[1].toLowerCase()) })).filter(({ x, r }) => r?.pct >= 65 && r.dist && x[0] !== mode(r));
  const item = (id, name, tag, note) => `<li data-ygo="${esc(id)}" data-ygo-link><img ${imgAttrs(`/img/ygo/art/${esc(id)}.jpg`, 48)} alt="" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">
    <div><b>${esc(name)}</b><small>${note}</small></div><span class="cmp-tag">${tag}</span></li>`;
  const col = (cls, icon, title, hint, items) => `<div class="cmp-col ${cls}"><header>${iconSVG(icon)}<div><h4>${title} <span>${items.length}</span></h4><p>${hint}</p></div></header>
    ${items.length ? `<ul class="cmp-list">${items.join('')}</ul>` : '<p class="cmp-none">Ninguna: aquí coincide con lo normal.</p>'}</div>`;
  return `<header class="cmp-top"><div><h3>Lista de ${esc(who)} contra la lista promedio</h3>
      <p>Comparada con <b>${A.cards?.lists || 'las'}</b> listas de torneo recientes de <a href="#/competitivo/yugioh/deck/${encodeURIComponent(A.name)}">${esc(A.name)}</a></p></div>
      <button type="button" class="cmp-close" data-cmp-close aria-label="Cerrar la comparación">✕</button></header>
    <div class="cmp-grid">
      ${col('techs', 'target', 'Sus techs', 'Cartas que pocas listas juegan', techs.map(({ x, r }) => item(x[5]?.c || x[4], x[1], `×${x[0]}`, r ? `solo el ${Math.round(r.pct)} % la juega` : 'nadie más la juega')))}
      ${col('cut', 'forbid', 'Lo que dejó fuera', 'Cartas que la mayoría sí juega', cut.map(c => item(c.id, c.name, `${Math.round(c.pct)} %`, 'de las listas la juegan')))}
      ${col('copies', 'refresh', 'Copias distintas', 'Del núcleo, con otro número de copias', copies.map(({ x, r }) => item(x[5]?.c || x[4], x[1], `×${x[0]}`, `lo común es ×${mode(r)}`)))}
    </div>`;
}

// ---------- Próximos torneos (League Challenges y Cups en México) ----------
// Calendario de pokedata.ovh (vía /api/events/upcoming). Filtros: estado, tipo, texto y "cerca de mí" (ubicación
// del navegador, solo se usa en este dispositivo para medir distancias; no se envía al servidor).
const UP_TYPE = { cup: 'League Cup', challenge: 'League Challenge' };
const kmBetween = (a, b) => {
  const r = x => x * Math.PI / 180, dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};
// "2026-12-06 12:00:00" → partes sin convertir de zona horaria (es la hora local de la tienda)
const upParts = when => { const [d, t = ''] = when.split(' '); const [y, m, day] = d.split('-').map(Number); return { date: new Date(y, m - 1, day), time: t.slice(0, 5) }; };
const upDay = when => upParts(when).date.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });

function upcomingICS(e) {
  const esc2 = v => String(v || '').replace(/[\\,;]/g, m => '\\' + m).replace(/\n/g, ' ');
  const dt = e.when.replace(/[-:]/g, '').replace(' ', 'T').slice(0, 15);
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Macai TCG//Torneos//ES', 'BEGIN:VEVENT',
    `UID:${e.id}@macai-tcg`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`, `DTSTART:${dt}`, 'DURATION:PT5H',
    `SUMMARY:${esc2(`${UP_TYPE[e.type]} · ${e.shop}`)}`, `LOCATION:${esc2(e.address || `${e.city}, ${e.state}`)}`,
    `DESCRIPTION:${esc2(`${e.name}${e.url ? ` · ${e.url}` : ''}`)}`, ...(e.url ? [`URL:${e.url}`] : []), 'END:VEVENT', 'END:VCALENDAR'];
  return ics.join('\r\n');
}

async function viewUpcoming() {
  const { events, updated_at } = await api('/api/events/upcoming');
  const states = [...new Set(events.map(e => e.state).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
  const saved = JSON.parse(localStorage.getItem('upFilters') || 'null') || {};
  // Estado inicial: el guardado o, si la zona del perfil menciona un estado o ciudad conocidos, ese estado
  const norm = v => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const loc = norm(currentUser?.location);
  const guess = loc ? (states.find(st => loc.includes(norm(st))) || events.find(e => e.city && loc.includes(norm(e.city)))?.state || '') : '';
  const f = { state: saved.state ?? guess, type: saved.type || '', q: '', radius: saved.radius || 150, near: null, shown: 40 };

  $app.innerHTML = `
    ${torneosNav('proximos', 'pokemon')}
    <div class="page-head"><div>
      <h1>📅 Próximos torneos en México</h1>
      <p class="muted">League Challenges y League Cups oficiales de Play! Pokémon. Inscríbete en la página oficial o directamente en la tienda.</p></div></div>
    <section class="panel up-filters">
      <div class="up-row">
        <label><span>Estado</span><select id="upState"><option value="">Todo México</option>${states.map(st => `<option ${st === f.state ? 'selected' : ''}>${esc(st)}</option>`).join('')}</select></label>
        <label class="grow"><span>Buscar</span><input id="upQ" type="search" placeholder="Ciudad, tienda o nombre…" autocomplete="off"></label>
      </div>
      <div class="up-row">
        <div class="up-types" role="group" aria-label="Tipo de torneo">
          ${[['', 'Todos'], ['cup', '🏆 League Cup'], ['challenge', '⚔️ League Challenge']].map(([k, t]) => `<button type="button" class="chip ${f.type === k ? 'active' : ''}" data-type="${k}">${t}</button>`).join('')}
        </div>
        <div class="up-near">
          <button type="button" class="btn small" id="upNear">📍 Cerca de mí</button>
          <select id="upRadius" aria-label="Distancia máxima" hidden>${[50, 100, 150, 250, 400].map(r => `<option value="${r}" ${r === f.radius ? 'selected' : ''}>a menos de ${r} km</option>`).join('')}</select>
        </div>
      </div>
    </section>
    <p class="card-meta up-count" id="upCount"></p>
    <div id="upList" class="up-list"></div>
    <p class="card-meta source-note">Fuente: calendario de <a href="https://www.pokedata.ovh" target="_blank" rel="noopener">pokedata.ovh</a> con los torneos publicados en pokemon.com · actualizado ${new Date(updated_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}. Confirma fecha y hora con la tienda.</p>`;

  const save = () => localStorage.setItem('upFilters', JSON.stringify({ state: f.state, type: f.type, radius: f.radius }));
  const render = () => {
    const q = norm(f.q);
    let list = events.filter(e => (!f.type || e.type === f.type)
      && (f.near ? true : !f.state || e.state === f.state)
      && (!q || norm(`${e.city} ${e.shop} ${e.name} ${e.state}`).includes(q)));
    if (f.near) list = list.map(e => ({ ...e, km: e.lat ? kmBetween(f.near, e) : Infinity })).filter(e => e.km <= f.radius);
    const cups = list.filter(e => e.type === 'cup').length;
    document.getElementById('upCount').textContent = list.length
      ? `${list.length} torneo${list.length === 1 ? '' : 's'}${cups ? ` · ${cups} League Cup${cups === 1 ? '' : 's'}` : ''}${f.near ? ` a menos de ${f.radius} km de ti` : f.state ? ` en ${f.state}` : ' en México'}`
      : '';
    let lastDay = '';
    const shown = list.slice(0, f.shown);
    document.getElementById('upList').innerHTML = !list.length
      ? `<div class="empty">No hay torneos con estos filtros${f.near ? '. Prueba con una distancia mayor' : f.state ? ` en ${esc(f.state)}. Prueba con "Todo México"` : ''}.</div>`
      : shown.map(e => {
        const day = upDay(e.when), head = day !== lastDay ? `<h2 class="up-day">${esc(day)}</h2>` : '';
        lastDay = day;
        return `${head}<article class="up-card ${e.type}">
          <div class="up-time"><b>${upParts(e.when).time || '—'}</b><span class="badge ${e.type === 'cup' ? 'up-cup' : 'up-chal'}">${UP_TYPE[e.type]}</span></div>
          <div class="up-info">
            <h3>${esc(e.shop || e.name)}</h3>
            <p class="up-place">📍 ${esc(e.city)}${e.state ? `, ${esc(e.state)}` : ''}${e.km != null && Number.isFinite(e.km) ? ` · <b>${Math.round(e.km)} km</b>` : ''}</p>
            ${e.name && e.name !== e.shop ? `<p class="up-name">${esc(e.name)}</p>` : ''}
            ${e.cost ? `<p class="up-name">Entrada: <b>${esc(/^\d/.test(e.cost) ? `${e.cost}` : e.cost)}</b></p>` : ''}
          </div>
          <div class="up-actions">
            ${e.url ? `<a class="btn small primary" href="${esc(e.url)}" target="_blank" rel="noopener">Ver en pokemon.com ↗</a>` : ''}
            ${e.register ? `<a class="btn small" href="${esc(e.register)}" target="_blank" rel="noopener">Inscripción ↗</a>` : ''}
            ${e.lat ? `<a class="btn small" href="https://www.google.com/maps/search/?api=1&query=${e.lat},${e.lng}" target="_blank" rel="noopener">🗺️ Mapa</a>` : ''}
            <button type="button" class="btn small" data-ics="${esc(e.id)}">📆 A mi calendario</button>
          </div>
        </article>`;
      }).join('') + (list.length > f.shown ? `<button type="button" class="btn ev-more" id="upMore">Ver ${Math.min(40, list.length - f.shown)} más (de ${list.length - f.shown})</button>` : '');
    document.getElementById('upMore')?.addEventListener('click', () => { f.shown += 40; render(); });
  };

  document.getElementById('upState').addEventListener('change', e => {
    f.state = e.target.value; f.near = null; f.shown = 40; save();
    document.getElementById('upNear').classList.remove('primary'); document.getElementById('upRadius').hidden = true; render();
  });
  let qTimer;
  document.getElementById('upQ').addEventListener('input', e => { clearTimeout(qTimer); qTimer = setTimeout(() => { f.q = e.target.value; f.shown = 40; render(); }, 150); });
  $app.querySelectorAll('[data-type]').forEach(b => b.addEventListener('click', () => {
    f.type = b.dataset.type; f.shown = 40; save();
    $app.querySelectorAll('[data-type]').forEach(x => x.classList.toggle('active', x === b)); render();
  }));
  document.getElementById('upRadius').addEventListener('change', e => { f.radius = Number(e.target.value); f.shown = 40; save(); render(); });
  document.getElementById('upNear').addEventListener('click', e => {
    const btn = e.currentTarget;
    if (f.near) { f.near = null; btn.classList.remove('primary'); btn.textContent = '📍 Cerca de mí'; document.getElementById('upRadius').hidden = true; render(); return; }
    if (!navigator.geolocation) { toast('Tu navegador no comparte la ubicación'); return; }
    btn.disabled = true; btn.textContent = 'Buscando tu ubicación…';
    navigator.geolocation.getCurrentPosition(pos => {
      f.near = { lat: pos.coords.latitude, lng: pos.coords.longitude }; f.shown = 40;
      btn.disabled = false; btn.classList.add('primary'); btn.textContent = '📍 Cerca de mí ✕';
      document.getElementById('upRadius').hidden = false; render();
    }, () => { btn.disabled = false; btn.textContent = '📍 Cerca de mí'; toast('No se pudo obtener tu ubicación; elige tu estado'); },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 });
  });
  document.getElementById('upList').addEventListener('click', e => {
    const b = e.target.closest('[data-ics]'); if (!b) return;
    const ev = events.find(x => x.id === b.dataset.ics); if (!ev) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([upcomingICS(ev)], { type: 'text/calendar' }));
    a.download = `torneo-${ev.date}.ics`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  render();
}

// ---------- Competitivo: Yu-Gi-Oh! y cartas más usadas ----------

let ygoCache = null, ygoCacheAt = 0;
async function loadYgo() {
  if (ygoCache && Date.now() - ygoCacheAt < 5 * 60e3) return ygoCache;
  ygoCache = await api('/api/meta/yugioh'); ygoCacheAt = Date.now();
  return ygoCache;
}
const cardsCache = {};
async function loadCards(game) {
  const c = cardsCache[game];
  if (c && Date.now() - c.at < 5 * 60e3) return c.data;
  const data = await api(`/api/meta/cards?game=${game}`);
  cardsCache[game] = { data, at: Date.now() };
  return data;
}

// Imagen de una carta de Yu-Gi-Oh! (guardada en nuestro almacenamiento) o una inicial si aún no está
// Miniatura de un deck: el arte recortado de su carta principal (624 px, nítido a cualquier tamaño)
const ygoFace = (id, images, name = '?') => (id && (images?.[id] || /^\d{1,10}$/.test(String(id)))
  ? `<img class="ygo-face" ${/^\d{1,10}$/.test(String(id)) ? imgAttrs(`/img/ygo/art/${esc(id)}.jpg`, 64) : `src="${esc(images[id])}"`} alt="" loading="lazy" decoding="async" data-ygo="${esc(id)}">`
  : `<span class="deck-ico fallback" ${id ? `data-ygo="${esc(id)}"` : ''}>${esc(String(name)[0] || '?')}</span>`);
const tierBadge = t => (t ? `<span class="tier t${t}">Tier ${t}</span>` : '<span class="tier">—</span>');

// Tipo de torneo según su nombre (YGOPRODeck no lo da por separado)
const YGO_EV_TYPES = [['ycs', 'YCS', /\bYCS\b|Yu-Gi-Oh! Championship Series/i], ['nacional', 'Nacionales', /National|Nacional|\bWCQ\b(?!.*Regional)/i],
  ['regional', 'Regionales', /Regional/i], ['otros', 'Otros', /./]];
const ygoEvType = name => YGO_EV_TYPES.find(([, , re]) => re.test(name || ''))[0];

async function viewYgoEvents(params = new URLSearchParams()) {
  const [m, archs] = await Promise.all([loadYgo(), api('/api/meta/yugioh/archetypes').catch(() => ({ list: [] }))]);
  // Tier de cada arquetipo (con sus nombres de YGOPRODeck) para colorear el resumen del top
  const tierOf = new Map();
  for (const a of archs.list || []) for (const n of [a.name, ...(a.ygopro || [])]) if (a.tier != null && !tierOf.has(n)) tierOf.set(n, a.tier);
  const img = m.images || {};
  const T = m.tournaments || { list: [] };
  // Mismo formato que los torneos de Pokémon: el campeón con su lista y el resto del top tocable
  const events = (T.list || []).filter(ev => ev.top?.length).map(ev => ({
    id: ev.id, name: ev.name, date: ev.date, players: ev.players, type: ygoEvType(ev.name),
    top: ev.top.map(x => ({ ref: x.ref, name: x.name || 'Jugador', placing: x.place_n === 1 ? 1 : x.place_n === 2 ? 2 : `T${x.place_n}`, place_n: x.place_n, deck: { name: x.archetype, cover: x.cover } })),
  }));
  // Las fechas son aproximadas: se ordena por semana (la más reciente primero) y dentro de la semana, por tamaño del torneo
  const week = d => (d ? Math.floor((Date.parse(d) / 86400e3 + 3) / 7) : 0);
  events.sort((a, b) => week(b.date) - week(a.date) || (b.players || 0) - (a.players || 0));
  const VISIBLE = 6;
  const icon = d => ygoFace(d.cover, img, d.name);

  // Arquetipos que aparecen en los tops: cuántas veces y cuántos torneos ganaron (para los accesos rápidos)
  const archStats = new Map();
  for (const ev of events) for (const x of ev.top) {
    const k = x.deck.name; if (!k) continue;
    const a = archStats.get(k) || { name: k, cover: x.deck.cover, tops: 0, wins: 0 };
    a.tops++; if (x.place_n === 1) a.wins++;
    archStats.set(k, a);
  }
  const archList = [...archStats.values()].sort((a, b) => b.tops - a.tops || b.wins - a.wins);
  // Resumen del top de cada torneo: cada arquetipo con cuántos lugares tuvo, coloreado por su tier
  for (const ev of events) {
    const cnt = new Map();
    for (const x of ev.top) if (x.deck.name) { const c = cnt.get(x.deck.name) || { d: x.deck, n: 0, best: 99 }; c.n++; c.best = Math.min(c.best, x.place_n || 99); cnt.set(x.deck.name, c); }
    const parts = [...cnt.values()].sort((a, b) => b.n - a.n || a.best - b.best);
    const total = parts.reduce((a, c) => a + c.n, 0) || 1;
    ev.topbar = `<div class="ev-topbar" aria-label="Arquetipos del top">
      <div class="etb-bar">${parts.map(c => `<i class="t${tierOf.get(c.d.name) ?? 'x'}" style="flex:${c.n}" title="${esc(c.d.name)}: ${c.n} de ${total}"></i>`).join('')}</div>
      <div class="etb-legend">${parts.map(c => `<span class="etb-item t${tierOf.get(c.d.name) ?? 'x'}">${icon(c.d)}<b>${esc(c.d.name)}</b>${c.n > 1 ? `<small>×${c.n}</small>` : ''}</span>`).join('')}</div></div>`;
  }
  const typeCount = Object.fromEntries(YGO_EV_TYPES.map(([k]) => [k, events.filter(ev => ev.type === k).length]));
  const f = { deck: params.get('deck') || '', tipo: params.get('tipo') || '', min: '' };

  $app.innerHTML = `
    ${compNav('resultados', 'yugioh')}
    <div class="page-head"><div><h1>🏟️ Resultados de Yu-Gi-Oh!</h1>
      <p class="muted">Tops de torneos oficiales recientes (YCS, WCQ Regionales y más). Toca a cualquier jugador para ver su lista: main, Extra y Side Deck.</p></div></div>
    <section class="panel ev-filters" aria-label="Filtrar torneos">
      <div class="evf-row">
        <label class="evf-search">🔎<input type="search" id="evDeck" list="evDeckList" value="${esc(f.deck)}" placeholder="Buscar arquetipo (p. ej. Snake-Eye)…" aria-label="Arquetipo"></label>
        <datalist id="evDeckList">${archList.map(a => `<option value="${esc(a.name)}">`).join('')}</datalist>
        <div class="segmented" id="evType" role="group" aria-label="Tipo de torneo"><button type="button" data-t="">Todos <small>${events.length}</small></button>${YGO_EV_TYPES.filter(([k]) => typeCount[k]).map(([k, t]) => `<button type="button" data-t="${k}">${t} <small>${typeCount[k]}</small></button>`).join('')}</div>
      </div>
      <div class="evf-archs" id="evArchs"><span class="evf-label">Más vistos en los tops:</span>${archList.slice(0, 12).map(a => `<button type="button" class="evf-arch" data-deck="${esc(a.name)}">${icon(a)}<b>${esc(a.name)}</b><small>${a.tops}${a.wins ? ` · ${a.wins} 🏆` : ''}</small></button>`).join('')}</div>
    </section>
    <p class="ev-count" id="evCount" aria-live="polite"></p>
    <div class="ev-feed" id="evFeed"></div>
    <p class="card-meta source-note">Fuente: <a href="https://ygoprodeck.com/category/format/tournament%20meta%20decks" target="_blank" rel="noopener">Tournament Meta Decks de YGOPRODeck</a> (las fechas son aproximadas: el día en que se publicó la lista).</p>`;

  const feed = document.getElementById('evFeed'), count = document.getElementById('evCount');
  const deckIn = document.getElementById('evDeck');
  const norm = v => String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  const render = () => {
    const q = norm(f.deck);
    const focus = q ? x => norm(x.deck.name).includes(q) : null;
    const list = events.filter(ev => (!f.tipo || ev.type === f.tipo) && (!f.min || (ev.players || 0) >= Number(f.min)) && (!focus || ev.top.some(focus)));
    // Con arquetipo: cuántas veces quedó en el top y cuántos torneos ganó dentro de lo filtrado
    const hits = focus ? list.flatMap(ev => ev.top.filter(focus)) : [];
    count.innerHTML = list.length ? `<b>${list.length}</b> torneo${list.length === 1 ? '' : 's'}${focus ? ` con <b>${esc(f.deck)}</b> en el top · ${hits.length} lugar${hits.length === 1 ? '' : 'es'} en el top · ${hits.filter(x => x.place_n === 1).length} 🏆` : ''}${f.deck || f.tipo || f.min ? ' · <button type="button" class="link-btn" id="evClear">Quitar filtros</button>' : ''}` : '';
    // Agrupados por semana (las fechas de YGOPRODeck son aproximadas: el día en que se publicó la lista)
    let lastWeek = null;
    const weekLabel = d => { const t = new Date(d + 'T12:00:00'); t.setDate(t.getDate() - ((t.getDay() + 6) % 7)); return `Semana del ${t.toLocaleDateString('es-MX', { day: 'numeric', month: 'long' })}`; };
    feed.innerHTML = list.map((ev, i) => {
      const w = ev.date ? week(ev.date) : null;
      const head = w !== lastWeek && ev.date ? `<h3 class="ev-week" ${i >= VISIBLE ? 'hidden' : ''}>${weekLabel(ev.date)}</h3>` : '';
      lastWeek = w;
      return head + eventCard(ev, {}, i >= VISIBLE, 'ygo', icon, focus);
    }).join('')
      + (list.length > VISIBLE ? `<button type="button" class="btn ev-more" id="evMore">Ver ${list.length - VISIBLE} torneos más</button>` : '')
      || `<div class="empty">Ningún torneo reciente coincide con esos filtros.${f.deck || f.tipo || f.min ? ' <button type="button" class="link-btn" id="evClear">Quitar filtros</button>' : ''}</div>`;
    document.querySelectorAll('#evType [data-t]').forEach(b => { const on = b.dataset.t === f.tipo; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
    document.querySelectorAll('#evArchs [data-deck]').forEach(b => b.classList.toggle('active', norm(b.dataset.deck) === q));
    const p = new URLSearchParams(Object.entries(f).filter(([, v]) => v));
    history.replaceState(null, '', `#/competitivo/yugioh/torneos${p.toString() ? `?${p}` : ''}`);
    bindEventPicks();
    document.getElementById('evMore')?.addEventListener('click', e => {
      feed.querySelectorAll('.ev-week[hidden]').forEach(h => { h.hidden = false; });
      feed.querySelectorAll('.ev-card[hidden]').forEach(c => { c.hidden = false; if (c.querySelector('.ev-list-body .ev-loading')) c.querySelector('.ev-pick.is-active')?.click(); });
      e.currentTarget.remove();
    });
    document.querySelectorAll('#evClear').forEach(b => b.addEventListener('click', () => { f.deck = f.tipo = f.min = ''; deckIn.value = ''; render(); }));
  };
  let t;
  deckIn.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { f.deck = deckIn.value.trim(); render(); }, 250); });
  document.getElementById('evType').addEventListener('click', e => { const b = e.target.closest('[data-t]'); if (b) { f.tipo = b.dataset.t; render(); } });
  document.getElementById('evArchs').addEventListener('click', e => {
    const b = e.target.closest('[data-deck]'); if (!b) return;
    f.deck = norm(b.dataset.deck) === norm(f.deck) ? '' : b.dataset.deck; deckIn.value = f.deck; render();
  });
  render();
}

// Cartas más usadas: staples, side deck y techs, en general o por arquetipo
const ROLE_LABEL = { core: 'Núcleo', flex: 'Flexible', tech: 'Tech' };
async function viewCardUsage(params) {
  const game = params.get('juego') === 'yugioh' ? 'yugioh' : 'pokemon';
  // Yu-Gi-Oh!: las cartas de cada deck están en su página; los staples del formato, en Enfrentamientos y techs
  if (game === 'yugioh') { location.replace(params.get('deck') ? `#/competitivo/yugioh/deck/${encodeURIComponent(params.get('deck'))}` : `#/competitivo/yugioh/cartas${params.get('sec') === 'side' ? '?ver=side' : ''}`); return; }
  // Pokémon: igual que en Yu-Gi-Oh!, las cartas de cada deck en su página y los staples en Matchups y techs
  if (game === 'pokemon') { location.replace(params.get('deck') ? `#/competitivo/deck/${encodeURIComponent((await loadCards('pokemon').catch(() => ({}))).archetypes?.find(a => (a.key || a.name) === params.get('deck'))?.name || params.get('deck'))}` : '#/competitivo/enfrentamientos'); return; }
  const data = await loadCards(game);
  const arch = params.get('deck') || '';
  const archetypes = data.archetypes || [];
  const A = archetypes.find(a => (a.key || a.name) === arch) || null;
  const sections = game === 'pokemon'
    ? [['', 'Todas'], ['pokemon', 'Pokémon'], ['trainer', 'Entrenadores'], ['energy', 'Energía especial']]
    : [['main', 'Main deck'], ['extra', 'Extra deck'], ['side', 'Side deck']];
  const sec = sections.some(([k]) => k === params.get('sec')) ? params.get('sec') : sections[0][0];
  let list;
  // La energía básica no aporta nada a la lista (todos la juegan): solo se muestran las energías especiales
  const BASIC_ENERGY = /^(basic\s+)?(grass|fire|water|lightning|psychic|fighting|darkness|metal|fairy)\s+energy$/i;
  if (game === 'pokemon') list = (A ? A.cards : data.overall).filter(c => (!sec || c.category === sec) && !BASIC_ENERGY.test(c.name));
  else list = (A ? A[sec] : data[sec]) || [];
  const image = c => (game === 'pokemon' ? data.images?.[`${c.set}-${c.number}`] : data.images?.[c.id]) || '';
  const total = A ? A.lists : data.lists;

  $app.innerHTML = `
    ${compNav('cartas', game)}
    <div class="page-head">
      <div><h1>🃏 Cartas más usadas · ${game === 'pokemon' ? 'Pokémon' : 'Yu-Gi-Oh!'}</h1>
        <p class="muted">${A ? `En ${A.lists} listas de <b>${esc(A.name)}</b>` : `En ${total} listas de torneo`} · ${game === 'pokemon' ? 'torneos online de Limitless con listas registradas' : 'Tournament Meta Decks de YGOPRODeck'}</p></div>
    </div>
    <div class="panel usage-filters">
      <div class="field"><label>Deck / arquetipo</label>
        <select id="archSel"><option value="">Todos los decks (staples generales)</option>
          ${archetypes.map(a => `<option value="${esc(a.key || a.name)}" ${(a.key || a.name) === arch ? 'selected' : ''}>${esc(a.name)} (${a.lists} listas)</option>`).join('')}</select></div>
      <div class="field"><label>Sección</label><div class="chips" id="secSel">${sections.map(([k, t]) => `<button type="button" class="chip ${sec === k ? 'active' : ''}" data-sec="${k}">${t}</button>`).join('')}</div></div>
      <div class="field"><label>Buscar</label><input type="search" id="cardFilter" placeholder="Nombre de la carta…"></div>
    </div>
    <div class="usage-legend card-meta">
      ${A ? '<span><i class="role core"></i> <b>Núcleo</b>: en 85 % o más de las listas</span><span><i class="role flex"></i> <b>Flexible</b>: 30-85 %</span><span><i class="role tech"></i> <b>Tech</b>: menos de 30 % (opciones para el meta o el side)</span>'
        : game === 'pokemon' ? '<span><b>% de listas</b> que la usan · <b>×</b> copias promedio · <b>Top</b>: % de las listas del top cut que la usan</span>'
        : '<span><b>% de listas</b> que la usan · <b>×</b> copias promedio · <span class="badge staple">Staple</span> la usan muchos arquetipos distintos</span>'}
    </div>
    <div class="usage-grid">${list.map((c, i) => `
      <div class="usage-card" data-name="${esc(c.name.toLowerCase())}">
        <button type="button" class="uc-img" ${image(c) && game === 'pokemon' ? `data-zoom="${esc(image(c).replace('/low.webp', '/high.webp'))}" data-label="${esc(c.name)}"` : ''} ${game === 'yugioh' && c.id ? `data-ygo="${esc(c.id)}" data-ygo-link` : ''}>
          ${image(c) ? `<img src="${esc(image(c))}" alt="${esc(c.name)}" loading="lazy">` : `<span class="no-img">${esc(c.name)}</span>`}
          <span class="uc-rank">${i + 1}</span>
          ${c.role ? `<span class="uc-role ${c.role}">${ROLE_LABEL[c.role]}</span>` : c.staple ? '<span class="uc-role staple">Staple</span>' : ''}
        </button>
        <b class="one-line" title="${esc(c.name)}">${esc(c.name)}</b>
        <div class="uc-bar"><i style="width:${Math.min(100, c.pct)}%"></i></div>
        <div class="uc-stats"><span><b>${pct(c.pct, 0)}</b> listas</span><span>×${c.avg}</span>${c.top_pct != null ? `<span title="% de las listas del top cut">Top ${pct(c.top_pct, 0)}</span>` : ''}</div>
      </div>`).join('') || '<div class="empty small">Sin cartas para este filtro.</div>'}</div>
    <p class="card-meta source-note">Fuente: ${game === 'pokemon' ? '<a href="https://play.limitlesstcg.com" target="_blank" rel="noopener">Limitless TCG</a> (listas de torneos online) · imágenes de TCGdex' : '<a href="https://ygoprodeck.com" target="_blank" rel="noopener">YGOPRODeck</a>'}.</p>`;

  const nav = patch => {
    const q = new URLSearchParams({ juego: game, ...(arch ? { deck: arch } : {}), ...(sec ? { sec } : {}), ...patch });
    for (const [k, v] of [...q]) if (!v) q.delete(k);
    go(`#/competitivo/cartas?${q}`);
  };
  document.getElementById('archSel').addEventListener('change', e => nav({ deck: e.target.value }));
  document.getElementById('secSel').addEventListener('click', e => { const b = e.target.closest('[data-sec]'); if (b) nav({ sec: b.dataset.sec }); });
  document.getElementById('cardFilter').addEventListener('input', e => {
    const q = e.target.value.trim().toLowerCase();
    $app.querySelectorAll('.usage-card').forEach(c => { c.hidden = q && !c.dataset.name.includes(q); });
  });
  const zoomable = [...$app.querySelectorAll('[data-zoom]')];
  zoomable.forEach((b, i) => b.addEventListener('click', () => openLightbox(zoomable.map(x => ({ url: x.dataset.zoom, label: x.dataset.label })), i)));
}

// ---------- Mis partidas ----------

const RES_TXT = { W: 'Victoria', L: 'Derrota', T: 'Empate' };
const winPct = (w, n) => (n ? Math.round(w / n * 100) : null);

function matchStats(list) {
  const n = list.length, w = list.filter(m => m.result === 'W').length, l = list.filter(m => m.result === 'L').length;
  const t = n - w - l;
  const first = list.filter(m => m.went_first === true), second = list.filter(m => m.went_first === false);
  const by = (key) => {
    const map = new Map();
    for (const m of list) { const k = m[key] || 'Sin registrar'; if (!map.has(k)) map.set(k, { k, n: 0, w: 0, l: 0, t: 0 }); const r = map.get(k); r.n++; r[m.result === 'W' ? 'w' : m.result === 'L' ? 'l' : 't']++; }
    return [...map.values()].sort((a, b) => b.n - a.n);
  };
  return {
    n, w, l, t, pct: winPct(w, n),
    first: { n: first.length, pct: winPct(first.filter(m => m.result === 'W').length, first.length) },
    second: { n: second.length, pct: winPct(second.filter(m => m.result === 'W').length, second.length) },
    byMine: by('my_deck'), byOpp: by('opp_deck'),
    mull: list.filter(m => m.source === 'online').reduce((a, m) => a + (m.mulligans_me || 0), 0),
    online: list.filter(m => m.source === 'online').length,
    avgTurns: (() => { const o = list.filter(m => m.turns); return o.length ? Math.round(o.reduce((a, m) => a + m.turns, 0) / o.length) : null; })(),
  };
}
const wlt = r => `${r.w}-${r.l}${r.t ? '-' + r.t : ''}`;
const pctCell = (p, n) => (p == null ? '—' : `<span class="wr ${p >= 55 ? 'good' : p <= 45 ? 'bad' : ''}">${p}%</span>${n != null ? `<small> (${n})</small>` : ''}`);

// Plataformas de cada juego: dónde se jugó la partida y cómo se registra
const PLATS = {
  pokemon: [
    { k: 'ptcgl', t: 'Pokémon TCG Live', short: 'TCG Live', ico: '🌐', href: '#/partidas/nueva?juego=pokemon&tipo=online',
      cta: 'Importar log', d: 'Pega el historial de la partida: carrera de premios, mulligans y puntos a revisar turno por turno.' },
    { k: 'physical', t: 'Partida física', short: 'Físicas', ico: '🃏', href: '#/partidas/nueva?juego=pokemon&tipo=fisica',
      cta: 'Registrar', d: 'Tu liga, un Challenge o un Regional: Bo1 o Bo3, quién fue primero y premios tomados.' }],
  yugioh: [
    { k: 'duelingbook', t: 'Duelingbook', short: 'Duelingbook', ico: '📋', href: '#/partidas/nueva?juego=yugioh&tipo=online&plataforma=duelingbook',
      cta: 'Importar log', d: 'Pega el log del duelo: leemos cada juego, quién fue primero, las cartas del rival y tus hand traps.' },
    { k: 'omega', t: 'YGO Omega', short: 'Omega', ico: '⚡', href: '#/partidas/nueva?juego=yugioh&tipo=online&plataforma=omega',
      cta: 'Registrar', d: 'Anota en segundos tu duelo de la ladder y compáralo con el win rate esperado de tu deck.' },
    { k: 'physical', t: 'Partida física', short: 'Físicas', ico: '🃏', href: '#/partidas/nueva?juego=yugioh&tipo=fisica',
      cta: 'Registrar', d: 'Locales y torneos: Bo3 con side deck, hand traps que abriste y notas de cada juego.' }],
};
const platOf = m => m.platform || (m.source === 'online' ? ((m.game || 'pokemon') === 'yugioh' ? 'omega' : 'ptcgl') : 'physical');
const platInfo = m => PLATS[m.game === 'yugioh' ? 'yugioh' : 'pokemon'].find(p => p.k === platOf(m)) || PLATS.pokemon[1];

async function viewMatches(params) {
  if (!requireLogin()) return;
  const qGame = params.get('juego');
  if (['pokemon', 'yugioh'].includes(qGame)) localStorage.setItem('compGame', qGame);
  const game = curGame(), ygo = game === 'yugioh', GAME = ygo ? 'Yu-Gi-Oh!' : 'Pokémon';
  const plats = PLATS[game];
  const { matches: everything } = await api('/api/my-matches');
  const all = everything.filter(m => (m.game || 'pokemon') === game);
  const other = everything.length - all.length;
  const plat = plats.some(p => p.k === params.get('plataforma')) ? params.get('plataforma') : '';
  const myDeck = params.get('deck') || '';
  const list = all.filter(m => (!plat || platOf(m) === plat) && (!myDeck || m.my_deck === myDeck));
  // Yu-Gi-Oh!: comparar mi % yendo primero y segundo con lo esperado para mi deck en la ladder de Omega
  let omegaCmp = '';
  if (ygo && list.length >= 3) {
    const ladder = (await loadYgo().catch(() => null))?.omega_ladder?.decks || [];
    const top = Object.entries(list.reduce((o, m) => ((o[m.my_deck] = (o[m.my_deck] || 0) + 1), o), {})).sort((a, b) => b[1] - a[1])[0]?.[0];
    const od = ladder.find(d => d.name.toLowerCase() === String(top || '').toLowerCase());
    const mine = list.filter(m => m.my_deck === top);
    const rate = f => { const g = mine.filter(m => m.went_first === f); return g.length ? [Math.round(g.filter(m => m.result === 'W').length / g.length * 100), g.length] : null; };
    const [r1, r2] = [rate(true), rate(false)];
    if (od && (r1 || r2)) omegaCmp = `<section class="panel"><div class="panel-title"><h2>📊 Tú contra la ladder: ${esc(od.name)}</h2><span class="card-meta">Win rate esperado en YGO Omega para tu deck más jugado</span></div>
      <div class="need-sum"><div><b>${r1 ? `${r1[0]}%` : '—'} <small>vs ${pct(od.first_wr, 0)}</small></b><span>yendo primero (${r1?.[1] || 0} partidas)</span></div>
        <div><b>${r2 ? `${r2[0]}%` : '—'} <small>vs ${pct(od.second_wr, 0)}</small></b><span>yendo segundo (${r2?.[1] || 0} partidas)</span></div>
        <div><b>${pct(od.winrate)}</b><span>win rate esperado del deck</span></div></div>
      <p class="card-meta">${r2 && od.second_wr != null && r2[0] < od.second_wr - 5 ? 'Yendo segundo estás por debajo de lo esperado: revisa tus hand traps y tu side para ir segundo.' : r1 && od.first_wr != null && r1[0] < od.first_wr - 5 ? 'Yendo primero estás por debajo de lo esperado: practica tus combos y prueba la calculadora de probabilidades de tu deck.' : 'Vas en línea con lo esperado o mejor. ¡Sigue así!'}
        <a href="#/competitivo/yugioh/deck/${encodeURIComponent(od.name)}">Ver la ficha de ${esc(od.name)} →</a></p></section>`;
  }
  const s = matchStats(list);
  const myDecks = [...new Set(all.map(m => m.my_deck).filter(Boolean))];
  // Matriz de enfrentamientos: mis decks × decks rivales (los 6 rivales más frecuentes)
  const opps = s.byOpp.slice(0, 6).map(r => r.k);
  const mine = s.byMine.slice(0, 5).map(r => r.k);
  const cell = (a, b) => { const g = list.filter(m => (m.my_deck || 'Sin registrar') === a && (m.opp_deck || 'Sin registrar') === b);
    const w = g.filter(m => m.result === 'W').length; return g.length ? pctCell(winPct(w, g.length), g.length) : '<span class="muted">·</span>'; };
  const qs = o => { const q = new URLSearchParams(Object.entries({ plataforma: plat, deck: myDeck, ...o }).filter(([, v]) => v)); return `#/partidas${q.toString() ? '?' + q : ''}`; };
  const count = k => all.filter(m => platOf(m) === k).length;

  $app.innerHTML = `
    ${torneosNav('partidas', game)}
    <header class="mp-head">
      <div><span class="mp-kicker">${ygo ? 'Duelingbook · YGO Omega · Físicas' : 'Pokémon TCG Live · Físicas'}</span>
        <h1>📝 Mis partidas de ${GAME}</h1>
        <p class="muted">${all.length ? `${all.length} partida${all.length === 1 ? '' : 's'} registrada${all.length === 1 ? '' : 's'}. Mientras más anotes, mejor verás tus enfrentamientos fuertes y débiles.` : `Registra tus duelos ${ygo ? 'online o en tu local' : 'de TCG Live o de tu liga'} y descubre contra qué decks ganas, con qué turno te va mejor y qué mejorar.`}</p></div>
      ${other ? `<button class="btn small" type="button" id="otherGame">Mis partidas de ${ygo ? 'Pokémon' : 'Yu-Gi-Oh!'} (${other}) →</button>` : ''}
    </header>
    <section class="mp-actions" aria-label="Registrar una partida">${plats.map(p => `
      <a class="mp-act" href="${p.href}"><span class="mp-ico" aria-hidden="true">${p.ico}</span>
        <span class="mp-txt"><b>${p.t}</b><small>${p.d}</small></span>
        <span class="mp-cta">${p.cta} →</span></a>`).join('')}</section>
    ${all.length ? `
    <div class="mp-filters">
      <nav class="mp-chips" aria-label="Plataforma"><a class="${!plat ? 'active' : ''}" href="${qs({ plataforma: '' })}">Todas <small>${all.length}</small></a>
        ${plats.map(p => `<a class="${plat === p.k ? 'active' : ''}" href="${qs({ plataforma: p.k })}">${p.ico} ${p.short} <small>${count(p.k)}</small></a>`).join('')}</nav>
      ${myDecks.length > 1 ? `<select id="deckF" aria-label="Mi deck"><option value="">Todos mis decks</option>${myDecks.map(d => `<option ${d === myDeck ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select>` : ''}
    </div>
    <div class="stat-tiles">
      <div class="stat-tile"><span>Récord</span><b>${s.w}-${s.l}${s.t ? '-' + s.t : ''}</b><small>${s.n} partida(s)</small></div>
      <div class="stat-tile"><span>Win rate</span><b>${s.pct ?? '—'}${s.pct != null ? '%' : ''}</b><small>${recentForm(list)}</small></div>
      <div class="stat-tile"><span>Yendo primero</span><b>${s.first.pct ?? '—'}${s.first.pct != null ? '%' : ''}</b><small>${s.first.n} partida(s)</small></div>
      <div class="stat-tile"><span>Yendo segundo</span><b>${s.second.pct ?? '—'}${s.second.pct != null ? '%' : ''}</b><small>${s.second.n} partida(s)</small></div>
    </div>
    ${coachTips(s, ygo ? list : null)}
    ${omegaCmp}
    <div class="two-cols">
      <section class="panel"><h2 class="panel-h">Por mi deck</h2>
        <table class="mini-table"><thead><tr><th>Deck</th><th>Récord</th><th>Win rate</th></tr></thead>
        <tbody>${s.byMine.map(r => `<tr><td>${esc(r.k)}</td><td>${wlt(r)}</td><td>${pctCell(winPct(r.w, r.n))}</td></tr>`).join('')}</tbody></table></section>
      <section class="panel"><h2 class="panel-h">Contra cada deck rival</h2>
        <table class="mini-table"><thead><tr><th>Rival</th><th>Récord</th><th>Win rate</th></tr></thead>
        <tbody>${s.byOpp.slice(0, 10).map(r => `<tr><td>${esc(r.k)}</td><td>${wlt(r)}</td><td>${pctCell(winPct(r.w, r.n))}</td></tr>`).join('')}</tbody></table></section>
    </div>
    ${mine.length && opps.length > 1 ? `
    <section class="panel"><div class="panel-title"><h2>Matriz de enfrentamientos</h2><span class="card-meta">Tu win rate (partidas) · verde ≥ 55 %, rojo ≤ 45 %</span></div>
      <div class="table-wrap"><table class="matrix"><thead><tr><th>Mi deck ＼ Rival</th>${opps.map(o => `<th>${esc(o)}</th>`).join('')}</tr></thead>
      <tbody>${mine.map(a => `<tr><th>${esc(a)}</th>${opps.map(b => `<td>${cell(a, b)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>` : ''}
    <section class="panel">
      <h2 class="panel-h">Historial</h2>
      <div class="match-list">${list.map(m => `
        <a class="match-row" href="#/partidas/${m.id}">
          <span class="res ${m.result}">${m.result === 'W' ? 'V' : m.result === 'L' ? 'D' : 'E'}</span>
          <span class="mr-main"><b>${esc(m.my_deck || 'Mi deck')}</b> <span class="muted">vs</span> <b>${esc(m.opp_deck || 'Deck rival')}</b>
            <small>${m.opp_name ? esc(m.opp_name) + ' · ' : ''}${m.event ? esc(m.event) + ' · ' : ''}${fmtShort(m.played_at)}</small></span>
          <span class="mr-tags"><span class="badge cond">${platInfo(m).ico} ${platInfo(m).short}</span>
            ${m.went_first === true ? '<span class="badge cond">1.º</span>' : m.went_first === false ? '<span class="badge cond">2.º</span>' : ''}
            ${m.format === 'bo3' ? `<span class="badge cond">Bo3 ${m.games.filter(g => g.result === 'W').length}-${m.games.filter(g => g.result === 'L').length}</span>` : ''}</span>
        </a>`).join('') || '<div class="empty small">Sin partidas con este filtro.</div>'}</div>
    </section>` : `
    <section class="panel mp-empty">
      <h2 class="panel-h">${ygo ? '¿Juegas en Duelingbook?' : '¿Juegas en Pokémon TCG Live?'} Así importas tu partida</h2>
      <ol class="mp-steps">${(ygo ? [
        ['Abre la repetición', 'Al terminar el duelo, Duelingbook te da un enlace como <code>duelingbook.com/replay?id=…</code>'],
        ['Cambia “replay” por “log”', 'Queda <code>duelingbook.com/log?id=…</code> y verás el log de texto del duelo.'],
        ['Copia y pega', 'Selecciona todo (Ctrl+A), cópialo y pégalo aquí. Nosotros leemos cada juego del match.']]
      : [['Termina tu partida', 'En Pokémon TCG Live abre el historial de la partida.'],
        ['Copia el registro', 'Usa el botón para copiar todo el texto del registro.'],
        ['Pégalo aquí', 'Leemos turnos, premios y mulligans y te damos puntos a revisar.']])
        .map(([t, d], i) => `<li><span class="step-num">${i + 1}</span><div><b>${t}</b><p>${d}</p></div></li>`).join('')}</ol>
      <a class="btn primary" href="${plats[0].href}">${plats[0].ico} ${plats[0].cta} de ${plats[0].t}</a>
    </section>`}`;

  document.getElementById('deckF')?.addEventListener('change', e => go(qs({ deck: e.target.value })));
  document.getElementById('otherGame')?.addEventListener('click', () => setGame(ygo ? 'pokemon' : 'yugioh'));
}

function recentForm(list) {
  const last = list.slice(0, 10);
  return last.length ? `<span class="form-pills">${last.map(m => `<i class="${m.result}" title="${RES_TXT[m.result]}"></i>`).join('')}</span> últimas ${last.length}` : '';
}

// Consejos a partir de tus números
function coachTips(s, ygoList = null) {
  const tips = [];
  if (ygoList) {
    const gs = ygoList.flatMap(m => m.games || []).filter(g => g.handtraps != null);
    const withHt = gs.filter(g => g.handtraps > 0), without = gs.filter(g => g.handtraps === 0);
    if (withHt.length >= 3 && without.length >= 3) {
      const a = winPct(withHt.filter(g => g.result === 'W').length, withHt.length), b = winPct(without.filter(g => g.result === 'W').length, without.length);
      if (Math.abs(a - b) >= 15) tips.push(a > b ? `Cuando abres hand traps ganas el <b>${a}%</b> de los juegos; sin ellas, el <b>${b}%</b>. Considera subir su número en tu main o en el side para ir segundo.`
        : `Ganas más sin hand traps en mano (${b}% vs ${a}%): tu deck depende de abrir sus piezas de combo, quizá te sobran.`);
    }
  }
  if (s.first.n >= 3 && s.second.n >= 3 && Math.abs((s.first.pct ?? 0) - (s.second.pct ?? 0)) >= 15) {
    const better = s.first.pct > s.second.pct ? 'primero' : 'segundo';
    tips.push(`Ganas bastante más yendo <b>${better}</b> (${s.first.pct}% vs ${s.second.pct}%). Si ganas la moneda, considera elegir ir ${better}.`);
  }
  const worst = s.byOpp.filter(r => r.n >= 3 && r.k !== 'Sin registrar').sort((a, b) => a.w / a.n - b.w / b.n)[0];
  if (worst && worst.w / worst.n < 0.45) tips.push(`Tu peor enfrentamiento es contra <b>${esc(worst.k)}</b> (${wlt(worst)}). Prueba cambios en tu lista o practica ese duelo.`);
  const best = s.byOpp.filter(r => r.n >= 3 && r.k !== 'Sin registrar').sort((a, b) => b.w / b.n - a.w / a.n)[0];
  if (best && best.w / best.n >= 0.6) tips.push(`Te va muy bien contra <b>${esc(best.k)}</b> (${wlt(best)}).`);
  if (s.online >= 5 && s.mull / s.online >= 0.35) tips.push(`Haces mulligan en ${Math.round(s.mull / s.online * 100)}% de tus partidas online: revisa cuántos Pokémon básicos llevas.`);
  if (!tips.length) return '';
  return `<section class="panel coach"><h2 class="panel-h">💡 Lo que dicen tus números</h2><ul>${tips.map(t => `<li>${t}</li>`).join('')}</ul></section>`;
}

// Nombres de decks conocidos (metajuego) + mis decks, para sugerir al escribir
async function deckSuggestions() {
  const names = new Set();
  try { const m = await loadMeta(); [...(m.official.decks || []), ...(m.online.decks || [])].slice(0, 120).forEach(d => names.add(d.name)); } catch { /* sin metajuego */ }
  try { const { decks } = await api('/api/decks'); decks.forEach(d => names.add(d.name)); } catch { /* sin sesión */ }
  return [...names];
}

async function viewMatchForm(params, id) {
  if (!requireLogin()) return;
  const existing = id ? (await api(`/api/my-matches/${id}`)).match : null;
  const type = existing ? (existing.source === 'online' ? 'online' : 'fisica') : params.get('tipo') === 'online' ? 'online' : 'fisica';
  // Juego: el de la partida, el de la liga o el elegido en el encabezado
  let game = existing ? existing.game || 'pokemon' : params.get('juego') || curGame();
  if (game !== 'yugioh') game = 'pokemon';
  // Plataforma: Pokémon TCG Live; en Yu-Gi-Oh! Duelingbook (log) u Omega (manual)
  const plat = type === 'fisica' ? 'physical' : game === 'pokemon' ? 'ptcgl'
    : (existing ? platOf(existing) : params.get('plataforma')) === 'duelingbook' ? 'duelingbook' : 'omega';
  const isLog = plat === 'ptcgl' || plat === 'duelingbook', manual = !isLog;
  const [names, meta, ygoMeta] = await Promise.all([deckSuggestions(), game === 'pokemon' ? loadMeta().catch(() => null) : null, game === 'yugioh' ? loadYgo().catch(() => null) : null]);
  const archetypes = meta ? [...meta.official.decks, ...meta.online.decks] : [];
  const deckNames = game === 'yugioh' ? [...new Set([...(ygoMeta?.omega_ladder?.decks || []).map(d => d.name), ...(ygoMeta?.tournaments?.decks || []).map(d => d.name)])] : names;
  const m = existing || { played_at: new Date().toISOString().slice(0, 10), format: game === 'yugioh' && plat === 'physical' ? 'bo3' : 'bo1', games: [{}],
    event: plat === 'omega' ? 'Ladder de YGO Omega' : '' };
  const PI = PLATS[game].find(p => p.k === plat);
  const back = id ? `#/partidas/${id}` : '#/partidas';

  $app.innerHTML = `
    ${torneosNav('partidas', game)}
    <p><a href="${back}">← ${id ? 'Volver a la partida' : 'Mis partidas'}</a></p>
    <div class="page-head"><div><h1>${id ? 'Editar partida' : `${PI.ico} ${isLog ? 'Importar de' : 'Registrar'} ${plat === 'physical' ? `partida física de ${game === 'yugioh' ? 'Yu-Gi-Oh!' : 'Pokémon'}` : PI.t}`}</h1>
      <p class="muted">${plat === 'ptcgl' ? 'En Pokémon TCG Live, al terminar la partida abre el historial, copia todo el texto y pégalo aquí.'
        : plat === 'duelingbook' ? 'Abre el enlace de la repetición, cambia <code>replay</code> por <code>log</code> en la dirección (<code>duelingbook.com/log?id=…</code>), copia todo el texto y pégalo aquí. También sirve el JSON de la repetición.'
        : plat === 'omega' ? 'YGO Omega no exporta el log del duelo: anota el resultado de cada juego y quién fue primero.' : 'Anota el resultado; con el tiempo verás tus enfrentamientos fuertes y débiles.'}</p></div></div>
    <datalist id="deckNames">${deckNames.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
    <form id="mf" class="sell-layout" novalidate>
      <div class="sell-main">
        ${isLog ? `
        <section class="panel step-card">
          <div class="step-title"><span class="step-num">1</span><div><h2>Pega el log</h2><p class="card-meta">Lo leemos en tu navegador para mostrarte la vista previa.</p></div></div>
          <textarea name="log" id="logText" rows="9" class="mono" placeholder="${plat === 'duelingbook' ? '[0:21] TuNombre: Won Rock-Paper-Scissors&#10;[0:29] TuNombre: Chose to go first&#10;…' : 'Setup&#10;TuNombre chose heads for the opening coin flip.&#10;…'}">${esc(existing?.log || '')}</textarea>
          <div id="logPreview"></div>
        </section>` : ''}
        <section class="panel step-card">
          <div class="step-title"><span class="step-num">${isLog ? 2 : 1}</span><div><h2>Decks</h2><p class="card-meta">${plat === 'ptcgl' ? 'Los adivinamos por los Pokémon que se jugaron; corrígelos si hace falta.' : plat === 'duelingbook' ? 'Los adivinamos por las cartas que se jugaron; corrígelos si hace falta.' : 'Escribe o elige de la lista.'}</p></div></div>
          <div class="row">
            <div class="field"><label>Mi deck</label><input name="my_deck" list="deckNames" maxlength="60" value="${esc(m.my_deck || '')}" placeholder="${game === 'yugioh' ? 'ej. Snake-Eye' : 'ej. Dragapult Dusknoir'}"></div>
            <div class="field"><label>Deck rival</label><input name="opp_deck" list="deckNames" maxlength="60" value="${esc(m.opp_deck || '')}" placeholder="${game === 'yugioh' ? 'ej. Yubel' : "ej. N's Zoroark"}"></div>
            <div class="field"><label>Rival <span class="card-meta">(opcional)</span></label><input name="opp_name" maxlength="40" value="${esc(m.opp_name || '')}"></div>
          </div>
        </section>
        ${manual ? `
        <section class="panel step-card">
          <div class="step-title"><span class="step-num">2</span><div><h2>Resultado</h2></div></div>
          <div class="field"><label>Formato</label>
            <div class="segmented" id="fmtSel">${[['bo1', 'Bo1 (1 juego)'], ['bo3', 'Bo3 (mejor de 3)']].map(([k, t]) => `<button type="button" data-fmt="${k}" class="${m.format === k ? 'active' : ''}">${t}</button>`).join('')}</div>
            <input type="hidden" name="format" value="${esc(m.format)}"></div>
          <div id="gamesBox"></div>
        </section>` : ''}
        <section class="panel step-card">
          <div class="step-title"><span class="step-num">3</span><div><h2>Detalles</h2></div></div>
          <div class="row">
            <div class="field"><label>Fecha</label><input name="played_at" type="date" value="${esc(m.played_at)}"></div>
            <div class="field"><label>Evento <span class="card-meta">(opcional)</span></label><input name="event" maxlength="80" value="${esc(m.event || '')}" placeholder="${game === 'yugioh' ? 'ej. Torneo local, Ladder, YCS' : 'ej. Liga local, Ladder, Regional'}"></div>
          </div>
          <div class="field"><label>Notas <span class="card-meta">(qué aprendiste, qué cambiarías)</span></label><textarea name="notes" rows="3" maxlength="2000">${esc(m.notes || '')}</textarea></div>
          ${game === 'yugioh' && plat !== 'omega' ? `<div class="field"><label>Side deck <span class="card-meta">(qué metiste y qué sacaste para los juegos 2 y 3)</span></label><textarea name="side_notes" rows="2" maxlength="1000" placeholder="ej. +2 Dark Ruler No More, +1 Evenly Matched / −2 Pot of Prosperity, −1 Triple Tactics Talent">${esc(m.side_notes || '')}</textarea></div>` : ''}
        </section>
      </div>
      <aside class="sell-side"><div class="panel preview-panel">
        <div class="card-meta preview-label">Resumen</div>
        <div id="mSummary" class="m-summary"></div>
        <div class="error" id="mErr"></div>
        <button class="btn primary big" type="submit">${id ? 'Guardar cambios' : 'Guardar partida'}</button>
        <a class="btn" href="${back}">Cancelar</a>
      </div></aside>
    </form>`;

  const f = document.getElementById('mf');
  let parsed = null, meName = existing?.me_name || '';
  let games = (m.games && m.games.length ? m.games : [{}]).map(g => ({ ...g }));

  function renderGames() {
    const box = document.getElementById('gamesBox'); if (!box) return;
    const n = f.format.value === 'bo3' ? 3 : 1;
    while (games.length < n) games.push({});
    box.innerHTML = games.slice(0, n).map((g, i) => `
      <div class="game-row">
        <b>${n > 1 ? `Juego ${i + 1}` : 'Resultado'}</b>
        <div class="segmented res-sel" data-g="${i}">${(game === 'yugioh' ? ['W', 'L'] : ['W', 'L', 'T']).map(r => `<button type="button" data-res="${r}" class="${g.result === r ? 'active r' + r : ''}">${RES_TXT[r]}</button>`).join('')}</div>
        <div class="segmented first-sel" data-g="${i}">${[[true, 'Fui 1.º'], [false, 'Fui 2.º']].map(([v, t]) => `<button type="button" data-first="${v}" class="${g.first === v ? 'active' : ''}">${t}</button>`).join('')}</div>
        ${game === 'yugioh' ? `<label class="prize-in">Hand traps que abrí <input type="number" min="0" max="10" data-ht="${i}" value="${g.handtraps ?? ''}"></label>`
          : `<label class="prize-in">Premios que tomé <input type="number" min="0" max="6" data-pz="${i}" value="${g.prizes_me ?? ''}"></label>`}
      </div>`).join('') + (n > 1 ? '<p class="card-meta">Deja en blanco el juego 3 si no se jugó.</p>' : '');
    renderSummary();
  }
  document.getElementById('gamesBox')?.addEventListener('click', e => {
    const r = e.target.closest('[data-res]'), fs = e.target.closest('[data-first]');
    if (r) { const i = r.parentElement.dataset.g; games[i].result = games[i].result === r.dataset.res ? null : r.dataset.res; renderGames(); }
    if (fs) { const i = fs.parentElement.dataset.g; games[i].first = fs.dataset.first === 'true'; renderGames(); }
  });
  document.getElementById('gamesBox')?.addEventListener('input', e => {
    if (e.target.dataset.pz !== undefined) games[e.target.dataset.pz].prizes_me = e.target.value;
    if (e.target.dataset.ht !== undefined) games[e.target.dataset.ht].handtraps = e.target.value;
  });
  document.getElementById('fmtSel')?.addEventListener('click', e => {
    const b = e.target.closest('[data-fmt]'); if (!b) return;
    f.format.value = b.dataset.fmt; document.querySelectorAll('#fmtSel button').forEach(x => x.classList.toggle('active', x === b)); renderGames();
  });

  // Vista previa del log (online)
  let guessed = { me: false, opp: false };
  function readLog() {
    if (plat === 'duelingbook') return readDb();
    const txt = f.log?.value || '';
    const box = document.getElementById('logPreview');
    if (!txt.trim()) { parsed = null; box.innerHTML = ''; renderSummary(); return; }
    parsed = parseLog(txt);
    if (parsed.players.length < 2 || !parsed.turns.length) { box.innerHTML = '<p class="error">No reconocemos este texto como un log de Pokémon TCG Live.</p>'; parsed = null; renderSummary(); return; }
    if (!parsed.players.includes(meName)) meName = parsed.me;
    const opp = parsed.players.find(p => p !== meName);
    // Decks adivinados (solo si el usuario no escribió uno)
    if (!f.my_deck.value || guessed.me) { f.my_deck.value = guessDeck(parsed.pokemon[meName] || [], archetypes); guessed.me = true; }
    if (!f.opp_deck.value || guessed.opp) { f.opp_deck.value = guessDeck(parsed.pokemon[opp] || [], archetypes); guessed.opp = true; }
    if (!f.opp_name.value || f.opp_name.value === parsed.players.find(p => p !== opp)) f.opp_name.value = opp;
    box.innerHTML = `
      <div class="log-ok">✔ Log leído: ${parsed.turns.length} turnos · ${esc(parsed.players.join(' vs '))}</div>
      <div class="field"><label>¿Cuál eres tú?</label>
        <div class="segmented" id="meSel">${parsed.players.map(p => `<button type="button" data-me="${esc(p)}" class="${p === meName ? 'active' : ''}">${esc(p)}</button>`).join('')}</div></div>`;
    document.getElementById('meSel').addEventListener('click', e => {
      const b = e.target.closest('[data-me]'); if (!b || b.dataset.me === meName) return;
      meName = b.dataset.me; guessed = { me: true, opp: true }; f.opp_name.value = ''; readLog();
    });
    renderSummary();
  }
  // Duelingbook: varios duelos por match; tú eliges cuál de los dos jugadores eres (se recuerda)
  function readDb() {
    const txt = f.log?.value || '';
    const box = document.getElementById('logPreview');
    if (!txt.trim()) { parsed = null; box.innerHTML = ''; renderSummary(); return; }
    parsed = parseDuelingbook(txt);
    const done = parsed.games.filter(g => g.winner);
    if (parsed.players.length < 2 || !done.length) { box.innerHTML = '<p class="error">No reconocemos este texto como el log de un duelo de Duelingbook. Copia la página completa de <code>duelingbook.com/log?id=…</code>.</p>'; parsed = null; renderSummary(); return; }
    if (!parsed.players.includes(meName)) meName = parsed.players.includes(localStorage.getItem('dbName')) ? localStorage.getItem('dbName') : parsed.players[0];
    const opp = parsed.players.find(p => p !== meName);
    if (!f.my_deck.value || guessed.me) { f.my_deck.value = guessYgoDeck(cardsOf(parsed, meName), deckNames); guessed.me = true; }
    if (!f.opp_deck.value || guessed.opp) { f.opp_deck.value = guessYgoDeck(cardsOf(parsed, opp), deckNames); guessed.opp = true; }
    if (!f.opp_name.value || parsed.players.includes(f.opp_name.value)) f.opp_name.value = opp;
    const why = { admit: 'se rindió', quit: 'abandonó', lp: 'llegó a 0 LP' };
    box.innerHTML = `
      <div class="log-ok">✔ Log leído: ${done.length} duelo${done.length > 1 ? 's' : ''} · ${esc(parsed.players.join(' vs '))}</div>
      <div class="field"><label>¿Cuál eres tú?</label>
        <div class="segmented" id="meSel">${parsed.players.map(p => `<button type="button" data-me="${esc(p)}" class="${p === meName ? 'active' : ''}">${esc(p)}</button>`).join('')}</div></div>
      <ul class="dbl-games">${done.map((g, i) => `<li><span class="res ${g.winner === meName ? 'W' : 'L'}">${g.winner === meName ? 'V' : 'D'}</span>
        <b>Juego ${i + 1}</b><span>${g.first === meName ? 'Fuiste 1.º' : 'Fuiste 2.º'} · ${g.turns} turnos · ${esc(g.winner === meName ? opp : meName)} ${why[g.reason] || 'perdió'}</span>
        ${g.handtraps[meName].length ? `<small>Tus hand traps: ${g.handtraps[meName].map(esc).join(', ')}</small>` : ''}</li>`).join('')}</ul>`;
    document.getElementById('meSel').addEventListener('click', e => {
      const b = e.target.closest('[data-me]'); if (!b || b.dataset.me === meName) return;
      meName = b.dataset.me; localStorage.setItem('dbName', meName); guessed = { me: true, opp: true }; f.opp_name.value = ''; readDb();
    });
    renderSummary();
  }
  f.log?.addEventListener('input', () => { clearTimeout(readLog.t); readLog.t = setTimeout(readLog, 250); });
  ['my_deck', 'opp_deck'].forEach(k => f[k].addEventListener('input', () => { guessed[k === 'my_deck' ? 'me' : 'opp'] = false; renderSummary(); }));

  function renderSummary() {
    const el = document.getElementById('mSummary');
    if (plat === 'duelingbook') {
      if (!parsed) { el.innerHTML = '<p class="card-meta">Pega el log para ver el resumen.</p>'; return; }
      const gs = gamesFor(parsed, meName), w = gs.filter(g => g.result === 'W').length, l = gs.length - w;
      const res = gs.length === 1 ? gs[0].result : w > l ? 'W' : l > w ? 'L' : 'T';
      el.innerHTML = `<div class="big-res ${res}">${RES_TXT[res]}${gs.length > 1 ? ` ${w}-${l}` : ''}</div>
        <ul class="checklist"><li>${gs.length > 1 ? `Match de ${gs.length} duelos` : 'Un duelo'}</li>
          <li>Hand traps que usaste: ${gs.reduce((a, g) => a + g.handtraps, 0)}</li>
          <li>${esc(f.my_deck.value || '¿tu deck?')} vs ${esc(f.opp_deck.value || '¿deck rival?')}</li></ul>`;
    } else if (plat === 'ptcgl') {
      if (!parsed) { el.innerHTML = '<p class="card-meta">Pega el log para ver el resumen.</p>'; return; }
      const opp = parsed.players.find(p => p !== meName);
      const res = parsed.winner ? (parsed.winner === meName ? 'W' : 'L') : 'T';
      el.innerHTML = `<div class="big-res ${res}">${RES_TXT[res]}</div>
        <ul class="checklist">
          <li>${parsed.first === meName ? 'Fuiste primero' : 'Fuiste segundo'}${parsed.coin.winner ? ` · ${parsed.coin.winner === meName ? 'ganaste' : 'perdiste'} la moneda` : ''}</li>
          <li>Premios: ${parsed.prizes[meName] || 0} – ${parsed.prizes[opp] || 0}</li>
          <li>Mulligans: tú ${parsed.mulligans[meName] || 0} · rival ${parsed.mulligans[opp] || 0}</li>
          <li>${esc(f.my_deck.value || '¿tu deck?')} vs ${esc(f.opp_deck.value || '¿deck rival?')}</li></ul>`;
    } else {
      const done = games.filter(g => g.result);
      const w = done.filter(g => g.result === 'W').length, l = done.filter(g => g.result === 'L').length;
      const res = !done.length ? null : f.format.value === 'bo1' ? done[0].result : w > l ? 'W' : l > w ? 'L' : 'T';
      el.innerHTML = res ? `<div class="big-res ${res}">${RES_TXT[res]}${f.format.value === 'bo3' ? ` ${w}-${l}` : ''}</div>` : '<p class="card-meta">Marca el resultado.</p>';
    }
  }

  f.addEventListener('submit', async e => {
    e.preventDefault();
    const err = document.getElementById('mErr'); err.textContent = '';
    const body = { ...formData(f), source: type === 'online' ? 'online' : 'physical', platform: plat, me_name: meName, game };
    if (isLog) { if (!parsed) { err.textContent = 'Pega un log válido.'; return; } body.games = []; body.format = 'bo1'; }
    else {
      body.games = games.slice(0, f.format.value === 'bo3' ? 3 : 1).filter(g => g.result);
      if (!body.games.length) { err.textContent = 'Marca el resultado.'; return; }
    }
    const btn = f.querySelector('[type=submit]'); btn.disabled = true;
    try {
      const { match } = await api(id ? `/api/my-matches/${id}` : '/api/my-matches', { method: id ? 'PUT' : 'POST', body });
      toast(id ? 'Partida actualizada' : 'Partida guardada'); go(`#/partidas/${match.id}`);
    } catch (e2) { err.textContent = e2.message; btn.disabled = false; }
  });

  if (isLog) readLog(); else renderGames();
  renderSummary();
}

async function viewMatch(id) {
  if (!requireLogin()) return;
  const { match: m } = await api(`/api/my-matches/${id}`);
  const db = platOf(m) === 'duelingbook' && m.log ? parseDuelingbook(m.log) : null;
  const st = m.log && !db ? parseLog(m.log) : null;
  if (st && m.me_name && st.players.includes(m.me_name)) { st.me = m.me_name; st.opp = st.players.find(p => p !== m.me_name); }
  const an = st ? analyze(st) : null;
  const meName = st?.me, oppName = st?.opp;
  const res = m.result;

  $app.innerHTML = `
    ${torneosNav('partidas', m.game || 'pokemon')}
    <p><a href="#/partidas">← Mis partidas</a></p>
    <div class="match-hero panel">
      <div class="big-res ${res}">${RES_TXT[res]}${m.format === 'bo3' ? ` ${m.games.filter(g => g.result === 'W').length}-${m.games.filter(g => g.result === 'L').length}` : ''}</div>
      <div class="mh-main">
        <h1>${esc(m.my_deck || 'Mi deck')} <span class="muted">vs</span> ${esc(m.opp_deck || 'Deck rival')}</h1>
        <p class="card-meta">${m.opp_name ? `Contra ${esc(m.opp_name)} · ` : ''}${m.event ? esc(m.event) + ' · ' : ''}${fmtShort(m.played_at)} · ${platInfo(m).ico} ${platOf(m) === 'physical' ? `Partida física de ${m.game === 'yugioh' ? 'Yu-Gi-Oh!' : 'Pokémon'}` : platInfo(m).t}</p>
      </div>
      <div class="t-actions"><a class="btn small" href="#/partidas/${m.id}/editar">Editar</a><button class="btn small danger" id="delMatch">Borrar</button></div>
    </div>
    ${m.game === 'yugioh' ? `<section class="panel"><h2 class="panel-h">Juegos</h2><ul class="mu-list">${m.games.map((g, i) => `<li><span>${m.games.length > 1 ? `Juego ${i + 1}: ` : ''}<b>${RES_TXT[g.result]}</b>${g.first != null ? ` · ${g.first ? 'fui primero' : 'fui segundo'}` : ''}${g.turns ? ` · ${g.turns} turnos` : ''}</span><small>${g.handtraps != null ? `${g.handtraps} hand trap(s) ${db ? 'usadas' : 'en mano'}` : ''}</small></li>`).join('')}</ul>
      ${db ? dbCardsHTML(db, m.me_name) : ''}
      ${m.side_notes ? `<h3>Side deck</h3><p>${esc(m.side_notes).replace(/\n/g, '<br>')}</p>` : ''}</section>` : ''}
    ${db ? `<details class="panel raw-log"><summary>Ver log original</summary><pre>${esc(m.log)}</pre></details>` : ''}
    ${an ? `
    <div class="stat-tiles">
      <div class="stat-tile"><span>Turno</span><b>${an.wentFirst ? 'Fuiste 1.º' : 'Fuiste 2.º'}</b><small>${st.coin.winner ? (st.coin.winner === meName ? 'Ganaste la moneda' : 'Perdiste la moneda') + (st.coin.choice ? ` · se eligió ir ${st.coin.choice === 'first' ? 'primero' : 'segundo'}` : '') : ''}</small></div>
      <div class="stat-tile"><span>Premios</span><b>${st.prizes[meName] || 0} – ${st.prizes[oppName] || 0}</b><small>${st.turns.length} turnos en total</small></div>
      <div class="stat-tile"><span>Daño hecho / recibido</span><b>${an.damage.me} / ${an.damage.opp}</b><small>suma de ataques</small></div>
      <div class="stat-tile"><span>Mulligans</span><b>${st.mulligans[meName] || 0} / ${st.mulligans[oppName] || 0}</b><small>tú / rival</small></div>
    </div>
    <section class="panel"><div class="panel-title"><h2>Carrera de premios</h2><span class="card-meta">Premios tomados después de cada turno</span></div>
      ${lineChart('prizeChart', { labels: an.race.map(r => `T${r.turn}`), height: 220, yMax: 6, yFmt: v => String(Math.round(v)),
        series: [{ name: meName, values: an.race.map(r => r.me) }, { name: oppName, values: an.race.map(r => r.opp) }] })}
    </section>
    <section class="panel coach"><h2 class="panel-h">🧠 Puntos a revisar</h2>
      ${an.tips.length ? `<ul class="tips">${an.tips.map(t => `<li class="tip ${t.level}">
        <span class="tip-ico">${t.level === 'warn' ? '⚠️' : t.level === 'good' ? '✅' : '💡'}</span>
        <div><b>${esc(t.title)}</b><p>${esc(t.text)}</p>${t.turn ? `<a href="#t${t.turn}" class="card-meta" data-jump="${t.turn}">Ver turno ${t.turn} ↓</a>` : ''}</div></li>`).join('')}</ul>`
        : '<p class="card-meta">No encontramos nada llamativo. ¡Buena partida!</p>'}
      <p class="card-meta">Son pistas automáticas a partir del log; tú decides si fueron errores o la mejor jugada posible.</p>
    </section>
    <section class="panel">
      <div class="panel-title"><h2>Turno por turno</h2>
        <label class="switch small-switch"><input type="checkbox" id="onlyMine"><span class="switch-ui"></span><span><b>Solo mis turnos</b></span></label></div>
      ${st.openingHand.length ? `<div class="opening"><b>Tu mano inicial:</b> ${st.openingHand.map(esc).join(', ')}</div>` : ''}
      <ol class="timeline">${st.turns.map(t => turnCard(t, meName)).join('')}</ol>
    </section>
    <details class="panel raw-log"><summary>Ver log original</summary><pre>${esc(m.log)}</pre></details>` : m.game === 'yugioh' ? '' : `
    <section class="panel"><h2 class="panel-h">Juegos</h2>
      <table class="mini-table"><thead><tr><th>Juego</th><th>Resultado</th><th>Turno</th><th>Premios tomados</th></tr></thead>
      <tbody>${m.games.map((g, i) => `<tr><td>${i + 1}</td><td><span class="res ${g.result}">${g.result === 'W' ? 'V' : g.result === 'L' ? 'D' : 'E'}</span> ${RES_TXT[g.result]}</td>
        <td>${g.first === true ? 'Fui 1.º' : g.first === false ? 'Fui 2.º' : '—'}</td><td>${g.prizes_me ?? '—'}</td></tr>`).join('')}</tbody></table></section>`}
    ${m.notes ? `<section class="panel"><h2 class="panel-h">Notas</h2><p>${esc(m.notes).replace(/\n/g, '<br>')}</p></section>` : ''}`;

  document.getElementById('delMatch').addEventListener('click', async () => {
    if (!confirm('¿Borrar esta partida? No se puede deshacer.')) return;
    await api(`/api/my-matches/${m.id}`, { method: 'DELETE' }); toast('Partida borrada'); go('#/partidas');
  });
  document.getElementById('onlyMine')?.addEventListener('change', e => {
    $app.querySelectorAll('.turn').forEach(li => { li.hidden = e.target.checked && !li.classList.contains('mine'); });
  });
  $app.querySelectorAll('[data-jump]').forEach(a => a.addEventListener('click', ev => {
    ev.preventDefault(); const el = document.getElementById(`t${a.dataset.jump}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' }); el?.classList.add('flash'); setTimeout(() => el?.classList.remove('flash'), 1400);
  }));
}

// Duelingbook: cartas que se vieron de cada jugador en el match (las del rival ayudan a preparar el side)
function dbCardsHTML(st, me) {
  if (!st.players.includes(me)) me = st.players[0];
  const opp = st.players.find(p => p !== me);
  const chips = p => [...cardsOf(st, p).entries()].sort((a, b) => b[1] - a[1]).slice(0, 24)
    .map(([c, n]) => `<span class="dbl-card">${esc(c)}${n > 1 ? ` <small>×${n}</small>` : ''}</span>`).join('') || '<span class="card-meta">Sin cartas registradas.</span>';
  return `<div class="dbl-cards"><div><h3>Lo que jugó tu rival</h3><div class="dbl-chips">${chips(opp)}</div></div>
    <div><h3>Lo que jugaste tú</h3><div class="dbl-chips">${chips(me)}</div></div></div>
    <p class="card-meta">Cartas activadas, invocadas o colocadas según el log, ordenadas por cuántas veces se usaron.</p>`;
}

function turnCard(t, me) {
  const mine = t.player === me;
  const lines = turnSummary(t);
  return `<li class="turn ${mine ? 'mine' : 'theirs'}" id="t${t.n}">
    <div class="turn-head"><span class="turn-n">T${t.n}</span><b>${mine ? 'Tu turno' : 'Rival'} ${t.number}</b>
      <span class="card-meta">${t.draws} carta(s) obtenidas${t.supporters.length ? '' : ' · sin Partidario'}</span>
      ${t.prizesTaken ? `<span class="prize-chip">+${t.prizesTaken} premio${t.prizesTaken > 1 ? 's' : ''}</span>` : ''}</div>
    ${lines.length ? `<ul class="turn-lines">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : ''}
    ${t.attacks.map(a => `<div class="atk">⚔️ <b>${esc(a.attacker)}</b> usó <b>${esc(a.attack)}</b> contra ${esc(a.target)} · <b>${a.damage}</b> de daño</div>`).join('')}
    ${t.kos.map(k => `<div class="ko">💥 ${k.owner === me ? 'Tu' : 'El'} ${esc(k.pokemon)}${k.owner === me ? '' : ' rival'} quedó fuera de combate${k.selfInflicted ? ' (por su propio efecto)' : ''}</div>`).join('')}
  </li>`;
}

// ---------- Administración ----------

async function viewAdmin(params) {
  if (!requireLogin()) return;
  if (!currentUser.is_admin) { $app.innerHTML = '<div class="empty">Solo los administradores pueden ver esta página.</div>'; return; }
  const tab = ['users', 'listings'].includes(params.get('tab')) ? params.get('tab') : 'summary';
  const { summary: s, users, listings } = await api('/api/admin/overview');
  const tabLink = (k, label) => `<a class="tab ${tab === k ? 'active' : ''}" href="#/admin${k === 'summary' ? '' : `?tab=${k}`}">${label}</a>`;
  const stat = (n, label) => `<div class="panel admin-stat"><b>${n}</b><span class="muted">${label}</span></div>`;
  const userStatus = u => [u.is_admin ? '<span class="badge admin">Admin</span>' : '',
    u.blocked ? '<span class="badge sold">Suspendida</span>' : '<span class="badge cond">Activa</span>'].join(' ');

  $app.innerHTML = `
    <div class="page-head"><div><h1>🛡 Administración</h1>
      <p class="muted">Gestiona cuentas y todas las publicaciones de Macai TCG.</p></div></div>
    <div class="panel">
      <div class="tabs">${tabLink('summary', 'Resumen')}${tabLink('users', `Usuarios (${s.users})`)}${tabLink('listings', `Publicaciones (${listings.length})`)}</div>
      <div id="admBody"></div>
    </div>
    <dialog id="userDlg" class="panel admin-dlg"></dialog>`;
  const $body = document.getElementById('admBody');

  if (tab === 'summary') {
    $body.innerHTML = `
      <div class="admin-stats">
        ${stat(s.users, 'cuentas')}${stat(s.admins, 'administradores')}${stat(s.blocked, 'suspendidas')}
        ${stat(s.listings_available, 'publicaciones disponibles')}${stat(s.listings_sold, 'vendidas')}
        ${stat(s.accessories, 'accesorios')}${stat(s.tournaments, 'torneos')}
      </div>
      <p class="card-meta">Como administrador puedes editar, marcar como vendida o borrar cualquier publicación, gestionar cualquier torneo,
        editar datos de las cuentas, nombrar administradores y suspender o borrar cuentas.</p>`;
  }

  if (tab === 'users') {
    $body.innerHTML = `
      <div class="field"><input id="uq" placeholder="Buscar por nombre, usuario, correo, teléfono o zona" autocomplete="off"></div>
      <div style="overflow-x:auto"><table class="mine">
        <thead><tr><th>Cuenta</th><th>Contacto</th><th>Publicaciones</th><th>Estado</th><th></th></tr></thead>
        <tbody id="uRows"></tbody></table></div>`;
    const paint = () => {
      const q = document.getElementById('uq').value.trim().toLowerCase();
      const rows = users.filter(u => !q || [u.display_name, u.username, u.email, u.contact, u.location].some(v => (v || '').toLowerCase().includes(q)));
      document.getElementById('uRows').innerHTML = rows.map(u => `
        <tr>
          <td><b>${esc(u.display_name)}</b> <a href="#/vendedor/${encodeURIComponent(u.username)}">@${esc(u.username)}</a>
            <div class="card-meta">Desde ${fmtDay(u.created_at)}${u.pokemon_id ? ` · ID Pokémon ${esc(u.pokemon_id)}` : ''}</div></td>
          <td>${esc(u.email)}<div class="card-meta">${esc(u.contact || '—')} · ${esc(u.location || '—')}</div></td>
          <td>${u.listings.available} disponibles<div class="card-meta">${u.listings.sold} vendidas</div></td>
          <td>${userStatus(u)}</td>
          <td class="actions">
            <button class="btn small" data-edit="${esc(u.id)}">Editar</button>
            ${String(u.id) === String(currentUser.id) ? '<span class="card-meta">(tú)</span>' : `
              <button class="btn small" data-admin="${esc(u.id)}">${u.is_admin ? 'Quitar admin' : 'Hacer admin'}</button>
              <button class="btn small" data-block="${esc(u.id)}">${u.blocked ? 'Reactivar' : 'Suspender'}</button>
              <button class="btn small danger" data-deluser="${esc(u.id)}">Borrar</button>`}
          </td>
        </tr>`).join('') || '<tr><td colspan="5" class="muted">Sin resultados.</td></tr>';
      labelTables($body);
    };
    document.getElementById('uq').addEventListener('input', paint);
    paint();

    const find = id => users.find(u => String(u.id) === String(id));
    const save = async (u, body, msg) => { await api(`/api/admin/users/${u.id}`, { method: 'PUT', body }); toast(msg); viewAdmin(params); };
    $body.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b) return;
      try {
        if (b.dataset.admin) {
          const u = find(b.dataset.admin);
          if (!confirm(u.is_admin ? `¿Quitar el rol de administrador a @${u.username}?` : `¿Hacer administrador a @${u.username}? Podrá gestionar todo el sitio.`)) return;
          await save(u, { is_admin: !u.is_admin }, u.is_admin ? 'Ya no es administrador' : 'Ahora es administrador');
        } else if (b.dataset.block) {
          const u = find(b.dataset.block);
          if (!u.blocked && !confirm(`¿Suspender a @${u.username}? No podrá entrar y sus publicaciones dejarán de verse en el catálogo.`)) return;
          await save(u, { blocked: !u.blocked }, u.blocked ? 'Cuenta reactivada' : 'Cuenta suspendida');
        } else if (b.dataset.deluser) {
          const u = find(b.dataset.deluser);
          if (!confirm(`¿Borrar la cuenta de @${u.username} y sus ${u.listings.available + u.listings.sold} publicaciones con fotos? No se puede deshacer.`)) return;
          await api(`/api/admin/users/${u.id}`, { method: 'DELETE' });
          toast('Cuenta borrada'); viewAdmin(params);
        } else if (b.dataset.edit) {
          openUserDialog(find(b.dataset.edit));
        }
      } catch (err) { toast(err.message); }
    });

    function openUserDialog(u) {
      const dlg = document.getElementById('userDlg');
      dlg.innerHTML = `
        <h2>Editar @${esc(u.username)}</h2>
        <form id="uf" method="dialog">
          ${profileFields(u)}
          <p class="card-meta">Correo: ${esc(u.email)} (no editable)</p>
          <p class="error" id="ufErr"></p>
          <div class="t-actions"><button class="btn primary" type="submit">Guardar</button><button class="btn" type="button" id="ufCancel">Cancelar</button></div>
        </form>`;
      dlg.showModal();
      document.getElementById('ufCancel').onclick = () => dlg.close();
      document.getElementById('uf').addEventListener('submit', async e => {
        e.preventDefault();
        try {
          await api(`/api/admin/users/${u.id}`, { method: 'PUT', body: formData(e.target) });
          dlg.close(); toast('Datos guardados'); viewAdmin(params);
        } catch (err) { document.getElementById('ufErr').textContent = err.message; }
      });
    }
  }

  if (tab === 'listings') {
    $body.innerHTML = `
      <div class="row">
        <div class="field"><input id="lq" placeholder="Buscar por carta, expansión, código o vendedor" autocomplete="off"></div>
        <div class="field"><select id="ls">
          <option value="">Todas</option><option value="available">Disponibles</option><option value="sold">Vendidas</option>
          <option value="blocked">De cuentas suspendidas</option></select></div>
      </div>
      <div style="overflow-x:auto"><table class="mine">
        <thead><tr><th></th><th>Publicación</th><th>Vendedor</th><th>Precio</th><th>Cant.</th><th>Estado</th><th></th></tr></thead>
        <tbody id="lRows"></tbody></table></div>
      ${listings.length >= 200 ? '<p class="card-meta">Se muestran las 200 publicaciones más recientes.</p>' : ''}`;
    const paint = () => {
      const q = document.getElementById('lq').value.trim().toLowerCase();
      const st = document.getElementById('ls').value;
      const rows = listings.filter(l => (!q || [l.card_name, l.set_name, l.card_code, l.username, l.display_name].some(v => (v || '').toLowerCase().includes(q)))
        && (!st || (st === 'blocked' ? l.seller_blocked : l.status === st)));
      document.getElementById('lRows').innerHTML = rows.map(l => `
        <tr>
          <td>${coverImg(l) ? `<img ${imgAttrs(coverImg(l), 60)} alt="" loading="lazy" decoding="async">` : ''}</td>
          <td><a href="#/carta/${l.id}">${esc(l.card_name)}</a>
            <div class="card-meta">${isAcc(l) ? esc(ACC_CATEGORIES[l.category]?.label || 'Accesorio') : `<span class="badge ${l.game}">${GAME_LABEL[l.game] || ''}</span> ${esc([l.set_name, l.card_code].filter(Boolean).join(' · '))}`}</div></td>
          <td><a href="#/vendedor/${encodeURIComponent(l.username || '')}">@${esc(l.username)}</a>${l.seller_blocked ? ' <span class="badge sold">Suspendida</span>' : ''}</td>
          <td class="price">${money(l.price)}</td>
          <td>${l.quantity}</td>
          <td>${l.status === 'sold' ? '<span class="badge sold">Vendida</span>' : '<span class="badge cond">Disponible</span>'}</td>
          <td class="actions">
            <a class="btn small" href="#/editar/${l.id}">Editar</a>
            <button class="btn small" data-toggle="${l.id}">${l.status === 'sold' ? 'Reactivar' : 'Marcar vendida'}</button>
            <button class="btn small danger" data-del="${l.id}">Borrar</button>
          </td>
        </tr>`).join('') || '<tr><td colspan="7" class="muted">Sin resultados.</td></tr>';
      labelTables($body);
    };
    document.getElementById('lq').addEventListener('input', paint);
    document.getElementById('ls').addEventListener('change', paint);
    paint();
    $body.addEventListener('click', async e => {
      const b = e.target.closest('button'); if (!b) return;
      const l = listings.find(x => String(x.id) === (b.dataset.toggle || b.dataset.del));
      if (!l) return;
      try {
        if (b.dataset.del) {
          if (!confirm(`¿Borrar "${l.card_name}" de @${l.username}? No se puede deshacer.`)) return;
          await api(`/api/listings/${l.id}`, { method: 'DELETE' });
          toast('Publicación borrada');
        } else {
          await api(`/api/listings/${l.id}/status`, { method: 'PATCH', body: { status: l.status === 'sold' ? 'available' : 'sold' } });
          toast('Publicación actualizada');
        }
        viewAdmin(params);
      } catch (err) { toast(err.message); }
    });
  }
}

function requireLogin() {
  if (currentUser) return true;
  toast('Inicia sesión para continuar'); go('#/login'); return false;
}

// Utilidades que reciben los módulos de cada sección (public/feat/*.js, se cargan al abrir la página)
const featCtx = () => ({ $app, api, esc, money, usd, go, toast, user: () => currentUser, requireLogin, safeImg, fmtDay, fmtShort, pct,
  compNav, torneosNav, mercadoNav, lineChart, cardTile, ygoFace, collection, banBadge, labelTables, deckFromIds, trendBadge, GAME_LABEL, CONDITIONS,
  champListHTML, mountYgoListTools, openLightbox: (...a) => openLightbox(...a) });

// Crea un deck de Yu-Gi-Oh! a partir de códigos de carta ({ id, qty, section }) con los datos de YGOPRODeck
async function deckFromIds(name, list) {
  const { byId } = await api('/api/decks/ygo-resolve', { method: 'POST', body: { ids: list.map(x => x.id) } });
  const cards = list.map(x => {
    const r = byId[x.id];
    return r ? { ref_id: r.ref_id, name: r.card_name, category: r.category, frame: r.frame, image: r.image_small, image_large: r.image_url,
      section: r.category === 'extra' && x.section === 'main' ? 'extra' : x.section, qty: x.qty, price_usd: r.market_price || 0 } : null;
  }).filter(Boolean);
  if (!cards.length) throw new Error('No se pudieron leer las cartas ahora. Intenta en un momento.');
  return (await api('/api/decks', { method: 'POST', body: { name: name.slice(0, 60), game: 'yugioh', description: '', is_public: false, cards } })).deck;
}

// ---------- Router ----------

let lastPath = null;
const MERCADO_PATHS = ['/', '/accesorios', '/busco'];
async function router() {
  const [path, query = ''] = location.hash.slice(1).split('?');
  const parts = (path || '/').split('/').filter(Boolean);
  const params = new URLSearchParams(query);
  // Si solo cambian los filtros (misma página), se conserva la posición; si es otra página, se sube al inicio
  const samePage = lastPath === (path || '/');
  const keepY = samePage ? window.scrollY : 0;
  // Cambio entre pestañas de Mercado (Cartas / Accesorios / Se busca): sin subir al inicio ni esqueleto;
  // la barra se queda en el mismo lugar de la pantalla y el contenido de abajo se reemplaza con un fundido
  const oldBar = !samePage && MERCADO_PATHS.includes(lastPath) && MERCADO_PATHS.includes(path || '/') ? document.querySelector('.sec-mercado') : null;
  const barY = oldBar ? Math.max(oldBar.getBoundingClientRect().top, document.querySelector('.topbar')?.getBoundingClientRect().bottom || 0) : 0;
  lastPath = path || '/';
  if (oldBar) $app.classList.add('tab-leaving');
  else if (!samePage) { window.scrollTo(0, 0); showLoading(); }
  markActiveNav();
  refreshMatchBanner();
  refreshBell();
  try {
    await route(parts, params);
    if (samePage) requestAnimationFrame(() => window.scrollTo(0, keepY));
    if (oldBar) {
      const bar = document.querySelector('.sec-mercado');
      // 'instant': el desplazamiento suave de la página haría que la barra se moviera
      window.scrollTo({ top: bar ? Math.max(0, window.scrollY + bar.getBoundingClientRect().top - barY) : 0, behavior: 'instant' });
      $app.classList.remove('tab-leaving'); $app.classList.add('tab-in');
      setTimeout(() => $app.classList.remove('tab-in'), 400);
    }
  } catch (err) {
    $app.classList.remove('tab-leaving');
    $app.innerHTML = `<div class="empty">${esc(err.message)} <br><a href="#/">Ir al catálogo</a></div>`;
  }
}

// Mientras carga una página nueva: esqueleto animado (si tarda más de un instante)
let loadingTimer;
function showLoading() {
  clearTimeout(loadingTimer);
  const before = $app.innerHTML;
  loadingTimer = setTimeout(() => {
    if ($app.innerHTML !== before) return;    // ya se pintó la página nueva
    $app.innerHTML = `<div class="skeleton-page" aria-label="Cargando">
      <div class="sk sk-title"></div><div class="sk sk-line"></div>
      <div class="sk-grid">${'<div class="sk sk-card"></div>'.repeat(8)}</div></div>`;
  }, 180);
}

async function route(parts, params) {
  document.body.classList.remove('ygo-theme');   // compNav() la vuelve a poner en las páginas de Yu-Gi-Oh!
  {
    switch (parts[0]) {
      case undefined: return await viewCatalog(params);
      case 'carta': return await viewListing(parts[1]);
      case 'vendedor': return await viewSeller(decodeURIComponent(parts[1] || ''));
      case 'registro': return viewRegister();
      case 'login': return viewLogin();
      case 'mis-cartas': return await viewMine(params);
      case 'vender': return await viewListingForm(null, 'card', params);
      case 'vender-accesorio': return await viewListingForm(null, 'accessory');
      case 'accesorios': return await viewAccessories(params);
      case 'editar': return await viewListingForm(parts[1]);
      case 'perfil': return viewProfile();
      case 'torneos': return parts[1] === 'nuevo' ? viewTournamentForm() : parts[1] === 'importar' ? viewTdfImport() : await viewTournaments();
      case 'torneo':
        // Enlace de organizador (#/torneo/<id>?llave=…): guarda la llave en este navegador y la quita de la barra
        if (params.get('llave')) { tKeys.set(parts[1], params.get('llave')); history.replaceState(null, '', `#/torneo/${parts[1]}`); }
        return parts[2] === 'reloj' ? await viewTournamentClock(parts[1]) : await viewTournament(parts[1]);
      case 'admin': return await viewAdmin(params);
      case 'busco': { const r = await viewWanted({ $app, api, esc, toast, go, user: () => currentUser, requireLogin, safeImg, money, GAME_LABEL, CONDITIONS, SEARCH_HINT, mercadoNav }, params, parts[1]);
        if (parts[1] === 'nueva') prefillLookup(params);
        return r; }
      case 'ranking': return await (await import('./feat/players.js')).viewRanking(featCtx(), params);
      case 'coleccion':
        if (parts[1] === 'armar') return await (await import('./feat/ygo-build.js')).viewBuildable(featCtx(), params);
        return await (await import('./feat/collection.js')).viewCollection(featCtx(), params);
      case 'herramientas': return (await import('./feat/collection.js')).viewProbCalc(featCtx());
      case 'yugioh': {
        const m = await import('./feat/ygo.js');
        if (parts[1] === 'carta') return await m.viewYgoCard(featCtx(), parts[2]);
        if (parts[1] === 'cartas') return await (await import('./feat/ygo-db.js')).viewCardDb(featCtx(), params);
        // La banlist vigente vive en la base de datos (filtro Banlist); aquí, su historial y las cartas en riesgo
        if (parts[1] === 'banlist') return await (await import('./feat/ygo-ban.js')).viewBanHistory(featCtx(), params);
        if (parts[1] === 'revelaciones') return await (await import('./feat/ygo-reveals.js')).viewReveals(featCtx(), params);
        if (parts[1] === 'sets') return parts[2] ? await m.viewSet(featCtx(), parts[2]) : await m.viewSets(featCtx(), params);
        if (parts[1] === 'decks') return await (await import('./feat/ygo-decks.js')).viewYgoDecks(featCtx(), params);
        break;
      }
      case 'pokemon': {
        // Calendario de sets de Pokémon y la página de cada set
        const m = await import('./feat/pkm-sets.js');
        if (parts[1] === 'sets') return parts[2] ? await m.viewPkmSet(featCtx(), parts[2]) : await m.viewPkmSets(featCtx(), params);
        break;
      }
      case 'liga': return await viewLeague({ $app, api, esc, toast, go, user: () => currentUser, compressImage, deckSuggestions, deckToText }, parts[1]);
      case 'competitivo':
        if (parts[1] === 'oficiales' || parts[1] === 'online') return await viewCompEvents(parts[1], params);
        if (parts[1] === 'yugioh') {
          if (parts[2] === 'eventos') return await (await import('./feat/community.js')).viewYgoEventsCalendar(featCtx(), params);
        if (parts[2] === 'deck') return await (await import('./feat/ygo-arch.js')).viewArchetype(featCtx(), decodeURIComponent(parts.slice(3).join('/')), params);
          if (parts[2] === 'cartas') return await (await import('./feat/ygo-cards.js')).viewTopCards(featCtx(), params);
          if (parts[2] === 'economicos') return await (await import('./feat/ygo-budget.js')).viewBudgetRanking(featCtx(), params);
          // La tier list junta la ladder de Omega y los torneos oficiales (los enlaces viejos ?fuente=ladder|torneos ordenan el ranking)
          if (!parts[2]) return await (await import('./feat/ygo-arch.js')).viewTierList(featCtx(), params);
          if (parts[2] === 'explorador') return await (await import('./feat/ygo-explore.js')).viewExplorer(featCtx(), params);
          if (parts[2] === 'ocg') return await (await import('./feat/ygo-arch.js')).viewOcg(featCtx());
          return parts[2] === 'torneos' ? await viewYgoEvents(params) : parts[2] === 'enfrentamientos' ? await viewYgoMatchups() : go('#/competitivo/yugioh');
        }
        // Tier list de Pokémon (oficiales + online) y ficha de cada deck
        if (parts[1] === 'deck') return await (await import('./feat/pkm-arch.js')).viewPkmDeck(featCtx(), decodeURIComponent(parts.slice(2).join('/')));
        if (parts[1] === 'enfrentamientos') return await viewMatchups(params);
        if (parts[1] === 'cartas') return await viewCardUsage(params);
        if (parts[1] === 'proximos') return await viewUpcoming();
        return await (await import('./feat/pkm-arch.js')).viewPkmTierList(featCtx(), params);
      case 'partidas':
        if (parts[1] === 'nueva') return await viewMatchForm(params);
        if (parts[1] && parts[2] === 'editar') return await viewMatchForm(params, parts[1]);
        if (parts[1]) return await viewMatch(parts[1]);
        return await viewMatches(params);
      case 'decks':
        if (parts[1] === 'nuevo') return await viewDeckEditor(null, params.get('juego') === 'yugioh' ? 'yugioh' : 'pokemon');
        if (parts[1] === 'comunidad') return await (await import('./feat/community.js')).viewCommunityDecks(featCtx(), params);
        if (parts[1] && parts[2] === 'editar') return await viewDeckEditor(parts[1]);
        if (parts[1]) return await viewDeck(parts[1]);
        return await viewDecks();
      default: $app.innerHTML = '<div class="empty">Página no encontrada. <a href="#/">Ir al catálogo</a></div>';
    }
  }
}

// ---------- App instalable (PWA) ----------
// Service worker: guarda el front para abrir más rápido y muestra un aviso si no hay conexión.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
// "Instalar app": Chrome/Android avisa con beforeinstallprompt; se ofrece una vez (si dices "Ahora no", vuelve en 14 días)
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let installEvent = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvent = e;
  if (isStandalone() || Date.now() < Number(localStorage.getItem('installSnooze') || 0)) return;
  setTimeout(showInstallBanner, 4000);
});
window.addEventListener('appinstalled', () => { installEvent = null; document.querySelector('.install-banner')?.remove(); toast('¡Macai TCG quedó instalada!'); });
function showInstallBanner() {
  if (!installEvent || document.querySelector('.install-banner')) return;
  const el = document.createElement('div');
  el.className = 'install-banner'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Instalar la app');
  el.innerHTML = `<img src="/img/icon-192.png" alt="" width="44" height="44">
    <div><b>Instala Macai TCG</b><span>Ábrela desde tu pantalla de inicio, a pantalla completa.</span></div>
    <button type="button" class="btn primary small" data-install>Instalar</button>
    <button type="button" class="install-close" data-later aria-label="Ahora no">✕</button>`;
  el.querySelector('[data-install]').addEventListener('click', async () => {
    el.remove();
    installEvent.prompt();
    const { outcome } = await installEvent.userChoice.catch(() => ({}));
    if (outcome !== 'accepted') localStorage.setItem('installSnooze', String(Date.now() + 14 * 86400e3));
    installEvent = null;
  });
  el.querySelector('[data-later]').addEventListener('click', () => { localStorage.setItem('installSnooze', String(Date.now() + 14 * 86400e3)); el.remove(); });
  document.body.appendChild(el);
}

(async () => {
  sessionStorage.removeItem('appRetry');   // la app cargó: se permite otro reintento si algún día falla
  ({ user: currentUser } = await api('/api/auth/me'));
  installCardPreview({ api, esc, go, money });
  renderNav();
  window.addEventListener('hashchange', router);
  router();
})();
