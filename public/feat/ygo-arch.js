// Yu-Gi-Oh!: tier list combinada (Omega + torneos oficiales) y ficha de cada arquetipo con su lista promedio,
// proporciones de copias, costo en pesos, qué te falta según tu colección y dónde comprarlo en el mercado.
import { archHref, artUrl } from './ygo.js';
import { iconSVG } from '../icons.js';

let ctx;
const e = v => ctx.esc(v);
const pctf = (n, d = 1) => (n == null ? '—' : `${Number(n).toFixed(d)}%`);
const face = (id, img, name) => (id && img[id] ? `<img class="ygo-face" src="${e(img[id])}" alt="" loading="lazy" data-ygo="${e(id)}">`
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
    <span class="at-art">${art ? `<img src="${e(art)}" alt="" decoding="async" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'}>` : ''}</span><span class="at-shade"></span>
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

export async function viewTierList(c) {
  ctx = c;
  const { list, images: img, updated_at } = await ctx.api('/api/meta/yugioh/archetypes');
  const tiers = [0, 1, 2, 3].map(t => ({ t, list: list.filter(a => a.tier === t) })).filter(g => g.list.length);
  const rest = list.filter(a => a.tier == null);
  ctx.$app.innerHTML = `
    ${ctx.compNav('tier', 'yugioh')}
    <div class="page-head"><div><h1>⚡ Tier list de Yu-Gi-Oh!</h1>
      <p class="muted">Formato TCG · combina la ladder de YGO Omega (uso y win rate) con los torneos oficiales recientes (YGOPRODeck) · actualizado ${new Date(updated_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}</p></div></div>
    <div class="tierboard">${tiers.map(g => `<section class="tier-band t${g.t}">
      <header class="tb-head"><span class="tb-emblem">${iconSVG(TIER_LORE[g.t][1])}</span>
        <div><b>Tier ${g.t} <em>· ${TIER_LORE[g.t][0]}</em></b><span>${TIER_DESC[g.t]} · ${g.list.length} arquetipo${g.list.length === 1 ? '' : 's'}</span></div></header>
      <div class="tb-decks ${g.t <= 1 ? 'big' : ''}">${g.list.map((a, i) => archTile(a, img, g.t <= 1, g.t <= 1 || i < 4)).join('')}</div></section>`).join('')}
      ${rest.length ? `<p class="tb-rest">También con resultados: ${rest.map(a => `<a href="${archHref(a.name)}">${e(a.name)}</a>`).join(' · ')}</p>` : ''}
    </div>
    <section class="panel"><div class="panel-title"><h2>📊 Puntaje de poder</h2><span class="card-meta">De 0 a 100, contra el arquetipo más fuerte</span></div>
      <div class="table-wrap"><table class="meta-table rtable"><thead><tr><th>#</th><th>Arquetipo</th><th>Poder</th><th>Tier</th><th title="Listas en el top de torneos oficiales recientes">Torneos</th><th title="Uso en la ladder de Omega">Ladder</th><th>Win rate</th><th>Tops</th></tr></thead>
      <tbody>${list.map((a, i) => `<tr><td class="rank" data-label="#">${i + 1}</td><td class="rt-main"><a class="deck-cell" href="${archHref(a.name)}">${face(a.face, img, a.name)}<b>${e(a.name)}</b></a></td>
        <td class="share-cell" data-label="Poder"><span class="share-bar"><i style="width:${a.power}%"></i></span>${a.power}</td>
        <td data-label="Tier">${a.tier != null ? `<span class="tier t${a.tier}">${TIER_TXT[a.tier]}</span>` : '—'}</td>
        <td data-label="Torneos">${a.events ? `${a.events.lists} listas` : '—'}</td><td data-label="Ladder">${a.omega ? pctf(a.omega.share) : '—'}</td>
        <td data-label="Win rate">${a.omega?.winrate != null ? pctf(a.omega.winrate) : '—'}</td><td data-label="Tops">${a.events ? `${a.events.top4} top 4 · ${a.events.wins} 🏆` : '—'}</td></tr>`).join('')}</tbody></table></div>
      <details class="card-meta"><summary>¿Cómo se calcula?</summary><p>50 % resultados en torneos oficiales (1.º = 4 puntos, 2.º = 3, top 4 = 2.5, top 8 = 2, otro lugar = 1; los torneos grandes y recientes pesan más),
        30 % uso en la ladder TCG de YGO Omega y 20 % su win rate (46 % = 0, 54 % o más = 100). Tier 0: el primero si le saca 35 % al segundo y pasa de 85; Tier 1: 55 o más; Tier 2: 30; Tier 3: 15.</p></details>
    </section>`;
  revealArt(ctx.$app);
}

const distTxt = c => {
  if (!c.dist) return `×${c.avg}`;
  const n = c.dist.reduce((a, b) => a + b, 0) || 1;
  return c.dist.map((v, i) => [i + 1, Math.round(v / n * 100)]).filter(([, p]) => p >= 5).sort((a, b) => b[1] - a[1]).map(([k, p]) => `${k}× ${p}%`).join(' · ');
};

export async function viewArchetype(c, name) {
  ctx = c;
  const { archetype: a, cost, images: img, updated_at } = await ctx.api(`/api/meta/yugioh/archetype?name=${encodeURIComponent(name)}`);
  const user = ctx.user();
  const sug = a.suggested;
  const usageRow = (x, sec) => `<li data-ygo="${e(x.id)}" data-ygo-link>
      ${img[x.id] ? `<img src="${e(img[x.id])}" alt="" loading="lazy">` : '<span class="no-img"></span>'}
      <div><b class="one-line">${e(x.name)}</b><small>${distTxt(x)}</small></div>
      <span class="uc-role ${x.role} inline">${ROLE[x.role]}</span><b class="pct">${pctf(x.pct, 0)}</b></li>`;
  const section = (title, list, sec) => (list?.length ? `<div class="arch-sec"><h3>${title}</h3><ul class="arch-cards">${list.map(x => usageRow(x, sec)).join('')}</ul></div>` : '');
  const best = a.matchups.slice(0, 4), worst = a.matchups.slice(-4).reverse();
  ctx.$app.innerHTML = `
    ${ctx.compNav('tier', 'yugioh')}
    <header class="arch-hero">
      <span class="ah-art">${artUrl(a.face) ? `<img src="${e(artUrl(a.face))}" alt="" decoding="async" fetchpriority="high">` : ''}</span><span class="ah-shade"></span>
      <div class="ah-content">
        <a class="ah-back" href="#/competitivo/yugioh?fuente=tier">← Tier list</a>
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
      <div class="stat-tile"><span>Costo de la lista promedio</span><b>${cost.mxn ? ctx.money(Math.round(cost.mxn)) : '—'}</b><small>Main + Extra, precio más bajo de TCGplayer</small></div>
    </div>
    ${a.omega?.weekly?.some(v => v > 0) && a.weeks.length >= 2 ? `<section class="panel"><div class="panel-title"><h2>📈 Uso semanal en la ladder</h2></div><div id="archChart"></div></section>` : ''}

    ${sug ? `<section class="panel"><div class="panel-title"><h2>📋 Lista promedio</h2>
        <span class="card-meta">Armada con las cartas que más se juegan y sus copias más comunes (${a.cards.lists} listas de torneo)</span></div>
      <div class="arch-actions">
        ${user ? '<button type="button" class="btn primary small" id="copyDeck">📚 Copiar a mis decks</button>' : '<a class="btn primary small" href="#/login">Entra para copiarla a tus decks</a>'}
        <button type="button" class="btn small" id="needBtn">🛒 Qué me falta y dónde comprarlo</button>
        <button type="button" class="btn small" id="copyTxt">📋 Copiar en texto</button>
      </div>
      <div class="sug-list">${[['main', 'Main Deck'], ['extra', 'Extra Deck'], ['side', 'Side Deck']].map(([k, t]) => sug[k].length ? `<div><h3>${t} <small>${sug[k].reduce((n, x) => n + x.qty, 0)}</small></h3>
        <div class="vdeck">${sug[k].map(x => `<button type="button" class="vcard k-${e(x.kind || '')}" data-ygo="${e(x.id)}" title="${e(x.name)}">
          ${img[x.id] ? `<img src="${e(img[x.id])}" alt="${e(x.name)}" loading="lazy">` : `<span class="vc-name">${e(x.name)}</span>`}
          <span class="vc-qty">×${x.qty}</span>${x.limit < 3 ? ctx.banBadge(x.limit, true) : ''}</button>`).join('')}</div></div>` : '').join('')}</div>
      <div id="needBox"></div>
    </section>
    <section class="panel"><div class="panel-title"><h2>🃏 Proporciones</h2><span class="card-meta">% de listas que juegan la carta y con cuántas copias</span></div>
      <div class="arch-grid">${section('Main Deck', a.cards.main, 'main')}${section('Extra Deck', a.cards.extra, 'extra')}${section('Side Deck', a.cards.side, 'side')}</div></section>` : ''}

    ${a.matchups.length ? `<section class="panel"><div class="panel-title"><h2>⚔️ Enfrentamientos</h2><span class="card-meta">Ladder TCG de YGO Omega</span></div>
      <div class="mu-split"><div><h3>Mejores</h3><ul class="mu-list">${best.map(m => `<li><a href="${archHref(m.vs)}">${e(m.vs)}</a><b class="wr good">${pctf(m.wr)}</b><small>${m.games} partidas</small></li>`).join('')}</ul></div>
        <div><h3>Peores</h3><ul class="mu-list">${worst.map(m => `<li><a href="${archHref(m.vs)}">${e(m.vs)}</a><b class="wr ${m.wr < 50 ? 'bad' : ''}">${pctf(m.wr)}</b><small>${m.games} partidas</small></li>`).join('')}</ul></div></div>
      <p><a href="#/competitivo/yugioh/enfrentamientos">Ver la matriz completa y el comparador →</a></p></section>` : ''}

    ${a.techs_against.length ? `<section class="panel"><div class="panel-title"><h2>🛡️ Cómo ganarle</h2><span class="card-meta">Cartas que le bajan el % de victorias a ${e(a.name)}</span></div>
      <ul class="tech-against">${a.techs_against.map(t => `<li data-ygo="${e(t.id)}" data-ygo-link><b>${e(t.name)}</b><span>${e(t.kind || '')}</span><b class="wr good">−${t.lift.toFixed(1)} pts</b></li>`).join('')}</ul>
      <p><a href="#/competitivo/yugioh/enfrentamientos">Ver por qué funciona cada una →</a></p></section>` : ''}

    ${a.tops.length ? `<section class="panel"><div class="panel-title"><h2>🏟️ Resultados recientes</h2></div>
      <ul class="arch-tops">${a.tops.map(t => `<li><span class="place">${t.place_n === 1 ? '🏆' : e(t.placing)}</span><div><b>${e(t.event)}</b><small>${e(t.player || '')}${t.players ? ` · ${t.players} jugadores` : ''}${t.date ? ` · ${ctx.fmtShort(t.date)}` : ''}</small></div></li>`).join('')}</ul>
      <p><a href="#/competitivo/yugioh/torneos">Ver las listas completas →</a></p></section>` : ''}`;

  revealArt(ctx.$app);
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
  document.getElementById('needBtn').addEventListener('click', async ev => {
    ev.currentTarget.disabled = true;
    const { renderNeeds } = await import('./deck-tools.js');
    await renderNeeds(ctx, document.getElementById('needBox'), all.filter(x => x.section !== 'side').map(x => ({ id: x.id, name: x.name, kind: x.kind, qty: x.qty, price_usd: x.price })));
  });
}
