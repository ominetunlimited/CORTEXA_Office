# CORTEXA Stage 11B Report: issuing register, letterhead, document languages

## Implementation summary
Issued documents now get permanent numbers from the server, the organisation's letterhead is stored once for everyone, and documents print in the language chosen at registration, with the correct currency symbol.

## Architecture changes
- Numbers come from an atomic per-organisation, per-kind, per-year counter in the database. The browser no longer invents them in backend mode.
- The PDF is still built on the device. The sequence is: issue (number allocated) then build then SHA-256 then record. The same unchanged document reuses its number, so pressing Download twice does not burn a second number.
- Printed wording lives in `src/docs/i18n.ts`; number-in-words in `src/docs/words.ts`; country to currency and language defaults in `src/lib/locale.ts`.

## Database changes
Migration `20261230090000_issued_documents.sql` (applied live as `issued_documents`): `issue_counters`, `issued_documents`, `org_letterhead`; RPCs `issue_document`, `record_issued_pdf`, `void_issued_document`, `save_letterhead`, `set_org_language`; guard trigger that blocks editing figures, deleting, or replacing a recorded hash. Numbers have the form `PREFIX/KINDCODE/YEAR/0001`.

## Features implemented
- Language chosen at registration (default from country), stored on the organisation, changeable in Workspace settings (backend mode), overridable per document.
- Printed languages: English, French, Spanish, Portuguese, German, Swahili. Number in words: English, French, Spanish, Portuguese. Languages without tested words simply omit the "In words" line.
- Currency now derives from the country at registration (it was USD for everyone). Symbols for about 25 currencies; others print the three-letter code.
- Money format follows the language (`₦12,500.50` in English, `12 500,50 ₦` in French).
- Letterhead (bank lines, tax, terms, signer, colour, design) saved for the organisation; the register list with Download again and Void with a reason.

## Preserved
All 11A designs and the demo-mode flow (local suggested number, local defaults).

## Tests
- `npm run test:db`: 1145 passed, 0 failed (31 new for the register, including 12 concurrent issues).
- `npm run test:platform`: 36 passed (new: words, money formats, label completeness for every language and kind, every kind rendered in every language).
- `tests/e2e-issue-documents.cjs` on the demo build: 18 passed (French amount and words, French PDF downloads).
- A French receipt was rendered and inspected by eye.

## Not verified
- The backend path of the screen (issue, record, register list, void, letterhead save) is type-checked and the RPCs are tested in the database suite, but it has not been run in a browser against the real backend, because production is still in demo mode.
- Headless Chromium cannot assert non-ASCII download file names, so the French file name was not asserted by the test.
- No printing on a real A5 printer and no accountant review yet.

## Outstanding / next (11C)
Hausa, Yoruba and Igbo are deferred to a later update at the owner's request; they need native-speaker authorship and review. Electronic signature stamp, emailing the PDF to the client (needs attachment support in the mailer and a new Edge Function), pdf.js preview for Android, a print calibration sheet. Arabic, Chinese and Hindi need extra fonts and text shaping and are not planned yet.
