// "¿Qué deck puedo armar con mi colección?" (Yu-Gi-Oh!): cada deck del meta comparado con tus cartas — su núcleo y la
// lista ganadora más cercana —, qué te falta, cuánto cuesta y qué cartas conviene comprar primero porque sirven a varios decks.
import { imgAttrs } from '../img.js';

let ctx;
const e = v => ctx.esc(v);
const art = id => (/^\d+$/.test(String(id || '')) ? `/img/ygo/art/${id}.jpg` : '');
const SORTS = { completo: 'Lo que más tengo', barato: 'Más barato de terminar', fuerte: 'Más fuerte del meta' };
const placeTxt = b => (b.pn === 1 ? '🏆 Campeón' : b.pn === 2 ? '🥈 2.º lugar' : b.placement || 'Top');

export async function viewBuildable(c, params = new URLSearchParams()) {
  ctx = c;
  if (!ctx.requireLogin()) return;
  ctx.$app.innerHTML = `${ctx.compNav('armar', 'yugioh')}<p class="muted">Comparando tu colección con el meta…</p>`;
  let r;
  try { r = await ctx.api('/api/collection/buildable'); } catch (err) { ctx.$app.innerHTML = `${ctx.compNav('armar', 'yugioh')}<div class="panel"><p>${e(err.message)}</p></div>`; return; }
  const money = v => (v != null ? ctx.money(Math.round(v)) : '—');
  const coll = await ctx.collection.all();
  const ownedBy = new Map();
  for (const x of Object.values(coll)) { const k = String(x.name || '').toLowerCase(); if (k) ownedBy.set(k, (ownedBy.get(k) || 0) + x.n); }
  let sort = SORTS[params.get('orden')] ? params.get('orden') : 'completo';

  const head = `${ctx.compNav('armar', 'yugioh')}
    <div class="page-head"><div><h1>🧩 ¿Qué deck puedo armar?</h1>
      <p class="muted">Comparamos tus ${r.owned_copies} cartas (${r.owned_cards} distintas) con el núcleo de cada deck del meta y con ${r.meta_lists} listas de torneo recientes. Precios: lo más bajo de TCGplayer en pesos.</p></div></div>`;
  if (!r.owned_cards) {
    ctx.$app.innerHTML = `${head}<section class="panel bd-empty"><h2>Tu colección está vacía</h2>
      <p>Registra las cartas que tienes (una por una o un deck completo de golpe) y aquí verás qué decks del meta ya casi puedes armar y qué te falta comprar.</p>
      <a class="btn" href="#/coleccion">📒 Ir a mi colección</a></section>`;
    return;
  }
  const bar = (p, cls = '') => `<span class="bd-bar ${cls}"><i style="width:${p}%"></i></span>`;
  const tierChip = a => (a.tier != null ? `<span class="tier t${a.tier}">Tier ${a.tier}</span>` : '<span class="tier">Rogue</span>');
  const missGrid = list => `<div class="bd-miss">${list.map(m => `<figure class="bd-mc" data-ygo="${e(m.id)}" title="${e(m.name)}">
      <img ${imgAttrs(`/img/ygo/small/${m.id}.jpg`, 84, { sizes: '(max-width: 700px) 22vw, 84px' })} alt="${e(m.name)}" loading="lazy" decoding="async">
      <b class="bd-q">×${m.qty}</b><figcaption>${m.mxn ? money(m.mxn * m.qty) : '—'}</figcaption></figure>`).join('')}</div>`;

  const render = () => {
    const list = [...r.archetypes].sort(sort === 'barato' ? (a, b) => (a.core.mxn ?? 1e9) - (b.core.mxn ?? 1e9) : sort === 'fuerte' ? (a, b) => (b.power ?? -1) - (a.power ?? -1) : () => 0);
    const near = r.archetypes.slice(0, 3);
    ctx.$app.innerHTML = `${head}
      <div class="bd-top">${near.map(a => `<button type="button" class="bd-hero" data-open="${e(a.name)}">
        <span class="bd-art">${art(a.cover) ? `<img ${imgAttrs(art(a.cover), 320, { sizes: '(max-width: 700px) 92vw, 320px' })} alt="" decoding="async">` : ''}</span>
        <span class="bd-hinfo"><span class="bd-hrow">${tierChip(a)}${a.power != null ? `<small>poder ${a.power}</small>` : ''}</span><b>${e(a.name)}</b>
          <span class="bd-pct"><b>${a.core.pct}%</b> del núcleo</span>${bar(a.core.pct, 'big')}
          <small>${a.core.missing.length ? `Te faltan ${a.core.missing.reduce((n, m) => n + m.qty, 0)} cartas · ${money(a.core.mxn)}` : '¡Ya tienes todo el núcleo!'}</small></span></button>`).join('')}</div>
      ${r.key_cards.length ? `<section class="panel"><div class="panel-title"><h2>🛒 Compra esto primero</h2></div>
        <p class="card-meta">Te faltan en el núcleo de varios de los decks que más tienes avanzados: cada copia te acerca a más de un deck a la vez.</p>
        <div class="bd-keys">${r.key_cards.map(k => `<figure class="bd-key" data-ygo="${e(k.id)}">
          <img ${imgAttrs(`/img/ygo/small/${k.id}.jpg`, 96, { sizes: '(max-width: 700px) 28vw, 96px' })} alt="${e(k.name)}" loading="lazy" decoding="async">
          <figcaption><b>${e(k.name)}</b><small>Sirve a ${k.decks.length} decks · ${k.mxn ? `${money(k.mxn)} c/u` : '—'}</small></figcaption></figure>`).join('')}</div></section>` : ''}
      <section class="panel"><div class="panel-title"><h2>📋 Todos los decks del meta</h2>
        <label class="ex-field"><span>Ordenar</span><select id="bdSort">${Object.entries(SORTS).map(([k, t]) => `<option value="${k}" ${k === sort ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
        <div class="bd-list">${list.map(a => `<article class="bd-row" data-name="${e(a.name)}">
          <button type="button" class="bd-rhead" aria-expanded="false">
            <span class="ex-art">${art(a.cover) ? `<img ${imgAttrs(art(a.cover), 56)} alt="" loading="lazy" decoding="async">` : ''}</span>
            <span class="bd-rname"><b>${e(a.name)}</b><span>${tierChip(a)}<small>${a.lists} listas</small></span></span>
            <span class="bd-rcore"><small>Núcleo</small><b>${a.core.pct}%</b>${bar(a.core.pct)}</span>
            <span class="bd-rcost"><small>Para terminarlo</small><b>${a.core.missing.length ? money(a.core.mxn) : '✔ Completo'}</b></span></button>
          <div class="bd-body" hidden></div></article>`).join('')}</div></section>`;
    document.getElementById('bdSort').addEventListener('change', ev => { sort = ev.target.value; history.replaceState(null, '', `#/coleccion/armar${sort !== 'completo' ? `?orden=${sort}` : ''}`); render(); });
  };

  const open = row => {
    const a = r.archetypes.find(x => x.name === row.dataset.name); if (!a) return;
    const body = row.querySelector('.bd-body'), btn = row.querySelector('.bd-rhead');
    const show = body.hidden;
    body.hidden = !show; btn.setAttribute('aria-expanded', String(show));
    if (!show || body.dataset.done) return;
    body.dataset.done = '1';
    const b = a.best;
    body.innerHTML = `
      <h3 class="oc-h3">Núcleo: ${a.core.got} de ${a.core.need} cartas</h3>
      <p class="card-meta">Las que van en la mitad o más de las listas de ${e(a.name)}, con las copias más comunes.</p>
      ${a.core.missing.length ? `<p class="bd-sum">Te faltan <b>${a.core.missing.reduce((n, m) => n + m.qty, 0)}</b> cartas · <b>${money(a.core.mxn)}</b></p>${missGrid(a.core.missing)}` : '<p class="oc-verdict st-up">Tienes todo el núcleo: solo te falta elegir los techs.</p>'}
      ${b ? `<h3 class="oc-h3">🏆 La lista ganadora más cercana a tu colección</h3>
        <p class="bd-best"><b>${placeTxt(b)}</b> · ${e(b.player || 'Jugador')} · ${e(b.tournament || 'Torneo')}${b.date ? ` · ${new Date(`${b.date}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}` : ''}</p>
        <p class="bd-sum">Tienes el <b>${b.pct}%</b> (${b.got} de ${b.need} cartas del Main y Extra)${b.missing.length ? ` · te faltan <b>${money(b.mxn)}</b>` : ''}</p>
        <div class="ev-card bd-list-card"><div class="ev-body"><div class="ev-list-body"></div></div></div>
        <p class="oc-links"><button type="button" class="btn small" data-load="${e(b.id)}">Ver la lista completa</button>
          <a class="btn small ghost" href="#/competitivo/yugioh/explorador?deck=${encodeURIComponent(a.name)}">🔎 Todas sus listas</a>
          <a class="btn small ghost" href="#/competitivo/yugioh/deck/${encodeURIComponent(a.name)}">Ficha del deck →</a></p>` : ''}`;
  };

  // Lista completa con lo que ya tengo marcado
  const loadList = async (btn, row) => {
    const box = row.querySelector('.ev-list-body');
    btn.disabled = true; btn.textContent = 'Cargando…';
    try {
      const d = await ctx.api(`/api/meta/yugioh/explorer/deck?fmt=tcg&id=${btn.dataset.load}`);
      box.innerHTML = ctx.champListHTML(d.list);
      box.querySelectorAll('.ev-cardimg[data-ygo]').forEach(f => {
        const x = d.list.find(y => String(y[4]) === f.dataset.ygo); if (!x) return;
        const own = Math.min(ownedBy.get(String(x[1]).toLowerCase()) || 0, x[0]);
        f.classList.add(own >= x[0] ? 'bd-own' : own ? 'bd-part' : 'bd-none');
        if (own < x[0]) f.insertAdjacentHTML('beforeend', `<i class="bd-need" title="Te faltan ${x[0] - own}">−${x[0] - own}</i>`);
      });
      ctx.mountYgoListTools(box, d.list, d.archetype, d.player || 'torneo');
      btn.remove();
    } catch (err) { btn.disabled = false; btn.textContent = 'Ver la lista completa'; ctx.toast(err.message); }
  };

  render();
  ctx.$app.addEventListener('click', ev => {
    const hero = ev.target.closest('[data-open]');
    if (hero) { const row = ctx.$app.querySelector(`.bd-row[data-name="${CSS.escape(hero.dataset.open)}"]`); if (row) { if (row.querySelector('.bd-body').hidden) open(row); row.scrollIntoView({ behavior: 'smooth', block: 'start' }); } return; }
    const load = ev.target.closest('[data-load]');
    if (load) return loadList(load, load.closest('.bd-row'));
    const head = ev.target.closest('.bd-rhead');
    if (head) open(head.closest('.bd-row'));
  });
}
