# CORTEXA Office & CORTEXA Connect — Master Product, Technical & Commercial Blueprint

**Document Version:** 1.0  
**Date:** December 30, 2026  
**Target Market:** Nigeria, West Africa & Emerging Institutional Markets  

---

## 1. Executive Vision & Core Concept

**CORTEXA Office** is an adaptive, role-aware digital workspace and institutional productivity platform built around five universal administrative loops: **Documents, Approvals, Records, People, and Money**.

Unlike generic global office suites that force every organization into a flat corporate mold, CORTEXA Office adapts its internal structure **at account creation** based on the organization's sector (**Government MDA, Private Business, NGO/CSO, Secondary School, or Tertiary Institution**). It pairs internal seat-based **"Desks"** and **"Digital File Jackets"** with **CORTEXA Connect**—a cryptographically verified network linking offices to offices (G2G), businesses to government (B2G), businesses to businesses (B2B), NGOs to donors, and schools to students, parents, and employers.

---

## 2. Sector-Specific Workspace Blueprints (Auto-Provisioned at Sign-Up)

When an organization signs up and selects its sector, CORTEXA Office automatically provisions its **Offices/Units, Named Desks, Document Templates, Folder Trees, and Routing Workflows**.

### Workspace Comparison Matrix

| Workspace Type                  | Core Offices & Units                                                                                                         | Key Desks & Roles                                                                                    | Signature Documents                                                                                                                                 | Core Procedures                                                                                                 |
|:------------------------------- |:---------------------------------------------------------------------------------------------------------------------------- |:---------------------------------------------------------------------------------------------------- |:--------------------------------------------------------------------------------------------------------------------------------------------------- |:--------------------------------------------------------------------------------------------------------------- |
| **Government (MDA)**            | Registry, Admin & Supplies, Finance & Accounts, Planning/Research/Stats, Procurement, Legal, Audit                           | Registry Clerk, Schedule Officer, Head of Unit, Director, Permanent Secretary / DG, Internal Auditor | Incoming/Outgoing Mail Registers, File Jackets, Minute Sheets, Memos, Circulars, Payment Vouchers (PV), Award Letters                               | Docket indexing, *minuting up/down* the hierarchy, pre-payment audit, statutory retention & disposal schedules  |
| **Private Business**            | Executive/MD, Operations, Sales & BizDev, Finance, HR & Admin, Procurement, Customer Support                                 | Account Executive, Operations Lead, Finance Controller, Procurement Officer, Managing Director       | Proposals, Quotes, Purchase Orders (LPO), Waybills, Delivery Notes, Invoices, Receipts, NDAs, SLAs                                                  | Lead-to-quote, 3-way PO/waybill/invoice matching, expense reimbursement, contract sign-off                      |
| **NGO / CSO**                   | Programs/Field Ops, Grants & Compliance, M&E (Monitoring & Evaluation), Finance, Logistics, Safeguarding                     | Program Officer, M&E Lead, Grants Manager, Field Coordinator, Country Director                       | Concept Notes, Grant Proposals, Logframes, Field Activity Reports, Retirements/Liquidations, MoUs, Beneficiary Lists                                | Donor-tagged spending, field advance & retirement, partner sub-granting, donor audit pack assembly              |
| **Secondary School**            | Principal’s Office, Vice Principal (Acad/Admin), Bursary, Exams & Records, Guidance/Counseling, Departments                  | Principal, VP, Bursar, Exam Officer, Form/Class Teacher, Subject Teacher                             | Lesson Notes, Continuous Assessment (CA) Sheets, Termly Report Cards, School Fee Receipts, Transfer Certificates, Parent Circulars                  | Lesson note vetting, score entry & moderation, fee clearance before exam, parent-teacher notices                |
| **Tertiary (Uni / Poly / CoE)** | Vice-Chancellor/Rector/Provost, Registry, Bursary, Faculties/Schools, Academic Departments, Exams & Records, Student Affairs | VC/Rector, Registrar, Bursar, Dean, Head of Department (HOD), Level Adviser, Exam Officer            | Senate/Academic Board Papers, Course Registration Forms, Departmental Mark Sheets, Transcripts, Mobilization Lists, Matriculation/Convocation Rolls | Result pipeline (Lecturer → HOD → Dean → Senate), course add/drop, transcript verification, clearance workflows |

### How "Desks" and "File Jackets" Behave

* **Seat-Based Desks (Not Person-Based):** Workflows route to *The Desk of the Bursar* or *Central Registry Desk* rather than an individual's personal account. Staff transfers, leave, or **Acting Appointments** (with auto-expiring timers) never break active workflows.
* **Digital File Jackets & Minute Sheets:** Every case sits inside a virtual jacket with a permanent reference number (e.g., `FMW/FIN/2026/0412`). Attachments appear on the right; a chronological **Minute Sheet** sits on the left for signed directives (*"Pls treat," "Vetted and recommended"*).
* **In-Tray, Out-Tray, KIV & Bring-Up (BU):**
  * **In-Tray:** Actionable files on the desk with SLA timers.
  * **Out-Tray:** Real-time visibility into *whose desk* currently holds forwarded files.
  * **KIV (Keep In View) / Bring-Up (BU):** Scheduled wake-up dates that automatically resurface dormant files.
* **Built-In Productivity Suite:**
  * **Word Processor:** Pre-loaded official letterheads, circular formats, and locked statutory headers/footers.
  * **Spreadsheet:** Formula locks, budget-line controls, and direct links to Payment Vouchers or Grade Sheets.
  * **Receipt & Official Document Generator:** Auto-generates sequential serial numbers, QR verification codes, watermarks (*DRAFT*, *CERTIFIED TRUE COPY*, *PAID*), and cryptographic seals.
  * **Smart Scanner & PDF Reader:** Mobile/webcam edge detection, deskewing, batch multi-page PDF creation, local OCR indexing, annotation, and PII redaction.

---

## 3. CORTEXA Connect (Verified Inter-Organizational Network)

**CORTEXA Connect** replaces unverified email attachments, WhatsApp photos, and physical dispatch riders with cryptographically signed document exchange:

* **Verified Handles & Public Intake Desks:** Every entity receives an official handle (e.g., `@ministry-of-works.gov`, `@acme-logistics.biz`, `@fedpolynekede.edu`) with exposed public intake desks (*Procurement Tender Box*, *Transcript Verification Desk*, *Grants Intake*).
* **Cross-Boundary Flows:**
  * **Gov ↔ Gov (G2G):** Circular broadcasting, inter-ministerial memos, and shared case files.
  * **Biz ↔ Gov (B2G):** Sealed digital tender submissions (locked until the official bid-opening timestamp), tax/compliance verification, and invoice status tracking.
  * **Biz ↔ Biz (B2B):** Quotes converted to Purchase Orders in one click, linked to Waybills, Invoices, and QR Receipts.
  * **NGO ↔ Donor / Gov:** Grant proposals, donor financial/narrative reporting packets, and compliance filings.
  * **School ↔ Individual / Employer / Gov:** Transcript requests, fee receipts, report cards, and instant QR/hash certificate verification for employers and NYSC/agencies.
* **Tamper-Evident Chain of Custody:** Senders receive an immutable dispatch receipt; receivers get an auto-logged Registry arrival stamp.

---

## 4. Security, Identity, Biometrics & Data Protection Protocols

### A. Two-Tier Account Architecture

1. **Organization Root Identity:** Created at onboarding with the institutional email (`registry@org.com`). Holds workspace ownership, billing, domain verification, and break-glass recovery—**blocked from snooping on Finance ledgers by default**.
2. **Individual Staff Accounts:** Staff join via invite using individual work emails (`ada.obi@org.com`) and map to one or more **Desks** for full individual audit accountability.
3. **Break-Glass Co-Signers:** Requires at least **2 designated Root Custodians** to approve high-risk governance changes (e.g., granting Finance Desk access or rotating org signing keys).

### B. Concurrent Session Policy (3-Device Cap)

* **Limit:** **3 active concurrent sessions per user** (e.g., Office Desktop + Smartphone + Field Tablet).
* **4th Login Behavior:** Returns `HTTP 409 Conflict` listing the 3 active devices so the user can revoke one session to proceed.
* **Timeouts:** Standard workspace locks after **15 minutes** idle; **Finance & Audit pages lock after 5 minutes**.

### C. Biometric & Step-Up Authentication (FIDO2 / WebAuthn)

* Raw biometric templates are **never** stored on CORTEXA servers; authentication relies on device-native **WebAuthn / Passkeys** (FaceID, TouchID, Windows Hello, Android Fingerprint) plus TOTP 2FA.
* **Finance Page Isolation:** Protected by Zero-Trust UI and API route guards (`FINANCE_VIEW` / `FINANCE_CHECKER`), **Maker–Checker–Auditor** separation on Payment Vouchers, screen/export watermarking, and a **10-minute biometric step-up window**.

### D. API Keys & Data Protection (NDPA / ISO 27001 Aligned)

* **Scoped, Rotatable Keys:** Prefixed (`ctx_live_org_...`, `ctx_conn_...`, `ctx_test_...`), shown once at creation, stored as SHA-256 hashes with IP allowlisting and HMAC-SHA256 replay protection.
* **Encryption & Sovereignty:** TLS 1.3 / mTLS in transit; AES-256-GCM at rest with per-tenant KMS keys; regional data pinning (`af-west-lagos`) for `GOV` and `EDU` workspaces.
* **Immutable Hash-Chained Audit Ledger:** Append-only database rules (`no_update_audit`, `no_delete_audit`) where every log entry hashes the previous entry.

---

## 5. Offline-First Sync & Conflict-Resolution Protocol

Designed for unstable power and intermittent 3G/4G connectivity:

* **Word Processor:** Uses **CRDTs (Yjs)** for conflict-free offline paragraph/character merging on drafts; locks into immutable PDF/A upon filing to a Jacket.
* **Spreadsheet:** Cell-level operation logs with **Last-Writer-Wins per cell** (not per whole file).
* **Smart Scanner:** Client-side WASM edge detection, compression (150–200 DPI grayscale/WebP-PDF), and OCR queued in encrypted local SQLite/IndexedDB with `UUIDv7` deduplication.
* **Offline Receipt Generator:** Pre-allocates signed **blocks of 50 serial numbers** per authorized device so receipts issue offline with zero serial collisions.
* **Remote Wipe:** Revoking a session dispatches a `PURGE_LOCAL_VAULT` command on the next sync check to wipe cached offline data from stolen devices.

---

## 6. AI Engine, Chat Engine & Admin Centre

### A. Permission-Aware CORTEXA AI

* **Scoped RAG:** Vector search pre-filters embeddings by `org_id` and active `user_desk_capabilities`—AI cannot surface Finance or Secret records to unauthorized desks.
* **Use Cases:** 5-bullet executive summaries of long File Jackets, statutory memo/circular drafting, Registry OCR auto-indexing, and audit anomaly detection (duplicate invoices, split procurements, missing grades).
* **Human-in-the-Loop:** AI can draft content but cannot sign or dispatch official records.

### B. CORTEXA Chat Engine

* **Channels:** Department Rooms, Desk-to-Desk Direct Threads, Jacket-Linked Sidebars, and External Connect Partner Rooms.
* **Promote to Official Record:** Highlight any informal chat confirmation and click **"Promote to File Jacket"** to freeze it into an auditable PDF/A annex.

### C. Zero-Trust Admin Centre

* **Workspace Governance Console:** Manage Desks, timed **Acting Appointments**, session kill-switches, visual approval thresholds, AI/DLP toggles, and dual-custodian approvals.
* **Platform Super-Admin Console:** Manages tenant provisioning, billing, and health metrics while remaining cryptographically blinded from tenant document contents.

---

## 7. Technical Architecture & Starter Blueprint

* **Frontend (Web & Desktop):** Next.js 15 (React) + TypeScript + Tailwind CSS, wrapped in **Tauri** (~15MB native desktop binary with OS biometrics & SQLite).
* **Mobile:** React Native (Expo) + TypeScript with native camera scanner & biometric hooks.
* **Offline Sync:** PowerSync / ElectricSQL + Yjs CRDT + Tesseract WASM.
* **Backend & Workers:** Node.js (Fastify / TypeScript) + Redis + BullMQ.
* **Database & Vault:** PostgreSQL 16 (with Row-Level Security + `pgvector`) + S3-compatible Object Storage with WORM Object Lock + KMS.

```text
cortexa-office/
├── apps/
│   ├── api/          # Fastify REST/WS API, SecurityGuard, Provisioner, Connect
│   ├── web/          # Next.js 15 Web + Tauri Desktop App
│   └── mobile/       # Expo Mobile App (Scanner + Offline Vault)
└── packages/
    ├── database/     # PostgreSQL Migrations & Hash-Chained Audit Rules
    └── shared/       # Sector Blueprints, RBAC Matrix & Zod Schemas
```

---

## 8. Competitive Landscape & Pricing Strategy

### Competitor Comparison

| Competitor Category                    | Examples                                                                                                                           | Typical Pricing                         | Key Weaknesses vs. CORTEXA Office                                                                                                               |
|:-------------------------------------- |:---------------------------------------------------------------------------------------------------------------------------------- |:--------------------------------------- |:----------------------------------------------------------------------------------------------------------------------------------------------- |
| **Global Horizontal Suites**           | Microsoft 365 ($7–$22/user/mo), Google Workspace ($7–$26.40/user/mo), Zoho Workplace ($3–$7/user/mo), Lark Suite (Free–$6/user/mo) | **USD-denominated** ($3–$26+/user/mo)   | No Registry File Jackets, Minuting, or Desks; FX exposure for Naira budgets; weak offline resilience; treats organizations as isolated islands. |
| **Local E-Gov / EDMS Vendors**         | 1Gov.ng (GovDrive), MaxFiles Nigeria, Cloudence, Retenvo                                                                           | **₦5M – ₦150M+** custom deployment fees | Slow 6–16 week consulting rollouts; no self-serve onboarding for SMEs/schools; lacks unified Word/Sheet/Chat + open B2B/B2G network.            |
| **Vertical School / Accounting Tools** | Edves, SchoolTry, SAFMS, QuickBooks, Sage                                                                                          | Fragmented per-student or USD licenses  | Disconnected from daily internal memos, waybills, registry files, and cross-org verification.                                                   |

### Recommended CORTEXA Packaging Strategy (Naira-First)

1. **Starter Workspace (Freemium — Up to 5 Staff):** Core Word, Sheets, Smart Scanner, 3-session security, and a verified **CORTEXA Connect** handle (viral network acquisition hook).
2. **Growth / School / NGO Plan (₦2,500 – ₦4,000 per active user/month):** Full Desk routing, File Jackets & Minuting, QR Receipt/Certificate Generator, Offline Sync, and Permission-Aware AI Drafting.
3. **Enterprise & Government MDA Plan (Custom Annual License + Sovereign Hosting):** Dedicated Lagos data residency, Dual-Custodian Break-Glass governance, ERP/Bank API integrations, and bulk migration support.

---

## 9. Investor & Commercial Viability Assessment

### Summary Scorecard

| Dimension              | Verdict                         | Assessment                                                                                                                                                                                                 |
|:---------------------- |:------------------------------- |:---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Viable?**            | **Yes — High**                  | Solves acute, daily operational friction (paper bottlenecks, forged documents, FX software costs, unstable internet) across huge institutional segments.                                                   |
| **Sellable?**          | **Yes — Strong B2B/Edu Wedge**  | Private schools, NGOs, and mid-sized SMEs buy quickly when priced in Naira; government MDAs provide high-value expansion once proven.                                                                      |
| **Investor Friendly?** | **Yes — If Sequenced Properly** | Investors love SaaS + B2B/B2G network effects (**CORTEXA Connect**), provided you avoid scope bloat and prove fast SME/School adoption before chasing slow ministry tenders.                               |
| **Marketable?**        | **Very High**                   | Clear, tangible hooks: *"Set up a full digital ministry, school, or company office in 60 seconds,"* *"Stop fake receipts & transcripts with instant QR verification,"* and *"Pay in Naira, work offline."* |
| **Trustworthy?**       | **High (Architecture-Led)**     | Seat-based audit trails, Maker–Checker finance locks, biometric step-up, local data residency, and tamper-evident logs directly answer institutional trust objections.                                     |

### Honest Investor Perspective: Would I Invest?

**Yes—at Pre-Seed/Seed—on the strength of the wedge and the network effect, with one strict condition on execution discipline.**

* **Why an Investor Buys In:**
  1. **Massive Underserved TAM:** Millions of SMEs, private schools, polytechnics/universities, NGOs, and local/state agencies in Nigeria and Africa run on a broken patchwork of Microsoft Word, WhatsApp, physical paper jackets, and stamp pads.
  2. **Defensible Moat (`CORTEXA Connect`):** Single-player SaaS is easy to copy; a verified B2B/B2G/School network where vendors submit bids, schools issue verifiable transcripts, and businesses exchange POs/receipts creates high switching costs.
  3. **Macro Tailwinds:** FX volatility makes USD subscriptions ($7–$22/user/month) unaffordable for local institutions, while NDPA data-sovereignty rules push public bodies toward local platforms.
* **The One Risk That Would Make an Investor Hesitate (and How to Neutralize It):**
  * **Scope Bloat:** Trying to build a full Word processor, full Excel, full QuickBooks, full Slack, and full AI simultaneously before launch can stall engineering for 2 years.
  * **The Fix:** Launch a razor-sharp **90-day MVP** centered on **Desks + File Jackets + Smart Scanner + QR Receipt/Document Generator + CORTEXA Connect**, win your first **50 paying Private Schools, NGOs, and SMEs** for immediate recurring Naira revenue, and use those live case studies to close larger institutional and government contracts.
