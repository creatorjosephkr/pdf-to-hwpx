import {
  PAPER_DIMENSIONS_MM,
  type Orientation,
  type PageLayoutMode,
  type PaperSize,
  type PresentationRatio,
} from "../types/print";

const PT_TO_MM = 25.4 / 72;

export interface DetectedPageLayout {
  layoutMode: PageLayoutMode;
  paperSize: PaperSize;
  presentationRatio: PresentationRatio;
  orientation: Orientation;
  sourceWidthMm: number;
  sourceHeightMm: number;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Detects dominant page orientation, document vs presentation mode,
 * and closest paper size or slide aspect ratio from PDF preflight page_sizes_pt.
 */
export function detectPageLayoutFromPdf(
  pageSizesPt: [number, number][] | undefined | null,
): DetectedPageLayout | null {
  if (!pageSizesPt || pageSizesPt.length === 0) return null;

  const valid = pageSizesPt.filter(
    ([w, h]) => Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0,
  );
  if (valid.length === 0) return null;

  let landscapeCount = 0;
  let portraitCount = 0;
  for (const [w, h] of valid) {
    if (w > h + 1) landscapeCount += 1;
    else portraitCount += 1;
  }

  const firstIsLandscape = valid[0][0] > valid[0][1] + 1;
  const orientation: Orientation =
    landscapeCount > portraitCount
      ? "landscape"
      : portraitCount > landscapeCount
        ? "portrait"
        : firstIsLandscape
          ? "landscape"
          : "portrait";

  // Use pages matching the dominant orientation to estimate representative dimensions
  const matching = valid.filter(([w, h]) =>
    orientation === "landscape" ? w > h + 1 : w <= h + 1,
  );
  const sample = matching.length > 0 ? matching : valid;

  const widthMm = median(sample.map(([w]) => w * PT_TO_MM));
  const heightMm = median(sample.map(([, h]) => h * PT_TO_MM));
  const shortMm = Math.min(widthMm, heightMm);
  const longMm = Math.max(widthMm, heightMm);
  const ratio = shortMm > 0 ? longMm / shortMm : 1.414;

  // 1) Check 16:9 presentation aspect ratio (1.778 ± 0.08)
  if (Math.abs(ratio - 16 / 9) <= 0.08) {
    return {
      layoutMode: "presentation",
      paperSize: "A4",
      presentationRatio: "16:9",
      orientation,
      sourceWidthMm: Math.round(widthMm * 10) / 10,
      sourceHeightMm: Math.round(heightMm * 10) / 10,
    };
  }

  // 2) Check standard document paper sizes within ±10mm tolerance
  const paperEntries = Object.entries(PAPER_DIMENSIONS_MM) as Array<
    [PaperSize, { width: number; height: number }]
  >;
  let bestPaper: PaperSize | null = null;
  let bestDelta = Infinity;
  for (const [size, dim] of paperEntries) {
    const delta = Math.max(Math.abs(shortMm - dim.width), Math.abs(longMm - dim.height));
    if (delta <= 10 && delta < bestDelta) {
      bestDelta = delta;
      bestPaper = size;
    }
  }
  if (bestPaper) {
    return {
      layoutMode: "document",
      paperSize: bestPaper,
      presentationRatio: "16:9",
      orientation,
      sourceWidthMm: Math.round(widthMm * 10) / 10,
      sourceHeightMm: Math.round(heightMm * 10) / 10,
    };
  }

  // 3) Check 4:3 presentation aspect ratio (1.333 ± 0.05)
  if (Math.abs(ratio - 4 / 3) <= 0.05) {
    return {
      layoutMode: "presentation",
      paperSize: "A4",
      presentationRatio: "4:3",
      orientation,
      sourceWidthMm: Math.round(widthMm * 10) / 10,
      sourceHeightMm: Math.round(heightMm * 10) / 10,
    };
  }

  // 4) Fallback: A4 document with detected orientation
  return {
    layoutMode: "document",
    paperSize: "A4",
    presentationRatio: "16:9",
    orientation,
    sourceWidthMm: Math.round(widthMm * 10) / 10,
    sourceHeightMm: Math.round(heightMm * 10) / 10,
  };
}
