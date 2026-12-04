# Razer Battery Widget

A small Windows desktop widget that shows the battery level and charging state of your Razer wireless devices in one place.

<img width="439" height="265" alt="image" src="https://github.com/user-attachments/assets/eb03ec38-da64-43fe-8d12-d8c1872e3a83" />

## Download

Get **RazerBatteryWidget-x.x.x-portable.exe** from the [latest release](https://github.com/io-magestix/razer-battery-widget-mx/releases/latest) and run it. There is nothing to install: keep the file wherever you like. The widget appears on the desktop and an icon in the system tray.

The .exe is not code-signed, so Windows SmartScreen may warn on first launch (**More info → Run anyway**). Each start takes a few seconds while the file unpacks itself.

**Requires** Windows 10 or 11 and [Razer Synapse 3](https://www.razer.com/synapse-3) or [Synapse 4](https://www.razer.com/synapse) running in the background. Battery data is read from Synapse's logs, so no drivers or admin rights are needed.

## Features

- **Battery rings** for each device. The ring, icon and percentage turn yellow-green at 40% and red at 20%; ⚡ marks a charging device.
- **Fits any size.** Devices share the widget evenly and arrange themselves in a row, a column or a grid, scaling with the window.
- **Three styles:** Default (dark card), Light glass and Dark glass (see-through, with acrylic blur on Windows 11).
- **Tray icons** with each device's battery number, optional.
- **Warning** when Synapse sends no data, which usually means it is waiting for an update.

## Usage

- **Move:** drag the widget's background. **Resize:** drag an edge or corner (minimum 220×146). Size and position are remembered.
- **Refresh / hide:** hover over the widget to show ↻ and – in the top-right corner. A hidden widget comes back with a double-click on a tray icon.
- **Settings:** right-click a tray icon or the widget's background for device slots, **Style**, **Always on top**, **Start with Windows**, **Start hidden** and **Battery icons in taskbar**.
- **Per device:** right-click a device for **Show as** (change its icon) or **Hide this device**. Hidden devices are listed under **Hidden devices** in the background menu.

## Supported devices

Detected automatically from Synapse:

| Type       | Examples                                                       |
| ---------- | -------------------------------------------------------------- |
| Headphones | BlackShark, Kraken, Barracuda, Nari, Thresher                  |
| Keyboard   | BlackWidow, Huntsman, Ornata, Cynosa, DeathStalker             |
| Mouse      | DeathAdder, Viper, Basilisk, Mamba, Naga, Orochi, Cobra        |
| Speaker    | Clio, Nommo, Leviathan                                         |
| Controller | Wolverine, Kishi, Raiju                                        |

Headphones, keyboard and mouse have fixed slots. Other devices, and a second device of the same type, are added next to them.

## Development

```bash
npm install
npm start          # run from source
npm run build      # portable .exe in dist/ (Windows only)
npm run tray-icon  # regenerate the tray icon
```

**Releases are built by GitHub Actions** (`.github/workflows/build.yml`). Push a version tag and the workflow builds the portable .exe on Windows and attaches it to a new release:

```bash
git tag v1.8.0
git push origin v1.8.0
```

The tag sets the app version. Running the workflow by hand from the Actions tab builds without a release; the .exe is under the run's **Artifacts**.

If a local build fails because `app.asar` is locked, close the running widget, or build to another folder with `npm run dist:fresh` (`dist-new/`).

Battery data comes from the Synapse logs (the same approach as [razer-taskbar](https://github.com/sanraith/razer-taskbar)):

- **Synapse 3:** `%LOCALAPPDATA%\Razer\Synapse3\Log\Razer Synapse 3.log`
- **Synapse 4:** `%LOCALAPPDATA%\Razer\RazerAppEngine\User Data\Logs\systray_systrayv*.log`

To support more products, extend the device keywords in `renderer.js`.

## License

MIT, see [LICENSE](LICENSE). Not affiliated with Razer Inc. Razer and Synapse are trademarks of Razer Inc.
