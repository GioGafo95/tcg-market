// Banlist de Yu-Gi-Oh!: historial de cambios (TCG y OCG), cartas en riesgo para la próxima, las que podrían volver
// y el historial de una carta. Datos: listas de YGOPRODeck + uso en torneos de nuestra foto del meta.
import { imgAttrs } from '../img.js';

let ctx;
const e = v => ctx.esc(v);
const LIM = { 0: ['ban0', 'Prohibida'], 1: ['ban1', 'Limitada'], 2: ['ban2', 'Semilimitada'], 3: ['ban3', 'Sin límite'] };
const chip = (l, where = '') => `<span class="lim-chip ${LIM[l][0]}">${where ? `<small>${where}</small>` : ''}${LIM[l][1]}</span>`;
const fmtD = d => new Date(`${d}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });
const fmtS = d => new Date(`${d}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }).replace('.', '');
const ago = d => { const n = Math.round((Date.now() - Date.parse(`${d}T12:00:00`)) / 864e5); return n <= 0 ? 'hoy' : n === 1 ? 'hace 1 día' : n < 60 ? `hace ${n} días` : n < 730 ? `hace ${Math.round(n / 30)} meses` : `hace ${Math.round(n / 365)} años`; };
const thumb = id => `<img ${imgAttrs(`/img/ygo/art/${id}.jpg`, 44)} alt="" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">`;
const TABS = { riesgo: '⚠️ En riesgo', historial: '📜 Historial', volver: '🔓 Podrían volver', carta: '🔍 Una carta' };

export async function viewBanHistory(c, params = new URLSearchParams()) {
  ctx = c;
  ctx.$app.innerHTML = `${ctx.compNav('banlist', 'yugioh')}<p class="muted">Leyendo las banlists…</p>`;
  const h = await ctx.api('/api/ygo/banlist/history');
  let tab = TABS[params.get('ver')] ? params.get('ver') : 'riesgo', fmt = params.get('fmt') === 'ocg' ? 'ocg' : 'tcg', q = params.get('carta') || '';
  const cad = h.cadence;
  const last = h.tcg[0];

  ctx.$app.innerHTML = `
    ${ctx.compNav('banlist', 'yugioh')}
    <div class="page-head"><div><h1>⚖️ Banlist: historial y cartas en riesgo</h1>
      <p class="muted">Cada cambio de la banlist del TCG desde ${h.tcg.length ? new Date(`${h.tcg[h.tcg.length - 1].date}T12:00:00`).getFullYear() : ''} y la del OCG, y qué cartas del meta actual tienen más papeletas para el próximo golpe.
        <a href="#/yugioh/cartas?ban=0,1,2">Ver la banlist vigente completa →</a></p></div></div>
    <div class="stat-tiles hl-tiles">
      ${last ? `<div class="stat-tile"><span>📅 Última banlist TCG</span><b>${fmtS(last.date)}</b><small>${ago(last.date)} · ${last.hits} golpes y ${last.freed} liberadas</small></div>` : ''}
      ${cad ? `<div class="stat-tile"><span>⏳ Próxima (estimada)</span><b>~${fmtS(cad.next)}</b><small>sale una cada ${cad.avg_days} días en promedio · no es fecha oficial</small></div>` : ''}
      ${h.risk[0] ? `<div class="stat-tile"><span>🎯 La de más riesgo</span><b class="tile-deck">${e(h.risk[0].name)}</b><small>${h.risk[0].why[0] || ''}</small></div>` : ''}
      ${h.ocg[0] ? `<div class="stat-tile"><span>🏯 Última banlist OCG</span><b>${fmtS(h.ocg[0].date)}</b><small>${h.ocg[0].hits} golpes · ${h.ocg[0].freed} liberadas</small></div>` : ''}
    </div>
    <nav class="sub-tabs" id="banTabs">${Object.entries(TABS).map(([k, t]) => `<a href="#/yugioh/banlist?ver=${k}" data-tab="${k}">${t}</a>`).join('')}</nav>
    <div id="banOut"></div>`;
  const out = document.getElementById('banOut');

  const sync = () => {
    const p = new URLSearchParams();
    if (tab !== 'riesgo') p.set('ver', tab); if (tab === 'historial' && fmt === 'ocg') p.set('fmt', 'ocg'); if (tab === 'carta' && q) p.set('carta', q);
    history.replaceState(null, '', `#/yugioh/banlist${p.toString() ? `?${p}` : ''}`);
    document.querySelectorAll('#banTabs a').forEach(a => { a.classList.toggle('active', a.dataset.tab === tab); a.toggleAttribute('aria-current', a.dataset.tab === tab); });
  };

  const riskView = () => `<section class="panel">
      <p class="card-meta">Estimación nuestra, no de KONAMI. Mezcla el uso en ${h.meta_lists || 'las'} listas de torneo recientes (55 %), si el OCG ya la castigó (25 %) y si es núcleo de un deck dominante (20 %).
        Sirve para no invertir de más en una carta justo antes de que la limiten.</p>
      <div class="bh-risk">${h.risk.map((r, i) => `<article class="bh-rrow" data-ygo="${e(r.id)}">
        <span class="bh-rank">${i + 1}</span>${thumb(r.id)}
        <div class="bh-rinfo"><b>${e(r.name)}</b><ul>${r.why.map(w => `<li>${e(w)}</li>`).join('')}</ul></div>
        <div class="bh-rside"><div class="bh-meter" title="Riesgo ${r.score} de 100"><i style="width:${r.score}%" class="${r.score >= 60 ? 'hi' : r.score >= 35 ? 'mid' : 'lo'}"></i></div>
          <small>Riesgo <b>${r.score}</b>/100</small><span class="bh-chips">${chip(r.now, 'TCG')}${r.ocg < 3 ? chip(r.ocg, 'OCG') : ''}</span></div></article>`).join('')}</div></section>`;

  const groups = [['Prohibidas', x => x.to === 0], ['Limitadas', x => x.to === 1 && x.from > 1], ['Semilimitadas', x => x.to === 2 && x.from > 2], ['Liberadas o más libres', x => x.to > x.from]];
  const change = x => `<li data-ygo="${e(x.id)}">${thumb(x.id)}<span><b>${e(x.name)}</b>${x.arch ? `<small>${e(x.arch)}</small>` : ''}</span>
      <span class="bh-move">${chip(x.from)}<i>→</i>${chip(x.to)}</span></li>`;
  const histView = () => {
    const list = h[fmt];
    return `<div class="segmented bh-fmt" role="group" id="bhFmt"><button type="button" data-f="tcg" class="${fmt === 'tcg' ? 'active' : ''}">TCG</button><button type="button" data-f="ocg" class="${fmt === 'ocg' ? 'active' : ''}">OCG</button></div>
      ${list.map((r, i) => {
        const archs = new Map();
        for (const x of r.changes) if (x.to < x.from && x.arch) archs.set(x.arch, (archs.get(x.arch) || 0) + 1);
        const most = [...archs].sort((a, b) => b[1] - a[1]).filter(([, n]) => n >= 2).slice(0, 3);
        return `<details class="panel bh-rel" ${i === 0 ? 'open' : ''}><summary><span class="bh-date"><b>${fmtD(r.date)}</b><small>${ago(r.date)}</small></span>
          <span class="bh-count"><i class="down">▼ ${r.hits}</i><i class="up">▲ ${r.freed}</i></span>
          ${most.length ? `<span class="bh-most">Más golpeados: ${most.map(([a, n]) => `${e(a)} (${n})`).join(', ')}</span>` : ''}</summary>
          ${groups.map(([t, f]) => { const xs = r.changes.filter(f); return xs.length ? `<h3 class="oc-h3">${t} <span class="muted">(${xs.length})</span></h3><ul class="bh-list">${xs.map(change).join('')}</ul>` : ''; }).join('')}
          ${!r.changes.length ? '<p class="muted">Sin cambios.</p>' : ''}</details>`;
      }).join('')}`;
  };

  const backView = () => `<section class="panel"><p class="card-meta">Cartas restringidas en el TCG que el OCG tiene más libres. Cuando el meta que las hizo peligrosas ya pasó, KONAMI suele soltarlas.</p>
    ${h.comeback.length ? `<ul class="bh-list">${h.comeback.map(x => `<li data-ygo="${e(x.id)}">${thumb(x.id)}<span><b>${e(x.name)}</b>${x.since ? `<small>Así en el TCG desde ${fmtD(x.since)}</small>` : '<small>Así en el TCG desde hace años</small>'}</span>
      <span class="bh-move">${chip(x.now, 'TCG')}${chip(x.ocg, 'OCG')}</span></li>`).join('')}</ul>` : '<p class="muted">No hay diferencias ahora.</p>'}</section>`;

  // Historial de una carta: todos sus cambios en TCG y OCG
  const allNames = new Map();
  for (const k of ['tcg', 'ocg']) for (const r of h[k]) for (const x of r.changes) allNames.set(x.id, x.name);
  for (const r of h.risk) allNames.set(r.id, r.name);
  const cardView = () => {
    const s = q.trim().toLowerCase();
    const id = [...allNames].find(([, n]) => n.toLowerCase() === s)?.[0] || (s ? [...allNames].find(([, n]) => n.toLowerCase().includes(s))?.[0] : null);
    const events = id ? ['tcg', 'ocg'].flatMap(k => h[k].flatMap(r => r.changes.filter(x => x.id === id).map(x => ({ ...x, date: r.date, fmt: k })))).sort((a, b) => b.date.localeCompare(a.date)) : [];
    const risk = id && h.risk.find(r => r.id === id);
    return `<section class="panel"><label class="ex-field grow"><span>Carta</span><input type="search" id="bhCard" list="bhNames" value="${e(q)}" placeholder="Nombre en inglés, p. ej. Maxx &quot;C&quot;" autocomplete="off"></label>
      <datalist id="bhNames">${[...new Set(allNames.values())].sort().map(n => `<option value="${e(n)}"></option>`).join('')}</datalist>
      ${!s ? '<p class="card-meta">Escribe una carta para ver cada vez que cambió en la banlist del TCG y del OCG.</p>'
        : !id ? '<p class="muted">Esa carta no cambió en las banlists recientes (o el nombre no coincide).</p>'
        : `<div class="bh-card" data-ygo="${e(id)}">${thumb(id)}<b>${e(allNames.get(id))}</b></div>
          ${risk ? `<p class="oc-verdict st-down">Riesgo para la próxima banlist: <b>${risk.score}/100</b> · ${risk.why.map(e).join(' · ')}</p>` : ''}
          <ol class="bh-time">${events.map(x => `<li><span class="bh-tfmt ${x.fmt}">${x.fmt.toUpperCase()}</span><b>${fmtD(x.date)}</b><span class="bh-move">${chip(x.from)}<i>→</i>${chip(x.to)}</span></li>`).join('')}</ol>`}</section>`;
  };

  const render = () => {
    sync();
    out.innerHTML = tab === 'riesgo' ? riskView() : tab === 'historial' ? histView() : tab === 'volver' ? backView() : cardView();
    if (tab === 'historial') document.getElementById('bhFmt').addEventListener('click', ev => { const b = ev.target.closest('[data-f]'); if (b) { fmt = b.dataset.f; render(); } });
    if (tab === 'carta') {
      const inp = document.getElementById('bhCard');
      inp.addEventListener('change', () => { q = inp.value; render(); document.getElementById('bhCard')?.focus(); });
    }
  };
  document.getElementById('banTabs').addEventListener('click', ev => { const a = ev.target.closest('[data-tab]'); if (!a) return; ev.preventDefault(); tab = a.dataset.tab; render(); });
  render();
}
