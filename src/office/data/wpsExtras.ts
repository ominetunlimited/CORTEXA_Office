export interface WordThemePreset {
  id: 'navy' | 'serif' | 'slate' | 'emerald';
  label: string;
  fontFamily: string;
  headingColor: string;
  accentColor: string;
  pageBgColor: string;
}

export const WORD_THEMES: WordThemePreset[] = [
  { id: 'navy', label: 'Executive Navy', fontFamily: 'Times New Roman', headingColor: '#170F42', accentColor: '#0B8CD0', pageBgColor: '#FFFFFF' },
  { id: 'serif', label: 'Classic Editorial', fontFamily: 'Libre Baskerville', headingColor: '#1F2937', accentColor: '#7C2D12', pageBgColor: '#FAF9F5' },
  { id: 'slate', label: 'Modern Slate', fontFamily: 'Inter', headingColor: '#0F172A', accentColor: '#2563EB', pageBgColor: '#FFFFFF' },
  { id: 'emerald', label: 'Audit Emerald', fontFamily: 'Source Serif 4', headingColor: '#065F46', accentColor: '#0F766E', pageBgColor: '#FFFFFF' },
];

export const PAGE_BORDER_STYLES: Record<'none' | 'thin' | 'double' | 'navy', { label: string; cssBorder?: string; outline?: string }> = {
  none: { label: 'None' },
  thin: { label: 'Thin Rule', outline: '1px solid #475569' },
  double: { label: 'Double Frame', outline: '4px double #334155' },
  navy: { label: 'Official Navy', outline: '3px solid #170F42' },
};

export const EQUATION_PRESETS: { label: string; text: string }[] = [
  { label: 'Summation', text: '∑(i=1 to n) xᵢ = X' },
  { label: 'Mean / Average', text: 'x̄ = (1/n) · ∑ xᵢ' },
  { label: 'Variance', text: 'σ² = ∑(xᵢ − μ)² / (n − 1)' },
  { label: 'Compound Interest', text: 'A = P(1 + r/n)^(nt)' },
  { label: 'Net Present Value', text: 'NPV = ∑ CFₜ / (1 + r)ᵗ − C₀' },
  { label: 'Growth Rate', text: 'g = (V₁ − V₀) / V₀ × 100%' },
  { label: 'Quadratic Formula', text: 'x = (−b ± √(b² − 4ac)) / 2a' },
  { label: 'Budget Variance', text: 'Δ = Actual − Budget' },
  { label: 'Mass-Energy', text: 'E = mc²' },
  { label: 'Ratio / Fraction', text: 'a/b = c/d ⇒ ad = bc' },
];

export const SHAPE_SNIPPETS: { id: string; label: string; html: string }[] = [
  {
    id: 'callout-info',
    label: 'Info Callout Box',
    html: '<p style="background-color:#E0F2FE;"><strong>NOTE:</strong> Key institutional guidance or compliance highlight goes here.</p>',
  },
  {
    id: 'callout-warn',
    label: 'Action Required Box',
    html: '<p style="background-color:#FEF9C3;"><strong>ACTION REQUIRED:</strong> Specify responsible officer, deadline, and verification evidence.</p>',
  },
  {
    id: 'banner-navy',
    label: 'Header Banner',
    html: '<div style="background-color:#170F42;color:#F4F1E8;"><h2 style="color:#F4F1E8;">SECTION TITLE BANNER</h2><p style="color:#05E1F7;">Subtitle or classification reference</p></div>',
  },
  {
    id: 'quote-box',
    label: 'Executive Highlight',
    html: '<blockquote style="background-color:#F4F1E8;">“Insert key executive resolution, board directive, or policy statement.”</blockquote>',
  },
  {
    id: 'two-col-sign',
    label: 'Dual Sign-off Box',
    html: '<table><tbody><tr><td><strong>Prepared By</strong><br/><br/>Signature: ___________________<br/>Date: _______________________</td><td><strong>Approved By</strong><br/><br/>Signature: ___________________<br/>Date: _______________________</td></tr></tbody></table>',
  },
];

export function buildCoverPageHtml(
  preset: 'executive' | 'policy' | 'board',
  orgName: string,
  title: string,
  author: string,
): string {
  const dateStr = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  if (preset === 'board') {
    return `<div style="background-color:#170F42;color:#F4F1E8;"><p style="color:#05E1F7;"><strong>${orgName.toUpperCase()} · BOARD BRIEFING PAPER</strong></p><h1 style="color:#F4F1E8;">${title}</h1><p>Prepared by: ${author}<br/>Date: ${dateStr}<br/>Classification: Confidential — Internal Board Distribution</p></div><div data-page-break="true" class="cortexa-page-break"></div>`;
  }
  if (preset === 'policy') {
    return `<div style="background-color:#F4F1E8;"><p><strong>${orgName.toUpperCase()} · STANDARD OPERATING POLICY</strong></p><h1>${title}</h1><table><tbody><tr><td><strong>Document Owner</strong></td><td>${author}</td></tr><tr><td><strong>Effective Date</strong></td><td>${dateStr}</td></tr><tr><td><strong>Status</strong></td><td>Draft for Review</td></tr></tbody></table></div><div data-page-break="true" class="cortexa-page-break"></div>`;
  }
  return `<div style="background-color:#E8E6F3;"><p><strong>${orgName.toUpperCase()}</strong></p><h1>${title}</h1><p><em>Official Institutional Report</em></p><hr/><p><strong>Author:</strong> ${author} &nbsp;|&nbsp; <strong>Date:</strong> ${dateStr}</p></div><div data-page-break="true" class="cortexa-page-break"></div>`;
}

export function buildWordArtHtml(text: string, style: 'navy' | 'cyan' | 'outline'): string {
  const safe = text.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (style === 'cyan') {
    return `<h1 style="color:#0B8CD0;text-align:center;">${safe}</h1>`;
  }
  if (style === 'outline') {
    return `<h1 style="background-color:#F4F1E8;color:#170F42;text-align:center;">${safe}</h1>`;
  }
  return `<h1 style="background-color:#170F42;color:#F4F1E8;text-align:center;">${safe}</h1>`;
}

export type CitationStyle = 'APA' | 'MLA' | 'Harvard' | 'Chicago' | 'IEEE';

export function formatCitation(
  style: CitationStyle,
  entry: { author: string; year: string; title: string; source: string; url?: string },
): { inText: string; reference: string } {
  const surname = entry.author.split(',')[0].split(' ').pop() || entry.author || 'Author';
  const urlPart = entry.url ? ` ${entry.url}` : '';
  if (style === 'MLA') {
    return {
      inText: `(${surname})`,
      reference: `${entry.author}. "${entry.title}." ${entry.source}, ${entry.year}.${urlPart}`,
    };
  }
  if (style === 'Harvard') {
    return {
      inText: `(${surname}, ${entry.year})`,
      reference: `${entry.author} (${entry.year}) '${entry.title}', ${entry.source}.${urlPart}`,
    };
  }
  if (style === 'Chicago') {
    return {
      inText: `(${surname} ${entry.year})`,
      reference: `${entry.author}. ${entry.year}. "${entry.title}." ${entry.source}.${urlPart}`,
    };
  }
  if (style === 'IEEE') {
    return {
      inText: `[1]`,
      reference: `[1] ${entry.author}, "${entry.title}," ${entry.source}, ${entry.year}.${urlPart}`,
    };
  }
  return {
    inText: `(${surname}, ${entry.year})`,
    reference: `${entry.author} (${entry.year}). ${entry.title}. ${entry.source}.${urlPart}`,
  };
}

export const OFFLINE_THESAURUS: Record<string, string[]> = {
  approve: ['authorize', 'endorse', 'ratify', 'sanction', 'confirm', 'sign off'],
  approved: ['authorized', 'endorsed', 'ratified', 'confirmed', 'cleared'],
  important: ['critical', 'essential', 'material', 'significant', 'priority', 'vital'],
  review: ['assess', 'examine', 'evaluate', 'audit', 'inspect', 'verify'],
  complete: ['finalize', 'conclude', 'fulfill', 'finish', 'accomplish'],
  send: ['dispatch', 'transmit', 'forward', 'issue', 'submit', 'deliver'],
  help: ['assist', 'support', 'facilitate', 'enable', 'aid'],
  start: ['commence', 'initiate', 'launch', 'begin', 'establish'],
  stop: ['cease', 'halt', 'suspend', 'terminate', 'discontinue'],
  change: ['amend', 'revise', 'modify', 'update', 'adjust', 'alter'],
  check: ['verify', 'confirm', 'validate', 'inspect', 'reconcile'],
  problem: ['issue', 'risk', 'constraint', 'deficiency', 'matter', 'challenge'],
  good: ['satisfactory', 'sound', 'effective', 'robust', 'favourable', 'strong'],
  bad: ['unsatisfactory', 'adverse', 'deficient', 'weak', 'substandard'],
  fast: ['expeditious', 'prompt', 'timely', 'rapid', 'accelerated'],
  cost: ['expenditure', 'outlay', 'expense', 'fee', 'allocation', 'charge'],
  money: ['funds', 'capital', 'budget', 'allocation', 'revenue', 'resources'],
  plan: ['strategy', 'programme', 'roadmap', 'schedule', 'framework', 'workplan'],
  report: ['brief', 'submission', 'memorandum', 'update', 'filing', 'assessment'],
  show: ['demonstrate', 'illustrate', 'indicate', 'reflect', 'present', 'confirm'],
  use: ['utilize', 'employ', 'apply', 'adopt', 'deploy', 'leverage'],
  make: ['prepare', 'produce', 'compile', 'establish', 'draft', 'create'],
  get: ['obtain', 'acquire', 'procure', 'receive', 'secure'],
  need: ['require', 'necessitate', 'demand', 'call for'],
  policy: ['directive', 'guideline', 'regulation', 'standard', 'mandate', 'procedure'],
  agreement: ['contract', 'memorandum', 'accord', 'arrangement', 'covenant', 'SLA'],
  meeting: ['session', 'committee', 'convening', 'briefing', 'sitting', 'review'],
  staff: ['personnel', 'employees', 'officers', 'workforce', 'team members'],
};

export function lookupSynonyms(word: string): string[] {
  const key = word.trim().toLowerCase();
  if (!key) return [];
  if (OFFLINE_THESAURUS[key]) return OFFLINE_THESAURUS[key];
  // Partial / reverse match
  const hits = new Set<string>();
  for (const [k, vals] of Object.entries(OFFLINE_THESAURUS)) {
    if (k.startsWith(key) || vals.some((v) => v.toLowerCase() === key)) {
      hits.add(k);
      vals.forEach((v) => {
        if (v.toLowerCase() !== key) hits.add(v);
      });
    }
  }
  return Array.from(hits).slice(0, 12);
}

export function speakText(text: string, onEnd?: () => void): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  window.speechSynthesis.cancel();
  const trimmed = text.trim();
  if (!trimmed) return false;
  const utter = new SpeechSynthesisUtterance(trimmed.slice(0, 4000));
  utter.rate = 1.0;
  utter.onend = () => onEnd?.();
  utter.onerror = () => onEnd?.();
  window.speechSynthesis.speak(utter);
  return true;
}

export function stopSpeaking(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function computeDocStats(text: string): {
  words: number;
  characters: number;
  charactersNoSpaces: number;
  paragraphs: number;
  sentences: number;
  readingTimeMin: number;
  estimatedPages: number;
} {
  const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
  const characters = text.length;
  const charactersNoSpaces = text.replace(/\s+/g, '').length;
  const paragraphs = trimmed ? trimmed.split(/\n+/).filter((l) => l.trim().length > 0).length : 0;
  const sentences = trimmed ? (trimmed.match(/[.!?]+(?:\s|$)/g) || []).length || 1 : 0;
  const readingTimeMin = Math.max(1, Math.ceil(words / 220));
  const estimatedPages = Math.max(1, Math.ceil(words / 360));
  return { words, characters, charactersNoSpaces, paragraphs, sentences, readingTimeMin, estimatedPages };
}
