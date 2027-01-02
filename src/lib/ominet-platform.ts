import { LOCAL_SUITES } from './suites';
import { STUDIO_ASSETS } from './studio-assets';

/* ==========================================================================
   OMINET DIGITAL — PLATFORM ADMIN CENTRE DATA STORE
   --------------------------------------------------------------------------
   Platform-level multi-tenant operator console for Ominet Digital managing
   client organisations, plans, seat allocations, global schemas, platform
   operators, security policies, and the honest engineering readiness queue.
   Persists locally in `cortexa.ominet.platform.v1` and mirrors the planned
   Supabase `platform_*` super-admin tables.
   ========================================================================== */

import type { OrgPosture, WorkMode } from './office-schemas';
import { hashSecret, verifySecret } from './security';

export type PlanTier = 'Community' | 'Growth' | 'Enterprise' | 'Sovereign';
export type TenantStatus = 'Active' | 'Trial' | 'Suspended';
export type OperatorRole = 'Platform Owner' | 'Security Auditor' | 'Support Engineer' | 'Onboarding Lead';

export interface PlatformTenant {
  id: string;
  name: string;
  code: string;
  posture: OrgPosture;
  workMode: WorkMode;
  plan: PlanTier;
  status: TenantStatus;
  seatsUsed: number;
  seatLimit: number;
  storageGb: number;
  currency: string;
  adminEmail: string;
  country: string;
  createdAt: string;
}

export interface PlatformOperator {
  id: string;
  name: string;
  email: string;
  role: OperatorRole;
  canViewCharts: boolean;
  canManageTenants: boolean;
  canManageTokens: boolean;
  active: boolean;
  addedAt: string;
}

export interface PlatformPolicy {
  enforceAutoChatEviction: boolean;
  requireMfaForAdmins: boolean;
  requireAccessTokensForFinance: boolean;
  defaultTokenExpiryHours: number;
  offlineSnapshotMaxDays: number;
  allowCrossOrgConnect: boolean;
  retentionMinimumYears: number;
}

export interface PlatformAuditItem {
  id: string;
  actor: string;
  action: string;
  target: string;
  at: string;
}

export type CurrencyCode = 'NGN' | 'USD' | 'GBP' | 'EUR';
export type FeatureStatus = 'enabled' | 'beta' | 'plan-gated' | 'disabled';
export type BlogCategory = 'Product Update' | 'Guide' | 'Announcement' | 'Security' | 'Case Study';
export type BlogStatus = 'draft' | 'published' | 'scheduled';

export interface PlanConfig {
  id: string;
  tier: string;
  tagline: string;
  monthlyPrice: number;
  annualPrice: number;
  currency: CurrencyCode;
  freeTrialDays: number;
  graceDays: number;
  requireCardForTrial: boolean;
  maxSeats: number; // 0 = unlimited
  storageLabel: string;
  highlighted: boolean;
  active: boolean;
  features: string[]; // feature keys included
}

export interface PaymentGateway {
  id: string;
  name: string;
  enabled: boolean;
  mode: 'test' | 'live';
  currencies: string;
  note: string;
}

export interface PromoCode {
  id: string;
  code: string;
  percentOff: number;
  maxUses: number;
  usedCount: number;
  expiresAt: string;
  active: boolean;
}

export interface PaymentConfig {
  defaultCurrency: CurrencyCode;
  vatPercent: number;
  invoicePrefix: string;
  settlementDays: number;
  billingEmail: string;
  gateways: PaymentGateway[];
  bankDetails: {
    bankName: string;
    accountName: string;
    accountNumber: string;
    note: string;
  };
  promos: PromoCode[];
}

export interface FeatureFlag {
  id: string;
  key: string;
  name: string;
  area: string;
  description: string;
  status: FeatureStatus;
  rolloutPercent: number;
}

export interface BlogPost {
  id: string;
  title: string;
  slug: string;
  category: BlogCategory;
  author: string;
  excerpt: string;
  body: string;
  coverImage: string;
  status: BlogStatus;
  featured: boolean;
  readMinutes: number;
  publishedAt: string;
  updatedAt: string;
}

export interface PublicCatalog {
  plans: PlanConfig[];
  blog: BlogPost[];
  currency: CurrencyCode;
  updatedAt: string;
}

export interface OminetPlatformState {
  tenants: PlatformTenant[];
  operators: PlatformOperator[];
  policies: PlatformPolicy;
  audit: PlatformAuditItem[];
  plans: PlanConfig[];
  payments: PaymentConfig;
  features: FeatureFlag[];
  blog: BlogPost[];
}

const KEY = 'cortexa.ominet.platform.v1';
const PUBLIC_CATALOG_KEY = 'cortexa.ominet.public-catalog.v1';
export const OMINET_EVENT = 'cortexa:ominet-platform-changed';

function emit() {
  try { window.dispatchEvent(new CustomEvent(OMINET_EVENT)); } catch { /* ignore */ }
}

const DEFAULT_STATE: OminetPlatformState = {
  tenants: [
    {
      id: 'org_demo',
      name: 'Meridian Civic Foundation',
      code: 'MCF',
      posture: 'ngo',
      workMode: 'hybrid',
      plan: 'Enterprise',
      status: 'Active',
      seatsUsed: 18,
      seatLimit: 25,
      storageGb: 14.2,
      currency: 'NGN',
      adminEmail: 'admin@meridiancivic.org',
      country: 'NG',
      createdAt: '2026-03-14',
    },
    {
      id: 'ten_min_health',
      name: 'Cross River Ministry of Health',
      code: 'CRMH',
      posture: 'government',
      workMode: 'hybrid',
      plan: 'Sovereign',
      status: 'Active',
      seatsUsed: 112,
      seatLimit: 150,
      storageGb: 86.5,
      currency: 'NGN',
      adminEmail: 'registry@health.gov.example',
      country: 'NG',
      createdAt: '2026-05-02',
    },
    {
      id: 'ten_apex_mfg',
      name: 'Apex Industrial Works Ltd',
      code: 'AIWL',
      posture: 'manufacturing',
      workMode: 'online',
      plan: 'Growth',
      status: 'Active',
      seatsUsed: 34,
      seatLimit: 50,
      storageGb: 22.8,
      currency: 'NGN',
      adminEmail: 'ops@apexworks.example',
      country: 'NG',
      createdAt: '2026-07-19',
    },
    {
      id: 'ten_cedar_hosp',
      name: 'Cedar Valley Specialist Hospital',
      code: 'CVSH',
      posture: 'healthcare',
      workMode: 'online',
      plan: 'Enterprise',
      status: 'Trial',
      seatsUsed: 27,
      seatLimit: 60,
      storageGb: 9.4,
      currency: 'NGN',
      adminEmail: 'director@cedarvalley.example',
      country: 'NG',
      createdAt: '2026-11-08',
    },
    {
      id: 'ten_savanna_uni',
      name: 'Savanna Polytechnic & College',
      code: 'SPC',
      posture: 'education',
      workMode: 'hybrid',
      plan: 'Growth',
      status: 'Active',
      seatsUsed: 46,
      seatLimit: 80,
      storageGb: 31.0,
      currency: 'NGN',
      adminEmail: 'registrar@savannapoly.example',
      country: 'NG',
      createdAt: '2026-09-21',
    },
  ],
  operators: [
    {
      id: 'op_1',
      name: 'Omini Nfawa',
      email: 'omini@ominet.digital',
      role: 'Platform Owner',
      canViewCharts: true,
      canManageTenants: true,
      canManageTokens: true,
      active: true,
      addedAt: '2026-01-10',
    },
    {
      id: 'op_2',
      name: 'Kemi Adeosun',
      email: 'security@ominet.digital',
      role: 'Security Auditor',
      canViewCharts: true,
      canManageTenants: false,
      canManageTokens: true,
      active: true,
      addedAt: '2026-04-05',
    },
    {
      id: 'op_3',
      name: 'Ibrahim Musa',
      email: 'onboarding@ominet.digital',
      role: 'Onboarding Lead',
      canViewCharts: true,
      canManageTenants: true,
      canManageTokens: false,
      active: true,
      addedAt: '2026-08-12',
    },
  ],
  policies: {
    enforceAutoChatEviction: true,
    requireMfaForAdmins: true,
    requireAccessTokensForFinance: true,
    defaultTokenExpiryHours: 24,
    offlineSnapshotMaxDays: 14,
    allowCrossOrgConnect: true,
    retentionMinimumYears: 7,
  },
  audit: [
    { id: 'pa_1', actor: 'Omini Nfawa', action: 'Published Report Schema Engine v1', target: 'All workspaces', at: new Date(Date.now() - 3600000 * 2).toISOString() },
    { id: 'pa_2', actor: 'Kemi Adeosun', action: 'Enabled automatic offboarding chat eviction', target: 'Ecosystem policy', at: new Date(Date.now() - 3600000 * 18).toISOString() },
    { id: 'pa_3', actor: 'Ibrahim Musa', action: 'Provisioned trial tenant', target: 'Cedar Valley Specialist Hospital', at: new Date(Date.now() - 86400000 * 4).toISOString() },
  ],
  plans: [
    {
      id: 'plan_community',
      tier: 'Community',
      tagline: 'Core registry, tasks, notes, and internal chat for small offices.',
      monthlyPrice: 0,
      annualPrice: 0,
      currency: 'NGN',
      freeTrialDays: 0,
      graceDays: 0,
      requireCardForTrial: false,
      maxSeats: 10,
      storageLabel: '5 GB vault',
      highlighted: false,
      active: true,
      features: ['registry', 'office_suite', 'internal_chat', 'org_branding'],
    },
    {
      id: 'plan_growth',
      tier: 'Growth',
      tagline: 'Custom report schemas, adaptive finance, and Connect rooms.',
      monthlyPrice: 45000,
      annualPrice: 450000,
      currency: 'NGN',
      freeTrialDays: 14,
      graceDays: 7,
      requireCardForTrial: false,
      maxSeats: 80,
      storageLabel: '100 GB vault',
      highlighted: true,
      active: true,
      features: ['registry', 'office_suite', 'internal_chat', 'connect', 'report_schemas', 'adaptive_finance', 'scan_ocr', 'org_branding'],
    },
    {
      id: 'plan_enterprise',
      tier: 'Enterprise',
      tagline: 'Access token engine, MFA policies, offline vault, and full charts studio.',
      monthlyPrice: 145000,
      annualPrice: 1450000,
      currency: 'NGN',
      freeTrialDays: 30,
      graceDays: 14,
      requireCardForTrial: false,
      maxSeats: 500,
      storageLabel: '1 TB vault',
      highlighted: false,
      active: true,
      features: ['registry', 'office_suite', 'internal_chat', 'connect', 'report_schemas', 'adaptive_finance', 'charts_studio', 'scan_ocr', 'offline_vault', 'access_tokens', 'org_branding'],
    },
    {
      id: 'plan_sovereign',
      tier: 'Sovereign',
      tagline: 'Forensic audit trail, sovereign retention, and isolated deployment.',
      monthlyPrice: 420000,
      annualPrice: 4200000,
      currency: 'NGN',
      freeTrialDays: 30,
      graceDays: 30,
      requireCardForTrial: false,
      maxSeats: 0,
      storageLabel: 'Dedicated / Air-gapped',
      highlighted: false,
      active: true,
      features: ['registry', 'office_suite', 'internal_chat', 'connect', 'report_schemas', 'adaptive_finance', 'charts_studio', 'scan_ocr', 'offline_vault', 'access_tokens', 'org_branding', 'sovereign_audit'],
    },
  ],
  payments: {
    defaultCurrency: 'NGN',
    vatPercent: 7.5,
    invoicePrefix: 'OMN',
    settlementDays: 2,
    billingEmail: 'billing@ominet.digital',
    gateways: [
      { id: 'gw_paystack', name: 'Paystack', enabled: true, mode: 'test', currencies: 'NGN, USD, GHS, KES', note: 'Server secret keys must be configured in backend environment variables.' },
      { id: 'gw_flutterwave', name: 'Flutterwave', enabled: false, mode: 'test', currencies: 'NGN, USD, GBP, EUR', note: 'Optional multi-currency African payment processor.' },
      { id: 'gw_stripe', name: 'Stripe', enabled: false, mode: 'test', currencies: 'USD, GBP, EUR', note: 'International cards & automated subscription billing.' },
      { id: 'gw_bank', name: 'Direct Bank Transfer / Invoice', enabled: true, mode: 'live', currencies: 'NGN, USD', note: 'Manual reconciliation for government ministries and sovereign contracts.' },
    ],
    bankDetails: {
      bankName: 'Configure institutional settlement bank',
      accountName: 'Ominet Digital Limited',
      accountNumber: 'Set in production billing settings',
      note: 'Include your organisation short code as transfer reference.',
    },
    promos: [
      { id: 'pr_launch', code: 'LAUNCH30', percentOff: 30, maxUses: 100, usedCount: 12, expiresAt: '2027-06-30', active: true },
      { id: 'pr_civic', code: 'CIVIC20', percentOff: 20, maxUses: 50, usedCount: 4, expiresAt: '2027-12-31', active: true },
    ],
  },
  features: [
    { id: 'ft_1', key: 'registry', name: 'Registry & Correspondence', area: 'Core', description: 'Incoming/outgoing registers, reference numbering, and filing.', status: 'enabled', rolloutPercent: 100 },
    { id: 'ft_2', key: 'office_suite', name: 'CORTEXA Word, Sheet & PDF', area: 'Suite', description: 'Built-in document engines with eye-friendly reading modes.', status: 'enabled', rolloutPercent: 100 },
    { id: 'ft_3', key: 'internal_chat', name: 'Office Chat', area: 'Collaboration', description: 'Workspace group chat with instant eviction on offboarding.', status: 'enabled', rolloutPercent: 100 },
    { id: 'ft_4', key: 'connect', name: 'CORTEXA Connect', area: 'Collaboration', description: 'Cross-organisation shared rooms and review channels.', status: 'beta', rolloutPercent: 75 },
    { id: 'ft_5', key: 'report_schemas', name: 'Report Schema Engine', area: 'Reports', description: 'Custom templates and multi-period live report compilation.', status: 'plan-gated', rolloutPercent: 100 },
    { id: 'ft_6', key: 'adaptive_finance', name: 'Adaptive Finance Ledger', area: 'Finance', description: 'Posture-aware financial records restricted by role or token.', status: 'plan-gated', rolloutPercent: 100 },
    { id: 'ft_7', key: 'charts_studio', name: 'Graphs & Charts Studio', area: 'Analytics', description: 'Interactive charts, breakdowns, and exportable visuals.', status: 'plan-gated', rolloutPercent: 100 },
    { id: 'ft_8', key: 'scan_ocr', name: 'Scan & OCR Capture', area: 'Capture', description: 'Camera/import scan pipeline with crop, filters, and filing.', status: 'enabled', rolloutPercent: 100 },
    { id: 'ft_9', key: 'offline_vault', name: 'Encrypted Offline Vault', area: 'Security', description: 'AES-GCM 256-bit local snapshots and offline document access.', status: 'plan-gated', rolloutPercent: 100 },
    { id: 'ft_10', key: 'access_tokens', name: 'Ecosystem Access Tokens', area: 'Security', description: 'Time-bounded elevation tokens for Finance and restricted desks.', status: 'plan-gated', rolloutPercent: 100 },
    { id: 'ft_11', key: 'org_branding', name: 'Custom Org Branding & Hero', area: 'Identity', description: 'Cropped logo uploads, custom Clarity First hero colour, and placements.', status: 'enabled', rolloutPercent: 100 },
    { id: 'ft_12', key: 'sovereign_audit', name: 'Sovereign Audit & Retention', area: 'Governance', description: 'Long-term immutable audit exports and jurisdictional holds.', status: 'plan-gated', rolloutPercent: 100 },
  ],
  blog: [
    {
      id: 'post_1',
      title: 'Introducing Design Direction 03 & Four Working Atmospheres',
      slug: 'design-direction-03-working-atmospheres',
      category: 'Product Update',
      author: 'Ominet Digital Team',
      excerpt: 'CORTEXA Office now pairs Dark Ash, Clear White, Warm Paper, and Soft Contrast with independent eye-friendly reading modes for long documents.',
      body: 'We rebuilt the entire workspace interface from the ground up so public institutions, private firms, and hybrid teams can work for hours with clarity and zero clutter.\n\nEvery organisation can now upload and crop its official logo, choose strategic placements across the home page, sign-in screen, header, lock screen, and compiled reports, and customise the colour of its Clarity First home command panel.\n\nAll updates also ship with our unified Ominet Digital icon system and responsive mobile thumb-zone navigation.',
      coverImage: STUDIO_ASSETS.civicWorkspace,
      status: 'published',
      featured: true,
      readMinutes: 3,
      publishedAt: '2026-12-28',
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'post_2',
      title: 'Office Chat, CORTEXA Connect & Automatic Offboarding Eviction',
      slug: 'office-chat-connect-offboarding',
      category: 'Security',
      author: 'Kemi Adeosun',
      excerpt: 'Staff communicate inside workspace channels and cross-organisation Connect rooms—and are removed instantly the moment they are offboarded.',
      body: 'Internal office communication should never leak through personal messaging apps. With Office Chat built directly into CORTEXA Office, departments and project groups collaborate inside the same governed workspace.\n\nWhen an administrator suspends or offboards a staff member, our security layer immediately removes them from every chat channel and Connect room and revokes any active access tokens.',
      coverImage: STUDIO_ASSETS.hybridOffice,
      status: 'published',
      featured: false,
      readMinutes: 4,
      publishedAt: '2026-12-24',
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'post_3',
      title: 'Universal Report Schemas & Live Multi-Period Compilation',
      slug: 'universal-report-schemas',
      category: 'Guide',
      author: 'Omini Nfawa',
      excerpt: 'Model minutes, monthly briefs, quarterly narratives, annual reviews, or any institutional report once—and compile real workspace figures in seconds.',
      body: 'Every organisation reports differently. Ministries need statutory briefs and minutes; clinics track ward activity; NGOs prepare donor narratives. Our new Report Schema Engine adapts to your structure instead of forcing rigid templates.\n\nCombine it with the Adaptive Finance Ledger and interactive Charts Studio to move seamlessly from daily records to approved, branded executive reports.',
      coverImage: STUDIO_ASSETS.zenLibrary,
      status: 'published',
      featured: false,
      readMinutes: 3,
      publishedAt: '2026-12-19',
      updatedAt: new Date().toISOString(),
    },
  ],
};

export const PLAN_CATALOG: { tier: PlanTier; seats: string; storage: string; highlights: string }[] = [
  { tier: 'Community', seats: 'Up to 10 seats', storage: '5 GB vault', highlights: 'Core registry, tasks, notes, and internal chat.' },
  { tier: 'Growth', seats: 'Up to 80 seats', storage: '100 GB vault', highlights: 'Custom report schemas, adaptive finance, and Connect rooms.' },
  { tier: 'Enterprise', seats: 'Up to 500 seats', storage: '1 TB vault', highlights: 'Access token engine, SSO/MFA policies, and full analytics studio.' },
  { tier: 'Sovereign', seats: 'Unlimited', storage: 'Dedicated / Air-gapped', highlights: 'Forensic audit trail, sovereign retention, and isolated deployment.' },
];

export const READINESS_QUEUE: { item: string; area: string; status: 'Deferred' | 'Verification' | 'Ready'; note: string }[] = [
  { item: 'Nightly database & file backups', area: 'Infrastructure', status: 'Deferred', note: 'Skipped while repository is public. Move to private repo or isolated backup bucket.' },
  { item: 'Cloudflare R2 object storage', area: 'Storage', status: 'Deferred', note: 'Awaiting billing card renewal for live production bucket cutover.' },
  { item: 'Hausa, Yoruba & Igbo localisation', area: 'Language', status: 'Deferred', note: 'Scheduled after core office, chat, and reporting workflows complete.' },
  { item: 'Mailgun / transactional email', area: 'Notifications', status: 'Verification', note: 'Queue and templates built; sending domain and SMTP/API credentials pending.' },
  { item: 'Android & browser push confirmation', area: 'Mobile', status: 'Verification', note: 'Delivery handlers built; live device tap-to-open verification in progress.' },
  { item: 'Cloud storage connectors (12 providers)', area: 'Integrations', status: 'Verification', note: 'Requires live OAuth credentials for end-to-end provider validation.' },
  { item: 'Universal Report Schema Engine', area: 'Reports', status: 'Ready', note: 'Supports any report type, custom schemas, and multi-period live compilation.' },
  { item: 'Adaptive Finance & Chart Studio', area: 'Finance', status: 'Ready', note: 'Posture-aware record types, dynamic fields, and interactive exportable graphs.' },
];

export interface OminetVaultMeta {
  encrypted: boolean;
  algorithm: 'AES-GCM-256';
  mode: 'indexeddb-aes-gcm' | 'fallback';
  lastSealedAt?: string;
}

const VAULT_DB = 'ominet-platform-vault';
const VAULT_ROW_ID = 'platform-state';
const LOCK_KEY = 'cortexa.ominet.lock-hash.v1';

let vDbPromise: Promise<IDBDatabase | null> | null = null;
let cachedKey: CryptoKey | null = null;

function openVaultDb(): Promise<IDBDatabase | null> {
  if (vDbPromise) return vDbPromise;
  vDbPromise = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined' || typeof crypto === 'undefined' || !crypto.subtle) {
        resolve(null);
        return;
      }
      const req = indexedDB.open(VAULT_DB, 1);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('vault')) d.createObjectStore('vault', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('keys')) d.createObjectStore('keys', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return vDbPromise;
}

const wrapIdb = <T,>(r: IDBRequest<T>) =>
  new Promise<T>((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });

async function getOrCreatePlatformKey(): Promise<CryptoKey | null> {
  if (cachedKey) return cachedKey;
  const db = await openVaultDb();
  if (!db) return null;
  try {
    const kStore = db.transaction('keys', 'readonly').objectStore('keys');
    const existing = (await wrapIdb(kStore.get('platform'))) as { key: CryptoKey } | undefined;
    if (existing?.key) {
      cachedKey = existing.key;
      return existing.key;
    }
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const wStore = db.transaction('keys', 'readwrite').objectStore('keys');
    await wrapIdb(wStore.put({ id: 'platform', key }));
    cachedKey = key;
    return key;
  } catch {
    return null;
  }
}

function normalizeState(parsed: Partial<OminetPlatformState> | null | undefined): OminetPlatformState {
  if (!parsed) return DEFAULT_STATE;
  return {
    tenants: parsed.tenants?.length ? parsed.tenants : DEFAULT_STATE.tenants,
    operators: parsed.operators?.length ? parsed.operators : DEFAULT_STATE.operators,
    policies: { ...DEFAULT_STATE.policies, ...(parsed.policies ?? {}) },
    audit: parsed.audit?.length ? parsed.audit : DEFAULT_STATE.audit,
    plans: parsed.plans?.length ? parsed.plans : DEFAULT_STATE.plans,
    payments: parsed.payments ? { ...DEFAULT_STATE.payments, ...parsed.payments, bankDetails: { ...DEFAULT_STATE.payments.bankDetails, ...(parsed.payments.bankDetails ?? {}) } } : DEFAULT_STATE.payments,
    features: parsed.features?.length ? parsed.features : DEFAULT_STATE.features,
    blog: Array.isArray(parsed.blog) ? parsed.blog : DEFAULT_STATE.blog,
  };
}

/** Publishes ONLY non-sensitive public data (active plans & published blog posts) so Welcome.tsx stays live without exposing the encrypted vault. */
export function syncPublicCatalog(state: OminetPlatformState): void {
  try {
    const pub: PublicCatalog = {
      plans: state.plans.filter((p) => p.active),
      blog: state.blog.filter((b) => b.status === 'published').sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)),
      currency: state.payments.defaultCurrency,
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(PUBLIC_CATALOG_KEY, JSON.stringify(pub));
  } catch { /* ignore */ }
}

export function loadPublicCatalog(): PublicCatalog {
  // Plans and posts here are browser-held samples: never show them as real offers on a live deployment.
  if (!LOCAL_SUITES) return { plans: [], blog: [], currency: DEFAULT_STATE.payments.defaultCurrency, updatedAt: '' };
  try {
    const raw = localStorage.getItem(PUBLIC_CATALOG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PublicCatalog>;
      return {
        plans: parsed.plans?.length ? parsed.plans : DEFAULT_STATE.plans.filter((p) => p.active),
        blog: Array.isArray(parsed.blog) ? parsed.blog : DEFAULT_STATE.blog.filter((b) => b.status === 'published'),
        currency: parsed.currency ?? DEFAULT_STATE.payments.defaultCurrency,
        updatedAt: parsed.updatedAt ?? new Date().toISOString(),
      };
    }
  } catch { /* ignore */ }
  return {
    plans: DEFAULT_STATE.plans.filter((p) => p.active),
    blog: DEFAULT_STATE.blog.filter((b) => b.status === 'published'),
    currency: DEFAULT_STATE.payments.defaultCurrency,
    updatedAt: new Date().toISOString(),
  };
}

export function formatPlanPrice(amount: number, currency: CurrencyCode): string {
  if (amount <= 0) return 'Free';
  try {
    return new Intl.NumberFormat('en-NG', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${currency} ${amount.toLocaleString()}`;
  }
}

export function loadOminetState(): OminetPlatformState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_STATE;
    return normalizeState(JSON.parse(raw) as Partial<OminetPlatformState>);
  } catch {
    return DEFAULT_STATE;
  }
}

export function saveOminetState(next: OminetPlatformState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
    syncPublicCatalog(next);
    emit();
  } catch { /* ignore */ }
}

/** Seals the entire Ominet Platform state with AES-GCM 256-bit inside IndexedDB using a non-extractable key. */
export async function saveOminetStateEncrypted(next: OminetPlatformState): Promise<OminetVaultMeta> {
  const sealedAt = new Date().toISOString();
  syncPublicCatalog(next);
  try {
    const db = await openVaultDb();
    const key = await getOrCreatePlatformKey();
    if (db && key) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const payload = new TextEncoder().encode(JSON.stringify(next));
      const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, payload);
      const store = db.transaction('vault', 'readwrite').objectStore('vault');
      await wrapIdb(store.put({ id: VAULT_ROW_ID, iv: iv.buffer as ArrayBuffer, cipher, sealedAt }));
      // Remove any legacy plaintext copy once sealed inside IndexedDB.
      try { localStorage.removeItem(KEY); } catch { /* ignore */ }
      emit();
      return { encrypted: true, algorithm: 'AES-GCM-256', mode: 'indexeddb-aes-gcm', lastSealedAt: sealedAt };
    }
  } catch { /* fall through to fallback */ }
  saveOminetState(next);
  return { encrypted: false, algorithm: 'AES-GCM-256', mode: 'fallback', lastSealedAt: sealedAt };
}

/** Loads and decrypts the Ominet Platform state from IndexedDB, migrating any legacy localStorage record automatically. */
export async function loadOminetStateEncrypted(): Promise<{ state: OminetPlatformState; vault: OminetVaultMeta }> {
  try {
    const db = await openVaultDb();
    const key = await getOrCreatePlatformKey();
    if (db && key) {
      const store = db.transaction('vault', 'readonly').objectStore('vault');
      const row = (await wrapIdb(store.get(VAULT_ROW_ID))) as { iv: ArrayBuffer; cipher: ArrayBuffer; sealedAt: string } | undefined;
      if (row) {
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(row.iv) }, key, row.cipher);
        const parsed = JSON.parse(new TextDecoder().decode(plain)) as Partial<OminetPlatformState>;
        return {
          state: normalizeState(parsed),
          vault: { encrypted: true, algorithm: 'AES-GCM-256', mode: 'indexeddb-aes-gcm', lastSealedAt: row.sealedAt },
        };
      }
      // First run or migration from plaintext localStorage: seal immediately.
      const seed = loadOminetState();
      const meta = await saveOminetStateEncrypted(seed);
      return { state: seed, vault: meta };
    }
  } catch { /* fall through */ }
  return {
    state: loadOminetState(),
    vault: { encrypted: false, algorithm: 'AES-GCM-256', mode: 'fallback' },
  };
}

export function hasCustomOminetLock(): boolean {
  try { return Boolean(localStorage.getItem(LOCK_KEY)); } catch { return false; }
}

export function setOminetLockSecret(secret: string): void {
  try {
    localStorage.setItem(LOCK_KEY, hashSecret(secret));
  } catch { /* ignore */ }
}

export function verifyOminetLockSecret(secret: string, fallbackHash?: string): boolean {
  try {
    const saved = localStorage.getItem(LOCK_KEY);
    if (saved) return verifySecret(secret, saved);
  } catch { /* ignore */ }
  return verifySecret(secret, fallbackHash ?? hashSecret('cortexa'));
}

export function addPlatformAudit(state: OminetPlatformState, actor: string, action: string, target: string): OminetPlatformState {
  return {
    ...state,
    audit: [
      { id: `pa_${Date.now()}`, actor, action, target, at: new Date().toISOString() },
      ...state.audit,
    ].slice(0, 60),
  };
}
