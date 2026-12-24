// The bridge of the floating voice button (orb.html): only what that window needs.
const { contextBridge, ipcRenderer } = require('electron');
const on = (ch) => (cb) => { ipcRenderer.on(ch, (_e, v) => cb(v)); };
contextBridge.exposeInMainWorld('bridge', {
  start: () => ipcRenderer.invoke('orb:start'),
  press: () => ipcRenderer.send('orb:press'), menu: () => ipcRenderer.send('orb:menu'),
  drag: (v) => ipcRenderer.send('orb:drag', v), wide: (v) => ipcRenderer.send('orb:wide', v),
  tell: (m) => ipcRenderer.send('orb:ear', m), onEar: on('orb:ear'),
  onState: on('orb:state'), onLevel: on('orb:level'), onSide: on('orb:side'),
});
