// Prueba rápida de punta a punta contra un ambiente (local o QA).
// Uso:  node scripts/smoke-test.mjs http://localhost:3000 [--readonly]
// Completo: crea un usuario de prueba temporal, publica una carta con foto, la edita y al final la borra.
// --readonly: solo comprueba que el ambiente responde (no crea datos); lo usa el despliegue automático.
const BASE = (process.argv.slice(2).find(a => !a.startsWith('--')) || 'http://localhost:3000').replace(/\/$/, '');
const READONLY = process.argv.includes('--readonly');
let cookie = '';

async function call(path, { method = 'GET', body, expect } = {}) {
  const res = await fetch(BASE + path, {
    method, redirect: 'manual',
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.get('set-cookie');
  if (set?.startsWith('session=')) cookie = set.split(';')[0];
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  if (expect && res.status !== expect) throw new Error(`${method} ${path} → ${res.status} (esperaba ${expect}): ${text.slice(0, 300)}`);
  return { status: res.status, data, headers: res.headers };
}

const ok = (msg) => console.log(`  ✔ ${msg}`);

// JPEG mínimo válido de 1x1 píxel
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

const run = async () => {
  console.log(`Probando ${BASE}`);
  const h = await call('/healthz', { expect: 200 }); ok(`salud: ${JSON.stringify(h.data)}`);
  await call('/', { expect: 200 }); ok('página principal');
  if (READONLY) {
    await call('/api/stats', { expect: 401 }); ok('cifras del mercado protegidas (solo administradores)');
    const c = await call('/api/listings', { expect: 200 }); ok(`catálogo: ${c.data.listings.length} cartas`);
    const sets = await call('/api/listings/sets', { expect: 200 }); ok(`expansiones con cartas: ${sets.data.sets.length}`);
    const fc = await call('/api/listings/facets', { expect: 200 });
    ok(`opciones de filtro: ${fc.data.sets.length} expansiones, ${fc.data.sellers.length} vendedores, ${fc.data.conditions.length} estados`);
    await call('/api/listings?min_price=0&max_price=999999&photos=1&condition=NM', { expect: 200 }); ok('filtros de precio, fotos y estado responden');
    await call('/api/auth/me', { expect: 200 }); ok('sesión (anónima)');
    await call('/api/listings/mine', { expect: 401 }); ok('rutas privadas protegidas');
    await call('/api/admin/overview', { expect: 401 }); ok('administración protegida');
    await call('/api/decks', { expect: 401 }); ok('decks protegidos');
    await call('/api/my-matches', { expect: 401 }); ok('registro de partidas protegido');
    const tl = await call('/api/tournaments', { expect: 200 }); ok(`torneos: ${tl.data.tournaments.length}`);
    await call('/api/tournaments/me', { expect: 401 }); ok('panel de torneos protegido');
    const lg = await call('/api/league', { expect: 200 });
    if (!lg.data.league?.status || lg.data.entries) throw new Error('la liga no debe exponer las inscripciones al público');
    ok(`liga: ${lg.data.league.status}, ${lg.data.league.spots_taken}/${lg.data.league.capacity} lugares`);
    await call('/api/league/entry', { method: 'POST', expect: 401, body: {} });
    await call('/api/league/settings', { method: 'PUT', expect: 401, body: {} });
    await call('/api/league/proof/1', { expect: 401 }); ok('inscripción, comprobantes y panel de la liga protegidos');
    const wl = await call('/api/wants', { expect: 200 });
    if (wl.data.wants.some(w => 'contact' in w)) throw new Error('Busco no debe mostrar teléfonos sin sesión');
    await call('/api/wants?mine=1', { expect: 401 });
    await call('/api/wants', { method: 'POST', expect: 401, body: {} }); ok(`busco: ${wl.data.wants.length} cartas buscadas, contactos y publicación protegidos`);
    await call('/api/listings?game=magic', { expect: 200 }); ok('catálogo de Magic responde');
    console.log('\nTodo OK (solo lectura).');
    return;
  }

  const u = `smoke_${Date.now().toString(36)}`;
  const profile = { first_name: 'Prueba', last_name: 'Automática Pérez', location: 'Ciudad de Prueba', contact: '+52 55 1234 5678' };
  await call('/api/auth/register', { method: 'POST', expect: 400,
    body: { username: u, email: `${u}@example.test`, password: 'smoketest123', ...profile, last_name: '' } });
  ok('registro sin apellidos rechazado');
  await call('/api/auth/register', { method: 'POST', expect: 400,
    body: { username: u, email: `${u}@example.test`, password: 'smoketest123', ...profile, location: '', contact: 'insta' } });
  ok('registro sin zona ni teléfono rechazado');
  const reg = await call('/api/auth/register', { method: 'POST', expect: 201,
    body: { username: u, email: `${u}@example.test`, password: 'smoketest123', ...profile } });
  const ru = reg.data.user;
  if (ru.contact !== '+525512345678') throw new Error(`teléfono no normalizado: ${ru.contact}`);
  if (ru.first_name !== 'Prueba' || ru.last_name !== 'Automática Pérez' || ru.display_name !== 'Prueba Automática Pérez')
    throw new Error(`nombre mal guardado: ${JSON.stringify(ru)}`);
  ok(`registro de ${u}: ${ru.first_name} | ${ru.last_name} | tel ${ru.contact}`);
  await call('/api/auth/me', { method: 'PUT', expect: 400, body: { ...profile, contact: '' } });
  ok('perfil sin teléfono rechazado');
  await call('/api/auth/register', { method: 'POST', expect: 409,
    body: { username: u, email: `${u}@example.test`, password: 'smoketest123', ...profile } });
  ok('usuario duplicado rechazado');
  if (ru.is_admin) throw new Error('una cuenta nueva no debe ser administradora');
  await call('/api/admin/overview', { expect: 403 });
  ok('panel de administración cerrado para usuarios normales');

  // Fotos obligatorias solo si la carta vale más de US$2.50 (aquí, por el precio del vendedor en MXN)
  await call('/api/listings', { method: 'POST', expect: 400, body: { game: 'pokemon', card_name: 'X', price: 500 } });
  ok('carta de $500 MXN sin foto rechazada');
  const cheap = await call('/api/listings', { method: 'POST', expect: 201, body: { game: 'pokemon', card_name: 'Carta común de prueba', price: 10 } });
  if (cheap.data.listing.photos.length !== 0) throw new Error('la carta barata no debería tener fotos');
  await call(`/api/listings/${cheap.data.listing.id}`, { method: 'PUT', expect: 400, body: { ...cheap.data.listing, price: 500, keep_photos: [], new_photos: [] } });
  await call(`/api/listings/${cheap.data.listing.id}`, { method: 'DELETE', expect: 200 });
  ok('carta de $10 MXN sin foto aceptada; subirle el precio a $500 sin foto, rechazado');

  // Accesorios: categoría obligatoria, juego "any" (universal), no se mezclan con el catálogo de cartas
  await call('/api/listings', { method: 'POST', expect: 400, body: { kind: 'accessory', card_name: 'Micas', game: 'any', price: 20 } });
  const acc = await call('/api/listings', { method: 'POST', expect: 201, body: {
    kind: 'accessory', category: 'sleeves', card_name: `Micas de prueba ${u}`, set_name: 'Dragon Shield', game: 'any', condition: 'NEW', price: 20, quantity: 3 } });
  const a = acc.data.listing;
  if (a.kind !== 'accessory' || a.category !== 'sleeves' || a.game !== 'any') throw new Error(`accesorio mal guardado: ${JSON.stringify(a)}`);
  const accList = await call('/api/listings?kind=accessory&game=pokemon&category=sleeves', { expect: 200 });
  if (!accList.data.listings.some(x => String(x.id) === String(a.id))) throw new Error('el accesorio universal no aparece al filtrar por Pokémon');
  const cardsOnly = await call('/api/listings', { expect: 200 });
  if (cardsOnly.data.listings.some(x => String(x.id) === String(a.id))) throw new Error('un accesorio apareció en el catálogo de cartas');
  await call(`/api/listings/${a.id}`, { method: 'PUT', expect: 200, body: { ...a, price: 25, keep_photos: [], new_photos: [] } });
  await call(`/api/listings/${a.id}`, { method: 'DELETE', expect: 200 });
  ok('accesorio publicado, filtrado (universal incluido en Pokémon), editado y borrado; no aparece entre las cartas');

  const lookup = await call('/api/lookup?game=yugioh&q=Dark%20Magician');
  const ref = lookup.status === 200 ? lookup.data.results[0] : null;
  ok(ref ? `búsqueda: ${ref.card_name} ${ref.card_code} ~ $${ref.market_price}` : `búsqueda externa no disponible (${lookup.status}), sigo sin referencia`);

  const created = await call('/api/listings', { method: 'POST', expect: 201, body: {
    game: 'yugioh', card_name: ref?.card_name || 'Dark Magician', set_name: ref?.set_name, card_code: ref?.card_code,
    rarity: ref?.rarity, ref_id: ref?.ref_id || '', price: 12.5, quantity: 1, new_photos: [JPEG, JPEG],
  } });
  const l = created.data.listing;
  ok(`carta publicada id=${l.id}, fotos=${l.photos.length}, imagen oficial=${l.image_url || '—'}`);
  if (l.market_price_usd) {
    if (!l.market_price_mxn || !l.fx) throw new Error('falta la conversión del precio de mercado a MXN');
    ok(`precio de mercado: US$${l.market_price_usd} → $${l.market_price_mxn} MXN (tipo de cambio ${l.fx.rate}, ${l.fx.source})`);
  }

  const photo = await call(l.photos[0].url);
  if (![200, 302].includes(photo.status)) throw new Error(`foto → ${photo.status}`);
  ok(`foto accesible (${photo.status}${photo.status === 302 ? ' → S3 firmado' : ''})`);

  const list = await call('/api/listings?game=yugioh', { expect: 200 });
  if (!list.data.listings.some(x => String(x.id) === String(l.id))) throw new Error('la carta no aparece en el catálogo');
  ok(`aparece en el catálogo (${list.data.listings.length} cartas Yu-Gi-Oh!)`);

  const upd = await call(`/api/listings/${l.id}`, { method: 'PUT', expect: 200,
    body: { ...l, price: 10, keep_photos: [l.photos[0].id], new_photos: [] } });
  ok(`editada: precio=${upd.data.listing.price}, fotos=${upd.data.listing.photos.length}`);
  await call(`/api/listings/${l.id}`, { method: 'PUT', expect: 400, body: { ...l, price: 500, keep_photos: [], new_photos: [] } });
  ok('quitar todas las fotos de una carta de más de US$2.50 rechazado');

  await call(`/api/listings/${l.id}/status`, { method: 'PATCH', expect: 200, body: { status: 'sold' } });
  ok('marcada como vendida');
  const mine = await call('/api/listings/mine', { expect: 200 });
  ok(`mis cartas: ${mine.data.listings.length}`);
  const prof = await call(`/api/users/${u}`, { expect: 200 });
  ok(`perfil público (${prof.data.listings.length} disponibles)`);
  await call('/api/stats', { expect: 403 });
  ok('un usuario normal no puede ver las cifras del mercado');

  await call(`/api/listings/${l.id}`, { method: 'DELETE', expect: 200 });
  ok('carta borrada (y sus fotos)');

  // ---------- Torneos: ID de jugador, inscripción, ronda, resultado y racha ----------
  const pid = () => String(Date.now()).slice(-7) + Math.floor(Math.random() * 90 + 10);
  const tour = await call('/api/tournaments', { method: 'POST', expect: 201,
    body: { name: `Torneo de prueba ${u}`, location: 'Ciudad de Prueba', starts_at: '2030-01-01T18:00', rounds: '2' } });
  const t = tour.data.tournament;
  ok(`torneo creado id=${t.id}`);
  await call(`/api/tournaments/${t.id}/join`, { method: 'POST', expect: 400 });
  ok('inscripción sin ID de jugador rechazada');
  await call('/api/auth/me/pokemon-id', { method: 'PUT', expect: 400, body: { pokemon_id: '12ab' } });
  const myPid = pid();
  const linked = await call('/api/auth/me/pokemon-id', { method: 'PUT', expect: 200, body: { pokemon_id: myPid } });
  if (linked.data.user.pokemon_id !== myPid) throw new Error('el ID de jugador no se guardó');
  ok(`ID de jugador vinculado (${myPid}); ID inválido rechazado`);
  await call(`/api/tournaments/${t.id}/join`, { method: 'POST', expect: 200 });
  const host = cookie;

  // Segundo jugador (rival)
  cookie = '';
  const u2 = `${u}_b`;
  await call('/api/auth/register', { method: 'POST', expect: 201,
    body: { username: u2, email: `${u2}@example.test`, password: 'smoketest123', ...profile } });
  await call('/api/auth/me/pokemon-id', { method: 'PUT', expect: 409, body: { pokemon_id: myPid } });
  ok('ID de jugador duplicado rechazado');
  const rivalPid = pid();
  await call('/api/auth/me/pokemon-id', { method: 'PUT', expect: 200, body: { pokemon_id: rivalPid } });
  await call(`/api/tournaments/${t.id}/join`, { method: 'POST', expect: 200 });
  await call(`/api/tournaments/${t.id}/rounds`, { method: 'POST', expect: 403 });
  const rival = cookie;
  ok(`${u2} inscrito; no organizador no puede generar rondas`);

  cookie = host;
  await call(`/api/tournaments/${t.id}/rounds`, { method: 'POST', expect: 201 });
  const r1 = (await call(`/api/tournaments/${t.id}`, { expect: 200 })).data;
  const m = r1.rounds[0].matches[0];
  if (!r1.me.match?.opponent || r1.me.match.opponent.username !== u2) throw new Error(`rival incorrecto: ${JSON.stringify(r1.me)}`);
  if (!r1.players.every(p => p.pokemon_id)) throw new Error('el organizador debería ver los ID de jugador');
  ok(`ronda 1: mesa ${m.table_no}, rival ${r1.me.match.opponent.username}`);
  await call(`/api/tournaments/${t.id}/rounds`, { method: 'POST', expect: 400 });
  ok('siguiente ronda sin resultados rechazada');
  const iWin = m.player1.username === u ? 'p1' : 'p2';
  await call(`/api/tournaments/${t.id}/matches/1/${m.table_no}`, { method: 'PUT', expect: 200, body: { result: iWin } });
  const meT = (await call('/api/tournaments/me', { expect: 200 })).data;
  if (meT.overall.wins !== 1 || meT.overall.current?.type !== 'W') throw new Error(`racha incorrecta: ${JSON.stringify(meT.overall)}`);
  ok(`resultado capturado; récord ${meT.overall.wins}-${meT.overall.losses}-${meT.overall.ties}, racha ${meT.overall.current.count}V`);

  cookie = rival;
  const pub = (await call(`/api/tournaments/${t.id}`, { expect: 200 })).data;
  if (pub.players.some(p => 'pokemon_id' in p)) throw new Error('un jugador no debería ver los ID de los demás');
  if (pub.me.losses !== 1 || pub.me.current?.type !== 'L') throw new Error(`récord del rival incorrecto: ${JSON.stringify(pub.me)}`);
  ok('el rival ve su derrota y no ve los ID de jugador');
  await call('/api/auth/logout', { method: 'POST', expect: 200 });

  cookie = host;
  await call(`/api/tournaments/${t.id}/finish`, { method: 'POST', expect: 200 });
  const list2 = await call('/api/tournaments', { expect: 200 });
  if (list2.data.tournaments.find(x => String(x.id) === String(t.id))?.status !== 'finished') throw new Error('el torneo no quedó terminado');
  ok('torneo finalizado');

  // Torneo de Yu-Gi-Oh! (reglas KTS): el organizador agrega jugadores registrados con su CARD GAME ID
  const cgid = () => String(Date.now()).slice(-10).padStart(10, '1');
  await call('/api/auth/me/konami-id', { method: 'PUT', expect: 200, body: { konami_id: cgid() } });
  const y = (await call('/api/tournaments', { method: 'POST', expect: 201, body: { name: 'Prueba KTS', game: 'yugioh', starts_at: '2026-12-01T18:00',
    config: { open_registration: false, require_id: true } } })).data.tournament;
  await call(`/api/tournaments/${y.id}/players`, { method: 'POST', expect: 201, body: { username: u } });
  await call(`/api/tournaments/${y.id}/players`, { method: 'POST', expect: 400, body: { username: u2 } });   // sin CARD GAME ID
  await call(`/api/tournaments/${y.id}`, { method: 'PUT', expect: 200, body: { config: { require_id: false } } });
  await call(`/api/tournaments/${y.id}/players`, { method: 'POST', expect: 201, body: { username: u2 } });
  await call(`/api/tournaments/${y.id}/rounds`, { method: 'POST', expect: 201 });
  const yd = (await call(`/api/tournaments/${y.id}`, { expect: 200 })).data;
  const ym = yd.rounds[0].matches[0];
  await call(`/api/tournaments/${y.id}/matches/1/${ym.table_no}`, { method: 'PUT', expect: 400, body: { result: 'tie' } });
  await call(`/api/tournaments/${y.id}/matches/1/${ym.table_no}`, { method: 'PUT', expect: 200, body: { result: 'p1' } });
  const ys = (await call(`/api/tournaments/${y.id}`, { expect: 200 })).data;
  if (ys.rules.game !== 'yugioh' || !/^\d{11}$/.test(ys.standings[0].kts || '')) throw new Error(`clasificación KTS incorrecta: ${JSON.stringify(ys.standings[0])}`);
  await call(`/api/tournaments/${y.id}/rounds/current`, { method: 'DELETE', expect: 200 });
  await call(`/api/tournaments/${y.id}`, { method: 'DELETE', expect: 200 });
  ok(`torneo Yu-Gi-Oh!: jugadores agregados por el organizador, sin empates, número KTS ${ys.standings[0].kts}, ronda deshecha y borrado`);

  // ---------- Importar un TDF de TOM (datos ficticios): ronda 1 terminada, ronda 2 emparejada ----------
  const ghost = '7' + String(Date.now()).slice(-6);
  const pl = (id, f, l) => `<player userid="${id}"><firstname>${f}</firstname><lastname>${l}</lastname><birthdate>01/01/2000</birthdate></player>`;
  const mt = (o, a, b, n) => `<match outcome="${o}"><player1 userid="${a}"/>${b ? `<player2 userid="${b}"/>` : ''}<tablenumber>${n}</tablenumber></match>`;
  const tdf = `<?xml version="1.0" encoding="UTF-8"?>
<tournament type="3" stage="5" version="1.86" gametype="TRADING_CARD_GAME" mode="TCG1DAY">
  <data><name>Copa TDF ${u}</name><id>T-${u}</id><city>Ciudad de Prueba</city><state>Prueba</state>
    <organizer popid="9999999" name="organizador de prueba"/><startdate>01/02/2030</startdate></data>
  <players>${pl(myPid, 'PRUEBA', 'UNO')}${pl(rivalPid, 'PRUEBA', 'DOS')}${pl(ghost, 'SIN', 'CUENTA')}</players>
  <pods><pod category="2" stage="1">
    <subgroups><subgroup number="1"><players><player userid="${myPid}"/><player userid="${rivalPid}"/><player userid="${ghost}"/></players></subgroup></subgroups>
    <rounds>
      <round number="1" type="3" stage="6"><matches>${mt(1, myPid, rivalPid, 1)}${mt(5, ghost, null, 2)}</matches></round>
      <round number="2" type="3" stage="6"><matches>${mt(0, ghost, myPid, 1)}${mt(5, rivalPid, null, 2)}</matches></round>
    </rounds>
  </pod></pods>
  <standings><pod category="2" type="finished"></pod></standings>
</tournament>`;
  await call('/api/tournaments/import-tdf', { method: 'POST', expect: 400, body: { tdf: '<nada/>' } });
  const imp = await call('/api/tournaments/import-tdf', { method: 'POST', expect: 201, body: { tdf } });
  const again = await call('/api/tournaments/import-tdf', { method: 'POST', expect: 200, body: { tdf } });
  if (!again.data.updated || String(again.data.tournament.id) !== String(imp.data.tournament.id)) throw new Error('re-importar debería actualizar');
  ok(`TDF importado id=${imp.data.tournament.id}; re-importar actualiza; archivo inválido rechazado`);
  const meTdf = (await call('/api/tournaments/me', { expect: 200 })).data;
  const live = meTdf.active.find(a => String(a.tournament.id) === String(imp.data.tournament.id));
  if (!live || live.round !== 2 || live.table_no !== 1 || live.opponent?.display_name !== 'Sin C.')
    throw new Error(`partida en curso del TDF incorrecta: ${JSON.stringify(live)}`);
  if (!meTdf.history.some(h => h.source === 'tdf' && h.wins === 1)) throw new Error('el TDF no aparece en el historial');
  ok(`TDF en vivo: ronda ${live.round}, mesa ${live.table_no} contra ${live.opponent.display_name}; aparece en el historial`);
  cookie = '';
  const anon = JSON.stringify((await call(`/api/tournaments/${imp.data.tournament.id}`, { expect: 200 })).data);
  if ([myPid, rivalPid, ghost].some(x => anon.includes(x)) || anon.includes('01/01/2000') || anon.includes('birth')) throw new Error('el detalle público expone IDs o fechas de nacimiento');
  ok('el detalle público no expone IDs de jugador ni fechas de nacimiento');
  cookie = host;
  await call(`/api/tournaments/${imp.data.tournament.id}`, { method: 'DELETE', expect: 200 });
  ok('torneo importado quitado');

  // Decks: crear (privado), reglas, visibilidad pública y borrar
  const deck = (await call('/api/decks', { method: 'POST', expect: 201, body: { name: 'Prueba de humo', game: 'pokemon', cards: [
    { name: 'Pikachu', category: 'pokemon', qty: 5 }, { name: 'Basic Lightning Energy', category: 'energy', basic_energy: true, qty: 55 },
  ] } })).data.deck;
  if (deck.summary.total !== 60 || deck.summary.valid || !deck.summary.issues.some(i => i.includes('Pikachu')))
    throw new Error(`reglas de deck incorrectas: ${JSON.stringify(deck.summary)}`);
  const saveCookie = cookie; cookie = '';
  await call(`/api/decks/${deck.id}`, { expect: 404 });
  cookie = saveCookie;
  await call(`/api/decks/${deck.id}`, { method: 'PUT', expect: 200, body: { ...deck, is_public: true } });
  cookie = '';
  await call(`/api/decks/${deck.id}`, { expect: 200 });
  cookie = saveCookie;
  await call(`/api/decks/${deck.id}`, { method: 'DELETE', expect: 200 });
  ok('deck creado (60 cartas, avisa 5 copias), privado → público, y borrado');

  // Mis partidas: importar un log de Pokémon TCG Live (de ejemplo) y registrar una partida física
  const LOG = [
    'Setup', 'Ash won the coin toss.', 'Ash decided to go first.', 'Ash drew 7 cards for the opening hand.', '- 7 drawn cards.',
    '   • Pikachu, Pikachu, Basic Lightning Energy, Nest Ball, Iono, Switch, Ultra Ball', 'Gary drew 7 cards for the opening hand.',
    '- 7 drawn cards.', 'Ash played Pikachu to the Active Spot.', 'Gary played Eevee to the Active Spot.', '',
    "Ash's Turn", 'Ash drew a card.', 'Ash attached Basic Lightning Energy to Pikachu in the Active Spot.', 'Ash ended their turn.', '',
    "Gary's Turn", 'Gary drew a card.', "Gary's Eevee used Tackle on Ash’s Pikachu for 60 damage.", "Ash's Pikachu was Knocked Out!",
    'Gary took a Prize card.', 'Opponent took all of their Prize cards. Gary wins.',
  ].join('\n');
  const mOn = (await call('/api/my-matches', { method: 'POST', expect: 201, body: { source: 'online', log: LOG, my_deck: 'Pikachu', played_at: '2026-11-20' } })).data.match;
  if (mOn.result !== 'L' || mOn.went_first !== true || mOn.opp_name !== 'Gary' || mOn.turns !== 2) throw new Error(`log mal leído: ${JSON.stringify(mOn)}`);
  const mPh = (await call('/api/my-matches', { method: 'POST', expect: 201, body: { source: 'physical', format: 'bo3', my_deck: 'Pikachu', opp_deck: 'Eevee',
    games: [{ result: 'W', first: true }, { result: 'W', first: false }] } })).data.match;
  if (mPh.result !== 'W') throw new Error('Bo3 mal calculado');
  const myM = (await call('/api/my-matches', { expect: 200 })).data.matches;
  if (myM.length !== 2 || myM.some(x => x.log)) throw new Error('lista de partidas incorrecta');
  await call(`/api/my-matches/${mOn.id}`, { method: 'DELETE', expect: 200 });
  await call(`/api/my-matches/${mPh.id}`, { method: 'DELETE', expect: 200 });
  ok('partida online desde log (derrota, fue 1.º, 2 turnos) y física Bo3 2-0 registradas y borradas');
  // Busco: publicar una carta buscada, verla en la lista con contacto, marcarla conseguida y borrarla
  const wNew = (await call('/api/wants', { method: 'POST', expect: 201, body: { game: 'magic', card_name: 'Sol Ring', any_print: true, quantity: 2, max_price: 80 } })).data.want;
  if (wNew.status !== 'open' || !wNew.any_print || wNew.quantity !== 2) throw new Error('búsqueda mal guardada');
  await call('/api/wants', { method: 'POST', expect: 400, body: { game: 'tazos', card_name: 'Sol Ring' } });
  const wMine = (await call('/api/wants?mine=1', { expect: 200 })).data.wants;
  if (!wMine.some(w => w.id === wNew.id && 'contact' in w)) throw new Error('mi búsqueda no aparece');
  const wDone = (await call(`/api/wants/${wNew.id}`, { method: 'PUT', expect: 200, body: { status: 'found' } })).data.want;
  if (wDone.status !== 'found' || wDone.card_name !== 'Sol Ring') throw new Error('no se marcó como conseguida');
  await call(`/api/wants/${wNew.id}`, { method: 'DELETE', expect: 200 });
  ok('busco: carta buscada publicada, conseguida y borrada');

  // Liga: un usuario normal no administra ni ve comprobantes ajenos; sin datos de pago aún no hay inscripción
  await call('/api/league/settings', { method: 'PUT', expect: 403, body: { fee: 1 } });
  await call('/api/league/status', { method: 'POST', expect: 403, body: { status: 'closed' } });
  await call('/api/league/proof/999999', { expect: 403 });
  const lgu = await call('/api/league', { expect: 200 });
  if (lgu.data.entries || lgu.data.admin) throw new Error('un usuario normal no debe ver el panel de la liga');
  if (lgu.data.league.status === 'registration' && !lgu.data.league.payment_info) {
    await call('/api/league/entry', { method: 'POST', expect: 400, body: { decks: [{ name: 'Uno' }, { name: 'Dos' }, { name: 'Tres' }], proof: JPEG } });
  }
  await call('/api/league/entry', { method: 'POST', expect: 400, body: { decks: [{ name: 'Uno' }, { name: 'uno' }, { name: 'Tres' }], proof: JPEG } });
  ok('liga: panel cerrado para usuarios normales y decks repetidos rechazados');
  await call('/api/auth/logout', { method: 'POST', expect: 200 });
  const me = await call('/api/auth/me', { expect: 200 });
  if (me.data.user) throw new Error('la sesión sigue activa tras cerrar sesión');
  ok('sesión cerrada');
  console.log(`\nTodo OK. (Quedan los usuarios de prueba "${u}" y "${u2}" sin cartas, y un torneo de prueba terminado.)`);
};

run().catch(err => { console.error('\n✘ FALLÓ:', err.message); process.exit(1); });
