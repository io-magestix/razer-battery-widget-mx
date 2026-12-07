const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { RazerWatcher } = require('./watcher/razer_watcher');

// Use a local userData folder in dev so cache/settings aren't blocked (e.g. "Access is denied")
if (!app.isPackaged) {
  app.setPath('userData', path.join(app.getAppPath(), '.electron-userdata'));
}

// Only one copy may run (otherwise every launch adds another full set of tray icons).
if (!app.requestSingleInstanceLock()) {
  app.exit(0);
}

/**
 * Path of the .exe the user actually launched. The portable build unpacks itself to a temp folder
 * on every start, so process.execPath points there; its launcher passes the real file's path in
 * PORTABLE_EXECUTABLE_FILE.
 */
const LAUNCHER_PATH = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;

/**
 * The app has no visible window. This hidden one only runs renderer.js, which picks the devices
 * and draws their tray icons on a canvas.
 */
let iconWindow = null;
/** App icon, shown only while there are no device icons, so the menu can always be reached. */
let appTray = null;
let razerWatcher = null;
let isQuitting = false;
let devicesPushTimer = null;
const DEVICES_POLL_MS = 30 * 1000;
const SETTINGS_PATH = path.join(app.getPath('userData'), 'settings.json');

function loadSettings() {
  try {
    const data = fs.readFileSync(SETTINGS_PATH, 'utf8');
    const defaults = defaultSettings();
    // deviceVisibility held the removed Headphones/Keyboard/Mouse toggles; drop it so it can't hide anything.
    const { deviceVisibility: _removed, ...parsed } = JSON.parse(data);
    return {
      ...defaults,
      ...parsed,
      deviceOverrides: { ...(parsed.deviceOverrides || {}) },
    };
  } catch (_) {
    return defaultSettings();
  }
}

function defaultSettings() {
  return {
    openAtLogin: true,
    /** Per-device icon choice or "hidden", keyed by lowercase device name (absent = auto-detect). */
    deviceOverrides: {},
  };
}

function saveSettings(settings) {
  try {
    fs.mkdirSync(path.dirname(SETTINGS_PATH), { recursive: true });
    fs.writeFileSync(SETTINGS_PATH, JSON.stringify(settings, null, 2), 'utf8');
  } catch (e) {
    console.warn('Could not save settings:', e.message);
  }
}

/**
 * Register/unregister start-at-login. In dev, a bare setLoginItemSettings would register
 * node_modules electron.exe with no app path (login then opens the Electron welcome window),
 * so pass the app path explicitly.
 */
function applyOpenAtLogin(enabled) {
  try {
    if (app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: !!enabled, path: LAUNCHER_PATH });
    } else {
      app.setLoginItemSettings({ openAtLogin: !!enabled, path: process.execPath, args: [app.getAppPath()] });
    }
  } catch (e) {
    console.warn('applyOpenAtLogin:', e.message);
  }
}

/** Every device seen so far, so devices that are off at startup still get their icons. */
const KNOWN_DEVICES_PATH = path.join(app.getPath('userData'), 'devices.json');
let knownDevicesJson = '';

function loadKnownDevices() {
  try {
    const list = JSON.parse(fs.readFileSync(KNOWN_DEVICES_PATH, 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch (_) {
    return [];
  }
}

/** Written only when a device or its last reading changes; charging and connection state aren't kept. */
function saveKnownDevices(devices) {
  const list = devices.map((d) => ({
    handle: String(d.handle),
    name: String(d.name || '').trim(),
    batteryPercentage: Number.isFinite(d.batteryPercentage) ? d.batteryPercentage : null,
    ...(d.noBattery ? { noBattery: true } : {}),
  }));
  const json = JSON.stringify(list, null, 2);
  if (json === knownDevicesJson) return;
  knownDevicesJson = json;
  try {
    fs.mkdirSync(path.dirname(KNOWN_DEVICES_PATH), { recursive: true });
    fs.writeFileSync(KNOWN_DEVICES_PATH, json, 'utf8');
  } catch (e) {
    console.warn('Could not save known devices:', e.message);
  }
}

function sendToRenderer(channel, payload) {
  if (!iconWindow || iconWindow.isDestroyed()) return;
  try {
    const wc = iconWindow.webContents;
    if (!wc.isDestroyed()) wc.send(channel, payload);
  } catch (e) {
    console.warn(`sendToRenderer(${channel}):`, e.message);
  }
}

function pushDevicesToRenderer() {
  if (isQuitting || !razerWatcher) return;
  updateSynapseStatus();
  const devices = razerWatcher.listDevices();
  saveKnownDevices(devices);
  sendToRenderer('devices-update', devices);
}

function pushSettingsToRenderer() {
  sendToRenderer('settings-update', loadSettings());
}

/**
 * Synapse sometimes starts stuck on a pending self-update ("Downloading..." in its window) and
 * reports no devices until it is opened by hand. Its logs carry no reliable marker for that, so
 * the symptom is used instead: still no devices once the startup re-reads (up to 30s) are done.
 */
const SYNAPSE_NO_DATA_GRACE_MS = 45 * 1000;
const SYNAPSE_LAUNCHER_PATH = path.join(
  process.env.ProgramFiles || 'C:\\Program Files',
  'Razer',
  'RazerAppEngine',
  'RazerAppEngine.exe'
);
let watcherStartedAt = 0;
let synapseNoData = false;
let synapseNotification = null;
/** The notification is shown at most once per launch, so a flaky Synapse can't spam it. */
let synapseWarnedThisLaunch = false;

function updateSynapseStatus() {
  if (isQuitting || !razerWatcher || !watcherStartedAt) return;
  // Remembered devices are listed even without Synapse, so ask the watcher whether Synapse reported.
  const noData = !razerWatcher.hasData() && Date.now() - watcherStartedAt >= SYNAPSE_NO_DATA_GRACE_MS;
  if (noData === synapseNoData) return;
  synapseNoData = noData;
  if (noData && !synapseWarnedThisLaunch) {
    synapseWarnedThisLaunch = true;
    showSynapseNoDataNotification();
  } else if (!noData && synapseNotification) {
    synapseNotification.close();
    synapseNotification = null;
  }
  if (appTray) appTray.setToolTip(appTrayTooltip());
}

/** Windows toast, so the problem is noticed; clicking it opens Synapse. */
function showSynapseNoDataNotification() {
  if (!Notification.isSupported()) return;
  try {
    synapseNotification = new Notification({
      title: 'Razer Synapse is not reporting batteries',
      body: 'It may be waiting for an update. Click to open Synapse so it can finish.',
      silent: true,
    });
    synapseNotification.on('click', () => openSynapse());
    synapseNotification.show();
  } catch (e) {
    console.warn('showSynapseNoDataNotification:', e.message);
  }
}

/** Same command as Synapse's own Start Menu shortcut. */
function openSynapse() {
  if (!fs.existsSync(SYNAPSE_LAUNCHER_PATH)) return false;
  try {
    const child = spawn(SYNAPSE_LAUNCHER_PATH, ['--url-params=apps=synapse'], { detached: true, stdio: 'ignore' });
    child.on('error', (e) => console.warn('openSynapse:', e.message));
    child.unref();
  } catch (e) {
    console.warn('openSynapse:', e.message);
    return false;
  }
  // Re-read soon after so the warning clears once Synapse (and its update) is up.
  [5000, 15000, 30000].forEach((ms) => setTimeout(tickDevicesFromMain, ms));
  return true;
}

async function tickDevicesFromMain() {
  if (!razerWatcher || isQuitting) return;
  try {
    await razerWatcher.refresh();
  } catch (e) {
    console.warn('tickDevicesFromMain:', e.message);
  }
  pushDevicesToRenderer();
}

function createIconWindow() {
  iconWindow = new BrowserWindow({
    width: 64,
    height: 64,
    show: false,
    skipTaskbar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      // The window is never shown; keep its timers and canvas running at full speed anyway.
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  iconWindow.webContents.once('did-finish-load', () => {
    pushSettingsToRenderer();
    pushDevicesToRenderer();
  });
  iconWindow.loadFile('index.html');
}

/**
 * Stable per-icon GUID so Windows remembers each icon's "show in taskbar" choice across restarts.
 * Unsigned apps have their GUIDs tied to the exe path, so the path is hashed in: dev and portable
 * builds (or a moved .exe) get their own GUIDs instead of failing to register the icon.
 */
function trayGuid(slot) {
  const h = crypto.createHash('sha1').update(`${LAUNCHER_PATH.toLowerCase()}|${slot}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function createTrayIcon(image, slot) {
  let t;
  if (process.platform !== 'win32') {
    t = new Tray(image);
  } else {
    try {
      t = new Tray(image, trayGuid(slot));
    } catch (e) {
      console.warn(`Tray GUID for ${slot} rejected, falling back:`, e.message);
      t = new Tray(image);
    }
  }
  // There is no window to open, so a left click shows the menu too.
  t.on('click', () => t.popUpContextMenu());
  return t;
}

function appTrayTooltip() {
  return synapseNoData
    ? 'Razer Battery Widget — no data from Synapse (open Synapse)'
    : 'Razer Battery Widget — waiting for devices';
}

function showAppTray() {
  if (appTray) return;
  let icon = nativeImage.createFromPath(path.join(__dirname, 'assets', 'tray-icon.png'));
  if (!icon.isEmpty() && process.platform === 'win32') icon = icon.resize({ width: 16, height: 16 });
  appTray = createTrayIcon(icon, 'main');
  appTray.setToolTip(appTrayTooltip());
  appTray.setContextMenu(Menu.buildFromTemplate(sharedMenuItems()));
}

function hideAppTray() {
  if (!appTray) return;
  try {
    appTray.destroy();
  } catch (_) {}
  appTray = null;
}

const DEVICE_SLOT_TYPES = [
  { key: 'headphones', label: 'Headphones' },
  { key: 'keyboard', label: 'Keyboard' },
  { key: 'mouse', label: 'Mouse' },
];

/** Every icon a device can be shown with, in menu order. */
const DEVICE_ICON_TYPES = [
  ...DEVICE_SLOT_TYPES,
  { key: 'speaker', label: 'Speaker' },
  { key: 'controller', label: 'Controller' },
  { key: 'other', label: 'Other device' },
];

const DEVICE_OVERRIDE_VALUES = [...DEVICE_ICON_TYPES.map((t) => t.key), 'hidden'];

function setDeviceOverride(name, value) {
  const key = String(name || '').trim().toLowerCase().slice(0, 200);
  if (!key) return;
  const settings = loadSettings();
  const overrides = { ...settings.deviceOverrides };
  if (DEVICE_OVERRIDE_VALUES.includes(value)) overrides[key] = value;
  else delete overrides[key];
  settings.deviceOverrides = overrides;
  saveSettings(settings);
  pushSettingsToRenderer();
  // A hidden device's icon disappears; rebuild menus so "Hidden devices" lists it right away.
  if (appTray) appTray.setContextMenu(Menu.buildFromTemplate(sharedMenuItems()));
}


/** Menu items every tray icon shares: hidden devices, refresh, startup, quit. */
function sharedMenuItems() {
  const settings = loadSettings();
  const hidden = Object.keys(settings.deviceOverrides).filter((k) => settings.deviceOverrides[k] === 'hidden');
  return [
    ...(hidden.length
      ? [
          {
            label: 'Hidden devices',
            submenu: hidden.map((name) => ({ label: `Show ${name}`, click: () => setDeviceOverride(name, null) })),
          },
          { type: 'separator' },
        ]
      : []),
    { label: 'Refresh now', click: () => tickDevicesFromMain() },
    {
      label: 'Start with Windows',
      type: 'checkbox',
      checked: settings.openAtLogin,
      click: (item) => {
        saveSettings({ ...loadSettings(), openAtLogin: item.checked });
        applyOpenAtLogin(item.checked);
      },
    },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ];
}

/**
 * "78% (charging)", "disconnected, last 78%" once Synapse has lost the device, or a note for a
 * device that has never reported its charge.
 */
function deviceStatus(it) {
  if (it.noBattery) return 'no battery';
  if (it.known === false) return 'not connected yet, battery level unknown';
  if (it.connected === false) return `disconnected, last ${it.pct}%`;
  return `${it.pct}%${it.charging ? ' (charging)' : ''}`;
}

/** A device icon's menu: the device itself (name, Show as, Hide), then the shared items. */
function deviceMenu(t, it) {
  const name = String(it.name || 'Device');
  return Menu.buildFromTemplate([
    { label: `${name} — ${deviceStatus(it)}`, enabled: false },
    {
      label: 'Show as',
      submenu: [
        { label: 'Auto-detect', type: 'radio', checked: !it.override, click: () => setDeviceOverride(name, null) },
        ...DEVICE_ICON_TYPES.map(({ key, label }) => ({
          label,
          type: 'radio',
          checked: it.override === key,
          click: () => setDeviceOverride(name, key),
        })),
      ],
    },
    { label: 'Hide this device', click: () => setDeviceOverride(name, 'hidden') },
    { type: 'separator' },
    ...sharedMenuItems(),
  ]);
}

/** Per-device taskbar battery icons (rendered as canvas PNGs by the renderer). */
const deviceTrays = new Map(); // device type (or handle if unknown) -> Tray

function destroyDeviceTrays() {
  for (const t of deviceTrays.values()) {
    try {
      t.destroy();
    } catch (_) {}
  }
  deviceTrays.clear();
}

/** Tray slot size (px) for each display scale; the renderer draws an icon for each one. */
const TRAY_ICON_SCALES = [
  [16, 1.0],
  [24, 1.5],
  [32, 2.0],
];

/** One image holding the 16/24/32 px drawings; Windows picks the one for the display's scale. */
function trayImageFromIcons(icons) {
  const image = nativeImage.createEmpty();
  for (const [px, scaleFactor] of TRAY_ICON_SCALES) {
    const dataURL = icons && icons[px];
    if (typeof dataURL !== 'string') return nativeImage.createEmpty();
    image.addRepresentation({ scaleFactor, width: px, height: px, dataURL });
  }
  return image;
}

function updateDeviceTrays(list) {
  if (isQuitting) return;
  const items = Array.isArray(list) ? list : [];
  const seen = new Set();
  for (const raw of items) {
    if (!raw || !raw.handle || !raw.icons) continue;
    const it = { ...raw, pct: Math.max(0, Math.min(100, Math.round(Number(raw.pct) || 0))) };
    let icon;
    try {
      icon = trayImageFromIcons(it.icons);
      if (icon.isEmpty()) continue;
    } catch (_) {
      continue;
    }
    // Slot devices keep a per-type key (stable tray GUID); other devices are keyed by handle.
    const key = it.slot && DEVICE_SLOT_TYPES.some((d) => d.key === it.type) ? it.type : String(it.handle);
    seen.add(key);
    let t = deviceTrays.get(key);
    if (!t) {
      try {
        t = createTrayIcon(icon, `device:${key}`);
      } catch (_) {
        continue;
      }
      deviceTrays.set(key, t);
    } else {
      t.setImage(icon);
    }
    t.setToolTip(`${String(it.name || 'Device')} — ${deviceStatus(it)}`);
    t.setContextMenu(deviceMenu(t, it));
  }
  for (const [key, t] of deviceTrays) {
    if (seen.has(key)) continue;
    try {
      t.destroy();
    } catch (_) {}
    deviceTrays.delete(key);
  }
  if (deviceTrays.size > 0) hideAppTray();
  else showAppTray();
  if (appTray) appTray.setContextMenu(Menu.buildFromTemplate(sharedMenuItems()));
}

/** A second launch can't open anything new, so show the existing app's menu as a sign of life. */
app.on('second-instance', () => {
  const t = deviceTrays.values().next().value || appTray;
  if (t) t.popUpContextMenu();
});

app.whenReady().then(() => {
  applyOpenAtLogin(loadSettings().openAtLogin);
  if (process.platform === 'win32') app.setAppUserModelId('com.razer.batterywidget');

  const knownDevices = loadKnownDevices();
  knownDevicesJson = JSON.stringify(knownDevices, null, 2);
  razerWatcher = new RazerWatcher(() => pushDevicesToRenderer(), knownDevices);
  razerWatcher.initialize();
  razerWatcher.start();
  watcherStartedAt = Date.now();
  setTimeout(pushDevicesToRenderer, SYNAPSE_NO_DATA_GRACE_MS + 500);
  // Extra reads at startup so headsets appear sooner (Synapse often logs them late)
  [400, 1500, 3000, 8000, 15000, 30000].forEach((ms) => setTimeout(tickDevicesFromMain, ms));

  devicesPushTimer = setInterval(tickDevicesFromMain, DEVICES_POLL_MS);

  showAppTray();
  createIconWindow();
});

// The hidden icon window is the only window; closing it must not quit the tray app.
app.on('window-all-closed', (e) => {
  if (!isQuitting) e.preventDefault();
});

app.on('before-quit', () => {
  isQuitting = true;
  if (devicesPushTimer) {
    clearInterval(devicesPushTimer);
    devicesPushTimer = null;
  }
  destroyDeviceTrays();
  hideAppTray();
  if (razerWatcher) razerWatcher.stop();
  razerWatcher = null;
  if (iconWindow && !iconWindow.isDestroyed()) iconWindow.destroy();
  iconWindow = null;
});

ipcMain.handle('get-devices', () => (razerWatcher ? razerWatcher.listDevices() : []));
ipcMain.handle('get-settings', () => loadSettings());
ipcMain.handle('set-tray-battery-icons', (_, list) => updateDeviceTrays(list));
