import React from 'react';
import { BrandHorizontalAuto } from '../components/brand';
import { IcFile, IcStamp, IcCheckSquare, IcCalendar, IcScan, IcArchive, IcChart, IcBranch, IcArrowRightSafe } from '../components/welcome-icons';
import officeWide from '../assets/hero-office-1800.webp';
import officeSmall from '../assets/hero-office-900.webp';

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
const TONES = ['bg-[#eaf6fc] text-[#0a72c2]', 'bg-[#f3edff] text-[#7a0bdb]', 'bg-[#fff4e9] text-[#c9701a]'];

const STEPS = [
  ['Submit and register', 'Give incoming work a clear starting point and reference.'],
  ['Review and minute', 'Capture comments, corrections and observations in context.'],
  ['Route and approve', 'Move work to the right people with visible responsibilities.'],
  ['Track and archive', 'Keep the final outcome and its history connected.'],
];

export function Welcome({ onSignIn, onGetStarted }: { onSignIn: () => void; onGetStarted: () => void }) {
  return (
    <div className="min-h-screen bg-paper text-ink">
      <a href="#welcome-main" className="skip-link">Skip to main content</a>
      <header className="sticky top-0 z-30 bg-card/90 backdrop-blur border-b border-line">
        <div className="mx-auto max-w-[1180px] flex items-center justify-between gap-4 px-5 h-[68px]">
          <a href="#home" aria-label="CORTEXA Office home"><BrandHorizontalAuto height={34} /></a>
          <nav aria-label="Sections" className="hidden md:flex items-center gap-7 text-[12px] font-semibold text-ink-soft">
            <a className="hover:text-ink" href="#capabilities">Capabilities</a>
            <a className="hover:text-ink" href="#workflow">How it works</a>
            <a className="hover:text-ink" href="#connect">Cortexa Connect</a>
            <a className="hover:text-ink" href="#devices">Devices</a>
          </nav>
          <div className="flex items-center gap-2">
            <button className="btn-ghost" onClick={onSignIn}>Sign in</button>
            <button className="btn-primary" onClick={onGetStarted}>Get started <IcArrowRightSafe /></button>
          </div>
        </div>
      </header>

      <main id="welcome-main" tabIndex={-1} className="outline-none">
        {/* hero */}
        <section id="home" className="relative overflow-hidden">
          <span aria-hidden className="pointer-events-none absolute -right-64 top-24 size-[620px] rounded-full border border-line shadow-[0_0_0_42px_rgba(11,140,208,0.04),0_0_0_90px_rgba(11,140,208,0.03)]" />
          <div className="relative mx-auto max-w-[1180px] px-5 pt-14 pb-6 md:pt-20 md:pb-8 grid lg:grid-cols-[.9fr_1.1fr] gap-12 items-center">
            <div>
              <p className="inline-flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#0c7fb8]">
                <span aria-hidden className="w-6 h-0.5 rounded bg-gradient-to-r from-[#05cde8] to-[#8e0fef]" />The connected office platform
              </p>
              <h1 className="font-display font-extrabold text-[clamp(38px,5.2vw,62px)] leading-[1.06] tracking-[-0.045em] mt-5 mb-5">
                Good work happens when <span className="bg-gradient-to-r from-[#0b8cd0] via-[#6d36d5] to-[#d93c91] bg-clip-text text-transparent">everything works together.</span>
              </h1>
              <p className="text-[15.5px] leading-[1.8] text-ink-soft max-w-[30rem]">
                Your documents, people, processes and decisions, in one place. From the first document to the final approval, CORTEXA helps your organisation manage work, communicate clearly and keep everything moving.
              </p>
              <div className="flex flex-wrap gap-3 mt-8">
                <button className="btn-primary !px-5 !py-3" onClick={onGetStarted}>Get started <IcArrowRightSafe /></button>
                <button className="btn-ghost !px-5 !py-3 border border-line" onClick={onSignIn}>Sign in to your workspace</button>
              </div>
              <p className="text-[11px] text-ink-faint mt-7">One connected workspace. Your organisation's way.</p>
            </div>

            <figure aria-label="Product preview" className="relative">
              <div className="rounded-2xl border border-line bg-card shadow-[0_30px_80px_rgba(27,35,83,0.14)] overflow-hidden">
                <div className="flex items-center justify-between h-12 px-4 border-b border-line-soft">
                  <span className="font-display font-extrabold text-[11px] tracking-wide">CORTEXA <span className="text-[#0b8cd0]">OFFICE</span></span>
                  <span className="hidden sm:block w-2/5 h-6 rounded-md bg-paper border border-line-soft" />
                  <span className="size-6 rounded-full bg-gradient-to-br from-[#f0c4a4] to-[#a15e4d]" />
                </div>
                <div className="grid grid-cols-[110px_1fr] min-h-[310px]">
                  <div className="bg-pine-900 p-3 space-y-1.5" aria-hidden>
                    {['Overview', 'Documents', 'Workflows', 'Tasks', 'Calendar', 'People'].map((l, i) => (
                      <div key={l} className={'rounded-md px-2 py-2 text-[8px] ' + (i === 0 ? 'bg-white/15 text-white' : 'text-[#d6d5e8]')}>{l}</div>
                    ))}
                  </div>
                  <div className="p-4 bg-paper" aria-hidden>
                    <div className="rounded-lg p-4 border border-line-soft flex justify-between items-center" style={{ background: 'linear-gradient(110deg,#edf7ff,#f5f1ff)' }}>
                      <div><p className="text-[7px] font-bold tracking-[0.12em] text-[#5f86a7] uppercase">Organisation workspace</p><p className="font-display font-extrabold text-[15px] text-[#171343] my-1">Good morning, team.</p><p className="text-[8px] text-[#7b7a92]">Your office, moving in sync.</p></div>
                      <span className="size-14 rounded-full" style={{ background: 'radial-gradient(circle at 32% 25%,#a2e9ff,#278bd5 45%,#8d4fe4 85%)' }} />
                    </div>
                    <div className="grid grid-cols-3 gap-2 my-3">
                      {[['Active documents', '128'], ['Pending approvals', '12'], ['Team tasks', '46']].map(([a, b]) => (
                        <div key={a} className="rounded-lg bg-card border border-line-soft p-2.5"><p className="text-[7px] text-ink-faint">{a}</p><p className="font-display font-extrabold text-[16px]">{b}</p></div>
                      ))}
                    </div>
                    {[['Document review', '82%'], ['Approval routing', '58%'], ['Team response', '94%']].map(([a, w]) => (
                      <div key={a} className="mb-2"><p className="text-[7px] text-ink-faint">{a}</p><div className="h-1.5 rounded bg-line-soft"><div className="h-full rounded bg-gradient-to-r from-[#0b8cd0] to-[#8e0fef]" style={{ width: w }} /></div></div>
                    ))}
                  </div>
                </div>
              </div>
              <figcaption className="text-[10px] text-ink-faint text-right mt-2">A product preview. Illustrative interface and sample figures.</figcaption>
            </figure>
          </div>
          {/* the team behind the product preview: feathered edges let the studio wall melt into the page */}
          <div className="relative mx-auto max-w-[1180px] px-2 sm:px-5 pb-8">
            <img
              src={officeWide} srcSet={`${officeSmall} 900w, ${officeWide} 1800w`} sizes="(max-width: 1180px) 100vw, 1140px"
              width={1800} height={927} decoding="async" className="hero-photo w-full h-auto"
              alt="Three colleagues at work in a bright office, with computers, a printer and stacks of files on their desks"
            />
            <p className="text-[10px] text-ink-faint text-right px-3">Photo by <a className="underline hover:text-ink" href="https://www.freepik.com" target="_blank" rel="noopener noreferrer">Freepik</a></p>
          </div>
        </section>

        {/* capabilities */}
        <section id="capabilities" className="py-20 bg-card border-y border-line">
          <div className="mx-auto max-w-[1180px] px-5">
            <div className="text-center max-w-[40rem] mx-auto mb-10">
              <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#0c7fb8]">The everyday office</p>
              <h2 className="font-display font-extrabold text-[clamp(27px,3.4vw,40px)] leading-[1.15] tracking-[-0.035em] mt-3 mb-3">Everything your office needs to keep moving.</h2>
              <p className="text-[14px] leading-[1.8] text-ink-soft">Bring essential office work into one considered space. Less switching between tools, more time for the work that matters.</p>
            </div>
            <ul className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              {FEATURES.map((f, i) => (
                <li key={f.title} className="card p-5 min-h-[170px]">
                  <span className={'size-10 rounded-xl grid place-items-center mb-4 ' + TONES[i % 3]}><f.icon /></span>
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
              <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#0c7fb8]">Documents that move with work</p>
              <h2 className="font-display font-extrabold text-[clamp(27px,3.4vw,40px)] leading-[1.15] tracking-[-0.035em] mt-3 mb-3">From submission to approval, without losing the story.</h2>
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
            <div className="rounded-3xl border border-line p-6 sm:p-8" style={{ background: 'linear-gradient(140deg,#f0f8ff,#f5f1ff)' }}>
              <div className="rounded-2xl bg-card border border-line p-5 max-w-[500px] mx-auto">
                <div className="flex justify-between items-center pb-4 border-b border-line-soft"><strong className="font-display text-[13px]">Document workflow</strong><span className="text-[9px] text-[#15876a] bg-[#eaf8f2] px-2 py-1 rounded-full">On track</span></div>
                <ol className="grid grid-cols-4 gap-2 mt-6 text-center">
                  {[['Submitted', 'Registered'], ['Reviewed', 'Comments added'], ['Approved', 'Decision recorded'], ['Archived', 'Filed securely']].map(([a, b], i) => (
                    <li key={a}><span className={'mx-auto mb-2 size-10 rounded-xl grid place-items-center font-display font-extrabold text-[13px] ' + TONES[i % 3]}>{i + 1}</span><b className="block text-[10px]">{a}</b><small className="block text-[9px] text-ink-faint mt-1">{b}</small></li>
                  ))}
                </ol>
                <div className="mt-6 p-3 rounded-lg bg-paper border border-line-soft flex items-center gap-3">
                  <span className="size-8 rounded-md bg-[#eaf3ff] text-[#1876c6] text-[8px] font-extrabold grid place-items-center">DOC</span>
                  <div><strong className="block text-[10px]">Quarterly programme report</strong><small className="text-[9px] text-ink-faint">Sample reference COR-2026-0148</small></div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* connect */}
        <section id="connect" className="py-20 bg-pine-900 text-white">
          <div className="mx-auto max-w-[1180px] px-5 grid lg:grid-cols-2 gap-12 items-center">
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#7fe7f2]">Cortexa Connect · first release</p>
              <h2 className="font-display font-extrabold text-[clamp(27px,3.4vw,40px)] leading-[1.15] tracking-[-0.035em] mt-3 mb-3">Better-connected organisations. Without losing control.</h2>
              <p className="text-[14px] leading-[1.85] text-[#c0bfd6]">Organisations and individuals can share documents into a common workspace, review revisions, record observations and track agreed actions, while each keeps its own records, roles and permissions.</p>
              <p className="text-[11px] text-[#aaa8c9] mt-3">Opening a workspace needs a paid plan or the free trial; joining one is free. Invitations are passed on by you: CORTEXA does not email them yet.</p>
            </div>
            <ul className="rounded-2xl border border-white/15 bg-white/5 p-5">
              {[['A', 'Organisation A', 'Own workspace, own permissions'], ['B', 'Organisation B', 'Shared review channel'], ['C', 'Partner organisation', 'Action tracking and responses']].map(([m, n, s]) => (
                <li key={m} className="flex items-center gap-3 py-3 border-b border-white/10 last:border-0">
                  <span className="size-9 rounded-xl grid place-items-center font-display font-extrabold text-[11px]" style={{ background: 'linear-gradient(145deg,#0b8cd0,#8e0fef)' }}>{m}</span>
                  <span><strong className="block text-[12px]">{n}</strong><small className="text-[10px] text-[#aaa8c9]">{s}</small></span>
                  <span className="ml-auto text-[9px] text-[#c0bfd6] bg-white/10 rounded-full px-2 py-1">Participant</span>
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
              <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-[#0c7fb8]">Work, wherever you are</p>
              <h2 className="font-display font-extrabold text-[32px] tracking-[-0.03em] mt-3 mb-3">One workspace. Every screen.</h2>
              <p className="text-[14px] leading-[1.8] text-ink-soft">The same workspace adapts to desktop, tablet and phone, with navigation and layouts built for each.</p>
              <div className="flex flex-wrap gap-2 mt-5">{['Desktop', 'Tablet', 'Mobile', 'Light and dark themes'].map((t) => <span key={t} className="text-[10px] border border-line rounded-full px-3 py-1.5 text-ink-soft bg-paper">{t}</span>)}</div>
            </div>
            <div className="flex items-center justify-center gap-5" aria-hidden>
              <div className="w-[min(400px,68%)] rounded-2xl bg-pine-900 p-2"><div className="rounded-xl bg-card p-4 min-h-[190px]"><div className="h-2 w-16 rounded bg-pine-900 mb-4" /><div className="h-10 rounded-lg mb-2.5" style={{ background: 'linear-gradient(90deg,#eaf6fc,#f3edff)' }} /><div className="grid grid-cols-3 gap-2">{[0, 1, 2].map((i) => <div key={i} className="h-14 rounded-lg border border-line-soft bg-paper" />)}</div></div></div>
              <div className="w-[104px] rounded-[22px] bg-[#17152d] p-1.5"><div className="rounded-[17px] bg-card p-3 min-h-[170px] space-y-2"><div className="h-1.5 w-9 rounded bg-pine-900" />{[0, 1, 2].map((i) => <div key={i} className="h-8 rounded-md" style={{ background: 'linear-gradient(100deg,#eaf6fc,#f3edff)' }} />)}</div></div>
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="py-20 text-center text-white" style={{ background: 'linear-gradient(110deg,#0c82bf,#292078 62%,#5c27a6)' }}>
          <div className="mx-auto max-w-[1180px] px-5">
            <h2 className="font-display font-extrabold text-[clamp(28px,4vw,44px)] tracking-[-0.035em] mb-3">Bring your office together.</h2>
            <p className="text-[14px] text-[#e1e1f0] max-w-[34rem] mx-auto leading-relaxed">Give your team one place to organise work, manage documents and move decisions forward.</p>
            <div className="flex flex-wrap justify-center gap-3 mt-7">
              <button className="btn bg-white text-pine-900 hover:bg-pine-100 font-semibold !px-5 !py-3" onClick={onGetStarted}>Set up your organisation <IcArrowRightSafe /></button>
              <button className="btn border border-white/40 bg-white/10 text-white hover:bg-white/20 !px-5 !py-3" onClick={onSignIn}>Already have an account? Sign in</button>
            </div>
          </div>
        </section>
      </main>

      <footer className="bg-card">
        <div className="mx-auto max-w-[1180px] px-5 py-8 flex flex-wrap items-center justify-between gap-4">
          <BrandHorizontalAuto height={30} />
          <div className="text-[10.5px] text-ink-faint sm:text-right leading-relaxed">
            <p>© 2026 CORTEXA Office. All rights reserved.</p>
            <p>Built by <a className="font-bold text-ink-soft hover:underline" href="https://www.ominetdigital.com.ng" target="_blank" rel="noopener noreferrer">Ominet Digital.</a></p>
          </div>
        </div>
      </footer>
    </div>
  );
}
