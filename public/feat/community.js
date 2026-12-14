// Comunidad: calendario de eventos de Yu-Gi-Oh! publicado por tiendas y organizadores, y decks públicos con
// "me gusta", deck de la semana y copiar a mis decks.
let ctx;
const e = v => ctx.esc(v);
const GAME = { pokemon: 'Pokémon', yugioh: 'Yu-Gi-Oh!' };

// Archivo .ics para agregar el evento al calendario del teléfono
function ics(ev) {
  const d = ev.date.replace(/-/g, '');
  const [h = '12', m = '00'] = (ev.time || '').split(':');
  const start = ev.time ? `${d}T${h}${m}00` : d;
  const esc2 = s => String(s || '').replace(/[,;\\]/g, x => `\\${x}`).replace(/\n/g, '\\n');
  const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Macai TCG//ES', 'BEGIN:VEVENT', `UID:${ev.id}@macai-tcg`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
    ev.time ? `DTSTART;TZID=America/Mexico_City:${start}` : `DTSTART;VALUE=DATE:${start}`, `SUMMARY:${esc2(ev.title)}`,
    `LOCATION:${esc2([ev.store, ev.address, ev.city, ev.state].filter(Boolean).join(', '))}`, `DESCRIPTION:${esc2([ev.format, ev.fee && `Inscripción: ${ev.fee}`, ev.prizes, ev.notes, ev.url].filter(Boolean).join('\n'))}`,
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  return `data:text/calendar;charset=utf-8,${encodeURIComponent(body)}`;
}

export async function viewYgoEventsCalendar(c, params) {
  ctx = c;
  const { events, kinds, states } = await ctx.api('/api/ygo-events');
  const st = params.get('estado') || localStorage.getItem('ygoEvState') || '';
  const kind = params.get('tipo') || '';
  const list = events.filter(ev => (!st || ev.state === st) && (!kind || ev.kind === kind));
  const user = ctx.user();
  const byMonth = new Map();
  for (const ev of list) { const k = ev.date.slice(0, 7); if (!byMonth.has(k)) byMonth.set(k, []); byMonth.get(k).push(ev); }
  ctx.$app.innerHTML = `
    ${ctx.torneosNav('proximos', 'yugioh')}
    <div class="page-head"><div><h1>📅 Eventos de Yu-Gi-Oh! en México</h1>
      <p class="muted">Regionales oficiales de KONAMI en México y los OTS y torneos locales que publican tiendas y organizadores. ¿Organizas uno? Publícalo para que lo vea la comunidad.</p></div>
      <div class="t-actions">${user ? '<button type="button" class="btn primary" id="newEv">＋ Publicar evento</button>' : '<a class="btn primary" href="#/login">Entra para publicar un evento</a>'}</div></div>
    <form class="filters mini" id="evF">
      <select name="estado"><option value="">Todo México</option>${states.map(s => `<option ${s === st ? 'selected' : ''}>${e(s)}</option>`).join('')}</select>
      <select name="tipo"><option value="">Todos los tipos</option>${Object.entries(kinds).map(([k, t]) => `<option value="${k}" ${k === kind ? 'selected' : ''}>${e(t)}</option>`).join('')}</select>
    </form>
    <div id="evFormBox"></div>
    ${[...byMonth].map(([mth, evs]) => `<h2 class="ev-month">${new Date(mth + '-15T12:00:00').toLocaleDateString('es-MX', { month: 'long', year: 'numeric' })}</h2>
      <div class="ygo-events">${evs.map(ev => `<article class="panel ygo-ev${ev.official ? ' official' : ''}">
        <div class="ygo-ev-date"><b>${new Date(ev.date + 'T12:00:00').getDate()}</b><span>${new Date(ev.date + 'T12:00:00').toLocaleDateString('es-MX', { weekday: 'short' })}</span>${ev.time ? `<small>${e(ev.time)}</small>` : ''}</div>
        <div class="ygo-ev-main"><h3>${e(ev.title)}</h3>
          <p class="card-meta">${ev.official ? '<span class="badge official">🏅 Oficial KONAMI</span> ' : ''}<span class="badge yugioh">${e(kinds[ev.kind] || '')}</span> ${e(ev.format)}${ev.fee ? ` · 💵 ${e(ev.fee)}` : ''}</p>
          ${ev.official ? `<p>🏪 Organiza <b>${e(ev.store)}</b>${ev.venue && !/^in store$/i.test(ev.venue) ? ` · en <b>${e(ev.venue)}</b>` : ' · en la tienda'}</p>
            <p>📍 ${e([ev.address, ...[ev.city, ev.state].filter(x => x && !String(ev.address || '').toLowerCase().includes(String(x).toLowerCase()))].filter(Boolean).join(', '))}</p>
            <p class="card-meta">${[ev.capacity ? `👥 Cupo: ${ev.capacity.toLocaleString('es-MX')} jugadores` : '', ev.dragon_duel ? '🐉 Con Dragon Duel (categoría para menores)' : '', ev.season ? `Temporada ${e(ev.season.replace(/ Season$/, ''))}` : ''].filter(Boolean).join(' · ')}</p>`
          : `<p>📍 ${e([ev.store, ev.address, ev.city, ev.state].filter(Boolean).join(', '))}</p>`}
          ${ev.prizes ? `<p>🏆 ${e(ev.prizes)}</p>` : ''}${ev.notes ? `<p class="card-meta">${e(ev.notes)}</p>` : ''}
          <div class="t-actions">
            ${ev.official && ev.email ? `<a class="btn small" href="mailto:${e(ev.email)}">✉️ Contactar a la tienda</a>` : ''}
            <a class="btn small" href="${ics(ev)}" download="${e(ev.title.replace(/[^\w\- ]+/g, '').trim() || 'evento')}.ics">📆 Agregar a mi calendario</a>
            <a class="btn small" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([ev.store, ev.address, ev.city, ev.state].filter(Boolean).join(', '))}">🗺️ Mapa</a>
            ${ev.url ? `<a class="btn small" href="${e(ev.url)}" target="_blank" rel="noopener">${ev.official ? 'Lista oficial ↗' : 'Más información ↗'}</a>` : ''}
            ${ev.can_edit ? `<button type="button" class="btn small danger" data-del="${e(ev.id)}">Borrar</button>` : ''}
          </div>
          <p class="card-meta">${ev.official ? 'Fuente: lista oficial de sedes de Regionales LATAM de KONAMI' : `Publicado por <a href="#/vendedor/${encodeURIComponent(ev.username)}">@${e(ev.username)}</a>`}</p></div>
      </article>`).join('')}</div>`).join('') || `<div class="empty">No hay eventos próximos${st ? ` en ${e(st)}` : ''}. ¿Conoces uno? Publícalo.</div>`}`;

  document.getElementById('evF').addEventListener('change', ev => {
    const f = Object.fromEntries(new FormData(ev.currentTarget));
    localStorage.setItem('ygoEvState', f.estado || '');
    ctx.go(`#/competitivo/yugioh/eventos?${new URLSearchParams(Object.entries(f).filter(([, v]) => v))}`);
  });
  ctx.$app.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('¿Borrar este evento?')) return;
    await ctx.api(`/api/ygo-events/${b.dataset.del}`, { method: 'DELETE' }); ctx.toast('Evento borrado'); viewYgoEventsCalendar(ctx, params);
  }));
  document.getElementById('newEv')?.addEventListener('click', () => {
    const box = document.getElementById('evFormBox');
    box.innerHTML = `<form class="panel ev-form" id="evNew">
      <h2>Nuevo evento</h2>
      <div class="row"><div class="field"><label>Nombre</label><input name="title" required maxlength="80" placeholder="ej. OTS Sábado Avanzado"></div>
        <div class="field"><label>Tipo</label><select name="kind">${Object.entries(kinds).map(([k, t]) => `<option value="${k}">${e(t)}</option>`).join('')}</select></div></div>
      <div class="row"><div class="field"><label>Fecha</label><input type="date" name="date" required min="${new Date().toISOString().slice(0, 10)}"></div>
        <div class="field"><label>Hora</label><input type="time" name="time"></div>
        <div class="field"><label>Formato</label><input name="format" maxlength="60" placeholder="Avanzado (TCG)"></div></div>
      <div class="row"><div class="field"><label>Tienda / lugar</label><input name="store" maxlength="80"></div>
        <div class="field"><label>Dirección</label><input name="address" maxlength="160"></div></div>
      <div class="row"><div class="field"><label>Ciudad</label><input name="city" maxlength="60"></div>
        <div class="field"><label>Estado</label><select name="state" required><option value="">Elige…</option>${states.map(s => `<option ${s === st ? 'selected' : ''}>${e(s)}</option>`).join('')}</select></div></div>
      <div class="row"><div class="field"><label>Inscripción</label><input name="fee" maxlength="40" placeholder="ej. $100 MXN"></div>
        <div class="field"><label>Premios</label><input name="prizes" maxlength="200" placeholder="ej. Sobres por victoria, playmat al campeón"></div></div>
      <div class="field"><label>Enlace (opcional)</label><input name="url" type="url" maxlength="200" placeholder="https://…"></div>
      <div class="field"><label>Notas</label><textarea name="notes" rows="2" maxlength="600"></textarea></div>
      <p class="error-msg" id="evErr" hidden></p>
      <div class="t-actions"><button class="btn primary" type="submit">Publicar</button><button type="button" class="btn ghost" id="evCancel">Cancelar</button></div></form>`;
    box.querySelector('#evCancel').addEventListener('click', () => { box.innerHTML = ''; });
    box.querySelector('#evNew').addEventListener('submit', async ev => {
      ev.preventDefault();
      const err = box.querySelector('#evErr'); err.hidden = true;
      try { await ctx.api('/api/ygo-events', { method: 'POST', body: Object.fromEntries(new FormData(ev.currentTarget)) }); ctx.toast('¡Evento publicado!'); viewYgoEventsCalendar(ctx, params); }
      catch (x) { err.textContent = x.message; err.hidden = false; }
    });
    box.scrollIntoView({ behavior: 'smooth' });
  });
}

// ---------- Decks de la comunidad ----------
const tile = d => `<a class="deck-tile cdeck" href="#/decks/${e(d.id)}">
    <div class="cd-cover">${ctx.safeImg(d.cover) ? `<img src="${e(d.cover)}" alt="" loading="lazy">` : '<span>🃏</span>'}</div>
    <div class="cd-body"><span class="badge ${d.game}">${GAME[d.game]}</span>
      <b class="one-line">${e(d.name)}</b><small>@${e(d.username)} · ${d.total} cartas${d.valid ? '' : ' · ⚠️ no legal'}</small>
      <span class="cd-likes ${d.liked ? 'on' : ''}">♥ ${d.likes}</span></div></a>`;
export async function viewCommunityDecks(c, params) {
  ctx = c;
  const game = params.get('juego') || '';
  const sort = params.get('orden') === 'recent' ? 'recent' : 'likes';
  const q = params.get('q') || '';
  const { decks, weekly } = await ctx.api(`/api/community/decks?${new URLSearchParams({ game, sort, q })}`);
  ctx.$app.innerHTML = `
    ${game === 'yugioh' ? ctx.compNav('comunidad', 'yugioh') : ''}
    <div class="page-head"><div><h1>🌐 Decks de la comunidad</h1><p class="muted">Decks públicos de los jugadores de Macai. Dale ♥ a los que te gusten y cópialos a tus decks para probarlos.</p></div>
      <div class="t-actions"><a class="btn" href="#/decks">📚 Mis decks</a></div></div>
    <form class="filters mini" id="cdF">
      <select name="juego"><option value="">Todos los juegos</option><option value="yugioh" ${game === 'yugioh' ? 'selected' : ''}>Yu-Gi-Oh!</option><option value="pokemon" ${game === 'pokemon' ? 'selected' : ''}>Pokémon</option></select>
      <select name="orden"><option value="likes">Más gustados</option><option value="recent" ${sort === 'recent' ? 'selected' : ''}>Más recientes</option></select>
      <input type="search" name="q" value="${e(q)}" placeholder="Buscar deck o jugador…">
    </form>
    ${weekly ? `<section class="panel cta-panel weekly-deck"><div><span class="card-meta">⭐ Deck de la semana</span><h2>${e(weekly.name)}</h2><p class="card-meta">de @${e(weekly.username)} · ♥ ${weekly.likes}${weekly.description ? ` · ${e(weekly.description)}` : ''}</p></div>
      <a class="btn primary" href="#/decks/${e(weekly.id)}">Verlo →</a></section>` : ''}
    <div class="deck-grid">${decks.map(tile).join('') || '<div class="empty">Aún no hay decks públicos. Marca uno de los tuyos como público para compartirlo.</div>'}</div>`;
  const f = document.getElementById('cdF');
  let t;
  const nav = () => { const p = new URLSearchParams([...new FormData(f)].filter(([, v]) => v)); ctx.go(`#/decks/comunidad${p.toString() ? `?${p}` : ''}`); };
  f.addEventListener('change', nav);
  f.q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(nav, 400); });
  f.addEventListener('submit', ev => { ev.preventDefault(); nav(); });
}

// Botones "me gusta" y "copiar a mis decks" en un deck público
export async function mountDeckSocial(c, deck, box) {
  ctx = c;
  if (!deck.is_public) return;
  const me = ctx.user();
  const { decks } = await ctx.api(`/api/community/decks?q=${encodeURIComponent(deck.name)}`).catch(() => ({ decks: [] }));
  const d = decks.find(x => String(x.id) === String(deck.id)) || { likes: 0, liked: false };
  box.innerHTML = `<button type="button" class="btn ${d.liked ? 'primary' : ''}" id="likeDeck">♥ ${d.likes}</button>
    ${me && me.username !== deck.username ? '<button type="button" class="btn" id="copyMine">📥 Copiar a mis decks</button>' : ''}`;
  const likeBtn = box.querySelector('#likeDeck');
  likeBtn.addEventListener('click', async () => {
    if (!ctx.requireLogin()) return;
    const r = await ctx.api(`/api/decks/${deck.id}/like`, { method: 'POST' });
    likeBtn.textContent = `♥ ${r.likes}`; likeBtn.classList.toggle('primary', r.liked);
  });
  box.querySelector('#copyMine')?.addEventListener('click', async () => {
    const r = await ctx.api(`/api/decks/${deck.id}/copy`, { method: 'POST' });
    ctx.toast('Deck copiado a tus decks'); ctx.go(`#/decks/${r.deck.id}/editar`);
  });
}
