# Stage 11C report: paper sizes, branding, more documents, e-signature stamp, email, preview, print check

Prepared Saturday 26 December 2026. Branch `stage-11c-documents-branding`. Migration `20270101090000_more_documents_branding_esign.sql` is applied to the live project. Edge Function `send-issued-document` is deployed (version 1).

## 1. Implementation summary
- **Paper rule.** Receipts (receipt, donation receipt, fee receipt) are A5 portrait. Every other document is A4 portrait. Certificates are A4 landscape. Layouts are drawn on a logical page and scaled onto the paper, so the existing designs were not rewritten.
- **Branding.** A new "Documents" tab in the Admin Console sets a watermark (none, logo, monogram, diagonal word, repeated word), its strength (3 to 25 per cent), a footer line and a preferred design for each kind of document. It applies to every document. A person can switch the watermark off for a single document.
- **Five new documents.** Payslip (earnings and deductions side by side, gross, deductions and net worked out, net in words), leave form (with editable approval lines), employment letter, admission letter, honour certificate (certificate family, A4 landscape). Each has presets, labels in all six document languages and a number code (PSL, LVE, EMP, ADM, HON).
- **Electronic signature stamp.** People with signing authority tick "Add my electronic signature stamp". The PDF carries "Signed electronically", the signer's name and title, the date and a fingerprint (SHA-256 of the document content, first 12 characters shown) and, optionally, the signer's saved signature drawing. The database records who signed and when, once, and audits it.
- **Email to the client.** An "Email to client" button sends the issued PDF as an attachment through the Edge Function, using the organisation's Mailgun or SMTP settings. The database decides who may send, counts sends (30 an hour per person per organisation) and audits each one by the recipient's domain only.
- **Preview on Android and other devices that cannot show PDFs in the page.** A lazy-loaded pdf.js canvas preview (button "Preview document").
- **Print check sheet.** A one-page A4 or A5 sheet with a 100 mm ruler, a 50 mm square and a 10 mm margin frame, to be printed at actual size and measured.

## 2. Architecture changes
- `src/docs/model.ts`: `paperFor`, `Watermark`, `ESign`, `PayItem`, `payslipTotals`, five new kinds.
- `src/docs/render.ts`: logical page scaling (`addPage`, scale transform pushed on each page and popped after the footer), `watermark()`, `payslip()`, `signoffsBlock()`, `esignStamp()`, footer note.
- `src/docs/branding.ts` loads and saves branding (database in backend mode, this browser only in demo mode).
- `src/docs/calibration.ts` makes the check sheet.
- `supabase/functions/_shared/notify.ts` and `smtp.ts`: attachment support (Mailgun multipart, SMTP attachments).

## 3. Database changes
`20270101090000_more_documents_branding_esign.sql`:
- kind check, `kind_code`, `kind_class` and `issue_document` extended. A payslip keeps no snapshot and no amounts on the server (total forced to 0, snapshot `{}`).
- `org_doc_branding` (read by any active member, written only through `save_doc_branding`, which needs `org.manage`).
- `user_signatures` (a person reads and writes only their own, PNG under 150 KB).
- `issued_documents.esigned_by`, `esigned_at`, `esign_fingerprint`; `record_esignature` needs `documents.sign` and the right to issue that class, works once per document, refuses void documents.
- `authorise_issued_email`, `record_issued_email`: permission, rate limit, audit. Clinical documents cannot be emailed.

## 4. Files
Created: `src/docs/branding.ts`, `src/docs/calibration.ts`, `src/components/{DocBrandingSection,SignaturePad,PdfPages}.tsx`, `supabase/functions/send-issued-document/index.ts`, `supabase/migrations/20270101090000_more_documents_branding_esign.sql`, `tests/e2e-stage11c.cjs`.
Modified: `src/docs/{model,render,presets,templates,i18n,browser}.ts`, `src/components/{IssueDocuments,IssuedRegister}.tsx`, `src/views/Admin.tsx`, `src/lib/identity.ts`, the two shared mail modules, `tests/{docs-fixtures.mts,unit/docs.test.mts,unit/fcm.test.mts,e2e-sector-documents.cjs}`, `scripts/test-db.mjs`, `package.json` (pdfjs-dist 4.10.38).

## 5. Preserved
Issuing register and numbering, letterhead, six languages, the 13 finance documents and 20 designs, sector documents and their class permissions, clinical data minimisation (nothing about the patient is stored), the Documents screen tabs.

## 6. Security considerations
- Permissions are enforced in the database, not the screen: branding (`org.manage`), signing (`documents.sign`), emailing (class issue rights, rate limit), signatures (own row only).
- The stamp is an electronic signature stamp. It is **not** a certified or PKI digital signature. Where a regulator requires one, use an approved provider. The screen says so.
- Payslip amounts are never sent to the server. The register shows the number and employee name only, and says to keep the PDF.
- Audit entries for emailing hold the recipient's domain, not the address. Clinical documents cannot be emailed.
- The Edge Function checks the JWT, caps the PDF at 5 MB, checks the `%PDF` header and sends nothing to the database except the document id.
- Supabase security advisors rechecked: only the expected permission-checked RPC warnings (five new) and the existing leaked-password-protection setting, which is a dashboard switch for Omini.

## 7. Tests (this branch)
| Suite | Result |
| --- | --- |
| `npm run test:db` | 1193 passed, 0 failed (27 new for this stage) |
| `npm run test:platform` (includes the documents tests: paper size for every kind and template, watermark styles, payslip totals, all new kinds in six languages with stamp and watermark, Mailgun attachment) | 47 passed, 0 failed |
| Mailgun multipart attachment test | passed |
| `tests/e2e-issue-documents.cjs` | 18 passed |
| `tests/e2e-sector-documents.cjs` | 14 passed |
| `tests/e2e-stage11c.cjs` (branding, payslip with computed net, leave form, honour certificate with signature pad, admission letter, check sheet) | 12 passed |
| `tsc --noEmit`, `npm run build` | clean |
Visual checks: invoice, A5 receipt, A4 landscape certificate, transcript, payslip, leave form, honour certificate and the check sheet were rendered to PDF and inspected as images.

## 8. Not verified (stated plainly)
- No real email has been sent. Mailgun or SMTP secrets are not set, so live sending is untested. The function returns a clear "not set up" message until they are.
- The pdf.js preview has not been tried on a real Android phone.
- The check sheet has not been printed on a real printer.
- The backend path of issuing with e-signature has been tested in the database and in the browser against the demo build only. Production is still in demo mode.
- No accountant, registrar, HR practitioner or clinician has reviewed the wording of any document.
- The certificate with three signatories places the middle signatory under the seal (existing layout, not changed).

## 9. Outstanding and deferred
Hausa, Yoruba and Igbo wording (deferred by Omini; needs native-speaker authorship). Arabic, Chinese, Hindi. English-only presets for sector documents. A dedicated clinical permission. Certificate verification by QR or number lookup. Bulk certificate issue. Transcript import. Further documents (memo, discharge summary, delivery and quality forms). Digital signature with a certificate provider.

## 10. User-only actions
1. Merge the pull request.
2. Mailgun or SMTP secrets in Supabase (`MAILGUN_API_KEY`, `MAILGUN_DOMAIN`, `MAILGUN_FROM`, `MAILGUN_REGION`, or `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`) to switch emailing on.
3. Supabase, Authentication, Providers/Policies: switch on leaked password protection.
4. Print the A4 and A5 check sheets on your real printers, measure, and tell me the result. Print one receipt, one certificate and one payslip, and ask your accountant, registrar and HR officer to read them.

## 11. Next stage
Back to the suggested order in the Not-built register: prove what exists on real devices, the go-live gate (Mailgun, Auth settings), then search and the formal registry.
