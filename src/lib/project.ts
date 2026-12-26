import {
  DEFAULT_PRINT_SETTINGS,
  PAPER_DIMENSIONS_MM,
  PRESENTATION_DIMENSIONS_MM,
  type Orientation,
  type PageLayoutMode,
  type PaperSize,
  type PresentationRatio,
  type PrintSettings,
} from "../types/print";
import { extractMarkdownImageSources } from "./hwpx";

export const PROJECT_EXTENSION = "hdproj";
export const PROJECT_FORMAT_VERSION = 1;

export interface HdProjectFile {
  version: number;
  name: string;
  createdAt: string;
  updatedAt: string;
  pdfPath: string | null;
  pdfFileName: string | null;
  pagesRange: string;
  pageAsImageMode: boolean;
  pageSettings: PrintSettings;
  markdown: string;
  savedHwpxPath: string | null;
  thumbnailDataUrl?: string | null;
  /** Map of markdown image src -> data URI so embedded/captured assets survive app restarts */
  assets?: Record<string, string>;
}

export function deriveProjectNameFromPdf(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, "").trim();
  return base || "새 프로젝트";
}

export function sanitizePageSettings(raw: Partial<PrintSettings> | undefined | null): PrintSettings {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_PRINT_SETTINGS };
  const layoutMode: PageLayoutMode =
    raw.layoutMode === "presentation" ? "presentation" : "document";
  const paperSize: PaperSize =
    raw.paperSize && raw.paperSize in PAPER_DIMENSIONS_MM
      ? raw.paperSize
      : DEFAULT_PRINT_SETTINGS.paperSize;
  const presentationRatio: PresentationRatio =
    raw.presentationRatio && raw.presentationRatio in PRESENTATION_DIMENSIONS_MM
      ? raw.presentationRatio
      : DEFAULT_PRINT_SETTINGS.presentationRatio;
  const orientation: Orientation = raw.orientation === "landscape" ? "landscape" : "portrait";

  return {
    ...DEFAULT_PRINT_SETTINGS,
    ...raw,
    layoutMode,
    paperSize,
    presentationRatio,
    orientation,
    margins: {
      ...DEFAULT_PRINT_SETTINGS.margins,
      ...(raw.margins ?? {}),
    },
  };
}

export function serializeProjectFile(project: HdProjectFile): string {
  const normalized: HdProjectFile = {
    ...project,
    version: PROJECT_FORMAT_VERSION,
    updatedAt: project.updatedAt || new Date().toISOString(),
  };
  return JSON.stringify(normalized, null, 2);
}

export function parseProjectFile(rawJson: string): HdProjectFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error("유효한 .hdproj 프로젝트 파일이 아닙니다.");
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("프로젝트 파일 형식이 올바르지 않습니다.");
  }

  const obj = parsed as Partial<HdProjectFile>;
  const version = typeof obj.version === "number" ? obj.version : 1;
  if (version > PROJECT_FORMAT_VERSION) {
    throw new Error(`지원하지 않는 프로젝트 버전입니다 (v${version}).`);
  }

  return {
    version,
    name: typeof obj.name === "string" && obj.name.trim() ? obj.name.trim() : "프로젝트",
    createdAt: typeof obj.createdAt === "string" ? obj.createdAt : new Date().toISOString(),
    updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : new Date().toISOString(),
    pdfPath: typeof obj.pdfPath === "string" && obj.pdfPath.trim() ? obj.pdfPath : null,
    pdfFileName: typeof obj.pdfFileName === "string" && obj.pdfFileName.trim() ? obj.pdfFileName : null,
    pagesRange: typeof obj.pagesRange === "string" ? obj.pagesRange : "",
    pageAsImageMode: Boolean(obj.pageAsImageMode),
    pageSettings: sanitizePageSettings(obj.pageSettings),
    markdown: typeof obj.markdown === "string" ? obj.markdown : "",
    savedHwpxPath: typeof obj.savedHwpxPath === "string" ? obj.savedHwpxPath : null,
    thumbnailDataUrl: typeof obj.thumbnailDataUrl === "string" ? obj.thumbnailDataUrl : null,
    assets:
      obj.assets && typeof obj.assets === "object"
        ? Object.fromEntries(
            Object.entries(obj.assets).filter(
              ([k, v]) => typeof k === "string" && typeof v === "string" && v.startsWith("data:"),
            ),
          )
        : undefined,
  };
}

/**
 * Generates a compact JPEG thumbnail data URL from a rendered PDF page <img> element.
 */
export function capturePageThumbnail(img: HTMLImageElement | null | undefined): string | null {
  if (!img || !img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) return null;
  try {
    const maxSide = 260;
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL("image/jpeg", 0.78);
  } catch {
    return null;
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(new Error("Failed to encode asset"));
    reader.readAsDataURL(blob);
  });
}

/**
 * Collects relative/local-engine image assets referenced by markdown into data URIs
 * so a saved .hdproj file can restore all images cleanly on later reopen.
 */
export async function collectProjectAssets(
  markdown: string,
  assetBaseUrl: string | null,
  existingAssets?: Record<string, string> | null,
): Promise<Record<string, string>> {
  const sources = extractMarkdownImageSources(markdown);
  const result: Record<string, string> = {};
  if (sources.length === 0) return result;

  const base = assetBaseUrl ? assetBaseUrl.replace(/\/$/, "") : null;

  await Promise.all(
    sources.map(async (src) => {
      if (/^data:/i.test(src)) return;
      const existing = existingAssets?.[src] ?? existingAssets?.[src.replace(/^\.?\//, "")];
      if (existing) {
        result[src] = existing;
        return;
      }

      let fetchUrl = src;
      if (!/^(?:https?:|blob:)/i.test(src)) {
        if (!base) return;
        const clean = src.replace(/^\.?\//, "").replace(/^assets\//, "");
        fetchUrl = `${base}/${clean}`;
      }

      try {
        const res = await fetch(fetchUrl);
        if (!res.ok) return;
        const blob = await res.blob();
        const dataUrl = await blobToDataUrl(blob);
        if (dataUrl) {
          result[src] = dataUrl;
        }
      } catch {
        // non-fatal: skip unreachable image
      }
    }),
  );

  return result;
}
