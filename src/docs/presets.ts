/* Starting wording for the sector documents. Everything here is a suggestion that the person issuing the document edits;
   none of it is legal, academic or clinical advice, and an organisation should have its own wording reviewed. */
import type { DocKind } from './model';
export interface Preset { facts: string[]; subject?: string; body?: string[]; gradingKey?: string; certTitle?: string }
export const PRESETS: Partial<Record<DocKind, Preset>> = {
  offer_letter: {
    facts: ['Position', 'Department', 'Reporting to', 'Start date', 'Monthly gross pay', 'Probation', 'Place of work'],
    subject: 'Offer of appointment',
    body: ['Dear Sir or Madam,', 'Following your application and interviews, we are pleased to offer you the post described below on the terms set out in this letter.', 'Please sign and return a copy by the date shown to confirm that you accept. The offer is subject to satisfactory references and to the organisation’s policies as they apply from time to time.', 'We look forward to working with you.'],
  },
  certificate: { facts: [], certTitle: 'has successfully completed the programme' },
  transcript: { facts: ['Programme', 'Matriculation or student no.', 'Period covered'], gradingKey: 'A 70-100 (5.0), B 60-69 (4.0), C 50-59 (3.0), D 45-49 (2.0), E 40-44 (1.0), F 0-39 (0.0). Replace with your institution’s scale.' },
  medical_certificate: {
    facts: ['Age', 'Examined on', 'Advised rest or restriction'],
    subject: 'Medical certificate',
    body: ['I certify that I have examined the patient named above and that, in my opinion, the patient is unfit for work or study for the period stated.', 'This certificate is issued at the patient’s request. No diagnosis is stated unless the patient has agreed to its inclusion.'],
  },
  referral_letter: {
    facts: ['Age', 'Referred to', 'Urgency'],
    subject: 'Referral for review',
    body: ['Dear Colleague,', 'Thank you for seeing this patient. The presenting problem, relevant findings and current treatment are summarised below.', 'Please advise on further management.'],
  },
};
