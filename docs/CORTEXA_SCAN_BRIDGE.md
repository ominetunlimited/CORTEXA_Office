# CORTEXA Scan Bridge (spike)

The bridge is a small program on the person's own computer. It lets CORTEXA Scan in the browser use scanners that a browser cannot reach by itself. Phones and tablets never use it: they use the camera. Desktops lead with the scanner and never open the camera unless the person asks for a webcam.

This started as a spike. It now has a packaged program and per-person installers for Windows, macOS and Linux (see `CORTEXA_SCAN_BRIDGE_ADMIN.md`). It has been run by hand on Linux only, and never on a real scanner.

## How it fits together

Browser page (CORTEXA) -> `http://127.0.0.1:47631` (bridge) -> scanner.

- Network and wireless scanners and multifunction printers: eSCL (AirScan, Mopria), plain HTTP, no driver. Works the same on Windows, Mac and Linux. Added from the Scan screen by address (Add a network scanner). Automatic discovery is not built yet.
- Linux (and Mac with sane-backends): SANE through `scanimage`.
- Windows USB scanners: WIA through PowerShell. Written, not run.
- Mac USB scanners: not covered yet. Most Mac scanners that are on a network are reachable through eSCL.

Code: `bridge/` (Node 20 or later, no dependencies). Browser side: `src/scan/bridge.ts` and `src/views/scan/ScannerPanel.tsx`.

## Running it

For normal use, install it with the installer for the system (see the administrator guide). For development:

```
node bridge/cortexa-scan-bridge.cjs --origin https://your-cortexa-address
node bridge/cortexa-scan-bridge.cjs pair        # shows a fresh pairing code and opens the pairing page
node bridge/cortexa-scan-bridge.cjs configure --origin https://your-cortexa-address --escl http://192.168.1.50/eSCL
npm --prefix bridge run build                   # one self-contained program in bridge/out/
```

The options below can also be set with environment variables.

- `CSB_ORIGINS`: the exact web addresses allowed to use the bridge. No wildcards. `CSB_DEV=1` allows any localhost address for testing.
- `CSB_ESCL`: comma separated eSCL scanner addresses, for example `http://192.168.1.50/eSCL`.
- `CSB_PORT` (default 47631; the page also tries the next four), `CSB_TOKEN_HOURS` (default 8), `CSB_SANE=0`, `CSB_WIA=0`.
- Scanners added from the Scan screen are saved in `config.json` automatically.
- Settings can also live in a `config.json` in the bridge's settings folder.

The bridge prints a six digit pairing code. The same code is at `http://127.0.0.1:47631/pair`, which only shows it when the person opens it themselves.

## Protocol (version 1)

| Request | Needs token | Purpose |
|---|---|---|
| GET /v1/health | no | Is the bridge here. Name, version, protocol, instance id. |
| POST /v1/pair | no | Exchange the pairing code for a token tied to the site's origin. |
| DELETE /v1/pair | yes | Disconnect. Revokes the token and wipes that person's scans. |
| GET /v1/devices | yes | List scanners from every backend. |
| POST /v1/devices/escl | yes | Add a network scanner or printer by address. The bridge checks the address is on this computer or the local network and that it answers as a scanner, then remembers it in `config.json`. |
| GET /v1/devices/{id}/capabilities | yes | Paper sources, two-sided, colour modes, resolutions. |
| POST /v1/jobs | yes | Start a scan: device, source, colour, dpi, duplex. |
| GET /v1/jobs/{id} | yes | State and the list of pages ready. |
| GET /v1/jobs/{id}/pages/{n} | yes | One page. Deleted from the bridge as soon as it is sent. |
| DELETE /v1/jobs/{id} | yes | Cancel and wipe. |

Scans always cover the whole glass or sheet. The bridge never crops or straightens. The browser keeps the original and the person crops by hand in the editor.

## Security design

- Listens on 127.0.0.1 only. Host header must match, which stops DNS rebinding.
- A site must be on the exact origin allowlist. Anything else gets no CORS permission.
- Pairing: six digit code, single use, five minutes, five wrong tries lock it for a minute. The code is shown only on the computer itself.
- Tokens are random, kept as hashes, expire (8 hours by default), are tied to one origin, and can be revoked.
- Network scanners can only be added if the address is this computer or the local network. Internet addresses are refused, and names are resolved first, so the bridge cannot be used to reach outside.
- Every setting is checked against what the scanner reported. Scanner programs get arguments as a list, never through a shell.
- Pages live in memory (temporary files for SANE and WIA are in a private folder and deleted at once). A page is handed over once. Idle jobs are wiped after ten minutes.
- No document content is logged. The log has events only.
- One person's scan cannot be read or cancelled by another person's connection.

## Browser permission

Chrome now asks before a public website may reach a program on the person's own computer (Local Network Access). The page therefore does not probe on load. It asks first, on a button press, explains what the browser will ask, and shows how to fix a block. The bridge needs no special setup for this.

## What was verified here

- 24 bridge tests (`npm run test:bridge`), including real scans through SANE's virtual scanner (flatbed and a multi-page feeder) and a mock eSCL scanner (flatbed, feeder, two-sided, busy, empty feeder, cancel).
- 16 browser checks (`tests/scan-e2e/04_bridge_end_to_end.py`): not found, pairing, wrong code, scanner list, capability limits, feeder scan, glass scan, SANE scan, resume after reload, disconnect, a site that is not allowed.
- 20 browser checks (`tests/scan-e2e/06_device_aware_and_add_scanner.py`): a desktop never opens the camera and has no camera button, a phone and an iPad-style tablet lead with the camera and show no scanner wording, a webcam is available on desktop only on request, and a network scanner is added by address from the page (an internet address and a wrong address are refused with plain reasons) and then scans.
- 4 browser checks (`tests/scan-e2e/05_public_https_local_network_permission.py`): an https page treated as a public site asks first, then, with the permission granted, reaches the bridge, pairs and scans.
- The packaged single-file program (no Node installed): `bridge/test/packaged-smoke.cjs`, 8 checks (version, start, the pair command, pairing, add a scanner, glass and feeder scans byte for byte, settings remembered).
- The Linux installer in a throwaway home directory, both with and without systemd (the systemd calls were checked with a stand-in).
- All earlier Scan browser suites still pass.

## Not verified

- Windows (WIA backend, PowerShell, SmartScreen), macOS, and any real scanner or MFP. WIA property numbers must be checked on real devices.
- Safari and Firefox. Safari has historically blocked a secure page from calling `http://127.0.0.1`. If it still does, the bridge needs an HTTPS option with a certificate trusted on that computer.
- What the permission prompt looks like to real users in Chrome and Edge, and the enterprise policy that can pre-allow it.
- Finding network scanners automatically (mDNS). Today the person adds the address once.
- Signing and notarisation, a tray icon for pairing and status, automatic updates.
- A privacy and Data Protection Act review of the design.

## Next steps, in order

1. Run the bridge against a real network scanner and a real Windows USB scanner.
2. Automatic discovery of network scanners (mDNS `_uscan._tcp`).
3. Safari and Firefox check, and an HTTPS option if needed.
4. Signing certificates and macOS notarisation, then a trial rollout to a few computers.
5. Tray icon with the pairing code and a connection list, and automatic updates.
