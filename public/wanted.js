// "Busco": cartas que la gente necesita. Lista pública, coincidencias con mis cartas en venta, mis búsquedas
// y formulario para publicar una carta buscada (edición exacta o cualquier edición).
// Recibe de app.js las utilidades comunes (ctx) para no duplicarlas.

let ctx;
const GAMES = [['', 'Todos'], ['pokemon', 'Pokémon'], ['yugioh', 'Yu-Gi-Oh!'], ['magic', 'Magic']];
const wa = contact => { const d = String(contact || '').replace(/\D/g, ''); return d.length < 8 ? '' : d.length === 10 ? `52${d}` : d; };
const ago = iso => {
  const d = Math.floor((Date.now() - Date.parse(iso)) / 864e5);
  return d <= 0 ? 'hoy' : d === 1 ? 'ayer' : d < 30 ? `hace ${d} días` : `hace ${Math.floor(d / 30)} ${d < 60 ? 'mes' : 'meses'}`;
};

export async function viewWanted(c, params, sub) {
  ctx = c;
  if (sub === 'nueva') return renderForm();
  const u = ctx.user();
  const view = ['coinciden', 'mias'].includes(params.get('ver')) && u ? params.get('ver') : 'todas';
  const game = params.get('game') || '';
  const q = params.get('q') || '';
  const qs = new URLSearchParams({ ...(game ? { game } : {}), ...(q ? { q } : {}), ...(view === 'mias' ? { mine: '1' } : view === 'coinciden' ? { match: '1' } : {}) });
  const { wants, days } = await ctx.api(`/api/wants?${qs}`);
  const e = ctx.esc;
  const link = (over) => {
    const p = new URLSearchParams({ ...(view !== 'todas' ? { ver: view } : {}), ...(game ? { game } : {}), ...(q ? { q } : {}), ...over });
    for (const [k, v] of [...p]) if (!v) p.delete(k);
    return `#/busco${p.toString() ? '?' + p : ''}`;
  };
  ctx.$app.innerHTML = `
    ${ctx.mercadoNav ? ctx.mercadoNav('busco') : ''}
    <div class="page-head"><div>
      <h1>🔎 Se busca</h1>
      <p class="muted">Cartas que la comunidad está buscando. ¿Tienes alguna? Escríbele directo a quien la busca.</p></div>
      <a class="btn primary" href="#/busco/nueva">＋ Publicar una carta que busco</a>
    </div>
    <div class="want-bar">
      <div class="tabs">
        <a class="tab ${view === 'todas' ? 'active' : ''}" href="${link({ ver: '' })}">Todas</a>
        ${u ? `<a class="tab ${view === 'coinciden' ? 'active' : ''}" href="${link({ ver: 'coinciden' })}">Las tengo en venta</a>
               <a class="tab ${view === 'mias' ? 'active' : ''}" href="${link({ ver: 'mias' })}">Mis búsquedas</a>` : ''}
      </div>
      <form class="want-search" id="wq"><input type="search" name="q" value="${e(q)}" placeholder="Buscar por nombre, set o código" aria-label="Buscar carta">
        <button class="btn small" type="submit">Buscar</button></form>
    </div>
    <div class="chips want-games">${GAMES.map(([v, t]) => `<a class="chip ${game === v ? 'active' : ''}" href="${link({ game: v })}">${t}</a>`).join('')}</div>
    ${view === 'coinciden' ? '<p class="muted small">Búsquedas de otros jugadores que coinciden por nombre con cartas que tienes publicadas en venta.</p>' : ''}
    ${view === 'mias' ? `<p class="muted small">Tus búsquedas abiertas se muestran ${days} días; reábrela para renovarla.</p>` : ''}
    ${wants.length ? `<div class="want-grid">${wants.map(w => card(w, view)).join('')}</div>`
      : `<div class="empty">${view === 'mias' ? 'Aún no publicas cartas que buscas.' : view === 'coinciden' ? 'Por ahora nadie busca las cartas que tienes en venta.' : 'Nadie ha publicado cartas que busca con estos filtros.'}
        <br><a href="#/busco/nueva">Publica la carta que buscas</a></div>`}`;
  document.getElementById('wq').addEventListener('submit', ev => {
    ev.preventDefault(); ctx.go(link({ q: new FormData(ev.target).get('q').trim() }));
  });
  ctx.$app.querySelectorAll('[data-status]').forEach(b => b.addEventListener('click', async () => {
    try { await ctx.api(`/api/wants/${b.dataset.id}`, { method: 'PUT', body: { status: b.dataset.status } }); ctx.toast(b.dataset.status === 'found' ? '¡Qué bien! Marcada como conseguida' : 'Búsqueda reabierta'); viewWanted(ctx, params); }
    catch (err) { ctx.toast(err.message); }
  }));
  ctx.$app.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('¿Borrar esta búsqueda?')) return;
    try { await ctx.api(`/api/wants/${b.dataset.del}`, { method: 'DELETE' }); ctx.toast('Búsqueda borrada'); viewWanted(ctx, params); }
    catch (err) { ctx.toast(err.message); }
  }));
}

function card(w, view) {
  const e = ctx.esc, u = ctx.user();
  const mine = u && String(u.id) === String(w.user_id);
  const phone = wa(w.contact);
  const msg = encodeURIComponent(`Hola ${w.display_name?.split(' ')[0] || ''}, vi en Macai TCG que buscas "${w.card_name}"${w.any_print ? '' : ` (${w.set_name} ${w.card_code})`}. ¡Yo la tengo!`);
  const shop = `#/?${new URLSearchParams({ q: w.card_name, game: w.game })}`;
  return `<article class="want-card ${w.status === 'found' ? 'found' : ''}">
    <div class="want-img">${ctx.safeImg(w.image_url) ? `<img src="${e(w.image_url)}" alt="${e(w.card_name)}" loading="lazy">` : '<span>?</span>'}</div>
    <div class="want-info">
      <div class="want-top"><span class="badge ${e(w.game)}">${ctx.GAME_LABEL[w.game] || ''}</span>${w.status === 'found' ? '<span class="badge cond">Conseguida</span>' : ''}</div>
      <h3>${e(w.card_name)}</h3>
      <p class="muted small">${w.any_print ? 'Cualquier edición' : `${e(w.set_name)} ${e(w.card_code)}${w.rarity ? ` · ${e(w.rarity)}` : ''}`}</p>
      <ul class="want-facts">
        <li><b>${w.quantity}</b> ${w.quantity === 1 ? 'copia' : 'copias'}</li>
        ${w.condition ? `<li>Mínimo ${e(ctx.CONDITIONS[w.condition] || w.condition)}</li>` : ''}
        ${w.max_price != null ? `<li>Paga hasta <b>${ctx.money(w.max_price)}</b></li>` : '<li>Precio a tratar</li>'}
      </ul>
      ${w.notes ? `<p class="want-notes">${e(w.notes)}</p>` : ''}
      ${w.in_stock ? `<a class="want-stock" href="${shop}">${w.in_stock.listings} en venta en Macai desde ${ctx.money(w.in_stock.min_price)} →</a>` : ''}
      <p class="want-who">Busca: <b>${e(w.display_name || w.username)}</b>${w.location ? ` · ${e(w.location)}` : ''} · ${ago(w.updated_at || w.created_at)}</p>
      <div class="want-actions">
        ${mine ? `${w.status === 'open' ? `<button type="button" class="btn small primary" data-id="${e(w.id)}" data-status="found">Ya la conseguí</button>`
                    : `<button type="button" class="btn small" data-id="${e(w.id)}" data-status="open">Reabrir</button>`}
                  <button type="button" class="btn small ghost" data-del="${e(w.id)}">Borrar</button>`
          : !u ? '<a class="btn small primary" href="#/login">Inicia sesión para contactar</a>'
          : phone ? `<a class="btn small whatsapp" href="https://wa.me/${phone}?text=${msg}" target="_blank" rel="noopener">💬 Tengo esta carta</a>` : ''}
      </div>
    </div>
  </article>`;
}

// ---------- Publicar una carta que busco ----------

function renderForm() {
  if (!ctx.requireLogin()) return;
  const e = ctx.esc;
  ctx.$app.innerHTML = `
    <p><a href="#/busco">← Busco</a></p>
    <div class="page-head"><div><h1>Publicar una carta que busco</h1>
      <p class="muted">Elige la carta y, si te importa, la edición exacta. Quien la tenga te escribirá por WhatsApp.</p></div></div>
    <form id="wf" class="panel want-form" novalidate>
      <div class="tabs" id="wGame">${GAMES.slice(1).map(([v, t], i) => `<button type="button" class="tab ${i === 0 ? 'active' : ''}" data-game="${v}">${t}</button>`).join('')}</div>
      <input type="hidden" name="game" value="pokemon">
      <div class="search-row">
        <input name="card_name" required maxlength="120" placeholder="${e(ctx.SEARCH_HINT.pokemon.ph)}" autocomplete="off" aria-label="Nombre de la carta">
        <button type="button" class="btn primary" id="wLookup">Buscar</button>
      </div>
      <div class="lookup-results" id="wResults"></div>
      <div id="wPicked"></div>
      <label class="want-any"><input type="checkbox" name="any_print" checked> Me sirve cualquier edición de esta carta</label>
      <div class="row">
        <div class="field"><label>Cantidad</label><input type="number" name="quantity" min="1" max="99" value="1"></div>
        <div class="field"><label>Estado mínimo</label><select name="condition"><option value="">Cualquiera</option>
          ${Object.entries(ctx.CONDITIONS).map(([k, v]) => `<option value="${k}">${e(v)}</option>`).join('')}</select></div>
        <div class="field"><label>Pago hasta (MXN, opcional)</label><input type="number" name="max_price" min="0" step="1" placeholder="ej. 350"></div>
      </div>
      <div class="field"><label>Notas (opcional)</label><textarea name="notes" rows="2" maxlength="400" placeholder="ej. En español, cambio por otras cartas, entrego en Puebla…"></textarea></div>
      <p class="error-msg" id="wErr" hidden></p>
      <button class="btn primary" type="submit">Publicar búsqueda</button>
    </form>`;
  const f = document.getElementById('wf'), box = document.getElementById('wResults'), picked = document.getElementById('wPicked');
  let ref = null, found = [], t;
  const drawPicked = () => {
    picked.innerHTML = ref ? `<div class="want-picked">${ctx.safeImg(ref.image_small) ? `<img src="${e(ref.image_small)}" alt="">` : ''}
      <div><b>${e(ref.card_name)}</b><br><span class="muted">${e(ref.set_name)} ${e(ref.card_code)}${ref.rarity ? ` · ${e(ref.rarity)}` : ''}</span>
      ${ref.market_price_mxn ? `<br><span class="muted">Mercado: ${ctx.money(ref.market_price_mxn)}</span>` : ''}</div>
      <button type="button" class="btn small ghost" id="wClear">Cambiar</button></div>` : '';
    document.getElementById('wClear')?.addEventListener('click', () => { ref = null; drawPicked(); f.card_name.focus(); });
  };
  async function search(page = 1) {
    const name = f.card_name.value.trim(), game = f.game.value;
    if (name.length < 2) { box.innerHTML = ''; return; }
    if (page === 1) { found = []; box.innerHTML = '<span class="muted">Buscando…</span>'; }
    try {
      const { results, has_more } = await ctx.api(`/api/lookup?${new URLSearchParams({ game, q: name, page })}`);
      if (f.game.value !== game || f.card_name.value.trim() !== name) return;
      const seen = new Set(found.map(r => r.ref_id)); found.push(...results.filter(r => !seen.has(r.ref_id)));
      if (!found.length) { box.innerHTML = `<span class="muted">Sin resultados. ${e(ctx.SEARCH_HINT[game]?.none || '')} Puedes publicarla así, con el nombre que escribiste.</span>`; return; }
      box.innerHTML = `<div class="lookup-count muted">${found.length}${has_more ? '+' : ''} resultado(s) · elige la carta</div>
        ${found.map((r, i) => `<button type="button" data-i="${i}">
          ${ctx.safeImg(r.image_small) ? `<img src="${e(r.image_small)}" alt="" loading="lazy">` : '<span class="no-img">✦</span>'}
          <b>${e(r.card_name)}</b><br><span class="muted">${e(r.set_name)} ${e(r.card_code)}</span><br><span class="muted">${e(r.rarity)}</span>
          ${r.market_price_mxn ? `<div class="est-chip">${ctx.money(r.market_price_mxn)}</div>` : ''}</button>`).join('')}
        ${has_more ? `<button type="button" class="btn small more" id="wMore" data-page="${page + 1}">Ver más resultados</button>` : ''}`;
      box.querySelectorAll('button[data-i]').forEach(b => b.addEventListener('click', () => {
        ref = found[b.dataset.i]; f.card_name.value = ref.card_name; box.innerHTML = ''; drawPicked();
      }));
      document.getElementById('wMore')?.addEventListener('click', ev => search(Number(ev.currentTarget.dataset.page)));
    } catch (err) { box.innerHTML = `<span class="muted">${e(err.message)}</span>`; }
  }
  f.card_name.addEventListener('input', () => { if (ref) { ref = null; drawPicked(); } clearTimeout(t); t = setTimeout(search, 450); });
  f.card_name.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); clearTimeout(t); search(); } });
  document.getElementById('wLookup').addEventListener('click', () => { clearTimeout(t); search(); });
  document.querySelectorAll('#wGame .tab').forEach(b => b.addEventListener('click', () => {
    f.game.value = b.dataset.game;
    document.querySelectorAll('#wGame .tab').forEach(x => x.classList.toggle('active', x === b));
    f.card_name.placeholder = ctx.SEARCH_HINT[b.dataset.game]?.ph || '';
    ref = null; drawPicked(); box.innerHTML = '';
    if (f.card_name.value.trim().length >= 2) search();
  }));
  f.addEventListener('submit', async ev => {
    ev.preventDefault();
    const err = document.getElementById('wErr'); err.hidden = true;
    const d = Object.fromEntries(new FormData(f).entries());
    const any = f.any_print.checked || !ref;
    const body = {
      game: d.game, card_name: d.card_name.trim(), quantity: Number(d.quantity) || 1, condition: d.condition,
      max_price: d.max_price === '' ? null : Number(d.max_price), notes: d.notes, any_print: any,
      ...(ref ? { ref_id: ref.ref_id, set_name: ref.set_name, card_code: ref.card_code, rarity: ref.rarity, image_url: ref.image_url || ref.image_small || '' } : {}),
    };
    const btn = f.querySelector('button[type=submit]'); btn.disabled = true;
    try { await ctx.api('/api/wants', { method: 'POST', body }); ctx.toast('¡Publicada! La verá toda la comunidad'); ctx.go('#/busco?ver=mias'); }
    catch (x) { err.textContent = x.message; err.hidden = false; btn.disabled = false; }
  });
}
