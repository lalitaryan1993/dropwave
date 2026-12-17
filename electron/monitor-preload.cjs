// The bridge of the floating PC monitor (monitor.html): only what that window needs.
const { contextBridge, ipcRenderer } = require('electron');
const on = (ch) => (cb) => { ipcRenderer.on(ch, (_e, v) => cb(v)); };
contextBridge.exposeInMainWorld('mon', {
  start: () => ipcRenderer.invoke('monitor:start'),
  size: (w, h) => ipcRenderer.send('monitor:size', w, h),
  open: (v) => ipcRenderer.send('monitor:open', v),
  drag: (v) => ipcRenderer.send('monitor:drag', v),
  act: (what, key) => ipcRenderer.invoke('monitor:act', what, key),
  icon: (key) => ipcRenderer.invoke('monitor:icon', key),
  onLook: on('monitor:look'), onStats: on('monitor:stats'), onError: on('monitor:error'),
});
