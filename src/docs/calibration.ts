/* A one-page print check sheet. Print it at "Actual size" (100%, no "fit to page") and measure it with a ruler:
   if the rulers and the square are not the stated length, the printer or the print dialog is scaling the page. */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export const MM = 72 / 25.4;
export const CALIBRATION = { A4: { w: 595.28, h: 841.89 }, A5: { w: 419.53, h: 595.28 } } as const;
export const CALIBRATION_RULER_MM = 100;

export async function renderCalibration(paper: 'A4' | 'A5', org = ''): Promise<Uint8Array> {
  const pdf = await PDFDocument.create(); const { w, h } = CALIBRATION[paper];
  const page = pdf.addPage([w, h]); const font = await pdf.embedFont(StandardFonts.Helvetica); const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.1, 0.1, 0.21), soft = rgb(0.4, 0.4, 0.48), navy = rgb(0.043, 0.165, 0.357);
  const t = (s: string, x: number, y: number, size = 9, f = font, color = ink) => page.drawText(s, { x, y, size, font: f, color });
  const m10 = 10 * MM;
  page.drawRectangle({ x: m10, y: m10, width: w - 2 * m10, height: h - 2 * m10, borderColor: navy, borderWidth: 0.8 });          // 10 mm margin frame
  t('CORTEXA print check sheet', 20 * MM, h - 22 * MM, 15, bold, navy);
  t(`${paper}${org ? '  |  ' + org : ''}`, 20 * MM, h - 29 * MM, 9, font, soft);
  const lines = ['1. Print this page at Actual size (100%). Turn off "Fit to page" and "Shrink to fit".', '2. Choose the paper size ' + paper + ' and the matching tray.', '3. Measure the ruler below. It should be exactly 100 mm.', '4. The square should measure 50 mm by 50 mm. The frame sits 10 mm from every edge.', '5. If a line of the frame is cut off, your printer cannot print that close to the edge. Keep text inside the frame.'];
  lines.forEach((l, i) => t(l, 20 * MM, h - (40 + i * 6) * MM, 8.6));
  // 100 mm ruler with millimetre ticks
  const rx = 20 * MM, ry = h - 85 * MM; page.drawLine({ start: { x: rx, y: ry }, end: { x: rx + CALIBRATION_RULER_MM * MM, y: ry }, thickness: 0.8, color: ink });
  for (let i = 0; i <= CALIBRATION_RULER_MM; i++) { const len = i % 10 === 0 ? 5 * MM : i % 5 === 0 ? 3.5 * MM : 2 * MM; page.drawLine({ start: { x: rx + i * MM, y: ry }, end: { x: rx + i * MM, y: ry - len }, thickness: 0.5, color: ink }); if (i % 10 === 0) t(String(i / 10), rx + i * MM - 2, ry - 8 * MM, 7); }
  t('centimetres', rx + CALIBRATION_RULER_MM * MM + 3 * MM, ry - 1, 7, font, soft);
  // 50 mm square with a cross
  const sx = 20 * MM, sy = ry - 25 * MM - 50 * MM; page.drawRectangle({ x: sx, y: sy, width: 50 * MM, height: 50 * MM, borderColor: ink, borderWidth: 0.8 });
  page.drawLine({ start: { x: sx, y: sy + 25 * MM }, end: { x: sx + 50 * MM, y: sy + 25 * MM }, thickness: 0.3, color: soft }); page.drawLine({ start: { x: sx + 25 * MM, y: sy }, end: { x: sx + 25 * MM, y: sy + 50 * MM }, thickness: 0.3, color: soft });
  t('50 mm', sx + 18 * MM, sy - 5 * MM, 8, font, soft);
  // a text-size sample: body text should look this size
  t('Text sample: 10 pt body text, the size used on A4 documents.', 20 * MM, sy - 16 * MM, 10);
  t('Small print sample: 7 pt, the size used for labels and footers.', 20 * MM, sy - 22 * MM, 7);
  t(`Printed from CORTEXA Office. Record the result: scale correct  [ ]   margins correct  [ ]   checked by ______________   date ____________`, 20 * MM, 16 * MM, 7, font, soft);
  return pdf.save();
}
