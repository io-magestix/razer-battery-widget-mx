const path = require('path');
const fs = require('fs');
const fsp = require('fs').promises;
const { WatchProcess } = require('./watch_process');

const SynapseV4LogDir = path.resolve(
  process.env.LOCALAPPDATA || '',
  'Razer',
  'RazerAppEngine',
  'User Data',
  'Logs'
);

/** Same pattern as razer_watcher.getV4Candidates (was v2-only here and could miss systray_systrayv3.log, etc.). */
const SYSTRAY_LOG_RE = /^systray_systrayv\d(\d*)\.log$/;

/**
 * Synapse writes several log lines per update; wait this long after the first file change so they
 * are read together. Changes show up in the tray within about this long.
 */
const WATCH_SETTLE_MS = 300;

/**
 * How often the log's size is checked. Windows often holds back change notices for a file another
 * program keeps open and appends to (Synapse does), so the folder watch alone can miss updates;
 * this check catches them within a second.
 */
const SIZE_CHECK_MS = 1000;

function readBatteryLevel(powerStatus) {
  if (!powerStatus || typeof powerStatus !== 'object') return null;
  const raw =
    powerStatus.level ??
    powerStatus.batteryLevel ??
    powerStatus.percent ??
    powerStatus.percentage;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(0, Math.min(100, Math.round(raw)));
  }
  if (typeof raw === 'string') {
    const n = parseInt(String(raw).replace(/%/g, '').trim(), 10);
    if (Number.isFinite(n)) return Math.max(0, Math.min(100, n));
  }
  return null;
}

class WatcherV4 extends WatchProcess {
  constructor(onDeviceUpdate) {
    super(onDeviceUpdate);
    this.watcher = null;
    this.synapseV4LogPath = null;
    this.candidatePaths = [];
    this.retryTimeout = null;
    this.dirWatcher = null;
    this.settleTimer = null;
    this.sizeTimer = null;
    this.lastLogStamp = '';
    this.checkingSize = false;
    /** Set when a file change arrives mid-read, so the log is read once more afterwards. */
    this.readPending = false;
    this.reading = false;
    this.latestParsedTimestamp = '';
    /** Set after the first read, which goes through every log for devices that are off now. */
    this.historyLoaded = false;
  }

  start() {
    try {
      this.stop();
      this.findLatestLogFile();
      if (!this.synapseV4LogPath) throw new Error('V4 log path not found');
      this.watchLogFolder();
      this.watchLogSize();
      this.onLogChanged();
    } catch (e) {
      console.warn('WatcherV4 init error:', e.message);
      this.retryTimeout = setTimeout(() => this.start(), 5000);
    }
  }

  /** Read the log shortly after a change; changes that arrive meanwhile join the same read. */
  scheduleRead(isNewFile) {
    if (this.settleTimer) {
      this.settleTimer.newFile = this.settleTimer.newFile || isNewFile;
      return;
    }
    const timer = setTimeout(() => {
      this.settleTimer = null;
      if (timer.newFile) this.findLatestLogFile();
      this.onLogChanged();
    }, WATCH_SETTLE_MS);
    timer.newFile = isNewFile;
    this.settleTimer = timer;
  }

  /**
   * Watch the log folder: catches new log files (after Synapse rotates its logs) right away, and
   * writes to the log whenever Windows reports them. The app's own 30 s refresh in main.js stays
   * as a last fallback.
   */
  watchLogFolder() {
    const dir = path.dirname(this.synapseV4LogPath);
    try {
      this.dirWatcher = fs.watch(dir, (eventType, fileName) => {
        if (fileName && !SYSTRAY_LOG_RE.test(String(fileName))) return;
        this.scheduleRead(eventType === 'rename');
      });
      this.dirWatcher.on('error', (e) => {
        console.warn('WatcherV4 folder watch error, relying on the size check:', e.message);
        if (this.dirWatcher) this.dirWatcher.close();
        this.dirWatcher = null;
      });
    } catch (e) {
      console.warn('WatcherV4 could not watch the log folder, relying on the size check:', e.message);
    }
  }

  /** Check the current log's size and time every second; read it when they change. */
  watchLogSize() {
    this.sizeTimer = setInterval(async () => {
      if (this.checkingSize || !this.synapseV4LogPath) return;
      this.checkingSize = true;
      try {
        const st = await fsp.stat(this.synapseV4LogPath);
        const stamp = `${this.synapseV4LogPath}|${st.size}|${st.mtimeMs}`;
        if (this.lastLogStamp && stamp !== this.lastLogStamp) this.scheduleRead(false);
        this.lastLogStamp = stamp;
      } catch (_) {
        // The log is gone (rotated or deleted): look for the newest one.
        this.lastLogStamp = '';
        this.scheduleRead(true);
      } finally {
        this.checkingSize = false;
      }
    }, SIZE_CHECK_MS);
  }

  closeWatcher() {
    if (this.sizeTimer) {
      clearInterval(this.sizeTimer);
      this.sizeTimer = null;
    }
    if (this.dirWatcher) {
      try {
        this.dirWatcher.close();
      } catch (_) {}
      this.dirWatcher = null;
    }
    if (this.settleTimer) {
      clearTimeout(this.settleTimer);
      this.settleTimer = null;
    }
  }

  stop() {
    this.closeWatcher();
    this.synapseV4LogPath = null;
    if (this.retryTimeout) {
      clearTimeout(this.retryTimeout);
      this.retryTimeout = null;
    }
  }

  findLatestLogFile() {
    this.synapseV4LogPath = null;
    this.candidatePaths = [];
    try {
      if (!fs.existsSync(SynapseV4LogDir)) return;
      const candidates = fs.readdirSync(SynapseV4LogDir)
        .filter((x) => SYSTRAY_LOG_RE.test(x))
        .map((x) => {
          const num = (x.match(SYSTRAY_LOG_RE) || [])[1];
          return {
            fileName: x,
            modifyTime: fs.statSync(path.resolve(SynapseV4LogDir, x)).mtime,
            index: num === '' ? -1 : parseInt(num, 10),
          };
        });
      if (candidates.length > 0) {
        candidates.sort((a, b) => (b.index || 0) - (a.index || 0));
        this.candidatePaths = candidates.map((c) => path.resolve(SynapseV4LogDir, c.fileName));
        this.synapseV4LogPath = this.candidatePaths[0];
      }
    } catch (e) {
      console.warn('WatcherV4 find log error:', e.message);
    }
  }

  /** Re-discover log file and force a full re-read (for refresh / late Synapse startup). */
  async fullRefresh() {
    this.findLatestLogFile();
    await this.onLogChanged(true);
  }

  /** Reads never overlap: a change that arrives mid-read triggers one more read afterwards. */
  async onLogChanged(forceRefresh = false) {
    if (this.reading) {
      this.readPending = true;
      return;
    }
    this.reading = true;
    try {
      await this.readLog(forceRefresh);
    } finally {
      this.reading = false;
    }
    if (this.readPending) {
      this.readPending = false;
      await this.onLogChanged();
    }
  }

  async readLog(forceRefresh) {
    if (!this.synapseV4LogPath) return;
    try {
      // Newest log first; right after Synapse rotates its logs the newest file has no
      // battery lines yet, so fall back to older ones until one has data. The first read (and a
      // manual refresh) reads every log, so devices that are off now still show from their
      // earlier readings.
      const paths = this.candidatePaths.length ? this.candidatePaths : [this.synapseV4LogPath];
      const readHistory = forceRefresh || !this.historyLoaded;
      const filesNewestFirst = [];
      for (const p of paths) {
        let log;
        try {
          log = await fsp.readFile(p, { encoding: 'utf8' });
        } catch (_) {
          continue;
        }
        const matches = extractDeviceLists(log);
        if (matches.length > 0) filesNewestFirst.push(matches);
        if (!readHistory && matches.length > 0) break;
      }
      if (filesNewestFirst.length === 0) return;
      const newest = filesNewestFirst[0];
      const lastMatch = newest[newest.length - 1];

      if (readHistory) {
        this.historyLoaded = true;
        for (const matches of filesNewestFirst.slice().reverse()) {
          for (const m of matches) if (m !== lastMatch) this.rememberDevices(m.jsonStr);
        }
      } else if (this.latestParsedTimestamp === lastMatch.timestamp) {
        return;
      }
      this.latestParsedTimestamp = lastMatch.timestamp;

      const entries = parseDeviceList(lastMatch.jsonStr);
      if (!entries) return;
      const parsed = [];
      for (const e of entries) {
        const prev = this.devices.get(e.handle);
        const prevLevel = prev && Number.isFinite(prev.batteryPercentage) ? prev.batteryPercentage : null;
        let batteryPercentage = e.level !== null ? e.level : prevLevel;
        let connected;
        if (e.noBattery) {
          // A wired device without a battery: listed means plugged in; it has no level to show.
          connected = true;
          batteryPercentage = null;
        } else {
          // Synapse keeps a switched-off or out-of-range device in its list at 0% and not charging,
          // or without a level. Treat that as disconnected and keep the last real reading, so the
          // icon goes grey at the old level instead of showing an empty red battery.
          connected = e.level !== null && !(e.level === 0 && !e.charging);
          if (!connected) batteryPercentage = prevLevel > 0 ? prevLevel : null;
        }
        parsed.push({ ...e, batteryPercentage, connected });
      }
      this.receivedData = true;
      // Synapse often reports "charging" for all devices; show lightning only for one. Prefer the one with highest battery (likely the one plugged in and full).
      const chargingCandidates = parsed.filter((d) => d.charging && d.connected && d.batteryPercentage !== null);
      const onlyOneChargingHandle =
        chargingCandidates.length > 0
          ? chargingCandidates.sort((a, b) => b.batteryPercentage - a.batteryPercentage)[0].handle
          : null;
      // A device missing from Synapse's latest list is disconnected too (e.g. its dongle was
      // unplugged) and keeps its last battery reading.
      const present = new Set(parsed.map((d) => d.handle));
      for (const [handle, device] of this.devices) {
        if (!present.has(handle)) this.devices.set(handle, { ...device, isCharging: false, isConnected: false });
      }
      for (const d of parsed) {
        this.devices.set(d.handle, {
          name: d.name,
          handle: d.handle,
          batteryPercentage: d.batteryPercentage,
          isCharging: onlyOneChargingHandle === d.handle,
          isConnected: d.connected,
          noBattery: d.noBattery,
        });
      }
      this.onDeviceUpdate(this.devices);
    } catch (e) {
      console.warn('WatcherV4 read error:', e.message);
    }
  }

  /**
   * Add the devices of an older device list as disconnected, keeping their latest real reading.
   * Lists are fed oldest first, so a later reading replaces an earlier one.
   */
  rememberDevices(jsonStr) {
    const entries = parseDeviceList(jsonStr);
    if (!entries) return;
    for (const e of entries) {
      const prev = this.devices.get(e.handle);
      const real = e.level !== null && !(e.level === 0 && !e.charging) ? e.level : null;
      const prevLevel = prev && Number.isFinite(prev.batteryPercentage) ? prev.batteryPercentage : null;
      this.devices.set(e.handle, {
        name: e.name,
        handle: e.handle,
        batteryPercentage: e.noBattery ? null : real !== null ? real : prevLevel,
        isCharging: false,
        isConnected: false,
        noBattery: e.noBattery,
      });
    }
  }
}

/** Every device list Synapse logged in this file, oldest first. */
function extractDeviceLists(log) {
  const rx = /^\[(?<timestamp>.+?)\].*connectingDeviceData: (?<json>.+)$/gm;
  const matches = [];
  let m;
  while ((m = rx.exec(log))) matches.push({ timestamp: m.groups.timestamp, jsonStr: m.groups.json });
  return matches;
}

/**
 * One logged device list as { handle, name, level, charging, noBattery } entries; level is null
 * when Synapse gives none. Every device is kept, including ones without a battery.
 */
function parseDeviceList(jsonStr) {
  let raw;
  try {
    raw = JSON.parse(jsonStr);
  } catch (_) {
    return null;
  }
  const entries = [];
  for (const x of Array.isArray(raw) ? raw : [raw]) {
    if (!x || typeof x !== 'object') continue;
    const power = x.powerStatus && typeof x.powerStatus === 'object' ? x.powerStatus : null;
    const level = readBatteryLevel(power);
    const s = String((power && power.chargingStatus) || '').toLowerCase().trim();
    entries.push({
      handle: String(x.serialNumber || x.deviceContainerId || 'unknown'),
      name: (x.name && (x.name.en || x.name.en_US || Object.values(x.name)[0])) || 'Razer Device',
      level,
      charging: s === 'charging' || s === 'charge',
      noBattery: x.hasBattery === false && level === null,
    });
  }
  return entries;
}

module.exports = { WatcherV4, SynapseV4LogDir, SYSTRAY_LOG_RE };
