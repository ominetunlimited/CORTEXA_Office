/* Issue documents: invoices, receipts and other client-facing documents as PDFs (receipts A5, everything else A4).
   Generated on the device, so it works offline once the fonts are cached. Filing a copy in Documents uses the
   ordinary document register, so it is numbered, permissioned and audited like every other record. */
import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import { BACKEND_MODE } from '../lib/supabase';
import * as idn from '../lib/identity';
import { DOC_LANGS, docLangFor, labelsFor } from '../docs/i18n';
import { hasWords } from '../docs/words';
const hasWordsFor = (l: string) => hasWords(l.slice(0, 2));
import { IssuedRegister } from './IssuedRegister';
import { Field, Seg, Toggle, EmptyState } from './ui';
import { IcDownload, IcFile, IcPlus, IcTrash } from './icons';
import { paperFor, KINDS, KIND_LIST, CLASS_LABEL, type DocClass, type CourseRow, amountInWordsFor, parseMoney, resolveTotals, formatMoney, validateInput, type DocKind, type DocInput, type PayItem, payslipTotals, type Line, type StatementRow } from '../docs/model';
import { TEMPLATES, defaultTemplateFor, templateFamilyFor } from '../docs/templates';
import { EMPTY_BRANDING, loadBranding, watermarkOf, WATERMARK_STYLES } from '../docs/branding';
import { SignaturePad } from './SignaturePad';
const PdfPages = lazy(() => import('./PdfPages'));
import { PRESETS } from '../docs/presets';
import { addressLines, asHex, logoForPdf, logoFromDataUrl, makeCalibrationPdf, makePdf, readDefaults, saveDefaults } from '../docs/browser';
import { ORG_BRANDING_EVENT, loadOrgBranding, resolveOrgLogo } from '../lib/org-branding';
import type { DocCategory } from '../lib/types';
import { OfflineSerialPanel } from './OfflineSerialPanel';

const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
interface LineRow { description: string; detail: string; qty: string; unit: string; price: string }
interface StmtRow { date: string; description: string; debit: string; credit: string }
const sha256Hex = async (b: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b as BufferSource))).map((x) => x.toString(16).padStart(2, '0')).join('');
const sigImage = (url: string | null) => logoFromDataUrl(url ?? undefined);
const emptyLine = (): LineRow => ({ description: '', detail: '', qty: '1', unit: '', price: '' });

interface TermRow { name: string; courses: { code: string; title: string; credits: string; grade: string; points: string }[] }
const emptyCourse = () => ({ code: '', title: '', credits: '3', grade: '', points: '' });

export function IssueDocuments({ classes = ['finance'] }: { classes?: DocClass[] }) {
  const { org, me, db, departments, addDocument, toast, canUser } = useStore();
  const orgId = org?.id ?? me?.orgId ?? '';
  const saved = useMemo(() => readDefaults(orgId), [orgId]);
  const [kind, setKind] = useState<DocKind>(KIND_LIST.find((k) => classes.includes(k.docClass))?.kind ?? 'invoice');
  const info = KINDS[kind];
  const [templateId, setTemplateId] = useState(saved.templateId ?? 'inv-classic');
  const [accent, setAccent] = useState(saved.accent ?? '');
  const [number, setNumber] = useState('');
  const [issueDate, setIssueDate] = useState(today());
  const [dueDate, setDueDate] = useState(plusDays(30));
  const [reference, setReference] = useState('');
  const [client, setClient] = useState({ name: '', address: '', email: '', phone: '', taxId: '' });
  const [lines, setLines] = useState<LineRow[]>([emptyLine()]);
  const [stmt, setStmt] = useState<StmtRow[]>([{ date: today(), description: '', debit: '', credit: '' }]);
  const [discType, setDiscType] = useState<'percent' | 'amount'>('percent');
  const [disc, setDisc] = useState('');
  const [taxLabel, setTaxLabel] = useState(saved.taxLabel ?? 'VAT');
  const [taxRate, setTaxRate] = useState(saved.taxRate ?? '');
  const [taxInc, setTaxInc] = useState(saved.taxInclusive ?? false);
  const [payMethod, setPayMethod] = useState('');
  const [payRef, setPayRef] = useState('');
  const [paid, setPaid] = useState('');
  const [bank, setBank] = useState(saved.bank ?? '');
  const [notes, setNotes] = useState(saved.notes ?? '');
  const [terms, setTerms] = useState(saved.terms ?? '');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [facts, setFacts] = useState<{ label: string; value: string }[]>([]);
  const [cert, setCert] = useState({ orientation: 'landscape' as 'landscape' | 'portrait', lead: '', title: '', detail: '', seal: '', sigs: [{ name: '', title: '' }, { name: '', title: '' }, { name: '', title: '' }] });
  const [brandTick, setBrandTick] = useState(0);
  const [resolvedLogo, setResolvedLogo] = useState<{ bytes: Uint8Array; type: 'png' | 'jpg' } | undefined>(() => logoFromDataUrl(resolveOrgLogo(org)));
  const [terms3, setTerms3] = useState<TermRow[]>([{ name: '', courses: [emptyCourse()] }]);
  const [gradingKey, setGradingKey] = useState('');
  const [branding, setBranding] = useState(EMPTY_BRANDING);
  const [wmOff, setWmOff] = useState(false);
  const [esignOn, setEsignOn] = useState(false);
  const [mySig, setMySig] = useState<string | null>(null);
  const [sigMsg, setSigMsg] = useState('');
  const [pageBlob, setPageBlob] = useState<Blob | null>(null);
  const showPreview = async () => { if (!input || problems.length) return; setBusy('preview'); try { const r = await makePdf(input); setPageBlob(r.blob); setPages(r.pages); setError(''); } catch (e) { setError(e instanceof Error ? e.message : 'The preview could not be made.'); } finally { setBusy(''); } };
  const [mailOpen, setMailOpen] = useState(false);
  const [mail, setMail] = useState({ to: '', message: '' });
  const [earn, setEarn] = useState<{ label: string; amount: string }[]>([{ label: 'Basic salary', amount: '' }]);
  const [deduct, setDeduct] = useState<{ label: string; amount: string }[]>([{ label: 'Income tax (PAYE)', amount: '' }]);
  const [signoffs, setSignoffs] = useState<{ label: string; name: string }[]>([]);
  const [signName, setSignName] = useState(saved.signName ?? me?.name ?? '');
  const [signTitle, setSignTitle] = useState(saved.signTitle ?? '');
  const [language, setLanguage] = useState<string>(docLangFor(org?.language));
  const [lhMsg, setLhMsg] = useState('');
  const [regTick, setRegTick] = useState(0);
  const issuedRef = useRef<{ key: string; id: string; number: string; recorded: boolean; signedAt?: string; fp?: string } | null>(null);
  const [busy, setBusy] = useState<'' | 'preview' | 'download' | 'file' | 'email'>('');
  const [error, setError] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [pages, setPages] = useState(0);
  const canInline = typeof navigator !== 'undefined' && (navigator as Navigator & { pdfViewerEnabled?: boolean }).pdfViewerEnabled === true;
  const currency = org?.currency ?? { code: 'NGN', symbol: '₦' };

  /* in backend mode the organisation's saved letterhead is the source; it fills the form once */
  useEffect(() => {
    if (!BACKEND_MODE || !orgId) return;
    let live = true;
    idn.loadLetterhead(orgId).then((r) => {
      if (!live || !r.ok || !r.data) return; const l = r.data;
      setBank(l.bank_lines.join('\n')); setTaxLabel(l.tax_label); setTaxRate(l.tax_rate ? String(l.tax_rate) : ''); setTaxInc(l.tax_inclusive);
      setTerms(l.terms ?? ''); setNotes(l.notes ?? ''); if (l.signer_name) setSignName(l.signer_name); setSignTitle(l.signer_title ?? ''); setAccent(l.accent ?? '');
      if (l.template_id && TEMPLATES.some((t) => t.id === l.template_id)) setTemplateId(l.template_id);
    });
    return () => { live = false; };
  }, [orgId]);
  /* organisation branding (watermark, footer, preferred designs) and the signer's own saved signature */
  useEffect(() => {
    if (!orgId) return; let live = true;
    loadBranding(orgId).then((b) => { if (live) setBranding(b); });
    if (BACKEND_MODE) idn.loadMySignature().then((r) => { if (live && r.ok) setMySig(r.data ?? null); });
    else { try { if (live) setMySig(localStorage.getItem(`cortexa.mysig.${me?.id ?? 'me'}`)); } catch { /* optional */ } }
    return () => { live = false; };
  }, [orgId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const d = branding.default_templates[templateFamilyFor(kind)];
    if (d && TEMPLATES.some((t) => t.id === d && t.family === templateFamilyFor(kind)) && !saved.templateId) setTemplateId(d);
  }, [branding, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  /* keep org logo synced across Admin branding uploads, account logoUrl, WebP/SVG/URL formats */
  useEffect(() => {
    const onBrand = () => setBrandTick((t) => t + 1);
    window.addEventListener(ORG_BRANDING_EVENT, onBrand);
    return () => window.removeEventListener(ORG_BRANDING_EVENT, onBrand);
  }, []);
  const activeLogoUrl = resolveOrgLogo(org);
  const activeBrand = loadOrgBranding();
  const displayOrgName = activeBrand.name || org?.name || '';
  useEffect(() => {
    let live = true;
    const sync = logoFromDataUrl(activeLogoUrl);
    if (sync) { setResolvedLogo(sync); return; }
    if (!activeLogoUrl) { setResolvedLogo(undefined); return; }
    void logoForPdf(activeLogoUrl).then((b) => { if (live) setResolvedLogo(b); });
    return () => { live = false; };
  }, [activeLogoUrl, brandTick]);
  const changeSignature = async (png: string | null) => {
    setMySig(png); setSigMsg('');
    if (BACKEND_MODE) { const r = await idn.saveMySignature(png); setSigMsg(r.ok ? 'Signature saved to your account only.' : r.error ?? 'Could not save the signature.'); }
    else { try { if (png) localStorage.setItem(`cortexa.mysig.${me?.id ?? 'me'}`, png); else localStorage.removeItem(`cortexa.mysig.${me?.id ?? 'me'}`); } catch { /* optional */ } }
  };
  const saveLetterhead = async () => {
    setLhMsg('');
    const rate = taxRate ? Number(taxRate) : 0; if (!Number.isFinite(rate) || rate < 0 || rate > 100) { setLhMsg('The tax rate must be between 0 and 100.'); return; }
    const r = await idn.saveLetterhead(orgId, { bank_lines: bank.split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 8), tax_label: taxLabel || 'Tax', tax_rate: rate, tax_inclusive: taxInc, tax_id: null, terms: terms || null, notes: notes || null, signer_name: signName || null, signer_title: signTitle || null, accent: asHex(accent) ?? null, template_id: templateId });
    setLhMsg(r.ok ? 'Letterhead saved for everyone who issues documents.' : r.error ?? 'Could not save.');
  };

  /* a suggested number; the document register gives the permanent file number when a copy is filed */
  useEffect(() => {
    const year = new Date().getFullYear();
    setNumber(`${org?.refPrefix ?? 'ORG'}/${info.numberCode}/${year}/${BACKEND_MODE ? '0000' : String(Date.now() % 10000).padStart(4, '0')}`);
    setTemplateId((t) => { const fam = TEMPLATES.find((x) => x.id === t)?.family; return fam === templateFamilyFor(kind) ? t : defaultTemplateFor(kind); });
    const pr = PRESETS[kind];
    if (pr) { setFacts(pr.facts.map((f) => ({ label: f, value: '' }))); setSubject(pr.subject ?? ''); setBody(pr.body?.join('\n') ?? ''); setGradingKey(pr.gradingKey ?? ''); setSignoffs((pr.signoffs ?? []).map((l) => ({ label: l, name: '' }))); setCert((c) => ({ ...c, lead: '', title: pr.certTitle ?? '', detail: '' })); }
  }, [kind, org?.refPrefix]); // eslint-disable-line react-hooks/exhaustive-deps

  const build = (): { input: DocInput | null; problems: string[] } => {
    const problems: string[] = [];
    const parsedLines: Line[] = lines.filter((l) => l.description.trim() || l.price.trim()).map((l, i) => {
      const unit = info.priced ? parseMoney(l.price) : 0;
      if (unit === null) problems.push(`Line ${i + 1}: the price must be an amount such as 12,500.00.`);
      const qty = Number(l.qty);
      return { description: l.description, detail: l.detail || undefined, qty: Number.isFinite(qty) ? qty : 0, unit: l.unit || undefined, unitMinor: unit ?? 0 };
    });
    const rows: StatementRow[] = stmt.filter((r) => r.description.trim() || r.debit || r.credit).map((r, i) => {
      const d = r.debit ? parseMoney(r.debit) : 0, c = r.credit ? parseMoney(r.credit) : 0;
      if (d === null || c === null) problems.push(`Statement row ${i + 1}: use plain amounts such as 5,000.00.`);
      return { date: r.date, description: r.description, debitMinor: d ?? 0, creditMinor: c ?? 0 };
    });
    const dm = disc ? (discType === 'percent' ? Number(disc) : parseMoney(disc)) : 0;
    if (dm === null || (typeof dm === 'number' && !Number.isFinite(dm))) problems.push('The discount is not a valid number.');
    const rate = taxRate ? Number(taxRate) : 0;
    if (!Number.isFinite(rate)) problems.push('The tax rate is not a valid number.');
    const paidMinor = paid ? parseMoney(paid) : undefined;
    if (paid && paidMinor === null) problems.push('The amount received must be an amount such as 12,500.00.');
    const tNum = (v: string) => (v.trim() === '' ? NaN : Number(v));
    const termsOut = terms3.map((t, ti) => ({ name: t.name || `Term ${ti + 1}`, courses: t.courses.filter((c) => c.code.trim() || c.title.trim() || c.grade.trim() || c.points.trim()).map((c, ci): CourseRow => {
      const cr = tNum(c.credits), pt = tNum(c.points); if (info.family === 'transcript' && (!Number.isFinite(cr) || !Number.isFinite(pt))) problems.push(`${t.name || `Term ${ti + 1}`}, course ${ci + 1}: credits and grade points must be numbers.`);
      return { code: c.code, title: c.title, credits: Number.isFinite(cr) ? cr : 0, grade: c.grade, points: Number.isFinite(pt) ? pt : 0 };
    }) })).filter((t) => t.courses.length);
    const payRows = (rows: { label: string; amount: string }[], what: string): PayItem[] => rows.filter((r) => r.label.trim() || r.amount.trim()).map((r, k) => {
      const a = r.amount.trim() ? parseMoney(r.amount) : 0; if (a === null) problems.push(`${what} ${k + 1}: use an amount such as 650,000.00.`); return { label: r.label, amountMinor: a ?? 0 };
    });
    const payslipOut = kind === 'payslip' ? { earnings: payRows(earn, 'Earning'), deductions: payRows(deduct, 'Deduction') } : undefined;
    if (problems.length) return { input: null, problems };
    const i = org;
    const input: DocInput = {
      kind, language, templateId, number, issueDate, dueDate: info.dueLabel && dueDate ? dueDate : undefined, reference: reference || undefined, currency,
      issuer: { name: displayOrgName || i?.name || '', monogram: i?.logoInitials ?? '', address: addressLines(i?.address), email: i?.email, phone: i?.phone, website: i?.website, logo: resolvedLogo ?? logoFromDataUrl(activeLogoUrl) },
      watermark: wmOff ? undefined : watermarkOf(branding), footerNote: branding.footer_note ?? undefined,
      accent: asHex(accent) ?? asHex(activeBrand.accent), client: { name: client.name, address: client.address.split(/\r?\n/).map((s) => s.trim()).filter(Boolean), email: client.email || undefined, phone: client.phone || undefined, taxId: client.taxId || undefined },
      lines: parsedLines, statementRows: rows,
      discount: dm ? { type: discType, value: dm as number } : undefined,
      tax: rate > 0 ? { label: taxLabel || 'Tax', ratePct: rate, inclusive: taxInc } : undefined,
      payment: { method: payMethod || undefined, reference: payRef || undefined, paidMinor: paidMinor ?? undefined },
      bankLines: bank.split(/\r?\n/).map((s) => s.trim()).filter(Boolean), notes: notes || undefined, terms: terms || undefined,
      body: body.split(/\n{1,}/).map((s) => s.trim()).filter(Boolean), subject: subject || undefined,
      signatory: { name: signName || undefined, title: signTitle || undefined },
      facts: info.docClass !== 'finance' && info.family !== 'certificate' ? facts.filter((f) => f.label.trim() && f.value.trim()) : undefined,
      certificate: info.family === 'certificate' ? { orientation: cert.orientation, lead: cert.lead || undefined, title: cert.title, detail: cert.detail || undefined, seal: cert.seal || undefined, signatories: cert.sigs.map((x) => ({ name: x.name || undefined, title: x.title || undefined })) } : undefined,
      payslip: payslipOut, signoffs: signoffs.some((x) => x.label.trim()) ? signoffs.filter((x) => x.label.trim()).map((x) => ({ label: x.label, name: x.name || undefined })) : undefined,
      transcript: info.family === 'transcript' ? { terms: termsOut, gradingKey: gradingKey || undefined } : undefined,
    };
    return { input, problems: validateInput(input) };
  };
  const built = build(); const input = built.input; const problems = built.problems;
  const L = labelsFor(language);
  const totals = input && info.family === 'items' ? resolveTotals(input) : null;

  /* live preview, regenerated shortly after the person stops typing */
  const seq = useRef(0);
  useEffect(() => {
    if (!canInline) return;
    if (!input || problems.length) { setPreviewUrl(''); return; }
    const n = ++seq.current; setBusy((b) => b || 'preview');
    const t = setTimeout(async () => {
      try { const r = await makePdf(input); if (n !== seq.current) return; setPreviewUrl((old) => { if (old) URL.revokeObjectURL(old); return URL.createObjectURL(r.blob); }); setPages(r.pages); setError(''); }
      catch (e) { if (n === seq.current) setError(e instanceof Error ? e.message : 'The preview could not be made.'); }
      finally { if (n === seq.current) setBusy((b) => (b === 'preview' ? '' : b)); }
    }, 600);
    return () => clearTimeout(t);
  }, [JSON.stringify(input), problems.length, canInline]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const remember = () => saveDefaults(orgId, { templateId, accent, taxLabel, taxRate, taxInclusive: taxInc, bank, terms, notes, signName, signTitle });
  /* In backend mode the server register gives the number first; the PDF is then built with it and its fingerprint recorded.
     The same unchanged document reuses its number, so pressing Download twice never burns a second number. */
  const make = async (): Promise<{ blob: Blob; number: string; fresh: boolean; issuedId?: string } | null> => {
    if (!input || problems.length) { setError(problems[0] ?? 'Check the form.'); return null; }
    try {
      let doc = input; let issuedId: string | undefined; let fresh = false;
      if (BACKEND_MODE) {
        const { number: _n, ...rest } = input; void _n;
        const snap = { ...rest, issuer: { ...rest.issuer, logo: undefined }, payslip: undefined }; const key = JSON.stringify(snap) + (esignOn && canUser('approve') ? '|esign' : '');
        let rec = issuedRef.current;
        if (!rec || rec.key !== key) {
          const r = await idn.issueDocument({ orgId, kind, template: templateId, language, issueDate, client: client.name, currency: currency.code, totalMinor: info.family === 'items' ? (resolveTotals(input).total) : 0, snapshot: snap });
          if (!r.ok || !r.data) {
            const msg = r.error ?? 'The number could not be issued.';
            setError(/unknown document type|kind_check/i.test(msg)
              ? 'This document type is ready locally but needs the latest additive database update applied on your server before issuing official numbers.'
              : msg);
            return null;
          }
          rec = { key, id: r.data.id, number: r.data.number, recorded: false }; issuedRef.current = rec; fresh = true;
        }
        doc = { ...input, number: rec.number }; issuedId = rec.id; setNumber(rec.number);
      }
      if (esignOn && canUser('approve')) {
        const rec = issuedRef.current;
        const fp = await sha256Hex(new TextEncoder().encode(JSON.stringify({ ...doc, esign: undefined, issuer: { ...doc.issuer, logo: undefined } })));
        let at = new Date().toISOString();
        if (BACKEND_MODE && issuedId && rec) {
          if (!rec.signedAt) {
            const r = await idn.recordEsignature(issuedId, fp); if (!r.ok || !r.data) { setError(r.error ?? 'The electronic signature could not be recorded.'); return null; }
            rec.signedAt = r.data; rec.fp = fp;
          }
          at = rec.signedAt; doc = { ...doc, esign: { name: signName || me?.name || '', title: signTitle || undefined, at, fingerprint: rec.fp ?? fp, image: sigImage(mySig) } };
        } else doc = { ...doc, esign: { name: signName || me?.name || '', title: signTitle || undefined, at, fingerprint: fp, image: sigImage(mySig) } };
      }
      const r = await makePdf(doc); setPages(r.pages); setError('');
      return { blob: r.blob, number: doc.number, fresh: BACKEND_MODE ? !issuedRef.current?.recorded : false, issuedId };
    } catch (e) { setError(e instanceof Error ? e.message : 'The document could not be made.'); return null; }
  };
  const seal = async (m: { blob: Blob; issuedId?: string }, documentId?: string) => {
    const rec = issuedRef.current; if (!BACKEND_MODE || !m.issuedId || !rec || rec.recorded) { setRegTick((t) => t + 1); return; }
    const buf = await m.blob.arrayBuffer(); const h = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf))).map((x) => x.toString(16).padStart(2, '0')).join('');
    const r = await idn.recordIssuedPdf(m.issuedId, h, documentId); if (r.ok) rec.recorded = true; setRegTick((t) => t + 1);
  };
  const emailIt = async () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail.to.trim())) { setError('Enter a valid email address for the client.'); return; }
    setBusy('email'); const m = await make(); if (!m || !m.issuedId) { setBusy(''); return; }
    await seal(m); const buf = new Uint8Array(await m.blob.arrayBuffer()); let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    const r = await idn.emailIssuedDocument({ issuedId: m.issuedId, to: mail.to.trim(), subject: `${L.kind[kind].title} ${m.number} from ${org?.name ?? ''}`, message: mail.message, filename: outName(m.number), pdfBase64: btoa(bin) });
    setBusy(''); if (r.ok) { toast(`Sent to ${mail.to.trim()}`, 'success'); setMailOpen(false); setRegTick((t) => t + 1); } else setError(r.error ?? 'The email could not be sent.');
  };
  const calibrate = async (paper: 'A4' | 'A5') => {
    const b = await makeCalibrationPdf(paper, org?.name ?? ''); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `CORTEXA print check ${paper}.pdf`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  const outName = (n: string) => `${L.kind[kind].title} ${n}`.replace(/[^\p{L}\p{N} ._-]+/gu, '-').replace(/\s+/g, ' ').trim() + '.pdf';
  const download = async () => {
    setBusy('download'); const m = await make(); setBusy('');
    if (!m) return;
    const fileName = outName(m.number); await seal(m);
    const a = document.createElement('a'); a.href = URL.createObjectURL(m.blob); a.download = fileName; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    remember(); toast(`${fileName} downloaded`);
  };
  const file = async () => {
    setBusy('file'); const m = await make();
    if (!m) { setBusy(''); return; }
    const number = m.number; const fileName = outName(number); const b = m.blob;
    const f = new File([b], fileName, { type: 'application/pdf' });
    const dept = departments.find((d) => /financ|account|bursar|treasur/i.test(d.name));
    const catMap: Partial<Record<DocKind, DocCategory>> = {
      invoice: 'Invoice', proforma: 'Invoice', quotation: 'Quotation', receipt: 'Receipt',
      donation_receipt: 'Receipt', fee_receipt: 'Receipt', credit_note: 'Financial', debit_note: 'Financial',
      delivery_note: 'Delivery Note', purchase_order: 'Purchase Order', payment_voucher: 'Voucher',
      statement: 'Statement', invitation: 'Invitation', memo: 'Memo', circular: 'Circular',
      meeting_notice: 'Minutes', press_release: 'Press Release', board_resolution: 'Board Resolution',
      tender_notice: 'Tender / RFP', contract_award: 'Contract', nda: 'NDA',
      offer_letter: 'Offer / Appointment', employment_letter: 'Offer / Appointment', admission_letter: 'Letter',
      clearance_letter: 'Letter', reference_letter: 'Letter', leave_form: 'Leave Form',
      payslip: 'Payslip', certificate: 'Certificate', honour_certificate: 'Certificate',
      transcript: 'Transcript', medical_certificate: 'Medical', referral_letter: 'Referral',
      discharge_summary: 'Discharge Summary', quality_form: 'Quality Form',
    };
    const r = await addDocument({ title: `${info.title} ${number}: ${client.name}`, category: catMap[kind] ?? (info.docClass === 'finance' ? 'Financial' : 'Letter'), fileName, sizeKb: Math.max(1, Math.round(f.size / 1024)), file: f, departmentId: info.docClass === 'finance' ? dept?.id : undefined, security: 'Confidential' });
    setBusy(''); if (r) { remember(); await seal(m, BACKEND_MODE ? r.id : undefined); }
  };

  const setLine = (i: number, p: Partial<LineRow>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const setRow = (i: number, p: Partial<StmtRow>) => setStmt((rs) => rs.map((r, k) => (k === i ? { ...r, ...p } : r)));
  const templates = TEMPLATES.filter((t) => t.family === templateFamilyFor(kind));
  const settled = ['receipt', 'donation_receipt', 'fee_receipt', 'payment_voucher'].includes(kind);

  if (!org) return <EmptyState icon={<IcFile size={20} />} title="No organisation" body="Sign in to an organisation to issue documents." />;
  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] gap-4 items-start">
      <div className="space-y-4 min-w-0">
        <div className="card p-3 flex flex-wrap items-center gap-3">
          {activeLogoUrl ? (
            <img src={activeLogoUrl} alt="" className="w-10 h-10 rounded-lg object-contain bg-white border border-line-soft p-1 shrink-0" />
          ) : (
            <span className="w-10 h-10 rounded-lg grid place-items-center text-white text-[12px] font-bold shrink-0" style={{ background: activeBrand.accent || org?.brand?.primary || '#0A72C2' }}>
              {org?.logoInitials || 'CX'}
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-semibold text-ink truncate">{displayOrgName || org?.name}</p>
            <p className="text-[11px] text-ink-faint">
              {activeLogoUrl ? 'Organisation logo synced into PDF letterhead & watermark.' : 'No logo uploaded yet — showing initials badge. Upload one in Admin → Organisation & branding.'}
            </p>
          </div>
        </div>

        <div className="card p-4">
          <p className="label mb-2">What are you issuing?</p>
          {classes.map((cl) => (
            <div key={cl} className="mb-2">
              {classes.length > 1 && <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-faint mb-1">{CLASS_LABEL[cl]}</p>}
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2" role="radiogroup" aria-label={`${CLASS_LABEL[cl]} document type`}>
                {KIND_LIST.filter((k) => k.docClass === cl).map((k) => (
                  <button key={k.kind} type="button" role="radio" aria-checked={kind === k.kind} onClick={() => setKind(k.kind)}
                    className={`text-left rounded-lg border p-2.5 transition ${kind === k.kind ? 'border-steel-500 bg-steel-50 ring-1 ring-steel-500' : 'border-line hover:bg-line-soft'}`}>
                    <span className="block text-[13px] font-semibold">{k.short}</span>
                    <span className="block text-[11px] text-ink-faint leading-snug mt-0.5">{k.hint}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
          {classes.length > 1 && <p className="text-[11.5px] text-ink-faint mt-1">The server decides who may issue each kind. If your role does not allow one, you will be told when you try.</p>}
        </div>

        <div className="card p-4 space-y-3">
          {!BACKEND_MODE && (
            <OfflineSerialPanel
              orgId={orgId}
              prefix={info.short.slice(0, 3).toUpperCase()}
              docKind={info.title}
              recipient={client.name}
              onAssign={(serial) => {
                setNumber(serial);
                toast(`Assigned offline serial ${serial}`, 'success');
              }}
            />
          )}
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label={info.numberLabel} req hint={BACKEND_MODE ? 'The register assigns the permanent number when you download or file the document. Shown here is a placeholder.' : 'Suggested. The filed copy also receives its own file number in the register.'}><input className="input" aria-label={info.numberLabel} value={number} readOnly={BACKEND_MODE} onChange={(e) => setNumber(e.target.value)} /></Field>
            <Field label="Document language" hint={docLangFor(org?.language) !== (org?.language ?? 'en').slice(0, 2) ? `Your organisation's language (${org?.language}) has no printed wording yet, so English is used.` : undefined}>
              <select className="input" aria-label="Document language" value={language} onChange={(e) => setLanguage(e.target.value)}>{DOC_LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}{l.native !== l.name ? ` (${l.native})` : ''}</option>)}</select>
            </Field>
            <Field label={info.dateLabel} req><input type="date" className="input" aria-label={info.dateLabel} value={issueDate} onChange={(e) => setIssueDate(e.target.value)} /></Field>
            {info.dueLabel && <Field label={info.dueLabel}><input type="date" className="input" aria-label={info.dueLabel} value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></Field>}
            <Field label="Reference" hint="Client PO, invoice being credited, matter and so on."><input className="input" aria-label="Reference" value={reference} onChange={(e) => setReference(e.target.value)} /></Field>
          </div>
          <p className="label pt-1">{info.partyLabel}</p>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Name" req><input className="input" aria-label={`${info.nameNoun[0].toUpperCase()}${info.nameNoun.slice(1)} name`} value={client.name} onChange={(e) => setClient({ ...client, name: e.target.value })} /></Field>
            <Field label="Address" hint="One line per row."><textarea className="input min-h-[68px]" aria-label="Client address" value={client.address} onChange={(e) => setClient({ ...client, address: e.target.value })} /></Field>
            <Field label="Email"><input type="email" className="input" aria-label="Client email" value={client.email} onChange={(e) => setClient({ ...client, email: e.target.value })} /></Field>
            <Field label="Phone"><input className="input" aria-label="Client phone" value={client.phone} onChange={(e) => setClient({ ...client, phone: e.target.value })} /></Field>
          </div>
        </div>

        {info.family === 'items' && (
          <div className="card p-4 space-y-3">
            <p className="label">{info.priced ? 'Items and prices' : 'Items delivered'}</p>
            {lines.map((l, i) => (
              <div key={i} className="rounded-lg border border-line p-2.5 space-y-2">
                <div className="flex gap-2"><input className="input flex-1" placeholder="Description" aria-label={`Line ${i + 1} description`} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} />
                  <button type="button" className="btn-ghost !px-2" aria-label={`Remove line ${i + 1}`} disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, k) => k !== i))}><IcTrash size={14} /></button></div>
                <input className="input" placeholder="Detail (optional)" aria-label={`Line ${i + 1} detail`} value={l.detail} onChange={(e) => setLine(i, { detail: e.target.value })} />
                <div className="grid grid-cols-3 gap-2">
                  <input className="input" inputMode="decimal" placeholder="Qty" aria-label={`Line ${i + 1} quantity`} value={l.qty} onChange={(e) => setLine(i, { qty: e.target.value })} />
                  <input className="input" placeholder="Unit (pcs, days)" aria-label={`Line ${i + 1} unit`} value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value })} />
                  {info.priced && <input className="input" inputMode="decimal" placeholder={`Price (${currency.symbol})`} aria-label={`Line ${i + 1} unit price`} value={l.price} onChange={(e) => setLine(i, { price: e.target.value })} />}
                </div>
              </div>
            ))}
            <button type="button" className="btn-ghost" onClick={() => setLines((ls) => [...ls, emptyLine()])}><IcPlus size={14} /> Add a line</button>
            {info.priced && (
              <div className="grid sm:grid-cols-2 gap-3 pt-1">
                <Field label="Discount"><div className="flex gap-2"><Seg value={discType} onChange={setDiscType} options={[{ v: 'percent', label: '%' }, { v: 'amount', label: currency.symbol }]} /><input className="input flex-1" inputMode="decimal" aria-label="Discount value" value={disc} onChange={(e) => setDisc(e.target.value)} /></div></Field>
                <Field label="Tax" hint="Leave the rate empty for no tax. The rate is yours to set; nothing is assumed."><div className="flex gap-2"><input className="input w-24" aria-label="Tax name" value={taxLabel} onChange={(e) => setTaxLabel(e.target.value)} /><input className="input flex-1" inputMode="decimal" placeholder="Rate %" aria-label="Tax rate" value={taxRate} onChange={(e) => setTaxRate(e.target.value)} /></div>
                  <label className="flex items-center gap-2 mt-2 text-[12.5px]"><Toggle checked={taxInc} onChange={setTaxInc} /> Prices already include tax</label></Field>
              </div>
            )}
          </div>
        )}

        {info.family === 'statement' && (
          <div className="card p-4 space-y-3">
            <p className="label">Statement rows</p>
            {stmt.map((r, i) => (
              <div key={i} className="rounded-lg border border-line p-2.5 grid grid-cols-2 gap-2">
                <input type="date" className="input" aria-label={`Row ${i + 1} date`} value={r.date} onChange={(e) => setRow(i, { date: e.target.value })} />
                <input className="input" placeholder="Description" aria-label={`Row ${i + 1} description`} value={r.description} onChange={(e) => setRow(i, { description: e.target.value })} />
                <input className="input" inputMode="decimal" placeholder="Billed (debit)" aria-label={`Row ${i + 1} debit`} value={r.debit} onChange={(e) => setRow(i, { debit: e.target.value })} />
                <div className="flex gap-2"><input className="input flex-1" inputMode="decimal" placeholder="Paid (credit)" aria-label={`Row ${i + 1} credit`} value={r.credit} onChange={(e) => setRow(i, { credit: e.target.value })} />
                  <button type="button" className="btn-ghost !px-2" aria-label={`Remove row ${i + 1}`} disabled={stmt.length === 1} onClick={() => setStmt((rs) => rs.filter((_, k) => k !== i))}><IcTrash size={14} /></button></div>
              </div>
            ))}
            <button type="button" className="btn-ghost" onClick={() => setStmt((rs) => [...rs, { date: today(), description: '', debit: '', credit: '' }])}><IcPlus size={14} /> Add a row</button>
          </div>
        )}

        {info.docClass === 'clinical' && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-[12px] p-3" role="note">This is a template for a licensed clinician to complete, sign and take responsibility for. CORTEXA keeps no patient name or details on the server for clinical documents, only the number, date and a fingerprint of the PDF. Keep the PDF in your patient records system.</p>
        )}
        {language !== 'en' && info.docClass !== 'finance' && <p className="text-[11.5px] text-ink-faint">The starting wording for these documents is in English. Edit it freely; the headings and labels print in the chosen language.</p>}

        {info.docClass !== 'finance' && info.family !== 'certificate' && (
          <div className="card p-4 space-y-2">
            <p className="label">{info.family === 'transcript' ? 'Student particulars' : 'Key particulars'}</p>
            <p className="text-[11.5px] text-ink-faint">Shown as a small table. Rename, add or remove rows to suit your organisation.</p>
            {facts.map((f, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] gap-2">
                <input className="input" aria-label={`Particular ${i + 1} label`} value={f.label} onChange={(e) => setFacts(facts.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                <input className="input" aria-label={`Particular ${i + 1} value`} value={f.value} onChange={(e) => setFacts(facts.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                <button type="button" className="btn-ghost" aria-label={`Remove particular ${i + 1}`} onClick={() => setFacts(facts.filter((_, j) => j !== i))}>Remove</button>
              </div>))}
            <button type="button" className="btn-ghost" onClick={() => setFacts([...facts, { label: '', value: '' }])}>Add a row</button>
          </div>
        )}

        {info.family === 'certificate' && (
          <div className="card p-4 space-y-3">
            <Field label="Certificate orientation" hint="Switch between classic horizontal framing and vertical wall/frame layout.">
              <Seg
                value={cert.orientation}
                onChange={(v) => setCert({ ...cert, orientation: v })}
                options={[
                  { v: 'landscape', label: 'Landscape A4' },
                  { v: 'portrait', label: 'Portrait A4' },
                ]}
              />
            </Field>
            <Field label="Opening line" hint="Leave empty for the standard wording in the chosen language."><input className="input" aria-label="Opening line" value={cert.lead} onChange={(e) => setCert({ ...cert, lead: e.target.value })} /></Field>
            <Field label="Achievement" req hint="For example: has successfully completed the Housing Policy Fellowship."><input className="input" aria-label="Achievement" value={cert.title} onChange={(e) => setCert({ ...cert, title: e.target.value })} /></Field>
            <Field label="Further detail"><textarea className="input min-h-[60px]" aria-label="Further detail" value={cert.detail} onChange={(e) => setCert({ ...cert, detail: e.target.value })} /></Field>
            <Field label="Seal text" hint="Printed inside a round seal. Leave empty for none (the Seal design always shows one)."><input className="input" aria-label="Seal text" maxLength={24} value={cert.seal} onChange={(e) => setCert({ ...cert, seal: e.target.value })} /></Field>
            <p className="label">Signatories (up to three)</p>
            {cert.sigs.map((g, i) => (
              <div key={i} className="grid sm:grid-cols-2 gap-2">
                <input className="input" aria-label={`Signatory ${i + 1} name`} placeholder="Name" value={g.name} onChange={(e) => setCert({ ...cert, sigs: cert.sigs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
                <input className="input" aria-label={`Signatory ${i + 1} title`} placeholder="Title" value={g.title} onChange={(e) => setCert({ ...cert, sigs: cert.sigs.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} />
              </div>))}
          </div>
        )}

        {info.family === 'transcript' && (
          <div className="card p-4 space-y-4">
            <p className="label">Courses and grades</p>
            <p className="text-[11.5px] text-ink-faint">Grade points are whatever scale your institution uses (4.0, 5.0, 10). The GPA for each term and the cumulative GPA are worked out for you from credits times points.</p>
            {terms3.map((t, ti) => (
              <div key={ti} className="rounded-lg border border-line p-3 space-y-2">
                <div className="flex gap-2"><input className="input flex-1" aria-label={`Term ${ti + 1} name`} placeholder="2023/2024, First semester" value={t.name} onChange={(e) => setTerms3(terms3.map((x, j) => (j === ti ? { ...x, name: e.target.value } : x)))} />
                  {terms3.length > 1 && <button type="button" className="btn-ghost" onClick={() => setTerms3(terms3.filter((_, j) => j !== ti))}>Remove term</button>}</div>
                {t.courses.map((c, ci) => {
                  const up = (k: keyof typeof c, v: string) => setTerms3(terms3.map((x, j) => (j === ti ? { ...x, courses: x.courses.map((y, m) => (m === ci ? { ...y, [k]: v } : y)) } : x)));
                  return (
                    <div key={ci} className="grid grid-cols-[70px_minmax(0,1fr)_56px_56px_60px_auto] gap-1.5 items-center">
                      <input className="input" aria-label={`Term ${ti + 1} course ${ci + 1} code`} placeholder="Code" value={c.code} onChange={(e) => up('code', e.target.value)} />
                      <input className="input" aria-label={`Term ${ti + 1} course ${ci + 1} title`} placeholder="Course title" value={c.title} onChange={(e) => up('title', e.target.value)} />
                      <input className="input" inputMode="decimal" aria-label={`Term ${ti + 1} course ${ci + 1} credits`} placeholder="Cr." value={c.credits} onChange={(e) => up('credits', e.target.value)} />
                      <input className="input" aria-label={`Term ${ti + 1} course ${ci + 1} grade`} placeholder="Grade" value={c.grade} onChange={(e) => up('grade', e.target.value)} />
                      <input className="input" inputMode="decimal" aria-label={`Term ${ti + 1} course ${ci + 1} points`} placeholder="Points" value={c.points} onChange={(e) => up('points', e.target.value)} />
                      <button type="button" className="btn-ghost" aria-label={`Remove course ${ci + 1} in term ${ti + 1}`} onClick={() => setTerms3(terms3.map((x, j) => (j === ti ? { ...x, courses: x.courses.filter((_, m) => m !== ci) } : x)))}>×</button>
                    </div>);
                })}
                <button type="button" className="btn-ghost" onClick={() => setTerms3(terms3.map((x, j) => (j === ti ? { ...x, courses: [...x.courses, emptyCourse()] } : x)))}>Add a course</button>
              </div>))}
            <button type="button" className="btn-ghost" onClick={() => setTerms3([...terms3, { name: '', courses: [emptyCourse()] }])}>Add a term</button>
            <Field label="Grading key" hint="Printed under the results."><textarea className="input min-h-[60px]" aria-label="Grading key" value={gradingKey} onChange={(e) => setGradingKey(e.target.value)} /></Field>
            <Field label="Notes" hint="For example: not valid without the registrar's signature and seal."><textarea className="input min-h-[50px]" aria-label="Transcript notes" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          </div>
        )}

        {kind === 'payslip' && (
          <div className="card p-4 space-y-3">
            <p className="text-[11.5px] text-ink-faint">Gross pay, total deductions and net pay are worked out for you. The amounts are printed on the PDF only and are never stored on the server.</p>
            {([['Earnings', earn, setEarn], ['Deductions', deduct, setDeduct]] as const).map(([title, rows, set]) => (
              <div key={title} className="space-y-2">
                <p className="label">{title}</p>
                {rows.map((r, i) => (
                  <div key={i} className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)_auto] gap-2">
                    <input className="input" aria-label={`${title} ${i + 1} label`} value={r.label} onChange={(e) => set(rows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                    <input className="input" inputMode="decimal" aria-label={`${title} ${i + 1} amount`} placeholder="0.00" value={r.amount} onChange={(e) => set(rows.map((x, j) => (j === i ? { ...x, amount: e.target.value } : x)))} />
                    <button type="button" className="btn-ghost" aria-label={`Remove ${title.toLowerCase()} ${i + 1}`} onClick={() => set(rows.filter((_, j) => j !== i))}>Remove</button>
                  </div>))}
                <button type="button" className="btn-ghost" aria-label={`Add a row to ${title.toLowerCase()}`} onClick={() => set([...rows, { label: '', amount: '' }])}>Add a row</button>
              </div>))}
            {input?.payslip && (() => { const t = payslipTotals(input.payslip); return <p className="text-[12.5px] text-ink">Gross {formatMoney(t.gross, currency, language)} · Deductions {formatMoney(t.deductions, currency, language)} · <strong>Net {formatMoney(t.net, currency, language)}</strong></p>; })()}
          </div>
        )}

        {info.family === 'letter' && (
          <div className="card p-4 space-y-3">
            <Field label="Subject"><input className="input" aria-label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
            <Field label={kind === 'payslip' ? 'Note (optional)' : 'Letter'} req={kind !== 'payslip'} hint="A new line starts a new paragraph."><textarea className="input min-h-[150px]" aria-label="Letter text" value={body} onChange={(e) => setBody(e.target.value)} /></Field>
          </div>
        )}

        {kind === 'leave_form' && (
          <div className="card p-4 space-y-2">
            <p className="label">Approval lines</p>
            <p className="text-[11.5px] text-ink-faint">Each line prints as a signature space under the form. Rename, add or remove to match your approval chain.</p>
            {signoffs.map((g, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] gap-2">
                <input className="input" aria-label={`Approval line ${i + 1} role`} value={g.label} onChange={(e) => setSignoffs(signoffs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                <input className="input" aria-label={`Approval line ${i + 1} name`} placeholder="Name (optional)" value={g.name} onChange={(e) => setSignoffs(signoffs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                <button type="button" className="btn-ghost" aria-label={`Remove approval line ${i + 1}`} onClick={() => setSignoffs(signoffs.filter((_, j) => j !== i))}>Remove</button>
              </div>))}
            <button type="button" className="btn-ghost" onClick={() => setSignoffs([...signoffs, { label: '', name: '' }])}>Add an approval line</button>
          </div>
        )}

        <div className="card p-4 space-y-3">
          <p className="label">Branding and signature</p>
          {branding.watermark_style !== 'none' && (
            <label className="flex items-center gap-2 text-[13px] cursor-pointer"><input type="checkbox" checked={wmOff} onChange={(e) => setWmOff(e.target.checked)} /> Leave off the {WATERMARK_STYLES.find((w) => w.key === branding.watermark_style)?.label.toLowerCase()} watermark on this document</label>)}
          {canUser('approve') ? (
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-[13px] cursor-pointer"><input type="checkbox" checked={esignOn} onChange={(e) => setEsignOn(e.target.checked)} /> Add my electronic signature stamp</label>
              <p className="text-[11.5px] text-ink-faint">The stamp shows your name, the date and a fingerprint of the document's content, and is recorded in the audit trail. It is an electronic signature, not a certified digital signature. Where the law or a regulator requires a certified signature, sign with an approved provider.</p>
              {esignOn && <div><p className="text-[12px] text-ink-soft mb-1">Your signature image (optional, kept on your account only)</p><SignaturePad value={mySig} onChange={changeSignature} />{sigMsg && <p className="text-[11.5px] text-ink-soft" role="status">{sigMsg}</p>}</div>}
            </div>
          ) : <p className="text-[11.5px] text-ink-faint">Electronic signature stamps are applied by people with signing authority.</p>}
        </div>

        <div className="card p-4 space-y-3">
          {info.shows.payment && (
            <div className="grid sm:grid-cols-3 gap-3">
              <Field label="Payment method"><input className="input" aria-label="Payment method" placeholder="Transfer, cash, POS" value={payMethod} onChange={(e) => setPayMethod(e.target.value)} /></Field>
              <Field label="Payment reference"><input className="input" aria-label="Payment reference" value={payRef} onChange={(e) => setPayRef(e.target.value)} /></Field>
              {settled && kind !== 'payment_voucher' && <Field label="Amount received" hint="Empty means paid in full."><input className="input" inputMode="decimal" aria-label="Amount received" value={paid} onChange={(e) => setPaid(e.target.value)} /></Field>}
            </div>
          )}
          {info.shows.bank && <Field label="Bank details" hint="One line per row. Remembered for next time."><textarea className="input min-h-[68px]" aria-label="Bank details" placeholder={'Bank: \nAccount name: \nAccount no.: '} value={bank} onChange={(e) => setBank(e.target.value)} /></Field>}
          {info.family === 'items' && <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Notes"><textarea className="input min-h-[60px]" aria-label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
            <Field label="Terms"><textarea className="input min-h-[60px]" aria-label="Terms" value={terms} onChange={(e) => setTerms(e.target.value)} /></Field>
          </div>}
          {info.shows.signature && <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Signed by"><input className="input" aria-label="Signed by" value={signName} onChange={(e) => setSignName(e.target.value)} /></Field>
            <Field label="Title"><input className="input" aria-label="Signer title" value={signTitle} onChange={(e) => setSignTitle(e.target.value)} /></Field>
          </div>}
          <p className="text-[11.5px] text-ink-faint">The signature is a printed line for a person to sign. CORTEXA does not sign for anyone.</p>
        </div>

        <div className="card p-4">
          <p className="label mb-2">Design</p>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-2" role="radiogroup" aria-label="Template">
            {templates.map((t) => (
              <button key={t.id} type="button" role="radio" aria-checked={templateId === t.id} onClick={() => setTemplateId(t.id)}
                className={`text-left rounded-lg border p-2.5 ${templateId === t.id ? 'border-steel-500 bg-steel-50 ring-1 ring-steel-500' : 'border-line hover:bg-line-soft'}`}>
                <span className="flex items-center gap-2 text-[13px] font-semibold"><span className="size-3 rounded-sm shrink-0" style={{ background: t.accent }} />{t.name}</span>
                <span className="block text-[11px] text-ink-faint leading-snug mt-0.5">{t.description}</span>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 mt-3"><label className="label !mb-0" htmlFor="acc">Accent colour</label>
            <input id="acc" type="color" className="h-8 w-10 rounded border border-line" value={asHex(accent) ?? TEMPLATES.find((t) => t.id === templateId)?.accent ?? '#0B2A5B'} onChange={(e) => setAccent(e.target.value)} />
            {accent && <button type="button" className="btn-ghost" onClick={() => setAccent('')}>Use the design's colour</button>}</div>
          {BACKEND_MODE && <div className="mt-3 flex flex-wrap items-center gap-2"><button type="button" className="btn-ghost" onClick={saveLetterhead}>Save as organisation letterhead</button>{lhMsg && <span className="text-[12px] text-ink-soft" role="status">{lhMsg}</span>}<span className="text-[11.5px] text-ink-faint">Bank details, tax, terms, signer, colour and design are kept for the whole organisation. Needs finance management permission.</span></div>}
        </div>
      </div>

      <div className="space-y-3 lg:sticky lg:top-20 min-w-0">
        <div className="card p-4">
          {totals && info.priced && <div className="mb-3 text-[13px]"><div className="flex justify-between"><span className="text-ink-soft">{kind === 'credit_note' ? 'Credit total' : 'Total'}</span><b>{formatMoney(totals.total, currency, language)}</b></div>
            {totals.total > 0 && info.shows.words && hasWordsFor(language) && <p className="text-[11.5px] text-ink-faint mt-1">{amountInWordsFor(totals.total, currency, language)}</p>}</div>}
          {problems.length > 0 && <ul className="text-[12px] text-clay-700 mb-3 list-disc pl-4" role="alert">{problems.slice(0, 3).map((p) => <li key={p}>{p}</li>)}</ul>}
          {error && <p className="text-[12px] text-clay-700 mb-3" role="alert">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={!!busy || problems.length > 0} onClick={download}><IcDownload size={14} /> {busy === 'download' ? 'Making PDF…' : 'Download PDF'}</button>
            {BACKEND_MODE && info.docClass !== 'clinical' && <button type="button" className="btn-ghost" disabled={!!busy || problems.length > 0} onClick={() => { setMail((m) => ({ ...m, to: m.to || client.email })); setMailOpen(true); }}>Email to client</button>}
            <button type="button" className="btn-ghost" disabled={!!busy || problems.length > 0} onClick={file}><IcFile size={14} /> {busy === 'file' ? 'Filing…' : 'File in Documents'}</button>
          </div>
          {mailOpen && (
            <div className="mt-3 rounded-lg border border-line p-3 space-y-2" role="group" aria-label="Email this document">
              <Field label="Send to"><input type="email" className="input" aria-label="Recipient email" value={mail.to} onChange={(e) => setMail({ ...mail, to: e.target.value })} /></Field>
              <Field label="Message (optional)"><textarea className="input" rows={3} maxLength={1000} aria-label="Email message" value={mail.message} onChange={(e) => setMail({ ...mail, message: e.target.value })} /></Field>
              <div className="flex gap-2"><button type="button" className="btn-primary" disabled={!!busy} onClick={emailIt}>{busy === 'email' ? 'Sending…' : 'Send PDF'}</button><button type="button" className="btn-ghost" onClick={() => setMailOpen(false)}>Cancel</button></div>
              <p className="text-[11.5px] text-ink-faint">The PDF is sent as an attachment from your organisation's mail setup. Sending is recorded in the audit trail with the recipient's domain only.</p>
            </div>)}
          <p className="text-[11.5px] text-ink-faint mt-2">{paperFor(kind)}{kind === 'certificate' ? ' landscape' : ''}, {pages ? `${pages} page${pages > 1 ? 's' : ''}` : 'made on this device'}. Filing keeps a confidential copy in Financial documents with a register number.</p>
        </div>
        <div className="card p-3 text-[12px] text-ink-soft">Printing for the first time? Print a check sheet at actual size and measure it, so receipts and certificates come out the right size.{' '}
          <button type="button" className="underline text-steel-700" onClick={() => calibrate('A4')}>A4 check sheet</button>{' · '}<button type="button" className="underline text-steel-700" onClick={() => calibrate('A5')}>A5 check sheet</button></div>
        {canInline
          ? <div className="card overflow-hidden"><div className="bg-line-soft aspect-[148/210] w-full">{previewUrl ? <iframe title="Document preview" src={`${previewUrl}#toolbar=0&navpanes=0`} className="w-full h-full border-0" /> : <div className="h-full grid place-items-center text-[12.5px] text-ink-faint p-6 text-center">{problems.length ? 'Fill in the required fields to see the preview.' : 'Preparing preview…'}</div>}</div></div>
          : <div className="card overflow-hidden">
              <div className="p-3 flex items-center gap-2 border-b border-line"><button type="button" className="btn-ghost" disabled={!!busy || problems.length > 0} onClick={showPreview}>{pageBlob ? 'Refresh preview' : 'Preview document'}</button><span className="text-[11.5px] text-ink-faint">This device cannot show PDFs inside the page, so the preview is drawn here instead.</span></div>
              {pageBlob && <Suspense fallback={<p className="p-3 text-[12.5px] text-ink-soft">Preparing preview…</p>}><PdfPages blob={pageBlob} /></Suspense>}
            </div>}
        {BACKEND_MODE && <IssuedRegister orgId={orgId} tick={regTick} classes={classes} />}
      </div>
    </div>
  );
}
