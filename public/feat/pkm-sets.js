// Pokémon: calendario de sets (TCGdex) con el mismo diseño que el de Yu-Gi-Oh! — años, meses y filtro por tipo —
// y la página de cada set con sus cartas y cuáles se juegan en el meta.
import { imgAttrs } from '../img.js';

let ctx;
// Tocar una carta la abre en grande (galería con las demás cartas de la página)
const bindZoom = root => { const z = [...root.querySelectorAll('[data-zoom]')]; z.forEach((b, i) => b.addEventListener('click', () => ctx.openLightbox(z.map(x => ({ url: x.dataset.zoom, label: x.dataset.label || x.title || '' })), i))); };
const e = v => ctx.esc(v);
const SET_TYPES = [['', 'Todos'], ['main', 'Expansiones'], ['special', 'Sets especiales'], ['promo', 'Promos'], ['other', 'Otros']];
const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const MON3 = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
// Portada: el logo del set (fondo transparente) o, si no tiene, el arte de una de sus cartas
const setPic = s => `<span class="set-pic pkm ${s.logo ? 'logo' : 'art'}">${s.logo || s.art
  ? `<img ${imgAttrs(s.logo || `${s.art}/high.webp`, 220, { sizes: '(max-width: 700px) 45vw, 220px' })} alt="" loading="lazy" decoding="async" onload="this.parentNode.classList.add('ok')" onerror="pkmSetImgFail(this)" ${s.art ? `data-art="${e(s.art)}"` : ''}>` : ''}
  <span class="set-ph">${e(s.code || s.name)}</span></span>`;
window.pkmSetImgFail ??= im => {
  if (im.dataset.art && !im.dataset.tried) { im.dataset.tried = 1; im.parentNode.classList.replace('logo', 'art'); im.removeAttribute('srcset'); im.src = `${im.dataset.art}/high.webp`; return; }
  im.parentNode.classList.add('fail');
};

export async function viewPkmSets(c, params) {
  ctx = c;
  const { sets } = await ctx.api('/api/pokemon/sets');
  const now = new Date().toISOString().slice(0, 10);
  const years = [...new Set(sets.filter(s => s.date <= now).map(s => s.date.slice(0, 4)))].sort().reverse();
  const st = { q: params.get('q') || '', y: params.get('y') || years[0] || '', t: params.get('t') || '' };
  const days = d => Math.round((Date.parse(d + 'T12:00:00') - Date.parse(now + 'T12:00:00')) / 864e5);
  const typeName = s => SET_TYPES.find(x => x[0] === s.type)?.[1] || '';
  const longDate = d => new Date(d + 'T12:00:00').toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });
  const tile = (s, upcoming) => {
    const [, m, d] = s.date.split('-');
    return `<a class="set-tile pkm t-${s.type}" href="#/pokemon/sets/${e(s.id)}" title="${e(s.name)}">
      ${setPic(s)}
      <span class="set-day"><b>${Number(d)}</b><small>${MON3[Number(m) - 1]}</small></span>
      ${upcoming ? `<span class="set-left">En ${days(s.date)} días</span>` : ''}
      <span class="set-info"><b>${e(s.name)}</b><small>${s.code ? `<span class="set-code">${e(s.code)}</span> · ` : ''}${s.cards} cartas${s.total > s.cards ? ` (+${s.total - s.cards} secretas)` : ''}</small><span class="set-type">${typeName(s)}</span></span></a>`;
  };
  ctx.$app.innerHTML = `
    ${ctx.compNav('sets', 'pokemon')}
    <div class="page-head"><div><h1>📦 Calendario de sets</h1><p class="muted">Lanzamientos del TCG de Pokémon en inglés: entra a un set para ver sus cartas y cuáles se juegan en el meta.</p></div></div>
    <div id="setUp"></div>
    <section class="panel cal-panel">
      <div class="cal-bar">
        <div class="cal-year" id="calYear">
          <button type="button" class="cal-step" data-step="1" aria-label="Año anterior">‹</button>
          <select id="calYearSel" aria-label="Año">${years.map(y => `<option value="${y}">${y}</option>`).join('')}</select>
          <button type="button" class="cal-step" data-step="-1" aria-label="Año siguiente">›</button>
        </div>
        <label class="yf-search"><svg class="yi" viewBox="0 0 48 48" aria-hidden="true"><circle cx="21" cy="21" r="12" fill="none" stroke="currentColor" stroke-width="4"/><path d="M30 30l11 11" stroke="currentColor" stroke-width="4" stroke-linecap="round"/></svg>
          <input type="search" id="setQ" value="${e(st.q)}" placeholder="Buscar set o código en todos los años…" aria-label="Buscar set"></label>
      </div>
      <div class="cal-types" role="group" aria-label="Tipo de producto">${SET_TYPES.map(([k, t]) => `<button type="button" class="yf-opt cal-t-${k || 'all'} ${st.t === k ? 'on' : ''}" data-t="${k}">${t}<i data-n="${k}"></i></button>`).join('')}</div>
      <p class="cal-sum card-meta" id="calSum" aria-live="polite"></p>
      <div id="calBody"></div>
    </section>
    <p class="card-meta source-note">Fuente: <a href="https://tcgdex.dev" target="_blank" rel="noopener">TCGdex</a> (fechas de lanzamiento en inglés).</p>`;

  const up = document.getElementById('setUp'), body = document.getElementById('calBody'), yearBox = document.getElementById('calYear');
  const ysel = document.getElementById('calYearSel');
  const paint = () => {
    const q = st.q.trim().toLowerCase();
    const textOk = s => !q || `${s.name} ${s.code}`.toLowerCase().includes(q);
    const match = s => textOk(s) && (!st.t || s.type === st.t);
    // Próximos (si TCGdex ya los anunció); si no, el último lanzamiento destacado
    const upcoming = sets.filter(s => s.date > now && match(s)).sort((a, b) => a.date.localeCompare(b.date));
    const next = upcoming[0] || sets.find(s => s.date <= now && s.type !== 'promo' && match(s));
    const isNext = !!upcoming[0];
    up.innerHTML = next ? `<section class="panel cal-up">
      <div class="panel-title"><h2>🗓️ ${isNext ? 'Próximos lanzamientos' : 'Último lanzamiento'}</h2><span class="card-meta">${isNext ? `${upcoming.length} anunciado${upcoming.length === 1 ? '' : 's'}` : `hace ${-days(next.date)} días`}</span></div>
      <div class="cal-up-body">
        <a class="cal-next pkm t-${next.type}" href="#/pokemon/sets/${e(next.id)}">
          ${setPic(next)}
          <span class="cal-next-info">
            <span class="cal-next-eyebrow">${isNext ? 'Siguiente lanzamiento' : 'Lo más nuevo'}</span>
            <b>${e(next.name)}</b>
            <span class="cal-next-date">${longDate(next.date)}</span>
            <span class="cal-next-meta">${next.code ? `<span class="set-code">${e(next.code)}</span> · ` : ''}${next.cards} cartas · <span class="set-type">${typeName(next)}</span> · ${e(next.serie || '')}</span>
            ${isNext ? `<span class="cal-count"><strong>${Math.max(0, days(next.date))}</strong><small>${days(next.date) === 1 ? 'día' : 'días'}</small></span>` : ''}
          </span>
        </a>
        ${upcoming.length > 1 ? `<div class="set-grid cal-up-rest">${upcoming.slice(1).map(s => tile(s, true)).join('')}</div>` : ''}
      </div></section>` : '';
    const inScope = s => s.date <= now && textOk(s) && (q || s.date.startsWith(st.y));
    const scope = sets.filter(inScope);
    const past = scope.filter(s => !st.t || s.type === st.t);
    for (const [k] of SET_TYPES) { const i = ctx.$app.querySelector(`.cal-types [data-n="${k}"]`); if (i) i.textContent = k ? scope.filter(s => s.type === k).length : scope.length; }
    yearBox.hidden = !!q;
    ysel.value = st.y;
    yearBox.querySelector('[data-step="1"]').disabled = st.y === years.at(-1);
    yearBox.querySelector('[data-step="-1"]').disabled = st.y === years[0];
    const months = new Map();
    for (const s of [...past].sort((a, b) => b.date.localeCompare(a.date))) { const k = s.date.slice(0, 7); if (!months.has(k)) months.set(k, []); months.get(k).push(s); }
    const quiet = q || st.t ? 0 : Array.from({ length: 12 }, (_, i) => `${st.y}-${String(i + 1).padStart(2, '0')}`).filter(k => k <= now.slice(0, 7) && !months.has(k)).length;
    document.getElementById('calSum').innerHTML = past.length
      ? `<b>${past.length}</b> lanzamiento${past.length === 1 ? '' : 's'} ${q ? `que coincide${past.length === 1 ? '' : 'n'} con «${e(st.q.trim())}»` : `en ${st.y}`}${quiet ? ` · ${quiet} ${quiet === 1 ? 'mes' : 'meses'} sin lanzamientos` : ''}` : '';
    body.innerHTML = months.size ? `<ol class="cal-line">${[...months].map(([k, list]) => {
      const [y, m] = k.split('-');
      return `<li class="cal-mo">
        <div class="cal-mo-head"><b>${MONTHS[Number(m) - 1]}</b>${q || y !== st.y ? `<small>${y}</small>` : ''}<i>${list.length} set${list.length === 1 ? '' : 's'}</i></div>
        <div class="set-grid cal-mo-sets">${list.map(s => tile(s, false)).join('')}</div></li>`;
    }).join('')}</ol>` : `<div class="empty">Ningún set coincide${q ? '' : ` en ${st.y}`}.</div>`;
    const p = new URLSearchParams({ ...(st.q ? { q: st.q } : {}), ...(st.y && st.y !== years[0] ? { y: st.y } : {}), ...(st.t ? { t: st.t } : {}) });
    history.replaceState(null, '', `#/pokemon/sets${p.toString() ? `?${p}` : ''}`);
  };
  let tm;
  document.getElementById('setQ').addEventListener('input', ev => { st.q = ev.target.value; clearTimeout(tm); tm = setTimeout(paint, 200); });
  ysel.addEventListener('change', () => { st.y = ysel.value; paint(); });
  yearBox.addEventListener('click', ev => {
    const b = ev.target.closest('[data-step]'); if (!b) return;
    const i = years.indexOf(st.y) + Number(b.dataset.step);
    if (years[i]) { st.y = years[i]; paint(); }
  });
  ctx.$app.querySelector('.cal-types').addEventListener('click', ev => {
    const b = ev.target.closest('[data-t]'); if (!b) return; st.t = b.dataset.t;
    ctx.$app.querySelectorAll('.cal-types [data-t]').forEach(x => x.classList.toggle('on', x === b)); paint();
  });
  paint();
}

export async function viewPkmSet(c, id) {
  ctx = c;
  const d = await ctx.api(`/api/pokemon/sets/${encodeURIComponent(id)}`);
  const meta = d.cards.filter(x => x.meta).sort((a, b) => b.meta.pct - a.meta.pct);
  const big = u => u.replace('/low.webp', '/high.webp');
  ctx.$app.innerHTML = `
    ${ctx.compNav('sets', 'pokemon')}
    <p><a href="#/pokemon/sets">← Sets</a></p>
    <div class="page-head set-head">${setPic({ ...d.set, art: d.cards.find(x => /ex$/i.test(x.name))?.img?.replace('/low.webp', '') })}<div><h1>📦 ${e(d.set.name)}</h1>
      <p class="muted">${[d.set.code, d.set.serie, `${d.set.cards} cartas${d.set.total > d.set.cards ? ` + ${d.set.total - d.set.cards} secretas` : ''}`, d.set.date ? new Date(d.set.date + 'T12:00:00').toLocaleDateString('es-MX', { dateStyle: 'long' }) : ''].filter(Boolean).map(e).join(' · ')}</p></div></div>
    ${meta.length ? `<section class="panel"><div class="panel-title"><h2>🏆 Cartas de este set que se juegan</h2><span class="card-meta">% de las ${(d.lists || 0).toLocaleString('es-MX')} listas recientes de torneos online grandes que la usan</span></div>
      <div class="usage-grid">${meta.slice(0, 18).map((x, i) => `<article class="usage-card">
        <button type="button" class="uc-img" data-zoom="${e(big(x.img))}" data-label="${e(x.name)}">${x.img ? `<img ${imgAttrs(x.img, 120)} alt="" loading="lazy" decoding="async">` : ''}<span class=""uc-seal">${i + 1}</span></button>
        <b class="one-line" title="${e(x.name)}">${e(x.name)}</b>
        <div class="uc-bar"><i style="width:${Math.min(100, x.meta.pct)}%"></i></div>
        <div class="uc-stats"><span><b>${Math.round(x.meta.pct)} %</b> de las listas</span><span>×${x.meta.avg}</span></div></article>`).join('')}</div></section>` : ''}
    <section class="panel"><div class="panel-title"><h2>📋 Lista completa</h2><input type="search" id="setCardQ" class="mini-search" placeholder="Filtrar…" aria-label="Filtrar cartas"></div>
      <div class="pset-grid">${d.cards.map(x => `<button type="button" class="pset-card" data-name="${e(x.name.toLowerCase())}" ${x.img ? `data-zoom="${e(big(x.img))}" data-label="${e(x.name)}"` : ''} title="${e(x.name)}">
        ${x.img ? `<img ${imgAttrs(x.img, 120)} alt="${e(x.name)}" loading="lazy" decoding="async">` : `<span class="vc-name">${e(x.name)}</span>`}
        <span class="pset-n">${e(x.n)}</span>${x.meta ? `<span class="pset-meta" title="En el ${Math.round(x.meta.pct)} % de las listas">${Math.round(x.meta.pct)} %</span>` : ''}</button>`).join('')}</div></section>
    <p class="card-meta source-note">Fuente: <a href="https://tcgdex.dev" target="_blank" rel="noopener">TCGdex</a>. ¿Buscas alguna? <a href="#/?game=pokemon">Revisa el mercado</a>.</p>`;
  bindZoom(ctx.$app);
  document.getElementById('setCardQ').addEventListener('input', ev => {
    const q = ev.target.value.trim().toLowerCase();
    ctx.$app.querySelectorAll('.pset-card').forEach(b => { b.hidden = q && !b.dataset.name.includes(q); });
  });
}
