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

  function deviceKey(d) {
    return String((d && d.name) || '').trim().toLowerCase();
  }

  function isDeviceHidden(d) {
    return deviceOverrides[deviceKey(d)] === 'hidden';
  }

  /** Watchers set isConnected; a device without the flag counts as connected. */
  function isConnected(d) {
    return d.isConnected !== false;
  }

  function resolveDeviceType(d) {
    const ov = deviceOverrides[deviceKey(d)];
    if (ov && ICON_TYPES.includes(ov)) return ov;
    return getDeviceType(d.name) || 'other';
  }

  function preferBetterBatteryReading(a, b) {
    // A connected device wins its slot over one Synapse has lost.
    if (isConnected(a) !== isConnected(b)) return isConnected(a) ? a : b;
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

  /** Tray icon sizes Windows uses: 16 px at 100% display scale, 24 px at 150%, 32 px at 200%. */
  const TRAY_PX = [16, 24, 32];

  /** Charge colours: green, amber at 40% or less, red at 20% or less. */
  /** Disconnected devices keep their last charge level, drawn in grey. */
  const DISCONNECTED = '#9a9a9a';

  function levelColor(pct) {
    if (pct <= 20) return '#ff3b3b';
    if (pct <= 40) return '#ffb020';
    return '#1ee35a';
  }

  /** The uncharged part of a shape: a faint version of the charge colour, so a low device reads red at a glance. */
  function emptyColor(color) {
    const n = parseInt(color.slice(1), 16);
    return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, 0.38)`;
  }

  /** Dark 1 px outline that keeps the shapes visible on light and dark taskbars alike. */
  const OUTLINE = 'rgba(0, 0, 0, 0.65)';

  function cut(ctx, draw) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    draw();
    ctx.restore();
  }

  const CONTROLLER_PATH = 'M6.5 5h11A6 6 0 0 1 23.5 11v3a5 5 0 0 1-8.7 3.4l-1-1.1h-3.6l-1 1.1A5 5 0 0 1 0.5 14v-3A6 6 0 0 1 6.5 5z';

  /**
   * Solid device shapes on a 24-unit grid. `fill` is the direction the charge fills: 'up' for tall
   * shapes, 'right' for wide ones. Cut-out details (keys, buttons) are drawn only at 24 and 32 px;
   * at 16 px they would blur into the shape.
   */
  const SHAPES = {
    headphones: {
      fill: 'up',
      draw(ctx) {
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.arc(12, 13, 8.3, Math.PI, 0);
        ctx.stroke();
        ctx.beginPath();
        ctx.roundRect(1.2, 11.5, 7, 11, 2.4);
        ctx.roundRect(15.8, 11.5, 7, 11, 2.4);
        ctx.fill();
      },
    },
    mouse: {
      fill: 'up',
      draw(ctx, detail) {
        ctx.beginPath();
        ctx.roundRect(4.5, 0.8, 15, 22.4, 7.5);
        ctx.fill();
        if (detail) {
          cut(ctx, () => {
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(12, 0);
            ctx.lineTo(12, 9);
            ctx.stroke();
          });
        }
      },
    },
    keyboard: {
      fill: 'right',
      draw(ctx, detail) {
        ctx.beginPath();
        ctx.roundRect(0.5, 5, 23, 14, 2.5);
        ctx.fill();
        cut(ctx, () => {
          ctx.beginPath();
          ctx.roundRect(6, 13.4, 12, 2.6, 1);
          ctx.fill();
          if (detail) for (const x of [4.5, 8.5, 12.5, 16.5, 20.5]) ctx.fillRect(x - 1.2, 8, 2.4, 2.4);
        });
      },
    },
    speaker: {
      fill: 'up',
      draw(ctx, detail) {
        ctx.beginPath();
        ctx.roundRect(4, 0.5, 16, 23, 2.5);
        ctx.fill();
        cut(ctx, () => {
          ctx.beginPath();
          ctx.arc(12, 14.5, 4.8, 0, Math.PI * 2);
          ctx.fill();
        });
        ctx.beginPath();
        ctx.arc(12, 14.5, 2.3, 0, Math.PI * 2);
        ctx.fill();
        if (detail) {
          cut(ctx, () => {
            ctx.beginPath();
            ctx.arc(12, 5.2, 1.5, 0, Math.PI * 2);
            ctx.fill();
          });
        }
      },
    },
    controller: {
      fill: 'right',
      draw(ctx, detail) {
        ctx.fill(new Path2D(CONTROLLER_PATH));
        if (detail) {
          cut(ctx, () => {
            ctx.fillRect(4.3, 10.3, 5, 1.6); // d-pad
            ctx.fillRect(6, 8.6, 1.6, 5);
            ctx.beginPath();
            ctx.arc(16.8, 9.8, 1.25, 0, Math.PI * 2); // buttons
            ctx.arc(19.3, 12.3, 1.25, 0, Math.PI * 2);
            ctx.fill();
          });
        }
      },
    },
    other: {
      fill: 'right',
      draw(ctx) {
        ctx.beginPath();
        ctx.roundRect(0.5, 6, 19.5, 12, 2.2);
        ctx.fill();
        ctx.fillRect(20.6, 9.5, 2.9, 5);
      },
    },
  };

  function newCanvas(S) {
    const c = document.createElement('canvas');
    c.width = S;
    c.height = S;
    return c;
  }

  /** The device shape in white on an S x S canvas, leaving 1 px all round for the outline. */
  function shapeMask(type, S) {
    const c = newCanvas(S);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#fff';
    ctx.translate(1, 1);
    ctx.scale((S - 2) / 24, (S - 2) / 24);
    (SHAPES[type] || SHAPES.other).draw(ctx, S >= 24);
    return c;
  }

  /** Bounding box of the mask's visible pixels, so the charge fill spans the shape itself. */
  function maskBounds(mask) {
    const { width: W, height: H } = mask;
    const px = mask.getContext('2d').getImageData(0, 0, W, H).data;
    let x0 = W;
    let y0 = H;
    let x1 = 0;
    let y1 = 0;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (px[(y * W + x) * 4 + 3] <= 60) continue;
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x + 1);
        y1 = Math.max(y1, y + 1);
      }
    }
    return { x0, y0, x1, y1 };
  }

  /** The mask recoloured: the colour wherever the mask is drawn. */
  function painted(mask, color) {
    const c = newCanvas(mask.width);
    const ctx = c.getContext('2d');
    ctx.drawImage(mask, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, c.width, c.height);
    return c;
  }

  /** Charging bolt outline, 15 x 32 units, drawn BOLT_SCALE times larger in the bottom-right corner. */
  const BOLT = [[12, 0], [0, 16], [7, 16], [2, 32], [15, 14], [8, 14]];
  const BOLT_SCALE = 1.75; // about three times the area of the original bolt

  function drawBolt(ctx, S) {
    const k = (S / 64) * BOLT_SCALE; // designed on a 64 px grid
    const x0 = S - 1 - 15 * k;
    const y0 = S - 1 - 32 * k;
    ctx.beginPath();
    BOLT.forEach(([x, y], i) => (i ? ctx.lineTo(x0 + x * k, y0 + y * k) : ctx.moveTo(x0 + x * k, y0 + y * k)));
    ctx.closePath();
    ctx.lineWidth = Math.max(1.5, (4 * S) / 64);
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.9)';
    ctx.stroke();
    ctx.fillStyle = '#ffd24a';
    ctx.fill();
  }

  /**
   * The device's silhouette as a battery, as an S x S PNG: the shape fills with the charge colour
   * up to the charge level (bottom-up, or left to right for wide shapes) and the rest is a faint
   * shade of the same colour. A yellow bolt in the corner marks charging. A disconnected device is
   * drawn in grey at its last known level, without the bolt. The exact % is in the tooltip.
   */
  function drawTrayIconDataURL(S, pct, charging, type, connected) {
    const c = newCanvas(S);
    const ctx = c.getContext('2d');
    const color = connected ? levelColor(pct) : DISCONNECTED;
    const mask = shapeMask(type, S);
    const b = maskBounds(mask);

    const outline = painted(mask, OUTLINE);
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      ctx.drawImage(outline, dx, dy);
    }
    ctx.drawImage(painted(mask, emptyColor(color)), 0, 0);

    const charge = newCanvas(S);
    const cc = charge.getContext('2d');
    cc.fillStyle = color;
    if ((SHAPES[type] || SHAPES.other).fill === 'right') {
      cc.fillRect(b.x0, 0, Math.round(((b.x1 - b.x0) * pct) / 100), S);
    } else {
      const h = Math.round(((b.y1 - b.y0) * pct) / 100);
      cc.fillRect(0, b.y1 - h, S, h);
    }
    cc.globalCompositeOperation = 'destination-in';
    cc.drawImage(mask, 0, 0);
    ctx.drawImage(charge, 0, 0);

    if (charging && connected) drawBolt(ctx, S);
    return c.toDataURL('image/png');
  }

  function render(devices) {
    if (Array.isArray(devices)) lastDevices = devices;
    if (!window.electronAPI) return;
    const items = [];
    for (const { type, device: d, slot } of pickDevices(lastDevices)) {
      if (!d || d.handle == null) continue;
      const pct = Math.max(0, Math.min(100, Math.round(Number(d.batteryPercentage) || 0)));
      const connected = isConnected(d);
      const charging = connected && !!d.isCharging;
      const override = deviceOverrides[deviceKey(d)];
      items.push({
        type,
        slot,
        handle: String(d.handle),
        name: d.name || 'Device',
        override: ICON_TYPES.includes(override) ? override : null,
        pct,
        charging,
        connected,
        icons: Object.fromEntries(TRAY_PX.map((px) => [px, drawTrayIconDataURL(px, pct, charging, type, connected)])),
      });
    }
    window.electronAPI.setTrayBatteryIcons(items);
  }

  function applySettings(s) {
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
