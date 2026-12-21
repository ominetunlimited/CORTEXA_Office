# Stage 11A report: issued documents (A5 PDF templates)

Date: Monday 21 December 2026. Branch `stage-11a-issued-documents`.

## Implementation summary
Finance has a new tab, **Issue documents**. A finance officer chooses a document type, fills a short form, previews it and downloads an A5 PDF or files a copy in Documents. Thirteen document types, twenty designs.

Document types: invoice, proforma invoice, quotation, receipt, donation receipt, fee receipt, credit note, delivery note, purchase order, payment voucher, statement of account, payment reminder, acknowledgement of receipt.

Twenty designs: ten for the invoice family and ten for the receipt family. They differ in header (classic, colour band, centred letterhead, split with large number, side stripe, boxed), table (ruled, filled head, full grid, banded rows, plain), totals (plain, boxed, solid band), footer, density, highlighted "amount received" panel, PAID mark and signature frame. One engine draws all of them, so each handles long tables (continued pages), any currency and any alphabet. The person can override the accent colour; a pale colour is darkened automatically wherever it is used as text.

## Architecture changes
- `src/docs/model.ts`: pure model, whole-minor-unit money, discount, inclusive or exclusive tax, amount in words (naira, kobo and ten other currencies), validation.
- `src/docs/templates.ts`: the catalogue. `src/docs/render.ts`: the A5 renderer. `src/docs/fontfiles.ts`, `browser.ts`: light browser side (font loading, logo, remembered defaults).
- Libraries added: `pdf-lib` and `@pdf-lib/fontkit` (both MIT). They load only when a document is generated, as a separate 1.1 MB chunk that the service worker then keeps.
- Fonts: Inter 400 and 600 in three subsets (latin, latin-ext, vietnamese), about 170 KB, in `public/fonts/pdf/` (SIL OFL, licence already in `public/fonts/`). Standard PDF fonts cannot print the naira sign or Yoruba and Igbo letters, which is why fonts are embedded.
- `vercel.json`: `frame-src 'self' blob:` so the preview can show in the page.
- No database change, no new server surface. Filing a copy uses the existing document register, so it is numbered, permissioned and audited as before.

## Files
Created: `src/docs/*` (5 files), `src/components/IssueDocuments.tsx`, `public/fonts/pdf/*` (6), `tests/unit/docs.test.mts`, `tests/docs-fixtures.mts`, `tests/e2e-issue-documents.cjs`. Modified: `src/views/Finance.tsx`, `vercel.json`, `package.json`.

## Tests
- `npm run test:platform`: 32 pass (12 new). They cover money parsing and formatting, totals with discount and both tax modes, amount in words, validation messages, template uniqueness (20 designs that all look different), glyph coverage for the naira sign and Yoruba, Igbo and Vietnamese letters, every one of 20 designs times 13 document types rendering a valid A5 PDF, a 60-line invoice paginating, a broken logo falling back to the monogram.
- `tests/e2e-issue-documents.cjs` on the demo build: 15 pass (tab, type and design pickers, validation, totals and words, real download is an A5 PDF, filing appears in Documents, no sideways scrolling at 360 px).
- Visual check: rendered pages inspected as images for header, table, totals, statement, letter and long-invoice pages. Two layout faults found that way (column collision for large amounts, long titles overlapping the organisation name) and fixed.

## Honest limits
- The suggested document number is not a server sequence. Two people could suggest the same number. Issued invoices need an atomic per-organisation, per-year register in the database. That is Stage 11B.
- The live preview uses the browser's own PDF viewer. Android Chrome has none, so phones show a note and rely on Download. Not verified in a real desktop Chrome, Edge, Safari or Firefox yet; headless Chromium was used.
- Tax is never assumed. The officer types the rate and name. Defaults (bank details, terms, signer, design, accent) are remembered in the browser only, per organisation, not on the server.
- Uploaded logos work if they are PNG or JPEG. Other formats fall back to the monogram.
- The signature is a printed line for a person to sign. Electronic signature workflows are not built.
- Fonts are fetched the first time a document is made. Generating offline for the first time before they were cached will fail with a clear message.
- Designs are judged by me on rendered images, not yet by an accountant or printer. Real printing on an A5 office printer is untested.

## Next
11B: server-side issuing register (atomic numbers, who issued what, void and reissue, link to client and payments, audit), organisation letterhead settings (logo, bank details, tax registration stored on the server), then email or share of the PDF to the client.
