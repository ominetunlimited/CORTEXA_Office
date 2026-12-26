import { IntegrationProvider, OfficeTemplate, Organisation, WordPageSetup, WorkbookPayload } from '../types/office';

export const DEFAULT_WORD_PAGE_SETUP: WordPageSetup = {
  paperSize: 'A4',
  orientation: 'portrait',
  margins: 'normal',
  headerText: 'CORTEXA Office · Official Institutional Document',
  footerText: 'Confidential — Internal Distribution',
  showPageNumbers: true,
  differentFirstPageHeader: false,
  watermark: '',
  columns: 1,
  fontFamily: 'Times New Roman',
  defaultFontSize: '11pt',
  defaultLineHeight: '1.5',
  pageBgColor: '#FFFFFF',
  rulerUnit: 'cm',
  showRuler: true,
  firstLineIndentMm: 0,
};

function todayLong(): string {
  return new Date().toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function makeWordPayload(html: string, pageSetup: Partial<WordPageSetup> = {}): string {
  return JSON.stringify({
    html,
    pageSetup: { ...DEFAULT_WORD_PAGE_SETUP, ...pageSetup },
    trackedChanges: [],
  });
}

function makeBudgetWorkbook(title: string, rows: string[][]): string {
  const cells: Record<string, string> = {};
  const styles: WorkbookPayload['sheets'][0]['styles'] = {};
  rows.forEach((row, rIdx) => {
    row.forEach((val, cIdx) => {
      const col = String.fromCharCode(65 + cIdx);
      const ref = `${col}${rIdx + 1}`;
      cells[ref] = val;
      if (rIdx === 0) {
        styles[ref] = { bold: true, bgColor: '#170F42', textColor: '#F4F1E8', align: cIdx >= 2 ? 'right' : 'left' };
      } else if (rIdx === rows.length - 1) {
        styles[ref] = { bold: true, bgColor: '#F4F1E8', textColor: '#170F42', border: true };
      }
    });
  });

  // Format currency columns
  for (let r = 2; r <= rows.length; r++) {
    styles[`C${r}`] = { ...(styles[`C${r}`] || {}), format: 'currency_usd', decimals: 2, align: 'right' };
    styles[`D${r}`] = { ...(styles[`D${r}`] || {}), format: 'currency_usd', decimals: 2, align: 'right' };
    styles[`E${r}`] = { ...(styles[`E${r}`] || {}), format: 'currency_usd', decimals: 2, align: 'right' };
    if (rows[0].length >= 6) {
      styles[`F${r}`] = { ...(styles[`F${r}`] || {}), format: 'percent', decimals: 1, align: 'right' };
    }
  }

  const payload: WorkbookPayload = {
    activeSheetId: 'sheet-1',
    namedRanges: {
      AllocatedTotal: `'${title}'!C${rows.length}`,
      SpentTotal: `'${title}'!D${rows.length}`,
    },
    sheets: [
      {
        id: 'sheet-1',
        name: title.slice(0, 28),
        cells,
        styles,
        colWidths: { 0: 110, 1: 230, 2: 140, 3: 140, 4: 140, 5: 115 },
        freezeRow: 1,
        freezeCol: 0,
        comments: {
          D2: 'Verify against Q1 ledger voucher before executive sign-off.',
        },
        conditionalRules: [
          {
            id: 'cr-over',
            range: `E2:E${rows.length - 1}`,
            operator: 'lt',
            value: '0',
            bgColor: '#FEE2E2',
            textColor: '#991B1B',
          },
        ],
        validations: [],
        charts: [
          {
            id: 'ch-budget',
            title: `${title}: Allocation vs Expenditure`,
            type: 'bar',
            labelCol: 1,
            valueCols: [2, 3],
            startRow: 2,
            endRow: Math.max(2, rows.length - 1),
          },
        ],
      },
      {
        id: 'sheet-2',
        name: 'Summary',
        cells: {
          A1: 'Executive Metric',
          B1: 'Value',
          A2: 'Total Allocated',
          B2: `='${title.slice(0, 28)}'!C${rows.length}`,
          A3: 'Total Committed / Spent',
          B3: `='${title.slice(0, 28)}'!D${rows.length}`,
          A4: 'Net Variance',
          B4: '=B2-B3',
          A5: 'Utilization Rate',
          B5: '=IFERROR(B3/B2,0)',
        },
        styles: {
          A1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8' },
          B1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8', align: 'right' },
          B2: { format: 'currency_usd', decimals: 2, align: 'right' },
          B3: { format: 'currency_usd', decimals: 2, align: 'right' },
          B4: { format: 'currency_usd', decimals: 2, align: 'right', bold: true },
          B5: { format: 'percent', decimals: 1, align: 'right', bold: true },
        },
        colWidths: { 0: 240, 1: 160 },
        freezeRow: 1,
        freezeCol: 0,
        comments: {},
        conditionalRules: [],
        validations: [],
        charts: [],
      },
    ],
  };

  return JSON.stringify(payload);
}

export const OFFICE_TEMPLATES: OfficeTemplate[] = [
  {
    id: 'tpl-official-letter',
    kind: 'word',
    category: 'Correspondence',
    title: 'Official Institutional Letter',
    description: 'Formal letterhead template with reference number, recipient block, subject line, and sign-off.',
    department: 'Administration & Secretariat',
    moduleLink: 'Correspondence',
    bodyFactory: (org: Organisation, userName: string) =>
      makeWordPayload(
        `<h1>${org.letterheadLine1 || org.name}</h1>
        <p>${org.letterheadLine2 || 'Office of the Secretariat · Official Correspondence'}</p>
        <hr />
        <p><strong>Ref:</strong> ${org.code}/ADM/2026/014 &nbsp;&nbsp;|&nbsp;&nbsp; <strong>Date:</strong> ${todayLong()}</p>
        <p>To: <em>Recipient Name &amp; Title</em><br />Organisation / Ministry<br />Address Line</p>
        <h2>Subject: Formal Notice Regarding Institutional Coordination</h2>
        <p>Dear Sir/Madam,</p>
        <p>Following the review conducted by our operations and compliance departments, we write to formally communicate the approved schedule and documentation requirements for the upcoming review cycle.</p>
        <p>Kindly confirm receipt of this correspondence and submit any supporting schedules through the official CORTEXA portal no later than fourteen (14) working days from the date of this letter.</p>
        <table>
          <thead><tr><th>Deliverable</th><th>Responsible Unit</th><th>Due Date</th></tr></thead>
          <tbody>
            <tr><td>Consolidated Work Plan</td><td>Planning &amp; M&amp;E</td><td>15 January 2027</td></tr>
            <tr><td>Verified Budget Schedule</td><td>Finance &amp; Accounts</td><td>22 January 2027</td></tr>
          </tbody>
        </table>
        <p>Please accept the assurances of our highest consideration.</p>
        <p><strong>${userName}</strong><br />${org.name}</p>`,
        { headerText: `${org.name} · Official Correspondence` },
      ),
  },
  {
    id: 'tpl-internal-memo',
    kind: 'word',
    category: 'Internal Governance',
    title: 'Internal Memorandum',
    description: 'Structured internal memo for cross-department directives and operational updates.',
    department: 'Executive Office',
    moduleLink: 'Executive Desk',
    bodyFactory: (org: Organisation, userName: string) =>
      makeWordPayload(
        `<h1>Internal Memorandum</h1>
        <table>
          <tbody>
            <tr><td><strong>To:</strong></td><td>All Heads of Department</td><td><strong>Date:</strong></td><td>${todayLong()}</td></tr>
            <tr><td><strong>From:</strong></td><td>${userName}</td><td><strong>Ref:</strong></td><td>${org.code}/MEMO/2026/04</td></tr>
            <tr><td><strong>Subject:</strong></td><td colspan="3">Transition to Unified Native Document Lifecycle Workflows</td></tr>
          </tbody>
        </table>
        <h2>1. Purpose</h2>
        <p>This memorandum outlines the operational procedure for preparing, reviewing, approving, and archiving institutional records inside CORTEXA Office.</p>
        <h2>2. Required Action</h2>
        <ol>
          <li>Draft official correspondence, board papers, and policies directly in CORTEXA Word.</li>
          <li>Maintain departmental budgets and procurement schedules in CORTEXA Sheet using approved templates.</li>
          <li>Route completed documents through Internal Review and Approval prior to PDF finalisation and archival.</li>
        </ol>
        <h2>3. Compliance Timeline</h2>
        <p>All active departments are expected to transition ongoing templates before the end of the current quarter.</p>`,
        { headerText: `${org.name} · Internal Memorandum`, watermark: 'INTERNAL' },
      ),
  },
  {
    id: 'tpl-meeting-minutes',
    kind: 'word',
    category: 'Meetings',
    title: 'Executive Meeting Minutes',
    description: 'Attendance register, agenda items, resolutions, and assigned action table.',
    department: 'Administration & Secretariat',
    moduleLink: 'Meetings',
    bodyFactory: (org: Organisation, userName: string) =>
      makeWordPayload(
        `<h1>Minutes of the Executive Management Meeting</h1>
        <p><strong>Organisation:</strong> ${org.name} · <strong>Date:</strong> ${todayLong()} · <strong>Recorded by:</strong> ${userName}</p>
        <h2>1. Attendance</h2>
        <ul>
          <li>Chair — Executive Director</li>
          <li>Secretary — Office of the Secretariat</li>
          <li>Head of Finance &amp; Accounts</li>
          <li>Head of Operations &amp; ICT</li>
        </ul>
        <h2>2. Key Resolutions</h2>
        <p>The committee reviewed quarterly budget execution, approved the updated procurement schedule, and mandated electronic retention of all finalized correspondence PDFs.</p>
        <h2>3. Action Tracker</h2>
        <table>
          <thead><tr><th>#</th><th>Action Item</th><th>Owner</th><th>Target Date</th><th>Status</th></tr></thead>
          <tbody>
            <tr><td>1</td><td>Submit reconciled departmental expenditure sheet</td><td>Finance</td><td>12 Jan 2027</td><td>Open</td></tr>
            <tr><td>2</td><td>Finalize policy update for external sharing</td><td>Legal</td><td>19 Jan 2027</td><td>Open</td></tr>
          </tbody>
        </table>`,
      ),
  },
  {
    id: 'tpl-policy-sop',
    kind: 'word',
    category: 'Policies & SOPs',
    title: 'Standard Operating Procedure',
    description: 'Controlled policy & SOP format with document control block, scope, and review cadence.',
    department: 'Legal & Compliance',
    moduleLink: 'Documents',
    bodyFactory: (org: Organisation, userName: string) =>
      makeWordPayload(
        `<h1>Standard Operating Procedure: Records Retention &amp; Archival</h1>
        <table>
          <tbody>
            <tr><td><strong>Document ID</strong></td><td>${org.code}-SOP-009</td><td><strong>Owner</strong></td><td>${userName}</td></tr>
            <tr><td><strong>Version</strong></td><td>1.0 (Draft)</td><td><strong>Retention</strong></td><td>${org.retentionYears} Years</td></tr>
          </tbody>
        </table>
        <h2>1. Scope</h2>
        <p>Applies to all official letters, financial workbooks, PDF filings, contracts, and executive minutes produced by ${org.name}.</p>
        <h2>2. Lifecycle Controls</h2>
        <p>Every record progresses through Draft, Internal Review, Revision, Approval, Finalisation, Distribution, and Archive. Once archived, records are locked from routine editing and retain an append-only audit trail.</p>
        <h2>3. Redaction &amp; Confidentiality</h2>
        <p>Prior to external distribution, sensitive personal or privileged data must be permanently redacted in CORTEXA PDF so that underlying text streams are removed from the exported file.</p>`,
      ),
  },
  {
    id: 'tpl-annual-budget',
    kind: 'sheet',
    category: 'Finance',
    title: 'Annual Departmental Budget',
    description: 'Multi-sheet workbook with live SUM/variance formulas, conditional alerts, chart, and executive summary tab.',
    department: 'Finance & Accounts',
    moduleLink: 'Finance',
    bodyFactory: () =>
      makeBudgetWorkbook('Annual Budget', [
        ['Cost Code', 'Budget Line Item', 'Allocated', 'Actual Spent', 'Variance', 'Utilization'],
        ['FIN-101', 'Personnel & Allowances', '420000', '312500', '=C2-D2', '=IFERROR(D2/C2,0)'],
        ['FIN-102', 'ICT & Cloud Infrastructure', '95000', '88400', '=C3-D3', '=IFERROR(D3/C3,0)'],
        ['FIN-103', 'Office Operations & Utilities', '68000', '71200', '=C4-D4', '=IFERROR(D4/C4,0)'],
        ['FIN-104', 'Staff Training & Development', '44000', '29000', '=C5-D5', '=IFERROR(D5/C5,0)'],
        ['FIN-105', 'Audit, Legal & Compliance', '52000', '46500', '=C6-D6', '=IFERROR(D6/C6,0)'],
        ['FIN-106', 'Capital Equipment Reserve', '125000', '64000', '=C7-D7', '=IFERROR(D7/C7,0)'],
        ['TOTAL', 'Total Institutional Budget', '=SUM(C2:C7)', '=SUM(D2:D7)', '=SUM(E2:E7)', '=IFERROR(D8/C8,0)'],
      ]),
  },
  {
    id: 'tpl-procurement',
    kind: 'sheet',
    category: 'Procurement',
    title: 'Procurement Register',
    description: 'Track vendor bids, quantities, unit costs, totals, and approval status with dropdown validation.',
    department: 'Procurement',
    moduleLink: 'Finance',
    bodyFactory: () => {
      const cells: Record<string, string> = {
        A1: 'Req ID', B1: 'Item / Service', C1: 'Qty', D1: 'Unit Cost', E1: 'Line Total', F1: 'Stage',
        A2: 'PR-2026-01', B2: 'Workstation Laptops (16GB)', C2: '15', D2: '1150', E2: '=C2*D2', F2: 'Approved',
        A3: 'PR-2026-02', B3: 'Archive Filing Cabinets', C3: '8', D3: '420', E3: '=C3*D3', F3: 'In Review',
        A4: 'PR-2026-03', B4: 'Annual Security Audit', C4: '1', D4: '18500', E4: '=C4*D4', F4: 'Draft',
        A5: 'PR-2026-04', B5: 'Network Core Switches', C5: '4', D5: '2800', E5: '=C5*D5', F5: 'Approved',
        A6: 'TOTAL', B6: 'Total Procurement Value', C6: '=SUM(C2:C5)', D6: '', E6: '=SUM(E2:E5)', F6: '',
      };
      const styles: WorkbookPayload['sheets'][0]['styles'] = {
        A1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8' },
        B1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8' },
        C1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8', align: 'right' },
        D1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8', align: 'right' },
        E1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8', align: 'right' },
        F1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8' },
        A6: { bold: true, bgColor: '#F4F1E8' },
        B6: { bold: true, bgColor: '#F4F1E8' },
        C6: { bold: true, bgColor: '#F4F1E8', align: 'right' },
        E6: { bold: true, bgColor: '#F4F1E8', format: 'currency_usd', decimals: 2, align: 'right' },
      };
      for (let r = 2; r <= 5; r++) {
        styles[`C${r}`] = { align: 'right', format: 'number', decimals: 0 };
        styles[`D${r}`] = { align: 'right', format: 'currency_usd', decimals: 2 };
        styles[`E${r}`] = { align: 'right', format: 'currency_usd', decimals: 2 };
      }
      return JSON.stringify({
        activeSheetId: 'sheet-proc',
        namedRanges: { ProcurementTotal: 'Register!E6' },
        sheets: [{
          id: 'sheet-proc',
          name: 'Register',
          cells,
          styles,
          colWidths: { 0: 110, 1: 250, 2: 80, 3: 130, 4: 140, 5: 130 },
          freezeRow: 1,
          freezeCol: 0,
          comments: {},
          conditionalRules: [],
          validations: [{ id: 'val-stage', cellRef: 'F2:F20', type: 'dropdown', options: ['Draft', 'In Review', 'Approved', 'Ordered', 'Delivered'] }],
          charts: [{ id: 'ch-proc', title: 'Procurement Value by Line', type: 'bar', labelCol: 1, valueCols: [4], startRow: 2, endRow: 5 }],
        }],
      } as WorkbookPayload);
    },
  },
  {
    id: 'tpl-risk-register',
    kind: 'sheet',
    category: 'Governance & Risk',
    title: 'Institutional Risk Register',
    description: 'Likelihood × Impact scoring matrix with automated risk score formulas and conditional highlights.',
    department: 'Audit & Risk',
    moduleLink: 'Reports',
    bodyFactory: () => {
      const cells: Record<string, string> = {
        A1: 'Risk ID', B1: 'Description', C1: 'Likelihood (1-5)', D1: 'Impact (1-5)', E1: 'Score', F1: 'Rating',
        A2: 'RSK-01', B2: 'Unauthorised external document sharing', C2: '3', D2: '5', E2: '=C2*D2', F2: '=IF(E2>=15,"Critical",IF(E2>=8,"Elevated","Low"))',
        A3: 'RSK-02', B3: 'Spreadsheet formula corruption', C3: '3', D3: '4', E3: '=C3*D3', F3: '=IF(E3>=15,"Critical",IF(E3>=8,"Elevated","Low"))',
        A4: 'RSK-03', B4: 'Incomplete archive retention metadata', C4: '2', D4: '3', E4: '=C4*D4', F4: '=IF(E4>=15,"Critical",IF(E4>=8,"Elevated","Low"))',
        A5: 'RSK-04', B5: 'Vendor API outage during sync', C5: '4', D5: '2', E5: '=C5*D5', F5: '=IF(E5>=15,"Critical",IF(E5>=8,"Elevated","Low"))',
        A6: 'AVG', B6: 'Average Risk Score', C6: '=AVERAGE(C2:C5)', D6: '=AVERAGE(D2:D5)', E6: '=AVERAGE(E2:E5)', F6: '',
      };
      const styles: WorkbookPayload['sheets'][0]['styles'] = {
        A1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8' },
        B1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8' },
        C1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8', align: 'right' },
        D1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8', align: 'right' },
        E1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8', align: 'right' },
        F1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8' },
        A6: { bold: true, bgColor: '#F4F1E8' },
        B6: { bold: true, bgColor: '#F4F1E8' },
        C6: { bold: true, bgColor: '#F4F1E8', format: 'number', decimals: 1, align: 'right' },
        D6: { bold: true, bgColor: '#F4F1E8', format: 'number', decimals: 1, align: 'right' },
        E6: { bold: true, bgColor: '#F4F1E8', format: 'number', decimals: 1, align: 'right' },
      };
      return JSON.stringify({
        activeSheetId: 'sheet-risk',
        namedRanges: {},
        sheets: [{
          id: 'sheet-risk',
          name: 'Risk Register',
          cells,
          styles,
          colWidths: { 0: 95, 1: 280, 2: 120, 3: 110, 4: 95, 5: 120 },
          freezeRow: 1,
          freezeCol: 0,
          comments: {},
          conditionalRules: [
            { id: 'cr-crit', range: 'E2:E5', operator: 'gt', value: '14', bgColor: '#FEE2E2', textColor: '#991B1B' },
          ],
          validations: [
            { id: 'v-l', cellRef: 'C2:C10', type: 'number_range', min: 1, max: 5 },
            { id: 'v-i', cellRef: 'D2:D10', type: 'number_range', min: 1, max: 5 },
          ],
          charts: [{ id: 'ch-risk', title: 'Risk Exposure Score', type: 'bar', labelCol: 0, valueCols: [4], startRow: 2, endRow: 5 }],
        }],
      } as WorkbookPayload);
    },
  },
  {
    id: 'tpl-sla-contract',
    kind: 'word',
    category: 'Legal & Contracts',
    title: 'Service Level Agreement (SLA)',
    description: 'US Legal formal contract with definitions, obligations, fee schedule table, termination clause, and dual signature block.',
    department: 'Legal & Compliance',
    moduleLink: 'Approvals',
    bodyFactory: (org: Organisation, userName: string) =>
      makeWordPayload(
        `<h1>SERVICE LEVEL AGREEMENT</h1>
        <p style="background-color:#F4F1E8;"><strong>Agreement Ref:</strong> ${org.code}/LGL/SLA/2026/001 &nbsp;|&nbsp; <strong>Effective Date:</strong> ${todayLong()}</p>
        <p>This Service Level Agreement (the “Agreement”) is entered into between <strong>${org.name}</strong> (“Client”) and <em>[Service Provider Legal Name]</em> (“Vendor”).</p>
        <h2>1. Scope of Services</h2>
        <p>The Vendor shall deliver enterprise maintenance, uptime monitoring, security patching, and incident response in accordance with the targets set forth in Schedule A below.</p>
        <h2>2. Service Targets &amp; Fee Schedule</h2>
        <table>
          <thead><tr><th>Service Tier</th><th>Availability SLA</th><th>Response Time</th><th>Monthly Retainer ($)</th></tr></thead>
          <tbody>
            <tr><td>Critical Production Systems</td><td>99.95%</td><td>15 minutes</td><td>$4,500.00</td></tr>
            <tr><td>Core Office &amp; Collaboration</td><td>99.90%</td><td>1 hour</td><td>$2,800.00</td></tr>
            <tr><td>Reporting &amp; Archival Services</td><td>99.50%</td><td>4 hours</td><td>$1,200.00</td></tr>
            <tr><td><strong>Total Monthly Retainer</strong></td><td>—</td><td>—</td><td><strong>$8,500.00</strong></td></tr>
          </tbody>
        </table>
        <h2>3. Confidentiality &amp; Data Protection</h2>
        <p>Each party agrees to safeguard all institutional records, financial schedules, and personal data received under this Agreement and to notify the other party within twenty-four (24) hours of any suspected breach.</p>
        <h2>4. Term &amp; Termination</h2>
        <p>This Agreement remains in force for twelve (12) months unless terminated for convenience upon thirty (30) days written notice or immediately for material breach.</p>
        <div data-page-break="true" class="cortexa-page-break"></div>
        <h2>5. Execution &amp; Signatures</h2>
        <table>
          <tbody>
            <tr><td><strong>For ${org.name}</strong><br /><br />Signature: _______________________<br />Name: ${userName}<br />Date: ${todayLong()}</td><td><strong>For Service Provider</strong><br /><br />Signature: _______________________<br />Name: ___________________________<br />Date: ___________________________</td></tr>
          </tbody>
        </table>`,
        {
          paperSize: 'Legal',
          orientation: 'portrait',
          margins: 'official_letter',
          fontFamily: 'Georgia',
          headerText: `${org.name} · Legal Agreement`,
          footerText: 'Confidential Legal Contract — Page numbered',
        },
      ),
  },
  {
    id: 'tpl-board-paper',
    kind: 'word',
    category: 'Executive Governance',
    title: 'Executive Board Paper & Proposal',
    description: 'Board-ready briefing paper with shaded cover summary, strategic options matrix, budget table, and formal resolution block.',
    department: 'Executive Office',
    moduleLink: 'Executive Desk',
    bodyFactory: (org: Organisation, userName: string) =>
      makeWordPayload(
        `<div style="background-color:#170F42; color:#F4F1E8;">
          <h1 style="color:#F4F1E8;">BOARD PAPER: DIGITAL RECORDS CONSOLIDATION</h1>
          <p style="color:#05E1F7;">${org.name} · Prepared by ${userName} · ${todayLong()}</p>
        </div>
        <h2>Executive Summary</h2>
        <p style="background-color:#E8E6F3;">This paper seeks Board approval to standardize all institutional drafting, financial modelling, and archival filing on the unified CORTEXA Office Document Engine with a phased Q1–Q2 rollout.</p>
        <h2>1. Strategic Options Comparison</h2>
        <table>
          <thead><tr><th>Option</th><th>Annual Cost ($)</th><th>Security &amp; Audit</th><th>Recommendation</th></tr></thead>
          <tbody>
            <tr><td>A. Maintain Fragmented Desktop Tools</td><td>$94,000</td><td>Low (manual email trails)</td><td>Not Recommended</td></tr>
            <tr><td>B. Hybrid External Cloud Licensing</td><td>$128,500</td><td>Moderate</td><td>Fallback Only</td></tr>
            <tr><td>C. Unified CORTEXA Office Engine</td><td><strong>$42,000</strong></td><td>High (append-only audit)</td><td><strong>Recommended</strong></td></tr>
          </tbody>
        </table>
        <h2>2. Implementation Budget</h2>
        <table>
          <thead><tr><th>Workstream</th><th>Q1 Budget ($)</th><th>Q2 Budget ($)</th><th>Total ($)</th></tr></thead>
          <tbody>
            <tr><td>Template &amp; Policy Migration</td><td>$8,000</td><td>$4,000</td><td>$12,000</td></tr>
            <tr><td>Staff Onboarding &amp; Training</td><td>$10,000</td><td>$6,000</td><td>$16,000</td></tr>
            <tr><td>Security Verification &amp; Archival QA</td><td>$7,000</td><td>$7,000</td><td>$14,000</td></tr>
            <tr><td><strong>Total Capital Allocation</strong></td><td><strong>$25,000</strong></td><td><strong>$17,000</strong></td><td><strong>$42,000</strong></td></tr>
          </tbody>
        </table>
        <h2>3. Board Resolution Requested</h2>
        <p><strong>RESOLVED:</strong> That Management is authorized to deploy the unified CORTEXA Office suite across all departments and allocate up to $42,000 under cost code FIN-102.</p>`,
        {
          paperSize: 'A4',
          fontFamily: 'Constantia',
          headerText: `${org.name} · Executive Board Paper`,
          footerText: 'For Board Consideration Only',
        },
      ),
  },
  {
    id: 'tpl-invoice-voucher',
    kind: 'word',
    category: 'Finance & Billing',
    title: 'Official Invoice & Payment Voucher',
    description: 'Multi-currency institutional invoice & voucher layout ($, ₦, £, €) with VAT calculation block, banking details, and sign-off.',
    department: 'Finance & Accounts',
    moduleLink: 'Finance',
    bodyFactory: (org: Organisation, userName: string) =>
      makeWordPayload(
        `<h1>INVOICE &amp; PAYMENT VOUCHER</h1>
        <p><strong>Issuer:</strong> ${org.name} &nbsp;|&nbsp; <strong>Voucher Ref:</strong> ${org.code}/INV/2026/088 &nbsp;|&nbsp; <strong>Date:</strong> ${todayLong()}</p>
        <table>
          <thead><tr><th>Description</th><th>Qty</th><th>Unit Price (₦)</th><th>Unit Price ($)</th><th>Line Total ($)</th></tr></thead>
          <tbody>
            <tr><td>Annual Cloud Document Hosting</td><td>12</td><td>₦450,000.00</td><td>$300.00</td><td>$3,600.00</td></tr>
            <tr><td>Institutional Security Compliance Review</td><td>1</td><td>₦2,250,000.00</td><td>$1,500.00</td><td>$1,500.00</td></tr>
            <tr><td>On-Site Staff Enablement Workshop</td><td>2</td><td>₦600,000.00</td><td>$400.00</td><td>$800.00</td></tr>
            <tr><td colspan="4"><strong>Subtotal</strong></td><td><strong>$5,900.00</strong></td></tr>
            <tr><td colspan="4">Value Added Tax (VAT @ 7.5%)</td><td>$442.50</td></tr>
            <tr style="background-color:#F4F1E8;"><td colspan="4"><strong>TOTAL PAYABLE</strong></td><td><strong>$6,342.50</strong></td></tr>
          </tbody>
        </table>
        <p style="background-color:#E0F2FE;"><strong>Remittance Instructions:</strong> Pay via institutional bank transfer referencing <strong>${org.code}/INV/2026/088</strong>. Equivalent settlement accepted in USD ($), NGN (₦), GBP (£), or EUR (€) at official treasury spot rate.</p>
        <table>
          <tbody>
            <tr><td><strong>Prepared By:</strong> ${userName}<br />Signature: ___________________</td><td><strong>Authorized Approver (Finance):</strong><br />Signature: ___________________</td></tr>
          </tbody>
        </table>`,
        {
          paperSize: 'A4',
          fontFamily: 'Arial',
          headerText: `${org.name} · Finance & Accounts`,
          footerText: 'Official Payment Voucher — Retain 7 Years',
        },
      ),
  },
  {
    id: 'tpl-hr-offer',
    kind: 'word',
    category: 'Human Resources',
    title: 'HR Offer of Employment Letter',
    description: 'Formal employment offer on official letterhead margins with role terms, compensation table, and candidate acceptance block.',
    department: 'Human Resources',
    moduleLink: 'Correspondence',
    bodyFactory: (org: Organisation, userName: string) =>
      makeWordPayload(
        `<h1>${org.name}</h1>
        <p>${org.letterheadLine2 || 'Human Resources & Talent Management Division'}</p>
        <hr />
        <p><strong>Ref:</strong> ${org.code}/HR/OFFER/2026/19 &nbsp;|&nbsp; <strong>Date:</strong> ${todayLong()}</p>
        <p>Dear <em>[Candidate Full Name]</em>,</p>
        <h2>Offer of Employment: Senior Operations Officer</h2>
        <p>We are pleased to offer you appointment to the position of <strong>Senior Operations Officer</strong> with ${org.name}, subject to satisfactory completion of standard onboarding verification.</p>
        <table>
          <thead><tr><th>Term / Component</th><th>Details</th></tr></thead>
          <tbody>
            <tr><td>Department</td><td>Operations &amp; Institutional Strategy</td></tr>
            <tr><td>Base Annual Salary</td><td>$64,000.00 (paid monthly in arrears)</td></tr>
            <tr><td>Housing &amp; Transport Allowance</td><td>$9,600.00 per annum</td></tr>
            <tr><td>Employer Pension Contribution</td><td>10% of annual base salary</td></tr>
            <tr><td>Annual Paid Leave</td><td>25 working days plus public holidays</td></tr>
            <tr><td>Probation Period</td><td>Six (6) months from commencement</td></tr>
          </tbody>
        </table>
        <p>Kindly sign and return the acceptance copy below within seven (7) business days.</p>
        <p>Yours sincerely,<br /><strong>${userName}</strong><br />Head of Human Resources · ${org.name}</p>
        <hr />
        <p><strong>Candidate Acceptance:</strong> I accept the terms and conditions outlined above.<br />Signature: _________________________ &nbsp;&nbsp; Date: ___________________</p>`,
        {
          paperSize: 'A4',
          margins: 'official_letter',
          fontFamily: 'Cambria',
          headerText: `${org.name} · Human Resources`,
        },
      ),
  },
  {
    id: 'tpl-multicurrency-ledger',
    kind: 'sheet',
    category: 'Finance',
    title: 'Multi-Currency Invoice & Expense Ledger',
    description: 'Live subtotal, VAT, and USD-equivalent ledger supporting $, ₦, £, and € with conditional variance highlights.',
    department: 'Finance & Accounts',
    moduleLink: 'Finance',
    bodyFactory: () => {
      const cells: Record<string, string> = {
        A1: 'Invoice #', B1: 'Vendor / Description', C1: 'Currency', D1: 'Amount (Local)', E1: 'FX Rate to USD', F1: 'USD Equivalent',
        A2: 'INV-101', B2: 'Cloud Infrastructure Retainer', C2: 'USD', D2: '4200', E2: '1', F2: '=D2*E2',
        A3: 'INV-102', B3: 'Lagos Office Utilities & Power', C3: 'NGN', D3: '1850000', E3: '0.00067', F3: '=D3*E3',
        A4: 'INV-103', B4: 'UK Legal Advisory Review', C4: 'GBP', D4: '2400', E4: '1.27', F4: '=D4*E4',
        A5: 'INV-104', B5: 'European Compliance Audit', C5: 'EUR', D5: '3100', E5: '1.08', F5: '=D5*E5',
        A6: 'SUBTOTAL', B6: 'Total Invoices (USD Eq.)', C6: 'USD', D6: '', E6: '', F6: '=SUM(F2:F5)',
        A7: 'TAX', B7: 'Estimated VAT / Levy (7.5%)', C7: 'USD', D7: '', E7: '', F7: '=F6*0.075',
        A8: 'TOTAL', B8: 'Grand Total Payable', C8: 'USD', D8: '', E8: '', F8: '=F6+F7',
      };
      const styles: WorkbookPayload['sheets'][0]['styles'] = {
        A1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8' },
        B1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8' },
        C1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8', align: 'center' },
        D1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8', align: 'right' },
        E1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8', align: 'right' },
        F1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8', align: 'right' },
        D2: { format: 'currency_usd', align: 'right' },
        D3: { format: 'currency_ngn', align: 'right' },
        D4: { format: 'currency_gbp', align: 'right' },
        D5: { format: 'currency_eur', align: 'right' },
        F6: { bold: true, format: 'currency_usd', align: 'right', bgColor: '#F4F1E8', borderTop: true },
        F7: { format: 'currency_usd', align: 'right', bgColor: '#F4F1E8' },
        A8: { bold: true, bgColor: '#E0F2FE', borderTop: true, borderDoubleBottom: true },
        B8: { bold: true, bgColor: '#E0F2FE', borderTop: true, borderDoubleBottom: true },
        C8: { bold: true, bgColor: '#E0F2FE', align: 'center', borderTop: true, borderDoubleBottom: true },
        D8: { bold: true, bgColor: '#E0F2FE', borderTop: true, borderDoubleBottom: true },
        E8: { bold: true, bgColor: '#E0F2FE', borderTop: true, borderDoubleBottom: true },
        F8: { bold: true, bgColor: '#E0F2FE', format: 'currency_usd', align: 'right', borderTop: true, borderDoubleBottom: true },
      };
      for (let r = 2; r <= 5; r++) {
        styles[`E${r}`] = { format: 'number', decimals: 5, align: 'right' };
        styles[`F${r}`] = { format: 'currency_usd', decimals: 2, align: 'right' };
      }
      return JSON.stringify({
        activeSheetId: 'sheet-fx',
        namedRanges: { GrandTotalUSD: 'FX Ledger!F8' },
        printSetup: { paperSize: 'A4', orientation: 'landscape', margins: 'normal', showGridlines: true, fitToWidth: true, headerText: 'Multi-Currency Expense Ledger' },
        sheets: [{
          id: 'sheet-fx',
          name: 'FX Ledger',
          cells,
          styles,
          colWidths: { 0: 100, 1: 260, 2: 85, 3: 145, 4: 115, 5: 145 },
          freezeRow: 1,
          freezeCol: 0,
          comments: { E3: 'Update spot FX rate prior to treasury sign-off.' },
          conditionalRules: [],
          validations: [{ id: 'v-cur', cellRef: 'C2:C20', type: 'dropdown', options: ['USD', 'NGN', 'GBP', 'EUR', 'GHS', 'ZAR', 'KES', 'CHF', 'JPY'] }],
          charts: [{ id: 'ch-fx', title: 'USD Equivalent by Invoice', type: 'bar', labelCol: 0, valueCols: [5], startRow: 2, endRow: 5 }],
        }],
      } as WorkbookPayload);
    },
  },
  {
    id: 'tpl-payroll-schedule',
    kind: 'sheet',
    category: 'Human Resources',
    title: 'Monthly Payroll & Deductions Schedule',
    description: 'Automated gross pay, pension (8%), PAYE tax, and net pay calculations with styled double-bottom totals.',
    department: 'Human Resources',
    moduleLink: 'Finance',
    bodyFactory: () => {
      const cells: Record<string, string> = {
        A1: 'Staff ID', B1: 'Employee Name', C1: 'Gross Salary', D1: 'Pension (8%)', E1: 'Tax (12%)', F1: 'Net Pay',
        A2: 'EMP-01', B2: 'Amina Bello', C2: '6800', D2: '=C2*0.08', E2: '=(C2-D2)*0.12', F2: '=C2-D2-E2',
        A3: 'EMP-02', B3: 'Chinedu Okafor', C3: '5400', D3: '=C3*0.08', E3: '=(C3-D3)*0.12', F3: '=C3-D3-E3',
        A4: 'EMP-03', B4: 'Grace Mensah', C4: '6100', D4: '=C4*0.08', E4: '=(C4-D4)*0.12', F4: '=C4-D4-E4',
        A5: 'EMP-04', B5: 'Daniel Ibrahim', C5: '4950', D5: '=C5*0.08', E5: '=(C5-D5)*0.12', F5: '=C5-D5-E5',
        A6: 'EMP-05', B6: 'Sarah Adeyemi', C6: '7200', D6: '=C6*0.08', E6: '=(C6-D6)*0.12', F6: '=C6-D6-E6',
        A7: 'TOTAL', B7: 'Monthly Payroll Total', C7: '=SUM(C2:C6)', D7: '=SUM(D2:D6)', E7: '=SUM(E2:E6)', F7: '=SUM(F2:F6)',
      };
      const styles: WorkbookPayload['sheets'][0]['styles'] = {
        A1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8' },
        B1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8' },
        C1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8', align: 'right' },
        D1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8', align: 'right' },
        E1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8', align: 'right' },
        F1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8', align: 'right' },
        A7: { bold: true, bgColor: '#F4F1E8', borderTop: true, borderDoubleBottom: true },
        B7: { bold: true, bgColor: '#F4F1E8', borderTop: true, borderDoubleBottom: true },
      };
      for (let r = 2; r <= 7; r++) {
        ['C', 'D', 'E', 'F'].forEach((col) => {
          styles[`${col}${r}`] = {
            format: 'currency_usd',
            decimals: 2,
            align: 'right',
            bold: r === 7,
            bgColor: r === 7 ? '#F4F1E8' : undefined,
            borderTop: r === 7,
            borderDoubleBottom: r === 7,
          };
        });
      }
      return JSON.stringify({
        activeSheetId: 'sheet-payroll',
        namedRanges: { NetPayrollTotal: 'Payroll!F7' },
        printSetup: { paperSize: 'A4', orientation: 'landscape', margins: 'normal', showGridlines: true, fitToWidth: true, headerText: 'Monthly Payroll & Deductions Schedule' },
        sheets: [{
          id: 'sheet-payroll',
          name: 'Payroll',
          cells,
          styles,
          colWidths: { 0: 95, 1: 210, 2: 130, 3: 125, 4: 125, 5: 130 },
          freezeRow: 1,
          freezeCol: 0,
          comments: {},
          conditionalRules: [],
          validations: [],
          charts: [{ id: 'ch-pay', title: 'Gross vs Net Compensation', type: 'bar', labelCol: 1, valueCols: [2, 5], startRow: 2, endRow: 6 }],
        }],
      } as WorkbookPayload);
    },
  },
  {
    id: 'tpl-kpi-tracker',
    kind: 'sheet',
    category: 'Planning & M&E',
    title: 'Project Milestone & KPI Tracker',
    description: 'Track deliverables, completion percentages, and automated RAG status indicators with live executive chart.',
    department: 'Planning & M&E',
    moduleLink: 'Reports',
    bodyFactory: () => {
      const cells: Record<string, string> = {
        A1: 'ID', B1: 'Milestone / Deliverable', C1: 'Owner', D1: 'Target', E1: 'Progress', F1: 'Status',
        A2: 'M-01', B2: 'Core Policy Library Migration', C2: 'Secretariat', D2: '1', E2: '1', F2: '=IF(E2>=1,"Complete",IF(E2>=0.6,"On Track","At Risk"))',
        A3: 'M-02', B3: 'Finance Workbook Standardization', C3: 'Finance', D3: '1', E3: '0.85', F3: '=IF(E3>=1,"Complete",IF(E3>=0.6,"On Track","At Risk"))',
        A4: 'M-03', B4: 'PDF Redaction Audit Verification', C4: 'Legal', D4: '1', E4: '0.72', F4: '=IF(E4>=1,"Complete",IF(E4>=0.6,"On Track","At Risk"))',
        A5: 'M-04', B5: 'Departmental Training Rollout', C5: 'HR', D5: '1', E5: '0.45', F5: '=IF(E5>=1,"Complete",IF(E5>=0.6,"On Track","At Risk"))',
        A6: 'M-05', B6: 'Archive Retention Sign-Off', C6: 'Audit', D6: '1', E6: '0.9', F6: '=IF(E6>=1,"Complete",IF(E6>=0.6,"On Track","At Risk"))',
        A7: 'AVG', B7: 'Overall Programme Completion', C7: '', D7: '1', E7: '=AVERAGE(E2:E6)', F7: '=IF(E7>=0.8,"On Track","Needs Focus")',
      };
      const styles: WorkbookPayload['sheets'][0]['styles'] = {
        A1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8' },
        B1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8' },
        C1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8' },
        D1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8', align: 'right' },
        E1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8', align: 'right' },
        F1: { bold: true, bgColor: '#170F42', textColor: '#F4F1E8', align: 'center' },
        A7: { bold: true, bgColor: '#F4F1E8', borderTop: true, borderDoubleBottom: true },
        B7: { bold: true, bgColor: '#F4F1E8', borderTop: true, borderDoubleBottom: true },
        C7: { bold: true, bgColor: '#F4F1E8', borderTop: true, borderDoubleBottom: true },
        D7: { bold: true, bgColor: '#F4F1E8', format: 'percent', decimals: 0, align: 'right', borderTop: true, borderDoubleBottom: true },
        E7: { bold: true, bgColor: '#F4F1E8', format: 'percent', decimals: 1, align: 'right', borderTop: true, borderDoubleBottom: true },
        F7: { bold: true, bgColor: '#F4F1E8', align: 'center', borderTop: true, borderDoubleBottom: true },
      };
      for (let r = 2; r <= 6; r++) {
        styles[`D${r}`] = { format: 'percent', decimals: 0, align: 'right' };
        styles[`E${r}`] = { format: 'percent', decimals: 0, align: 'right' };
        styles[`F${r}`] = { align: 'center' };
      }
      return JSON.stringify({
        activeSheetId: 'sheet-kpi',
        namedRanges: {},
        printSetup: { paperSize: 'A4', orientation: 'landscape', margins: 'normal', showGridlines: true, fitToWidth: true, headerText: 'Project Milestone & KPI Tracker' },
        sheets: [{
          id: 'sheet-kpi',
          name: 'KPI Tracker',
          cells,
          styles,
          colWidths: { 0: 75, 1: 270, 2: 120, 3: 85, 4: 95, 5: 120 },
          freezeRow: 1,
          freezeCol: 0,
          comments: {},
          conditionalRules: [
            { id: 'cr-risk', range: 'F2:F6', operator: 'eq', value: 'At Risk', bgColor: '#FEE2E2', textColor: '#991B1B' },
            { id: 'cr-done', range: 'F2:F6', operator: 'eq', value: 'Complete', bgColor: '#DCFCE7', textColor: '#166534' },
            { id: 'cr-ok', range: 'F2:F6', operator: 'eq', value: 'On Track', bgColor: '#E0F2FE', textColor: '#0369A1' },
          ],
          validations: [{ id: 'v-prog', cellRef: 'E2:E20', type: 'number_range', min: 0, max: 1 }],
          charts: [{ id: 'ch-kpi', title: 'Milestone Completion (%)', type: 'bar', labelCol: 0, valueCols: [4], startRow: 2, endRow: 6 }],
        }],
      } as WorkbookPayload);
    },
  },
];

export const INTEGRATION_PROVIDERS: IntegrationProvider[] = [
  {
    id: 'ms365',
    name: 'Microsoft 365 (Word, Excel, OneDrive, SharePoint)',
    category: 'Office & Cloud Storage',
    authProtocol: 'OAuth 2.0 (Microsoft Graph)',
    openExternal: true,
    importCopy: true,
    exportCopy: true,
    syncApi: true,
    launchEditor: true,
    embedSupported: false,
    supportedFormats: ['.docx', '.xlsx', '.pdf', '.csv'],
    requiredScopes: ['Files.ReadWrite', 'User.Read', 'offline_access'],
    setupNote: 'Full live cloud sync requires an Azure AD App Registration configured on the server. Local DOCX/XLSX/PDF import & export works immediately without credentials.',
    status: 'requires_oauth',
  },
  {
    id: 'google-workspace',
    name: 'Google Workspace (Docs, Sheets, Drive)',
    category: 'Office & Cloud Storage',
    authProtocol: 'OAuth 2.0 (Google Drive API v3)',
    openExternal: true,
    importCopy: true,
    exportCopy: true,
    syncApi: true,
    launchEditor: true,
    embedSupported: true,
    supportedFormats: ['.docx', '.xlsx', '.odt', '.ods', '.csv', '.pdf'],
    requiredScopes: ['drive.file', 'openid', 'email'],
    setupNote: 'Use least-privilege drive.file scope via server-managed OAuth consent. Local round-trip via DOCX, XLSX, CSV, ODT/ODS is active right now.',
    status: 'requires_oauth',
  },
  {
    id: 'wps-office',
    name: 'WPS Office',
    category: 'Desktop & Web Office',
    authProtocol: 'File Interoperability Bridge',
    openExternal: true,
    importCopy: true,
    exportCopy: true,
    syncApi: false,
    launchEditor: true,
    embedSupported: false,
    supportedFormats: ['.docx', '.xlsx', '.pdf', '.rtf', '.txt', '.csv'],
    requiredScopes: [],
    setupNote: 'WPS Office does not expose a general-purpose public web embedding API without enterprise WebOffice licensing. CORTEXA supports seamless DOCX/XLSX/PDF file exchange.',
    status: 'local_bridge',
  },
  {
    id: 'dropbox',
    name: 'Dropbox Business',
    category: 'Cloud Storage',
    authProtocol: 'OAuth 2.0 (Dropbox API v2)',
    openExternal: true,
    importCopy: true,
    exportCopy: true,
    syncApi: true,
    launchEditor: false,
    embedSupported: false,
    supportedFormats: ['.docx', '.xlsx', '.pdf', '.csv', '.txt'],
    requiredScopes: ['files.content.read', 'files.content.write'],
    setupNote: 'Requires a Dropbox app key and server-side token vault for automated folder sync. File upload/download works immediately.',
    status: 'requires_oauth',
  },
  {
    id: 'box',
    name: 'Box Enterprise',
    category: 'Cloud Storage & Governance',
    authProtocol: 'OAuth 2.0 (Box Platform API)',
    openExternal: true,
    importCopy: true,
    exportCopy: true,
    syncApi: true,
    launchEditor: true,
    embedSupported: true,
    supportedFormats: ['.docx', '.xlsx', '.pdf', '.csv'],
    requiredScopes: ['root_readwrite'],
    setupNote: 'Enterprise embedding requires Box UI Elements and app authorization. Direct import/export is available locally.',
    status: 'requires_oauth',
  },
  {
    id: 's3-compatible',
    name: 'S3-Compatible Institutional Storage',
    category: 'Object Storage',
    authProtocol: 'IAM Signed URLs (Server-Side Only)',
    openExternal: false,
    importCopy: true,
    exportCopy: true,
    syncApi: true,
    launchEditor: false,
    embedSupported: false,
    supportedFormats: ['All document types'],
    requiredScopes: ['Server-side signed PUT/GET only'],
    setupNote: 'Secrets and bucket credentials must remain strictly server-side; browser clients receive short-lived signed URLs.',
    status: 'requires_oauth',
  },
];

export const ENGINE_LICENSES = [
  { name: '@tiptap/react & ProseMirror extensions', module: 'CORTEXA Word', license: 'MIT', purpose: 'Structured rich-text document editing, tables, headings, alignment, colors.' },
  { name: 'docx', module: 'CORTEXA Word', license: 'MIT', purpose: 'Native binary OOXML (.docx) generation and export.' },
  { name: 'mammoth', module: 'CORTEXA Word', license: 'BSD-2-Clause', purpose: 'Semantic .docx and macro-disabled .docm to HTML import.' },
  { name: 'dompurify', module: 'CORTEXA Word', license: 'Apache-2.0 / MPL-2.0', purpose: 'Strict XSS sanitization for imported HTML/Markdown.' },
  { name: 'marked', module: 'CORTEXA Word', license: 'MIT', purpose: 'Markdown import parsing.' },
  { name: 'jszip', module: 'CORTEXA Word (.odt/.epub)', license: 'MIT', purpose: 'OpenDocument Text (.odt) and EPUB 3.0 (.epub) archive packaging and XML extraction.' },
  { name: 'CORTEXA Writing Intelligence (in-house)', module: 'CORTEXA Word', license: 'Proprietary (Ominet Digital)', purpose: 'Offline deterministic rule-based spelling (en-GB/en-US), grammar, tone, readability, acronym & consistency checks with custom/org dictionaries.' },
  { name: 'CORTEXA Formula Engine (in-house)', module: 'CORTEXA Sheet', license: 'Proprietary (Ominet Digital)', purpose: 'Zero-GPL recursive-descent Excel/Sheets formula & dependency graph engine.' },
  { name: 'xlsx (SheetJS CE)', module: 'CORTEXA Sheet', license: 'Apache-2.0', purpose: 'Real XLSX, XLS, ODS, CSV, and TSV import/export.' },
  { name: 'recharts', module: 'CORTEXA Sheet', license: 'MIT', purpose: 'Live reactive Bar, Line, Area, and Pie charts bound to worksheet ranges.' },
  { name: 'pdf-lib', module: 'CORTEXA PDF & Exports', license: 'MIT', purpose: 'PDF creation, merging, splitting, rotation, watermarking, forms, and flattened redaction.' },
  { name: 'pdfjs-dist', module: 'CORTEXA PDF', license: 'Apache-2.0', purpose: 'Canvas PDF rendering, thumbnails, full-text search, and redaction verification.' },
  { name: 'tesseract.js', module: 'CORTEXA PDF (OCR)', license: 'Apache-2.0', purpose: 'In-browser OCR with confidence reporting for scanned documents.' },
  { name: 'diff', module: 'Word & PDF Compare', license: 'BSD-3-Clause', purpose: 'Word-level version and document comparison.' },
  { name: 'Google Fonts (Tinos, Arimo, Caladea, Carlito, Gelasio, Cousine, Libre Baskerville, EB Garamond, Source Serif 4, Source Sans 3, Inter, Plus Jakarta Sans, Roboto, Open Sans, Lato, Lora, Merriweather, JetBrains Mono, IBM Plex Mono)', module: 'Shared Typography', license: 'SIL OFL 1.1 / Apache-2.0', purpose: 'Free & metric-compatible official document fonts across Word, Sheet, and PDF.' },
  { name: 'firebase', module: 'Shared Foundation', license: 'Apache-2.0', purpose: 'Tenant-isolated Firestore storage, RBAC rules, and Google Authentication.' },
];
