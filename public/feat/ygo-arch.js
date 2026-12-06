// Yu-Gi-Oh!: tier list combinada (Omega + torneos oficiales) y ficha de cada arquetipo con su lista promedio,
// proporciones de copias, costo en pesos, qué te falta según tu colección y dónde comprarlo en el mercado.
import { archHref } from './ygo.js';

let ctx;
const e = v => ctx.esc(v);
const pctf = (n, d = 1) => (n == null ? '—' : `${Number(n).toFixed(d)}%`);
const face = (id, img, name) => (id && img[id] ? `<img class="ygo-face" src="${e(img[id])}" alt="" loading="lazy" data-ygo="${e(id)}">`
  : `<span class="deck-ico fallback">${e(String(name || '?')[0])}</span>`);
const TIER_TXT = { 0: 'Tier 0', 1: 'Tier 1', 2: 'Tier 2', 3: 'Tier 3' };
const ROLE = { core: 'Núcleo', flex: 'Flexible', tech: 'Tech' };

export async function viewTierList(c) {
  ctx = c;
  const { list, images: img, updated_at } = await ctx.api('/api/meta/yugioh/archetypes');
  const tiers = [0, 1, 2, 3].map(t => ({ t, list: list.filter(a => a.tier === t) })).filter(g => g.list.length);
  const rest = list.filter(a => a.tier == null);
  ctx.$app.innerHTML = `
    ${ctx.compNav('meta', 'yugioh')}
    <div class="page-head"><div><h1>⚡ Tier list de Yu-Gi-Oh!</h1>
      <p class="muted">Combina la ladder TCG de YGO Omega (uso y win rate) con los resultados de torneos oficiales recientes (YGOPRODeck) · actualizado ${new Date(updated_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}</p></div>
      ${ctx.ygoSrcSwitch('tier')}</div>
    <section class="panel">
      ${tiers.map(g => `<div class="tier-row"><div class="tier-label t${g.t}">${g.t === 0 ? 'T0' : `T${g.t}`}</div><div class="tier-decks">${g.list.map(a => `
        <a class="tier-deck" href="${archHref(a.name)}" title="${e(a.name)}">${face(a.face, img, a.name)}<b class="one-line">${e(a.name)}</b><small>Poder ${a.power}</small></a>`).join('')}</div></div>`).join('')}
      ${rest.length ? `<p class="card-meta">Otros con resultados: ${rest.map(a => `<a href="${archHref(a.name)}">${e(a.name)}</a>`).join(', ')}.</p>` : ''}
    </section>
    <section class="panel"><div class="panel-title"><h2>📊 Puntaje de poder</h2><span class="card-meta">De 0 a 100, contra el arquetipo más fuerte</span></div>
      <div class="table-wrap"><table class="meta-table"><thead><tr><th>#</th><th>Arquetipo</th><th>Poder</th><th>Tier</th><th title="Puntos por resultados en torneos (lugar, tamaño y qué tan reciente)">Torneos</th><th title="Uso en la ladder de Omega">Ladder</th><th>Win rate</th><th>Tops</th></tr></thead>
      <tbody>${list.map((a, i) => `<tr><td class="rank">${i + 1}</td><td><a class="deck-cell" href="${archHref(a.name)}">${face(a.face, img, a.name)}<b>${e(a.name)}</b></a></td>
        <td class="share-cell"><span class="share-bar"><i style="width:${a.power}%"></i></span>${a.power}</td>
        <td>${a.tier != null ? `<span class="tier t${a.tier || 1}">${TIER_TXT[a.tier]}</span>` : '—'}</td>
        <td>${a.events ? `${a.events.lists} listas` : '—'}</td><td>${a.omega ? pctf(a.omega.share) : '—'}</td>
        <td>${a.omega?.winrate != null ? pctf(a.omega.winrate) : '—'}</td><td>${a.events ? `${a.events.top4} top 4 · ${a.events.wins} 🏆` : '—'}</td></tr>`).join('')}</tbody></table></div>
      <details class="card-meta"><summary>¿Cómo se calcula?</summary><p>50 % resultados en torneos oficiales (1.º = 4 puntos, 2.º = 3, top 4 = 2.5, top 8 = 2, otro lugar = 1; los torneos grandes y recientes pesan más),
        30 % uso en la ladder TCG de YGO Omega y 20 % su win rate (46 % = 0, 54 % o más = 100). Tier 0: el primero si le saca 35 % al segundo y pasa de 85; Tier 1: 55 o más; Tier 2: 30; Tier 3: 15.</p></details>
    </section>`;
  ctx.$app.querySelectorAll('[data-src]').forEach(b => b.addEventListener('click', () => ctx.go(`#/competitivo/yugioh?fuente=${b.dataset.src}`)));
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
    ${ctx.compNav('meta', 'yugioh')}
    <p><a href="#/competitivo/yugioh?fuente=tier">← Tier list</a></p>
    <div class="arch-head">${face(a.face, img, a.name)}<div><h1>${e(a.name)}</h1>
      <p class="muted">#${a.rank} de ${a.total} · ${a.tier != null ? `<span class="tier t${a.tier || 1}">${TIER_TXT[a.tier]}</span>` : 'sin tier'} · poder <b>${a.power}</b> · datos del ${new Date(updated_at).toLocaleDateString('es-MX')}</p></div></div>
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
        <ul>${sug[k].map(x => `<li data-ygo="${e(x.id)}" data-ygo-link><b>${x.qty}×</b> ${e(x.name)} ${x.limit < 3 ? ctx.banBadge(x.limit, true) : ''}</li>`).join('')}</ul></div>` : '').join('')}</div>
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
