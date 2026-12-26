// Yu-Gi-Oh!: ficha de carta, banlist TCG y sets (con valor esperado de un sobre).
// Se carga solo al abrir estas páginas (import dinámico desde app.js) y recibe las utilidades comunes en ctx.
import { banBadge } from '../card-preview.js';
import { imgAttrs } from '../img.js';

let ctx;
const e = v => ctx.esc(v);
const KIND_LABEL = { monster: 'Monstruo', spell: 'Mágica', trap: 'Trampa', extra: 'Extra Deck' };
const ROLE = { core: 'Núcleo', flex: 'Flexible', tech: 'Tech' };
const SEC = { main: 'Main', extra: 'Extra', side: 'Side' };
// Arte de la carta sin marco (YGOPRODeck)
export const artUrl = id => (/^\d+$/.test(String(id || '')) ? `/img/ygo/art/${id}.jpg` : '');
export const archHref = name => `#/competitivo/yugioh/deck/${encodeURIComponent(name)}`;
const pctf = (n, d = 0) => (n == null ? '—' : `${Number(n).toFixed(d)}%`);
const changeBadge = v => (v == null ? '<small>sin historial aún</small>'
  : `<small class="${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${v > 0 ? '▲ +' : v < 0 ? '▼ ' : ''}${v}%</small>`);

// ---------- Ficha de carta ----------
export async function viewYgoCard(c, id) {
  ctx = c;
  const d = await ctx.api(`/api/ygo/card/${encodeURIComponent(id)}`);
  const k = d.card, m = d.meta, h = d.history;
  const statLine = k.kind === 'spell' || k.kind === 'trap' ? '' : [
    k.linkval ? `LINK-${k.linkval}` : k.level != null ? `${k.frame === 'xyz' ? 'Rango' : 'Nivel'} ${k.level}` : '',
    k.scale != null ? `Escala ${k.scale}` : '', k.attribute, k.race,
    k.atk != null ? `ATK ${k.atk}${k.def != null && !k.linkval ? ` / DEF ${k.def}` : ''}` : '',
  ].filter(Boolean).join(' · ');
  const cheapest = k.sets.filter(s => s.price_mxn).sort((a, b) => a.price_mxn - b.price_mxn)[0];
  const usage = m?.sections?.[0];
  const user = ctx.user();
  const owned = user ? await ctx.collection.qty(k.id) : 0;

  ctx.$app.innerHTML = `
    ${ctx.compNav('carta', 'yugioh')}
    <p><a href="javascript:history.back()">← Volver</a></p>
    <div class="ygo-card-page fr-${e(k.frame || '')}${k.pendulum ? ' fr-pendulum' : ''}">
      <div class="ycp-img">${k.image ? `<img src="${e(k.image)}" alt="${e(k.name)}">` : `<div class="no-img">${e(k.name)}</div>`}</div>
      <div class="ycp-info">
        <h1>${e(k.name)} ${banBadge(k.limit)}</h1>
        <p class="ycp-type"><span class="frame-chip fr-${e(k.frame || '')}">${e(k.frame_es || k.type)}</span> ${e(k.type)}${k.archetype ? ` · Arquetipo <b>${e(k.archetype)}</b>` : ''}</p>
        ${statLine ? `<p class="ycp-stats">${e(statLine)}</p>` : ''}
        <div class="ycp-desc">${e(k.desc).replace(/\n/g, '<br>')}</div>
        <p class="card-meta">${k.tcg_date ? `Salió en el TCG el ${new Date(k.tcg_date + 'T12:00:00').toLocaleDateString('es-MX', { dateStyle: 'long' })}` : ''}
          ${k.limit < 3 ? ` · <b>${['Prohibida', 'Limitada (1 copia)', 'Semilimitada (2 copias)'][k.limit]}</b> en la <a href="#/yugioh/cartas?ban=0,1,2">banlist TCG</a>` : ''}</p>
        <div class="ycp-actions">
          <a class="btn primary small" href="#/busco/nueva?game=yugioh&name=${encodeURIComponent(k.name)}">🔎 La busco</a>
          <a class="btn small" href="#/vender?game=yugioh&q=${encodeURIComponent(k.name)}">🏷️ Vender la mía</a>
          ${user ? `<span class="coll-ctl" data-id="${e(k.id)}"><button type="button" class="btn small ghost" data-coll="-1" aria-label="Quitar una de mi colección">−</button>
            <span class="coll-n" title="Copias en mi colección">📒 <b>${owned}</b> en mi colección</span>
            <button type="button" class="btn small ghost" data-coll="1" aria-label="Agregar una a mi colección">＋</button></span>` : ''}
        </div>
      </div>
    </div>

    <div class="stat-tiles">
      <div class="stat-tile"><span>Precio más bajo (TCGplayer)</span><b>${cheapest ? ctx.money(cheapest.price_mxn) : k.price_mxn ? ctx.money(k.price_mxn) : '—'}</b><small>${cheapest ? `${e(cheapest.set_code)} · ${e(cheapest.rarity)}` : ''}</small></div>
      <div class="stat-tile"><span>Cambio de precio</span><b>${h.change_7 != null ? `${h.change_7 > 0 ? '+' : ''}${h.change_7}%` : '—'}</b>${h.change_30 != null ? `<small>7 días · ${h.change_30 > 0 ? '+' : ''}${h.change_30}% en 30 días</small>` : changeBadge(h.change_7)}</div>
      <div class="stat-tile"><span>Uso en torneos</span><b>${usage ? pctf(usage.pct) : '—'}</b><small>${usage ? `de ${m.lists} listas · ×${usage.avg} copias (${SEC[usage.section]})` : 'no aparece en las listas recientes'}</small></div>
      <div class="stat-tile"><span>En el mercado</span><b>${d.listings.length}</b><small>${d.listings.length ? `desde ${ctx.money(d.listings[0].price)}` : 'nadie la vende ahora'}${d.wants.count ? ` · ${d.wants.count} la buscan` : ''}</small></div>
    </div>

    ${d.listings.length ? `<section class="panel"><div class="panel-title"><h2>🏷️ En venta en Macai</h2><span class="card-meta">De la más barata a la más cara</span></div>
      <div class="grid">${d.listings.map(l => ctx.cardTile(l)).join('')}</div></section>`
      : `<section class="panel cta-panel"><div><h2>🏷️ Nadie la vende ahora</h2><p class="card-meta">${d.wants.count ? `${d.wants.count} persona${d.wants.count > 1 ? 's la buscan' : ' la busca'}${d.wants.max_price ? ` (pagan hasta ${ctx.money(d.wants.max_price)})` : ''}. ` : ''}Publica que la buscas y te avisamos cuando alguien la ponga en venta.</p></div>
        <a class="btn primary" href="#/busco/nueva?game=yugioh&name=${encodeURIComponent(k.name)}">La busco</a></section>`}

    ${h.points.length >= 2 ? `<section class="panel"><div class="panel-title"><h2>📈 Historial de precio</h2><span class="card-meta">Precio más bajo en TCGplayer (USD), un punto por día que alguien consultó la carta</span></div>
      <div id="priceChartBox"></div></section>` : ''}

    ${m && (m.archetypes.length || usage) ? `<section class="panel"><div class="panel-title"><h2>🏆 Quién la juega</h2><span class="card-meta">Listas de torneos oficiales recientes (YGOPRODeck)</span></div>
      ${m.sections.map(s => `<p class="card-meta">${SEC[s.section]} Deck: en el <b>${pctf(s.pct)}</b> de las listas, ×${s.avg} copias promedio${s.archetypes ? `, en ${s.archetypes} arquetipos` : ''}${s.staple ? ' · <span class="badge staple">Staple</span>' : ''}</p>`).join('')}
      ${m.archetypes.length ? `<div class="table-wrap"><table class="meta-table"><thead><tr><th>Arquetipo</th><th>Listas que la usan</th><th>Copias</th><th>Rol</th></tr></thead><tbody>
        ${m.archetypes.map(a => `<tr><td><a href="${archHref(a.name)}"><b>${e(a.name)}</b></a> <small class="muted">${a.lists} listas</small></td><td>${pctf(a.pct)}</td><td>×${a.avg} <small>(${SEC[a.section]})</small></td><td><span class="uc-role ${a.role} inline">${ROLE[a.role]}</span></td></tr>`).join('')}
      </tbody></table></div>` : ''}</section>` : ''}

    ${d.tech_against.length ? `<section class="panel"><div class="panel-title"><h2>⚔️ Tech contra</h2><span class="card-meta">Ladder TCG de YGO Omega: % de victorias del arquetipo cuando su rival tiene esta carta y cuando no</span></div>
      <ul class="tech-against">${d.tech_against.map(t => `<li><a href="${archHref(t.deck)}"><b>${e(t.deck)}</b></a><span>${pctf(t.wr_without, 1)} → <b>${pctf(t.wr_with, 1)}</b></span><b class="wr good">−${t.lift.toFixed(1)} pts</b></li>`).join('')}</ul></section>` : ''}

    <section class="panel"><div class="panel-title"><h2>📦 Ediciones</h2><span class="card-meta">${k.sets.length} impresiones · precio de mercado de TCGplayer${d.fx ? ` al tipo de cambio de ${d.fx.rate.toFixed(2)}` : ''}</span></div>
      ${k.sets.length ? `<div class="table-wrap"><table class="mine"><thead><tr><th>Set</th><th>Código</th><th>Rareza</th><th>Precio</th></tr></thead><tbody>
        ${k.sets.map(s => `<tr><td><a href="#/yugioh/sets?q=${encodeURIComponent(s.set_name)}">${e(s.set_name)}</a></td><td>${e(s.set_code)}</td><td>${e(s.rarity)}</td><td>${edPrice(s, ctx)}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="muted">Sin ediciones registradas.</p>'}</section>
    <p class="card-meta source-note">Datos de <a href="https://ygoprodeck.com/card/?search=${encodeURIComponent(k.id)}" target="_blank" rel="noopener">YGOPRODeck</a>.</p>`;

  const box = document.getElementById('priceChartBox');
  if (box) box.innerHTML = ctx.lineChart('priceChart', { labels: h.points.map(p => ctx.fmtShort(p[0])), series: [{ name: k.name, values: h.points.map(p => p[1]) }],
    yFmt: v => `$${Number(v).toFixed(v >= 10 ? 0 : 2)}`, height: 220 });
  ctx.$app.querySelector('.coll-ctl')?.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-coll]'); if (!b) return;
    const n = await ctx.collection.add({ id: k.id, name: k.name, kind: k.kind }, Number(b.dataset.coll));
    ctx.$app.querySelector('.coll-n b').textContent = n;
  });
}

// ---------- Banlist TCG ----------
// ---------- Sets ----------
// Imagen del producto (caja, sobre o tin). Si no hay, una tapa con el código del set.
// (Se intenta aunque YGOPRODeck no la marque en su lista: a veces sí la tiene. Si falla por saturación, se reintenta.)
const setPic = s => `<span class="set-pic"><span class="set-ph">${e(s.code)}</span>${s.code ? `<img ${imgAttrs(`/img/ygo/set/${s.code}.jpg`, 240, { sizes: '(max-width: 700px) 45vw, 240px' })} data-code="${e(s.code)}" alt="" loading="lazy" decoding="async"
  onload="this.parentNode.classList.add('ok')" onerror="ygoSetImgFail(this)">` : ''}</span>`;
// Sin imagen del producto: se reintenta una vez y luego se usa el arte de una carta del set
window.ygoSetImgFail ??= im => {
  const n = Number(im.dataset.retry || 0);
  // Primer fallo: se reintenta con la imagen original (sin las versiones redimensionadas)
  if (n === 0) { im.dataset.retry = 1; setTimeout(() => { im.removeAttribute('srcset'); im.src = `/img/ygo/set/${im.dataset.code}.jpg?r=1`; }, 1500); return; }
  if (n === 1 && im.dataset.code) { im.dataset.retry = 2; im.parentNode.classList.add('art'); im.src = `/img/ygo/setart/${im.dataset.code}.jpg`; return; }
  im.parentNode.classList.add('fail');
};
// Tipo de producto según el nombre (YGOPRODeck no lo da): sobres, decks, tins/cajas y promos
const SET_TYPES = [['', 'Todos'], ['booster', 'Sobres'], ['deck', 'Decks'], ['box', 'Tins y cajas'], ['promo', 'Promos y torneos']];
const setType = s => {
  const n = s.name;
  if (/rarity collection|quarter century stampede/i.test(n)) return 'booster';
  if (/promo|thank you|winner|prize|tournament|participation|championship|sneak peek|duelist league|premiere|judge|ots |regional|nationals|ycs|wcq|card(s)? \(|magazine|book|manga|movie|video game|jump|shonen|coll?aboration|special edition|advent calendar|mcdonald/i.test(n) || s.cards < 6) return 'promo';
  if (/structure deck|starter deck|deck$|decks$|speed duel gx: duel|2-player starter/i.test(n)) return 'deck';
  if (/\btin\b|box|collection|mega-pack|bundle|chest|ultimate .* set|anniversary .* set|gold|vault|lost art/i.test(n)) return 'box';
  return 'booster';
};
const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const MON3 = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];

export async function viewSets(c, params) {
  ctx = c;
  const { sets } = await ctx.api('/api/ygo/sets');
  const now = new Date().toISOString().slice(0, 10);
  for (const s of sets) s.type = setType(s);
  const years = [...new Set(sets.filter(s => s.date <= now).map(s => s.date.slice(0, 4)))].sort().reverse();
  const st = { q: params.get('q') || '', y: params.get('y') || years[0] || '', t: params.get('t') || '' };
  const days = d => Math.round((Date.parse(d + 'T12:00:00') - Date.parse(now + 'T12:00:00')) / 864e5);
  const typeName = s => SET_TYPES.find(x => x[0] === s.type)[1];
  const leftText = d => { const n = days(d); return n <= 0 ? 'Hoy' : n === 1 ? 'Mañana' : `En ${n} días`; };
  const longDate = d => new Date(d + 'T12:00:00').toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });

  // Tarjeta de un set: portada grande, día del mes, tipo de producto (color) y datos
  const tile = (s, upcoming) => {
    const [, m, d] = s.date.split('-');
    return `<a class="set-tile t-${s.type}" href="#/yugioh/sets/${e(s.slug)}" title="${e(s.name)}">
      ${setPic(s)}
      <span class="set-day"><b>${Number(d)}</b><small>${MON3[Number(m) - 1]}</small></span>
      ${upcoming ? `<span class="set-left">${leftText(s.date)}</span>` : ''}
      <span class="set-info"><b>${e(s.name)}</b><small><span class="set-code">${e(s.code)}</span> · ${s.cards} cartas</small><span class="set-type">${typeName(s)}</span></span></a>`;
  };

  ctx.$app.innerHTML = `
    ${ctx.compNav('sets', 'yugioh')}
    <div class="page-head"><div><h1>📦 Calendario de sets</h1><p class="muted">Lanzamientos del TCG: entra a un set para ver sus cartas, rarezas, precios y el valor esperado de un sobre.</p></div>
      <a class="btn small" href="#/yugioh/revelaciones">🔮 Cartas reveladas</a></div>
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
    </section>`;

  const up = document.getElementById('setUp'), body = document.getElementById('calBody'), yearBox = document.getElementById('calYear');
  const ysel = document.getElementById('calYearSel');
  const paint = () => {
    const q = st.q.trim().toLowerCase();
    const textOk = s => !q || `${s.name} ${s.code}`.toLowerCase().includes(q);
    const match = s => textOk(s) && (!st.t || s.type === st.t);

    // Próximos: el más cercano destacado y los demás al lado
    const upcoming = sets.filter(s => s.date > now && match(s)).sort((a, b) => a.date.localeCompare(b.date));
    const next = upcoming[0];
    up.innerHTML = next ? `<section class="panel cal-up">
      <div class="panel-title"><h2>🗓️ Próximos lanzamientos</h2><span class="card-meta">${upcoming.length} anunciado${upcoming.length === 1 ? '' : 's'}</span></div>
      <div class="cal-up-body">
        <a class="cal-next t-${next.type}" href="#/yugioh/sets/${e(next.slug)}">
          ${setPic(next)}
          <span class="cal-next-info">
            <span class="cal-next-eyebrow">Siguiente lanzamiento</span>
            <b>${e(next.name)}</b>
            <span class="cal-next-date">${longDate(next.date)}</span>
            <span class="cal-next-meta"><span class="set-code">${e(next.code)}</span> · ${next.cards} cartas anunciadas · <span class="set-type">${typeName(next)}</span></span>
            <span class="cal-count"><strong>${Math.max(0, days(next.date))}</strong><small>${days(next.date) === 1 ? 'día' : 'días'}</small></span>
          </span>
        </a>
        ${upcoming.length > 1 ? `<div class="set-grid cal-up-rest">${upcoming.slice(1).map(s => tile(s, true)).join('')}</div>` : ''}
      </div></section>` : '';

    // Lanzamientos del año (o de todos los años al buscar), agrupados por mes; los meses sin sets no ocupan lugar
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
    history.replaceState(null, '', `#/yugioh/sets${p.toString() ? `?${p}` : ''}`);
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

// Tasas por sobre de un set principal de 9 cartas (aproximadas; el usuario las puede cambiar)
const DEFAULT_RATES = { Common: 7, Rare: 1, 'Super Rare': 0.75, 'Ultra Rare': 1 / 6, 'Secret Rare': 1 / 12, "Quarter Century Secret Rare": 1 / 24, 'Starlight Rare': 1 / 288, 'Collector\'s Rare': 1 / 144 };
export async function viewSet(c, slug) {
  ctx = c;
  const d = await ctx.api(`/api/ygo/sets/${encodeURIComponent(slug)}`);
  const fx = d.fx?.rate || 0;
  const rar = d.rarities;
  const rates = Object.fromEntries(rar.map(r => [r.rarity, DEFAULT_RATES[r.rarity] ?? 0]));
  const top = [...d.cards].filter(x => x.price_usd).sort((a, b) => b.price_usd - a.price_usd).slice(0, 12);
  const meta = d.cards.filter(x => x.meta_pct > 0).sort((a, b) => b.meta_pct - a.meta_pct);
  ctx.$app.innerHTML = `
    ${ctx.compNav('sets', 'yugioh')}
    <p><a href="#/yugioh/sets">← Sets</a></p>
    <div class="page-head set-head">${setPic(d.set)}<div><h1>📦 ${e(d.set.name)}</h1><p class="muted">${e(d.set.code)} · ${d.set.cards} cartas · ${new Date(d.set.date + 'T12:00:00').toLocaleDateString('es-MX', { dateStyle: 'long' })}</p></div></div>
    <section class="panel"><div class="panel-title"><h2>💰 Valor esperado de un sobre</h2><span class="card-meta">Precio promedio de cada rareza × cuántas salen por sobre. Ajusta las tasas según el producto (las de ejemplo son de un sobre de 9 cartas de un set principal).</span></div>
      <div class="table-wrap"><table class="mine ev-table"><thead><tr><th>Rareza</th><th>Cartas</th><th>Promedio</th><th>Por sobre</th><th>Aporta</th><th>La más cara</th></tr></thead><tbody>
        ${rar.map(r => `<tr><td><b>${e(r.rarity)}</b></td><td>${r.cards}</td><td>${r.avg_mxn ? ctx.money(r.avg_mxn) : '—'}</td>
          <td><input type="number" min="0" step="0.01" class="rate-in" data-r="${e(r.rarity)}" value="${+(rates[r.rarity]).toFixed(4)}" aria-label="Cuántas ${e(r.rarity)} por sobre"></td>
          <td class="ev-part" data-r="${e(r.rarity)}"></td><td>${r.top ? `<span data-ygo="${e(r.top.id)}" data-ygo-link class="linkish">${e(r.top.name)}</span>` : '—'}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="ev-total">Valor esperado por sobre: <b id="evTotal">—</b> <label>Precio del sobre (MXN) <input type="number" id="packPrice" min="0" step="1" placeholder="ej. 90"></label> <span id="evVerdict"></span></div>
      <p class="card-meta">Es un estimado: los precios de TCGplayer cambian, y una carta vale mucho menos si no la vendes. Las cartas sin precio no cuentan.</p></section>
    ${meta.length ? `<section class="panel"><div class="panel-title"><h2>🏆 Cartas de este set que se juegan</h2><span class="card-meta">% de listas de torneo recientes que la usan</span></div>
      <ul class="set-meta">${meta.slice(0, 20).map(x => `<li data-ygo="${e(x.id)}" data-ygo-link><b>${e(x.name)}</b><span>${pctf(x.meta_pct)}</span><small>${e(x.rarity)}</small></li>`).join('')}</ul></section>` : ''}
    <section class="panel"><div class="panel-title"><h2>💎 Las más caras</h2></div>
      <ul class="set-meta">${top.map(x => `<li data-ygo="${e(x.id)}" data-ygo-link><b>${e(x.name)}</b><span>${ctx.money(x.price_mxn)}</span><small>${e(x.code)} · ${e(x.rarity)}</small></li>`).join('')}</ul></section>
    <section class="panel"><div class="panel-title"><h2>📋 Lista completa</h2><input type="search" id="setCardQ" class="mini-search" placeholder="Filtrar…"></div>
      <div class="table-wrap"><table class="mine"><thead><tr><th>Código</th><th>Carta</th><th>Tipo</th><th>Rareza</th><th>Precio</th></tr></thead><tbody>
        ${d.cards.map(x => `<tr data-name="${e(x.name.toLowerCase())}"><td>${e(x.code)}</td><td><span data-ygo="${e(x.id)}" data-ygo-link class="linkish">${e(x.name)}</span></td><td>${KIND_LABEL[x.kind] || ''}</td><td>${e(x.rarity)}</td><td>${x.price_mxn ? ctx.money(x.price_mxn) : '—'}</td></tr>`).join('')}
      </tbody></table></div></section>`;
  const calc = () => {
    let total = 0;
    ctx.$app.querySelectorAll('.rate-in').forEach(inp => {
      const r = rar.find(x => x.rarity === inp.dataset.r);
      const part = (Number(inp.value) || 0) * (r.avg_usd || 0) * fx;
      total += part;
      ctx.$app.querySelector(`.ev-part[data-r="${CSS.escape(r.rarity)}"]`).textContent = part ? ctx.money(Math.round(part * 100) / 100) : '—';
    });
    document.getElementById('evTotal').textContent = fx ? ctx.money(Math.round(total * 100) / 100) : 'sin tipo de cambio';
    const price = Number(document.getElementById('packPrice').value);
    document.getElementById('evVerdict').innerHTML = price > 0 && fx
      ? (total >= price ? `<span class="cmp low">Abrir conviene (+${Math.round((total / price - 1) * 100)}%)</span>` : `<span class="cmp high">Mejor compra sueltas (${Math.round((total / price - 1) * 100)}%)</span>`) : '';
  };
  ctx.$app.querySelectorAll('.rate-in').forEach(i => i.addEventListener('input', calc));
  document.getElementById('packPrice').addEventListener('input', calc);
  calc();
  document.getElementById('setCardQ').addEventListener('input', ev => {
    const q = ev.target.value.trim().toLowerCase();
    ctx.$app.querySelectorAll('tr[data-name]').forEach(tr => { tr.hidden = q && !tr.dataset.name.includes(q); });
  });
}

// Precio de una edición: el más barato entre 1ª edición, Ilimitada y Limitada; si hay más de una, se desglosan
function edPrice(s, ctx) {
  if (!s.price_mxn) return '—';
  const eds = [['1ª ed.', s.first_mxn], ['Ilimitada', s.unl_mxn], ['Limitada', s.lim_mxn]].filter(([, v]) => v);
  const only = eds.length === 1 ? `<small class="ed-note">${eds[0][0]}</small>` : '';
  return `<b>${ctx.money(s.price_mxn)}</b>${only}${eds.length > 1 ? `<small class="ed-note">${eds.map(([l, v]) => `${l} ${ctx.money(v)}`).join(' · ')}</small>` : ''}`;
}
