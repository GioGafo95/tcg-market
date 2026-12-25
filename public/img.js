// Imágenes adaptables: convierte la URL de una imagen en la versión WebP del ancho que se necesita
// (la genera y guarda el servidor, ver img-service.js). Si la URL no es de un origen conocido, se deja igual.
export const IMG_W = [80, 120, 160, 200, 240, 320, 400, 480, 640, 800, 1000];
export const bucket = px => IMG_W.find(w => w >= px) || IMG_W[IMG_W.length - 1];
const attr = v => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const b64url = s => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const X_RE = /^https:\/\/(assets\.tcgdex\.net|limitlesstcg\.nyc3\.cdn\.digitaloceanspaces\.com|raw\.githubusercontent\.com)(\/[^?#]+)$/;

// URL de la variante de `px` píxeles de ancho (o null si esa imagen no se puede redimensionar)
export function rsz(url, px) {
  const u = String(url || ''), w = bucket(px);
  let m = /^\/img\/ygo\/(small|full|art|set)(?:\/w\d+)?\/([A-Za-z0-9]{2,10})\.(?:jpg|webp)$/.exec(u);
  if (m) return `/img/ygo/${m[1]}/w${w}/${m[2]}.webp`;
  m = /^\/uploads\/((?:photos|ref)\/[A-Za-z0-9.-]+)$/.exec(u);
  if (m) return `/img/u/w${w}/${m[1]}.webp`;
  m = X_RE.exec(u);
  if (m) {
    if (m[1] === 'raw.githubusercontent.com' && !m[2].startsWith('/PokeAPI/')) return null;
    // TCGdex: siempre se parte de la imagen grande, así la reducida sale nítida
    const path = m[1] === 'assets.tcgdex.net' ? m[2].replace(/\/low\.(webp|png|jpg)$/, '/high.$1') : m[2];
    return `/img/x/w${w}/${b64url(m[1] + path)}.webp`;
  }
  return null;
}

// Atributos src/srcset/sizes para una imagen que se muestra a `cssW` píxeles CSS (o con `sizes` propio)
export function imgAttrs(url, cssW, { sizes = null, max = 1000 } = {}) {
  const base = rsz(url, cssW);
  if (!base) return `src="${attr(url || '')}"`;
  const widths = [...new Set([1, 1.5, 2, 2.5].map(f => Math.min(bucket(cssW * f), max)))];
  const set = widths.map(w => `${rsz(url, w)} ${w}w`).join(', ');
  return `src="${rsz(url, Math.min(cssW * 2, max))}" srcset="${set}" sizes="${attr(sizes || `${Math.round(cssW)}px`)}"`;
}
