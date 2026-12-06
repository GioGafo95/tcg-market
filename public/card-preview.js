// Vista previa de cartas de Yu-Gi-Oh!: cualquier elemento con data-ygo="<código>" muestra la carta (imagen, tipo,
// ATK/DEF, texto, estado en la banlist y precio) al pasar el cursor; en el celular, con un toque largo.
// Los elementos con data-ygo-link además abren la ficha de la carta al tocarlos.
const cache = new Map();
const BAN = { 0: ['ban0', 'Prohibida'], 1: ['ban1', 'Limitada'], 2: ['ban2', 'Semilimitada'] };

export function banBadge(limit, short = false) {
  const b = BAN[limit];
  return b ? `<span class="ban-badge ${b[0]}" title="${b[1]} en la banlist TCG">${short ? limit : b[1]}</span>` : '';
}

export function installCardPreview({ api, esc, go, money }) {
  const pop = document.createElement('div');
  pop.className = 'card-pop'; pop.hidden = true; pop.setAttribute('role', 'tooltip');
  document.body.appendChild(pop);
  let timer = null, hideTimer = null, current = null, pressTimer = null, suppressClick = false;

  const load = id => {
    if (!cache.has(id)) cache.set(id, api(`/api/ygo/card/${id}?lite=1`).then(r => r.card).catch(err => { cache.delete(id); throw err; }));
    return cache.get(id);
  };
  const stats = c => (c.kind === 'spell' || c.kind === 'trap') ? ''
    : `<div class="cp-stats">${c.linkval ? `LINK-${c.linkval}` : c.level != null ? `${c.frame === 'xyz' ? 'Rango' : 'Nivel'} ${c.level}` : ''}${c.attribute ? ` · ${esc(c.attribute)}` : ''}${c.race ? ` · ${esc(c.race)}` : ''}
       ${c.atk != null ? `<b>ATK ${c.atk}${c.def != null && !c.linkval ? ` / DEF ${c.def}` : ''}</b>` : ''}</div>`;
  const html = (c, sheet) => `
    ${c.image_small || c.image ? `<img src="${esc(c.image_small || c.image)}" alt="">` : ''}
    <div class="cp-body">
      <div class="cp-name"><b>${esc(c.name)}</b>${banBadge(c.limit)}</div>
      <div class="cp-type">${esc(c.type)}${c.archetype ? ` · ${esc(c.archetype)}` : ''}</div>
      ${stats(c)}
      <p class="cp-desc" tabindex="0">${esc(c.desc)}</p>
      ${c.price_mxn ? `<div class="cp-price">Desde ${money(c.cheapest_mxn || c.price_mxn)} <small>(TCGplayer)</small></div>` : ''}
      ${sheet ? '' : `<a class="cp-more" href="#/yugioh/carta/${esc(c.id)}">Ver ficha completa →</a>`}
      ${sheet ? `<div class="cp-actions"><a class="btn small primary" href="#/yugioh/carta/${esc(c.id)}">Ver ficha</a><button type="button" class="btn small ghost" data-cp-close>Cerrar</button></div>` : ''}
    </div>`;

  const place = el => {
    const r = el.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    let x = r.right + 12, y = r.top + r.height / 2 - h / 2;
    if (x + w > innerWidth - 8) x = r.left - w - 12;
    if (x < 8) x = Math.max(8, Math.min(innerWidth - w - 8, r.left));
    y = Math.max(8, Math.min(innerHeight - h - 8, y));
    pop.style.left = `${x}px`; pop.style.top = `${y}px`;
  };
  const show = async (el, sheet = false) => {
    const id = el.dataset.ygo;
    if (!/^\d+$/.test(id || '')) return;
    current = el;
    pop.classList.toggle('sheet', sheet);
    pop.innerHTML = '<div class="cp-loading">Cargando…</div>';
    pop.hidden = false;
    if (!sheet) place(el);
    try {
      const c = await load(id);
      if (current !== el) return;
      pop.innerHTML = html(c, sheet);
      if (!sheet) { place(el); pop.querySelector('img')?.addEventListener('load', () => current === el && place(el), { once: true }); }
    } catch { if (current === el) pop.hidden = true; }
  };
  const hide = () => { clearTimeout(timer); clearTimeout(hideTimer); current = null; pop.hidden = true; pop.classList.remove('sheet'); };
  // Se oculta con un pequeño margen para poder pasar el cursor de la carta a la vista previa (y bajar en el texto)
  const hideSoon = () => { clearTimeout(timer); clearTimeout(hideTimer); hideTimer = setTimeout(hide, 280); };

  // Ratón: al pasar el cursor. Cualquier movimiento fuera de la carta y de la vista previa la cierra, aunque la
  // carta se haya vuelto a dibujar o quitado de la página (antes se quedaba pegada).
  document.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse' || pop.classList.contains('sheet')) return;
    if (pop.contains(e.target)) { clearTimeout(hideTimer); return; }
    const el = e.target.closest?.('[data-ygo]');
    if (!el) { if (current || timer) hideSoon(); return; }
    clearTimeout(hideTimer);
    if (el === current && !pop.hidden) return;
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; show(el); }, 220);
  });
  document.addEventListener('pointerout', e => {
    if (e.pointerType !== 'mouse' || pop.classList.contains('sheet')) return;
    if (!e.relatedTarget) hideSoon();   // el cursor salió de la ventana
  });
  document.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse' && !pop.contains(e.target) && !pop.classList.contains('sheet')) hide(); }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hide(); });
  window.addEventListener('blur', hide);
  // Toque largo (celular): hoja inferior con el botón para abrir la ficha
  document.addEventListener('touchstart', e => {
    const el = e.target.closest?.('[data-ygo]');
    if (!el) return;
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => { suppressClick = true; navigator.vibrate?.(10); show(el, true); }, 450);
  }, { passive: true });
  ['touchend', 'touchmove', 'touchcancel'].forEach(t => document.addEventListener(t, () => clearTimeout(pressTimer), { passive: true }));
  document.addEventListener('contextmenu', e => { if (e.target.closest?.('[data-ygo]') && pop.classList.contains('sheet')) e.preventDefault(); });
  document.addEventListener('click', e => {
    if (suppressClick) { suppressClick = false; if (e.target.closest('[data-ygo]')) { e.preventDefault(); e.stopPropagation(); return; } }
    if (e.target.closest('[data-cp-close]') || (pop.classList.contains('sheet') && !pop.contains(e.target))) { hide(); return; }
    if (e.target.closest('.card-pop a')) { hide(); return; }
    const link = e.target.closest('[data-ygo-link]');
    if (link && /^\d+$/.test(link.dataset.ygo || '')) { e.preventDefault(); hide(); go(`#/yugioh/carta/${link.dataset.ygo}`); }
  }, true);
  window.addEventListener('hashchange', hide);
  // El scroll de la página la cierra; el del texto dentro de la vista previa no
  window.addEventListener('scroll', () => { if (!pop.classList.contains('sheet')) hide(); }, { passive: true });
}
