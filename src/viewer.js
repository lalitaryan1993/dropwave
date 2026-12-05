// The built-in viewer (images, video with subtitles, audio, PDF, text) shared with the phone
// page. Received files reach it as dwfile:// urls; pdf.js is served from the same scheme.
import '../electron/web/viewer.js';

const V = window.DWViewer;
V.setPdfBase('dwfile://app/pdfjs/');

export const fileUrl = (p) => `dwfile://file/${encodeURIComponent(p)}`;
export const kindOf = (name) => V.kindOf(name);
export const canView = (name) => V.canView(name);
export function openViewer(items, index, opts) { V.open(items, index, opts); }
