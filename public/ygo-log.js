// Lector del log de un duelo de Duelingbook (texto de duelingbook.com/log?id=… o el JSON de la repetición).
// Se usa en el navegador (vista previa) y en el servidor (para validar y guardar), igual que ptcgl-log.js.
// Cada línea: "[m:ss] Usuario: acción"; los mensajes de chat van entre comillas.

export const HAND_TRAPS = [
  'Ash Blossom & Joyous Spring', 'Maxx "C"', 'Effect Veiler', 'Infinite Impermanence', 'Ghost Ogre & Snow Rabbit',
  'Ghost Belle & Haunted Mansion', 'Ghost Mourner & Moonlit Chill', 'Ghost Sister & Spooky Dogwood', 'Droll & Lock Bird',
  'Nibiru, the Primal Being', 'PSY-Framegear Gamma', 'D.D. Crow', 'Dimension Shifter', 'Mulcharmy Purulia', 'Mulcharmy Fuwalos',
  'Mulcharmy Meowls', 'Bystial Magnamhut', 'Bystial Druiswurm', 'Retaliating "C"', 'Skull Meister', 'Contact "C"',
  'Fantastical Dragon Phantazmay', 'Called by the Grave', 'Crossout Designator', 'Dominus Impulse', 'Dominus Purge',
];
const HT = new Set(HAND_TRAPS.map(n => n.toLowerCase()));

const LINE = /^\s*(?:\[(\d{1,3}:\d{2}(?::\d{2})?)\]\s*)?([^:\n"]{1,40}?):\s+(.+?)\s*$/;
// Acciones que solo hace un jugador (no un espectador) y que sirven para saber quiénes duelan
const ACTION = /^(Drew a card|Chose to go (first|second)|Entered (Draw|Standby|Main|Battle|End) Phase|Ended turn|Activated|Normal Summoned|Special Summoned|Tribute Summoned|Set |Sent |Banished|Admitted defeat|Shuffled deck|Won Rock-Paper-Scissors)/;
const LOSS = /^(Admitted defeat|Lost Duel|Lost the duel)$/i;
const QUIT = /^(Quit duel|Left duel)$/i;
const OWN_CARD = /^(Activated|Normal Summoned|Special Summoned|Tribute Summoned|Flip Summoned|Set|Overlayed|Synchro Summoned|Link Summoned|Ritual Summoned|Fusion Summoned)\b/;
// Nombres entre comillas; un nombre puede llevar comillas dentro (Maxx "C"), así que el cierre va antes de " from", " to", "(", etc.
const quoted = s => [...s.matchAll(/"(.+?)"(?=\s+(?:from|to|in|onto|on|and|with|\()\b|\s*\(|\s*$|\s*,)/g)].map(m => m[1]);

// JSON de la repetición → mismas líneas de texto que muestra la página del log
function jsonToText(j) {
  const out = [];
  const push = l => l && l.public_log && out.push(`${l.timestamp || ''} ${l.username || ''}: ${l.public_log}`.trim());
  (j.logs || []).forEach(push);
  for (const p of j.plays || []) (Array.isArray(p.log) ? p.log : [p.log]).forEach(push);
  return out.join('\n');
}

export function toLogText(raw) {
  const t = String(raw || '').trim();
  if (t.startsWith('{')) { try { const j = JSON.parse(t); if (j.plays) return jsonToText(j); } catch { /* no es JSON */ } }
  return t;
}

export function parseDuelingbook(raw) {
  const text = toLogText(raw);
  const lines = [];
  for (const l of text.split(/\r?\n/)) {
    const m = LINE.exec(l); if (!m) continue;
    const msg = m[3];
    lines.push({ ts: m[1] || '', who: m[2].trim(), msg, chat: /^".*"$/.test(msg) });
  }
  // Jugadores: los dos con más acciones de duelo (los espectadores solo escriben en el chat)
  const count = new Map();
  for (const l of lines) if (!l.chat && ACTION.test(l.msg)) count.set(l.who, (count.get(l.who) || 0) + 1);
  const players = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([n]) => n);
  const res = { players, games: [], format: 'bo1', host: '' };
  if (players.length < 2) return res;
  const other = p => players.find(x => x !== p);
  const host = lines.find(l => /hosted .*Match|hosted .*Duel/i.test(l.msg));
  if (host) { res.host = host.msg; if (/2 out of 3|best of 3|Match/i.test(host.msg)) res.format = 'bo3'; }

  let g = null;
  const close = () => { if (g) res.games.push(g); g = null; };
  for (const l of lines) {
    if (!players.includes(l.who) || l.chat) continue;
    const go = /^Chose to go (first|second)$/.exec(l.msg);
    if (go) {
      close();
      g = { first: go[1] === 'first' ? l.who : other(l.who), winner: null, turns: 1, lp: Object.fromEntries(players.map(p => [p, 8000])),
            cards: Object.fromEntries(players.map(p => [p, new Map()])), handtraps: Object.fromEntries(players.map(p => [p, []])), reason: '' };
      continue;
    }
    if (!g) continue;
    if (g.winner) { continue; }
    if (LOSS.test(l.msg)) { g.winner = other(l.who); g.reason = 'admit'; continue; }
    if (QUIT.test(l.msg)) { g.winner = other(l.who); g.reason = 'quit'; continue; }
    if (/^Ended turn$/.test(l.msg)) g.turns++;
    const lp = /^(Lost|Gained|Paid) (\d+) LP/.exec(l.msg);
    if (lp) {
      g.lp[l.who] += (lp[1] === 'Gained' ? 1 : -1) * Number(lp[2]);
      if (g.lp[l.who] <= 0) { g.winner = other(l.who); g.reason = 'lp'; }
      continue;
    }
    const setLp = /^Set (?:LP|Life Points) to (\d+)/.exec(l.msg);
    if (setLp) { g.lp[l.who] = Number(setLp[1]); continue; }
    if (OWN_CARD.test(l.msg)) for (const c of quoted(l.msg)) g.cards[l.who].set(c, (g.cards[l.who].get(c) || 0) + 1);
    // Hand traps: activadas o enviadas/desterradas desde la mano
    if (/from hand/.test(l.msg)) for (const c of quoted(l.msg)) if (HT.has(c.toLowerCase())) g.handtraps[l.who].push(c);
  }
  close();
  if (res.games.length > 1) res.format = 'bo3';
  return res;
}

// Todas las cartas que jugó alguien en el match (para adivinar su deck)
export const cardsOf = (st, p) => {
  const all = new Map();
  for (const g of st.games) for (const [c, n] of g.cards[p] || []) all.set(c, (all.get(c) || 0) + n);
  return all;
};

// Deck más probable: el arquetipo del metajuego cuyo nombre aparece en más cartas jugadas
export function guessYgoDeck(cards, deckNames) {
  const names = [...cards.keys()].map(c => c.toLowerCase());
  let best = '', score = 1;
  for (const d of new Set(deckNames)) {
    if (d.includes('/')) continue;
    const k = d.toLowerCase();
    const s = names.filter(n => n.includes(k)).length;
    if (s > score) { best = d; score = s; }
  }
  if (best) return best;
  // Respaldo (arquetipo fuera del meta): la palabra que más se repite entre los nombres de las cartas
  const STOP = new Set(['the', 'of', 'and', 'from', 'dragon', 'pot', 'card', 'number', 'with', 'magic', 'trap', 'spell', 'monster', 'lord']);
  const words = new Map();
  for (const n of cards.keys()) for (const w of new Set(n.split(/[^A-Za-z-]+/).filter(w => w.length >= 4 && !STOP.has(w.toLowerCase()))))
    words.set(w, (words.get(w) || 0) + 1);
  const [w, c] = [...words.entries()].sort((a, b) => b[1] - a[1])[0] || [];
  return c >= 3 ? w : '';
}

// Resumen desde el punto de vista de "me": un juego por cada duelo del match
export function gamesFor(st, me) {
  return st.games.filter(g => g.winner).map(g => ({ result: g.winner === me ? 'W' : 'L', first: g.first === me, handtraps: g.handtraps[me].length, turns: g.turns }));
}
