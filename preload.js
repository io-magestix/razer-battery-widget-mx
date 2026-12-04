const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getDevices: () => ipcRenderer.invoke('get-devices'),
  onDevicesUpdate: (cb) => {
    ipcRenderer.on('devices-update', (_e, list) => cb(list));
  },
  getSettings: () => ipcRenderer.invoke('get-settings'),
  onSettingsUpdate: (cb) => {
    ipcRenderer.on('settings-update', (_e, settings) => cb(settings));
  },
  setTrayBatteryIcons: (list) => ipcRenderer.invoke('set-tray-battery-icons', list),
});
