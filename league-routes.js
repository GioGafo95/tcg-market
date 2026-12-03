// Rutas de la Liga El Lobby (/api/league): inscripción con comprobante, grupos, calendario, resultados y Top 8.
// Toda la liga es un solo documento versionado (KV): cada cambio se guarda solo si nadie más lo cambió al mismo
// tiempo; si sí, se vuelve a leer y se reintenta (así dos reportes simultáneos no se pisan).
import { randomBytes } from 'node:crypto';
import {
  DECKS, STAGES, LeagueError, groupSchedule, roundWindow, seriesFromGames, adminResult, standings,
  topCutSeeds, topCutMatches, nextTopCutMatches, podium, deckStats,
} from './league.js';

const KEY = 'league-el-lobby-t1';
const STATUS = ['registration', 'closed', 'groups', 'topcut', 'finished'];
const MAX_PROOF = 4 * 1024 * 1024;

const blank = () => ({
  rev: 0, id: 'el-lobby-t1', name: 'Liga El Lobby · Temporada 1', status: 'registration',
  fee: 300, capacity: 24, start_date: '', groups: ['A', 'B'],
  // Datos de pago iniciales (el organizador los puede cambiar desde el panel)
  payment_info: 'Mercado Pago\nCLABE: 722969020035122734\nA nombre de: Alejandro Astorga\nConcepto: Liga El Lobby + tu usuario de Macai TCG',
  entries: [], matches: [], created_at: new Date().toISOString(),
});

export function mountLeague(app, { repo, requireAuth, requireAdmin, HttpError, str, sameId, isAdmin, putPrivateFile, getPrivateFile, deletePrivateFile }) {
  const load = async () => (await repo.getKV(KEY)) || blank();

  // Lee, aplica el cambio y guarda con control de versión (hasta 6 intentos)
  async function update(fn) {
    for (let i = 0; i < 6; i++) {
      const doc = await load();
      const rev = doc.rev || 0;
      let next;
      try { next = (await fn(JSON.parse(JSON.stringify(doc)))) || doc; }
      catch (err) { if (err instanceof LeagueError) throw new HttpError(400, err.message); throw err; }
      next.rev = rev + 1;
      if (await repo.casKV(KEY, rev, next)) return next;
    }
    throw new HttpError(409, 'Mucha actividad en este momento. Intenta de nuevo.');
  }

  const entryOf = (doc, userId) => doc.entries.find(e => sameId(e.user_id, userId));
  const started = doc => ['groups', 'topcut', 'finished'].includes(doc.status);

  function validateDecks(body) {
    const decks = Array.isArray(body) ? body : [];
    if (decks.length !== DECKS) throw new HttpError(400, `Registra exactamente ${DECKS} decks.`);
    const out = decks.map((d, i) => {
      const name = str(d?.name, 60);
      if (name.length < 2) throw new HttpError(400, `Escribe el nombre del deck ${i + 1}.`);
      return { name, list: str(d?.list, 3000) };
    });
    if (new Set(out.map(d => d.name.toLowerCase())).size !== DECKS) throw new HttpError(400, 'Los 3 decks deben ser de arquetipos distintos.');
    return out;
  }

  function decodeProof(dataUrl) {
    const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(typeof dataUrl === 'string' ? dataUrl : '');
    if (!m) throw new HttpError(400, 'Sube la captura de tu transferencia (JPG, PNG o WebP).');
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length > MAX_PROOF) throw new HttpError(400, 'La captura debe pesar menos de 4 MB.');
    const isJpeg = buf[0] === 0xff && buf[1] === 0xd8;
    const isPng = buf[0] === 0x89 && buf.subarray(1, 4).toString() === 'PNG';
    const isWebp = buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP';
    if (!isJpeg && !isPng && !isWebp) throw new HttpError(400, 'La captura no es una imagen válida.');
    return { buf, type: isJpeg ? 'image/jpeg' : isPng ? 'image/png' : 'image/webp' };
  }
  const contentTypeOf = buf => (buf[0] === 0xff ? 'image/jpeg' : buf[0] === 0x89 ? 'image/png' : 'image/webp');

  // ---------- Vista según quién mira y en qué fase va la liga ----------
  function view(doc, user) {
    const admin = isAdmin(user);
    const mine = user ? entryOf(doc, user.id) : null;
    const active = doc.entries.filter(e => e.status !== 'rejected');
    const approved = doc.entries.filter(e => e.status === 'approved');
    const entryOut = (e, full) => ({
      user_id: e.user_id, username: e.username, display_name: e.display_name, status: e.status, group: e.group || null,
      decks: e.decks, note: e.note || '', created_at: e.created_at, updated_at: e.updated_at,
      ...(full ? { contact: e.contact || '', has_proof: !!e.proof, proof_url: e.proof ? `/api/league/proof/${e.user_id}` : null } : {}),
    });
    const out = {
      league: {
        name: doc.name, status: doc.status, fee: doc.fee, capacity: doc.capacity, start_date: doc.start_date,
        groups: doc.groups, spots_taken: active.length, approved: approved.length,
        payment_info: doc.status === 'registration' || admin ? doc.payment_info : '',
      },
      me: mine ? entryOut(mine, true) : null,
      admin,
    };
    if (admin) out.entries = doc.entries.map(e => entryOut(e, true));
    if (started(doc)) {
      const players = approved.filter(e => e.group);
      const amIn = !!(mine && mine.status === 'approved') || admin;
      out.players = players.map(e => ({ ...entryOut(e, false), ...(amIn ? { contact: e.contact || '' } : {}) }));
      const tables = Object.fromEntries(doc.groups.map(g => [g, standings(players.filter(e => e.group === g).map(e => e.user_id), doc.matches)]));
      out.tables = tables;
      out.matches = doc.matches;
      const rounds = Math.max(0, ...doc.matches.filter(m => m.stage === 'group').map(m => m.round));
      out.windows = doc.start_date ? Array.from({ length: rounds }, (_, i) => roundWindow(doc.start_date, i + 1)) : [];
      out.podium = podium(doc.matches);
      const decksOf = id => players.find(e => sameId(e.user_id, id))?.decks || [];
      out.deck_stats = deckStats(doc.matches, decksOf);
      out.stages = STAGES;
    }
    return out;
  }

  app.get('/api/league', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(view(await load(), req.user));
  });

  // ---------- Inscripción del jugador ----------
  app.post('/api/league/entry', requireAuth, async (req, res) => {
    const decks = validateDecks(req.body.decks);
    const proof = req.body.proof ? decodeProof(req.body.proof) : null;
    let saved = null;
    if (proof) {
      saved = `league/${randomBytes(12).toString('hex')}.${proof.type.split('/')[1].replace('jpeg', 'jpg')}`;
      await putPrivateFile(saved, proof.buf, proof.type);
    }
    let oldProof = null;
    const doc = await update(doc => {
      const u = req.user, e = entryOf(doc, u.id), nowIso = new Date().toISOString();
      if (started(doc)) throw new HttpError(400, 'La liga ya empezó: los decks solo los puede cambiar el organizador.');
      if (!e) {
        if (doc.status !== 'registration') throw new HttpError(400, 'Las inscripciones están cerradas.');
        if (!doc.payment_info) throw new HttpError(400, 'El organizador aún no publica los datos para el pago.');
        if (!saved) throw new HttpError(400, 'Sube la captura de tu transferencia.');
        if (doc.entries.filter(x => x.status !== 'rejected').length >= doc.capacity) throw new HttpError(400, 'El cupo de la liga ya está lleno.');
        doc.entries.push({ user_id: u.id, username: u.username, display_name: u.display_name || u.username, contact: u.contact || '',
          decks, proof: saved, status: 'pending', note: '', group: null, created_at: nowIso, updated_at: nowIso });
        return doc;
      }
      e.decks = decks; e.updated_at = nowIso;
      e.display_name = u.display_name || u.username; e.contact = u.contact || '';
      if (saved) {
        if (e.status === 'approved') throw new HttpError(400, 'Tu pago ya fue aprobado; no necesitas subir otra captura.');
        if (doc.status !== 'registration') throw new HttpError(400, 'Las inscripciones están cerradas.');
        oldProof = e.proof; e.proof = saved; e.status = 'pending'; e.note = '';
      }
      return doc;
    }).catch(async err => { if (saved) await deletePrivateFile(saved); throw err; });
    if (oldProof && oldProof !== saved) await deletePrivateFile(oldProof);
    res.json(view(doc, req.user));
  });

  app.delete('/api/league/entry', requireAuth, async (req, res) => {
    let proof = null;
    const doc = await update(doc => {
      const e = entryOf(doc, req.user.id);
      if (!e) throw new HttpError(404, 'No estás inscrito.');
      if (e.status === 'approved') throw new HttpError(400, 'Tu pago ya fue aprobado; habla con el organizador para darte de baja.');
      proof = e.proof;
      doc.entries = doc.entries.filter(x => x !== e);
      return doc;
    });
    if (proof) await deletePrivateFile(proof);
    res.json(view(doc, req.user));
  });

  // Captura de la transferencia: solo la ve su dueño o un administrador
  app.get('/api/league/proof/:userId', requireAuth, async (req, res) => {
    if (!isAdmin(req.user) && !sameId(req.user.id, req.params.userId)) throw new HttpError(403, 'No tienes acceso a este comprobante.');
    const e = entryOf(await load(), req.params.userId);
    const buf = e?.proof ? await getPrivateFile(e.proof) : null;
    if (!buf) throw new HttpError(404, 'Comprobante no encontrado.');
    res.set({ 'Content-Type': contentTypeOf(buf), 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' });
    res.send(buf);
  });

  // ---------- Resultados ----------
  app.put('/api/league/matches/:id', requireAuth, async (req, res) => {
    const admin = isAdmin(req.user);
    const doc = await update(doc => {
      const m = doc.matches.find(x => x.id === req.params.id);
      if (!m) throw new HttpError(404, 'Partida no encontrada.');
      if (m.p2 == null) throw new HttpError(400, 'Es un descanso (bye): no hay nada que reportar.');
      const mine = sameId(m.p1, req.user.id) || sameId(m.p2, req.user.id);
      if (!admin && !mine) throw new HttpError(403, 'Solo los jugadores de esta serie pueden reportarla.');
      const stageOpen = m.stage === 'group' ? doc.status === 'groups' : doc.status === 'topcut';
      if (!admin && !stageOpen) throw new HttpError(400, 'Esta fase ya cerró; pide al organizador cualquier corrección.');
      if (!admin && m.stage !== 'group' && doc.matches.some(x => x.stage !== 'group' && x.round > m.round))
        throw new HttpError(400, 'La siguiente ronda ya empezó; pide al organizador cualquier corrección.');
      if (admin && req.body.clear) { m.result = null; }
      else if (admin && (req.body.type === 'wo' || req.body.type === 'dl')) m.result = adminResult(req.body, m.stage);
      else m.result = seriesFromGames(req.body.games);
      m.reported_by = req.user.username; m.reported_at = new Date().toISOString();
      if (m.stage !== 'group') {
        doc.matches.push(...nextTopCutMatches(doc.matches));
        if (podium(doc.matches)?.third) doc.status = 'finished';
      }
      return doc;
    });
    res.json(view(doc, req.user));
  });

  // ---------- Administración ----------
  app.put('/api/league/settings', requireAdmin, async (req, res) => {
    const doc = await update(doc => {
      const b = req.body;
      if (b.name !== undefined) doc.name = str(b.name, 80) || doc.name;
      if (b.fee !== undefined) doc.fee = Math.max(0, Math.round(Number(b.fee) || 0));
      if (b.capacity !== undefined) {
        const c = Math.round(Number(b.capacity) || 0);
        if (c < 4 || c > 128) throw new HttpError(400, 'El cupo debe ser de 4 a 128 jugadores.');
        doc.capacity = c;
      }
      if (b.payment_info !== undefined) doc.payment_info = str(b.payment_info, 600);
      if (b.start_date !== undefined) {
        if (b.start_date && !/^\d{4}-\d{2}-\d{2}$/.test(b.start_date)) throw new HttpError(400, 'Fecha de inicio no válida.');
        if (started(doc) && b.start_date !== doc.start_date && !b.start_date) throw new HttpError(400, 'La liga ya empezó: necesita fecha de inicio.');
        doc.start_date = b.start_date;
      }
      return doc;
    });
    res.json(view(doc, req.user));
  });

  app.post('/api/league/entries/:userId/review', requireAdmin, async (req, res) => {
    const status = ['approved', 'rejected', 'pending'].includes(req.body.status) ? req.body.status : null;
    if (!status) throw new HttpError(400, 'Estado no válido.');
    const doc = await update(doc => {
      const e = entryOf(doc, req.params.userId);
      if (!e) throw new HttpError(404, 'Inscripción no encontrada.');
      if (started(doc) && status !== 'approved') throw new HttpError(400, 'La liga ya empezó: no se puede quitar a un jugador de los grupos.');
      e.status = status; e.note = str(req.body.note, 300);
      if (status !== 'approved') e.group = null;
      e.reviewed_by = req.user.username; e.updated_at = new Date().toISOString();
      return doc;
    });
    res.json(view(doc, req.user));
  });

  app.put('/api/league/entries/:userId', requireAdmin, async (req, res) => {
    const doc = await update(doc => {
      const e = entryOf(doc, req.params.userId);
      if (!e) throw new HttpError(404, 'Inscripción no encontrada.');
      if (req.body.decks !== undefined) e.decks = validateDecks(req.body.decks);
      if (req.body.group !== undefined) {
        if (started(doc)) throw new HttpError(400, 'La liga ya empezó: los grupos ya no se pueden cambiar.');
        const g = req.body.group || null;
        if (g && !doc.groups.includes(g)) throw new HttpError(400, 'Grupo no válido.');
        if (g && e.status !== 'approved') throw new HttpError(400, 'Aprueba el pago antes de asignar un grupo.');
        e.group = g;
      }
      e.updated_at = new Date().toISOString();
      return doc;
    });
    res.json(view(doc, req.user));
  });

  app.delete('/api/league/entries/:userId', requireAdmin, async (req, res) => {
    let proof = null;
    const doc = await update(doc => {
      const e = entryOf(doc, req.params.userId);
      if (!e) throw new HttpError(404, 'Inscripción no encontrada.');
      if (started(doc) && e.group) throw new HttpError(400, 'La liga ya empezó: este jugador está en un grupo.');
      proof = e.proof;
      doc.entries = doc.entries.filter(x => x !== e);
      return doc;
    });
    if (proof) await deletePrivateFile(proof);
    res.json(view(doc, req.user));
  });

  // Cambios de fase: abrir/cerrar inscripciones, iniciar grupos (genera el calendario), Top 8, terminar
  app.post('/api/league/status', requireAdmin, async (req, res) => {
    const to = req.body.status;
    if (!STATUS.includes(to)) throw new HttpError(400, 'Fase no válida.');
    const doc = await update(doc => {
      const from = doc.status;
      const ok = {
        registration: ['closed'], closed: ['registration', 'groups'], groups: ['closed', 'topcut'], topcut: ['groups', 'finished'], finished: ['topcut'],
      }[from] || [];
      if (!ok.includes(to)) throw new HttpError(400, `No se puede pasar de "${from}" a "${to}".`);
      if (from === 'closed' && to === 'groups') {
        if (!doc.start_date) throw new HttpError(400, 'Define la fecha de inicio (un lunes) antes de generar el calendario.');
        const approved = doc.entries.filter(e => e.status === 'approved');
        const missing = approved.filter(e => !e.group);
        if (missing.length) throw new HttpError(400, `Falta asignar grupo a: ${missing.map(e => e.display_name).join(', ')}.`);
        const groups = Object.fromEntries(doc.groups.map(g => [g, approved.filter(e => e.group === g).map(e => e.user_id)]));
        if (Object.values(groups).some(ids => ids.length < 2)) throw new HttpError(400, 'Cada grupo necesita al menos 2 jugadores.');
        doc.matches = groupSchedule(groups);
      }
      if (from === 'groups' && to === 'closed') {
        if (!req.body.confirm) throw new HttpError(400, 'Confirma que quieres borrar el calendario y sus resultados.');
        doc.matches = [];
      }
      if (from === 'groups' && to === 'topcut') {
        const pending = doc.matches.filter(m => m.stage === 'group' && !m.result);
        if (pending.length) throw new HttpError(400, `Faltan ${pending.length} series de grupos por resultado (puedes marcar W.O. o doble derrota).`);
        const approved = doc.entries.filter(e => e.status === 'approved' && e.group);
        const tables = Object.fromEntries(doc.groups.map(g => [g, standings(approved.filter(e => e.group === g).map(e => e.user_id), doc.matches)]));
        doc.matches.push(...topCutMatches(topCutSeeds(tables)));
      }
      if (from === 'topcut' && to === 'groups') {
        if (!req.body.confirm) throw new HttpError(400, 'Confirma que quieres borrar el Top 8.');
        doc.matches = doc.matches.filter(m => m.stage === 'group');
      }
      doc.status = to;
      return doc;
    });
    res.json(view(doc, req.user));
  });
}
