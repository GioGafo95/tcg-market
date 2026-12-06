// Ranking de jugadores (Elo) con los torneos jugados en la app, por juego y temporada (año).
// Todos empiezan con 1500. K = 40 en sus primeras 10 partidas (para ubicarse rápido) y 24 después.
// No cuentan los byes ni las dobles derrotas (no hay ganador), ni los torneos importados de TOM (sus jugadores no
// siempre tienen cuenta). El empate vale medio punto.
const START = 1500;
const kOf = games => (games < 10 ? 40 : 24);
const expected = (a, b) => 1 / (1 + 10 ** ((b - a) / 400));

// tournaments: [{ id, name, game, starts_at, matches: [...], players: [...] }] en orden cronológico
export function computeElo(tournaments) {
  const P = new Map();
  const get = (id, info) => {
    const k = String(id);
    if (!P.has(k)) P.set(k, { user_id: k, rating: START, peak: START, games: 0, w: 0, l: 0, t: 0, tournaments: new Set(), history: [], h2h: new Map(), decks: new Map(), ...info });
    return P.get(k);
  };
  for (const t of tournaments) {
    const info = new Map(t.players.map(p => [String(p.user_id), p]));
    for (const p of t.players) {
      const r = get(p.user_id, { username: p.username, display_name: p.display_name, location: p.location });
      r.tournaments.add(t.id);
      if (p.deck) r.decks.set(p.deck, (r.decks.get(p.deck) || 0) + 1);
    }
    for (const m of t.matches) {
      if (m.player2_id == null || !m.result || m.result === 'dl') continue;
      const a = get(m.player1_id, info.get(String(m.player1_id)) || {}), b = get(m.player2_id, info.get(String(m.player2_id)) || {});
      const sa = m.result === 'p1' ? 1 : m.result === 'p2' ? 0 : 0.5;
      const ea = expected(a.rating, b.rating);
      const da = kOf(a.games) * (sa - ea), db = kOf(b.games) * ((1 - sa) - (1 - ea));
      a.rating += da; b.rating += db;
      for (const [x, y, s] of [[a, b, sa], [b, a, 1 - sa]]) {
        x.games++; if (s === 1) x.w++; else if (s === 0) x.l++; else x.t++;
        x.peak = Math.max(x.peak, x.rating);
        const h = x.h2h.get(y.user_id) || { user_id: y.user_id, w: 0, l: 0, t: 0 };
        if (s === 1) h.w++; else if (s === 0) h.l++; else h.t++;
        x.h2h.set(y.user_id, h);
      }
    }
    for (const p of t.players) { const r = P.get(String(p.user_id)); if (r?.games) r.history.push([String(t.starts_at || '').slice(0, 10), Math.round(r.rating), t.name]); }
  }
  return [...P.values()].map(r => ({
    ...r, rating: Math.round(r.rating), peak: Math.round(r.peak), tournaments: r.tournaments.size,
    h2h: [...r.h2h.values()].map(h => ({ ...h, username: P.get(h.user_id)?.username, display_name: P.get(h.user_id)?.display_name })).sort((x, y) => (y.w + y.l + y.t) - (x.w + x.l + x.t)),
    decks: [...r.decks].sort((x, y) => y[1] - x[1]).map(([name, n]) => ({ name, n })),
  })).sort((x, y) => y.rating - x.rating);
}
