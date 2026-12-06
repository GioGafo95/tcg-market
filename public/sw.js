// Service worker de Macai TCG (app instalable).
// - Archivos del front versionados (/v/<hash>/…): se guardan y se sirven desde el teléfono (cambian de ruta en cada
//   despliegue; al llegar una versión nueva se borran las anteriores).
// - Imágenes del sitio (/img/…): se muestran las guardadas y se actualizan en segundo plano.
// - Páginas: siempre se piden a la red; sin conexión se muestra la última guardada o un aviso.
// - La API (/api/…) y las fotos de usuarios no se guardan aquí (datos personales o que cambian a cada rato), salvo los
//   datos públicos del metajuego, la banlist y los sets: red primero y, sin conexión, la última copia guardada.
const SHELL = 'macai-shell-v1';
const ASSETS = 'macai-assets-v1';
const IMAGES = 'macai-img-v1';
const META = 'macai-meta-v1';
const PUBLIC_API = /^\/api\/(meta\/|ygo\/(banlist|sets|card\/\d+)|ranking(\?|$)|ygo-events$)/;
const LOCAL = ['localhost', '127.0.0.1'].includes(self.location.hostname);   // en desarrollo no se guarda el front

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(['/', '/img/icon-192.png'])).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keep = new Set([SHELL, ASSETS, IMAGES, META]);
    for (const k of await caches.keys()) if (!keep.has(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

const OFFLINE = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Sin conexión · Macai TCG</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#1e1440;color:#f7f1ff;font-family:system-ui,sans-serif;text-align:center;padding:1.5rem">
<div><img src="/img/icon-192.png" width="96" height="96" alt="" style="border-radius:22px"><h1 style="font-size:1.3rem">Sin conexión</h1>
<p style="color:#c4b6e6">Revisa tu internet y vuelve a intentarlo.</p><button onclick="location.reload()" style="font:inherit;font-weight:700;padding:.7rem 1.4rem;border:0;border-radius:999px;background:#ffd166;color:#1e1440">Reintentar</button></div></body></html>`;

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;                       // imágenes de cartas, fuentes: el navegador
  if (url.pathname.startsWith('/api/') && PUBLIC_API.test(url.pathname)) {
    e.respondWith((async () => {
      const cache = await caches.open(META);
      try {
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      } catch {
        const hit = await cache.match(req);
        if (!hit) throw new Error('offline');
        const h = new Headers(hit.headers); h.set('X-From-Cache', '1');
        return new Response(hit.body, { status: hit.status, headers: h });
      }
    })());
    return;
  }
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) return;

  // Páginas (navegación): red primero; sin conexión, la última guardada o el aviso
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok && url.pathname === '/') (await caches.open(SHELL)).put('/', res.clone());
        return res;
      } catch {
        return (await caches.match('/')) || new Response(OFFLINE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
    })());
    return;
  }

  // Front versionado: del teléfono si ya está; si no, de la red y se guarda (borrando versiones viejas)
  const ver = /^\/v\/([0-9a-f]+)\//.exec(url.pathname)?.[1];
  if (ver && !LOCAL) {
    e.respondWith((async () => {
      const cache = await caches.open(ASSETS);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) {
        await cache.put(req, res.clone());
        for (const k of await cache.keys()) if (!k.url.includes(`/v/${ver}/`)) cache.delete(k);
      }
      return res;
    })());
    return;
  }

  // Imágenes de cartas (/img/ygo): nunca cambian; las guarda el navegador con su caché normal
  if (url.pathname.startsWith('/img/ygo/')) return;
  // Imágenes del sitio: la guardada al instante y se refresca en segundo plano
  if (url.pathname.startsWith('/img/')) {
    e.respondWith((async () => {
      const cache = await caches.open(IMAGES);
      const hit = await cache.match(req);
      const net = fetch(req).then(res => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    })());
  }
});
