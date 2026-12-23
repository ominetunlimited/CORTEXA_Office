# CORTEXA Stage 11B-2 Report: sector documents

## Implementation summary
Five new kinds of document, each fully editable: offer letter, certificate, academic transcript, medical certificate and referral letter. They sit beside the 13 finance documents, use the same issuing register, languages and letterhead, and each kind of document is protected by its own class of permission.

## Architecture changes
- Documents now belong to a class: finance, people, academic, clinical. The database decides who may issue and who may read each class (`private.can_issue_class`, `private.can_view_class`). Finance staff do not see offer letters, transcripts or clinical documents merely because they can see invoices.
- Two new template families: letter (5 designs: classic, colour band, letterhead, minimal, ruled grid) and certificate (5 designs: double border, corner brackets, side band, seal, minimal). Certificates print landscape A5; everything else stays portrait A5.
- New content blocks in the renderer: key particulars table, transcript table with credit-weighted GPA per term and cumulative, certificate with up to three signatories and an optional round seal.
- Starting wording lives in `src/docs/presets.ts`; it is English only and always editable.

## Who can do what (enforced in the database)
| Class | Documents | Issue and void | Read the register |
| --- | --- | --- | --- |
| Finance | the 13 finance documents | `finance.manage` | `finance.view` |
| People | offer letter | `hr.manage` | `hr.view` |
| Education and records | certificate, transcript | `registry.manage` or `org.manage` | same |
| Clinical | medical certificate, referral letter | `documents.sign` | same |

Clinical documents keep **no** patient name or details on the server. The register holds the number, date, issuer and PDF fingerprint only; the audit entry carries no patient details and a clinical void reason is not copied into the audit log. Because nothing is stored, "Download again" is not offered for clinical entries. The PDF the clinician saves is the record.

## Database changes
Migration `20261231090000_issued_sector_documents.sql` (applied live as `issued_sector_documents`): widened kind list, `kind_class`, `can_issue_class`, `can_view_class`, replacement `issue_document`, `record_issued_pdf`, `void_issued_document`, and a class-based read policy.

## Where to find it
Documents screen, new tab "Issue documents". Finance documents remain under Finance, Issue documents.

## Customisation
Every document: design, accent colour, language, particulars (rename, add, remove rows), full body text, signatory, organisation logo and details. Certificates: opening line, achievement, detail, seal text, up to three signatories. Transcripts: any number of terms and courses, any grade-point scale, grading key and notes.

## Tests
- `npm run test:db`: 1166 passed, 0 failed (21 new: class permissions both ways, isolation between classes, clinical data minimisation, audit contents, voiding and number reuse).
- `npm run test:platform`: 41 passed (new: GPA, validation, class mapping, landscape certificate, long transcript, every design rendered for every compatible kind, every kind in every language).
- `tests/e2e-sector-documents.cjs`: 14 passed on the demo build. `tests/e2e-issue-documents.cjs`: 18 passed.
- Rendered samples were inspected by eye (certificate, transcript, offer letter).
- Supabase security advisors re-run after the migration: only the expected warnings for permission-checked RPCs. Leaked-password protection is still off in Supabase Auth (a dashboard setting for you).

## Not verified
- The backend path (issuing against the real database from the screen) is covered by database tests but has not been exercised in a browser on production, which is still in demo mode.
- No printing on real A5 paper, and no review by a registrar, HR practitioner or clinician. The starting wording, grading scale and particulars are suggestions, not professional advice.
- The medical certificate and referral letter are templates for a licensed clinician. CORTEXA does not make clinical judgements and these documents carry no clinical validation.
- Clinical access uses the signing authority (`documents.sign`). A clinician who is not an executive or owner cannot issue yet. A dedicated clinical permission needs a role design decision.
- There is no electronic signature or QR verification yet; certificates carry a printed signature line.

## Things that deserve later attention
- **Hausa, Yoruba and Igbo** document wording (labels, months, number in words, currency names). Deferred at the owner's request; needs native-speaker authorship and review, not machine translation.
- Arabic, Chinese, Hindi (fonts and text shaping).
- Non-English starting wording for the sector presets.
- A dedicated clinical permission and role.
- Certificate verification (QR or number lookup), bulk certificate issue from a list of names, transcript import from a grades sheet.

## Next stage
11C: electronic signature stamp, emailing the PDF to the client, pdf.js preview for Android, print calibration sheet.
