// Puts the OCR engine and English data on our own site, so nothing is fetched from outside and scans never leave the device.
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs';
mkdirSync('public/ocr', { recursive: true });
copyFileSync('node_modules/tesseract.js/dist/worker.min.js', 'public/ocr/worker.min.js');
for (const f of readdirSync('node_modules/tesseract.js-core')) {
  if (f.endsWith('lstm.wasm.js')) copyFileSync(`node_modules/tesseract.js-core/${f}`, `public/ocr/${f}`);
}
copyFileSync('node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'public/ocr/eng.traineddata.gz');
