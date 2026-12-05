// Photo studio sizes: passport and visa photos from around the world, exam and form sizes (India),
// social media, free shapes, and your own. w × h in pixels; mm = the size on paper (for the print
// sheet); min / max = the file size a portal accepts, in KB. Official rules change, so the page
// always says "check the latest rules".
import { EX } from './edit.js';

const mm = (w, h, dpi = 300) => ({ w: Math.round((w / 25.4) * dpi), h: Math.round((h / 25.4) * dpi), mm: { w, h } });

export const GROUPS = [
  { id: 'id', name: 'Passport & visa' },
  { id: 'exam', name: 'Exams & forms' },
  { id: 'social', name: 'Social & web' },
  { id: 'free', name: 'Free crop' },
];

export const SIZES = [
  // ---- passport and visa photos (300 dpi) ----
  { id: 'pp-35x45', group: 'id', name: '35 × 45 mm', where: 'UK, EU and Schengen, India, Australia, Japan, most countries', ...mm(35, 45), max: 1000 },
  { id: 'pp-us', group: 'id', name: '2 × 2 in', where: 'USA passport and visa, India OCI', w: 600, h: 600, mm: { w: 50.8, h: 50.8 }, min: 0, max: 240 },
  { id: 'pp-ca', group: 'id', name: '50 × 70 mm', where: 'Canada passport', ...mm(50, 70), max: 1000 },
  { id: 'pp-cn', group: 'id', name: '33 × 48 mm', where: 'China visa (online form: 354 × 472 px)', w: 354, h: 472, mm: { w: 33, h: 48 }, min: 40, max: 120 },
  { id: 'pp-my', group: 'id', name: '35 × 50 mm', where: 'Malaysia, Singapore', ...mm(35, 50), max: 1000 },
  { id: 'pp-40x60', group: 'id', name: '40 × 60 mm', where: 'Vietnam, some visa forms', ...mm(40, 60), max: 1000 },
  // ---- exams and forms, India (from electron/web/exam.js, shared with the phone) ----
  ...EX.PRESETS.map((p) => ({
    id: `exam-${p.id}`, group: 'exam', exam: p.exam, name: `${p.examName} · ${p.label}`, short: p.examName, kind: p.kind,
    where: EX.EXAMS.find((e) => e.id === p.exam)?.full, w: p.w, h: p.h, min: p.min, max: p.max, cm: p.cm,
    mm: p.kind === 'photo' ? { w: (p.w / 300) * 25.4, h: (p.h / 300) * 25.4 } : null,
  })),
  // ---- social and web ----
  { id: 'so-profile', group: 'social', name: 'Profile picture', where: 'Square, every app', w: 1080, h: 1080 },
  { id: 'so-post', group: 'social', name: 'Portrait post 4:5', where: 'Instagram, Facebook', w: 1080, h: 1350 },
  { id: 'so-story', group: 'social', name: 'Story and reel 9:16', where: 'Instagram, WhatsApp status, YouTube Shorts', w: 1080, h: 1920 },
  { id: 'so-thumb', group: 'social', name: 'Video thumbnail 16:9', where: 'YouTube', w: 1280, h: 720 },
  { id: 'so-linkedin', group: 'social', name: 'LinkedIn banner', where: '1584 × 396', w: 1584, h: 396 },
  { id: 'so-x', group: 'social', name: 'X header', where: '1500 × 500', w: 1500, h: 500 },
  // ---- free shapes: the crop's own pixels ----
  { id: 'free', group: 'free', name: 'Any shape', ratio: 0 },
  { id: 'free-orig', group: 'free', name: 'Original', ratio: -1 },
  { id: 'free-1x1', group: 'free', name: '1:1', ratio: 1 },
  { id: 'free-4x5', group: 'free', name: '4:5', ratio: 4 / 5 },
  { id: 'free-3x2', group: 'free', name: '3:2', ratio: 3 / 2 },
  { id: 'free-4x3', group: 'free', name: '4:3', ratio: 4 / 3 },
  { id: 'free-16x9', group: 'free', name: '16:9', ratio: 16 / 9 },
];
export const sizeById = (id) => SIZES.find((s) => s.id === id);

/** Your own size: pixels, mm or inches (300 dpi), and an optional KB range. */
export function custom(c) {
  const n = (v, d) => { const x = Number(String(v).replace(',', '.')); return Number.isFinite(x) && x > 0 ? x : d; };
  const k = c.unit === 'mm' ? 300 / 25.4 : c.unit === 'in' ? 300 : 1;
  const w = Math.min(8000, Math.max(16, Math.round(n(c.w, 600) * k))), h = Math.min(8000, Math.max(16, Math.round(n(c.h, 600) * k)));
  const max = Number(c.max) > 0 ? Number(c.max) : 0, min = Number(c.min) > 0 ? Math.min(Number(c.min), max || Infinity) : 0;
  return {
    id: 'custom', group: 'custom', name: 'Your size', w, h, min, max: max || undefined,
    mm: c.unit === 'px' ? null : { w: (w / 300) * 25.4, h: (h / 300) * 25.4 }, kind: c.kind || 'photo',
  };
}

/** The crop shape (pixels w:h) for a size, given the turned picture's own size; 0 = any. */
export function ratioOf(s, pic, stripOn = false) {
  if (s.ratio === -1) return pic ? pic.w / pic.h : 0;
  if (s.ratio != null) return s.ratio;
  const h = stripOn ? s.h - Math.round(s.h * 0.16) : s.h;
  return s.w / h;
}
