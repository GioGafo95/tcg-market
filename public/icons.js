// Íconos de línea al estilo grabado (tema "grimorio"): trazo fino, puntas redondeadas, heredan el color del texto.
// Sustituyen a los emojis de la interfaz: installIconReplacer() cambia cada emoji conocido por su ícono SVG al
// mostrarse en pantalla (no toca campos de texto), así las pantallas nuevas también quedan con el tema.

const P = {
  card: '<rect x="5.5" y="3" width="13" height="18" rx="1.5"/><rect x="7.8" y="5.3" width="8.4" height="13.4" rx=".6"/><path d="M12 8.6l1.6 3.4L12 15.4 10.4 12z"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5.5a2.5 2.5 0 0 0 2.6 3.6M16 6h2.5a2.5 2.5 0 0 1-2.6 3.6"/><path d="M12 13v3.5M9 20h6M10 16.5h4l.6 3.5H9.4z"/>',
  check: '<path d="M5 12.5l4.2 4.2L19 7"/>',
  swords: '<path d="M4 4l9.5 9.5M20 4l-9.5 9.5"/><path d="M4 4h3.2L14 10.8M20 4h-3.2L10 10.8"/><path d="M11.5 15.5l-3 3M12.5 15.5l3 3M7 17l2.2 2.2M17 17l-2.2 2.2"/><circle cx="6.3" cy="19.7" r="1"/><circle cx="17.7" cy="19.7" r="1"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 3.8 5.3 3.8 8.5S14.6 18.1 12 20.5M12 3.5C9.4 5.9 8.2 8.8 8.2 12s1.2 6.1 3.8 8.5"/>',
  satchel: '<path d="M5 9.5h14l-1 10.5H6z"/><path d="M9 9.5V7a3 3 0 0 1 6 0v2.5"/><path d="M5 13h14M11 13v2h2v-2"/>',
  pin: '<path d="M12 21s6-6.1 6-11a6 6 0 0 0-12 0c0 4.9 6 11 6 11z"/><circle cx="12" cy="10" r="2.2"/>',
  people: '<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19.5c.6-3.3 2.8-5 5.5-5s4.9 1.7 5.5 5"/><circle cx="16.5" cy="9.5" r="2.4"/><path d="M15.5 14.6c2.5-.3 4.4 1.2 5 4.4"/>',
  scroll: '<path d="M7 4h11a2 2 0 0 1 0 4h-2v10a2.5 2.5 0 0 1-2.5 2.5H6.5A2.5 2.5 0 0 1 4 18v-.5h9.5V6A2 2 0 0 0 11.5 4"/><path d="M9.5 9h4M9.5 12h4M9.5 15h4"/>',
  tower: '<path d="M6 21V9l-1.5-2V4h3v1.5h2V4h5v1.5h2V4h3v3L18 9v12z"/><path d="M10 21v-4a2 2 0 0 1 4 0v4M11 11h2"/>',
  sparkle: '<path d="M12 3c.8 4.6 2.4 6.2 7 7-4.6.8-6.2 2.4-7 7-.8-4.6-2.4-6.2-7-7 4.6-.8 6.2-2.4 7-7z"/><path d="M19 16.5c.3 1.4.8 1.9 2.2 2.2-1.4.3-1.9.8-2.2 2.2-.3-1.4-.8-1.9-2.2-2.2 1.4-.3 1.9-.8 2.2-2.2z"/>',
  books: '<path d="M4 19.5h16M5.5 19.5V6h3v13.5M8.5 19.5V4.5h3.5v15"/><path d="M13.5 8.2l3-1 3.6 11.8-3 .9z"/>',
  quill: '<path d="M20 4c-6 .5-10.5 4.6-12.4 11.4L6.5 20"/><path d="M20 4c-.4 6-4.5 10-10.8 11.2M13.5 8.5l-3 3"/><path d="M4 20h7"/>',
  camera: '<path d="M4 8.5h3.2L8.8 6h6.4l1.6 2.5H20v10.5H4z"/><circle cx="12" cy="13.5" r="3.4"/>',
  shield: '<path d="M12 3l7.5 3v5.5c0 4.4-3.1 8-7.5 9.5-4.4-1.5-7.5-5.1-7.5-9.5V6z"/><path d="M12 6.5v11M7.5 10.5h9"/>',
  calendar: '<rect x="4" y="5.5" width="16" height="15" rx="1.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4M8 13.5h2M14 13.5h2M8 17h2"/>',
  upload: '<path d="M12 16V4.5M7.5 9L12 4.5 16.5 9"/><path d="M4.5 15v4.5h15V15"/>',
  chart: '<path d="M4 20h16M6.5 20v-6M11 20V9.5M15.5 20V12.5M20 20V6"/><path d="M5 11l5.5-4.5 4 3L20 4.5"/>',
  tag: '<path d="M4 12.2V4h8.2L20 11.8 11.8 20z"/><circle cx="8.3" cy="8.3" r="1.5"/>',
  play: '<path d="M8 5.5v13l10-6.5z"/>',
  bolt: '<path d="M13 3L5.5 13.5H11L10 21l8-11h-5.6z"/>',
  lamp: '<path d="M6 15.5h10.5c1.6 0 3-1.2 3.3-2.8l.2-1.2H4.2c0 2.2.8 4 1.8 4z"/><path d="M8 18.5h6M11 15.5v3M10 11.5c0-2 1-3 1-5 1 1.4 2.2 2.6 2.2 5"/>',
  box: '<path d="M4 8l8-4 8 4v8.5l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8.5"/>',
  mat: '<rect x="3" y="6" width="18" height="12" rx="1.5"/><rect x="6" y="8.5" width="3.5" height="5" rx=".5"/><rect x="14.5" y="10.5" width="3.5" height="5" rx=".5"/><path d="M11.2 12h1.6"/>',
  book: '<path d="M5 4.5h10.5A2.5 2.5 0 0 1 18 7v13H7.5A2.5 2.5 0 0 1 5 17.5z"/><path d="M5 17.5A2.5 2.5 0 0 1 7.5 15H18M9 8h5"/>',
  gem: '<path d="M7 4h10l3.5 5L12 20.5 3.5 9z"/><path d="M3.5 9h17M9.5 4L8 9l4 11.5L16 9l-1.5-5"/>',
  die: '<rect x="4.5" y="4.5" width="15" height="15" rx="2.5"/><circle cx="9" cy="9" r=".9" fill="currentColor"/><circle cx="15" cy="15" r=".9" fill="currentColor"/><circle cx="12" cy="12" r=".9" fill="currentColor"/><circle cx="15" cy="9" r=".9" fill="currentColor"/><circle cx="9" cy="15" r=".9" fill="currentColor"/>',
  chest: '<path d="M4 10.5h16V20H4z"/><path d="M4 10.5C4 6.9 7.6 4.5 12 4.5s8 2.4 8 6"/><path d="M4 13.5h16M10.5 12v4h3v-4"/>',
  phone: '<path d="M6.5 3.5h3l1.5 4.5-2 1.5a10.5 10.5 0 0 0 5.5 5.5l1.5-2 4.5 1.5v3a2 2 0 0 1-2.2 2A16 16 0 0 1 4.5 5.7a2 2 0 0 1 2-2.2z"/>',
  bubble: '<path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5z"/><path d="M8 9h8M8 12h5"/>',
  user: '<circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c.8-4 3.5-6 7-6s6.2 2 7 6"/>',
  door: '<path d="M6 21V4.5h9V21M4 21h16"/><path d="M15 6.5l3 1.5v11.5l-3 1.5"/><circle cx="12.5" cy="13" r=".8" fill="currentColor"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
  flame: '<path d="M12 21c3.6 0 6-2.4 6-5.6 0-3.6-2.8-5.6-3.6-9.4-1.8 1.4-2.4 3.2-2.4 4.8-1.4-.8-2-2.2-2-3.6C7.6 9 6 11.6 6 15.4 6 18.6 8.4 21 12 21z"/><path d="M12 21c-1.5 0-2.6-1.1-2.6-2.6 0-1.8 1.6-2.6 2.6-4.4 1 1.8 2.6 2.6 2.6 4.4 0 1.5-1.1 2.6-2.6 2.6z"/>',
  skull: '<path d="M5.5 11a6.5 6.5 0 0 1 13 0c0 2-1 3.2-2 4v3h-9v-3c-1-.8-2-2-2-4z"/><circle cx="9.3" cy="11.3" r="1.6"/><circle cx="14.7" cy="11.3" r="1.6"/><path d="M12 13.5l-.8 1.6h1.6zM10 18v2.5M12 18v2.5M14 18v2.5"/>',
  hands: '<path d="M3 12l4-4 3 1.5 2.5-1.5L17 8l4 4"/><path d="M7 8l-2 9 3 2.5M17 8l2 9-3 2.5"/><path d="M8.5 13.5l2 2a1.5 1.5 0 0 0 2 0l3-3"/>',
  crown: '<path d="M4 17.5L3 7.5l5 4 4-6.5 4 6.5 5-4-1 10z"/><path d="M4.5 20.5h15"/><circle cx="12" cy="13.5" r="1.2"/>',
  pause: '<path d="M8.5 5v14M15.5 5v14"/>',
  bell: '<path d="M6.5 16.5v-5.5a5.5 5.5 0 0 1 11 0v5.5l1.5 2H5z"/><path d="M10 20.5a2 2 0 0 0 4 0M12 3.5v2"/>',
  'bell-off': '<path d="M6.5 16.5v-5.5a5.5 5.5 0 0 1 9-4.2M17.5 11v5.5l1.5 2H5M10 20.5a2 2 0 0 0 4 0M4 4l16 16"/>',
  hourglass: '<path d="M6.5 3.5h11M6.5 20.5h11"/><path d="M8 3.5c0 4.5 4 5.5 4 8.5s-4 4-4 8.5M16 3.5c0 4.5-4 5.5-4 8.5s4 4 4 8.5"/><path d="M9.5 18.5c1-1.4 1.8-1.8 2.5-1.8s1.5.4 2.5 1.8z" fill="currentColor"/>',
  screen: '<rect x="3.5" y="4.5" width="17" height="11.5" rx="1.2"/><path d="M9 20h6M12 16v4"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/><circle cx="12" cy="12" r="6.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  lock: '<rect x="5.5" y="10.5" width="13" height="10" rx="1.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5M12 14.5v2"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"/>',
  orb: '<circle cx="12" cy="10" r="6.5"/><path d="M8 19.5h8l-1.5-3h-5z"/><path d="M9 8.5a3.5 3.5 0 0 1 3-2.4"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.8"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/>',
  warning: '<path d="M12 4l9 15.5H3z"/><path d="M12 10v4.5M12 17v.3"/>',
  forbid: '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
  'arrow-out': '<path d="M8 16L17 7M10 7h7v7"/>',
  medal: '<path d="M8 3.5l4 6 4-6M6 3.5h4M14 3.5h4"/><circle cx="12" cy="15" r="5"/><path d="M12 12.3l.9 1.8 2 .3-1.4 1.4.3 2-1.8-.9-1.8.9.3-2-1.4-1.4 2-.3z"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3.4"/><circle cx="12" cy="12" r="1.1" fill="currentColor"/>',
  burst: '<path d="M12 3l1.6 5.4L19 6l-2.4 5.4L21 13l-5.4 1.6L17 20l-5-3-5 3 1.4-5.4L3 13l4.4-1.6L5 6l5.4 2.4z"/>',
  octopus: '<path d="M7 11a5 5 0 0 1 10 0c0 1.6-.6 2.8-1.6 3.6"/><path d="M8.6 14.6C7.6 13.8 7 12.6 7 11"/><path d="M8.6 14.6c-1 2-3 2.4-4.6 1.6 1.4-.2 2-1 2-2M10.5 15.5c-.3 2.4-1.6 4-3.5 4.5 1-1 1.2-2 1-3M13.5 15.5c.3 2.4 1.6 4 3.5 4.5-1-1-1.2-2-1-3M15.4 14.6c1 2 3 2.4 4.6 1.6-1.4-.2-2-1-2-2"/><circle cx="10" cy="10.5" r=".9" fill="currentColor"/><circle cx="14" cy="10.5" r=".9" fill="currentColor"/>',
  sliders: '<path d="M4 6.5h9M17 6.5h3M4 12h3M11 12h9M4 17.5h11M19 17.5h1"/><circle cx="15" cy="6.5" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17.5" r="2"/>',
  puzzle: '<path d="M5 8h3.5a2 2 0 1 1 4 0H16v3.5a2 2 0 1 1 0 4V19H5v-3.5a2 2 0 1 0 0-4z"/>',
  cart: '<path d="M3.5 5h2.2l2 10h10l2-7H7"/><circle cx="9.5" cy="19" r="1.3"/><circle cx="16.5" cy="19" r="1.3"/>',
  image: '<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4.5 3.5 3 3-2.5L20 17"/>',
  coin: '<circle cx="12" cy="12" r="8.5"/><path d="M14.8 9.2c-.5-.9-1.5-1.4-2.8-1.4-1.6 0-2.8.8-2.8 2.1 0 3 5.6 1.5 5.6 4.3 0 1.3-1.2 2.1-2.8 2.1-1.4 0-2.4-.6-2.9-1.5M12 6v1.8M12 16.3V18"/>',
  download: '<path d="M12 4.5V16M7.5 11.5L12 16l4.5-4.5"/><path d="M4.5 15v4.5h15V15"/>',
  refresh: '<path d="M19.5 9A8 8 0 0 0 5 7.5M4.5 15A8 8 0 0 0 19 16.5"/><path d="M19.5 4v5h-5M4.5 20v-5h5"/>',
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/>',
  trash: '<path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 10.5v6M14 10.5v6"/>',
  alarm: '<circle cx="12" cy="13" r="7"/><path d="M12 9.5V13l2.5 2M4.5 5.5l3-2M19.5 5.5l-3-2"/>',
};

// Emoji → ícono (con y sin el selector de variación U+FE0F)
const MAP = {
  '🃏': 'card', '🏆': 'trophy', '✔': 'check', '✅': 'check', '⚔': 'swords', '🌐': 'globe', '🎒': 'satchel',
  '📍': 'pin', '👥': 'people', '📋': 'scroll', '🏟': 'tower', '✨': 'sparkle', '📚': 'books', '📝': 'quill',
  '✏': 'quill', '📷': 'camera', '🛡': 'shield', '📅': 'calendar', '⬆': 'upload', '📊': 'chart', '🏷': 'tag',
  '▶': 'play', '⚡': 'bolt', '💡': 'lamp', '📦': 'box', '🟪': 'mat', '📒': 'book', '💎': 'gem', '🎲': 'die',
  '🗃': 'chest', '📞': 'phone', '💬': 'bubble', '👤': 'user', '🚪': 'door', '🔍': 'search', '🔥': 'flame',
  '💀': 'skull', '🤝': 'hands', '👑': 'crown', '⏸': 'pause', '🔔': 'bell', '🔕': 'bell-off', '⏱': 'hourglass',
  '⏰': 'alarm', '🖥': 'screen', '⛶': 'expand', '🛠': 'gear', '🔧': 'gear', '⚙': 'gear', '➕': 'plus', '🔒': 'lock',
  '🔗': 'link', '🔮': 'orb', '💪': 'flame', '🎯': 'target', '⚠': 'warning', '⛔': 'forbid', '↗': 'arrow-out',
  '🏅': 'medal', '🧩': 'puzzle', '🛒': 'cart', '🖼': 'image', '💵': 'coin', '💰': 'coin', '📥': 'download', '💾': 'download',
  '📤': 'upload', '🔄': 'refresh', '⭐': 'star', '🗑': 'trash', '🗺': 'pin', '📆': 'calendar', '🗓': 'calendar', '🔎': 'search',
  '📈': 'chart', '🚫': 'forbid', '🎴': 'card', '🎉': 'sparkle', '🚀': 'bolt', '🧱': 'box', '📄': 'scroll', '🧠': 'eye', '💥': 'burst', '🐙': 'octopus', '🐉': 'octopus',
};

export function iconSVG(name, cls = '') {
  const body = P[name];
  if (!body) return '';
  return `<svg class="ic ic-${name}${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

const keys = Object.keys(MAP).sort((a, b) => b.length - a.length).map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
const RE = new RegExp(`(?:${keys.join('|')})\\uFE0F?`, 'gu');
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'TITLE', 'svg', 'SVG', 'CODE', 'PRE']);

function replaceIn(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(n) {
      const p = n.parentElement;
      if (!p || SKIP.has(p.tagName) || p.closest('[contenteditable], .no-icons, svg')) return NodeFilter.FILTER_REJECT;
      RE.lastIndex = 0;
      return RE.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    },
  });
  // En <option> no se puede dibujar SVG: ahí el emoji simplemente se quita
  const opts = root.nodeType === 1 && (root.tagName === 'OPTION' ? [root] : root.querySelectorAll?.('option')) || [];
  for (const o of opts) { RE.lastIndex = 0; if (RE.test(o.textContent)) o.textContent = o.textContent.replace(RE, '').replace(/\s{2,}/g, ' ').trim(); }
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const html = node.nodeValue.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]))
      .replace(RE, m => iconSVG(MAP[m.replace('️', '')]) || m);
    const tpl = document.createElement('template');
    tpl.innerHTML = html;
    node.replaceWith(tpl.content);
  }
}

// Cambia los emojis por íconos ahora y cada vez que la página pinte algo nuevo
export function installIconReplacer(root = document.body) {
  replaceIn(root);
  new MutationObserver(muts => {
    for (const m of muts) {
      if (m.type === 'characterData') { if (m.target.parentElement) replaceIn(m.target.parentElement); continue; }
      for (const n of m.addedNodes) {
        if (n.nodeType === 1) replaceIn(n);
        else if (n.nodeType === 3 && n.parentElement) replaceIn(n.parentElement);
      }
    }
  }).observe(root, { childList: true, subtree: true, characterData: true });
}
