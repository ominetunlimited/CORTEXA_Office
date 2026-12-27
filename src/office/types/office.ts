import type { MarginPresetId, PaperSizeId } from '../data/officeStandards';

export type DocumentKind = 'word' | 'sheet' | 'pdf';

export type LifecycleStatus =
  | 'Draft'
  | 'Internal Review'
  | 'Revision'
  | 'Approval'
  | 'Finalisation'
  | 'Distribution'
  | 'Archive';

export type ModuleLink =
  | 'Documents'
  | 'Correspondence'
  | 'Executive Desk'
  | 'Secretary Desk'
  | 'Approvals'
  | 'Tasks'
  | 'Meetings'
  | 'Finance'
  | 'Reports'
  | 'Archive'
  | 'CORTEXA Connect';

export type MemberRole = 'admin' | 'executive' | 'secretary' | 'finance' | 'reviewer' | 'staff';

export type NavSection =
  | 'overview'
  | 'executive'
  | 'secretary'
  | 'word'
  | 'sheet'
  | 'pdf'
  | 'scan'
  | 'correspondence'
  | 'meetings'
  | 'finance'
  | 'reports'
  | 'approvals'
  | 'archive'
  | 'templates'
  | 'connect'
  | 'integrations'
  | 'governance';

export const LIFECYCLE_ORDER: LifecycleStatus[] = [
  'Draft',
  'Internal Review',
  'Revision',
  'Approval',
  'Finalisation',
  'Distribution',
  'Archive',
];

export const DEPARTMENTS = [
  'Executive Office',
  'Administration & Secretariat',
  'Finance & Accounts',
  'Procurement',
  'Legal & Compliance',
  'Human Resources',
  'Operations',
  'ICT & Digital',
  'Planning & M&E',
  'Audit & Risk',
];

export const MODULE_LINKS: ModuleLink[] = [
  'Documents',
  'Correspondence',
  'Executive Desk',
  'Secretary Desk',
  'Approvals',
  'Tasks',
  'Meetings',
  'Finance',
  'Reports',
  'Archive',
  'CORTEXA Connect',
];

export interface Organisation {
  id: string;
  name: string;
  code: string;
  ownerId: string;
  letterheadLine1?: string;
  letterheadLine2?: string;
  retentionYears: number;
  externalSharingAllowed: boolean;
  aiAssistEnabled: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface OrganisationMember {
  userId: string;
  displayName: string;
  role: MemberRole;
  department: string;
  active: boolean;
  joinedAt?: string;
}

export interface WordPageSetup {
  paperSize: PaperSizeId;
  orientation: 'portrait' | 'landscape';
  margins: MarginPresetId;
  customMarginsMm?: { top: number; bottom: number; left: number; right: number };
  headerText: string;
  footerText: string;
  headerHtml?: string;
  footerHtml?: string;
  imported?: boolean; // came from a Word file: keep its spacing, add nothing of our own
  showPageNumbers: boolean;
  differentFirstPageHeader: boolean;
  watermark: string;
  columns: 1 | 2 | 3;
  fontFamily: string;
  defaultFontSize?: string;
  defaultLineHeight?: string;
  pageBgColor?: string;
  rulerUnit?: 'cm' | 'in';
  showRuler?: boolean;
  firstLineIndentMm?: number;
  pageBorder?: 'none' | 'thin' | 'double' | 'navy';
  textDirection?: 'ltr' | 'rtl';
  lineNumbers?: boolean;
  theme?: 'navy' | 'serif' | 'slate' | 'emerald';
  autoSave?: boolean;
  markupView?: 'final_markup' | 'final' | 'original';
  restrictEditing?: boolean;
}

export interface TrackedChangeEntry {
  id: string;
  authorName: string;
  timestamp: string;
  summary: string;
  previousHtml: string;
  nextHtml: string;
  status: 'pending' | 'accepted' | 'rejected';
}

export interface WordBodyPayload {
  html: string;
  pageSetup: WordPageSetup;
  trackedChanges?: TrackedChangeEntry[];
}

export type CellFormatType =
  | 'general'
  | 'number'
  | 'scientific'
  | 'text'
  | 'currency_usd'
  | 'currency_ngn'
  | 'currency_gbp'
  | 'currency_eur'
  | 'currency_jpy'
  | 'currency_cny'
  | 'currency_inr'
  | 'currency_ghs'
  | 'currency_zar'
  | 'currency_kes'
  | 'currency_xof'
  | 'currency_chf'
  | 'currency_aed'
  | 'currency_sar'
  | 'currency_cad'
  | 'currency_aud'
  | 'currency_sgd'
  | 'currency_brl'
  | 'currency_krw'
  | 'currency_php'
  | 'currency_try'
  | 'accounting'
  | 'percent'
  | 'date';

export interface CellStyle {
  format?: CellFormatType;
  decimals?: number;
  fontFamily?: string;
  fontSize?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  align?: 'left' | 'center' | 'right';
  valign?: 'top' | 'middle' | 'bottom';
  textColor?: string;
  bgColor?: string;
  wrap?: boolean;
  border?: boolean;
  borderTop?: boolean;
  borderBottom?: boolean;
  borderLeft?: boolean;
  borderRight?: boolean;
  borderDoubleBottom?: boolean;
  borderColor?: string;
  locked?: boolean;
}

export interface SheetPrintSetup {
  paperSize: PaperSizeId;
  orientation: 'portrait' | 'landscape';
  margins: MarginPresetId;
  customMarginsMm?: { top: number; bottom: number; left: number; right: number };
  showGridlines: boolean;
  fitToWidth: boolean;
  headerText?: string;
  footerText?: string;
}

export interface ConditionalRule {
  id: string;
  range: string; // e.g. "B2:B20"
  operator: 'gt' | 'lt' | 'eq' | 'contains';
  value: string;
  bgColor: string;
  textColor: string;
}

export interface DataValidationRule {
  id: string;
  cellRef: string; // e.g. "C2" or range "C2:C10"
  type: 'dropdown' | 'number_range';
  options?: string[];
  min?: number;
  max?: number;
}

export interface SheetChartConfig {
  id: string;
  title: string;
  type: 'bar' | 'line' | 'area' | 'pie';
  labelCol: number;
  valueCols: number[];
  startRow: number;
  endRow: number;
}

export interface SheetData {
  id: string;
  name: string;
  cells: Record<string, string>; // key like "A1", value raw string or formula "=SUM(A1:A5)"
  styles: Record<string, CellStyle>;
  colWidths: Record<number, number>;
  freezeRow: number;
  freezeCol: number;
  comments: Record<string, string>;
  conditionalRules: ConditionalRule[];
  validations: DataValidationRule[];
  charts: SheetChartConfig[];
  merges?: string[]; // e.g. "A1:C1", kept from imported workbooks
}

export interface WorkbookPayload {
  sheets: SheetData[];
  activeSheetId: string;
  namedRanges: Record<string, string>; // name -> "Sheet1!A1:B5"
  printSetup?: SheetPrintSetup;
}

export interface PdfAnnotation {
  id: string;
  page: number; // 1-based
  type: 'note' | 'highlight' | 'stamp' | 'text';
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  width?: number;
  height?: number;
  text: string;
  authorName: string;
  createdAt: string;
  color?: string;
  bgColor?: string;
  textColor?: string;
  fontFamily?: string;
  fontSize?: number;
}

export interface PdfRedactionRect {
  id: string;
  page: number; // 1-based
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  width: number; // normalized 0..1
  height: number; // normalized 0..1
}

export interface PdfPayload {
  sourceName: string;
  pageCount: number;
  watermark?: string;
  annotations: PdfAnnotation[];
  redactionsApplied?: number;
  extractedTextPreview?: string;
  linkedSourceTitle?: string;
  pageSetup?: {
    paperSize: PaperSizeId;
    orientation: 'portrait' | 'landscape';
    showRuler?: boolean;
    rulerUnit?: 'cm' | 'in';
  };
  /** Optional base64 data stored only in local sandbox or small generated PDFs (< 300KB). */
  inlinePdfBase64?: string;
}

export interface OfficeDocument {
  id: string;
  orgId: string;
  kind: DocumentKind;
  title: string;
  referenceNumber: string;
  department: string;
  moduleLink: ModuleLink;
  status: LifecycleStatus;
  ownerId: string;
  ownerName: string;
  updatedBy: string;
  updatedByName: string;
  versionNumber: number;
  isArchived: boolean;
  isLocked: boolean;
  summary?: string;
  bodyContent: string;
  metadata?: Record<string, string | number | boolean>;
  linkedDocId?: string;
  retentionYears: number;
  collaboratorIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface DocumentVersion {
  id: string;
  orgId: string;
  versionNumber: number;
  label: string;
  authorId: string;
  authorName: string;
  bodyContent: string;
  summary?: string;
  createdAt: string;
}

export interface DocumentComment {
  id: string;
  orgId: string;
  authorId: string;
  authorName: string;
  text: string;
  anchorRef?: string;
  visibility: 'internal' | 'external';
  kind: 'comment' | 'suggestion';
  resolved: boolean;
  createdAt: string;
}

export interface DocumentApproval {
  id: string;
  orgId: string;
  actorId: string;
  actorName: string;
  actorRole?: string;
  fromStatus: LifecycleStatus;
  toStatus: LifecycleStatus;
  decision: 'submitted' | 'revision_requested' | 'approved' | 'distributed' | 'archived';
  note?: string;
  createdAt: string;
}

export interface DocumentAuditEvent {
  id: string;
  orgId: string;
  actorId: string;
  actorName: string;
  action: string;
  detail: string;
  createdAt: string;
}

export interface CorrespondenceItem {
  id: string;
  orgId: string;
  direction: 'incoming' | 'outgoing';
  referenceNumber: string;
  subject: string;
  counterparty: string;
  department: string;
  status: 'Logged' | 'Draft Reply' | 'In Review' | 'Approved' | 'Dispatched' | 'Archived';
  linkedDocId?: string;
  ownerId: string;
  createdAt: string;
  updatedAt: string;
}

export interface OfficeTemplate {
  id: string;
  kind: 'word' | 'sheet';
  category: string;
  title: string;
  description: string;
  department: string;
  moduleLink: ModuleLink;
  bodyFactory: (org: Organisation, userDisplayName: string) => string;
}

export interface IntegrationProvider {
  id: string;
  name: string;
  category: string;
  authProtocol: string;
  openExternal: boolean;
  importCopy: boolean;
  exportCopy: boolean;
  syncApi: boolean;
  launchEditor: boolean;
  embedSupported: boolean;
  supportedFormats: string[];
  requiredScopes: string[];
  setupNote: string;
  status: 'local_bridge' | 'requires_oauth';
}

export interface SessionActor {
  uid: string;
  displayName: string;
  email: string;
  mode: 'firebase' | 'local';
  role: MemberRole;
  department: string;
}
