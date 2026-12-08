// Base completa de cartas de Yu-Gi-Oh! e imágenes propias.
//
// Imágenes: /img/ygo/<small|full|art>/<id>.jpg. La primera vez se bajan de YGOPRODeck y se guardan en el almacenamiento
// (S3 en AWS); después se sirven desde ahí con caché de un año (CloudFront también las guarda: todo /img/* se cachea).
// YGOPRODeck pide no enlazar sus imágenes directamente y limita a 20 peticiones por segundo.
//
// Base de datos: todas las cartas (inglés + nombre en español) en un índice compacto sin texto, guardado como archivo.
// Se arma por páginas (num/offset) en varias llamadas para no pasar del tiempo límite de la función, y solo se rehace
// cuando cambia la versión de la base de YGOPRODeck (checkDBVer.php).
const API = 'https://db.ygoprodeck.com/api/v7';
const IMG_DIR = { small: 'cards_small', full: 'cards', art: 'cards_cropped', set: 'sets' };
// Nombre de archivo válido para cada tipo: cartas por passcode, sets (imagen del producto) por su código
const IMG_ID = kind => (kind === 'set' ? /^([A-Z0-9]{2,10})\.jpg$/ : /^(\d{1,10})\.jpg$/);
const UA = { 'User-Agent': 'MacaiTCG/1.0 (+catalogo de cartas)' };
const DB_KEY = 'ygo/db-v1.json', BUILD_KEY = 'ygo/db-build-v1.json';
const PAGE = 2500;

const kindOf = c => (/fusion|synchro|xyz|link/i.test(c.frameType || '') ? 'extra' : /spell/i.test(c.frameType || '') ? 'spell'
  : /trap/i.test(c.frameType || '') ? 'trap' : 'monster');
const compact = c => {
  const o = { id: c.id, n: c.name, t: c.type || '', f: String(c.frameType || '').replace(/_pendulum$/, ''), k: kindOf(c) };
  if (/pendulum/.test(c.frameType || '')) o.pe = 1;
  if (c.race) o.r = c.race;
  if (c.attribute) o.a = c.attribute;
  if (c.level != null) o.l = c.level;
  if (c.linkval != null) o.lk = c.linkval;
  if (c.atk != null) o.atk = c.atk;
  if (c.def != null) o.def = c.def;
  if (c.scale != null) o.sc = c.scale;
  if (c.archetype) o.ar = c.archetype;
  const p = Math.min(...(c.card_prices || []).map(x => Number(x.tcgplayer_price)).filter(v => v > 0));
  if (Number.isFinite(p)) o.p = p;
  const sets = (c.card_sets || []).map(s => String(s.set_code || '').split('-')[0]).filter(Boolean);
  if (sets.length) o.s = [...new Set(sets)].slice(0, 12);
  return o;
};
export const normTxt = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

export function createYgoDb({ files, HttpError }) {
  const { getFile, putFile, getPrivateFile, putPrivateFile, fileExists } = files;
  let mem = null, memAt = 0, loading = null;

  // ---------- Imágenes ----------
  let active = 0; const queue = [];
  // Como mucho 5 descargas a la vez: YGOPRODeck permite 20 peticiones por segundo
  const slot = () => new Promise(r => { if (active < 5) { active++; r(); } else queue.push(r); });
  const release = () => { active--; const n = queue.shift(); if (n) { active++; n(); } };
  const inflight = new Map();
  // Copia en memoria de las imágenes más pedidas (arte de la tier list): así una instancia caliente no vuelve a leer S3
  const hot = new Map(); let hotBytes = 0;
  const remember = (key, buf) => {
    if (hot.has(key) || buf.length > 400e3) return buf;
    hot.set(key, buf); hotBytes += buf.length;
    while (hotBytes > 40e6) { const [k, v] = hot.entries().next().value; hot.delete(k); hotBytes -= v.length; }
    return buf;
  };
  async function image(kind, id) {
    const key = `ygo-img/${kind}/${id}.jpg`;
    if (hot.has(key)) { const b = hot.get(key); hot.delete(key); hot.set(key, b); return b; }
    const hit = await getFile(key) || (kind === 'small' ? await getFile(`ref/ygo-small-${id}.jpg`) : null);   // copia que ya guardaba el metajuego
    if (hit) return remember(key, hit);
    if (inflight.has(key)) return inflight.get(key);
    const job = (async () => {
      await slot();
      try {
        const r = await fetch(`https://images.ygoprodeck.com/images/${IMG_DIR[kind]}/${id}.jpg`, { headers: UA, signal: AbortSignal.timeout(10000) });
        const type = r.headers.get('content-type') || '';
        // 404: la carta no tiene esa imagen. Otro error (límite de peticiones, caída): se puede reintentar
        if (r.status === 404 || r.status === 400) return null;
        if (!r.ok || !type.startsWith('image/')) throw new Error(`YGOPRODeck imagen ${r.status}`);
        const buf = Buffer.from(await r.arrayBuffer());
        if (!buf.length || buf.length > 3 * 1024 * 1024) return null;
        await putFile(key, buf, type.startsWith('image/png') ? 'image/png' : 'image/jpeg').catch(() => {});
        return remember(key, buf);
      } finally { release(); }
    })().finally(() => inflight.delete(key));
    inflight.set(key, job);
    return job;
  }

  // Deja guardadas de antemano las imágenes que se van a pedir (p. ej. el arte de cada arquetipo de la tier list),
  // para que ninguna visita espere a que se bajen de YGOPRODeck. Avanza hasta budgetMs; done = false si faltaron.
  const saved = new Set();   // imágenes que ya sabemos guardadas (para no revisarlas otra vez en cada llamada)
  async function prewarm(items, budgetMs = 20000) {
    const t0 = Date.now(), todo = [...new Set(items.map(([k, id]) => `${k}/${id}`))];
    let fetched = 0, stored = 0;
    const failed = [];
    // 10 a la vez para revisar lo que ya está guardado; las descargas siguen limitadas a 5 por image()
    await Promise.all(Array.from({ length: 10 }, async () => {
      while (todo.length && Date.now() - t0 < budgetMs) {
        const [kind, id] = todo.shift().split('/');
        if (!IMG_DIR[kind] || !IMG_ID(kind).test(`${id}.jpg`)) continue;
        const key = `ygo-img/${kind}/${id}.jpg`;
        if (saved.has(key) || (fileExists && await fileExists(key).catch(() => false))) { saved.add(key); stored++; continue; }
        if (await image(kind, id).catch(() => null)) { saved.add(key); fetched++; } else failed.push(`${kind}/${id}`);
      }
    }));
    return { fetched, stored, failed: failed.length, failed_ids: failed, left: todo.length, done: !todo.length };
  }

  // Todas las imágenes pequeñas de la base (para que la página de la base de datos no espere a YGOPRODeck).
  // Avanza por partes con un cursor guardado; al terminar, vuelve a pasar a los 7 días (solo baja las cartas nuevas).
  const WARM_KEY = 'ygo/img-warm-v1.json';
  async function prewarmAll(budgetMs = 20000) {
    const db = await load();
    if (!db) return { done: false, error: 'La base de cartas aún no está lista.' };
    const ids = db.cards.map(c => String(c.id));
    let cur = await getPrivateFile(WARM_KEY).then(b => (b ? JSON.parse(b.toString('utf8')) : null)).catch(() => null);
    if (!cur || (cur.i >= ids.length && Date.now() - Date.parse(cur.finished || 0) > 7 * 864e5)) cur = { i: 0, started: new Date().toISOString() };
    if (cur.i >= ids.length) return { done: true, cards: ids.length, position: cur.i };
    const chunk = ids.slice(cur.i, cur.i + 4000);
    const r = await prewarm(chunk.map(id => ['small', id]), budgetMs);
    cur.i += chunk.length - r.left;
    if (cur.i >= ids.length) cur.finished = new Date().toISOString();
    await putPrivateFile(WARM_KEY, Buffer.from(JSON.stringify(cur)), 'application/json').catch(() => {});
    return { done: cur.i >= ids.length, cards: ids.length, position: cur.i, fetched: r.fetched, stored: r.stored, failed: r.failed };
  }

  // Id de la carta según su nombre en la base completa (para listas que traen una id que YGOPRODeck no reconoce)
  async function idByName(name) {
    const db = await load().catch(() => null);
    const c = db?.byName?.get(String(name || '').toLowerCase());
    return c ? String(c.id) : null;
  }

  // ---------- Base de datos ----------
  async function load() {
    if (mem && Date.now() - memAt < 30 * 60e3) return mem;
    loading ??= (async () => {
      const buf = await getPrivateFile(DB_KEY).catch(() => null);
      if (buf) { mem = prepare(JSON.parse(buf.toString('utf8'))); memAt = Date.now(); }
      return mem;
    })().finally(() => { loading = null; });
    return loading;
  }
  function prepare(db) {
    for (const c of db.cards) c._q = normTxt(`${c.n} ${c.es || ''}`);
    db.byId = new Map(db.cards.map(c => [String(c.id), c]));
    db.byName = new Map(db.cards.map(c => [String(c.n).toLowerCase(), c]));
    return db;
  }
  const getJSON = async url => {
    const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`YGOPRODeck respondió ${r.status}`);
    return r.json();
  };
  // Un paso de la construcción. Devuelve el estado; llamar de nuevo hasta que done = true.
  let building = null;
  function refresh(opts) { building ??= refreshStep(opts).finally(() => { building = null; }); return building; }
  async function refreshStep({ budgetMs = 18000, force = false } = {}) {
    const t0 = Date.now();
    const ver = await getJSON(`${API}/checkDBVer.php`).then(r => String(r?.[0]?.database_version || '')).catch(() => '');
    const cur = await load();
    if (cur && cur.version === ver && ver && !force) return { done: true, unchanged: true, version: ver, cards: cur.cards.length };
    let b = await getPrivateFile(BUILD_KEY).then(x => (x ? JSON.parse(x.toString('utf8')) : null)).catch(() => null);
    if (!b || b.version !== ver) b = { version: ver, phase: 'en', offset: 0, cards: [], es: {} };
    while (Date.now() - t0 < budgetMs) {
      const lang = b.phase === 'es' ? '&language=es' : '';
      let page;
      try { page = await getJSON(`${API}/cardinfo.php?num=${PAGE}&offset=${b.offset}${lang}`); }
      catch (err) { if (b.phase === 'es' && /400/.test(err.message)) page = { data: [] }; else throw err; }
      const data = page.data || [];
      if (b.phase === 'en') b.cards.push(...data.map(compact));
      else for (const c of data) if (c.name) b.es[c.id] = c.name;
      const more = page.meta?.rows_remaining > 0 && data.length > 0;
      if (more) { b.offset = page.meta.next_page_offset ?? b.offset + data.length; continue; }
      if (b.phase === 'en') { b.phase = 'es'; b.offset = 0; continue; }
      // Terminado: se juntan los nombres en español y se guarda
      const cards = b.cards.map(c => (b.es[c.id] && b.es[c.id] !== c.n ? { ...c, es: b.es[c.id] } : c));
      const db = { version: ver, updated_at: new Date().toISOString(), cards };
      await putPrivateFile(DB_KEY, Buffer.from(JSON.stringify(db)), 'application/json');
      await putPrivateFile(BUILD_KEY, Buffer.from('null'), 'application/json').catch(() => {});
      mem = prepare(db); memAt = Date.now();
      return { done: true, version: ver, cards: cards.length };
    }
    await putPrivateFile(BUILD_KEY, Buffer.from(JSON.stringify(b)), 'application/json');
    return { done: false, phase: b.phase, offset: b.offset, cards: b.cards.length };
  }

  const imgOf = c => `/img/ygo/small/${c.id}.jpg`;
  const out = (c, banMap) => ({ id: String(c.id), name: c.n, name_es: c.es || null, type: c.t, frame: c.f, pendulum: !!c.pe, kind: c.k, race: c.r || null,
    attribute: c.a || null, level: c.l ?? null, linkval: c.lk ?? null, atk: c.atk ?? null, def: c.def ?? null, scale: c.sc ?? null, archetype: c.ar || null,
    price_usd: c.p ?? null, limit: banMap?.[String(c.id)] ?? 3, image_small: imgOf(c) });

  // Búsqueda por nombre (inglés o español): primero los que empiezan con el texto
  async function searchNames(q, limit = 12) {
    const db = await load();
    if (!db) return null;
    const nq = normTxt(q);
    if (nq.length < 2) return [];
    const hits = [];
    for (const c of db.cards) {
      const i = c._q.indexOf(nq);
      if (i >= 0) hits.push([i === 0 ? 0 : c._q[i - 1] === ' ' ? 1 : 2, c.n.length, c]);
    }
    return hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, limit).map(([, , c]) => c);
  }

  function mount(app, { banMap }) {
    // Imágenes propias
    // Respaldo para los sets sin imagen del producto en YGOPRODeck: el arte de una carta del set
    // (la de más ATK entre los monstruos; si no hay, la primera). 404 si ninguna carta de la base es de ese set.
    app.get('/img/ygo/setart/:file', async (req, res) => {
      const m = /^([A-Z0-9]{2,10})\.jpg$/.exec(req.params.file);
      const db = m && await load().catch(() => null);
      const inSet = db ? db.cards.filter(c => (c.s || []).includes(m[1])) : [];
      if (!inSet.length) { res.set('Cache-Control', 'public, max-age=3600'); return res.status(404).end(); }
      const pick = inSet.reduce((a, c) => ((c.atk ?? -1) > (a.atk ?? -1) ? c : a), inSet[0]);
      res.set('Cache-Control', 'public, max-age=86400');
      res.redirect(302, `/img/ygo/art/${pick.id}.jpg`);
    });

    app.get('/img/ygo/:kind/:file', async (req, res) => {
      const kind = req.params.kind, m = IMG_DIR[kind] && IMG_ID(kind).exec(req.params.file);
      if (!m) return res.status(404).end();
      let transient = false;
      const buf = await image(kind, m[1]).catch(() => { transient = true; return null; });
      // Falla pasajera (YGOPRODeck lento o saturado): sin caché, para que el navegador pueda reintentar enseguida
      if (!buf && transient) { res.set('Cache-Control', 'no-store'); return res.status(503).end(); }
      if (!buf) { res.set('Cache-Control', 'public, max-age=300'); return res.status(404).end(); }
      res.set({ 'Content-Type': buf[0] === 0x89 ? 'image/png' : 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
      res.send(buf);
    });

    // Base de datos con filtros
    app.get('/api/ygo/db', async (req, res) => {
      const db = await load();
      if (!db) {
        refresh().catch(() => {});   // se empieza a armar; la página pide reintentar
        return res.status(503).json({ error: 'Estamos preparando la base de cartas. Intenta de nuevo en un minuto.' });
      }
      const Q = req.query, bans = await banMap().catch(() => ({}));
      const nq = normTxt(Q.q);
      const num = v => (v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
      const [atkMin, atkMax, defMin, defMax, lvMin, lvMax] = ['atk_min', 'atk_max', 'def_min', 'def_max', 'lv_min', 'lv_max'].map(k => num(Q[k]));
      // Cada filtro acepta varias opciones separadas por coma (se cumple si coincide con cualquiera)
      const many = k => String(Q[k] || '').split(',').map(v => v.trim()).filter(Boolean).slice(0, 30);
      const kinds = many('kind'), frames = many('frame'), attrs = many('attr'), races = many('race'), icons = many('icon');
      const abil = many('ab').filter(a => ['Tuner', 'Flip', 'Gemini', 'Spirit', 'Toon', 'Union'].includes(a));
      const lvs = many('lv').map(Number), lks = many('lk').map(Number), scs = many('sc').map(Number), banF = many('ban');
      const isST = c => c.k === 'spell' || c.k === 'trap';
      let list = db.cards.filter(c => (!nq || c._q.includes(nq))
        && (!kinds.length || kinds.includes(c.k))
        && (!frames.length || frames.some(f => (f === 'pendulum' ? c.pe : c.f === f)))
        && (!attrs.length || attrs.includes(c.a)) && (!races.length || (!isST(c) && races.includes(c.r)))
        && (!icons.length || (isST(c) && icons.some(i => (i === 'Normal' ? c.r === 'Normal' : c.r === i))))
        && (!abil.length || abil.some(a => c.t.includes(a)))
        && (!Q.arch || c.ar === Q.arch) && (!Q.set || (c.s || []).includes(String(Q.set).toUpperCase()))
        && (Q.pend !== '1' || c.pe)
        && (!lvs.length || (c.l != null && c.f !== 'link' && lvs.includes(c.l)))
        && (!lks.length || (c.lk != null && lks.includes(c.lk)))
        && (!scs.length || (c.sc != null && scs.includes(c.sc)))
        && (atkMin == null || (c.atk ?? -1) >= atkMin) && (atkMax == null || (c.atk != null && c.atk <= atkMax))
        && (defMin == null || (c.def ?? -1) >= defMin) && (defMax == null || (c.def != null && c.f !== 'link' && c.def <= defMax))
        && (lvMin == null || (c.l ?? c.lk ?? -1) >= lvMin) && (lvMax == null || ((c.l ?? c.lk) != null && (c.l ?? c.lk) <= lvMax))
        && (!banF.length || banF.some(b => (b === 'any' ? (bans[String(c.id)] ?? 3) < 3 : (bans[String(c.id)] ?? 3) === Number(b)))));
      const sorts = {
        name: (a, b) => a.n.localeCompare(b.n), atk: (a, b) => (b.atk ?? -1) - (a.atk ?? -1), def: (a, b) => (b.def ?? -1) - (a.def ?? -1),
        level: (a, b) => (b.l ?? b.lk ?? -1) - (a.l ?? a.lk ?? -1), price: (a, b) => (b.p ?? -1) - (a.p ?? -1), new: (a, b) => b.id - a.id,
      };
      if (nq && !Q.sort) list.sort((a, b) => (a._q.startsWith(nq) ? 0 : 1) - (b._q.startsWith(nq) ? 0 : 1) || a.n.length - b.n.length);
      else list.sort(sorts[Q.sort] || sorts.name);
      const per = 60, page = Math.max(1, Math.min(500, Number(Q.page) || 1));
      res.set('Cache-Control', 'public, max-age=300');
      res.json({ total: list.length, page, pages: Math.ceil(list.length / per), version: db.version, updated_at: db.updated_at,
        cards: list.slice((page - 1) * per, page * per).map(c => out(c, bans)) });
    });
    // Opciones de los filtros (atributos, tipos, arquetipos)
    app.get('/api/ygo/db/facets', async (_req, res) => {
      const db = await load();
      if (!db) return res.status(503).json({ error: 'Estamos preparando la base de cartas.' });
      const count = f => { const m = new Map(); for (const c of db.cards) { const v = f(c); if (v) m.set(v, (m.get(v) || 0) + 1); } return [...m].sort((a, b) => a[0].localeCompare(b[0])).map(([v, n]) => ({ v, n })); };
      res.set('Cache-Control', 'public, max-age=3600');
      res.json({ cards: db.cards.length, updated_at: db.updated_at, attributes: count(c => c.a), races: count(c => c.r), frames: count(c => c.f),
        archetypes: count(c => c.ar) });
    });
  }
  return { mount, refresh, load, searchNames, out, image, prewarm, prewarmAll, idByName };
}
