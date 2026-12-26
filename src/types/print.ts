export type PaperSize = 'A4' | 'A3' | 'B5' | 'Letter' | 'Legal';

export type PresentationRatio = '16:9' | '4:3';

export type PageLayoutMode = 'document' | 'presentation';

export type Orientation = 'portrait' | 'landscape';

export type DocumentTheme = 'github' | 'report' | 'minimal';

export type FooterFormat = 'slash' | 'dash' | 'pageOf';

export interface PrintMarginsMm {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface PrintSettings {
  layoutMode: PageLayoutMode;
  paperSize: PaperSize;
  presentationRatio: PresentationRatio;
  orientation: Orientation;
  margins: PrintMarginsMm;
  fontSize: number;
  lineHeight: number;
  showHeader: boolean;
  headerText: string;
  showFooter: boolean;
  footerFormat: FooterFormat;
  hrAsPageBreak: boolean;
}

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  layoutMode: 'document',
  paperSize: 'A4',
  presentationRatio: '16:9',
  orientation: 'portrait',
  margins: {
    top: 20,
    right: 20,
    bottom: 20,
    left: 20,
  },
  fontSize: 14,
  lineHeight: 1.7,
  showHeader: false,
  headerText: '{{title}}',
  showFooter: true,
  footerFormat: 'slash',
  hrAsPageBreak: false,
};

export const PAPER_DIMENSIONS_MM: Record<PaperSize, { width: number; height: number; label: string }> = {
  A4: { width: 210, height: 297, label: 'A4 (210 × 297 mm)' },
  B5: { width: 176, height: 250, label: 'B5 (176 × 250 mm)' },
  A3: { width: 297, height: 420, label: 'A3 (297 × 420 mm)' },
  Letter: { width: 215.9, height: 279.4, label: 'Letter (8.5 × 11 in)' },
  Legal: { width: 215.9, height: 355.6, label: 'Legal (8.5 × 14 in)' },
};

// Stored in portrait orientation (short × long) so landscape swaps to standard slide dimensions:
// 16:9 landscape = 338.67 × 190.5 mm (1280 × 720 px at 96 DPI)
// 4:3  landscape = 254.0  × 190.5 mm (960 × 720 px at 96 DPI)
export const PRESENTATION_DIMENSIONS_MM: Record<
  PresentationRatio,
  { width: number; height: number; label: string; labelEn: string }
> = {
  '16:9': { width: 190.5, height: 338.67, label: '16:9 (와이드)', labelEn: '16:9 (Widescreen)' },
  '4:3': { width: 190.5, height: 254, label: '4:3 (표준)', labelEn: '4:3 (Standard)' },
};

export const MM_TO_PX = 96 / 25.4;

export function getEffectivePageSizeMm(
  settings?: Partial<Pick<PrintSettings, 'layoutMode' | 'paperSize' | 'presentationRatio' | 'orientation'>>,
): { widthMm: number; heightMm: number } {
  const layoutMode = settings?.layoutMode ?? 'document';
  const orientation = settings?.orientation ?? 'portrait';

  const base =
    layoutMode === 'presentation'
      ? PRESENTATION_DIMENSIONS_MM[settings?.presentationRatio ?? '16:9']
      : PAPER_DIMENSIONS_MM[settings?.paperSize ?? 'A4'];

  const isLandscape = orientation === 'landscape';
  return {
    widthMm: isLandscape ? base.height : base.width,
    heightMm: isLandscape ? base.width : base.height,
  };
}

export function getEffectivePageSizePx(
  settings?: Partial<Pick<PrintSettings, 'layoutMode' | 'paperSize' | 'presentationRatio' | 'orientation'>>,
): { widthPx: number; heightPx: number } {
  const { widthMm, heightMm } = getEffectivePageSizeMm(settings);
  return {
    widthPx: Math.round(widthMm * MM_TO_PX),
    heightPx: Math.round(heightMm * MM_TO_PX),
  };
}

export interface PrintPayload {
  title: string;
  html: string;
  docTheme: DocumentTheme;
  settings: PrintSettings;
  includeCssPageHeaders: boolean;
}
