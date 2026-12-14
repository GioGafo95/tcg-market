// Lista de cartas de Yu-Gi-Oh!: todas las cartas con un panel de filtros por íconos (tipo de carta, marco,
// tipo de monstruo, habilidad, atributo, nivel/rango, Link, escala, ATK, DEF, ícono de Mágica/Trampa, banlist y otros)
// y búsqueda en inglés o español. Cada filtro admite varias opciones; todo vive en la URL para compartir la búsqueda.
import { YI, ATTRS, attrOrb } from './ygo-icons.js';

let ctx, facets = null;
const e = v => ctx.esc(v);
const FRAME_ES = { normal: 'Normal', effect: 'Efecto', ritual: 'Ritual', fusion: 'Fusión', synchro: 'Synchro', xyz: 'Xyz', link: 'Link',
  spell: 'Mágica', trap: 'Trampa', token: 'Ficha', skill: 'Habilidad' };
const ATTR_ES = Object.fromEntries(ATTRS.map(([k, t]) => [k, t.toUpperCase()]));
const RACE_ES = { Aqua: 'Aqua', Beast: 'Bestia', 'Beast-Warrior': 'Guerrero-Bestia', 'Creator-God': 'Dios Creador', Cyberse: 'Ciberso', Dinosaur: 'Dinosaurio',
  'Divine-Beast': 'Bestia Divina', Dragon: 'Dragón', Fairy: 'Hada', Fiend: 'Demonio', Fish: 'Pez', Illusion: 'Ilusión', Insect: 'Insecto', Machine: 'Máquina',
  Plant: 'Planta', Psychic: 'Psíquico', Pyro: 'Piro', Reptile: 'Reptil', Rock: 'Roca', 'Sea Serpent': 'Serpiente Marina', Spellcaster: 'Lanzador de Conjuros',
  Thunder: 'Trueno', Warrior: 'Guerrero', 'Winged Beast': 'Bestia Alada', Wyrm: 'Wyrm', Zombie: 'Zombi' };
const SORTS = [['', 'Relevancia / nombre'], ['new', 'Más nuevas'], ['atk', 'ATK más alto'], ['def', 'DEF más alto'], ['level', 'Nivel / Rango / Link'], ['price', 'Precio más alto']];
const num = n => Array.from({ length: n }, (_, i) => i + 1);

// Categorías del panel: clave, nombre, ícono, parámetro de la URL y opciones [valor, texto, adorno]
const CATS = [
  { k: 'kind', t: 'Tipo de carta', i: 'cardtype', opts: [['monster', 'Monstruo', 'k-monster'], ['extra', 'Extra Deck', 'k-extra'], ['spell', 'Mágica', 'k-spell'], ['trap', 'Trampa', 'k-trap']] },
  { k: 'frame', t: 'Marco', i: 'frame', opts: [['normal', 'Normal'], ['effect', 'Efecto'], ['ritual', 'Ritual'], ['fusion', 'Fusión'], ['synchro', 'Synchro'], ['xyz', 'Xyz'], ['pendulum', 'Péndulo'], ['link', 'Link']].map(([v, t]) => [v, t, `fr fr-${v}`]) },
  { k: 'race', t: 'Tipo de monstruo', i: 'race', opts: Object.entries(RACE_ES).map(([v, t]) => [v, t]) },
  { k: 'ab', t: 'Habilidad', i: 'ability', opts: [['Tuner', 'Cantante'], ['Flip', 'Volteo'], ['Gemini', 'Géminis'], ['Spirit', 'Espíritu'], ['Toon', 'Toon'], ['Union', 'Unión']] },
  { k: 'attr', t: 'Atributo', i: 'attribute', opts: ATTRS.map(([v, t, c]) => [v, t, '', attrOrb(c, t[0])]) },
  { k: 'lv', t: 'Nivel / Rango', i: 'level', opts: num(13).map(n => [String(n), String(n)]), grid: 'nums' },
  { k: 'lk', t: 'Link', i: 'link', opts: num(6).map(n => [String(n), `LINK-${n}`]), grid: 'nums' },
  { k: 'sc', t: 'Escala', i: 'scale', opts: [0, ...num(13)].map(n => [String(n), String(n)]), grid: 'nums' },
  { k: 'atk', t: 'ATK', i: 'atk', range: ['atk_min', 'atk_max'], presets: [['3000', '', '3000 o más'], ['2500', '', '2500 o más'], ['', '1500', '1500 o menos'], ['0', '0', '0']] },
  { k: 'def', t: 'DEF', i: 'def', range: ['def_min', 'def_max'], presets: [['3000', '', '3000 o más'], ['2500', '', '2500 o más'], ['', '1500', '1500 o menos'], ['0', '0', '0']] },
  { k: 'icon', t: 'Ícono M/T', i: 'icon', opts: [['Normal', 'Normal'], ['Quick-Play', 'Rápida'], ['Continuous', 'Continua'], ['Equip', 'Equipo'], ['Field', 'Campo'], ['Ritual', 'Ritual'], ['Counter', 'Contraefecto']] },
  { k: 'ban', t: 'Banlist', i: 'ban', opts: [['0', 'Prohibida', 'b0'], ['1', 'Limitada', 'b1'], ['2', 'Semilimitada', 'b2']] },
  { k: 'other', t: 'Otros', i: 'other', fields: [['arch', 'Arquetipo', 'ej. Snake-Eye'], ['set', 'Set (código)', 'ej. LEDE']] },
];
// Grupos de la barra de filtros: lo que aplica a cualquier carta y lo que solo aplica a monstruos
const GROUPS = [['Carta', ['kind', 'frame', 'icon', 'ban', 'other']], ['Monstruo', ['race', 'attr', 'ab', 'lv', 'lk', 'sc', 'atk', 'def']]];
const MULTI = CATS.filter(c => c.opts).map(c => c.k);
const FIELDS = ['q', 'sort', ...MULTI, 'atk_min', 'atk_max', 'def_min', 'def_max', 'arch', 'set'];

const stat = c => (c.kind === 'spell' || c.kind === 'trap') ? e(c.race || '')
  : [c.linkval != null ? `LINK-${c.linkval}` : c.level != null ? `${c.frame === 'xyz' ? 'Rango' : 'Nv.'} ${c.level}` : '', c.attribute ? ATTR_ES[c.attribute] || c.attribute : '',
    c.atk != null ? `${c.atk}/${c.linkval != null ? '—' : c.def ?? '?'}` : ''].filter(Boolean).join(' · ');
const tile = c => `<button type="button" class="dbcard fr-${e(c.frame)}" data-ygo="${e(c.id)}" title="${e(c.name)}">
    <span class="dbc-img"><img src="${e(c.image_small)}" alt="" loading="lazy" decoding="async" onload="this.parentNode.classList.add('ok')" onerror="ygoImgRetry(this)">${c.limit < 3 ? ctx.banBadge(c.limit, true) : ''}</span>
    <span class="dbc-body"><b class="one-line">${e(c.name)}</b>${c.name_es ? `<small class="one-line es">${e(c.name_es)}</small>` : ''}
      <small class="dbc-meta"><span class="frame-chip fr-${e(c.frame)}">${e(FRAME_ES[c.frame] || c.frame)}</span>${stat(c)}</small></span></button>`;

export async function viewCardDb(c, params) {
  ctx = c;
  // Estado de los filtros (sale de la URL)
  const st = Object.fromEntries(FIELDS.map(k => [k, MULTI.includes(k) ? (params.get(k) || '').split(',').filter(Boolean) : params.get(k) || '']));
  const activeIn = cat => (cat.opts ? st[cat.k].length : cat.range ? cat.range.filter(k => st[k] !== '').length && 1 : cat.fields.filter(([k]) => st[k]).length);
  let open = '';

  ctx.$app.innerHTML = `
    ${ctx.compNav('db', 'yugioh')}
    <div class="page-head"><div><h1>🃏 Lista de cartas</h1>
      <p class="muted">Todas las cartas de Yu-Gi-Oh! con su estado en la banlist TCG. Busca en inglés o en español y combina los filtros de abajo.</p></div></div>
    <section class="panel yf-panel">
      <div class="yf-top">
        <label class="yf-search">${YI.search}<input type="search" id="yfQ" value="${e(st.q)}" placeholder="Nombre de la carta (inglés o español)…" aria-label="Buscar carta"></label>
        <label class="yf-sort"><span>Ordenar</span><select id="yfSort">${SORTS.map(([v, t]) => `<option value="${v}" ${st.sort === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <button type="button" class="yf-reset" id="yfReset">${YI.reset}<span>Restablecer</span></button>
      </div>
      <div class="yf-bar" role="toolbar" aria-label="Filtros">${GROUPS.map(([g, ks]) => `<div class="yf-group"><span class="yf-glabel">${g}</span><div class="yf-gcats">
        ${ks.map(k => CATS.find(c => c.k === k)).map(cat => `<button type="button" class="yf-cat" data-cat="${cat.k}" aria-expanded="false" aria-controls="yfDrawer" title="${cat.t}">
          ${YI[cat.i]}<span class="yf-cat-t">${cat.t}</span><b class="yf-count" hidden></b></button>`).join('')}</div></div>`).join('')}</div>
      <div class="yf-drawer" id="yfDrawer" hidden></div>
      <div class="yf-foot"><div class="yf-active" id="yfActive"></div><div id="dbInfo" class="db-info"></div></div>
    </section>
    <div id="dbGrid" class="db-grid"></div>
    <div class="db-more-row"><button type="button" class="btn" id="dbNext" hidden>Cargar más</button></div>`;

  const grid = document.getElementById('dbGrid'), info = document.getElementById('dbInfo'), next = document.getElementById('dbNext');
  const drawer = document.getElementById('yfDrawer'), activeBox = document.getElementById('yfActive');

  // Arquetipos para el autocompletado
  (facets ? Promise.resolve(facets) : ctx.api('/api/ygo/db/facets').then(r => (facets = r))).then(fc => {
    const dl = document.getElementById('yfArchList'); if (dl) dl.innerHTML = fc.archetypes.map(x => `<option value="${e(x.v)}">`).join('');
  }).catch(() => {});

  const labelOf = (cat, v) => cat.opts.find(o => o[0] === v)?.[1] || v;
  const drawerHTML = cat => {
    let body;
    if (cat.opts) body = `<div class="yf-opts ${cat.grid || ''} c-${cat.k}">${cat.opts.map(([v, t, cls = '', deco = '']) => `<button type="button" class="yf-opt ${cls} ${st[cat.k].includes(v) ? 'on' : ''}" data-v="${e(v)}" aria-pressed="${st[cat.k].includes(v)}">
        ${deco}${cat.k === 'lv' ? `<i class="yf-star">★</i>` : ''}<span>${e(t)}</span></button>`).join('')}</div>`;
    else if (cat.range) body = `<div class="yf-range"><label>Desde<input type="number" inputmode="numeric" min="0" max="5000" step="100" data-f="${cat.range[0]}" value="${e(st[cat.range[0]])}" placeholder="0"></label>
        <span>—</span><label>Hasta<input type="number" inputmode="numeric" min="0" max="5000" step="100" data-f="${cat.range[1]}" value="${e(st[cat.range[1]])}" placeholder="5000"></label></div>
        <div class="yf-opts">${cat.presets.map(([a, b, t]) => `<button type="button" class="yf-opt ${st[cat.range[0]] === a && st[cat.range[1]] === b ? 'on' : ''}" data-min="${a}" data-max="${b}">${t}</button>`).join('')}</div>`;
    else body = `<div class="yf-fields">${cat.fields.map(([k, t, ph]) => `<label>${t}<input data-f="${k}" value="${e(st[k])}" placeholder="${ph}" ${k === 'arch' ? 'list="yfArchList"' : 'maxlength="6"'}></label>`).join('')}
        <datalist id="yfArchList">${facets ? facets.archetypes.map(x => `<option value="${e(x.v)}">`).join('') : ''}</datalist></div>`;
    return `<div class="yf-dhead">${YI[cat.i]}<h3>${cat.t}</h3>${cat.opts ? '<small>Puedes elegir varias</small>' : ''}
      ${activeIn(cat) ? `<button type="button" class="yf-dclear" data-clear="${cat.k}">Quitar</button>` : ''}</div>${body}`;
  };
  const paintBar = () => {
    for (const cat of CATS) {
      const b = document.querySelector(`.yf-cat[data-cat="${cat.k}"]`), n = activeIn(cat), cnt = b.querySelector('.yf-count');
      b.classList.toggle('has', !!n); b.classList.toggle('open', open === cat.k); b.setAttribute('aria-expanded', open === cat.k);
      cnt.hidden = !n; cnt.textContent = n;
    }
    // Filtros activos como etiquetas que se quitan con un toque
    const chips = [];
    for (const cat of CATS) {
      if (cat.opts) st[cat.k].forEach(v => chips.push([`${cat.k}:${v}`, `${cat.t}: ${labelOf(cat, v)}`]));
      else if (cat.range) { const [a, b] = cat.range.map(k => st[k]); if (a !== '' || b !== '') chips.push([`${cat.k}:range`, `${cat.t}: ${a !== '' && b !== '' ? (a === b ? a : `${a}–${b}`) : a !== '' ? `${a} o más` : `${b} o menos`}`]); }
      else cat.fields.forEach(([k, t]) => { if (st[k]) chips.push([`${k}:field`, `${t}: ${st[k]}`]); });
    }
    activeBox.innerHTML = chips.length ? chips.map(([id, t]) => `<button type="button" class="yf-chip" data-rm="${e(id)}">${e(t)} <span aria-hidden="true">✕</span></button>`).join('')
      : '<span class="yf-none">Sin filtros: elige una categoría para filtrar.</span>';
    document.getElementById('yfReset').disabled = !chips.length && !st.q && !st.sort;
  };
  const openCat = k => {
    open = open === k ? '' : k;
    const cat = CATS.find(x => x.k === open);
    drawer.hidden = !cat; drawer.innerHTML = cat ? drawerHTML(cat) : '';
    paintBar();
  };

  let page = 1, seq = 0;
  const query = () => {
    const p = new URLSearchParams();
    for (const k of FIELDS) { const v = MULTI.includes(k) ? st[k].join(',') : String(st[k] || '').trim(); if (v) p.set(k, v); }
    return p;
  };
  async function load(reset) {
    const p = query(), my = ++seq;
    if (reset) { page = 1; history.replaceState(null, '', `#/yugioh/cartas${p.toString() ? `?${p}` : ''}`); grid.innerHTML = '<div class="sk-grid">' + '<div class="sk sk-card"></div>'.repeat(12) + '</div>'; }
    p.set('page', page);
    try {
      const r = await ctx.api(`/api/ygo/db?${p}`);
      if (my !== seq) return;
      if (reset) grid.innerHTML = '';
      grid.insertAdjacentHTML('beforeend', r.cards.map(tile).join(''));
      info.textContent = r.total ? `${r.total.toLocaleString('es-MX')} carta${r.total === 1 ? '' : 's'}` : '';
      if (!r.total) grid.innerHTML = '<div class="empty">Ninguna carta coincide con esos filtros.</div>';
      next.hidden = page >= r.pages;
    } catch (err) {
      if (my === seq) { grid.innerHTML = `<div class="empty">${e(err.message)}</div>`; next.hidden = true; }
    }
  }
  let t;
  const changed = (redraw = true) => {
    paintBar();
    if (redraw && open) { const cat = CATS.find(x => x.k === open); drawer.innerHTML = drawerHTML(cat); }
    clearTimeout(t); t = setTimeout(() => load(true), 250);
  };

  document.querySelector('.yf-bar').addEventListener('click', ev => { const b = ev.target.closest('[data-cat]'); if (b) openCat(b.dataset.cat); });
  drawer.addEventListener('click', ev => {
    const cat = CATS.find(x => x.k === open); if (!cat) return;
    const clr = ev.target.closest('[data-clear]');
    if (clr) { if (cat.opts) st[cat.k] = []; else (cat.range || cat.fields.map(f => f[0])).forEach(k => { st[k] = ''; }); return changed(); }
    const o = ev.target.closest('.yf-opt'); if (!o) return;
    if (cat.opts) { const v = o.dataset.v; st[cat.k] = st[cat.k].includes(v) ? st[cat.k].filter(x => x !== v) : [...st[cat.k], v]; }
    else { const [a, b] = cat.range; const same = st[a] === o.dataset.min && st[b] === o.dataset.max; st[a] = same ? '' : o.dataset.min; st[b] = same ? '' : o.dataset.max; }
    changed();
  });
  drawer.addEventListener('input', ev => { const f = ev.target.dataset.f; if (!f) return; st[f] = ev.target.value.trim(); changed(false); });
  activeBox.addEventListener('click', ev => {
    const b = ev.target.closest('[data-rm]'); if (!b) return;
    const [k, v] = b.dataset.rm.split(':');
    const cat = CATS.find(x => x.k === k);
    if (cat?.opts) st[k] = st[k].filter(x => x !== v); else if (cat?.range) cat.range.forEach(f => { st[f] = ''; }); else st[k] = '';
    changed();
  });
  document.getElementById('yfQ').addEventListener('input', ev => { st.q = ev.target.value; changed(false); });
  document.getElementById('yfSort').addEventListener('change', ev => { st.sort = ev.target.value; changed(false); });
  document.getElementById('yfReset').addEventListener('click', () => {
    for (const k of FIELDS) st[k] = MULTI.includes(k) ? [] : '';
    document.getElementById('yfQ').value = ''; document.getElementById('yfSort').value = '';
    changed();
  });
  next.addEventListener('click', () => { page++; load(false); });
  paintBar();
  load(true);
}
