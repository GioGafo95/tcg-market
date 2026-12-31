import express from 'express';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { repo, STORAGE, putFile, deleteFile, publicUrl, uploadsHandler, putPrivateFile, getPrivateFile, deletePrivateFile, getFile, fileExists } from './storage/index.js';
import { buildArchetypes } from './ygo-power.js';
import { createYgoDb } from './ygo-db.js';
import { createImages, sharpStatus } from './img-service.js';
import { refreshPrices } from './ygo-prices.js';
import { mountLeague } from './league-routes.js';
import { searchCards, getCardByRef, cacheRefImage, pokemonCardInfo, pokemonCardText, ygoResolve } from './cards.js';
import { getUsdMxn, toMxn } from './fx.js';
import { outcome, opponentOf, standings, pairRound, streaks, recommendedStructure, firstTopRound, nextTopRound, finalPlacement, RULESET } from './tournaments.js';
import { parseTdf, TdfError, shortName } from './tdf.js';
import { DECK_GAMES, SECTIONS, MAX_ENTRIES, MAX_QTY, deckSummary } from './public/deck-rules.js';
import { buildSnapshot, fetchOfficialList, fetchOnlineLists } from './meta.js';
import { buildYgoSnapshot, buildYgoTechsWide } from './ygo-meta.js';
import { buildOcgSnapshot } from './ygo-ocg.js';
import { mergeDeckIndex, deckFromIndex } from './deck-index.js';
import { buildBanHistory, riskList, comebackList } from './ygo-banhist.js';
import { buildable } from './ygo-buildable.js';
import { knownLists } from './deck-index.js';
import { buildReveals } from './ygo-reveals.js';
import { topCards } from './ygo-topcards.js';
import { placeNum } from './ygo-meta.js';
import { updateOfficialTechData, officialTechs, mergeTechs, deckKey } from './techs.js';
import { fetchUpcoming } from './upcoming.js';
import { parseLog } from './public/ptcgl-log.js';
import { parseDuelingbook, toLogText, gamesFor } from './public/ygo-log.js';
import { createYgo } from './ygo-routes.js';
import { fetchPkmSets, fetchPkmSet, pkmSetType } from './pkm-sets.js';
import { buildDecks as buildPokeDecks, deckDetail as pokeDeckDetail } from './pkm-power.js';
import { createUserData } from './user-routes.js';
import { computeElo } from './ranking.js';
import { createCommunity } from './community-routes.js';

const fxInfo = fx => (fx ? { rate: Math.round(fx.rate * 10000) / 10000, date: fx.date, source: fx.source } : null);

const app = express();
const PORT = process.env.PORT || 3000;
const SESSION_DAYS = 30;
const SECURE_COOKIES = process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production';

const GAMES = ['pokemon', 'yugioh', 'magic'];   // juegos del mercado (decks y torneos usan los suyos)
const CONDITIONS = ['NM', 'LP', 'MP', 'HP', 'DMG'];
// Accesorios: categoría, estado propio y juego (o 'any' si sirve para cualquiera)
const ACC_CATEGORIES = ['sleeves', 'deckbox', 'playmat', 'binder', 'toploader', 'dice', 'storage', 'other'];
const ACC_CONDITIONS = ['NEW', 'LIKE_NEW', 'USED'];
const ACC_GAMES = [...GAMES, 'any'];
const MAX_PHOTOS = 6;
const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

app.disable('x-powered-by');
// Las fotos llegan como data URLs dentro del JSON (el navegador las comprime antes de enviarlas)
app.use(express.json({ limit: '5mb' }));
// ---------- Archivos del front con caché ----------
// Cada despliegue tiene una versión (hash del contenido de public/). index.html carga los JS y el CSS desde
// /v/<versión>/…, así que el navegador y CloudFront los guardan un año sin preguntar; al cambiar algo cambia la
// ruta y se descarga lo nuevo. index.html nunca se guarda (no-cache, con ETag) para que siempre apunte a lo último.
function assetVersion(dir) {
  const h = createHash('sha1');
  const walk = (d) => {
    for (const f of readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = `${d}/${f.name}`;
      if (f.isDirectory()) walk(p);
      else { h.update(p); h.update(readFileSync(p)); }
    }
  };
  walk(dir);
  return h.digest('hex').slice(0, 12);
}
const ASSET_V = assetVersion('public');
// Los módulos se piden todos a la vez (modulepreload) en lugar de descubrirlos uno por uno
const FRONT_MODULES = readdirSync('public').filter(f => f.endsWith('.js') && !['app.js', 'sw.js'].includes(f));   // sw.js es el service worker, no un módulo
const INDEX_HTML = readFileSync('public/index.html', 'utf8')
  .replace('href="/styles.css"', `href="/v/${ASSET_V}/styles.css"`)
  .replace('<script type="module" src="/app.js"></script>',
    [...FRONT_MODULES.map(m => `<link rel="modulepreload" href="/v/${ASSET_V}/${m}">`),
     // Si el archivo principal no carga (red o un 429 momentáneo), se reintenta una vez en lugar de dejar la página en blanco
     `<script type="module" src="/v/${ASSET_V}/app.js" onerror="if(!sessionStorage.getItem('appRetry')){sessionStorage.setItem('appRetry','1');setTimeout(function(){location.reload()},1500)}"></script>`].join('\n  '));
app.get(['/', '/index.html'], (_req, res) => { res.set('Cache-Control', 'no-cache'); res.type('html').send(INDEX_HTML); });
// En local (SQLite) no se guarda nada: así los cambios a public/ se ven al recargar sin reiniciar
const staticForever = STORAGE === 'aws' ? express.static('public', { index: false, maxAge: '365d', immutable: true })
  : express.static('public', { index: false, setHeaders: res => res.setHeader('Cache-Control', 'no-cache') });
const staticShort = express.static('public', { index: false, maxAge: '5m' });
// Una versión vieja (pestaña abierta durante un despliegue) recibe lo actual, pero sin guardarlo para siempre
app.use('/v/:ver', (req, res, next) => (req.params.ver === ASSET_V ? staticForever : staticShort)(req, res, next));
// Imágenes del sitio: un día; JS/CSS pedidos sin versión: siempre se revalidan
app.use(express.static('public', { index: false, setHeaders: (res, path) => {
  res.setHeader('Cache-Control', /\.(png|webp|jpe?g|svg|ico|woff2?)$/.test(path) ? 'public, max-age=86400' : 'no-cache');
} }));
app.use('/uploads', uploadsHandler(express));
// Las imágenes de cartas de Yu-Gi-Oh! se sirven desde /img/ygo (copia propia), nunca directo de YGOPRODeck
const YGO_IMG_RE = /^https:\/\/images\.ygoprodeck\.com\/images\/(cards_small|cards_cropped|cards)\/(\d{1,10})\.jpg$/;
const YGO_IMG_KIND = { cards_small: 'small', cards_cropped: 'art', cards: 'full' };
const YGO_REF_RE = /^\/uploads\/ref\/ygo-small-(\d{1,10})\.jpg$/;   // copias que ya guardaba el metajuego
app.set('json replacer', (_k, v) => {
  if (typeof v !== 'string' || v.length > 80) return v;
  if (v.startsWith('https://images.ygoprodeck.com/')) { const m = YGO_IMG_RE.exec(v); return m ? `/img/ygo/${YGO_IMG_KIND[m[1]]}/${m[2]}.jpg` : v; }
  if (v.startsWith('/uploads/ref/ygo-small-')) { const m = YGO_REF_RE.exec(v); return m ? `/img/ygo/small/${m[1]}.jpg` : v; }
  return v;
});

app.get('/healthz', async (_req, res) => res.json({ ok: true, storage: STORAGE, arch: process.arch, images: await sharpStatus() }));

// ---------- Utilidades ----------

function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  const candidate = scryptSync(password, salt, 64);
  return timingSafeEqual(candidate, Buffer.from(hash, 'hex'));
}

function parseCookies(header = '') {
  return Object.fromEntries(
    header.split(';').map(p => p.trim()).filter(Boolean).map(p => {
      const i = p.indexOf('=');
      return [p.slice(0, i), decodeURIComponent(p.slice(i + 1))];
    })
  );
}

async function createSession(res, userId) {
  const token = randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  await repo.createSession(token, userId, expires.toISOString());
  res.cookie('session', token, { httpOnly: true, sameSite: 'lax', expires, secure: SECURE_COOKIES });
}

const publicUser = u => u && ({
  id: u.id, username: u.username, display_name: u.display_name,
  first_name: u.first_name || '', last_name: u.last_name || '',
  location: u.location, contact: u.contact, created_at: u.created_at,
});
// Datos que solo ve el propio usuario (incluye su ID de jugador Pokémon)
const meUser = u => u && ({ ...publicUser(u), pokemon_id: u.pokemon_id || '', konami_id: u.konami_id || '', is_admin: isAdmin(u) });
// Lo que ve un administrador de cada cuenta (nunca la contraseña)
const adminUser = u => u && ({ ...meUser(u), email: u.email, blocked: !!u.blocked });

const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const sameId = (a, b) => String(a) === String(b);
const isAdmin = u => u?.role === 'admin';

// Datos de perfil obligatorios: nombre, apellidos, zona y teléfono de contacto
const NAME_RE = /^\p{L}[\p{L}'. -]*\p{L}\.?$/u;
function validateProfile(body) {
  const clean = (v, max) => str(v, max).replace(/\s+/g, ' ');
  const first_name = clean(body.first_name, 40);
  const last_name = clean(body.last_name, 60);
  const location = clean(body.location, 80);
  const contact = str(body.contact, 30).replace(/[\s().-]/g, '');

  if (!NAME_RE.test(first_name)) throw new HttpError(400, 'Escribe tu nombre (solo letras, mínimo 2).');
  if (!NAME_RE.test(last_name)) throw new HttpError(400, 'Escribe tus apellidos (solo letras, mínimo 2).');
  if (location.length < 2) throw new HttpError(400, 'Indica tu ciudad o zona.');
  if (!/^\+?\d{8,15}$/.test(contact))
    throw new HttpError(400, 'Escribe un número de teléfono válido (8 a 15 dígitos, puede empezar con +).');
  return { first_name, last_name, display_name: `${first_name} ${last_name}`, location, contact };
}

// Decodifica, valida (por contenido real, no solo por la extensión) y guarda una foto
function decodePhoto(dataUrl) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(typeof dataUrl === 'string' ? dataUrl : '');
  if (!m) throw new HttpError(400, 'Las fotos deben ser JPG, PNG o WebP.');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > MAX_PHOTO_BYTES) throw new HttpError(400, 'Cada foto debe pesar menos de 4 MB.');
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng = buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isWebp = buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP';
  const type = isJpeg ? ['.jpg', 'image/jpeg'] : isPng ? ['.png', 'image/png'] : isWebp ? ['.webp', 'image/webp'] : null;
  if (!type) throw new HttpError(400, 'Una de las fotos no es una imagen válida.');
  const id = randomBytes(16).toString('hex');
  return { id, filename: id + type[0], buf, contentType: type[1] };
}

const photoKey = filename => `photos/${filename}`;

// Adjunta req.user si hay una sesión válida
app.use(async (req, _res, next) => {
  try {
    const token = parseCookies(req.headers.cookie).session;
    if (token && /^[a-f0-9]{64}$/.test(token)) {
      const user = await repo.getSessionUser(token);
      // Una cuenta suspendida pierde sus sesiones al instante
      if (user && !user.blocked) { req.user = user; req.sessionToken = token; }
    }
    next();
  } catch (err) { next(err); }
});

// Tipo de cambio USD→MXN para las respuestas de la API (en caché 6 h; nunca bloquea si falla)
app.use('/api', async (req, _res, next) => {
  req.fx = await getUsdMxn().catch(() => null);
  next();
});
app.get('/api/fx', (req, res) => res.json({
  base: 'USD', quote: 'MXN', fx: fxInfo(req.fx),
  // Regla de fotos obligatorias (el formulario la usa para avisar; el servidor la vuelve a aplicar al guardar)
  photos: { min_usd: PHOTO_MIN_USD, fallback_rate: FALLBACK_USD_MXN },
}));

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Debes iniciar sesión.' });
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Debes iniciar sesión.' });
  if (!isAdmin(req.user)) return res.status(403).json({ error: 'Solo los administradores pueden hacer esto.' });
  next();
}

// ---------- Autenticación ----------

app.post('/api/auth/register', async (req, res) => {
  const username = str(req.body.username, 30);
  const email = str(req.body.email, 120).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';

  if (!/^[a-zA-Z0-9_]{3,30}$/.test(username))
    throw new HttpError(400, 'El usuario debe tener 3-30 caracteres: letras, números o _.');
  const profile = validateProfile(req.body);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Correo electrónico no válido.');
  if (password.length < 8) throw new HttpError(400, 'La contraseña debe tener al menos 8 caracteres.');

  let user;
  try {
    user = await repo.createUser({ username, email, password_hash: hashPassword(password), ...profile });
  } catch (err) {
    if (err.code === 'DUPLICATE') throw new HttpError(409, 'Ese usuario o correo ya está registrado.');
    throw err;
  }
  await createSession(res, user.id);
  res.status(201).json({ user: meUser(user) });
});

app.post('/api/auth/login', async (req, res) => {
  const login = str(req.body.login, 120);
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const user = login ? await repo.findUserByLogin(login) : null;
  if (!user || !verifyPassword(password, user.password_hash))
    throw new HttpError(401, 'Usuario o contraseña incorrectos.');
  if (user.blocked) throw new HttpError(403, 'Tu cuenta está suspendida. Contacta a un administrador.');
  await createSession(res, user.id);
  res.json({ user: meUser(user) });
});

app.post('/api/auth/logout', async (req, res) => {
  if (req.sessionToken) await repo.deleteSession(req.sessionToken);
  res.clearCookie('session');
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => res.json({ user: meUser(req.user) || null }));

app.put('/api/auth/me', requireAuth, async (req, res) => {
  const user = await repo.updateUser(req.user.id, validateProfile(req.body));
  res.json({ user: meUser(user) });
});

// ---------- Búsqueda de cartas y precio estimado ----------

app.get('/api/lookup', requireAuth, async (req, res) => {
  const game = GAMES.includes(req.query.game) ? req.query.game : null;
  if (!game) throw new HttpError(400, 'Juego no válido.');
  try {
    const page = Math.min(Math.max(parseInt(req.query.page, 10) || 1, 1), 50);
    const source = ['pokemontcg', 'tcgdex', 'tcgdex-es', 'tcgdex-set'].includes(req.query.source) ? req.query.source : '';
    const { results, has_more, source: used = '' } = await searchCards(game, str(req.query.q, 100), page, source);
    res.json({
      results: results.map(r => ({ ...r, market_price_mxn: toMxn(r.market_price, req.fx) })),
      page, has_more, source: used,
      fx: fxInfo(req.fx),
    });
  } catch (err) {
    console.error('lookup:', err.message);
    throw new HttpError(502, 'No se pudo consultar la base de datos de cartas. Intenta de nuevo o rellena los datos a mano.');
  }
});

// ---------- Cartas en venta ----------

// Forma pública de una carta: fotos como URLs, portada y precio de mercado convertido a pesos.
// El precio del vendedor (price) se captura directamente en MXN; el de mercado se guarda en USD (TCGplayer).
function listingOut(l, fx) {
  if (!l) return l;
  const photos = (l.photos || []).map(p => ({ id: String(p.id), url: publicUrl(photoKey(p.filename)) }));
  return {
    ...l, currency: 'MXN', photos, photo_count: photos.length, cover_photo: photos[0]?.url || null,
    market_price_usd: l.market_price ?? null,
    market_price_mxn: toMxn(l.market_price, fx),
    fx: l.market_price ? fxInfo(fx) : null,
  };
}

function validateListing(body) {
  const kind = body.kind === 'accessory' ? 'accessory' : 'card';
  const game = str(body.game, 10);
  const card_name = str(body.card_name, 120);
  const price = Number(body.price);
  const quantity = body.quantity === undefined ? 1 : Number(body.quantity);

  if (!Number.isFinite(price) || price < 0) throw new HttpError(400, 'El precio no es válido.');
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 999) throw new HttpError(400, 'La cantidad no es válida.');

  // Accesorio: nombre, categoría, marca (en set_name), estado y para qué juego. Sin referencia ni precio de mercado.
  if (kind === 'accessory') {
    if (!card_name) throw new HttpError(400, 'Escribe el nombre del accesorio.');
    if (!ACC_GAMES.includes(game)) throw new HttpError(400, 'Indica para qué juego es el accesorio.');
    if (!ACC_CATEGORIES.includes(body.category)) throw new HttpError(400, 'Elige la categoría del accesorio.');
    return {
      kind, category: body.category, game, card_name,
      condition: ACC_CONDITIONS.includes(body.condition) ? body.condition : 'NEW',
      price: Math.round(price * 100) / 100, quantity,
      set_name: str(body.set_name, 120), card_code: '', rarity: '', language: '',
      notes: str(body.notes, 1000), ref_id: '',
    };
  }

  const condition = CONDITIONS.includes(body.condition) ? body.condition : 'NM';
  if (!GAMES.includes(game)) throw new HttpError(400, 'Elige un juego válido (Pokémon, Yu-Gi-Oh! o Magic).');
  if (!card_name) throw new HttpError(400, 'El nombre de la carta es obligatorio.');

  return {
    kind, category: '',
    game, card_name, condition,
    price: Math.round(price * 100) / 100, quantity,
    set_name: str(body.set_name, 120), card_code: str(body.card_code, 40),
    rarity: str(body.rarity, 60), language: str(body.language, 30) || 'Español',
    notes: str(body.notes, 1000), ref_id: str(body.ref_id, 80),
  };
}

// Obtiene en el servidor la imagen oficial y el precio de mercado de la carta elegida.
// Si la API externa falla, se conservan los valores anteriores (o se guarda sin estimación).
async function resolveReference(data, previous) {
  const empty = { image_url: '', market_price: null, market_source: '', market_updated: null };
  const keep = previous && previous.ref_id === data.ref_id && previous.game === data.game ? {
    image_url: previous.image_url, market_price: previous.market_price,
    market_source: previous.market_source, market_updated: previous.market_updated,
  } : empty;
  if (!data.ref_id) return empty;
  try {
    const card = await getCardByRef(data.game, data.ref_id);
    if (!card) return keep;
    const image_url = (await cacheRefImage(data.game, card.image_url).catch(() => '')) || keep.image_url;
    return {
      image_url,
      market_price: card.market_price,
      market_source: card.market_price ? card.market_source : '',
      market_updated: card.market_price ? new Date().toISOString() : null,
    };
  } catch (err) {
    console.error('reference:', err.message);
    return keep;
  }
}

async function storePhotos(dataUrls) {
  const decoded = dataUrls.map(decodePhoto); // valida todas antes de guardar ninguna
  await Promise.all(decoded.map(p => putFile(photoKey(p.filename), p.buf, p.contentType)));
  return decoded.map(({ id, filename }) => ({ id, filename }));
}

// Las publicaciones de cuentas suspendidas no aparecen en el catálogo público
const visible = listings => listings.filter(l => !l.seller_blocked);

// Catálogo público: todas las cartas en circulación
// kind=accessory → accesorios (por defecto, cartas). En accesorios, filtrar por un juego incluye los universales.
app.get('/api/listings', async (req, res) => {
  const kind = req.query.kind === 'accessory' ? 'accessory' : 'card';
  const game = (kind === 'accessory' ? ACC_GAMES : GAMES).includes(req.query.game) ? req.query.game : '';
  let listings = await repo.listListings({
    onlyAvailable: true, kind,
    game: kind === 'card' || game === 'any' ? game : '',
    category: kind === 'accessory' && ACC_CATEGORIES.includes(req.query.category) ? req.query.category : '',
    condition: CONDITIONS.includes(req.query.condition) ? req.query.condition : '',
    set: kind === 'card' ? str(req.query.set, 120) : '',
    q: str(req.query.q, 100), seller: str(req.query.seller, 30), sort: str(req.query.sort, 20),
  });
  if (kind === 'accessory' && GAMES.includes(game)) listings = listings.filter(l => l.game === game || l.game === 'any');
  // Filtros extra del catálogo: rango de precio (MXN) y solo publicaciones con fotos reales
  const num = v => (v === undefined || v === '' ? null : Number(v));
  const minP = num(req.query.min_price), maxP = num(req.query.max_price);
  if (Number.isFinite(minP)) listings = listings.filter(l => l.price >= minP);
  if (Number.isFinite(maxP)) listings = listings.filter(l => l.price <= maxP);
  if (req.query.photos === '1') listings = listings.filter(l => (l.photos || []).length > 0);
  res.json({ listings: visible(listings).map(l => listingOut(l, req.fx)) });
});

// Opciones para el panel de filtros del catálogo (según el juego elegido): expansiones, vendedores y estados
// con cuántas cartas hay de cada uno, y el rango de precios. Solo cuenta lo que está en venta.
app.get('/api/listings/facets', async (req, res) => {
  const game = GAMES.includes(req.query.game) ? req.query.game : '';
  const listings = visible(await repo.listListings({ onlyAvailable: true, game, kind: 'card' }));
  const tally = (key) => {
    const m = new Map();
    for (const l of listings) { const k = key(l); if (k) m.set(k, (m.get(k) || 0) + 1); }
    return m;
  };
  const byName = (a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });
  const sets = [...tally(l => (l.set_name || '').trim())].map(([name, count]) => ({ name, count })).sort(byName);
  const names = new Map(listings.map(l => [l.username, l.display_name || l.username]));
  const sellers = [...tally(l => l.username)].map(([username, count]) => ({ username, name: names.get(username), count })).sort(byName);
  const condCount = tally(l => l.condition);
  const conditions = CONDITIONS.filter(c => condCount.has(c)).map(code => ({ code, count: condCount.get(code) }));
  const prices = listings.map(l => l.price).filter(Number.isFinite);
  res.json({
    sets, sellers, conditions,
    price: prices.length ? { min: Math.floor(Math.min(...prices)), max: Math.ceil(Math.max(...prices)) } : null,
    with_photos: listings.filter(l => (l.photos || []).length).length,
  });
});

// Expansiones que tienen cartas en venta (para el filtro del catálogo), con cuántas publicaciones hay de cada una
app.get('/api/listings/sets', async (req, res) => {
  const game = GAMES.includes(req.query.game) ? req.query.game : '';
  const listings = await repo.listListings({ onlyAvailable: true, game, kind: 'card' });
  const counts = new Map();
  for (const l of visible(listings)) {
    const name = (l.set_name || '').trim();
    if (name) counts.set(name, (counts.get(name) || 0) + 1);
  }
  const sets = [...counts].map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
  res.json({ sets });
});

app.get('/api/listings/mine', requireAuth, async (req, res) => {
  const listings = await repo.listListings({ userId: req.user.id });
  res.json({ listings: listings.map(l => listingOut(l, req.fx)) });
});

app.get('/api/listings/:id', async (req, res) => {
  const l = await repo.getListing(str(req.params.id, 40));
  // La publicación de una cuenta suspendida solo la ven su dueño (no puede entrar) y los administradores
  if (!l || (l.seller_blocked && !isAdmin(req.user))) throw new HttpError(404, 'Carta no encontrada.');
  res.json({ listing: listingOut(l, req.fx) });
});

// Las fotos reales solo son obligatorias si la carta vale más de US$2.50: se toma el mayor entre el precio
// de mercado (consultado en el servidor) y el precio del vendedor convertido a dólares.
const PHOTO_MIN_USD = 2.5;
const FALLBACK_USD_MXN = 17; // si no hay tipo de cambio, uno bajo (exige foto antes, nunca después)
function photosRequired(marketUsd, priceMxn, fx) {
  const sellerUsd = priceMxn / (fx?.rate || FALLBACK_USD_MXN);
  return Math.max(Number(marketUsd) || 0, sellerUsd) > PHOTO_MIN_USD;
}
const photoRequiredMsg = kind => (kind === 'accessory'
  ? `Este accesorio vale más de US$${PHOTO_MIN_USD.toFixed(2)}: sube al menos una foto real.`
  : `Esta carta vale más de US$${PHOTO_MIN_USD.toFixed(2)}: sube al menos una foto real de tu carta.`);

app.post('/api/listings', requireAuth, async (req, res) => {
  const data = validateListing(req.body);
  const newPhotos = Array.isArray(req.body.new_photos) ? req.body.new_photos : [];
  if (newPhotos.length > MAX_PHOTOS) throw new HttpError(400, `Máximo ${MAX_PHOTOS} fotos por carta.`);

  const ref = await resolveReference(data);
  if (!newPhotos.length && photosRequired(ref.market_price, data.price, req.fx)) throw new HttpError(400, photoRequiredMsg(data.kind));
  const photos = await storePhotos(newPhotos);
  const listing = await repo.createListing(req.user.id, { ...data, ...ref }, photos);
  notifyWanters(listing, req.user).catch(err => console.error('avisos busco:', err.message));
  res.status(201).json({ listing: listingOut(listing, req.fx) });
});

// La publicación debe ser del usuario, salvo que sea administrador (puede editar, marcar y borrar cualquiera)
async function ownListing(req) {
  const l = await repo.getListing(str(req.params.id, 40));
  if (!l) throw new HttpError(404, 'Carta no encontrada.');
  if (!sameId(l.user_id, req.user.id) && !isAdmin(req.user)) throw new HttpError(403, 'Esta carta no es tuya.');
  return l;
}

app.put('/api/listings/:id', requireAuth, async (req, res) => {
  const existing = await ownListing(req);
  const data = validateListing(req.body);

  // Fotos: las que el vendedor conserva + las nuevas (al menos una si la carta vale más de US$2.50)
  const current = existing.photos || [];
  const keepIds = Array.isArray(req.body.keep_photos) ? req.body.keep_photos.map(String) : current.map(p => String(p.id));
  const kept = current.filter(p => keepIds.includes(String(p.id)));
  const removed = current.filter(p => !keepIds.includes(String(p.id)));
  const newPhotos = Array.isArray(req.body.new_photos) ? req.body.new_photos : [];
  if (kept.length + newPhotos.length > MAX_PHOTOS) throw new HttpError(400, `Máximo ${MAX_PHOTOS} fotos por carta.`);

  const ref = await resolveReference(data, existing);
  if (kept.length + newPhotos.length < 1 && photosRequired(ref.market_price, data.price, req.fx)) throw new HttpError(400, photoRequiredMsg(data.kind));
  const added = await storePhotos(newPhotos);
  const status = ['sold', 'available'].includes(req.body.status) ? req.body.status : existing.status;

  const listing = await repo.updateListing(existing.id, { ...data, ...ref, status }, [...kept, ...added]);
  // Si bajó de precio, avisar a quien la busca y ahora le alcanza
  if (status === 'available' && Number(data.price) < Number(existing.price)) notifyWanters(listing, req.user, Number(existing.price)).catch(() => {});
  await Promise.all(removed.map(p => deleteFile(photoKey(p.filename))));
  res.json({ listing: listingOut(listing, req.fx) });
});

app.patch('/api/listings/:id/status', requireAuth, async (req, res) => {
  const existing = await ownListing(req);
  const status = req.body.status === 'sold' ? 'sold' : 'available';
  await repo.setListingStatus(existing.id, status);
  res.json({ ok: true, status });
});

app.delete('/api/listings/:id', requireAuth, async (req, res) => {
  const existing = await ownListing(req);
  await repo.deleteListing(existing.id);
  await Promise.all((existing.photos || []).map(p => deleteFile(photoKey(p.filename))));
  res.json({ ok: true });
});

// ---------- ID de jugador Pokémon y torneos locales ----------

// ID de jugador de Play! Pokémon: solo dígitos. Vacío = desvincular.
// KONAMI CARD GAME ID (10 dígitos). Vacío = desvincular.
app.put('/api/auth/me/konami-id', requireAuth, async (req, res) => {
  const konamiId = str(req.body.konami_id, 20).replace(/\s+/g, '');
  if (konamiId && !/^\d{10}$/.test(konamiId)) throw new HttpError(400, 'El KONAMI CARD GAME ID tiene 10 dígitos.');
  try { res.json({ user: meUser(await repo.setKonamiId(req.user.id, konamiId)) }); }
  catch (err) { if (err.code === 'DUPLICATE') throw new HttpError(409, 'Ese CARD GAME ID ya está vinculado a otra cuenta.'); throw err; }
});

app.put('/api/auth/me/pokemon-id', requireAuth, async (req, res) => {
  const pokemonId = str(req.body.pokemon_id, 20).replace(/\s+/g, '');
  if (pokemonId && !/^\d{4,10}$/.test(pokemonId))
    throw new HttpError(400, 'El ID de jugador Pokémon debe tener de 4 a 10 dígitos.');
  try {
    const user = await repo.setPokemonId(req.user.id, pokemonId);
    res.json({ user: meUser(user) });
  } catch (err) {
    if (err.code === 'DUPLICATE') throw new HttpError(409, 'Ese ID de jugador ya está vinculado a otra cuenta.');
    throw err;
  }
});

// Configuración del torneo. rounds = 0 → automático según los jugadores; top_cut = 'auto' → según la tabla oficial
const TOP_CUTS = [0, 2, 4, 8, 16, 32];
function validateTournament(body, current = null) {
  const name = str(body.name ?? current?.name, 80).replace(/\s+/g, ' ');
  const location = str(body.location ?? current?.location, 80);
  const starts_at = str(body.starts_at ?? current?.starts_at, 16);
  const game = ['pokemon', 'yugioh'].includes(body.game) ? body.game : current?.game || 'pokemon';
  const rawRounds = body.rounds ?? current?.rounds ?? 0;
  const rounds = rawRounds === '' || rawRounds === 'auto' ? 0 : Number(rawRounds);
  if (name.length < 3) throw new HttpError(400, 'El nombre del torneo debe tener al menos 3 caracteres.');
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(starts_at) || Number.isNaN(Date.parse(starts_at)))
    throw new HttpError(400, 'Indica la fecha y hora del torneo.');
  if (!Number.isInteger(rounds) || rounds < 0 || rounds > 15) throw new HttpError(400, 'Las rondas deben ser de 1 a 15, o automáticas.');
  const c = { ...(current?.config || {}), ...(body.config || {}) };
  const top = c.top_cut === 'auto' || c.top_cut === undefined || c.top_cut === '' ? 'auto' : Number(c.top_cut);
  if (top !== 'auto' && !TOP_CUTS.includes(top)) throw new HttpError(400, 'El top cut debe ser automático, ninguno, 2, 4, 8, 16 o 32.');
  const config = {
    ...(current?.config?.top_cut_resolved != null ? { top_cut_resolved: current.config.top_cut_resolved } : {}),
    ...(current?.config?.timer ? { timer: current.config.timer } : {}),
    ...(current?.config?.guests ? { guests: current.config.guests } : {}),
    ...(current?.config?.host_key ? { host_key: current.config.host_key, host_name: current.config.host_name } : {}),
    top_cut: top,
    best_of: Number(c.best_of) === 1 ? 1 : 3,
    round_minutes: Math.min(120, Math.max(10, Number(c.round_minutes) || (game === 'yugioh' ? 50 : 50))),
    require_id: c.require_id !== false && c.require_id !== 'false',
    open_registration: c.open_registration !== false && c.open_registration !== 'false',
  };
  return { name, location, starts_at, rounds, game, config };
}
const gameOf = t => (t.game === 'yugioh' ? 'yugioh' : 'pokemon');
const idField = t => (gameOf(t) === 'yugioh' ? 'konami_id' : 'pokemon_id');
const idLabel = t => (gameOf(t) === 'yugioh' ? 'tu KONAMI CARD GAME ID' : 'tu ID de jugador Pokémon');
// Reloj de la ronda (guardado en config.timer): { round, duration, started_at, paused_remaining }
// Arranca solo al generar cada ronda; el organizador puede pausarlo, ajustarlo o reiniciarlo.
const newTimer = (t, round) => ({ round, duration: (t.config?.round_minutes || 50) * 60, started_at: new Date().toISOString(), paused_remaining: null });
function timerState(t) {
  const tm = t.config?.timer;
  const minutes = t.config?.round_minutes || 50;
  if (!tm || tm.round !== t.current_round) return { round: t.current_round, duration: minutes * 60, status: 'idle', remaining: minutes * 60 };
  if (tm.paused_remaining != null) return { round: tm.round, duration: tm.duration, status: 'paused', remaining: tm.paused_remaining };
  const remaining = Math.max(0, tm.duration - (Date.now() - Date.parse(tm.started_at)) / 1000);
  return { round: tm.round, duration: tm.duration, status: remaining > 0 ? 'running' : 'ended', remaining: Math.round(remaining * 10) / 10,
           ends_at: new Date(Date.parse(tm.started_at) + tm.duration * 1000).toISOString() };
}

// Estructura efectiva: la elegida por el organizador o la recomendada para los jugadores activos
function structureOf(t, players) {
  const rec = recommendedStructure(gameOf(t), players.filter(p => !p.dropped).length);
  const top = t.config?.top_cut;
  // Con el torneo empezado, la estructura automática queda fija con los jugadores que había al cerrar inscripciones
  const autoTop = t.config?.top_cut_resolved ?? rec.top_cut;
  return { rounds: t.rounds || rec.rounds, top_cut: top === 'auto' || top === undefined ? autoTop : Number(top), recommended: rec };
}

const lite = p => p && { user_id: p.user_id, username: p.username, display_name: p.display_name, ...(p.guest ? { guest: true } : {}) };

async function loadTournament(id) {
  const t = await repo.getTournament(str(id, 40));
  if (!t) throw new HttpError(404, 'Torneo no encontrado.');
  if (t.source === 'tdf') return loadTdfTournament(t);
  const [registered, matches] = await Promise.all([repo.getTournamentPlayers(t.id), repo.getMatches(t.id)]);
  const guests = (t.config?.guests || []).map(g => ({ user_id: g.id, guest: true, username: null, display_name: g.name, location: '',
    deck: g.deck || '', dropped: g.dropped || 0, joined_at: g.joined_at || '', pokemon_id: '', konami_id: '' }));
  const players = [...registered, ...guests].sort((a, b) => String(a.joined_at).localeCompare(String(b.joined_at)));
  const table = standings(players, matches, gameOf(t));
  return { t, players, matches, table, final: finalPlacement(table, matches) };
}

// Torneo importado de TOM: los jugadores se identifican por su ID de jugador Pokémon (user_id = ID Pokémon).
// Si alguien de la app tiene ese ID vinculado, se muestra con su nombre y usuario; si no, nombre + inicial.
async function loadTdfTournament(t) {
  const d = t.tdf_data;
  const linked = await repo.getUsersByPokemonIds(Object.keys(d.players));
  const players = [], matches = [], table = [];
  for (const c of d.categories) {
    const catPlayers = [...new Set([...c.members, ...c.rounds.flatMap(r => r.matches.flatMap(m => [m.player1_id, m.player2_id]))])]
      .filter(Boolean).map(pid => {
        const u = linked.get(pid);
        return { user_id: pid, pokemon_id: pid, category: c.label, username: u?.username || null,
                 display_name: u?.display_name || shortName(d.players[pid]), location: u?.location || '' };
      });
    const catMatches = c.rounds.flatMap(r => r.matches.map(m => ({ ...m, round: r.number, topcut: r.topcut, category: c.label })));
    // Puntos y % de rivales solo con el suizo; el récord incluye el top cut; el lugar es el oficial de TOM
    const swiss = standings(catPlayers, catMatches.filter(m => !m.topcut));
    const total = standings(catPlayers, catMatches);
    const official = new Map(c.standings.map(s => [s.id, s.place]));
    const rows = swiss.map(r => {
      const tot = total.find(x => x.user_id === r.user_id);
      return { ...r, wins: tot.wins, losses: tot.losses, ties: tot.ties, category: c.label,
               place: official.get(r.user_id) ?? r.place };
    }).sort((a, b) => a.place - b.place);
    players.push(...catPlayers); matches.push(...catMatches); table.push(...rows);
  }
  return { t, tdf: true, players, matches, table };
}

// Quien organiza el torneo, o un administrador, puede gestionarlo
// También quien creó el torneo sin cuenta: guarda en su navegador la llave de organizador (en el torneo solo queda su hash)
const hashKey = k => createHash('sha256').update(String(k)).digest('hex');
const tKey = req => str(req.get('x-tournament-key'), 80);
const isOrganizer = (t, user, key = '') => (!!user && (sameId(t.organizer_id, user.id) || isAdmin(user)))
  || (!!key && !!t.config?.host_key && hashKey(key) === t.config.host_key);
// Jugadores sin cuenta que agrega el organizador (viven en config.guests; su id empieza con "g-")
const isGuestId = id => String(id ?? '').startsWith('g-');
// Torneo hacia afuera: sin el hash de la llave; si lo organiza alguien sin cuenta, su nombre
const pubTournament = t => {
  const { host_key, guests, ...config } = t.config || {};
  return { ...t, config, organizer_host: config.host_name || null, organizer_username: t.organizer_username || null };
};
// Clave del usuario dentro de un torneo: su id en la app, o su ID de jugador si el torneo viene de TOM
const playerKey = (L, user) => (L.tdf ? user.pokemon_id || null : user.id);

// Partida de la ronda en curso para un jugador, con su rival y el récord de ambos
function currentMatch({ t, tdf, players, matches, table }, userId) {
  if (t.status !== 'running' || userId == null) return null;
  const mine = matches.filter(x => opponentOf(x, userId) !== undefined);
  // En un TDF cada categoría lleva su propio número de ronda: se usa la última ronda de la categoría del jugador
  const category = mine[0]?.category;
  const roundNow = tdf ? Math.max(0, ...matches.filter(x => x.category === category).map(x => x.round)) : t.current_round;
  const m = mine.find(x => x.round === roundNow);
  if (!m) return null;
  const oppId = opponentOf(m, userId);
  const rec = id => { const r = table.find(x => sameId(x.user_id, id)); return r && { wins: r.wins, losses: r.losses, ties: r.ties, place: r.place }; };
  return {
    round: m.round, table_no: m.table_no, bye: oppId == null, result: outcome(m, userId),
    opponent: oppId == null ? null : { ...lite(players.find(p => sameId(p.user_id, oppId))), record: rec(oppId) },
    my_record: rec(userId),
  };
}

// Resultados del jugador en un torneo, en orden de rondas
const resultsIn = (matches, userId) => matches.map(m => outcome(m, userId)).filter(Boolean);

app.get('/api/tournaments', async (_req, res) => {
  res.json({ tournaments: (await repo.listTournaments()).map(pubTournament) });
});

// Panel personal: ID vinculado, partidas en curso, historial y rachas en todos los torneos
app.get('/api/tournaments/me', requireAuth, async (req, res) => {
  // Torneos de la app en los que se inscribió + torneos de TOM donde aparece su ID de jugador
  const ids = [...new Set([...await repo.listUserTournamentIds(req.user.id),
                           ...await repo.listTournamentIdsByPokemonId(req.user.pokemon_id)].map(String))];
  const loaded = (await Promise.all(ids.map(id => loadTournament(id).catch(() => null)))).filter(Boolean);
  loaded.sort((a, b) => a.t.starts_at.localeCompare(b.t.starts_at));

  const all = [];
  const history = loaded.map(L => {
    const key = playerKey(L, req.user);
    const results = resultsIn(L.matches, key);
    all.push(...results);
    const row = L.table.find(r => sameId(r.user_id, key));
    return { id: L.t.id, name: L.t.name, location: L.t.location, starts_at: L.t.starts_at, status: L.t.status,
             source: L.t.source || 'app', category: row?.category || null,
             player_count: L.players.length, place: row?.place ?? null, ...streaks(results) };
  }).reverse();

  const active = loaded.map(L => {
    const cm = hideOpponentId(L, currentMatch(L, playerKey(L, req.user)));
    return cm && { tournament: { id: L.t.id, name: L.t.name, location: L.t.location }, ...cm };
  }).filter(Boolean);

  res.json({ pokemon_id: req.user.pokemon_id || '', overall: streaks(all), active, history });
});

// Cualquiera puede organizar: con cuenta queda a su nombre; sin cuenta recibe una llave de organizador
const guestCreates = new Map();   // ip → fechas de los torneos creados sin cuenta (máx. 5 por hora)
app.post('/api/tournaments', async (req, res) => {
  const v = validateTournament(req.body);
  let key = null;
  if (!req.user) {
    const host = str(req.body.host_name, 60).replace(/\s+/g, ' ');
    if (host.length < 2) throw new HttpError(400, 'Escribe tu nombre como organizador.');
    const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim();
    const recent = (guestCreates.get(ip) || []).filter(x => Date.now() - x < 3600e3);
    if (recent.length >= 5) throw new HttpError(429, 'Creaste varios torneos seguidos. Espera un rato o crea una cuenta.');
    guestCreates.set(ip, [...recent, Date.now()]);
    key = randomBytes(24).toString('base64url');
    v.config = { ...v.config, host_key: hashKey(key), host_name: host };
  }
  const t = await repo.createTournament(req.user?.id ?? null, v);
  res.status(201).json({ tournament: pubTournament(t), ...(key ? { manage_key: key } : {}) });
});

// Organizador según el TDF, mostrado como nombre + inicial ("Carlos A.")
const organizerName = o => {
  const words = String(o?.name || '').trim().split(/\s+/).filter(Boolean);
  return words.length ? shortName({ first: words[0], last: words.slice(1).join(' ') }) : '';
};

// Nombre de la ronda: "Ronda 3" en suizo; en el top cut, según cuántas partidas quedan
const roundLabel = (round, topcut, count) => (!topcut ? `Ronda ${round}`
  : count === 1 ? 'Top cut · Final' : count === 2 ? 'Top cut · Semifinales' : count === 4 ? 'Top cut · Cuartos de final' : `Top cut · Ronda ${round}`);

app.get('/api/tournaments/:id', async (req, res) => {
  const L = await loadTournament(req.params.id);
  const { t, players, matches, table } = L;
  const manage = isOrganizer(t, req.user, tKey(req));
  // En un TDF la clave interna es el ID de jugador: hacia afuera se usa un alias (j1, j2…) para no exponerlo
  const alias = L.tdf ? new Map(players.map((p, i) => [String(p.user_id), `j${i + 1}`])) : null;
  const pub = id => (alias ? alias.get(String(id)) ?? null : id);
  const byId = new Map(players.map(p => [String(p.user_id), { ...lite(p), user_id: pub(p.user_id) }]));
  const key = req.user ? playerKey(L, req.user) : null;
  const reports = L.tdf || t.status !== 'running' ? {} : await getReports(t.id);
  const reportOf = (round, table) => {
    const r = reports[`${round}|${table}`]; if (!r) return null;
    const vals = Object.values(r);
    return { count: vals.length, conflict: vals.length > 1 && vals[0] !== vals[1], mine: key != null ? r[String(key)] || null : null };
  };
  const rounds = new Map();
  for (const m of matches) {
    const k = `${m.category || ''}|${m.round}`;
    if (!rounds.has(k)) rounds.set(k, { round: m.round, category: m.category || null, topcut: !!m.topcut, matches: [] });
    rounds.get(k).matches.push({
      table_no: m.table_no, result: m.result, bye: m.player2_id == null,
      ...(manage && !m.result && m.round === t.current_round ? { report: reportOf(m.round, m.table_no) } : {}),
      player1: byId.get(String(m.player1_id)) || null, player2: m.player2_id == null ? null : byId.get(String(m.player2_id)) || null,
    });
  }
  const joined = key != null && players.some(p => sameId(p.user_id, key));
  const { tdf_data, ...tournament } = t;
  const struct = L.tdf ? null : structureOf(t, players);
  res.json({
    rules: L.tdf ? null : { game: gameOf(t), label: RULESET[gameOf(t)].label, ties: RULESET[gameOf(t)].ties, ...struct },
    timer: L.tdf ? null : timerState(t), server_now: new Date().toISOString(),
    tournament: { ...pubTournament(tournament), player_count: players.length,
                  ...(L.tdf ? { organizer_tom: organizerName(tdf_data.organizer), categories: tdf_data.categories.map(c => c.label) } : {}) },
    can_manage: manage,
    // El ID de jugador solo lo ve quien organiza (para capturarlo en el reporte oficial)
    players: players.map(p => ({ ...lite(p), user_id: pub(p.user_id), location: p.location, category: p.category, deck: p.deck || '',
                                 dropped: p.dropped || 0, ...(p.guest ? { guest: true } : {}), ...(manage ? { pokemon_id: p.pokemon_id, konami_id: p.konami_id || '' } : {}) })),
    standings: (L.final || table).map(({ opponents, ...r }) => ({ ...r, user_id: pub(r.user_id) })),
    rounds: [...rounds.values()].map(r => ({ ...r, label: roundLabel(r.round, r.topcut, r.matches.length) })),
    round_complete: matches.filter(m => m.round === t.current_round).every(m => m.result),
    me: joined ? { joined, key: pub(key), deck: players.find(p => sameId(p.user_id, key))?.deck || '',
                   match: (cm => cm && { ...cm, report: reportOf(cm.round, cm.table_no) })(hideOpponentId(L, currentMatch(L, key))),
                   self_report: !L.tdf && t.config?.self_report !== false, ...streaks(resultsIn(matches, key)) }
               : { joined: false },
  });
});

// En torneos de TOM no se manda el ID de jugador del rival
const hideOpponentId = (L, cm) => (cm && L.tdf && cm.opponent ? { ...cm, opponent: { ...cm.opponent, user_id: undefined } } : cm);

async function managedTournament(req) {
  const L = await loadTournament(req.params.id);
  if (!isOrganizer(L.t, req.user, tKey(req))) throw new HttpError(403, 'Solo quien organiza el torneo puede hacer esto.');
  if (L.tdf) throw new HttpError(400, 'Este torneo viene de TOM: se actualiza subiendo un TDF nuevo.');
  return L;
}

// Importar (o actualizar) un torneo desde el TDF que genera TOM. Lo puede subir quien aparece en el
// archivo como organizador o como jugador; para actualizarlo, quien lo subió o el organizador.
app.post('/api/tournaments/import-tdf', requireAuth, async (req, res) => {
  if (!req.user.pokemon_id) throw new HttpError(400, 'Vincula tu ID de jugador Pokémon antes de importar un torneo.');
  let parsed;
  try {
    parsed = parseTdf(req.body.tdf);
  } catch (err) {
    if (err instanceof TdfError) throw new HttpError(400, err.message);
    throw new HttpError(400, 'No se pudo leer el archivo TDF.');
  }
  const mine = req.user.pokemon_id;
  const isTomOrganizer = parsed.data.organizer.popid === mine;
  if (!isTomOrganizer && !parsed.data.players[mine])
    throw new HttpError(403, 'Tu ID de jugador no aparece en este TDF (ni como organizador ni como jugador).');

  const existing = await repo.findTournamentByTdfId(parsed.tdf_id);
  if (existing && !isOrganizer(existing, req.user) && existing.tdf_data?.organizer?.popid !== mine)
    throw new HttpError(403, `Este torneo ya lo importó @${existing.organizer_username}; solo esa persona o el organizador pueden actualizarlo.`);
  try {
    const t = await repo.saveTdfTournament(req.user.id, parsed, existing?.id);
    res.status(existing ? 200 : 201).json({ tournament: { id: t.id, name: t.name }, updated: !!existing });
  } catch (err) {
    if (err.name === 'TransactionCanceledException') throw new HttpError(409, 'Alguien más está importando este torneo; intenta de nuevo.');
    throw err;
  }
});

app.post('/api/tournaments/:id/join', requireAuth, async (req, res) => {
  const t = await repo.getTournament(str(req.params.id, 40));
  if (!t) throw new HttpError(404, 'Torneo no encontrado.');
  if (t.status !== 'registration') throw new HttpError(400, 'Las inscripciones de este torneo ya cerraron.');
  if (t.config?.open_registration === false) throw new HttpError(403, 'En este torneo solo el organizador agrega a los jugadores.');
  if (t.config?.require_id !== false && !req.user[idField(t)]) throw new HttpError(400, `Vincula ${idLabel(t)} en tu perfil antes de inscribirte.`);
  await repo.joinTournament(t.id, req.user.id);
  res.json({ ok: true });
});

// Deck con el que juega el usuario en un torneo de la app (alimenta el metajuego de la página)
app.put('/api/tournaments/:id/deck', requireAuth, async (req, res) => {
  const t = await repo.getTournament(str(req.params.id, 40));
  if (!t || t.source === 'tdf') throw new HttpError(404, 'Torneo no encontrado.');
  const players = await repo.getTournamentPlayers(t.id);
  if (!players.some(p => sameId(p.user_id, req.user.id))) throw new HttpError(400, 'Primero inscríbete en el torneo.');
  // Solo un deck guardado del propio usuario y del mismo juego que el torneo (vacío = quitarlo)
  let deck = '';
  if (req.body.deck_id) {
    const d = await repo.getDeck(str(String(req.body.deck_id), 40));
    if (!d || !sameId(d.user_id, req.user.id)) throw new HttpError(404, 'Ese deck no es tuyo.');
    if (d.game !== gameOf(t)) throw new HttpError(400, `Elige un deck de ${gameOf(t) === 'yugioh' ? 'Yu-Gi-Oh!' : 'Pokémon'}.`);
    // Yu-Gi-Oh!: la lista debe respetar la banlist TCG vigente
    if (d.game === 'yugioh') {
      const s = deckSummary('yugioh', d.cards || [], { banlist: await ygo.banMap() });
      if (s.banned.length) throw new HttpError(400, `Tu deck no respeta la banlist TCG: ${s.banned.join(', ')}. Corrígelo antes de registrarlo.`);
    }
    deck = d.name;
  }
  await repo.setTournamentDeck(t.id, req.user.id, deck);
  res.json({ ok: true, deck });
});

app.post('/api/tournaments/:id/leave', requireAuth, async (req, res) => {
  const t = await repo.getTournament(str(req.params.id, 40));
  if (!t) throw new HttpError(404, 'Torneo no encontrado.');
  if (t.status !== 'registration') throw new HttpError(400, 'El torneo ya empezó; habla con quien lo organiza.');
  await repo.leaveTournament(t.id, req.user.id);
  res.json({ ok: true });
});

// Genera la siguiente ronda. En la primera se fija la estructura (rondas y top cut) según los jugadores.
app.post('/api/tournaments/:id/rounds', async (req, res) => {
  const { t, players, matches, table } = await managedTournament(req);
  if (t.status === 'finished') throw new HttpError(400, 'El torneo ya terminó. Reábrelo si necesitas otra ronda.');
  const active = players.filter(p => !p.dropped);
  if (active.length < 2) throw new HttpError(400, 'Se necesitan al menos 2 jugadores activos.');
  if (matches.some(m => m.round === t.current_round && !m.result && m.player2_id != null))
    throw new HttpError(400, 'Faltan resultados de la ronda actual.');
  const round = t.current_round + 1;
  const game = gameOf(t);

  if (t.phase === 'top') {
    const prev = matches.filter(m => m.topcut && m.round === t.current_round);
    if (prev.some(m => m.player2_id != null && !['p1', 'p2'].includes(m.result))) throw new HttpError(400, 'Cada partida de top cut necesita un ganador.');
    const next = nextTopRound(prev, round);
    if (!next.length) throw new HttpError(400, 'El top cut ya terminó: finaliza el torneo.');
    await repo.addMatches(t.id, next);
    await repo.updateTournament(t.id, { current_round: round, config: { ...t.config, timer: newTimer(t, round) } });
    return res.status(201).json({ ok: true, round, phase: 'top' });
  }
  // Primera ronda: se fijan las rondas de suizo si eran automáticas
  let rounds = t.rounds;
  const rec = recommendedStructure(game, active.length);
  if (round === 1 && !rounds) rounds = rec.rounds;
  if (rounds && round > rounds) throw new HttpError(400, 'Ya se jugaron todas las rondas de suizo: inicia el top cut o finaliza el torneo.');
  await repo.addMatches(t.id, pairRound(players, matches, round, game));
  await repo.updateTournament(t.id, { status: 'running', current_round: round, rounds,
    config: { ...t.config, timer: newTimer(t, round), ...(round === 1 ? { top_cut_resolved: rec.top_cut } : {}) } });
  res.status(201).json({ ok: true, round, phase: 'swiss' });
});

// Inicia el top cut con los mejores N del suizo (sembrados 1 vs N, 2 vs N-1…)
app.post('/api/tournaments/:id/topcut', async (req, res) => {
  const { t, players, matches, table } = await managedTournament(req);
  if (t.phase === 'top') throw new HttpError(400, 'El top cut ya empezó.');
  if (matches.some(m => m.round === t.current_round && !m.result && m.player2_id != null)) throw new HttpError(400, 'Faltan resultados de la ronda actual.');
  const size = Number(req.body.size) || structureOf(t, players).top_cut;
  if (!TOP_CUTS.includes(size) || size < 2) throw new HttpError(400, 'Elige un top cut de 2, 4, 8, 16 o 32.');
  if (table.filter(r => !r.dropped).length < size) throw new HttpError(400, 'No hay suficientes jugadores activos para ese top cut.');
  const round = t.current_round + 1;
  await repo.addMatches(t.id, firstTopRound(table, size, round));
  await repo.updateTournament(t.id, { phase: 'top', current_round: round, config: { ...t.config, top_cut: size, timer: newTimer(t, round) } });
  res.status(201).json({ ok: true, round });
});

// Deshace la ronda actual (borra sus emparejamientos y resultados)
app.delete('/api/tournaments/:id/rounds/current', async (req, res) => {
  const { t, matches } = await managedTournament(req);
  if (!t.current_round) throw new HttpError(400, 'No hay rondas que deshacer.');
  const wasTop = matches.some(m => m.round === t.current_round && m.topcut);
  await repo.deleteRoundMatches(t.id, t.current_round);
  const round = t.current_round - 1;
  const stillTop = wasTop && matches.some(m => m.round === round && m.topcut);
  await repo.updateTournament(t.id, { current_round: round, status: round === 0 ? 'registration' : 'running', phase: stillTop ? 'top' : 'swiss', config: { ...t.config, timer: null } });
  res.json({ ok: true, round });
});

// Rehace los emparejamientos de la ronda actual del suizo (p. ej. si alguien se retiró antes de empezar)
app.post('/api/tournaments/:id/rounds/current/repair', async (req, res) => {
  const { t, players, matches } = await managedTournament(req);
  if (!t.current_round || t.phase === 'top') throw new HttpError(400, 'Solo se pueden rehacer los emparejamientos de una ronda de suizo.');
  await repo.deleteRoundMatches(t.id, t.current_round);
  const earlier = matches.filter(m => m.round < t.current_round);
  await repo.addMatches(t.id, pairRound(players, earlier, t.current_round, gameOf(t)));
  await repo.updateTournament(t.id, { config: { ...t.config, timer: newTimer(t, t.current_round) } });
  res.json({ ok: true });
});

// Intercambia de lugar a dos jugadores en la ronda actual (corrige emparejamientos a mano)
app.post('/api/tournaments/:id/rounds/current/swap', async (req, res) => {
  const { t, matches } = await managedTournament(req);
  const cur = matches.filter(m => m.round === t.current_round).map(m => ({ ...m }));
  const a = String(req.body.a), b = String(req.body.b);
  if (!cur.length || a === b) throw new HttpError(400, 'Elige dos jugadores distintos de la ronda actual.');
  const seat = id => { for (const m of cur) { if (String(m.player1_id) === id) return [m, 'player1_id']; if (String(m.player2_id) === id) return [m, 'player2_id']; } return null; };
  const sa = seat(a), sb = seat(b);
  if (!sa || !sb) throw new HttpError(400, 'Los dos jugadores deben estar en la ronda actual.');
  const tmp = sa[0][sa[1]]; sa[0][sa[1]] = sb[0][sb[1]]; sb[0][sb[1]] = tmp;
  for (const m of [sa[0], sb[0]]) m.result = m.player2_id == null ? 'p1' : null;   // las mesas tocadas pierden su resultado
  await repo.deleteRoundMatches(t.id, t.current_round);
  await repo.addMatches(t.id, cur);
  res.json({ ok: true });
});

// Captura o corrige el resultado de cualquier partida (las clasificaciones se recalculan solas)
app.put('/api/tournaments/:id/matches/:round/:table', async (req, res) => {
  const { t, matches } = await managedTournament(req);
  const round = Number(req.params.round), table = Number(req.params.table);
  const m = matches.find(x => x.round === round && x.table_no === table);
  if (!m) throw new HttpError(404, 'Partida no encontrada.');
  if (m.player2_id == null) throw new HttpError(400, 'Un bye no lleva resultado.');
  const allowed = m.topcut ? ['p1', 'p2'] : RULESET[gameOf(t)].ties ? ['p1', 'p2', 'tie', 'dl'] : ['p1', 'p2', 'dl'];
  const result = allowed.includes(req.body.result) ? req.body.result : null;
  if (req.body.result && !result) throw new HttpError(400, m.topcut ? 'En el top cut cada partida necesita un ganador.' : 'En Yu-Gi-Oh! no hay empates: si se acaba el tiempo es doble derrota.');
  if (m.topcut && matches.some(x => x.topcut && x.round > round)) throw new HttpError(400, 'Ya se emparejó la siguiente ronda del top cut: deshazla antes de corregir este resultado.');
  await repo.setMatchResult(t.id, round, table, result);
  res.json({ ok: true });
});

// Los jugadores reportan su propio resultado; cuando los dos coinciden se guarda solo. Si no coinciden, decide quien organiza.
// { "<ronda>|<mesa>": { [userId]: 'p1' | 'p2' | 'tie' | 'dl' } }
const reportsKey = id => `t-reports-${id}`;
const getReports = async id => (await repo.getKV(reportsKey(id)).catch(() => null)) || {};
app.post('/api/tournaments/:id/report', requireAuth, async (req, res) => {
  const L = await loadTournament(req.params.id);
  const { t, matches } = L;
  if (L.tdf) throw new HttpError(400, 'Este torneo viene de TOM: los resultados los captura quien organiza.');
  if (t.status !== 'running') throw new HttpError(400, 'El torneo no está en curso.');
  if (t.config?.self_report === false) throw new HttpError(400, 'En este torneo los resultados los captura quien organiza.');
  const key = playerKey(L, req.user);
  const m = matches.find(x => x.round === t.current_round && (sameId(x.player1_id, key) || sameId(x.player2_id, key)));
  if (!m || m.player2_id == null) throw new HttpError(400, 'No tienes partida que reportar en esta ronda.');
  if (m.result) throw new HttpError(400, 'Esta partida ya tiene resultado. Si está mal, avísale a quien organiza.');
  const iAmP1 = sameId(m.player1_id, key);
  const ties = RULESET[gameOf(t)].ties && !m.topcut;
  const map = { win: iAmP1 ? 'p1' : 'p2', loss: iAmP1 ? 'p2' : 'p1', ...(ties ? { tie: 'tie' } : {}), ...(m.topcut ? {} : { dl: 'dl' }) };
  const result = map[req.body.outcome];
  if (!result) throw new HttpError(400, 'Resultado no válido para esta partida.');
  const all = await getReports(t.id);
  for (const k of Object.keys(all)) if (Number(k.split('|')[0]) < t.current_round) delete all[k];   // rondas viejas
  const mk = `${m.round}|${m.table_no}`;
  all[mk] = { ...(all[mk] || {}), [String(key)]: result };
  const other = String(iAmP1 ? m.player2_id : m.player1_id);
  let status = 'waiting';
  if (all[mk][other]) {
    if (all[mk][other] === result) { await repo.setMatchResult(t.id, m.round, m.table_no, result); delete all[mk]; status = 'confirmed'; }
    else status = 'conflict';
  }
  await repo.putKV(reportsKey(t.id), all);
  if (status === 'waiting' && !L.tdf && !isGuestId(other)) userData.notify(other, { kind: 'tournament', text: `Tu rival reportó el resultado de la mesa ${m.table_no} en ${t.name}. Confírmalo.`, href: `#/torneo/${t.id}` }).catch(() => {});
  if (status === 'conflict' && t.organizer_id != null) userData.notify(t.organizer_id, { kind: 'tournament', text: `Mesa ${m.table_no} de ${t.name}: los jugadores reportaron resultados distintos.`, href: `#/torneo/${t.id}` }).catch(() => {});
  res.json({ status });
});

// Editar datos y configuración del torneo (nombre, fecha, juego, rondas, top cut, registro…)
app.put('/api/tournaments/:id', async (req, res) => {
  const { t, matches } = await managedTournament(req);
  const v = validateTournament(req.body, t);
  if (t.status !== 'registration' && v.game !== gameOf(t)) throw new HttpError(400, 'No se puede cambiar el juego de un torneo que ya empezó.');
  const swissPlayed = Math.max(0, ...matches.filter(m => !m.topcut).map(m => m.round));
  if (v.rounds && v.rounds < swissPlayed) throw new HttpError(400, `Ya se jugaron ${swissPlayed} rondas de suizo; no puedes poner menos.`);
  res.json({ tournament: pubTournament(await repo.updateTournament(t.id, v)) });
});

// Buscar usuarios registrados (para que el organizador los agregue)
app.get('/api/users-search', async (req, res) => {
  // Con sesión, o como organizador sin cuenta de un torneo (?t=<id> + su llave)
  if (!req.user) {
    const t = req.query.t ? await repo.getTournament(str(String(req.query.t), 40)) : null;
    if (!t || !isOrganizer(t, null, tKey(req))) return res.status(401).json({ error: 'Debes iniciar sesión.' });
  }
  const q = str(req.query.q, 40);
  if (q.length < 2) return res.json({ users: [] });
  const users = await repo.searchUsers(q, 12);
  res.json({ users: users.map(u => ({ id: u.id, username: u.username, display_name: u.display_name, location: u.location,
    has_pokemon_id: !!u.pokemon_id, has_konami_id: !!u.konami_id })) });
});

// El organizador agrega a un jugador registrado (también como inscripción tardía con el torneo en curso)
app.post('/api/tournaments/:id/players', async (req, res) => {
  const { t, players } = await managedTournament(req);
  if (t.status === 'finished') throw new HttpError(400, 'El torneo ya terminó.');
  // Jugadores sin cuenta: solo su nombre (uno o varios, uno por renglón)
  if (req.body.guest_names != null) {
    const raw = Array.isArray(req.body.guest_names) ? req.body.guest_names : String(req.body.guest_names).split(/\n|,/);
    const names = [...new Set(raw.map(n => str(String(n), 40).replace(/\s+/g, ' ')).filter(n => n.length >= 2))];
    if (!names.length) throw new HttpError(400, 'Escribe el nombre del jugador (mínimo 2 letras).');
    const guests = [...(t.config?.guests || [])];
    if (guests.length + names.length > 256) throw new HttpError(400, 'Máximo 256 jugadores sin cuenta por torneo.');
    const taken = new Set(players.map(p => String(p.display_name).toLowerCase()));
    const dup = names.filter(n => taken.has(n.toLowerCase()));
    if (dup.length) throw new HttpError(409, `Ya hay un jugador llamado «${dup.join('», «')}». Agrega la inicial del apellido para distinguirlos.`);
    const at = Date.now();
    names.forEach((name, i) => guests.push({ id: `g-${randomBytes(5).toString('hex')}`, name, joined_at: new Date(at + i).toISOString() }));
    await repo.updateTournament(t.id, { config: { ...t.config, guests } });
    return res.status(201).json({ ok: true, added: names.length, late: t.status === 'running' });
  }
  const user = req.body.user_id ? await repo.getUser(str(String(req.body.user_id), 40)) : await repo.findUserByUsername(str(req.body.username, 30));
  if (!user || user.blocked) throw new HttpError(404, 'No existe ese usuario registrado.');
  if (players.some(p => sameId(p.user_id, user.id))) throw new HttpError(409, `@${user.username} ya está inscrito.`);
  if (t.config?.require_id !== false && !user[idField(t)])
    throw new HttpError(400, `@${user.username} no ha vinculado ${gameOf(t) === 'yugioh' ? 'su KONAMI CARD GAME ID' : 'su ID de jugador Pokémon'}. Pídele que lo agregue en su perfil o desactiva el requisito en la configuración.`);
  await repo.joinTournament(t.id, user.id);
  res.status(201).json({ ok: true, late: t.status === 'running' });
});

// Quitar (antes de empezar) o dar de baja (con el torneo en curso) a un jugador; ?undo=1 lo reactiva
app.delete('/api/tournaments/:id/players/:userId', async (req, res) => {
  const { t, players } = await managedTournament(req);
  const p = players.find(x => sameId(x.user_id, req.params.userId));
  if (!p) throw new HttpError(404, 'Ese jugador no está inscrito.');
  if (p.guest) {
    const guests = (t.config?.guests || []).map(g => ({ ...g }));
    const g = guests.find(x => x.id === p.user_id);
    let out;
    if (req.query.undo === '1') { g.dropped = 0; out = { dropped: 0 }; }
    else if (t.status === 'registration') { guests.splice(guests.indexOf(g), 1); out = { removed: true }; }
    else { g.dropped = Math.max(1, t.current_round); out = { dropped: t.current_round }; }
    await repo.updateTournament(t.id, { config: { ...t.config, guests } });
    return res.json({ ok: true, ...out });
  }
  if (req.query.undo === '1') { await repo.setPlayerDropped(t.id, p.user_id, 0); return res.json({ ok: true, dropped: 0 }); }
  if (t.status === 'registration') { await repo.leaveTournament(t.id, p.user_id); return res.json({ ok: true, removed: true }); }
  await repo.setPlayerDropped(t.id, p.user_id, Math.max(1, t.current_round));
  res.json({ ok: true, dropped: t.current_round });
});

// Reloj de la ronda: solo lectura para todos (los jugadores lo consultan cada pocos segundos)
app.get('/api/tournaments/:id/timer', async (req, res) => {
  const t = await repo.getTournament(str(req.params.id, 40));
  if (!t || t.source === 'tdf') throw new HttpError(404, 'Torneo no encontrado.');
  res.set('Cache-Control', 'no-store');
  res.json({ timer: timerState(t), server_now: new Date().toISOString(), status: t.status, current_round: t.current_round });
});

// El organizador controla el reloj: start | pause | resume | add (minutos, puede ser negativo) | reset
app.post('/api/tournaments/:id/timer', async (req, res) => {
  const { t } = await managedTournament(req);
  if (t.status !== 'running' || !t.current_round) throw new HttpError(400, 'El reloj se usa con una ronda en curso.');
  const cur = timerState(t);
  const action = str(req.body.action, 10);
  let timer = t.config?.timer && t.config.timer.round === t.current_round ? { ...t.config.timer } : null;
  const now = new Date().toISOString();
  if (action === 'start') {
    const minutes = Number(req.body.minutes) || t.config?.round_minutes || 50;
    if (minutes < 1 || minutes > 180) throw new HttpError(400, 'Elige entre 1 y 180 minutos.');
    timer = { round: t.current_round, duration: Math.round(minutes * 60), started_at: now, paused_remaining: null };
  } else if (action === 'pause') {
    if (cur.status !== 'running') throw new HttpError(400, 'El reloj no está corriendo.');
    timer.paused_remaining = cur.remaining;
  } else if (action === 'resume') {
    if (cur.status !== 'paused') throw new HttpError(400, 'El reloj no está en pausa.');
    // Se reanuda moviendo el inicio para que falte exactamente lo que quedaba
    timer.started_at = new Date(Date.now() - (timer.duration - timer.paused_remaining) * 1000).toISOString();
    timer.paused_remaining = null;
  } else if (action === 'add') {
    if (!timer) throw new HttpError(400, 'Primero inicia el reloj.');
    const secs = Math.round((Number(req.body.minutes) || 0) * 60);
    if (!secs) throw new HttpError(400, 'Indica cuántos minutos sumar o restar.');
    if (cur.status === 'ended' && secs > 0) {
      // Si ya había terminado, se vuelve a contar desde ahora
      timer = { ...timer, duration: secs, started_at: now, paused_remaining: null };
    } else {
      timer.duration = Math.max(1, timer.duration + secs);
      if (timer.paused_remaining != null) timer.paused_remaining = Math.max(0, timer.paused_remaining + secs);
    }
  } else if (action === 'reset') {
    timer = null;
  } else throw new HttpError(400, 'Acción no válida.');
  const updated = await repo.updateTournament(t.id, { config: { ...t.config, timer } });
  res.json({ timer: timerState(updated), server_now: new Date().toISOString() });
});

// Reabrir un torneo terminado (para corregir algo o jugar otra ronda)
app.post('/api/tournaments/:id/reopen', async (req, res) => {
  const { t } = await managedTournament(req);
  if (t.status !== 'finished') throw new HttpError(400, 'El torneo no está terminado.');
  await repo.updateTournament(t.id, { status: 'running' });
  res.json({ ok: true });
});

app.post('/api/tournaments/:id/finish', async (req, res) => {
  const { t, matches } = await managedTournament(req);
  if (t.status !== 'running') throw new HttpError(400, 'El torneo no está en curso.');
  if (matches.some(m => m.round === t.current_round && !m.result && m.player2_id != null)) throw new HttpError(400, 'Faltan resultados de la ronda actual.');
  await repo.updateTournament(t.id, { status: 'finished', current_round: t.current_round });
  res.json({ ok: true });
});

app.delete('/api/tournaments/:id', async (req, res) => {
  const t = await repo.getTournament(str(req.params.id, 40));
  if (!t) throw new HttpError(404, 'Torneo no encontrado.');
  if (!isOrganizer(t, req.user, tKey(req))) throw new HttpError(403, 'Solo quien organiza el torneo puede hacer esto.');
  // Un torneo importado de TOM se puede quitar siempre (se puede volver a importar); uno de la app, también (con confirmación)
  await repo.deleteTournament(t.id);
  res.json({ ok: true });
});

// ---------- Decks ----------

// Imagen de una carta del deck: https o nuestra copia de las de Yu-Gi-Oh! (/img/ygo/<tipo>/<código>.jpg)
const safeImageUrl = v => (typeof v === 'string' && (/^https:\/\/[^\s"'<>]{4,400}$/.test(v) || /^\/img\/ygo\/(small|full|art)\/\d{1,10}\.jpg$/.test(v)) ? v : '');
const DECK_CATEGORIES = ['pokemon', 'trainer', 'energy', 'monster', 'spell', 'trap', 'extra', ''];

function validateDeck(body) {
  const name = str(body.name, 60).replace(/\s+/g, ' ');
  const game = DECK_GAMES.includes(body.game) ? body.game : null;
  if (name.length < 2) throw new HttpError(400, 'Ponle un nombre al deck (mínimo 2 caracteres).');
  if (!game) throw new HttpError(400, 'Elige el juego del deck (Pokémon o Yu-Gi-Oh!).');
  const list = Array.isArray(body.cards) ? body.cards : [];
  if (list.length > MAX_ENTRIES) throw new HttpError(400, `Un deck admite máximo ${MAX_ENTRIES} cartas distintas.`);
  const cards = list.map(c => {
    const qty = Number(c?.qty);
    const cardName = str(c?.name, 120);
    if (!cardName || !Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return null;
    const price = Number(c.price_usd);
    return {
      ref_id: str(c.ref_id, 80), name: cardName, set_name: str(c.set_name, 120), card_code: str(c.card_code, 40),
      set_code_short: str(c.set_code_short, 10), image: safeImageUrl(c.image), image_large: safeImageUrl(c.image_large),
      category: DECK_CATEGORIES.includes(c.category) ? c.category : '', basic_energy: game === 'pokemon' && !!c.basic_energy,
      ...(game === 'pokemon' ? { stage: str(c.stage, 12), evolves_from: str(c.evolves_from, 60), trainer_type: str(c.trainer_type, 12), energy_type: str(c.energy_type, 12) }
        : { frame: ['fusion', 'synchro', 'xyz', 'link', 'effect', 'normal', 'ritual', 'spell', 'trap', 'token'].includes(c.frame) ? c.frame : '' }),
      section: SECTIONS[game].includes(c.section) ? c.section : 'main', qty,
      price_usd: Number.isFinite(price) && price > 0 && price < 100000 ? Math.round(price * 100) / 100 : 0,
    };
  }).filter(Boolean);
  return { name, game, description: str(body.description, 1000), is_public: !!body.is_public, cards };
}

// Deck con su resumen (total, si es legal, valor estimado en pesos con el tipo de cambio del día)
function deckOut(d, fx, { withCards = true, banlist = null } = {}) {
  if (!d) return d;
  const summary = deckSummary(d.game, d.cards || [], { banlist: d.game === 'yugioh' ? banlist : null });
  let { cards, ...rest } = d;
  // Yu-Gi-Oh!: cartas guardadas sin imagen (p. ej. copiadas de un resultado cuando la imagen se descartaba): la del código
  if (withCards && d.game === 'yugioh') cards = (cards || []).map(c => {
    const id = /^(\d{1,10})(\||$)/.exec(c.ref_id || '')?.[1];
    return c.image || !id ? c : { ...c, image: `/img/ygo/small/${id}.jpg`, image_large: c.image_large || `/img/ygo/full/${id}.jpg` };
  });
  return {
    ...rest, ...(withCards ? { cards } : {}),
    summary: { ...summary, value_mxn: toMxn(summary.value_usd, fx), fx: summary.value_usd ? fxInfo(fx) : null },
  };
}

// Un deck lo ven su dueño y los administradores; si es público, cualquiera con el enlace
async function readableDeck(req) {
  const d = await repo.getDeck(str(req.params.id, 40));
  const own = d && req.user && sameId(d.user_id, req.user.id);
  if (!d || !(own || d.is_public || isAdmin(req.user))) throw new HttpError(404, 'Deck no encontrado.');
  return { d, own };
}
async function ownDeck(req, { allowAdmin = false } = {}) {
  const d = await repo.getDeck(str(req.params.id, 40));
  if (!d) throw new HttpError(404, 'Deck no encontrado.');
  if (!sameId(d.user_id, req.user.id) && !(allowAdmin && isAdmin(req.user))) throw new HttpError(403, 'Este deck no es tuyo.');
  return d;
}

app.get('/api/decks', requireAuth, async (req, res) => {
  // ?game=yugioh solo los de ese juego; ?cards=1 incluye las cartas (para mostrar el desglose de cada deck)
  const game = DECK_GAMES.includes(req.query.game) ? req.query.game : '';
  const decks = (await repo.listDecks(req.user.id)).filter(d => !game || d.game === game);
  const banlist = decks.some(d => d.game === 'yugioh') ? await ygo.banMap() : null;
  res.json({ decks: decks.map(d => deckOut(d, req.fx, { withCards: req.query.cards === '1', banlist })) });
});

app.post('/api/decks', requireAuth, async (req, res) => {
  const mine = await repo.listDecks(req.user.id);
  if (mine.length >= 100) throw new HttpError(400, 'Llegaste al máximo de 100 decks. Borra alguno para crear otro.');
  const body = validateDeck(req.body);
  body.cards = (await fillDeckCategories(body.game, body.cards)) || body.cards;
  const d = await repo.createDeck(req.user.id, body);
  if (d.is_public) community.syncDeck(d, req.user).catch(() => {});
  res.status(201).json({ deck: deckOut(d, req.fx, { banlist: await ygo.banMap() }) });
});

// Datos de juego de cartas de Pokémon (tipo, fase, evolución, tipo de entrenador) para ordenar los decks.
// Se guardan por nombre en la base de datos: son iguales en todas las impresiones y casi nunca cambian.
const CARD_INFO_KEY = 'pokemon-card-info-v1';
// Una carta que no se encontró (o TCGdex no respondió) se marca { _miss: fecha } y se vuelve a intentar a los 30 min
const MISS_RETRY = 30 * 60e3;
const cachedOk = e => e && (e._miss ? Date.now() - e._miss < MISS_RETRY : Object.keys(e).length > 0);
// Texto de carta: si TCGdex aún no tiene el efecto (cartas muy nuevas) se vuelve a revisar cada día
const textOk = e => cachedOk(e) && (e._miss || e.text || Date.now() - (e._at || 0) < 24 * 3600e3);
let cardInfoCache = null;
async function cardInfoFor(cards) {
  cardInfoCache ??= (await repo.getKV(CARD_INFO_KEY).catch(() => null)) || {};
  const k = n => String(n || '').trim().toLowerCase();
  const BASIC = /^(basic\s+)?(grass|fire|water|lightning|psychic|fighting|darkness|metal|fairy)\s+energy$/i;
  const missing = [...new Map(cards.filter(c => !BASIC.test(c.name) && !cachedOk(cardInfoCache[k(c.name)])).map(c => [k(c.name), c])).values()].slice(0, 40);
  if (missing.length) {
    const started = Date.now();
    let i = 0;
    await Promise.all(Array.from({ length: 3 }, async () => {
      while (i < missing.length && Date.now() - started < 15000) {
        const c = missing[i++];
        const info = await pokemonCardInfo(c.name, c.ref_id || '').catch(() => null);
        cardInfoCache[k(c.name)] = info || { _miss: Date.now() };
      }
    }));
    await repo.putKV(CARD_INFO_KEY, cardInfoCache).catch(() => {});
  }
  const out = {};
  for (const c of cards) {
    if (BASIC.test(c.name)) out[k(c.name)] = { category: 'energy', energy_type: 'Normal' };
    else if (cardInfoCache[k(c.name)] && !cardInfoCache[k(c.name)]._miss) out[k(c.name)] = cardInfoCache[k(c.name)];
  }
  return out;
}
// Completa los datos que le falten a las cartas de un deck de Pokémon. Devuelve las cartas o null si nada cambió.
async function fillDeckCategories(game, cards) {
  if (game !== 'pokemon') return null;
  const needs = c => !c.category || (c.category === 'pokemon' && !c.stage) || (c.category === 'trainer' && !c.trainer_type);
  if (!cards.some(needs)) return null;
  const info = await cardInfoFor(cards.filter(needs));
  let changed = false;
  for (const c of cards) {
    const i = needs(c) && info[c.name.trim().toLowerCase()];
    if (!i || !Object.keys(i).length) continue;
    if (!c.category && i.category) c.category = i.category;
    for (const f of ['stage', 'evolves_from', 'trainer_type', 'energy_type']) if (!c[f] && i[f]) c[f] = i[f];
    changed = true;
  }
  return changed ? cards : null;
}

// Para el constructor: datos de orden de las cartas que todavía no se guardan (p. ej. recién importadas)
app.post('/api/decks/card-info', requireAuth, async (req, res) => {
  const cards = (Array.isArray(req.body.cards) ? req.body.cards : []).slice(0, 80)
    .map(c => ({ name: str(String(c?.name || ''), 80), ref_id: str(String(c?.ref_id || ''), 80) })).filter(c => c.name);
  res.json({ info: await cardInfoFor(cards) });
});

// Yu-Gi-Oh!: datos de las cartas de un .ydk / ydke:// (por código) o de una lista en texto (por nombre)
app.post('/api/decks/ygo-resolve', requireAuth, async (req, res) => {
  const ids = (Array.isArray(req.body.ids) ? req.body.ids : []).slice(0, 150);
  const names = (Array.isArray(req.body.names) ? req.body.names : []).slice(0, 150).map(n => str(String(n || ''), 100));
  res.json(await ygoResolve({ ids, names }));
});

app.get('/api/decks/:id', async (req, res) => {
  let { d, own } = await readableDeck(req);
  const fixed = await fillDeckCategories(d.game, d.cards.map(c => ({ ...c })));
  if (fixed) d = (await repo.updateDeck(d.id, { name: d.name, game: d.game, description: d.description, is_public: d.is_public, cards: fixed })) || d;
  res.json({ deck: deckOut(d, req.fx, { banlist: d.game === 'yugioh' ? await ygo.banMap() : null }), can_edit: own });
});

app.put('/api/decks/:id', requireAuth, async (req, res) => {
  const d = await ownDeck(req);
  const body = validateDeck(req.body);
  body.cards = (await fillDeckCategories(body.game, body.cards)) || body.cards;
  const saved = await repo.updateDeck(d.id, body);
  if (saved.is_public || d.is_public) community.syncDeck(saved, req.user).catch(() => {});
  res.json({ deck: deckOut(saved, req.fx, { banlist: body.game === 'yugioh' ? await ygo.banMap() : null }) });
});

app.delete('/api/decks/:id', requireAuth, async (req, res) => {
  const d = await ownDeck(req, { allowAdmin: true });
  await repo.deleteDeck(d.id);
  community.syncDeck(d, null, { deleted: true }).catch(() => {});
  res.json({ ok: true });
});

// ---------- Competitivo: metajuego ----------

const META_KEY = 'meta-snapshot-v4';   // v4: referencia a la lista de cada jugador del top 8
const META_PREV_KEY = 'meta-snapshot-v3';   // foto anterior: sirve de base (listas ya leídas) al armar la primera v4
let metaBuilding = null;

// Foto del metajuego. Las visitas siempre reciben la foto guardada (nunca esperan a Limitless); se rehace con
// POST /api/meta/refresh, que llama una tarea programada cada 6 h. Solo si todavía no existe ninguna foto se arma al vuelo.
const META_MIN_REFRESH = 5 * 3600e3;
const POKE_CARDS_KEY = 'pokemon-cards-v1';
const TECHS_KEY = 'pokemon-techs-v2';            // techs contra cada deck (combinación de fuentes, lo que ve la página)
const TECHS_ONLINE_KEY = 'pokemon-techs-online-v1';      // candidatos de los torneos online (con el metajuego)
const TECHS_OFFICIAL_KEY = 'pokemon-techs-official-v1';  // candidatos de los torneos oficiales (Limitless Labs)
const CARD_TEXT_KEY = 'pokemon-card-text-v2';     // texto de cartas (para explicar los techs)
const LABS_KEY = 'meta-labs-matchups-v1';   // enfrentamientos de eventos oficiales ya procesados (Limitless Labs)
const YGO_KEY = 'ygo-snapshot-v1';
const OCG_KEY = 'ygo-ocg-v1';
// Explorador de decks ganadores: un índice por formato que se acumula en cada actualización
const EXPLORER_KEY = fmt => `ygo-explorer-${fmt}-v1`;
async function saveExplorer(fmt, index) {
  if (!index?.decks?.length) return;
  const prev = await repo.getKV(EXPLORER_KEY(fmt)).catch(() => null);
  await repo.putKV(EXPLORER_KEY(fmt), mergeDeckIndex(prev, index.decks, index.info, placeNum)).catch(err => console.error(`explorer ${fmt}:`, err.message));
}
// Meta OCG: se arma con las listas de Japón y Asia y se compara con la foto del TCG y su banlist
let ocgBuilding = null;
function rebuildOcg() {
  ocgBuilding ??= (async () => {
    const [tcg, bl] = await Promise.all([repo.getKV(YGO_KEY).catch(() => null), ygo.getBanlist().catch(() => null)]);
    const idx = await repo.getKV(EXPLORER_KEY('ocg')).catch(() => null);
    const { _index, ...snap } = await buildOcgSnapshot({ tcg, tcgBan: bl?.cards || {}, known: knownLists(idx) });
    // Sin listas (fuente caída o cambiada) no se pisa lo último bueno
    if (!(snap.lists >= 20)) { const prev = await repo.getKV(OCG_KEY).catch(() => null); if (prev) return prev; throw new Error('OCG sin listas'); }
    await repo.putKV(OCG_KEY, snap);
    await saveExplorer('ocg', _index);
    return snap;
  })().finally(() => { ocgBuilding = null; });
  return ocgBuilding;
}
const YGO_TECHS_KEY = 'ygo-techs-v1';            // techs contra cada arquetipo de Yu-Gi-Oh! (YGO Omega)
const YGO_TECHS_WIDE_KEY = 'ygo-techs-v2';       // techs para todos los decks de la tier list (Omega + listas de torneo)
const YGO_TECHS_EXTRA_KEY = 'ygo-techs-omega-extra-v1';   // páginas de Omega de los arquetipos 13 a 24 (se leen cada ~20 h)
let ygoBuilding = null;
function rebuildMeta(cur) {
  if (!metaBuilding) {
    metaBuilding = (async () => {
      const [prevCards, labsCache] = await Promise.all([repo.getKV(POKE_CARDS_KEY).catch(() => null), repo.getKV(LABS_KEY).catch(() => null)]);
      if (!cur) cur = await repo.getKV(META_PREV_KEY).catch(() => null);
      return buildSnapshot({ ...(cur || {}), _cardImages: prevCards?.images, _setIndex: prevCards?._setIndex, _labsCache: labsCache || {} });
    })()
      .then(async ({ _cards, _cardImages, _setIndex, _labsCache, _techs, ...snap }) => {
        await repo.putKV(META_KEY, snap);
        if (_techs) { await repo.putKV(TECHS_ONLINE_KEY, { ..._techs, updated_at: snap.updated_at }); await finalizeTechs(snap).catch(err => console.error('techs:', err.message)); }
        if (_cards) {
          // Un registro de DynamoDB admite 400 KB: si la foto de cartas se acerca, se quitan los arquetipos menos jugados
          const cardsSnap = { ..._cards, updated_at: snap.updated_at };
          while (JSON.stringify(cardsSnap).length > 340000 && cardsSnap.archetypes?.length > 14) cardsSnap.archetypes = cardsSnap.archetypes.slice(0, -1);
          await repo.putKV(POKE_CARDS_KEY, cardsSnap);
        }
        if (_labsCache) await repo.putKV(LABS_KEY, _labsCache);
        return snap;
      })
      .catch(err => { console.error('meta:', err.message); if (cur) return { ...cur, stale: true }; throw err; })
      .finally(() => { metaBuilding = null; });
  }
  return metaBuilding;
}
async function getMetaSnapshot() {
  const cur = await repo.getKV(META_KEY).catch(() => null);
  return cur || rebuildMeta(null);
}
function rebuildYgo(cur) {
  if (!ygoBuilding) {
    ygoBuilding = repo.getKV(EXPLORER_KEY('tcg')).catch(() => null).then(idx => buildYgoSnapshot(cur, { known: knownLists(idx) }))
      .then(async ({ _techs, _decklists, _index, ...snap }) => {
        await saveExplorer('tcg', _index);
        // Las listas de los tops se guardan una vez cada una (para verlas al tocar al jugador)
        const stored = new Set(cur?._stored || []);
        const fresh = Object.entries(_decklists || {}).filter(([id]) => !stored.has(id));
        let i = 0;
        await Promise.all(Array.from({ length: 6 }, async () => {
          while (i < fresh.length) { const [id, d] = fresh[i++]; if (await repo.putKV(`ygo-deck-${id}`, { ...d, updated_at: snap.updated_at }).then(() => true, () => false)) stored.add(id); }
        }));
        snap._stored = [...stored].slice(-800);
        // Un registro de DynamoDB admite 400 KB: si se acerca, se quitan los arquetipos con menos listas
        while (JSON.stringify(snap).length > 360000 && snap.cards?.archetypes?.length > 8) snap.cards.archetypes = snap.cards.archetypes.slice(0, -1);
        await repo.putKV(YGO_KEY, snap);
        if (_techs) await repo.putKV(YGO_TECHS_KEY, { ..._techs, updated_at: snap.updated_at });
        return snap;
      })
      .catch(err => { console.error('ygo meta:', err.message); if (cur) return { ...cur, stale: true }; throw err; })
      .finally(() => { ygoBuilding = null; });
  }
  return ygoBuilding;
}
async function getYgoSnapshot() {
  const cur = await repo.getKV(YGO_KEY).catch(() => null);
  return cur || rebuildYgo(null);
}

app.get('/api/meta', async (_req, res) => {
  const snap = await getMetaSnapshot().catch(() => null);
  if (!snap) throw new HttpError(502, 'No se pudieron obtener las estadísticas de Limitless ahora. Intenta en unos minutos.');
  res.set('Cache-Control', 'public, max-age=300');
  res.json(snap);
});

// Próximos torneos (League Challenges y Cups) en México: calendario de pokedata.ovh guardado 6 h en la base de datos.
// Si la fuente falla se responde con lo último guardado.
const UPCOMING_KEY = 'upcoming-mx-v1';
const UPCOMING_TTL = 6 * 3600e3;
let upcomingBuilding = null;
app.get('/api/events/upcoming', async (_req, res) => {
  const cur = await repo.getKV(UPCOMING_KEY).catch(() => null);
  let data = cur;
  if (!cur || Date.now() - Date.parse(cur.updated_at) > UPCOMING_TTL) {
    upcomingBuilding ??= fetchUpcoming('MX')
      .then(async events => { const snap = { updated_at: new Date().toISOString(), events }; await repo.putKV(UPCOMING_KEY, snap); return snap; })
      .finally(() => { upcomingBuilding = null; });
    data = await upcomingBuilding.catch(err => { console.error('upcoming:', err.message); return cur; });
  }
  if (!data) throw new HttpError(502, 'No se pudo leer el calendario de torneos ahora. Intenta en unos minutos.');
  // Se quitan los que ya pasaron desde la última actualización
  const today = new Date(Date.now() - 6 * 3600e3).toISOString().slice(0, 10);   // hora de México (aprox.)
  res.set('Cache-Control', 'public, max-age=600');
  res.json({ updated_at: data.updated_at, source: 'https://www.pokedata.ovh', events: data.events.filter(e => e.date >= today) });
});

// Combina las fuentes de techs (online + oficiales) y guarda lo que ve la página
async function finalizeTechs(snap) {
  const [on, off] = await Promise.all([repo.getKV(TECHS_ONLINE_KEY).catch(() => null), repo.getKV(TECHS_OFFICIAL_KEY).catch(() => null)]);
  if (!on && !off) return null;
  snap ??= await repo.getKV(META_KEY).catch(() => null);
  // Rivales: los más jugados online y en eventos oficiales
  const rivals = new Map();
  for (const r of on?.rivals || []) rivals.set(r.key, r);
  for (const d of (snap?.official?.decks || []).slice(0, 12)) if (!rivals.has(deckKey(d.name))) rivals.set(deckKey(d.name), { key: deckKey(d.name), name: d.name, icons: d.icons || [] });
  const merged = mergeTechs([{ label: 'online', ...(on || {}) }, { label: 'oficial', ...(off || {}) }], [...rivals.values()].slice(0, 22));
  const out = { ...merged, updated_at: new Date().toISOString(),
    sources: { online: on ? { events: on.events, lists: on.lists } : null, official: off ? { events: off.events } : null } };
  await repo.putKV(TECHS_KEY, out);
  return out;
}
// Parte oficial: listas del día 2 de Regionales/Internacionales (Limitless Labs). Cada llamada avanza unas 400 listas
// y se guarda lo descargado, así que unas cuantas actualizaciones completan los eventos; después solo recalcula.
let techsBuilding = null, techsLastFull = 0;
async function rebuildOfficialTechs() {
  techsBuilding ??= (async () => {
    const events = await updateOfficialTechData({ getKV: k => repo.getKV(k), putKV: (k, v) => repo.putKV(k, v), deadline: Date.now() + 18000 });
    const snap = await repo.getKV(META_KEY).catch(() => null);
    const on = await repo.getKV(TECHS_ONLINE_KEY).catch(() => null);
    const rivals = [...new Set([...(on?.rivals || []).map(r => r.name), ...(snap?.official?.decks || []).slice(0, 12).map(d => d.name)])];
    const off = officialTechs(events, rivals);
    const pending = events.reduce((n, e) => n + e.pending.length, 0);
    await repo.putKV(TECHS_OFFICIAL_KEY, { ...off, events: events.map(e => ({ name: e.name, date: e.date, lists: Object.keys(e.lists).length, games: e.games?.length || 0 })), pending, updated_at: new Date().toISOString() });
    if (!pending) techsLastFull = Date.now();
    await finalizeTechs(snap);
    return { events: events.length, lists: events.reduce((n, e) => n + Object.keys(e.lists).length, 0), pending };
  })().finally(() => { techsBuilding = null; });
  return techsBuilding;
}

// Techs contra cada deck de Pokémon (se calculan junto con el metajuego)
app.get('/api/meta/techs', async (_req, res) => {
  let t = await repo.getKV(TECHS_KEY).catch(() => null);
  if (!t) t = await finalizeTechs().catch(() => null);
  if (!t) throw new HttpError(503, 'Los techs se calculan en la próxima actualización del metajuego. Intenta más tarde.');
  res.set('Cache-Control', 'public, max-age=300');
  res.json(t);
});

// Texto de hasta 10 cartas (por nombre), para explicar por qué funciona un tech. Se guarda en la base de datos.
let cardTextCache = null;
app.get('/api/meta/card-text', async (req, res) => {
  const names = [...new Set(String(req.query.names || '').split('|').map(n => str(n, 80)).filter(Boolean))].slice(0, 18);
  cardTextCache ??= (await repo.getKV(CARD_TEXT_KEY).catch(() => null)) || {};
  const missing = names.filter(n => !textOk(cardTextCache[n.toLowerCase()]));
  if (missing.length) {
    // De 3 en 3: TCGdex rechaza ráfagas de muchas consultas a la vez
    let i = 0;
    await Promise.all(Array.from({ length: 3 }, async () => {
      while (i < missing.length) { const n = missing[i++]; const t = await pokemonCardText(n).catch(() => null); cardTextCache[n.toLowerCase()] = t ? { ...t, _at: Date.now() } : { _miss: Date.now() }; }
    }));
    await repo.putKV(CARD_TEXT_KEY, cardTextCache).catch(() => {});
  }
  const cards = Object.fromEntries(names.map(n => { const e = cardTextCache[n.toLowerCase()]; return [n, e && !e._miss ? e : {}]; }));
  // Si faltó alguna, el navegador no guarda la respuesta (así se reintenta en la siguiente visita)
  res.set('Cache-Control', Object.values(cards).some(c => !c.text) ? 'no-store' : 'public, max-age=86400');
  res.json({ cards });
});

// Lista de un jugador del top 8 de un torneo reciente (se pide a Limitless la primera vez y se guarda).
// Solo se aceptan torneos y jugadores que estén en la foto actual, para no servir de puente a cualquier consulta.
app.get('/api/meta/decklist', async (req, res) => {
  const eventId = str(String(req.query.event || ''), 60), ref = str(String(req.query.ref || ''), 60);
  if (!eventId || !ref) throw new HttpError(400, 'Falta el torneo o el jugador.');
  if (req.query.src === 'ygo') {
    // Yu-Gi-Oh!: lista guardada al actualizar el metajuego; las imágenes se guardan en nuestro almacenamiento la primera vez
    if (!/^\d{1,12}$/.test(ref)) throw new HttpError(400, 'Lista no válida.');
    const snap = await getYgoSnapshot().catch(() => null);
    const ev = snap?.tournaments?.list?.find(e => e.id === eventId);
    if (!ev?.top?.some(x => x.ref === ref)) throw new HttpError(404, 'Esa lista no está en los torneos recientes.');
    const key = `ygo-deck-${ref}`;
    const d = await repo.getKV(key).catch(() => null);
    if (!d?.list?.length) throw new HttpError(404, 'Esta lista aún no está disponible; intenta después de la próxima actualización.');
    // Imágenes: la pequeña y la grande de cada carta se guardan en nuestro almacenamiento antes de responder
    // (pedirlas todas a la vez desde el navegador rebasa el límite de YGOPRODeck y algunas no cargaban).
    // Si YGOPRODeck no tiene la imagen con esa id, se busca la carta por nombre en la base completa.
    if (!d.img_v2) {
      const ids = [...new Set(d.list.map(x => String(x[3] || '')).filter(id => /^\d{1,10}$/.test(id)))];
      const r = await ygoDb.prewarm(ids.flatMap(id => [['small', id], ['full', id]]), 9000);
      const bad = new Set(r.failed_ids.filter(k => k.startsWith('small/')).map(k => k.slice(6)));
      const map = { ...(d.img_map || {}) };
      let pending = 0;
      for (const [, name, , id] of d.list) {
        if (!bad.has(String(id))) continue;
        const alt = await ygoDb.idByName(name).catch(() => null);
        if (alt && alt !== String(id) && (await ygoDb.prewarm([['small', alt], ['full', alt]], 3000)).failed === 0) map[id] = alt;
        else pending++;   // se vuelve a intentar la próxima vez que alguien abra la lista
      }
      d.img_map = map;
      d.img_v2 = r.done && !pending;
      await repo.putKV(key, d).catch(() => {});
    }
    const imgOf = id => { const v = d.img_map?.[id] ?? String(id || ''); return /^\d{1,10}$/.test(v) ? `/img/ygo/small/${v}.jpg` : ''; };
    // Datos de cada carta para el resumen y los botones de la lista: precio (USD), copias permitidas en la banlist y si es hand trap
    const [db, ban] = await Promise.all([ygoDb.load().catch(() => null), banById().catch(() => ({}))]);
    const info = (id, name) => {
      const c = db?.byId?.get(String(d.img_map?.[id] || id)) || db?.byName?.get(String(name).toLowerCase());
      const cid = c ? String(c.id) : String(id);
      return { c: cid, p: c?.p || 0, l: ban[cid] ?? ban[String(id)] ?? 3, ht: HAND_TRAPS.has(String(name).toLowerCase()) ? 1 : 0, k: c?.k || '' };
    };
    res.set('Cache-Control', d.img_v2 ? 'public, max-age=3600' : 'no-store');
    return res.json({ list: d.list.map(([n, name, cat, id]) => [n, name, cat, imgOf(id), id, info(id, name)]), url: d.url || null });
  }
  const src = req.query.src === 'online' ? 'online' : 'official';
  const snap = await getMetaSnapshot().catch(() => null);
  const ev = snap?.[src]?.list?.find(e => String(e.id) === eventId);
  const entry = ev?.top?.find(x => String(x.ref) === ref);
  if (!entry) throw new HttpError(404, 'Esa lista no está en los torneos recientes.');
  res.set('Cache-Control', 'public, max-age=86400');
  if (src === 'official') {
    if (!/^\d{1,12}$/.test(ref)) throw new HttpError(400, 'Lista no válida.');
    const key = `decklist-off-${ref}`;
    let list = (await repo.getKV(key).catch(() => null))?.list;
    if (!list) {
      list = await fetchOfficialList(ref).catch(() => null);
      if (!list?.length) throw new HttpError(502, 'Limitless no respondió; intenta en un momento.');
      await repo.putKV(key, { list, updated_at: new Date().toISOString() });
    }
    return res.json({ list });
  }
  const key = `decklist-on-${eventId}`;
  let lists = (await repo.getKV(key).catch(() => null))?.lists;
  if (!lists) {
    lists = await fetchOnlineLists(eventId).catch(() => null);
    if (!lists) throw new HttpError(502, 'Limitless no respondió; intenta en un momento.');
    await repo.putKV(key, { lists, updated_at: new Date().toISOString() });
  }
  if (!lists[ref]?.length) throw new HttpError(404, 'Este jugador no publicó su lista.');
  res.json({ list: lists[ref] });
});

// Hand traps más comunes (se activan desde la mano en el turno del rival); para el resumen de cada lista
const HAND_TRAPS = new Set(['ash blossom & joyous spring', 'maxx "c"', 'effect veiler', 'ghost ogre & snow rabbit', 'ghost belle & haunted mansion',
  'ghost mourner & moonlit chill', 'droll & lock bird', 'nibiru, the primal being', 'd.d. crow', 'psy-framegear gamma', 'infinite impermanence',
  'mulcharmy purulia', 'mulcharmy fuwalos', 'mulcharmy meowls', 'dimension shifter', 'artifact lancea', 'skull meister', 'contact "c"',
  'retaliating "c"', 'bystial magnamhut', 'bystial druiswurm', 'dominus impulse', 'dominus purge', 'fantastical dragon phantazmay',
  'ghost sister & spooky dogwood', 'gnomaterial', 'herald of orange light', 'token collector']);

// Cartas de las listas del top de los torneos recientes de Yu-Gi-Oh! (se calcula una vez por foto del metajuego)
let tournamentIdsMemo = { at: null, ids: [] };
async function tournamentCardIds(snap) {
  if (tournamentIdsMemo.at === snap.updated_at) return tournamentIdsMemo.ids;
  const refs = [...new Set((snap.tournaments?.list || []).flatMap(ev => (ev.top || []).map(x => x.ref)).filter(r => /^\d{1,12}$/.test(String(r || ''))))];
  const ids = new Set();
  let i = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (i < refs.length) {
      const d = await repo.getKV(`ygo-deck-${refs[i++]}`).catch(() => null);
      for (const x of d?.list || []) { const id = String(d.img_map?.[x[3]] || x[3] || ''); if (/^\d{1,10}$/.test(id)) ids.add(id); }
    }
  }));
  tournamentIdsMemo = { at: snap.updated_at, ids: [...ids] };
  return tournamentIdsMemo.ids;
}

// Rehace la foto si tiene más de 5 h (cualquiera puede llamarlo: como mucho provoca una actualización cada 5 h).
// Un administrador puede forzarla con ?force=1.
// ?part=pokemon (por defecto) o ?part=yugioh: cada parte se actualiza por separado (la función tiene 30 s)
app.post('/api/meta/refresh', async (req, res) => {
  // Base completa de cartas de Yu-Gi-Oh!: un paso por llamada hasta que done = true (solo si cambió la versión)
  // Imágenes de toda la base de cartas (por partes, ~20 s por llamada)
  if (req.query.part === 'ygoimgs') {
    const r = await ygoDb.prewarmAll(20000);
    // Con las cartas listas, también la imagen del producto de los 300 sets más recientes (la lista de sets)
    if (r.done) {
      const sets = await repo.getKV('ygo-sets-v1').catch(() => null);
      r.sets = await ygoDb.prewarm((sets?.list || []).slice(0, 300).filter(s => s.code).map(s => ['set', s.code]), 12000);
    }
    // Y la imagen grande de las cartas que se juegan en el meta (las listas de deck la muestran a buen tamaño).
    // Solo cuando los sets ya no bajaron nada, para no pasar de los 30 s que espera CloudFront.
    if (r.done && r.sets?.done && !r.sets.fetched) {
      const snap = await getYgoSnapshot().catch(() => null);
      const ids = [...new Set([...(snap?.cards?.main || []), ...(snap?.cards?.extra || []), ...(snap?.cards?.side || [])].map(c => String(c.id)))];
      r.full = await ygoDb.prewarm(ids.filter(id => /^\d+$/.test(id)).map(id => ['full', id]), 12000);
    }
    return res.json({ ok: true, part: 'ygoimgs', ...r });
  }
  // Precios por edición de Yu-Gi-Oh! (TCGplayer vía tcgcsv): una vuelta a todos los sets al día, por partes
  // Techs para todos los decks de la tier list (después de part=yugioh)
  if (req.query.part === 'ygotechs') {
    const snap = await getYgoSnapshot().catch(() => null);
    const base = await repo.getKV(YGO_TECHS_KEY).catch(() => null);
    if (!snap || !base) return res.json({ ok: false, part: 'ygotechs', error: 'Aún no hay foto del metajuego de Yu-Gi-Oh!.' });
    const prevExtra = await repo.getKV(YGO_TECHS_EXTRA_KEY).catch(() => null);
    const { result, extra } = await buildYgoTechsWide({ snap, archs: buildArchetypes(snap), base, prevExtra, budgetMs: 22000 });
    if (extra !== prevExtra) await repo.putKV(YGO_TECHS_EXTRA_KEY, extra).catch(() => {});
    if (result.decks.length) await repo.putKV(YGO_TECHS_WIDE_KEY, { ...result, images: base.images || {}, updated_at: new Date().toISOString() });
    return res.json({ ok: true, part: 'ygotechs', decks: result.decks.length, omega_decks: result.omega_decks });
  }
  // Regionales oficiales de México (lista LATAM de KONAMI)
  if (req.query.part === 'reveals') { const r = await rebuildReveals(); return res.json({ ok: true, part: 'reveals', sets: r.sets.length, waiting: r.waiting.length }); }
  if (req.query.part === 'banhist') { const h = await rebuildBanHist(); return res.json({ ok: true, part: 'banhist', tcg: h.tcg.length, ocg: h.ocg.length }); }
  if (req.query.part === 'ocg') {
    const cur = await repo.getKV(OCG_KEY).catch(() => null);
    const hasIndex = !!(await repo.getKV(EXPLORER_KEY('ocg')).catch(() => null));
    if (cur && hasIndex && !(req.query.force === '1' && isAdmin(req.user)) && Date.now() - Date.parse(cur.updated_at) < META_MIN_REFRESH)
      return res.json({ ok: true, part: 'ocg', refreshed: false, updated_at: cur.updated_at });
    const snap = await rebuildOcg();
    return res.json({ ok: true, part: 'ocg', refreshed: true, lists: snap.lists, updated_at: snap.updated_at });
  }
  if (req.query.part === 'ygoevents') { const r = await community.refreshOfficial(); return res.json({ ok: true, part: 'ygoevents', events: r.items.length }); }
  if (req.query.part === 'ygoprices') return res.json({ ok: true, part: 'ygoprices', ...(await refreshPrices(20000)) });
  if (req.query.part === 'ygodb') return res.json({ ok: true, part: 'ygodb', ...(await ygoDb.refresh({ force: req.query.force === '1' && isAdmin(req.user) })) });
  // Arte de cada arquetipo de la tier list y las imágenes (pequeña y grande) de las listas de los torneos recientes:
  // se guardan antes de que alguien las pida. Avanza ~20 s por llamada hasta done = true.
  if (req.query.part === 'ygoart') {
    const snap = await getYgoSnapshot().catch(() => null);
    const faces = snap ? buildArchetypes(snap).map(a => String(a.face || '')).filter(id => /^\d+$/.test(id)) : [];
    const deckIds = snap ? await tournamentCardIds(snap) : [];
    // Portadas de los decks del top (se muestran recortadas en círculo: se usa el arte)
    const covers = snap ? [...new Set((snap.tournaments?.list || []).flatMap(ev => (ev.top || []).map(x => String(x.cover || ''))).filter(id => /^\d+$/.test(id)))] : [];
    const items = [...faces.flatMap(id => [['art', id], ['small', id]]), ...covers.map(id => ['art', id]), ...deckIds.map(id => ['small', id]), ...deckIds.map(id => ['full', id])];
    const { failed_ids, ...r } = await ygoDb.prewarm(items, 20000);
    return res.json({ ok: true, part: 'ygoart', archetypes: faces.length, deck_cards: deckIds.length, ...r });
  }
  if (req.query.part === 'techs') {
    // Si ya está todo descargado, como mucho una vez por hora (cualquiera puede llamarlo)
    if (!techsBuilding && techsLastFull && Date.now() - techsLastFull < 3600e3 && !(req.query.force === '1' && isAdmin(req.user)))
      return res.json({ ok: true, part: 'techs', refreshed: false });
    return res.json({ ok: true, part: 'techs', ...(await rebuildOfficialTechs()) });
  }
  const ygo = req.query.part === 'yugioh';
  const key = ygo ? YGO_KEY : META_KEY;
  const cur = await repo.getKV(key).catch(() => null);
  const force = req.query.force === '1' && isAdmin(req.user);
  // (Si el explorador de decks aún no tiene índice, se arma aunque la foto sea reciente)
  const needIndex = ygo && (!(await repo.getKV(EXPLORER_KEY('tcg')).catch(() => null)) || !(cur?.omega_ladder?.decks?.length && cur?.cards?.archetypes?.length));
  if (cur && !force && !needIndex && Date.now() - Date.parse(cur.updated_at) < META_MIN_REFRESH)
    return res.json({ ok: true, part: ygo ? 'yugioh' : 'pokemon', refreshed: false, updated_at: cur.updated_at });
  const snap = await (ygo ? rebuildYgo(cur) : rebuildMeta(cur));
  res.json({ ok: true, part: ygo ? 'yugioh' : 'pokemon', refreshed: !snap.stale, partial: !!snap.partial, updated_at: snap.updated_at });
});

// Metajuego de Yu-Gi-Oh! (Omega + YGOPRODeck)
app.get('/api/meta/yugioh', async (_req, res) => {
  const snap = await getYgoSnapshot().catch(() => null);
  if (!snap) throw new HttpError(502, 'No se pudieron obtener las estadísticas de Yu-Gi-Oh! ahora. Intenta en unos minutos.');
  const { _info, _stored, cards, ...rest } = snap;
  res.set('Cache-Control', 'public, max-age=300');
  res.json(rest);
});

// Historial de la banlist (TCG y OCG) y cartas en riesgo
// Cartas reveladas de los próximos sets del TCG
const REVEALS_KEY = 'ygo-reveals-v1';
let revealsBuilding = null;
function rebuildReveals() {
  revealsBuilding ??= (async () => {
    const [ocg, snap, idx, db] = await Promise.all([repo.getKV(OCG_KEY).catch(() => null), repo.getKV(YGO_KEY).catch(() => null),
      repo.getKV(EXPLORER_KEY('tcg')).catch(() => null), ygoDb.load().catch(() => null)]);
    const usage = new Map();
    if (idx?.decks?.length) { const t = topCards(idx); for (const c of [...t.main, ...t.extra, ...t.side]) if (!usage.has(c.id) || usage.get(c.id).pct < c.pct) usage.set(c.id, { pct: c.pct, decks: c.decks }); }
    const tcgDecks = (() => { try { return snap ? buildArchetypes(snap).map(a => ({ name: a.name, tier: a.tier, power: a.power, face: a.face })) : []; } catch { return []; } })();
    const r = await buildReveals({ ocg, tcgDecks, usage, priceOf: id => db?.byId?.get(String(id))?.p || 0 });
    await repo.putKV(REVEALS_KEY, r);
    return r;
  })().finally(() => { revealsBuilding = null; });
  return revealsBuilding;
}
app.get('/api/ygo/reveals', async (req, res) => {
  let r = await repo.getKV(REVEALS_KEY).catch(() => null);
  if (!r) r = await rebuildReveals().catch(err => { console.error('reveals:', err.message); return null; });
  else if (Date.now() - Date.parse(r.updated_at) > 12 * 3600e3) rebuildReveals().catch(err => console.error('reveals:', err.message));
  if (!r) throw new HttpError(502, 'No se pudieron leer los próximos sets ahora. Intenta en unos minutos.');
  res.set('Cache-Control', 'public, max-age=900');
  res.json({ ...r, fx: fxInfo(req.fx), sets: r.sets.map(s => ({ ...s, cards: s.cards.map(c => ({ ...c, mxn: toMxn(c.price, req.fx) })) })) });
});

const BANHIST_KEY = 'ygo-banhist-v1';
let banHistBuilding = null;
function rebuildBanHist() {
  banHistBuilding ??= (async () => {
    const prev = await repo.getKV(BANHIST_KEY).catch(() => null);
    const h = await buildBanHistory(prev);
    await repo.putKV(BANHIST_KEY, h);
    return h;
  })().finally(() => { banHistBuilding = null; });
  return banHistBuilding;
}
app.get('/api/ygo/banlist/history', async (_req, res) => {
  let h = await repo.getKV(BANHIST_KEY).catch(() => null);
  if (!h) h = await rebuildBanHist().catch(err => { console.error('banhist:', err.message); return null; });
  else if (Date.now() - Date.parse(h.updated_at) > 24 * 3600e3) rebuildBanHist().catch(err => console.error('banhist:', err.message));
  if (!h) throw new HttpError(502, 'No se pudo leer el historial de la banlist ahora. Intenta en unos minutos.');
  const [tcg, db] = await Promise.all([repo.getKV(YGO_KEY).catch(() => null), ygoDb.load().catch(() => null)]);
  const arch = id => db?.byId?.get(String(id))?.ar || '';
  const nm = id => h.names[id]?.[0] || db?.byId?.get(String(id))?.n || `Carta ${id}`;
  const expand = r => ({ ...r, changes: r.changes.map(c => ({ ...c, name: nm(c.id), kind: h.names[c.id]?.[1] || '', arch: arch(c.id) }))
    .sort((a, b) => a.to - b.to || a.name.localeCompare(b.name)) });
  // Cada cuánto sale una banlist TCG (promedio de las últimas 8) y cuándo tocaría la siguiente
  const ds = h.tcg.map(r => Date.parse(r.date)).slice(0, 9);
  const gaps = ds.slice(0, -1).map((d, i) => (d - ds[i + 1]) / 864e5);
  const avg = gaps.length ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : null;
  res.set('Cache-Control', 'public, max-age=1800');
  res.json({
    updated_at: h.updated_at, tcg: h.tcg.map(expand), ocg: h.ocg.map(expand),
    risk: riskList(h, tcg, arch).map(c => ({ ...c, arch: arch(c.id) })), comeback: comebackList(h),
    cadence: avg && ds[0] ? { avg_days: avg, last: h.tcg[0].date, next: new Date(ds[0] + avg * 864e5).toISOString().slice(0, 10) } : null,
    meta_lists: tcg?.tournaments?.lists || 0,
  });
});

// ¿Qué deck puedo armar con mi colección? (núcleo de cada arquetipo y la lista ganadora más cercana)
app.get('/api/collection/buildable', requireAuth, async (req, res) => {
  const [coll, snap, idx, db] = await Promise.all([
    repo.getKV(`collection-${req.user.id}`).catch(() => null), repo.getKV(YGO_KEY).catch(() => null),
    repo.getKV(EXPLORER_KEY('tcg')).catch(() => null), ygoDb.load().catch(() => null)]);
  if (!snap?.cards?.archetypes?.length) throw new HttpError(503, 'El meta de Yu-Gi-Oh! se está actualizando; intenta en unos minutos.');
  const archInfo = (() => { try { return buildArchetypes(snap); } catch { return []; } })();
  const r = buildable({ collection: coll?.cards || {}, snap, idx, db, archInfo });
  const mxn = usd => toMxn(usd, req.fx);
  const withMxn = c => ({ ...c, mxn: mxn(c.usd), missing: c.missing.map(m => ({ ...m, mxn: mxn(m.usd) })) });
  res.set('Cache-Control', 'no-store');
  res.json({ ...r, fx: fxInfo(req.fx), meta_lists: idx?.decks?.length || 0,
    archetypes: r.archetypes.map(a => ({ ...a, core: withMxn(a.core), best: a.best && withMxn(a.best) })),
    key_cards: r.key_cards.map(k => ({ ...k, mxn: mxn(k.usd) })) });
});

// Explorador de decks ganadores: el índice completo (el navegador filtra) y cada lista con sus imágenes
app.get('/api/meta/yugioh/explorer', async (req, res) => {
  const fmt = req.query.fmt === 'ocg' ? 'ocg' : 'tcg';
  const idx = await repo.getKV(EXPLORER_KEY(fmt)).catch(() => null);
  if (!idx) throw new HttpError(404, 'El explorador se está preparando: vuelve en un rato, después de la próxima actualización del metajuego.');
  // Nombre en español de cada carta (para buscar también así)
  const db = await ygoDb.load().catch(() => null);
  res.set('Cache-Control', 'public, max-age=600');
  res.json({ fmt, ...idx, cards: idx.cards.map(c => [...c, db?.byId?.get(c[0])?.name_es || db?.byId?.get(c[0])?.es || '']) });
});
app.get('/api/meta/yugioh/explorer/deck', async (req, res) => {
  const fmt = req.query.fmt === 'ocg' ? 'ocg' : 'tcg';
  const id = String(req.query.id || '');
  if (!/^\d{1,12}$/.test(id)) throw new HttpError(400, 'Lista no válida.');
  const idx = await repo.getKV(EXPLORER_KEY(fmt)).catch(() => null);
  const r = idx && deckFromIndex(idx, id);
  if (!r) throw new HttpError(404, 'Esa lista ya no está en el explorador.');
  // Las imágenes pequeñas se guardan antes de responder (pedir 40 de golpe a YGOPRODeck rebasa su límite)
  const ids = [...new Set(r.list.map(x => x[3]))];
  await ygoDb.prewarm(ids.map(i => ['small', i]), 8000).catch(() => null);
  const [db, ban] = await Promise.all([ygoDb.load().catch(() => null), banById().catch(() => ({}))]);
  const info = (cid, name) => {
    const c = db?.byId?.get(String(cid)) || db?.byName?.get(String(name).toLowerCase());
    const k = c ? String(c.id) : String(cid);
    return { c: k, p: c?.p || 0, l: fmt === 'tcg' ? ban[k] ?? 3 : 3, ht: HAND_TRAPS.has(String(name).toLowerCase()) ? 1 : 0, k: c?.k || '' };
  };
  res.set('Cache-Control', 'public, max-age=3600');
  res.json({ list: r.list.map(([n, name, cat, cid]) => [n, name, cat, `/img/ygo/small/${cid}.jpg`, cid, info(cid, name)]), url: r.deck.u, archetype: r.deck.a, player: r.deck.w });
});

// Meta de OCG (el adelanto del TCG): si la foto tiene más de 12 h se entrega igual y se rehace por detrás
app.get('/api/meta/yugioh/ocg', async (_req, res) => {
  let snap = await repo.getKV(OCG_KEY).catch(() => null);
  if (!snap) snap = await rebuildOcg().catch(err => { console.error('ocg:', err.message); return null; });
  else if (Date.now() - Date.parse(snap.updated_at) > 12 * 3600e3) rebuildOcg().catch(err => console.error('ocg:', err.message));
  if (!snap) throw new HttpError(502, 'No se pudo obtener el meta de OCG ahora. Intenta en unos minutos.');
  res.set('Cache-Control', 'public, max-age=600');
  res.json(snap);
});

// Techs contra cada arquetipo de Yu-Gi-Oh! (cartas que le bajan el % de victorias, con razones y su lista de referencia)
app.get('/api/meta/yugioh/techs', async (_req, res) => {
  let techs = await repo.getKV(YGO_TECHS_WIDE_KEY).catch(() => null) || await repo.getKV(YGO_TECHS_KEY).catch(() => null);
  if (!techs) { await getYgoSnapshot().catch(() => null); techs = await repo.getKV(YGO_TECHS_KEY).catch(() => null); }
  if (!techs) throw new HttpError(502, 'Aún no hay techs de Yu-Gi-Oh!. Intenta en unos minutos.');
  // Para cada tech: en qué % de las listas de torneo recientes va en el main y en el side, y su precio más bajo
  const snap = await getYgoSnapshot().catch(() => null);
  const pctOf = list => new Map((list || []).map(c => [String(c.name).toLowerCase(), c.pct]));
  const side = pctOf(snap?.cards?.side), main = pctOf(snap?.cards?.main);
  const db = await ygoDb.load().catch(() => null);
  const fx = await getUsdMxn().catch(() => null);
  const extra = {};
  for (const c of [...Object.values(techs.techs || {}).flat(), ...Object.values(techs.avoid || {}).flat()]) {
    if (extra[c.id]) continue;
    const k = String(c.name).toLowerCase();
    extra[c.id] = { side: side.get(k) || 0, main: main.get(k) || 0, price_mxn: toMxn(db?.byId?.get(String(c.id))?.p ?? db?.byName?.get(k)?.p, fx) };
  }
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ ...techs, card_info: extra, tourney_lists: snap?.cards?.lists || 0 });
});

// Tier list de Pokémon (eventos oficiales + torneos online, como la de Yu-Gi-Oh!) y ficha de cada deck
async function pokeTierData() {
  const meta = await getMetaSnapshot().catch(() => null);
  if (!meta) throw new HttpError(502, 'No se pudieron obtener las estadísticas de Limitless ahora. Intenta en unos minutos.');
  const cards = await repo.getKV(POKE_CARDS_KEY).catch(() => null);
  return { meta, cards };
}
app.get('/api/meta/pokemon/decks', async (_req, res) => {
  const { meta, cards } = await pokeTierData();
  const list = buildPokeDecks(meta, cards);
  const icons = new Set(list.flatMap(a => a.icons));
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ updated_at: meta.updated_at, list, sprites: Object.fromEntries(Object.entries(meta.sprites || {}).filter(([k]) => icons.has(k))),
    official: { events: meta.official?.events || 0, total: meta.official?.total || 0 }, online: { events: meta.online?.events || 0, total: meta.online?.total || 0 },
    predictions: (meta.official?.predictions || []).slice(0, 8) });
});
app.get('/api/meta/pokemon/deck', async (req, res) => {
  const { meta, cards } = await pokeTierData();
  const techs = await repo.getKV(TECHS_KEY).catch(() => null);
  const d = pokeDeckDetail(meta, cards, techs, String(req.query.name || '').slice(0, 80));
  if (!d) throw new HttpError(404, 'Ese deck no aparece en el metajuego reciente.');
  const icons = new Set([...d.icons, ...d.matchups.flatMap(m => (meta.official?.decks || []).concat(meta.online?.decks || []).find(x => x.name === m.vs)?.icons || [])]);
  res.set('Cache-Control', 'public, max-age=300');
  res.json({ updated_at: meta.updated_at, deck: d, sprites: Object.fromEntries(Object.entries(meta.sprites || {}).filter(([k]) => icons.has(k))) });
});

// Calendario de sets de Pokémon (TCGdex, se revisa cada 24 h) y cartas de cada set con su uso en el meta
const PKM_SETS_KEY = 'pokemon-sets-v1';
let pkmSetsBuilding = null;
app.get('/api/pokemon/sets', async (_req, res) => {
  const cur = await repo.getKV(PKM_SETS_KEY).catch(() => null);
  let data = cur;
  if (!cur || Date.now() - Date.parse(cur.updated_at) > 24 * 3600e3) {
    pkmSetsBuilding ??= fetchPkmSets(cur).then(async sets => { if (!sets.length) throw new Error('sin sets');
      const snap = { updated_at: new Date().toISOString(), sets }; await repo.putKV(PKM_SETS_KEY, snap); return snap; }).finally(() => { pkmSetsBuilding = null; });
    data = cur ? (pkmSetsBuilding.catch(() => null), cur) : await pkmSetsBuilding.catch(err => { console.error('pkm sets:', err.message); return null; });
  }
  if (!data) throw new HttpError(502, 'No se pudo leer la lista de sets de Pokémon ahora. Intenta en unos minutos.');
  res.set('Cache-Control', 'public, max-age=3600');
  res.json({ ...data, sets: data.sets.map(x => ({ ...x, type: pkmSetType(x) })) });
});
app.get('/api/pokemon/sets/:id', async (req, res) => {
  const id = str(req.params.id, 20);
  if (!/^[a-z0-9.-]+$/i.test(id)) throw new HttpError(404, 'Set no encontrado.');
  const key = `pokemon-set-${id.toLowerCase()}`;
  let d = await repo.getKV(key).catch(() => null);
  if (!d || Date.now() - Date.parse(d.updated_at) > 3 * 86400e3) {
    const fresh = await fetchPkmSet(id).catch(() => null);
    if (fresh) { d = { ...fresh, updated_at: new Date().toISOString() }; await repo.putKV(key, d).catch(() => {}); }
  }
  if (!d) throw new HttpError(404, 'Set no encontrado.');
  // Uso en el meta: % de listas recientes que juegan cada carta de este set (por código de expansión y número)
  const usage = await repo.getKV(POKE_CARDS_KEY).catch(() => null);
  const meta = {};
  if (d.set.code) for (const c of usage?.overall || []) if (c.set === d.set.code) meta[String(Number(c.number))] = { pct: c.pct, avg: c.avg };
  res.set('Cache-Control', 'public, max-age=3600');
  res.json({ ...d, cards: d.cards.map(c => ({ ...c, meta: meta[String(Number(c.n))] || null })), lists: usage?.lists || 0 });
});

// Cartas más usadas (staples, side deck, techs por arquetipo)
app.get('/api/meta/cards', async (req, res) => {
  res.set('Cache-Control', 'public, max-age=300');
  if (req.query.game === 'yugioh') {
    const snap = await getYgoSnapshot().catch(() => null);
    if (!snap?.cards) throw new HttpError(502, 'Aún no hay datos de cartas de Yu-Gi-Oh!. Intenta en unos minutos.');
    return res.json({ game: 'yugioh', updated_at: snap.updated_at, ...snap.cards, images: snap.images });
  }
  let cards = await repo.getKV(POKE_CARDS_KEY).catch(() => null);
  if (!cards) { await getMetaSnapshot().catch(() => null); cards = await repo.getKV(POKE_CARDS_KEY).catch(() => null); }
  if (!cards) throw new HttpError(502, 'Aún no hay datos de cartas de Pokémon. Intenta en unos minutos.');
  const { _setIndex, ...rest } = cards;
  res.json({ game: 'pokemon', ...rest });
});

// ---------- Competitivo: registro personal de partidas ----------

const RESULTS = ['W', 'L', 'T'];
function validateMatchLog(body) {
  // Juego y plataforma: Pokémon (TCG Live o física) y Yu-Gi-Oh! (Duelingbook, YGO Omega o física)
  const game = body.game === 'yugioh' ? 'yugioh' : 'pokemon';
  const source = body.source === 'online' ? 'online' : 'physical';
  const platform = source === 'physical' ? 'physical' : game === 'pokemon' ? 'ptcgl' : body.platform === 'duelingbook' ? 'duelingbook' : 'omega';
  const date = str(body.played_at, 10);
  const played_at = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) ? date : new Date().toISOString().slice(0, 10);
  const prizes = v => (v !== null && v !== '' && Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 6 ? Number(v) : null);
  const games = (Array.isArray(body.games) ? body.games : []).slice(0, 3)
    .map(g => ({ result: RESULTS.includes(g?.result) && !(game === 'yugioh' && g.result === 'T') ? g.result : null, first: g?.first === true ? true : g?.first === false ? false : null,
                 ...(game === 'pokemon' ? { prizes_me: prizes(g?.prizes_me), prizes_opp: prizes(g?.prizes_opp) } : { handtraps: Number.isInteger(Number(g?.handtraps)) && g?.handtraps !== '' && g?.handtraps != null ? Math.max(0, Math.min(10, Number(g.handtraps))) : null,
                    turns: Number.isInteger(Number(g?.turns)) && Number(g?.turns) > 0 ? Math.min(99, Number(g.turns)) : null }) }))
    .filter(g => g.result);
  const m = {
    source, platform, played_at, format: body.format === 'bo3' ? 'bo3' : 'bo1',
    event: str(body.event, 80), my_deck: str(body.my_deck, 60), opp_deck: str(body.opp_deck, 60), opp_name: str(body.opp_name, 40),
    notes: str(body.notes, 2000), games, game, side_notes: game === 'yugioh' ? str(body.side_notes, 1000) : '',
  };
  // Partida online: se lee el log en el servidor (perspectiva: el jugador elegido o el dueño de la mano inicial)
  const log = typeof body.log === 'string' ? body.log.slice(0, 200000) : '';
  if (platform === 'duelingbook' && log) {
    // Duelingbook: el resultado de cada duelo sale del log (quién eligió ir primero, quién se rindió o llegó a 0 LP)
    const text = toLogText(log).slice(0, 200000);
    const st = parseDuelingbook(text);
    const me = st.players.includes(body.me_name) ? body.me_name : st.players[0];
    const gs = st.players.length === 2 ? gamesFor(st, me) : [];
    if (!gs.length) throw new HttpError(400, 'No se reconoció el log. Ábrelo en Duelingbook (cambia "replay" por "log" en el enlace), cópialo completo y pégalo aquí.');
    Object.assign(m, { me_name: me, opp_name: m.opp_name || st.players.find(p => p !== me), games: gs.slice(0, 3), format: gs.length > 1 ? 'bo3' : 'bo1',
      turns: gs.reduce((a, g) => a + (g.turns || 0), 0), log: text });
  }
  if (platform === 'ptcgl' && log) {
    const st = parseLog(log);
    if (st.players.length < 2 || !st.turns.length) throw new HttpError(400, 'No se reconoció el log. Cópialo completo desde Pokémon TCG Live (historial de la partida).');
    const me = st.players.includes(body.me_name) ? body.me_name : st.me;
    const opp = st.players.find(p => p !== me);
    Object.assign(m, {
      me_name: me, opp_name: m.opp_name || opp, turns: st.turns.length, reason: st.reason || '',
      mulligans_me: st.mulligans[me] || 0, mulligans_opp: st.mulligans[opp] || 0,
    });
    if (!games.length) m.games = [{ result: st.winner ? (st.winner === me ? 'W' : 'L') : 'T', first: st.first ? st.first === me : null,
                                     prizes_me: st.prizes[me] ?? null, prizes_opp: st.prizes[opp] ?? null }];
    m.log = log;
  }
  if (!m.games.length) throw new HttpError(400, 'Indica el resultado de la partida.');
  // Resultado del match: Bo1 = el juego; Bo3 = quien gane 2
  const w = m.games.filter(g => g.result === 'W').length, l = m.games.filter(g => g.result === 'L').length;
  m.result = m.format === 'bo1' ? m.games[0].result : w > l ? 'W' : l > w ? 'L' : 'T';
  m.went_first = m.games[0].first;
  return m;
}

async function ownMatchLog(req) {
  const m = await repo.getMatchLog(str(req.params.id, 40));
  if (!m || !sameId(m.user_id, req.user.id)) throw new HttpError(404, 'Partida no encontrada.');
  return m;
}

app.get('/api/my-matches', requireAuth, async (req, res) => {
  res.json({ matches: await repo.listMatchLogs(req.user.id) });
});
app.post('/api/my-matches', requireAuth, async (req, res) => {
  const mine = await repo.listMatchLogs(req.user.id);
  if (mine.length >= 1000) throw new HttpError(400, 'Llegaste al máximo de 1000 partidas guardadas.');
  res.status(201).json({ match: await repo.createMatchLog(req.user.id, validateMatchLog(req.body)) });
});
app.get('/api/my-matches/:id', requireAuth, async (req, res) => {
  res.json({ match: await ownMatchLog(req) });
});
app.put('/api/my-matches/:id', requireAuth, async (req, res) => {
  const cur = await ownMatchLog(req);
  const m = validateMatchLog({ ...cur, ...req.body, log: req.body.log ?? cur.log });
  res.json({ match: await repo.updateMatchLog(cur.id, m) });
});
app.delete('/api/my-matches/:id', requireAuth, async (req, res) => {
  const cur = await ownMatchLog(req);
  await repo.deleteMatchLog(cur.id);
  res.json({ ok: true });
});

// ---------- Perfiles públicos y estadísticas ----------

app.get('/api/users/:username', async (req, res) => {
  const user = await repo.findUserByUsername(str(req.params.username, 30));
  if (!user || (user.blocked && !isAdmin(req.user))) throw new HttpError(404, 'Usuario no encontrado.');
  const [listings, decks] = await Promise.all([
    repo.listListings({ userId: user.id, onlyAvailable: true }), repo.listDecks(user.id, { onlyPublic: true }),
  ]);
  res.json({ user: publicUser(user), listings: listings.map(l => listingOut(l, req.fx)),
             decks: decks.map(d => deckOut(d, req.fx, { withCards: false })) });
});

// Cifras del mercado (cartas en venta por juego, vendedores y usuarios): solo administradores
app.get('/api/stats', requireAdmin, async (_req, res) => res.json(await repo.stats()));

// ---------- Administración (solo administradores) ----------

// Resumen, usuarios con sus totales y todas las publicaciones (incluidas vendidas y de cuentas suspendidas)
app.get('/api/admin/overview', requireAdmin, async (req, res) => {
  const [users, listings, tournaments] = await Promise.all([
    repo.listUsers(), repo.listListings({}), repo.listTournaments(),
  ]);
  const perUser = new Map();
  for (const l of listings) {
    const c = perUser.get(String(l.user_id)) || { available: 0, sold: 0 };
    c[l.status === 'sold' ? 'sold' : 'available']++;
    perUser.set(String(l.user_id), c);
  }
  res.json({
    summary: {
      users: users.length,
      admins: users.filter(isAdmin).length,
      blocked: users.filter(u => u.blocked).length,
      listings_available: listings.filter(l => l.status === 'available').length,
      listings_sold: listings.filter(l => l.status === 'sold').length,
      accessories: listings.filter(l => l.kind === 'accessory').length,
      tournaments: tournaments.length,
    },
    users: users.map(u => ({ ...adminUser(u), listings: perUser.get(String(u.id)) || { available: 0, sold: 0 } })),
    listings: listings.map(l => listingOut(l, req.fx)),
  });
});

async function targetUser(req) {
  const user = await repo.getUser(str(req.params.id, 40));
  if (!user) throw new HttpError(404, 'Usuario no encontrado.');
  return user;
}

// Editar datos de perfil, rol de administrador y suspensión de una cuenta
app.put('/api/admin/users/:id', requireAdmin, async (req, res) => {
  const user = await targetUser(req);
  const self = sameId(user.id, req.user.id);
  const role = req.body.is_admin === undefined ? user.role || '' : req.body.is_admin ? 'admin' : '';
  const blocked = req.body.blocked === undefined ? !!user.blocked : !!req.body.blocked;
  if (self && role !== 'admin') throw new HttpError(400, 'No puedes quitarte a ti mismo el rol de administrador.');
  if (self && blocked) throw new HttpError(400, 'No puedes suspender tu propia cuenta.');

  if (['first_name', 'last_name', 'location', 'contact'].some(k => req.body[k] !== undefined))
    await repo.updateUser(user.id, validateProfile({ ...user, ...req.body }));
  const updated = await repo.setUserAdminFlags(user.id, { role, blocked });
  res.json({ user: adminUser(updated) });
});

// Borrar una cuenta con todas sus publicaciones y fotos. Si participa en torneos se pide suspenderla en su lugar,
// para no romper rondas ni resultados de otros jugadores.
app.delete('/api/admin/users/:id', requireAdmin, async (req, res) => {
  const user = await targetUser(req);
  if (sameId(user.id, req.user.id)) throw new HttpError(400, 'No puedes borrar tu propia cuenta desde aquí.');
  const [joined, tournaments] = await Promise.all([repo.listUserTournamentIds(user.id), repo.listTournaments()]);
  if (joined.length || tournaments.some(t => sameId(t.organizer_id, user.id)))
    throw new HttpError(409, 'Esta cuenta participa u organiza torneos: suspéndela en lugar de borrarla.');

  const listings = await repo.listListings({ userId: user.id });
  for (const l of listings) {
    await repo.deleteListing(l.id);
    await Promise.all((l.photos || []).map(p => deleteFile(photoKey(p.filename)).catch(() => {})));
  }
  for (const d of await repo.listDecks(user.id)) await repo.deleteDeck(d.id);
  for (const w of await repo.listWants({ userId: user.id })) await repo.deleteWant(w.id);
  for (const m of await repo.listMatchLogs(user.id)) await repo.deleteMatchLog(m.id);
  await repo.deleteUser(user.id);
  res.json({ ok: true, deleted_listings: listings.length });
});

// ---------- Busco: cartas que la gente necesita ----------
// Cualquiera ve la lista; para ver el WhatsApp de quien busca hay que iniciar sesión. Cada búsqueda dice si esa carta
// ya está en venta en el catálogo, y un vendedor puede filtrar las que coinciden con sus propias publicaciones.
const WANT_MAX_OPEN = 30;
const WANT_DAYS = 90;   // una búsqueda abierta se oculta sola después de 90 días (el dueño la puede renovar)
const normName = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

function validateWant(body) {
  const game = str(body.game, 10);
  if (!GAMES.includes(game)) throw new HttpError(400, 'Elige un juego válido (Pokémon, Yu-Gi-Oh! o Magic).');
  const card_name = str(body.card_name, 120);
  if (card_name.length < 2) throw new HttpError(400, 'Escribe el nombre de la carta que buscas.');
  const quantity = Number(body.quantity ?? 1);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) throw new HttpError(400, 'La cantidad debe ser de 1 a 99.');
  const max = body.max_price === '' || body.max_price == null ? null : Number(body.max_price);
  if (max !== null && (!Number.isFinite(max) || max < 0 || max > 1_000_000)) throw new HttpError(400, 'El precio máximo no es válido.');
  const any_print = !!body.any_print || !str(body.ref_id, 80);
  return {
    game, card_name, quantity, max_price: max === null ? null : Math.round(max),
    any_print, ref_id: any_print ? '' : str(body.ref_id, 80),
    set_name: any_print ? '' : str(body.set_name, 120), card_code: any_print ? '' : str(body.card_code, 40),
    rarity: any_print ? '' : str(body.rarity, 60),
    condition: CONDITIONS.includes(body.condition) ? body.condition : '',
    notes: str(body.notes, 400),
  };
}

// Imagen oficial de la carta buscada (de la edición elegida o, si es "cualquier edición", la que mande el navegador)
async function wantImage(data, fallback = '') {
  if (data.ref_id) {
    const card = await getCardByRef(data.game, data.ref_id).catch(() => null);
    if (card?.image_url) return (await cacheRefImage(data.game, card.image_url).catch(() => '')) || '';
  }
  return /^https:\/\//.test(fallback) ? ((await cacheRefImage(data.game, fallback).catch(() => '')) || '') : '';
}

const wantOut = (w, { withContact, stock }) => {
  const s = stock?.get(`${w.game}|${normName(w.card_name)}`);
  return {
    id: w.id, user_id: w.user_id, game: w.game, card_name: w.card_name, set_name: w.set_name, card_code: w.card_code, rarity: w.rarity,
    any_print: w.any_print, image_url: w.image_url || '', quantity: w.quantity, max_price: w.max_price, condition: w.condition, notes: w.notes,
    status: w.status, created_at: w.created_at, updated_at: w.updated_at,
    username: w.username, display_name: w.display_name, location: w.location || '',
    ...(withContact ? { contact: w.contact || '' } : {}),
    in_stock: s ? { listings: s.n, min_price: s.min } : null,
  };
};
const fresh = w => Date.now() - Date.parse(w.updated_at || w.created_at) < WANT_DAYS * 864e5;

app.get('/api/wants', async (req, res) => {
  const mine = req.query.mine === '1', match = req.query.match === '1';
  if ((mine || match) && !req.user) throw new HttpError(401, 'Debes iniciar sesión.');
  const game = GAMES.includes(req.query.game) ? req.query.game : '';
  const q = normName(str(req.query.q, 100));
  let wants = mine ? await repo.listWants({ userId: req.user.id }) : (await repo.listWants({ status: 'open' })).filter(fresh);
  // Inventario del catálogo por juego y nombre (para "ya está en venta" y para "coincide con mis cartas")
  const available = (await repo.listListings({ onlyAvailable: true, kind: 'card' })).filter(l => !l.seller_blocked);
  const stock = new Map();
  for (const l of available) {
    const k = `${l.game}|${normName(l.card_name)}`;
    const s = stock.get(k) || { n: 0, min: Infinity };
    s.n++; s.min = Math.min(s.min, Number(l.price) || 0);
    stock.set(k, s);
  }
  if (match) {
    const myNames = new Set(available.filter(l => sameId(l.user_id, req.user.id)).map(l => `${l.game}|${normName(l.card_name)}`));
    wants = wants.filter(w => myNames.has(`${w.game}|${normName(w.card_name)}`) && !sameId(w.user_id, req.user.id));
  }
  if (game) wants = wants.filter(w => w.game === game);
  if (q) wants = wants.filter(w => normName(`${w.card_name} ${w.set_name} ${w.card_code}`).includes(q));
  res.set('Cache-Control', 'no-store');
  res.json({ wants: wants.map(w => wantOut(w, { withContact: !!req.user, stock })), max_open: WANT_MAX_OPEN, days: WANT_DAYS });
});

app.post('/api/wants', requireAuth, async (req, res) => {
  const data = validateWant(req.body);
  const open = (await repo.listWants({ userId: req.user.id })).filter(w => w.status === 'open');
  if (open.length >= WANT_MAX_OPEN) throw new HttpError(400, `Puedes tener hasta ${WANT_MAX_OPEN} cartas buscadas a la vez. Marca como conseguidas o borra algunas.`);
  data.image_url = await wantImage(data, str(req.body.image_url, 300));
  const w = await repo.createWant(req.user.id, { ...data, status: 'open' });
  res.status(201).json({ want: wantOut(w, { withContact: true }) });
});

async function ownWant(req) {
  const w = await repo.getWant(str(req.params.id, 40));
  if (!w) throw new HttpError(404, 'Búsqueda no encontrada.');
  if (!sameId(w.user_id, req.user.id) && !isAdmin(req.user)) throw new HttpError(403, 'Esta búsqueda no es tuya.');
  return w;
}

app.put('/api/wants/:id', requireAuth, async (req, res) => {
  const w = await ownWant(req);
  const status = ['open', 'found'].includes(req.body.status) ? req.body.status : w.status;
  // Solo cambiar el estado (conseguida / reabrir; reabrir la renueva otros 90 días)
  let data;
  if (req.body.card_name === undefined) {
    const { id, user_id, username, display_name, contact, location, created_at, updated_at, ...rest } = w;
    data = { ...rest };
  } else {
    data = validateWant(req.body);
    data.image_url = data.ref_id === w.ref_id && data.game === w.game ? w.image_url : await wantImage(data, str(req.body.image_url, 300));
  }
  if (status === 'open' && w.status !== 'open') {
    const open = (await repo.listWants({ userId: w.user_id })).filter(x => x.status === 'open');
    if (open.length >= WANT_MAX_OPEN) throw new HttpError(400, `Puedes tener hasta ${WANT_MAX_OPEN} cartas buscadas a la vez.`);
  }
  const out = await repo.updateWant(w.id, { ...data, status });
  res.json({ want: wantOut(out, { withContact: true }) });
});

app.delete('/api/wants/:id', requireAuth, async (req, res) => {
  const w = await ownWant(req);
  await repo.deleteWant(w.id);
  res.json({ ok: true });
});

// Imágenes de cartas desde nuestro dominio (para dibujar la imagen de un deck en un canvas sin que el navegador
// lo bloquee por ser de otro origen). Solo bancos de imágenes de cartas conocidos y hasta 3 MB.
const IMG_HOSTS = ['images.ygoprodeck.com', 'assets.tcgdex.net', 'images.pokemontcg.io', 'limitlesstcg.nyc3.cdn.digitaloceanspaces.com', 'cards.scryfall.io'];
app.get('/api/img', async (req, res) => {
  let u;
  try { u = new URL(String(req.query.u || '')); } catch { throw new HttpError(400, 'Imagen no válida.'); }
  if (u.protocol !== 'https:' || !IMG_HOSTS.includes(u.hostname)) throw new HttpError(400, 'Imagen no permitida.');
  const r = await fetch(u, { signal: AbortSignal.timeout(10000) }).catch(() => null);
  const type = r?.headers.get('content-type') || '';
  if (!r?.ok || !type.startsWith('image/')) throw new HttpError(404, 'Imagen no disponible.');
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > 3 * 1024 * 1024) throw new HttpError(413, 'Imagen demasiado grande.');
  res.set({ 'Content-Type': type, 'Cache-Control': 'public, max-age=604800' });
  res.send(buf);
});

// ---------- Datos personales: colección, avisos, reseñas ----------
const userData = createUserData({ repo, HttpError, str, sameId, isAdmin });
userData.mount(app, { requireAuth });

// Aviso a quien busca esa carta (mismo juego y nombre) cuando alguien la publica o la baja de precio.
// Si puso un precio máximo, solo si el precio le alcanza (y antes no le alcanzaba, cuando es una rebaja).
async function notifyWanters(listing, seller, oldPrice = null) {
  if (listing.kind === 'accessory') return;
  const wants = (await repo.listWants({ status: 'open' })).filter(w => w.game === listing.game && normName(w.card_name) === normName(listing.card_name)
    && !sameId(w.user_id, seller.id) && (!w.max_price || Number(listing.price) <= w.max_price) && fresh(w)
    && (oldPrice == null || (w.max_price && oldPrice > w.max_price)));
  for (const uid of new Set(wants.map(w => String(w.user_id)))) {
    await userData.notify(uid, { kind: 'want', text: `${listing.card_name}, que buscas, ${oldPrice == null ? 'está en venta' : 'bajó de precio'}: $${Number(listing.price).toLocaleString('es-MX')} MXN con @${seller.username}`,
      href: `#/carta/${listing.id}` });
  }
}

// ---------- Comunidad: eventos de Yu-Gi-Oh! y decks públicos ----------
const community = createCommunity({ repo, HttpError, str, sameId, isAdmin, deckSummary });
community.mount(app, { requireAuth });

// ---------- Ranking de jugadores (Elo de los torneos de la app) ----------
// Se recalcula como mucho cada 10 minutos por juego y temporada (año o "all")
const rankingMem = new Map();
async function ranking(game, season) {
  const key = `${game}|${season}`;
  const hit = rankingMem.get(key);
  if (hit && Date.now() - hit.at < 10 * 60e3) return hit.data;
  const all = (await repo.listTournaments()).filter(t => gameOf(t) === game && t.source !== 'tdf' && t.organizer_id != null && (season === 'all' || String(t.starts_at || t.created_at || '').startsWith(season)))
    .sort((a, b) => String(a.starts_at || a.created_at).localeCompare(String(b.starts_at || b.created_at)));
  const full = [];
  for (const t of all) {
    const [allMatches, players] = await Promise.all([repo.getMatches(t.id), repo.getTournamentPlayers(t.id)]);
    // Las partidas contra jugadores sin cuenta no cuentan para el Elo
    const matches = allMatches.filter(m => !isGuestId(m.player1_id) && !isGuestId(m.player2_id));
    if (matches.some(m => m.result)) full.push({ id: t.id, name: t.name, starts_at: t.starts_at || t.created_at, matches, players });
  }
  const data = { players: computeElo(full), tournaments: full.length, seasons: [...new Set((await repo.listTournaments()).filter(t => gameOf(t) === game).map(t => String(t.starts_at || t.created_at || '').slice(0, 4)).filter(Boolean))].sort().reverse() };
  rankingMem.set(key, { at: Date.now(), data });
  return data;
}
const seasonOf = q => (/^\d{4}$/.test(String(q || '')) ? String(q) : q === 'all' ? 'all' : String(new Date().getFullYear()));
app.get('/api/ranking', async (req, res) => {
  const game = req.query.game === 'pokemon' ? 'pokemon' : 'yugioh', season = seasonOf(req.query.season);
  const r = await ranking(game, season);
  const since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  res.set('Cache-Control', 'public, max-age=120');
  res.json({ game, season, tournaments: r.tournaments, seasons: r.seasons,
    players: r.players.filter(p => p.games >= 3).map(({ history, h2h, decks, user_id, ...p }) => {
      const before = [...history].reverse().find(h => h[0] < since);
      return { ...p, trend: before ? p.rating - before[1] : null, deck: decks[0]?.name || '' };
    }) });
});
app.get('/api/ranking/player/:username', async (req, res) => {
  const game = req.query.game === 'pokemon' ? 'pokemon' : 'yugioh', season = seasonOf(req.query.season || 'all');
  const r = await ranking(game, season);
  const i = r.players.findIndex(p => p.username === String(req.params.username));
  if (i < 0) return res.json({ player: null });
  const { user_id, h2h, ...p } = r.players[i];
  const ranked = r.players.filter(x => x.games >= 3);
  res.json({ game, season, player: { ...p, rank: ranked.findIndex(x => x.username === p.username) + 1 || null, of: ranked.length,
    h2h: h2h.slice(0, 12).map(({ user_id: _u, ...h }) => h) } });
});

// ---------- Yu-Gi-Oh!: banlist, fichas de carta, sets ----------
const ygoDb = createYgoDb({ files: { getFile, putFile, getPrivateFile, putPrivateFile, fileExists }, HttpError });
const ygo = createYgo({ repo, HttpError, toMxn, fxInfo, listingOut, getYgoSnapshot, ygoDb });
ygo.mount(app);
// Límite de cada carta en la banlist por código: { id: 0 | 1 | 2 }
let banIdMemo = null;
const banById = async () => {
  if (banIdMemo && Date.now() - banIdMemo.at < 10 * 60e3) return banIdMemo.map;
  const bl = await ygo.getBanlist();
  banIdMemo = { at: Date.now(), map: Object.fromEntries(Object.entries(bl?.cards || {}).map(([id, v]) => [id, v[1]])) };
  return banIdMemo.map;
};
ygoDb.mount(app, { banMap: banById });
// Imágenes adaptables (WebP al ancho que se muestra)
createImages({ getFile, putFile, ygoImage: (kind, id) => ygoDb.image(kind, id) }).mount(app);

// ---------- Liga El Lobby ----------
mountLeague(app, { repo, requireAuth, requireAdmin, HttpError, str, sameId, isAdmin, putPrivateFile, getPrivateFile, deletePrivateFile });

app.use('/api', (_req, res) => res.status(404).json({ error: 'Ruta no encontrada.' }));

app.use((err, _req, res, _next) => {
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Las fotos pesan demasiado.' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Datos mal formados.' });
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
  console.error(err);
  res.status(err.status || 500).json({ error: err.status === 502 ? err.message : 'Error interno del servidor.' });
});

app.listen(PORT, () => console.log(`TCG Market escuchando en http://localhost:${PORT} (almacenamiento: ${STORAGE})`));
