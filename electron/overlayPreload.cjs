const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hexwingOverlay', {
  setClickable(clickable) {
    ipcRenderer.send('overlay:set-clickable', Boolean(clickable));
  },
  setTop20Expanded(expanded) {
    ipcRenderer.send('overlay:set-top20-expanded', Boolean(expanded));
  },
  setScoresExpanded(expanded) {
    ipcRenderer.send('overlay:set-scores-expanded', Boolean(expanded));
  },
  dragStart() {
    ipcRenderer.send('overlay:drag-start');
  },
  dragMove(dx, dy) {
    ipcRenderer.send('overlay:drag-move', { dx, dy });
  },
  dragEnd() {
    ipcRenderer.send('overlay:drag-end');
  },
  setDockMode(mode) {
    ipcRenderer.send('overlay:set-dock-mode', mode);
  },
});
