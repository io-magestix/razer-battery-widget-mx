const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getDevices: () => ipcRenderer.invoke('get-devices'),
  refreshDevices: () => ipcRenderer.invoke('refresh-devices'),
  onDevicesUpdate: (cb) => {
    ipcRenderer.on('devices-update', (_e, list) => cb(list));
  },
  getSynapseStatus: () => ipcRenderer.invoke('get-synapse-status'),
  onSynapseStatus: (cb) => {
    ipcRenderer.on('synapse-status', (_e, status) => cb(status));
  },
  getSettings: () => ipcRenderer.invoke('get-settings'),
  onSettingsUpdate: (cb) => {
    ipcRenderer.on('settings-update', (_e, settings) => cb(settings));
  },
  setDeviceVisibility: (type, visible) =>
    ipcRenderer.invoke('set-device-visibility', { type, visible }),
  setDeviceOverride: (name, value) =>
    ipcRenderer.invoke('set-device-override', { name, value }),
  setAlwaysOnTop: (value) => ipcRenderer.invoke('set-always-on-top', value),
  setBackground: (value) => ipcRenderer.invoke('set-background', value),
  setOpenAtLogin: (value) => ipcRenderer.invoke('set-open-at-login', value),
  quitApp: () => ipcRenderer.invoke('quit-app'),
  hideWidget: () => ipcRenderer.invoke('hide-widget'),
  setStartHidden: (value) => ipcRenderer.invoke('set-start-hidden', value),
  focusWindow: () => ipcRenderer.invoke('focus-widget-window'),
  setTrayBatteryIcons: (list) => ipcRenderer.invoke('set-tray-battery-icons', list),
  setTrayIconsEnabled: (value) => ipcRenderer.invoke('set-tray-icons-enabled', value),
  onPointerInside: (cb) => {
    ipcRenderer.on('pointer-inside', (_e, inside) => cb(!!inside));
  },
  onOpenContextMenuAt: (cb) => {
    ipcRenderer.on('open-context-menu-at', (_e, point) => cb(point));
  },
  startWindowResize: (edge) => ipcRenderer.send('window-resize-start', edge),
  updateWindowResize: (screenX, screenY) =>
    ipcRenderer.send('window-resize-move', { x: screenX, y: screenY }),
  endWindowResize: () => ipcRenderer.send('window-resize-end'),
});
