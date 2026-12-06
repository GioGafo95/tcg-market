// Datos personales de cada usuario guardados en la base de datos (kv):
//  - Colección de Yu-Gi-Oh! (copias que tengo de cada carta) → saber qué me falta de un deck
//  - Avisos dentro de la app (alguien publicó una carta que busco, me toca jugar, etc.)
//  - Reseñas de vendedores
const MAX_COLLECTION = 3000;
const MAX_NOTIFS = 60;

export function createUserData(ctx) {
  const { repo, HttpError, str, sameId } = ctx;
  const collKey = uid => `collection-${uid}`;
  const notifKey = uid => `notifs-${uid}`;
  const reviewsKey = uid => `reviews-${uid}`;

  async function getCollection(uid) { return (await repo.getKV(collKey(uid)).catch(() => null)) || { cards: {} }; }

  // Aviso para un usuario: { id, at, kind, text, href }
  async function notify(uid, { kind, text, href = '' }) {
    const cur = (await repo.getKV(notifKey(uid)).catch(() => null)) || { items: [], seen_at: null };
    cur.items.unshift({ id: Math.random().toString(36).slice(2, 10), at: new Date().toISOString(), kind, text: String(text).slice(0, 240), href: String(href).slice(0, 200) });
    cur.items = cur.items.slice(0, MAX_NOTIFS);
    await repo.putKV(notifKey(uid), cur).catch(() => {});
  }

  async function reviewsOf(uid) { return (await repo.getKV(reviewsKey(uid)).catch(() => null)) || { items: [] }; }
  const reviewSummary = r => {
    const n = r.items.length;
    return { count: n, avg: n ? Math.round(r.items.reduce((a, x) => a + x.stars, 0) / n * 10) / 10 : null };
  };

  function mount(app, { requireAuth }) {
    // ---------- Colección ----------
    app.get('/api/collection', requireAuth, async (req, res) => {
      res.set('Cache-Control', 'no-store');
      res.json(await getCollection(req.user.id));
    });
    // Suma o resta copias de una carta: { delta, name, kind } → { n }
    app.put('/api/collection/:id', requireAuth, async (req, res) => {
      const id = String(req.params.id || '');
      if (!/^\d{1,10}$/.test(id)) throw new HttpError(400, 'Carta no válida.');
      const delta = Number(req.body.delta);
      const set = req.body.set != null ? Number(req.body.set) : null;
      if (set == null && (!Number.isInteger(delta) || Math.abs(delta) > 60)) throw new HttpError(400, 'Cantidad no válida.');
      const c = await getCollection(req.user.id);
      const cur = c.cards[id]?.n || 0;
      const n = Math.max(0, Math.min(99, set != null && Number.isInteger(set) ? set : cur + delta));
      if (n === 0) delete c.cards[id];
      else {
        if (!c.cards[id] && Object.keys(c.cards).length >= MAX_COLLECTION) throw new HttpError(400, `Tu colección admite ${MAX_COLLECTION} cartas distintas.`);
        c.cards[id] = { n, name: str(req.body.name, 120) || c.cards[id]?.name || '', kind: str(req.body.kind, 10) || c.cards[id]?.kind || '' };
      }
      await repo.putKV(collKey(req.user.id), c);
      res.json({ n });
    });
    // Agregar todas las cartas de un deck (o de una lista) a la colección: { cards: [{ id, name, kind, qty }] }
    app.post('/api/collection/bulk', requireAuth, async (req, res) => {
      const list = (Array.isArray(req.body.cards) ? req.body.cards : []).slice(0, 200);
      const c = await getCollection(req.user.id);
      let added = 0;
      for (const x of list) {
        const id = String(x?.id || '');
        const q = Number(x?.qty);
        if (!/^\d{1,10}$/.test(id) || !Number.isInteger(q) || q < 1 || q > 60) continue;
        if (!c.cards[id] && Object.keys(c.cards).length >= MAX_COLLECTION) break;
        const n = req.body.mode === 'max' ? Math.max(c.cards[id]?.n || 0, q) : Math.min(99, (c.cards[id]?.n || 0) + q);
        c.cards[id] = { n, name: str(x.name, 120) || c.cards[id]?.name || '', kind: str(x.kind, 10) || c.cards[id]?.kind || '' };
        added++;
      }
      await repo.putKV(collKey(req.user.id), c);
      res.json({ ok: true, added, total: Object.keys(c.cards).length });
    });

    // ---------- Avisos ----------
    app.get('/api/notifications', requireAuth, async (req, res) => {
      const cur = (await repo.getKV(notifKey(req.user.id)).catch(() => null)) || { items: [], seen_at: null };
      res.set('Cache-Control', 'no-store');
      res.json({ items: cur.items, unread: cur.items.filter(x => !cur.seen_at || x.at > cur.seen_at).length });
    });
    app.post('/api/notifications/seen', requireAuth, async (req, res) => {
      const cur = (await repo.getKV(notifKey(req.user.id)).catch(() => null)) || { items: [] };
      cur.seen_at = new Date().toISOString();
      await repo.putKV(notifKey(req.user.id), cur).catch(() => {});
      res.json({ ok: true });
    });

    // ---------- Reseñas de vendedores ----------
    // Una reseña por persona y vendedor (se puede cambiar). No hay forma de comprobar la compra: se pide haber
    // tenido sesión y se muestra quién la escribió, y el vendedor puede responder una vez.
    app.get('/api/users/:username/reviews', async (req, res) => {
      const u = await repo.findUserByUsername(str(req.params.username, 30));
      if (!u) throw new HttpError(404, 'Usuario no encontrado.');
      const r = await reviewsOf(u.id);
      res.set('Cache-Control', 'no-store');
      res.json({ ...reviewSummary(r), items: r.items.slice(0, 50), mine: req.user ? r.items.find(x => sameId(x.user_id, req.user.id)) || null : null });
    });
    app.post('/api/users/:username/reviews', requireAuth, async (req, res) => {
      const u = await repo.findUserByUsername(str(req.params.username, 30));
      if (!u || u.blocked) throw new HttpError(404, 'Usuario no encontrado.');
      if (sameId(u.id, req.user.id)) throw new HttpError(400, 'No puedes reseñarte a ti mismo.');
      const stars = Number(req.body.stars);
      if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new HttpError(400, 'Elige de 1 a 5 estrellas.');
      const r = await reviewsOf(u.id);
      const prev = r.items.find(x => sameId(x.user_id, req.user.id));
      const item = { user_id: req.user.id, username: req.user.username, display_name: req.user.display_name || req.user.username,
        stars, text: str(req.body.text, 500), at: new Date().toISOString(), reply: prev?.reply || '' };
      r.items = [item, ...r.items.filter(x => !sameId(x.user_id, req.user.id))].slice(0, 300);
      await repo.putKV(reviewsKey(u.id), r);
      if (!prev) await notify(u.id, { kind: 'review', text: `@${req.user.username} te dejó una reseña de ${stars}★`, href: `#/vendedor/${encodeURIComponent(u.username)}` });
      res.json({ ok: true, ...reviewSummary(r) });
    });
    app.delete('/api/users/:username/reviews', requireAuth, async (req, res) => {
      const u = await repo.findUserByUsername(str(req.params.username, 30));
      if (!u) throw new HttpError(404, 'Usuario no encontrado.');
      const r = await reviewsOf(u.id);
      const who = ctx.isAdmin(req.user) && req.query.user ? String(req.query.user) : String(req.user.id);
      r.items = r.items.filter(x => String(x.user_id) !== who);
      await repo.putKV(reviewsKey(u.id), r);
      res.json({ ok: true, ...reviewSummary(r) });
    });
    // Respuesta del vendedor a una reseña
    app.put('/api/me/reviews/:userId/reply', requireAuth, async (req, res) => {
      const r = await reviewsOf(req.user.id);
      const it = r.items.find(x => String(x.user_id) === String(req.params.userId));
      if (!it) throw new HttpError(404, 'Reseña no encontrada.');
      it.reply = str(req.body.reply, 400);
      await repo.putKV(reviewsKey(req.user.id), r);
      res.json({ ok: true });
    });
  }

  return { mount, notify, getCollection, reviewsOf, reviewSummary };
}
