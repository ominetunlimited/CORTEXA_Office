# CORTEXA Scan Bridge: administrator guide

Who needs this: people who scan on a desktop or laptop with a scanner or a multifunction printer. Phones and tablets use the camera and need nothing.

The bridge is one small program per person's computer. It has no installer wizard and needs no administrator rights: it installs for the signed-in person, starts at sign-in, and runs in the background.

## 1. Get the program

Each release holds one zip per system (Windows, macOS, Linux) with the program, its checksum and the installer script. Check the checksum against `SHA256SUMS.txt` before deploying.

Releases are built by the "Scan Bridge" workflow when a tag such as `bridge-v0.2.0` is pushed. The same workflow builds and tests on real Windows, macOS and Linux machines for every change.

**The workflow is not switched on yet.** It is in `bridge/ci/scan-bridge.yml`. Copy it to `.github/workflows/scan-bridge.yml` (this needs someone with permission to change workflows). Until then, build the program on each system with `npm ci --prefix bridge && npm run build --prefix bridge`.

## 2. Install on one computer

Use your CORTEXA address exactly as people type it, with no path and no wildcard.

| System | Command (run as the person, from the unzipped folder) |
|---|---|
| Windows | `.\install-windows.ps1 -Origin https://office.example.org` |
| macOS | `./install-macos.sh --origin https://office.example.org` |
| Linux | `./install-linux.sh --origin https://office.example.org` |

Add `--escl http://192.168.1.50/eSCL` (`-Escl` on Windows) to preload a network scanner. People can also add one themselves in CORTEXA Scan with "Add a network scanner".

What the installer does:
- Copies the program into the person's own folder (Windows `%LOCALAPPDATA%\CORTEXA Scan Bridge`, macOS `~/Library/Application Support/CORTEXA Scan Bridge`, Linux `~/.local/share/cortexa-scan-bridge`).
- Saves the allowed website in the bridge's settings file (private to the person).
- Starts the bridge now and at every sign-in (Windows: a start-at-sign-in entry that runs hidden; macOS: a launch agent; Linux: a user service, or an autostart entry where there is no systemd).
- Adds a "CORTEXA Scan pairing code" shortcut (Start menu, Applications or the applications menu) and then shows the first pairing code.

To remove it: `-Uninstall` / `--uninstall`. Add `-Purge` / `--purge` to delete settings and pairings too.

## 3. Pairing

The first time, the person opens CORTEXA Scan on their desktop, chooses the scanner panel, and enters the six-digit code from the "CORTEXA Scan pairing code" shortcut. The code works once and lasts five minutes. After that the connection lasts eight hours of use and can be ended with Disconnect.

## 4. Browser permission

Chrome and Edge now ask before a website may reach a program on the person's own computer. People choose Allow once. To skip the question across the office, set these browser policies to your CORTEXA address:

- `LocalNetworkAccessAllowedForUrls` (Chromium browsers with Local Network Access)
- `LoopbackNetworkAllowedForUrls` (newer Chrome and Edge, version 146 and later)

Microsoft Edge documents these under Administrative Templates, Network settings. After setting them, check `chrome://policy` or `edge://policy` shows them as applied. These names come from the browser vendors' policy lists. They have not yet been tried in this office.

## 5. Deploying to many computers

The installer is a plain script that runs as the signed-in person, so any tool that can run a script as the user can deploy it: Intune or Group Policy logon script on Windows, a Jamf policy that runs as the user on macOS, a login script on Linux. Run the install command above with the program and script in the same folder. This has not yet been tried with those tools.

## 6. Signing

Unsigned programs work but may be stopped by Windows SmartScreen or the macOS Gatekeeper. The build signs automatically when these repository secrets are set: `CSB_WIN_PFX` and `CSB_WIN_PFX_PASSWORD` (Windows code signing certificate), `CSB_MAC_IDENTITY` (macOS Developer ID). macOS also needs notarisation for downloaded programs on other people's computers, which is not set up yet.

## 7. Logs and privacy

The bridge records events only (pairing, scan started, scanner added). It never records document content or scanner images. Scans are held in memory, handed to the browser once, and wiped. On macOS the log is `~/Library/Logs/cortexa-scan-bridge.log`. On Linux with systemd use `journalctl --user -u cortexa-scan-bridge`.

## 8. Troubleshooting

| What people see | What to check |
|---|---|
| "The CORTEXA Scan Bridge was not found" | Is it running? Run the pairing shortcut. If it says the bridge is not running, sign out and in, or reinstall. |
| The browser is blocking this site | Allow Local network or Loopback network for the site in the browser's site settings, or set the policies in section 4. |
| "This website is not on the list" or the page cannot connect | The site address in the bridge settings must match exactly, including `https`. Run the installer again with the right `--origin`. |
| The code is not right | Use the newest code. After five wrong tries pairing waits one minute. |
| Scanner not listed | USB scanners appear on their own (Linux and Windows). Network scanners and printers: use Add a network scanner and enter the address from the device's screen. |
| Ports in use | The bridge uses 47631 to 47635. Close any other copy. |

## 9. Tested and not tested

Tested on Linux: the program with no Node installed, the installer (including start, reinstall over a running copy, uninstall and purge), pairing, adding a scanner, and scans. The Windows and macOS installers and programs are covered by the workflow on real machines once it is switched on, and have not been run by hand. Not tested: real scanners and printers, deployment tools, the browser policies, signing, and notarisation.
