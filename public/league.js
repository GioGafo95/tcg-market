// Liga El Lobby: inscripción con comprobante, espera del sorteo, grupos, calendario semanal, Top 8 y panel del organizador.
// Recibe de app.js las utilidades comunes (ctx) para no duplicarlas.

const PHASE = {
  registration: 'Inscripciones abiertas', closed: 'En espera del sorteo', groups: 'Fase de grupos', topcut: 'Top 8', finished: 'Liga terminada',
};
const STATUS_LABEL = { pending: 'En revisión', approved: 'Confirmado', rejected: 'Rechazado' };
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const fmtD = iso => { const [, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS[m - 1]}`; };
const fmtRange = w => `${fmtD(w.from)} – ${fmtD(w.to)}`;
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const wa = contact => { const d = String(contact || '').replace(/\D/g, ''); return d.length < 8 ? '' : d.length === 10 ? `52${d}` : d; };

let ctx;            // utilidades de app.js
let state = null;   // última respuesta de /api/league

export async function viewLeague(c, sub) {
  ctx = c;
  state = await ctx.api('/api/league');
  if (sub === 'admin') {
    if (!state.admin) { ctx.$app.innerHTML = '<div class="empty">Solo el organizador puede ver este panel. <a href="#/liga">Volver a la liga</a></div>'; return; }
    return renderAdmin();
  }
  renderPlayer();
}

const refresh = async (data) => { state = data || await ctx.api('/api/league'); (location.hash.startsWith('#/liga/admin') ? renderAdmin : renderPlayer)(); };

// ---------- Piezas comunes ----------

function hero(small = false) {
  const L = state.league, e = ctx.esc;
  return `<header class="lg-hero ${small ? 'small' : ''}">
    <img class="lg-logo" src="/img/el-lobby.png" alt="El Lobby" width="160" height="160">
    <div class="lg-hero-text">
      <span class="lg-kicker">Pokémon TCG · Last Hero Standing</span>
      <h1>${e(L.name)}</h1>
      <div class="lg-chips">
        <span>${L.capacity} lugares</span><span>$${L.fee} MXN</span><span>3 decks por jugador</span>
        <span>Grupos todos contra todos</span><span>Top 8 · final en vivo</span>
      </div>
      <span class="lg-phase ph-${L.status}">${PHASE[L.status]}</span>
    </div>
    ${state.admin ? `<a class="lg-btn ghost" href="${small ? '#/liga' : '#/liga/admin'}">${small ? 'Ver la liga' : 'Panel del organizador'}</a>` : ''}
  </header>`;
}

const deckChips = (decks = [], cls = '') => `<div class="lg-decks ${cls}">${decks.map((d, i) =>
  `<span class="lg-deck" title="${ctx.esc(d.name)}"><b>${i + 1}</b>${ctx.esc(d.name)}</span>`).join('')}</div>`;

const people = () => new Map([...(state.players || []), ...(state.entries || [])].map(p => [String(p.user_id), p]));
const nameOf = id => (id == null ? 'Descanso' : people().get(String(id))?.display_name || '—');
const decksOf = id => people().get(String(id))?.decks || [];

function resultText(m) {
  const r = m.result;
  if (!r) return '<span class="lg-res pending">Pendiente</span>';
  if (r.type === 'bye') return '<span class="lg-res">Descanso (gana 3-0)</span>';
  if (r.type === 'dl') return '<span class="lg-res bad">Doble derrota</span>';
  const w = r.winner === 1 ? m.p1 : m.p2, score = r.winner === 1 ? `${r.p1_wins}-${r.p2_wins}` : `${r.p2_wins}-${r.p1_wins}`;
  return `<span class="lg-res ok">${ctx.esc(nameOf(w))} gana ${score}${r.type === 'wo' ? ' (W.O.)' : ''}</span>`;
}

// ---------- Vista del jugador ----------

function renderPlayer() {
  const L = state.league;
  let body = '';
  if (L.status === 'registration') body = registrationBlock();
  else if (L.status === 'closed') body = waitingBlock();
  else body = playingBlock();
  ctx.$app.innerHTML = `<section class="lobby">${hero()}${body}</section>`;
  bindPlayer();
}

function statusCard(me) {
  const e = ctx.esc;
  const msg = {
    pending: ['Ya estás inscrito', 'Tu pago está en revisión. El organizador confirmará tu lugar en cuanto revise tu transferencia.'],
    approved: ['¡Tu lugar está confirmado!', 'Tu pago fue aprobado. Ya formas parte de la liga.'],
    rejected: ['Tu comprobante fue rechazado', me.note ? `Motivo: ${e(me.note)}` : 'Revisa tu transferencia y sube una nueva captura.'],
  }[me.status];
  return `<div class="lg-card lg-status st-${me.status}">
    <div class="lg-status-head"><span class="lg-badge st-${me.status}">${STATUS_LABEL[me.status]}</span><h2>${msg[0]}</h2></div>
    <p>${msg[1]}</p>
    ${me.status === 'pending' && me.note ? `<p class="lg-note">Nota del organizador: ${e(me.note)}</p>` : ''}
    <h3>Tus 3 decks</h3>${deckChips(me.decks)}
    <div class="lg-actions">
      ${me.proof_url ? `<a class="lg-btn ghost" href="${me.proof_url}" target="_blank" rel="noopener">Ver mi captura</a>` : ''}
      ${['registration', 'closed'].includes(state.league.status) ? '<button type="button" class="lg-btn ghost" id="lbEdit">Editar mis decks</button>' : ''}
      ${me.status !== 'approved' ? '<button type="button" class="lg-btn ghost danger" id="lbWithdraw">Cancelar inscripción</button>' : ''}
    </div>
  </div>`;
}

function spotsBar() {
  const L = state.league, pct = Math.min(100, Math.round(L.spots_taken / L.capacity * 100));
  return `<div class="lg-spots"><div class="lg-spots-bar"><i style="width:${pct}%"></i></div>
    <span><b>${L.spots_taken}</b> de ${L.capacity} lugares apartados</span></div>`;
}

function registrationBlock() {
  const L = state.league, me = state.me, u = ctx.user();
  if (!u) {
    return `${spotsBar()}<div class="lg-card lg-cta"><h2>Inscríbete a la liga</h2>
      <p>Necesitas una cuenta en Macai TCG para inscribirte: ahí verás tu grupo, tus rivales de cada semana y podrás reportar tus series.</p>
      <div class="lg-actions"><a class="lg-btn" href="#/registro">Crear cuenta</a><a class="lg-btn ghost" href="#/login">Iniciar sesión</a></div></div>`;
  }
  if (me) {
    return `${spotsBar()}${statusCard(me)}
      ${me.status === 'rejected' ? entryForm({ resubmit: true }) : ''}
      <div id="lbEditBox" hidden>${entryForm({ decksOnly: true })}</div>`;
  }
  if (!L.payment_info) return `${spotsBar()}<div class="lg-card"><h2>Muy pronto</h2><p>El organizador publicará en breve los datos para el pago de la inscripción.</p></div>`;
  if (L.spots_taken >= L.capacity) return `${spotsBar()}<div class="lg-card"><h2>Cupo lleno</h2><p>Ya se apartaron los ${L.capacity} lugares. Pregunta en El Lobby por la lista de espera.</p></div>`;
  return `${spotsBar()}${entryForm({})}`;
}

function entryForm({ decksOnly = false, resubmit = false }) {
  const L = state.league, e = ctx.esc, me = state.me;
  const decks = me?.decks || [{}, {}, {}];
  return `<form class="lg-card lg-form" id="${decksOnly ? 'lbDecksForm' : 'lbForm'}" novalidate>
    <h2>${decksOnly ? 'Editar mis decks' : resubmit ? 'Vuelve a enviar tu inscripción' : 'Inscripción'}</h2>
    ${decksOnly ? '' : `<div class="lg-step"><span class="lg-num">1</span><div>
      <h3>Transfiere $${L.fee} MXN</h3>
      <pre class="lg-pay">${e(L.payment_info)}</pre></div></div>`}
    <div class="lg-step"><span class="lg-num">${decksOnly ? '✓' : 2}</span><div>
      <h3>Registra tus 3 decks</h3>
      <p class="lg-hint">Deben ser de arquetipos distintos. La lista es opcional, pero ayuda al organizador y al análisis de la liga.</p>
      <div class="lg-deck-inputs">${[0, 1, 2].map(i => `
        <div class="lg-deck-input">
          <label>Deck ${i + 1}<input name="deck${i}" list="lbDeckNames" required maxlength="60" value="${e(decks[i]?.name || '')}" placeholder="ej. Dragapult ex"></label>
          <select class="lg-mydeck" data-i="${i}" aria-label="Usar uno de mis decks guardados"><option value="">Usar uno de mis decks…</option></select>
          <details ${decks[i]?.list ? 'open' : ''}><summary>Lista (opcional)</summary><textarea name="list${i}" rows="5" maxlength="3000" placeholder="Pega la lista exportada de Pokémon TCG Live">${e(decks[i]?.list || '')}</textarea></details>
        </div>`).join('')}</div>
      <datalist id="lbDeckNames"></datalist></div></div>
    ${decksOnly ? '' : `<div class="lg-step"><span class="lg-num">3</span><div>
      <h3>Sube la captura de tu transferencia</h3>
      <label class="lg-file"><input type="file" name="proof" accept="image/*" required><span>Elegir imagen</span></label>
      <img class="lg-proof-preview" id="lbProofPreview" alt="" hidden></div></div>`}
    <p class="lg-error" id="lbErr" hidden></p>
    <button class="lg-btn big" type="submit">${decksOnly ? 'Guardar decks' : 'Enviar inscripción'}</button>
  </form>`;
}

function waitingBlock() {
  const me = state.me;
  return `<div class="lg-card lg-wait">
      <div class="lg-hourglass" aria-hidden="true"><i></i></div>
      <h2>En espera del sorteo de grupos</h2>
      <p>Las inscripciones ya cerraron. El sorteo de los grupos se hará en físico en El Lobby; en cuanto quede listo, aquí verás tu grupo, tus rivales de cada semana y el calendario completo.</p>
    </div>
    ${me ? statusCard(me) + `<div id="lbEditBox" hidden>${entryForm({ decksOnly: true })}</div>`
      : '<div class="lg-card"><h2>Inscripciones cerradas</h2><p>Esta temporada ya no tiene lugares disponibles. ¡Te esperamos en la siguiente!</p></div>'}`;
}

// Semana actual: la ventana que contiene hoy; antes de empezar, la primera; después, la última
function currentWeek() {
  const W = state.windows || [];
  if (!W.length) return null;
  const t = todayIso();
  const hit = W.find(w => t >= w.from && t <= w.to) || W.find(w => t < w.from) || W[W.length - 1];
  return hit.week;
}

function matchCard(m, { mine = false } = {}) {
  const e = ctx.esc, me = ctx.user();
  const side = me && String(m.p1) === String(me.id) ? 1 : me && String(m.p2) === String(me.id) ? 2 : 0;
  const opp = side === 1 ? m.p2 : m.p1;
  const w = m.stage === 'group' ? (state.windows || []).find(x => x.round === m.round) : null;
  const canReport = m.p2 != null && (state.admin || (side && ((m.stage === 'group' && state.league.status === 'groups') || (m.stage !== 'group' && state.league.status === 'topcut'))));
  const contact = side && opp != null ? wa(people().get(String(opp))?.contact) : '';
  return `<article class="lg-match ${mine ? 'mine' : ''}">
    <header><span class="lg-round">${m.stage === 'group' ? `Ronda ${m.round} · Grupo ${e(m.group)}` : e(state.stages?.[m.stage] || m.stage)}</span>
      ${w ? `<span class="lg-dates">${fmtRange(w)}</span>` : ''}</header>
    <div class="lg-vs">
      <div class="lg-side ${m.result?.winner === 1 ? 'won' : ''}"><b>${e(nameOf(m.p1))}</b>${deckChips(decksOf(m.p1), 'mini')}</div>
      <span class="lg-vs-x">vs</span>
      <div class="lg-side ${m.result?.winner === 2 ? 'won' : ''}"><b>${e(nameOf(m.p2))}</b>${m.p2 != null ? deckChips(decksOf(m.p2), 'mini') : ''}</div>
    </div>
    <footer>${resultText(m)}
      <span class="lg-actions">
        ${contact ? `<a class="lg-btn small ghost" href="https://wa.me/${contact}?text=${encodeURIComponent(`Hola, soy tu rival de la ${m.stage === 'group' ? 'ronda ' + m.round : 'serie'} en la Liga El Lobby. ¿Cuándo jugamos?`)}" target="_blank" rel="noopener">WhatsApp</a>` : ''}
        ${canReport ? `<button type="button" class="lg-btn small" data-report="${e(m.id)}">${m.result ? 'Corregir' : 'Reportar'}</button>` : ''}
      </span></footer>
  </article>`;
}

function playingBlock() {
  const e = ctx.esc, me = state.me, u = ctx.user();
  const matches = state.matches || [];
  const groupMs = matches.filter(m => m.stage === 'group');
  const ko = matches.filter(m => m.stage !== 'group');
  const amIn = me?.status === 'approved' && (state.players || []).some(p => String(p.user_id) === String(u?.id));
  let mineBlock = '';
  if (amIn) {
    const wk = currentWeek();
    const rounds = (state.windows || []).filter(w => w.week === wk).map(w => w.round);
    const mineG = groupMs.filter(m => rounds.includes(m.round) && [m.p1, m.p2].map(String).includes(String(u.id)));
    const mineK = ko.filter(m => !m.result && [m.p1, m.p2].map(String).includes(String(u.id)));
    const list = state.league.status === 'groups' ? mineG : mineK;
    mineBlock = `<section class="lg-card"><div class="lg-title"><h2>${state.league.status === 'groups' ? `Tu semana ${wk || ''}` : 'Tu siguiente serie'}</h2>
        <span>${state.league.status === 'groups' ? 'Tus dos series de esta semana: ponte de acuerdo con tu rival y jueguen en físico o en Live.' : ''}</span></div>
      ${list.length ? `<div class="lg-match-grid">${list.map(m => matchCard(m, { mine: true })).join('')}</div>` : '<p class="lg-hint">No tienes series pendientes por ahora.</p>'}
      <h3>Tus decks</h3>${deckChips(me.decks)}</section>`;
  }
  const P = state.podium;
  const podium = P ? `<section class="lg-card lg-podium">
      <div><span>1º</span><b>${e(nameOf(P.first))}</b><small>UPC 30 Aniversario</small></div>
      <div><span>2º</span><b>${e(nameOf(P.second))}</b><small>Elite Trainer Box</small></div>
      ${P.third ? `<div><span>3º</span><b>${e(nameOf(P.third))}</b><small>Booster Bundle</small></div>` : ''}</section>` : '';
  return `${podium}${mineBlock}
    ${ko.length ? bracket(ko) : ''}
    <section class="lg-card"><div class="lg-title"><h2>Grupos</h2><span>Los 4 primeros de cada grupo pasan al Top 8</span></div>
      <div class="lg-groups">${Object.entries(state.tables || {}).map(([g, rows]) => groupTable(g, rows)).join('')}</div></section>
    ${calendar(groupMs)}
    ${playersAndDecks()}
    ${deckStatsBlock()}`;
}

function groupTable(g, rows) {
  const e = ctx.esc, me = ctx.user();
  return `<div class="lg-group"><h3>Grupo ${e(g)}</h3>
    <table class="lg-table"><thead><tr><th>#</th><th>Jugador</th><th title="Series jugadas">JJ</th><th>G</th><th>P</th><th>Pts</th><th title="Decks sobrantes (desempate)">Sobr.</th><th title="Diferencia de juegos">Dif</th></tr></thead>
    <tbody>${rows.map(r => `<tr class="${r.place <= 4 ? 'qualify' : ''} ${me && String(r.id) === String(me.id) ? 'me' : ''}">
      <td>${r.place}</td><td class="lg-pl">${e(nameOf(r.id))}</td><td>${r.played}</td><td>${r.wins}</td><td>${r.losses}</td>
      <td><b>${r.points}</b></td><td>${r.decks_left}</td><td>${r.diff > 0 ? '+' : ''}${r.diff}</td></tr>`).join('')}</tbody></table></div>`;
}

function calendar(groupMs) {
  if (!groupMs.length) return '';
  const W = state.windows || [], wk = currentWeek();
  const weeks = [...new Set(W.map(w => w.week))];
  return `<section class="lg-card"><div class="lg-title"><h2>Calendario</h2><span>2 rondas por semana: lunes a miércoles y jueves a domingo</span></div>
    ${weeks.map(k => {
      const rs = W.filter(w => w.week === k);
      return `<details class="lg-week" ${k === wk ? 'open' : ''}><summary>Semana ${k} <span>${fmtRange({ from: rs[0].from, to: rs[rs.length - 1].to })}</span></summary>
        ${rs.map(w => `<h4>Ronda ${w.round} · ${fmtRange(w)}</h4>
          <div class="lg-match-grid">${groupMs.filter(m => m.round === w.round).sort((a, b) => a.group.localeCompare(b.group)).map(m => matchCard(m)).join('')}</div>`).join('')}
      </details>`;
    }).join('')}</section>`;
}

function bracket(ko) {
  const col = (st, title) => {
    const ms = ko.filter(m => m.stage === st).sort((a, b) => a.id.localeCompare(b.id));
    return ms.length ? `<div class="lg-bcol"><h4>${title}</h4>${ms.map(m => matchCard(m)).join('')}</div>` : '';
  };
  return `<section class="lg-card"><div class="lg-title"><h2>Top 8</h2><span>Eliminación directa · semis, final y 3er lugar en El Lobby, en vivo</span></div>
    <div class="lg-bracket">${col('qf', 'Cuartos de final')}${col('sf', 'Semifinales')}${col('final', 'Final')}${col('third', 'Tercer lugar')}</div></section>`;
}

function playersAndDecks() {
  const e = ctx.esc, P = state.players || [];
  if (!P.length) return '';
  return `<section class="lg-card"><div class="lg-title"><h2>Jugadores y sus decks</h2><span>Para estudiar a tus rivales</span></div>
    ${state.league.groups.map(g => `<h3>Grupo ${e(g)}</h3><div class="lg-players">${P.filter(p => p.group === g).map(p => `
      <div class="lg-player"><b>${e(p.display_name)}</b><small>@${e(p.username)}</small>${deckChips(p.decks, 'mini')}</div>`).join('')}</div>`).join('')}</section>`;
}

function deckStatsBlock() {
  const e = ctx.esc, S = state.deck_stats;
  if (!S?.decks?.length) return '';
  return `<section class="lg-card"><div class="lg-title"><h2>Decks de la liga</h2><span>Con los juegos reportados en las series</span></div>
    <div class="lg-stats">
      <table class="lg-table"><thead><tr><th>Deck</th><th>Juegos</th><th>Ganados</th><th>% victorias</th></tr></thead>
        <tbody>${S.decks.map(d => `<tr><td class="lg-pl">${e(d.name)}</td><td>${d.games}</td><td>${d.wins}</td><td><b>${d.winrate}%</b></td></tr>`).join('')}</tbody></table>
      ${S.matchups.length ? `<table class="lg-table"><thead><tr><th>Enfrentamiento</th><th>Juegos</th><th>Resultado</th></tr></thead>
        <tbody>${S.matchups.map(x => `<tr><td class="lg-pl">${e(x.a)} vs ${e(x.b)}</td><td>${x.games}</td><td>${x.a_wins}-${x.games - x.a_wins}</td></tr>`).join('')}</tbody></table>` : ''}
    </div></section>`;
}

// ---------- Interacción del jugador ----------

function bindPlayer() {
  const $ = id => document.getElementById(id);
  $('lbEdit')?.addEventListener('click', () => { const b = $('lbEditBox'); b.hidden = !b.hidden; if (!b.hidden) b.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  $('lbWithdraw')?.addEventListener('click', async () => {
    if (!confirm('¿Cancelar tu inscripción? Se borrará tu captura.')) return;
    try { await refresh(await ctx.api('/api/league/entry', { method: 'DELETE' })); ctx.toast('Inscripción cancelada'); } catch (err) { ctx.toast(err.message); }
  });
  for (const form of document.querySelectorAll('#lbForm, #lbDecksForm')) bindEntryForm(form);
  ctx.$app.querySelectorAll('[data-report]').forEach(b => b.addEventListener('click', () => openReport(b.dataset.report)));
}

async function bindEntryForm(form) {
  const err = form.querySelector('#lbErr') || form.querySelector('.lg-error');
  const proof = form.querySelector('input[name=proof]');
  let proofData = null;
  proof?.addEventListener('change', async () => {
    const f = proof.files[0]; if (!f) return;
    try {
      proofData = await ctx.compressImage(f);
      const img = form.querySelector('.lg-proof-preview'); img.src = proofData; img.hidden = false;
      form.querySelector('.lg-file span').textContent = f.name;
    } catch { ctx.toast('No se pudo leer la imagen.'); }
  });
  form.addEventListener('submit', async ev => {
    ev.preventDefault();
    err.hidden = true;
    const fd = new FormData(form);
    const decks = [0, 1, 2].map(i => ({ name: String(fd.get('deck' + i) || '').trim(), list: String(fd.get('list' + i) || '').trim() }));
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      const body = { decks, ...(proof ? { proof: proofData } : {}) };
      if (proof && !proofData) throw new Error('Sube la captura de tu transferencia.');
      await refresh(await ctx.api('/api/league/entry', { method: 'POST', body }));
      ctx.toast(proof ? '¡Inscripción enviada!' : 'Decks guardados');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (x) { err.textContent = x.message; err.hidden = false; btn.disabled = false; }
  });
  // Sugerencias de arquetipos y decks guardados del usuario
  ctx.deckSuggestions().then(names => {
    const dl = form.querySelector('#lbDeckNames') || document.getElementById('lbDeckNames');
    if (dl) dl.innerHTML = names.map(n => `<option value="${ctx.esc(n)}">`).join('');
  }).catch(() => {});
  try {
    const { decks } = await ctx.api('/api/decks');
    const mine = decks.filter(d => (d.game || 'pokemon') === 'pokemon');
    form.querySelectorAll('.lg-mydeck').forEach(sel => {
      if (!mine.length) { sel.hidden = true; return; }
      sel.insertAdjacentHTML('beforeend', mine.map(d => `<option value="${ctx.esc(d.id)}">${ctx.esc(d.name)}</option>`).join(''));
      sel.addEventListener('change', async () => {
        if (!sel.value) return;
        const i = sel.dataset.i;
        try {
          const { deck } = await ctx.api(`/api/decks/${encodeURIComponent(sel.value)}`);
          form.querySelector(`[name=deck${i}]`).value = deck.name;
          const ta = form.querySelector(`[name=list${i}]`);
          ta.value = ctx.deckToText('pokemon', deck.cards || []); ta.closest('details').open = true;
        } catch (x) { ctx.toast(x.message); }
      });
    });
  } catch { form.querySelectorAll('.lg-mydeck').forEach(s => { s.hidden = true; }); }
}

// ---------- Reporte de una serie (juego por juego) ----------

function openReport(id) {
  const e = ctx.esc, m = state.matches.find(x => x.id === id);
  if (!m) return;
  const D = { 1: decksOf(m.p1), 2: decksOf(m.p2) };
  const N = { 1: nameOf(m.p1), 2: nameOf(m.p2) };
  const games = m.result?.type === 'played' ? m.result.games.map(g => ({ ...g })) : [{ d1: 0, d2: 0, w: 0 }];
  const dlg = document.createElement('div');
  dlg.className = 'lg-modal';
  dlg.innerHTML = `<form class="lg-card lg-report" novalidate>
    <h2>${e(N[1])} vs ${e(N[2])}</h2>
    <p class="lg-hint">Anota cada juego: qué deck usó cada quien y quién ganó. El deck que gana sigue jugando; el que pierde queda eliminado y su dueño elige otro.</p>
    <div class="lg-games"></div>
    <div class="lg-actions"><button type="button" class="lg-btn small ghost" data-add>+ Agregar juego</button><button type="button" class="lg-btn small ghost" data-del>Quitar el último</button></div>
    <p class="lg-summary"></p>
    <p class="lg-error" hidden></p>
    <div class="lg-actions end">
      <button type="button" class="lg-btn ghost" data-close>Cancelar</button>
      <button type="submit" class="lg-btn">Guardar resultado</button>
    </div>
    ${state.admin ? `<details class="lg-admin-res"><summary>Opciones del organizador</summary><div class="lg-actions">
      <button type="button" class="lg-btn small ghost" data-wo="1">W.O. a favor de ${e(N[1])}</button>
      <button type="button" class="lg-btn small ghost" data-wo="2">W.O. a favor de ${e(N[2])}</button>
      ${m.stage === 'group' ? '<button type="button" class="lg-btn small ghost" data-dl>Doble derrota</button>' : ''}
      ${m.result ? '<button type="button" class="lg-btn small ghost danger" data-clear>Borrar resultado</button>' : ''}</div></details>` : ''}
  </form>`;
  document.body.appendChild(dlg);
  const form = dlg.querySelector('form'), box = dlg.querySelector('.lg-games'), err = dlg.querySelector('.lg-error'), sum = dlg.querySelector('.lg-summary');
  const close = () => dlg.remove();

  // Decks vivos antes del juego i y sugerencia para el siguiente
  const simulate = () => {
    const alive = { 1: new Set([0, 1, 2]), 2: new Set([0, 1, 2]) };
    for (const g of games) if (g.w === 1) alive[2].delete(g.d2); else if (g.w === 2) alive[1].delete(g.d1);
    return alive;
  };
  const draw = () => {
    box.innerHTML = games.map((g, i) => `<div class="lg-game">
      <span class="lg-gnum">Juego ${i + 1}</span>
      <label>${e(N[1])}<select data-k="d1" data-i="${i}">${D[1].map((d, k) => `<option value="${k}" ${g.d1 === k ? 'selected' : ''}>${e(d.name)}</option>`).join('')}</select></label>
      <label>${e(N[2])}<select data-k="d2" data-i="${i}">${D[2].map((d, k) => `<option value="${k}" ${g.d2 === k ? 'selected' : ''}>${e(d.name)}</option>`).join('')}</select></label>
      <label>Ganó<select data-k="w" data-i="${i}"><option value="0">—</option><option value="1" ${g.w === 1 ? 'selected' : ''}>${e(N[1])}</option><option value="2" ${g.w === 2 ? 'selected' : ''}>${e(N[2])}</option></select></label>
    </div>`).join('');
    const a = simulate();
    sum.innerHTML = !a[1].size || !a[2].size
      ? `<b>${e(N[a[2].size ? 2 : 1])}</b> gana la serie ${3 - Math.min(a[1].size, a[2].size)}-${3 - Math.max(a[1].size, a[2].size)}`
      : `Decks vivos: ${e(N[1])} ${a[1].size} · ${e(N[2])} ${a[2].size}`;
  };
  box.addEventListener('change', ev => {
    const s = ev.target.closest('select'); if (!s) return;
    games[Number(s.dataset.i)][s.dataset.k] = Number(s.value);
    draw();
  });
  dlg.querySelector('[data-add]').addEventListener('click', () => {
    const a = simulate(), last = games[games.length - 1];
    if (!a[1].size || !a[2].size || games.length >= 5) return;
    if (!last.w) { err.textContent = 'Indica quién ganó el último juego.'; err.hidden = false; return; }
    err.hidden = true;
    // El ganador repite deck; el perdedor toma su siguiente deck vivo
    const next = last.w === 1 ? { d1: last.d1, d2: [...a[2]][0] } : { d1: [...a[1]][0], d2: last.d2 };
    games.push({ ...next, w: 0 }); draw();
  });
  dlg.querySelector('[data-del]').addEventListener('click', () => { if (games.length > 1) { games.pop(); draw(); } });
  dlg.querySelector('[data-close]').addEventListener('click', close);
  dlg.addEventListener('click', ev => { if (ev.target === dlg) close(); });
  const send = async body => {
    err.hidden = true;
    try { await refresh(await ctx.api(`/api/league/matches/${encodeURIComponent(id)}`, { method: 'PUT', body })); close(); ctx.toast('Resultado guardado'); }
    catch (x) { err.textContent = x.message; err.hidden = false; }
  };
  form.addEventListener('submit', ev => { ev.preventDefault(); send({ games }); });
  dlg.querySelectorAll('[data-wo]').forEach(b => b.addEventListener('click', () => send({ type: 'wo', winner: Number(b.dataset.wo) })));
  dlg.querySelector('[data-dl]')?.addEventListener('click', () => send({ type: 'dl' }));
  dlg.querySelector('[data-clear]')?.addEventListener('click', () => { if (confirm('¿Borrar el resultado de esta serie?')) send({ clear: true }); });
  draw();
}

// ---------- Panel del organizador ----------

function renderAdmin() {
  const e = ctx.esc, L = state.league, E = state.entries || [];
  const count = s => E.filter(x => x.status === s).length;
  const started = ['groups', 'topcut', 'finished'].includes(L.status);
  const inGroup = g => E.filter(x => x.status === 'approved' && x.group === g).length;
  const phaseBtns = {
    registration: [['closed', 'Cerrar inscripciones', 'Los jugadores verán "En espera del sorteo".']],
    closed: [['groups', 'Generar calendario e iniciar grupos', 'Requiere fecha de inicio y a todos los confirmados en un grupo.'], ['registration', 'Reabrir inscripciones', '']],
    groups: [['topcut', 'Generar Top 8', 'Requiere todas las series de grupos con resultado.'], ['closed', 'Reiniciar calendario', 'Borra el calendario y todos los resultados.']],
    topcut: [['finished', 'Terminar liga', ''], ['groups', 'Volver a grupos', 'Borra el Top 8.']],
    finished: [['topcut', 'Reabrir Top 8', '']],
  }[L.status];
  ctx.$app.innerHTML = `<section class="lobby">${hero(true)}
    <section class="lg-card"><div class="lg-title"><h2>Fase: ${PHASE[L.status]}</h2><span>${L.approved} confirmados · ${L.spots_taken}/${L.capacity} lugares apartados</span></div>
      <div class="lg-phase-actions">${phaseBtns.map(([to, label, hint]) => `<div><button type="button" class="lg-btn ${to === 'closed' && L.status === 'groups' || to === 'groups' && L.status === 'topcut' ? 'ghost danger' : ''}" data-phase="${to}">${label}</button>${hint ? `<small>${hint}</small>` : ''}</div>`).join('')}</div>
      ${started ? '<p class="lg-hint">Los resultados se capturan o corrigen desde la página de la liga: como organizador puedes editar cualquier serie.</p>' : ''}
    </section>

    <form class="lg-card lg-form" id="lbSettings">
      <div class="lg-title"><h2>Configuración</h2></div>
      <div class="lg-grid2">
        <label>Nombre<input name="name" maxlength="80" value="${e(L.name)}"></label>
        <label>Fecha de inicio (lunes)<input type="date" name="start_date" value="${e(L.start_date || '')}"></label>
        <label>Inscripción (MXN)<input type="number" name="fee" min="0" value="${L.fee}"></label>
        <label>Cupo<input type="number" name="capacity" min="4" max="128" value="${L.capacity}"></label>
      </div>
      <label>Datos para el pago (banco, CLABE o tarjeta, a nombre de quién, concepto)<textarea name="payment_info" rows="4" maxlength="600">${e(L.payment_info || '')}</textarea></label>
      <button class="lg-btn" type="submit">Guardar configuración</button>
    </form>

    <section class="lg-card"><div class="lg-title"><h2>Inscripciones</h2>
      <span>${count('pending')} en revisión · ${count('approved')} confirmados · ${count('rejected')} rechazados${L.groups.map(g => ` · Grupo ${g}: ${inGroup(g)}`).join('')}</span></div>
      <p class="lg-hint">Revisa la captura, aprueba el pago y, después del sorteo en físico, asigna a cada jugador su grupo.</p>
      ${E.length ? `<div class="lg-entries">${E.map(x => `
        <article class="lg-entry st-${x.status}">
          <a class="lg-proof" href="${x.proof_url || '#'}" target="_blank" rel="noopener">${x.proof_url ? `<img src="${x.proof_url}" alt="Captura de ${e(x.display_name)}" loading="lazy">` : 'Sin captura'}</a>
          <div class="lg-entry-info">
            <b>${e(x.display_name)}</b> <small>@${e(x.username)}${x.contact ? ` · <a href="https://wa.me/${wa(x.contact)}" target="_blank" rel="noopener">${e(x.contact)}</a>` : ''}</small>
            <span class="lg-badge st-${x.status}">${STATUS_LABEL[x.status]}</span>${x.note ? `<small class="lg-note">${e(x.note)}</small>` : ''}
            ${deckChips(x.decks, 'mini')}
            <small>Inscrito el ${new Date(x.created_at).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })}</small>
          </div>
          <div class="lg-entry-actions">
            ${x.status !== 'approved' ? `<button type="button" class="lg-btn small" data-review="approved" data-u="${e(x.user_id)}">Aprobar pago</button>` : ''}
            ${x.status !== 'rejected' && !(started && x.group) ? `<button type="button" class="lg-btn small ghost" data-review="rejected" data-u="${e(x.user_id)}">Rechazar</button>` : ''}
            <label>Grupo<select data-group="${e(x.user_id)}" ${x.status !== 'approved' || started ? 'disabled' : ''}>
              <option value="">—</option>${L.groups.map(g => `<option ${x.group === g ? 'selected' : ''}>${g}</option>`).join('')}</select></label>
            ${!(started && x.group) ? `<button type="button" class="lg-btn small ghost danger" data-del="${e(x.user_id)}">Eliminar</button>` : ''}
          </div>
        </article>`).join('')}</div>` : '<p class="lg-hint">Aún no hay inscripciones.</p>'}
    </section></section>`;
  bindAdmin();
}

function bindAdmin() {
  const call = async (path, method, body, ok) => {
    try { await refresh(await ctx.api(path, { method, body })); if (ok) ctx.toast(ok); } catch (x) { ctx.toast(x.message); }
  };
  document.getElementById('lbSettings').addEventListener('submit', ev => {
    ev.preventDefault();
    const f = Object.fromEntries(new FormData(ev.target).entries());
    call('/api/league/settings', 'PUT', f, 'Configuración guardada');
  });
  ctx.$app.querySelectorAll('[data-phase]').forEach(b => b.addEventListener('click', () => {
    const to = b.dataset.phase, danger = b.classList.contains('danger');
    if (!confirm(danger ? `${b.textContent}: esto borra datos. ¿Continuar?` : `¿${b.textContent}?`)) return;
    call('/api/league/status', 'POST', { status: to, confirm: danger }, 'Fase actualizada');
  }));
  ctx.$app.querySelectorAll('[data-review]').forEach(b => b.addEventListener('click', () => {
    const note = b.dataset.review === 'rejected' ? prompt('Motivo del rechazo (lo verá el jugador):', 'No encontramos tu transferencia.') : '';
    if (note === null) return;
    call(`/api/league/entries/${encodeURIComponent(b.dataset.u)}/review`, 'POST', { status: b.dataset.review, note }, b.dataset.review === 'approved' ? 'Pago aprobado' : 'Inscripción rechazada');
  }));
  ctx.$app.querySelectorAll('[data-group]').forEach(s => s.addEventListener('change', () =>
    call(`/api/league/entries/${encodeURIComponent(s.dataset.group)}`, 'PUT', { group: s.value || null }, s.value ? `Asignado al grupo ${s.value}` : 'Sin grupo')));
  ctx.$app.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', () => {
    if (confirm('¿Eliminar esta inscripción? Se borra también su captura.')) call(`/api/league/entries/${encodeURIComponent(b.dataset.del)}`, 'DELETE', null, 'Inscripción eliminada');
  }));
}
