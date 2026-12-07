# Razer Battery Widget

Battery level and charging state of your Razer wireless devices, right in the Windows taskbar: one tray icon per device.

## Download

Get **RazerBatteryWidget-x.x.x-portable.exe** from the [latest release](https://github.com/io-magestix/razer-battery-widget-mx/releases/latest) and run it. There is nothing to install: keep the file wherever you like. Each device gets its own icon in the system tray.

The .exe is not code-signed, so Windows SmartScreen may warn on first launch (**More info → Run anyway**). Each start takes a few seconds while the file unpacks itself.

**Requires** Windows 10 or 11 and [Razer Synapse 3](https://www.razer.com/synapse-3) or [Synapse 4](https://www.razer.com/synapse) running in the background. Battery data is read from Synapse's logs, so no drivers or admin rights are needed.

## Tray icons

- **One icon per device**, shaped like the device and filled with its charge: bottom-up for headphones, mice and speakers, left to right for keyboards and controllers. Green, amber at 40% or less, red at 20% or less; the uncharged part is a faint shade of the same colour, so a low device reads red at a glance. A large yellow ⚡ means charging. A device Synapse has lost (switched off, out of range) turns grey at its last known level. Hover for the name and exact percentage.
- **Devices that are off still show.** The app reads Synapse's whole log history and remembers every device it has seen, so one that is switched off when the app starts keeps its icon in grey at its last known level. A device that has never reported its charge shows as an empty grey shape with "not connected yet, battery level unknown" in its tooltip.
- **Menu:** click or right-click a device icon for **Show as** (change its symbol), **Hide this device**, **Hidden devices** (bring a hidden device back), **Refresh now**, **Start with Windows** and **Quit**.
- **No devices yet?** A green battery icon stands in with the same menu until device icons appear. If Synapse still sends no data after 45 s, a notification offers to open it.
- **Windows may hide new icons** under the ^ arrow: drag them onto the taskbar, or turn them on in **Settings → Personalization → Taskbar → Other system tray icons**.

## Supported devices

Detected automatically from Synapse:

| Type       | Examples                                                       |
| ---------- | -------------------------------------------------------------- |
| Headphones | BlackShark, Kraken, Barracuda, Nari, Thresher                  |
| Keyboard   | BlackWidow, Huntsman, Ornata, Cynosa, DeathStalker             |
| Mouse      | DeathAdder, Viper, Basilisk, Mamba, Naga, Orochi, Cobra        |
| Speaker    | Clio, Nommo, Leviathan                                         |
| Controller | Wolverine, Kishi, Raiju                                        |

Every device Synapse reports gets its own icon unless you hide it from its menu.

## Development

```bash
npm install
npm start          # run from source
npm run build      # portable .exe in dist/ (Windows only)
npm run tray-icon  # redraw the battery icon (assets/tray-icon.png, build/icon.png)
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
