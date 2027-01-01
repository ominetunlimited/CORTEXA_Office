/* ==========================================================================
   CORTEXA OFFICE — UNIFIED ORGANISATION BRANDING & STATE-OF-THE-ART GALLERY
   --------------------------------------------------------------------------
   Organisation branding is configured strictly INSIDE the app (Organisation
   Admin → Organisation & branding). Once saved, it automatically reflects in
   strategic places across the workspace (each individually toggleable):
     - Organisation Home Page (Dashboard "Clarity first..." hero + logo frame)
     - Public Sign-in / "Welcome back" page (logo, name, descriptor, accent)
     - Workspace header & navigation crumb
     - Lock Screen
     - Reports & compiled document letterheads
   Also exports the curated 12-image architectural gallery (used on the Lock
   Screen, rotating 5-image Welcome Back showcase, and Ominet Admin Centre).
   ========================================================================== */

import { STUDIO_ASSETS } from './studio-assets';

export interface OrgLogoPlacements {
  home: boolean;
  signIn: boolean;
  header: boolean;
  lock: boolean;
  reports: boolean;
}

export interface OrgBranding {
  name: string;
  desc: string;
  accent: string;
  logo: string; // data:image/... or URL
  heroBg: string; // '' = default Direction 03 orbital navy, or '#rrggbb'
  heroAccent: string; // '' = follows accent / cyan default, or '#rrggbb'
  heroBanner: string; // optional cropped background image data URL
  placements: OrgLogoPlacements;
  updatedAt?: string;
}

export const ORG_BRANDING_EVENT = 'cortexa:org-branding-changed';
const BRAND_KEY = 'cortexa.signin-brand';
export const DEFAULT_BRAND_ACCENT = '#0b8cd0';
export const DEFAULT_HERO_BG = '#170f42';

export const DEFAULT_PLACEMENTS: OrgLogoPlacements = {
  home: true,
  signIn: true,
  header: true,
  lock: true,
  reports: true,
};

export const BRAND_ACCENTS = [
  '#0b8cd0',
  '#170f42',
  '#0b8c78',
  '#a76a24',
  '#4d45a1',
  '#bc3d35',
  '#167b60',
  '#05e1f7',
];

export const HERO_COLOR_PRESETS: { label: string; bg: string; accent: string }[] = [
  { label: 'Orbital Indigo', bg: '#170f42', accent: '#05e1f7' },
  { label: 'Civic Emerald', bg: '#0c3b34', accent: '#4ce0b3' },
  { label: 'Sovereign Slate', bg: '#142538', accent: '#60b8f0' },
  { label: 'Royal Plum', bg: '#2d1442', accent: '#d8a4ff' },
  { label: 'Forest Bronze', bg: '#1e2c24', accent: '#e0b35c' },
  { label: 'Burgundy Crest', bg: '#3e1421', accent: '#f5a87a' },
  { label: 'Warm Sandstone', bg: '#efe7d8', accent: '#8a5216' },
  { label: 'Clean Frost', bg: '#eef3f7', accent: '#0b6ea8' },
];

export const LOGO_MIME_TYPES = ['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp'];

/* 12 curated state-of-the-art images generated for CORTEXA Office */
export const STUDIO_IMAGE_GALLERY: { key: string; label: string; src: string; caption: string; group: 'Architecture' | 'Executive' | 'Spaces' }[] = [
  {
    key: 'midnight-geometry',
    label: 'Midnight Atrium',
    src: STUDIO_ASSETS.midnightGeometry,
    caption: 'Calm twilight glass atrium',
    group: 'Architecture',
  },
  {
    key: 'zen-library',
    label: 'Records Sanctuary',
    src: STUDIO_ASSETS.zenLibrary,
    caption: 'Travertine arches & daylight library',
    group: 'Spaces',
  },
  {
    key: 'lagos-skyline',
    label: 'Civic Dawn',
    src: STUDIO_ASSETS.lagosSkyline,
    caption: 'Waterfront civic headquarters at sunrise',
    group: 'Architecture',
  },
  {
    key: 'obsidian-boardroom',
    label: 'Executive Dusk',
    src: STUDIO_ASSETS.obsidianBoardroom,
    caption: 'Quiet minimalist boardroom suite',
    group: 'Executive',
  },
  {
    key: 'botanical-courtyard',
    label: 'Courtyard Oasis',
    src: STUDIO_ASSETS.botanicalCourtyard,
    caption: 'Concrete colonnade & reflection pool',
    group: 'Spaces',
  },
  {
    key: 'quantum-horizon',
    label: 'Prism Geometry',
    src: STUDIO_ASSETS.quantumHorizon,
    caption: 'Layered indigo & teal glass planes',
    group: 'Architecture',
  },
  {
    key: 'orbital-emblem',
    label: 'Orbital Emblem',
    src: STUDIO_ASSETS.orbitalEmblem,
    caption: 'Signature architectural orbital artwork',
    group: 'Executive',
  },
  {
    key: 'civic-workspace',
    label: 'Civic Workspace',
    src: STUDIO_ASSETS.civicWorkspace,
    caption: 'Modern collaborative civic hall',
    group: 'Spaces',
  },
  {
    key: 'hybrid-office',
    label: 'Hybrid Studio',
    src: STUDIO_ASSETS.hybridOffice,
    caption: 'Connected hybrid workplace architecture',
    group: 'Spaces',
  },
  {
    key: 'gov-registry',
    label: 'Sovereign Registry',
    src: STUDIO_ASSETS.govRegistry,
    caption: 'Structured public registry interior',
    group: 'Executive',
  },
  {
    key: 'editorial-atrium',
    label: 'Editorial Atrium',
    src: STUDIO_ASSETS.editorialAtrium,
    caption: 'Warm architectural welcome gallery',
    group: 'Architecture',
  },
  {
    key: 'architecture-office',
    label: 'Glass Pavilion',
    src: STUDIO_ASSETS.architectureOffice,
    caption: 'Contemporary institutional pavilion',
    group: 'Architecture',
  },
];

/* 5 distinct rotating office graphics shown on the "Welcome back" sign-in page */
export const WELCOME_BACK_SHOWCASE = [
  STUDIO_IMAGE_GALLERY[0], // Midnight Atrium
  STUDIO_IMAGE_GALLERY[2], // Civic Dawn
  STUDIO_IMAGE_GALLERY[1], // Records Sanctuary
  STUDIO_IMAGE_GALLERY[3], // Executive Dusk
  STUDIO_IMAGE_GALLERY[4], // Courtyard Oasis
];

function isHex(val: unknown): val is string {
  return typeof val === 'string' && /^#[0-9a-f]{6}$/i.test(val);
}

function isSafeImg(val: unknown): val is string {
  return typeof val === 'string' && (val.startsWith('data:image/') || val.startsWith('http') || val.startsWith('/'));
}

/** Auto-selects light or dark legible text contrast for any custom hero background colour. */
export function isLightColor(hex: string): boolean {
  if (!isHex(hex)) return false;
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.62;
}

/** Builds a rich CSS gradient background from a single chosen organisation colour. */
export function buildHeroGradient(hex: string): string {
  const base = isHex(hex) ? hex : DEFAULT_HERO_BG;
  const r = parseInt(base.slice(1, 3), 16);
  const g = parseInt(base.slice(3, 5), 16);
  const b = parseInt(base.slice(5, 7), 16);
  const light = isLightColor(base);
  const d = (n: number, f: number) => Math.max(0, Math.min(255, Math.round(n * f)));
  const deep = `rgb(${d(r, light ? 0.92 : 0.64)}, ${d(g, light ? 0.92 : 0.64)}, ${d(b, light ? 0.92 : 0.72)})`;
  const glow = light
    ? `rgba(${d(r, 0.75)}, ${d(g, 0.8)}, ${d(b, 0.9)}, 0.18)`
    : `rgba(${Math.min(255, r + 40)}, ${Math.min(255, g + 70)}, ${Math.min(255, b + 90)}, 0.24)`;
  return `radial-gradient(circle at 86% 24%, ${glow}, transparent 42%), linear-gradient(128deg, ${deep} 0%, ${base} 56%, ${deep} 100%)`;
}

export function loadOrgBranding(): OrgBranding {
  try {
    const raw = window.localStorage.getItem(BRAND_KEY);
    if (!raw) {
      return {
        name: '', desc: '', accent: DEFAULT_BRAND_ACCENT, logo: '',
        heroBg: '', heroAccent: '', heroBanner: '',
        placements: { ...DEFAULT_PLACEMENTS },
      };
    }
    const v = JSON.parse(raw) as Partial<OrgBranding>;
    return {
      name: typeof v.name === 'string' ? v.name.slice(0, 64) : '',
      desc: typeof v.desc === 'string' ? v.desc.slice(0, 80) : '',
      accent: isHex(v.accent) ? v.accent : DEFAULT_BRAND_ACCENT,
      logo: isSafeImg(v.logo) ? v.logo : '',
      heroBg: isHex(v.heroBg) ? v.heroBg : '',
      heroAccent: isHex(v.heroAccent) ? v.heroAccent : '',
      heroBanner: isSafeImg(v.heroBanner) ? v.heroBanner : '',
      placements: { ...DEFAULT_PLACEMENTS, ...(v.placements ?? {}) },
      updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : undefined,
    };
  } catch {
    return {
      name: '', desc: '', accent: DEFAULT_BRAND_ACCENT, logo: '',
      heroBg: '', heroAccent: '', heroBanner: '',
      placements: { ...DEFAULT_PLACEMENTS },
    };
  }
}

export function hasCustomOrgBranding(b?: OrgBranding): boolean {
  const cur = b ?? loadOrgBranding();
  return Boolean(cur.logo || cur.name.trim() || cur.heroBg || cur.heroBanner);
}

export function saveOrgBranding(next: OrgBranding): void {
  const clean: OrgBranding = {
    name: next.name.trim().slice(0, 64),
    desc: next.desc.trim().slice(0, 80),
    accent: isHex(next.accent) ? next.accent : DEFAULT_BRAND_ACCENT,
    logo: next.logo,
    heroBg: isHex(next.heroBg) ? next.heroBg : '',
    heroAccent: isHex(next.heroAccent) ? next.heroAccent : '',
    heroBanner: isSafeImg(next.heroBanner) ? next.heroBanner : '',
    placements: { ...DEFAULT_PLACEMENTS, ...(next.placements ?? {}) },
    updatedAt: new Date().toISOString(),
  };
  try {
    window.localStorage.setItem(BRAND_KEY, JSON.stringify(clean));
    document.documentElement.style.setProperty('--cx-org-accent', clean.accent);
    window.dispatchEvent(new CustomEvent(ORG_BRANDING_EVENT));
  } catch { /* ignore */ }
}

export function clearOrgBranding(): void {
  try {
    window.localStorage.removeItem(BRAND_KEY);
    document.documentElement.style.removeProperty('--cx-org-accent');
    window.dispatchEvent(new CustomEvent(ORG_BRANDING_EVENT));
  } catch { /* ignore */ }
}

export function brandInitials(name: string): string {
  return (name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('') || 'CX').toUpperCase();
}

/** Single source of truth for the active organisation logo across header, desks, jackets, and issued PDFs. */
export function resolveOrgLogo(org?: { logoUrl?: string | null } | null): string {
  const b = loadOrgBranding();
  if (b.logo && isSafeImg(b.logo)) return b.logo;
  if (org?.logoUrl && isSafeImg(org.logoUrl)) return org.logoUrl;
  return '';
}

