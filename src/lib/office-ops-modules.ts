/* ==========================================================================
   CORTEXA OFFICE — COMPLETE OFFICE OPERATIONS & COORDINATION MODULES
   --------------------------------------------------------------------------
   Scoped per organisation in localStorage with live change events. Mirrors
   the additive Supabase migration `20270117200000_complete_office_ops_modules.sql`
   for production multi-user sync.
   Covers:
     1. Front Desk: Visitor Log, Mailroom/Courier Dispatch, Lost & Found
     2. Inventory & Consumables Store + Stock Movement Ledger
     3. Fleet & Vehicle Management (Registry, Trips/Fuel, Maintenance)
     4. Facilities & Maintenance (Work Orders + Rooms & Bookings)
     5. Internal Helpdesk & Service Tickets (IT/Facilities/HR/Finance)
     6. Travel Requests & Expense Reimbursement Claims
     7. Compliance, Risk, HSE Incidents & Policy Register
     8. Payroll Prep & Attendance Liaison (Checklist + Monthly Entries)
     9. Client / Citizen Service Desk (311 / CRM / Permits & Grievances)
   ========================================================================== */

export const OFFICE_OPS_EVENT = 'cortexa:office-ops-changed';

export interface VisitorRecord {
  id: string;
  badgeNo: string;
  fullName: string;
  organisation: string;
  phone: string;
  hostName: string;
  purpose: string;
  idVerified: boolean;
  safetyBriefed: boolean;
  checkInAt: string;
  checkOutAt?: string;
  status: 'On Site' | 'Checked Out' | 'Expected';
}

export interface CourierRecord {
  id: string;
  trackingNo: string;
  direction: 'Incoming' | 'Outgoing';
  carrier: string;
  counterparty: string;
  description: string;
  assignedTo: string;
  status: 'Logged' | 'In Transit' | 'Delivered' | 'Collected';
  loggedAt: string;
}

export interface LostFoundItem {
  id: string;
  ref: string;
  item: string;
  locationFound: string;
  foundBy: string;
  status: 'In Custody' | 'Claimed' | 'Disposed';
  loggedAt: string;
  notes?: string;
}

export interface InventoryItem {
  id: string;
  sku: string;
  name: string;
  category: 'Stationery' | 'IT Consumables' | 'Sanitation' | 'Pantry' | 'Printing' | 'Safety & Medical' | 'Field Supplies';
  unit: string;
  quantity: number;
  reorderLevel: number;
  unitCost: number;
  location: string;
  updatedAt: string;
}

export interface StockMovement {
  id: string;
  itemId: string;
  itemName: string;
  type: 'IN' | 'OUT' | 'ADJUST';
  quantity: number;
  recipientOrSource: string;
  actor: string;
  at: string;
  note?: string;
}

export interface FleetVehicle {
  id: string;
  plateNo: string;
  label: string;
  department: string;
  driver: string;
  odometerKm: number;
  insuranceExpiry: string;
  roadworthyExpiry: string;
  status: 'Available' | 'On Trip' | 'Maintenance' | 'Grounded';
}

export interface FleetTrip {
  id: string;
  vehicleId: string;
  vehicleLabel: string;
  driver: string;
  destination: string;
  purpose: string;
  date: string;
  distanceKm: number;
  fuelCost: number;
  status: 'Scheduled' | 'Completed';
}

export interface FleetServiceLog {
  id: string;
  vehicleId: string;
  vehicleLabel: string;
  serviceType: string;
  vendor: string;
  cost: number;
  date: string;
  nextDueDate?: string;
}

export interface FacilityRoom {
  id: string;
  name: string;
  floor: string;
  capacity: number;
  equipment: string;
  status: 'Available' | 'Occupied' | 'Maintenance';
}

export interface RoomBooking {
  id: string;
  roomId: string;
  roomName: string;
  title: string;
  hostName: string;
  date: string;
  timeRange: string;
  status: 'Confirmed' | 'Cancelled';
}

export interface FacilityWorkOrder {
  id: string;
  ref: string;
  title: string;
  category: 'Electrical' | 'Plumbing' | 'HVAC' | 'Generator' | 'Cleaning' | 'Security' | 'Structural' | 'IT Cabling';
  location: string;
  priority: 'Normal' | 'High' | 'Urgent';
  assignee: string;
  estimatedCost: number;
  status: 'Open' | 'In Progress' | 'Awaiting Parts' | 'Completed';
  createdAt: string;
}

export interface HelpdeskTicket {
  id: string;
  ref: string;
  category: 'IT Support' | 'Facilities' | 'HR Query' | 'Finance' | 'Registry' | 'Access & Security';
  subject: string;
  description: string;
  requester: string;
  assignee: string;
  priority: 'Normal' | 'High' | 'Urgent' | 'Critical';
  slaDue: string;
  status: 'Open' | 'In Progress' | 'Waiting' | 'Resolved' | 'Closed';
  resolutionNote?: string;
  csat?: number;
  createdAt: string;
}

export interface TravelRequest {
  id: string;
  ref: string;
  staffName: string;
  department: string;
  destination: string;
  purpose: string;
  departDate: string;
  returnDate: string;
  mode: 'Flight' | 'Road / Fleet' | 'Rail' | 'Mixed';
  estimatedBudget: number;
  status: 'Pending' | 'Approved' | 'Rejected' | 'Completed';
  emergencyContact?: string;
}

export interface ExpenseClaim {
  id: string;
  ref: string;
  staffName: string;
  category: 'Transport' | 'Accommodation' | 'Meals & Per Diem' | 'Field Operations' | 'Communications' | 'Other';
  description: string;
  amount: number;
  receiptRef: string;
  date: string;
  status: 'Submitted' | 'Approved' | 'Reimbursed' | 'Rejected';
}

export interface ComplianceFiling {
  id: string;
  ref: string;
  title: string;
  authority: string;
  category: 'Tax & Statutory' | 'License / Permit' | 'Data Protection' | 'Audit' | 'Insurance' | 'Safety';
  dueDate: string;
  owner: string;
  status: 'Upcoming' | 'Filed' | 'Overdue';
  evidenceNote?: string;
}

export interface RiskEntry {
  id: string;
  ref: string;
  title: string;
  category: 'Operational' | 'Financial' | 'Legal' | 'Cyber / Data' | 'Safety' | 'Reputational';
  likelihood: 1 | 2 | 3 | 4 | 5;
  impact: 1 | 2 | 3 | 4 | 5;
  owner: string;
  mitigation: string;
  status: 'Active' | 'Mitigated' | 'Accepted';
}

export interface IncidentEntry {
  id: string;
  ref: string;
  title: string;
  type: 'Safety / HSE' | 'Security' | 'Property Damage' | 'Data / Privacy' | 'Service Outage';
  location: string;
  severity: 'Low' | 'Moderate' | 'High' | 'Critical';
  reportedBy: string;
  date: string;
  actionTaken: string;
  status: 'Open' | 'Investigating' | 'Closed';
}

export interface PolicyEntry {
  id: string;
  code: string;
  title: string;
  version: string;
  owner: string;
  reviewDate: string;
  acknowledgedCount: number;
  totalStaff: number;
  status: 'Active' | 'Under Review';
}

export interface PayrollChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

export interface PayrollPrepEntry {
  id: string;
  staffNo: string;
  staffName: string;
  department: string;
  daysWorked: number;
  overtimeHours: number;
  leaveDaysUnpaid: number;
  basePay: number;
  allowances: number;
  deductions: number;
  status: 'Draft' | 'Verified' | 'Ready for Finance';
}

export interface ServiceCase {
  id: string;
  ref: string;
  channel: 'Walk-in' | 'Phone' | 'Email' | 'Portal' | 'Letter';
  caseType: 'Inquiry' | 'Complaint / Grievance' | 'Permit / License' | 'Service Request' | 'Client Account' | 'Escalation';
  subject: string;
  requesterName: string;
  contact: string;
  assignedUnit: string;
  priority: 'Normal' | 'High' | 'Urgent';
  slaDue: string;
  status: 'New' | 'In Review' | 'Awaiting Client' | 'Resolved' | 'Closed';
  outcomeNote?: string;
  createdAt: string;
}

export interface OfficeOpsState {
  visitors: VisitorRecord[];
  couriers: CourierRecord[];
  lostFound: LostFoundItem[];
  inventory: InventoryItem[];
  stockMoves: StockMovement[];
  vehicles: FleetVehicle[];
  fleetTrips: FleetTrip[];
  fleetServices: FleetServiceLog[];
  rooms: FacilityRoom[];
  roomBookings: RoomBooking[];
  workOrders: FacilityWorkOrder[];
  helpdesk: HelpdeskTicket[];
  travelRequests: TravelRequest[];
  expenseClaims: ExpenseClaim[];
  filings: ComplianceFiling[];
  risks: RiskEntry[];
  incidents: IncidentEntry[];
  policies: PolicyEntry[];
  payrollMonth: string;
  payrollChecklist: PayrollChecklistItem[];
  payrollEntries: PayrollPrepEntry[];
  serviceCases: ServiceCase[];
}

function keyFor(orgId?: string) {
  return `cortexa.office-ops.v1.${orgId || 'org_demo'}`;
}

function emit() {
  try { window.dispatchEvent(new CustomEvent(OFFICE_OPS_EVENT)); } catch { /* ignore */ }
}

function isoDate(offsetDays = 0): string {
  return new Date(Date.now() + offsetDays * 86400000).toISOString().slice(0, 10);
}

function defaultState(): OfficeOpsState {
  const month = new Date().toISOString().slice(0, 7);
  return {
    visitors: [
      {
        id: 'vis_1',
        badgeNo: 'V-014',
        fullName: 'Engr. Tunde Bakare',
        organisation: 'Metro Grid Consultants',
        phone: '+234 803 555 0142',
        hostName: 'Director of Operations',
        purpose: 'Infrastructure site briefing',
        idVerified: true,
        safetyBriefed: true,
        checkInAt: new Date(Date.now() - 3600000 * 2).toISOString(),
        status: 'On Site',
      },
      {
        id: 'vis_2',
        badgeNo: 'V-015',
        fullName: 'Amina Bello',
        organisation: 'External Audit Partners',
        phone: '+234 809 555 0198',
        hostName: 'Head of Finance',
        purpose: 'Annual compliance walkthrough',
        idVerified: true,
        safetyBriefed: true,
        checkInAt: new Date(Date.now() - 3600000 * 5).toISOString(),
        checkOutAt: new Date(Date.now() - 3600000 * 1).toISOString(),
        status: 'Checked Out',
      },
    ],
    couriers: [
      {
        id: 'cou_1',
        trackingNo: 'DHL-884210',
        direction: 'Incoming',
        carrier: 'DHL Express',
        counterparty: 'National Standards Bureau',
        description: 'Sealed certification renewal packet',
        assignedTo: 'Registry Desk',
        status: 'Logged',
        loggedAt: isoDate(0),
      },
      {
        id: 'cou_2',
        trackingNo: 'GIG-331049',
        direction: 'Outgoing',
        carrier: 'GIG Logistics',
        counterparty: 'Regional Field Office',
        description: 'Signed contracts & official stamp kit',
        assignedTo: 'Procurement',
        status: 'In Transit',
        loggedAt: isoDate(-1),
      },
    ],
    lostFound: [
      {
        id: 'lf_1',
        ref: 'LF-2027-01',
        item: 'Silver USB-C drive on lanyard',
        locationFound: 'Boardroom B',
        foundBy: 'Reception',
        status: 'In Custody',
        loggedAt: isoDate(-2),
      },
    ],
    inventory: [
      { id: 'inv_a4', sku: 'STN-A4-80', name: 'A4 Printing Paper (80gsm ream)', category: 'Printing', unit: 'ream', quantity: 24, reorderLevel: 30, unitCost: 6800, location: 'Store A · Shelf 2', updatedAt: isoDate(-1) },
      { id: 'inv_toner', sku: 'IT-TNR-58A', name: 'LaserJet Toner Cartridge 58A', category: 'IT Consumables', unit: 'unit', quantity: 6, reorderLevel: 4, unitCost: 48000, location: 'IT Cage · Bin 4', updatedAt: isoDate(-3) },
      { id: 'inv_sani', sku: 'SAN-GEL-5L', name: 'Hand Sanitiser Refill (5L)', category: 'Sanitation', unit: 'keg', quantity: 3, reorderLevel: 5, unitCost: 14500, location: 'Janitorial Store', updatedAt: isoDate(-4) },
      { id: 'inv_pen', sku: 'STN-PEN-BX', name: 'Ballpoint Pens (Box of 50)', category: 'Stationery', unit: 'box', quantity: 14, reorderLevel: 6, unitCost: 7500, location: 'Store A · Drawer 1', updatedAt: isoDate(-2) },
    ],
    stockMoves: [
      { id: 'sm_1', itemId: 'inv_a4', itemName: 'A4 Printing Paper (80gsm ream)', type: 'OUT', quantity: 10, recipientOrSource: 'Registry & Mailroom', actor: 'Store Officer', at: isoDate(-1), note: 'Monthly dispatch batch' },
      { id: 'sm_2', itemId: 'inv_toner', itemName: 'LaserJet Toner Cartridge 58A', type: 'IN', quantity: 4, recipientOrSource: 'Approved Vendor PO-219', actor: 'Store Officer', at: isoDate(-3) },
    ],
    vehicles: [
      { id: 'veh_1', plateNo: 'ABJ-482-GL', label: 'Toyota Hilux 4x4 (Field Ops)', department: 'Operations', driver: 'Musa Danladi', odometerKm: 42810, insuranceExpiry: isoDate(55), roadworthyExpiry: isoDate(21), status: 'Available' },
      { id: 'veh_2', plateNo: 'ABJ-910-EX', label: 'Toyota Corolla (Pool Sedan)', department: 'Administration', driver: 'Samuel Okoro', odometerKm: 61450, insuranceExpiry: isoDate(12), roadworthyExpiry: isoDate(95), status: 'On Trip' },
    ],
    fleetTrips: [
      { id: 'trp_1', vehicleId: 'veh_2', vehicleLabel: 'Toyota Corolla (Pool Sedan)', driver: 'Samuel Okoro', destination: 'Ministry Headquarters', purpose: 'Hand-delivery of board submission', date: isoDate(0), distanceKm: 38, fuelCost: 9500, status: 'Scheduled' },
    ],
    fleetServices: [
      { id: 'srv_1', vehicleId: 'veh_1', vehicleLabel: 'Toyota Hilux 4x4 (Field Ops)', serviceType: 'Oil change & brake inspection', vendor: 'AutoCare Workshop', cost: 68000, date: isoDate(-18), nextDueDate: isoDate(72) },
    ],
    rooms: [
      { id: 'rm_exec', name: 'Executive Boardroom', floor: '3rd Floor', capacity: 16, equipment: 'Video bar, 85" display, mic array', status: 'Available' },
      { id: 'rm_conf', name: 'Main Conference Hall', floor: '1st Floor', capacity: 60, equipment: 'Projector, PA system, lectern', status: 'Available' },
      { id: 'rm_meet', name: 'Briefing Room B', floor: '2nd Floor', capacity: 8, equipment: 'TV display, whiteboard', status: 'Occupied' },
    ],
    roomBookings: [
      { id: 'rb_1', roomId: 'rm_exec', roomName: 'Executive Boardroom', title: 'Quarterly Planning Review', hostName: 'Executive Office', date: isoDate(1), timeRange: '10:00 – 12:00', status: 'Confirmed' },
    ],
    workOrders: [
      { id: 'wo_1', ref: 'WO-2027-011', title: 'AC unit leaking in Registry archive room', category: 'HVAC', location: '2nd Floor · Archive', priority: 'High', assignee: 'Facilities Vendor', estimatedCost: 35000, status: 'In Progress', createdAt: isoDate(-1) },
      { id: 'wo_2', ref: 'WO-2027-012', title: 'Standby generator weekly load test', category: 'Generator', location: 'Utility Compound', priority: 'Normal', assignee: 'Maintenance Team', estimatedCost: 12000, status: 'Open', createdAt: isoDate(0) },
    ],
    helpdesk: [
      { id: 'hd_1', ref: 'IT-2027-031', category: 'IT Support', subject: 'Configure scanner bridge on mailroom PC', description: 'Flatbed scanner not detected after workstation reboot.', requester: 'Registry Officer', assignee: 'IT Support Desk', priority: 'High', slaDue: isoDate(1), status: 'In Progress', createdAt: isoDate(0) },
      { id: 'hd_2', ref: 'HR-2027-019', category: 'HR Query', subject: 'Update dependent emergency contact record', description: 'Requesting verification of submitted contact update form.', requester: 'Chika Nwosu', assignee: 'HR Operations', priority: 'Normal', slaDue: isoDate(3), status: 'Open', createdAt: isoDate(-1) },
    ],
    travelRequests: [
      { id: 'tv_1', ref: 'TRV-2027-004', staffName: 'Chika Nwosu', department: 'Programmes', destination: 'Lagos Regional Office', purpose: 'Stakeholder workshop & contract review', departDate: isoDate(5), returnDate: isoDate(8), mode: 'Flight', estimatedBudget: 420000, status: 'Pending', emergencyContact: '+234 802 555 0110' },
    ],
    expenseClaims: [
      { id: 'ex_1', ref: 'EXP-2027-009', staffName: 'Samuel Okoro', category: 'Transport', description: 'Airport shuttle & dispatch tolls', amount: 24500, receiptRef: 'RCPT-4491', date: isoDate(-2), status: 'Submitted' },
    ],
    filings: [
      { id: 'fl_1', ref: 'CMP-001', title: 'Monthly Statutory Tax & Remittance Return', authority: 'Revenue Service', category: 'Tax & Statutory', dueDate: isoDate(9), owner: 'Finance Lead', status: 'Upcoming' },
      { id: 'fl_2', ref: 'CMP-002', title: 'Annual Data Protection Audit Filing', authority: 'Data Protection Commission', category: 'Data Protection', dueDate: isoDate(42), owner: 'Compliance Officer', status: 'Upcoming' },
      { id: 'fl_3', ref: 'CMP-003', title: 'Fire Safety & Extinguisher Inspection', authority: 'Fire Service', category: 'Safety', dueDate: isoDate(-3), owner: 'Facilities Manager', status: 'Overdue' },
    ],
    risks: [
      { id: 'rk_1', ref: 'RSK-001', title: 'Single-repository backup exposure', category: 'Cyber / Data', likelihood: 3, impact: 5, owner: 'IT Security Lead', mitigation: 'Migrate scheduled encrypted backups to private repository or isolated object storage.', status: 'Active' },
      { id: 'rk_2', ref: 'RSK-002', title: 'Fuel price volatility affecting field trips', category: 'Financial', likelihood: 4, impact: 3, owner: 'Operations Manager', mitigation: 'Consolidate scheduled regional dispatches into weekly pool runs.', status: 'Active' },
    ],
    incidents: [
      { id: 'inc_1', ref: 'INC-2027-002', title: 'Brief reception UPS battery alarm', type: 'Service Outage', location: 'Ground Floor Reception', severity: 'Low', reportedBy: 'Front Desk', date: isoDate(-4), actionTaken: 'Switched to backup line; battery replacement scheduled.', status: 'Investigating' },
    ],
    policies: [
      { id: 'pol_1', code: 'POL-01', title: 'Code of Conduct & Workplace Ethics', version: 'v2.4', owner: 'HR Administration', reviewDate: isoDate(120), acknowledgedCount: 41, totalStaff: 45, status: 'Active' },
      { id: 'pol_2', code: 'POL-02', title: 'Information Security & Acceptable Use', version: 'v3.0', owner: 'IT Security', reviewDate: isoDate(90), acknowledgedCount: 38, totalStaff: 45, status: 'Active' },
      { id: 'pol_3', code: 'POL-03', title: 'Records Retention & Archiving Policy', version: 'v1.8', owner: 'Registry Office', reviewDate: isoDate(60), acknowledgedCount: 43, totalStaff: 45, status: 'Active' },
    ],
    payrollMonth: month,
    payrollChecklist: [
      { id: 'pc_1', label: 'Attendance & timesheets verified by unit heads', done: true },
      { id: 'pc_2', label: 'Approved overtime & shift differentials reconciled', done: true },
      { id: 'pc_3', label: 'Unpaid leave deductions synced from HR Admin', done: false },
      { id: 'pc_4', label: 'Approved travel & expense reimbursements added', done: false },
      { id: 'pc_5', label: 'Statutory tax, pension & insurance schedules verified', done: false },
      { id: 'pc_6', label: 'Executive & Finance final sign-off before disbursement', done: false },
    ],
    payrollEntries: [
      { id: 'pe_1', staffNo: 'EMP-001', staffName: 'Chika Nwosu', department: 'Programmes', daysWorked: 22, overtimeHours: 4, leaveDaysUnpaid: 0, basePay: 450000, allowances: 85000, deductions: 62000, status: 'Verified' },
      { id: 'pe_2', staffNo: 'EMP-002', staffName: 'Musa Danladi', department: 'Operations', daysWorked: 22, overtimeHours: 8, leaveDaysUnpaid: 0, basePay: 280000, allowances: 60000, deductions: 38000, status: 'Draft' },
      { id: 'pe_3', staffNo: 'EMP-003', staffName: 'Grace Eze', department: 'Finance', daysWorked: 21, overtimeHours: 0, leaveDaysUnpaid: 1, basePay: 410000, allowances: 75000, deductions: 56000, status: 'Verified' },
    ],
    serviceCases: [
      { id: 'sc_1', ref: 'CAS-2027-018', channel: 'Portal', caseType: 'Permit / License', subject: 'Renewal inquiry for municipal vendor permit', requesterName: 'Harbourline Supplies Ltd', contact: 'permits@harbourline.example', assignedUnit: 'Registry & Licensing', priority: 'Normal', slaDue: isoDate(4), status: 'In Review', createdAt: isoDate(-1) },
      { id: 'sc_2', ref: 'CAS-2027-019', channel: 'Phone', caseType: 'Complaint / Grievance', subject: 'Delayed acknowledgement letter for tender bid', requesterName: 'Delta Civic Works', contact: '+234 805 555 0177', assignedUnit: 'Procurement', priority: 'High', slaDue: isoDate(1), status: 'New', createdAt: isoDate(0) },
    ],
  };
}

export function loadOfficeOps(orgId?: string): OfficeOpsState {
  try {
    const raw = localStorage.getItem(keyFor(orgId));
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw) as Partial<OfficeOpsState>;
    return { ...defaultState(), ...parsed };
  } catch {
    return defaultState();
  }
}

export function saveOfficeOps(orgId: string | undefined, next: OfficeOpsState): void {
  try {
    localStorage.setItem(keyFor(orgId), JSON.stringify(next));
    emit();
  } catch { /* ignore */ }
}

function csvCell(v: unknown): string {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportOpsCsv(filename: string, headers: string[], rows: unknown[][]): void {
  const content = [headers.join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\n');
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function fmtMoney(amount: number, currency = 'NGN'): string {
  try {
    return new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount || 0);
  } catch {
    return `${currency} ${(amount || 0).toLocaleString()}`;
  }
}
