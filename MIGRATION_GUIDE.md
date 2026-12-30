# CORTEXA Office — Design Direction 03 Migration Guide

This guide explains how every redesigned system in this build replaces the previous design system in [`ominetunlimited/CORTEXA_Office`](https://github.com/ominetunlimited/CORTEXA_Office).

---

## 1. Visual System, Atmospheres & Fluid Geometric Motion

| New / Updated File | Replaces / Updates in `CORTEXA_Office` |
|---|---|
| `src/index.css` | Replaces old theme tokens with Design Direction 03 tokens (`Onest`, `Literata`, `DM Mono`), 4 atmospheres (Dark Ash, Clear White, Warm Paper, Soft Contrast), and ambient geometric `@keyframes` (`cx-geo-drift-a`, `cx-geo-drift-b`, `cx-geo-orbit`, `cx-geo-orbit-rev`, `cx-geo-breathe`) respecting `prefers-reduced-motion`. |
| `src/lib/theme.ts` | Manages switching and persisting the active working atmosphere (`cortexa:theme-change`). |
| `src/components/GeometricField.tsx` | Adds calm, dynamically animated vector geometric shapes (`variant="workspace" \| "hero" \| "lock"`). Mount inside `shell.tsx`, `Login.tsx`, `LockScreen.tsx`, and `OminetAdminCentre.tsx`. |
| `src/components/shell.tsx` | Replaces the old navigation shell with the 84px orbital desktop rail, searchable floating workspace drawer, compact mobile top bar, labeled 5-slot thumb-zone bottom dock, breadcrumbs, `GeometricField`, and org-branded header crumb. |

**Migration steps:**
1. Copy `src/index.css`, `src/lib/theme.ts`, and `src/components/GeometricField.tsx`.
2. Replace `src/components/shell.tsx` and keep your existing `StoreProvider` context hooks.
3. Ensure `index.html` loads `Onest`, `Literata`, and `DM Mono` fonts.

---

## 2. Ominet Digital Universal Icon System

| New / Updated File | Purpose |
|---|---|
| `src/components/ominet-icons-data.ts` | Canonical SVG path definitions exported from the Ominet Digital icon system. |
| `src/components/OminetIcon.tsx` | Unified renderer supporting `outline` and `branded` variants. |
| `src/components/icons.tsx` | Drop-in icon exports (`IcHome`, `IcChat`, `IcShield`, `IcLock`, etc.) mapped to the Ominet Digital system. |
| `src/components/welcome-icons.tsx` | Welcome & onboarding graphics using the same icon language. |

**Migration steps:**
1. Copy all four icon files above, overwriting old `src/components/icons.tsx`.
2. Existing imports (`import { IcLock } from '../components/icons'`) continue working with zero call-site changes.

---

## 3. 12 State-of-the-Art Images, Lock Screen & Rotating Welcome Back

All **12 curated architectural images** live in `src/assets/images/`:
1. `lock_midnight_geometry_1798551104515.jpg` — Midnight Atrium *(default lock screen)*
2. `lock_zen_library_1798551105016.jpg` — Records Sanctuary
3. `lock_lagos_skyline_1798551105367.jpg` — Civic Dawn
4. `lock_obsidian_boardroom_1798551105933.jpg` — Executive Dusk
5. `lock_botanical_courtyard_1798551106000.jpg` — Courtyard Oasis
6. `lock_quantum_horizon_1798551106661.jpg` — Prism Geometry *(Ominet Admin Centre hero)*
7. `graphic_orbital_emblem_1798548175799.jpg` — Orbital Emblem
8. `hero_civic_workspace_1798548175454.jpg` — Civic Workspace
9. `graphic_hybrid_office_1798548175213.jpg` — Hybrid Studio
10. `graphic_gov_registry_1798548175294.jpg` — Sovereign Registry
11. `signin_editorial_atrium_1798546616261.jpg` — Editorial Atrium
12. `hero_architecture_office_1798546615523.jpg` — Glass Pavilion

| File | Role |
|---|---|
| `src/lib/studio-assets.ts` | Static ES-import registry for all 12 curated images so Vite bundles, hashes, and serves every image in dev, production, offline PWA, and migrated builds (no raw `/src/assets/...` URLs). |
| `src/lib/org-branding.ts` | Exports `STUDIO_IMAGE_GALLERY` (all 12 images), `WELCOME_BACK_SHOWCASE` (5 rotating images), and the unified branding store (`cortexa.signin-brand`, `ORG_BRANDING_EVENT`). |
| `src/lib/lock.ts` & `src/lib/usePrefs.ts` | Exposes all 12 gallery images + 3 offline gradients (`navy`, `horizon`, `slate`) + custom cropped wallpaper upload, selectable clock styles, privacy shield, widget toggles, optional salted/hashed 4-digit quick PIN, pinned reminder, and colleague desk notes. Defaults to `midnight-geometry`. |
| `src/views/LockScreen.tsx` | Full-bleed animated Ken Burns lock screen with `GeometricField variant="lock"`, org logo/name/accent, live notifications, reminders, upcoming meetings, due tasks, unread Office Chat/Connect counts, colleague desk notes drop-box, privacy blur toggle, quick wallpaper switcher, Caps Lock warning, and password/PIN/biometric unlock. |
| `src/views/Account.tsx` (`LockTab`) | Visual wallpaper gallery grouped by category, live miniature Lock Screen preview, custom cropped wallpaper upload, clock style picker, widget/privacy toggles, quick PIN setup, pinned reminder, and desk notes inbox. |
| `src/views/Login.tsx` | Removes the public `Branding` button/modal. Cycles through **5 rotating office images** (`WELCOME_BACK_SHOWCASE`) with prev/next arrows and dots (auto-paused on `prefers-reduced-motion`). Automatically shows the organisation's logo, name, descriptor, and accent once configured inside the app. |

---

## 4. In-App Organisation Branding Studio & Image Cropper

Branding is configured **strictly inside the authenticated app** at **Admin → Organisation (`src/views/Admin.tsx`, `OrgTab`)**.
- **Interactive Image Cropper (`src/components/ImageCropperModal.tsx`)**: Zero-dependency HTML5 `<canvas>` cropper used on logo uploads (with **Re-crop**), hero banner uploads, and blog cover images. Supports drag-to-pan, zoom (`0.5×–3.5×`), 90° rotation, aspect presets (`square`, `circle`, `wide`, `banner`), and transparent/white/dark background fills.
- **"Clarity first..." home panel customisation (`src/lib/org-branding.ts`, `src/views/Dashboard.tsx`)**: Customise the entire hero panel background colour (presets + custom pickers), button accent colour, and optional cropped banner image with automatic legible light/dark text contrast (`isLightColor`).
- **Strategic logo placements**: Individually toggle where the organisation logo appears:
  - **Home page (`Dashboard.tsx`)** — prominent masthead emblem and inside the `"Clarity first..."` hero panel (with a quick **Brand & colour** button for org admins)
  - **Sign-in (`Login.tsx`)** — Welcome back page
  - **Header (`shell.tsx`)** — authenticated workspace crumb
  - **Lock screen (`LockScreen.tsx`)**
  - **Reports (`ReportSchemaStudio.tsx`)** — institutional letterhead on compiled report previews
- **Save & apply branding** calls `saveOrgBranding(...)` and dispatches `ORG_BRANDING_EVENT` across the workspace. **Reset to default** restores default CORTEXA branding.

**Supabase production mapping:** Persist `logo_url`, `display_name`, `descriptor`, `brand_accent`, `hero_bg`, `hero_accent`, `hero_banner`, and `logo_placements` on your `organisations` table and expose a public read-only edge endpoint scoped by tenant domain/slug.

---

## 5. Office Blueprints, Universal Reports & Adaptive Finance

| System | Files to copy | Key replacement notes |
|---|---|---|
| **Office Blueprint Schemas** | `src/lib/office-schemas.ts`, `src/components/OfficeBlueprintModal.tsx` | Supports Government, Private, Hybrid, Remote, NGO, Healthcare, Education, and Manufacturing. |
| **Universal Report Schema Engine & Compiler** | `src/lib/report-schemas.ts`, `src/components/ReportSchemaStudio.tsx`, `src/views/Reports.tsx` | Accommodates any report type (minutes, narrative, monthly, quarterly, annual, custom). Compiles live workspace records by period with org-branded letterhead. |
| **Adaptive Finance Ledger** | `src/lib/finance-schemas.ts`, `src/components/AdaptiveFinanceLedger.tsx`, `src/views/Finance.tsx` | Dynamic record schemas adapting to the organisation's posture. |
| **Graphs & Charts Studio** | `src/components/ChartsStudio.tsx` | Interactive charts & exportable visuals inside Reports/Finance. |

---

## 6. Office Chat, CORTEXA Connect & Access Tokens

| System | Files to copy | Key replacement notes |
|---|---|---|
| **Office Chat & Connect** | `src/lib/chat-service.ts`, `src/views/Chat.tsx`, `src/views/Connect.tsx` | Internal group/department/DM chat extended to cross-organisation CORTEXA Connect rooms. |
| **Auto-eviction on offboarding** | `src/lib/store.tsx` | Suspending or removing a staff member automatically evicts them from all chat/Connect channels and revokes active access tokens. |
| **Ecosystem Access Control & Tokens** | `src/lib/access-control.ts`, `src/components/ModuleAccessGate.tsx`, `src/components/AccessTokensPanel.tsx`, `src/App.tsx` | Restricts sensitive modules (e.g., Finance, Assets, Executive Desk, Audit) to authorised roles or holders of a valid time-bounded Access Token. |

**Supabase production mapping:**
- Mirror `chat_channels`, `chat_members`, `chat_messages` with RLS checking active membership (`staff.active = true`).
- Add a Postgres trigger on `staff` deactivation to delete rows from `chat_members` and revoke `access_tokens` server-side.

---

## 7. Encrypted Ominet Digital Admin Centre

| File | Role |
|---|---|
| `src/lib/ominet-platform.ts` | Mirrors `src/lib/vault.ts` by storing platform state in IndexedDB (`ominet-platform-vault`) encrypted with a **non-extractable Web Crypto AES-GCM 256-bit key** and random 12-byte IVs. Legacy plaintext copies are migrated and removed once sealed. Also exports `syncPublicCatalog()` / `loadPublicCatalog()` to publish ONLY non-sensitive active plans and published blog posts to `Welcome.tsx`. |
| `src/components/OminetPlatformPanels.tsx` | Commercial & publishing modules: **Plans & free trials** (CRUD, monthly/annual prices, currency, trial & grace days, card requirement, seat/storage limits, feature matrix), **Payments** (Paystack/Flutterwave/Stripe/Bank Transfer toggles, test/live flags, VAT, invoice prefix, bank transfer info, promo codes; secret API keys kept strictly in server env vars), **Features** (flags, rollout %, `enabled` / `plan-gated` / `beta` / `disabled`), and **Blog & updates CMS** (CRUD posts, cropped 16:9 covers, categories, featured toggle, draft/published/scheduled, preview modal). |
| `src/views/OminetAdminCentre.tsx` | Platform operator console with architectural hero (`Prism Geometry`), animated `GeometricField`, honest encryption status bar, working **Lock / Unlock console gate**, tenant provisioning/editing/suspension, plans/trials, payments, features, blog CMS, global schema toggles, operator permission controls, security policies, token oversight, and readiness queue. |
| `src/views/Welcome.tsx` | Public landing page displaying live active **Plans & free trials** (`#plans`) and published **Updates / Blog** (`#updates`) hydrated from `loadPublicCatalog()` with an interactive article reader modal. |

**Supabase production mapping:** Replace IndexedDB vault persistence with dedicated `platform_tenants`, `platform_plans`, `platform_payments`, `platform_features`, `platform_blog`, `platform_operators`, `platform_policies`, and `platform_audit` tables protected by super-admin RLS policies + server-side MFA. Live payment gateway secret keys must remain in server-side environment variables.

---

## 8. Post-Migration Verification Checklist

1. Copy all files listed above into `CORTEXA_Office` and run `npm run build` + `npm run lint`.
2. Confirm `vite.config.ts` copies `src/assets/images/` (or import images via ES imports if moving them outside `public/`).
3. Test **Admin → Organisation → Organisation branding**: upload & crop a logo, customise the `"Clarity first..."` hero panel colour, toggle strategic logo placements, save, and verify updates on Home, Header, Reports letterhead, Lock screen, and Welcome back.
4. Test **Account → Screen lock**: confirm all 12 images appear and the lock screen displays your configured org logo and animated geometric shapes.
5. Test **Ominet Admin Centre**: lock/unlock console, edit a plan/free trial or publish a blog post (with cropped 16:9 cover), configure payment/feature settings, and verify active plans & published posts appear on the public `Welcome` page while private data stays inside the encrypted IndexedDB vault.
6. Test **offboarding** a staff member in **Admin → Users** and confirm immediate removal from Office Chat, Connect, and active access tokens.

---

## 9. Deferred Items (Unchanged / Honest Status)

- **Nightly database & file backups** — deferred while the repo is public (move backups to private storage).
- **Cloudflare R2 storage** — awaiting billing card renewal.
- **Hausa, Yoruba & Igbo localisation** — scheduled after core module migration.
- **Live email/push/OAuth connectors** — requires production domain & provider credentials.
