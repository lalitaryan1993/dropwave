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
    // Saves into Download/DropWave. Progress, resume and the SHA-256 check run natively; the page
    // gets "download" events (window.dwDownload) to show them.
    download(url, name, sha) {
      return DW.download({ url, name, sha: sha || '' })
        .then((r) => { window.dwDownload?.({ id: r.id, name, state: 'active', done: 0, total: 0 }); return r.id; })
        .catch((e) => window.dwToast?.(`Download failed: ${e.message || e}`));
    },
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
  async function deliver(d) {
    if (!d) return;
    if ((d.errors || []).length && !(d.files || []).length) say('Couldn’t read the shared item — try sharing it again');
    if (!(d.files || []).length && !d.text) return;
    const files = [];
    for (const f of d.files || []) {
      try {
        const r = await fetch(Cap.convertFileSrc(f.path));
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        files.push(new File([await r.blob()], f.name, { type: f.type }));
      } catch (e) { console.error('DropWave share: could not load', f.path, e); say(`Couldn’t open ${f.name}`); }
    }
    // Kept until it is sent or saved: if the PC can't be reached, the page puts it in the Vault.
    window.DW_APP.pendingShare = { files, text: d.text || '' };
    window.DW_APP.sharedPaths = (d.files || []).map((f) => f.path);
    const go = () => (window.dwShare ? window.dwShare(files, d.text) : setTimeout(go, 150));
    go();
  }
  DW?.takeShared().then(deliver);
  DW?.addListener('download', (e) => window.dwDownload?.(e));
  DW?.addListener('appUpdate', (e) => window.dwAppUpdate?.(e));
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
