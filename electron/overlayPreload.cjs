const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hexwingOverlay', {
  setClickable(clickable) {
    ipcRenderer.send('overlay:set-clickable', Boolean(clickable));
  },
});
