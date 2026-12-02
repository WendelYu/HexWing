const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hexwingOverlay', {
  setClickable(clickable) {
    ipcRenderer.send('overlay:set-clickable', Boolean(clickable));
  },
  setTop20Expanded(expanded) {
    ipcRenderer.send('overlay:set-top20-expanded', Boolean(expanded));
  },
});
