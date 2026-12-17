// Repositorio de datos con Amazon DynamoDB (ambientes en AWS). Diseño de tabla única:
//
//   Entidad              PK                    SK         Índices
//   Usuario              USER#<id>             PROFILE
//   Usuario único        USERNAME#<lower>      UNIQUE     (garantiza que no se repita)
//   Correo único         EMAIL#<lower>         UNIQUE
//   Sesión               SESSION#<token>       SESSION    ttl = caducidad automática
//   Carta en venta       LISTING#<id>          LISTING    GSI1: USER#<id> / fecha · GSI2: LISTING / fecha
//   Contadores           META                  COUNTERS
//   ID Pokémon único     POKEID#<id>           UNIQUE     (un ID de jugador por cuenta)
//   Torneo               TOURNEY#<id>          META       GSI2: TOURNEY / fecha de inicio
//   Jugador inscrito     TOURNEY#<id>          PLAYER#<userId>   GSI1: PLAYER#<userId> / fecha
//   Partida              TOURNEY#<id>          MATCH#<ronda>#<mesa>
//   Torneo de TOM (TDF)  TDFID#<idTOM>         UNIQUE     → id del torneo (re-importar sin duplicar)
//   Jugador en un TDF    TOURNEY#<id>          ENTRY#<pokemonId>  GSI1: POKEPLAYER#<pokemonId> / fecha
//
// El catálogo lee las cartas por GSI2 y filtra en memoria: suficiente para QA y volúmenes pequeños.
import { randomBytes } from 'node:crypto';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient, GetCommand, PutCommand, UpdateCommand, DeleteCommand,
  QueryCommand, BatchGetCommand, TransactWriteCommand, ScanCommand,
} from '@aws-sdk/lib-dynamodb';

const TABLE = process.env.TABLE_NAME;
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true, convertEmptyValues: false },
});

const newId = () => randomBytes(8).toString('hex');
const now = () => new Date().toISOString();

const strip = item => {
  if (!item) return null;
  const { PK, SK, GSI1PK, GSI1SK, GSI2PK, GSI2SK, ttl, type, ...rest } = item;
  return rest;
};

async function queryAll(params) {
  const items = [];
  let ExclusiveStartKey;
  do {
    const out = await ddb.send(new QueryCommand({ ...params, ExclusiveStartKey }));
    items.push(...out.Items);
    ExclusiveStartKey = out.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return items;
}

async function getUsers(ids) {
  const unique = [...new Set(ids)];
  const map = new Map();
  for (let i = 0; i < unique.length; i += 100) {
    const keys = unique.slice(i, i + 100).map(id => ({ PK: `USER#${id}`, SK: 'PROFILE' }));
    let req = { [TABLE]: { Keys: keys } };
    while (req && Object.keys(req).length) {
      const out = await ddb.send(new BatchGetCommand({ RequestItems: req }));
      for (const u of out.Responses?.[TABLE] || []) map.set(u.id, strip(u));
      req = out.UnprocessedKeys;
    }
  }
  return map;
}

// Añade a cada carta los datos públicos del vendedor
async function withSellers(listings) {
  const users = await getUsers(listings.map(l => l.user_id));
  return listings.map(l => {
    const u = users.get(l.user_id) || {};
    return { ...l, username: u.username, display_name: u.display_name, location: u.location, contact: u.contact,
             seller_blocked: !!u.blocked };
  });
}

function listingItem(id, userId, data, photos, createdAt) {
  return {
    PK: `LISTING#${id}`, SK: 'LISTING', type: 'listing',
    GSI1PK: `USER#${userId}`, GSI1SK: createdAt,
    GSI2PK: 'LISTING', GSI2SK: createdAt,
    id, user_id: userId, ...data, photos, created_at: createdAt, updated_at: now(),
  };
}

export const repo = {
  // ---------- Usuarios ----------
  async createUser(u) {
    const id = newId();
    const user = { id, ...u, username: u.username, created_at: now() };
    try {
      await ddb.send(new TransactWriteCommand({ TransactItems: [
        { Put: { TableName: TABLE, Item: { PK: `USERNAME#${u.username.toLowerCase()}`, SK: 'UNIQUE', userId: id },
                 ConditionExpression: 'attribute_not_exists(PK)' } },
        { Put: { TableName: TABLE, Item: { PK: `EMAIL#${u.email.toLowerCase()}`, SK: 'UNIQUE', userId: id },
                 ConditionExpression: 'attribute_not_exists(PK)' } },
        { Put: { TableName: TABLE, Item: { PK: `USER#${id}`, SK: 'PROFILE', type: 'user', ...user } } },
        { Update: { TableName: TABLE, Key: { PK: 'META', SK: 'COUNTERS' }, UpdateExpression: 'ADD #u :one',
                    ExpressionAttributeNames: { '#u': 'users' }, ExpressionAttributeValues: { ':one': 1 } } },
      ] }));
    } catch (err) {
      if (err.name === 'TransactionCanceledException') { const e = new Error('duplicate'); e.code = 'DUPLICATE'; throw e; }
      throw err;
    }
    return user;
  },

  async getUser(id) {
    const out = await ddb.send(new GetCommand({ TableName: TABLE, Key: { PK: `USER#${id}`, SK: 'PROFILE' } }));
    return strip(out.Item);
  },

  async findUserByUsername(username) {
    const out = await ddb.send(new GetCommand({ TableName: TABLE, Key: { PK: `USERNAME#${username.toLowerCase()}`, SK: 'UNIQUE' } }));
    return out.Item ? this.getUser(out.Item.userId) : null;
  },

  async findUserByLogin(login) {
    const key = login.includes('@') ? `EMAIL#${login.toLowerCase()}` : `USERNAME#${login.toLowerCase()}`;
    const out = await ddb.send(new GetCommand({ TableName: TABLE, Key: { PK: key, SK: 'UNIQUE' } }));
    return out.Item ? this.getUser(out.Item.userId) : null;
  },

  async updateUser(id, { display_name, first_name, last_name, location, contact }) {
    const out = await ddb.send(new UpdateCommand({
      TableName: TABLE, Key: { PK: `USER#${id}`, SK: 'PROFILE' },
      UpdateExpression: 'SET display_name = :d, first_name = :f, last_name = :a, #loc = :l, contact = :c',
      ExpressionAttributeNames: { '#loc': 'location' },
      ExpressionAttributeValues: { ':d': display_name, ':f': first_name, ':a': last_name, ':l': location, ':c': contact },
      ReturnValues: 'ALL_NEW',
    }));
    return strip(out.Attributes);
  },

  // ---------- Deck de cada jugador en un torneo de la app ----------
  async setTournamentDeck(id, userId, deck) {
    await ddb.send(new UpdateCommand({ TableName: TABLE, Key: { PK: `TOURNEY#${id}`, SK: `PLAYER#${userId}` },
      UpdateExpression: 'SET deck = :d', ExpressionAttributeValues: { ':d': deck }, ConditionExpression: 'attribute_exists(PK)' }));
  },

  // ---------- Registro personal de partidas ----------
  // MLOG#<id> / MLOG, con GSI1 = MLOGS#<userId> / fecha de la partida
  async listMatchLogs(userId) {
    const items = await queryAll({ TableName: TABLE, IndexName: 'GSI1', KeyConditionExpression: 'GSI1PK = :p',
      ExpressionAttributeValues: { ':p': `MLOGS#${userId}` }, ScanIndexForward: false });
    return items.map(strip).map(({ log, ...m }) => m).slice(0, 1000);
  },
  async getMatchLog(id) {
    const out = await ddb.send(new GetCommand({ TableName: TABLE, Key: { PK: `MLOG#${id}`, SK: 'MLOG' } }));
    return strip(out.Item);
  },
  async createMatchLog(userId, m) {
    const id = newId();
    await ddb.send(new PutCommand({ TableName: TABLE, Item: {
      PK: `MLOG#${id}`, SK: 'MLOG', type: 'matchlog', GSI1PK: `MLOGS#${userId}`, GSI1SK: `${m.played_at}#${id}`,
      ...m, id, user_id: userId, created_at: now(),
    } }));
    return this.getMatchLog(id);
  },
  async updateMatchLog(id, m) {
    const cur = await ddb.send(new GetCommand({ TableName: TABLE, Key: { PK: `MLOG#${id}`, SK: 'MLOG' } }));
    if (!cur.Item) return null;
    const item = { ...cur.Item, ...Object.fromEntries(Object.entries(m).filter(([, v]) => v !== undefined)) };
    item.GSI1SK = `${item.played_at}#${id}`;
    await ddb.send(new PutCommand({ TableName: TABLE, Item: item }));
    return this.getMatchLog(id);
  },
  async deleteMatchLog(id) { await ddb.send(new DeleteCommand({ TableName: TABLE, Key: { PK: `MLOG#${id}`, SK: 'MLOG' } })); },

  // ---------- Valores sueltos (caché) ----------
  async getKV(key) {
    const out = await ddb.send(new GetCommand({ TableName: TABLE, Key: { PK: `KV#${key}`, SK: 'KV' } }));
    return out.Item ? JSON.parse(out.Item.value) : null;
  },
  async putKV(key, value) {
    await ddb.send(new PutCommand({ TableName: TABLE, Item: { PK: `KV#${key}`, SK: 'KV', type: 'kv', value: JSON.stringify(value), updated_at: now() } }));
  },
  // Escribe solo si la versión guardada sigue siendo `rev` (0 = aún no existe). Devuelve si se guardó.
  async casKV(key, rev, value) {
    try {
      await ddb.send(new PutCommand({
        TableName: TABLE,
        Item: { PK: `KV#${key}`, SK: 'KV', type: 'kv', value: JSON.stringify(value), rev: value.rev, updated_at: now() },
        ConditionExpression: rev === 0 ? 'attribute_not_exists(PK)' : 'rev = :r',
        ...(rev === 0 ? {} : { ExpressionAttributeValues: { ':r': rev } }),
      }));
      return true;
    } catch (err) {
      if (err.name === 'ConditionalCheckFailedException') return false;
      throw err;
    }
  },

  // ---------- Decks ----------
  // DECK#<id> / DECK, con GSI1 = DECKS#<userId> / fecha de actualización (no se mezcla con las cartas en venta)
  async listDecks(userId, { onlyPublic = false } = {}) {
    const items = (await queryAll({ TableName: TABLE, IndexName: 'GSI1', KeyConditionExpression: 'GSI1PK = :p',
      ExpressionAttributeValues: { ':p': `DECKS#${userId}` }, ScanIndexForward: false })).map(strip);
    const decks = onlyPublic ? items.filter(d => d.is_public) : items;
    const u = await this.getUser(userId);
    return decks.map(d => ({ ...d, username: u?.username, display_name: u?.display_name }));
  },
  async getDeck(id) {
    const out = await ddb.send(new GetCommand({ TableName: TABLE, Key: { PK: `DECK#${id}`, SK: 'DECK' } }));
    if (!out.Item) return null;
    const d = strip(out.Item);
    const u = await this.getUser(d.user_id);
    return { ...d, username: u?.username, display_name: u?.display_name };
  },
  async createDeck(userId, d) {
    const id = newId(), t = now();
    await ddb.send(new PutCommand({ TableName: TABLE, Item: {
      PK: `DECK#${id}`, SK: 'DECK', type: 'deck', GSI1PK: `DECKS#${userId}`, GSI1SK: t,
      id, user_id: userId, ...d, is_public: !!d.is_public, created_at: t, updated_at: t,
    } }));
    return this.getDeck(id);
  },
  async updateDeck(id, d) {
    const current = await ddb.send(new GetCommand({ TableName: TABLE, Key: { PK: `DECK#${id}`, SK: 'DECK' } }));
    if (!current.Item) return null;
    const t = now();
    await ddb.send(new PutCommand({ TableName: TABLE, Item: {
      ...current.Item, ...d, is_public: !!d.is_public, GSI1SK: t, updated_at: t,
    } }));
    return this.getDeck(id);
  },
  async deleteDeck(id) {
    await ddb.send(new DeleteCommand({ TableName: TABLE, Key: { PK: `DECK#${id}`, SK: 'DECK' } }));
  },

  // ---------- Cartas buscadas (Busco) ----------
  // WANT#<id> / WANT, con GSI1 = WANTS#<userId> / fecha (las de un usuario) y GSI2 = WANT / fecha (todas)
  async listWants({ userId, status } = {}) {
    const items = (await queryAll(userId
      ? { TableName: TABLE, IndexName: 'GSI1', KeyConditionExpression: 'GSI1PK = :p', ExpressionAttributeValues: { ':p': `WANTS#${userId}` }, ScanIndexForward: false }
      : { TableName: TABLE, IndexName: 'GSI2', KeyConditionExpression: 'GSI2PK = :p', ExpressionAttributeValues: { ':p': 'WANT' }, ScanIndexForward: false }))
      .map(strip).filter(w => !status || w.status === status);
    const users = new Map();
    for (const id of new Set(items.map(w => w.user_id))) users.set(id, await this.getUser(id));
    return items.map(w => { const u = users.get(w.user_id); return { ...w, username: u?.username, display_name: u?.display_name, contact: u?.contact, location: u?.location }; });
  },
  async getWant(id) {
    const out = await ddb.send(new GetCommand({ TableName: TABLE, Key: { PK: `WANT#${id}`, SK: 'WANT' } }));
    if (!out.Item) return null;
    const w = strip(out.Item);
    const u = await this.getUser(w.user_id);
    return { ...w, username: u?.username, display_name: u?.display_name, contact: u?.contact, location: u?.location };
  },
  async createWant(userId, d) {
    const id = newId(), t = now();
    await ddb.send(new PutCommand({ TableName: TABLE, Item: {
      PK: `WANT#${id}`, SK: 'WANT', type: 'want', GSI1PK: `WANTS#${userId}`, GSI1SK: t, GSI2PK: 'WANT', GSI2SK: t,
      status: 'open', ...d, id, user_id: userId, created_at: t, updated_at: t,
    } }));
    return this.getWant(id);
  },
  async updateWant(id, d) {
    const current = await ddb.send(new GetCommand({ TableName: TABLE, Key: { PK: `WANT#${id}`, SK: 'WANT' } }));
    if (!current.Item) return null;
    await ddb.send(new PutCommand({ TableName: TABLE, Item: { ...current.Item, ...d, updated_at: now() } }));
    return this.getWant(id);
  },
  async deleteWant(id) {
    await ddb.send(new DeleteCommand({ TableName: TABLE, Key: { PK: `WANT#${id}`, SK: 'WANT' } }));
  },

  // ---------- Administración de usuarios ----------
  // Lista completa con Scan (solo la usa el panel de administración; volumen pequeño)
  async listUsers() {
    const items = [];
    let ExclusiveStartKey;
    do {
      const out = await ddb.send(new ScanCommand({ TableName: TABLE, FilterExpression: '#t = :u',
        ExpressionAttributeNames: { '#t': 'type' }, ExpressionAttributeValues: { ':u': 'user' }, ExclusiveStartKey }));
      items.push(...out.Items);
      ExclusiveStartKey = out.LastEvaluatedKey;
    } while (ExclusiveStartKey);
    return items.map(strip).sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  },

  async setUserAdminFlags(id, { role, blocked }) {
    const out = await ddb.send(new UpdateCommand({
      TableName: TABLE, Key: { PK: `USER#${id}`, SK: 'PROFILE' },
      UpdateExpression: 'SET #r = :r, blocked = :b', ExpressionAttributeNames: { '#r': 'role' },
      ExpressionAttributeValues: { ':r': role || '', ':b': !!blocked }, ConditionExpression: 'attribute_exists(PK)',
      ReturnValues: 'ALL_NEW',
    }));
    return strip(out.Attributes);
  },

  // Borra el perfil y sus claves únicas. Las publicaciones las borra antes el servidor; las sesiones
  // quedan huérfanas (ya no resuelven a ningún usuario) y caducan solas por TTL.
  async deleteUser(id) {
    const user = await this.getUser(id);
    if (!user) return;
    const del = Key => ({ Delete: { TableName: TABLE, Key } });
    await ddb.send(new TransactWriteCommand({ TransactItems: [
      del({ PK: `USER#${id}`, SK: 'PROFILE' }),
      del({ PK: `USERNAME#${user.username.toLowerCase()}`, SK: 'UNIQUE' }),
      del({ PK: `EMAIL#${user.email.toLowerCase()}`, SK: 'UNIQUE' }),
      ...(user.pokemon_id ? [del({ PK: `POKEID#${user.pokemon_id}`, SK: 'UNIQUE' })] : []),
      ...(user.konami_id ? [del({ PK: `KONAMIID#${user.konami_id}`, SK: 'UNIQUE' })] : []),
      { Update: { TableName: TABLE, Key: { PK: 'META', SK: 'COUNTERS' }, UpdateExpression: 'ADD #u :m',
                  ExpressionAttributeNames: { '#u': 'users' }, ExpressionAttributeValues: { ':m': -1 } } },
    ] }));
  },

  // ---------- Sesiones ----------
  async createSession(token, userId, expiresAt) {
    await ddb.send(new PutCommand({ TableName: TABLE, Item: {
      PK: `SESSION#${token}`, SK: 'SESSION', type: 'session', userId, expires_at: expiresAt,
      ttl: Math.floor(new Date(expiresAt).getTime() / 1000),
    } }));
  },

  async getSessionUser(token) {
    const out = await ddb.send(new GetCommand({ TableName: TABLE, Key: { PK: `SESSION#${token}`, SK: 'SESSION' } }));
    if (!out.Item || out.Item.expires_at <= now()) return null;
    return this.getUser(out.Item.userId);
  },

  async deleteSession(token) {
    await ddb.send(new DeleteCommand({ TableName: TABLE, Key: { PK: `SESSION#${token}`, SK: 'SESSION' } }));
  },

  // ---------- Cartas ----------
  async getListing(id) {
    const out = await ddb.send(new GetCommand({ TableName: TABLE, Key: { PK: `LISTING#${id}`, SK: 'LISTING' } }));
    if (!out.Item) return null;
    return (await withSellers([strip(out.Item)]))[0];
  },

  async createListing(userId, data, photos) {
    const id = newId();
    await ddb.send(new PutCommand({ TableName: TABLE, Item: listingItem(id, userId, { ...data, status: 'available' }, photos, now()) }));
    return this.getListing(id);
  },

  async updateListing(id, data, photos) {
    const current = await ddb.send(new GetCommand({ TableName: TABLE, Key: { PK: `LISTING#${id}`, SK: 'LISTING' } }));
    if (!current.Item) return null;
    await ddb.send(new PutCommand({ TableName: TABLE,
      Item: listingItem(id, current.Item.user_id, data, photos, current.Item.created_at) }));
    return this.getListing(id);
  },

  async setListingStatus(id, status) {
    await ddb.send(new UpdateCommand({
      TableName: TABLE, Key: { PK: `LISTING#${id}`, SK: 'LISTING' },
      UpdateExpression: 'SET #s = :s, updated_at = :u', ExpressionAttributeNames: { '#s': 'status' },
      ExpressionAttributeValues: { ':s': status, ':u': now() }, ConditionExpression: 'attribute_exists(PK)',
    }));
  },

  async deleteListing(id) {
    await ddb.send(new DeleteCommand({ TableName: TABLE, Key: { PK: `LISTING#${id}`, SK: 'LISTING' } }));
  },

  async listListings(f) {
    let items = f.userId
      ? await queryAll({ TableName: TABLE, IndexName: 'GSI1', KeyConditionExpression: 'GSI1PK = :p',
          ExpressionAttributeValues: { ':p': `USER#${f.userId}` }, ScanIndexForward: false })
      : await queryAll({ TableName: TABLE, IndexName: 'GSI2', KeyConditionExpression: 'GSI2PK = :p',
          ExpressionAttributeValues: { ':p': 'LISTING' }, ScanIndexForward: false });
    items = items.map(strip);

    if (f.onlyAvailable) items = items.filter(l => l.status === 'available' && l.quantity > 0);
    if (f.game) items = items.filter(l => l.game === f.game);
    if (f.condition) items = items.filter(l => l.condition === f.condition);
    if (f.set) items = items.filter(l => (l.set_name || '').toLowerCase() === f.set.toLowerCase());
    if (f.kind) items = items.filter(l => (l.kind || 'card') === f.kind);   // las publicaciones antiguas son cartas
    if (f.category) items = items.filter(l => l.category === f.category);
    if (f.q) {
      const q = f.q.toLowerCase();
      items = items.filter(l => [l.card_name, l.set_name, l.card_code].some(v => (v || '').toLowerCase().includes(q)));
    }
    let out = await withSellers(items);
    if (f.seller) out = out.filter(l => (l.username || '').toLowerCase() === f.seller.toLowerCase());

    const sorters = {
      price_asc: (a, b) => a.price - b.price,
      price_desc: (a, b) => b.price - a.price,
      name: (a, b) => a.card_name.localeCompare(b.card_name, 'es', { sensitivity: 'base' }),
    };
    if (sorters[f.sort]) out.sort(sorters[f.sort]);
    return out.slice(0, 200);
  },

  async stats() {
    const listings = (await this.listListings({ onlyAvailable: true, kind: 'card' })).slice();
    const byGameMap = {};
    for (const l of listings) {
      byGameMap[l.game] ??= { game: l.game, listings: 0, cards: 0 };
      byGameMap[l.game].listings++;
      byGameMap[l.game].cards += l.quantity;
    }
    const meta = await ddb.send(new GetCommand({ TableName: TABLE, Key: { PK: 'META', SK: 'COUNTERS' } }));
    return {
      byGame: Object.values(byGameMap),
      sellers: new Set(listings.map(l => l.user_id)).size,
      users: meta.Item?.users || 0,
    };
  },

  // ---------- KONAMI CARD GAME ID (Yu-Gi-Oh!) ----------
  async setKonamiId(userId, konamiId) {
    const user = await this.getUser(userId);
    const old = user?.konami_id || '';
    if (old === konamiId) return user;
    const items = [{ Update: { TableName: TABLE, Key: { PK: `USER#${userId}`, SK: 'PROFILE' },
                               UpdateExpression: 'SET konami_id = :k', ExpressionAttributeValues: { ':k': konamiId } } }];
    if (konamiId) items.push({ Put: { TableName: TABLE, Item: { PK: `KONAMIID#${konamiId}`, SK: 'UNIQUE', userId }, ConditionExpression: 'attribute_not_exists(PK)' } });
    if (old) items.push({ Delete: { TableName: TABLE, Key: { PK: `KONAMIID#${old}`, SK: 'UNIQUE' } } });
    try { await ddb.send(new TransactWriteCommand({ TransactItems: items })); }
    catch (err) { if (err.name === 'TransactionCanceledException') { const e = new Error('duplicate'); e.code = 'DUPLICATE'; throw e; } throw err; }
    return this.getUser(userId);
  },
  async searchUsers(q, limit = 15) {
    const s = q.toLowerCase();
    return (await this.listUsers()).filter(u => !u.blocked && ((u.username || '').toLowerCase().includes(s) || (u.display_name || '').toLowerCase().includes(s)))
      .sort((a, b) => a.username.localeCompare(b.username)).slice(0, limit);
  },

  // ---------- ID de jugador Pokémon (Play! Pokémon) ----------
  async setPokemonId(userId, pokemonId) {
    const user = await this.getUser(userId);
    const old = user?.pokemon_id || '';
    if (old === pokemonId) return user;
    const items = [
      { Update: { TableName: TABLE, Key: { PK: `USER#${userId}`, SK: 'PROFILE' },
                  UpdateExpression: 'SET pokemon_id = :p', ExpressionAttributeValues: { ':p': pokemonId } } },
    ];
    if (pokemonId) items.push({ Put: { TableName: TABLE, Item: { PK: `POKEID#${pokemonId}`, SK: 'UNIQUE', userId },
                                       ConditionExpression: 'attribute_not_exists(PK)' } });
    if (old) items.push({ Delete: { TableName: TABLE, Key: { PK: `POKEID#${old}`, SK: 'UNIQUE' } } });
    try {
      await ddb.send(new TransactWriteCommand({ TransactItems: items }));
    } catch (err) {
      if (err.name === 'TransactionCanceledException') { const e = new Error('duplicate'); e.code = 'DUPLICATE'; throw e; }
      throw err;
    }
    return this.getUser(userId);
  },

  // ---------- Torneos ----------
  async createTournament(organizerId, t) {
    const id = newId();
    await ddb.send(new PutCommand({ TableName: TABLE, Item: {
      PK: `TOURNEY#${id}`, SK: 'META', type: 'tournament', GSI2PK: 'TOURNEY', GSI2SK: t.starts_at,
      id, organizer_id: organizerId, ...t, status: 'registration', current_round: 0, player_count: 0, created_at: now(),
    } }));
    return this.getTournament(id);
  },

  async getTournament(id) {
    const out = await ddb.send(new GetCommand({ TableName: TABLE, Key: { PK: `TOURNEY#${id}`, SK: 'META' } }));
    if (!out.Item) return null;
    const t = strip(out.Item);
    if (typeof t.tdf_data === 'string') t.tdf_data = JSON.parse(t.tdf_data);
    return (await withOrganizers([{ source: 'app', ...t }]))[0];
  },

  async listTournaments() {
    const items = await queryAll({ TableName: TABLE, IndexName: 'GSI2', KeyConditionExpression: 'GSI2PK = :p',
      ExpressionAttributeValues: { ':p': 'TOURNEY' }, ScanIndexForward: false });
    return withOrganizers(items.map(strip).slice(0, 200).map(({ tdf_data, ...t }) => ({ source: 'app', ...t })));
  },

  async findTournamentByTdfId(tdfId) {
    const out = await ddb.send(new GetCommand({ TableName: TABLE, Key: { PK: `TDFID#${tdfId}`, SK: 'UNIQUE' } }));
    return out.Item ? this.getTournament(out.Item.tournamentId) : null;
  },

  // Crea o reemplaza un torneo importado de TOM. Cada jugador queda indexado por su ID (GSI1) para su historial.
  async saveTdfTournament(uploaderId, t, existingId) {
    const id = existingId || newId();
    const fields = { name: t.name, location: t.location, starts_at: t.starts_at, status: t.status,
                     current_round: t.current_round, tdf_data: JSON.stringify(t.data), player_count: Object.keys(t.data.players).length };
    if (existingId) {
      const names = Object.fromEntries(Object.keys(fields).map((k, i) => [`#f${i}`, k]));
      const values = Object.fromEntries(Object.values(fields).map((v, i) => [`:v${i}`, v]));
      await ddb.send(new UpdateCommand({
        TableName: TABLE, Key: { PK: `TOURNEY#${id}`, SK: 'META' }, ConditionExpression: 'attribute_exists(PK)',
        UpdateExpression: `SET ${Object.keys(fields).map((_, i) => `#f${i} = :v${i}`).join(', ')}, GSI2SK = :start`,
        ExpressionAttributeNames: names, ExpressionAttributeValues: { ...values, ':start': t.starts_at },
      }));
    } else {
      await ddb.send(new TransactWriteCommand({ TransactItems: [
        { Put: { TableName: TABLE, Item: { PK: `TDFID#${t.tdf_id}`, SK: 'UNIQUE', tournamentId: id },
                 ConditionExpression: 'attribute_not_exists(PK)' } },
        { Put: { TableName: TABLE, Item: {
          PK: `TOURNEY#${id}`, SK: 'META', type: 'tournament', GSI2PK: 'TOURNEY', GSI2SK: t.starts_at,
          id, organizer_id: uploaderId, rounds: 0, source: 'tdf', tdf_id: t.tdf_id, created_at: now(), ...fields,
        } } },
      ] }));
    }
    const current = await queryAll({ TableName: TABLE, KeyConditionExpression: 'PK = :p AND begins_with(SK, :s)',
      ExpressionAttributeValues: { ':p': `TOURNEY#${id}`, ':s': 'ENTRY#' }, ProjectionExpression: 'SK' });
    const keep = new Set(Object.keys(t.data.players));
    await Promise.all([
      ...current.filter(e => !keep.has(e.SK.slice(6)))
        .map(e => ddb.send(new DeleteCommand({ TableName: TABLE, Key: { PK: `TOURNEY#${id}`, SK: e.SK } }))),
      ...[...keep].map(pid => ddb.send(new PutCommand({ TableName: TABLE, Item: {
        PK: `TOURNEY#${id}`, SK: `ENTRY#${pid}`, type: 'tdf_entry', GSI1PK: `POKEPLAYER#${pid}`, GSI1SK: t.starts_at,
        tournament_id: id, pokemon_id: pid } }))),
    ]);
    return this.getTournament(id);
  },

  async listTournamentIdsByPokemonId(pokemonId) {
    if (!pokemonId) return [];
    const items = await queryAll({ TableName: TABLE, IndexName: 'GSI1', KeyConditionExpression: 'GSI1PK = :p',
      ExpressionAttributeValues: { ':p': `POKEPLAYER#${pokemonId}` } });
    return items.map(i => i.tournament_id);
  },

  async getUsersByPokemonIds(pokemonIds) {
    const ids = [...new Set(pokemonIds)].filter(Boolean);
    const userIds = new Map();
    for (let i = 0; i < ids.length; i += 100) {
      let req = { [TABLE]: { Keys: ids.slice(i, i + 100).map(pid => ({ PK: `POKEID#${pid}`, SK: 'UNIQUE' })) } };
      while (req && Object.keys(req).length) {
        const out = await ddb.send(new BatchGetCommand({ RequestItems: req }));
        for (const it of out.Responses?.[TABLE] || []) userIds.set(it.PK.slice(7), it.userId);
        req = out.UnprocessedKeys;
      }
    }
    const users = await getUsers([...userIds.values()]);
    return new Map([...userIds].map(([pid, uid]) => [pid, users.get(uid)]).filter(([, u]) => u));
  },

  // Actualiza solo los campos indicados
  async updateTournament(id, patch) {
    const allowed = ['status', 'current_round', 'name', 'location', 'starts_at', 'rounds', 'game', 'config', 'phase'];
    const keys = allowed.filter(k => patch[k] !== undefined);
    if (keys.length) {
      const names = Object.fromEntries(keys.map((k, i) => [`#k${i}`, k]));
      const values = Object.fromEntries(keys.map((k, i) => [`:v${i}`, patch[k]]));
      if (patch.starts_at !== undefined) { names['#g'] = 'GSI2SK'; values[':g'] = patch.starts_at; }
      await ddb.send(new UpdateCommand({
        TableName: TABLE, Key: { PK: `TOURNEY#${id}`, SK: 'META' }, ConditionExpression: 'attribute_exists(PK)',
        UpdateExpression: 'SET ' + keys.map((k, i) => `#k${i} = :v${i}`).join(', ') + (patch.starts_at !== undefined ? ', #g = :g' : ''),
        ExpressionAttributeNames: names, ExpressionAttributeValues: values,
      }));
    }
    return this.getTournament(id);
  },
  async deleteRoundMatches(id, round) {
    const items = await queryAll({ TableName: TABLE, KeyConditionExpression: 'PK = :p AND begins_with(SK, :s)',
      ExpressionAttributeValues: { ':p': `TOURNEY#${id}`, ':s': `MATCH#${String(round).padStart(3, '0')}#` }, ProjectionExpression: 'PK, SK' });
    await Promise.all(items.map(k => ddb.send(new DeleteCommand({ TableName: TABLE, Key: { PK: k.PK, SK: k.SK } }))));
  },
  async setPlayerDropped(id, userId, round) {
    await ddb.send(new UpdateCommand({ TableName: TABLE, Key: { PK: `TOURNEY#${id}`, SK: `PLAYER#${userId}` },
      UpdateExpression: 'SET dropped = :d', ExpressionAttributeValues: { ':d': round }, ConditionExpression: 'attribute_exists(PK)' }));
  },

  async deleteTournament(id) {
    const meta = await ddb.send(new GetCommand({ TableName: TABLE, Key: { PK: `TOURNEY#${id}`, SK: 'META' } }));
    const items = await queryAll({ TableName: TABLE, KeyConditionExpression: 'PK = :p',
      ExpressionAttributeValues: { ':p': `TOURNEY#${id}` }, ProjectionExpression: 'PK, SK' });
    if (meta.Item?.tdf_id) items.push({ PK: `TDFID#${meta.Item.tdf_id}`, SK: 'UNIQUE' });
    await Promise.all(items.map(k => ddb.send(new DeleteCommand({ TableName: TABLE, Key: { PK: k.PK, SK: k.SK } }))));
  },

  async getTournamentPlayers(id) {
    const items = await queryAll({ TableName: TABLE, KeyConditionExpression: 'PK = :p AND begins_with(SK, :s)',
      ExpressionAttributeValues: { ':p': `TOURNEY#${id}`, ':s': 'PLAYER#' } });
    const users = await getUsers(items.map(i => i.user_id));
    return items
      .map(i => {
        const u = users.get(i.user_id) || {};
        return { user_id: i.user_id, joined_at: i.joined_at, deck: i.deck || '', dropped: i.dropped || 0, username: u.username,
                 display_name: u.display_name, location: u.location, pokemon_id: u.pokemon_id || '', konami_id: u.konami_id || '' };
      })
      .sort((a, b) => a.joined_at.localeCompare(b.joined_at));
  },

  async joinTournament(id, userId) {
    const joined = now();
    try {
      await ddb.send(new TransactWriteCommand({ TransactItems: [
        { Put: { TableName: TABLE, ConditionExpression: 'attribute_not_exists(PK)', Item: {
          PK: `TOURNEY#${id}`, SK: `PLAYER#${userId}`, type: 'player', GSI1PK: `PLAYER#${userId}`, GSI1SK: joined,
          tournament_id: id, user_id: userId, joined_at: joined } } },
        { Update: { TableName: TABLE, Key: { PK: `TOURNEY#${id}`, SK: 'META' }, UpdateExpression: 'ADD player_count :one',
                    ExpressionAttributeValues: { ':one': 1 } } },
      ] }));
    } catch (err) {
      if (err.name !== 'TransactionCanceledException') throw err; // ya estaba inscrito
    }
  },

  async leaveTournament(id, userId) {
    try {
      await ddb.send(new TransactWriteCommand({ TransactItems: [
        { Delete: { TableName: TABLE, Key: { PK: `TOURNEY#${id}`, SK: `PLAYER#${userId}` }, ConditionExpression: 'attribute_exists(PK)' } },
        { Update: { TableName: TABLE, Key: { PK: `TOURNEY#${id}`, SK: 'META' }, UpdateExpression: 'ADD player_count :m',
                    ExpressionAttributeValues: { ':m': -1 } } },
      ] }));
    } catch (err) {
      if (err.name !== 'TransactionCanceledException') throw err; // no estaba inscrito
    }
  },

  async getMatches(id) {
    const items = await queryAll({ TableName: TABLE, KeyConditionExpression: 'PK = :p AND begins_with(SK, :s)',
      ExpressionAttributeValues: { ':p': `TOURNEY#${id}`, ':s': 'MATCH#' } });
    return items.map(strip).map(m => ({ ...m, player2_id: m.player2_id ?? null, result: m.result ?? null }))
      .sort((a, b) => a.round - b.round || a.table_no - b.table_no);
  },

  async addMatches(id, matches) {
    await Promise.all(matches.map(m => ddb.send(new PutCommand({ TableName: TABLE, Item: {
      PK: `TOURNEY#${id}`, SK: matchSK(m.round, m.table_no), type: 'match',
      tournament_id: id, round: m.round, table_no: m.table_no,
      player1_id: m.player1_id, player2_id: m.player2_id ?? undefined, result: m.result ?? undefined, topcut: m.topcut ? 1 : undefined,
    } }))));
  },

  async setMatchResult(id, round, tableNo, result) {
    const key = { PK: `TOURNEY#${id}`, SK: matchSK(round, tableNo) };
    await ddb.send(new UpdateCommand(result
      ? { TableName: TABLE, Key: key, UpdateExpression: 'SET #r = :r', ExpressionAttributeNames: { '#r': 'result' },
          ExpressionAttributeValues: { ':r': result }, ConditionExpression: 'attribute_exists(PK)' }
      : { TableName: TABLE, Key: key, UpdateExpression: 'REMOVE #r', ExpressionAttributeNames: { '#r': 'result' },
          ConditionExpression: 'attribute_exists(PK)' }));
  },

  async listUserTournamentIds(userId) {
    const items = await queryAll({ TableName: TABLE, IndexName: 'GSI1', KeyConditionExpression: 'GSI1PK = :p',
      ExpressionAttributeValues: { ':p': `PLAYER#${userId}` } });
    return items.map(i => i.tournament_id);
  },
};

const matchSK = (round, table) => `MATCH#${String(round).padStart(3, '0')}#${String(table).padStart(4, '0')}`;

// Añade a cada torneo el usuario y nombre de quien lo organiza
async function withOrganizers(list) {
  const users = await getUsers(list.map(t => t.organizer_id).filter(id => id != null));
  return list.map(t => {
    const u = users.get(t.organizer_id) || {};
    return { ...t, player_count: t.player_count || 0, organizer_username: u.username, organizer_name: u.display_name };
  });
}
