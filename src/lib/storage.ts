import type { Lang, ThemeMode } from "./i18n";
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

export interface RecentPdfItem {
  path: string;
  name: string;
  openedAt: number;
  pageCount?: number;
}

export interface RecentProjectItem {
  id: string;
  path: string;
  name: string;
  pdfFileName?: string | null;
  openedAt: number;
  thumbnailDataUrl?: string | null;
}

const RECENT_KEY = "pdf-to-hwpx.recent-files";
const RECENT_PROJECTS_KEY = "pdf-to-hwpx.recent-projects";
const THEME_KEY = "pdf-to-hwpx.theme";
const LANG_KEY = "pdf-to-hwpx.lang";
const PAGE_SETTINGS_KEY = "pdf-to-hwpx.page-settings";
const VISION_SETTINGS_KEY = "pdf-to-hwpx.vision-settings";
const MAX_RECENT = 20;
const MAX_RECENT_PROJECTS = 50;

export type GeminiThinkingLevel = "minimal" | "low" | "medium" | "high" | "xhigh";
export type LocalParserEngine = "docling" | "marker" | "mineru";

export interface VisionSettings {
  engine: "apple_vision" | "gemini" | "ollama" | "local";
  localParser: LocalParserEngine;
  geminiApiKey: string;
  geminiModel: string;
  geminiThinkingLevel: GeminiThinkingLevel;
  ollamaUrl: string;
  ollamaModel: string;
}

export function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return true;
  const plat = `${navigator.platform || ""} ${navigator.userAgent || ""}`.toLowerCase();
  return plat.includes("mac") || plat.includes("darwin");
}

export function getDefaultVisionEngine(_isMac = isMacPlatform()): VisionSettings["engine"] {
  return "local";
}

export const DEFAULT_LOCAL_PARSER: LocalParserEngine = "docling";
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
export const DEFAULT_GEMINI_THINKING_LEVEL: GeminiThinkingLevel = "high";
export const DEFAULT_OLLAMA_URL = "http://localhost:11434";
export const DEFAULT_OLLAMA_MODEL = "gemma4:e4b";
const ALLOWED_LOCAL_PARSERS = new Set<LocalParserEngine>(["docling", "marker", "mineru"]);
const ALLOWED_GEMINI_MODELS = new Set([
  "gemini-4-helium",
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3.5-flash",
  "gemini-3.5-flash-lite",
]);
const ALLOWED_THINKING_LEVELS = new Set<GeminiThinkingLevel>([
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
]);

export function loadVisionSettings(isMac = isMacPlatform()): VisionSettings {
  const defaultEngine = getDefaultVisionEngine(isMac);
  try {
    const raw = localStorage.getItem(VISION_SETTINGS_KEY);
    if (!raw) {
      return {
        engine: defaultEngine,
        localParser: DEFAULT_LOCAL_PARSER,
        geminiApiKey: "",
        geminiModel: DEFAULT_GEMINI_MODEL,
        geminiThinkingLevel: DEFAULT_GEMINI_THINKING_LEVEL,
        ollamaUrl: DEFAULT_OLLAMA_URL,
        ollamaModel: DEFAULT_OLLAMA_MODEL,
      };
    }
    const parsed = JSON.parse(raw) as Partial<VisionSettings>;
    const engine: VisionSettings["engine"] = defaultEngine;
    const rawLocalParser =
      typeof parsed.localParser === "string"
        ? (parsed.localParser.trim().toLowerCase() as LocalParserEngine)
        : DEFAULT_LOCAL_PARSER;
    const localParser: LocalParserEngine = ALLOWED_LOCAL_PARSERS.has(rawLocalParser)
      ? rawLocalParser
      : DEFAULT_LOCAL_PARSER;
    const rawModel = typeof parsed.geminiModel === "string" ? parsed.geminiModel.trim() : "";
    const geminiModel = ALLOWED_GEMINI_MODELS.has(rawModel) ? rawModel : DEFAULT_GEMINI_MODEL;
    const rawThinking =
      typeof parsed.geminiThinkingLevel === "string"
        ? (parsed.geminiThinkingLevel.trim().toLowerCase() as GeminiThinkingLevel)
        : DEFAULT_GEMINI_THINKING_LEVEL;
    const geminiThinkingLevel = ALLOWED_THINKING_LEVELS.has(rawThinking)
      ? rawThinking
      : DEFAULT_GEMINI_THINKING_LEVEL;
    const ollamaUrl =
      typeof parsed.ollamaUrl === "string" && parsed.ollamaUrl.trim()
        ? parsed.ollamaUrl.trim()
        : DEFAULT_OLLAMA_URL;
    const ollamaModel =
      typeof parsed.ollamaModel === "string" && parsed.ollamaModel.trim()
        ? parsed.ollamaModel.trim()
        : DEFAULT_OLLAMA_MODEL;
    return {
      engine,
      localParser,
      geminiApiKey: typeof parsed.geminiApiKey === "string" ? parsed.geminiApiKey : "",
      geminiModel,
      geminiThinkingLevel,
      ollamaUrl,
      ollamaModel,
    };
  } catch {
    return {
      engine: defaultEngine,
      localParser: DEFAULT_LOCAL_PARSER,
      geminiApiKey: "",
      geminiModel: DEFAULT_GEMINI_MODEL,
      geminiThinkingLevel: DEFAULT_GEMINI_THINKING_LEVEL,
      ollamaUrl: DEFAULT_OLLAMA_URL,
      ollamaModel: DEFAULT_OLLAMA_MODEL,
    };
  }
}

export function saveVisionSettings(settings: VisionSettings): void {
  try {
    localStorage.setItem(VISION_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // ignore quota errors
  }
}

export function loadRecentFiles(): RecentPdfItem[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveRecentFiles(items: RecentPdfItem[]): void {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(items.slice(0, MAX_RECENT)));
  } catch {
    // ignore quota errors
  }
}

export function addRecentFile(item: RecentPdfItem): RecentPdfItem[] {
  const existing = loadRecentFiles().filter((x) => x.path !== item.path);
  const next = [item, ...existing].slice(0, MAX_RECENT);
  saveRecentFiles(next);
  return next;
}

export function removeRecentFile(path: string): RecentPdfItem[] {
  const next = loadRecentFiles().filter((x) => x.path !== path);
  saveRecentFiles(next);
  return next;
}

export function loadRecentProjects(): RecentProjectItem[] {
  try {
    const raw = localStorage.getItem(RECENT_PROJECTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveRecentProjects(items: RecentProjectItem[]): void {
  try {
    localStorage.setItem(
      RECENT_PROJECTS_KEY,
      JSON.stringify(items.slice(0, MAX_RECENT_PROJECTS)),
    );
  } catch {
    // If quota exceeded due to thumbnails, strip oldest thumbnails and retry
    try {
      const stripped = items.slice(0, MAX_RECENT_PROJECTS).map((item, idx) =>
        idx >= 12 ? { ...item, thumbnailDataUrl: null } : item,
      );
      localStorage.setItem(RECENT_PROJECTS_KEY, JSON.stringify(stripped));
    } catch {
      // ignore quota errors
    }
  }
}

export function addRecentProject(
  item: Omit<RecentProjectItem, "id"> & { id?: string },
): RecentProjectItem[] {
  const all = loadRecentProjects();
  const existing = all.find((x) => x.path === item.path);
  const entry: RecentProjectItem = {
    id: item.id || existing?.id || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    path: item.path,
    name: item.name,
    pdfFileName: item.pdfFileName ?? existing?.pdfFileName ?? null,
    openedAt: item.openedAt,
    thumbnailDataUrl: item.thumbnailDataUrl ?? existing?.thumbnailDataUrl ?? null,
  };
  const next = [entry, ...all.filter((x) => x.path !== item.path)].slice(0, MAX_RECENT_PROJECTS);
  saveRecentProjects(next);
  return next;
}

export function removeRecentProject(pathOrId: string): RecentProjectItem[] {
  const next = loadRecentProjects().filter((x) => x.path !== pathOrId && x.id !== pathOrId);
  saveRecentProjects(next);
  return next;
}

export function loadThemeMode(): ThemeMode {
  try {
    const raw = localStorage.getItem(THEME_KEY);
    if (raw === "light" || raw === "dark" || raw === "system") return raw;
  } catch {
    // ignore
  }
  return "system";
}

export function saveThemeMode(mode: ThemeMode): void {
  try {
    localStorage.setItem(THEME_KEY, mode);
  } catch {
    // ignore
  }
}

export function loadLang(): Lang {
  try {
    const raw = localStorage.getItem(LANG_KEY);
    if (raw === "ko" || raw === "en") return raw;
  } catch {
    // ignore
  }
  return "ko";
}

export function saveLang(lang: Lang): void {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    // ignore
  }
}

export function loadPageSettings(): PrintSettings {
  try {
    const raw = localStorage.getItem(PAGE_SETTINGS_KEY);
    if (!raw) return DEFAULT_PRINT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<PrintSettings>;
    const layoutMode: PageLayoutMode =
      parsed.layoutMode === "presentation" ? "presentation" : "document";
    const paperSize: PaperSize =
      parsed.paperSize && parsed.paperSize in PAPER_DIMENSIONS_MM
        ? parsed.paperSize
        : DEFAULT_PRINT_SETTINGS.paperSize;
    const presentationRatio: PresentationRatio =
      parsed.presentationRatio && parsed.presentationRatio in PRESENTATION_DIMENSIONS_MM
        ? parsed.presentationRatio
        : DEFAULT_PRINT_SETTINGS.presentationRatio;
    const orientation: Orientation =
      parsed.orientation === "landscape" ? "landscape" : "portrait";
    return {
      ...DEFAULT_PRINT_SETTINGS,
      layoutMode,
      paperSize,
      presentationRatio,
      orientation,
    };
  } catch {
    return DEFAULT_PRINT_SETTINGS;
  }
}

export function savePageSettings(settings: PrintSettings): void {
  try {
    localStorage.setItem(
      PAGE_SETTINGS_KEY,
      JSON.stringify({
        layoutMode: settings.layoutMode,
        paperSize: settings.paperSize,
        presentationRatio: settings.presentationRatio,
        orientation: settings.orientation,
      }),
    );
  } catch {
    // ignore
  }
}
