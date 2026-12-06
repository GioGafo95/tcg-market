// Ranking de jugadores (Elo de los torneos de la app) y, en el perfil de cada usuario: su ficha de jugador
// (rating, récord, decks, historial contra cada rival) y las reseñas como vendedor.
let ctx;
const e = v => ctx.esc(v);
const GAME = { yugioh: 'Yu-Gi-Oh!', pokemon: 'Pokémon' };

export async function viewRanking(c, params) {
  ctx = c;
  const game = params.get('juego') === 'pokemon' ? 'pokemon' : params.get('juego') === 'yugioh' ? 'yugioh' : (localStorage.getItem('compGame') || 'yugioh');
  const season = params.get('temporada') || String(new Date().getFullYear());
  const r = await ctx.api(`/api/ranking?game=${game}&season=${encodeURIComponent(season)}`);
  const seasons = [...new Set([String(new Date().getFullYear()), ...r.seasons])];
  const nav = patch => { const p = new URLSearchParams({ juego: game, temporada: season, ...patch }); ctx.go(`#/ranking?${p}`); };
  ctx.$app.innerHTML = `
    ${ctx.compNav('ranking', game)}
    <div class="page-head"><div><h1>🏅 Ranking de jugadores · ${GAME[game]}</h1>
      <p class="muted">Rating Elo con los resultados de los torneos jugados en Macai (${r.tournaments} torneo${r.tournaments === 1 ? '' : 's'} ${season === 'all' ? 'en total' : `en ${season}`}). Aparecen quienes llevan 3 partidas o más.</p></div>
      <div class="t-actions">
        <div class="segmented dark" id="gSel">${['yugioh', 'pokemon'].map(g => `<button type="button" class="${g === game ? 'active' : ''}" data-g="${g}">${GAME[g]}</button>`).join('')}</div>
        <select id="sSel" aria-label="Temporada">${seasons.map(s => `<option value="${s}" ${s === season ? 'selected' : ''}>Temporada ${s}</option>`).join('')}<option value="all" ${season === 'all' ? 'selected' : ''}>Histórico</option></select>
      </div></div>
    ${r.players.length ? `
    <div class="podium">${r.players.slice(0, 3).map((p, i) => `<a class="pod pod${i + 1}" href="#/vendedor/${encodeURIComponent(p.username)}"><span class="medal">${['🥇', '🥈', '🥉'][i]}</span><b>${e(p.display_name || p.username)}</b><small>@${e(p.username)}</small><strong>${p.rating}</strong></a>`).join('')}</div>
    <section class="panel"><div class="table-wrap"><table class="meta-table"><thead><tr><th>#</th><th>Jugador</th><th>Rating</th><th title="Cambio en los últimos 30 días">30 días</th><th>Récord</th><th>Torneos</th><th>Deck más usado</th></tr></thead>
      <tbody>${r.players.map((p, i) => `<tr><td class="rank">${i + 1}</td><td><a href="#/vendedor/${encodeURIComponent(p.username)}"><b>${e(p.display_name || p.username)}</b></a> <small class="muted">${p.location ? `📍 ${e(p.location)}` : ''}</small></td>
        <td><b>${p.rating}</b> <small class="muted">máx. ${p.peak}</small></td><td>${p.trend == null ? '—' : `<span class="trend ${p.trend > 0 ? 'up' : p.trend < 0 ? 'down' : 'flat'}">${p.trend > 0 ? '▲ +' : p.trend < 0 ? '▼ ' : ''}${p.trend}</span>`}</td>
        <td>${p.w}-${p.l}${p.t ? `-${p.t}` : ''}</td><td>${p.tournaments}</td><td>${e(p.deck || '—')}</td></tr>`).join('')}</tbody></table></div>
      <details class="card-meta"><summary>¿Cómo funciona?</summary><p>Todos empiezan con 1500. Ganarle a alguien con más rating sube más; perder contra alguien con menos rating baja más. Las primeras 10 partidas mueven más el rating (K = 40) para ubicarte rápido; después K = 24. Los byes y las dobles derrotas no cuentan.</p></details>
    </section>` : `<div class="empty">Aún no hay suficientes partidas de ${GAME[game]} en ${season === 'all' ? 'los torneos de la app' : season}. <a href="#/torneos">Organiza o únete a un torneo</a>.</div>`}`;
  document.getElementById('gSel').addEventListener('click', ev => { const b = ev.target.closest('[data-g]'); if (b) { localStorage.setItem('compGame', b.dataset.g); nav({ juego: b.dataset.g }); } });
  document.getElementById('sSel').addEventListener('change', ev => nav({ temporada: ev.target.value }));
}

// Secciones extra del perfil público: ficha de jugador y reseñas
export async function mountProfileExtras(c, user, box) {
  ctx = c;
  const [yg, pk, rv] = await Promise.all([
    ctx.api(`/api/ranking/player/${encodeURIComponent(user.username)}?game=yugioh`).catch(() => ({})),
    ctx.api(`/api/ranking/player/${encodeURIComponent(user.username)}?game=pokemon`).catch(() => ({})),
    ctx.api(`/api/users/${encodeURIComponent(user.username)}/reviews`).catch(() => ({ items: [], count: 0 })),
  ]);
  const me = ctx.user();
  const stars = n => '★★★★★'.slice(0, Math.round(n)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(n));
  const player = (g, d) => d?.player ? `<div class="player-card"><h3>${GAME[g]}</h3>
      <div class="need-sum"><div><b>${d.player.rating}</b><span>rating${d.player.rank ? ` · #${d.player.rank} de ${d.player.of}` : ''}</span></div>
        <div><b>${d.player.w}-${d.player.l}${d.player.t ? `-${d.player.t}` : ''}</b><span>${d.player.games} partidas · ${d.player.tournaments} torneos</span></div>
        <div><b>${d.player.peak}</b><span>rating máximo</span></div></div>
      ${d.player.decks?.length ? `<p class="card-meta">Decks: ${d.player.decks.slice(0, 4).map(x => `${e(x.name)} (${x.n})`).join(', ')}</p>` : ''}
      ${d.player.h2h?.length ? `<details><summary>Contra cada rival</summary><ul class="mu-list">${d.player.h2h.map(h => `<li><a href="#/vendedor/${encodeURIComponent(h.username || '')}">${e(h.display_name || h.username || '—')}</a><b>${h.w}-${h.l}${h.t ? `-${h.t}` : ''}</b></li>`).join('')}</ul></details>` : ''}
      <p><a href="#/ranking?juego=${g}&temporada=all">Ver ranking →</a></p></div>` : '';
  const pl = player('yugioh', yg) + player('pokemon', pk);
  box.innerHTML = `
    ${pl ? `<section class="panel"><div class="panel-title"><h2>🏅 Como jugador</h2><span class="card-meta">Torneos jugados en Macai (histórico)</span></div><div class="player-cards">${pl}</div></section>` : ''}
    <section class="panel"><div class="panel-title"><h2>⭐ Reseñas como vendedor</h2><span class="card-meta">${rv.count ? `${stars(rv.avg)} ${rv.avg} de 5 · ${rv.count} reseña${rv.count > 1 ? 's' : ''}` : 'Sin reseñas todavía'}</span></div>
      ${me && me.username !== user.username ? `<form class="review-form" id="revForm">
        <div class="stars-in" role="radiogroup" aria-label="Calificación">${[1, 2, 3, 4, 5].map(n => `<button type="button" data-s="${n}" class="${(rv.mine?.stars || 0) >= n ? 'on' : ''}" aria-label="${n} estrellas">★</button>`).join('')}</div>
        <textarea name="text" rows="2" maxlength="500" placeholder="¿Cómo te fue con este vendedor? (estado de las cartas, puntualidad, trato)">${e(rv.mine?.text || '')}</textarea>
        <div class="t-actions"><button class="btn small primary" type="submit">${rv.mine ? 'Actualizar mi reseña' : 'Publicar reseña'}</button>${rv.mine ? '<button type="button" class="btn small ghost" id="revDel">Borrar</button>' : ''}</div>
        <p class="card-meta">Deja tu reseña solo si compraste o cambiaste cartas con esta persona.</p></form>` : !me ? '<p class="card-meta"><a href="#/login">Entra</a> para dejar una reseña.</p>' : ''}
      <ul class="reviews">${rv.items.map(r => `<li><div><b>${stars(r.stars)}</b> <a href="#/vendedor/${encodeURIComponent(r.username)}">@${e(r.username)}</a> <small class="muted">${new Date(r.at).toLocaleDateString('es-MX')}</small></div>
        ${r.text ? `<p>${e(r.text)}</p>` : ''}${r.reply ? `<p class="reply"><b>Respuesta:</b> ${e(r.reply)}</p>` : me?.username === user.username ? `<button type="button" class="btn small ghost" data-reply="${e(r.user_id)}">Responder</button>` : ''}</li>`).join('')}</ul>
    </section>`;
  let chosen = rv.mine?.stars || 0;
  const form = document.getElementById('revForm');
  form?.querySelector('.stars-in').addEventListener('click', ev => {
    const b = ev.target.closest('[data-s]'); if (!b) return;
    chosen = Number(b.dataset.s);
    form.querySelectorAll('[data-s]').forEach(x => x.classList.toggle('on', Number(x.dataset.s) <= chosen));
  });
  form?.addEventListener('submit', async ev => {
    ev.preventDefault();
    if (!chosen) { ctx.toast('Elige de 1 a 5 estrellas'); return; }
    try { await ctx.api(`/api/users/${encodeURIComponent(user.username)}/reviews`, { method: 'POST', body: { stars: chosen, text: form.text.value } }); ctx.toast('¡Gracias por tu reseña!'); mountProfileExtras(ctx, user, box); }
    catch (err) { ctx.toast(err.message); }
  });
  document.getElementById('revDel')?.addEventListener('click', async () => {
    await ctx.api(`/api/users/${encodeURIComponent(user.username)}/reviews`, { method: 'DELETE' }); mountProfileExtras(ctx, user, box);
  });
  box.querySelectorAll('[data-reply]').forEach(b => b.addEventListener('click', async () => {
    const reply = prompt('Tu respuesta (máx. 400 caracteres):'); if (!reply) return;
    await ctx.api(`/api/me/reviews/${encodeURIComponent(b.dataset.reply)}/reply`, { method: 'PUT', body: { reply } }); mountProfileExtras(ctx, user, box);
  }));
}
