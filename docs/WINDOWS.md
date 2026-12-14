# Windows

## Install

- **Installer:** `AfterHours-Windows-Setup-<version>.exe`. One file for x64 and ARM64 PCs. It installs for your user only (no admin prompt), adds Start menu and desktop shortcuts, registers `afterhours://` invite links and starts the app. Uninstall from *Settings → Apps*; your settings are kept unless you delete `%APPDATA%\AfterHours`.
- **Portable:** `AfterHours-Windows-x64-<version>.zip` (or `arm64`). Unzip and run `AfterHours.exe`. `afterhours://` links are registered the first time it runs.

Check a download against `SHA256SUMS.txt`: `Get-FileHash .\AfterHours-Windows-Setup-0.2.0.exe` in PowerShell.

## "Windows protected your PC"

The builds aren't code-signed yet. Windows SmartScreen warns about any unsigned app it hasn't seen often. Click **More info → Run anyway**. Do this only for files from this repository's Releases page. Some antivirus tools are also cautious with new unsigned apps.

Removing the warning needs a code-signing certificate:

- An **OV certificate** (about €70–300 a year) signs the app; the warning fades as more people install it.
- An **EV certificate** or **Azure Trusted Signing** (about US$10 a month, needs a verified identity) builds reputation faster.

To sign releases, add the certificate to the repository secrets `WIN_CSC_LINK` (base64 `.pfx`) and `WIN_CSC_KEY_PASSWORD`. `release.yml` uses them automatically.

## Firewall

The first time you host, Windows asks whether AfterHours may use your network. Allow **Private networks** so friends on the same Wi-Fi can join and discovery works. Internet invites work without this.

## Ports

| Port | Use |
|---|---|
| 41730 | App and room server (this PC only) |
| 41731 | HTTPS for friends on your network |
| 41234/udp | Finding other AfterHours on your network |

If a port is busy, the app picks the next free one.

## What's Windows-only

- Sharing **computer sound** with a screen or window (WASAPI loopback). Browsers can only share a tab's sound.
- The **shared browser**, the **embedded room server**, LAN discovery and internet invites.
- Tray menu (show, mute, quit), close-to-tray while you're hosting, native notifications.
