// services/docImages.js — image handling for the Notes "Document" editor.
//
// Document images live INSIDE the note (as data URLs in its HTML), so they sync
// with the note like everything else. To keep that honest, every image is
// downscaled on the way in — a phone photo is several megabytes, and a note is
// not a photo library. We cap the longest side and re-encode (WebP where the
// WebView supports it, which Android's Chromium does; JPEG otherwise), so a
// pasted or picked image lands at a few tens of KB rather than megabytes.
//
// Crop and rotate re-encode the same way, from the current data URL, so an
// edited image stays as small as the original import.

const MAX_DIM = 1400;      // longest side, px — plenty for a note, small to sync
const QUALITY = 0.85;

export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error || new Error('read failed'));
    r.readAsDataURL(file);
  });
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image failed to load'));
    img.src = src;
  });
}

// Prefer WebP (smaller, keeps transparency); fall back to JPEG if the WebView
// won't produce it. A canvas that can't encode WebP returns a PNG data URL from
// toDataURL('image/webp'), so we check the prefix rather than trust the call.
function encode(canvas) {
  try {
    const webp = canvas.toDataURL('image/webp', QUALITY);
    if (typeof webp === 'string' && webp.indexOf('data:image/webp') === 0) return webp;
  } catch { /* fall through */ }
  return canvas.toDataURL('image/jpeg', QUALITY);
}

function canvasOf(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

// A data URL scaled so its longest side is at most `max`. Returns the source
// unchanged if it is already small enough or can't be measured.
export async function downscaleToDataUrl(src, max = MAX_DIM) {
  const img = await loadImage(src);
  const w = img.naturalWidth, h = img.naturalHeight;
  if (!w || !h) return src;
  const scale = Math.min(1, max / Math.max(w, h));
  const c = canvasOf(w * scale, h * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return encode(c);
}

// A picked/dropped File → a downscaled data URL ready to drop into the note.
export async function fileToImageDataUrl(file, max = MAX_DIM) {
  return downscaleToDataUrl(await readFileAsDataUrl(file), max);
}

// Crop `src` to `rect` (x, y, w, h in the image's own natural pixels).
export async function cropToDataUrl(src, rect) {
  const img = await loadImage(src);
  const c = canvasOf(rect.w, rect.h);
  c.getContext('2d').drawImage(img, rect.x, rect.y, rect.w, rect.h, 0, 0, c.width, c.height);
  return encode(c);
}

// Rotate `src` by a multiple of 90°.
export async function rotateToDataUrl(src, deg = 90) {
  const img = await loadImage(src);
  const w = img.naturalWidth, h = img.naturalHeight;
  const quarter = ((deg % 360) + 360) % 360;
  const c = canvasOf(quarter % 180 === 0 ? w : h, quarter % 180 === 0 ? h : w);
  const ctx = c.getContext('2d');
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate(quarter * Math.PI / 180);
  ctx.drawImage(img, -w / 2, -h / 2);
  return encode(c);
}

// Pull image files out of a paste/drop DataTransfer, if any.
export function imageFilesFrom(dataTransfer) {
  const out = [];
  if (!dataTransfer) return out;
  const items = dataTransfer.items;
  if (items && items.length) {
    for (const it of items) {
      if (it.kind === 'file' && it.type && it.type.indexOf('image/') === 0) {
        const f = it.getAsFile();
        if (f) out.push(f);
      }
    }
  }
  if (!out.length && dataTransfer.files && dataTransfer.files.length) {
    for (const f of dataTransfer.files) if (f.type && f.type.indexOf('image/') === 0) out.push(f);
  }
  return out;
}
