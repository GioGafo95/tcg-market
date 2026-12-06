// Detalle de cartas de Yu-Gi-Oh!: al hacer clic en cualquier elemento con data-ygo="<código>" se abre un recuadro con
// la carta (imagen, tipo, ATK/DEF, texto completo, banlist y precio), con una ✕ para cerrarlo y el enlace a su ficha.
const cache = new Map();
const BAN = { 0: ['ban0', 'Prohibida'], 1: ['ban1', 'Limitada'], 2: ['ban2', 'Semilimitada'] };

export function banBadge(limit, short = false) {
  const b = BAN[limit];
  return b ? `<span class="ban-badge ${b[0]}" title="${b[1]} en la banlist TCG">${short ? limit : b[1]}</span>` : '';
}

export function installCardPreview({ api, esc, go, money }) {
  const pop = document.createElement('div');
  pop.className = 'card-pop'; pop.hidden = true;
  pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Detalle de la carta');
  document.body.appendChild(pop);
  let current = null;

  const load = id => {
    if (!cache.has(id)) cache.set(id, api(`/api/ygo/card/${id}?lite=1`).then(r => r.card).catch(err => { cache.delete(id); throw err; }));
    return cache.get(id);
  };
  const stats = c => (c.kind === 'spell' || c.kind === 'trap') ? ''
    : `<div class="cp-stats">${c.linkval ? `LINK-${c.linkval}` : c.level != null ? `${c.frame === 'xyz' ? 'Rango' : 'Nivel'} ${c.level}` : ''}${c.attribute ? ` · ${esc(c.attribute)}` : ''}${c.race ? ` · ${esc(c.race)}` : ''}
       ${c.atk != null ? `<b>ATK ${c.atk}${c.def != null && !c.linkval ? ` / DEF ${c.def}` : ''}</b>` : ''}</div>`;
  const closeBtn = '<button type="button" class="cp-close" data-cp-close aria-label="Cerrar">✕</button>';
  const html = c => `${closeBtn}
    ${c.image_small || c.image ? `<img src="${esc(c.image_small || c.image)}" alt="">` : ''}
    <div class="cp-body">
      <div class="cp-name"><b>${esc(c.name)}</b>${banBadge(c.limit)}</div>
      <div class="cp-type">${esc(c.type)}${c.archetype ? ` · ${esc(c.archetype)}` : ''}</div>
      ${stats(c)}
      <p class="cp-desc" tabindex="0">${esc(c.desc)}</p>
      ${c.price_mxn ? `<div class="cp-price">Desde ${money(c.cheapest_mxn || c.price_mxn)} <small>(TCGplayer)</small></div>` : ''}
      <a class="cp-more" href="#/yugioh/carta/${esc(c.id)}">Ver ficha completa →</a>
    </div>`;

  // En computadora se abre junto a la carta (y se mueve con la página); en celular, como hoja abajo
  const mobile = () => matchMedia('(max-width: 700px)').matches;
  const place = el => {
    pop.classList.toggle('sheet', mobile());
    if (mobile()) { pop.style.left = pop.style.top = ''; return; }
    const r = el.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    let x = r.right + 12, y = r.top + r.height / 2 - h / 2;
    if (x + w > innerWidth - 8) x = r.left - w - 12;
    if (x < 8) x = Math.max(8, Math.min(innerWidth - w - 8, r.left));
    y = Math.max(8, Math.min(innerHeight - h - 8, y));
    pop.style.left = `${x + scrollX}px`; pop.style.top = `${y + scrollY}px`;
  };
  const show = async el => {
    const id = el.dataset.ygo;
    current = el;
    pop.innerHTML = `${closeBtn}<div class="cp-loading">Cargando…</div>`;
    pop.hidden = false;
    place(el);
    try {
      const c = await load(id);
      if (current !== el) return;
      pop.innerHTML = html(c);
      place(el);
      pop.querySelector('img')?.addEventListener('load', () => current === el && !pop.hidden && place(el), { once: true });
      pop.querySelector('.cp-close')?.focus({ preventScroll: true });
    } catch { if (current === el) { pop.innerHTML = `${closeBtn}<div class="cp-loading">No se pudo cargar la carta.</div>`; } }
  };
  const hide = () => { current = null; pop.hidden = true; pop.classList.remove('sheet'); };

  // Clic (o toque) en una carta: abre el detalle; la ✕, Esc, un clic fuera o cambiar de página lo cierran
  document.addEventListener('click', e => {
    if (pop.contains(e.target)) {
      if (e.target.closest('[data-cp-close]')) { e.preventDefault(); hide(); }
      else if (e.target.closest('a')) hide();
      return;
    }
    const el = e.target.closest?.('[data-ygo]');
    // Botones y enlaces dentro de la carta (−, +, lupa…) y los resultados del buscador siguen funcionando igual
    const inner = e.target.closest('button, a, input, select, textarea, label');
    if (el && /^\d+$/.test(el.dataset.ygo || '') && !el.closest('.gsearch') && (!inner || inner === el)) {
      e.preventDefault(); e.stopPropagation();
      if (current === el && !pop.hidden) hide(); else show(el);
      return;
    }
    if (!pop.hidden) hide();
  }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) hide(); });
  window.addEventListener('hashchange', hide);
}
