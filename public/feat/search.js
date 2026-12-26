// Buscador global (Ctrl+K o "/"): cartas de Yu-Gi-Oh! (inglés o español), arquetipos del meta, cartas en venta,
// usuarios y accesos directos a las secciones. Se navega con flechas y Enter.
let ctx, box, archCache = null, timer, seq = 0;
const e = v => ctx.esc(v);
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const PAGES = [
  ['Banlist de Yu-Gi-Oh!', '#/yugioh/cartas?ban=0,1,2', '🚫'], ['Historial de la banlist y cartas en riesgo', '#/yugioh/banlist', '⚖️'],  ['¿Qué deck puedo armar con mi colección?', '#/coleccion/armar', '🧩'], ['Decks económicos (versión barata de cada deck)', '#/competitivo/yugioh/economicos', '💰'], ['Cartas más jugadas de Yu-Gi-Oh!', '#/competitivo/yugioh/cartas', '🃏'], ['Cartas reveladas de los próximos sets', '#/yugioh/revelaciones', '🔮'], ['Side Deck: qué sidear contra cada deck', '#/competitivo/yugioh/cartas?ver=side', '🛡️'], ['Tier list de Yu-Gi-Oh!', '#/competitivo/yugioh', '📊'], ['Sets y valor esperado', '#/yugioh/sets', '📦'],
  ['Eventos de Yu-Gi-Oh! en México', '#/competitivo/yugioh/eventos', '📅'], ['Ranking de jugadores', '#/ranking', '🏅'], ['Mi colección', '#/coleccion', '📒'],
  ['Calculadora de probabilidades', '#/herramientas/probabilidad', '🎲'], ['Decks de la comunidad', '#/decks/comunidad', '🌐'], ['Mis decks', '#/decks', '📚'],
  ['Mis partidas', '#/partidas', '📝'], ['Torneos locales', '#/torneos', '⚔️'], ['Metajuego de Pokémon', '#/competitivo', '📊'], ['Vender una carta', '#/vender', '🏷️'],
  ['Cartas que busca la comunidad', '#/busco', '🔎'], ['Accesorios', '#/accesorios', '🎒'], ['Mi perfil', '#/perfil', '👤'],
];

export function openSearch(c) {
  ctx = c;
  if (box) { box.hidden = false; box.querySelector('input').select(); return; }
  box = document.createElement('div');
  box.className = 'gsearch';
  box.innerHTML = `<div class="gsearch-panel" role="dialog" aria-modal="true" aria-label="Buscar">
    <div class="gsearch-in"><span>🔍</span><input type="search" placeholder="Busca cartas, arquetipos, vendedores o secciones…" autocomplete="off" aria-label="Buscar"><kbd>Esc</kbd></div>
    <div class="gsearch-res" role="listbox"></div>
    <p class="gsearch-foot">↑↓ para moverte · Enter para abrir · <kbd>Ctrl</kbd>+<kbd>K</kbd> en cualquier página</p></div>`;
  document.body.appendChild(box);
  const input = box.querySelector('input'), res = box.querySelector('.gsearch-res');
  const close = () => { box.hidden = true; };
  box.addEventListener('click', ev => { if (ev.target === box || ev.target.closest('a')) close(); });
  input.addEventListener('keydown', ev => {
    const items = [...res.querySelectorAll('a')];
    const i = items.findIndex(a => a.classList.contains('sel'));
    if (ev.key === 'Escape') close();
    else if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      const n = items.length ? (i + (ev.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length : -1;
      items.forEach((a, k) => a.classList.toggle('sel', k === n)); items[n]?.scrollIntoView({ block: 'nearest' });
    } else if (ev.key === 'Enter') { const a = items[i >= 0 ? i : 0]; if (a) { ctx.go(a.getAttribute('href')); close(); } }
  });
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => run(input.value.trim(), res), 220); });
  run('', res);
  input.focus();
}

async function run(q, res) {
  const my = ++seq;
  const nq = norm(q);
  const pages = PAGES.filter(([t]) => !nq || norm(t).includes(nq)).slice(0, nq ? 4 : 8);
  const section = (title, items) => items.length ? `<h4>${title}</h4>${items.join('')}` : '';
  const pageItems = pages.map(([t, h, i]) => `<a href="${h}"><span class="gs-ic">${i}</span><b>${e(t)}</b></a>`);
  if (q.length < 2) { res.innerHTML = section('Ir a', pageItems); mark(res); return; }
  res.innerHTML = section('Ir a', pageItems) + '<p class="muted gs-wait">Buscando…</p>';
  archCache ??= ctx.api('/api/meta/yugioh/archetypes').then(r => r.list).catch(() => []);
  const [cards, archs, listings, users] = await Promise.all([
    ctx.api(`/api/ygo/search?q=${encodeURIComponent(q)}`).then(r => r.results).catch(() => []),
    archCache,
    ctx.api(`/api/listings?q=${encodeURIComponent(q)}`).then(r => r.listings).catch(() => []),
    ctx.user() ? ctx.api(`/api/users-search?q=${encodeURIComponent(q)}`).then(r => r.users).catch(() => []) : [],
  ]);
  if (my !== seq) return;
  const arch = archs.filter(a => norm(a.name).includes(nq)).slice(0, 4);
  res.innerHTML = [
    section('Arquetipos (Yu-Gi-Oh!)', arch.map(a => `<a href="#/competitivo/yugioh/deck/${encodeURIComponent(a.name)}"><span class="gs-ic">🧩</span><b>${e(a.name)}</b><small>${a.tier != null ? `Tier ${a.tier} · ` : ''}poder ${a.power}</small></a>`)),
    section('Cartas de Yu-Gi-Oh!', cards.slice(0, 6).map(c => `<a href="#/yugioh/carta/${e(c.id)}" data-ygo="${e(c.id)}"><span class="gs-ic">🃏</span><b>${e(c.name)}</b><small>${e(c.type || '')}</small></a>`)),
    section('En venta', listings.slice(0, 5).map(l => `<a href="#/carta/${e(l.id)}"><span class="gs-ic">🏷️</span><b>${e(l.card_name)}</b><small>${ctx.GAME_LABEL[l.game] || ''} · ${ctx.money(l.price)} · @${e(l.username || '')}</small></a>`)),
    section('Usuarios', users.slice(0, 4).map(u => `<a href="#/vendedor/${encodeURIComponent(u.username)}"><span class="gs-ic">👤</span><b>${e(u.display_name || u.username)}</b><small>@${e(u.username)}${u.location ? ` · ${e(u.location)}` : ''}</small></a>`)),
    section('Ir a', pageItems),
  ].join('') || `<p class="muted gs-wait">Sin resultados para “${e(q)}”.</p>`;
  mark(res);
}
const mark = res => res.querySelector('a')?.classList.add('sel');
