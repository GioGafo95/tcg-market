// Comunidad:
//  - Calendario de eventos de Yu-Gi-Oh! (OTS, locales, regionales): lo publican tiendas y organizadores; KONAMI no
//    tiene una API pública de su localizador de eventos.
//  - Decks públicos de la comunidad: explorar, "me gusta", deck de la semana y copiar a mis decks.
import { fetchLatamRegionals } from './ygo-official-events.js';
const EVENTS_KEY = 'ygo-events-v1';
const OFFICIAL_KEY = 'ygo-official-events-v1';   // regionales oficiales de México (lista LATAM de KONAMI), se lee una vez al día
const DECKS_KEY = 'public-decks-v1';
const MX_STATES = ['Aguascalientes', 'Baja California', 'Baja California Sur', 'Campeche', 'Chiapas', 'Chihuahua', 'Ciudad de México', 'Coahuila', 'Colima',
  'Durango', 'Estado de México', 'Guanajuato', 'Guerrero', 'Hidalgo', 'Jalisco', 'Michoacán', 'Morelos', 'Nayarit', 'Nuevo León', 'Oaxaca', 'Puebla', 'Querétaro',
  'Quintana Roo', 'San Luis Potosí', 'Sinaloa', 'Sonora', 'Tabasco', 'Tamaulipas', 'Tlaxcala', 'Veracruz', 'Yucatán', 'Zacatecas'];
const EVENT_KINDS = { ots: 'OTS / Torneo oficial de tienda', local: 'Torneo local', regional: 'Regional / WCQ', ycs: 'YCS', casual: 'Casual / liga', other: 'Otro' };

export function createCommunity(ctx) {
  const { repo, HttpError, str, sameId, isAdmin } = ctx;

  // ---------- Eventos ----------
  const today = () => new Date(Date.now() - 6 * 3600e3).toISOString().slice(0, 10);   // hora de México (aprox.)
  async function events() { return (await repo.getKV(EVENTS_KEY).catch(() => null)) || { items: [] }; }
  function validateEvent(b) {
    const title = str(b.title, 80);
    if (title.length < 3) throw new HttpError(400, 'Ponle un nombre al evento.');
    const date = str(b.date, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw new HttpError(400, 'Fecha no válida.');
    if (date < today()) throw new HttpError(400, 'La fecha ya pasó.');
    const state = MX_STATES.includes(b.state) ? b.state : '';
    if (!state) throw new HttpError(400, 'Elige el estado.');
    const url = str(b.url, 200);
    return {
      title, date, time: /^\d{2}:\d{2}$/.test(str(b.time, 5)) ? str(b.time, 5) : '', kind: EVENT_KINDS[b.kind] ? b.kind : 'local',
      store: str(b.store, 80), city: str(b.city, 60), state, address: str(b.address, 160), fee: str(b.fee, 40), format: str(b.format, 60) || 'Avanzado (TCG)',
      prizes: str(b.prizes, 200), notes: str(b.notes, 600), url: /^https:\/\/\S+$/.test(url) ? url : '',
    };
  }

  // ---------- Índice de decks públicos ----------
  // { items: { [deckId]: { id, name, game, user_id, username, display_name, cover, total, valid, updated_at, likes: [userId] } } }
  let indexBuilding = null;
  async function deckIndex() {
    const cur = await repo.getKV(DECKS_KEY).catch(() => null);
    if (cur) return cur;
    // Primera vez: se arma con los decks públicos que ya existen
    indexBuilding ??= (async () => {
      const idx = { items: {} };
      for (const u of await repo.listUsers()) {
        if (u.blocked) continue;
        for (const d of await repo.listDecks(u.id, { onlyPublic: true })) idx.items[d.id] = entryOf(d, u, []);
      }
      await repo.putKV(DECKS_KEY, idx).catch(() => {});
      return idx;
    })().finally(() => { indexBuilding = null; });
    return indexBuilding;
  }
  const entryOf = (d, u, likes) => {
    const s = ctx.deckSummary(d.game, d.cards || []);
    return { id: String(d.id), name: d.name, game: d.game, user_id: String(d.user_id), username: u?.username || d.username, display_name: u?.display_name || d.display_name,
      cover: (d.cards || []).find(c => c.image)?.image || '', total: s.total, valid: s.valid, value_usd: s.value_usd, description: String(d.description || '').slice(0, 160),
      updated_at: d.updated_at || new Date().toISOString(), likes };
  };
  // Se llama al crear, editar o borrar un deck
  async function syncDeck(d, user, { deleted = false } = {}) {
    const idx = await deckIndex().catch(() => null);
    if (!idx) return;
    const prev = idx.items[String(d.id)];
    if (deleted || !d.is_public) delete idx.items[String(d.id)];
    else idx.items[String(d.id)] = entryOf(d, user, prev?.likes || []);
    if (Object.keys(idx.items).length > 1500) {   // límite de tamaño del registro: se quitan los más viejos sin likes
      const old = Object.values(idx.items).sort((a, b) => a.likes.length - b.likes.length || a.updated_at.localeCompare(b.updated_at)).slice(0, 100);
      old.forEach(x => delete idx.items[x.id]);
    }
    await repo.putKV(DECKS_KEY, idx).catch(() => {});
  }

  // Regionales oficiales: se guardan y se vuelven a leer si tienen más de un día (si KONAMI no responde, se usa lo guardado)
  let officialBuilding = null;
  async function refreshOfficial() {
    officialBuilding ??= fetchLatamRegionals().then(async items => {
      const next = { at: new Date().toISOString(), items };
      await repo.putKV(OFFICIAL_KEY, next).catch(() => {});
      return next;
    }).finally(() => { officialBuilding = null; });
    return officialBuilding;
  }
  async function official() {
    const cur = await repo.getKV(OFFICIAL_KEY).catch(() => null);
    if (cur && Date.now() - Date.parse(cur.at) < 24 * 3600e3) return cur;
    const fresh = refreshOfficial().catch(err => { console.error('regionales oficiales:', err.message); return null; });
    return cur || await fresh || { items: [] };
  }

  function mount(app, { requireAuth }) {
    app.get('/api/ygo-events', async (req, res) => {
      const { items } = await events();
      const off = await official();
      const t = today();
      const list = [...items, ...(off.items || []).map(e => ({ ...e, username: 'KONAMI' }))]
        .filter(e => e.date >= t).sort((a, b) => a.date.localeCompare(b.date) || (a.time || '').localeCompare(b.time || ''));
      res.set('Cache-Control', 'no-store');
      res.json({ events: list.map(e => ({ ...e, can_edit: !e.official && !!req.user && (sameId(e.user_id, req.user.id) || isAdmin(req.user)) })), kinds: EVENT_KINDS, states: MX_STATES,
        official_at: off.at || null });
    });
    app.post('/api/ygo-events', requireAuth, async (req, res) => {
      const ev = validateEvent(req.body);
      const cur = await events();
      const t = today();
      cur.items = cur.items.filter(e => e.date >= t);   // se limpian los que ya pasaron
      if (cur.items.filter(e => sameId(e.user_id, req.user.id)).length >= 20) throw new HttpError(400, 'Tienes 20 eventos próximos publicados; espera a que pasen algunos.');
      const item = { ...ev, id: Math.random().toString(36).slice(2, 10), user_id: req.user.id, username: req.user.username, created_at: new Date().toISOString() };
      cur.items.push(item);
      await repo.putKV(EVENTS_KEY, cur);
      res.status(201).json({ event: item });
    });
    app.delete('/api/ygo-events/:id', requireAuth, async (req, res) => {
      const cur = await events();
      const ev = cur.items.find(e => e.id === String(req.params.id));
      if (!ev) throw new HttpError(404, 'Evento no encontrado.');
      if (!sameId(ev.user_id, req.user.id) && !isAdmin(req.user)) throw new HttpError(403, 'Este evento no es tuyo.');
      cur.items = cur.items.filter(e => e !== ev);
      await repo.putKV(EVENTS_KEY, cur);
      res.json({ ok: true });
    });

    // Decks de la comunidad: ?game=&q=&sort=likes|recent ; además el deck de la semana (más likes de los últimos 7 días)
    app.get('/api/community/decks', async (req, res) => {
      const idx = await deckIndex();
      const game = ['pokemon', 'yugioh'].includes(req.query.game) ? req.query.game : '';
      const q = str(req.query.q, 60).toLowerCase();
      let list = Object.values(idx.items).filter(d => (!game || d.game === game) && (!q || `${d.name} ${d.username} ${d.description}`.toLowerCase().includes(q)));
      list.sort(req.query.sort === 'recent' ? (a, b) => b.updated_at.localeCompare(a.updated_at) : (a, b) => b.likes.length - a.likes.length || b.updated_at.localeCompare(a.updated_at));
      const week = new Date(Date.now() - 7 * 864e5).toISOString();
      const weekly = Object.values(idx.items).filter(d => (!game || d.game === game) && d.updated_at >= week && d.likes.length)
        .sort((a, b) => b.likes.length - a.likes.length)[0] || null;
      const me = req.user ? String(req.user.id) : null;
      const out = d => ({ ...d, user_id: undefined, likes: d.likes.length, liked: !!me && d.likes.includes(me) });
      res.set('Cache-Control', 'no-store');
      res.json({ decks: list.slice(0, 120).map(out), weekly: weekly ? out(weekly) : null });
    });
    app.post('/api/decks/:id/like', requireAuth, async (req, res) => {
      const idx = await deckIndex();
      const d = idx.items[String(req.params.id)];
      if (!d) throw new HttpError(404, 'Deck no encontrado.');
      const me = String(req.user.id);
      d.likes = d.likes.includes(me) ? d.likes.filter(x => x !== me) : [...d.likes, me].slice(-2000);
      await repo.putKV(DECKS_KEY, idx);
      res.json({ likes: d.likes.length, liked: d.likes.includes(me) });
    });
    // Copiar un deck público (o mío) a mis decks
    app.post('/api/decks/:id/copy', requireAuth, async (req, res) => {
      const d = await repo.getDeck(str(req.params.id, 40));
      if (!d || !(d.is_public || sameId(d.user_id, req.user.id))) throw new HttpError(404, 'Deck no encontrado.');
      const mine = await repo.listDecks(req.user.id);
      if (mine.length >= 100) throw new HttpError(400, 'Llegaste al máximo de 100 decks.');
      const copy = await repo.createDeck(req.user.id, { name: `${d.name} (copia)`.slice(0, 60), game: d.game, description: d.description || '', is_public: false, cards: d.cards });
      res.status(201).json({ deck: { id: copy.id } });
    });
  }
  return { mount, syncDeck, deckIndex, refreshOfficial };
}
