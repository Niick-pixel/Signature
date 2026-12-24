const { contextBridge, ipcRenderer } = require('electron');

// The renderer gets exactly two things: a way to know it is running in the
// desktop shell (so the UI can inset for the title bar), and menu navigation.
contextBridge.exposeInMainWorld('signature', {
  isDesktop: true,
  platform: process.platform,
  /** Whether this window is on screen: shown and not minimized (the OS says so, not Chromium's guess). */
  windowOnScreen: () => ipcRenderer.invoke('signature:window-on-screen'),
  /** The page as it is on screen, for the glass of the big windows (lib/glass/windowPicture). It stays in memory. */
  pagePicture: () => ipcRenderer.invoke('signature:page-picture'),
  /** Called whenever this window comes into use: focused, shown, or restored from the taskbar. */
  onWindowFocus: (handler) => {
    const listener = () => handler();
    ipcRenderer.on('signature:window-focus', listener);
    return () => ipcRenderer.off('signature:window-focus', listener);
  },
  /** Repaints the window-button strip when the theme changes. */
  setTitleBarTheme: (theme) => ipcRenderer.send('signature:titlebar-theme', theme),
  /** Opens the journal folder in the OS file browser. */
  openDataFolder: () => ipcRenderer.invoke('signature:open-data-folder'),
  /** The page saved as a PDF (the weekly report); resolves to the file written, or null. */
  savePdf: (name) => ipcRenderer.invoke('signature:save-pdf', name),
  /** A folder picker, for the backup folder. */
  pickFolder: (title) => ipcRenderer.invoke('signature:pick-folder', title),
  /** Where the journal is, and whether it can be moved from here. */
  getDataInfo: () => ipcRenderer.invoke('signature:data-info'),
  moveJournal: () => ipcRenderer.invoke('signature:move-journal'),
  /** Updates: state, a manual check, the automatic-check switch, and install. */
  updates: {
    state: () => ipcRenderer.invoke('signature:update-state'),
    check: () => ipcRenderer.invoke('signature:update-check'),
    setAuto: (on) => ipcRenderer.invoke('signature:update-auto', on),
    install: () => ipcRenderer.invoke('signature:update-install'),
    onChange: (handler) => {
      const listener = (_event, state) => handler(state);
      ipcRenderer.on('signature:update', listener);
      return () => ipcRenderer.off('signature:update', listener);
    },
  },
  /** The cockpit window: open, close, keep on top; and a route opened in the main window. */
  cockpit: {
    open: () => ipcRenderer.invoke('signature:cockpit-open'),
    close: () => ipcRenderer.invoke('signature:cockpit-close'),
    pin: (on) => ipcRenderer.invoke('signature:cockpit-pin', on),
    state: () => ipcRenderer.invoke('signature:cockpit-state'),
    fit: (w, h) => ipcRenderer.invoke('signature:cockpit-fit', w, h),
    openInMain: (route) => ipcRenderer.invoke('signature:open-in-main', route),
  },
  /** Start with Windows: whether it is on, and the switch. */
  startup: {
    state: () => ipcRenderer.invoke('signature:startup-state'),
    set: (on) => ipcRenderer.invoke('signature:startup-set', on),
  },
  /** Open maximised every launch: whether it is on, and the switch. */
  openMaximized: {
    state: () => ipcRenderer.invoke('signature:open-maximized-state'),
    set: (on) => ipcRenderer.invoke('signature:open-maximized-set', on),
  },
  /** Fit to screen and the Text size, applied as page zoom by the main process. */
  display: {
    set: (value) => ipcRenderer.invoke('signature:display', value),
    state: () => ipcRenderer.invoke('signature:display-state'),
    onChange: (handler) => {
      const listener = (_event, state) => handler(state);
      ipcRenderer.on('signature:display', listener);
      return () => ipcRenderer.off('signature:display', listener);
    },
    /** View menu: +1 larger, -1 smaller, 0 back to normal. */
    onTextSize: (handler) => {
      const listener = (_event, step) => handler(step);
      ipcRenderer.on('signature:text-size', listener);
      return () => ipcRenderer.off('signature:text-size', listener);
    },
  },
  /** A system notification; clicking it opens `route` (see signature:notify in main.js). */
  notify: (note) => ipcRenderer.invoke('signature:notify', note),
  onNavigate: (handler) => {
    const listener = (_event, route) => handler(route);
    ipcRenderer.on('signature:navigate', listener);
    return () => ipcRenderer.off('signature:navigate', listener);
  },
});
