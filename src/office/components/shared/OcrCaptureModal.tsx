import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Crop,
  FileSpreadsheet,
  FileText,
  Loader2,
  RotateCw,
  ScanText,
  Upload,
  X,
} from 'lucide-react';
import {
  AdvancedOcrResult,
  loadImageToCanvas,
  OCR_LANGUAGES,
  OCR_PRESETS,
  OcrLanguage,
  OcrPreset,
  OcrPsmMode,
  ocrFinanceToWorkbook,
  ocrResultsToWordHtml,
  preprocessImageCanvas,
  runAdvancedOcr,
} from '../../lib/ocrEngine';
import type { WorkbookPayload } from '../../types/office';

interface OcrCaptureModalProps {
  open: boolean;
  mode: 'word' | 'sheet' | 'finance' | 'secretary' | 'general';
  title?: string;
  onClose: () => void;
  onInsertWordHtml?: (html: string, result: AdvancedOcrResult) => void;
  onInsertSheetWorkbook?: (workbook: WorkbookPayload, result: AdvancedOcrResult) => void;
  onResult?: (result: AdvancedOcrResult, sourceDataUrl: string) => void;
  onToast?: (msg: string) => void;
}

export function OcrCaptureModal({
  open,
  mode,
  title,
  onClose,
  onInsertWordHtml,
  onInsertSheetWorkbook,
  onResult,
  onToast,
}: OcrCaptureModalProps) {
  const [sourceCanvas, setSourceCanvas] = useState<HTMLCanvasElement | null>(null);
  const [sourceName, setSourceName] = useState('');
  const [preset, setPreset] = useState<OcrPreset>(mode === 'sheet' || mode === 'finance' ? 'receipt' : 'auto');
  const [language, setLanguage] = useState<OcrLanguage>('eng');
  const [psm, setPsm] = useState<OcrPsmMode>(mode === 'sheet' || mode === 'finance' ? 'receipt' : 'auto');
  const [rotation, setRotation] = useState(0);
  const [autoCrop, setAutoCrop] = useState(false);
  const [progress, setProgress] = useState<{ pct: number; stage: string } | null>(null);
  const [result, setResult] = useState<AdvancedOcrResult | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');

  const fileRef = useRef<HTMLInputElement>(null);
  const camInputRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
      setProgress(null);
    }
    return () => stopCamera();
  }, [open]);

  // Re-render live preprocessed preview whenever options change
  useEffect(() => {
    if (!sourceCanvas || !previewRef.current) return;
    const processed = preprocessImageCanvas(sourceCanvas, {
      preset,
      rotation,
      autoCrop,
      upscale: false,
    });
    const dest = previewRef.current;
    dest.width = processed.width;
    dest.height = processed.height;
    dest.getContext('2d')?.drawImage(processed, 0, 0);
  }, [sourceCanvas, preset, rotation, autoCrop]);

  if (!open) return null;

  const handleFile = async (file: File) => {
    try {
      stopCamera();
      const canvas = await loadImageToCanvas(file);
      setSourceCanvas(canvas);
      setSourceName(file.name);
      setRotation(0);
      setResult(null);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : 'Unable to load image.');
    }
  };

  const handleStartCamera = async () => {
    setCameraError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch {
      setCameraError('Live camera access unavailable here — use "Take Photo / Upload" below.');
      camInputRef.current?.click();
    }
  };

  const handleSnap = () => {
    const v = videoRef.current;
    if (!v) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth || 1280;
    c.height = v.videoHeight || 720;
    c.getContext('2d')?.drawImage(v, 0, 0, c.width, c.height);
    setSourceCanvas(c);
    setSourceName(`scan-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.png`);
    setRotation(0);
    setResult(null);
    stopCamera();
  };

  const handleRunOcr = async () => {
    if (!sourceCanvas) return;
    setProgress({ pct: 2, stage: 'Preparing image…' });
    try {
      const res = await runAdvancedOcr(sourceCanvas, {
        language,
        psm,
        preprocess: { preset, rotation, autoCrop, upscale: true },
        onProgress: (pct, stage) => setProgress({ pct, stage }),
      });
      setResult(res);
      setProgress(null);
      onToast?.(`OCR extracted ${res.wordCount} words (${res.confidence}% confidence).`);
    } catch (err) {
      setProgress(null);
      onToast?.(`OCR failed: ${err instanceof Error ? err.message : 'Ensure language model is cached if offline.'}`);
    }
  };

  const handleApplyPrimary = () => {
    if (!result) return;
    const dataUrl = sourceCanvas ? sourceCanvas.toDataURL('image/jpeg', 0.88) : '';
    if (mode === 'word' && onInsertWordHtml) {
      onInsertWordHtml(ocrResultsToWordHtml([result], sourceName || 'Scanned Picture Extract'), result);
    } else if ((mode === 'sheet' || mode === 'finance') && onInsertSheetWorkbook) {
      const wb = ocrFinanceToWorkbook(result.financial, result.tables, sourceName || 'Scanned Financial Record');
      onInsertSheetWorkbook(wb, result);
    }
    onResult?.(result, dataUrl);
    onClose();
  };

  const modalHeading =
    title ||
    (mode === 'word'
      ? 'Picture to Word (Advanced OCR)'
      : mode === 'finance'
        ? 'Scan Receipt / Invoice to Finance Sheet'
        : mode === 'sheet'
          ? 'Image / Table to Sheet (OCR)'
          : mode === 'secretary'
            ? 'Scan Incoming Letter (OCR)'
            : 'CORTEXA Advanced OCR Capture');

  const primaryLabel =
    mode === 'word'
      ? 'Insert into Word'
      : mode === 'finance'
        ? 'Create Finance Workbook'
        : mode === 'sheet'
          ? 'Import into Sheet'
          : mode === 'secretary'
            ? 'Log Letter & Draft Reply'
            : 'Use Extracted Result';

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4">
      <div className="max-w-5xl w-full max-h-[90vh] bg-white dark:bg-[#120C34] rounded-xl border border-slate-200 dark:border-slate-700 flex flex-col overflow-hidden text-xs">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-[#FAF9F5] dark:bg-[#170F42]">
          <div className="flex items-center gap-2">
            <ScanText className="w-4 h-4 text-[#0B8CD0]" />
            <h3 className="text-sm font-semibold text-[#170F42] dark:text-[#F4F1E8]">{modalHeading}</h3>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-slate-200 dark:hover:bg-slate-700">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Capture & Enhanced Preview */}
          <div className="lg:col-span-6 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleFile(f);
                }}
              />
              <input
                ref={camInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void handleFile(f);
                }}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#170F42] text-[#F4F1E8] font-semibold"
              >
                <Upload className="w-3.5 h-3.5" /> Upload Image / Scan
              </button>
              <button
                type="button"
                onClick={() => (cameraActive ? stopCamera() : void handleStartCamera())}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-slate-300 dark:border-slate-700 font-medium hover:border-[#0B8CD0]"
              >
                <Camera className="w-3.5 h-3.5" /> {cameraActive ? 'Stop Camera' : 'Use Scanner Camera'}
              </button>
            </div>

            {cameraError && (
              <p className="text-[11px] text-amber-700 dark:text-amber-300">{cameraError}</p>
            )}

            <div className="relative rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-[#0B081F] min-h-[280px] max-h-[380px] flex items-center justify-center overflow-hidden">
              {cameraActive ? (
                <div className="relative w-full h-full flex flex-col items-center justify-center">
                  <video ref={videoRef} playsInline muted className="max-h-[340px] w-full object-contain" />
                  <button
                    type="button"
                    onClick={handleSnap}
                    className="absolute bottom-3 px-4 py-1.5 rounded-md bg-[#0B8CD0] text-white font-semibold shadow-md"
                  >
                    Capture Page
                  </button>
                </div>
              ) : sourceCanvas ? (
                <canvas ref={previewRef} className="max-h-[360px] max-w-full object-contain" />
              ) : (
                <div className="p-8 text-center text-slate-500 space-y-2">
                  <ScanText className="w-8 h-8 mx-auto text-slate-400" />
                  <p>Upload a photo, receipt, invoice, or scanned letter — or capture directly with your device camera.</p>
                </div>
              )}
            </div>

            {/* Preprocessing Controls */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <label className="space-y-1">
                <span className="text-[10px] font-semibold uppercase text-slate-500">Enhancement</span>
                <select
                  value={preset}
                  onChange={(e) => setPreset(e.target.value as OcrPreset)}
                  className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#170F42]"
                >
                  {OCR_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-semibold uppercase text-slate-500">Language</span>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as OcrLanguage)}
                  className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#170F42]"
                >
                  {OCR_LANGUAGES.map((l) => (
                    <option key={l.id} value={l.id}>{l.label}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[10px] font-semibold uppercase text-slate-500">Layout Mode</span>
                <select
                  value={psm}
                  onChange={(e) => setPsm(e.target.value as OcrPsmMode)}
                  className="w-full px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#170F42]"
                >
                  <option value="auto">Auto Page</option>
                  <option value="receipt">Receipt / Table</option>
                  <option value="single_block">Single Block</option>
                  <option value="single_column">Single Column</option>
                  <option value="sparse_text">Sparse Text</option>
                </select>
              </label>
              <div className="flex items-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                  title="Rotate 90°"
                  className="flex-1 inline-flex items-center justify-center gap-1 py-1.5 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <RotateCw className="w-3.5 h-3.5" /> {rotation}°
                </button>
                <button
                  type="button"
                  onClick={() => setAutoCrop((v) => !v)}
                  title="Auto-crop whitespace margins"
                  className={`p-1.5 rounded border ${autoCrop ? 'border-[#0B8CD0] bg-[#0B8CD0]/15 text-[#0B8CD0]' : 'border-slate-300 dark:border-slate-700'}`}
                >
                  <Crop className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleRunOcr()}
              disabled={!sourceCanvas || progress !== null}
              className="w-full py-2.5 rounded-md bg-[#0B8CD0] text-white font-semibold hover:bg-[#0977b3] disabled:opacity-50 inline-flex items-center justify-center gap-2"
            >
              {progress ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" /> {progress.stage} ({progress.pct}%)
                </>
              ) : (
                <>
                  <ScanText className="w-4 h-4" /> Read the text
                </>
              )}
            </button>
          </div>

          {/* Right: Extracted Results & Smart Structure */}
          <div className="lg:col-span-6 flex flex-col gap-3">
            {result ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200">
                  <span className="inline-flex items-center gap-1.5 font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Confidence: {result.confidence}% · {result.wordCount} words
                  </span>
                  <span className="font-mono text-[11px]">{(result.durationMs / 1000).toFixed(1)}s · {result.language.toUpperCase()}</span>
                </div>

                {result.financial.isLikelyFinancial && (result.financial.total > 0 || result.financial.items.length > 0) && (
                  <div className="p-3 rounded-md border border-[#0B8CD0]/30 bg-[#0B8CD0]/5 space-y-1">
                    <div className="font-semibold text-[#170F42] dark:text-[#F4F1E8] flex items-center gap-1.5">
                      <FileSpreadsheet className="w-3.5 h-3.5 text-[#0B8CD0]" />
                      Detected {result.financial.documentType.toUpperCase()}: {result.financial.vendor}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                      Date: {result.financial.date} · Ref: {result.financial.referenceNumber || 'N/A'} · Items: {result.financial.items.length} · Total: {result.financial.currencySymbol}{result.financial.total.toFixed(2)}
                    </div>
                  </div>
                )}

                {result.tables.length > 0 && (
                  <div className="text-[11px] text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-[#0B8CD0]" />
                    Detected {result.tables.length} structured table block(s) — preserved automatically on export.
                  </div>
                )}

                <label className="flex-1 flex flex-col gap-1 min-h-[200px]">
                  <span className="text-[10px] font-semibold uppercase text-slate-500">Editable Extracted Text</span>
                  <textarea
                    value={result.cleanedText}
                    onChange={(e) => setResult({ ...result, cleanedText: e.target.value })}
                    className="flex-1 w-full p-3 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#170F42] font-mono text-[11px] leading-relaxed min-h-[220px]"
                  />
                </label>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3.5 py-2 rounded-md border border-slate-300 dark:border-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleApplyPrimary}
                    className="px-4 py-2 rounded-md bg-[#170F42] text-[#F4F1E8] font-semibold"
                  >
                    {primaryLabel}
                  </button>
                </div>
              </>
            ) : (
              <div className="flex-1 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center p-8 text-center text-slate-500">
                <div className="space-y-1.5 max-w-xs">
                  <p className="font-medium text-[#170F42] dark:text-[#F4F1E8]">Extracted text &amp; tables appear here</p>
                  <p className="text-[11px]">
                    Runs locally in your browser using Tesseract OCR with Otsu thresholding, sharpening, and receipt/letter parsing — works both online and offline once language data is cached.
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
