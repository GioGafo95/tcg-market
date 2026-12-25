// Imágenes adaptables: cada imagen se sirve en WebP al ancho que de verdad se muestra.
//   /img/ygo/<small|full|art|set>/w<ancho>/<id>.webp   cartas y sets de Yu-Gi-Oh! (nuestra copia de YGOPRODeck)
//   /img/u/w<ancho>/<photos|ref>/<archivo>.webp        fotos del mercado e imágenes guardadas en /uploads
//   /img/x/w<ancho>/<host+ruta en base64url>.webp      imágenes de Pokémon de hosts permitidos (TCGdex, Limitless, PokeAPI)
// La primera vez se redimensiona con sharp y la versión se guarda en el almacenamiento (img-cache/…); CloudFront y el
// navegador la guardan un año. Si sharp no está disponible, se redirige a la imagen original (nunca se rompe la página).
import { createHash } from 'node:crypto';

export const IMG_WIDTHS = [80, 120, 160, 200, 240, 320, 400, 480, 640, 800, 1000];
const QUALITY = 80;
// Solo estas rutas externas se pueden redimensionar (no es un proxy abierto)
const X_ALLOW = {
  'assets.tcgdex.net': /^\/[a-z]{2}(?:-[a-z]{2})?\/[a-z0-9]+\/[a-z0-9.]+\/(?:[A-Za-z0-9.-]+\/(?:low|high)|(?:logo|symbol))\.(?:webp|png|jpg)$/,
  'limitlesstcg.nyc3.cdn.digitaloceanspaces.com': /^\/tpci\/[A-Za-z0-9]+\/[A-Za-z0-9_-]+\.png$/,
  'raw.githubusercontent.com': /^\/PokeAPI\/sprites\/master\/sprites\/pokemon\/(?:other\/official-artwork\/)?\d{1,5}\.png$/,
};
const U_ALLOW = /^(?:photos\/[a-f0-9]{32}\.(?:jpg|png|webp)|ref\/[a-z0-9-]{3,80}\.(?:jpg|png|webp))$/;

let sharpP = null;
const loadSharp = () => (sharpP ??= import('sharp').then(m => m.default).catch(err => { console.error('sharp no disponible:', err.message); return null; }));
export const sharpStatus = async () => ((await loadSharp()) ? 'ok' : 'no disponible');

const b64 = s => Buffer.from(s).toString('base64url');
const unb64 = s => { try { return Buffer.from(s, 'base64url').toString('utf8'); } catch { return ''; } };
export const xKey = url => { const u = new URL(url); return b64(u.host + u.pathname); };

export function createImages({ getFile, putFile, ygoImage }) {
  const inflight = new Map();
  // Copia en memoria de las variantes más pedidas (miniaturas): una instancia caliente no vuelve a leer S3
  const hot = new Map(); let hotBytes = 0;
  const remember = (k, buf) => {
    if (buf.length > 200e3) return buf;
    hot.set(k, buf); hotBytes += buf.length;
    while (hotBytes > 30e6) { const [a, v] = hot.entries().next().value; hot.delete(a); hotBytes -= v.length; }
    return buf;
  };

  // Variante guardada, o se genera desde el original (load) y se guarda
  async function variant(cacheKey, width, load) {
    if (hot.has(cacheKey)) return hot.get(cacheKey);
    const hit = await getFile(cacheKey).catch(() => null);
    if (hit) return remember(cacheKey, hit);
    if (inflight.has(cacheKey)) return inflight.get(cacheKey);
    const job = (async () => {
      const sharp = await loadSharp();
      if (!sharp) return { fallback: true };
      const src = await load();
      if (!src) return null;
      const out = await sharp(src, { failOn: 'none' }).rotate()
        .resize({ width, withoutEnlargement: true }).webp({ quality: QUALITY, effort: 4 }).toBuffer();
      await putFile(cacheKey, out, 'image/webp').catch(() => {});
      return remember(cacheKey, out);
    })().finally(() => inflight.delete(cacheKey));
    inflight.set(cacheKey, job);
    return job;
  }

  const fetchExternal = async url => {
    const r = await fetch(url, { headers: { 'User-Agent': 'MacaiTCG/1.0' }, signal: AbortSignal.timeout(10000) });
    if (!r.ok || !(r.headers.get('content-type') || '').startsWith('image/')) return null;
    const buf = Buffer.from(await r.arrayBuffer());
    return buf.length && buf.length <= 8 * 1024 * 1024 ? buf : null;
  };

  async function send(res, buf, fallbackUrl) {
    if (buf?.fallback) { res.set('Cache-Control', 'public, max-age=300'); return res.redirect(302, fallbackUrl); }
    if (!buf) { res.set('Cache-Control', 'public, max-age=300'); return res.status(404).end(); }
    res.set({ 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
    res.send(buf);
  }
  const widthOf = v => { const w = Number(v); return IMG_WIDTHS.includes(w) ? w : null; };
  const guard = fn => async (req, res) => {
    try { await fn(req, res); } catch (err) { console.error('imagen:', err.message); res.set('Cache-Control', 'no-store'); res.status(503).end(); }
  };

  function mount(app) {
    app.get('/img/ygo/:kind/w:w/:file', guard(async (req, res) => {
      const { kind } = req.params, w = widthOf(req.params.w);
      const m = /^(\d{1,10}|[A-Z0-9]{2,10})\.webp$/.exec(req.params.file);
      const okKind = ['small', 'full', 'art', 'set'].includes(kind) && m && (kind === 'set' ? /^[A-Z0-9]{2,10}$/ : /^\d{1,10}$/).test(m[1]);
      if (!w || !okKind) return res.status(404).end();
      // La miniatura "small" ya es de 268 px: para anchos mayores se parte de la imagen completa
      const srcKind = kind === 'small' && w > 268 ? 'full' : kind;
      const buf = await variant(`img-cache/ygo/${kind}/${w}/${m[1]}.webp`, w, () => ygoImage(srcKind, m[1]));
      return send(res, buf, `/img/ygo/${kind}/${m[1]}.jpg`);
    }));

    app.get('/img/u/w:w/*path', guard(async (req, res) => {
      const w = widthOf(req.params.w);
      const key = [].concat(req.params.path).join('/').replace(/\.webp$/, '');
      if (!w || !U_ALLOW.test(key)) return res.status(404).end();
      const buf = await variant(`img-cache/u/${w}/${key}.webp`, w, () => getFile(key));
      return send(res, buf, `/uploads/${key}`);
    }));

    app.get('/img/x/w:w/:file', guard(async (req, res) => {
      const w = widthOf(req.params.w);
      const m = /^([A-Za-z0-9_-]{8,400})\.webp$/.exec(req.params.file);
      const raw = m ? unb64(m[1]) : '';
      const slash = raw.indexOf('/'), host = raw.slice(0, slash), path = raw.slice(slash);
      if (!w || slash < 1 || !X_ALLOW[host]?.test(path)) return res.status(404).end();
      const url = `https://${host}${path}`;
      const hash = createHash('sha1').update(raw).digest('hex');
      const buf = await variant(`img-cache/x/${w}/${hash}.webp`, w, () => fetchExternal(url));
      return send(res, buf, url);
    }));
  }
  return { mount };
}
