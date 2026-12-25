// Explorador de decks ganadores (Yu-Gi-Oh!): todas las listas de torneo recientes del TCG o del OCG, con filtros por
// deck, lugar, fecha, tamaño del torneo y cartas que lleva (o no). El servidor entrega el índice completo y aquí se filtra.
import { imgAttrs } from '../img.js';

let ctx;
const e = v => ctx.esc(v);
const PAGE = 30;
const PLACES = { all: ['Todos', 99], win: ['1.º', 1], t4: ['Top 4', 4], t8: ['Top 8', 8] };
const PERIODS = { d14: ['2 semanas', 14], d30: ['1 mes', 30], d90: ['3 meses', 90], all: ['Todo', 0] };
const SIZES = { 0: 'Cualquiera', 32: '32+ jugadores', 64: '64+', 128: '128+' };
const SORTS = { recent: 'Más recientes', place: 'Mejor lugar', size: 'Torneo más grande' };
const art = id => (/^\d+$/.test(String(id || '')) ? `/img/ygo/art/${id}.jpg` : '');
const placeLabel = d => (d.pn === 1 ? '🏆 Campeón' : d.pn === 2 ? '🥈 2.º lugar' : d.pn <= 4 ? 'Top 4' : d.pn <= 8 ? 'Top 8' : d.pn <= 16 ? 'Top 16' : d.pl || 'Top');
const pctf = n => `${Math.round(n)}%`;

export async function viewExplorer(c, params = new URLSearchParams()) {
  ctx = c;
  const st = {
    fmt: params.get('fmt') === 'ocg' ? 'ocg' : 'tcg', deck: params.get('deck') || '', place: PLACES[params.get('lugar')] ? params.get('lugar') : 'all',
    period: PERIODS[params.get('periodo')] ? params.get('periodo') : 'all', size: Number(params.get('min')) || 0, sort: SORTS[params.get('orden')] ? params.get('orden') : 'recent',
    inc: (params.get('con') || '').split(',').filter(Boolean), exc: (params.get('sin') || '').split(',').filter(Boolean), shown: PAGE,
  };
  ctx.$app.innerHTML = `${ctx.compNav('explorador', 'yugioh')}<p class="muted">Cargando las listas de torneo…</p>`;
  let idx;
  const load = async () => {
    try { idx = await ctx.api(`/api/meta/yugioh/explorer?fmt=${st.fmt}`); } catch (err) { idx = { error: err.message, decks: [], cards: [] }; }
    // Cartas: id → { name, es, k } y listas con sus cartas en Map (id → copias) para filtrar rápido
    idx.card = new Map(idx.cards.map(([id, name, k, es]) => [id, { id, name, k, es: es || '' }]));
    const ids = idx.cards.map(x => x[0]);
    const dec = s => new Map((s || '').split(',').filter(Boolean).map(p => { const [i, n] = p.split('.'); return [ids[Number(i)], Number(n) || 1]; }));
    idx.list = idx.decks.map(d => ({ ...d, M: dec(d.m), X: dec(d.x), S: dec(d.s) }));
    idx.last = idx.list.reduce((a, d) => (d.d && d.d > a ? d.d : a), '');
  };
  await load();

  const cardName = id => { const k = idx.card.get(id); return k ? (k.es && k.es !== k.name ? `${k.es}` : k.name) : `Carta ${id}`; };
  const has = (d, id) => d.M.has(id) || d.X.has(id) || d.S.has(id);
  const filtered = () => {
    const minDate = PERIODS[st.period][1] && idx.last ? new Date(Date.parse(idx.last) - PERIODS[st.period][1] * 864e5).toISOString().slice(0, 10) : '';
    const out = idx.list.filter(d => (!st.deck || d.a === st.deck) && d.pn <= PLACES[st.place][1] && (!minDate || (d.d && d.d >= minDate))
      && (!st.size || (d.p || 0) >= st.size) && st.inc.every(id => has(d, id)) && !st.exc.some(id => has(d, id)));
    const by = { recent: (a, b) => String(b.d).localeCompare(String(a.d)) || a.pn - b.pn, place: (a, b) => a.pn - b.pn || (b.p || 0) - (a.p || 0), size: (a, b) => (b.p || 0) - (a.p || 0) || a.pn - b.pn };
    return out.sort(by[st.sort]);
  };
  const syncUrl = () => {
    const q = new URLSearchParams();
    if (st.fmt !== 'tcg') q.set('fmt', st.fmt); if (st.deck) q.set('deck', st.deck); if (st.place !== 'all') q.set('lugar', st.place);
    if (st.period !== 'all') q.set('periodo', st.period); if (st.size) q.set('min', st.size); if (st.sort !== 'recent') q.set('orden', st.sort);
    if (st.inc.length) q.set('con', st.inc.join(',')); if (st.exc.length) q.set('sin', st.exc.join(','));
    history.replaceState(null, '', `#/competitivo/yugioh/explorador${q.toString() ? `?${q}` : ''}`);
  };
  const seg = (key, opts) => `<div class="segmented" role="group" data-seg="${key}">${Object.entries(opts).map(([k, v]) => `<button type="button" data-v="${k}" class="${String(st[key]) === k ? 'active' : ''}">${Array.isArray(v) ? v[0] : v}</button>`).join('')}</div>`;

  const render = () => {
    const archs = new Map();
    for (const d of idx.list) archs.set(d.a, (archs.get(d.a) || 0) + 1);
    const span = idx.list.map(d => d.d).filter(Boolean).sort();
    ctx.$app.innerHTML = `
      ${ctx.compNav('explorador', 'yugioh')}
      <div class="page-head"><div><h1>🔎 Explorador de decks ganadores</h1>
        <p class="muted">${idx.list.length} listas de torneo ${st.fmt === 'ocg' ? 'de OCG (Japón y Asia)' : 'del TCG'}${span.length ? ` del ${fmtD(span[0])} al ${fmtD(span[span.length - 1])}` : ''}. Filtra por deck, lugar, fecha o por las cartas que llevan.</p></div></div>
      ${idx.error ? `<div class="panel"><p>${e(idx.error)}</p></div>` : ''}
      <section class="panel ex-filters">
        <div class="ex-row">${seg('fmt', { tcg: 'TCG', ocg: 'OCG' })}
          <label class="ex-field"><span>Deck</span><select id="exDeck"><option value="">Todos los decks</option>${[...archs].sort((a, b) => b[1] - a[1]).map(([a, n]) => `<option value="${e(a)}" ${a === st.deck ? 'selected' : ''}>${e(a)} (${n})</option>`).join('')}</select></label>
          <label class="ex-field"><span>Torneo</span><select id="exSize">${Object.entries(SIZES).map(([k, v]) => `<option value="${k}" ${Number(k) === st.size ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          <label class="ex-field"><span>Orden</span><select id="exSort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${k === st.sort ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
        <div class="ex-row"><div class="ex-field"><span>Lugar</span>${seg('place', PLACES)}</div><div class="ex-field"><span>Periodo</span>${seg('period', PERIODS)}</div></div>
        <div class="ex-row ex-cards">
          <label class="ex-field grow"><span>Que lleve la carta</span><input type="search" id="exInc" list="exCardList" placeholder="Ash Blossom, Nibiru…" autocomplete="off"></label>
          <label class="ex-field grow"><span>Que no lleve</span><input type="search" id="exExc" list="exCardList" placeholder="Nombre de la carta" autocomplete="off"></label>
          <datalist id="exCardList"></datalist></div>
        <div class="ex-chips" id="exChips"></div>
      </section>
      <div id="exOut"></div>`;
    // Opciones del buscador de cartas: las más jugadas primero (nombre en inglés y en español)
    const use = new Map();
    for (const d of idx.list) for (const m of [d.M, d.X, d.S]) for (const id of m.keys()) use.set(id, (use.get(id) || 0) + 1);
    document.getElementById('exCardList').innerHTML = [...use].sort((a, b) => b[1] - a[1]).slice(0, 700).flatMap(([id]) => {
      const k = idx.card.get(id); if (!k) return [];
      return [`<option value="${e(k.name)}"></option>`, ...(k.es && k.es !== k.name ? [`<option value="${e(k.es)}"></option>`] : [])];
    }).join('');
    bind();
    results();
  };

  const results = () => {
    syncUrl();
    const list = filtered();
    const out = document.getElementById('exOut');
    document.getElementById('exChips').innerHTML = [...st.inc.map(id => ['inc', id]), ...st.exc.map(id => ['exc', id])].map(([t, id]) =>
      `<button type="button" class="ex-chip ${t}" data-rm="${t}:${e(id)}">${t === 'inc' ? 'Con' : 'Sin'} ${e(cardName(id))} ✕</button>`).join('')
      + (st.inc.length || st.exc.length || st.deck || st.place !== 'all' || st.period !== 'all' || st.size ? '<button type="button" class="ex-chip clear" data-rm="all">Quitar filtros</button>' : '');
    if (!list.length) { out.innerHTML = '<div class="panel ex-empty"><p>Ninguna lista cumple con esos filtros. Prueba quitando alguno.</p></div>'; return; }
    const n = list.length, wins = list.filter(d => d.pn === 1).length;
    // Reparto por deck (si no se eligió uno) y cartas más jugadas en estas listas
    const archs = new Map();
    for (const d of list) { const a = archs.get(d.a) || { n: 0, w: 0, t4: 0, c: d.c }; a.n++; if (d.pn === 1) a.w++; if (d.pn <= 4) a.t4++; archs.set(d.a, a); }
    const usage = (key, lim) => {
      const m = new Map();
      for (const d of list) for (const [id, c] of d[key]) { const r = m.get(id) || { id, n: 0, copies: 0 }; r.n++; r.copies += c; m.set(id, r); }
      return [...m.values()].filter(r => !st.inc.includes(r.id)).sort((a, b) => b.n - a.n || b.copies - a.copies).slice(0, lim);
    };
    const cardTile = r => `<figure class="ex-card"><button type="button" class="oc-card" data-ygo="${e(r.id)}" title="${e(cardName(r.id))}"><img ${imgAttrs(`/img/ygo/small/${r.id}.jpg`, 90, { sizes: '(max-width: 700px) 22vw, 90px' })} alt="${e(cardName(r.id))}" loading="lazy" decoding="async"></button>
      <figcaption><b>${pctf(r.n / n * 100)}</b><small>${(r.copies / r.n).toFixed(1)}×</small><button type="button" class="ex-add" data-add="${e(r.id)}" title="Ver solo las listas con esta carta">+ filtrar</button></figcaption></figure>`;
    const top = [...archs].sort((a, b) => b[1].n - a[1].n);
    out.innerHTML = `
      <div class="stat-tiles ex-kpis"><div class="stat-tile"><span>Listas</span><b>${n}</b></div><div class="stat-tile"><span>Campeonatos</span><b>${wins}</b></div>
        <div class="stat-tile"><span>Decks distintos</span><b>${archs.size}</b></div><div class="stat-tile"><span>Torneos</span><b>${new Set(list.map(d => d.t)).size}</b></div></div>
      ${!st.deck && archs.size > 1 ? `<section class="panel"><div class="panel-title"><h2>📊 Qué decks aparecen</h2></div>
        <div class="ex-bars">${top.slice(0, 12).map(([a, v]) => `<button type="button" class="ex-bar" data-deck="${e(a)}">${ctx.ygoFace(v.c, {}, a)}<span class="ex-bar-name">${e(a)}</span>
          <span class="ex-bar-track"><i style="width:${(v.n / top[0][1].n * 100).toFixed(1)}%"></i></span><b>${pctf(v.n / n * 100)}</b><small>${v.n} · ${v.w} 1.º</small></button>`).join('')}</div></section>` : ''}
      <section class="panel"><div class="panel-title"><h2>🃏 Cartas más jugadas ${st.deck ? `en ${e(st.deck)}` : 'en estas listas'}</h2></div>
        <p class="card-meta">% de las ${n} listas que la llevan y copias promedio. Toca <b>+ filtrar</b> para ver solo las listas que la juegan.</p>
        <h3 class="oc-h3">Main Deck</h3><div class="ex-grid">${usage('M', st.deck ? 24 : 16).map(cardTile).join('')}</div>
        <h3 class="oc-h3">Extra Deck</h3><div class="ex-grid">${usage('X', 12).map(cardTile).join('')}</div>
        <details class="oc-more"><summary>Side Deck</summary><div class="ex-grid">${usage('S', 16).map(cardTile).join('')}</div></details></section>
      <section class="panel"><div class="panel-title"><h2>🏆 Listas (${n})</h2></div>
        <div class="ex-list">${list.slice(0, st.shown).map(row).join('')}</div>
        ${n > st.shown ? `<button type="button" class="btn small" id="exMore">Ver más (${n - st.shown})</button>` : ''}</section>`;
  };

  const fmtD = d => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }) : '');
  const row = d => `<article class="ev-card ex-deck" data-id="${e(d.id)}">
      <button type="button" class="ex-head" aria-expanded="false">
        <span class="ex-art">${art(d.c) ? `<img ${imgAttrs(art(d.c), 64)} alt="" loading="lazy" decoding="async">` : ''}</span>
        <span class="ex-main"><b>${e(d.a)}</b><small>${e(d.w || 'Jugador')} · ${e(d.t || 'Torneo')}</small></span>
        <span class="ex-place p${Math.min(d.pn, 9)}">${placeLabel(d)}</span>
        <span class="ex-meta"><small>${fmtD(d.d)}</small><small>${d.p ? `${d.p} jugadores` : ''}</small></span></button>
      <div class="ev-body" hidden><div class="ev-list-body"></div></div></article>`;

  const openDeck = async art => {
    const body = art.querySelector('.ev-body'), btn = art.querySelector('.ex-head');
    const open = body.hidden;
    body.hidden = !open; btn.setAttribute('aria-expanded', String(open));
    if (!open || body.dataset.loaded) return;
    body.dataset.loaded = '1';
    const box = body.querySelector('.ev-list-body');
    box.innerHTML = '<div class="ev-list ev-loading" aria-busy="true"><span></span><span></span><span></span><p>Cargando la lista…</p></div>';
    try {
      const r = await ctx.api(`/api/meta/yugioh/explorer/deck?fmt=${st.fmt}&id=${art.dataset.id}`);
      box.innerHTML = ctx.champListHTML(r.list) + (r.url ? `<p class="card-meta"><a href="${e(r.url)}" target="_blank" rel="noopener">Ver la lista en YGOPRODeck ↗</a></p>` : '');
      ctx.mountYgoListTools(box, r.list, r.archetype, r.player || 'torneo');
    } catch (err) { box.innerHTML = `<div class="ev-list empty small">${e(err.message)}</div>`; delete body.dataset.loaded; }
  };

  // Una carta por nombre (inglés o español), exacto o el más jugado que lo contenga
  const findCard = q => {
    const s = q.trim().toLowerCase(); if (!s) return null;
    const all = [...idx.card.values()];
    return all.find(k => k.name.toLowerCase() === s || k.es.toLowerCase() === s)
      || all.find(k => k.name.toLowerCase().includes(s) || k.es.toLowerCase().includes(s)) || null;
  };

  function bind() {
    ctx.$app.querySelectorAll('[data-seg]').forEach(g => g.addEventListener('click', async ev => {
      const b = ev.target.closest('[data-v]'); if (!b) return;
      const key = g.dataset.seg;
      st[key] = b.dataset.v; st.shown = PAGE;
      if (key === 'fmt') { st.deck = ''; st.inc = []; st.exc = []; ctx.$app.querySelector('#exOut').innerHTML = '<p class="muted">Cargando…</p>'; await load(); return render(); }
      g.querySelectorAll('button').forEach(x => x.classList.toggle('active', x === b));
      results();
    }));
    const sel = (id, key, num) => document.getElementById(id).addEventListener('change', ev => { st[key] = num ? Number(ev.target.value) : ev.target.value; st.shown = PAGE; results(); });
    sel('exDeck', 'deck'); sel('exSize', 'size', true); sel('exSort', 'sort');
    for (const [id, key] of [['exInc', 'inc'], ['exExc', 'exc']]) {
      const inp = document.getElementById(id);
      const add = () => {
        const k = findCard(inp.value); if (!k) return inp.value && ctx.toast('No encontré esa carta en estas listas');
        if (!st[key].includes(k.id)) st[key].push(k.id);
        st[key === 'inc' ? 'exc' : 'inc'] = st[key === 'inc' ? 'exc' : 'inc'].filter(x => x !== k.id);
        inp.value = ''; st.shown = PAGE; results();
      };
      inp.addEventListener('change', add);
      inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); add(); } });
    }
    const out = document.getElementById('exOut');
    document.getElementById('exChips').addEventListener('click', ev => {
      const b = ev.target.closest('[data-rm]'); if (!b) return;
      if (b.dataset.rm === 'all') { Object.assign(st, { deck: '', place: 'all', period: 'all', size: 0, inc: [], exc: [] }); return render(); }
      const [t, id] = b.dataset.rm.split(':'); st[t] = st[t].filter(x => x !== id); results();
    });
    out.addEventListener('click', ev => {
      const add = ev.target.closest('[data-add]');
      if (add) { if (!st.inc.includes(add.dataset.add)) st.inc.push(add.dataset.add); st.shown = PAGE; results(); return window.scrollTo({ top: 0, behavior: 'smooth' }); }
      const deck = ev.target.closest('[data-deck]');
      if (deck) { st.deck = deck.dataset.deck; document.getElementById('exDeck').value = st.deck; st.shown = PAGE; return results(); }
      if (ev.target.id === 'exMore') { st.shown += PAGE; return results(); }
      const head = ev.target.closest('.ex-head');
      if (head) openDeck(head.closest('.ex-deck'));
    });
  }
  render();
}
