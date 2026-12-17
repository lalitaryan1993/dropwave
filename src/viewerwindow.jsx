// A received photo, video, song or document in a window of its own (electron/main.cjs: openViewerWindow).
import { useEffect } from 'react';
import { api } from './lib.js';
import { openViewer } from './viewer.js';
import { viewerOpts } from './transfers.jsx';

export function ViewerWindow() {
  useEffect(() => {
    document.documentElement.classList.add('dark');
    document.body.style.background = '#0b0d14';
    const show = (v) => v?.items?.length && openViewer(v.items, v.index, { ...viewerOpts(), windowed: true, onPin: (on) => api.viewerPin(on), onClose: () => window.close() });
    api.viewerGet().then(show);
    return api.onViewer(show); // another file was opened: it goes in the same window
  }, []);
  return null;
}
