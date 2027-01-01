# CORTEXA Office: what is not yet built or done

Prepared Monday 21 December 2026 for Omini Nfawa. This updates the Master Coverage Report of 13 December with everything delivered since (Stages 8, 9, 10A to 10C, Scan, the Blueprint resolver steps, the Stage 2 close-out). Source of truth is `CORTEXA OFFICE.md`. Where a line says "built", it passes automated tests. "Verified on a real device or live service" is called out separately, because it is a stricter standard.

## A. Built since 13 December (so you can see what has moved)
- Notification delivery: queue, email and browser push senders, preferences, quiet hours, critical categories, failure queue, real-time inbox (Stage 8). Android phone push and server-side meeting and note reminders (10C).
- Offline: outbox for tasks and notes, encrypted offline copies of documents, offline policy, offline start from a sealed snapshot (9A, 9B).
- Blueprint resolver steps 1 and 2 (subsector overlays), Stage 2 close-out (contrast audit, switcher keyboard use).
- Native shell evaluation and proof-of-concept Windows and Android shells (10A), account deactivation, export and deletion (10B).
- Scan phase 1 (camera and import, crop, filters, PDF export, filing) and the Scan Bridge for desktop scanners.

## B. Built but not yet proven in the real world
1. A real email has never been sent: Mailgun not set up, no sending domain. Browser push was never confirmed with a real subscription.
2. Real Firebase delivery to a phone and tap-to-open (test in progress).
3. Cloud storage connectors (12 providers) have never run against a real provider account.
4. Editing in Word or WPS on a real device.
5. Offline behaviour on real devices (airplane-mode reload, document copies).
6. Scan Bridge on Windows, Mac and a real scanner; camera features (torch, focus) on real phones.
7. Windows shell on a real Windows device (Device check report outstanding).
8. Parallel registry numbering under real concurrency.
9. Every sector template: researched drafts, no practitioner review yet.

## C. Not built at all, by master phase

### Phase 2: security and platform foundation
- Versioned public API, OpenAPI description, rate limits, idempotency keys, request tracing.
- Staging environment separate from production.
- MFA verified end to end, session controls and remote revocation across devices.
- Backup and recovery procedure, incident-response document, security policy document, malware scanning of uploads, cross-tenant fuzz testing beyond the database tests.

### Phase 3: Institutional Blueprint Engine
- Layers beyond sector and subsector (global, country, department, user), a country layer.
- Multi-sector organisations (a university with a hospital).
- Upgrade preview and rollback for template changes.
- An administration screen for authoring new sectors.
- Legal Services as a sector, and the additional sectors in Section 10 of the master.

### Phase 4: core institutional workflows (gaps)
- Formal registry: dispatch register, acknowledgement, file indexes, physical record tracking.
- Retention scheduler and disposal; legal hold beyond a flag.
- Secretary Desk and Executive Desk extras: briefing packs, meeting briefs, executive instructions as records, escalations register, executive schedules, pending signatures.
- Reports beyond counts and plain text (charts, scheduled and exportable reports).
- Search box wired to server search; search covering correspondence, tasks, meetings, minutes and contacts.
- Human resources (recruitment, leave, appraisal, training) and procurement as modules.

### Phase 5: sector workspaces
The templates exist but about 29 recommended sector modules show as "planned". Examples: Education (Senate and Council, examinations, student affairs), Government (policy and programme tracking, inter-agency), Healthcare (medical committee, quality and incident review, equipment maintenance), Corporate (contracts, customers and suppliers), NGO (programmes, grants, donors, partners, MEAL, indicators, safeguarding, field reporting), Manufacturing (work orders, production planning, inventory, QA and QC, non-conformance, maintenance, supplier approval, engineering change control). Departmental templates for the 30 departments in Part 22.2 are not authored.

### Phase 6: Document Workspace and Craft engines
- WordCraft, GridCraft, PdfCraft, MailCraft: no evaluation, no integration, no Engine Registry, no licence record. There is no in-browser document editor of any kind.
- Document templates: 13 finance documents and 20 invoice and receipt designs (11A, merged). Issuing register with atomic server numbers, organisation letterhead, document language and currency from registration, six document languages (11B, merged). Offer letter, certificate, transcript, medical certificate and referral letter with 10 more designs, class-based permissions in the database (11B-2, merged). Stage 11C (PR #65, built, tests passing): receipts A5 and everything else A4 (certificates A4 landscape); watermark, footer line and preferred designs set in the Admin Console, Documents tab; payslip (amounts never stored on the server), leave form, employment letter, admission letter, honour certificate; electronic signature stamp (not a certified signature) with a personal signature image; emailing the PDF to the client (built and deployed, but no real email has been sent because Mailgun or SMTP secrets are not set); pdf.js preview for devices that cannot show PDFs inline (not tried on a real phone); A4 and A5 print check sheets (not printed on a real printer). Not built: Hausa, Yoruba and Igbo document wording (deferred by the owner, needs native-speaker authorship and review); Arabic, Chinese and Hindi (fonts and shaping); non-English starting wording for sector presets; a dedicated clinical permission and role; certificate verification by QR or number lookup; bulk certificate issue; transcript import from a grades sheet; further documents (memo, patient discharge summary, delivery and quality forms); certified digital signatures through a provider. Not reviewed by a registrar, HR practitioner, clinician or accountant.
- Electronic signature workflows.
- Microsoft 365 web, Google Docs web beyond the connector round trip, WPS web.

### Phase 7: Scan and OCR (remaining)
- OCR, searchable PDF, PDF/A, image to editable Word, field extraction, languages, OCR review.
- Automatic edge detection and perspective correction (manual crop exists), book, passport and ID modes, barcode and QR reading.
- Eraser, annotate, sign, redact, watermark, undo and redo, autosave drafts, split and merge, password-protected PDF, share links.
- Automatic network scanner discovery; Scan Bridge signing and notarisation; printer integration.
- Registry, workflow and permission features of scan phases 3 and 4.

### Phase 8: Connect (inter-organisation collaboration)
Everything. Organisation directory, partner invitations, guest access, shared workspaces, scoped comments and minutes, shared action tracker, version comparison, revocation. The MISEREOR to HipCity acceptance scenario cannot run.

### Phase 9: cross-platform apps (remaining)
- Android: internal testing track, Google Play account, signed release build, store listing; biometric unlock, native secure storage, camera and scanner plugins in the shell.
- iOS: nothing beyond the plan. Needs a Mac, an Apple Developer account and an iPhone. Push (APNs) and TestFlight follow. Nothing about iOS has been tested.
- Windows: signed installer, code-signing route (Azure Artifact Signing eligibility from Nigeria unverified, or a purchased certificate), auto-update, file associations, tray alerts. Windows direct installs cannot receive Windows push (needs Microsoft Store identity).
- Linux and macOS desktop builds.
- Device matrix test report (10G).

### Phase 10: notifications (remaining)
- SMS.
- Windows notifications, iOS push.
- Delivery tracking dashboards, newsletters and bulk email.
- Org-level toggles in Administration still client-only in places.

### Phase 11: Integration Hub and Developer Platform
Hub screens with connection status and logs, API keys, scoped tokens, webhooks with signing, sandbox, developer documentation. Integrations: Microsoft 365, Google Workspace, calendars, video meetings, e-signature, accounting, ERP, HR, CRM, SMS, payment gateways, student, hospital and manufacturing systems.

### Phase 12: Central administration and commercial
- Platform `/admin` environment (27 to 31 sections): none exist beyond the organisation-level Admin Console.
- Payments: no provider chosen, no checkout, no server-side payment verification, signed webhooks, invoices, receipts, renewals, refunds, discounts, tax handling.
- Real plan limits and prices (current limits are provisional, no prices exist).
- Automatic trial at registration (undecided).
- Free-plan advertising (project instructions): not built, and must never appear in sensitive workspaces.

### Phase 13: offline and synchronisation (remaining)
- Offline edits cover tasks and notes only. Offline drafts of documents, scans and other records, conflict resolution against the server, background sync.
- Offline OCR, per-role offline policy.

### Phase 14: globalisation and quality
- Language catalogue, translation infrastructure, locale-aware dates, numbers, currencies, right-to-left layout.
- Full accessibility audit (screen readers, keyboard-only use across every screen), contrast audit of modals, detail views and settings tabs, non-text contrast.
- Performance tests on low-end devices, load testing.
- Data Protection Act review.

### AI and automation (Part 13, project instructions Section 6)
No AI of any kind. Not built: office assistant, summarisation, drafting, report preparation, meeting assistance, intelligent search, permission-aware agents, human-confirmation layer, AI usage metering against plan limits.

### Governance and documentation still owed
- The Activity Coverage Matrix and module consolidation map (Part 27), the stated first step of that directive.
- Common workspace views (My Work, Team Work, Department Work, Shared Work and so on) as a consolidated set.
- Service boundary documentation, observability dashboards and alerts, event bus with dead-letter handling.

## D. Open decisions and user-only actions
- Mailgun domain and secrets; Supabase Auth settings (confirm email template cannot be edited on the free plan, custom SMTP choice).
- Real plan limits and prices; automatic trials; payment provider.
- Windows signing route; Google Play and Apple Developer accounts.
- Practitioner review of sector templates.
- Device Check reports from your Windows device.
- `STORAGE_ENCRYPTION_KEY` for cloud storage.

## E. Known defects and debts
- The create-task dialog may stay open after a successful save in some conditions (found while fixing mobile dialogs, to be checked).
- Client permission checks differ from the server in finance and assets (server is authoritative; some buttons show and are refused).
- Correspondence attachments are not on the server.
- Offline snapshot covers only the last organisation used.
- The original cause of the earlier production start-up error was never confirmed.
- The deployed `storage-connector` function is a one-folder copy that needs a command-line redeploy.
- Module on/off changes are not in the revision history.

## F. Suggested order from here
1. Finish proving what exists on real devices (Android push, reminders, Windows device check), because every later stage depends on the shells working.
2. Go-live gate items: Mailgun and Auth settings, so invitations and notification email are real.
3. Search wired up and the formal registry and retention (Phase 4 gaps), which are what an office will notice first.
4. Document templates and signatures, then OCR (these unlock daily office work).
5. Connect, then AI. AI waits until permissions are enforced in search and storage, which is now true, but it needs the document and search work first to be useful.
6. Admin Centre and payments last, when the product is worth paying for.
