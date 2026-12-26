// Cartas más jugadas de Yu-Gi-Oh! (Main, Extra y Side) en las listas de torneo recientes, con tendencia y guía de side.
import { archHref } from './ygo.js';
import { imgAttrs } from '../img.js';

let ctx;
const e = v => ctx.esc(v);
const money = v => (v != null ? ctx.money(Math.round(v)) : '—');
const TABS = [['main', 'Main Deck', '🃏'], ['extra', 'Extra Deck', '🌀'], ['side', 'Side Deck', '🛡️']];
const KINDS = [['', 'Todas'], ['m', 'Monstruos'], ['s', 'Mágicas'], ['t', 'Trampas']];
const TYPES = [['', 'Todas'], ['staple', 'Staples'], ['deck', 'De un deck']];
const PERIODS = [['', 'Todo'], ['14', '14 días'], ['30', '30 días'], ['60', '60 días']];
const trendChip = (t, ok) => (!ok || t == null ? '' : Math.abs(t) < 2 ? '<span class="tc-tr eq" title="Igual que antes">＝</span>'
  : `<span class="tc-tr ${t > 0 ? 'up' : 'down'}" title="${t > 0 ? 'Sube' : 'Baja'} ${Math.abs(t)} puntos contra las listas anteriores">${t > 0 ? '▲' : '▼'} ${Math.abs(Math.round(t))}</span>`);

export async function viewTopCards(c, params = new URLSearchParams()) {
  ctx = c;
  const st = {
    tab: TABS.some(([k]) => k === params.get('ver')) ? params.get('ver') : 'main',
    dias: PERIODS.some(([k]) => k === params.get('dias')) ? params.get('dias') || '' : '',
    lugar: params.get('lugar') === 't8' ? 't8' : '', tipo: params.get('tipo') || '', clase: params.get('clase') || '', q: params.get('q') || '',
  };
  ctx.$app.innerHTML = `${ctx.compNav('masjugadas', 'yugioh')}<p class="muted">Contando cartas…</p>`;
  let r;
  const load = async () => { r = await ctx.api(`/api/meta/yugioh/top-cards?dias=${st.dias}&lugar=${st.lugar}`); };
  try { await load(); } catch (err) { ctx.$app.innerHTML = `${ctx.compNav('masjugadas', 'yugioh')}<div class="panel"><p>${e(err.message)}</p></div>`; return; }

  const sync = () => {
    const p = new URLSearchParams();
    if (st.tab !== 'main') p.set('ver', st.tab);
    for (const k of ['dias', 'lugar', 'tipo', 'clase', 'q']) if (st[k]) p.set(k, st[k]);
    history.replaceState(null, '', `#/competitivo/yugioh/cartas${p.toString() ? `?${p}` : ''}`);
  };
  const fmtD = d => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : '');
  const card = (x, i) => `<article class="usage-card ygo tc-card" data-kind="${e(x.kind)}">
      <button type="button" class="uc-img" data-ygo="${e(x.id)}" data-ygo-link>
        <img ${imgAttrs(`/img/ygo/small/${x.id}.jpg`, 150, { sizes: '(max-width: 600px) 31vw, 150px' })} alt="" loading="lazy" decoding="async">
        <span class="uc-seal">${i + 1}</span>${x.staple ? '<span class="uc-ribbon core" title="La juegan muchos decks distintos">Staple</span>' : ''}${x.limit < 3 ? ctx.banBadge(x.limit, true) : ''}</button>
      <b class="one-line" title="${e(x.name)}">${e(x.name)}</b>
      <div class="uc-bar"><i style="width:${Math.min(100, x.pct)}%"></i></div>
      <div class="uc-stats"><span><b>${Math.round(x.pct)} %</b> de las listas</span><span title="Copias más comunes">×${x.mode}</span>${trendChip(x.trend, r.trend_ok)}</div>
      <small class="tc-decks">${x.staple ? `En ${x.decks} decks distintos` : x.top[0] ? `Sobre todo en <a href="${archHref(x.top[0].deck)}">${e(x.top[0].deck)}</a>` : ''}</small>
      ${x.vs?.length ? `<small class="tc-vs">⚔️ Contra ${x.vs.slice(0, 2).map(v => `<a href="${archHref(v.deck)}">${e(v.deck)}</a>`).join(', ')}</small>` : ''}
      ${x.mxn ? `<div class="uc-sub"><span class="uc-price">${money(x.mxn)}</span></div>` : ''}
    </article>`;

  const render = () => {
    const list = (r[st.tab] || []).filter(x => (!st.clase || st.tab !== 'main' || x.kind === st.clase)
      && (!st.tipo || (st.tipo === 'staple' ? x.staple : !x.staple)) && (!st.q || x.name.toLowerCase().includes(st.q.toLowerCase())));
    const top = r.main[0], dear = [...r.main, ...r.side].filter(x => x.staple).sort((a, b) => (b.mxn || 0) - (a.mxn || 0))[0];
    const hl = (lbl, x, sub) => (x ? `<div class="stat-tile tc-hl" role="button" tabindex="0" data-ygo="${e(x.id)}"><span>${lbl}</span><b>${e(x.name)}</b><small>${sub}</small></div>` : '');
    ctx.$app.innerHTML = `${ctx.compNav('masjugadas', 'yugioh')}
      <div class="page-head"><div><h1>🃏 Cartas más jugadas</h1>
        <p class="muted">${r.lists} listas de torneo del TCG (${r.archetypes} decks distintos, del ${fmtD(r.from)} al ${fmtD(r.to)}). Porcentaje de listas que la llevan, copias más comunes${r.trend_ok ? ` y si sube o baja contra las listas anteriores al ${fmtD(r.split)}` : ''}.</p></div></div>
      <div class="stat-tiles hl-tiles">
        ${hl('👑 La más jugada', top, top ? `en el ${Math.round(top.pct)} % de las listas · ${top.decks} decks` : '')}
        ${hl('📈 La que más sube', r.up[0], r.up[0] ? `+${Math.round(r.up[0].trend)} puntos · hoy en el ${Math.round(r.up[0].pct)} %` : '')}
        ${hl('📉 La que más baja', r.down[0], r.down[0] ? `${Math.round(r.down[0].trend)} puntos · hoy en el ${Math.round(r.down[0].pct)} %` : '')}
        ${hl('💎 La staple más cara', dear, dear ? `${money(dear.mxn)} c/u · en el ${Math.round(dear.pct)} %` : '')}
      </div>
      <div class="tc-filters">
        <label class="ex-field"><span>Periodo</span><select data-f="dias">${PERIODS.map(([k, t]) => `<option value="${k}" ${k === st.dias ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="ex-field"><span>Lugar</span><select data-f="lugar"><option value="">Todos los tops</option><option value="t8" ${st.lugar ? 'selected' : ''}>Solo top 8</option></select></label>
        <label class="ex-field"><span>Tipo</span><select data-f="tipo">${TYPES.map(([k, t]) => `<option value="${k}" ${k === st.tipo ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
        <label class="ex-field tc-q"><span>Buscar</span><input type="search" data-f="q" value="${e(st.q)}" placeholder="Nombre de la carta…"></label>
      </div>
      <div class="sub-tabs tc-tabs" role="tablist">${TABS.map(([k, t, i]) => `<button type="button" role="tab" class="tc-chip ${k === st.tab ? 'on' : ''}" aria-selected="${k === st.tab}" data-tab="${k}">${i} ${t} <small>${r[k].length}</small></button>`).join('')}</div>
      ${st.tab === 'side' && r.guide.length ? `<section class="panel"><div class="panel-title"><h2>🧭 Qué sidear contra cada deck</h2>
          <span class="card-meta">Cartas que más le bajan el % de victorias a cada deck en la ladder de YGO Omega</span></div>
        <div class="tc-guide-tabs">${r.guide.map((g, i) => `<button type="button" class="tc-chip ${i ? '' : 'on'}" data-g="${i}">${e(g.deck)} <small>${Math.round(g.share)} %</small></button>`).join('')}</div>
        <div id="tcGuide"></div></section>` : ''}
      <section class="panel">
        ${st.tab === 'main' ? `<div class="cu-kinds" role="group" aria-label="Tipo de carta">${KINDS.map(([k, t]) => `<button type="button" class="cu-kind k-${k || 'all'} ${k === st.clase ? 'on' : ''}" data-clase="${k}">${t}</button>`).join('')}</div>` : ''}
        ${list.length ? `<div class="usage-grid ygo">${list.map(card).join('')}</div>` : '<p class="muted">No hay cartas con esos filtros.</p>'}
      </section>
      ${r.trend_ok && (r.up.length || r.down.length) ? `<section class="panel"><div class="panel-title"><h2>📊 Lo que sube y lo que baja</h2>
          <span class="card-meta">Listas desde el ${fmtD(r.split)} contra las anteriores (puntos de % de listas)</span></div>
        <div class="tc-moves"><div><h3>📈 Sube</h3><ul>${r.up.map(x => `<li data-ygo="${e(x.id)}"><img ${imgAttrs(`/img/ygo/small/${x.id}.jpg`, 40)} alt="" loading="lazy"><b>${e(x.name)}</b><span class="tc-tr up">▲ ${Math.round(x.trend)}</span></li>`).join('')}</ul></div>
          <div><h3>📉 Baja</h3><ul>${r.down.map(x => `<li data-ygo="${e(x.id)}"><img ${imgAttrs(`/img/ygo/small/${x.id}.jpg`, 40)} alt="" loading="lazy"><b>${e(x.name)}</b><span class="tc-tr down">▼ ${Math.abs(Math.round(x.trend))}</span></li>`).join('')}</ul></div></div>
        <p class="card-meta">Suele moverse con los decks: si un deck gana más torneos, sus cartas suben.</p></section>` : ''}`;
    showGuide(0);
  };
  const showGuide = i => {
    const box = document.getElementById('tcGuide'); if (!box) return;
    const g = r.guide[i];
    box.innerHTML = `<ul class="tc-guide">${g.techs.map(t => `<li><button type="button" class="tc-gimg" data-ygo="${e(t.id)}"><img ${imgAttrs(`/img/ygo/small/${t.id}.jpg`, 56)} alt="" loading="lazy"></button>
      <div><b>${e(t.name)}</b> <span class="wr good">−${Number(t.lift).toFixed(1)} pts</span><small>${e(t.kind || '')}</small>${t.reason ? `<p>${e(t.reason)}</p>` : ''}</div></li>`).join('')}</ul>
      <p><a href="${archHref(g.deck)}">Ficha de ${e(g.deck)} →</a> · <a href="#/competitivo/yugioh/enfrentamientos">Matchups y techs →</a></p>`;
  };

  render();
  ctx.$app.addEventListener('click', ev => {
    const t = ev.target.closest('[data-tab]');
    if (t) { st.tab = t.dataset.tab; sync(); render(); return; }
    const k = ev.target.closest('[data-clase]');
    if (k) { st.clase = k.dataset.clase; sync(); render(); return; }
    const g = ev.target.closest('[data-g]');
    if (g) { ctx.$app.querySelectorAll('[data-g]').forEach(x => x.classList.toggle('on', x === g)); showGuide(Number(g.dataset.g)); }
  });
  let qt;
  ctx.$app.addEventListener('input', ev => {
    const f = ev.target.closest('[data-f="q"]'); if (!f) return;
    clearTimeout(qt); qt = setTimeout(() => { st.q = f.value.trim(); sync(); render(); const n = ctx.$app.querySelector('[data-f="q"]'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 300);
  });
  ctx.$app.addEventListener('change', async ev => {
    const f = ev.target.closest('select[data-f]'); if (!f) return;
    st[f.dataset.f] = f.value; sync();
    if (f.dataset.f === 'dias' || f.dataset.f === 'lugar') { try { await load(); } catch (err) { ctx.toast(err.message); } }
    render();
  });
}
