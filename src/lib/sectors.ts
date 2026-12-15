import education from '../config/sectors/education.json';
import government from '../config/sectors/government.json';
import healthcare from '../config/sectors/healthcare.json';
import corporate from '../config/sectors/corporate.json';
import ngo from '../config/sectors/ngo.json';
import manufacturing from '../config/sectors/manufacturing.json';

/* Sector configurations. The JSON files are the single source of truth: the database seed migration is
   generated from them, and this bundle is used before an organisation exists (registration) and in demo
   mode. Once an organisation exists in backend mode its own copy, stored in org_config, is what the app uses. */

export type SectorKey = 'education' | 'government' | 'healthcare' | 'corporate' | 'ngo' | 'manufacturing';

export interface SectorDepartment { key: string; name: string; code: string; recommended: boolean }
export interface SectorConfig {
  sector_key: string; name: string; version: number; description?: string;
  subsectors?: string[];
  structure?: { levels: string[]; alternate?: string[] };
  terminology?: Record<string, string>;
  term_options?: Record<string, string[]>;
  roles?: Record<string, string>;
  departments?: SectorDepartment[];
  modules?: { recommended: string[]; optional: string[] };
  dashboard?: { key: string; title: string }[];
  workflows?: { key: string; name: string; stages: string[] }[];
  document_categories?: string[];
  correspondence_categories?: string[];
  reports?: { key: string; title: string }[];
  onboarding?: { key: string; title: string }[];
  privacy?: Record<string, unknown>;
  lock_screen?: { mode: 'user' | 'fixed'; background?: string };
}

const ALL: Record<SectorKey, SectorConfig> = {
  education: education as SectorConfig, government: government as SectorConfig, healthcare: healthcare as SectorConfig,
  corporate: corporate as SectorConfig, ngo: ngo as SectorConfig, manufacturing: manufacturing as SectorConfig,
};

export const SECTORS: { key: SectorKey; name: string; description: string }[] =
  (Object.keys(ALL) as SectorKey[]).map((key) => ({ key, name: ALL[key].name, description: ALL[key].description ?? '' }));

export const isSectorKey = (k: unknown): k is SectorKey => typeof k === 'string' && k in ALL;
export const bundledSector = (k?: string | null): SectorConfig | null => (isSectorKey(k) ? ALL[k] : null);

const MAP: Record<string, SectorKey> = {
  'Manufacturing': 'manufacturing', 'Manufacturing / Industrial': 'manufacturing', 'Industrial': 'manufacturing', 'Factory': 'manufacturing', 'Processing': 'manufacturing',
  'University': 'education', 'Polytechnic': 'education', 'College': 'education', 'Primary School': 'education', 'Secondary School': 'education',
  'Education / School / University': 'education',
  'Government Ministry': 'government', 'Government Department': 'government', 'Government Agency': 'government', 'Local Government': 'government',
  'Government ministry / department': 'government', 'Public sector agency': 'government', 'Local government / municipality': 'government',
  'Hospital': 'healthcare', 'Healthcare / Hospital / Clinic': 'healthcare',
  'NGO': 'ngo', 'Civil Society Organisation': 'ngo', 'Foundation': 'ngo', 'Non-profit / NGO / Charity': 'ngo',
  'International development organisation': 'ngo', 'Research Institution': 'ngo', 'Research / Think tank': 'ngo',
  'Religious Organisation': 'ngo', 'Faith-based organisation': 'ngo', 'Association / Membership body': 'ngo', 'Professional Association': 'ngo',
};

/** The sector an organisation type most naturally belongs to. Anything not listed (finance, legal, technology,
 *  manufacturing, retail, construction, energy, media, logistics, other) defaults to the general Corporate
 *  configuration until dedicated sector templates exist for them. The administrator can always override it. */
export function sectorForOrgType(t: string): SectorKey { return MAP[t] ?? 'corporate'; }

/** Which sector module governs each navigation route. Routes not listed are always available. */
export const ROUTE_MODULE: Record<string, string> = {
  'desk-secretary': 'secretary', 'desk-executive': 'executive', matters: 'matters', meetings: 'meetings',
  finance: 'finance', deadlines: 'deadlines', announcements: 'announcements', assets: 'assets',
  reports: 'reports', archive: 'archive', contacts: 'contacts', departments: 'departments',
};

export type ModuleState = 'active' | 'locked' | 'off' | 'planned';
