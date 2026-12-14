// Mis decks de Yu-Gi-Oh!: cada deck como una vitrina con sus cartas clave en abanico, la composición
// (monstruos / mágicas / trampas y los tipos del Extra Deck) y el desglose de todas sus cartas por sección.
import { SECTIONS, SECTION_LABEL, YGO_FRAMES, YGO_FRAME_LABEL, sortYgoDeck, ygoPasscode } from '../deck-rules.js';

let ctx;
const e = v => ctx.esc(v);
const sum = (list, f = () => true) => list.filter(f).reduce((n, c) => n + c.qty, 0);
const KIND = [['monster', 'Monstruos', 'var(--fr-effect)'], ['spell', 'Mágicas', 'var(--fr-spell)'], ['trap', 'Trampas', 'var(--fr-trap)']];
const FRAME_COLOR = { fusion: 'var(--fr-fusion)', synchro: 'var(--fr-synchro)', xyz: '#5b5b70', link: 'var(--fr-link)' };
const SEC_SHORT = { main: 'Principal', extra: 'Extra', side: 'Side' };
const secOf = c => c.section || 'main';
const kindOf = c => (c.category === 'extra' ? 'monster' : c.category);

// Cartas que representan al deck: las del principal con más copias (primero monstruos), luego el Extra
function keyCards(cards) {
  const main = cards.filter(c => secOf(c) === 'main' && c.image);
  const pick = [...main].sort((a, b) => (kindOf(a) === 'monster' ? 0 : 1) - (kindOf(b) === 'monster' ? 0 : 1) || b.qty - a.qty);
  const extra = cards.filter(c => secOf(c) === 'extra' && c.image);
  return [...pick, ...extra].slice(0, 3);
}

// Barra apilada + leyenda (principal: tipo de carta; Extra: marco)
function compBar(parts) {
  const total = parts.reduce((n, p) => n + p.n, 0);
  if (!total) return '';
  return `<div class="yd-bar" role="img" aria-label="${parts.filter(p => p.n).map(p => `${p.n} ${p.t}`).join(', ')}">
      ${parts.filter(p => p.n).map(p => `<span style="flex:${p.n};background:${p.c}" title="${p.n} ${p.t}"></span>`).join('')}</div>
    <div class="yd-legend">${parts.filter(p => p.n).map(p => `<span><i style="background:${p.c}"></i><b>${p.n}</b> ${p.t}</span>`).join('')}</div>`;
}

const thumb = c => {
  const code = ygoPasscode(c);
  return `<button type="button" class="yd-card" ${code ? `data-ygo="${e(code)}"` : ''} title="${e(c.name)}">
    ${ctx.safeImg(c.image) ? `<img src="${e(c.image)}" alt="${e(c.name)}" loading="lazy" decoding="async">` : `<span class="yd-noimg">${e(c.name)}</span>`}
    ${c.qty > 1 ? `<b class="yd-qty">×${c.qty}</b>` : ''}</button>`;
};

function sectionBlock(cards, sec) {
  const list = sortYgoDeck(cards.filter(c => secOf(c) === sec));
  if (!list.length) return '';
  const groups = sec === 'extra'
    ? [...YGO_FRAMES.map(f => [YGO_FRAME_LABEL[f], list.filter(c => c.frame === f)]), ['Otras', list.filter(c => !YGO_FRAMES.includes(c.frame))]]
    : [...KIND.map(([k, t]) => [t, list.filter(c => kindOf(c) === k)]), ['Otras', list.filter(c => !KIND.some(([k]) => k === kindOf(c)))]];
  return `<div class="yd-sec" data-sec="${sec}">
    ${groups.filter(([, l]) => l.length).map(([t, l]) => `<div class="yd-group"><h4>${t} <small>${sum(l)}</small></h4>
      <div class="yd-cards">${l.map(thumb).join('')}</div></div>`).join('')}</div>`;
}

function deckCard(d, i) {
  const s = d.summary, cards = d.cards || [];
  const main = cards.filter(c => secOf(c) === 'main'), extra = cards.filter(c => secOf(c) === 'extra');
  const keys = keyCards(cards);
  const secs = SECTIONS.yugioh.filter(k => s.counts[k]);
  const value = s.value_mxn ? ctx.money(s.value_mxn) : s.value_usd ? ctx.usd(s.value_usd) : '';
  return `<article class="yd-deck${s.valid ? ' ok' : ''}">
    <header class="yd-hero">
      ${keys[0] ? `<div class="yd-bg" style="background-image:url('${e(keys[0].image)}')"></div>` : ''}
      <div class="yd-fan">${keys.length ? keys.map((c, j) => `<img class="f${j}" src="${e(c.image)}" alt="" loading="lazy">`).join('')
        : '<span class="yd-fan-empty">🃏</span>'}</div>
      <div class="yd-head">
        <div class="yd-badges">${s.valid ? '<span class="badge legal">✔ Completo</span>' : `<span class="badge cond">Principal ${s.counts.main} / 40</span>`}
          ${s.banned?.length ? `<span class="badge yd-ban" title="${e(s.banned.join(', '))}">⛔ ${s.banned.length} fuera de la banlist</span>` : ''}
          ${d.is_public ? '<span class="badge cond" title="Cualquiera con el enlace puede verlo">🌐 Público</span>' : ''}</div>
        <h2><a href="#/decks/${e(d.id)}">${e(d.name)}</a></h2>
        <div class="yd-counts">${SECTIONS.yugioh.map(k => `<span class="${s.counts[k] ? '' : 'zero'}"><b>${s.counts[k]}</b>${SEC_SHORT[k]}</span>`).join('')}
          ${value ? `<span class="yd-value"><b>≈ ${value}</b>Valor</span>` : ''}</div>
        <div class="yd-comp">
          <div><small>Deck principal</small>${compBar(KIND.map(([k, t, c]) => ({ n: sum(main, x => kindOf(x) === k), t: t.toLowerCase(), c })))}</div>
          ${extra.length ? `<div><small>Extra Deck</small>${compBar(YGO_FRAMES.map(f => ({ n: sum(extra, x => x.frame === f), t: YGO_FRAME_LABEL[f], c: FRAME_COLOR[f] })))}</div>` : ''}
        </div>
        <div class="yd-actions"><a class="btn small" href="#/decks/${e(d.id)}">Abrir</a><a class="btn small" href="#/decks/${e(d.id)}/editar">Editar</a>
          <span class="muted">Actualizado ${ctx.fmtDay(d.updated_at)}</span></div>
      </div>
    </header>
    ${cards.length ? `<details class="yd-list" ${i === 0 ? 'open' : ''}>
      <summary><span>Ver las cartas</span><span class="yd-tabs" role="tablist">${secs.map((k, j) => `<button type="button" role="tab" data-tab="${k}" class="${j ? '' : 'on'}" aria-selected="${!j}">${SECTION_LABEL[k]} <small>${s.counts[k]}</small></button>`).join('')}</span></summary>
      ${secs.map((k, j) => `<div class="yd-pane" data-pane="${k}" ${j ? 'hidden' : ''}>${sectionBlock(cards, k)}</div>`).join('')}
    </details>` : '<p class="muted yd-emptydeck">Este deck aún no tiene cartas.</p>'}
  </article>`;
}

export async function viewYgoDecks(c) {
  ctx = c;
  if (!ctx.requireLogin()) return;
  const { decks } = await ctx.api('/api/decks?game=yugioh&cards=1');
  decks.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  const total = decks.reduce((n, d) => n + d.summary.total, 0);
  ctx.$app.innerHTML = `
    ${ctx.compNav('misdecks', 'yugioh')}
    <div class="page-head"><div><h1>📚 Mis decks de Yu-Gi-Oh!</h1>
      <p class="muted">${decks.length ? `${decks.length} deck${decks.length === 1 ? '' : 's'} · ${total} cartas en total. Toca una carta para ver su detalle.` : 'Arma tus decks, revisa su composición y compártelos si quieres.'}</p></div>
      <div class="t-actions"><a class="btn primary" href="#/decks/nuevo?juego=yugioh">+ Nuevo deck</a></div></div>
    ${decks.length ? `<div class="yd-list-wrap">${decks.map(deckCard).join('')}</div>`
      : `<div class="empty">Aún no tienes decks de Yu-Gi-Oh!. <a href="#/decks/nuevo?juego=yugioh">Arma el primero</a>: busca cartas o importa un .ydk o un enlace ydke://.</div>`}`;

  // Pestañas Principal / Extra / Side de cada deck (sin cerrar el <details>)
  ctx.$app.querySelectorAll('.yd-tabs').forEach(tabs => tabs.addEventListener('click', ev => {
    const b = ev.target.closest('[data-tab]'); if (!b) return;
    ev.preventDefault();
    const box = tabs.closest('details');
    box.open = true;
    tabs.querySelectorAll('[data-tab]').forEach(t => { t.classList.toggle('on', t === b); t.setAttribute('aria-selected', t === b); });
    box.querySelectorAll('[data-pane]').forEach(p => { p.hidden = p.dataset.pane !== b.dataset.tab; });
  }));
}
