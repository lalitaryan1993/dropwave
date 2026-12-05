// Pictures in the page: open (upright, whatever the phone's rotation tag says), re-save as JPEG /
// PNG / WebP at a quality, fit inside a size, and small thumbnails. Canvas only, nothing uploaded.

/** An upright bitmap of a picture (File / Blob). Throws a plain message when it can't open it. */
export async function open(blob) {
  try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); }
  catch { throw new Error(`“${blob.name || 'This picture'}” could not be opened here. HEIC photos: set the phone camera to “Most compatible”, or send them as JPG.`); }
}

export const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
export const extOf = (type) => (type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg');

/** The size a picture ends up: inside maxW × maxH (0 = no limit), never bigger than it is. */
export function fitSize(w, h, maxW = 0, maxH = 0) {
  const s = Math.min(1, maxW ? maxW / w : 1, maxH ? maxH / h : 1);
  return [Math.max(1, Math.round(w * s)), Math.max(1, Math.round(h * s))];
}

/**
 * Re-saves a bitmap. o: { type: 'image/jpeg'|'image/png'|'image/webp', quality: 0..1, maxW, maxH, w, h }
 * (w and h = exact size). JPEG gets a white background (no black where the PNG was see-through).
 */
export async function encode(bmp, o = {}) {
  const type = o.type || 'image/jpeg';
  const [w, h] = o.w && o.h ? [o.w, o.h] : fitSize(bmp.width, bmp.height, o.maxW, o.maxH);
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext('2d');
  if (type === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); }
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, w, h);
  const blob = await c.convertToBlob({ type, quality: type === 'image/png' ? undefined : o.quality ?? 0.82 });
  return { blob, w, h, data: new Uint8Array(await blob.arrayBuffer()) };
}

/** A small JPEG thumbnail as a data URL (for the file cards and Recent files). */
export async function thumb(blob, size = 96) {
  const b = await open(blob);
  const { blob: t } = await encode(b, { maxW: size, maxH: size, quality: 0.7 });
  b.close?.();
  return new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(t); });
}
