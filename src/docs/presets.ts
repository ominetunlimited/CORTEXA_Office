/* Starting wording for the sector documents. Everything here is a suggestion that the person issuing the document edits;
   none of it is legal, academic or clinical advice, and an organisation should have its own wording reviewed. */
import type { DocKind } from './model';
export interface Preset { signoffs?: string[]; facts: string[]; subject?: string; body?: string[]; gradingKey?: string; certTitle?: string }
export const PRESETS: Partial<Record<DocKind, Preset>> = {
  offer_letter: {
    facts: ['Position', 'Department', 'Reporting to', 'Start date', 'Monthly gross pay', 'Probation', 'Place of work'],
    subject: 'Offer of appointment',
    body: ['Dear Sir or Madam,', 'Following your application and interviews, we are pleased to offer you the post described below on the terms set out in this letter.', 'Please sign and return a copy by the date shown to confirm that you accept. The offer is subject to satisfactory references and to the organisation’s policies as they apply from time to time.', 'We look forward to working with you.'],
  },
  payslip: { facts: ['Employee no.', 'Position', 'Department', 'Pay period', 'Bank and account (last four digits)'], subject: 'Payslip', body: [] },
  leave_form: {
    facts: ['Employee no.', 'Position', 'Type of leave', 'First day of leave', 'Last day of leave', 'Days requested', 'Date of return', 'Contact while away'],
    subject: 'Application for leave', signoffs: ['Employee', 'Line manager', 'Human resources', 'Approved by'],
    body: ['I wish to apply for leave for the period stated above. I will hand over my duties as agreed with my line manager.'],
  },
  employment_letter: {
    facts: ['Position', 'Department', 'Date of appointment', 'Employment status'],
    subject: 'Confirmation of employment',
    body: ['To whom it may concern,', 'This is to confirm that the person named above is employed by this organisation in the position stated.', 'This letter is issued at the employee’s request and for the purpose stated by them. It is not a guarantee of future employment.'],
  },
  admission_letter: {
    facts: ['Programme', 'Level or year of entry', 'Session or intake', 'Mode of study', 'Date to accept by', 'Fees for the first term'],
    subject: 'Offer of admission',
    body: ['Dear Candidate,', 'We are pleased to inform you that you have been offered a place on the programme stated below, subject to the conditions in this letter.', 'Please confirm your acceptance by the date shown and complete registration as instructed. The offer lapses if it is not accepted in time or if the documents you submitted are found to be inaccurate.'],
  },
  honour_certificate: { facts: [], certTitle: 'is hereby honoured in recognition of outstanding service and distinguished conduct' },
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
  invitation: {
    facts: ['Event / Occasion', 'Date & Day', 'Time', 'Venue / Link', 'Dress code', 'RSVP contact & deadline'],
    subject: 'Formal invitation',
    body: ['Dear Sir / Madam,', 'We have the honour to invite you to the occasion detailed above.', 'Your presence and contributions will be greatly valued. Please confirm your attendance by the RSVP date indicated above.'],
  },
  memo: {
    facts: ['Department / Unit', 'Through', 'Classification', 'Action required'],
    subject: 'Official memorandum',
    body: ['This memorandum brings to your attention the matter outlined above for your information and necessary action.', 'Kindly revert with your comments or confirmation on or before the stated deadline.'],
  },
  circular: {
    facts: ['Distribution', 'Effective date', 'Supersedes', 'Responsible office'],
    subject: 'Official circular notice',
    body: ['All heads of department, units and staff are hereby informed of the directive set out above.', 'Please ensure prompt compliance and circulate this notice to all concerned personnel.'],
  },
  meeting_notice: {
    facts: ['Meeting body', 'Date', 'Time', 'Venue / Video link', 'Agenda items'],
    subject: 'Notice of meeting',
    body: ['Notice is hereby given that a meeting of the body stated above will hold at the date, time and venue indicated.', 'Kindly review the agenda items in advance and notify the Secretariat if you are unable to attend.'],
  },
  press_release: {
    facts: ['Release timing', 'Media contact', 'Phone / Email', 'Dateline'],
    subject: 'For immediate release',
    body: ['Today, the organisation announced the milestone detailed below.', 'Further background information and media enquiries may be directed to the Communications Office listed above.'],
  },
  board_resolution: {
    facts: ['Meeting reference', 'Date adopted', 'Proposed by', 'Seconded by', 'Vote / Quorum'],
    subject: 'Certified extract of resolution',
    body: ['At a duly convened meeting with a quorum present, it was resolved as follows:', '[State the operative resolution clearly here.]', 'Certified a true extract from the approved minutes.'],
  },
  tender_notice: {
    facts: ['Lot / Package', 'Submission deadline', 'Opening venue', 'Bid validity', 'Enquiry email'],
    subject: 'Invitation to tender / request for proposal',
    body: ['Suitably qualified firms and suppliers are invited to submit sealed proposals for the requirement described above.', 'Submissions received after the closing date and time will not be opened.'],
  },
  contract_award: {
    facts: ['Tender reference', 'Contract sum', 'Completion period', 'Performance bond', 'Acceptance deadline'],
    subject: 'Notification of contract award',
    body: ['Following evaluation of your submission, we are pleased to notify you of the award of the above contract.', 'Please confirm acceptance in writing and submit the required compliance documents within the specified period.'],
  },
  nda: {
    facts: ['Purpose', 'Effective date', 'Duration', 'Governing jurisdiction'],
    subject: 'Non-disclosure & confidentiality undertaking',
    signoffs: ['For our organisation', 'For the counterparty', 'Witness'],
    body: ['The receiving party undertakes to keep strictly confidential all non-public information disclosed for the purpose stated above and to use it solely for that purpose.'],
  },
  clearance_letter: {
    facts: ['ID / Staff / File no.', 'Department / Unit', 'Effective date', 'Items verified'],
    subject: 'Clearance confirmation',
    signoffs: ['Department head', 'Stores / Assets', 'Finance / Bursary', 'Final clearance'],
    body: ['This confirms that the person named above has settled all outstanding obligations and handed over institutional assets under their custody.'],
  },
  reference_letter: {
    facts: ['Relationship / Capacity', 'Period known', 'Position / Role held'],
    subject: 'Letter of recommendation',
    body: ['To whom it may concern,', 'I write to recommend the individual named above based on our direct working relationship during the period indicated.', 'They consistently demonstrated integrity, diligence and professionalism, and I commend them to you without hesitation.'],
  },
  quality_form: {
    facts: ['Batch / PO no.', 'Inspection date', 'Inspector', 'Result (Pass / Hold / Reject)', 'Corrective action'],
    subject: 'Quality & goods inspection record',
    signoffs: ['Inspected by', 'Quality assurance', 'Receiving officer'],
    body: ['Summary of physical condition, quantity verification and specification compliance observed during inspection.'],
  },
  discharge_summary: {
    facts: ['Hospital / File no.', 'Date admitted', 'Date discharged', 'Attending clinician', 'Follow-up date'],
    subject: 'Clinical discharge summary',
    body: ['Summary of presenting condition, key interventions, discharge medications and follow-up instructions. For a licensed clinician to complete and verify.'],
  },
};
