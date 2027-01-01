import { STUDIO_ASSETS } from './studio-assets';

/* ==========================================================================
   CORTEXA OFFICE — 22ND-CENTURY OFFICE WORKSPACE SCHEMAS
   Drop-in, repo-ready schema contracts describing how an organisation runs:
     - Work mode (online, offline, hybrid, remote, air-gapped)
     - Sector posture (government, private, education, healthcare, ngo, manufacturing)
     - Collaboration topology (intra-org, inter-agency, partner room, public portal)
     - Sync, security, classification, retention & approval policies

   Designed to mirror `src/config/sectors/*.json` and map cleanly into
   Supabase `org_config.workspace_schema` in the main CORTEXA_Office repository.
   ========================================================================== */

import type { SectorKey } from './sectors';

export type WorkMode = 'online' | 'offline' | 'hybrid' | 'remote' | 'airgapped';
export type OrgPosture = 'government' | 'private' | 'hybrid_public_private' | 'education' | 'healthcare' | 'ngo' | 'manufacturing';
export type CollaborationTopology = 'intra_org' | 'inter_agency' | 'partner_room' | 'public_portal';
export type SignaturePosture = 'advisory' | 'multi_step_chain' | 'statutory_seal' | 'cryptographic_quorum';
export type SyncConflictPolicy = 'server_wins' | 'client_merge' | 'manual_review' | 'immutable_append';
export type EncryptionTier = 'standard_tls' | 'org_managed_key' | 'zero_trust_e2e';

export interface SyncPolicy {
  mode: WorkMode;
  autoSyncIntervalSec: number;     // 0 when air-gapped or strictly manual
  offlineCacheDays: number;        // local IndexedDB / encrypted snapshot window
  prefetchPriority: ('inbox' | 'matters' | 'documents' | 'tasks' | 'meetings' | 'archive')[];
  conflictPolicy: SyncConflictPolicy;
  allowOfflineDrafting: boolean;
  allowOfflineApprovals: boolean;
  bandwidthProfile: 'full' | 'metered' | 'resilient_low';
}

export interface GovernancePolicy {
  classificationLevels: string[];
  defaultRetentionYears: number;
  signaturePosture: SignaturePosture;
  auditGranularity: 'essential' | 'standard' | 'forensic';
  encryptionTier: EncryptionTier;
  externalSharingAllowed: boolean;
  requireReasonOnDownload: boolean;
  watermarkSensitiveDocs: boolean;
}

export interface CollaborationPolicy {
  topology: CollaborationTopology;
  allowCrossOrgRooms: boolean;
  allowGuestReviewers: boolean;
  realTimePresence: boolean;
  asyncMinuteThreads: boolean;
  supportedModes: WorkMode[];
}

export interface NavigationEmphasis {
  primaryHome: 'dashboard' | 'desk-executive' | 'desk-secretary';
  pinnedModules: ('correspondence' | 'matters' | 'documents' | 'scan' | 'connect' | 'meetings' | 'approvals' | 'tasks' | 'calendar' | 'reports' | 'archive')[];
  defaultDocCanvas: 'white' | 'paper' | 'sage' | 'dark';
  defaultTheme: 'dark' | 'light' | 'paper' | 'soft';
}

export interface OfficeWorkspaceSchema {
  schemaVersion: 1;
  id: string;
  label: string;
  shortLabel: string;
  tagline: string;
  posture: OrgPosture;
  sectorHint: SectorKey;
  workMode: WorkMode;
  imageUrl?: string;
  sync: SyncPolicy;
  governance: GovernancePolicy;
  collaboration: CollaborationPolicy;
  navigation: NavigationEmphasis;
  recommendedRoles: string[];
  highlights: string[];
}

export const OFFICE_WORK_MODES: { value: WorkMode; label: string; shortLabel: string; summary: string }[] = [
  { value: 'hybrid', label: 'Hybrid Office', shortLabel: 'Hybrid', summary: 'Balances live office collaboration with resilient offline queues.' },
  { value: 'online', label: 'Connected Cloud', shortLabel: 'Online', summary: 'Real-time sync, live presence, and instant inter-org routing.' },
  { value: 'remote', label: 'Remote Distributed', shortLabel: 'Remote', summary: 'Async-first minutes, clear deadlines, low-friction reviews.' },
  { value: 'offline', label: 'Offline Field Ops', shortLabel: 'Offline', summary: 'Encrypted local-first snapshots designed for intermittent networks.' },
  { value: 'airgapped', label: 'Sovereign Air-Gapped', shortLabel: 'Sovereign', summary: 'Strict on-device containment with zero automatic cloud egress.' },
];

export const OFFICE_SCHEMAS: readonly OfficeWorkspaceSchema[] = [
  {
    schemaVersion: 1,
    id: 'gov-sovereign-hybrid',
    label: 'Government Ministry & Public Registry',
    shortLabel: 'Government',
    tagline: 'Statutory registry discipline with strict classification, official minuting, and resilient hybrid sync.',
    posture: 'government',
    sectorHint: 'government',
    workMode: 'hybrid',
    imageUrl: STUDIO_ASSETS.govRegistry,
    sync: {
      mode: 'hybrid',
      autoSyncIntervalSec: 30,
      offlineCacheDays: 14,
      prefetchPriority: ['inbox', 'matters', 'documents', 'meetings', 'archive'],
      conflictPolicy: 'manual_review',
      allowOfflineDrafting: true,
      allowOfflineApprovals: false,
      bandwidthProfile: 'resilient_low',
    },
    governance: {
      classificationLevels: ['Open', 'Restricted', 'Confidential', 'Secret'],
      defaultRetentionYears: 25,
      signaturePosture: 'statutory_seal',
      auditGranularity: 'forensic',
      encryptionTier: 'org_managed_key',
      externalSharingAllowed: false,
      requireReasonOnDownload: true,
      watermarkSensitiveDocs: true,
    },
    collaboration: {
      topology: 'inter_agency',
      allowCrossOrgRooms: true,
      allowGuestReviewers: false,
      realTimePresence: true,
      asyncMinuteThreads: true,
      supportedModes: ['online', 'hybrid', 'offline', 'airgapped'],
    },
    navigation: {
      primaryHome: 'desk-secretary',
      pinnedModules: ['correspondence', 'matters', 'approvals', 'documents', 'archive', 'reports'],
      defaultDocCanvas: 'paper',
      defaultTheme: 'dark',
    },
    recommendedRoles: ['Organisation Admin', 'Executive', 'Secretary', 'Records Officer', 'Department Head'],
    highlights: [
      'Central file numbering & jurisdictional retention',
      'Four-tier records classification & download justification',
      'Offline drafting with online-verified executive approvals',
    ],
  },
  {
    schemaVersion: 1,
    id: 'private-executive-cloud',
    label: 'Private Enterprise & Executive Suite',
    shortLabel: 'Private',
    tagline: 'High-velocity corporate workspace built for decisions, partner rooms, native Word/Sheet/PDF editing, and global teams.',
    posture: 'private',
    sectorHint: 'corporate',
    workMode: 'online',
    imageUrl: STUDIO_ASSETS.hybridOffice,
    sync: {
      mode: 'online',
      autoSyncIntervalSec: 10,
      offlineCacheDays: 7,
      prefetchPriority: ['documents', 'tasks', 'meetings', 'inbox'],
      conflictPolicy: 'client_merge',
      allowOfflineDrafting: true,
      allowOfflineApprovals: true,
      bandwidthProfile: 'full',
    },
    governance: {
      classificationLevels: ['Public', 'Internal', 'Confidential', 'Board Restricted'],
      defaultRetentionYears: 7,
      signaturePosture: 'multi_step_chain',
      auditGranularity: 'standard',
      encryptionTier: 'standard_tls',
      externalSharingAllowed: true,
      requireReasonOnDownload: false,
      watermarkSensitiveDocs: false,
    },
    collaboration: {
      topology: 'partner_room',
      allowCrossOrgRooms: true,
      allowGuestReviewers: true,
      realTimePresence: true,
      asyncMinuteThreads: true,
      supportedModes: ['online', 'hybrid', 'remote', 'offline'],
    },
    navigation: {
      primaryHome: 'dashboard',
      pinnedModules: ['documents', 'connect', 'approvals', 'tasks', 'meetings', 'reports'],
      defaultDocCanvas: 'white',
      defaultTheme: 'dark',
    },
    recommendedRoles: ['Organisation Admin', 'Executive', 'Department Head', 'Staff'],
    highlights: [
      'Partner rooms with controlled guest reviewers',
      'Native Word, Sheet & PDF authoring with instant merge',
      'Fast multi-step sign-off chains across departments',
    ],
  },
  {
    schemaVersion: 1,
    id: 'hybrid-distributed-collab',
    label: 'Hybrid & Remote Distributed Office',
    shortLabel: 'Hybrid',
    tagline: 'Async-first operating rhythm uniting in-person headquarters, remote contributors, and mobile field leadership.',
    posture: 'hybrid_public_private',
    sectorHint: 'corporate',
    workMode: 'remote',
    imageUrl: STUDIO_ASSETS.civicWorkspace,
    sync: {
      mode: 'remote',
      autoSyncIntervalSec: 20,
      offlineCacheDays: 14,
      prefetchPriority: ['tasks', 'documents', 'meetings', 'inbox', 'matters'],
      conflictPolicy: 'client_merge',
      allowOfflineDrafting: true,
      allowOfflineApprovals: true,
      bandwidthProfile: 'metered',
    },
    governance: {
      classificationLevels: ['Public', 'Internal', 'Confidential', 'Highly Confidential'],
      defaultRetentionYears: 10,
      signaturePosture: 'multi_step_chain',
      auditGranularity: 'standard',
      encryptionTier: 'org_managed_key',
      externalSharingAllowed: true,
      requireReasonOnDownload: false,
      watermarkSensitiveDocs: true,
    },
    collaboration: {
      topology: 'partner_room',
      allowCrossOrgRooms: true,
      allowGuestReviewers: true,
      realTimePresence: true,
      asyncMinuteThreads: true,
      supportedModes: ['hybrid', 'remote', 'online', 'offline'],
    },
    navigation: {
      primaryHome: 'dashboard',
      pinnedModules: ['tasks', 'documents', 'meetings', 'calendar', 'connect', 'correspondence'],
      defaultDocCanvas: 'sage',
      defaultTheme: 'dark',
    },
    recommendedRoles: ['Executive', 'Department Head', 'Secretary', 'Staff'],
    highlights: [
      'Eye-comfort Sage reading default for long screen sessions',
      'Async decision queues so no timezone blocks progress',
      'Thumb-first phone capture synced seamlessly to desktop',
    ],
  },
  {
    schemaVersion: 1,
    id: 'offline-field-resilient',
    label: 'Offline & Field Operations',
    shortLabel: 'Field Ops',
    tagline: 'Built for low-bandwidth regions, mobile inspections, and uninterrupted local document & scan capture.',
    posture: 'ngo',
    sectorHint: 'ngo',
    workMode: 'offline',
    sync: {
      mode: 'offline',
      autoSyncIntervalSec: 120,
      offlineCacheDays: 30,
      prefetchPriority: ['inbox', 'documents', 'tasks', 'matters', 'meetings'],
      conflictPolicy: 'manual_review',
      allowOfflineDrafting: true,
      allowOfflineApprovals: false,
      bandwidthProfile: 'resilient_low',
    },
    governance: {
      classificationLevels: ['Public', 'Internal', 'Field Restricted', 'Confidential'],
      defaultRetentionYears: 10,
      signaturePosture: 'advisory',
      auditGranularity: 'standard',
      encryptionTier: 'zero_trust_e2e',
      externalSharingAllowed: true,
      requireReasonOnDownload: false,
      watermarkSensitiveDocs: false,
    },
    collaboration: {
      topology: 'inter_agency',
      allowCrossOrgRooms: true,
      allowGuestReviewers: false,
      realTimePresence: false,
      asyncMinuteThreads: true,
      supportedModes: ['offline', 'hybrid', 'remote'],
    },
    navigation: {
      primaryHome: 'dashboard',
      pinnedModules: ['scan', 'documents', 'correspondence', 'tasks', 'calendar'],
      defaultDocCanvas: 'paper',
      defaultTheme: 'paper',
    },
    recommendedRoles: ['Organisation Admin', 'Records Officer', 'Department Head', 'Staff'],
    highlights: [
      '30-day encrypted local cache with resilient outbox replay',
      'Camera Scan & OCR prioritised for paper-heavy field work',
      'Zero-loss conflict review queue when connectivity returns',
    ],
  },
  {
    schemaVersion: 1,
    id: 'sovereign-airgapped',
    label: 'Sovereign & High-Security Chamber',
    shortLabel: 'Sovereign',
    tagline: 'Maximum confidentiality for legal, regulatory, healthcare, or defence chambers requiring immutable audit trails.',
    posture: 'healthcare',
    sectorHint: 'healthcare',
    workMode: 'airgapped',
    imageUrl: STUDIO_ASSETS.orbitalEmblem,
    sync: {
      mode: 'airgapped',
      autoSyncIntervalSec: 0,
      offlineCacheDays: 90,
      prefetchPriority: ['matters', 'documents', 'archive', 'inbox'],
      conflictPolicy: 'immutable_append',
      allowOfflineDrafting: true,
      allowOfflineApprovals: false,
      bandwidthProfile: 'resilient_low',
    },
    governance: {
      classificationLevels: ['Internal', 'Confidential', 'Privileged', 'Top Restricted'],
      defaultRetentionYears: 30,
      signaturePosture: 'cryptographic_quorum',
      auditGranularity: 'forensic',
      encryptionTier: 'zero_trust_e2e',
      externalSharingAllowed: false,
      requireReasonOnDownload: true,
      watermarkSensitiveDocs: true,
    },
    collaboration: {
      topology: 'intra_org',
      allowCrossOrgRooms: false,
      allowGuestReviewers: false,
      realTimePresence: false,
      asyncMinuteThreads: true,
      supportedModes: ['airgapped', 'offline'],
    },
    navigation: {
      primaryHome: 'desk-executive',
      pinnedModules: ['matters', 'archive', 'approvals', 'documents', 'correspondence'],
      defaultDocCanvas: 'dark',
      defaultTheme: 'dark',
    },
    recommendedRoles: ['Super Admin', 'Organisation Admin', 'Executive', 'Records Officer'],
    highlights: [
      'Append-only forensic audit log with quorum sign-off posture',
      'Zero automatic external egress; local-first verification',
      'Mandatory document watermarking & download justification',
    ],
  },
  {
    schemaVersion: 1,
    id: 'secondary-school-ops',
    label: 'Secondary School & College',
    shortLabel: 'Secondary',
    tagline: 'Lesson notes, CA sheets, termly report cards, bursary fee clearance, and parent circulars.',
    posture: 'education',
    sectorHint: 'education',
    workMode: 'hybrid',
    imageUrl: STUDIO_ASSETS.zenLibrary,
    sync: {
      mode: 'hybrid',
      autoSyncIntervalSec: 45,
      offlineCacheDays: 14,
      prefetchPriority: ['documents', 'meetings', 'inbox', 'tasks'],
      conflictPolicy: 'manual_review',
      allowOfflineDrafting: true,
      allowOfflineApprovals: false,
      bandwidthProfile: 'resilient_low',
    },
    governance: {
      classificationLevels: ['Public', 'Staff Only', 'Student Restricted', 'Exam Confidential'],
      defaultRetentionYears: 15,
      signaturePosture: 'multi_step_chain',
      auditGranularity: 'standard',
      encryptionTier: 'org_managed_key',
      externalSharingAllowed: false,
      requireReasonOnDownload: true,
      watermarkSensitiveDocs: true,
    },
    collaboration: {
      topology: 'intra_org',
      allowCrossOrgRooms: false,
      allowGuestReviewers: false,
      realTimePresence: true,
      asyncMinuteThreads: true,
      supportedModes: ['hybrid', 'online', 'offline'],
    },
    navigation: {
      primaryHome: 'dashboard',
      pinnedModules: ['documents', 'approvals', 'reports', 'meetings', 'correspondence'],
      defaultDocCanvas: 'paper',
      defaultTheme: 'paper',
    },
    recommendedRoles: ['Organisation Admin', 'Executive', 'Department Head', 'Secretary', 'Staff'],
    highlights: [
      'Lesson note vetting & termly report card workflows',
      'Bursary fee clearance check before exam access',
      'Exam Confidential isolation for CA & score sheets',
    ],
  },
  {
    schemaVersion: 1,
    id: 'tertiary-academic-senate',
    label: 'Tertiary Institution (Uni / Poly / CoE)',
    shortLabel: 'Tertiary',
    tagline: 'Result pipelines (Lecturer → HOD → Dean → Senate), Senate papers, transcripts & academic clearance.',
    posture: 'education',
    sectorHint: 'education',
    workMode: 'online',
    imageUrl: STUDIO_ASSETS.editorialAtrium,
    sync: {
      mode: 'online',
      autoSyncIntervalSec: 20,
      offlineCacheDays: 7,
      prefetchPriority: ['matters', 'meetings', 'documents', 'archive'],
      conflictPolicy: 'immutable_append',
      allowOfflineDrafting: true,
      allowOfflineApprovals: false,
      bandwidthProfile: 'full',
    },
    governance: {
      classificationLevels: ['Public', 'Internal', 'Academic Restricted', 'Senate Secret'],
      defaultRetentionYears: 50,
      signaturePosture: 'cryptographic_quorum',
      auditGranularity: 'forensic',
      encryptionTier: 'org_managed_key',
      externalSharingAllowed: false,
      requireReasonOnDownload: true,
      watermarkSensitiveDocs: true,
    },
    collaboration: {
      topology: 'inter_agency',
      allowCrossOrgRooms: true,
      allowGuestReviewers: true,
      realTimePresence: true,
      asyncMinuteThreads: true,
      supportedModes: ['online', 'hybrid', 'offline'],
    },
    navigation: {
      primaryHome: 'desk-executive',
      pinnedModules: ['approvals', 'documents', 'matters', 'archive', 'reports'],
      defaultDocCanvas: 'paper',
      defaultTheme: 'dark',
    },
    recommendedRoles: ['Super Admin', 'Organisation Admin', 'Executive', 'Department Head', 'Records Officer'],
    highlights: [
      'Result pipeline: Lecturer → HOD → Dean → Senate',
      'Permanent transcript verification & matriculation rolls',
      'Senate Secret isolation & 50-year archival retention',
    ],
  },
];

const SCHEMA_KEY = 'cortexa.office.schema.v1';
const WORKMODE_KEY = 'cortexa.office.workmode.v1';
export const OFFICE_SCHEMA_EVENT = 'cortexa:office-schema-change';

export function resolveOfficeSchema(sectorKey?: string | null, preferredId?: string | null): OfficeWorkspaceSchema {
  if (preferredId) {
    const exact = OFFICE_SCHEMAS.find((s) => s.id === preferredId);
    if (exact) return exact;
  }
  if (sectorKey) {
    const bySector = OFFICE_SCHEMAS.find((s) => s.sectorHint === sectorKey);
    if (bySector) return bySector;
  }
  return OFFICE_SCHEMAS[2]; // Hybrid & Remote Distributed default
}

export function getActiveOfficeSchemaId(sectorKey?: string | null): string {
  try {
    const saved = window.localStorage.getItem(SCHEMA_KEY);
    if (saved && OFFICE_SCHEMAS.some((s) => s.id === saved)) return saved;
  } catch { /* ignore */ }
  return resolveOfficeSchema(sectorKey).id;
}

export function getActiveOfficeSchema(sectorKey?: string | null): OfficeWorkspaceSchema {
  return resolveOfficeSchema(sectorKey, getActiveOfficeSchemaId(sectorKey));
}

export function setActiveOfficeSchema(id: string): void {
  try {
    window.localStorage.setItem(SCHEMA_KEY, id);
  } catch { /* ignore */ }
  const found = OFFICE_SCHEMAS.find((s) => s.id === id);
  if (found) {
    try {
      window.localStorage.setItem(WORKMODE_KEY, found.workMode);
    } catch { /* ignore */ }
  }
  window.dispatchEvent(new CustomEvent(OFFICE_SCHEMA_EVENT, { detail: { id } }));
}

export function getActiveWorkMode(sectorKey?: string | null): WorkMode {
  try {
    const saved = window.localStorage.getItem(WORKMODE_KEY) as WorkMode | null;
    if (saved && OFFICE_WORK_MODES.some((m) => m.value === saved)) return saved;
  } catch { /* ignore */ }
  return getActiveOfficeSchema(sectorKey).workMode;
}

export function setActiveWorkMode(mode: WorkMode): void {
  try {
    window.localStorage.setItem(WORKMODE_KEY, mode);
  } catch { /* ignore */ }
  window.dispatchEvent(new CustomEvent(OFFICE_SCHEMA_EVENT, { detail: { mode } }));
}

export function exportSchemaJson(schema: OfficeWorkspaceSchema, modeOverride?: WorkMode): string {
  const out: OfficeWorkspaceSchema = modeOverride
    ? { ...schema, workMode: modeOverride, sync: { ...schema.sync, mode: modeOverride } }
    : schema;
  return JSON.stringify(out, null, 2);
}
