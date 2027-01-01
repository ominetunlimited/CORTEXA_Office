import React from 'react';
import { BrandHorizontalAuto } from '../components/brand';
import { STUDIO_ASSETS } from '../lib/studio-assets';
import { IcFile, IcStamp, IcCheckSquare, IcCalendar, IcScan, IcArchive, IcChart, IcBranch, IcArrowRightSafe } from '../components/welcome-icons';
import { getThemeChoice, setThemeChoice, THEME_OPTIONS, type ThemeChoice } from '../lib/theme';
import {
  OMINET_EVENT,
  formatPlanPrice,
  loadPublicCatalog,
  type BlogPost,
} from '../lib/ominet-platform';
import { Modal } from '../components/ui';

/* Public welcome page, shown before sign-in. Copy follows the approved
   Welcome-Onboarding-05 reference. Claims are limited to what the product
   does today; Cortexa Connect describes only its first release.              */

const FEATURES = [
  { icon: IcFile, title: 'Document management', body: 'Keep records organised, discoverable and connected to the work around them.' },
  { icon: IcStamp, title: 'Digital minuting', body: 'Capture comments, observations and decisions alongside the documents they concern.' },
  { icon: IcBranch, title: 'Workflow and approvals', body: 'Move submissions through review, correction and approval with clear accountability.' },
  { icon: IcCheckSquare, title: 'Tasks and reminders', body: 'Make ownership visible and help everyone stay on top of what comes next.' },
  { icon: IcCalendar, title: 'Notes and calendar', body: 'Bring schedules, meeting notes and shared commitments into view.' },
  { icon: IcScan, title: 'Scanning and printing', body: 'Connect paper-based office processes with your digital document flow.' },
  { icon: IcArchive, title: 'Files and records', body: 'Give teams a dependable place for shared files, records and reference material.' },
  { icon: IcChart, title: 'Reports and analytics', body: 'See activity and progress more clearly to support better-informed decisions.' },
];
const TONES = ['bg-pine-50 text-pine-700', 'bg-surface-elevated text-ink-soft', 'bg-pine-100/70 text-cortexa-navy'];

const STEPS = [
  ['Submit and register', 'Give incoming work a clear starting point and reference.'],
  ['Review and minute', 'Capture comments, corrections and observations in context.'],
  ['Route and approve', 'Move work to the right people with visible responsibilities.'],
  ['Track and archive', 'Keep the final outcome and its history connected.'],
];

export function Welcome({
  onSignIn,
  onGetStarted,
  onOpenBlog,
}: {
  onSignIn: () => void;
  onGetStarted: () => void;
  onOpenBlog?: () => void;
}) {
  const [choice, setChoice] = React.useState<ThemeChoice>(() => getThemeChoice());
  const [catalog, setCatalog] = React.useState(() => loadPublicCatalog());
  const [readingPost, setReadingPost] = React.useState<BlogPost | null>(null);
  const pickTheme = (t: ThemeChoice) => { setChoice(t); setThemeChoice(t); };

  React.useEffect(() => {
    const sync = () => setCatalog(loadPublicCatalog());
    window.addEventListener(OMINET_EVENT, sync);
    return () => window.removeEventListener(OMINET_EVENT, sync);
  }, []);

  return (
    <div className="min-h-screen bg-paper text-ink">
      <a href="#welcome-main" className="skip-link">Skip to main content</a>
      <header className="sticky top-0 z-30 h-[72px] bg-paper/92 backdrop-blur-md border-b border-line">
        <div className="mx-auto max-w-[1380px] flex items-center justify-between gap-4 px-5 h-full">
          <a href="#home" aria-label="CORTEXA Office home"><BrandHorizontalAuto height={36} /></a>
          <nav aria-label="Sections" className="hidden lg:flex items-center gap-6 text-[11.5px] font-medium text-ink-soft">
            <a className="hover:text-ink transition-colors whitespace-nowrap shrink-0" href="#blueprints">Schemas</a>
            <a className="hover:text-ink transition-colors whitespace-nowrap shrink-0" href="#capabilities">Capabilities</a>
            <a className="hover:text-ink transition-colors whitespace-nowrap shrink-0" href="#plans">Plans</a>
            <a className="hover:text-ink transition-colors whitespace-nowrap shrink-0" href="#updates">Updates</a>
            {onOpenBlog && (
              <button type="button" onClick={onOpenBlog} className="hover:text-ink transition-colors whitespace-nowrap shrink-0 cursor-pointer">
                Blog
              </button>
            )}
            <a className="hover:text-ink transition-colors whitespace-nowrap shrink-0" href="#connect">Connect</a>
          </nav>
          <div className="flex items-center gap-2">
            <div className="hidden sm:flex items-center gap-1 rounded-[10px] border border-line bg-card p-0.5 mr-1" role="radiogroup" aria-label="Preview atmosphere">
              {THEME_OPTIONS.slice(0, 4).map((o) => (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={choice === o.value}
                  title={o.label}
                  onClick={() => pickTheme(o.value)}
                  className={'px-2 h-7 rounded-[7px] font-mono text-[9.5px] cursor-pointer transition-colors ' + (choice === o.value ? 'bg-surface-elevated text-ink font-medium' : 'text-ink-faint hover:text-ink')}
                >
                  {o.shortLabel}
                </button>
              ))}
            </div>
            <button className="btn-ghost btn-sm" onClick={onSignIn}>Sign in</button>
            <button className="btn-primary btn-sm" onClick={onGetStarted}>Get started <IcArrowRightSafe /></button>
          </div>
        </div>
      </header>

      <main id="welcome-main" tabIndex={-1} className="outline-none">
        {/* Hero — Design Direction 03 Editorial & Orbital */}
        <section id="home" className="relative overflow-hidden">
          <div className="mx-auto max-w-[1380px] px-5 pt-16 pb-10 lg:pt-24 lg:pb-14 grid lg:grid-cols-[1.05fr_0.95fr] gap-12 items-center">
            <div>
              <p className="cx-overline mb-4">CORTEXA Office &nbsp;·&nbsp; Built by Ominet Digital</p>
              <h1 className="font-editorial font-medium text-[clamp(44px,5.6vw,78px)] leading-[0.98] tracking-[-0.055em] text-ink text-balance mb-5">
                Make room for<br /><em className="not-italic" style={{ color: 'var(--cx-accent)' }}>meaningful work.</em>
              </h1>
              <p className="text-[14px] leading-[1.78] text-ink-soft max-w-[33rem]">
                One considered space for the documents, correspondence, decisions and people that move your organisation forward — with native Word, Sheet and PDF suites built in.
              </p>
              <div className="flex flex-wrap gap-3 mt-8">
                <button className="btn-primary !px-5 !h-11" onClick={onGetStarted}>Launch workspace <IcArrowRightSafe /></button>
                <button className="btn-ghost !px-5 !h-11" onClick={onSignIn}>Sign in to your account</button>
              </div>
              <p className="font-mono text-[9.5px] tracking-[0.12em] uppercase text-ink-faint mt-7">
                Dark Ash · Clear White · Warm Paper · Soft Contrast
              </p>
            </div>

            <figure aria-label="Product preview" className="relative">
              <div className="cx-focus-card p-7 sm:p-9 min-h-[340px] flex flex-col justify-between shadow-2xl">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[9px] tracking-[0.15em] text-[#91eaf1] uppercase">Your office, in motion</span>
                  <span className="font-mono text-[9.5px] text-[#aaa6d2]">BRIEFING / 001</span>
                </div>
                <div className="my-6 max-w-[380px]">
                  <p className="font-editorial font-medium text-[clamp(28px,3.2vw,42px)] leading-[1.05] tracking-[-0.04em] text-white">
                    Clarity first.<br />Then everything moves.
                  </p>
                  <p className="text-[12px] leading-[1.68] text-[#cbc8e1] mt-3">
                    Switch seamlessly between 4 working atmospheres and independent eye-friendly reading modes for long documents.
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-2.5 relative z-10 pt-4 border-t border-white/15">
                  {[['Documents', '126'], ['Approvals', '02'], ['Meetings', '03']].map(([a, b]) => (
                    <div key={a}>
                      <span className="font-mono text-[8.5px] uppercase tracking-[0.1em] text-[#9e9bc4] block">{a}</span>
                      <strong className="font-editorial text-[26px] font-medium text-white tabular-nums leading-none mt-1 block">{b}</strong>
                    </div>
                  ))}
                </div>
                <div className="hidden sm:block absolute right-6 bottom-12 w-[180px] h-[160px] opacity-80 pointer-events-none" aria-hidden="true">
                  <div className="cx-focus-ring" />
                  <div className="cx-focus-sheet">
                    <i className="w-full" />
                    <i className="w-3/4" />
                    <i className="w-11/12" />
                    <i className="w-3/5" />
                  </div>
                </div>
              </div>
            </figure>
          </div>
          <div className="mx-auto max-w-[1380px] px-5 pb-14">
            <div className="relative rounded-[22px] overflow-hidden border border-line bg-[#170f42]">
              <img
                src={STUDIO_ASSETS.civicWorkspace}
                width={1600}
                height={900}
                decoding="async"
                referrerPolicy="no-referrer"
                className="w-full h-[260px] sm:h-[400px] lg:h-[520px] object-cover"
                alt="Sunlit 22nd-century institutional office atrium with warm timber walls, travertine stone, and minimal glass mezzanine bridges"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#170f42]/75 via-[#170f42]/10 to-transparent pointer-events-none" />
              <div className="absolute bottom-5 left-5 right-5 sm:bottom-8 sm:left-8 flex flex-wrap items-end justify-between gap-4 text-white">
                <div className="max-w-[520px]">
                  <p className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-[#91eaf1]">Built for every operating rhythm</p>
                  <p className="font-editorial text-[22px] sm:text-[30px] leading-tight mt-1">Online, offline, remote, hybrid, government and private.</p>
                </div>
                <p className="font-mono text-[10px] tracking-[0.08em] text-[#d6d3ea]">Desktop · Tablet · Mobile</p>
              </div>
            </div>
          </div>
        </section>

        {/* Office Blueprints showcase */}
        <section id="blueprints" className="py-16 border-t border-line">
          <div className="mx-auto max-w-[1180px] px-5">
            <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
              <div className="max-w-[36rem]">
                <p className="cx-overline">Ready-to-run office schemas</p>
                <h2 className="font-editorial font-medium text-[clamp(28px,3.4vw,42px)] leading-[1.08] tracking-[-0.04em] mt-2.5">
                  One platform shaped to how your institution works.
                </h2>
              </div>
              <button type="button" className="btn-ghost btn-sm" onClick={onGetStarted}>
                Configure workspace <IcArrowRightSafe />
              </button>
            </div>
            <div className="grid md:grid-cols-3 gap-4 items-stretch">
              {([
                {
                  img: STUDIO_ASSETS.govRegistry,
                  tag: 'Government & Public',
                  title: 'Central registry & statutory control',
                  body: 'Four-tier classification, jurisdictional retention, official minuting, and resilient hybrid sync for ministries and agencies.',
                },
                {
                  img: STUDIO_ASSETS.hybridOffice,
                  tag: 'Private & Executive',
                  title: 'Decision-ready corporate suite',
                  body: 'Partner rooms with controlled guest reviewers, native Word/Sheet/PDF editing, and streamlined multi-step approvals.',
                },
                {
                  img: STUDIO_ASSETS.orbitalEmblem,
                  tag: 'Offline & Sovereign',
                  title: 'Resilient anywhere operations',
                  body: 'Encrypted local-first snapshots for field teams, remote async reviews, and air-gapped chamber governance.',
                },
              ]).map((card) => (
                <article key={card.title} className="card overflow-hidden flex flex-col">
                  <div className="relative h-44 bg-[#170f42] overflow-hidden shrink-0">
                    <img
                      src={card.img}
                      alt={card.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-5 flex-1 flex flex-col">
                    <p className="font-mono text-[9.5px] tracking-[0.12em] uppercase text-ink-faint">{card.tag}</p>
                    <h3 className="font-display font-bold text-[15px] text-ink mt-1.5">{card.title}</h3>
                    <p className="text-[12.5px] leading-[1.68] text-ink-soft mt-2">{card.body}</p>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* capabilities */}
        <section id="capabilities" className="py-20 bg-card border-y border-line">
          <div className="mx-auto max-w-[1180px] px-5">
            <div className="text-center max-w-[42rem] mx-auto mb-10">
              <p className="cx-overline">The everyday office</p>
              <h2 className="font-editorial font-medium text-[clamp(30px,3.8vw,46px)] leading-[1.08] tracking-[-0.04em] mt-3 mb-3">Everything your office needs to keep moving.</h2>
              <p className="text-[14px] leading-[1.8] text-ink-soft">Bring essential office work into one considered space. Less switching between tools, more time for the work that matters.</p>
            </div>
            <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {FEATURES.map((f) => (
                <li key={f.title} className="card p-5 min-h-[168px]">
                  <span className="size-10 rounded-xl grid place-items-center mb-4 bg-surface-elevated border border-line-soft"><f.icon size={21} /></span>
                  <h3 className="font-display font-bold text-[14px] mb-1.5">{f.title}</h3>
                  <p className="text-[12px] leading-[1.65] text-ink-soft">{f.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* workflow */}
        <section id="workflow" className="py-20">
          <div className="mx-auto max-w-[1180px] px-5 grid lg:grid-cols-[.85fr_1.15fr] gap-12 items-center">
            <div>
              <p className="cx-overline">Documents that move with work</p>
              <h2 className="font-editorial font-medium text-[clamp(30px,3.8vw,44px)] leading-[1.08] tracking-[-0.04em] mt-3 mb-3">From submission to approval, without losing the story.</h2>
              <p className="text-[14px] leading-[1.85] text-ink-soft">Work should not disappear into inboxes or get separated from its decisions. CORTEXA keeps each stage connected, so people can see what happened, what is needed and who owns the next step.</p>
              <ol className="mt-6 space-y-3.5">
                {STEPS.map(([t, d], i) => (
                  <li key={t} className="flex gap-3">
                    <span className="size-7 rounded-lg bg-[#eaf6fc] text-[#0a72c2] font-display font-extrabold text-[11px] grid place-items-center shrink-0">0{i + 1}</span>
                    <span><strong className="block text-[13px]">{t}</strong><span className="text-[12px] text-ink-faint">{d}</span></span>
                  </li>
                ))}
              </ol>
            </div>
            <div className="rounded-[22px] border border-line bg-surface-elevated p-6 sm:p-8">
              <div className="rounded-[18px] bg-card border border-line p-5 max-w-[500px] mx-auto">
                <div className="flex justify-between items-center pb-4 border-b border-line-soft"><strong className="font-display text-[13px]">Document workflow</strong><span className="font-mono text-[9px] text-moss-600 bg-moss-100 px-2 py-1 rounded-[6px]">On track</span></div>
                <ol className="grid grid-cols-4 gap-2 mt-6 text-center">
                  {[['Submitted', 'Registered'], ['Reviewed', 'Comments added'], ['Approved', 'Decision recorded'], ['Archived', 'Filed securely']].map(([a, b], i) => (
                    <li key={a}><span className={'mx-auto mb-2 size-10 rounded-xl grid place-items-center font-mono font-medium text-[12px] ' + TONES[i % 3]}>0{i + 1}</span><b className="block text-[10px]">{a}</b><small className="block text-[9px] text-ink-faint mt-1">{b}</small></li>
                  ))}
                </ol>
                <div className="mt-6 p-3 rounded-[12px] bg-paper border border-line-soft flex items-center gap-3">
                  <span className="size-8 rounded-lg bg-pine-100 text-pine-700 text-[8.5px] font-mono font-medium grid place-items-center">DOC</span>
                  <div><strong className="block text-[10px]">Quarterly programme report</strong><small className="text-[9px] text-ink-faint font-mono">COR-2026-0148</small></div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* connect */}
        <section id="connect" className="py-20 bg-[#170f42] text-white">
          <div className="mx-auto max-w-[1180px] px-5 grid lg:grid-cols-2 gap-12 items-center">
            <div>
              <p className="font-mono text-[9.5px] tracking-[0.16em] uppercase text-[#05e1f7]">Cortexa Connect · first release</p>
              <h2 className="font-editorial font-medium text-[clamp(28px,3.6vw,44px)] leading-[1.08] tracking-[-0.04em] mt-3 mb-3">Better-connected organisations. Without losing control.</h2>
              <p className="text-[14px] leading-[1.8] text-[#c0bfd6]">Organisations and individuals can share documents into a common workspace, review revisions, record observations and track agreed actions, while each keeps its own records, roles and permissions.</p>
              <p className="text-[11px] text-[#aaa8c9] mt-3">Opening a workspace needs a paid plan or the free trial; joining one is free. Invitations are passed on by you: CORTEXA does not email them yet.</p>
            </div>
            <ul className="rounded-[20px] border border-white/15 bg-white/[0.04] p-5">
              {[['A', 'Organisation A', 'Own workspace, own permissions'], ['B', 'Organisation B', 'Shared review channel'], ['C', 'Partner organisation', 'Action tracking and responses']].map(([m, n, s]) => (
                <li key={m} className="flex items-center gap-3 py-3 border-b border-white/10 last:border-0">
                  <span className="size-9 rounded-xl grid place-items-center font-mono font-medium text-[11px] bg-[#05e1f7]/15 text-[#05e1f7] border border-[#05e1f7]/30">{m}</span>
                  <span><strong className="block text-[12px]">{n}</strong><small className="text-[10px] text-[#aaa8c9]">{s}</small></span>
                  <span className="ml-auto font-mono text-[9px] text-[#c0bfd6]">Participant</span>
                </li>
              ))}
              <li className="text-[10px] text-[#aaa8c9] pt-3">Illustrative concept only.</li>
            </ul>
          </div>
        </section>

        {/* devices */}
        <section id="devices" className="py-16 bg-card border-b border-line">
          <div className="mx-auto max-w-[1180px] px-5 grid md:grid-cols-[.85fr_1.15fr] gap-10 items-center">
            <div>
              <p className="cx-overline">Work, wherever you are</p>
              <h2 className="font-editorial font-medium text-[34px] tracking-[-0.035em] mt-3 mb-3">One workspace. Every screen.</h2>
              <p className="text-[14px] leading-[1.8] text-ink-soft">The same workspace adapts to desktop, tablet and phone, with navigation and layouts built for each.</p>
              <p className="font-mono text-[10px] tracking-[0.08em] text-ink-faint mt-5">Desktop · Tablet · Mobile · Four working atmospheres</p>
            </div>
            <div className="flex items-center justify-center gap-5" aria-hidden>
              <div className="w-[min(400px,68%)] rounded-[20px] bg-[#15112f] p-2.5"><div className="rounded-[14px] bg-card p-4 min-h-[190px] border border-line"><div className="h-2 w-16 rounded bg-[#05e1f7]/60 mb-4" /><div className="h-10 rounded-lg mb-2.5 bg-surface-elevated border border-line-soft" /><div className="grid grid-cols-3 gap-2">{[0, 1, 2].map((i) => <div key={i} className="h-14 rounded-lg border border-line-soft bg-paper" />)}</div></div></div>
              <div className="w-[104px] rounded-[22px] bg-[#15112f] p-1.5"><div className="rounded-[17px] bg-card p-3 min-h-[170px] space-y-2 border border-line"><div className="h-1.5 w-9 rounded bg-[#05e1f7]/70" />{[0, 1, 2].map((i) => <div key={i} className="h-8 rounded-md bg-surface-elevated border border-line-soft" />)}</div></div>
            </div>
          </div>
        </section>

        {/* Plans & Free Trials (live from Ominet Admin Centre) */}
        {catalog.plans.length > 0 && (
          <section id="plans" className="py-20 bg-paper border-b border-line">
            <div className="mx-auto max-w-[1180px] px-5">
              <div className="text-center max-w-[40rem] mx-auto mb-10">
                <p className="cx-overline">Plans &amp; free trials</p>
                <h2 className="font-editorial font-medium text-[clamp(28px,3.6vw,44px)] leading-[1.08] tracking-[-0.04em] mt-2.5">
                  Start free, scale to sovereign control.
                </h2>
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
                {catalog.plans.map((p) => (
                  <article
                    key={p.id}
                    className={`card p-5 flex flex-col justify-between gap-5 ${p.highlighted ? 'border-pine-600/70' : ''}`}
                  >
                    <div className="space-y-2.5">
                      <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-ink-faint">
                        {p.highlighted ? 'Recommended' : (p.freeTrialDays > 0 ? `${p.freeTrialDays}-day free trial` : 'Forever free')}
                      </p>
                      <h3 className="font-display font-bold text-[19px] text-ink">{p.tier}</h3>
                      <p className="font-display font-bold text-[24px] text-ink tabular-nums">
                        {formatPlanPrice(p.monthlyPrice, p.currency)}
                        {p.monthlyPrice > 0 && <span className="text-[12px] font-normal text-ink-faint"> / mo</span>}
                      </p>
                      <p className="text-[12.5px] leading-relaxed text-ink-soft">{p.tagline}</p>
                      <p className="text-[11px] font-mono text-ink-faint pt-1">
                        {p.maxSeats === 0 ? 'Unlimited seats' : `Up to ${p.maxSeats} seats`} · {p.storageLabel}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onGetStarted}
                      className={p.highlighted ? 'btn-primary btn-sm w-full' : 'btn-ghost btn-sm w-full'}
                    >
                      {p.freeTrialDays > 0 ? `Start ${p.freeTrialDays}-day trial` : 'Get started'}
                    </button>
                  </article>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Blog & Platform Updates (live from Ominet Admin Centre CMS) */}
        {catalog.blog.length > 0 && (
          <section id="updates" className="py-20 bg-card border-b border-line">
            <div className="mx-auto max-w-[1180px] px-5">
              <div className="flex flex-wrap items-end justify-between gap-4 mb-8">
                <div>
                  <p className="cx-overline">Ominet Digital journal</p>
                  <h2 className="font-editorial font-medium text-[clamp(28px,3.4vw,42px)] leading-[1.08] tracking-[-0.04em] mt-2">
                    Latest updates &amp; guides.
                  </h2>
                </div>
                {onOpenBlog && (
                  <button type="button" onClick={onOpenBlog} className="btn-ghost btn-sm">
                    Explore full feature blog <IcArrowRightSafe />
                  </button>
                )}
              </div>
              <div className="grid md:grid-cols-3 gap-4 items-stretch">
                {catalog.blog.slice(0, 6).map((post) => (
                  <button
                    key={post.id}
                    type="button"
                    onClick={() => setReadingPost(post)}
                    className="card overflow-hidden flex flex-col text-left cursor-pointer hover:border-pine-600/60 transition-colors"
                  >
                    {post.coverImage && (
                      <div className="h-44 bg-[#140e38] overflow-hidden shrink-0">
                        <img src={post.coverImage} alt="" className="w-full h-full object-cover" />
                      </div>
                    )}
                    <div className="p-5 flex-1 flex flex-col justify-between gap-3">
                      <div className="space-y-1.5">
                        <p className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-ink-faint">
                          {post.category} · {post.publishedAt}
                        </p>
                        <h3 className="font-display font-bold text-[15px] text-ink leading-snug">{post.title}</h3>
                        <p className="text-[12.5px] leading-relaxed text-ink-soft line-clamp-3">{post.excerpt}</p>
                      </div>
                      <span className="text-[12px] font-semibold text-pine-600">Read article →</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* CTA */}
        <section className="cx-focus-card !rounded-none py-20 text-center text-white">
          <div className="mx-auto max-w-[1180px] px-5 relative z-10">
            <h2 className="font-editorial font-medium text-[clamp(30px,4.2vw,48px)] tracking-[-0.04em] mb-3">Bring your office together.</h2>
            <p className="text-[14px] text-[#cbc8e1] max-w-[34rem] mx-auto leading-relaxed">Give your team one place to organise work, manage documents and move decisions forward.</p>
            <div className="flex flex-wrap justify-center gap-3 mt-7">
              <button className="rounded-[11px] bg-[#05e1f7] hover:bg-[#33e8f9] text-[#09202b] font-bold text-[12.5px] px-5 py-3 cursor-pointer inline-flex items-center gap-2 transition-colors" onClick={onGetStarted}>Set up your organisation <IcArrowRightSafe /></button>
              <button className="rounded-[11px] border border-white/30 bg-white/10 text-white hover:bg-white/20 text-[12.5px] font-medium px-5 py-3 cursor-pointer transition-colors" onClick={onSignIn}>Already have an account? Sign in</button>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-card">
        <div className="mx-auto max-w-[1180px] px-5 py-8 flex flex-wrap items-center justify-between gap-4">
          <BrandHorizontalAuto height={30} />
          <div className="text-[10.5px] text-ink-faint sm:text-right leading-relaxed">
            {onOpenBlog && (
              <p className="mb-1">
                <button type="button" onClick={onOpenBlog} className="font-semibold text-pine-600 hover:underline cursor-pointer">
                  Blog &amp; complete feature guide
                </button>
              </p>
            )}
            <p>© 2026 CORTEXA Office. All rights reserved.</p>
            <p>Built by <a className="font-bold text-ink-soft hover:underline" href="https://www.ominetdigital.com.ng" target="_blank" rel="noopener noreferrer">Ominet Digital.</a></p>
          </div>
        </div>
      </footer>

      {readingPost && (
        <Modal
          open
          onClose={() => setReadingPost(null)}
          w="max-w-2xl"
          title={readingPost.title}
          subtitle={`${readingPost.category} · ${readingPost.author} · ${readingPost.publishedAt} · ${readingPost.readMinutes} min read`}
          footer={<button type="button" className="btn-primary" onClick={() => setReadingPost(null)}>Close</button>}
        >
          <div className="space-y-4">
            {readingPost.coverImage && (
              <img src={readingPost.coverImage} alt="" className="w-full aspect-[16/9] object-cover rounded-xl border border-line" />
            )}
            <p className="text-[14px] font-medium text-ink leading-relaxed">{readingPost.excerpt}</p>
            <div className="space-y-3 border-t border-line-soft pt-3">
              {readingPost.body.split(/\n{2,}/).map((block, i) => {
                const t = block.trim();
                if (!t) return null;
                if (t.startsWith('## ')) {
                  return <h4 key={i} className="font-display font-bold text-[15px] text-ink pt-1">{t.slice(3).trim()}</h4>;
                }
                const lines = t.split('\n').map((l) => l.trim()).filter(Boolean);
                if (lines.every((l) => l.startsWith('- '))) {
                  return (
                    <ul key={i} className="list-disc pl-5 space-y-1 text-[13.5px] text-ink-soft leading-relaxed">
                      {lines.map((l, j) => <li key={j}>{l.slice(2).replace(/\*\*(.+?)\*\*:/g, '$1:')}</li>)}
                    </ul>
                  );
                }
                return <p key={i} className="text-[13.5px] text-ink-soft leading-relaxed">{lines.join(' ')}</p>;
              })}
            </div>
            {onOpenBlog && (
              <div className="pt-2 border-t border-line-soft">
                <button
                  type="button"
                  className="text-[12.5px] font-semibold text-pine-600 hover:underline cursor-pointer"
                  onClick={() => { setReadingPost(null); onOpenBlog(); }}
                >
                  Open full Blog &amp; Feature Guide →
                </button>
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}
