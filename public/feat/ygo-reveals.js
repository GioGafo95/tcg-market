// Cartas reveladas de los próximos sets del TCG: qué viene, si es nueva o reimpresión, si ya se juega en OCG o en el
// TCG y a qué decks del meta ayuda. Más las cartas que ganan en OCG y aún no tienen fecha en el TCG.
import { archHref } from './ygo.js';
import { imgAttrs } from '../img.js';

let ctx;
const e = v => ctx.esc(v);
const money = v => (v != null ? ctx.money(Math.round(v)) : '—');
const IMPACT = { alto: ['ri-hi', '🔥 Impacto alto'], medio: ['ri-mid', '⚡ Impacto medio'], bajo: ['ri-lo', 'Para coleccionar o casual'] };
const KIND = { monster: 'Monstruo', spell: 'Mágica', trap: 'Trampa', extra: 'Extra Deck' };
const longD = d => new Date(`${d}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' });
const shortD = d => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const daysTo = d => Math.round((Date.parse(`${d}T12:00:00`) - Date.now()) / 864e5);
const ocgHref = name => `#/competitivo/yugioh/explorador?fmt=ocg&deck=${encodeURIComponent(name)}`;

export async function viewReveals(c, params = new URLSearchParams()) {
  ctx = c;
  ctx.$app.innerHTML = `${ctx.compNav('sets', 'yugioh')}<p class="muted">Buscando cartas reveladas…</p>`;
  let r;
  try { r = await ctx.api('/api/ygo/reveals'); } catch (err) { ctx.$app.innerHTML = `${ctx.compNav('sets', 'yugioh')}<div class="panel"><p>${e(err.message)}</p></div>`; return; }
  const sets = [...r.sets].sort((a, b) => (a.released === b.released ? (a.released ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date)) : a.released ? 1 : -1));
  let only = params.get('ver') === 'todas' ? '' : 'impacto';
  const next = sets.find(s => !s.released);
  const rank = { alto: 0, medio: 1, bajo: 2 };
  const hotOf = l => l.flatMap(s => s.cards.filter(x => x.impact !== 'bajo').map(x => ({ ...x, set: s }))).sort((a, b) => rank[a.impact] - rank[b.impact]);
  const hot = [...hotOf(sets.filter(s => !s.released)), ...hotOf(sets.filter(s => s.released))];
  const newCount = sets.filter(s => !s.released).reduce((n, s) => n + s.cards.filter(x => x.new).length, 0);

  const why = x => {
    const out = [];
    if (x.new) {
      out.push(x.ocg_date ? `Nueva en el TCG · en OCG desde el ${shortD(x.ocg_date)}` : 'Nueva: todavía no sale en ningún lado');
      if (x.ocg?.pct) out.push(`En OCG ya va en ~${Math.round(x.ocg.pct)} % de las listas de torneo`);
    } else {
      out.push(`Reimpresión (en el TCG desde ${shortD(x.first_tcg)})`);
      if (x.tcg?.pct) out.push(`La juega el ${Math.round(x.tcg.pct)} % de las listas del TCG: con más copias en el mercado suele bajar de precio`);
    }
    return out;
  };
  const helps = x => {
    const t = x.helps.tcg.map(d => `<a href="${archHref(d.name)}">${e(d.name)}</a>${d.tier != null ? ` <small>T${d.tier}</small>` : ''}`);
    const o = x.helps.ocg.filter(d => !x.helps.tcg.some(t2 => t2.name === d.name)).map(d => `<a href="${ocgHref(d.name)}">${e(d.name)}</a> <small>OCG</small>`);
    return t.length || o.length ? `<p class="ri-helps">🎯 Ayuda a ${[...t, ...o].slice(0, 4).join(', ')}</p>` : '';
  };
  const card = x => `<article class="ri-card ${IMPACT[x.impact][0]}">
      <button type="button" class="ri-img" data-ygo="${e(x.id)}"><img ${imgAttrs(`/img/ygo/small/${x.id}.jpg`, 120, { sizes: '(max-width: 600px) 28vw, 120px' })} alt="${e(x.name)}" loading="lazy" decoding="async">
        ${x.new ? '<i class="ri-new">Nueva</i>' : ''}</button>
      <div class="ri-txt"><span class="ri-imp">${x.impact === 'bajo' && x.new ? '🔍 Sin datos de torneo aún' : IMPACT[x.impact][1]}</span><b>${e(x.name)}</b>
        <small>${KIND[x.kind] || ''}${x.archetype ? ` · ${e(x.archetype)}` : ''}${x.rarity.length ? ` · ${e(x.rarity.join(' / '))}` : ''}</small>
        <ul>${why(x).map(t => `<li>${e(t)}</li>`).join('')}</ul>${helps(x)}
        ${x.mxn ? `<small class="ri-price">Hoy cuesta ${money(x.mxn)}</small>` : ''}</div></article>`;

  const render = () => {
    ctx.$app.innerHTML = `${ctx.compNav('sets', 'yugioh')}
      <div class="page-head"><div><h1>🔮 Cartas reveladas</h1>
        <p class="muted">Lo que ya se conoce de los próximos sets del TCG y si va a mover el meta: si es nueva (y cómo le va en Japón, donde sale antes) o una reimpresión que puede bajar de precio. Fuente: YGOPRODeck.</p></div>
        <a class="btn small" href="#/yugioh/sets">📦 Calendario de sets</a></div>
      <div class="stat-tiles hl-tiles">
        ${next ? `<div class="stat-tile tc-hl" role="button" tabindex="0" data-jump="${e(next.code)}"><span>📦 Próximo set</span><b>${e(next.name)}</b><small>${longD(next.date)} · en ${daysTo(next.date)} días · ${next.cards.length} cartas reveladas</small></div>` : ''}
        <div class="stat-tile"><span>✨ Cartas nuevas por llegar</span><b>${newCount}</b><small>en ${sets.filter(s => !s.released).length} sets anunciados</small></div>
        ${hot[0] ? `<div class="stat-tile tc-hl" role="button" tabindex="0" data-ygo="${e(hot[0].id)}"><span>🔥 La de más impacto</span><b>${e(hot[0].name)}</b><small>${e(hot[0].set.name)}${hot[0].set.released ? ' (ya salió)' : ` · ${shortD(hot[0].set.date)}`}</small></div>` : ''}
        ${r.waiting[0] ? `<div class="stat-tile tc-hl" role="button" tabindex="0" data-ygo="${e(r.waiting[0].id)}"><span>⏳ Gana en OCG y sin fecha</span><b>${e(r.waiting[0].name)}</b><small>en ~${Math.round(r.waiting[0].pct)} % de las listas OCG</small></div>` : ''}
      </div>
      <div class="tc-tabs"><button type="button" class="tc-chip ${only ? 'on' : ''}" data-only="impacto">🔥 De los sets que ya salieron, solo las que importan</button><button type="button" class="tc-chip ${only ? '' : 'on'}" data-only="">Todas las cartas</button></div>
      ${sets.map(s => {
        // Los sets por salir muestran todo lo revelado (son pocas cartas); los ya salidos, solo lo que importa
        const list = only && s.released ? s.cards.filter(x => x.impact !== 'bajo') : s.cards;
        const d = daysTo(s.date);
        return `<section class="panel ri-set" id="set-${e(s.code)}"><div class="panel-title"><h2>${s.released ? '🆕' : '📦'} ${e(s.name)} <small class="set-code">${e(s.code)}</small></h2>
            <span class="card-meta">${s.released ? `Salió el ${longD(s.date)}` : `Sale el ${longD(s.date)} · en ${d} días`} · ${s.cards.filter(x => x.new).length} nuevas, ${s.cards.filter(x => !x.new).length} reimpresiones${s.released ? '' : ` · ${s.cards.length} reveladas`}</span></div>
          ${list.length ? `<div class="ri-grid">${list.map(card).join('')}</div>` : `<p class="muted">Ninguna de sus ${s.cards.length} cartas reveladas se juega hoy en torneos. <button type="button" class="linkish" data-only="">Verlas todas</button></p>`}
        </section>`;
      }).join('')}
      ${r.waiting.length ? `<section class="panel"><div class="panel-title"><h2>⏳ Ganan en OCG y aún no tienen fecha en el TCG</h2>
          <span class="card-meta">Las que más se juegan en Japón y Asia sin set anunciado aquí: candidatas a las próximas revelaciones</span></div>
        <div class="ri-wait">${r.waiting.map(w => `<figure class="bd-key" data-ygo="${e(w.id)}"><img ${imgAttrs(`/img/ygo/small/${w.id}.jpg`, 96, { sizes: '(max-width: 700px) 28vw, 96px' })} alt="${e(w.name)}" loading="lazy" decoding="async">
          <figcaption><b>${e(w.name)}</b><small>~${Math.round(w.pct)} % en OCG${w.decks[0] ? ` · ${e(w.decks[0])}` : ''}</small></figcaption></figure>`).join('')}</div>
        <p><a href="#/competitivo/yugioh/ocg">Ver el meta del OCG →</a></p></section>` : ''}`;
  };
  render();
  ctx.$app.addEventListener('click', ev => {
    const o = ev.target.closest('[data-only]');
    if (o) { only = o.dataset.only; history.replaceState(null, '', `#/yugioh/revelaciones${only ? '' : '?ver=todas'}`); render(); return; }
    const j = ev.target.closest('[data-jump]');
    if (j) { ev.preventDefault(); document.getElementById(`set-${j.dataset.jump}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  });
}
