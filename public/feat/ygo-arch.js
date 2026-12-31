// Yu-Gi-Oh!: tier list combinada (Omega + torneos oficiales) y ficha de cada arquetipo con su lista promedio,
// cartas que juega (núcleo, flexibles y techs, con sus copias), costo en pesos, enfrentamientos y cómo ganarle.
import { archHref, artUrl } from './ygo.js';
import { iconSVG } from '../icons.js';
import { imgAttrs } from '../img.js';

let ctx;
const e = v => ctx.esc(v);
const pctf = (n, d = 1) => (n == null ? '—' : `${Number(n).toFixed(d)}%`);
const face = (id, img, name) => (id && (img[id] || artUrl(id)) ? `<img class="ygo-face" ${artUrl(id) ? imgAttrs(artUrl(id), 64) : `src="${e(img[id])}"`} alt="" loading="lazy" decoding="async" data-ygo="${e(id)}">`
  : `<span class="deck-ico fallback">${e(String(name || '?')[0])}</span>`);
const TIER_DESC = { 0: 'Domina el formato', 1: 'Para ganar torneos', 2: 'Competitivo', 3: 'Rogue · puede sorprender' };
// Cada tier es una orden del grimorio, con su emblema
const TIER_LORE = { 0: ['Los Primigenios', 'eye'], 1: ['La Corte Dorada', 'crown'], 2: ['Caballeros del Reino', 'swords'], 3: ['Errantes', 'shield'] };
const TIER_TXT = { 0: 'Tier 0', 1: 'Tier 1', 2: 'Tier 2', 3: 'Tier 3' };
const ROLE = { core: 'Núcleo', flex: 'Flexible', tech: 'Tech' };

// Sello de poder: anillo que se llena según el puntaje (0–100)
const seal = (p, cls = '') => { const v = Math.round(Number(p) || 0); return `<span class="power-seal ${cls}" style="--p:${v}" title="Puntaje de poder: ${v} de 100"><b>${v}</b></span>`; };

// Tarjeta de un arquetipo con el arte de su carta principal. Es un <img> de verdad (no fondo CSS) para que el
// navegador pida primero el de los tiers altos (fetchpriority) y deje para después los que no se ven.
const archTile = (a, img, big, eager) => {
  const art = artUrl(a.face);
  const trend = a.omega?.trend;
  return `<a class="arch-tile ${big ? 'big' : ''}" href="${archHref(a.name)}" title="${e(a.name)}">
    <span class="at-art">${art ? `<img ${imgAttrs(art, big ? 360 : 200, { sizes: big ? '(max-width: 700px) 50vw, 360px' : '(max-width: 700px) 34vw, 200px' })} alt="" decoding="async" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'}>` : ''}</span><span class="at-shade"></span>
    ${seal(a.power, 'at-power')}
    ${trend != null && Math.abs(trend) >= 0.5 ? `<span class="at-trend ${trend > 0 ? 'up' : 'down'}" title="Cambio de uso en la ladder en 2 semanas">${trend > 0 ? '▲' : '▼'} ${Math.abs(trend).toFixed(1)}</span>` : ''}
    <span class="at-info"><b>${e(a.name)}</b>
      <small>${[a.omega ? `${pctf(a.omega.share)} ladder` : '', a.omega?.winrate != null ? `${pctf(a.omega.winrate)} WR` : '', a.events ? `${a.events.lists} tops` : ''].filter(Boolean).join(' · ')}</small></span></a>`;
};
// Muestra cada arte con un fundido cuando termina de cargar (mientras tanto, un brillo de carga con el color del tier)
const revealArt = root => root.querySelectorAll('.at-art img, .ah-art img').forEach(im => {
  const box = im.parentNode;
  if (im.complete && im.naturalWidth) return box.classList.add('ok');
  im.addEventListener('load', () => box.classList.add('ok'), { once: true });
  im.addEventListener('error', () => { box.classList.add('ok', 'none'); im.remove(); }, { once: true });
});

// Orden del ranking: el puntaje combinado, solo la ladder de Omega o solo los torneos oficiales
const SORTS = {
  poder: ['Poder', (x, y) => y.power - x.power],
  torneos: ['Torneos', (x, y) => (y.events?.points ?? -1) - (x.events?.points ?? -1) || (y.events?.wins ?? 0) - (x.events?.wins ?? 0) || y.power - x.power],
  ladder: ['Ladder', (x, y) => (y.omega?.share ?? -1) - (x.omega?.share ?? -1) || y.power - x.power],
};
const RANK_VISIBLE = 10;
// Gráfica de uso semanal en la ladder: apagada por ahora (para probar la página sin ella); true la vuelve a mostrar
const SHOW_WEEKLY = false;

// La grande (813 px) reducida a una miniatura se ve granulada; el navegador elige según la densidad de la pantalla
const ygoSrc = v => { const m = /\/img\/ygo\/(?:small|full)\/(\d{1,10})\.jpg$/.exec(String(v || ''));
  return m ? imgAttrs(`/img/ygo/small/${m[1]}.jpg`, 110, { sizes: '(max-width: 700px) 30vw, 110px' }) : `src="${e(String(v || ''))}"`; };
export async function viewTierList(c, params = new URLSearchParams()) {
  ctx = c;
  const { list, images: img, updated_at, weeks = [], ladder_at, events_lists } = await ctx.api('/api/meta/yugioh/archetypes');
  const tiers = [0, 1, 2, 3].map(t => ({ t, list: list.filter(a => a.tier === t) })).filter(g => g.list.length);
  const rest = list.filter(a => a.tier == null);
  // Enlaces viejos: ?fuente=ladder|torneos abren el ranking ya ordenado
  const want = params.get('orden') || params.get('fuente');
  let sort = SORTS[want] ? want : 'poder';

  // Datos destacados
  const om = list.filter(a => a.omega);
  const toBeat = list[0];
  const bestWr = om.filter(a => a.omega.winrate != null && a.omega.games >= 2000).sort((x, y) => y.omega.winrate - x.omega.winrate)[0];
  const riser = om.filter(a => a.omega.trend != null && a.omega.share >= 1).sort((x, y) => y.omega.trend - x.omega.trend)[0];
  const champ = list.filter(a => a.events?.wins).sort((x, y) => y.events.wins - x.events.wins || y.events.top4 - x.events.top4)[0];
  const hl = (label, a, sub, empty = '') => `<a class="stat-tile hl-tile" ${a ? `href="${archHref(a.name)}"` : ''}><span>${label}</span>
    <b class="tile-deck">${a ? `${face(a.face, img, a.name)} ${e(a.name)}` : '—'}</b><small>${a ? sub : empty || ''}</small></a>`;

  ctx.$app.innerHTML = `
    ${ctx.compNav('tier', 'yugioh')}
    <div class="page-head"><div><h1>⚡ Tier list de Yu-Gi-Oh!</h1>
      <p class="muted">Formato TCG · combina la ladder de YGO Omega (uso y win rate) con los torneos oficiales recientes (YGOPRODeck) · actualizado ${new Date(updated_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}</p></div>
      <a class="btn small" href="#/competitivo/yugioh/economicos">💰 Decks económicos</a></div>
    <div class="stat-tiles hl-tiles">
      ${hl('👑 El deck a vencer', toBeat, toBeat ? `poder ${Math.round(toBeat.power)}${toBeat.omega ? ` · ${pctf(toBeat.omega.share)} de la ladder` : ''}` : '')}
      ${hl('🎯 Mejor win rate', bestWr, bestWr ? `${pctf(bestWr.omega.winrate)} esperado en ${Number(bestWr.omega.games).toLocaleString('es-MX')} partidas` : '')}
      ${hl('📈 El que más sube', riser?.omega.trend > 0 ? riser : null, riser ? `+${riser.omega.trend.toFixed(1)} puntos de uso${(weeks?.length || 0) >= 4 ? ' en 2 semanas' : ' contra la semana pasada'}` : '', 'Se calcula al juntar 2 semanas de la ladder (desde el 4 de enero)')}
      ${hl('🏆 Más campeonatos', champ, champ ? `${champ.events.wins} 1.º lugar${champ.events.wins === 1 ? '' : 'es'} · ${champ.events.top4} top 4` : '')}
    </div>
    <div class="tierboard">${tiers.map(g => `<section class="tier-band t${g.t}">
      <header class="tb-head"><span class="tb-emblem">${iconSVG(TIER_LORE[g.t][1])}</span>
        <div><b>Tier ${g.t} <em>· ${TIER_LORE[g.t][0]}</em></b><span>${TIER_DESC[g.t]} · ${g.list.length} arquetipo${g.list.length === 1 ? '' : 's'}</span></div></header>
      <div class="tb-decks ${g.t <= 1 ? 'big' : ''}">${g.list.map((a, i) => archTile(a, img, g.t <= 1, g.t <= 1 || i < 4)).join('')}</div></section>`).join('')}
      ${rest.length ? `<p class="tb-rest"><b>Rogue</b> (menos de 15 de poder): ${rest.map(a => `<a href="${archHref(a.name)}">${e(a.name)}</a>`).join(' · ')}</p>` : ''}
    </div>
    <section class="panel" id="rankPanel"><div class="panel-title"><h2>🏆 Ranking de arquetipos</h2>
        <div class="rank-tools"><div class="segmented" id="rankSort" role="group" aria-label="Ordenar por">${Object.entries(SORTS).map(([k, [t]]) => `<button type="button" data-sort="${k}">${t}</button>`).join('')}</div>
        <input type="search" id="deckFilter" class="mini-search" placeholder="Filtrar…" aria-label="Filtrar arquetipo"></div></div>
      <p class="card-meta" id="rankNote"></p>
      <div class="ledger" role="table" aria-label="Ranking de arquetipos">
        <div class="rk-head" role="row"><span role="columnheader">#</span><span role="columnheader">Arquetipo</span><span role="columnheader">Tier</span><span role="columnheader">Poder</span>
          <span role="columnheader" title="Listas en el top de torneos oficiales recientes">Torneos</span><span role="columnheader" title="% de las partidas en la ladder TCG de Omega y su cambio en 2 semanas">Ladder</span><span role="columnheader" title="Win rate esperado · juego 1 yendo primero / segundo">Win rate</span>
          <span role="columnheader" title="Partidas en la ladder">Partidas</span></div>
        <div id="rankBody" role="rowgroup"></div></div>
      <button type="button" class="btn small rank-toggle" id="rankToggle" hidden></button>
      <details class="card-meta"><summary>¿Cómo se calcula el poder?</summary><p>50 % resultados en torneos oficiales (1.º = 4 puntos, 2.º = 3, top 4 = 2.5, top 8 = 2, otro lugar = 1; los torneos grandes y recientes pesan más),
        30 % uso en la ladder TCG de YGO Omega y 20 % su win rate (46 % = 0, 54 % o más = 100). Tier 0: el primero si le saca 35 % al segundo y pasa de 85; Tier 1: 55 o más; Tier 2: 30; Tier 3: 15. Con menos de 15 queda como <b>Rogue</b>: tiene resultados o uso en la ladder, pero muy poco para entrar a un tier.</p></details>
      <p class="card-meta source-note">Fuentes: <a href="https://omega.duelistsunite.org/statistics?ladder=tcg" target="_blank" rel="noopener">estadísticas de YGO Omega</a>${ladder_at ? ` (calculadas el ${new Date(ladder_at).toLocaleDateString('es-MX')})` : ''}
        y <a href="https://ygoprodeck.com/category/format/tournament%20meta%20decks" target="_blank" rel="noopener">listas de torneo de YGOPRODeck</a>${events_lists ? ` (${events_lists} listas)` : ''}.</p>
    </section>
    ${SHOW_WEEKLY && weeks.length >= 2 && om.some(a => a.omega.weekly?.some(v => v > 0)) ? `<section class="panel">
      <div class="panel-title"><h2>📈 Uso semanal en la ladder</h2>
        <label class="chart-follow"><span>Seguir un deck</span><select id="followDeck" aria-label="Agregar un deck a la gráfica"><option value="">— Solo los 5 más jugados —</option></select></label></div>
      <p class="card-meta chart-note">% de las partidas por semana en la ladder TCG de YGO Omega (temporada actual). Elige un deck para resaltarlo; si no está entre los 5 más jugados se agrega a la gráfica.</p>
      <div id="metaChartBox"></div></section>` : ''}`;
  revealArt(ctx.$app);

  // Ranking: ordenable, con filtro y "Ver todos"
  const body = document.getElementById('rankBody'), toggle = document.getElementById('rankToggle'), filter = document.getElementById('deckFilter');
  let expanded = false;
  const NOTES = { poder: 'Puntaje combinado de 0 a 100 (torneos + ladder + win rate).', ladder: 'Los más jugados en la ladder TCG de YGO Omega.', torneos: 'Los que más resultados tienen en torneos oficiales recientes (lugares ponderados).' };
  const trendTxt = t => (t == null ? '' : Math.abs(t) < 0.5 ? `<i class="rk-trend flat" title="Sin cambio relevante en 2 semanas">≈</i>`
    : `<i class="rk-trend ${t > 0 ? 'up' : 'down'}" title="Cambio de uso en 2 semanas">${t > 0 ? '▲' : '▼'} ${Math.abs(t).toFixed(1)}</i>`);
  const crest = t => (t != null ? `<span class="crest t${t}" title="Tier ${t} · ${TIER_LORE[t][0]}">${iconSVG(TIER_LORE[t][1])}<b>${t}</b></span>` : '<span class="crest rogue" title="Rogue: con resultados, pero menos de 15 de poder">R<small>Rogue</small></span>');
  const row = (a, i) => `<a class="rk-row ${a.tier != null ? `t${a.tier}` : ''}" role="row" href="${archHref(a.name)}" data-name="${e(a.name.toLowerCase())}">
      <span class="rk-rank ${i < 3 ? `top${i + 1}` : ''}" role="cell">${i + 1}</span>
      <span class="rk-arch" role="cell">${face(a.face, img, a.name)}<b>${e(a.name)}</b></span>
      <span class="rk-tier" role="cell" data-label="Tier">${crest(a.tier)}</span>
      <span class="rk-power" role="cell" data-label="Poder" style="--tc:${['var(--yg-crimson)', 'var(--yg-gold-2)', '#7d8790', '#9a5f34'][a.tier] || '#8a7f6a'}">${seal(a.power, 'sm')}</span>
      <span class="rk-stats"><span class="rk-num" role="cell" data-label="Torneos">${a.events ? `<b>${a.events.lists} listas</b><small>${a.events.top4} top 4 · ${a.events.wins} 🏆</small>` : '<em>—</em>'}</span>
      <span class="rk-num" role="cell" data-label="Ladder">${a.omega ? `<b>${pctf(a.omega.share)}</b>${trendTxt(a.omega.trend)}` : '<em>—</em>'}</span>
      <span class="rk-num" role="cell" data-label="Win rate" ${a.omega?.wr_lo != null ? `title="Intervalo 95 %: ${a.omega.wr_lo}–${a.omega.wr_hi} %"` : ''}>${a.omega?.winrate != null
        ? `<b class="${a.omega.winrate >= 52 ? 'good' : a.omega.winrate < 49 ? 'bad' : ''}">${pctf(a.omega.winrate)}</b>${a.omega.first_wr != null ? `<small>1.º ${Math.round(a.omega.first_wr)} · 2.º ${Math.round(a.omega.second_wr)}</small>` : ''}` : '<em>—</em>'}</span>
      <span class="rk-num" role="cell" data-label="Partidas">${a.omega?.games ? `<b>${Number(a.omega.games).toLocaleString('es-MX')}</b>` : '<em>—</em>'}</span>
      </span></a>`;
  const apply = () => {
    const q = filter.value.trim().toLowerCase();
    body.querySelectorAll('.rk-row').forEach((tr, i) => { tr.hidden = q ? !tr.dataset.name.includes(q) : (!expanded && i >= RANK_VISIBLE); });
    const n = body.children.length;
    toggle.hidden = !!q || n <= RANK_VISIBLE;
    toggle.textContent = expanded ? `Ver solo el top ${RANK_VISIBLE}` : `Ver los ${n}`;
  };
  const render = () => {
    const rows = [...list].filter(a => sort === 'ladder' ? a.omega : sort === 'torneos' ? a.events : true).sort(SORTS[sort][1]);
    body.innerHTML = rows.map(row).join('');
    document.querySelectorAll('#rankSort [data-sort]').forEach(b => { b.classList.toggle('active', b.dataset.sort === sort); b.setAttribute('aria-pressed', String(b.dataset.sort === sort)); });
    document.getElementById('rankNote').textContent = NOTES[sort];
    apply();
  };
  document.getElementById('rankSort').addEventListener('click', ev => {
    const b = ev.target.closest('[data-sort]'); if (!b) return;
    sort = b.dataset.sort;
    history.replaceState(null, '', `#/competitivo/yugioh${sort === 'poder' ? '' : `?orden=${sort}`}`);
    render();
  });
  filter.addEventListener('input', apply);
  toggle.addEventListener('click', () => { expanded = !expanded; apply(); });
  render();
  if (sort !== 'poder') document.getElementById('rankPanel').scrollIntoView({ block: 'start' });

  // Gráfica de uso semanal: los 5 más jugados + el deck que quieras seguir (resaltado)
  const box = document.getElementById('metaChartBox');
  if (box) {
    const decks = om.filter(a => a.omega.weekly?.some(v => v > 0)).sort((x, y) => y.omega.share - x.omega.share);
    const top5 = decks.slice(0, 5), sel = document.getElementById('followDeck');
    sel.insertAdjacentHTML('beforeend', decks.map((a, i) => `<option value="${e(a.name)}">${e(a.name)}${i < 5 ? ' (top 5)' : ''}</option>`).join(''));
    const draw = () => {
      const chosen = decks.find(a => a.name === sel.value) || null;
      const shown = chosen && !top5.includes(chosen) ? [...top5, chosen] : top5;
      box.innerHTML = ctx.lineChart('metaChart', { labels: weeks.map(ctx.fmtShort), series: shown.map(a => ({ name: a.name, values: a.omega.weekly })), highlight: chosen ? shown.indexOf(chosen) : -1 });
    };
    if (decks.some(a => a.name === sessionStorage.getItem('metaFollow:ygo'))) sel.value = sessionStorage.getItem('metaFollow:ygo');
    sel.addEventListener('change', () => { sessionStorage.setItem('metaFollow:ygo', sel.value); draw(); });
    draw();
  }
}

const distTxt = c => {
  if (!c.dist) return `×${c.avg}`;
  const n = c.dist.reduce((a, b) => a + b, 0) || 1;
  return c.dist.map((v, i) => [i + 1, Math.round(v / n * 100)]).filter(([, p]) => p >= 5).sort((a, b) => b[1] - a[1]).map(([k, p]) => `${k}× ${p}%`).join(' · ');
};

export async function viewArchetype(c, name, params = new URLSearchParams()) {
  ctx = c;
  const [{ archetype: a, cost, images: img, updated_at, budget }, B] = await Promise.all([
    ctx.api(`/api/meta/yugioh/archetype?name=${encodeURIComponent(name)}`), import('./ygo-budget.js')]);
  const user = ctx.user();
  const sug = a.suggested;
  // Cartas del deck: cada una con su % de listas, rol (núcleo/flexible/tech), copias más jugadas y precio
  const ROLE_TIP = { core: 'en 85 % o más de las listas', flex: 'en 30-85 % de las listas', tech: 'en menos del 30 %: opción para el meta o el side' };
  const copies = x => { if (!x.dist) return `×${x.avg}`; const n = x.dist.reduce((s, v) => s + v, 0) || 1; const k = x.dist.indexOf(Math.max(...x.dist)) + 1;
    return `<span title="${distTxt(x)}">×${k} en el ${Math.round(x.dist[k - 1] / n * 100)} %</span>`; };
  const ucard = (x, i) => `<article class="usage-card ygo" data-kind="${e(x.kind || '')}">
      <button type="button" class="uc-img" data-ygo="${e(x.id)}" data-ygo-link>
        <img src="${e(img[x.id] || `/img/ygo/small/${x.id}.jpg`)}" alt="" loading="lazy" decoding="async" onerror="this.style.display='none'">
        <span class="uc-seal">${i + 1}</span>${x.role ? `<span class="uc-ribbon ${x.role}" title="${ROLE_TIP[x.role]}">${ROLE[x.role]}</span>` : ''}</button>
      <b class="one-line" title="${e(x.name)}">${e(x.name)}</b>
      <div class="uc-bar"><i style="width:${Math.min(100, x.pct)}%"></i></div>
      <div class="uc-stats"><span><b>${Math.round(x.pct)} %</b> de las listas</span>${copies(x)}</div>
      ${x.price ? `<div class="uc-sub"><span class="uc-price" data-usd="${x.price}">US$${Number(x.price).toFixed(2)}</span></div>` : ''}
    </article>`;
  const CSECS = [['main', 'Main Deck'], ['extra', 'Extra Deck'], ['side', 'Side Deck']].filter(([k]) => a.cards?.[k]?.length);
  const best = a.matchups.slice(0, 4), worst = a.matchups.slice(-4).reverse();
  ctx.$app.innerHTML = `
    ${ctx.compNav('tier', 'yugioh')}
    <header class="arch-hero">
      <span class="ah-art">${artUrl(a.face) ? `<img ${imgAttrs(artUrl(a.face), 640, { sizes: '100vw' })} alt="" decoding="async" fetchpriority="high">` : ''}</span><span class="ah-shade"></span>
      <div class="ah-content">
        <a class="ah-back" href="#/competitivo/yugioh">← Tier list</a>
        <div class="ah-badges">${a.tier != null ? `<span class="tier t${a.tier}">${iconSVG(TIER_LORE[a.tier][1])} ${TIER_TXT[a.tier]} · ${TIER_LORE[a.tier][0]}</span>` : '<span class="tier">Sin tier</span>'}<span class="ah-rank">#${a.rank} de ${a.total}</span></div>
        <h1>${e(a.name)}</h1>
        <p>Datos del ${new Date(updated_at).toLocaleDateString('es-MX', { dateStyle: 'long' })}</p>
      </div>
      <div class="ah-power">${seal(a.power, `big${a.tier === 0 ? ' t0' : ''}`)}<small>poder</small></div>
    </header>
    <div class="stat-tiles">
      <div class="stat-tile"><span>Uso en la ladder (Omega)</span><b>${a.omega ? pctf(a.omega.share) : '—'}</b><small>${a.omega?.trend != null ? `${a.omega.trend > 0 ? '▲ +' : '▼ '}${a.omega.trend.toFixed(1)} en 2 semanas` : ''}</small></div>
      <div class="stat-tile"><span>Win rate esperado</span><b>${a.omega?.winrate != null ? pctf(a.omega.winrate) : '—'}</b><small>${a.omega?.first_wr != null ? `1.º ${pctf(a.omega.first_wr, 0)} · 2.º ${pctf(a.omega.second_wr, 0)}` : ''}</small></div>
      <div class="stat-tile"><span>Torneos oficiales</span><b>${a.events ? a.events.lists : 0}</b><small>${a.events ? `listas en el top · ${a.events.top4} top 4 · ${a.events.wins} 🏆` : 'sin tops recientes'}</small></div>
      <div class="stat-tile"><span>Costo de la lista promedio</span><b>${cost.mxn ? ctx.money(Math.round(cost.mxn)) : '—'}</b><small>${budget?.levels?.eco ? `<button type="button" class="linkish" id="goBudget">🪙 versión económica: ${ctx.money(Math.round(budget.levels.eco.mxn))} →</button>` : 'Main + Extra, precio más bajo de TCGplayer'}</small></div>
    </div>
    ${a.omega?.weekly?.some(v => v > 0) && a.weeks.length >= 2 ? `<section class="panel"><div class="panel-title"><h2>📈 Uso semanal en la ladder</h2></div><div id="archChart"></div></section>` : ''}

    ${sug ? `<section class="panel"><div class="panel-title"><h2>📋 Lista promedio</h2>
        <span class="card-meta">Armada con las cartas que más se juegan y sus copias más comunes (${a.cards.lists} listas de torneo)</span></div>
      <div class="arch-actions">
        ${user ? '<button type="button" class="btn primary small" id="copyDeck">📚 Copiar a mis decks</button>' : '<a class="btn primary small" href="#/login">Entra para copiarla a tus decks</a>'}
        <button type="button" class="btn small" id="copyTxt">📋 Copiar en texto</button>
      </div>
      <div class="sug-list">${[['main', 'Main Deck'], ['extra', 'Extra Deck'], ['side', 'Side Deck']].map(([k, t]) => sug[k].length ? `<div><h3>${t} <small>${sug[k].reduce((n, x) => n + x.qty, 0)}</small></h3>
        <div class="vdeck">${sug[k].map(x => `<button type="button" class="vcard k-${e(x.kind || '')}" data-ygo="${e(x.id)}" title="${e(x.name)}">
          ${img[x.id] ? `<img ${ygoSrc(img[x.id])} alt="${e(x.name)}" loading="lazy" decoding="async">` : `<span class="vc-name">${e(x.name)}</span>`}
          <span class="vc-qty">×${x.qty}</span>${x.limit < 3 ? ctx.banBadge(x.limit, true) : ''}</button>`).join('')}</div></div>` : '').join('')}</div>
    </section>` : ''}
    ${B.budgetSection(ctx, a.name, budget)}
    ${CSECS.length ? `<section class="panel" id="archCards"><div class="panel-title"><h2>🃏 Cartas que juega</h2><span class="card-meta">En ${a.cards.lists} listas de torneo recientes · % de listas y copias más jugadas</span></div>
      <div class="cu-row">
        <div class="cu-tabs" role="tablist" aria-label="Sección del deck">${CSECS.map(([k, t], i) => `<button type="button" role="tab" class="cu-tab ${i ? '' : 'on'}" aria-selected="${!i}" data-sec="${k}">${t}<small>${a.cards[k].length}</small></button>`).join('')}</div>
        <div class="cu-kinds" role="group" aria-label="Tipo de carta">${[['', 'Todas'], ['monster', 'Monstruos'], ['spell', 'Mágicas'], ['trap', 'Trampas']].map(([k, t], i) => `<button type="button" class="cu-kind k-${k || 'all'} ${i ? '' : 'on'}" data-tipo="${k}">${t}</button>`).join('')}</div>
      </div>
      <div class="cu-legend">${Object.entries(ROLE).map(([k, t]) => `<span><span class="uc-ribbon ${k} inline">${t}</span> ${ROLE_TIP[k]}</span>`).join('')}</div>
      ${CSECS.map(([k], i) => `<div class="usage-grid ygo" data-sec-grid="${k}" ${i ? 'hidden' : ''}>${a.cards[k].map(ucard).join('')}</div>`).join('')}
    </section>` : ''}

    ${a.matchups.length ? `<section class="panel"><div class="panel-title"><h2>⚔️ Enfrentamientos</h2><span class="card-meta">Ladder TCG de YGO Omega</span></div>
      <div class="mu-split"><div><h3>Mejores</h3><ul class="mu-list">${best.map(m => `<li><a href="${archHref(m.vs)}">${e(m.vs)}</a><b class="wr good">${pctf(m.wr)}</b><small>${m.games} partidas</small></li>`).join('')}</ul></div>
        <div><h3>Peores</h3><ul class="mu-list">${worst.map(m => `<li><a href="${archHref(m.vs)}">${e(m.vs)}</a><b class="wr ${m.wr < 50 ? 'bad' : ''}">${pctf(m.wr)}</b><small>${m.games} partidas</small></li>`).join('')}</ul></div></div>
      <p><a href="#/competitivo/yugioh/enfrentamientos">Ver la matriz completa y el comparador →</a></p></section>` : ''}

    ${a.techs_against.length ? `<section class="panel"><div class="panel-title"><h2>🛡️ Cómo ganarle</h2><span class="card-meta">Cartas que le bajan el % de victorias a ${e(a.name)}</span></div>
      <ul class="tech-against">${a.techs_against.map(t => `<li data-ygo="${e(t.id)}" data-ygo-link><b>${e(t.name)}</b><span>${e(t.kind || '')}</span><b class="wr good">−${t.lift.toFixed(1)} pts</b></li>`).join('')}</ul>
      <p><a href="#/competitivo/yugioh/enfrentamientos">Ver por qué funciona cada una →</a></p></section>` : ''}

    ${a.tops.length ? `<section class="panel"><div class="panel-title"><h2>🏟️ Resultados recientes</h2><a class="btn small" href="#/competitivo/yugioh/explorador?deck=${encodeURIComponent(a.name)}">🔎 Ver todas sus listas</a></div>
      <ul class="arch-tops">${a.tops.map(t => `<li><span class="place">${t.place_n === 1 ? '🏆' : e(t.placing)}</span><div><b>${e(t.event)}</b><small>${e(t.player || '')}${t.players ? ` · ${t.players} jugadores` : ''}${t.date ? ` · ${ctx.fmtShort(t.date)}` : ''}</small></div></li>`).join('')}</ul>
      <p><a href="#/competitivo/yugioh/torneos">Ver las listas completas →</a></p></section>` : ''}`;

  revealArt(ctx.$app);
  B.mountBudget(ctx, a.name, budget);
  document.getElementById('goBudget')?.addEventListener('click', () => document.getElementById('budget')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  if (params.get('ver') === 'economica') setTimeout(() => document.getElementById('budget')?.scrollIntoView({ block: 'start' }), 300);
  // Cartas que juega: pestañas de sección y filtro por tipo (solo en el Main)
  const cardsBox = document.getElementById('archCards');
  if (cardsBox) {
    let csec = CSECS[0][0], ckind = '';
    const applyCards = () => {
      cardsBox.querySelectorAll('[data-sec-grid]').forEach(g => { g.hidden = g.dataset.secGrid !== csec; });
      cardsBox.querySelector('.cu-kinds').hidden = csec !== 'main';
      cardsBox.querySelectorAll(`[data-sec-grid="${csec}"] .usage-card`).forEach(c => { c.hidden = csec === 'main' && !!ckind && c.dataset.kind !== ckind; });
    };
    cardsBox.querySelector('.cu-tabs').addEventListener('click', ev => { const b = ev.target.closest('[data-sec]'); if (!b) return; csec = b.dataset.sec;
      cardsBox.querySelectorAll('.cu-tab').forEach(t => { t.classList.toggle('on', t === b); t.setAttribute('aria-selected', t === b); }); applyCards(); });
    cardsBox.querySelector('.cu-kinds').addEventListener('click', ev => { const b = ev.target.closest('[data-tipo]'); if (!b) return; ckind = b.dataset.tipo;
      cardsBox.querySelectorAll('.cu-kind').forEach(t => t.classList.toggle('on', t === b)); applyCards(); });
    ctx.api('/api/fx').then(r => { const rate = r.fx?.rate; if (rate) cardsBox.querySelectorAll('.uc-price').forEach(s => { s.textContent = ctx.money(Math.round(Number(s.dataset.usd) * rate * 100) / 100); }); }).catch(() => {});
  }
  const chart = document.getElementById('archChart');
  if (chart) chart.innerHTML = ctx.lineChart('archLine', { labels: a.weeks.map(ctx.fmtShort), series: [{ name: a.name, values: a.omega.weekly }], height: 220 });
  if (!sug) return;
  const all = [...sug.main.map(x => ({ ...x, section: 'main' })), ...sug.extra.map(x => ({ ...x, section: 'extra' })), ...sug.side.map(x => ({ ...x, section: 'side' }))];
  document.getElementById('copyTxt').addEventListener('click', async () => {
    const txt = [['main', 'Main Deck'], ['extra', 'Extra Deck'], ['side', 'Side Deck']].map(([k, t]) => sug[k].length ? `${t}:\n${sug[k].map(x => `${x.qty} ${x.name}`).join('\n')}` : '').filter(Boolean).join('\n\n');
    try { await navigator.clipboard.writeText(txt); ctx.toast('Lista copiada'); } catch { prompt('Copia la lista:', txt); }
  });
  document.getElementById('copyDeck')?.addEventListener('click', async ev => {
    ev.currentTarget.disabled = true;
    try {
      const deck = await ctx.deckFromIds(`${a.name} (lista promedio)`, all);
      ctx.toast('Deck creado'); ctx.go(`#/decks/${deck.id}/editar`);
    } catch (err) { ctx.toast(err.message); ev.currentTarget.disabled = false; }
  });
}

// ---------- OCG: el futuro del meta ----------
// En Japón y Asia (OCG) las cartas salen meses antes que en el TCG: sus torneos muestran qué decks y cartas vienen,
// y su banlist qué podría castigar KONAMI aquí.
const LIM = { 0: ['ban0', 'Prohibida'], 1: ['ban1', 'Limitada'], 2: ['ban2', 'Semilimitada'], 3: ['ban3', 'Sin límite'] };
const limChip = (l, where) => `<span class="lim-chip ${LIM[l][0]}" title="${LIM[l][1]} en ${where}"><small>${where}</small>${LIM[l][1]}</span>`;
const STATUS = { nuevo: ['st-new', 'Aún no se juega en TCG'], sube: ['st-up', 'Más fuerte en OCG que en TCG'], baja: ['st-down', 'Más débil en OCG'], igual: ['st-eq', 'Parecido en los dos'] };
const daysAgo = d => { const n = Math.round((Date.now() - Date.parse(d)) / 864e5); return n <= 0 ? 'hoy' : n === 1 ? 'hace 1 día' : n < 60 ? `hace ${n} días` : `hace ${Math.round(n / 30)} meses`; };
const cardImg = (c, w = 110) => `<button type="button" class="oc-card" data-ygo="${e(c.id)}" title="${e(c.name)}">
  <img ${imgAttrs(`/img/ygo/small/${c.id}.jpg`, w, { sizes: `(max-width: 700px) 28vw, ${w}px` })} alt="${e(c.name)}" loading="lazy" decoding="async">${c.ocg_only ? '<i class="oc-new" title="Aún no sale en TCG">OCG</i>' : ''}</button>`;

export async function viewOcg(c) {
  ctx = c;
  ctx.$app.innerHTML = `${ctx.compNav('ocg', 'yugioh')}<p class="muted">Leyendo los torneos de Japón y Asia…</p>`;
  const s = await ctx.api('/api/meta/yugioh/ocg');
  const A = s.archetypes || [];
  const tiers = [1, 2, 3].map(t => ({ t, list: A.filter(a => a.tier === t) })).filter(g => g.list.length);
  const coming = A.filter(a => a.status === 'nuevo' && a.lists >= 3)[0];
  const stricter = s.banlist?.stricter || [];
  const risky = stricter.filter(b => b.tcg_use >= 5);
  const fmt = d => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : '');
  const tile = (a, big, eager) => {
    const art = artUrl(a.cover), st = STATUS[a.status];
    return `<button type="button" class="arch-tile oc-tile ${big ? 'big' : ''}" data-arch="${e(a.name)}" title="${e(a.name)}">
      <span class="at-art">${art ? `<img ${imgAttrs(art, big ? 360 : 200, { sizes: big ? '(max-width: 700px) 50vw, 360px' : '(max-width: 700px) 34vw, 200px' })} alt="" decoding="async" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'}>` : ''}</span><span class="at-shade"></span>
      ${st ? `<span class="oc-status ${st[0]}">${a.status === 'nuevo' ? '✦ Llega al TCG' : a.status === 'sube' ? '▲ Sube' : a.status === 'baja' ? '▼ Baja' : '≈ Igual'}</span>` : ''}
      <span class="at-info"><b>${e(a.name)}</b><small>${pctf(a.share)} de las listas · ${a.wins} 1.º · ${a.top4} top 4${a.tcg_share != null ? ` · TCG ${pctf(a.tcg_share)}` : ''}</small></span></button>`;
  };
  ctx.$app.innerHTML = `
    ${ctx.compNav('ocg', 'yugioh')}
    <div class="page-head"><div><h1>🔮 OCG · el futuro del meta</h1>
      <p class="muted">Japón y Asia reciben las cartas meses antes que el TCG: lo que gana allá hoy es una pista de lo que viene aquí.
        ${s.lists} listas de torneo del ${fmt(s.since)} al ${fmt(s.until)} (${s.by_format?.ocg || 0} de Japón · ${s.by_format?.ae || 0} de Asia en inglés) · actualizado ${new Date(s.updated_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}</p></div></div>
    <div class="stat-tiles hl-tiles">
      ${A[0] ? `<button type="button" class="stat-tile hl-tile" data-arch="${e(A[0].name)}"><span>👑 El deck a vencer en OCG</span><b class="tile-deck">${face(A[0].cover, {}, A[0].name)} ${e(A[0].name)}</b><small>${pctf(A[0].share)} de las listas · ${A[0].wins} campeonatos</small></button>` : ''}
      ${coming ? `<button type="button" class="stat-tile hl-tile" data-arch="${e(coming.name)}"><span>✦ El que viene al TCG</span><b class="tile-deck">${face(coming.cover, {}, coming.name)} ${e(coming.name)}</b><small>${pctf(coming.share)} en OCG · aún no aparece en torneos TCG</small></button>` : ''}
      ${s.incoming?.[0] ? `<button type="button" class="stat-tile hl-tile" data-go="ocgIncoming"><span>🃏 La carta más esperada</span><b class="tile-deck">${face(s.incoming[0].id, {}, s.incoming[0].name)} ${e(s.incoming[0].name)}</b><small>en el ${pctf(s.incoming[0].pct)} de las listas OCG · salió allá ${daysAgo(s.incoming[0].ocg_date)}</small></button>` : ''}
      ${s.banlist ? `<button type="button" class="stat-tile hl-tile" data-go="ocgBan"><span>⚠️ Cartas en riesgo</span><b>${risky.length}</b><small>se juegan en el TCG y OCG ya las restringió (${stricter.length} más duras allá)</small></button>` : ''}
    </div>
    <div class="tierboard">${tiers.map(g => `<section class="tier-band t${g.t}">
      <header class="tb-head"><span class="tb-emblem">${iconSVG(TIER_LORE[g.t][1])}</span>
        <div><b>Tier ${g.t} <em>· ${TIER_LORE[g.t][0]}</em></b><span>${g.t === 1 ? 'Dominan los torneos de OCG' : g.t === 2 ? 'Competitivos allá' : 'Con resultados'} · ${g.list.length} deck${g.list.length === 1 ? '' : 's'}</span></div></header>
      <div class="tb-decks ${g.t <= 1 ? 'big' : ''}">${g.list.map((a, i) => tile(a, g.t <= 1, g.t <= 1 || i < 4)).join('')}</div></section>`).join('')}</div>
    <section class="panel oc-detail" id="ocgDetail" hidden></section>
    ${s.incoming?.length ? `<section class="panel" id="ocgIncoming"><div class="panel-title"><h2>🃏 Cartas que vienen en camino</h2></div>
      <p class="card-meta">Ya se juegan en OCG pero todavía no salen en el TCG. Ordenadas por el % de listas OCG que las usan: las de arriba son las que más van a mover el meta (y su precio) cuando lleguen.</p>
      <div class="oc-grid">${s.incoming.map(x => `<figure class="oc-item">${cardImg(x, 120)}<figcaption><b>${e(x.name)}</b>
        <small>${pctf(x.pct)} de las listas · salió en OCG ${daysAgo(x.ocg_date)}</small><small class="oc-archs">${x.archetypes.map(a => e(a)).join(' · ')}</small></figcaption></figure>`).join('')}</div></section>` : ''}
    ${s.banlist ? `<section class="panel" id="ocgBan"><div class="panel-title"><h2>⚖️ Banlist OCG vs TCG</h2></div>
      <p class="card-meta">KONAMI maneja una lista distinta en cada región, pero cuando una carta ya se castigó en OCG y en el TCG se juega mucho, es buena idea no invertir de más en ella.</p>
      <h3 class="oc-h3">⚠️ Más restringidas en OCG <span class="muted">(${stricter.length})</span></h3>
      <div class="oc-ban" id="ocBanList">${stricter.map((b, i) => `<div ${i >= 12 ? 'hidden' : ''} class="oc-ban-row ${b.tcg_use >= 5 ? 'risk' : ''}" data-ygo="${e(b.id)}">
        <img ${imgAttrs(`/img/ygo/art/${b.id}.jpg`, 44)} alt="" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">
        <span class="ob-name"><b>${e(b.name)}</b><small>${b.tcg_use ? `En el ${pctf(b.tcg_use)} de las listas TCG${b.tcg_use >= 5 ? ' · en riesgo' : ''}` : 'Poco jugada en el TCG ahora'}</small></span>
        ${limChip(b.ocg, 'OCG')}${limChip(b.tcg, 'TCG')}</div>`).join('')}</div>
      ${stricter.length > 12 ? `<button type="button" class="btn small" id="ocBanMore">Ver las ${stricter.length}</button>` : ''}
      ${s.banlist.looser?.length ? `<details class="oc-more"><summary>🔓 Más libres en OCG que en TCG (${s.banlist.looser.length}) · podrían volver</summary>
        <div class="oc-ban">${s.banlist.looser.map(b => `<div class="oc-ban-row" data-ygo="${e(b.id)}"><img ${imgAttrs(`/img/ygo/art/${b.id}.jpg`, 44)} alt="" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">
          <span class="ob-name"><b>${e(b.name)}</b></span>${limChip(b.ocg, 'OCG')}${limChip(b.tcg, 'TCG')}</div>`).join('')}</div></details>` : ''}
    </section>` : ''}
    ${s.events?.length ? `<section class="panel"><div class="panel-title"><h2>🏯 Torneos recientes de OCG</h2></div>
      <div class="oc-events">${s.events.map(ev => `<article class="oc-event"><header><b>${e(ev.name)}</b><small>${fmt(ev.date)}${ev.players ? ` · ${ev.players} jugadores` : ''} · ${ev.src === 'ae' ? 'Asia (inglés)' : 'Japón'}</small></header>
        <ol>${ev.top.slice(0, 4).map(x => `<li>${face(x.cover, {}, x.archetype)}<span><b>${e(x.archetype)}</b><small>${e(x.placing || '')}${x.name ? ` · ${e(x.name)}` : ''}</small></span>${x.url ? `<a href="${e(x.url)}" target="_blank" rel="noopener" title="Ver la lista en YGOPRODeck">↗</a>` : ''}</li>`).join('')}</ol></article>`).join('')}</div></section>` : ''}
    <p class="card-meta source-note">Fuentes: <a href="https://ygoprodeck.com/category/format/tournament%20meta%20decks%20ocg" target="_blank" rel="noopener">listas de torneo OCG de YGOPRODeck</a> y su base de cartas (fechas de salida en OCG y TCG, banlist OCG). Comparado con ${s.tcg_lists} listas recientes del TCG.</p>`;
  revealArt(ctx.$app);

  const detail = document.getElementById('ocgDetail');
  const show = name => {
    const a = A.find(x => x.name === name); if (!a) return;
    const st = STATUS[a.status];
    detail.hidden = false;
    detail.innerHTML = `<div class="panel-title"><h2>${face(a.cover, {}, a.name)} ${e(a.name)}</h2><button type="button" class="btn small ghost" id="ocClose">Cerrar</button></div>
      <div class="oc-kpis"><span><b>${pctf(a.share)}</b><small>de las listas OCG</small></span><span><b>${a.lists}</b><small>listas</small></span><span><b>${a.wins}</b><small>campeonatos</small></span><span><b>${a.top4}</b><small>top 4</small></span>
        <span><b>${a.tcg_share != null ? pctf(a.tcg_share) : '—'}</b><small>en el TCG</small></span></div>
      ${st ? `<p class="oc-verdict ${st[0]}">${a.status === 'nuevo' ? `Todavía no aparece en los torneos del TCG. ${a.new_cards.length ? `Le faltan cartas que aún no salen aquí: cuando lleguen, puede entrar directo al meta.` : 'Podría llegar con el próximo set o simplemente no se está jugando aquí.'}`
        : a.status === 'sube' ? 'Allá rinde más que aquí: probablemente sus cartas nuevas de OCG lo hacen más fuerte. Vale la pena seguirlo.'
        : a.status === 'baja' ? 'En OCG pierde fuerza frente a los decks nuevos: puede bajar en el TCG cuando lleguen.' : 'Se juega parecido en las dos regiones.'}</p>` : ''}
      ${a.new_cards.length ? `<h3 class="oc-h3">✦ Cartas que aún no salen en el TCG</h3><div class="oc-row">${a.new_cards.map(x => `<figure class="oc-item">${cardImg({ ...x, ocg_only: true }, 110)}<figcaption><b>${e(x.name)}</b><small>${pctf(x.pct)} de sus listas</small></figcaption></figure>`).join('')}</div>` : ''}
      ${a.core.length ? `<h3 class="oc-h3">Núcleo (Main Deck)</h3><div class="oc-row">${a.core.map(x => `<figure class="oc-item">${cardImg(x, 100)}<figcaption><small>${x.avg}× · ${pctf(x.pct, 0)}</small></figcaption></figure>`).join('')}</div>` : ''}
      ${a.extra.length ? `<h3 class="oc-h3">Extra Deck</h3><div class="oc-row">${a.extra.map(x => `<figure class="oc-item">${cardImg(x, 100)}<figcaption><small>${pctf(x.pct, 0)}</small></figcaption></figure>`).join('')}</div>` : ''}
      <p class="oc-links"><a class="btn small" href="#/competitivo/yugioh/explorador?fmt=ocg&deck=${encodeURIComponent(a.name)}">🔎 Ver sus listas de OCG</a>
        ${a.tcg_share != null ? `<a class="btn small" href="${archHref(a.name)}">Ver cómo se juega en el TCG →</a>` : ''}</p>`;
    document.getElementById('ocClose').addEventListener('click', () => { detail.hidden = true; });
    detail.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  ctx.$app.querySelectorAll('[data-arch]').forEach(b => b.addEventListener('click', () => show(b.dataset.arch)));
  // (no son enlaces #: el router usa el hash)
  ctx.$app.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => document.getElementById(b.dataset.go)?.scrollIntoView({ behavior: 'smooth', block: 'start' })));
  document.getElementById('ocBanMore')?.addEventListener('click', ev => { document.querySelectorAll('#ocBanList > [hidden]').forEach(x => { x.hidden = false; }); ev.currentTarget.remove(); });
}
