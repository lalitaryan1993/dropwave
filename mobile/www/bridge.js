// Connects the shared phone page (client.html) to the Android app: which PC to talk to,
// native downloads, items shared from other apps, and the Back button.
(function () {
  const Cap = window.Capacitor;
  const DW = Cap?.Plugins?.DropWave;
  const AppP = Cap?.Plugins?.App;
  let pcs = [];
  try { pcs = JSON.parse(localStorage.getItem('dw_pcs') || '[]'); } catch { pcs = []; }
  const cur = pcs.find((p) => p.id === localStorage.getItem('dw_current'));
  if (!cur) { location.replace('index.html?pick=1'); return; }
  const save = () => localStorage.setItem('dw_pcs', JSON.stringify(pcs));

  window.DW_APP = {
    base: cur.sbase || cur.base, // HTTPS (pinned certificate) when the PC supports it
    secure: !!cur.sbase,
    key: cur.key || '',
    saveKey(k) { this.key = k; cur.key = k; save(); },
    // Photos and videos go into the gallery, the rest into Download/DropWave. Progress, resume and the SHA-256 check run natively; the page
    // gets "download" events (window.dwDownload) to show them.
    download(url, name, sha) {
      return DW.download({ url, name, sha: sha || '' })
        .then((r) => { window.dwDownload?.({ id: r.id, name, state: 'active', done: 0, total: 0 }); return r.id; })
        .catch((e) => window.dwToast?.(`Download failed: ${e.message || e}`));
    },
    holdDownload(id, on) { return (on ? DW.pauseDownload({ id }) : DW.resumeDownload({ id })).catch(() => {}); },
    cancelDownload(id) { return DW.cancelDownload({ id }).catch(() => {}); },
    // A file from a normal web server (the GitHub update APK): no pinned PC certificate.
    downloadPublic(url, name, sha) {
      return DW.download({ url, name, sha: sha || '', public: true })
        .then((r) => { window.dwDownload?.({ id: r.id, name, state: 'active', done: 0, total: 0 }); return r.id; });
    },
    // App updates: Google Play's in-app update in the Play build; the GitHub build answers { source: 'github' }.
    appInfo() { return AppP?.getInfo ? AppP.getInfo() : Promise.resolve({}); },
    updateCheck() { return DW.updateCheck(); },
    updateStart(immediate) { return DW.updateStart({ immediate: !!immediate }); },
    updateComplete() { return DW.updateComplete(); },
    // Received files saved on this phone, playable in the page's viewer.
    async listSaved() {
      const r = await DW.listSaved();
      return (r.files || []).map((f) => ({ ...f, url: Cap.convertFileSrc(f.uri) }));
    },
    openSaved(uri) { return DW.openSaved({ uri }).catch((e) => window.dwToast?.(e.message || 'Couldn’t open it')); },
    shareSaved(uri) { return DW.shareSaved({ uri }).catch(() => {}); },
    openFolder(folder) { return DW.openSavedFolder({ folder: folder || '' }).catch(() => window.dwToast?.('Open the Files app › Download › DropWave')); },
    deleteSaved(uri) { return DW.deleteSaved({ uri }).then(() => true, (e) => { window.dwToast?.(e.message || 'Couldn’t delete it'); return false; }); },
    thumb(uri, side) { return DW.fileThumb({ uri, side: side || 120 }).then((r) => (r.data ? `data:image/jpeg;base64,${r.data}` : ''), () => ''); },
    // "Send files": Android's picker. Answers files that are read (and sent) where they are.
    async pickFiles() {
      const r = await DW.pickToSend();
      if (r.missed) say(`Couldn’t open ${r.missed} of the files`);
      return toFiles(r.files);
    },
    // One piece of such a file, sent by the app itself: the bytes don't pass through this page.
    // Answers { over: Promise of { status, json }, abort() }.
    sendPiece(url, f, off, len, onSent) {
      const id = `${Date.now().toString(36)}-${++pieces}`;
      sending.set(id, onSent);
      const over = DW.sendPiece({ id, url, key: this.key, path: f.path, off, len }).then((r) => {
        let json = {}; try { json = JSON.parse(r.body || '{}'); } catch {}
        return { status: r.status, json };
      }).finally(() => sending.delete(id));
      return { over, abort: () => DW.dropPiece({ id }).catch(() => {}) };
    },
    switchPC() { DW?.keepAlive({ on: false }).catch(() => {}); location.href = 'index.html?pick=1'; },
    minimize() { DW.minimize(); },
    // System notification for a file offer / message. The native side only shows it while the
    // app isn't on screen (in front, the page's own cards and toasts already show it).
    notify(n) { DW?.showNotification(n).catch((e) => console.warn('DropWave notify failed', e)); },
    // Full screen for viewing / controlling a PC: landscape, no system bars, screen stays on.
    setImmersive(on) { DW?.setImmersive({ on: !!on }).catch(() => {}); },
    clearNotify(id) { DW?.cancelNotify(id ? { id } : {}).catch(() => {}); },
    // Calls: loudspeaker (on) or earpiece (off); reset hands the sound back to Android after a call.
    callSpeaker(o) { return DW?.callSpeaker ? DW.callSpeaker(o) : Promise.reject(new Error('Not available')); },
    // Connected: keep the connection alive in the background (quiet "Connected to …" notification).
    connected(pcName) { DW?.keepAlive({ on: true, text: `Connected to ${pcName}` }).catch(() => {}); },
    sharedFiles: [],
    sharedText: '',
  };

  // Files shared into the app arrive as paths in the app cache; turn them into File objects.
  const say = (t) => { const go = () => (window.dwToast ? window.dwToast(t) : setTimeout(go, 150)); go(); };
  // A big one stays where it is and is read piece by piece while it is sent (transfer.js), so a 4 GB video
  // is ready at once and needs no memory. load(): the whole file, for what can't do pieces.
  const LAZY = 8 * 1024 * 1024;
  const sending = new Map(); let pieces = 0;
  DW?.addListener('piece', (e) => sending.get(e.id)?.(e.sent));
  const lazyFile = (f) => {
    const read = async (a, b) => {
      const r = await DW.readShared({ path: f.path, off: a, len: b - a });
      return (await fetch('data:application/octet-stream;base64,' + r.data)).arrayBuffer();
    };
    return {
      lazy: true, open: !!f.open || /^content:/.test(f.path), path: f.path, name: f.name, size: f.size, type: f.type,
      slice: (a, b) => ({ size: b - a, arrayBuffer: () => read(a, b) }),
      async load() { const parts = []; for (let at = 0; at < f.size; at += 4 << 20) parts.push(new Blob([await read(at, Math.min(f.size, at + (4 << 20)))])); return new File(parts, f.name, { type: f.type }); },
    };
  };
  window.__lazy = lazyFile; // (test/app-transfer.test.cjs)
  async function toFiles(list) {
    const files = [];
    for (const f of list || []) {
      try {
        if (f.open || f.size > LAZY) { files.push(lazyFile(f)); continue; }
        const r = await fetch(Cap.convertFileSrc(f.path));
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        files.push(new File([await r.blob()], f.name, { type: f.type }));
      } catch (e) { console.error('DropWave share: could not load', f.path, e); say(`Couldn’t open ${f.name}`); }
    }
    return files;
  }
  async function deliver(d) {
    if (!d) return;
    if ((d.errors || []).length && !(d.files || []).length) say('Couldn’t read the shared item — try sharing it again');
    if (!(d.files || []).length && !d.text) return;
    const files = await toFiles(d.files);
    // Kept until it is sent or saved: if the PC can't be reached, the page puts it in the Vault.
    window.DW_APP.pendingShare = { files, text: d.text || '' };
    window.DW_APP.sharedPaths = (d.files || []).map((f) => f.path);
    const go = () => (window.dwShare ? window.dwShare(files, d.text) : setTimeout(go, 150));
    go();
  }
  DW?.takeShared().then(deliver);
  DW?.addListener('download', (e) => window.dwDownload?.(e));
  DW?.addListener('appUpdate', (e) => window.dwAppUpdate?.(e));
  DW?.addListener('sharing', () => say('Getting the files ready…'));
  DW?.addListener('shared', () => DW.takeShared().then(deliver));

  // Download / Decline tapped on a notification (the app may still be in the background).
  DW?.addListener('notifAction', ({ id, action }) => {
    const go = () => (window.dwNotifAction ? window.dwNotifAction(id, action) : setTimeout(go, 150));
    go();
  });

  // Quick Settings tile / launcher shortcut: open the code scanner.
  DW?.addListener('openCodes', () => {
    const go = () => (window.DWCodes ? window.DWCodes.open() : setTimeout(go, 150));
    go();
  });

  // Back: close the photo/video viewer if open, otherwise keep DropWave running in the background.
  AppP?.addListener('backButton', () => { if (window.dwBack && window.dwBack()) return; DW?.minimize(); });
})();
