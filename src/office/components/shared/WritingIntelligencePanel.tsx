import React, { useMemo, useState } from 'react';
import {
  BookPlus,
  Check,
  Download,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  analyzeWriting,
  formatProofreadingReportMarkdown,
  LanguageVariant,
  WritingIssue,
  WritingPreferences,
  WritingStyle,
} from '../../lib/writingIntelligence';
import { triggerDownload } from '../../lib/wordInterop';

interface Props {
  open: boolean;
  title: string;
  text: string;
  prefs: WritingPreferences;
  aiAssistEnabled: boolean;
  lastAutocorrect: { from: string; to: string } | null;
  onClose: () => void;
  onPrefsChange: (next: WritingPreferences) => void;
  onApplyIssue: (issue: WritingIssue) => void;
  onApplyAllSafe: (issues: WritingIssue[]) => void;
  onUndoAutocorrect: () => void;
  onToast: (msg: string) => void;
}

type PanelTab = 'issues' | 'dictionaries' | 'report';

export function WritingIntelligencePanel({
  open,
  title,
  text,
  prefs,
  aiAssistEnabled,
  lastAutocorrect,
  onClose,
  onPrefsChange,
  onApplyIssue,
  onApplyAllSafe,
  onUndoAutocorrect,
  onToast,
}: Props) {
  const [tab, setTab] = useState<PanelTab>('issues');
  const [newWord, setNewWord] = useState('');
  const [dictTarget, setDictTarget] = useState<'personal' | 'org'>('personal');
  const [ruleFrom, setRuleFrom] = useState('');
  const [ruleTo, setRuleTo] = useState('');

  const report = useMemo(() => analyzeWriting(text, prefs), [text, prefs]);

  if (!open) return null;

  const safeFixes = report.issues.filter((i) => i.safeAutoFix && i.suggestion && i.suggestion !== i.original);

  const handleIgnore = (issue: WritingIssue) => {
    const key = `${issue.original.toLowerCase()}|${issue.category}`;
    if (prefs.ignoredIssues.includes(key)) return;
    onPrefsChange({ ...prefs, ignoredIssues: [...prefs.ignoredIssues, key] });
    onToast(`Ignored "${issue.original}" for this check.`);
  };

  const handleAddToDict = (word: string, target: 'personal' | 'org') => {
    const clean = word.trim();
    if (!clean) return;
    const field = target === 'personal' ? 'personalDictionary' : 'orgDictionary';
    if (prefs[field].some((w) => w.toLowerCase() === clean.toLowerCase())) return;
    onPrefsChange({ ...prefs, [field]: [...prefs[field], clean] });
    onToast(`Added "${clean}" to ${target === 'personal' ? 'personal' : 'organisation'} dictionary.`);
  };

  const handleRemoveFromDict = (word: string, target: 'personal' | 'org') => {
    const field = target === 'personal' ? 'personalDictionary' : 'orgDictionary';
    onPrefsChange({ ...prefs, [field]: prefs[field].filter((w) => w !== word) });
  };

  const handleAddAutocorrectRule = () => {
    if (!ruleFrom.trim() || !ruleTo.trim()) return;
    onPrefsChange({
      ...prefs,
      customAutocorrect: [
        ...prefs.customAutocorrect,
        { from: ruleFrom.trim(), to: ruleTo.trim(), enabled: true },
      ],
    });
    setRuleFrom('');
    setRuleTo('');
    onToast('Added custom autocorrect rule.');
  };

  const handleExportReport = () => {
    const md = formatProofreadingReportMarkdown(title, report);
    const safeName = title.replace(/[^a-zA-Z0-9_\- ]/g, '').trim() || 'document';
    triggerDownload(new Blob([md], { type: 'text/markdown' }), `${safeName}-proofreading-report.md`);
    onToast('Exported proofreading report (.md).');
  };

  return (
    <aside className="no-print w-80 shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#120C34] flex flex-col h-full">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#170F42] dark:text-[#F4F1E8]">
            <Sparkles className="w-3.5 h-3.5 text-[#0B8CD0]" /> Writing Intelligence
          </div>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Local Rule-Based Engine · {aiAssistEnabled ? 'AI assist enabled (server pending)' : 'Offline deterministic mode'}
          </p>
        </div>
        <button onClick={onClose} aria-label="Close writing panel" className="text-slate-400 hover:text-slate-600">
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Controls Bar */}
      <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 space-y-2 text-[11px] bg-[#FAF9F5] dark:bg-[#170F42]/60">
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-0.5">
            <span className="text-slate-500 font-medium">Variant</span>
            <select
              value={prefs.language}
              onChange={(e) => onPrefsChange({ ...prefs, language: e.target.value as LanguageVariant })}
              className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#120C34] text-[#170F42] dark:text-[#F4F1E8]"
            >
              <option value="en-GB">English (UK)</option>
              <option value="en-US">English (US)</option>
            </select>
          </label>
          <label className="space-y-0.5">
            <span className="text-slate-500 font-medium">Style Profile</span>
            <select
              value={prefs.style}
              onChange={(e) => onPrefsChange({ ...prefs, style: e.target.value as WritingStyle })}
              className="w-full px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#120C34] text-[#170F42] dark:text-[#F4F1E8]"
            >
              <option value="formal">Formal Institutional</option>
              <option value="administrative">Administrative</option>
              <option value="academic">Academic</option>
              <option value="general">General Professional</option>
            </select>
          </label>
        </div>

        <div className="flex items-center justify-between gap-2">
          <label className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={prefs.autocorrectEnabled}
              onChange={(e) => onPrefsChange({ ...prefs, autocorrectEnabled: e.target.checked })}
            />
            Safe autocorrect
          </label>
          {lastAutocorrect && (
            <button
              onClick={onUndoAutocorrect}
              className="flex items-center gap-1 text-[#0B8CD0] font-medium hover:underline whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" /> Undo &ldquo;{lastAutocorrect.to}&rdquo;
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-3 border-b border-slate-200 dark:border-slate-800 text-[11px] font-medium">
        {(
          [
            ['issues', `Issues (${report.summaryCounts.total})`],
            ['dictionaries', 'Dictionaries'],
            ['report', 'Report'],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`py-2 border-b-2 whitespace-nowrap ${
              tab === k ? 'border-[#0B8CD0] text-[#0B8CD0]' : 'border-transparent text-slate-500'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-xs">
        {tab === 'issues' && (
          <>
            {safeFixes.length > 0 && (
              <div className="flex items-center justify-between p-2 rounded border border-slate-200 dark:border-slate-700 bg-[#FAF9F5] dark:bg-[#170F42]/50">
                <span className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                  {safeFixes.length} safe fix{safeFixes.length > 1 ? 'es' : ''} available
                </span>
                <button
                  onClick={() => onApplyAllSafe(safeFixes)}
                  className="px-2 py-1 text-[11px] font-semibold rounded bg-[#0B8CD0] text-white hover:bg-[#0977b3]"
                >
                  Apply All Safe
                </button>
              </div>
            )}

            {report.issues.length === 0 ? (
              <div className="p-6 text-center text-slate-500 space-y-1">
                <p className="font-medium text-[#170F42] dark:text-[#F4F1E8]">No local rule findings</p>
                <p className="text-[11px]">
                  Spelling, grammar, style, consistency, and readability checks passed under {prefs.language} / {prefs.style}.
                </p>
              </div>
            ) : (
              report.issues.map((issue) => (
                <div
                  key={issue.id}
                  className="p-2.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B081F]/60 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wide">
                    <span
                      className={
                        issue.severity === 'error'
                          ? 'text-rose-700 dark:text-rose-400'
                          : issue.severity === 'warning'
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-[#0B8CD0] dark:text-[#05E1F7]'
                      }
                    >
                      {issue.severity} · {issue.category.replace('_', ' ')}
                    </span>
                    <span className="text-slate-400 font-normal normal-case">local rule</span>
                  </div>
                  <div className="text-[11px] font-mono text-slate-700 dark:text-slate-200">
                    <span className="line-through text-rose-700 dark:text-rose-400">{issue.original}</span>
                    {issue.suggestion && issue.suggestion !== issue.original && (
                      <>
                        <span className="mx-1 text-slate-400">→</span>
                        <span className="font-semibold text-emerald-700 dark:text-emerald-400">{issue.suggestion}</span>
                      </>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">{issue.message}</p>
                  <div className="flex items-center gap-1.5 pt-0.5 text-[11px]">
                    {issue.suggestion && issue.suggestion !== issue.original && (
                      <button
                        onClick={() => onApplyIssue(issue)}
                        className="flex items-center gap-0.5 px-2 py-0.5 rounded bg-[#170F42] text-[#F4F1E8] font-medium"
                      >
                        <Check className="w-3 h-3" /> Accept
                      </button>
                    )}
                    <button
                      onClick={() => handleIgnore(issue)}
                      className="px-2 py-0.5 rounded border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    >
                      Ignore
                    </button>
                    {(issue.category === 'spelling' || issue.category === 'acronym' || issue.category === 'consistency') && (
                      <button
                        onClick={() => handleAddToDict(issue.original, 'org')}
                        title="Add to organisation dictionary"
                        className="ml-auto flex items-center gap-0.5 text-[#0B8CD0] hover:underline"
                      >
                        <BookPlus className="w-3 h-3" /> Add term
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </>
        )}

        {tab === 'dictionaries' && (
          <div className="space-y-4 text-[11px]">
            <div className="space-y-1.5">
              <div className="font-semibold text-[#170F42] dark:text-[#F4F1E8]">Add Protected Term</div>
              <div className="flex gap-1.5">
                <input
                  value={newWord}
                  onChange={(e) => setNewWord(e.target.value)}
                  placeholder="Term or acronym..."
                  className="flex-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#170F42]"
                />
                <select
                  value={dictTarget}
                  onChange={(e) => setDictTarget(e.target.value as 'personal' | 'org')}
                  className="px-1.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#170F42]"
                >
                  <option value="personal">Personal</option>
                  <option value="org">Org</option>
                </select>
                <button
                  onClick={() => {
                    handleAddToDict(newWord, dictTarget);
                    setNewWord('');
                  }}
                  className="px-2.5 py-1 rounded bg-[#0B8CD0] text-white font-semibold"
                >
                  Add
                </button>
              </div>
              <p className="text-slate-500">Protected terms are never flagged or altered by autocorrect.</p>
            </div>

            <div className="space-y-1">
              <div className="font-semibold text-[#170F42] dark:text-[#F4F1E8]">Organisation Dictionary ({prefs.orgDictionary.length})</div>
              <div className="flex flex-wrap gap-1">
                {prefs.orgDictionary.map((w) => (
                  <button
                    key={w}
                    onClick={() => handleRemoveFromDict(w, 'org')}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-rose-400"
                    title="Click to remove"
                  >
                    {w} <Trash2 className="w-2.5 h-2.5 text-slate-400" />
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <div className="font-semibold text-[#170F42] dark:text-[#F4F1E8]">Personal Dictionary ({prefs.personalDictionary.length})</div>
              {prefs.personalDictionary.length === 0 ? (
                <p className="text-slate-500">No personal entries yet.</p>
              ) : (
                <div className="flex flex-wrap gap-1">
                  {prefs.personalDictionary.map((w) => (
                    <button
                      key={w}
                      onClick={() => handleRemoveFromDict(w, 'personal')}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-rose-400"
                    >
                      {w} <Trash2 className="w-2.5 h-2.5 text-slate-400" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="font-semibold text-[#170F42] dark:text-[#F4F1E8]">Custom Autocorrect Rules</div>
              <div className="grid grid-cols-2 gap-1.5">
                <input value={ruleFrom} onChange={(e) => setRuleFrom(e.target.value)} placeholder="Replace (e.g. omnt)" className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#170F42]" />
                <input value={ruleTo} onChange={(e) => setRuleTo(e.target.value)} placeholder="With (e.g. Ominet)" className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#170F42]" />
              </div>
              <button onClick={handleAddAutocorrectRule} className="w-full py-1.5 rounded bg-[#170F42] text-[#F4F1E8] font-medium">
                Add Autocorrect Rule
              </button>
              {prefs.customAutocorrect.map((r, i) => (
                <div key={i} className="flex items-center justify-between px-2 py-1 rounded border border-slate-200 dark:border-slate-700 font-mono">
                  <span>{r.from} → {r.to}</span>
                  <button
                    onClick={() => onPrefsChange({ ...prefs, customAutocorrect: prefs.customAutocorrect.filter((_, idx) => idx !== i) })}
                    className="text-rose-600"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>

            {prefs.ignoredIssues.length > 0 && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <span className="text-slate-500">{prefs.ignoredIssues.length} ignored rule(s)</span>
                <button
                  onClick={() => onPrefsChange({ ...prefs, ignoredIssues: [] })}
                  className="text-[#0B8CD0] hover:underline"
                >
                  Reset ignored
                </button>
              </div>
            )}
          </div>
        )}

        {tab === 'report' && (
          <div className="space-y-3 text-[11px]">
            <div className="grid grid-cols-2 gap-2">
              <MetricBox label="Reading Ease" value={`${report.readability.fleschReadingEase}`} sub={report.readability.readingLevelLabel} />
              <MetricBox label="Grade Level" value={`${report.readability.fleschKincaidGrade}`} sub="Flesch-Kincaid" />
              <MetricBox label="Avg Words / Sent" value={`${report.readability.avgWordsPerSentence}`} sub={`${report.readability.sentences} sentences`} />
              <MetricBox label="Lexical Diversity" value={`${Math.round(report.readability.lexicalDiversity * 100)}%`} sub={`${report.readability.complexWords} complex words`} />
            </div>

            <div className="p-2.5 rounded border border-slate-200 dark:border-slate-700 space-y-1">
              <div className="font-semibold text-[#170F42] dark:text-[#F4F1E8]">Consistency Audit</div>
              <div className="text-slate-600 dark:text-slate-300">UK spellings: {report.mixedVariantHits.gb.length} · US spellings: {report.mixedVariantHits.us.length}</div>
              <div className="text-slate-600 dark:text-slate-300">Date formats: {report.dateFormatsDetected.join(', ') || 'None detected'}</div>
              <div className="text-slate-600 dark:text-slate-300">Undefined acronyms: {report.undefinedAcronyms.join(', ') || 'None'}</div>
            </div>

            <div className="p-2.5 rounded border border-slate-200 dark:border-slate-700 bg-[#FAF9F5] dark:bg-[#170F42]/60 text-slate-600 dark:text-slate-300 leading-relaxed">
              <strong>Disclosure:</strong> All checks above execute locally using deterministic dictionaries and linguistic rules. No document content is transmitted externally. Optional AI paragraph rewriting requires a server-side model endpoint and organisational opt-in.
            </div>

            <button
              onClick={handleExportReport}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded bg-[#170F42] text-[#F4F1E8] font-semibold"
            >
              <Download className="w-3.5 h-3.5" /> Export Proofreading Report (.md)
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}

function MetricBox({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="p-2.5 rounded border border-slate-200 dark:border-slate-700 bg-[#FAF9F5] dark:bg-[#170F42]/40">
      <div className="text-slate-500">{label}</div>
      <div className="text-base font-bold text-[#170F42] dark:text-[#F4F1E8] tabular-nums">{value}</div>
      <div className="text-[10px] text-slate-500 truncate">{sub}</div>
    </div>
  );
}
