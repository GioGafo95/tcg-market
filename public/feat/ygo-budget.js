// Versión económica de los decks de Yu-Gi-Oh!: sección en la ficha de cada deck y ranking de decks por precio.
import { archHref, artUrl } from './ygo.js';
import { imgAttrs } from '../img.js';

let ctx;
const e = v => ctx.esc(v);
const money = v => (v != null ? ctx.money(Math.round(v)) : '—');
const thumb = (id, w = 72) => `<img ${imgAttrs(`/img/ygo/small/${id}.jpg`, w, { sizes: `${w}px` })} alt="" loading="lazy" decoding="async">`;
const placeTxt = t => (t.pn === 1 ? '🏆 Campeón' : t.pn === 2 ? '🥈 2.º' : t.placement || 'Top');
const fmtD = d => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : '');

// Sección para la ficha del deck. b: { full, levels: { eco, media }, tops }
export function budgetSection(c, name, b) {
  ctx = c;
  if (!b?.levels?.eco) return '';
  const eco = b.levels.eco, media = b.levels.media;
  return `<section class="panel bg-panel" id="budget"><div class="panel-title"><h2>💰 Versión económica</h2>
      <span class="card-meta">Cambia las cartas caras que no son indispensables por otras baratas que también se juegan</span></div>
    <div class="bg-cmp">
      <div class="bg-c"><span>Lista promedio</span><b>${money(b.full.mxn)}</b><small>la que juegan los tops</small></div>
      <button type="button" class="bg-c on" data-lv="eco"><span>🪙 ${e(eco.label)}</span><b>${money(eco.mxn)}</b><small>cartas de hasta ${money(eco.max_mxn)}${eco.saved_mxn ? ` · ahorras ${money(eco.saved_mxn)}` : ''}</small></button>
      <button type="button" class="bg-c" data-lv="media"><span>⚖️ ${e(media.label)}</span><b>${money(media.mxn)}</b><small>cartas de hasta ${money(media.max_mxn)}${media.saved_mxn ? ` · ahorras ${money(media.saved_mxn)}` : ''}</small></button>
      ${b.tops[0] ? `<div class="bg-c"><span>🏆 Lista de top más barata</span><b>${money(b.tops[0].mxn)}</b><small>${placeTxt(b.tops[0])} · ${e(b.tops[0].player || '')} · ${fmtD(b.tops[0].date)}</small></div>` : ''}
    </div>
    <div id="bgBody"></div>
    ${b.tops.length ? `<details class="bg-tops"><summary>Las ${b.tops.length} listas de torneo más baratas de ${e(name)}</summary>
      <ul>${b.tops.map(t => `<li><b>${money(t.mxn)}</b><span>${placeTxt(t)} · ${e(t.player || 'Jugador')} · ${e(t.tournament || '')}${t.date ? ` · ${fmtD(t.date)}` : ''}</span></li>`).join('')}</ul>
      <a class="btn small ghost" href="#/competitivo/yugioh/explorador?deck=${encodeURIComponent(name)}">🔎 Verlas en el explorador</a></details>` : ''}
  </section>`;
}

export function mountBudget(c, name, b) {
  ctx = c;
  const box = document.getElementById('budget'); if (!box) return;
  const body = box.querySelector('#bgBody');
  const vcard = x => `<button type="button" class="vcard k-${e(x.kind || '')}${x.added ? ' bg-new' : ''}" data-ygo="${e(x.id)}" title="${e(x.name)}${x.mxn ? ` · ${money(x.mxn)}` : ''}">
    ${thumb(x.id, 90)}<span class="vc-qty">×${x.qty}</span>${x.added ? '<i class="bg-tag">nueva</i>' : ''}</button>`;
  const show = lv => {
    const L = b.levels[lv];
    const sw = [...L.main.swaps, ...L.extra.swaps];
    body.innerHTML = `
      ${sw.length ? `<h3 class="oc-h3">🔁 Cambios (${sw.length})</h3><div class="bg-swaps">${sw.map(s => `<div class="bg-sw">
          <span class="bg-out" data-ygo="${e(s.out.id)}">${thumb(s.out.id, 56)}<span><b>${s.out.qty}× ${e(s.out.name)}</b><small>${money(s.out.mxn)} c/u</small></span></span>
          <span class="bg-arrow" aria-hidden="true">→</span>
          <span class="bg-in">${s.in.length ? s.in.map(i => `<span data-ygo="${e(i.id)}">${thumb(i.id, 56)}<span><b>${i.qty}× ${e(i.name)}</b><small>${money(i.mxn)} c/u</small></span></span>`).join('') : '<em class="muted">se quita (no hace falta reemplazo)</em>'}</span></div>`).join('')}</div>`
        : '<p class="oc-verdict st-up">La lista promedio ya no lleva cartas más caras que este límite, salvo las indispensables.</p>'}
      ${L.dear.length ? `<p class="bg-dear">💎 <b>Se quedan aunque son caras</b> porque el deck no funciona sin ellas: ${L.dear.map(d => `<span data-ygo="${e(d.id)}" data-ygo-link>${e(d.name)} (${d.qty}× ${money(d.mxn)})</span>`).join(', ')}.</p>` : ''}
      ${L.main.short ? `<p class="card-meta">Faltaron ${L.main.short} cartas baratas para llenar el Main: agrega las que prefieras.</p>` : ''}
      <div class="sug-list">${[['main', 'Main Deck'], ['extra', 'Extra Deck']].map(([k, t]) => L[k].list.length ? `<div><h3>${t} <small>${L[k].list.reduce((n, x) => n + x.qty, 0)}</small></h3>
        <div class="vdeck">${L[k].list.map(vcard).join('')}</div></div>` : '').join('')}</div>
      <div class="arch-actions">
        ${ctx.user() ? '<button type="button" class="btn primary small" data-bg="copy">📚 Copiar a mis decks</button>' : '<a class="btn primary small" href="#/login">Entra para copiarla a tus decks</a>'}
        <button type="button" class="btn small" data-bg="txt">📋 Copiar en texto</button></div>`;
    body.dataset.lv = lv;
  };
  show('eco');
  box.addEventListener('click', async ev => {
    const lv = ev.target.closest('[data-lv]');
    if (lv) { box.querySelectorAll('[data-lv]').forEach(x => x.classList.toggle('on', x === lv)); show(lv.dataset.lv); return; }
    const act = ev.target.closest('[data-bg]'); if (!act) return;
    const L = b.levels[body.dataset.lv];
    if (act.dataset.bg === 'txt') {
      const txt = [['main', 'Main Deck'], ['extra', 'Extra Deck']].map(([k, t]) => `${t}:\n${L[k].list.map(x => `${x.qty} ${x.name}`).join('\n')}`).join('\n\n');
      try { await navigator.clipboard.writeText(txt); ctx.toast('Lista copiada'); } catch { prompt('Copia la lista:', txt); }
      return;
    }
    act.disabled = true;
    try {
      const deck = await ctx.deckFromIds(`${name} (${L.label.toLowerCase()})`, [...L.main.list.map(x => ({ ...x, section: 'main' })), ...L.extra.list.map(x => ({ ...x, section: 'extra' }))]);
      ctx.toast('Deck creado'); ctx.go(`#/decks/${deck.id}/editar`);
    } catch (err) { ctx.toast(err.message); act.disabled = false; }
  });
}

// Ranking: todos los decks del meta por precio
const SORTS = { eco: 'Versión económica', full: 'Lista promedio', top: 'Lista de top más barata', fuerte: 'Más fuerte' };
export async function viewBudgetRanking(c, params = new URLSearchParams()) {
  ctx = c;
  ctx.$app.innerHTML = `${ctx.compNav('tier', 'yugioh')}<p class="muted">Calculando precios…</p>`;
  const r = await ctx.api('/api/meta/yugioh/budget');
  let sort = SORTS[params.get('orden')] ? params.get('orden') : 'eco';
  const val = (d, k) => (k === 'eco' ? d.eco.mxn : k === 'full' ? d.full.mxn : k === 'top' ? d.cheapest?.mxn : -(d.power ?? -1)) ?? 1e9;
  const render = () => {
    const list = [...r.decks].sort((a, b) => val(a, sort) - val(b, sort));
    const top3 = [...r.decks].filter(d => d.tier != null && d.tier <= 2).sort((a, b) => a.eco.mxn - b.eco.mxn).slice(0, 3);
    ctx.$app.innerHTML = `${ctx.compNav('tier', 'yugioh')}
      <div class="page-head"><div><h1>💰 Decks económicos</h1>
        <p class="muted">Lo que cuesta cada deck del meta: la lista promedio, su versión económica (cartas de hasta ${money(r.levels[0].max * (r.fx?.rate || 0))}, salvo las indispensables) y la lista real más barata que llegó al top. Precio más bajo de TCGplayer, Main + Extra.</p></div></div>
      ${top3.length ? `<div class="stat-tiles hl-tiles">${top3.map(d => `<a class="stat-tile" href="${archHref(d.name)}?ver=economica"><span>🪙 Tier ${d.tier} barato</span><b>${e(d.name)}</b><small>versión económica ${money(d.eco.mxn)} · completa ${money(d.full.mxn)}</small></a>`).join('')}</div>` : ''}
      <section class="panel"><div class="panel-title"><h2>Todos los decks</h2>
        <label class="ex-field"><span>Ordenar por</span><select id="bgSort">${Object.entries(SORTS).map(([k, t]) => `<option value="${k}" ${k === sort ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
        <div class="bg-rank">${list.map(d => `<a class="bg-row" href="${archHref(d.name)}?ver=economica">
          <span class="ex-art">${artUrl(d.face) ? `<img ${imgAttrs(artUrl(d.face), 56)} alt="" loading="lazy" decoding="async">` : ''}</span>
          <span class="bd-rname"><b>${e(d.name)}</b><span>${d.tier != null ? `<span class="tier t${d.tier}">Tier ${d.tier}</span>` : '<span class="tier">Rogue</span>'}<small>${d.lists} listas</small></span></span>
          <span class="bg-v"><small>Promedio</small><b class="bg-strike">${money(d.full.mxn)}</b></span>
          <span class="bg-v main"><small>🪙 Económica</small><b>${money(d.eco.mxn)}</b><small>${d.eco.swaps ? `${d.eco.swaps} ${d.eco.swaps === 1 ? "cambio" : "cambios"}` : 'sin cambios'}${d.eco.dear ? ` · ${d.eco.dear} caras indispensables` : ''}</small></span>
          <span class="bg-v"><small>🏆 Top más barato</small><b>${d.cheapest ? money(d.cheapest.mxn) : '—'}</b><small>${d.cheapest ? `${placeTxt(d.cheapest)} · ${e(d.cheapest.player || '')}` : ''}</small></span></a>`).join('')}</div></section>`;
    document.getElementById('bgSort').addEventListener('change', ev => { sort = ev.target.value; history.replaceState(null, '', `#/competitivo/yugioh/economicos${sort !== 'eco' ? `?orden=${sort}` : ''}`); render(); });
  };
  render();
}
