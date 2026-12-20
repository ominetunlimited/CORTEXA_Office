# CORTEXA Scan: build status

Branch: feature/cortexa-scan. Phase 1 of the build prompt, in progress. Nothing here has been merged and no database change has been made.

## Device behaviour
Phones and tablets (touch, mobile browser, or iPad) lead with the camera and never show scanner options. Desktops lead with the scanner panel and never open the camera. A webcam is available on desktop only through "Use a webcam or document camera instead".

## Where it sits
- View: `src/views/Scan.tsx`, with `src/views/scan/CropEditor.tsx` and `CameraOverlay.tsx`. Lazy-loaded like the other screens.
- Engine (no DOM, unit-tested): `src/scan/` (`filters`, `geometry`, `sizes`, `pdf`, `quality`), with a browser pipeline (`pipeline.ts`) and a Web Worker (`worker.ts`).
- Route `scan`, sidebar item "Scan", and a Scan button on the Documents screen. Open to every signed-in user. Filing goes through the existing `addDocument`, so role, clearance, hashing and the audit trail are unchanged.

## Tests
- `npm run test:scan` runs the engine tests (Node 22).
- `tests/scan-e2e/` holds browser tests (Python, Playwright, Chromium). Run `make_images.py` first, then serve `dist` with `node server.cjs` on port 4300.

## Done and tried in Chromium (desktop and a 360 px touch phone profile with a fake camera)
Import, camera capture, batch, retake, manual crop (rectangle and straighten, magnifier), rotate, flip, fine angle, all ten filters, sizes, PDF and JPEG export, EXIF stripping, page reorder, duplicate, delete, filing to the vault.

## Not done yet
- Automatic network scanner discovery, signing and notarisation, and switching on the Scan Bridge CI workflow (`bridge/ci/scan-bridge.yml`), and hand testing of the bridge on Windows, Mac and real scanners. The bridge, its single-file build and per-person installers are in `bridge/`; see `docs/CORTEXA_SCAN_BRIDGE.md` and `docs/CORTEXA_SCAN_BRIDGE_ADMIN.md`.
- PDF import, HEIC and TIFF decoding in browsers that cannot read them, book and passport and ID modes, QR and barcode reading.
- Eraser, annotate, sign, redact, watermark, undo and redo, autosave drafts, split and merge.
- Print preview options beyond the system print dialog, searchable PDF, PDF/A, password protection, share links.
- OCR, field extraction, languages, and the registry, workflow and permission features of phases 3 and 4.
- Encrypted drafts, offline PWA behaviour for Scan, and the full 100-page performance test.

## Not tested
The bridge on Windows, Mac and real scanners (see the bridge document), real Android and iPhone devices (torch, focus, level guide, vertical sliders in Safari), real scanners and printers, Firefox and Safari, the Data Protection Act review.
