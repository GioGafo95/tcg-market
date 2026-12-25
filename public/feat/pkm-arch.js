// Pokémon: tier list combinada (eventos oficiales + torneos online de Limitless) y ficha de cada deck con su lista
// promedio, cartas que juega, enfrentamientos, cómo ganarle y resultados recientes. Mismo diseño que la de Yu-Gi-Oh!.
import { imgAttrs } from '../img.js';
import { iconSVG } from '../icons.js';
import { parseDeckText } from '../deck-rules.js';

let ctx;
// Tocar una carta la abre en grande (galería con las demás cartas de la página)
const bindZoom = root => { const z = [...root.querySelectorAll('[data-zoom]')]; z.forEach((b, i) => b.addEventListener('click', () => ctx.openLightbox(z.map(x => ({ url: x.dataset.zoom, label: x.dataset.label || x.title || '' })), i))); };
const e = v => ctx.esc(v);
const pctf = (n, d = 1) => (n == null ? '—' : `${Number(n).toFixed(d)}%`);
export const pkmDeckHref = name => `#/competitivo/deck/${encodeURIComponent(name)}`;
const TIER_DESC = { 0: 'Domina el formato', 1: 'Para ganar torneos', 2: 'Competitivo', 3: 'Rogue · puede sorprender' };
const TIER_LORE = { 0: ['Los Primigenios', 'eye'], 1: ['La Corte Dorada', 'crown'], 2: ['Caballeros del Reino', 'swords'], 3: ['Errantes', 'shield'] };
const ROLE = { core: 'Núcleo', flex: 'Flexible', tech: 'Tech' };
const ROLE_TIP = { core: 'en 85 % o más de las listas', flex: 'en 30-85 % de las listas', tech: 'en menos del 30 %: opción para el meta' };
const CAT = { pokemon: 'Pokémon', trainer: 'Entrenadores', energy: 'Energía' };

const seal = (p, cls = '') => { const v = Math.round(Number(p) || 0); return `<span class="power-seal ${cls}" style="--p:${v}" title="Puntaje de poder: ${v} de 100"><b>${v}</b></span>`; };
// Arte del deck: la carta de su Pokémon principal (se recorta la ilustración) o, si no hay lista, el arte oficial del Pokémon
const artworkOf = (a, sprites) => {
  if (a.face?.img) return { src: a.face.img, cls: 'card' };
  const sp = sprites?.[a.icons?.[0]];
  const id = /\/(\d+)\.png$/.exec(sp || '')?.[1];
  return id ? { src: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${id}.png`, cls: 'oa' } : null;
};
const icons = (a, sprites) => {
  const list = (a.icons || []).slice(0, 2).filter(i => sprites?.[i]);
  return list.length ? `<span class="deck-icons">${list.map(i => `<img src="${e(sprites[i])}" alt="" loading="lazy">`).join('')}</span>`
    : `<span class="deck-ico fallback">${e(String(a.name || '?')[0])}</span>`;
};
const trendOf = a => a.official?.trend ?? a.online?.trend ?? null;

const deckTile = (a, sprites, big, eager) => {
  const art = artworkOf(a, sprites);
  const t = trendOf(a);
  return `<a class="arch-tile pkm ${big ? 'big' : ''}" href="${pkmDeckHref(a.name)}" title="${e(a.name)}">
    <span class="at-art ${art?.cls || ''}">${art ? `<img ${imgAttrs(art.src, big ? 460 : 260, { sizes: big ? '(max-width: 700px) 64vw, 460px' : '(max-width: 700px) 44vw, 260px' })} alt="" decoding="async" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'}>` : ''}</span><span class="at-shade"></span>
    ${seal(a.power, 'at-power')}
    ${t != null && Math.abs(t) >= 0.5 ? `<span class="at-trend ${t > 0 ? 'up' : 'down'}" title="Cambio de uso en 2 semanas">${t > 0 ? '▲' : '▼'} ${Math.abs(t).toFixed(1)}</span>` : ''}
    <span class="at-info"><b>${icons(a, sprites)} ${e(a.name)}</b>
      <small>${[a.official ? `${pctf(a.official.share)} oficiales` : '', a.online?.winrate != null && a.online.games >= 300 ? `${pctf(a.online.winrate)} WR` : '', a.official?.top8 ? `${a.official.top8} top 8` : ''].filter(Boolean).join(' · ')}</small></span></a>`;
};
const revealArt = root => root.querySelectorAll('.at-art img, .ah-art img').forEach(im => {
  const box = im.parentNode;
  if (im.complete && im.naturalWidth) return box.classList.add('ok');
  im.addEventListener('load', () => box.classList.add('ok'), { once: true });
  im.addEventListener('error', () => { box.classList.add('ok', 'none'); im.remove(); }, { once: true });
});
const crest = t => (t != null ? `<span class="crest t${t}" title="Tier ${t} · ${TIER_LORE[t][0]}">${iconSVG(TIER_LORE[t][1])}<b>${t}</b></span>`
  : '<span class="crest rogue" title="Rogue: con resultados, pero menos de 15 de poder">R<small>Rogue</small></span>');

const SORTS = {
  poder: ['Poder', (x, y) => y.power - x.power],
  oficiales: ['Oficiales', (x, y) => (y.parts.events ?? -1) - (x.parts.events ?? -1) || y.power - x.power],
  online: ['Online', (x, y) => (y.online?.share ?? -1) - (x.online?.share ?? -1) || y.power - x.power],
};
const RANK_VISIBLE = 10;

export async function viewPkmTierList(c, params = new URLSearchParams()) {
  ctx = c;
  const { list, sprites, updated_at, official, online, predictions = [] } = await ctx.api('/api/meta/pokemon/decks');
  const tiers = [0, 1, 2, 3].map(t => ({ t, list: list.filter(a => a.tier === t) })).filter(g => g.list.length);
  const rest = list.filter(a => a.tier == null);
  // Enlaces viejos: ?fuente=online|oficial abren el ranking ya ordenado
  const want = params.get('orden') || ({ online: 'online', oficial: 'oficiales' })[params.get('fuente')];
  let sort = SORTS[want] ? want : 'poder';
  const byName = new Map(list.map(a => [a.name, a]));

  const toBeat = list[0];
  const bestWr = list.filter(a => a.online?.winrate != null && a.online.games >= 1000).sort((x, y) => y.online.winrate - x.online.winrate)[0];
  const riser = list.filter(a => trendOf(a) != null && (a.official?.share || a.online?.share || 0) >= 1).sort((x, y) => trendOf(y) - trendOf(x))[0];
  const champ = list.filter(a => a.official?.wins).sort((x, y) => y.official.wins - x.official.wins || y.official.top8 - x.official.top8)[0];
  const hl = (label, a, sub) => `<a class="stat-tile hl-tile" ${a ? `href="${pkmDeckHref(a.name)}"` : ''}><span>${label}</span>
    <b class="tile-deck">${a ? `${icons(a, sprites)} ${e(a.name)}` : '—'}</b><small>${a ? sub : ''}</small></a>`;
  const predIn = predictions.filter(p => byName.has(p.name));

  ctx.$app.innerHTML = `
    ${ctx.compNav('meta', 'pokemon')}
    <div class="page-head"><div><h1>⚡ Tier list de Pokémon TCG</h1>
      <p class="muted">Formato Estándar · combina los eventos oficiales de Play! Pokémon (${official.events} torneos, ${Number(official.total).toLocaleString('es-MX')} jugadores) con los torneos online grandes de Limitless (uso y win rate) · actualizado ${new Date(updated_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}</p></div></div>
    <div class="stat-tiles hl-tiles">
      ${hl('👑 El deck a vencer', toBeat, toBeat ? `poder ${Math.round(toBeat.power)}${toBeat.official ? ` · ${pctf(toBeat.official.share)} de los jugadores` : ''}` : '')}
      ${hl('🎯 Mejor win rate', bestWr, bestWr ? `${pctf(bestWr.online.winrate)} en ${Number(bestWr.online.games).toLocaleString('es-MX')} partidas online` : '')}
      ${hl('📈 El que más sube', trendOf(riser) > 0 ? riser : null, riser ? `+${trendOf(riser).toFixed(1)} puntos de uso en 2 semanas` : '')}
      ${hl('🏆 Más campeonatos', champ, champ ? `${champ.official.wins} 1.º lugar${champ.official.wins === 1 ? '' : 'es'} · ${champ.official.top8} top 8` : '')}
    </div>
    <div class="tierboard">${tiers.map(g => `<section class="tier-band t${g.t}">
      <header class="tb-head"><span class="tb-emblem">${iconSVG(TIER_LORE[g.t][1])}</span>
        <div><b>Tier ${g.t} <em>· ${TIER_LORE[g.t][0]}</em></b><span>${TIER_DESC[g.t]} · ${g.list.length} deck${g.list.length === 1 ? '' : 's'}</span></div></header>
      <div class="tb-decks ${g.t <= 1 ? 'big' : ''}">${g.list.map((a, i) => deckTile(a, sprites, g.t <= 1, g.t <= 1 || i < 4)).join('')}</div></section>`).join('')}
      ${rest.length ? `<p class="tb-rest"><b>Rogue</b> (menos de 15 de poder): ${rest.map(a => `<a href="${pkmDeckHref(a.name)}">${e(a.name)}</a>`).join(' · ')}</p>` : ''}
    </div>
    <section class="panel" id="rankPanel"><div class="panel-title"><h2>🏆 Ranking de decks</h2>
        <div class="rank-tools"><div class="segmented" id="rankSort" role="group" aria-label="Ordenar por">${Object.entries(SORTS).map(([k, [t]]) => `<button type="button" data-sort="${k}">${t}</button>`).join('')}</div>
        <input type="search" id="deckFilter" class="mini-search" placeholder="Filtrar…" aria-label="Filtrar deck"></div></div>
      <p class="card-meta" id="rankNote"></p>
      <div class="ledger" role="table" aria-label="Ranking de decks">
        <div class="rk-head" role="row"><span role="columnheader">#</span><span role="columnheader">Deck</span><span role="columnheader">Tier</span><span role="columnheader">Poder</span>
          <span role="columnheader" title="Lugares en el top cut de los eventos oficiales recientes">Oficiales</span><span role="columnheader" title="% de los jugadores en eventos oficiales y su cambio en 2 semanas">Uso</span><span role="columnheader" title="Win rate en torneos online (empate = 1/3)">Win rate</span>
          <span role="columnheader" title="% de sus jugadores que llegaron al top cut en eventos oficiales">Conversión</span></div>
        <div id="rankBody" role="rowgroup"></div></div>
      <button type="button" class="btn small rank-toggle" id="rankToggle" hidden></button>
      <details class="card-meta"><summary>¿Cómo se calcula el poder?</summary><p>50 % resultados en eventos oficiales de Play! Pokémon (1.º = 4 puntos, top 8 = 2, resto del top cut = 1),
        30 % uso en los torneos online grandes de Limitless y 20 % su win rate online (46 % = 0, 54 % o más = 100; con menos de 300 partidas cuenta poco). Tier 0: el primero si le saca 35 % al segundo y pasa de 85; Tier 1: 55 o más; Tier 2: 30; Tier 3: 15.
        Con menos de 15 queda como <b>Rogue</b>: tiene resultados o uso, pero muy poco para entrar a un tier.</p></details>
      <p class="card-meta source-note">Fuente: <a href="https://limitlesstcg.com" target="_blank" rel="noopener">Limitless TCG</a> (eventos oficiales: Regionales, Internacionales y Special Events; torneos online de play.limitlesstcg.com de las últimas 4 semanas, ${online.events} torneos).</p>
    </section>
    ${predIn.length ? `<section class="panel">
      <div class="panel-title"><h2>🔮 Predicción para los próximos torneos</h2><span class="card-meta">Con los eventos oficiales, con más peso a lo reciente</span></div>
      <div class="pred-grid">${predIn.slice(0, 8).map((p, i) => `
        <a class="pred-card ${p.outlook}" href="${pkmDeckHref(p.name)}">
          <span class="pred-rank">${i + 1}</span>${icons(byName.get(p.name), sprites)}
          <div class="pred-info"><b class="one-line">${e(p.name)}</b>
            <span class="card-meta">Uso esperado <b>${pctf(p.predicted)}</b> · ahora ${pctf(p.share)}</span>
            <span class="pred-tags">${p.outlook === 'up' ? '<span class="trend up">▲ Al alza</span>' : p.outlook === 'down' ? '<span class="trend down">▼ A la baja</span>' : '<span class="trend flat">→ Estable</span>'}
              ${p.strength >= 1.15 ? '<span class="tag-strong">💪 Convierte bien</span>' : p.strength <= 0.85 ? '<span class="tag-weak">Convierte poco</span>' : ''}</span></div>
        </a>`).join('')}</div>
      <details class="manual method"><summary>¿Cómo se calcula?</summary>
        <p class="card-meta">Para cada deck: <b>1)</b> su uso en los eventos recientes, donde cada torneo pesa menos mientras más viejo es (la mitad cada 10 días); <b>2)</b> la tendencia de las últimas semanas;
        <b>3)</b> su fuerza: qué tanto llega al top cut comparado con lo que su uso haría esperar. Es una estimación para prepararte, no una certeza.</p></details>
    </section>` : ''}`;
  revealArt(ctx.$app);

  const body = document.getElementById('rankBody'), toggle = document.getElementById('rankToggle'), filter = document.getElementById('deckFilter');
  let expanded = false;
  const NOTES = { poder: 'Puntaje combinado de 0 a 100 (oficiales + online + win rate).', oficiales: 'Los que más resultados tienen en eventos oficiales recientes (lugares ponderados).', online: 'Los más jugados en los torneos online grandes de Limitless.' };
  const trendTxt = t => (t == null ? '' : Math.abs(t) < 0.5 ? '<i class="rk-trend flat" title="Sin cambio relevante en 2 semanas">≈</i>'
    : `<i class="rk-trend ${t > 0 ? 'up' : 'down'}" title="Cambio de uso en 2 semanas">${t > 0 ? '▲' : '▼'} ${Math.abs(t).toFixed(1)}</i>`);
  const row = (a, i) => `<a class="rk-row ${a.tier != null ? `t${a.tier}` : ''}" role="row" href="${pkmDeckHref(a.name)}" data-name="${e(a.name.toLowerCase())}">
      <span class="rk-rank ${i < 3 ? `top${i + 1}` : ''}" role="cell">${i + 1}</span>
      <span class="rk-arch" role="cell">${icons(a, sprites)}<b>${e(a.name)}</b></span>
      <span class="rk-tier" role="cell" data-label="Tier">${crest(a.tier)}</span>
      <span class="rk-power" role="cell" data-label="Poder" style="--tc:${['var(--yg-crimson)', 'var(--yg-gold-2)', '#7d8790', '#9a5f34'][a.tier] || '#8a7f6a'}">${seal(a.power, 'sm')}</span>
      <span class="rk-stats"><span class="rk-num" role="cell" data-label="Oficiales">${a.official?.topcut ? `<b>${a.official.topcut} en top cut</b><small>${a.official.top8} top 8 · ${a.official.wins} 🏆</small>` : '<em>—</em>'}</span>
      <span class="rk-num" role="cell" data-label="Uso">${a.official ? `<b>${pctf(a.official.share)}</b>${trendTxt(a.official.trend)}` : a.online ? `<b>${pctf(a.online.share)}</b><small>online</small>` : '<em>—</em>'}</span>
      <span class="rk-num" role="cell" data-label="Win rate">${a.online?.winrate != null && a.online.games >= 100
        ? `<b class="${a.online.winrate >= 52 ? 'good' : a.online.winrate < 49 ? 'bad' : ''}">${pctf(a.online.winrate)}</b><small>${Number(a.online.games).toLocaleString('es-MX')} partidas</small>` : '<em>—</em>'}</span>
      <span class="rk-num" role="cell" data-label="Conversión">${a.official?.conversion != null ? `<b>${pctf(a.official.conversion)}</b><small>${a.official.players} jugadores</small>` : '<em>—</em>'}</span>
      </span></a>`;
  const apply = () => {
    const q = filter.value.trim().toLowerCase();
    body.querySelectorAll('.rk-row').forEach((tr, i) => { tr.hidden = q ? !tr.dataset.name.includes(q) : (!expanded && i >= RANK_VISIBLE); });
    const n = body.children.length;
    toggle.hidden = !!q || n <= RANK_VISIBLE;
    toggle.textContent = expanded ? `Ver solo el top ${RANK_VISIBLE}` : `Ver los ${n}`;
  };
  const render = () => {
    const rows = [...list].filter(a => sort === 'online' ? a.online : sort === 'oficiales' ? a.parts.events != null : true).sort(SORTS[sort][1]);
    body.innerHTML = rows.map(row).join('');
    document.querySelectorAll('#rankSort [data-sort]').forEach(b => { b.classList.toggle('active', b.dataset.sort === sort); b.setAttribute('aria-pressed', String(b.dataset.sort === sort)); });
    document.getElementById('rankNote').textContent = NOTES[sort];
    apply();
  };
  document.getElementById('rankSort').addEventListener('click', ev => {
    const b = ev.target.closest('[data-sort]'); if (!b) return;
    sort = b.dataset.sort;
    history.replaceState(null, '', `#/competitivo${sort === 'poder' ? '' : `?orden=${sort}`}`);
    render();
  });
  filter.addEventListener('input', apply);
  toggle.addEventListener('click', () => { expanded = !expanded; apply(); });
  render();
  if (sort !== 'poder') document.getElementById('rankPanel').scrollIntoView({ block: 'start' });
}

// Texto para pegar en Pokémon TCG Live (formato estándar de lista)
export const ptcglText = list => [['pokemon', 'Pokémon'], ['trainer', 'Trainer'], ['energy', 'Energy']].map(([k, t]) => {
  const xs = list.filter(x => x.category === k);
  return xs.length ? `${t}: ${xs.reduce((n, x) => n + x.qty, 0)}\n${xs.map(x => `${x.qty} ${x.name}${x.set && x.number ? ` ${x.set} ${x.number}` : ''}`).join('\n')}` : '';
}).filter(Boolean).join('\n\n');

export async function viewPkmDeck(c, name) {
  ctx = c;
  const { deck: a, sprites, updated_at } = await ctx.api(`/api/meta/pokemon/deck?name=${encodeURIComponent(name)}`);
  const user = ctx.user();
  const sug = a.suggested;
  const art = artworkOf(a, sprites);
  const ucard = (x, i) => `<article class="usage-card" data-kind="${e(x.category || '')}">
      <button type="button" class="uc-img" ${x.img ? `data-zoom="${e(x.img.replace('/low.webp', '/high.webp').replace('_SM.png', '_LG.png'))}" data-label="${e(x.name)}"` : ''}>
        ${x.img ? `<img ${imgAttrs(x.img, 120)} alt="" loading="lazy" decoding="async" onerror=""this.style.display='none'">` : ''}
        <span class="uc-seal">${i + 1}</span>${x.role ? `<span class="uc-ribbon ${x.role}" title="${ROLE_TIP[x.role]}">${ROLE[x.role]}</span>` : ''}</button>
      <b class="one-line" title="${e(x.name)}">${e(x.name)}</b>
      <div class="uc-bar"><i style="width:${Math.min(100, x.pct)}%"></i></div>
      <div class="uc-stats"><span><b>${Math.round(x.pct)} %</b> de las listas</span><span>×${x.avg}</span></div>
    </article>`;
  const best = a.matchups.slice(0, 4), worst = a.matchups.slice(-4).reverse().filter(m => !best.includes(m));
  const weekly = a.official?.weekly?.length >= 2 ? { w: a.weeks.official, v: a.official.weekly, src: 'eventos oficiales' } : a.online?.weekly?.length >= 2 ? { w: a.weeks.online, v: a.online.weekly, src: 'torneos online' } : null;
  const total = sug ? sug.reduce((n, x) => n + x.qty, 0) : 0;
  ctx.$app.innerHTML = `
    ${ctx.compNav('meta', 'pokemon')}
    <header class="arch-hero pkm">
      <span class="ah-art ${art?.cls || ''}">${art ? `<img ${imgAttrs(art.src, 640, { sizes: '100vw' })} alt="" decoding="async" fetchpriority="high">` : ''}</span><span class="ah-shade"></span>
      <div class="ah-content">
        <a class="ah-back" href="#/competitivo">← Tier list</a>
        <div class="ah-badges">${a.tier != null ? `<span class="tier t${a.tier}">${iconSVG(TIER_LORE[a.tier][1])} Tier ${a.tier} · ${TIER_LORE[a.tier][0]}</span>` : '<span class="tier">Rogue</span>'}<span class="ah-rank">#${a.rank} de ${a.total}</span></div>
        <h1>${icons(a, sprites)} ${e(a.name)}</h1>
        <p>Datos del ${new Date(updated_at).toLocaleDateString('es-MX', { dateStyle: 'long' })}${a.alias ? ` · online aparece como «${e(a.alias)}»` : ''}</p>
      </div>
      <div class="ah-power">${seal(a.power, `big${a.tier === 0 ? ' t0' : ''}`)}<small>poder</small></div>
    </header>
    <div class="stat-tiles">
      <div class="stat-tile"><span>Uso en eventos oficiales</span><b>${a.official ? pctf(a.official.share) : '—'}</b><small>${a.official?.trend != null ? `${a.official.trend > 0 ? '▲ +' : '▼ '}${a.official.trend.toFixed(1)} en 2 semanas · ${a.official.players} jugadores` : 'sin jugadores en eventos recientes'}</small></div>
      <div class="stat-tile"><span>Conversión al top cut</span><b>${a.official?.conversion != null ? pctf(a.official.conversion) : '—'}</b><small>${a.official ? `${a.official.topcut} en top cut · ${a.official.top8} top 8 · ${a.official.wins} 🏆` : ''}</small></div>
      <div class="stat-tile"><span>Win rate online</span><b>${a.online?.winrate != null ? pctf(a.online.winrate) : '—'}</b><small>${a.online?.games ? `${Number(a.online.games).toLocaleString('es-MX')} partidas · ${pctf(a.online.share)} de uso` : 'sin partidas online suficientes'}</small></div>
      <div class="stat-tile"><span>Listas analizadas</span><b>${a.cards?.lists || 0}</b><small>torneos online grandes de Limitless</small></div>
    </div>
    ${weekly ? `<section class="panel"><div class="panel-title"><h2>📈 Uso semanal</h2><span class="card-meta">% de jugadores por semana · ${weekly.src}</span></div><div id="archChart"></div></section>` : ''}

    ${sug ? `<section class="panel"><div class="panel-title"><h2>📋 Lista promedio</h2>
        <span class="card-meta">Las cartas que más se juegan con sus copias más comunes · ${total} cartas (${a.cards.lists} listas)</span></div>
      <div class="arch-actions">
        ${user ? '<button type="button" class="btn primary small" id="copyDeck">📚 Copiar a mis decks</button>' : '<a class="btn primary small" href="#/login">Entra para copiarla a tus decks</a>'}
        <button type="button" class="btn small" id="copyTxt">📋 Copiar para TCG Live</button>
      </div>
      <div class="sug-list">${Object.entries(CAT).map(([k, t]) => { const xs = sug.filter(x => x.category === k); return xs.length ? `<div><h3>${t} <small>${xs.reduce((n, x) => n + x.qty, 0)}</small></h3>
        <div class="vdeck">${xs.map(x => `<button type="button" class="vcard" ${x.img ? `data-zoom="${e(x.img.replace('/low.webp', '/high.webp').replace('_SM.png', '_LG.png'))}" data-label="${e(x.name)}"` : ''} title="${e(x.name)}">
          ${x.img ? `<img ${imgAttrs(x.img, 120)} alt="${e(x.name)}" loading="lazy" decoding="async">` : `<span class="vc-name">${e(x.name)}</span>`}
          <span class="vc-qty">×${x.qty}</span></button>`).join('')}</div></div>` : ''; }).join('')}</div>
    </section>` : ''}
    ${a.cards?.list?.length ? `<section class="panel" id="archCards"><div class="panel-title"><h2>🃏 Cartas que juega</h2><span class="card-meta">En ${a.cards.lists} listas recientes · % de listas y copias promedio</span></div>
      <div class="cu-row"><div class="cu-kinds" role="group" aria-label="Tipo de carta">${[['', 'Todas'], ['pokemon', 'Pokémon'], ['trainer', 'Entrenadores'], ['energy', 'Energía']].map(([k, t], i) => `<button type="button" class="cu-kind k-${k || 'all'} ${i ? '' : 'on'}" data-tipo="${k}">${t}</button>`).join('')}</div></div>
      <div class="cu-legend">${Object.entries(ROLE).map(([k, t]) => `<span><span class="uc-ribbon ${k} inline">${t}</span> ${ROLE_TIP[k]}</span>`).join('')}</div>
      <div class="usage-grid">${a.cards.list.map(ucard).join('')}</div>
    </section>` : ''}

    ${a.matchups.length ? `<section class="panel"><div class="panel-title"><h2>⚔️ Enfrentamientos</h2><span class="card-meta">${a.mu_src === 'official' ? 'Eventos oficiales (Limitless Labs)' : 'Torneos online de Limitless'}</span></div>
      <div class="mu-split"><div><h3>Mejores</h3><ul class="mu-list">${best.map(m => `<li><a href="${pkmDeckHref(m.vs)}">${e(m.vs)}</a><b class="wr good">${pctf(m.wr)}</b><small>${m.games} partidas</small></li>`).join('')}</ul></div>
        <div><h3>Peores</h3><ul class="mu-list">${worst.map(m => `<li><a href="${pkmDeckHref(m.vs)}">${e(m.vs)}</a><b class="wr ${m.wr < 50 ? 'bad' : ''}">${pctf(m.wr)}</b><small>${m.games} partidas</small></li>`).join('')}</ul></div></div>
      <p><a href="#/competitivo/enfrentamientos">Ver la matriz completa y el comparador →</a></p></section>` : ''}

    ${a.techs_against.length ? `<section class="panel"><div class="panel-title"><h2>🛡️ Cómo ganarle</h2><span class="card-meta">Cartas con las que otros decks le ganan más a ${e(a.name)}</span></div>
      <ul class="tech-against">${a.techs_against.map(t => `<li ${t.img ? `data-zoom="${e(t.img.replace('/low.webp', '/high.webp').replace('_SM.png', '_LG.png'))}" data-label="${e(t.name)}"` : ''}><b>${e(t.name)}</b><span>${({ p: 'Pokémon', t: 'Entrenador', e: 'Energía' })[t.cat] || ''}</span><b class="wr good">+${t.lift.toFixed(1)} pts</b></li>`).join('')}</ul>
      <p><a href="#/competitivo/enfrentamientos?deck=${encodeURIComponent(a.name)}">Ver por qué funciona cada una →</a></p></section>` : ''}

    ${a.tops.length ? `<section class="panel"><div class="panel-title"><h2>🏟️ Resultados recientes</h2></div>
      <ul class="arch-tops">${a.tops.map(t => `<li><span class="place">${t.placing === 1 ? '🏆' : e(t.placing)}</span><div><b>${e(t.event)}</b><small>${e(t.player || '')}${t.players ? ` · ${t.players} jugadores` : ''}${t.date ? ` · ${ctx.fmtShort(t.date)}` : ''} · ${t.src === 'official' ? 'oficial' : 'online'}</small></div></li>`).join('')}</ul>
      <p><a href="#/competitivo/oficiales?deck=${encodeURIComponent(a.name)}">Ver las listas completas →</a></p></section>` : ''}`;

  bindZoom(ctx.$app);
  revealArt(ctx.$app);
  const cardsBox = document.getElementById('archCards');
  cardsBox?.querySelector('.cu-kinds').addEventListener('click', ev => {
    const b = ev.target.closest('[data-tipo]'); if (!b) return;
    cardsBox.querySelectorAll('.cu-kind').forEach(t => t.classList.toggle('on', t === b));
    cardsBox.querySelectorAll('.usage-card').forEach(x => { x.hidden = !!b.dataset.tipo && x.dataset.kind !== b.dataset.tipo; });
  });
  const chart = document.getElementById('archChart');
  if (chart) chart.innerHTML = ctx.lineChart('archLine', { labels: weekly.w.map(ctx.fmtShort), series: [{ name: a.name, values: weekly.w.map(w => weekly.v.find(p => p.week === w)?.share ?? null) }], height: 220 });
  if (!sug) return;
  document.getElementById('copyTxt').addEventListener('click', async () => {
    const txt = ptcglText(sug);
    try { await navigator.clipboard.writeText(txt); ctx.toast('Lista copiada: pégala en TCG Live (Importar)'); } catch { prompt('Copia la lista:', txt); }
  });
  document.getElementById('copyDeck')?.addEventListener('click', async ev => {
    ev.currentTarget.disabled = true;
    try {
      // Misma lectura que "Importar lista" del editor (código de expansión, imagen y energía básica)
      const cards = parseDeckText('pokemon', ptcglText(sug));
      const { deck } = await ctx.api('/api/decks', { method: 'POST', body: { name: `${a.name} (lista promedio)`.slice(0, 60), game: 'pokemon', description: '', is_public: false, cards } });
      ctx.toast('Deck creado'); ctx.go(`#/decks/${deck.id}/editar`);
    } catch (err) { ctx.toast(err.message); ev.currentTarget.disabled = false; }
  });
}
