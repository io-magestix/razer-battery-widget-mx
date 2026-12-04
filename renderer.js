// Runs in the hidden icon window: picks which devices get a tray icon and draws each icon.
(function () {
  // Mouse, keyboard, speaker and controller before headphones so names like "Lancehead"
  // or "Clio HyperSpeed" never match headset patterns.
  const DEVICE_TYPES = [
    { key: 'mouse', keywords: /mouse|deathadder|viper|basilisk|mamba|naga|lancehead|ouroboros|orochi|cobra|pro click|davinci|hyperflux/i },
    { key: 'keyboard', keywords: /keyboard|blackwidow|huntsman|ornata|cynosa|deathstalker|keypad/i },
    { key: 'speaker', keywords: /speaker|clio|nommo|leviathan|soundbar/i },
    { key: 'controller', keywords: /controller|gamepad|wolverine|kishi|raiju|kitsune/i },
    {
      key: 'headphones',
      keywords: /headset|headphones?|blackshark|hyperspeed|kraken|barracuda|nari|thresher|hammerhead|opus|kaira|ifrit|piranha|man o' war|earcup|wireless.*audio/i,
    },
  ];

  /** One device of each of these types gets a fixed, per-type tray icon; the menu can turn them off. */
  const SLOT_TYPES = ['headphones', 'keyboard', 'mouse'];

  /** Every icon a device can be shown with; "other" is the fallback for unrecognised names. */
  const ICON_TYPES = ['headphones', 'keyboard', 'mouse', 'speaker', 'controller', 'other'];

  function getDeviceType(name) {
    if (!name) return null;
    for (const t of DEVICE_TYPES) {
      if (t.keywords.test(name)) return t.key;
    }
    return null;
  }

  let deviceVisibility = { headphones: true, keyboard: true, mouse: true };
  /** Per-device choices from the tray menu, keyed by lowercase device name. */
  let deviceOverrides = {};
  let lastDevices = [];
  let lightColors = false;

  function deviceKey(d) {
    return String((d && d.name) || '').trim().toLowerCase();
  }

  function isDeviceHidden(d) {
    return deviceOverrides[deviceKey(d)] === 'hidden';
  }

  function resolveDeviceType(d) {
    const ov = deviceOverrides[deviceKey(d)];
    if (ov && ICON_TYPES.includes(ov)) return ov;
    return getDeviceType(d.name) || 'other';
  }

  function preferBetterBatteryReading(a, b) {
    const ap = Number(a.batteryPercentage) || 0;
    const bp = Number(b.batteryPercentage) || 0;
    if (ap === 0 && bp > 0) return b;
    if (bp === 0 && ap > 0) return a;
    if (ap !== bp) return ap > bp ? a : b;
    return String(a.handle) < String(b.handle) ? a : b;
  }

  /**
   * The best device of each slot type gets that slot's icon; every other visible device (speakers,
   * controllers, unrecognised names, a second mouse...) gets its own icon. Devices hidden from the
   * menu, and devices of a turned-off slot type, are left out.
   */
  function pickDevices(devices) {
    const entries = [];
    const shown = devices.filter((d) => !isDeviceHidden(d));
    const best = {};
    for (const key of SLOT_TYPES) {
      const candidates = shown.filter((d) => resolveDeviceType(d) === key);
      if (candidates.length > 0) best[key] = candidates.reduce(preferBetterBatteryReading);
    }
    for (const key of SLOT_TYPES) {
      if (best[key] && deviceVisibility[key] !== false) entries.push({ type: key, device: best[key], slot: true });
    }
    for (const d of shown) {
      const type = resolveDeviceType(d);
      if (SLOT_TYPES.includes(type) && (best[type] === d || deviceVisibility[type] === false)) continue;
      entries.push({ type, device: d, slot: false });
    }
    return entries;
  }

  const ICONS = {
    headphones: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/></svg>`,
    keyboard: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14h.01M12 14h.01M16 14h.01M7 18h10"/></svg>`,
    mouse: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="7"/><path d="M12 6v6"/></svg>`,
    speaker: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2"/><circle cx="12" cy="14" r="4"/><path d="M12 6h.01"/></svg>`,
    controller: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 11h4M8 9v4M15 12h.01M18 10h.01"/><path d="M17.32 5H6.68a4 4 0 0 0-3.98 3.59l-.9 7.82A2.4 2.4 0 0 0 4.18 19c.86 0 1.66-.46 2.08-1.21L7.5 16h9l1.24 1.79A2.4 2.4 0 0 0 19.82 19a2.4 2.4 0 0 0 2.38-2.59l-.9-7.82A4 4 0 0 0 17.32 5z"/></svg>`,
    other: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="18" height="10" rx="2"/><path d="M22 11v2"/><path d="M6 10v4M10 10v4"/></svg>`,
  };

  /**
   * Simpler symbols for the 16 px icon, where the symbol is only 9 px wide: small details (keys,
   * buttons, dots) would merge into a blob, so only the outline and one telling feature remain.
   * Types not listed here use the full symbol.
   */
  const ICONS_16 = {
    keyboard: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="1.5" y="5.5" width="21" height="13" rx="2"/><path d="M7 13.5h10"/></svg>`,
    controller: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 6h10a5.5 5.5 0 0 1 5.5 5.5v1a5.5 5.5 0 0 1-9.5 3.7h-2A5.5 5.5 0 0 1 1.5 12.5v-1A5.5 5.5 0 0 1 7 6z"/></svg>`,
    speaker: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="1.5" width="15" height="21" rx="2"/><circle cx="12" cy="13.5" r="4"/></svg>`,
    other: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="1.5" y="6.5" width="18" height="11" rx="2"/><path d="M22.5 10.5v3"/></svg>`,
  };

  /** Charge colours and outlines: bright on a dark taskbar, darker with a light outline on a light one. */
  const SCHEMES = {
    dark: { full: '#00ff00', low: '#b8e600', critical: '#ff4444', halo: 'rgba(0, 0, 0, 0.55)', track: 'rgba(255, 255, 255, 0.18)', shadow: 'rgba(0, 0, 0, 0.85)' },
    light: { full: '#0a8f2c', low: '#7c8a00', critical: '#d0182b', halo: 'rgba(255, 255, 255, 0.85)', track: 'rgba(0, 0, 0, 0.16)', shadow: 'rgba(255, 255, 255, 0.9)' },
  };

  /**
   * Each icon is drawn natively at the three tray sizes Windows uses (16 px at 100% display
   * scale, 24 px at 150%, 32 px at 200%) instead of being shrunk from one big drawing, so lines
   * land on whole pixels. Per size: ring width, symbol size and symbol line width, in px.
   */
  const TRAY_SIZES = {
    16: { ring: 2, glyph: 9, line: 1.3 },
    24: { ring: 3, glyph: 14, line: 1.5 },
    32: { ring: 4, glyph: 19, line: 1.75 },
  };
  const TRAY_PX = Object.keys(TRAY_SIZES).map(Number);

  function levelColor(scheme, pct) {
    if (pct <= 20) return scheme.critical;
    if (pct <= 40) return scheme.low;
    return scheme.full;
  }

  /**
   * Device symbols pre-rendered as images, one per type and size: the SVG's line width is set so
   * it comes out at TRAY_SIZES[px].line pixels. Icons are drawn once they have all loaded.
   */
  const GLYPHS = {};
  let glyphsPending = ICON_TYPES.length * TRAY_PX.length;
  for (const key of ICON_TYPES) {
    for (const px of TRAY_PX) {
      const { glyph, line } = TRAY_SIZES[px];
      const xml = ((px === 16 && ICONS_16[key]) || ICONS[key])
        .replace('<svg ', `<svg xmlns="http://www.w3.org/2000/svg" width="${glyph}" height="${glyph}" `)
        .replace(/stroke-width="[\d.]+"/, `stroke-width="${((24 * line) / glyph).toFixed(2)}"`)
        .replace(/currentColor/g, '#ffffff');
      const img = new Image();
      const done = () => {
        glyphsPending -= 1;
        if (glyphsPending === 0) render();
      };
      img.onload = () => {
        GLYPHS[`${key}@${px}`] = img;
        done();
      };
      img.onerror = done;
      img.src = `data:image/svg+xml;utf8,${encodeURIComponent(xml)}`;
    }
  }

  function tintedGlyph(img, size, color) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, size, size);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, size, size);
    return c;
  }

  /**
   * Ring around the device symbol, as an S x S PNG. The ring fills clockwise from the top with
   * the charge; ring and symbol take the charge colour. A yellow bolt in the corner marks
   * charging. The exact % is in the tooltip. Colours follow the tray menu's Light taskbar colors.
   */
  function drawTrayIconDataURL(S, pct, charging, type) {
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    const ctx = c.getContext('2d');
    const scheme = lightColors ? SCHEMES.light : SCHEMES.dark;
    const { ring: w, glyph: gs } = TRAY_SIZES[S];
    const color = levelColor(scheme, pct);
    const cx = S / 2;
    const r = cx - 1 - w / 2; // 1 px of outline outside the ring

    // Outline under the track so the ring stands out from the taskbar behind it.
    ctx.lineWidth = w + 2;
    ctx.strokeStyle = scheme.halo;
    ctx.beginPath();
    ctx.arc(cx, cx, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = w;
    ctx.strokeStyle = scheme.track;
    ctx.beginPath();
    ctx.arc(cx, cx, r, 0, Math.PI * 2);
    ctx.stroke();
    if (pct > 0) {
      ctx.strokeStyle = color;
      ctx.lineCap = pct < 100 ? 'round' : 'butt';
      ctx.beginPath();
      ctx.arc(cx, cx, r, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * pct) / 100);
      ctx.stroke();
    }

    const glyph = GLYPHS[`${type}@${S}`] || GLYPHS[`other@${S}`];
    if (glyph) {
      const g0 = Math.round((S - gs) / 2); // whole pixels keep the symbol sharp
      if (S > 16) ctx.drawImage(tintedGlyph(glyph, gs, scheme.shadow), g0 + 1, g0 + 1);
      ctx.drawImage(tintedGlyph(glyph, gs, color), g0, g0);
    }

    if (charging) {
      const k = S / 64; // bolt designed on a 64 px grid, bottom-right corner
      const pts = [[56, 30], [44, 46], [51, 46], [46, 62], [59, 44], [52, 44]];
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * k, y * k) : ctx.moveTo(x * k, y * k)));
      ctx.closePath();
      ctx.lineWidth = Math.max(1, 4 * k);
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.85)';
      ctx.stroke();
      ctx.fillStyle = '#ffd24a';
      ctx.fill();
    }
    return c.toDataURL('image/png');
  }

  function render(devices) {
    if (Array.isArray(devices)) lastDevices = devices;
    if (glyphsPending > 0 || !window.electronAPI) return;
    const items = [];
    for (const { type, device: d, slot } of pickDevices(lastDevices)) {
      if (!d || d.handle == null) continue;
      const pct = Math.max(0, Math.min(100, Math.round(Number(d.batteryPercentage) || 0)));
      const charging = !!d.isCharging;
      const override = deviceOverrides[deviceKey(d)];
      items.push({
        type,
        slot,
        handle: String(d.handle),
        name: d.name || 'Device',
        override: ICON_TYPES.includes(override) ? override : null,
        pct,
        charging,
        icons: Object.fromEntries(TRAY_PX.map((px) => [px, drawTrayIconDataURL(px, pct, charging, type)])),
      });
    }
    window.electronAPI.setTrayBatteryIcons(items);
  }

  function applySettings(s) {
    lightColors = !!(s && s.lightTaskbarColors);
    const v = (s && s.deviceVisibility) || {};
    deviceVisibility = { headphones: v.headphones !== false, keyboard: v.keyboard !== false, mouse: v.mouse !== false };
    deviceOverrides = {};
    for (const [k, val] of Object.entries((s && s.deviceOverrides) || {})) {
      if (val === 'hidden' || ICON_TYPES.includes(val)) deviceOverrides[k] = val;
    }
  }

  const api = window.electronAPI;
  if (!api) return;
  api.onSettingsUpdate((s) => {
    applySettings(s);
    render();
  });
  api.onDevicesUpdate(render);
  api.getSettings().then((s) => {
    applySettings(s);
    return api.getDevices();
  }).then((list) => render(Array.isArray(list) ? list : []), () => render([]));
})();
