// Mi colección (Yu-Gi-Oh!): cartas que tengo y cuántas copias, su valor estimado, agregar por búsqueda o desde
// mis decks. Y la calculadora de probabilidades suelta (sin deck guardado).
import { handProbability } from './deck-tools.js';

let ctx;
const e = v => ctx.esc(v);
const KIND = { monster: 'Monstruo', spell: 'Mágica', trap: 'Trampa', extra: 'Extra' };

export async function viewCollection(c, params) {
  ctx = c;
  if (!ctx.requireLogin()) return;
  const cards = await ctx.collection.all(true);
  const ids = Object.keys(cards);
  const q = (params.get('q') || '').toLowerCase();
  // Precio de cada carta (el más bajo de TCGplayer) para el valor de la colección
  const [prices, fxr, decks] = await Promise.all([
    ids.length ? ctx.api('/api/decks/ygo-resolve', { method: 'POST', body: { ids: ids.slice(0, 150) } }).then(r => r.byId).catch(() => ({})) : {},
    ctx.api('/api/fx').catch(() => ({})),
    ctx.api('/api/decks').then(r => r.decks.filter(d => d.game === 'yugioh')).catch(() => []),
  ]);
  const rate = fxr.fx?.rate || 0;
  const rows = ids.map(id => ({ id, ...cards[id], price: prices[id]?.market_price || 0, img: prices[id]?.image_small || '' }))
    .filter(r => !q || r.name.toLowerCase().includes(q)).sort((a, b) => b.price * b.n - a.price * a.n || a.name.localeCompare(b.name));
  const total = ids.reduce((n, id) => n + cards[id].n, 0);
  const value = ids.reduce((n, id) => n + cards[id].n * (prices[id]?.market_price || 0), 0) * rate;
  ctx.$app.innerHTML = `
    ${ctx.compNav('coleccion', 'yugioh')}
    <div class="page-head"><div><h1>📒 Mi colección de Yu-Gi-Oh!</h1>
      <p class="muted">Registra las cartas que tienes: en cada deck y en cada arquetipo verás solo lo que te falta y dónde comprarlo.</p></div></div>
    <div class="stat-tiles">
      <div class="stat-tile"><span>Cartas</span><b>${total}</b><small>${ids.length} distintas</small></div>
      <div class="stat-tile"><span>Valor estimado</span><b>${value ? ctx.money(Math.round(value)) : '—'}</b><small>precio más bajo de TCGplayer</small></div>
      <div class="stat-tile"><span>Mis decks de Yu-Gi-Oh!</span><b>${decks.length}</b><small><a href="#/decks">ver decks</a></small></div>
      <a class="stat-tile hl-tile" href="#/coleccion/armar"><span>🧩 ¿Qué deck puedo armar?</span><b class="tile-deck">Ver decks del meta</b><small>con lo que ya tienes y cuánto te falta</small></a>
      <div class="stat-tile"><span>Herramientas</span><b class="tile-deck"><a href="#/herramientas/probabilidad">🎲 Probabilidades</a></b><small>calcula tus manos iniciales</small></div>
    </div>
    <section class="panel"><div class="panel-title"><h2>➕ Agregar cartas</h2></div>
      <div class="search-row"><input type="search" id="collQ" placeholder="Nombre de la carta (inglés o español)…" autocomplete="off" aria-label="Buscar carta para agregar"></div>
      <div id="collRes" class="coll-results"></div>
      ${decks.length ? `<div class="coll-from-deck"><label>O agrega todas las cartas de un deck que ya tienes armado:
        <select id="fromDeck"><option value="">Elige un deck…</option>${decks.map(d => `<option value="${e(d.id)}">${e(d.name)}</option>`).join('')}</select></label>
        <button type="button" class="btn small" id="addDeck">Agregar</button></div>` : ''}
    </section>
    <section class="panel"><div class="panel-title"><h2>Mis cartas</h2><input type="search" id="collFilter" class="mini-search" placeholder="Filtrar…" value="${e(params.get('q') || '')}"></div>
      ${rows.length ? `<div class="table-wrap"><table class="mine coll-table"><thead><tr><th>Carta</th><th>Tipo</th><th>Copias</th><th>Valor</th></tr></thead><tbody>
        ${rows.map(r => `<tr data-id="${e(r.id)}"><td><span class="coll-card" data-ygo="${e(r.id)}" data-ygo-link>${r.img ? `<img src="${e(r.img)}" alt="" loading="lazy">` : ''}<b>${e(r.name)}</b></span></td>
          <td>${KIND[r.kind] || ''}</td>
          <td><span class="qty-ctl"><button type="button" class="btn small ghost" data-d="-1" aria-label="Quitar una">−</button><b>${r.n}</b><button type="button" class="btn small ghost" data-d="1" aria-label="Agregar una">＋</button></span></td>
          <td>${r.price && rate ? ctx.money(Math.round(r.price * rate * r.n)) : '—'}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty small">Aún no tienes cartas registradas. Búscalas arriba o agrega un deck completo.</div>'}
    </section>`;

  ctx.$app.querySelector('.coll-table')?.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-d]'); if (!b) return;
    const tr = b.closest('tr'), id = tr.dataset.id;
    const n = await ctx.collection.add({ id, name: cards[id]?.name, kind: cards[id]?.kind }, Number(b.dataset.d));
    if (n) tr.querySelector('.qty-ctl b').textContent = n; else tr.remove();
  });
  let t;
  const res = document.getElementById('collRes');
  document.getElementById('collQ').addEventListener('input', ev => {
    clearTimeout(t);
    const q2 = ev.target.value.trim();
    if (q2.length < 2) { res.innerHTML = ''; return; }
    t = setTimeout(async () => {
      res.innerHTML = '<span class="muted">Buscando…</span>';
      const { results } = await ctx.api(`/api/ygo/search?q=${encodeURIComponent(q2)}`).catch(() => ({ results: [] }));
      res.innerHTML = results.length ? results.map(r => `<div class="coll-hit" data-ygo="${e(r.id)}"><b>${e(r.name)}</b><small>${e(r.type)}</small>
        <button type="button" class="btn small" data-add="${e(r.id)}" data-name="${e(r.name)}" data-kind="${e(r.kind)}">＋ Agregar</button></div>`).join('') : '<span class="muted">Sin resultados.</span>';
    }, 350);
  });
  res.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-add]'); if (!b) return;
    await ctx.collection.add({ id: b.dataset.add, name: b.dataset.name, kind: b.dataset.kind }, 1);
    b.textContent = '✔ Agregada';
  });
  document.getElementById('addDeck')?.addEventListener('click', async () => {
    const id = document.getElementById('fromDeck').value; if (!id) return;
    const { deck } = await ctx.api(`/api/decks/${id}`);
    const list = deck.cards.map(x => ({ id: String(x.ref_id || '').split('|')[0], name: x.name, kind: x.category, qty: x.qty })).filter(x => /^\d+$/.test(x.id));
    const r = await ctx.api('/api/collection/bulk', { method: 'POST', body: { cards: list, mode: 'max' } });
    ctx.toast(`Listo: ${r.added} cartas del deck en tu colección`);
    ctx.go('#/coleccion?r=' + Date.now());
  });
  let ft;
  document.getElementById('collFilter').addEventListener('input', ev => {
    clearTimeout(ft); ft = setTimeout(() => ctx.$app.querySelectorAll('.coll-table tbody tr').forEach(tr => {
      tr.hidden = !tr.textContent.toLowerCase().includes(ev.target.value.trim().toLowerCase());
    }), 150);
  });
}

// Calculadora suelta: tamaño del deck, mano y hasta 3 grupos de cartas
export function viewProbCalc(c) {
  ctx = c;
  const saved = JSON.parse(localStorage.getItem('probCalc') || 'null') || { N: 40, groups: [['Starters', 9, 1], ['Hand traps', 9, 1], ['Bricks', 3, 0]] };
  ctx.$app.innerHTML = `
    ${ctx.compNav('probabilidad', 'yugioh')}
    <div class="page-head"><div><h1>🎲 Calculadora de probabilidades</h1>
      <p class="muted">Probabilidad exacta (hipergeométrica) de abrir lo que necesitas. Si tienes el deck guardado, en el deck encontrarás esta herramienta con tus cartas.</p></div></div>
    <section class="panel"><div class="calc-grid">
      <label>Cartas en el deck <input type="number" id="cN" min="1" max="60" value="${saved.N}"></label>
      ${saved.groups.map(([name, size, min], i) => `<fieldset class="calc-g"><legend><input type="text" data-g="${i}" data-f="name" value="${e(name)}" aria-label="Nombre del grupo"></legend>
        <label>Copias en el deck <input type="number" min="0" max="60" data-g="${i}" data-f="size" value="${size}"></label>
        <label>Quiero al menos <input type="number" min="0" max="6" data-g="${i}" data-f="min" value="${min}"></label>
        <label class="chk"><input type="checkbox" data-g="${i}" data-f="none" ${min === 0 && i === 2 ? 'checked' : ''}> Ninguna (0)</label></fieldset>`).join('')}
    </div><div id="calcOut" class="calc-out"></div></section>`;
  const calc = () => {
    const N = Number(document.getElementById('cN').value) || 40;
    const groups = saved.groups.map((_, i) => {
      const v = f => ctx.$app.querySelector(`[data-g="${i}"][data-f="${f}"]`);
      return { name: v('name').value, size: Number(v('size').value) || 0, min: Number(v('min').value) || 0, none: v('none').checked };
    });
    saved.N = N; saved.groups = groups.map(g => [g.name, g.size, g.none ? 0 : g.min]);
    localStorage.setItem('probCalc', JSON.stringify(saved));
    const conds = groups.filter(g => g.size > 0 && (g.none || g.min > 0)).map(g => ({ size: g.size, min: g.none ? 0 : g.min, max: g.none ? 0 : 99 }));
    const row = n => `${(handProbability(N, n, conds) * 100).toFixed(1)}%`;
    document.getElementById('calcOut').innerHTML = conds.length ? `<div class="need-sum">
      ${[[5, 'Mano de 5 (yendo primero)'], [6, 'Mano de 6 (yendo segundo)'], [7, 'Mano de 7 (Pokémon)']].map(([n, t]) => `<div><b>${row(n)}</b><span>${t}</span></div>`).join('')}</div>
      <p class="card-meta">Probabilidad de cumplir todas las condiciones a la vez: ${groups.filter(g => g.size > 0 && (g.none || g.min > 0)).map(g => g.none ? `ningún(a) ${e(g.name)}` : `al menos ${g.min} ${e(g.name)}`).join(' y ')}.</p>`
      : '<p class="muted">Pon cuántas copias tiene cada grupo y qué quieres abrir.</p>';
  };
  ctx.$app.querySelectorAll('input').forEach(i => i.addEventListener('input', calc));
  calc();
}
