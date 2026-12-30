import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Proofing } from '../../proofing/extension';
import { OcrCaptureModal } from '../shared/OcrCaptureModal';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TextAlign from '@tiptap/extension-text-align';
import { Color, FontFamily, FontSize, LineHeight, TextStyle } from '@tiptap/extension-text-style';
import Highlight from '@tiptap/extension-highlight';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import { wordMenu } from './wordMenu';
import { Pagination, type PageSpec, type PageState } from './pagination';
import { WordKeys, insertPageBreak } from './wordKeys';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import Placeholder from '@tiptap/extension-placeholder';
import CharacterCount from '@tiptap/extension-character-count';
import { diffWords } from 'diff';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  BookOpen,
  Bookmark,
  Check,
  ClipboardCopy,
  ClipboardPaste,
  Columns,
  Copy,
  Download,
  FilePlus2,
  FileOutput,
  FileText,
  FileUp,
  GitBranch,
  GitCompare,
  Highlighter,
  Image as ImageIcon,
  Outdent,
  Indent,
  Italic,
  LayoutTemplate,
  Link as LinkIcon,
  List,
  ListOrdered,
  ListTree,
  Lock,
  Mail,
  MessageSquarePlus,
  Minus,
  PaintBucket,
  Paintbrush,
  PanelRightOpen,
  Plus,
  Printer,
  Quote,
  Quote as QuoteIcon,
  Redo2,
  RemoveFormatting,
  Ruler,
  Save,
  ScanText,
  Scissors,
  Search,
  SeparatorHorizontal,
  Shapes,
  Sigma,
  Sparkles,
  Square,
  Strikethrough,
  Subscript as SubIcon,
  Superscript as SupIcon,
  Table2,
  Type,
  Underline as UnderlineIcon,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  DEPARTMENTS,
  MODULE_LINKS,
  OfficeDocument,
  Organisation,
  SessionActor,
  TrackedChangeEntry,
  WordBodyPayload,
  WordPageSetup,
} from '../../types/office';
import { DEFAULT_WORD_PAGE_SETUP } from '../../data/templates';
import {
  applyMailMerge,
  exportWordToDocx,
  exportWordToEpub,
  exportWordToMarkdown,
  exportWordToOdt,
  exportWordToPdfBytes,
  exportWordToRtf,
  importWordFile,
  sanitizeHtml,
  stripHtmlToText,
  triggerDownload,
} from '../../lib/wordInterop';
import {
  analyzeWriting,
  applySafeAutocorrect,
  loadWritingPreferences,
  saveWritingPreferences,
  WritingIssue,
  WritingPreferences,
} from '../../lib/writingIntelligence';
import { logAuditEvent, saveDocumentContent } from '../../services/documentService';
import { DocumentEngine } from '../../services/documentEngine';
import { SaveAsModal } from '../shared/SaveAsModal';
import { WritingIntelligencePanel } from '../shared/WritingIntelligencePanel';
import { ColorPalettePopover } from '../shared/ColorPalettePopover';
import { HorizontalRuler, VerticalRuler } from '../shared/DocumentRuler';
import { printDocument } from '../../print';
import { PageBand, textToHtml } from '../shared/PageBand';
import { PageBreakNode, ParagraphFormat } from '../../lib/wordExtensions';
import {
  FONT_SIZE_PT_OPTIONS,
  HIGHLIGHT_QUICK_SWATCHES,
  LINE_SPACING_OPTIONS,
  MARGIN_PRESETS_MM,
  MarginPresetId,
  MM_TO_PX,
  OFFICIAL_FONT_FAMILIES,
  PAGE_BACKGROUND_PRESETS,
  PAPER_SIZE_LIST,
  PaperSizeId,
  resolveFontOption,
  resolvePaperDimensions,
  SYMBOL_GROUPS,
} from '../../data/officeStandards';
import {
  buildCoverPageHtml,
  buildWordArtHtml,
  CitationStyle,
  computeDocStats,
  EQUATION_PRESETS,
  formatCitation,
  lookupSynonyms,
  PAGE_BORDER_STYLES,
  SHAPE_SNIPPETS,
  speakText,
  stopSpeaking,
  WORD_THEMES,
} from '../../data/wpsExtras';

interface Props {
  actor: SessionActor;
  org: Organisation;
  doc: OfficeDocument;
  onDocUpdated: (next: OfficeDocument) => void;
  onDocCreated: (next: OfficeDocument, openInPdf?: boolean) => void;
  onToast: (msg: string) => void;
}

function parseWordBody(raw: string): WordBodyPayload {
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.html === 'string') {
      return {
        html: parsed.html,
        pageSetup: { ...DEFAULT_WORD_PAGE_SETUP, ...(parsed.pageSetup || {}) },
        trackedChanges: Array.isArray(parsed.trackedChanges) ? parsed.trackedChanges : [],
      };
    }
  } catch {
    // fallback plain html
  }
  return {
    html: raw || '<p></p>',
    pageSetup: { ...DEFAULT_WORD_PAGE_SETUP },
    trackedChanges: [],
  };
}

// Paper dimensions and grouped symbols are loaded from ../../data/officeStandards

function replaceOutsideHtmlTags(html: string, target: string, replacement: string): string {
  if (!target) return html;
  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const boundaryPattern = /^[A-Za-z0-9]/.test(target) && /[A-Za-z0-9]$/.test(target)
    ? new RegExp(`\\b${escaped}\\b`)
    : new RegExp(escaped);

  // Split HTML into tags vs text nodes so attributes and element names are never modified
  const parts = html.split(/(<[^>]+>)/g);
  let replaced = false;
  for (let i = 0; i < parts.length; i += 1) {
    if (replaced || parts[i].startsWith('<')) continue;
    if (boundaryPattern.test(parts[i])) {
      parts[i] = parts[i].replace(boundaryPattern, replacement);
      replaced = true;
    }
  }
  return parts.join('');
}

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function CortexaWord({ actor, org, doc, onDocUpdated, onDocCreated, onToast }: Props) {
  const initialPayload = useMemo(() => parseWordBody(doc.bodyContent), [doc.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [title, setTitle] = useState(doc.title);
  const [pageSetup, setPageSetup] = useState<WordPageSetup>(initialPayload.pageSetup);
  const [trackedChanges, setTrackedChanges] = useState<TrackedChangeEntry[]>(initialPayload.trackedChanges || []);
  const [trackChangesMode, setTrackChangesMode] = useState(false);
  const [lastSnapshotHtml, setLastSnapshotHtml] = useState(initialPayload.html);
  const [dirty, setDirty] = useState(false);
  const [showOcrModal, setShowOcrModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [zoom, setZoom] = useState(() => (window.innerWidth < 860 ? Math.max(40, Math.floor(((window.innerWidth - 20) / 794) * 100)) : 100));
  const [viewMode, setViewMode] = useState<'print' | 'continuous'>('print');
  const [showOutline, setShowOutline] = useState(true);
  const [showLayout, setShowLayout] = useState(false);
  const [showWriting, setShowWriting] = useState(false);
  const [showFind, setShowFind] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [showSaveAs, setShowSaveAs] = useState(false);
  const [showSymbols, setShowSymbols] = useState(false);
  const [symbolTab, setSymbolTab] = useState(0);
  const [showMailMerge, setShowMailMerge] = useState(false);
  const [activeFontSizePt, setActiveFontSizePt] = useState(11);
  const [activeTextColor, setActiveTextColor] = useState('#170F42');
  const [activeHighlight, setActiveHighlight] = useState('#FEF08A');
  const [activeShading, setActiveShading] = useState('#F4F1E8');
  const [activeLineHeight, setActiveLineHeight] = useState('1.5');
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [mergeCsv, setMergeCsv] = useState(
    'name,department,reference\nDr. Amaka Okafor,Finance & Accounts,OMN/ADM/2026/101\nMr. Ibrahim Musa,Procurement,OMN/ADM/2026/102',
  );
  const [writingPrefs, setWritingPrefs] = useState<WritingPreferences>(() =>
    loadWritingPreferences(`${org.id}_${actor.uid}`),
  );
  const [lastAutocorrect, setLastAutocorrect] = useState<{ from: string; to: string; prevHtml: string } | null>(null);
  const [livePlainText, setLivePlainText] = useState(() => stripHtmlToText(initialPayload.html));
  const [ribbonTab, setRibbonTab] = useState<'home' | 'insert' | 'layout' | 'references' | 'review' | 'view' | 'tools'>('home');
  const [tocDepth, setTocDepth] = useState<2 | 3 | 4>(3);
  const [copiedFormat, setCopiedFormat] = useState<{ bold?: boolean; italic?: boolean; underline?: boolean; color?: string; fontFamily?: string; fontSize?: string } | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [showCoverMenu, setShowCoverMenu] = useState(false);
  const [showShapesMenu, setShowShapesMenu] = useState(false);
  const [showEquationMenu, setShowEquationMenu] = useState(false);
  const [showQuickParts, setShowQuickParts] = useState(false);
  const [showWordArtModal, setShowWordArtModal] = useState(false);
  const [wordArtText, setWordArtText] = useState('OFFICIAL DIRECTIVE');
  const [wordArtStyle, setWordArtStyle] = useState<'navy' | 'cyan' | 'outline'>('navy');
  const [showCitationModal, setShowCitationModal] = useState(false);
  const [citStyle, setCitStyle] = useState<CitationStyle>('APA');
  const [citAuthor, setCitAuthor] = useState('');
  const [citYear, setCitYear] = useState('2026');
  const [citTitle, setCitTitle] = useState('');
  const [citSource, setCitSource] = useState('');
  const [citUrl, setCitUrl] = useState('');
  const [citationsList, setCitationsList] = useState<string[]>([]);
  const [indexTerms, setIndexTerms] = useState<string[]>([]);
  const [footnoteCount, setFootnoteCount] = useState(0);
  const [showWordCountModal, setShowWordCountModal] = useState(false);
  const [showThesaurusModal, setShowThesaurusModal] = useState(false);
  const [thesaurusQuery, setThesaurusQuery] = useState('approve');
  const [showCompareModal, setShowCompareModal] = useState(false);
  const [compareInputText, setCompareInputText] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const writingPrefsRef = useRef<WritingPreferences>(writingPrefs);
  const suppressAutocorrectRef = useRef(false);

  useEffect(() => {
    writingPrefsRef.current = writingPrefs;
  }, [writingPrefs]);

  useEffect(() => {
    setWritingPrefs(loadWritingPreferences(`${org.id}_${actor.uid}`));
  }, [org.id, actor.uid]);

  const readOnly = doc.isArchived || doc.isLocked || Boolean(pageSetup.restrictEditing);

  /* what the page engine and the keys need, read at the moment they need it */
  const pageSpec = useRef<PageSpec>({ on: false, pageHeight: 0, top: 0, bottom: 0, left: 0, right: 0, header: '', footer: '', pageNumbers: false });
  const keyHandlers = useRef({ link: () => {}, footnote: (_end: boolean) => {} });
  const [paging, setPaging] = useState<PageState>({ pages: 1, breaks: [], bodyHeight: 0, lastFill: 0 });

  const editor = useEditor({
    extensions: [
      Pagination.configure({ spec: () => pageSpec.current, onPages: setPaging }),
      WordKeys.configure({ handlers: () => keyHandlers.current }),
      Proofing,
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4] },
      }),
      Underline,
      TextStyle,
      Color,
      FontFamily,
      FontSize,
      LineHeight,
      Highlight.configure({ multicolor: true }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Link.configure({ openOnClick: false }),
      Image.extend({
        addAttributes() {
          return { ...this.parent?.(), width: { default: null, parseHTML: (el) => el.style.width || null, renderHTML: (a) => (a.width ? { style: `width: ${a.width}; max-width: 100%` } : {}) } };
        },
      }).configure({ inline: false, allowBase64: true }),
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
      Subscript,
      Superscript,
      Placeholder.configure({ placeholder: 'Begin drafting your institutional document...' }),
      CharacterCount,
      ParagraphFormat,
      PageBreakNode,
    ],
    content: initialPayload.html,
    editable: !readOnly,
    editorProps: {
      attributes: {
        spellcheck: 'false',
        lang: 'en-GB',
        class: 'cortexa-prose min-h-[560px]',
      },
    },
    onUpdate: ({ editor: activeEditor }) => {
      setDirty(true);
      if (!suppressAutocorrectRef.current && writingPrefsRef.current.autocorrectEnabled) {
        const { selection } = activeEditor.state;
        if (selection.empty) {
          const { $from, from } = selection;
          const blockStart = $from.start();
          const windowStart = Math.max(blockStart, from - 40);
          const beforeText = activeEditor.state.doc.textBetween(windowStart, from, '\n', ' ');
          const check = applySafeAutocorrect(beforeText, writingPrefsRef.current);
          if (check.corrected) {
            const prevHtml = activeEditor.getHTML();
            const wordStart = from - check.corrected.from.length - 1;
            const wordEnd = from - 1;
            if (wordStart >= blockStart && wordEnd > wordStart) {
              suppressAutocorrectRef.current = true;
              try {
                activeEditor
                  .chain()
                  .command(({ tr }) => { tr.insertText(check.corrected!.to, wordStart, wordEnd); return true; })
                  .run();
                setLastAutocorrect({
                  from: check.corrected.from,
                  to: check.corrected.to,
                  prevHtml,
                });
              } finally {
                suppressAutocorrectRef.current = false;
              }
            }
          }
        }
      }
      setLivePlainText(activeEditor.getText());
    },
  });

  // Sync when switching documents
  useEffect(() => {
    const parsed = parseWordBody(doc.bodyContent);
    setTitle(doc.title);
    setPageSetup(parsed.pageSetup);
    setTrackedChanges(parsed.trackedChanges || []);
    setLastSnapshotHtml(parsed.html);
    setLastAutocorrect(null);
    setDirty(false);
    setWarnings([]);
    setLivePlainText(stripHtmlToText(parsed.html));
    if (editor) {
      editor.setEditable(!doc.isArchived && !doc.isLocked, false);
      if (editor.getHTML() !== parsed.html) {
        suppressAutocorrectRef.current = true;
        try {
          editor.commands.setContent(parsed.html, { emitUpdate: false }); // loading is not an edit
        } finally {
          suppressAutocorrectRef.current = false;
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id, doc.isArchived, doc.isLocked]);

  // Sync editable state whenever Restrict Editing or lock changes
  useEffect(() => {
    if (editor) editor.setEditable(!readOnly, false);
  }, [editor, readOnly]);

  // Stop speech synthesis on unmount
  useEffect(() => () => stopSpeaking(), []);

  const outlineItems = useMemo(() => {
    if (!editor) return [];
    const items: { level: number; text: string; pos: number }[] = [];
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'heading') {
        items.push({ level: node.attrs.level, text: node.textContent || 'Untitled Heading', pos });
      }
    });
    return items;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor?.state.doc]);

  const wordCount = editor?.storage.characterCount?.words() ?? 0;
  const charCount = editor?.storage.characterCount?.characters() ?? 0;
  const estPages = Math.max(1, Math.ceil(wordCount / 360));
  const writingBadgeCount = useMemo(() => {
    const r = analyzeWriting(livePlainText, writingPrefs);
    return r.summaryCounts.errors + r.summaryCounts.warnings;
  }, [livePlainText, writingPrefs]);

  const handleWritingPrefsChange = (next: WritingPreferences) => {
    setWritingPrefs(next);
    saveWritingPreferences(`${org.id}_${actor.uid}`, next);
  };

  const handleApplyWritingIssue = (issue: WritingIssue) => {
    if (!editor || readOnly || !issue.suggestion || issue.suggestion === issue.original) return;
    const currentHtml = editor.getHTML();
    const updatedHtml = replaceOutsideHtmlTags(currentHtml, issue.original, issue.suggestion);
    if (updatedHtml === currentHtml) {
      onToast(`Unable to locate "${issue.original}" safely in document markup.`);
      return;
    }
    suppressAutocorrectRef.current = true;
    try {
      editor.commands.setContent(sanitizeHtml(updatedHtml));
      setLivePlainText(editor.getText());
      setDirty(true);
      onToast(`Applied fix: "${issue.original}" → "${issue.suggestion}".`);
    } finally {
      suppressAutocorrectRef.current = false;
    }
  };

  const handleApplyAllSafeWritingFixes = (issues: WritingIssue[]) => {
    if (!editor || readOnly || !issues.length) return;
    let html = editor.getHTML();
    let count = 0;
    for (const issue of issues) {
      if (!issue.suggestion || issue.suggestion === issue.original) continue;
      const next = replaceOutsideHtmlTags(html, issue.original, issue.suggestion);
      if (next !== html) {
        html = next;
        count += 1;
      }
    }
    if (count === 0) {
      onToast('No safe fixes could be applied.');
      return;
    }
    suppressAutocorrectRef.current = true;
    try {
      editor.commands.setContent(sanitizeHtml(html));
      setLivePlainText(editor.getText());
      setDirty(true);
      onToast(`Applied ${count} safe proofreading fix${count > 1 ? 'es' : ''}.`);
    } finally {
      suppressAutocorrectRef.current = false;
    }
  };

  const handleUndoAutocorrect = () => {
    if (!editor || !lastAutocorrect || readOnly) return;
    suppressAutocorrectRef.current = true;
    try {
      editor.commands.setContent(sanitizeHtml(lastAutocorrect.prevHtml));
      setLivePlainText(editor.getText());
      setDirty(true);
      onToast(`Reverted autocorrect "${lastAutocorrect.to}" → "${lastAutocorrect.from}".`);
      setLastAutocorrect(null);
    } finally {
      suppressAutocorrectRef.current = false;
    }
  };

  const handleInsertToc = (depth: 2 | 3 | 4 = tocDepth) => {
    if (!editor || readOnly) return;
    const filtered = outlineItems.filter((item) => item.level <= depth);
    if (!filtered.length) {
      onToast(`Add Heading 1–${depth} styles before generating a Table of Contents.`);
      return;
    }
    const itemsHtml = filtered
      .map((item) => {
        const indent = Math.max(0, (item.level - 1) * 16);
        return `<li style="margin-left:${indent}px">${escapeHtmlText(item.text)}</li>`;
      })
      .join('');
    editor
      .chain()
      .focus()
      .insertContentAt(0, `<h2>Table of Contents</h2><ul>${itemsHtml}</ul><hr />`)
      .run();
    setLivePlainText(editor.getText());
    setDirty(true);
    onToast(`Inserted Table of Contents (${filtered.length} heading(s), levels 1–${depth}).`);
  };

  const handleFormatPainterClick = () => {
    if (!editor || readOnly) return;
    if (!copiedFormat) {
      const ts = editor.getAttributes('textStyle') || {};
      setCopiedFormat({
        bold: editor.isActive('bold'),
        italic: editor.isActive('italic'),
        underline: editor.isActive('underline'),
        color: ts.color,
        fontFamily: ts.fontFamily,
        fontSize: ts.fontSize,
      });
      onToast('Format copied! Select target text and click Format Painter again to apply.');
      return;
    }
    const chain = editor.chain().focus();
    if (copiedFormat.bold) chain.setBold(); else chain.unsetBold();
    if (copiedFormat.italic) chain.setItalic(); else chain.unsetItalic();
    if (copiedFormat.underline) chain.setUnderline(); else chain.unsetUnderline();
    if (copiedFormat.color) chain.setColor(copiedFormat.color);
    if (copiedFormat.fontFamily) chain.setFontFamily(copiedFormat.fontFamily);
    if (copiedFormat.fontSize) chain.setFontSize(copiedFormat.fontSize);
    chain.run();
    setCopiedFormat(null);
    setDirty(true);
    onToast('Applied copied formatting.');
  };

  const handleInsertFootnote = (isEndnote = false) => {
    if (!editor || readOnly) return;
    const text = window.prompt(`Enter ${isEndnote ? 'endnote' : 'footnote'} text:`);
    if (!text?.trim()) return;
    const num = footnoteCount + 1;
    setFootnoteCount(num);
    const label = isEndnote ? `e${num}` : String(num);
    editor.chain().focus().insertContent(`<sup>[${label}]</sup>`).run();
    const endPos = editor.state.doc.content.size;
    editor
      .chain()
      .insertContentAt(endPos, `<p><strong>[${label}] ${isEndnote ? 'Endnote' : 'Footnote'}:</strong> ${escapeHtmlText(text.trim())}</p>`)
      .run();
    setDirty(true);
    onToast(`Inserted ${isEndnote ? 'endnote' : 'footnote'} [${label}].`);
  };

  const handleInsertCitation = () => {
    if (!editor || readOnly || !citTitle.trim()) {
      onToast('Enter at least a title for the citation.');
      return;
    }
    const formatted = formatCitation(citStyle, {
      author: citAuthor.trim() || 'Institutional Author',
      year: citYear.trim() || '2026',
      title: citTitle.trim(),
      source: citSource.trim() || org.name,
      url: citUrl.trim() || undefined,
    });
    editor.chain().focus().insertContent(` ${formatted.inText} `).run();
    setCitationsList((prev) => [...prev, formatted.reference]);
    const endPos = editor.state.doc.content.size;
    editor.chain().insertContentAt(endPos, `<p><strong>Reference (${citStyle}):</strong> ${escapeHtmlText(formatted.reference)}</p>`).run();
    setCitTitle('');
    setCitSource('');
    setCitUrl('');
    setShowCitationModal(false);
    setDirty(true);
    onToast(`Inserted ${citStyle} citation and added to References.`);
  };

  const handleToggleReadAloud = () => {
    if (isSpeaking) {
      stopSpeaking();
      setIsSpeaking(false);
      return;
    }
    const ok = speakText(livePlainText || title, () => setIsSpeaking(false));
    if (!ok) {
      onToast('Read Aloud requires a browser supporting Speech Synthesis.');
      return;
    }
    setIsSpeaking(true);
  };

  const handleApplyTheme = (themeId: 'navy' | 'serif' | 'slate' | 'emerald') => {
    const preset = WORD_THEMES.find((t) => t.id === themeId);
    if (!preset) return;
    setPageSetup((prev) => ({
      ...prev,
      theme: preset.id,
      fontFamily: preset.fontFamily,
      pageBgColor: preset.pageBgColor,
    }));
    setDirty(true);
    onToast(`Applied "${preset.label}" theme.`);
  };

  const buildPayload = (customChanges?: TrackedChangeEntry[]): string => {
    return JSON.stringify({
      html: editor?.getHTML() || '',
      pageSetup,
      trackedChanges: customChanges ?? trackedChanges,
    } as WordBodyPayload);
  };

  const handleSave = async (createVersionLabel?: string) => {
    if (!editor || readOnly) return;
    setSaving(true);
    try {
      let nextChanges = trackedChanges;
      const currentHtml = editor.getHTML();
      if (trackChangesMode && currentHtml !== lastSnapshotHtml) {
        const entry: TrackedChangeEntry = {
          id: `tc-${Date.now().toString(36)}`,
          authorName: actor.displayName,
          timestamp: new Date().toISOString(),
          summary: `Edited document (${Math.abs(wordCount)} words)`,
          previousHtml: lastSnapshotHtml,
          nextHtml: currentHtml,
          status: 'pending',
        };
        nextChanges = [entry, ...trackedChanges.slice(0, 19)];
        setTrackedChanges(nextChanges);
        setLastSnapshotHtml(currentHtml);
      } else {
        setLastSnapshotHtml(currentHtml);
      }

      const updated = await saveDocumentContent(actor, doc, {
        title,
        bodyContent: buildPayload(nextChanges),
        createVersionLabel,
      });
      onDocUpdated(updated);
      setDirty(false);
      onToast(createVersionLabel ? `Saved version v${updated.versionNumber}: ${createVersionLabel}` : 'Document saved.');
    } catch (e) {
      onToast(`Not saved. ${e instanceof Error ? e.message : 'The document could not be saved.'} Your changes are still open here, so do not close the editor until a save succeeds.`);
    } finally {
      setSaving(false);
    }
  };

  const printPages = () => {
    if (!editor) return;
    const size = resolvePaperDimensions(pageSetup.paperSize, pageSetup.orientation);
    const margins = pageSetup.margins === 'custom' && pageSetup.customMarginsMm ? pageSetup.customMarginsMm : MARGIN_PRESETS_MM[pageSetup.margins === 'custom' ? 'normal' : pageSetup.margins] || MARGIN_PRESETS_MM.normal;
    printDocument(editor.getHTML(), {
      header: pageSetup.headerHtml ?? textToHtml(pageSetup.headerText), footer: pageSetup.footerHtml ?? textToHtml(pageSetup.footerText),
      paper: { widthMm: size.widthMm, heightMm: size.heightMm, margins, pageNumbers: !!pageSetup.showPageNumbers },
    });
  };

  // Keyboard shortcuts (Ctrl+S, Ctrl+F)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSave();
      } else if ((e.metaKey || e.ctrlKey) && (e.key.toLowerCase() === 'f' || e.key.toLowerCase() === 'h')) {
        e.preventDefault();
        setShowFind(true);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'p' && editor) {
        e.preventDefault();
        printPages();
      } else if (e.key === 'F12') {
        e.preventDefault(); setShowSaveAs(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editor) return;
    try {
      const res = await importWordFile(file);
      suppressAutocorrectRef.current = true;
      try {
        editor.commands.setContent(res.html);
        setLivePlainText(editor.getText());
      } finally {
        suppressAutocorrectRef.current = false;
      }
      setWarnings(res.warnings);
      if (res.pageSetup) setPageSetup(res.pageSetup);
      setDirty(true);
      await logAuditEvent(actor, doc.id, doc.orgId, 'word.imported', `Imported ${file.name}.`);
      onToast(`Imported ${file.name}${res.warnings.length ? ` (${res.warnings.length} compatibility notes)` : ''}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Import failed.');
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editor) return;
    if (file.size > 400_000) {
      onToast('Image exceeds 400KB inline limit. Please use a smaller asset.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        editor.chain().focus().setImage({ src: reader.result, alt: file.name }).run();
        setDirty(true);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleExport = async (format: 'docx' | 'odt' | 'epub' | 'pdf' | 'rtf' | 'md' | 'html' | 'txt') => {
    if (!editor) return;
    setShowExportMenu(false);
    const html = editor.getHTML();
    const safeName = title.replace(/[^a-zA-Z0-9_\- ]/g, '').trim() || 'document';
    try {
      if (format === 'docx') {
        const res = await exportWordToDocx(title, html, pageSetup);
        triggerDownload(res.blob, `${safeName}.docx`);
        setWarnings(res.warnings);
      } else if (format === 'odt') {
        const res = await exportWordToOdt(title, html);
        triggerDownload(res.blob, `${safeName}.odt`);
        setWarnings(res.warnings);
      } else if (format === 'epub') {
        const res = await exportWordToEpub(title, html);
        triggerDownload(res.blob, `${safeName}.epub`);
        setWarnings(res.warnings);
      } else if (format === 'pdf') {
        const bytes = await exportWordToPdfBytes(title, html, pageSetup);
        triggerDownload(new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }), `${safeName}.pdf`);
      } else if (format === 'rtf') {
        triggerDownload(exportWordToRtf(title, html), `${safeName}.rtf`);
        setWarnings(['RTF export preserves plain text structure; complex tables/headers may differ in external apps.']);
      } else if (format === 'md') {
        triggerDownload(exportWordToMarkdown(html), `${safeName}.md`);
        setWarnings(['Markdown cannot preserve page sizes, fonts, headers, footers, or watermarks.']);
      } else if (format === 'html') {
        const fullHtml = `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body>${sanitizeHtml(html)}</body></html>`;
        triggerDownload(new Blob([fullHtml], { type: 'text/html' }), `${safeName}.html`);
      } else {
        triggerDownload(new Blob([stripHtmlToText(html)], { type: 'text/plain' }), `${safeName}.txt`);
        setWarnings(['Plain text export removes all formatting, tables, images, and layout settings.']);
      }
      await logAuditEvent(actor, doc.id, doc.orgId, 'word.exported', `Exported as .${format}.`);
      onToast(`Exported "${safeName}.${format}".`);
    } catch (err) {
      onToast(`Export failed: ${err instanceof Error ? err.message : 'Error'}`);
    }
  };

  const handleCreateLinkedPdf = async () => {
    if (!editor) return;
    try {
      const pdfDoc = await DocumentEngine.createPdfSnapshot(actor, org, { ...doc, title }, buildPayload());
      onToast(`Created linked PDF record ${pdfDoc.referenceNumber}.`);
      onDocCreated(pdfDoc, true);
    } catch (err) {
      onToast(`PDF snapshot failed: ${err instanceof Error ? err.message : 'Error'}`);
    }
  };

  const handleFindReplace = (replaceAll: boolean) => {
    if (!editor || !findText) return;
    const html = editor.getHTML();
    const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(escaped, replaceAll ? (caseSensitive ? 'g' : 'gi') : caseSensitive ? '' : 'i');
    const next = html.replace(regex, replaceText);
    if (next === html) {
      onToast(`No matches found for "${findText}".`);
      return;
    }
    editor.commands.setContent(sanitizeHtml(next));
    setDirty(true);
    onToast(replaceAll ? 'Replaced all matches.' : 'Replaced next match.');
  };

  const handleAcceptChange = (id: string) => {
    setTrackedChanges((prev) => prev.map((c) => (c.id === id ? { ...c, status: 'accepted' } : c)));
    setDirty(true);
    onToast('Tracked change accepted.');
  };

  const handleRejectChange = (entry: TrackedChangeEntry) => {
    if (!editor) return;
    editor.commands.setContent(sanitizeHtml(entry.previousHtml));
    setLastSnapshotHtml(entry.previousHtml);
    setTrackedChanges((prev) => prev.map((c) => (c.id === entry.id ? { ...c, status: 'rejected' } : c)));
    setDirty(true);
    onToast('Tracked change reverted.');
  };

  const parseMergeRows = () => {
    const lines = mergeCsv.trim().split(/\r?\n/).filter(Boolean);
    if (lines.length < 2) return [];
    const headers = lines[0].split(',').map((h) => h.trim());
    return lines.slice(1).map((line) => {
      const vals = line.split(',').map((v) => v.trim());
      const obj: Record<string, string> = {};
      headers.forEach((h, i) => (obj[h] = vals[i] || ''));
      return obj;
    });
  };

  const handleBatchMergeDownload = () => {
    if (!editor) return;
    const rows = parseMergeRows();
    if (!rows.length) {
      onToast('Provide a CSV header row plus at least one recipient row.');
      return;
    }
    const base = editor.getHTML();
    const combined = rows
      .map((r, i) => `<section ${i > 0 ? 'style="page-break-before: always;"' : ''}>${applyMailMerge(base, r)}</section>`)
      .join('<hr />');
    triggerDownload(new Blob([`<!doctype html><html><body>${sanitizeHtml(combined)}</body></html>`], { type: 'text/html' }), `${title}-mail-merge.html`);
    onToast(`Generated ${rows.length} merged document(s).`);
  };

  const paperDim = resolvePaperDimensions(pageSetup.paperSize, pageSetup.orientation);
  const activeMarginsMm =
    pageSetup.margins === 'custom' && pageSetup.customMarginsMm
      ? pageSetup.customMarginsMm
      : MARGIN_PRESETS_MM[pageSetup.margins === 'custom' ? 'normal' : pageSetup.margins] || MARGIN_PRESETS_MM.normal;
  const paginated = viewMode === 'print' && (pageSetup.columns ?? 1) <= 1;
  pageSpec.current = {
    on: paginated, pageHeight: paperDim.pxH,
    top: Math.round(activeMarginsMm.top * MM_TO_PX), bottom: Math.round(activeMarginsMm.bottom * MM_TO_PX),
    left: Math.round(activeMarginsMm.left * MM_TO_PX), right: Math.round(activeMarginsMm.right * MM_TO_PX),
    header: sanitizeHtml(pageSetup.headerHtml ?? textToHtml(pageSetup.headerText)),
    footer: sanitizeHtml(pageSetup.footerHtml ?? textToHtml(pageSetup.footerText)),
    pageNumbers: !!pageSetup.showPageNumbers,
  };
  const pageSign = JSON.stringify([pageSpec.current, pageSetup.fontFamily, pageSetup.lineNumbers, pageSetup.theme, pageSetup.firstLineIndentMm, zoom]);
  useEffect(() => { window.dispatchEvent(new Event('cortexa:repaginate')); }, [pageSign, editor]);
  keyHandlers.current = {
    link: () => { const url = window.prompt('Link address (https://...)', editor?.getAttributes('link').href ?? ''); if (url && /^(https?:|mailto:)/i.test(url)) editor?.chain().focus().extendMarkRange('link').setLink({ href: url }).run(); },
    footnote: (end) => handleInsertFootnote(end),
  };
  const currentPage = editor ? 1 + paging.breaks.filter((p) => p <= editor.state.selection.head).length : 1;
  const activeFontSpec = resolveFontOption(pageSetup.fontFamily);
  const rulerUnit = pageSetup.rulerUnit || 'cm';
  const showRuler = pageSetup.showRuler !== false;

  const updateCustomMargin = (patch: Partial<{ top: number; bottom: number; left: number; right: number }>) => {
    setPageSetup((prev) => {
      const base =
        prev.margins === 'custom' && prev.customMarginsMm
          ? prev.customMarginsMm
          : MARGIN_PRESETS_MM[prev.margins === 'custom' ? 'normal' : prev.margins] || MARGIN_PRESETS_MM.normal;
      return {
        ...prev,
        margins: 'custom',
        customMarginsMm: {
          top: patch.top ?? base.top,
          bottom: patch.bottom ?? base.bottom,
          left: patch.left ?? base.left,
          right: patch.right ?? base.right,
        },
      };
    });
    setDirty(true);
  };

  const applyParagraphShading = (hex: string | null) => {
    if (!editor || readOnly) return;
    if (editor.isActive('table')) {
      editor.chain().focus().setCellAttribute('backgroundColor', hex).run();
    } else if (editor.isActive('heading')) {
      editor.chain().focus().updateAttributes('heading', { shadingColor: hex }).run();
    } else {
      editor.chain().focus().updateAttributes('paragraph', { shadingColor: hex }).run();
    }
    if (hex) setActiveShading(hex);
    setDirty(true);
  };

  const adjustIndent = (delta: 1 | -1) => {
    if (!editor || readOnly) return;
    if (editor.isActive('listItem')) {
      if (delta === 1) editor.chain().focus().sinkListItem('listItem').run();
      else editor.chain().focus().liftListItem('listItem').run();
      setDirty(true);
      return;
    }
    const type = editor.isActive('heading') ? 'heading' : 'paragraph';
    const current = Number(editor.getAttributes(type)?.indentLevel || 0);
    const next = Math.max(0, Math.min(8, current + delta));
    editor.chain().focus().updateAttributes(type, { indentLevel: next }).run();
    setDirty(true);
  };

  const applyFontSizePt = (pt: number) => {
    if (!editor || readOnly) return;
    const clamped = Math.max(6, Math.min(96, pt));
    setActiveFontSizePt(clamped);
    editor.chain().focus().setFontSize(`${clamped}pt`).run();
    setDirty(true);
  };

  const applyCaseTransform = (mode: 'upper' | 'lower' | 'title') => {
    if (!editor || readOnly) return;
    const { from, to, empty } = editor.state.selection;
    if (empty) {
      onToast('Select text first to change capitalization.');
      return;
    }
    const selectedText = editor.state.doc.textBetween(from, to, ' ');
    const transformed =
      mode === 'upper'
        ? selectedText.toUpperCase()
        : mode === 'lower'
          ? selectedText.toLowerCase()
          : selectedText.replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
    editor.chain().focus().insertContentAt({ from, to }, transformed).run();
    setDirty(true);
  };

  return (
    <div className="flex flex-col h-full bg-white dark:bg-paper">
      {/* Document Header Bar */}
      <div className="office-titlebar no-print flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-white dark:bg-card border-b border-slate-200 dark:border-line">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <input
            value={title}
            disabled={readOnly}
            onChange={(e) => {
              setTitle(e.target.value);
              setDirty(true);
            }}
            className="text-sm font-semibold bg-transparent text-[#170F42] dark:text-ink border-b border-transparent focus:border-[#0B8CD0] focus:outline-none truncate min-w-[180px] max-w-[340px]"
          />
          <span className="hidden lg:inline text-xs text-slate-500 dark:text-ink-soft whitespace-nowrap tabular-nums">
            {doc.referenceNumber} · v{doc.versionNumber} · {doc.status} · {dirty ? 'Unsaved changes' : 'Saved'}
          </span>
          {readOnly && (
            <span className="flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-300">
              <Lock className="w-3.5 h-3.5" /> Locked
            </span>
          )}
        </div>

        <div className="office-actions flex items-center gap-1.5 flex-wrap">
          <button type="button" disabled={readOnly} onClick={() => setShowOcrModal(true)} className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-line text-[#170F42] dark:text-ink whitespace-nowrap disabled:opacity-40">Picture to text (OCR)</button>
          <input ref={fileInputRef} type="file" accept=".docx,.docm,.odt,.rtf,.html,.htm,.md,.txt" className="hidden" onChange={handleImport} />
          <input ref={imageInputRef} type="file" accept="image/*" className="hidden" onChange={handleImageUpload} />
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={readOnly}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-line text-[#170F42] dark:text-ink hover:bg-slate-50 dark:hover:bg-line-soft disabled:opacity-40 whitespace-nowrap"
          >
            <FileUp className="w-3.5 h-3.5" /> Import
          </button>

          <div className="relative">
            <button
              onClick={() => setShowExportMenu((v) => !v)}
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-line text-[#170F42] dark:text-ink hover:bg-slate-50 dark:hover:bg-line-soft whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" /> Export
            </button>
            {showExportMenu && (
              <div className="absolute right-0 mt-1 w-52 rounded-md bg-white dark:bg-card border border-slate-200 dark:border-line shadow-lg z-30 py-1 text-xs">
                {(
                  [
                    ['docx', 'Word (.docx)'],
                    ['odt', 'OpenDocument (.odt)'],
                    ['epub', 'EPUB E-Book (.epub)'],
                    ['pdf', 'PDF Document (.pdf)'],
                    ['rtf', 'Rich Text (.rtf)'],
                    ['md', 'Markdown (.md)'],
                    ['html', 'HTML Page (.html)'],
                    ['txt', 'Plain Text (.txt)'],
                  ] as const
                ).map(([fmt, label]) => (
                  <button
                    key={fmt}
                    onClick={() => handleExport(fmt)}
                    className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-line-soft text-[#170F42] dark:text-ink"
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            onClick={() => setShowSaveAs(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-line text-[#170F42] dark:text-ink hover:bg-slate-50 dark:hover:bg-line-soft whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" /> Save As...
          </button>

          <button
            onClick={handleCreateLinkedPdf}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-300 dark:border-line text-[#170F42] dark:text-ink hover:bg-slate-50 dark:hover:bg-line-soft whitespace-nowrap"
          >
            <FileOutput className="w-3.5 h-3.5" /> To PDF Record
          </button>

          <button
            onClick={() => handleSave()}
            disabled={saving || readOnly}
            className="office-save flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-[#0B8CD0] text-white hover:bg-[#0977b3] disabled:opacity-40 whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save'}
          </button>

          <button
            onClick={() => {
              setShowWriting((v) => !v);
            }}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border whitespace-nowrap tabular-nums ${
              showWriting
                ? 'border-[#0B8CD0] bg-[#0B8CD0]/10 text-[#0B8CD0] dark:text-[#05E1F7]'
                : 'border-slate-300 dark:border-line text-[#170F42] dark:text-ink'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" /> Writing{writingBadgeCount > 0 ? ` (${writingBadgeCount})` : ''}
          </button>

        </div>
      </div>

      {/* WPS-style Multi-Tab Ribbon Navigation */}
      {editor && (
        <div className="no-print bg-white dark:bg-card border-b border-slate-200 dark:border-line text-slate-700 dark:text-ink">
          {/* Tab Strip */}
          <div className="flex items-center justify-between gap-2 px-3 border-b border-slate-200/80 dark:border-line overflow-x-auto">
            <div className="flex items-center gap-0.5 text-xs">
              {(
                [
                  ['home', 'Home'],
                  ['insert', 'Insert'],
                  ['layout', 'Page Layout'],
                  ['references', 'References'],
                  ['review', 'Review'],
                  ['view', 'View'],
                  ['tools', 'Tools'],
                ] as const
              ).map(([tabId, tabLabel]) => (
                <button
                  key={tabId}
                  type="button"
                  onClick={() => setRibbonTab(tabId)}
                  className={`px-3 py-1.5 font-medium border-b-2 transition-colors whitespace-nowrap ${
                    ribbonTab === tabId
                      ? 'border-[#0B8CD0] text-[#0B8CD0] dark:text-[#05E1F7] bg-white/80 dark:bg-card'
                      : 'border-transparent text-slate-600 dark:text-ink-soft hover:text-[#170F42] dark:hover:text-ink'
                  }`}
                >
                  {tabLabel}
                </button>
              ))}
            </div>
            {/* Quick Persistent Page Size & Orientation Indicator */}
            <div className="hidden md:flex items-center gap-1.5 py-1 text-[11px] shrink-0">
              <span className="font-mono text-slate-500 dark:text-ink-soft">
                {pageSetup.paperSize} · {Math.round(paperDim.widthMm)}×{Math.round(paperDim.heightMm)} mm
              </span>
              <button
                type="button"
                onClick={() => {
                  setPageSetup((p) => ({ ...p, orientation: p.orientation === 'portrait' ? 'landscape' : 'portrait' }));
                  setDirty(true);
                }}
                title="Switch between Portrait and Landscape"
                className="px-2 py-0.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card hover:border-[#0B8CD0] font-medium capitalize"
              >
                {pageSetup.orientation}
              </button>
            </div>
          </div>

          {/* Active Tab Toolbar */}
          <div className="office-ribbon flex items-center gap-1 flex-wrap px-3 py-1.5 min-h-[40px] text-xs">
            {/* ==================== HOME TAB ==================== */}
            {ribbonTab === 'home' && (
              <>
                <ToolbarBtn onClick={() => editor.chain().focus().undo().run()} label="Undo" icon={<Undo2 className="w-3.5 h-3.5" />} />
                <ToolbarBtn onClick={() => editor.chain().focus().redo().run()} label="Redo" icon={<Redo2 className="w-3.5 h-3.5" />} />
                <ToolbarBtn active={Boolean(copiedFormat)} onClick={handleFormatPainterClick} label="Format Painter" icon={<Paintbrush className="w-3.5 h-3.5" />} />
                <ToolbarBtn onClick={() => document.execCommand('cut')} label="Cut" icon={<Scissors className="w-3.5 h-3.5" />} />
                <ToolbarBtn onClick={() => document.execCommand('copy')} label="Copy" icon={<ClipboardCopy className="w-3.5 h-3.5" />} />
                <ToolbarBtn
                  onClick={async () => {
                    try {
                      const t = await navigator.clipboard.readText();
                      if (t) { editor.chain().focus().insertContent(t).run(); setDirty(true); }
                    } catch {
                      onToast('Use Ctrl+V / Cmd+V to paste directly.');
                    }
                  }}
                  label="Paste"
                  icon={<ClipboardPaste className="w-3.5 h-3.5" />}
                />
                <Divider />

                <select
                  aria-label="Font family"
                  value={pageSetup.fontFamily}
                  onChange={(e) => {
                    const spec = resolveFontOption(e.target.value);
                    setPageSetup((p) => ({ ...p, fontFamily: spec.id }));
                    editor.chain().focus().setFontFamily(spec.cssStack).run();
                    setDirty(true);
                  }}
                  style={{ fontFamily: activeFontSpec.cssStack }}
                  className="text-xs rounded border border-slate-300 dark:border-line bg-white dark:bg-card px-2 py-1 max-w-[168px]"
                >
                  {(['Classic Serif', 'Modern Sans-Serif', 'Monospace'] as const).map((cat) => (
                    <optgroup key={cat} label={cat}>
                      {OFFICIAL_FONT_FAMILIES.filter((f) => f.category === cat).map((f) => (
                        <option key={f.id} value={f.id} style={{ fontFamily: f.cssStack }}>{f.label}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>

                <div className="flex items-center border border-slate-300 dark:border-line rounded bg-white dark:bg-card">
                  <button type="button" onClick={() => applyFontSizePt(activeFontSizePt - 1)} title="Decrease Font Size (A-)" className="px-1.5 py-1 hover:bg-slate-100 dark:hover:bg-line-soft"><Minus className="w-3 h-3" /></button>
                  <select aria-label="Font size" value={activeFontSizePt} onChange={(e) => applyFontSizePt(Number(e.target.value))} className="text-xs bg-transparent px-1 py-0.5 tabular-nums focus:outline-none">
                    {FONT_SIZE_PT_OPTIONS.map((pt) => <option key={pt} value={pt}>{pt}</option>)}
                  </select>
                  <button type="button" onClick={() => applyFontSizePt(activeFontSizePt + 1)} title="Increase Font Size (A+)" className="px-1.5 py-1 hover:bg-slate-100 dark:hover:bg-line-soft"><Plus className="w-3 h-3" /></button>
                </div>

                <select
                  aria-label="Change case"
                  value=""
                  onChange={(e) => { const m = e.target.value as 'upper' | 'lower' | 'title'; if (m) applyCaseTransform(m); }}
                  className="text-[11px] rounded border border-slate-300 dark:border-line bg-white dark:bg-card px-1 py-1"
                  title="Change Case"
                >
                  <option value="">Aa</option>
                  <option value="upper">UPPER</option>
                  <option value="lower">lower</option>
                  <option value="title">Title</option>
                </select>
                <ToolbarBtn onClick={() => { editor.chain().focus().unsetAllMarks().clearNodes().run(); setDirty(true); }} label="Clear Formatting" icon={<RemoveFormatting className="w-3.5 h-3.5" />} />
                <Divider />

                <ToolbarBtn active={editor.isActive('bold')} onClick={() => editor.chain().focus().toggleBold().run()} label="Bold" icon={<Bold className="w-3.5 h-3.5" />} />
                <ToolbarBtn active={editor.isActive('italic')} onClick={() => editor.chain().focus().toggleItalic().run()} label="Italic" icon={<Italic className="w-3.5 h-3.5" />} />
                <ToolbarBtn active={editor.isActive('underline')} onClick={() => editor.chain().focus().toggleUnderline().run()} label="Underline" icon={<UnderlineIcon className="w-3.5 h-3.5" />} />
                <ToolbarBtn active={editor.isActive('strike')} onClick={() => editor.chain().focus().toggleStrike().run()} label="Strikethrough" icon={<Strikethrough className="w-3.5 h-3.5" />} />
                <ToolbarBtn active={editor.isActive('subscript')} onClick={() => editor.chain().focus().toggleSubscript().run()} label="Subscript" icon={<SubIcon className="w-3.5 h-3.5" />} />
                <ToolbarBtn active={editor.isActive('superscript')} onClick={() => editor.chain().focus().toggleSuperscript().run()} label="Superscript" icon={<SupIcon className="w-3.5 h-3.5" />} />

                <ColorPalettePopover
                  title="Text Color"
                  currentColor={activeTextColor}
                  clearLabel="Default"
                  onSelect={(hex) => {
                    if (hex) { setActiveTextColor(hex); editor.chain().focus().setColor(hex).run(); }
                    else { setActiveTextColor('#170F42'); editor.chain().focus().unsetColor().run(); }
                    setDirty(true);
                  }}
                  trigger={<span className="flex flex-col items-center leading-none px-0.5"><span className="text-[11px] font-bold">A</span><span className="w-3.5 h-0.5 rounded-xs" style={{ backgroundColor: activeTextColor }} /></span>}
                />
                <ColorPalettePopover
                  title="Highlight Color"
                  currentColor={activeHighlight}
                  clearLabel="Clear"
                  quickSwatches={HIGHLIGHT_QUICK_SWATCHES}
                  onSelect={(hex) => {
                    if (hex) { setActiveHighlight(hex); editor.chain().focus().setHighlight({ color: hex }).run(); }
                    else { editor.chain().focus().unsetHighlight().run(); }
                    setDirty(true);
                  }}
                  trigger={<span className="flex flex-col items-center leading-none"><Highlighter className="w-3.5 h-3.5" /><span className="w-3.5 h-0.5 rounded-xs" style={{ backgroundColor: activeHighlight }} /></span>}
                />
                <ColorPalettePopover
                  title="Shading / Background"
                  currentColor={activeShading}
                  clearLabel="No fill"
                  quickSwatches={HIGHLIGHT_QUICK_SWATCHES}
                  onSelect={(hex) => applyParagraphShading(hex)}
                  trigger={<span className="flex flex-col items-center leading-none"><PaintBucket className="w-3.5 h-3.5" /><span className="w-3.5 h-0.5 rounded-xs border border-slate-400" style={{ backgroundColor: activeShading }} /></span>}
                />
                <Divider />

                <ToolbarBtn active={editor.isActive({ textAlign: 'left' })} onClick={() => editor.chain().focus().setTextAlign('left').run()} label="Align Left" icon={<AlignLeft className="w-3.5 h-3.5" />} />
                <ToolbarBtn active={editor.isActive({ textAlign: 'center' })} onClick={() => editor.chain().focus().setTextAlign('center').run()} label="Align Center" icon={<AlignCenter className="w-3.5 h-3.5" />} />
                <ToolbarBtn active={editor.isActive({ textAlign: 'right' })} onClick={() => editor.chain().focus().setTextAlign('right').run()} label="Align Right" icon={<AlignRight className="w-3.5 h-3.5" />} />
                <ToolbarBtn active={editor.isActive({ textAlign: 'justify' })} onClick={() => editor.chain().focus().setTextAlign('justify').run()} label="Justify" icon={<AlignJustify className="w-3.5 h-3.5" />} />
                <ToolbarBtn active={editor.isActive('bulletList')} onClick={() => editor.chain().focus().toggleBulletList().run()} label="Bullets" icon={<List className="w-3.5 h-3.5" />} />
                <ToolbarBtn active={editor.isActive('orderedList')} onClick={() => editor.chain().focus().toggleOrderedList().run()} label="Numbered List" icon={<ListOrdered className="w-3.5 h-3.5" />} />
                <ToolbarBtn onClick={() => adjustIndent(-1)} label="Decrease Indent" icon={<Outdent className="w-3.5 h-3.5" />} />
                <ToolbarBtn onClick={() => adjustIndent(1)} label="Increase Indent" icon={<Indent className="w-3.5 h-3.5" />} />
                <select
                  aria-label="Line spacing"
                  value={activeLineHeight}
                  onChange={(e) => {
                    setActiveLineHeight(e.target.value);
                    editor.chain().focus().setLineHeight(e.target.value).run();
                    setPageSetup((p) => ({ ...p, defaultLineHeight: e.target.value }));
                    setDirty(true);
                  }}
                  className="text-[11px] rounded border border-slate-300 dark:border-line bg-white dark:bg-card px-1 py-1 tabular-nums"
                  title="Line Spacing"
                >
                  {LINE_SPACING_OPTIONS.map((opt) => <option key={opt.value} value={opt.value}>{opt.value}×</option>)}
                </select>
                <Divider />

                {/* Inline Styles Gallery (WPS-style) */}
                <div className="flex items-center gap-1">
                  {([
                    ['Normal', () => editor.chain().focus().setParagraph().run(), !editor.isActive('heading') && !editor.isActive('blockquote')],
                    ['Strong', () => editor.chain().focus().toggleBold().run(), editor.isActive('bold')],
                    ['H1', () => editor.chain().focus().setHeading({ level: 1 }).run(), editor.isActive('heading', { level: 1 })],
                    ['H2', () => editor.chain().focus().setHeading({ level: 2 }).run(), editor.isActive('heading', { level: 2 })],
                    ['H3', () => editor.chain().focus().setHeading({ level: 3 }).run(), editor.isActive('heading', { level: 3 })],
                    ['Quote', () => editor.chain().focus().toggleBlockquote().run(), editor.isActive('blockquote')],
                  ] as const).map(([lbl, fn, isOn]) => (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => { fn(); setDirty(true); }}
                      className={`px-2 py-0.5 rounded border text-[11px] font-medium whitespace-nowrap ${
                        isOn
                          ? 'border-[#0B8CD0] bg-[#0B8CD0]/15 text-[#0B8CD0] dark:text-[#05E1F7]'
                          : 'border-slate-300 dark:border-line bg-white dark:bg-card hover:border-[#0B8CD0]'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <Divider />
                <ToolbarBtn onClick={() => setShowFind((v) => !v)} label="Find & Replace" icon={<Search className="w-3.5 h-3.5" />} />
                <button
                  type="button"
                  onClick={() => { setShowWriting(true); }}
                  className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft text-[11px] font-medium whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#0B8CD0]" /> Spell Check
                </button>
              </>
            )}

            {/* ==================== INSERT TAB ==================== */}
            {ribbonTab === 'insert' && (
              <>
                <button
                  type="button"
                  onClick={() => { insertPageBreak(editor); setDirty(true); }}
                  className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap"
                >
                  <FilePlus2 className="w-3.5 h-3.5" /> Blank Page
                </button>

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setShowCoverMenu((v) => !v)}
                    className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap"
                  >
                    <LayoutTemplate className="w-3.5 h-3.5" /> Cover Page
                  </button>
                  {showCoverMenu && (
                    <div className="absolute left-0 mt-1 z-40 w-48 rounded-md border border-slate-200 dark:border-line bg-white dark:bg-card shadow-lg py-1 text-xs">
                      {([['executive', 'Institutional Report'], ['board', 'Board Briefing Cover'], ['policy', 'Policy Control Cover']] as const).map(([preset, label]) => (
                        <button
                          key={preset}
                          onClick={() => {
                            editor.chain().focus().insertContentAt(0, buildCoverPageHtml(preset, org.name, title, actor.displayName)).run();
                            setShowCoverMenu(false);
                            setDirty(true);
                            onToast(`Inserted ${label}.`);
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-line-soft"
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <button type="button" onClick={() => { insertPageBreak(editor); setDirty(true); }} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap">
                  <SeparatorHorizontal className="w-3.5 h-3.5" /> Page Break
                </button>
                <button type="button" onClick={() => editor.chain().focus().setHorizontalRule().run()} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap">
                  <Minus className="w-3.5 h-3.5" /> Divider
                </button>
                <Divider />

                <button type="button" onClick={() => setShowLayout(true)} className="px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap">Header &amp; Footer</button>
                <button
                  type="button"
                  onClick={() => { setPageSetup((p) => ({ ...p, showPageNumbers: !p.showPageNumbers })); setDirty(true); onToast(`Page numbering ${!pageSetup.showPageNumbers ? 'enabled' : 'disabled'}.`); }}
                  className={`px-2 py-1 rounded whitespace-nowrap ${pageSetup.showPageNumbers ? 'bg-[#0B8CD0]/15 text-[#0B8CD0]' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}
                >
                  Page #
                </button>
                <Divider />

                <button type="button" onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap">
                  <Table2 className="w-3.5 h-3.5" /> Table
                </button>
                {editor.isActive('table') && (
                  <>
                    <button onClick={() => editor.chain().focus().addRowAfter().run()} className="px-1.5 py-0.5 text-[11px] rounded bg-slate-200 dark:bg-line-soft">+Row</button>
                    <button onClick={() => editor.chain().focus().addColumnAfter().run()} className="px-1.5 py-0.5 text-[11px] rounded bg-slate-200 dark:bg-line-soft">+Col</button>
                    <button onClick={() => editor.chain().focus().deleteTable().run()} className="px-1.5 py-0.5 text-[11px] rounded bg-rose-100 text-rose-800">Del Table</button>
                  </>
                )}
                <button type="button" onClick={() => imageInputRef.current?.click()} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap">
                  <ImageIcon className="w-3.5 h-3.5" /> Picture
                </button>

                <div className="relative">
                  <button type="button" onClick={() => setShowShapesMenu((v) => !v)} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap">
                    <Shapes className="w-3.5 h-3.5" /> Shapes / Boxes
                  </button>
                  {showShapesMenu && (
                    <div className="absolute left-0 mt-1 z-40 w-52 rounded-md border border-slate-200 dark:border-line bg-white dark:bg-card shadow-lg py-1 text-xs">
                      {SHAPE_SNIPPETS.map((sh) => (
                        <button
                          key={sh.id}
                          onClick={() => { editor.chain().focus().insertContent(sh.html).run(); setShowShapesMenu(false); setDirty(true); }}
                          className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-line-soft"
                        >
                          {sh.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <button type="button" onClick={() => setShowWordArtModal(true)} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap">
                  <Type className="w-3.5 h-3.5" /> WordArt
                </button>

                <div className="relative">
                  <button type="button" onClick={() => setShowEquationMenu((v) => !v)} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap">
                    <Sigma className="w-3.5 h-3.5" /> Equation
                  </button>
                  {showEquationMenu && (
                    <div className="absolute left-0 mt-1 z-40 w-64 rounded-md border border-slate-200 dark:border-line bg-white dark:bg-card shadow-lg py-1 text-xs max-h-72 overflow-y-auto">
                      {EQUATION_PRESETS.map((eq) => (
                        <button
                          key={eq.label}
                          onClick={() => { editor.chain().focus().insertContent(`<p><code>${escapeHtmlText(eq.text)}</code></p>`).run(); setShowEquationMenu(false); setDirty(true); }}
                          className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-line-soft flex flex-col"
                        >
                          <span className="font-medium">{eq.label}</span>
                          <span className="font-mono text-[11px] text-slate-500">{eq.text}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="relative">
                  <button type="button" onClick={() => setShowSymbols((v) => !v)} className="px-2 py-1 font-medium rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap" title="Insert Currency Sign or Symbol">
                    ₦ / Ω Symbol
                  </button>
                  {showSymbols && (
                    <div className="absolute left-0 mt-1 p-2.5 w-72 bg-white dark:bg-card border border-slate-200 dark:border-line rounded-md shadow-xl z-40 space-y-2 text-[11px]">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#170F42] dark:text-ink">Currency &amp; Special Symbols</span>
                        <button onClick={() => setShowSymbols(false)}><X className="w-3.5 h-3.5 text-slate-400" /></button>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {SYMBOL_GROUPS.map((grp, idx) => (
                          <button key={grp.label} onClick={() => setSymbolTab(idx)} className={`px-2 py-0.5 rounded text-[10px] font-medium ${symbolTab === idx ? 'bg-[#0B8CD0] text-white' : 'bg-slate-100 dark:bg-line-soft text-slate-600 dark:text-ink-soft'}`}>
                            {grp.label.split(' ')[0]}
                          </button>
                        ))}
                      </div>
                      <div className="grid grid-cols-6 gap-1">
                        {SYMBOL_GROUPS[symbolTab].symbols.map((s) => (
                          <button key={s} onClick={() => { editor.chain().focus().insertContent(s).run(); setShowSymbols(false); setDirty(true); }} className="p-1.5 text-xs font-medium rounded border border-slate-200 dark:border-line hover:bg-[#0B8CD0]/10 hover:border-[#0B8CD0]">
                            {s}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                <Divider />

                <button type="button" onClick={() => { const url = window.prompt('Enter hyperlink URL (https://...)'); if (url && /^https?:\/\//i.test(url)) editor.chain().focus().setLink({ href: url }).run(); }} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap">
                  <LinkIcon className="w-3.5 h-3.5" /> Link
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const name = window.prompt('Bookmark anchor name (e.g. budget-summary):');
                    if (!name?.trim()) return;
                    const slug = name.trim().toLowerCase().replace(/[^a-z0-9-_]/g, '-');
                    editor.chain().focus().insertContent(`<a id="${slug}" href="#${slug}">[#${slug}]</a> `).run();
                    setDirty(true);
                    onToast(`Inserted bookmark #${slug}.`);
                  }}
                  className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap"
                >
                  <Bookmark className="w-3.5 h-3.5" /> Bookmark
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const sel = editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, ' ') || 'Executive summary paragraph starts with a formal drop cap.';
                    editor.chain().focus().insertContent(`<p class="cortexa-dropcap">${escapeHtmlText(sel)}</p>`).run();
                    setDirty(true);
                  }}
                  className="px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap"
                >
                  Drop Cap
                </button>

                <div className="relative">
                  <button type="button" onClick={() => setShowQuickParts((v) => !v)} className="px-2 py-1 rounded border border-slate-300 dark:border-line hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap font-medium">
                    Quick Parts
                  </button>
                  {showQuickParts && (
                    <div className="absolute right-0 mt-1 z-40 w-52 rounded-md border border-slate-200 dark:border-line bg-white dark:bg-card shadow-lg py-1 text-xs">
                      <button onClick={() => { editor.chain().focus().insertContentAt(0, `<h1>${org.letterheadLine1 || org.name}</h1><p>${org.letterheadLine2 || 'Official Institutional Letterhead'}</p><hr />`).run(); setShowQuickParts(false); setDirty(true); }} className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-line-soft">Official Letterhead</button>
                      <button onClick={() => { editor.chain().focus().insertContent(`<strong>Ref:</strong> ${doc.referenceNumber} &nbsp;|&nbsp; <strong>Date:</strong> ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`).run(); setShowQuickParts(false); setDirty(true); }} className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-line-soft">Reference &amp; Date Line</button>
                      <button onClick={() => { editor.chain().focus().insertContent(`<p>To:<br/><em>Recipient Name &amp; Title</em><br/>Organisation / Ministry<br/>Postal Address</p>`).run(); setShowQuickParts(false); setDirty(true); }} className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-line-soft">Envelope / Address Block</button>
                      <button onClick={() => { editor.chain().focus().insertContent(`<p><strong>${actor.displayName}</strong><br/>${org.name}<br/>Date: ${new Date().toISOString().slice(0, 10)}</p>`).run(); setShowQuickParts(false); setDirty(true); }} className="w-full text-left px-3 py-1.5 hover:bg-slate-100 dark:hover:bg-line-soft">Signature Block</button>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* ==================== PAGE LAYOUT TAB ==================== */}
            {ribbonTab === 'layout' && (
              <>
                <select
                  aria-label="Margin preset"
                  value={pageSetup.margins}
                  onChange={(e) => {
                    const preset = e.target.value as MarginPresetId;
                    setPageSetup((p) => ({ ...p, margins: preset, customMarginsMm: preset === 'custom' ? { ...activeMarginsMm } : undefined }));
                    setDirty(true);
                  }}
                  className="px-2 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
                >
                  {Object.entries(MARGIN_PRESETS_MM).map(([id, m]) => <option key={id} value={id}>{m.label}</option>)}
                  <option value="custom">Custom Margins</option>
                </select>
                {(['top', 'bottom', 'left', 'right'] as const).map((side) => (
                  <label key={side} className="flex items-center gap-1 text-[11px]">
                    <span className="capitalize text-slate-500">{side[0].toUpperCase()}:</span>
                    <input
                      type="number"
                      min={5}
                      max={80}
                      value={Math.round(activeMarginsMm[side])}
                      onChange={(e) => updateCustomMargin({ [side]: Number(e.target.value) || 25 })}
                      className="w-12 px-1 py-0.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card tabular-nums"
                    />
                  </label>
                ))}
                <span className="text-[10px] text-slate-400">mm</span>
                <Divider />

                {/* Prominent Portrait / Landscape Toggle */}
                <div className="flex items-center rounded border border-slate-300 dark:border-line overflow-hidden bg-white dark:bg-card">
                  <button
                    type="button"
                    onClick={() => { setPageSetup((p) => ({ ...p, orientation: 'portrait' })); setDirty(true); }}
                    className={`px-2 py-1 text-[11px] font-medium ${pageSetup.orientation === 'portrait' ? 'bg-[#0B8CD0] text-white' : 'hover:bg-slate-100 dark:hover:bg-line-soft'}`}
                  >
                    Portrait
                  </button>
                  <button
                    type="button"
                    onClick={() => { setPageSetup((p) => ({ ...p, orientation: 'landscape' })); setDirty(true); }}
                    className={`px-2 py-1 text-[11px] font-medium ${pageSetup.orientation === 'landscape' ? 'bg-[#0B8CD0] text-white' : 'hover:bg-slate-100 dark:hover:bg-line-soft'}`}
                  >
                    Landscape
                  </button>
                </div>

                <select
                  aria-label="Paper size"
                  value={pageSetup.paperSize}
                  onChange={(e) => { setPageSetup((p) => ({ ...p, paperSize: e.target.value as PaperSizeId })); setDirty(true); }}
                  className="px-2 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
                >
                  {PAPER_SIZE_LIST.map((ps) => <option key={ps.id} value={ps.id}>{ps.label}</option>)}
                </select>

                <select
                  aria-label="Columns"
                  value={pageSetup.columns}
                  onChange={(e) => { setPageSetup((p) => ({ ...p, columns: Number(e.target.value) as 1 | 2 | 3 })); setDirty(true); }}
                  className="px-1.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
                >
                  <option value={1}>1 Col</option>
                  <option value={2}>2 Cols</option>
                  <option value={3}>3 Cols</option>
                </select>

                <button
                  type="button"
                  onClick={() => { setPageSetup((p) => ({ ...p, textDirection: p.textDirection === 'rtl' ? 'ltr' : 'rtl' })); setDirty(true); }}
                  className="px-2 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card text-[11px] font-mono"
                  title="Switch Text Direction (LTR / RTL)"
                >
                  {(pageSetup.textDirection || 'ltr').toUpperCase()}
                </button>
                <Divider />

                <select
                  aria-label="Document theme"
                  value={pageSetup.theme || 'navy'}
                  onChange={(e) => handleApplyTheme(e.target.value as 'navy' | 'serif' | 'slate' | 'emerald')}
                  className="px-1.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
                >
                  {WORD_THEMES.map((t) => <option key={t.id} value={t.id}>Theme: {t.label}</option>)}
                </select>

                <select
                  aria-label="Page border"
                  value={pageSetup.pageBorder || 'none'}
                  onChange={(e) => { setPageSetup((p) => ({ ...p, pageBorder: e.target.value as 'none' | 'thin' | 'double' | 'navy' })); setDirty(true); }}
                  className="px-1.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
                >
                  {Object.entries(PAGE_BORDER_STYLES).map(([id, spec]) => <option key={id} value={id}>Border: {spec.label}</option>)}
                </select>

                <ColorPalettePopover
                  title="Page Color"
                  currentColor={pageSetup.pageBgColor || '#FFFFFF'}
                  quickSwatches={PAGE_BACKGROUND_PRESETS}
                  allowClear={false}
                  onSelect={(hex) => { if (hex) { setPageSetup((p) => ({ ...p, pageBgColor: hex })); setDirty(true); } }}
                  trigger={<span className="flex items-center gap-1 px-1"><Square className="w-3.5 h-3.5" style={{ fill: pageSetup.pageBgColor || '#FFFFFF' }} /> Page Color</span>}
                />

                <input
                  value={pageSetup.watermark}
                  onChange={(e) => { setPageSetup((p) => ({ ...p, watermark: e.target.value })); setDirty(true); }}
                  placeholder="Watermark..."
                  className="w-28 px-2 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card text-[11px]"
                />
                <button
                  type="button"
                  onClick={() => { setPageSetup((p) => ({ ...p, lineNumbers: !p.lineNumbers })); setDirty(true); }}
                  className={`px-2 py-1 rounded whitespace-nowrap text-[11px] ${pageSetup.lineNumbers ? 'bg-[#0B8CD0]/15 text-[#0B8CD0] font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}
                >
                  Line #
                </button>
                <ToolbarBtn active={showLayout} onClick={() => setShowLayout((v) => !v)} label="Full Page Setup Drawer" icon={<Columns className="w-3.5 h-3.5" />} />
              </>
            )}

            {/* ==================== REFERENCES TAB ==================== */}
            {ribbonTab === 'references' && (
              <>
                <button type="button" onClick={() => handleInsertToc(tocDepth)} className="flex items-center gap-1 px-2 py-1 rounded bg-[#170F42] text-[#F4F1E8] font-medium whitespace-nowrap">
                  <ListTree className="w-3.5 h-3.5" /> Table of Contents
                </button>
                <select aria-label="TOC Levels" value={tocDepth} onChange={(e) => setTocDepth(Number(e.target.value) as 2 | 3 | 4)} className="px-1.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card">
                  <option value={2}>Levels 1–2</option>
                  <option value={3}>Levels 1–3</option>
                  <option value={4}>Levels 1–4</option>
                </select>
                <Divider />
                <button type="button" onClick={() => handleInsertFootnote(false)} className="px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap">Insert Footnote</button>
                <button type="button" onClick={() => handleInsertFootnote(true)} className="px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap">Insert Endnote</button>
                <Divider />
                <button type="button" onClick={() => setShowCitationModal(true)} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap">
                  <QuoteIcon className="w-3.5 h-3.5" /> Citations ({citationsList.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const cap = window.prompt('Enter figure or table caption (e.g. Figure 1: Budget Trend):');
                    if (!cap?.trim()) return;
                    editor.chain().focus().insertContent(`<p><em>${escapeHtmlText(cap.trim())}</em></p>`).run();
                    setDirty(true);
                  }}
                  className="px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap"
                >
                  Caption
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = outlineItems[0];
                    if (!target) { onToast('Add at least one heading to cross-reference.'); return; }
                    editor.chain().focus().insertContent(` <em>(See Section: “${escapeHtmlText(target.text)}”)</em> `).run();
                    setDirty(true);
                  }}
                  className="px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap"
                >
                  Cross-Ref
                </button>
                <Divider />
                <button
                  type="button"
                  onClick={() => {
                    const term = editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, ' ').trim() || window.prompt('Enter term to index:') || '';
                    if (!term.trim()) return;
                    setIndexTerms((prev) => Array.from(new Set([...prev, term.trim()])));
                    onToast(`Marked "${term.trim()}" for Index.`);
                  }}
                  className="px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap"
                >
                  Mark Entry ({indexTerms.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!indexTerms.length) { onToast('Mark at least one index entry first.'); return; }
                    const sorted = [...indexTerms].sort((a, b) => a.localeCompare(b));
                    editor.chain().focus().insertContentAt(editor.state.doc.content.size, `<hr/><h2>Index</h2><p>${sorted.map(escapeHtmlText).join(' · ')}</p>`).run();
                    setDirty(true);
                    onToast(`Inserted Index (${sorted.length} terms).`);
                  }}
                  className="px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap"
                >
                  Insert Index
                </button>
                <button type="button" onClick={() => setShowMailMerge(true)} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap">
                  <Mail className="w-3.5 h-3.5" /> Mail Merge
                </button>
              </>
            )}

            {/* ==================== REVIEW TAB ==================== */}
            {ribbonTab === 'review' && (
              <>
                <button
                  type="button"
                  onClick={handleToggleReadAloud}
                  className={`flex items-center gap-1 px-2 py-1 rounded whitespace-nowrap font-medium ${isSpeaking ? 'bg-[#0B8CD0] text-white' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}
                >
                  {isSpeaking ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  {isSpeaking ? 'Stop Audio' : 'Read Aloud'}
                </button>
                <button type="button" onClick={() => { setShowWriting(true); }} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap">
                  <Sparkles className="w-3.5 h-3.5 text-[#0B8CD0]" /> Spell Check ({writingBadgeCount})
                </button>
                <button type="button" onClick={() => setShowCompareModal(true)} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap">
                  <GitCompare className="w-3.5 h-3.5" /> Compare
                </button>
                <button type="button" onClick={() => setShowWordCountModal(true)} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap">
                  <FileText className="w-3.5 h-3.5" /> Word Count
                </button>
                <button type="button" onClick={() => setShowThesaurusModal(true)} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft whitespace-nowrap">
                  <BookOpen className="w-3.5 h-3.5" /> Thesaurus
                </button>
                <Divider />
                <button
                  type="button"
                  onClick={() => { setTrackChangesMode((v) => !v); onToast(!trackChangesMode ? 'Track Changes enabled.' : 'Track Changes disabled.'); }}
                  className={`flex items-center gap-1 px-2 py-1 rounded whitespace-nowrap ${trackChangesMode ? 'bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200 font-semibold' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}
                >
                  <GitBranch className="w-3.5 h-3.5" /> Track Changes
                </button>
                <select
                  aria-label="Markup view"
                  value={pageSetup.markupView || 'final_markup'}
                  onChange={(e) => setPageSetup((p) => ({ ...p, markupView: e.target.value as 'final_markup' | 'final' | 'original' }))}
                  className="px-1.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card"
                >
                  <option value="final_markup">Final Showing Markup</option>
                  <option value="final">Final</option>
                  <option value="original">Original</option>
                </select>
                <Divider />
                <button
                  type="button"
                  onClick={() => {
                    const next = !pageSetup.restrictEditing;
                    setPageSetup((p) => ({ ...p, restrictEditing: next }));
                    onToast(next ? 'Document editing locked (read-only mode).' : 'Document editing unlocked.');
                  }}
                  className={`flex items-center gap-1 px-2 py-1 rounded whitespace-nowrap font-medium ${pageSetup.restrictEditing ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}
                >
                  <Lock className="w-3.5 h-3.5" /> {pageSetup.restrictEditing ? 'Editing Locked' : 'Restrict Editing'}
                </button>
              </>
            )}

            {/* ==================== VIEW TAB ==================== */}
            {ribbonTab === 'view' && (
              <>
                <button type="button" onClick={() => setViewMode('print')} className={`px-2.5 py-1 rounded font-medium ${viewMode === 'print' ? 'bg-[#0B8CD0] text-white' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}>Print Layout</button>
                <button type="button" onClick={() => setViewMode('continuous')} className={`px-2.5 py-1 rounded font-medium ${viewMode === 'continuous' ? 'bg-[#0B8CD0] text-white' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}>Web Layout</button>
                <Divider />
                <button type="button" onClick={() => setPageSetup((p) => ({ ...p, showRuler: !(p.showRuler !== false) }))} className={`flex items-center gap-1 px-2 py-1 rounded ${showRuler ? 'bg-[#0B8CD0]/15 text-[#0B8CD0]' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}><Ruler className="w-3.5 h-3.5" /> Rulers</button>
                <button type="button" onClick={() => setShowOutline((v) => !v)} className={`px-2 py-1 rounded ${showOutline ? 'bg-[#0B8CD0]/15 text-[#0B8CD0]' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}>Outline Rail</button>
                <button type="button" onClick={() => setPageSetup((p) => ({ ...p, lineNumbers: !p.lineNumbers }))} className={`px-2 py-1 rounded ${pageSetup.lineNumbers ? 'bg-[#0B8CD0]/15 text-[#0B8CD0]' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}>Line Numbers</button>
                <select aria-label="Ruler unit" value={rulerUnit} onChange={(e) => setPageSetup((p) => ({ ...p, rulerUnit: e.target.value as 'cm' | 'in' }))} className="px-1.5 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card">
                  <option value="cm">Units: cm</option>
                  <option value="in">Units: in</option>
                </select>
                <Divider />
                {([75, 100, 115, 125] as const).map((z) => (
                  <button key={z} type="button" onClick={() => setZoom(z)} className={`px-2 py-1 rounded font-mono text-[11px] ${zoom === z ? 'bg-[#170F42] text-[#F4F1E8]' : 'hover:bg-slate-200 dark:hover:bg-line-soft'}`}>{z}%</button>
                ))}
              </>
            )}

            {/* ==================== TOOLS TAB ==================== */}
            {ribbonTab === 'tools' && (
              <>
                <label className="flex items-center gap-1.5 px-2 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card cursor-pointer">
                  <input type="checkbox" checked={pageSetup.autoSave !== false} onChange={(e) => setPageSetup((p) => ({ ...p, autoSave: e.target.checked }))} />
                  <span>AutoSave Drafts</span>
                </label>
                <button type="button" onClick={() => fileInputRef.current?.click()} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft"><FileUp className="w-3.5 h-3.5" /> Import File</button>
                <button type="button" onClick={() => handleExport('docx')} className="px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft">Export DOCX</button>
                <button type="button" onClick={() => handleExport('pdf')} className="px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft">Export PDF</button>
                <button type="button" onClick={() => handleExport('odt')} className="px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft">Export ODT</button>
                <button type="button" onClick={() => handleExport('epub')} className="px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft">Export EPUB</button>
                <button type="button" onClick={handleCreateLinkedPdf} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft"><FileOutput className="w-3.5 h-3.5" /> To PDF Record</button>
                <button type="button" onClick={() => setShowMailMerge(true)} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft"><Mail className="w-3.5 h-3.5" /> Mail Merge</button>
                <button type="button" onClick={() => printPages()} className="flex items-center gap-1 px-2 py-1 rounded hover:bg-slate-200 dark:hover:bg-line-soft"><Printer className="w-3.5 h-3.5" /> Print</button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Find & Replace Strip */}
      {showFind && (
        <div className="no-print flex flex-wrap items-center gap-2 px-4 py-2 bg-white dark:bg-card border-b border-slate-200 dark:border-line text-xs">
          <input value={findText} onChange={(e) => setFindText(e.target.value)} placeholder="Find..." className="px-2 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card w-40" />
          <input value={replaceText} onChange={(e) => setReplaceText(e.target.value)} placeholder="Replace with..." className="px-2 py-1 rounded border border-slate-300 dark:border-line bg-white dark:bg-card w-40" />
          <label className="flex items-center gap-1 text-slate-600 dark:text-ink-soft">
            <input type="checkbox" checked={caseSensitive} onChange={(e) => setCaseSensitive(e.target.checked)} /> Match case
          </label>
          <button onClick={() => handleFindReplace(false)} className="px-2.5 py-1 rounded border border-slate-300 dark:border-line hover:bg-slate-100 dark:hover:bg-line-soft">Replace Next</button>
          <button onClick={() => handleFindReplace(true)} className="px-2.5 py-1 rounded bg-[#170F42] text-[#F4F1E8]">Replace All</button>
          <button onClick={() => setShowFind(false)} className="ml-auto p-1 text-slate-500"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* Compatibility Warnings Banner */}
      {warnings.length > 0 && (
        <div className="no-print flex items-start justify-between gap-3 px-4 py-2 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
          <div>
            <span className="font-semibold">Format Compatibility Note:</span> {warnings.join(' · ')}
          </div>
          <button onClick={() => setWarnings([])} className="shrink-0"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      {/* Main Workspace Area */}
      <div className="flex-1 flex overflow-hidden">
        {/* Outline & Controls Rail */}
        {showOutline && (
          <aside className="no-print hidden xl:flex flex-col w-56 shrink-0 border-r border-slate-200 dark:border-line bg-white dark:bg-card p-3 overflow-y-auto">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-[#170F42] dark:text-ink">Document Outline</span>
              <button onClick={() => setShowOutline(false)} className="text-slate-400 hover:text-slate-600"><X className="w-3.5 h-3.5" /></button>
            </div>
            {outlineItems.length === 0 ? (
              <p className="text-xs text-slate-500">Add Heading 1–3 styles to populate the outline.</p>
            ) : (
              <nav className="space-y-1">
                {outlineItems.map((item, i) => (
                  <button
                    key={i}
                    onClick={() => editor?.chain().focus().setTextSelection(item.pos).scrollIntoView().run()}
                    style={{ paddingLeft: `${(item.level - 1) * 10 + 6}px` }}
                    className="w-full text-left py-1 pr-2 text-xs text-slate-700 dark:text-ink-soft hover:bg-slate-200/70 dark:hover:bg-line-soft rounded truncate"
                  >
                    {item.text}
                  </button>
                ))}
              </nav>
            )}

            {trackedChanges.some((c) => c.status === 'pending') && (
              <div className="mt-6 pt-3 border-t border-slate-200 dark:border-line space-y-2">
                <span className="text-xs font-semibold text-amber-800 dark:text-amber-300">Pending Tracked Changes</span>
                {trackedChanges
                  .filter((c) => c.status === 'pending')
                  .map((entry) => (
                    <div key={entry.id} className="p-2 rounded border border-amber-200 dark:border-amber-800 bg-white dark:bg-card text-[11px] space-y-1.5">
                      <div className="font-medium text-[#170F42] dark:text-ink">{entry.authorName}</div>
                      <div className="max-h-20 overflow-y-auto font-mono text-[10px] leading-snug">
                        {diffWords(stripHtmlToText(entry.previousHtml).slice(0, 300), stripHtmlToText(entry.nextHtml).slice(0, 300)).map((p, idx) => (
                          <span key={idx} className={p.added ? 'bg-emerald-100 text-emerald-900' : p.removed ? 'bg-rose-100 text-rose-900 line-through' : ''}>
                            {p.value}
                          </span>
                        ))}
                      </div>
                      <div className="flex gap-1.5">
                        <button onClick={() => handleAcceptChange(entry.id)} className="flex-1 flex items-center justify-center gap-0.5 py-1 rounded bg-emerald-600 text-white font-medium">
                          <Check className="w-3 h-3" /> Accept
                        </button>
                        <button onClick={() => handleRejectChange(entry)} className="flex-1 py-1 rounded border border-rose-300 text-rose-700 font-medium">
                          Reject
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )}

            <div className="mt-auto pt-4 border-t border-slate-200 dark:border-line space-y-1.5 text-[11px] text-slate-500 tabular-nums">
              <div>Words: {wordCount.toLocaleString()}</div>
              <div>Characters: {charCount.toLocaleString()}</div>
              <div>Pages: {paginated ? paging.pages : `about ${estPages}`}</div>
            </div>
          </aside>
        )}

        {/* Editing Canvas with Interactive Horizontal & Vertical Rulers */}
        <div className="flex-1 flex flex-col overflow-hidden">
          {viewMode === 'print' && showRuler && (
            <HorizontalRuler
              paperWidthPx={paperDim.pxW}
              widthMm={paperDim.widthMm}
              leftMarginMm={activeMarginsMm.left}
              rightMarginMm={activeMarginsMm.right}
              firstLineIndentMm={pageSetup.firstLineIndentMm || 0}
              unit={rulerUnit}
              zoom={zoom}
              readOnly={readOnly}
              onChangeMargins={({ leftMm, rightMm, firstLineIndentMm }) => {
                if (leftMm !== undefined || rightMm !== undefined) {
                  updateCustomMargin({ left: leftMm, right: rightMm });
                }
                if (firstLineIndentMm !== undefined) {
                  setPageSetup((prev) => ({ ...prev, firstLineIndentMm }));
                  setDirty(true);
                }
              }}
            />
          )}

          <div className="flex-1 overflow-auto p-2 md:p-8 flex items-start" style={{ justifyContent: 'safe center' }}>
            {viewMode === 'print' && showRuler && (
              <VerticalRuler
                readOnly={readOnly}
                onChangeMargins={({ topMm, bottomMm }) => { updateCustomMargin({ top: topMm, bottom: bottomMm }); setDirty(true); }}
                paperHeightPx={paperDim.pxH}
                heightMm={paperDim.heightMm}
                topMarginMm={activeMarginsMm.top}
                bottomMarginMm={activeMarginsMm.bottom}
                unit={rulerUnit}
                zoom={zoom}
              />
            )}

            <div
              dir={pageSetup.textDirection || 'ltr'}
              className={`print-sheet cortexa-word-shell ${paginated ? 'cx-paged' : ''} relative shadow-sm border border-slate-300 dark:border-line h-fit transition-transform origin-top ${
                pageSetup.lineNumbers ? 'cortexa-line-numbers' : ''
              } ${pageSetup.imported ? 'cortexa-imported' : ''
              } ${pageSetup.theme ? `cortexa-theme-${pageSetup.theme}` : ''}`}
              style={{
                width: viewMode === 'continuous' ? '100%' : `${paperDim.pxW}px`,
                minHeight: viewMode === 'continuous' ? '820px' : `${paperDim.pxH}px`,
                overflow: paginated ? 'clip' : undefined,
                maxWidth: viewMode === 'continuous' ? '1100px' : undefined,
                backgroundColor: pageSetup.pageBgColor || '#FFFFFF',
                fontFamily: activeFontSpec.cssStack,
                paddingTop: `${Math.round(activeMarginsMm.top * MM_TO_PX)}px`,
                paddingBottom: `${Math.round(activeMarginsMm.bottom * MM_TO_PX)}px`,
                paddingLeft: `${Math.round(activeMarginsMm.left * MM_TO_PX)}px`,
                paddingRight: `${Math.round(activeMarginsMm.right * MM_TO_PX)}px`,
                zoom: zoom / 100,
                flexShrink: 0,
                columnCount: pageSetup.columns,
                columnGap: pageSetup.columns > 1 ? '2rem' : undefined,
                textIndent: pageSetup.firstLineIndentMm ? `${Math.round(pageSetup.firstLineIndentMm * MM_TO_PX)}px` : undefined,
                outline: PAGE_BORDER_STYLES[pageSetup.pageBorder || 'none']?.outline,
                outlineOffset: pageSetup.pageBorder && pageSetup.pageBorder !== 'none' ? '-14px' : undefined,
              }}
            >
              {pageSetup.watermark && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute inset-0 flex items-center justify-center overflow-hidden"
                >
                  <span className="text-6xl font-bold tracking-widest text-slate-300/60 -rotate-24 uppercase">
                    {pageSetup.watermark}
                  </span>
                </div>
              )}

              {viewMode === 'print' && (
                <PageBand label="Header" readOnly={readOnly} html={pageSetup.headerHtml ?? textToHtml(pageSetup.headerText)} onChange={(headerHtml, headerText) => { setPageSetup((p) => ({ ...p, headerHtml, headerText })); setDirty(true); }} />
              )}

              <div {...wordMenu(editor, { readOnly, onToast, onFootnote: () => handleInsertFootnote(false) })} className="relative z-10" style={{ fontFamily: activeFontSpec.cssStack }}>
                <EditorContent editor={editor} />
                {/* room below the last line, so the last page is a whole page too */}
                {paginated && <div aria-hidden="true" style={{ height: paging.lastFill }} />}
              </div>

              {paginated && pageSetup.showPageNumbers && (
                <span aria-hidden="true" className="cx-num" style={{ bottom: Math.max(4, (pageSpec.current.bottom) / 2 - 8) }}>Page {paging.pages}</span>
              )}
              {viewMode === 'print' && (
                <PageBand label="Footer" readOnly={readOnly} html={pageSetup.footerHtml ?? textToHtml(pageSetup.footerText)} onChange={(footerHtml, footerText) => { setPageSetup((p) => ({ ...p, footerHtml, footerText })); setDirty(true); }} />
              )}
            </div>
          </div>
        </div>

        {/* Full Page Setup & Metadata Panel */}
        {showLayout && (
          <aside className="no-print w-72 shrink-0 border-l border-slate-200 dark:border-line bg-white dark:bg-card p-4 overflow-y-auto space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-[#170F42] dark:text-ink">Page Setup &amp; Document Settings</h3>
              <button onClick={() => setShowLayout(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div className="text-[11px] text-slate-500 tabular-nums">
              {paperDim.widthMm.toFixed(1)} × {paperDim.heightMm.toFixed(1)} mm · {paperDim.widthIn} × {paperDim.heightIn} in
            </div>
            <Field label="View Mode">
              <select value={viewMode} onChange={(e) => setViewMode(e.target.value as 'print' | 'continuous')} className="input-cls">
                <option value="print">Print Layout</option>
                <option value="continuous">Continuous Web</option>
              </select>
            </Field>
            <Field label="Paper Size">
              <select value={pageSetup.paperSize} onChange={(e) => { setPageSetup((p) => ({ ...p, paperSize: e.target.value as PaperSizeId })); setDirty(true); }} className="input-cls">
                {PAPER_SIZE_LIST.map((ps) => (
                  <option key={ps.id} value={ps.id}>{ps.label}</option>
                ))}
              </select>
            </Field>
            <Field label="Orientation">
              <select value={pageSetup.orientation} onChange={(e) => { setPageSetup((p) => ({ ...p, orientation: e.target.value as 'portrait' | 'landscape' })); setDirty(true); }} className="input-cls">
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </Field>
            <Field label="Margin Preset">
              <select
                value={pageSetup.margins}
                onChange={(e) => {
                  const preset = e.target.value as MarginPresetId;
                  setPageSetup((p) => ({
                    ...p,
                    margins: preset,
                    customMarginsMm: preset === 'custom' ? { ...activeMarginsMm } : undefined,
                  }));
                  setDirty(true);
                }}
                className="input-cls"
              >
                {Object.entries(MARGIN_PRESETS_MM).map(([id, m]) => (
                  <option key={id} value={id}>{m.label}</option>
                ))}
                <option value="custom">Custom Margins (mm)</option>
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Top (mm)">
                <input type="number" min={5} max={80} value={Math.round(activeMarginsMm.top)} onChange={(e) => updateCustomMargin({ top: Number(e.target.value) || 25 })} className="input-cls tabular-nums" />
              </Field>
              <Field label="Bottom (mm)">
                <input type="number" min={5} max={80} value={Math.round(activeMarginsMm.bottom)} onChange={(e) => updateCustomMargin({ bottom: Number(e.target.value) || 25 })} className="input-cls tabular-nums" />
              </Field>
              <Field label="Left (mm)">
                <input type="number" min={5} max={80} value={Math.round(activeMarginsMm.left)} onChange={(e) => updateCustomMargin({ left: Number(e.target.value) || 25 })} className="input-cls tabular-nums" />
              </Field>
              <Field label="Right (mm)">
                <input type="number" min={5} max={80} value={Math.round(activeMarginsMm.right)} onChange={(e) => updateCustomMargin({ right: Number(e.target.value) || 25 })} className="input-cls tabular-nums" />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Columns">
                <select value={pageSetup.columns} onChange={(e) => { setPageSetup((p) => ({ ...p, columns: Number(e.target.value) as 1 | 2 | 3 })); setDirty(true); }} className="input-cls">
                  <option value={1}>1 Column</option>
                  <option value={2}>2 Columns</option>
                  <option value={3}>3 Columns</option>
                </select>
              </Field>
              <Field label="Ruler Units">
                <select value={rulerUnit} onChange={(e) => { setPageSetup((p) => ({ ...p, rulerUnit: e.target.value as 'cm' | 'in' })); setDirty(true); }} className="input-cls">
                  <option value="cm">Centimeters</option>
                  <option value="in">Inches</option>
                </select>
              </Field>
            </div>
            <div className="space-y-1">
              <span className="text-[11px] font-medium text-slate-500 dark:text-ink-soft">Page Background Color</span>
              <div className="flex flex-wrap items-center gap-1.5">
                {PAGE_BACKGROUND_PRESETS.map((bg) => (
                  <button
                    key={bg.color}
                    type="button"
                    title={bg.label}
                    onClick={() => { setPageSetup((p) => ({ ...p, pageBgColor: bg.color })); setDirty(true); }}
                    style={{ backgroundColor: bg.color }}
                    className={`w-6 h-6 rounded border ${
                      (pageSetup.pageBgColor || '#FFFFFF').toLowerCase() === bg.color.toLowerCase()
                        ? 'border-[#0B8CD0] ring-2 ring-[#0B8CD0]/30'
                        : 'border-slate-300 dark:border-line'
                    }`}
                  />
                ))}
                <input
                  type="color"
                  title="Custom page background color"
                  value={pageSetup.pageBgColor || '#FFFFFF'}
                  onChange={(e) => { setPageSetup((p) => ({ ...p, pageBgColor: e.target.value })); setDirty(true); }}
                  className="w-6 h-6 cursor-pointer rounded border border-slate-300"
                />
              </div>
            </div>
            <Field label="Header Text">
              <input value={pageSetup.headerText} onChange={(e) => { setPageSetup((p) => ({ ...p, headerText: e.target.value, headerHtml: undefined })); setDirty(true); }} className="input-cls" />
            </Field>
            <Field label="Footer Text">
              <input value={pageSetup.footerText} onChange={(e) => { setPageSetup((p) => ({ ...p, footerText: e.target.value, footerHtml: undefined })); setDirty(true); }} className="input-cls" />
            </Field>
            <Field label="Watermark">
              <input value={pageSetup.watermark} placeholder="e.g. DRAFT, CONFIDENTIAL" onChange={(e) => { setPageSetup((p) => ({ ...p, watermark: e.target.value })); setDirty(true); }} className="input-cls" />
            </Field>
            <label className="flex items-center gap-2 text-slate-700 dark:text-ink-soft">
              <input type="checkbox" checked={pageSetup.showPageNumbers} onChange={(e) => { setPageSetup((p) => ({ ...p, showPageNumbers: e.target.checked })); setDirty(true); }} />
              Show page numbering
            </label>
            <label className="flex items-center gap-2 text-slate-700 dark:text-ink-soft">
              <input type="checkbox" checked={pageSetup.differentFirstPageHeader} onChange={(e) => { setPageSetup((p) => ({ ...p, differentFirstPageHeader: e.target.checked })); setDirty(true); }} />
              Different first-page header
            </label>
            <label className="flex items-center gap-2 text-slate-700 dark:text-ink-soft">
              <input type="checkbox" checked={showRuler} onChange={(e) => { setPageSetup((p) => ({ ...p, showRuler: e.target.checked })); setDirty(true); }} />
              Show horizontal &amp; vertical rulers
            </label>
            <Field label={`Zoom (${zoom}%)`}>
              <input type="range" min={65} max={140} step={5} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="w-full" />
            </Field>
          </aside>
        )}

        {/* Writing Intelligence Panel (Local Rule-Based Engine) */}
        <WritingIntelligencePanel
          open={showWriting}
          title={title}
          text={livePlainText}
          prefs={writingPrefs}
          aiAssistEnabled={org.aiAssistEnabled}
          lastAutocorrect={lastAutocorrect}
          onClose={() => setShowWriting(false)}
          onPrefsChange={handleWritingPrefsChange}
          onApplyIssue={handleApplyWritingIssue}
          onApplyAllSafe={handleApplyAllSafeWritingFixes}
          onUndoAutocorrect={handleUndoAutocorrect}
          onToast={onToast}
        />

      </div>

      {/* Mail Merge Modal */}
      {showMailMerge && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="max-w-xl w-full bg-white dark:bg-card rounded-lg border border-slate-200 dark:border-line p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#170F42] dark:text-ink">Mail Merge &amp; Bulk Generation</h3>
              <button onClick={() => setShowMailMerge(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <p className="text-xs text-slate-600 dark:text-ink-soft">
              Use placeholders like <code className="font-mono">{'{{name}}'}</code>, <code className="font-mono">{'{{department}}'}</code>, or <code className="font-mono">{'{{reference}}'}</code> inside your document, then provide CSV recipient rows below.
            </p>
            <textarea
              rows={6}
              value={mergeCsv}
              onChange={(e) => setMergeCsv(e.target.value)}
              className="w-full font-mono text-xs rounded border border-slate-300 dark:border-line bg-white dark:bg-card p-2.5 text-[#170F42] dark:text-ink"
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowMailMerge(false)} className="px-3 py-1.5 text-xs rounded border border-slate-300 dark:border-line">Cancel</button>
              <button onClick={handleBatchMergeDownload} className="px-3 py-1.5 text-xs font-semibold rounded bg-[#0B8CD0] text-white">Generate Merged Packet</button>
            </div>
          </div>
        </div>
      )}

      {/* WordArt Modal */}
      {showWordArtModal && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white dark:bg-card rounded-lg border border-slate-200 dark:border-line p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#170F42] dark:text-ink">Insert WordArt Banner</h3>
              <button onClick={() => setShowWordArtModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <input value={wordArtText} onChange={(e) => setWordArtText(e.target.value)} className="w-full px-3 py-2 rounded border border-slate-300 dark:border-line bg-white dark:bg-card" />
            <div className="flex gap-2">
              {([['navy', 'Navy Banner'], ['cyan', 'Accent Blue'], ['outline', 'Warm Paper']] as const).map(([st, lbl]) => (
                <button key={st} onClick={() => setWordArtStyle(st)} className={`flex-1 py-1.5 rounded border font-medium ${wordArtStyle === st ? 'border-[#0B8CD0] bg-[#0B8CD0]/10 text-[#0B8CD0]' : 'border-slate-300 dark:border-line'}`}>{lbl}</button>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowWordArtModal(false)} className="px-3 py-1.5 rounded border border-slate-300 dark:border-line">Cancel</button>
              <button
                onClick={() => {
                  editor?.chain().focus().insertContent(buildWordArtHtml(wordArtText, wordArtStyle)).run();
                  setShowWordArtModal(false);
                  setDirty(true);
                }}
                className="px-3 py-1.5 rounded bg-[#0B8CD0] text-white font-semibold"
              >
                Insert
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Citation & Bibliography Modal */}
      {showCitationModal && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="max-w-lg w-full bg-white dark:bg-card rounded-lg border border-slate-200 dark:border-line p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#170F42] dark:text-ink">Insert Citation &amp; Bibliography</h3>
              <button onClick={() => setShowCitationModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select value={citStyle} onChange={(e) => setCitStyle(e.target.value as CitationStyle)} className="px-2 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card">
                {(['APA', 'MLA', 'Harvard', 'Chicago', 'IEEE'] as const).map((s) => <option key={s} value={s}>{s} Style</option>)}
              </select>
              <input value={citYear} onChange={(e) => setCitYear(e.target.value)} placeholder="Year (2026)" className="px-2 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card" />
            </div>
            <input value={citAuthor} onChange={(e) => setCitAuthor(e.target.value)} placeholder="Author / Organisation" className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card" />
            <input value={citTitle} onChange={(e) => setCitTitle(e.target.value)} placeholder="Document / Article Title" className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card" />
            <input value={citSource} onChange={(e) => setCitSource(e.target.value)} placeholder="Publisher / Journal / Ministry" className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card" />
            <input value={citUrl} onChange={(e) => setCitUrl(e.target.value)} placeholder="URL (optional)" className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card" />
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowCitationModal(false)} className="px-3 py-1.5 rounded border border-slate-300 dark:border-line">Cancel</button>
              <button onClick={handleInsertCitation} className="px-3 py-1.5 rounded bg-[#0B8CD0] text-white font-semibold">Insert Citation</button>
            </div>
          </div>
        </div>
      )}

      {/* Word Count Stats Modal */}
      {showWordCountModal && (() => {
        const stats = computeDocStats(livePlainText);
        return (
          <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
            <div className="max-w-sm w-full bg-white dark:bg-card rounded-lg border border-slate-200 dark:border-line p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#170F42] dark:text-ink">Document Statistics</h3>
                <button onClick={() => setShowWordCountModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 tabular-nums">
                {([
                  ['Words', stats.words.toLocaleString()],
                  ['Characters (with spaces)', stats.characters.toLocaleString()],
                  ['Characters (no spaces)', stats.charactersNoSpaces.toLocaleString()],
                  ['Paragraphs', stats.paragraphs.toLocaleString()],
                  ['Sentences', stats.sentences.toLocaleString()],
                  ['Estimated Reading Time', `${stats.readingTimeMin} min`],
                  ['Estimated Pages', String(stats.estimatedPages)],
                  ['Paper Size', `${pageSetup.paperSize} (${pageSetup.orientation})`],
                ] as const).map(([k, v]) => (
                  <div key={k} className="flex justify-between py-1.5">
                    <span className="text-slate-600 dark:text-ink-soft">{k}</span>
                    <span className="font-semibold text-[#170F42] dark:text-ink">{v}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Offline Thesaurus Modal */}
      {showThesaurusModal && (() => {
        const synonyms = lookupSynonyms(thesaurusQuery);
        return (
          <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
            <div className="max-w-md w-full bg-white dark:bg-card rounded-lg border border-slate-200 dark:border-line p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#170F42] dark:text-ink">Institutional Thesaurus</h3>
                <button onClick={() => setShowThesaurusModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
              </div>
              <input value={thesaurusQuery} onChange={(e) => setThesaurusQuery(e.target.value)} placeholder="Type a word (e.g. approve, review, report, policy)..." className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-line bg-white dark:bg-card" />
              <div className="flex flex-wrap gap-1.5">
                {synonyms.length ? synonyms.map((syn) => (
                  <button
                    key={syn}
                    onClick={() => { editor?.chain().focus().insertContent(syn).run(); setShowThesaurusModal(false); setDirty(true); }}
                    className="px-2.5 py-1 rounded border border-slate-300 dark:border-line hover:border-[#0B8CD0] hover:bg-[#0B8CD0]/10 font-medium"
                  >
                    {syn}
                  </button>
                )) : <p className="text-slate-500">No synonyms found for “{thesaurusQuery}”.</p>}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Compare Document Modal */}
      {showCompareModal && (
        <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
          <div className="max-w-2xl w-full bg-white dark:bg-card rounded-lg border border-slate-200 dark:border-line p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#170F42] dark:text-ink">Compare Against Reference Text</h3>
              <button onClick={() => setShowCompareModal(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <textarea
              rows={5}
              value={compareInputText}
              onChange={(e) => setCompareInputText(e.target.value)}
              placeholder="Paste an earlier draft or external version here to view a word-level diff against the current document..."
              className="w-full font-mono rounded border border-slate-300 dark:border-line bg-white dark:bg-card p-2.5"
            />
            {compareInputText && (
              <div className="max-h-52 overflow-y-auto p-3 rounded border border-slate-200 dark:border-line bg-white dark:bg-paper font-mono leading-relaxed">
                {diffWords(compareInputText.slice(0, 4000), livePlainText.slice(0, 4000)).map((p, i) => (
                  <span key={i} className={p.added ? 'bg-emerald-100 text-emerald-900' : p.removed ? 'bg-rose-100 text-rose-900 line-through' : ''}>
                    {p.value}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Bottom Status Bar */}
      <div className="no-print flex items-center justify-between gap-3 px-4 py-1 bg-white dark:bg-card border-t border-slate-200 dark:border-line text-[11px] text-slate-500 dark:text-ink-soft tabular-nums">
        <div className="flex items-center gap-3 overflow-x-auto whitespace-nowrap">
          <span>{paginated ? `Page ${currentPage} of ${paging.pages}` : `About ${estPages} page${estPages === 1 ? '' : 's'}`}</span>
          <span>Words: {wordCount.toLocaleString()}</span>
          <span>Chars: {charCount.toLocaleString()}</span>
          <button
            type="button"
            onClick={() => setRibbonTab('layout')}
            className="hover:text-[#0B8CD0] font-medium"
          >
            {pageSetup.paperSize} · {pageSetup.orientation === 'portrait' ? 'Portrait' : 'Landscape'} ({Math.round(paperDim.widthMm)}×{Math.round(paperDim.heightMm)} mm)
          </button>
          {pageSetup.restrictEditing && <span className="text-rose-600 font-semibold">Editing Locked</span>}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button type="button" onClick={() => setZoom((z) => Math.max(65, z - 10))} className="px-1 hover:text-[#0B8CD0]">−</button>
          <span className="font-mono">{zoom}%</span>
          <button type="button" onClick={() => setZoom((z) => Math.min(140, z + 10))} className="px-1 hover:text-[#0B8CD0]">+</button>
        </div>
      </div>

      <SaveAsModal
        open={showSaveAs}
        actor={actor}
        org={org}
        doc={{ ...doc, title }}
        liveBodyContent={buildPayload()}
        onClose={() => setShowSaveAs(false)}
        onCloned={(created) => onDocCreated(created, true)}
        onToast={onToast}
      />

      <OcrCaptureModal
        open={showOcrModal}
        mode="word"
        onClose={() => setShowOcrModal(false)}
        onToast={onToast}
        onInsertWordHtml={(html) => {
          editor.chain().focus().insertContent(sanitizeHtml(html)).run();
          setDirty(true);
          onToast('Inserted OCR text & tables into document.');
        }}
      />
    </div>
  );
}

function ToolbarBtn({
  onClick,
  icon,
  label,
  active,
}: {
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`p-1.5 rounded transition-colors ${
        active
          ? 'bg-[#0B8CD0]/15 text-[#0B8CD0] dark:text-[#05E1F7]'
          : 'hover:bg-slate-200/80 dark:hover:bg-line-soft'
      }`}
    >
      {icon}
    </button>
  );
}

function Divider() {
  return <span className="h-4 w-px bg-slate-300 dark:bg-line-soft mx-1" aria-hidden="true" />;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-[11px] font-medium text-slate-500 dark:text-ink-soft">{label}</span>
      <div className="[&_.input-cls]:w-full [&_.input-cls]:px-2 [&_.input-cls]:py-1.5 [&_.input-cls]:text-xs [&_.input-cls]:rounded [&_.input-cls]:border [&_.input-cls]:border-slate-300 dark:[&_.input-cls]:border-slate-700 [&_.input-cls]:bg-white dark:[&_.input-cls]:bg-[#170F42] [&_.input-cls]:text-[#170F42] dark:[&_.input-cls]:text-[#F4F1E8]">
        {children}
      </div>
    </label>
  );
}
