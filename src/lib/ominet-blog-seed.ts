import { STUDIO_ASSETS } from './studio-assets';
import type { BlogPost } from './ominet-platform';

/* ==========================================================================
   CORTEXA OFFICE — COMPLETE FEATURE BLOG & PRODUCT GUIDE LIBRARY
   --------------------------------------------------------------------------
   Comprehensive, plain-language articles describing every module, workflow,
   security layer, and integration in CORTEXA Office. Synced into the Owner
   Admin Centre Blog CMS so authorised owners can edit, feature, unpublish,
   or add new posts at any time.
   ========================================================================== */

export const BLOG_SEED_VERSION = 4;

export const FULL_FEATURE_BLOG_POSTS: BlogPost[] = [
  {
    id: 'guide_multi_tier_hierarchy',
    title: 'Multi-Tier Executives, Directors & Custom Office Hierarchies',
    slug: 'multi-tier-executives-directors-hierarchy',
    category: 'Product Update',
    author: 'Ominet Digital Team',
    excerpt: 'Model real-world offices with multiple high-level and lower-level executives, directors, deputies, managers, specialists, and support staff—complete with custom grades, reporting trees, approval limits, clearances, and acting cover.',
    body: `No real ministry, corporation, university, hospital, or NGO fits into a single flat "Executive" bucket. CORTEXA Office now ships a full **Positions & Hierarchy** engine that maps every office tier faithfully while keeping permissions and security rock-solid.

## 7 Authority Tiers & Unlimited Custom Titles
Organise your institution from Apex authority down to frontline support:
- **Tier 1 · Apex / Principal** — Minister, Governor, CEO, Permanent Secretary, Vice-Chancellor, CMD, Board Chair
- **Tier 2 · Senior Executive** — C-Suite, Executive Director, Deputy Governor, Director-General, DVC, Chief of Staff
- **Tier 3 · Director / Divisional Head** — Full Directors, VPs, Deans, and Heads of Division overseeing budgets and directorates
- **Tier 4 · Deputy / Assistant Director** — Deputy Directors, Assistant Directors, GMs, AGMs, Department Heads, Controllers
- **Tier 5 · Manager / Principal Officer** — Senior Managers, Principal Officers, Unit Heads, Branch Managers, Team Leads
- **Tier 6 · Officer / Specialist** — Senior Officers, Officers I/II, Secretaries, Legal Counsel, Analysts, Accountants, Auditors
- **Tier 7 · Support / Frontline / Trainee** — Clerks, Receptionists, Storekeepers, Technicians, Drivers, Security, Interns

## Built for Multiple Holders & Real Authority Rules
- **Multiple Simultaneous Seats** — Assign seat capacity so you can have 3 Executive Directors, 6 Directors, or 12 Deputy Directors side by side
- **Custom Grades & Ranks** — Label every seat with your exact pay scale or rank (` + '`GL 17`, `GL 14`, `Band E1`, `VP`, `L4`' + `)
- **Per-Position Approval Limits & Clearance** — Define unlimited or capped financial approval authority and security classification ceilings
- **Official Capabilities** — Toggle rights to minute correspondence, sign official documents, delegate acting authority, or appear in the Executive & Director Offices desk strip
- **Executive Assistant Pairing & Visual Reporting Tree** — Map who reports to whom and which assistant supports each office

## Acting & Deputy Delegations
When a principal travels or goes on leave, appoint an acting officer with defined scope (**Full Authority**, **Approvals & Minuting**, **Correspondence Only**, or **Meetings & Briefs**), start/end dates, and instant visibility right on the Executive Desk.

## One-Click Sector Templates
Start fast with ready-made blueprints for **Government Ministry**, **Corporate / Enterprise**, **University / Education**, **Healthcare / Hospital**, or **NGO / Foundation**—then tailor every seat to your organisation.`,
    coverImage: STUDIO_ASSETS.architectureOffice,
    status: 'published',
    featured: true,
    readMinutes: 5,
    publishedAt: '2027-01-01',
    updatedAt: '2027-01-01T14:25:00.000Z',
  },
  {
    id: 'guide_complete_office_operations',
    title: 'Complete Office Operations Suite: Reception, Stores, Fleet, Facilities, Helpdesk, GRC & More',
    slug: 'complete-office-operations-suite',
    category: 'Product Update',
    author: 'Ominet Digital Team',
    excerpt: 'CORTEXA Office now covers daily physical and administrative office coordination end to end—from Front Desk Visitors and Mailroom to Inventory, Fleet, Facilities, Helpdesk, Travel, Compliance, Payroll Prep, and Service Desk.',
    body: `Running a real public institution or corporate office takes far more than documents and email. To close every operational gap, CORTEXA Office now includes a dedicated **Office Operations** suite with nine interconnected modules—all searchable via global search and accessible directly from the Executive Desk.

## 1. Front Desk, Visitor Log & Mailroom
- Digital reception check-in and check-out with badge numbering, host assignment, ID verification, and safety briefing/NDA tracking
- Incoming & outgoing Courier and Dispatch ledger with tracking numbers, carriers, and collection status
- Lost & Found custody register with CSV exports

## 2. Inventory & Consumables Store
- Manage stationery, IT consumables, printing supplies, sanitation, pantry, safety, and field stock
- Automatic low-stock reorder alerts, store/bin locations, and total stock valuation
- Full Stock In, Stock Out, and Count Adjustment movement ledger with recipient accountability

## 3. Fleet & Vehicle Management
- Complete vehicle registry with plate numbers, departments, drivers, and odometer readings
- Early warnings for expiring insurance and roadworthiness certificates
- Trip dispatch, mileage & fuel spend logs, plus preventive maintenance records

## 4. Facilities, Maintenance (CMMS) & Rooms
- Track electrical, plumbing, HVAC, generator, structural, cleaning, security, and IT cabling work orders
- Manage boardrooms, conference halls, and briefing rooms with equipment lists and reservations

## 5. Internal Helpdesk & Service Tickets
- Unified ticketing for IT Support, Facilities, HR, Finance, Registry, and Access requests
- Priority levels, SLA target dates, status workflows, and assignee tracking

## 6. Travel Requests & Expense Claims
- Pre-travel approval workflow capturing destination, transport mode, dates, purpose, and budget
- Staff expense reimbursement claims with receipt references, approval, and reimbursement tracking

## 7. Compliance, Risk, HSE & Policies (GRC)
- Regulatory and statutory filings calendar with overdue alerts
- Enterprise Risk Register with Likelihood × Impact scoring and mitigation owners
- HSE & security incident reporting plus official Policy & SOP acknowledgement counts

## 8. Payroll Prep & Attendance Liaison
- Monthly pre-payroll verification checklist covering attendance, overtime, leave deductions, allowances, and executive sign-off
- Staff earnings & deduction schedule with estimated net total and one-click CSV export for Finance or bank upload

## 9. Client & Citizen Service Desk (311 / CRM)
- Manage walk-in, phone, email, portal, and letter inquiries, permit/license requests, complaints, and grievances with unit routing and SLA tracking`,
    coverImage: STUDIO_ASSETS.architectureOffice,
    status: 'published',
    featured: true,
    readMinutes: 6,
    publishedAt: '2027-01-01',
    updatedAt: '2027-01-01T14:15:00.000Z',
  },
  {
    id: 'guide_platform_overview',
    title: 'Complete Guide to CORTEXA Office: One Governed Workspace for Every Institution',
    slug: 'complete-guide-to-cortexa-office',
    category: 'Guide',
    author: 'Ominet Digital Team',
    excerpt: 'An end-to-end tour of CORTEXA Office—covering its modular registry, native document suite, enterprise operations, collaboration rooms, offline vault, and adaptive design atmospheres.',
    body: `CORTEXA Office brings together every daily function of a government ministry, private company, NGO, hospital, school, or hybrid institution inside one fast, secure, and accessible workspace.

## Designed for Long Working Days
Switch seamlessly between four working atmospheres—Dark Ash, Clear White, Warm Paper, and Soft Contrast—paired with independent eye-friendly reading modes for long documents. Layouts adapt cleanly across desktop workstations, tablets, and mobile phones with touch-friendly targets, keyboard navigation, and accessible contrast.

## Organisational Blueprints & Branding
During setup, choose a sector posture (Government, Private, Hybrid Public/Private, NGO, Healthcare, Education, or Manufacturing) and operating mode (Online, Hybrid, or Offline-first). Upload and crop your official organisation logo once, and CORTEXA automatically threads it across the entire branding pipeline: sign-in screen, workspace header, lock screen, Issue Documents, Finance statements, certificates, and compiled reports.

## What You Can Run Inside CORTEXA Office
- Document Vault with native Word, Sheet, and PDF Craft engines
- Issue Documents & Certificates (37+ office and finance types, Portrait & Landscape)
- Traditional Registry Folders, File Jackets, Incoming/Outgoing registers, and public verification
- Executive Desk, Secretary Desk, Matters, Digital Minuting, and multi-step Approvals
- Contracts, Project Management, Procurement & Vendors, and HR Administration
- Adaptive Finance Ledger, Asset Register, and Equipment Loans
- Office Chat, CORTEXA Connect partner workspaces, Meetings, Tasks, Notes, and Calendar
- Cloud Storage Hub supporting 12 storage providers
- Camera Scan & OCR plus desktop Scan Bridge integration
- Universal Report Schema Engine, interactive charts, and unified global search
- Role-based access control, time-bounded Access Tokens, encrypted offline snapshots, and the Owner Admin Centre

## Built to Grow With You
Start in seconds with instant local evaluation or connect your dedicated Supabase backend for multi-user real-time sync, Row Level Security, file storage, and server-side email and push notifications.`,
    coverImage: STUDIO_ASSETS.civicWorkspace,
    status: 'published',
    featured: true,
    readMinutes: 6,
    publishedAt: '2026-12-30',
    updatedAt: '2026-12-30T10:00:00.000Z',
  },
  {
    id: 'guide_document_suite',
    title: 'Document Vault & Native Office Suite: CORTEXA Word, Sheet & PDF Craft',
    slug: 'document-vault-word-sheet-pdf',
    category: 'Guide',
    author: 'Ominet Digital Team',
    excerpt: 'Create, upload, edit, comment, track revisions, calculate spreadsheets, annotate PDFs, and file 43+ official document types directly inside your browser.',
    body: `Teams should not have to bounce between disconnected desktop apps just to draft a policy, update a budget sheet, or sign a scanned letter. CORTEXA Office embeds three dedicated engines directly inside your Document Vault.

## CORTEXA Word (DOC · DOCX · ODT · Rich Documents)
- Full rich-text editing with headings, lists, tables, callouts, page setup, headers, footers, and watermarks
- Collaborative review features including comments, suggestions, revision snapshots, and clean print-ready export
- Automatic insertion of official headers, reference numbers, and your organisation logo

## CORTEXA Sheet (XLS · XLSX · CSV · Workbooks)
- Multi-sheet grids with formula bar, sorting, filtering, cell formatting, currency/percentage styles, and totals
- Export spreadsheets to CSV/XLSX or embed summarised tables directly into compiled reports
- Great for attendance sheets, procurement comparisons, budgets, and monitoring trackers

## CORTEXA PDF Craft (VIEW · OCR · SIGN · FORMS)
- Create blank PDFs from scratch or open existing PDF files directly inside the workspace
- Fill forms, highlight passages, draw or place signatures, stamp approvals, reorder pages, and inspect extracted text
- Apply eye-friendly reading modes (Paper, Warm, Soft, Dark) without modifying the underlying file

## Upload & Categorise Every Real Office Document Type
During upload or creation, users are no longer restricted to generic memos. Choose from 43+ structured office categories—including letters, circulars, policies, SOPs, tenders, bids, contracts, MOUs, meeting minutes, agendas, court filings, medical reports, academic transcripts, invoices, receipts, vouchers, invitations, and certificates.

## Smart Filing & Direct Links
Every document can be linked bidirectionally to Registry Folders, File Jackets, Matters, and Correspondence threads—and opened from either side with one click.`,
    coverImage: STUDIO_ASSETS.editorialAtrium,
    status: 'published',
    featured: true,
    readMinutes: 5,
    publishedAt: '2026-12-29',
    updatedAt: '2026-12-29T10:00:00.000Z',
  },
  {
    id: 'guide_issue_documents_certificates',
    title: 'Issue Documents & Certificates: 37+ Official Types with Branded Verification',
    slug: 'issue-documents-and-certificates',
    category: 'Product Update',
    author: 'Ominet Digital Team',
    excerpt: 'Issue letters, invitations, certificates (Landscape or Portrait A4), invoices, receipts, purchase orders, and official clearances—all automatically branded with your logo and verifiable online.',
    body: `Issuing authentic, consistently branded official paperwork takes seconds with the Issue Documents engine—available in both the Registry and Finance workspaces.

## Unified Organisation Branding Engine
Upload your organisation logo once in Organisation Identity settings. Every issued document automatically pulls your crisp logo, legal name, address, contact line, colour accent, and signatory block into both on-screen previews and generated PDF exports.

## Full Catalogue of Issued Office & Finance Documents
- Registry & General Office: Official Letters, Memos, Circulars, Invitations (events, meetings, tenders, hearings), Notices, Directives, Endorsements, Clearances, Verification Letters, Reference Letters, Press Releases, Meeting Summons, and Minutes Extracts
- Certificates & Awards: Attendance, Completion, Appreciation, Award, Compliance, Registration, Membership, and Service Certificates—selectable in both Landscape A4 and Portrait A4 layouts
- HR & Personnel: Appointment Letters, Offer Letters, Confirmation Letters, Posting/Transfer Letters, Promotion Letters, Leave Approvals, Query Letters, and Clearance Certificates
- Finance & Commercial: Invoices, Proforma Invoices, Receipts, Credit/Debit Notes, Payment Vouchers, Purchase Orders, Quotations, Expense Reimbursements, and Tax/Remittance Certificates

## Tamper-Evident Reference Codes & Public Verification
Every issued item receives a unique institutional reference number and verification code. Recipients, auditors, or partner agencies can visit the public /verify/:code page—without needing a workspace login—to confirm that a document or certificate is genuine and active.`,
    coverImage: STUDIO_ASSETS.orbitalEmblem,
    status: 'published',
    featured: true,
    readMinutes: 5,
    publishedAt: '2026-12-28',
    updatedAt: '2026-12-28T10:00:00.000Z',
  },
  {
    id: 'guide_registry_jackets',
    title: 'Registry, Folders, File Jackets & Correspondence Registers',
    slug: 'registry-folders-jackets-correspondence',
    category: 'Guide',
    author: 'Ominet Digital Team',
    excerpt: 'Run disciplined incoming and outgoing mail registers with physical-style File Jackets, nested Registry Folders, digital minuting, and two-way document linking.',
    body: `Public bodies and disciplined private offices rely on traceable filing systems where nothing is lost between desks. CORTEXA Office translates classic registry rigour into a fast digital workflow.

## Incoming & Outgoing Correspondence Registers
Log every incoming or outgoing letter, email, fax, or hand-delivered dispatch with automatic sequential reference numbers, sender/recipient metadata, classification level, urgency, due date, and attached scans.

## Registry Folders & File Jackets
Organise institutional memory inside structured Registry Folders and case-style File Jackets. Link documents to folders and jackets from the Document Vault—or open any folder or jacket and attach documents, correspondence, or notes right from inside it. Every linked item stays synchronised in both directions.

## Digital Minuting & Action Chains
Record formal minutes, observations, endorsements, and routing instructions directly on a correspondence record or File Jacket. Every minute captures the author, role, timestamp, and requested action—creating an auditable trail from mailroom receipt to final decision.

## Retention, Archive & Holds
Move closed files cleanly into the Archive while keeping them searchable to authorised staff. Apply retention rules and legal holds to prevent premature deletion of statutory records.`,
    coverImage: STUDIO_ASSETS.govRegistry,
    status: 'published',
    featured: false,
    readMinutes: 4,
    publishedAt: '2026-12-27',
    updatedAt: '2026-12-27T10:00:00.000Z',
  },
  {
    id: 'guide_desks_matters_approvals',
    title: 'Executive Desk, Secretary Desk, Matters & Multi-Step Approvals',
    slug: 'executive-secretary-desks-matters-approvals',
    category: 'Guide',
    author: 'Ominet Digital Team',
    excerpt: 'Empower leadership and administrative teams with dedicated desks, full cross-app navigation, structured matter files, deadline alerts, and transparent approval pipelines.',
    body: `Decision bottlenecks vanish when executives and secretaries work from purpose-built views connected to every underlying register.

## Executive Desk — Full Access Across the Workspace
Leadership sees a calm briefing of pending approvals, urgent correspondence, overdue items, upcoming meetings, financial highlights, and direct shortcuts to every single module in CORTEXA Office—from Documents and Registry to Contracts, Projects, Procurement, HR, Finance, Cloud Storage, Reports, and Administration.

## Secretary Desk
Built for triage and dispatch: log incoming mail, prepare outgoing drafts, attach supporting folders, manage executive scheduling, prepare meeting packs, and route items cleanly to decision-makers.

## Matters & Approval Pipelines
Group related documents, correspondence, notes, tasks, and meetings under a single Matter File. Route requests through sequential or parallel approval pipelines—recording Approve, Return for Revision, or Reject decisions with mandatory remarks and timestamps.

## Deadlines, Meetings, Tasks & Calendar
Track statutory deadlines in the Deadline Centre, manage agendas and attendance in Meetings, assign accountable Tasks with reminders, and view all shared commitments on the Calendar.`,
    coverImage: STUDIO_ASSETS.obsidianBoardroom,
    status: 'published',
    featured: false,
    readMinutes: 4,
    publishedAt: '2026-12-26',
    updatedAt: '2026-12-26T10:00:00.000Z',
  },
  {
    id: 'guide_enterprise_operations',
    title: 'Enterprise Suite: Contracts, Projects, Procurement & HR Administration',
    slug: 'enterprise-suite-contracts-projects-procurement-hr',
    category: 'Product Update',
    author: 'Ominet Digital Team',
    excerpt: 'Four integrated operational modules built directly into CORTEXA Office: Contract lifecycle management, Project tracking, Procurement & Vendor sourcing, and HR Administration.',
    body: `Beyond documents and correspondence, CORTEXA Office delivers four full enterprise operational suites—searchable from global search and aligned with your organisation's roles and branding.

## Contracts Management
- Maintain a complete contract register covering vendor, service, lease, employment, grant, and MOU agreements
- Track contract values, currencies, start/end dates, renewal windows, responsible owners, linked documents, and approval statuses
- Receive early visibility into expiring agreements before deadlines slip

## Project Management
- Plan programmes and internal initiatives with structured milestones, owners, status tracking, percentage progress, timelines, and allocated versus spent budgets
- Connect projects to documents, meetings, contracts, and team tasks for complete accountability

## Procurement & Vendors
- Manage approved vendor directories with categories, contact info, tax/registration references, and performance ratings
- Process requisitions, RFQs, vendor comparisons, purchase orders, and delivery confirmations in one auditable flow

## HR Administration
- Maintain organised staff records, department assignments, roles, employment statuses, onboarding checklists, and contract dates
- Manage leave requests and approvals, staff evaluations, training notes, and offboarding checklists—working hand in hand with automatic chat eviction and access revocation`,
    coverImage: STUDIO_ASSETS.architectureOffice,
    status: 'published',
    featured: false,
    readMinutes: 5,
    publishedAt: '2026-12-25',
    updatedAt: '2026-12-25T10:00:00.000Z',
  },
  {
    id: 'guide_finance_assets',
    title: 'Adaptive Finance Ledger, Asset Register & Equipment Loans',
    slug: 'adaptive-finance-ledger-assets-loans',
    category: 'Guide',
    author: 'Ominet Digital Team',
    excerpt: 'Configure posture-aware finance records protected by roles or access tokens, track institutional assets from purchase to disposal, and record every item checkout and return.',
    body: `Every sector tracks money and physical assets differently. CORTEXA Office lets you model financial workflows to match your institution while keeping sensitive ledgers strictly protected.

## Adaptive Finance Ledger
- Configure custom finance record types—votes, budget lines, vouchers, disbursements, revenue receipts, donor grants, petty cash, or cost-centre entries
- Link issued invoices, receipts, and purchase orders directly to financial records, complete with your organisation's branding
- Restrict access tightly via role permissions or time-bounded Ecosystem Access Tokens

## Asset Register
- Assign institutional asset codes, categories, serial numbers, purchase dates, costs, locations, departments, and current custodians
- Track asset status across Available, Assigned, Under Repair, Lost, Retired, and Disposed

## Equipment Loans (Hand-off & Hand-in)
- Record requests for laptops, projectors, vehicles, field tools, or meeting equipment taken off-site
- Capture approvals, condition at hand-off, expected return date, partial or full returns, and condition at check-in—closing accountability gaps permanently`,
    coverImage: STUDIO_ASSETS.lagosSkyline,
    status: 'published',
    featured: false,
    readMinutes: 4,
    publishedAt: '2026-12-24',
    updatedAt: '2026-12-24T10:00:00.000Z',
  },
  {
    id: 'guide_chat_connect_external',
    title: 'Office Chat, CORTEXA Connect & External Collaboration',
    slug: 'office-chat-connect-external-collaboration',
    category: 'Security',
    author: 'Ominet Digital Team',
    excerpt: 'Replace scattered personal messaging apps with governed workspace chat, promote key decisions straight into File Jackets, and collaborate securely across organisations.',
    body: `Official decisions should never live buried inside personal chat apps where staff keep access even after leaving the organisation.

## Office Chat (Internal Governed Channels)
- Dedicated workspace channels for departments, leadership, projects, and cross-functional groups
- Unread badge indicators, fast search, reply threads, and seamless mobile/tablet layouts
- **Promote to File Jacket**: Turn important chat threads and decisions into formal filed records with one click

## Automatic Offboarding Eviction
The instant an administrator suspends or offboards a staff member, CORTEXA automatically removes them from every Office Chat channel and Connect room and revokes active access tokens—closing a major insider-risk gap automatically.

## CORTEXA Connect & External Collaboration
Work with partner ministries, contractors, donors, auditors, or external consultants inside shared Connect workspaces without handing over your internal register. Each organisation keeps its own records, roles, and permissions while sharing documents, review comments, and agreed actions inside a dedicated partner room. Guest accounts can be invited to collaborate without registering a full organisation.`,
    coverImage: STUDIO_ASSETS.hybridOffice,
    status: 'published',
    featured: false,
    readMinutes: 4,
    publishedAt: '2026-12-23',
    updatedAt: '2026-12-23T10:00:00.000Z',
  },
  {
    id: 'guide_cloud_storage_hub',
    title: 'Cloud Storage Hub: Connect 12 Storage Providers in One Place',
    slug: 'cloud-storage-hub-12-providers',
    category: 'Guide',
    author: 'Ominet Digital Team',
    excerpt: 'Browse, store, open, and save documents across 12 supported cloud storage providers alongside your built-in CORTEXA Document Vault.',
    body: `Many organisations already keep historical archives or active project files inside third-party cloud drives. The dedicated Cloud Storage Hub unifies them alongside your internal Document Vault.

## Supported Providers
Manage connections across 12 major storage options including Google Drive, Microsoft OneDrive, SharePoint, Dropbox, Box, Nextcloud, ownCloud, Amazon S3, Cloudflare R2, Backblaze B2, Google Cloud Storage, and generic WebDAV/SFTP endpoints.

## Unified Open, Save & Store Workflow
- Inspect connection status, capacity summaries, and sync preferences from one clean dashboard
- Connect and configure storage providers with transparent live-account status notices
- Open external files directly into your Office Suite workflow or save copies straight back to your chosen drive and File Jacket

## Honest Live-Credential Status
Connector interfaces and local staging workflows are built and ready; connecting real third-party cloud drives in production simply requires registering your organisation's OAuth app credentials or storage bucket keys in your backend environment.`,
    coverImage: STUDIO_ASSETS.quantumHorizon,
    status: 'published',
    featured: false,
    readMinutes: 4,
    publishedAt: '2026-12-22',
    updatedAt: '2026-12-22T10:00:00.000Z',
  },
  {
    id: 'guide_scan_offline_serials',
    title: 'Scan & OCR, Encrypted Offline Vault & Offline Serial Numbers',
    slug: 'scan-ocr-offline-vault-serials',
    category: 'Guide',
    author: 'Ominet Digital Team',
    excerpt: 'Digitise paper mail with camera or desktop scanners, continue working offline with AES-GCM 256-bit local snapshots, and reserve sequential reference numbers without a connection.',
    body: `Real offices operate in both gleaming headquarters and field sites with patchy internet. CORTEXA Office handles paper capture and unreliable networks as first-class citizens.

## Scan & OCR Pipeline
- Capture multi-page documents straight from a phone/tablet camera or import existing images
- Apply perspective crop, contrast/clarity filters, rotation, and clean PDF export
- File scanned packets directly into Incoming Correspondence, Registry Folders, or File Jackets
- Optional **CORTEXA Scan Bridge** supports networked desktop and flatbed scanners (eSCL, SANE, and WIA)

## Offline-First Working & Encrypted Vault
- Save tasks, notes, and queued changes inside an offline outbox that synchronises automatically when connectivity returns
- Seal local workspace snapshots and sensitive console state inside IndexedDB using non-extractable AES-GCM 256-bit browser encryption
- Respect organisation-configured offline policies and maximum snapshot age

## Offline Sequential Serial Numbers
Field offices can allocate valid, non-colliding reference number blocks while offline so letters, receipts, and dispatches never pause—reconciling cleanly once back online.`,
    coverImage: STUDIO_ASSETS.botanicalCourtyard,
    status: 'published',
    featured: false,
    readMinutes: 4,
    publishedAt: '2026-12-21',
    updatedAt: '2026-12-21T10:00:00.000Z',
  },
  {
    id: 'guide_reports_search_intelligence',
    title: 'Universal Report Schemas, Charts, Global Search & Register Intelligence',
    slug: 'reports-schemas-search-intelligence',
    category: 'Guide',
    author: 'Ominet Digital Team',
    excerpt: 'Compile statutory briefs, quarterly reviews, and executive dashboards in seconds—and search across every module, document, contract, project, and contact from one box.',
    body: `Reporting season shouldn't mean weeks of manual copy-pasting from spreadsheets and folders.

## Universal Report Schema Engine
Define reusable report templates once—weekly briefs, monthly operational reports, quarterly board packs, donor narratives, ward activity summaries, or annual reviews—and compile live figures straight from your workspace across any selected period.

## Graphs & Charts Studio
Visualise workloads, correspondence turnaround times, approvals, finances, asset allocations, and plan/posture distributions with clear interactive charts ready for leadership presentations.

## Unified Global Search
One search box (Cmd/Ctrl + K or the Search view) queries across Correspondence, Documents (including extracted text), Matters, Meetings, Tasks, Contacts, Contracts, Projects, Procurement, HR records, and Connect workspaces—strictly filtered to what the current user is permitted to see.

## Register Assistant & Anomaly Checks
Use the built-in drafting assistant and anomaly scanner inside the assistant drawer to draft official memos/letters quickly and spot overdue items, missing references, or duplicate entries before audits happen.`,
    coverImage: STUDIO_ASSETS.zenLibrary,
    status: 'published',
    featured: false,
    readMinutes: 4,
    publishedAt: '2026-12-20',
    updatedAt: '2026-12-20T10:00:00.000Z',
  },
  {
    id: 'guide_security_owner_admin',
    title: 'Security, Access Tokens & the Email-Allowlisted Owner Admin Centre',
    slug: 'security-access-tokens-owner-admin-centre',
    category: 'Security',
    author: 'Ominet Digital Team',
    excerpt: 'Inside CORTEXA’s layered defence: RBAC, time-bounded access tokens, MFA policies, passphrase lock screens, and strict owner-allowlisted multi-tenant administration.',
    body: `Security in CORTEXA Office is layered from the browser screen down to the database schema.

## Strict Access Control for the Owner Admin Centre
Platform-level operations inside the Ominet Owner Admin Centre are strictly restricted to designated Primary Owner emails and additional platform administrators explicitly added by an owner inside the **Authorised Access** panel. Unlisted accounts cannot open the console or see it in navigation. For live server deployments, companion Supabase Row Level Security policies enforce the same allowlist directly on the database.

## Complete Platform Owner Controls
- **Overview & Analytics**: Real-time counts of client organisations, seats, vault storage, active tokens, revenue snapshots, and exportable audit logs
- **Organisations (Tenants)**: Provision, edit seat limits/work modes, suspend, or reactivate client workspaces
- **Authorised Access & Staff**: Immutable Primary Owners plus add/suspend/revoke additional platform admins and assign granular operator permissions
- **Plans, Trials & Billing**: Configure pricing tiers, free trials, grace periods, payment gateways, promo codes, and the subscription invoice ledger
- **Features & Global Schemas**: Roll out feature flags, manage office/report/finance schemas globally, and control sector blueprints
- **Blog & Product Guide CMS**: Write, feature, schedule, publish, or unpublish articles—syncing immediately to the public site and in-app Blog
- **Support Desk & Broadcasts**: Handle tenant support tickets and publish platform-wide announcements or maintenance banners
- **Developer API & Webhooks**: Track scoped API key metadata and webhook endpoints without ever exposing raw secrets
- **System Config & Readiness Queue**: Manage global defaults, backup reminders, SEO metadata, one-click JSON/CSV exports, and the transparent engineering readiness checklist

## Organisation-Level Security
Every individual organisation also controls its own users, departments, custom roles, idle lock screen, MFA requirements, session limits, device caps, audit trail, account export/deactivation, and time-bounded Access Tokens for sensitive desks such as Finance, Assets, Executive Desk, and Archive.`,
    coverImage: STUDIO_ASSETS.midnightGeometry,
    status: 'published',
    featured: false,
    readMinutes: 5,
    publishedAt: '2026-12-19',
    updatedAt: '2026-12-19T10:00:00.000Z',
  },
];
