// Herramientas de un deck (debajo de la lista):
//  - 🛒 Qué me falta: compara con mi colección, lo que cuesta y quién lo vende en el mercado (agrupado por
//    vendedor, con un mensaje de WhatsApp ya escrito); publicar en Busco las que nadie vende.
//  - 🎲 Probabilidades: % de abrir al menos un starter, un hand trap, sin bricks… (hipergeométrica)
//  - 🖼️ Imagen: la lista como imagen PNG para compartir
//  - 📒 Colección: marcar el deck como mío
import { ygoPasscode, SECTIONS } from '../deck-rules.js';

let ctx;
const e = v => ctx.esc(v);
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const wa = contact => { const d = String(contact || '').replace(/\D/g, ''); return d.length < 8 ? '' : d.length === 10 ? `52${d}` : d; };

export function mountDeckTools(c, deck, { can_edit }) {
  ctx = c;
  const box = document.getElementById('deckTools');
  const ygo = deck.game === 'yugioh';
  const tabs = [['need', '🛒 Qué me falta'], ['prob', '🎲 Probabilidades'], ['img', '🖼️ Imagen para compartir']];
  box.innerHTML = `<section class="panel deck-tools">
    <nav class="sub-tabs dt-tabs" aria-label="Herramientas">${tabs.map(([k, t], i) => `<a href="javascript:void 0" data-tool="${k}" class="${i ? '' : 'active'}">${t}</a>`).join('')}</nav>
    <div id="dtBody"></div></section>`;
  const body = box.querySelector('#dtBody');
  const cards = deck.cards.map(x => ({ id: ygo ? ygoPasscode(x) : '', name: x.name, kind: x.category, qty: x.qty, section: x.section || 'main', price_usd: x.price_usd || 0, image: x.image }));
  const show = k => {
    box.querySelectorAll('[data-tool]').forEach(a => a.classList.toggle('active', a.dataset.tool === k));
    if (k === 'need') renderNeeds(ctx, body, cards.filter(x => x.section !== 'side' || ygo), { game: deck.game, deck });
    if (k === 'prob') renderProb(body, deck);
    if (k === 'img') renderImage(body, deck);
  };
  box.querySelector('.dt-tabs').addEventListener('click', ev => { const a = ev.target.closest('[data-tool]'); if (a) { ev.preventDefault(); show(a.dataset.tool); } });
  show('need');
}

// ---------- Qué me falta y dónde comprarlo ----------
export async function renderNeeds(c, box, cards, { game = 'yugioh', deck = null } = {}) {
  ctx = c;
  box.innerHTML = '<p class="muted">Revisando tu colección y el mercado…</p>';
  const user = ctx.user();
  const [coll, fxr, av] = await Promise.all([
    user && game === 'yugioh' ? ctx.collection.all() : {},
    ctx.api('/api/fx').catch(() => ({})),
    ctx.api('/api/market/availability', { method: 'POST', body: { game, names: [...new Set(cards.map(x => x.name))] } }).catch(() => ({ listings: {} })),
  ]);
  const rate = fxr.fx?.rate || 0;
  const collByName = new Map(Object.values(coll).map(x => [norm(x.name), x.n]));
  // Copias por nombre (en Yu-Gi-Oh! main + extra + side cuentan juntas contra mi colección)
  const need = new Map();
  for (const x of cards) {
    const k = norm(x.name);
    const cur = need.get(k) || { ...x, qty: 0 };
    cur.qty += x.qty; need.set(k, cur);
  }
  const rows = [...need.values()].map(x => {
    const owned = Math.max(coll[x.id]?.n || 0, collByName.get(norm(x.name)) || 0);
    const missing = Math.max(0, x.qty - owned);
    const offers = av.listings?.[norm(x.name)] || [];
    return { ...x, owned, missing, offers };
  });
  const missingRows = rows.filter(r => r.missing > 0);
  const refCost = missingRows.reduce((n, r) => n + r.missing * (r.price_usd || 0), 0) * rate;
  // Compra sugerida: para cada carta, las publicaciones más baratas hasta cubrir las copias que faltan
  const bySeller = new Map();
  let coveredCost = 0, covered = 0;
  for (const r of missingRows) {
    let left = r.missing;
    for (const o of r.offers) {
      if (left <= 0) break;
      const take = Math.min(left, o.quantity || 1);
      left -= take; covered += take; coveredCost += take * o.price;
      const s = bySeller.get(o.username) || { username: o.username, name: o.display_name, location: o.location, contact: o.contact, items: [], total: 0 };
      s.items.push({ ...o, take }); s.total += take * o.price; bySeller.set(o.username, s);
    }
    r.uncovered = left;
  }
  const sellers = [...bySeller.values()].sort((a, b) => b.items.length - a.items.length);
  const unavailable = missingRows.filter(r => r.uncovered > 0);
  const totalMissing = missingRows.reduce((n, r) => n + r.missing, 0);

  box.innerHTML = `
    ${!user && game === 'yugioh' ? '<p class="card-meta">💡 <a href="#/login">Entra</a> y registra tu colección para ver solo lo que te falta.</p>' : ''}
    <div class="need-sum">
      <div><b>${totalMissing}</b><span>cartas que te faltan${user && game === 'yugioh' ? ` (tienes ${rows.reduce((n, r) => n + Math.min(r.owned, r.qty), 0)})` : ''}</span></div>
      <div><b>${refCost ? ctx.money(Math.round(refCost)) : '—'}</b><span>precio de referencia (TCGplayer)</span></div>
      <div><b>${covered}</b><span>las tienen vendedores de Macai${coveredCost ? ` · ${ctx.money(coveredCost)}` : ''}</span></div>
    </div>
    ${missingRows.length ? `<div class="table-wrap"><table class="mine need-table"><thead><tr><th>Carta</th><th>Faltan</th><th>Referencia</th><th>En el mercado</th></tr></thead><tbody>
      ${missingRows.map(r => `<tr><td><span ${r.id ? `data-ygo="${e(r.id)}" data-ygo-link class="linkish"` : ''}>${e(r.name)}</span>${r.owned ? ` <small class="muted">(tienes ${r.owned})</small>` : ''}</td>
        <td>${r.missing}</td><td>${r.price_usd && rate ? ctx.money(Math.round(r.price_usd * rate)) : '—'}</td>
        <td>${r.offers.length ? `desde <b>${ctx.money(r.offers[0].price)}</b> <small>(${r.offers.length})</small>` : '<span class="muted">nadie la vende</span>'}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="empty small">¡Tienes todas las cartas de este deck! 🎉</p>'}
    ${sellers.length ? `<h3 class="need-h">Comprar en Macai, por vendedor</h3>
      <div class="seller-buys">${sellers.map(s => {
        const msg = `Hola, vi en Macai TCG que vendes: ${s.items.map(i => `${i.take}× ${i.card_name}${i.card_code ? ` (${i.card_code})` : ''}`).join(', ')}. ¿Siguen disponibles? Total: $${s.total.toLocaleString('es-MX')} MXN`;
        const num = wa(s.contact);
        return `<article class="seller-buy"><header><a href="#/vendedor/${encodeURIComponent(s.username)}"><b>@${e(s.username)}</b></a>${s.location ? `<small>📍 ${e(s.location)}</small>` : ''}<b class="price">${ctx.money(s.total)}</b></header>
          <ul>${s.items.map(i => `<li><a href="#/carta/${e(i.id)}">${i.take}× ${e(i.card_name)}</a> <small>${e(i.condition || '')} · ${ctx.money(i.price)} c/u</small></li>`).join('')}</ul>
          ${num ? `<a class="btn small whatsapp" href="https://wa.me/${num}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">💬 Pedir por WhatsApp</a>` : user ? '' : '<a class="btn small" href="#/login">Entra para ver su contacto</a>'}</article>`;
      }).join('')}</div>` : ''}
    <div class="need-actions">
      ${unavailable.length && user ? `<button type="button" class="btn small" id="wantAll">🔎 Publicar en Busco las ${unavailable.length} que nadie vende</button>` : ''}
      ${user && game === 'yugioh' && deck ? '<button type="button" class="btn small ghost" id="ownAll">📒 Ya tengo este deck: agregarlo a mi colección</button>' : ''}
    </div>`;

  document.getElementById('wantAll')?.addEventListener('click', async ev => {
    const b = ev.currentTarget; b.disabled = true;
    let ok = 0, fail = '';
    for (const r of unavailable) {
      try { await ctx.api('/api/wants', { method: 'POST', body: { game, card_name: r.name, quantity: r.uncovered, any_print: true } }); ok++; }
      catch (err) { fail = err.message; break; }
    }
    ctx.toast(ok ? `Publicadas ${ok} búsquedas. Te avisaremos cuando alguien las venda.` : fail);
    if (fail && ok) ctx.toast(`${ok} publicadas. ${fail}`);
  });
  document.getElementById('ownAll')?.addEventListener('click', async ev => {
    ev.currentTarget.disabled = true;
    const list = rows.filter(r => r.id).map(r => ({ id: r.id, name: r.name, kind: r.kind, qty: r.qty }));
    const r = await ctx.api('/api/collection/bulk', { method: 'POST', body: { cards: list, mode: 'max' } }).catch(err => ({ error: err.message }));
    if (r.error) { ctx.toast(r.error); return; }
    await ctx.collection.all(true);
    ctx.toast('Deck agregado a tu colección');
    renderNeeds(ctx, box, cards, { game, deck });
  });
}

// ---------- Probabilidades (hipergeométrica multivariada) ----------
const comb = (() => {
  const memo = new Map();
  return (n, k) => {
    if (k < 0 || k > n) return 0;
    k = Math.min(k, n - k);
    const key = n * 1000 + k;
    if (memo.has(key)) return memo.get(key);
    let r = 1; for (let i = 1; i <= k; i++) r = r * (n - k + i) / i;
    memo.set(key, r); return r;
  };
})();
// groups: [{ size, min, max }] (disjuntos) · deckSize N · hand n → probabilidad de que se cumplan todos
export function handProbability(N, n, groups) {
  const rest = N - groups.reduce((a, g) => a + g.size, 0);
  const total = comb(N, n);
  let p = 0;
  const walk = (i, drawn, ways) => {
    if (i === groups.length) { p += ways * comb(rest, n - drawn); return; }
    const g = groups[i];
    for (let k = g.min; k <= Math.min(g.max, g.size, n - drawn); k++) walk(i + 1, drawn + k, ways * comb(g.size, k));
  };
  walk(0, 0, 1);
  return total ? p / total : 0;
}

export function mountProb(c, box, deck) { ctx = c; renderProb(box, deck); }

const GROUPS = [['starter', '🚀 Starters', 'Cartas que por sí solas arrancan tu jugada'], ['handtrap', '✋ Hand traps / interrupciones', 'Lo que quieres tener yendo segundo'], ['brick', '🧱 Bricks', 'Cartas que no quieres abrir']];
function renderProb(box, deck) {
  const ygo = deck.game === 'yugioh';
  const main = deck.cards.filter(c => (c.section || 'main') === 'main');
  const N = main.reduce((n, c) => n + c.qty, 0);
  const key = `deckProb:${deck.id}`;
  const saved = JSON.parse(localStorage.getItem(key) || '{}');
  const groupOf = name => saved[name] || '';
  box.innerHTML = `
    <p class="card-meta">Marca a qué grupo pertenece cada carta del ${ygo ? 'Main Deck' : 'deck'} (se guarda en este dispositivo). Calculamos la probabilidad exacta de cada mano inicial.</p>
    <div class="prob-wrap">
      <div class="prob-cards">${main.map(c => `<label class="prob-card"><span class="one-line">${c.qty}× ${e(c.name)}</span>
        <select data-name="${e(c.name)}"><option value="">—</option>${GROUPS.map(([k, t]) => `<option value="${k}" ${groupOf(c.name) === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`).join('')}</div>
      <div class="prob-out" id="probOut"></div>
    </div>`;
  const out = box.querySelector('#probOut');
  const calc = () => {
    const sizes = Object.fromEntries(GROUPS.map(([k]) => [k, 0]));
    box.querySelectorAll('select[data-name]').forEach(s => { if (s.value) sizes[s.value] += main.find(c => c.name === s.dataset.name).qty; });
    const hands = ygo ? [[5, 'Yendo primero (5 cartas)'], [6, 'Yendo segundo (6 cartas)']] : [[7, 'Mano inicial (7 cartas)']];
    const pc = v => `${(v * 100).toFixed(1)}%`;
    const g = (k, min, max = 99) => ({ size: sizes[k], min, max });
    const lines = n => [
      sizes.starter ? ['Al menos 1 starter', handProbability(N, n, [g('starter', 1)])] : null,
      sizes.starter ? ['2 starters o más', handProbability(N, n, [g('starter', 2)])] : null,
      sizes.handtrap ? ['Al menos 1 hand trap', handProbability(N, n, [g('handtrap', 1)])] : null,
      sizes.starter && sizes.handtrap ? ['1+ starter y 1+ hand trap', handProbability(N, n, [g('starter', 1), g('handtrap', 1)])] : null,
      sizes.brick ? ['Ningún brick', handProbability(N, n, [g('brick', 0, 0)])] : null,
      sizes.starter && sizes.brick ? ['1+ starter y ningún brick', handProbability(N, n, [g('starter', 1), g('brick', 0, 0)])] : null,
    ].filter(Boolean);
    out.innerHTML = `<p class="card-meta">${N} cartas en el ${ygo ? 'Main Deck' : 'deck'} · ${GROUPS.map(([k, t]) => `${t.split(' ')[0]} ${sizes[k]}`).join(' · ')}</p>
      ${sizes.starter + sizes.handtrap + sizes.brick ? hands.map(([n, t]) => `<h4>${t}</h4><ul class="prob-list">${lines(n).map(([l, v]) => `<li><span>${l}</span><span class="prob-bar"><i style="width:${(v * 100).toFixed(1)}%"></i></span><b>${pc(v)}</b></li>`).join('')}</ul>`).join('')
        : '<p class="muted">Marca algunas cartas como starters, hand traps o bricks.</p>'}
      ${sizes.starter && ygo ? `<p class="card-meta">Para llegar a ~90 % de abrir un starter yendo primero con ${N} cartas necesitas unas <b>${(() => { for (let k = 1; k <= N; k++) if (handProbability(N, 5, [{ size: k, min: 1, max: 99 }]) >= 0.9) return k; return '—'; })()}</b> copias de starters.</p>` : ''}`;
  };
  box.querySelectorAll('select[data-name]').forEach(s => s.addEventListener('change', () => {
    if (s.value) saved[s.dataset.name] = s.value; else delete saved[s.dataset.name];
    localStorage.setItem(key, JSON.stringify(saved)); calc();
  }));
  calc();
}

// ---------- Imagen del deck (PNG) ----------
function renderImage(box, deck) {
  box.innerHTML = `<p class="card-meta">Genera una imagen con todas las cartas del deck para mandarla por WhatsApp o redes.</p>
    <button type="button" class="btn primary small" id="mkImg">🖼️ Generar imagen</button> <span id="imgMsg" class="muted"></span>
    <div id="imgOut" class="deck-img-out"></div>`;
  box.querySelector('#mkImg').addEventListener('click', async ev => {
    const btn = ev.currentTarget; btn.disabled = true;
    const msg = box.querySelector('#imgMsg'); msg.textContent = 'Dibujando…';
    try {
      const blob = await deckImage(deck);
      const url = URL.createObjectURL(blob);
      const file = new File([blob], `${deck.name.replace(/[^\w\- ]+/g, '').trim() || 'deck'}.png`, { type: 'image/png' });
      box.querySelector('#imgOut').innerHTML = `<img src="${url}" alt="Imagen del deck">
        <div class="t-actions"><a class="btn small primary" href="${url}" download="${e(file.name)}">⬇ Descargar</a>
        ${navigator.canShare?.({ files: [file] }) ? '<button type="button" class="btn small" id="shareImg">📤 Compartir</button>' : ''}</div>`;
      box.querySelector('#shareImg')?.addEventListener('click', () => navigator.share({ files: [file], title: deck.name }).catch(() => {}));
      msg.textContent = '';
    } catch (err) { msg.textContent = err.message || 'No se pudo generar la imagen.'; }
    btn.disabled = false;
  });
}
const loadImg = src => new Promise(res => {
  if (!src) return res(null);
  const im = new Image();
  im.onload = () => res(im); im.onerror = () => res(null);
  // Las imágenes externas pasan por el servidor (mismo origen) para que el canvas se pueda exportar
  im.src = /^https:\/\//.test(src) ? `/api/img?u=${encodeURIComponent(src)}` : src;
});
async function deckImage(deck) {
  const secs = (SECTIONS[deck.game] || ['main']).map(s => [s, deck.cards.filter(c => (c.section || 'main') === s)]).filter(([, l]) => l.length);
  const COLS = 10, W = 1400, PAD = 28, GAP = 8, cw = (W - PAD * 2 - GAP * (COLS - 1)) / COLS, ch = cw * 88 / 63;
  const label = { main: deck.game === 'yugioh' ? 'Main Deck' : 'Deck', extra: 'Extra Deck', side: 'Side Deck' };
  let h = PAD + 70;
  for (const [, l] of secs) h += 40 + Math.ceil(l.length / COLS) * (ch + GAP);
  h += PAD;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = h;
  const g = cv.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, h); grad.addColorStop(0, '#10232d'); grad.addColorStop(1, '#061016');
  g.fillStyle = grad; g.fillRect(0, 0, W, h);
  g.fillStyle = '#ecdfc2'; g.font = '700 34px Cinzel, Georgia, serif'; g.fillText(deck.name, PAD, PAD + 34);
  g.fillStyle = '#9fb0ad'; g.font = '600 18px Alegreya, Georgia, serif';
  g.fillText(`${deck.summary?.total ?? ''} cartas · @${deck.username || ''} · Macai TCG`, PAD, PAD + 60);
  const imgs = await Promise.all(deck.cards.map(c => loadImg(c.image_large || c.image)));
  const imgOf = new Map(deck.cards.map((c, i) => [c, imgs[i]]));
  let y = PAD + 90;
  for (const [s, list] of secs) {
    g.fillStyle = '#d2a65c'; g.font = '700 22px Cinzel, Georgia, serif';
    g.fillText(`${label[s]} (${list.reduce((n, c) => n + c.qty, 0)})`, PAD, y + 4); y += 18;
    list.forEach((c, i) => {
      const x = PAD + (i % COLS) * (cw + GAP), yy = y + Math.floor(i / COLS) * (ch + GAP);
      const im = imgOf.get(c);
      if (im) g.drawImage(im, x, yy, cw, ch);
      else { g.fillStyle = '#183544'; g.fillRect(x, yy, cw, ch); g.fillStyle = '#ecdfc2'; g.font = '600 13px Alegreya, Georgia, serif'; wrap(g, c.name, x + 6, yy + 20, cw - 12, 15); }
      g.fillStyle = 'rgba(6,16,22,.85)'; g.beginPath(); g.arc(x + cw - 17, yy + ch - 17, 15, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.font = '800 17px Alegreya, Georgia, sans-serif'; g.textAlign = 'center'; g.fillText(String(c.qty), x + cw - 17, yy + ch - 11); g.textAlign = 'left';
    });
    y += Math.ceil(list.length / COLS) * (ch + GAP) + 22;
  }
  return new Promise((res, rej) => cv.toBlob(b => (b ? res(b) : rej(new Error('No se pudo exportar la imagen.'))), 'image/png'));
}
function wrap(g, text, x, y, w, lh) {
  let line = '';
  for (const word of String(text).split(' ')) {
    if (g.measureText(`${line}${word}`).width > w && line) { g.fillText(line, x, y); y += lh; line = ''; }
    line += `${word} `;
  }
  g.fillText(line, x, y);
}
