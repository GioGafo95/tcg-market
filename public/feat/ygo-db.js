// Base de datos de cartas de Yu-Gi-Oh!: todas las cartas con filtros (tipo, atributo, nivel, ATK/DEF, arquetipo,
// banlist) y búsqueda en inglés o español. Los filtros viven en la URL para poder compartir la búsqueda.
let ctx, facets = null;
const e = v => ctx.esc(v);
const KINDS = [['monster', 'Monstruos'], ['extra', 'Extra Deck'], ['spell', 'Mágicas'], ['trap', 'Trampas']];
const FRAME_ES = { normal: 'Normal', effect: 'Efecto', ritual: 'Ritual', fusion: 'Fusión', synchro: 'Synchro', xyz: 'Xyz', link: 'Link',
  spell: 'Mágica', trap: 'Trampa', token: 'Ficha', skill: 'Habilidad' };
const ATTR_ES = { DARK: 'OSCURIDAD', LIGHT: 'LUZ', FIRE: 'FUEGO', WATER: 'AGUA', EARTH: 'TIERRA', WIND: 'VIENTO', DIVINE: 'DIVINIDAD' };
const SORTS = [['', 'Relevancia / nombre'], ['new', 'Más nuevas'], ['atk', 'ATK'], ['def', 'DEF'], ['level', 'Nivel / Rango / Link'], ['price', 'Precio']];
const FIELDS = ['q', 'kind', 'frame', 'attr', 'race', 'arch', 'set', 'ban', 'lv_min', 'lv_max', 'atk_min', 'atk_max', 'def_min', 'def_max', 'pend', 'sort'];

const stat = c => (c.kind === 'spell' || c.kind === 'trap') ? e(c.race || '')
  : [c.linkval != null ? `LINK-${c.linkval}` : c.level != null ? `${c.frame === 'xyz' ? 'Rango' : 'Nv.'} ${c.level}` : '', c.attribute ? ATTR_ES[c.attribute] || c.attribute : '',
    c.atk != null ? `${c.atk}/${c.linkval != null ? '—' : c.def ?? '?'}` : ''].filter(Boolean).join(' · ');
const tile = c => `<button type="button" class="dbcard fr-${e(c.frame)}" data-ygo="${e(c.id)}" title="${e(c.name)}">
    <span class="dbc-img"><img src="${e(c.image_small)}" alt="" loading="lazy" decoding="async" onload="this.parentNode.classList.add('ok')" onerror="ygoImgRetry(this)">${c.limit < 3 ? ctx.banBadge(c.limit, true) : ''}</span>
    <span class="dbc-body"><b class="one-line">${e(c.name)}</b>${c.name_es ? `<small class="one-line es">${e(c.name_es)}</small>` : ''}
      <small class="dbc-meta"><span class="frame-chip fr-${e(c.frame)}">${e(FRAME_ES[c.frame] || c.frame)}</span>${stat(c)}</small></span></button>`;

export async function viewCardDb(c, params) {
  ctx = c;
  const f = Object.fromEntries(FIELDS.map(k => [k, params.get(k) || '']));
  ctx.$app.innerHTML = `
    ${ctx.compNav('db', 'yugioh')}
    <div class="page-head"><div><h1>🃏 Base de datos de cartas</h1>
      <p class="muted">Todas las cartas de Yu-Gi-Oh! con su estado en la banlist TCG. Busca en inglés o en español y filtra como quieras.</p></div></div>
    <form class="panel db-filters" id="dbF" autocomplete="off">
      <div class="dbf-search"><input type="search" name="q" value="${e(f.q)}" placeholder="Nombre de la carta (inglés o español)…" aria-label="Buscar carta">
        <select name="sort" aria-label="Ordenar">${SORTS.map(([v, t]) => `<option value="${v}" ${f.sort === v ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="chips" id="dbKind">${KINDS.map(([k, t]) => `<button type="button" class="chip k-${k} ${f.kind.split(',').includes(k) ? 'active' : ''}" data-k="${k}">${t}</button>`).join('')}
        <button type="button" class="chip ${f.ban ? 'active' : ''}" data-ban>🚫 En la banlist</button>
        <button type="button" class="link-btn" id="dbMore" aria-expanded="false">Más filtros ▾</button></div>
      <div class="dbf-more" id="dbMoreBox" hidden><div class="dbf-grid">
        <label>Marco <select name="frame"><option value="">Todos</option></select></label>
        <label>Atributo <select name="attr"><option value="">Todos</option></select></label>
        <label>Tipo <select name="race"><option value="">Todos</option></select></label>
        <label>Arquetipo <input name="arch" list="dbArchList" value="${e(f.arch)}" placeholder="ej. Snake-Eye"><datalist id="dbArchList"></datalist></label>
        <label>Set (código) <input name="set" value="${e(f.set)}" placeholder="ej. LEDE" maxlength="6"></label>
        <label>Banlist <select name="ban">${[['', 'Cualquiera'], ['any', 'Prohibidas o limitadas'], ['0', 'Prohibidas'], ['1', 'Limitadas'], ['2', 'Semilimitadas']].map(([v, t]) => `<option value="${v}" ${f.ban === v ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>Nivel / Rango / Link <span class="range"><input type="number" name="lv_min" min="0" max="13" value="${e(f.lv_min)}" placeholder="de"><input type="number" name="lv_max" min="0" max="13" value="${e(f.lv_max)}" placeholder="a"></span></label>
        <label>ATK <span class="range"><input type="number" name="atk_min" min="0" max="5000" step="100" value="${e(f.atk_min)}" placeholder="de"><input type="number" name="atk_max" min="0" max="5000" step="100" value="${e(f.atk_max)}" placeholder="a"></span></label>
        <label>DEF <span class="range"><input type="number" name="def_min" min="0" max="5000" step="100" value="${e(f.def_min)}" placeholder="de"><input type="number" name="def_max" min="0" max="5000" step="100" value="${e(f.def_max)}" placeholder="a"></span></label>
        <label class="chk"><input type="checkbox" name="pend" value="1" ${f.pend ? 'checked' : ''}> Solo Péndulo</label>
      </div><button type="button" class="btn small ghost" id="dbClear">Limpiar filtros</button></div>
    </form>
    <div id="dbInfo" class="db-info muted"></div>
    <div id="dbGrid" class="db-grid"></div>
    <div class="db-more-row"><button type="button" class="btn" id="dbNext" hidden>Cargar más</button></div>`;

  const form = document.getElementById('dbF'), grid = document.getElementById('dbGrid'), info = document.getElementById('dbInfo'), next = document.getElementById('dbNext');
  const moreBox = document.getElementById('dbMoreBox');
  if (['frame', 'attr', 'race', 'arch', 'set', 'lv_min', 'lv_max', 'atk_min', 'atk_max', 'def_min', 'def_max', 'pend'].some(k => f[k])) { moreBox.hidden = false; document.getElementById('dbMore').setAttribute('aria-expanded', 'true'); }

  // Opciones de los filtros
  (facets ? Promise.resolve(facets) : ctx.api('/api/ygo/db/facets').then(r => (facets = r))).then(fc => {
    const fill = (name, list, label = v => v) => { const s = form[name]; s.insertAdjacentHTML('beforeend', list.map(x => `<option value="${e(x.v)}" ${f[name] === x.v ? 'selected' : ''}>${e(label(x.v))} (${x.n})</option>`).join('')); };
    fill('frame', fc.frames, v => FRAME_ES[v] || v); fill('attr', fc.attributes, v => ATTR_ES[v] || v); fill('race', fc.races);
    document.getElementById('dbArchList').innerHTML = fc.archetypes.map(x => `<option value="${e(x.v)}">`).join('');
  }).catch(() => {});

  const state = () => {
    const fd = new FormData(form), p = new URLSearchParams();
    for (const k of FIELDS) { const v = k === 'kind' ? [...document.querySelectorAll('#dbKind [data-k].active')].map(b => b.dataset.k).join(',') : String(fd.get(k) || '').trim(); if (v) p.set(k, v); }
    return p;
  };
  let page = 1, seq = 0;
  async function load(reset) {
    const p = state(), my = ++seq;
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
  const soon = () => { clearTimeout(t); t = setTimeout(() => load(true), 300); };
  form.addEventListener('input', soon);
  form.addEventListener('change', soon);
  form.addEventListener('submit', ev => { ev.preventDefault(); load(true); });
  document.getElementById('dbKind').addEventListener('click', ev => {
    const b = ev.target.closest('[data-k]');
    if (b) { b.classList.toggle('active'); load(true); return; }
    if (ev.target.closest('[data-ban]')) { form.ban.value = form.ban.value ? '' : 'any'; ev.target.closest('[data-ban]').classList.toggle('active', !!form.ban.value); load(true); }
  });
  document.getElementById('dbMore').addEventListener('click', ev => { moreBox.hidden = !moreBox.hidden; ev.currentTarget.setAttribute('aria-expanded', String(!moreBox.hidden)); });
  document.getElementById('dbClear').addEventListener('click', () => { ctx.go('#/yugioh/cartas'); });
  next.addEventListener('click', () => { page++; load(false); });
  load(true);
}
