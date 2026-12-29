/**
 * CORTEXA Writing Intelligence — Deterministic Local Rule-Based Engine
 *
 * Clearly distinguishes offline rule-based spell/grammar/style/readability/consistency
 * analysis from any optional connected AI/LLM rewriting service.
 * Designed with an extensible `WritingEnhancementProvider` interface so external
 * language services can be attached later without rebuilding the editor.
 */

export type LanguageVariant = 'en-GB' | 'en-US';
export type WritingStyle = 'formal' | 'administrative' | 'academic' | 'general';
export type IssueCategory =
  | 'spelling'
  | 'repeated_word'
  | 'autocorrect'
  | 'grammar'
  | 'punctuation'
  | 'wordiness'
  | 'tone'
  | 'passive_voice'
  | 'sentence_length'
  | 'consistency'
  | 'acronym';

export type IssueSeverity = 'error' | 'warning' | 'suggestion';

export interface WritingIssue {
  id: string;
  category: IssueCategory;
  severity: IssueSeverity;
  message: string;
  original: string;
  suggestion: string;
  context: string;
  startIndex: number;
  endIndex: number;
  source: 'local-rule';
  safeAutoFix?: boolean;
}

export interface ReadabilityMetrics {
  words: number;
  sentences: number;
  paragraphs: number;
  syllables: number;
  avgWordsPerSentence: number;
  avgSyllablesPerWord: number;
  fleschReadingEase: number;
  fleschKincaidGrade: number;
  lexicalDiversity: number; // 0..1
  complexWords: number;
  readingLevelLabel: string;
}

export interface WritingAnalysisReport {
  engineLabel: 'Local Rule-Based Engine';
  language: LanguageVariant;
  style: WritingStyle;
  issues: WritingIssue[];
  readability: ReadabilityMetrics;
  undefinedAcronyms: string[];
  mixedVariantHits: { gb: string[]; us: string[] };
  dateFormatsDetected: string[];
  summaryCounts: {
    total: number;
    errors: number;
    warnings: number;
    suggestions: number;
  };
}

export interface AutocorrectRule {
  from: string;
  to: string;
  enabled: boolean;
}

export interface WritingPreferences {
  language: LanguageVariant;
  style: WritingStyle;
  autocorrectEnabled: boolean;
  smartPunctuation: boolean;
  personalDictionary: string[];
  orgDictionary: string[];
  customAutocorrect: AutocorrectRule[];
  ignoredIssues: string[]; // original|category keys
}

export const DEFAULT_WRITING_PREFERENCES: WritingPreferences = {
  language: 'en-GB',
  style: 'formal',
  autocorrectEnabled: true,
  smartPunctuation: true,
  personalDictionary: [],
  orgDictionary: [
    'CORTEXA',
    'Ominet',
    'OOXML',
    'DOCX',
    'XLSX',
    'ODT',
    'ODS',
    'PDF',
    'AcroForm',
    'Tesseract',
    'Firestore',
    'RBAC',
    'SLA',
    'KPI',
    'MoU',
    'FY2026',
    'FY2027',
    'NGN',
    'USD',
  ],
  customAutocorrect: [],
  ignoredIssues: [],
};

/** Extensible contract for future opt-in AI rewriting providers. */
export interface WritingEnhancementProvider {
  id: string;
  label: string;
  isConfigured: boolean;
  rewrite?(text: string, style: WritingStyle): Promise<{ rewritten: string; note: string }>;
}

// Common misspellings & institutional typing errors (lowercase key -> replacement)
export const COMMON_MISSPELLINGS: Record<string, string> = {
  teh: 'the',
  adn: 'and',
  hte: 'the',
  recieve: 'receive',
  recieved: 'received',
  receving: 'receiving',
  seperate: 'separate',
  seperated: 'separated',
  seperately: 'separately',
  occured: 'occurred',
  occuring: 'occurring',
  occurence: 'occurrence',
  accomodate: 'accommodate',
  accomodation: 'accommodation',
  untill: 'until',
  definately: 'definitely',
  definitly: 'definitely',
  goverment: 'government',
  governmnet: 'government',
  beleive: 'believe',
  beleived: 'believed',
  writting: 'writing',
  writen: 'written',
  commitee: 'committee',
  committe: 'committee',
  comittee: 'committee',
  managment: 'management',
  mangement: 'management',
  depatment: 'department',
  departmnet: 'department',
  correspondance: 'correspondence',
  aproval: 'approval',
  approvel: 'approval',
  aprove: 'approve',
  buget: 'budget',
  budjet: 'budget',
  documnet: 'document',
  docuemnt: 'document',
  docment: 'document',
  procurment: 'procurement',
  procuremnt: 'procurement',
  immediatly: 'immediately',
  immediatley: 'immediately',
  necesary: 'necessary',
  neccessary: 'necessary',
  neccesary: 'necessary',
  refference: 'reference',
  referance: 'reference',
  excecutive: 'executive',
  execuitve: 'executive',
  secratary: 'secretary',
  secretery: 'secretary',
  maintanance: 'maintenance',
  maintenence: 'maintenance',
  enviroment: 'environment',
  experiance: 'experience',
  guarentee: 'guarantee',
  independant: 'independent',
  knowlege: 'knowledge',
  liason: 'liaison',
  noticable: 'noticeable',
  persistant: 'persistent',
  priviledge: 'privilege',
  pubicly: 'publicly',
  recomend: 'recommend',
  reccomend: 'recommend',
  recomendation: 'recommendation',
  relevent: 'relevant',
  respnsible: 'responsible',
  responsiblity: 'responsibility',
  shedule: 'schedule',
  schdule: 'schedule',
  successfull: 'successful',
  succesful: 'successful',
  sucessful: 'successful',
  temprary: 'temporary',
  tommorow: 'tomorrow',
  transfered: 'transferred',
  truely: 'truly',
  wierd: 'weird',
  arguement: 'argument',
  calender: 'calendar',
  concious: 'conscious',
  embarass: 'embarrass',
  existance: 'existence',
  foriegn: 'foreign',
  fourty: 'forty',
  freind: 'friend',
  happend: 'happened',
  heirarchy: 'hierarchy',
  intial: 'initial',
  lenght: 'length',
  strenght: 'strength',
  thier: 'their',
  whitch: 'which',
  becuase: 'because',
  beacuse: 'because',
  adressee: 'addressee',
  agrement: 'agreement',
  announement: 'announcement',
  assesment: 'assessment',
  auditting: 'auditing',
  authourity: 'authority',
  benifit: 'benefit',
  bussiness: 'business',
  comission: 'commission',
  complaince: 'compliance',
  confrim: 'confirm',
  deliever: 'deliver',
  efect: 'effect',
  finanical: 'financial',
  foward: 'forward',
  implementaion: 'implementation',
  infomation: 'information',
  informaton: 'information',
  institutonal: 'institutional',
  memorandumum: 'memorandum',
  offical: 'official',
  operatons: 'operations',
  organistion: 'organisation',
  perfomance: 'performance',
  polcy: 'policy',
  preperation: 'preparation',
  procedue: 'procedure',
  quaterly: 'quarterly',
  regualtion: 'regulation',
  remider: 'reminder',
  repot: 'report',
  reqeust: 'request',
  requirment: 'requirement',
  resouce: 'resource',
  reviewd: 'reviewed',
  submisison: 'submission',
  submited: 'submitted',
  supervison: 'supervision',
  verificaton: 'verification',
};

// British <-> American spelling variant pairs [en-GB, en-US]
export const VARIANT_PAIRS: [string, string][] = [
  ['analyse', 'analyze'],
  ['analysed', 'analyzed'],
  ['organisation', 'organization'],
  ['organisations', 'organizations'],
  ['organisational', 'organizational'],
  ['organise', 'organize'],
  ['organised', 'organized'],
  ['programme', 'program'],
  ['programmes', 'programs'],
  ['colour', 'color'],
  ['colours', 'colors'],
  ['centre', 'center'],
  ['centres', 'centers'],
  ['prioritise', 'prioritize'],
  ['prioritised', 'prioritized'],
  ['finalise', 'finalize'],
  ['finalised', 'finalized'],
  ['finalisation', 'finalization'],
  ['standardise', 'standardize'],
  ['standardised', 'standardized'],
  ['recognise', 'recognize'],
  ['recognised', 'recognized'],
  ['authorise', 'authorize'],
  ['authorised', 'authorized'],
  ['authorisation', 'authorization'],
  ['behaviour', 'behavior'],
  ['favour', 'favor'],
  ['favourite', 'favorite'],
  ['honour', 'honor'],
  ['labour', 'labor'],
  ['cancelled', 'canceled'],
  ['travelling', 'traveling'],
  ['modelling', 'modeling'],
  ['fulfil', 'fulfill'],
  ['defence', 'defense'],
  ['catalogue', 'catalog'],
  ['emphasise', 'emphasize'],
  ['realise', 'realize'],
  ['summarise', 'summarize'],
  ['maximise', 'maximize'],
  ['minimise', 'minimize'],
  ['optimise', 'optimize'],
  ['utilise', 'utilize'],
  ['customise', 'customize'],
  ['harmonise', 'harmonize'],
  ['synchronise', 'synchronize'],
  ['synchronisation', 'synchronization'],
  ['digitise', 'digitize'],
  ['centralise', 'centralize'],
  ['specialise', 'specialize'],
  ['memorise', 'memorize'],
  ['judgement', 'judgment'],
  ['acknowledgement', 'acknowledgment'],
  ['enrolment', 'enrollment'],
  ['instalment', 'installment'],
];

const WORDINESS_RULES: { pattern: RegExp; suggestion: string; message: string; formalOnly?: boolean }[] = [
  { pattern: /\bdue to the fact that\b/gi, suggestion: 'because', message: 'Wordy phrase — replace with a concise alternative.' },
  { pattern: /\bin order to\b/gi, suggestion: 'to', message: 'Concise phrasing improves executive readability.' },
  { pattern: /\bat this point in time\b/gi, suggestion: 'currently', message: 'Redundant time phrase.' },
  { pattern: /\bin the event that\b/gi, suggestion: 'if', message: 'Wordy conditional phrase.' },
  { pattern: /\bfor the purpose of\b/gi, suggestion: 'for', message: 'Wordy purpose phrase.' },
  { pattern: /\bmake a decision\b/gi, suggestion: 'decide', message: 'Prefer the direct verb over nominalisation.' },
  { pattern: /\btake into consideration\b/gi, suggestion: 'consider', message: 'Prefer the direct verb.' },
  { pattern: /\bwith regard to\b/gi, suggestion: 'regarding', message: 'More concise institutional phrasing.' },
  { pattern: /\bwith respect to\b/gi, suggestion: 'regarding', message: 'More concise phrasing.' },
  { pattern: /\beach and every\b/gi, suggestion: 'each', message: 'Redundant modifier.' },
  { pattern: /\bvery unique\b/gi, suggestion: 'unique', message: '"Unique" is absolute and does not take "very".' },
  { pattern: /\bpast history\b/gi, suggestion: 'history', message: 'Redundant expression.' },
  { pattern: /\badvance planning\b/gi, suggestion: 'planning', message: 'Redundant expression.' },
  { pattern: /\bend result\b/gi, suggestion: 'result', message: 'Redundant expression.' },
  { pattern: /\bcompletely eliminate\b/gi, suggestion: 'eliminate', message: 'Redundant intensifier.' },
  { pattern: /\bclose proximity\b/gi, suggestion: 'near', message: 'Redundant expression.' },
  { pattern: /\brevert back\b/gi, suggestion: 'revert', message: 'Redundant adverb after "revert".' },
  { pattern: /\breturn back\b/gi, suggestion: 'return', message: 'Redundant adverb after "return".' },
  { pattern: /\brepeat again\b/gi, suggestion: 'repeat', message: 'Redundant adverb after "repeat".' },
  { pattern: /\bhas the ability to\b/gi, suggestion: 'can', message: 'Wordy modal phrase.' },
  { pattern: /\bin spite of the fact that\b/gi, suggestion: 'although', message: 'Wordy concession phrase.' },
  { pattern: /\bprior to\b/gi, suggestion: 'before', message: 'Plain-language alternative for general prose.', formalOnly: false },
];

const GRAMMAR_RULES: { pattern: RegExp; suggestion: string; message: string; severity: IssueSeverity }[] = [
  { pattern: /\bcomply to\b/gi, suggestion: 'comply with', message: 'Incorrect preposition — use "comply with".', severity: 'error' },
  { pattern: /\bdiscuss about\b/gi, suggestion: 'discuss', message: '"Discuss" is transitive — omit "about".', severity: 'error' },
  { pattern: /\bdifferent than\b/gi, suggestion: 'different from', message: 'Prefer "different from" in formal prose.', severity: 'warning' },
  { pattern: /\bin behalf of\b/gi, suggestion: 'on behalf of', message: 'Standard institutional preposition is "on behalf of".', severity: 'error' },
  { pattern: /\birregardless\b/gi, suggestion: 'regardless', message: 'Non-standard word — use "regardless".', severity: 'error' },
  { pattern: /\bcould of\b/gi, suggestion: 'could have', message: 'Use "could have", not "could of".', severity: 'error' },
  { pattern: /\bwould of\b/gi, suggestion: 'would have', message: 'Use "would have", not "would of".', severity: 'error' },
  { pattern: /\bshould of\b/gi, suggestion: 'should have', message: 'Use "should have", not "should of".', severity: 'error' },
  { pattern: /\balot\b/gi, suggestion: 'many', message: '"alot" is misspelled; in formal writing prefer "many" or "several".', severity: 'error' },
  { pattern: /\bmore better\b/gi, suggestion: 'better', message: 'Double comparative — remove "more".', severity: 'error' },
  { pattern: /\bmost highest\b/gi, suggestion: 'highest', message: 'Double superlative — remove "most".', severity: 'error' },
  { pattern: /\b(we|they|you) was\b/gi, suggestion: '$1 were', message: 'Subject–verb agreement error.', severity: 'error' },
  { pattern: /\bwe is\b/gi, suggestion: 'we are', message: 'Subject–verb agreement error.', severity: 'error' },
  { pattern: /\bthey is\b/gi, suggestion: 'they are', message: 'Subject–verb agreement error.', severity: 'error' },
  { pattern: /\bI (is|has)\b/g, suggestion: 'I have', message: 'Subject–verb agreement error.', severity: 'error' },
  { pattern: /\bhe go\b/gi, suggestion: 'he goes', message: 'Subject–verb agreement error.', severity: 'error' },
  { pattern: /\bshe go\b/gi, suggestion: 'she goes', message: 'Subject–verb agreement error.', severity: 'error' },
  { pattern: /\bit go\b/gi, suggestion: 'it goes', message: 'Subject–verb agreement error.', severity: 'error' },
  { pattern: /\bhe don't\b/gi, suggestion: 'he does not', message: 'Subject–verb agreement error.', severity: 'error' },
  { pattern: /\bshe don't\b/gi, suggestion: 'she does not', message: 'Subject–verb agreement error.', severity: 'error' },
  { pattern: /\bthere is many\b/gi, suggestion: 'there are many', message: 'Plural noun requires "there are".', severity: 'error' },
  { pattern: /\bthere is several\b/gi, suggestion: 'there are several', message: 'Plural noun requires "there are".', severity: 'error' },
  { pattern: /\beach of the ([a-z]+) are\b/gi, suggestion: 'each of the $1 is', message: '"Each" is singular — use "is".', severity: 'error' },
  { pattern: /\ba (apple|office|audit|action|email|approval|item|issue|annual|executive|official|order|estimate|outcome)\b/gi, suggestion: 'an $1', message: 'Use "an" before a vowel sound.', severity: 'error' },
  { pattern: /\ban (document|budget|meeting|report|university|user|European|unit|memo|policy)\b/gi, suggestion: 'a $1', message: 'Use "a" before a consonant sound.', severity: 'error' },
];

const INFORMAL_TONE_RULES: { pattern: RegExp; suggestion: string; message: string }[] = [
  { pattern: /\bgonna\b/gi, suggestion: 'going to', message: 'Informal phrasing for institutional communication.' },
  { pattern: /\bwanna\b/gi, suggestion: 'wish to', message: 'Informal phrasing for institutional communication.' },
  { pattern: /\bguys\b/gi, suggestion: 'colleagues', message: 'Too informal for formal correspondence or reports.' },
  { pattern: /\bstuff\b/gi, suggestion: 'materials', message: 'Vague/informal noun — use a specific term.' },
  { pattern: /\bawesome\b/gi, suggestion: 'commendable', message: 'Overly casual adjective for institutional writing.' },
  { pattern: /\bbtw\b/gi, suggestion: 'additionally', message: 'Informal abbreviation — write out formally.' },
  { pattern: /\ba lot of\b/gi, suggestion: 'numerous', message: 'Consider a more formal quantifier.' },
  { pattern: /\bkind of\b/gi, suggestion: 'somewhat', message: 'Hedging/casual phrasing.' },
  { pattern: /\bsort of\b/gi, suggestion: 'somewhat', message: 'Hedging/casual phrasing.' },
  { pattern: /\basap\b/gi, suggestion: 'at your earliest convenience', message: 'Replace informal acronym with formal phrasing.' },
  { pattern: /\bcan't\b/gi, suggestion: 'cannot', message: 'Avoid contractions in formal institutional writing.' },
  { pattern: /\bwon't\b/gi, suggestion: 'will not', message: 'Avoid contractions in formal institutional writing.' },
  { pattern: /\bdon't\b/gi, suggestion: 'do not', message: 'Avoid contractions in formal institutional writing.' },
  { pattern: /\bshouldn't\b/gi, suggestion: 'should not', message: 'Avoid contractions in formal institutional writing.' },
  { pattern: /\bdoesn't\b/gi, suggestion: 'does not', message: 'Avoid contractions in formal institutional writing.' },
  { pattern: /\bwasn't\b/gi, suggestion: 'was not', message: 'Avoid contractions in formal institutional writing.' },
  { pattern: /\bweren't\b/gi, suggestion: 'were not', message: 'Avoid contractions in formal institutional writing.' },
  { pattern: /\bdidn't\b/gi, suggestion: 'did not', message: 'Avoid contractions in formal institutional writing.' },
];

const KNOWN_ACRONYMS = new Set([
  'PDF', 'DOCX', 'DOC', 'ODT', 'RTF', 'TXT', 'HTML', 'MD', 'EPUB', 'CSV', 'TSV', 'XLSX', 'XLS', 'ODS',
  'URL', 'HTTP', 'HTTPS', 'API', 'SQL', 'JSON', 'XML', 'CEO', 'CFO', 'COO', 'CTO', 'HR', 'ICT', 'IT',
  'USD', 'EUR', 'GBP', 'NGN', 'FY', 'Q1', 'Q2', 'Q3', 'Q4', 'ID', 'UID', 'REF', 'PAGE', 'AM', 'PM',
  'A4', 'A3', 'USA', 'UK', 'UN', 'EU', 'ISO', 'OCR', 'AI', 'OK', 'NO', 'VS',
]);

function preserveCase(source: string, replacement: string): string {
  if (!source) return replacement;
  if (source === source.toUpperCase() && source.length > 1) return replacement.toUpperCase();
  if (source[0] === source[0].toUpperCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

function getContext(text: string, start: number, end: number): string {
  const s = Math.max(0, start - 28);
  const e = Math.min(text.length, end + 28);
  return (s > 0 ? '…' : '') + text.slice(s, e).replace(/\s+/g, ' ').trim() + (e < text.length ? '…' : '');
}

function countSyllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  const trimmed = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const groups = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

export function computeReadability(text: string): ReadabilityMetrics {
  const clean = text.trim();
  if (!clean) {
    return {
      words: 0,
      sentences: 0,
      paragraphs: 0,
      syllables: 0,
      avgWordsPerSentence: 0,
      avgSyllablesPerWord: 0,
      fleschReadingEase: 0,
      fleschKincaidGrade: 0,
      lexicalDiversity: 0,
      complexWords: 0,
      readingLevelLabel: 'No text',
    };
  }

  const wordTokens = clean.match(/[A-Za-z0-9'-]+/g) || [];
  const words = wordTokens.length;
  const sentenceTokens = clean.split(/[.!?]+(?:\s|$)/).filter((s) => s.trim().length > 0);
  const sentences = Math.max(1, sentenceTokens.length);
  const paragraphs = Math.max(1, clean.split(/\n+/).filter((p) => p.trim().length > 0).length);

  let syllables = 0;
  let complexWords = 0;
  const unique = new Set<string>();
  for (const w of wordTokens) {
    unique.add(w.toLowerCase());
    const syl = countSyllables(w);
    syllables += syl;
    if (syl >= 3) complexWords += 1;
  }

  const avgWordsPerSentence = words / sentences;
  const avgSyllablesPerWord = words ? syllables / words : 0;
  const rawEase = 206.835 - 1.015 * avgWordsPerSentence - 84.6 * avgSyllablesPerWord;
  const fleschReadingEase = Math.max(0, Math.min(100, Number(rawEase.toFixed(1))));
  const rawGrade = 0.39 * avgWordsPerSentence + 11.8 * avgSyllablesPerWord - 15.59;
  const fleschKincaidGrade = Math.max(0, Number(rawGrade.toFixed(1)));
  const lexicalDiversity = words ? Number((unique.size / words).toFixed(2)) : 0;

  let readingLevelLabel = 'Executive / Standard';
  if (fleschReadingEase >= 80) readingLevelLabel = 'Plain & Accessible';
  else if (fleschReadingEase >= 60) readingLevelLabel = 'Clear Business Prose';
  else if (fleschReadingEase >= 45) readingLevelLabel = 'Formal Institutional';
  else readingLevelLabel = 'Dense / Technical';

  return {
    words,
    sentences,
    paragraphs,
    syllables,
    avgWordsPerSentence: Number(avgWordsPerSentence.toFixed(1)),
    avgSyllablesPerWord: Number(avgSyllablesPerWord.toFixed(2)),
    fleschReadingEase,
    fleschKincaidGrade,
    lexicalDiversity,
    complexWords,
    readingLevelLabel,
  };
}

function buildDictSet(prefs: WritingPreferences): Set<string> {
  const set = new Set<string>();
  prefs.personalDictionary.forEach((w) => set.add(w.toLowerCase().trim()));
  prefs.orgDictionary.forEach((w) => set.add(w.toLowerCase().trim()));
  return set;
}

/**
 * Performs safe, single-step autocorrect on the trailing word just typed.
 * Never alters dictionary/protected terms, acronyms, or numeric tokens.
 */
export function applySafeAutocorrect(
  text: string,
  prefs: WritingPreferences,
): { nextText: string; corrected?: { from: string; to: string } } {
  if (!prefs.autocorrectEnabled) return { nextText: text };
  const dict = buildDictSet(prefs);

  // Match word immediately followed by whitespace or basic delimiter
  const m = /(^|[\s(\["])([A-Za-z]+)([\s.,;:!?)])$/.exec(text);
  if (!m) return { nextText: text };

  const rawWord = m[2];
  const delim = m[3];
  const lower = rawWord.toLowerCase();

  // Never silently alter protected dictionary entries, acronyms, or ALL-CAPS codes
  if (dict.has(lower) || (rawWord === rawWord.toUpperCase() && rawWord.length >= 2)) {
    return { nextText: text };
  }

  let replacement: string | undefined;

  // Custom user autocorrect rules take precedence
  for (const rule of prefs.customAutocorrect) {
    if (rule.enabled && rule.from.toLowerCase() === lower && rule.to.trim()) {
      replacement = preserveCase(rawWord, rule.to.trim());
      break;
    }
  }

  if (!replacement && COMMON_MISSPELLINGS[lower]) {
    replacement = preserveCase(rawWord, COMMON_MISSPELLINGS[lower]);
  }

  if (!replacement || replacement === rawWord) {
    return { nextText: text };
  }

  const cut = text.length - rawWord.length - delim.length;
  return {
    nextText: text.slice(0, cut) + replacement + delim,
    corrected: { from: rawWord, to: replacement },
  };
}

/**
 * Runs full local rule-based writing analysis across plain document text.
 */
export function analyzeWriting(
  text: string,
  prefs: WritingPreferences = DEFAULT_WRITING_PREFERENCES,
): WritingAnalysisReport {
  const issues: WritingIssue[] = [];
  const dict = buildDictSet(prefs);
  const ignored = new Set(prefs.ignoredIssues);
  let seq = 0;

  const pushIssue = (item: Omit<WritingIssue, 'id' | 'source'>) => {
    const ignoreKey = `${item.original.toLowerCase()}|${item.category}`;
    if (ignored.has(ignoreKey)) return;
    seq += 1;
    issues.push({
      ...item,
      id: `wi-${seq}`,
      source: 'local-rule',
    });
  };

  // 1. Common misspellings & custom autocorrect rules
  const customMap = new Map<string, string>();
  prefs.customAutocorrect.forEach((r) => {
    if (r.enabled && r.from.trim() && r.to.trim()) {
      customMap.set(r.from.toLowerCase().trim(), r.to.trim());
    }
  });

  const wordRegex = /\b([A-Za-z][A-Za-z'-]*)\b/g;
  let wm: RegExpExecArray | null;
  const gbHits = new Set<string>();
  const usHits = new Set<string>();

  const gbMap = new Map<string, string>();
  const usMap = new Map<string, string>();
  for (const [gb, us] of VARIANT_PAIRS) {
    gbMap.set(gb, us);
    usMap.set(us, gb);
  }

  while ((wm = wordRegex.exec(text)) !== null) {
    const raw = wm[1];
    const lower = raw.toLowerCase();
    const start = wm.index;
    const end = start + raw.length;

    if (dict.has(lower)) continue;

    if (customMap.has(lower)) {
      const sug = preserveCase(raw, customMap.get(lower)!);
      if (sug !== raw) {
        pushIssue({
          category: 'autocorrect',
          severity: 'error',
          message: 'Matches your configured autocorrect rule.',
          original: raw,
          suggestion: sug,
          context: getContext(text, start, end),
          startIndex: start,
          endIndex: end,
          safeAutoFix: true,
        });
      }
      continue;
    }

    if (COMMON_MISSPELLINGS[lower]) {
      pushIssue({
        category: 'spelling',
        severity: 'error',
        message: `Possible misspelling — did you mean "${preserveCase(raw, COMMON_MISSPELLINGS[lower])}"?`,
        original: raw,
        suggestion: preserveCase(raw, COMMON_MISSPELLINGS[lower]),
        context: getContext(text, start, end),
        startIndex: start,
        endIndex: end,
        safeAutoFix: true,
      });
    }

    // Track British vs American variant consistency
    if (gbMap.has(lower)) {
      gbHits.add(lower);
      if (prefs.language === 'en-US') {
        pushIssue({
          category: 'consistency',
          severity: 'warning',
          message: `British spelling detected under en-US profile. Consider "${preserveCase(raw, gbMap.get(lower)!)}".`,
          original: raw,
          suggestion: preserveCase(raw, gbMap.get(lower)!),
          context: getContext(text, start, end),
          startIndex: start,
          endIndex: end,
          safeAutoFix: true,
        });
      }
    } else if (usMap.has(lower)) {
      usHits.add(lower);
      if (prefs.language === 'en-GB') {
        pushIssue({
          category: 'consistency',
          severity: 'warning',
          message: `American spelling detected under en-GB profile. Consider "${preserveCase(raw, usMap.get(lower)!)}".`,
          original: raw,
          suggestion: preserveCase(raw, usMap.get(lower)!),
          context: getContext(text, start, end),
          startIndex: start,
          endIndex: end,
          safeAutoFix: true,
        });
      }
    }
  }

  // 2. Repeated consecutive words ("the the")
  const dupWordRegex = /\b([A-Za-z]+)\s+\1\b/gi;
  while ((wm = dupWordRegex.exec(text)) !== null) {
    const raw = wm[0];
    if (dict.has(wm[1].toLowerCase())) continue;
    pushIssue({
      category: 'repeated_word',
      severity: 'error',
      message: `Accidental repeated word "${wm[1]}".`,
      original: raw,
      suggestion: wm[1],
      context: getContext(text, wm.index, wm.index + raw.length),
      startIndex: wm.index,
      endIndex: wm.index + raw.length,
      safeAutoFix: true,
    });
  }

  // 3. Grammar rules
  for (const rule of GRAMMAR_RULES) {
    rule.pattern.lastIndex = 0;
    while ((wm = rule.pattern.exec(text)) !== null) {
      const orig = wm[0];
      const replacement = orig.replace(new RegExp(rule.pattern.source, 'i'), rule.suggestion);
      pushIssue({
        category: 'grammar',
        severity: rule.severity,
        message: rule.message,
        original: orig,
        suggestion: preserveCase(orig, replacement),
        context: getContext(text, wm.index, wm.index + orig.length),
        startIndex: wm.index,
        endIndex: wm.index + orig.length,
        safeAutoFix: false,
      });
    }
  }

  // 4. Wordiness & Redundancy
  for (const rule of WORDINESS_RULES) {
    if (prefs.style === 'formal' && rule.pattern.source === '\\bprior to\\b') continue;
    rule.pattern.lastIndex = 0;
    while ((wm = rule.pattern.exec(text)) !== null) {
      const orig = wm[0];
      pushIssue({
        category: 'wordiness',
        severity: 'suggestion',
        message: rule.message,
        original: orig,
        suggestion: preserveCase(orig, rule.suggestion),
        context: getContext(text, wm.index, wm.index + orig.length),
        startIndex: wm.index,
        endIndex: wm.index + orig.length,
        safeAutoFix: false,
      });
    }
  }

  // 5. Tone checks (formal / administrative / academic styles)
  if (prefs.style === 'formal' || prefs.style === 'administrative' || prefs.style === 'academic') {
    for (const rule of INFORMAL_TONE_RULES) {
      if (prefs.style === 'administrative' && rule.pattern.source.includes("'t")) continue;
      rule.pattern.lastIndex = 0;
      while ((wm = rule.pattern.exec(text)) !== null) {
        const orig = wm[0];
        pushIssue({
          category: 'tone',
          severity: 'warning',
          message: rule.message,
          original: orig,
          suggestion: preserveCase(orig, rule.suggestion),
          context: getContext(text, wm.index, wm.index + orig.length),
          startIndex: wm.index,
          endIndex: wm.index + orig.length,
          safeAutoFix: false,
        });
      }
    }
  }

  // 6. Punctuation & spacing checks
  const doubleSpaceRegex = /[A-Za-z0-9]  +[A-Za-z0-9]/g;
  while ((wm = doubleSpaceRegex.exec(text)) !== null) {
    pushIssue({
      category: 'punctuation',
      severity: 'warning',
      message: 'Multiple consecutive spaces detected.',
      original: wm[0],
      suggestion: wm[0].replace(/  +/g, ' '),
      context: getContext(text, wm.index, wm.index + wm[0].length),
      startIndex: wm.index,
      endIndex: wm.index + wm[0].length,
      safeAutoFix: true,
    });
  }

  const spaceBeforePunct = /\s+([,.;:!?])/g;
  while ((wm = spaceBeforePunct.exec(text)) !== null) {
    pushIssue({
      category: 'punctuation',
      severity: 'warning',
      message: `Remove space before "${wm[1]}".`,
      original: wm[0],
      suggestion: wm[1],
      context: getContext(text, wm.index, wm.index + wm[0].length),
      startIndex: wm.index,
      endIndex: wm.index + wm[0].length,
      safeAutoFix: true,
    });
  }

  if (prefs.style === 'formal' || prefs.style === 'academic') {
    const exclaimRegex = /!+/g;
    while ((wm = exclaimRegex.exec(text)) !== null) {
      pushIssue({
        category: 'tone',
        severity: 'warning',
        message: 'Exclamation marks are discouraged in formal institutional prose.',
        original: wm[0],
        suggestion: '.',
        context: getContext(text, wm.index, wm.index + wm[0].length),
        startIndex: wm.index,
        endIndex: wm.index + wm[0].length,
        safeAutoFix: false,
      });
    }
  }

  // 7. Passive voice & long run-on sentences
  const passiveRegex = /\b(is|are|was|were|been|be)\s+(\w+ed|approved|reviewed|submitted|completed|written|prepared|issued)\s+by\b/gi;
  while ((wm = passiveRegex.exec(text)) !== null) {
    pushIssue({
      category: 'passive_voice',
      severity: 'suggestion',
      message: 'Passive construction — consider naming the actor first for clarity.',
      original: wm[0],
      suggestion: wm[0],
      context: getContext(text, wm.index, wm.index + wm[0].length),
      startIndex: wm.index,
      endIndex: wm.index + wm[0].length,
      safeAutoFix: false,
    });
  }

  const sentenceScan = /[^.!?\n]+[.!?]?/g;
  while ((wm = sentenceScan.exec(text)) !== null) {
    const s = wm[0].trim();
    const wc = (s.match(/[A-Za-z0-9'-]+/g) || []).length;
    if (wc >= 38) {
      pushIssue({
        category: 'sentence_length',
        severity: 'suggestion',
        message: `Long sentence (${wc} words). Consider splitting into two concise sentences.`,
        original: s.slice(0, 60) + (s.length > 60 ? '…' : ''),
        suggestion: '',
        context: s.slice(0, 100) + (s.length > 100 ? '…' : ''),
        startIndex: wm.index,
        endIndex: wm.index + Math.min(s.length, 60),
        safeAutoFix: false,
      });
    }
  }

  // 8. Undefined Acronym Scanner
  const acrRegex = /\b([A-Z]{2,6})\b/g;
  const seenAcronyms = new Set<string>();
  while ((wm = acrRegex.exec(text)) !== null) {
    const acr = wm[1];
    if (KNOWN_ACRONYMS.has(acr) || dict.has(acr.toLowerCase())) continue;
    // Defined if appearing inside parentheses e.g. "National Compliance Secretariat (NCS)"
    const defPattern = new RegExp(`\\(${acr}\\)`);
    if (!defPattern.test(text)) {
      seenAcronyms.add(acr);
    }
  }
  const undefinedAcronyms = Array.from(seenAcronyms).slice(0, 12);
  undefinedAcronyms.forEach((acr) => {
    const idx = text.indexOf(acr);
    if (idx >= 0) {
      pushIssue({
        category: 'acronym',
        severity: 'suggestion',
        message: `Acronym "${acr}" is not defined on first use (e.g., Full Term (${acr})).`,
        original: acr,
        suggestion: '',
        context: getContext(text, idx, idx + acr.length),
        startIndex: idx,
        endIndex: idx + acr.length,
        safeAutoFix: false,
      });
    }
  });

  // 9. Date Format Consistency
  const dateFormatsDetected: string[] = [];
  if (/\b\d{1,2}\/\d{1,2}\/\d{4}\b/.test(text)) dateFormatsDetected.push('DD/MM/YYYY');
  if (/\b\d{4}-\d{2}-\d{2}\b/.test(text)) dateFormatsDetected.push('YYYY-MM-DD');
  if (/\b\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4}\b/i.test(text)) {
    dateFormatsDetected.push('D Month YYYY');
  }
  if (/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2},?\s+\d{4}\b/i.test(text)) {
    dateFormatsDetected.push('Month D, YYYY');
  }

  const readability = computeReadability(text);
  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;
  const suggestions = issues.filter((i) => i.severity === 'suggestion').length;

  return {
    engineLabel: 'Local Rule-Based Engine',
    language: prefs.language,
    style: prefs.style,
    issues,
    readability,
    undefinedAcronyms,
    mixedVariantHits: {
      gb: Array.from(gbHits),
      us: Array.from(usHits),
    },
    dateFormatsDetected,
    summaryCounts: {
      total: issues.length,
      errors,
      warnings,
      suggestions,
    },
  };
}

export function formatProofreadingReportMarkdown(title: string, report: WritingAnalysisReport): string {
  const lines: string[] = [
    `# Proofreading Report — ${title}`,
    '',
    `- **Engine:** ${report.engineLabel} (offline deterministic checks; not LLM-generated)`,
    `- **Language Variant:** ${report.language}`,
    `- **Style Profile:** ${report.style}`,
    `- **Summary:** ${report.summaryCounts.total} findings (${report.summaryCounts.errors} errors, ${report.summaryCounts.warnings} warnings, ${report.summaryCounts.suggestions} suggestions)`,
    '',
    '## Readability Metrics',
    `- Words: ${report.readability.words}`,
    `- Sentences: ${report.readability.sentences}`,
    `- Avg Words / Sentence: ${report.readability.avgWordsPerSentence}`,
    `- Flesch Reading Ease: ${report.readability.fleschReadingEase} (${report.readability.readingLevelLabel})`,
    `- Flesch-Kincaid Grade Level: ${report.readability.fleschKincaidGrade}`,
    `- Lexical Diversity: ${(report.readability.lexicalDiversity * 100).toFixed(0)}%`,
    '',
    '## Consistency Checks',
    `- British spellings detected: ${report.mixedVariantHits.gb.join(', ') || 'None'}`,
    `- American spellings detected: ${report.mixedVariantHits.us.join(', ') || 'None'}`,
    `- Date formats detected: ${report.dateFormatsDetected.join(', ') || 'None'}`,
    `- Undefined acronyms: ${report.undefinedAcronyms.join(', ') || 'None'}`,
    '',
    '## Detailed Findings',
  ];

  if (report.issues.length === 0) {
    lines.push('No issues detected by the local rule-based engine.');
  } else {
    report.issues.forEach((issue, idx) => {
      lines.push(
        `${idx + 1}. **[${issue.severity.toUpperCase()} · ${issue.category}]** \`${issue.original}\`${issue.suggestion && issue.suggestion !== issue.original ? ` → \`${issue.suggestion}\`` : ''} — ${issue.message}`,
      );
    });
  }

  return lines.join('\n');
}

const PREFS_KEY_PREFIX = 'cortexa_writing_prefs_v1_';

export function loadWritingPreferences(scopeKey: string): WritingPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY_PREFIX + scopeKey);
    if (!raw) return { ...DEFAULT_WRITING_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<WritingPreferences>;
    return {
      ...DEFAULT_WRITING_PREFERENCES,
      ...parsed,
      personalDictionary: Array.isArray(parsed.personalDictionary) ? parsed.personalDictionary : [],
      orgDictionary: Array.isArray(parsed.orgDictionary) ? parsed.orgDictionary : DEFAULT_WRITING_PREFERENCES.orgDictionary,
      customAutocorrect: Array.isArray(parsed.customAutocorrect) ? parsed.customAutocorrect : [],
      ignoredIssues: Array.isArray(parsed.ignoredIssues) ? parsed.ignoredIssues : [],
    };
  } catch {
    return { ...DEFAULT_WRITING_PREFERENCES };
  }
}

export function saveWritingPreferences(scopeKey: string, prefs: WritingPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY_PREFIX + scopeKey, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}
