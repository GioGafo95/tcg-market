// Yu-Gi-Oh!: ficha de carta, banlist TCG y sets (con valor esperado de un sobre).
// Se carga solo al abrir estas páginas (import dinámico desde app.js) y recibe las utilidades comunes en ctx.
import { banBadge } from '../card-preview.js';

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
          ${k.limit < 3 ? ` · <b>${['Prohibida', 'Limitada (1 copia)', 'Semilimitada (2 copias)'][k.limit]}</b> en la <a href="#/yugioh/banlist">banlist TCG</a>` : ''}</p>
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
const FROM_TO = l => ['Prohibida', 'Limitada', 'Semilimitada', 'Sin límite'][l];
export async function viewBanlist(c, params) {
  ctx = c;
  const { YI } = await import('./ygo-icons.js');
  const d = await ctx.api('/api/ygo/banlist');
  const LIM = [['0', 'Prohibidas', 'No se pueden jugar'], ['1', 'Limitadas', '1 copia'], ['2', 'Semilimitadas', '2 copias']];
  const KINDS = [['monster', 'Monstruo'], ['extra', 'Extra Deck'], ['spell', 'Mágica'], ['trap', 'Trampa']];
  const st = { q: params.get('q') || '', kind: (params.get('tipo') || '').split(',').filter(Boolean), lim: params.get('lim') || '' };
  const imgOf = x => x.image || `/img/ygo/small/${x.id}.jpg`;
  const tile = x => `<button type="button" class="ban-card k-${e(x.kind || '')}" data-ygo="${e(x.id)}" data-ygo-link data-name="${e(x.name.toLowerCase())}" data-kind="${e(x.kind || '')}" title="${e(x.name)}">
      <span class="dbc-img"><img src="${e(imgOf(x))}" alt="" loading="lazy" decoding="async" onload="this.parentNode.classList.add('ok')" onerror="ygoImgRetry(this)">${banBadge(x.limit, true)}</span>
      <b class="one-line">${e(x.name)}</b><small>${KIND_LABEL[x.kind] || ''}</small></button>`;
  const count = l => d.cards.filter(x => x.limit === Number(l)).length;

  ctx.$app.innerHTML = `
    ${ctx.compNav('banlist', 'yugioh')}
    <div class="page-head"><div><h1>🚫 Banlist TCG</h1>
      <p class="muted">Lista de cartas prohibidas y limitadas vigente · revisada ${new Date(d.updated_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}${d.stale ? ' · <span class="warn-text">no se pudo actualizar</span>' : ''}.
      El constructor de decks y los torneos de la app la usan para validar las listas.</p></div></div>
    ${d.changes.length ? `<section class="panel"><div class="panel-title"><h2>🔄 Últimos cambios</h2><span class="card-meta">Detectados por Macai desde el ${new Date(d.since + 'T12:00:00').toLocaleDateString('es-MX')}</span></div>
      ${d.changes.slice(0, 4).map(ch => `<details class="ban-change" ${ch === d.changes[0] ? 'open' : ''}><summary><b>${new Date(ch.date + 'T12:00:00').toLocaleDateString('es-MX', { dateStyle: 'long' })}</b> · ${ch.items.length} cambios</summary>
        <ul>${ch.items.map(it => `<li data-ygo="${e(it.id)}" data-ygo-link><b>${e(it.name)}</b> <span class="${it.to < it.from ? 'down' : 'up'}">${FROM_TO(it.from)} → ${FROM_TO(it.to)}</span></li>`).join('')}</ul></details>`).join('')}
    </section>` : ''}
    <section class="panel yf-panel bl-panel">
      <div class="yf-top">
        <label class="yf-search">${YI.search}<input type="search" id="banQ" value="${e(st.q)}" placeholder="Buscar en la banlist…" aria-label="Buscar en la banlist"></label>
        <div class="bl-lims" role="tablist" aria-label="Estado">${[['', 'Todas', '', d.cards.length], ...LIM.map(([v, t, s]) => [v, t, s, count(v)])].map(([v, t, s, n]) => `<button type="button" role="tab" class="bl-lim l${v || 'all'} ${st.lim === v ? 'on' : ''}" aria-selected="${st.lim === v}" data-lim="${v}">
          ${v ? `<i>${v}</i>` : `<i class="all">${YI.ban}</i>`}<span><b>${t}</b><small>${n} carta${n === 1 ? '' : 's'}</small></span></button>`).join('')}</div>
      </div>
      <div class="yf-rule"></div>
      <div class="bl-kinds"><span class="bl-kt">${YI.cardtype}</span>${KINDS.map(([k, t]) => `<button type="button" class="yf-opt k-${k} ${st.kind.includes(k) ? 'on' : ''}" data-k="${k}" aria-pressed="${st.kind.includes(k)}">${t}</button>`).join('')}</div>
    </section>
    <div id="banBody"></div>
    <p class="card-meta source-note">Fuente: <a href="https://ygoprodeck.com/banlist/" target="_blank" rel="noopener">YGOPRODeck</a> (banlist oficial de KONAMI para el TCG).</p>`;

  const body = document.getElementById('banBody');
  const paint = () => {
    const q = st.q.trim().toLowerCase();
    const cards = d.cards.filter(x => (!q || x.name.toLowerCase().includes(q)) && (!st.kind.length || st.kind.includes(x.kind)) && (!st.lim || x.limit === Number(st.lim)));
    body.innerHTML = LIM.map(([l, t, s]) => { const g = cards.filter(x => x.limit === Number(l)); return g.length ? `<section class="ban-section"><h2>${banBadge(Number(l))} ${t} <small>${g.length} · ${s}</small></h2>
      <div class="ban-grid">${g.map(tile).join('')}</div></section>` : ''; }).join('') || '<div class="empty">Ninguna carta coincide.</div>';
    const p = new URLSearchParams({ ...(st.q ? { q: st.q } : {}), ...(st.kind.length ? { tipo: st.kind.join(',') } : {}), ...(st.lim ? { lim: st.lim } : {}) });
    history.replaceState(null, '', `#/yugioh/banlist${p.toString() ? `?${p}` : ''}`);
  };
  let t;
  document.getElementById('banQ').addEventListener('input', ev => { st.q = ev.target.value; clearTimeout(t); t = setTimeout(paint, 200); });
  ctx.$app.querySelector('.bl-lims').addEventListener('click', ev => { const b = ev.target.closest('[data-lim]'); if (!b) return; st.lim = b.dataset.lim;
    ctx.$app.querySelectorAll('.bl-lim').forEach(x => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); }); paint(); });
  ctx.$app.querySelector('.bl-kinds').addEventListener('click', ev => { const b = ev.target.closest('[data-k]'); if (!b) return; const k = b.dataset.k;
    st.kind = st.kind.includes(k) ? st.kind.filter(x => x !== k) : [...st.kind, k]; b.classList.toggle('on'); b.setAttribute('aria-pressed', b.classList.contains('on')); paint(); });
  paint();
}

// ---------- Sets ----------
export async function viewSets(c, params) {
  ctx = c;
  const { sets } = await ctx.api('/api/ygo/sets');
  const q = (params.get('q') || '').toLowerCase();
  const list = sets.filter(s => !q || `${s.name} ${s.code}`.toLowerCase().includes(q));
  const now = new Date().toISOString().slice(0, 10);
  const upcoming = list.filter(s => s.date > now).reverse();
  const released = list.filter(s => s.date <= now).slice(0, q ? 200 : 60);
  const row = s => `<a class="set-row" href="#/yugioh/sets/${e(s.slug)}"><b>${e(s.name)}</b><span>${e(s.code)}</span><span>${s.cards} cartas</span><span>${new Date(s.date + 'T12:00:00').toLocaleDateString('es-MX', { dateStyle: 'medium' })}</span></a>`;
  ctx.$app.innerHTML = `
    ${ctx.compNav('sets', 'yugioh')}
    <div class="page-head"><div><h1>📦 Sets de Yu-Gi-Oh!</h1><p class="muted">Próximos lanzamientos y sets del TCG con sus cartas, rarezas, precios y valor esperado de un sobre.</p></div>
      <input type="search" id="setQ" class="mini-search" placeholder="Buscar set o código…" value="${e(params.get('q') || '')}"></div>
    ${upcoming.length ? `<section class="panel"><div class="panel-title"><h2>🗓️ Próximos lanzamientos</h2></div><div class="set-list">${upcoming.map(row).join('')}</div></section>` : ''}
    <section class="panel"><div class="panel-title"><h2>${q ? 'Resultados' : 'Lanzados recientemente'}</h2></div><div class="set-list">${released.map(row).join('') || '<p class="muted">Ningún set coincide.</p>'}</div></section>`;
  let t;
  document.getElementById('setQ').addEventListener('input', ev => { clearTimeout(t); t = setTimeout(() => ctx.go(`#/yugioh/sets${ev.target.value.trim() ? `?q=${encodeURIComponent(ev.target.value.trim())}` : ''}`), 300); });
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
    <div class="page-head"><div><h1>📦 ${e(d.set.name)}</h1><p class="muted">${e(d.set.code)} · ${d.set.cards} cartas · ${new Date(d.set.date + 'T12:00:00').toLocaleDateString('es-MX', { dateStyle: 'long' })}</p></div></div>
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
