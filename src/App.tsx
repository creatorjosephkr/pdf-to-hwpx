import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crop,
  Download,
  FileCode2,
  FileText,
  FolderKanban,
  FolderOpen,
  Globe,
  Images,
  Loader2,
  Monitor,
  Moon,
  MousePointerClick,
  MoveHorizontal,
  MoveVertical,
  PanelLeftClose,
  PanelLeftOpen,
  Power,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Sun,
  Table,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import {
  engineApi,
  getAppMeta,
  getEngineBaseUrl,
  getSidecarStatus,
  isTauriRuntime,
  pickOutputFolder,
  pickPdfFile,
  pickProjectFile,
  quitApplication,
  readTextFileAtPath,
  restartSidecar,
  revealFileInFolder,
  saveBinaryFileDialog,
  saveTextFileDialog,
  writeBinaryFileAtPath,
  writeTextFileAtPath,
  type PageObjectItem,
} from "./api/client";
import { buildHwpxArchive } from "./lib/hwpx";
import { collectHwpxImages } from "./lib/hwpxImages";
import { getMessages, type Lang, type ThemeMode } from "./lib/i18n";
import {
  capturePageThumbnail,
  collectProjectAssets,
  deriveProjectNameFromPdf,
  parseProjectFile,
  PROJECT_EXTENSION,
  PROJECT_FORMAT_VERSION,
  serializeProjectFile,
} from "./lib/project";
import {
  addRecentFile,
  addRecentProject,
  isMacPlatform,
  loadLang,
  loadPageSettings,
  loadRecentFiles,
  loadRecentProjects,
  loadThemeMode,
  loadVisionSettings,
  removeRecentFile,
  removeRecentProject,
  saveLang,
  savePageSettings,
  saveRecentFiles,
  saveRecentProjects,
  saveThemeMode,
  saveVisionSettings,
  type RecentPdfItem,
  type RecentProjectItem,
  type VisionSettings,
} from "./lib/storage";
import { detectPageLayoutFromPdf, type DetectedPageLayout } from "./lib/pageLayout";
import { type PrintSettings } from "./types/print";
import type { JobStatusResponse, SessionResponse, SidecarStatus, UpdateCheckResponse } from "./types/engine";
import {
  MarkdownEditor,
  type MarkdownEditorHandle,
  type MarkdownLineClickInfo,
} from "./components/MarkdownEditor";
import { EditorToolbar, type ToolbarAction } from "./components/EditorToolbar";
import { MarkdownPreview } from "./components/MarkdownPreview";
import { SponsorIcon, SponsorModal } from "./components/SponsorModal";
import { UpdateModal } from "./components/UpdateModal";
import { ShortcutsModal } from "./components/ShortcutsModal";
import { PrivacyPolicyModal } from "./components/PrivacyPolicyModal";
import { EngineStartupModal } from "./components/EngineStartupModal";
import { WelcomeInfographic } from "./components/WelcomeInfographic";
import { PdfLoadingModal } from "./components/PdfLoadingModal";
import { ConvertDoneModal } from "./components/ConvertDoneModal";
import { ConvertingModal } from "./components/ConvertingModal";
import { CaptureEditModal } from "./components/CaptureEditModal";
import { TableEditorModal } from "./components/TableEditorModal";
import { OpenProjectModal } from "./components/OpenProjectModal";
import { DraggableModal } from "./components/DraggableModal";
import { OllamaModal } from "./components/OllamaModal";
import { LocalEngineModal, getLocalEngineDisplayName } from "./components/LocalEngineModal";
import { UnsavedChangesModal, type SaveTargetFormat } from "./components/UnsavedChangesModal";
import { GeminiModal } from "./components/GeminiModal";

type RightTab = "edit" | "preview" | "split";

function replaceNthTableInMarkdown(
  source: string,
  targetTableIdx: number,
  replacementHtml: string,
): string {
  // Match either HTML <table ...>...</table> blocks OR GFM pipe tables in document order
  const combinedRegex =
    /(<table\b[\s\S]*?<\/table>)|((?:^[ \t]*\|.*\|[ \t]*\r?\n)(?:^[ \t]*\|[ \t]*:?-{3,}:?.*\|[ \t]*\r?\n)(?:^[ \t]*\|.*\|[ \t]*(?:\r?\n|$))*)/gm;
  let count = 0;
  return source.replace(combinedRegex, (match) => {
    const cur = count;
    count += 1;
    if (cur === targetTableIdx) {
      return replacementHtml;
    }
    return match;
  });
}

function replaceExtension(name: string, ext: string): string {
  const base = name.replace(/\.[^.]+$/, "");
  return `${base || "document"}.${ext}`;
}

function parsePageSelection(spec: string, totalPages: number): number[] {
  const trimmed = spec.trim();
  if (!trimmed) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const set = new Set<number>();
  for (const part of trimmed.split(",")) {
    const seg = part.trim();
    if (!seg) continue;
    const rangeMatch = seg.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const a = Math.max(1, parseInt(rangeMatch[1], 10));
      const b = Math.min(totalPages, parseInt(rangeMatch[2], 10));
      for (let p = Math.min(a, b); p <= Math.max(a, b); p += 1) {
        set.add(p);
      }
    } else {
      const n = parseInt(seg, 10);
      if (!Number.isNaN(n) && n >= 1 && n <= totalPages) set.add(n);
    }
  }
  return set.size > 0
    ? Array.from(set).sort((a, b) => a - b)
    : Array.from({ length: totalPages }, (_, i) => i + 1);
}

export function App() {
  const [lang, setLang] = useState<Lang>(() => loadLang());
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => loadThemeMode());
  const messages = useMemo(() => getMessages(lang), [lang]);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [recentFiles, setRecentFiles] = useState<RecentPdfItem[]>(() => loadRecentFiles());
  const [recentProjects, setRecentProjects] = useState<RecentProjectItem[]>(() =>
    loadRecentProjects(),
  );
  const [openProjectModal, setOpenProjectModal] = useState(false);
  const [projectName, setProjectName] = useState<string | null>(null);
  const [projectPath, setProjectPath] = useState<string | null>(null);
  const [projectCreatedAt, setProjectCreatedAt] = useState<string | null>(null);
  const [projectAssets, setProjectAssets] = useState<Record<string, string>>({});
  const [savingProject, setSavingProject] = useState(false);
  const [splitRatio, setSplitRatio] = useState(0.25);
  const [previewRatio, setPreviewRatio] = useState(0.42);
  const draggingSplitRef = useRef(false);
  const draggingPreviewSplitRef = useRef(false);

  const [appVersion, setAppVersion] = useState("1.0.0");
  const [engineBaseUrl, setEngineBaseUrl] = useState("");
  const [engineReady, setEngineReady] = useState(false);
  const [sidecarStatus, setSidecarStatus] = useState<SidecarStatus | null>(null);

  const [session, setSession] = useState<SessionResponse | null>(null);
  const [pdfPath, setPdfPath] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [sessionPageTexts, setSessionPageTexts] = useState<
    Array<{ page_no: number; compact: string }>
  >([]);
  const [pageInput, setPageInput] = useState("1");
  const [pdfZoom, setPdfZoom] = useState(1);
  const [pdfFitMode, setPdfFitMode] = useState<"width" | "height" | "manual">("width");
  const [thumbOpen, setThumbOpen] = useState(true);
  const [thumbWidth, setThumbWidth] = useState(96);
  const draggingThumbRef = useRef(false);
  const thumbRailRef = useRef<HTMLDivElement | null>(null);
  const [pagesRange, setPagesRange] = useState("");
  const [pageAsImageMode, setPageAsImageMode] = useState(false);
  const [appleVisionAvailable, setAppleVisionAvailable] = useState<boolean>(() => isMacPlatform());
  const [visionSettings, setVisionSettings] = useState<VisionSettings>(() => loadVisionSettings());
  const [exportingImages, setExportingImages] = useState(false);
  const [geminiTestError, setGeminiTestError] = useState<string | null>(null);
  const [localEngineModalOpen, setLocalEngineModalOpen] = useState(false);
  const [ollamaModalOpen, setOllamaModalOpen] = useState(false);
  const [geminiModalOpen, setGeminiModalOpen] = useState(false);
  const [pageSettings, setPageSettings] = useState<PrintSettings>(() => loadPageSettings());
  const [detectedPdfLayout, setDetectedPdfLayout] = useState<DetectedPageLayout | null>(null);
  const [captureMode, setCaptureMode] = useState(false);
  const [objectMode, setObjectMode] = useState(false);
  const [pageObjectsMap, setPageObjectsMap] = useState<Record<number, PageObjectItem[]>>({});
  const loadingObjectsRef = useRef<Set<number>>(new Set());
  const [captureDraft, setCaptureDraft] = useState<{
    pageNo: number;
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    boxW: number;
    boxH: number;
  } | null>(null);
  const [captureSelection, setCaptureSelection] = useState<{
    pageNo: number;
    x0Pct: number;
    y0Pct: number;
    wPct: number;
    hPct: number;
  } | null>(null);
  const [captureEdit, setCaptureEdit] = useState<{
    open: boolean;
    dataUrl: string | null;
    pageNo: number;
  }>({ open: false, dataUrl: null, pageNo: 1 });
  const [tableEdit, setTableEdit] = useState<{
    open: boolean;
    index: number;
    html: string;
  }>({ open: false, index: -1, html: "" });
  const pendingJumpSnippetRef = useRef<string | null>(null);
  const pageImgRefs = useRef<Record<number, HTMLImageElement | null>>({});

  const [job, setJob] = useState<JobStatusResponse | null>(null);
  const [converting, setConverting] = useState(false);
  const [cancellingConvert, setCancellingConvert] = useState(false);
  const activeJobIdRef = useRef<string | null>(null);
  const [celebrating, setCelebrating] = useState(false);
  const [convertError, setConvertError] = useState<string | null>(null);
  const [previewFitTrigger, setPreviewFitTrigger] = useState(0);
  const [markdown, setMarkdown] = useState("");
  const lastSavedMarkdownRef = useRef<string>("");
  const isDirtyRef = useRef<boolean>(false);
  const allowCloseRef = useRef<boolean>(false);
  const pendingCloseActionRef = useRef<(() => void | Promise<void>) | null>(null);
  const [unsavedModalOpen, setUnsavedModalOpen] = useState(false);
  const [savingBeforeClose, setSavingBeforeClose] = useState(false);
  const [assetBaseUrl, setAssetBaseUrl] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<RightTab>("split");
  const [savingHwpx, setSavingHwpx] = useState(false);
  const [savedHwpxPath, setSavedHwpxPath] = useState<string | null>(null);
  const [loadingPdf, setLoadingPdf] = useState<{ open: boolean; name: string | null }>({
    open: false,
    name: null,
  });

  const [toast, setToast] = useState<{ text: string; tone: "info" | "success" | "error" } | null>(null);
  const [sponsorOpen, setSponsorOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [convertDoneOpen, setConvertDoneOpen] = useState(false);
  const [updateOpen, setUpdateOpen] = useState(false);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResponse | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const projectInputRef = useRef<HTMLInputElement | null>(null);
  const editorRef = useRef<MarkdownEditorHandle | null>(null);
  const splitContainerRef = useRef<HTMLDivElement | null>(null);
  const pdfScrollRef = useRef<HTMLDivElement | null>(null);
  const pageRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const pollTimerRef = useRef<number | null>(null);

  const showToast = useCallback((text: string, tone: "info" | "success" | "error" = "info") => {
    setToast({ text, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3200);
  }, []);

  // Theme application
  useEffect(() => {
    saveThemeMode(themeMode);
    const apply = () => {
      const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches;
      const isDark = themeMode === "dark" || (themeMode === "system" && prefersDark);
      document.documentElement.classList.toggle("dark", isDark);
    };
    apply();
    if (themeMode !== "system" || !window.matchMedia) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const listener = () => apply();
    mq.addEventListener("change", listener);
    return () => mq.removeEventListener("change", listener);
  }, [themeMode]);

  useEffect(() => {
    saveLang(lang);
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    savePageSettings(pageSettings);
  }, [pageSettings]);

  useEffect(() => {
    saveVisionSettings(visionSettings);
  }, [visionSettings]);

  const applyDetectedPdfLayout = useCallback((pageSizesPt: [number, number][] | undefined) => {
    const detected = detectPageLayoutFromPdf(pageSizesPt);
    setDetectedPdfLayout(detected);
    if (detected) {
      setPageSettings((prev) => ({
        ...prev,
        layoutMode: detected.layoutMode,
        paperSize: detected.paperSize,
        presentationRatio: detected.presentationRatio,
        orientation: detected.orientation,
      }));
    }
  }, []);

  const isDifferentFromDetectedPdf = useMemo(() => {
    if (!detectedPdfLayout) return false;
    if (pageSettings.layoutMode !== detectedPdfLayout.layoutMode) return true;
    if (pageSettings.orientation !== detectedPdfLayout.orientation) return true;
    if (
      detectedPdfLayout.layoutMode === "document" &&
      pageSettings.paperSize !== detectedPdfLayout.paperSize
    ) {
      return true;
    }
    if (
      detectedPdfLayout.layoutMode === "presentation" &&
      pageSettings.presentationRatio !== detectedPdfLayout.presentationRatio
    ) {
      return true;
    }
    return false;
  }, [detectedPdfLayout, pageSettings]);

  const handleMatchDetectedPdf = useCallback(() => {
    if (!detectedPdfLayout) return;
    setPageSettings((prev) => ({
      ...prev,
      layoutMode: detectedPdfLayout.layoutMode,
      paperSize: detectedPdfLayout.paperSize,
      presentationRatio: detectedPdfLayout.presentationRatio,
      orientation: detectedPdfLayout.orientation,
    }));
  }, [detectedPdfLayout]);

  // Split pane & thumbnail rail resize drag
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (draggingThumbRef.current && thumbRailRef.current) {
        const left = thumbRailRef.current.getBoundingClientRect().left;
        const nextW = Math.min(240, Math.max(72, e.clientX - left));
        setThumbWidth(nextW);
        return;
      }
      if (draggingPreviewSplitRef.current && splitContainerRef.current) {
        const rect = splitContainerRef.current.getBoundingClientRect();
        const rawPreview = (rect.right - e.clientX) / rect.width;
        const maxPreview = Math.max(0.2, 1 - splitRatio - 0.14);
        setPreviewRatio(Math.min(maxPreview, Math.max(0.2, rawPreview)));
        return;
      }
      if (!draggingSplitRef.current || !splitContainerRef.current) return;
      const rect = splitContainerRef.current.getBoundingClientRect();
      const raw = (e.clientX - rect.left) / rect.width;
      const maxSplit = rightTab === "split" ? Math.max(0.2, 1 - previewRatio - 0.14) : 0.75;
      setSplitRatio(Math.min(maxSplit, Math.max(0.18, raw)));
    };
    const onUp = () => {
      draggingSplitRef.current = false;
      draggingPreviewSplitRef.current = false;
      draggingThumbRef.current = false;
      document.body.style.cursor = "";
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [previewRatio, rightTab, splitRatio]);

  // Engine boot & polling
  useEffect(() => {
    let active = true;
    const init = async () => {
      const meta = await getAppMeta();
      if (!active) return;
      setAppVersion(meta.version);
      const macFromMeta = meta.os.toLowerCase().includes("mac") || meta.os.toLowerCase().includes("darwin");
      if (!macFromMeta) {
        setAppleVisionAvailable(false);
        setVisionSettings((prev) =>
          prev.engine === "apple_vision" ? { ...prev, engine: "local" } : prev,
        );
      }
      const url = await getEngineBaseUrl();
      if (!active) return;
      setEngineBaseUrl(url);

      const check = async () => {
        if (!active) return;
        const st = await getSidecarStatus();
        if (active && st) setSidecarStatus(st);
        try {
          const health = await engineApi.getHealth();
          if (active) {
            setEngineReady(true);
            const hwOs = (health.hardware?.os || "").toLowerCase();
            const isMacHw = hwOs.includes("darwin") || hwOs.includes("mac");
            const hasAppleVision =
              typeof health.hardware?.apple_vision_available === "boolean"
                ? health.hardware.apple_vision_available
                : isMacHw;
            setAppleVisionAvailable(hasAppleVision);
            if (!hasAppleVision) {
              setVisionSettings((prev) =>
                prev.engine === "apple_vision" ? { ...prev, engine: "local" } : prev,
              );
            }
          }
          return true;
        } catch {
          if (active) setEngineReady(false);
          return false;
        }
      };

      const ok = await check();
      if (!ok && active) {
        const id = window.setInterval(async () => {
          const healthy = await check();
          if (healthy) window.clearInterval(id);
        }, 1500);
        return () => window.clearInterval(id);
      }
      return undefined;
    };
    void init();
    return () => {
      active = false;
      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
    };
  }, []);

  const checkForUpdates = useCallback(
    async (silentIfLatest: boolean) => {
      if (!engineReady) return;
      setUpdateChecking(true);
      try {
        const info = await engineApi.checkUpdates(appVersion);
        setUpdateInfo(info);
        if (info.status === "update_available" || !silentIfLatest) {
          setUpdateOpen(true);
        }
      } catch (err) {
        setUpdateInfo({
          status: "error",
          current_version: appVersion,
          latest_version: null,
          has_update: false,
          release_name: null,
          release_url: "https://github.com/creatorjosephkr/pdf-to-hwpx/releases",
          release_notes: null,
          published_at: null,
          download_url: null,
          repo_url: "https://github.com/creatorjosephkr/pdf-to-hwpx",
          checked_at: new Date().toISOString(),
          message: err instanceof Error ? err.message : String(err),
        });
        if (!silentIfLatest) setUpdateOpen(true);
      } finally {
        setUpdateChecking(false);
      }
    },
    [appVersion, engineReady],
  );

  // Automatic update check once engine is ready
  const autoCheckedRef = useRef(false);
  useEffect(() => {
    if (engineReady && !autoCheckedRef.current) {
      autoCheckedRef.current = true;
      void checkForUpdates(true);
    }
  }, [engineReady, checkForUpdates]);

  useEffect(() => {
    isDirtyRef.current =
      markdown.trim().length > 0 && markdown !== lastSavedMarkdownRef.current;
  }, [markdown]);

  const requestWithUnsavedGuard = useCallback((action: () => void | Promise<void>) => {
    if (isDirtyRef.current) {
      pendingCloseActionRef.current = action;
      setUnsavedModalOpen(true);
      return;
    }
    void action();
  }, []);

  const performOpenPdfByPath = useCallback(
    async (path: string) => {
      if (!engineReady) {
        showToast(messages.engineStarting, "info");
        return;
      }
      const name = path.split(/[\\/]/).pop() || "document.pdf";
      setLoadingPdf({ open: true, name });
      try {
        const res = await engineApi.openPdfPath(path, pagesRange.trim() || null, name);
        setSession(res);
        setPdfPath(path);
        applyDetectedPdfLayout(res.preflight.page_sizes_pt);
        setCurrentPage(1);
        setPageInput("1");
        setPdfZoom(1);
        setJob(null);
        setMarkdown("");
        lastSavedMarkdownRef.current = "";
        isDirtyRef.current = false;
        setAssetBaseUrl(null);
        setProjectName(deriveProjectNameFromPdf(res.file_name || name));
        setProjectPath(null);
        setProjectCreatedAt(new Date().toISOString());
        setProjectAssets({});
        const nextRecent = addRecentFile({
          path,
          name: res.file_name || name,
          openedAt: Date.now(),
          pageCount: res.preflight.page_count,
        });
        setRecentFiles(nextRecent);
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err), "error");
      } finally {
        setLoadingPdf({ open: false, name: null });
      }
    },
    [applyDetectedPdfLayout, engineReady, messages.engineStarting, pagesRange, showToast],
  );

  const openPdfByPath = useCallback(
    async (path: string) => {
      requestWithUnsavedGuard(() => performOpenPdfByPath(path));
    },
    [performOpenPdfByPath, requestWithUnsavedGuard],
  );

  const performOpenPdfByFile = useCallback(
    async (file: File) => {
      if (!engineReady) {
        showToast(messages.engineStarting, "info");
        return;
      }
      setLoadingPdf({ open: true, name: file.name });
      try {
        const res = await engineApi.uploadPdf(file, pagesRange.trim() || null);
        setSession(res);
        setPdfPath(null);
        applyDetectedPdfLayout(res.preflight.page_sizes_pt);
        setCurrentPage(1);
        setPageInput("1");
        setPdfZoom(1);
        setJob(null);
        setMarkdown("");
        lastSavedMarkdownRef.current = "";
        isDirtyRef.current = false;
        setAssetBaseUrl(null);
        setProjectName(deriveProjectNameFromPdf(res.file_name || file.name));
        setProjectPath(null);
        setProjectCreatedAt(new Date().toISOString());
        setProjectAssets({});
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err), "error");
      } finally {
        setLoadingPdf({ open: false, name: null });
      }
    },
    [applyDetectedPdfLayout, engineReady, messages.engineStarting, pagesRange, showToast],
  );

  const openPdfByFile = useCallback(
    async (file: File) => {
      requestWithUnsavedGuard(() => performOpenPdfByFile(file));
    },
    [performOpenPdfByFile, requestWithUnsavedGuard],
  );

  const handleOpenPdfClick = useCallback(async () => {
    if (isTauriRuntime()) {
      const selected = await pickPdfFile();
      if (selected) {
        await openPdfByPath(selected);
      }
      return;
    }
    fileInputRef.current?.click();
  }, [openPdfByPath]);

  const applyLoadedProject = useCallback(
    async (rawJson: string, path: string | null) => {
      const proj = parseProjectFile(rawJson);
      setProjectName(proj.name);
      setProjectPath(path);
      setProjectCreatedAt(proj.createdAt);
      setPageSettings(proj.pageSettings);
      setPagesRange(proj.pagesRange);
      setPageAsImageMode(proj.pageAsImageMode);
      setMarkdown(proj.markdown);
      lastSavedMarkdownRef.current = proj.markdown;
      isDirtyRef.current = false;
      setSavedHwpxPath(proj.savedHwpxPath);
      setProjectAssets(proj.assets ?? {});
      setAssetBaseUrl(null);
      setJob(null);
      setConverting(false);
      setDetectedPdfLayout(null);

      if (proj.pdfPath && engineReady) {
        try {
          const name = proj.pdfFileName || proj.pdfPath.split(/[\\/]/).pop() || "document.pdf";
          const res = await engineApi.openPdfPath(proj.pdfPath, proj.pagesRange || null, name);
          setSession(res);
          setPdfPath(proj.pdfPath);
          setCurrentPage(1);
          setPageInput("1");
          setPdfZoom(1);
          const detected = detectPageLayoutFromPdf(res.preflight.page_sizes_pt);
          setDetectedPdfLayout(detected);
        } catch {
          setSession(null);
          setPdfPath(proj.pdfPath);
        }
      } else {
        setSession(null);
        setPdfPath(proj.pdfPath);
      }

      if (path) {
        const nextRecent = addRecentProject({
          path,
          name: proj.name,
          pdfFileName: proj.pdfFileName,
          openedAt: Date.now(),
          thumbnailDataUrl: proj.thumbnailDataUrl ?? null,
        });
        setRecentProjects(nextRecent);
      }
      showToast(messages.openedProjectToast, "success");
    },
    [engineReady, messages.openedProjectToast, showToast],
  );

  const openProjectByPath = useCallback(
    async (path: string): Promise<boolean> => {
      if (isDirtyRef.current) {
        requestWithUnsavedGuard(async () => {
          try {
            const raw = await readTextFileAtPath(path);
            await applyLoadedProject(raw, path);
          } catch (err) {
            showToast(err instanceof Error ? err.message : String(err), "error");
          }
        });
        return true;
      }
      try {
        const raw = await readTextFileAtPath(path);
        await applyLoadedProject(raw, path);
        return true;
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err), "error");
        return false;
      }
    },
    [applyLoadedProject, requestWithUnsavedGuard, showToast],
  );

  const openProjectByFile = useCallback(
    async (file: File): Promise<boolean> => {
      if (isDirtyRef.current) {
        requestWithUnsavedGuard(async () => {
          try {
            const raw = await file.text();
            await applyLoadedProject(raw, null);
          } catch (err) {
            showToast(err instanceof Error ? err.message : String(err), "error");
          }
        });
        return true;
      }
      try {
        const raw = await file.text();
        await applyLoadedProject(raw, null);
        return true;
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err), "error");
        return false;
      }
    },
    [applyLoadedProject, requestWithUnsavedGuard, showToast],
  );

  const handleBrowseProject = useCallback(async (): Promise<boolean> => {
    if (isTauriRuntime()) {
      const selected = await pickProjectFile();
      if (!selected) return false;
      return openProjectByPath(selected);
    }
    projectInputRef.current?.click();
    return false;
  }, [openProjectByPath]);

  const handleSaveProject = useCallback(async (): Promise<boolean> => {
    if (savingProject || (!session && !markdown.trim() && !projectName)) return false;
    setSavingProject(true);
    try {
      const name =
        projectName ||
        (session?.file_name ? deriveProjectNameFromPdf(session.file_name) : "새 프로젝트");
      const nowIso = new Date().toISOString();
      const assets = await collectProjectAssets(markdown, assetBaseUrl, projectAssets);
      const thumbnailDataUrl = capturePageThumbnail(pageImgRefs.current[1]);
      const serialized = serializeProjectFile({
        version: PROJECT_FORMAT_VERSION,
        name,
        createdAt: projectCreatedAt || nowIso,
        updatedAt: nowIso,
        pdfPath,
        pdfFileName: session?.file_name ?? null,
        pagesRange,
        pageAsImageMode,
        pageSettings,
        markdown,
        savedHwpxPath,
        thumbnailDataUrl,
        assets,
      });

      let savedPath = projectPath;
      if (savedPath && isTauriRuntime()) {
        await writeTextFileAtPath(savedPath, serialized);
      } else {
        const defaultName = `${name}.${PROJECT_EXTENSION}`;
        savedPath = await saveTextFileDialog(
          defaultName,
          "한글담 프로젝트 (.hdproj)",
          PROJECT_EXTENSION,
          serialized,
        );
      }

      if (savedPath) {
        const savedBaseName = savedPath
          .split(/[\\/]/)
          .pop()
          ?.replace(/\.hdproj$/i, "")
          .trim();
        const finalName = savedBaseName || name;
        setProjectPath(savedPath);
        setProjectName(finalName);
        setProjectCreatedAt(projectCreatedAt || nowIso);
        setProjectAssets(assets);
        const nextRecent = addRecentProject({
          path: savedPath,
          name: finalName,
          pdfFileName: session?.file_name ?? null,
          openedAt: Date.now(),
          thumbnailDataUrl,
        });
        setRecentProjects(nextRecent);
        lastSavedMarkdownRef.current = markdown;
        isDirtyRef.current = false;
        showToast(messages.savedProjectToast, "success");
        return true;
      }
      return false;
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), "error");
      return false;
    } finally {
      setSavingProject(false);
    }
  }, [
    assetBaseUrl,
    markdown,
    messages.savedProjectToast,
    pageAsImageMode,
    pageSettings,
    pagesRange,
    pdfPath,
    projectAssets,
    projectCreatedAt,
    projectName,
    projectPath,
    savedHwpxPath,
    savingProject,
    session,
    showToast,
  ]);

  const handleConvert = useCallback(async () => {
    if (!session || converting) return;

    if (visionSettings.engine === "gemini" && !visionSettings.geminiApiKey.trim()) {
      setConvertError(
        lang === "en"
          ? "Please enter your Gemini API key in the sidebar (or switch to another engine)."
          : "사이드바에 Google Gemini API 키를 입력하거나 다른 인식 엔진을 선택해 주세요.",
      );
      return;
    }

    setConvertError(null);
    setCelebrating(false);
    setCancellingConvert(false);
    setConverting(true);
    try {
      const started = await engineApi.startConvert({
        session_id: session.session_id,
        parser: visionSettings.engine === "local" ? visionSettings.localParser : "docling",
        vision_engine: visionSettings.engine,
        gemini_api_key:
          visionSettings.engine === "gemini" ? visionSettings.geminiApiKey.trim() : null,
        gemini_model: visionSettings.geminiModel || "gemini-3.5-flash-lite",
        gemini_thinking_level: visionSettings.geminiThinkingLevel || "high",
        ollama_url: visionSettings.ollamaUrl || "http://localhost:11434",
        ollama_model: visionSettings.ollamaModel || "gemma4:e4b",
        image_mode: "folder",
        complex_table_html: true,
        include_frontmatter: false,
        force_ocr: false,
        enable_formula_enrichment: true,
        pages: pagesRange.trim() || null,
      });
      activeJobIdRef.current = started.job_id;
      setJob(started);

      if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = window.setInterval(async () => {
        if (activeJobIdRef.current !== started.job_id) return;
        try {
          const cur = await engineApi.getJob(started.job_id);
          if (activeJobIdRef.current !== started.job_id) return;
          setJob(cur);
          if (cur.status === "completed") {
            if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
            activeJobIdRef.current = null;
            const mdRes = await engineApi.getJobMarkdown(cur.job_id, "folder");
            // New conversion output replaces the document: drop stale embedded project
            // assets so same-named files (e.g. ./assets/p1_fig_0.png) resolve to this job.
            setProjectAssets({});
            setMarkdown(mdRes.markdown);
            if (engineBaseUrl) {
              setAssetBaseUrl(engineApi.getJobAssetsBaseUrl(engineBaseUrl, cur.job_id));
            }
            setCelebrating(true);
          } else if (cur.status === "cancelled") {
            if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
            activeJobIdRef.current = null;
            setConverting(false);
            setCancellingConvert(false);
            setCelebrating(false);
            setJob(null);
          } else if (cur.status === "failed") {
            if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
            activeJobIdRef.current = null;
            setConverting(false);
            const msg = cur.error || cur.stage || (lang === "en" ? "Conversion failed." : "변환에 실패했습니다.");
            setConvertError(msg);
          }
        } catch (err) {
          if (activeJobIdRef.current !== started.job_id) return;
          if (pollTimerRef.current) window.clearInterval(pollTimerRef.current);
          pollTimerRef.current = null;
          activeJobIdRef.current = null;
          setConverting(false);
          setConvertError(err instanceof Error ? err.message : String(err));
        }
      }, 900);
    } catch (err) {
      activeJobIdRef.current = null;
      setConverting(false);
      setConvertError(err instanceof Error ? err.message : String(err));
    }
  }, [converting, engineBaseUrl, lang, messages.convertDoneToast, pagesRange, session, showToast, visionSettings]);

  const handleCancelConvert = useCallback(async () => {
    const jobId = activeJobIdRef.current || job?.job_id || null;
    activeJobIdRef.current = null;
    setCancellingConvert(true);
    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    try {
      if (jobId) {
        await engineApi.cancelJob(jobId);
      }
    } catch {
      // Ignore network/already-finished errors on cancel
    } finally {
      setCelebrating(false);
      setConverting(false);
      setCancellingConvert(false);
      setJob(null);
      showToast(
        lang === "en" ? "Conversion cancelled." : "변환을 취소했습니다.",
        "info",
      );
    }
  }, [job?.job_id, lang, showToast]);

  const handleExportPdfImages = useCallback(async () => {
    if (!session || !engineBaseUrl || exportingImages) return;
    const total = session.preflight.page_count;
    const pages = parsePageSelection(pagesRange, total);
    if (pages.length === 0) return;

    const folder = await pickOutputFolder(
      lang === "en" ? "Select folder to save page images" : "페이지 이미지 저장 폴더 선택",
    );
    if (!folder) return;

    setExportingImages(true);
    try {
      const stem = (session.file_name || "document").replace(/\.pdf$/i, "") || "document";
      const sep = folder.includes("\\") ? "\\" : "/";
      const cleanFolder = folder.replace(/[\\/]+$/, "");
      let lastSavedPath = "";

      for (const p of pages) {
        const url = engineApi.getSourcePageUrl(engineBaseUrl, session.session_id, p, 200);
        const resp = await fetch(url);
        if (!resp.ok) throw new Error(`HTTP ${resp.status} (page ${p})`);
        const bytes = new Uint8Array(await resp.arrayBuffer());
        const padded = String(p).padStart(String(total).length < 3 ? 3 : String(total).length, "0");
        const dest = `${cleanFolder}${sep}${stem}_p${padded}.png`;
        await writeBinaryFileAtPath(dest, bytes);
        lastSavedPath = dest;
      }

      showToast(
        lang === "en"
          ? `Exported ${pages.length} page image(s).`
          : `${pages.length}페이지 이미지를 저장했습니다.`,
        "success",
      );
      if (lastSavedPath) {
        void revealFileInFolder(lastSavedPath);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), "error");
    } finally {
      setExportingImages(false);
    }
  }, [engineBaseUrl, exportingImages, lang, pagesRange, session, showToast]);

  const handleSaveMd = useCallback(async (): Promise<boolean> => {
    if (!markdown.trim()) return false;
    const defaultName = replaceExtension(session?.file_name || "document.pdf", "md");
    try {
      const saved = await saveTextFileDialog(defaultName, "마크다운 문서", "md", markdown);
      if (saved) {
        lastSavedMarkdownRef.current = markdown;
        isDirtyRef.current = false;
        showToast(messages.savedMdToast, "success");
        return true;
      }
      return false;
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), "error");
      return false;
    }
  }, [markdown, messages.savedMdToast, session?.file_name, showToast]);

  const handleSaveHwpx = useCallback(async (): Promise<boolean> => {
    if (!markdown.trim() || savingHwpx) return false;
    setSavingHwpx(true);
    try {
      const title = (session?.file_name || projectName || "document").replace(/\.[^.]+$/, "");
      const images = await collectHwpxImages(markdown, pdfPath, assetBaseUrl, projectAssets);
      const bytes = buildHwpxArchive({
        markdown,
        title,
        printSettings: pageSettings,
        images,
      });
      const defaultName = `${title}.hwpx`;
      const saved = await saveBinaryFileDialog(defaultName, "한글 문서(HWPX)", "hwpx", bytes);
      if (saved) {
        setSavedHwpxPath(saved);
        lastSavedMarkdownRef.current = markdown;
        isDirtyRef.current = false;
        showToast(messages.savedHwpxToast, "success");
        return true;
      }
      return false;
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), "error");
      return false;
    } finally {
      setSavingHwpx(false);
    }
  }, [assetBaseUrl, markdown, messages.savedHwpxToast, pageSettings, pdfPath, projectAssets, projectName, savingHwpx, session?.file_name, showToast]);

  const handleQuitApp = useCallback(() => {
    requestWithUnsavedGuard(() => {
      allowCloseRef.current = true;
      void quitApplication();
    });
  }, [requestWithUnsavedGuard]);

  const handleSaveBeforeClose = useCallback(
    async (format: SaveTargetFormat) => {
      setSavingBeforeClose(true);
      try {
        const ok =
          format === "project"
            ? await handleSaveProject()
            : format === "markdown"
              ? await handleSaveMd()
              : await handleSaveHwpx();
        if (!ok) return;
        const action = pendingCloseActionRef.current;
        pendingCloseActionRef.current = null;
        setUnsavedModalOpen(false);
        if (action) await action();
      } finally {
        setSavingBeforeClose(false);
      }
    },
    [handleSaveHwpx, handleSaveMd, handleSaveProject],
  );

  const handleDiscardBeforeClose = useCallback(async () => {
    const action = pendingCloseActionRef.current;
    pendingCloseActionRef.current = null;
    lastSavedMarkdownRef.current = markdown;
    isDirtyRef.current = false;
    setUnsavedModalOpen(false);
    if (action) await action();
  }, [markdown]);

  const handleCancelBeforeClose = useCallback(() => {
    pendingCloseActionRef.current = null;
    setUnsavedModalOpen(false);
  }, []);

  // Intercept window close (traffic-light X / Cmd+Q / Cmd+W / browser unload) when unsaved
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (allowCloseRef.current || !isDirtyRef.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);

    let unlistenClose: (() => void) | null = null;
    if (isTauriRuntime()) {
      void getCurrentWindow()
        .onCloseRequested((event) => {
          if (allowCloseRef.current || !isDirtyRef.current) return;
          event.preventDefault();
          pendingCloseActionRef.current = () => {
            allowCloseRef.current = true;
            void quitApplication();
          };
          setUnsavedModalOpen(true);
        })
        .then((fn) => {
          unlistenClose = fn;
        })
        .catch(() => {
          // ignore if unavailable
        });
    }

    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      if (unlistenClose) unlistenClose();
    };
  }, []);

  // Menu events from Tauri
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const unlisteners: Array<() => void> = [];
    const register = async () => {
      unlisteners.push(await listen("open-sponsor-modal", () => setSponsorOpen(true)));
      unlisteners.push(
        await listen("open-update-modal", () => {
          setUpdateOpen(true);
          void checkForUpdates(false);
        }),
      );
      unlisteners.push(await listen("open-shortcuts-modal", () => setShortcutsOpen(true)));
      unlisteners.push(await listen("open-privacy-modal", () => setPrivacyOpen(true)));
      unlisteners.push(await listen("menu-open-pdf", () => void handleOpenPdfClick()));
      unlisteners.push(await listen("menu-save-hwpx", () => void handleSaveHwpx()));
      unlisteners.push(await listen("menu-save-md", () => void handleSaveMd()));
    };
    void register();
    return () => {
      unlisteners.forEach((u) => u());
    };
  }, [checkForUpdates, handleOpenPdfClick, handleSaveHwpx, handleSaveMd]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === "o") {
        e.preventDefault();
        void handleOpenPdfClick();
      } else if (key === "enter") {
        e.preventDefault();
        void handleConvert();
      } else if (key === "s" && e.shiftKey) {
        e.preventDefault();
        void handleSaveMd();
      } else if (key === "s") {
        e.preventDefault();
        void handleSaveHwpx();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleConvert, handleOpenPdfClick, handleSaveHwpx, handleSaveMd]);

  const cycleTheme = () => {
    setThemeMode((prev) => (prev === "system" ? "light" : prev === "light" ? "dark" : "system"));
  };

  const themeIcon =
    themeMode === "system" ? (
      <Monitor className="h-3.5 w-3.5 shrink-0" />
    ) : themeMode === "light" ? (
      <Sun className="h-3.5 w-3.5 shrink-0" />
    ) : (
      <Moon className="h-3.5 w-3.5 shrink-0" />
    );

  const themeLabel =
    themeMode === "system"
      ? messages.themeSystem
      : themeMode === "light"
        ? messages.themeLight
        : messages.themeDark;

  const allPageUrls = useMemo(() => {
    if (!session || !engineBaseUrl) return [];
    const total = session.preflight.page_count;
    return Array.from({ length: total }, (_, idx) => ({
      pageNo: idx + 1,
      url: engineApi.getSourcePageUrl(engineBaseUrl, session.session_id, idx + 1, 160),
      thumbUrl: engineApi.getSourcePageUrl(engineBaseUrl, session.session_id, idx + 1, 60),
    }));
  }, [session, engineBaseUrl]);

  const saveImageAsAssetMarkdown = useCallback(
    async (blob: Blob, altText: string, pageTag: string, fallbackDataUrl?: string): Promise<string> => {
      if (job?.job_id) {
        try {
          const fname = `capture_${pageTag}_${Date.now()}.png`;
          const res = await engineApi.uploadJobAsset(job.job_id, blob, fname);
          return `\n\n![${altText}](${res.markdown_path})\n\n`;
        } catch {
          // fall through to data URI if upload fails
        }
      }
      if (fallbackDataUrl) {
        return `\n\n![${altText}](${fallbackDataUrl})\n\n`;
      }
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
        reader.readAsDataURL(blob);
      });
      return dataUrl ? `\n\n![${altText}](${dataUrl})\n\n` : "";
    },
    [job?.job_id],
  );

  // Clear cached page objects & capture state whenever session changes
  useEffect(() => {
    setPageObjectsMap({});
    loadingObjectsRef.current.clear();
    setCaptureDraft(null);
    setCaptureSelection(null);
    setSavedHwpxPath(null);
  }, [session?.session_id]);

  // Lazily fetch page objects when object selection mode is enabled
  useEffect(() => {
    if (!objectMode || !session || !engineReady) return;
    const total = session.preflight.page_count;
    const pagesToFetch = [currentPage - 1, currentPage, currentPage + 1].filter(
      (p) => p >= 1 && p <= total && !pageObjectsMap[p] && !loadingObjectsRef.current.has(p),
    );
    for (const p of pagesToFetch) {
      loadingObjectsRef.current.add(p);
      void engineApi
        .getPageObjects(session.session_id, p)
        .then((res) => {
          setPageObjectsMap((prev) => ({ ...prev, [p]: res.objects }));
        })
        .catch(() => {
          // ignore per-page failures
        })
        .finally(() => {
          loadingObjectsRef.current.delete(p);
        });
    }
  }, [objectMode, session, engineReady, currentPage, pageObjectsMap]);

  const insertSnippetIntoMarkdown = useCallback((snippet: string) => {
    if (!snippet) return;
    if (markdown.length > 0 && editorRef.current) {
      editorRef.current.insertText(snippet);
    } else {
      setMarkdown((prev) => `${prev ? prev.trimEnd() : ""}${snippet}`.trimStart());
    }
  }, [markdown.length]);

  const handleInsertPageObject = useCallback(
    async (pageNo: number, obj: PageObjectItem) => {
      if (obj.kind === "image" || obj.kind === "vector") {
        const img = pageImgRefs.current[pageNo];
        if (!img) return;
        try {
          const sx = Math.round((img.naturalWidth * obj.x0_pct) / 100);
          const sy = Math.round((img.naturalHeight * obj.y0_pct) / 100);
          const sw = Math.max(1, Math.round((img.naturalWidth * obj.w_pct) / 100));
          const sh = Math.max(1, Math.round((img.naturalHeight * obj.h_pct) / 100));
          const canvas = document.createElement("canvas");
          canvas.width = sw;
          canvas.height = sh;
          const ctx = canvas.getContext("2d");
          if (!ctx) return;
          ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
          const dataUrl = canvas.toDataURL("image/png");
          const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, "image/png"),
          );
          if (!blob) return;
          const snippet = await saveImageAsAssetMarkdown(
            blob,
            obj.label || `개체 p.${pageNo}`,
            `obj_p${pageNo}_${obj.id}`,
            dataUrl,
          );
          insertSnippetIntoMarkdown(snippet);
          showToast(
            lang === "en"
              ? `Inserted ${obj.label} into Markdown.`
              : `'${obj.label}' 이미지를 마크다운에 삽입했습니다.`,
            "success",
          );
        } catch {
          showToast(
            lang === "en" ? "Failed to extract image object." : "이미지 개체 추출에 실패했습니다.",
            "error",
          );
        }
        return;
      }

      if (obj.markdown.trim()) {
        insertSnippetIntoMarkdown(`\n\n${obj.markdown.trim()}\n\n`);
        showToast(
          lang === "en"
            ? `Inserted ${obj.label} into Markdown.`
            : `'${obj.label}' 개체를 마크다운에 삽입했습니다.`,
          "success",
        );
      }
    },
    [insertSnippetIntoMarkdown, lang, saveImageAsAssetMarkdown, showToast],
  );

  // Jump editor cursor after switching from preview-only to split view
  useEffect(() => {
    if (rightTab !== "preview" && pendingJumpSnippetRef.current) {
      const snip = pendingJumpSnippetRef.current;
      pendingJumpSnippetRef.current = null;
      window.setTimeout(() => {
        editorRef.current?.scrollToText(snip);
      }, 60);
    }
  }, [rightTab]);

  // Fetch per-page searchable text once per session / completed job for click-to-PDF-page sync
  useEffect(() => {
    if (!session || !engineReady) {
      setSessionPageTexts([]);
      return;
    }
    let cancelled = false;
    const completedJobId = job?.status === "completed" ? job.job_id : null;
    void engineApi
      .getSessionPageTexts(session.session_id, completedJobId)
      .then((res) => {
        if (cancelled) return;
        const normalized = (res.pages || []).map((p) => ({
          page_no: p.page_no,
          compact: (p.text || "").toLowerCase().replace(/\s+/g, ""),
        }));
        setSessionPageTexts(normalized);
      })
      .catch(() => {
        if (!cancelled) setSessionPageTexts([]);
      });
    return () => {
      cancelled = true;
    };
  }, [session?.session_id, job?.job_id, job?.status, engineReady]);

  const jumpToPdfPageForSnippet = useCallback(
    (lineText: string, contextText?: string, lineNumber?: number, totalLines?: number) => {
      if (!session || session.preflight.page_count <= 1) return;
      const pageCount = session.preflight.page_count;

      // 1) Direct asset filename hint: p{N}_fig_ / p{N}_eq_ / p{N}_img_ / p{N}_tbl_
      const assetMatch = `${lineText}\n${contextText || ""}`.match(/\bp(\d+)_(?:fig|eq|img|tbl|crop)/i);
      if (assetMatch) {
        const pno = Number(assetMatch[1]);
        if (pno >= 1 && pno <= pageCount) {
          setCurrentPage(pno);
          setPageInput(String(pno));
          pageRefs.current[pno]?.scrollIntoView({ behavior: "smooth", block: "start" });
          return;
        }
      }

      if (sessionPageTexts.length === 0) return;

      const stripMarkup = (raw: string) =>
        raw
          .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
          .replace(/<[^>]+>/g, " ")
          .replace(/[`*_~#>|]/g, " ")
          .replace(/\$\$?/g, " ")
          .replace(/&nbsp;|&amp;|&lt;|&gt;/g, " ")
          .replace(/\s+/g, " ")
          .trim();

      const cleanLine = stripMarkup(lineText);
      const compactLine = cleanLine.toLowerCase().replace(/\s+/g, "");
      const cleanCtx = stripMarkup(contextText || "");
      const compactCtx = cleanCtx.toLowerCase().replace(/\s+/g, "");

      if (compactLine.length < 3 && compactCtx.length < 6) return;

      // Build candidate search needles (prefer longer exact segments from clicked line)
      const needles: Array<{ s: string; w: number }> = [];
      if (compactLine.length >= 4) {
        needles.push({ s: compactLine.slice(0, 48), w: 8 });
        if (compactLine.length > 24) {
          needles.push({ s: compactLine.slice(0, 24), w: 5 });
          needles.push({ s: compactLine.slice(-24), w: 5 });
        }
        if (compactLine.length > 12) {
          const mid = Math.floor((compactLine.length - 12) / 2);
          needles.push({ s: compactLine.slice(mid, mid + 12), w: 3 });
        }
      }
      // Also split table cells / words for partial matches
      const rawTokens = cleanLine
        .split(/[\s,.;:!?()[\]{}·•※]+/)
        .map((t) => t.toLowerCase())
        .filter((t) => t.length >= 3);
      for (const tok of rawTokens.slice(0, 8)) {
        needles.push({ s: tok, w: Math.min(4, tok.length / 2) });
      }
      if (needles.length === 0 && compactCtx.length >= 6) {
        needles.push({ s: compactCtx.slice(0, 28), w: 4 });
      }

      const estPage =
        lineNumber && totalLines && totalLines > 0
          ? 1 + ((lineNumber - 1) / Math.max(1, totalLines - 1)) * (pageCount - 1)
          : currentPage;

      let bestPage = -1;
      let bestScore = 0;
      let bestDist = Infinity;

      for (const p of sessionPageTexts) {
        if (!p.compact) continue;
        let score = 0;
        for (const n of needles) {
          if (n.s.length >= 3 && p.compact.includes(n.s)) {
            score += n.w;
          }
        }
        if (score <= 0) continue;
        const dist = Math.abs(p.page_no - estPage);
        if (score > bestScore || (score === bestScore && dist < bestDist)) {
          bestScore = score;
          bestDist = dist;
          bestPage = p.page_no;
        }
      }

      if (bestPage >= 1 && bestPage <= pageCount && bestPage !== currentPage) {
        setCurrentPage(bestPage);
        setPageInput(String(bestPage));
        pageRefs.current[bestPage]?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    },
    [session, sessionPageTexts, currentPage],
  );

  const handleMarkdownLineClick = useCallback(
    (info: MarkdownLineClickInfo) => {
      jumpToPdfPageForSnippet(
        info.lineText,
        info.contextText,
        info.lineNumber,
        info.totalLines,
      );
    },
    [jumpToPdfPageForSnippet],
  );

  const handleRevealSource = useCallback(
    (snippet: string) => {
      jumpToPdfPageForSnippet(snippet);
      if (rightTab === "preview") {
        pendingJumpSnippetRef.current = snippet;
        setRightTab("split");
      } else {
        editorRef.current?.scrollToText(snippet);
      }
    },
    [rightTab, jumpToPdfPageForSnippet],
  );

  const handlePrintPdf = () => {
    if (allPageUrls.length === 0) return;
    const win = window.open("", "_blank", "width=900,height=1000");
    if (!win) {
      showToast("인쇄 창을 열 수 없습니다.", "error");
      return;
    }
    const imgsHtml = allPageUrls
      .map(
        ({ pageNo, url }) =>
          `<div class="page"><img src="${url}" alt="Page ${pageNo}" /></div>`,
      )
      .join("");
    win.document.write(`<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>${session?.file_name || "PDF"}</title>
<style>
  @page { margin: 0; }
  html, body { margin: 0; padding: 0; background: #fff; }
  .page { page-break-after: always; display: flex; justify-content: center; align-items: center; }
  .page:last-child { page-break-after: auto; }
  img { max-width: 100%; height: auto; display: block; }
</style>
</head>
<body>${imgsHtml}</body>
</html>`);
    win.document.close();
    const images = Array.from(win.document.images);
    let remaining = images.length;
    const triggerPrint = () => {
      win.focus();
      win.print();
    };
    if (remaining === 0) {
      triggerPrint();
      return;
    }
    images.forEach((img) => {
      if (img.complete) {
        remaining -= 1;
        if (remaining === 0) triggerPrint();
      } else {
        const done = () => {
          remaining -= 1;
          if (remaining === 0) triggerPrint();
        };
        img.addEventListener("load", done, { once: true });
        img.addEventListener("error", done, { once: true });
      }
    });
  };

  const [extractingTable, setExtractingTable] = useState(false);

  const handleExtractTableFromSelection = useCallback(
    async (sel: { pageNo: number; x0Pct: number; y0Pct: number; wPct: number; hPct: number }) => {
      if (!session || extractingTable) return;
      setExtractingTable(true);
      try {
        const res = await engineApi.extractTableFromRegion(session.session_id, sel.pageNo, {
          x0_pct: sel.x0Pct,
          y0_pct: sel.y0Pct,
          w_pct: sel.wPct,
          h_pct: sel.hPct,
        });
        setCaptureSelection(null);
        setCaptureMode(false);
        setTableEdit({ open: true, index: -1, html: res.html });
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : lang === "en"
              ? "Failed to extract table from region."
              : "선택 영역 표 변환에 실패했습니다.",
          "error",
        );
      } finally {
        setExtractingTable(false);
      }
    },
    [extractingTable, lang, session, showToast],
  );

  const finalizeCaptureSelection = useCallback(
    (sel: { pageNo: number; x0Pct: number; y0Pct: number; wPct: number; hPct: number }) => {
      const img = pageImgRefs.current[sel.pageNo];
      if (!img || sel.wPct <= 0 || sel.hPct <= 0) return;

      try {
        const sx = Math.round((img.naturalWidth * sel.x0Pct) / 100);
        const sy = Math.round((img.naturalHeight * sel.y0Pct) / 100);
        const sw = Math.max(1, Math.round((img.naturalWidth * sel.wPct) / 100));
        const sh = Math.max(1, Math.round((img.naturalHeight * sel.hPct) / 100));

        const canvas = document.createElement("canvas");
        canvas.width = sw;
        canvas.height = sh;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
        const dataUrl = canvas.toDataURL("image/png");
        setCaptureSelection(null);
        setCaptureMode(false);
        setCaptureEdit({ open: true, dataUrl, pageNo: sel.pageNo });
      } catch {
        showToast(
          lang === "en" ? "Failed to capture region." : "영역 캡처에 실패했습니다.",
          "error",
        );
      }
    },
    [lang, showToast],
  );

  const startAdjustCaptureSelection = useCallback(
    (
      mode: "move" | "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se",
      pageNo: number,
      e: React.MouseEvent,
    ) => {
      e.preventDefault();
      e.stopPropagation();
      const img = pageImgRefs.current[pageNo];
      if (!img || !captureSelection || captureSelection.pageNo !== pageNo) return;
      const rect = img.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const startX = e.clientX;
      const startY = e.clientY;
      const init = { ...captureSelection };
      const minPct = 2;

      const onMove = (ev: MouseEvent) => {
        const dxPct = ((ev.clientX - startX) / rect.width) * 100;
        const dyPct = ((ev.clientY - startY) / rect.height) * 100;

        if (mode === "move") {
          const x0 = Math.max(0, Math.min(100 - init.wPct, init.x0Pct + dxPct));
          const y0 = Math.max(0, Math.min(100 - init.hPct, init.y0Pct + dyPct));
          setCaptureSelection({ ...init, x0Pct: x0, y0Pct: y0 });
          return;
        }

        let left = init.x0Pct;
        let top = init.y0Pct;
        let right = init.x0Pct + init.wPct;
        let bottom = init.y0Pct + init.hPct;

        if (mode.includes("w")) {
          left = Math.max(0, Math.min(right - minPct, init.x0Pct + dxPct));
        }
        if (mode.includes("e")) {
          right = Math.min(100, Math.max(left + minPct, init.x0Pct + init.wPct + dxPct));
        }
        if (mode.includes("n")) {
          top = Math.max(0, Math.min(bottom - minPct, init.y0Pct + dyPct));
        }
        if (mode.includes("s")) {
          bottom = Math.min(100, Math.max(top + minPct, init.y0Pct + init.hPct + dyPct));
        }

        setCaptureSelection({
          pageNo,
          x0Pct: left,
          y0Pct: top,
          wPct: right - left,
          hPct: bottom - top,
        });
      };

      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [captureSelection],
  );

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (lower.endsWith(".pdf")) {
      void openPdfByFile(file);
    } else if (lower.endsWith(`.${PROJECT_EXTENSION}`)) {
      void openProjectByFile(file);
    }
  };

  const goToPage = (next: number) => {
    if (!session) return;
    const clamped = Math.max(1, Math.min(session.preflight.page_count, next));
    setCurrentPage(clamped);
    setPageInput(String(clamped));
    pageRefs.current[clamped]?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handlePdfScroll = () => {
    const container = pdfScrollRef.current;
    if (!container || !session) return;
    const containerTop = container.getBoundingClientRect().top;
    let bestPage = currentPage;
    let bestDist = Infinity;
    for (let p = 1; p <= session.preflight.page_count; p += 1) {
      const el = pageRefs.current[p];
      if (!el) continue;
      const dist = Math.abs(el.getBoundingClientRect().top - containerTop);
      if (dist < bestDist) {
        bestDist = dist;
        bestPage = p;
      }
    }
    if (bestPage !== currentPage) {
      setCurrentPage(bestPage);
      setPageInput(String(bestPage));
    }
  };

  const showMarkdownPane = converting || markdown.length > 0;
  const showConvertRail = Boolean(session && !showMarkdownPane);
  const windowStateRef = useRef<"compact" | "rail" | "expanded" | "preview-a4">("compact");

  // Full reset: close opened PDF and clear conversion state
  const performResetAll = useCallback(() => {
    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    setSession(null);
    setPdfPath(null);
    setDetectedPdfLayout(null);
    setCurrentPage(1);
    setPageInput("1");
    setPdfZoom(1);
    setPdfFitMode("width");
    setPagesRange("");
    setCaptureMode(false);
    setObjectMode(false);
    setCaptureDraft(null);
    setCaptureSelection(null);
    setConverting(false);
    setJob(null);
    setMarkdown("");
    lastSavedMarkdownRef.current = "";
    isDirtyRef.current = false;
    setAssetBaseUrl(null);
    setConvertDoneOpen(false);
    setSavedHwpxPath(null);
    setProjectName(null);
    setProjectPath(null);
    setProjectCreatedAt(null);
    setProjectAssets({});
    setRightTab("split");
  }, []);

  const handleResetAll = useCallback(() => {
    requestWithUnsavedGuard(performResetAll);
  }, [performResetAll, requestWithUnsavedGuard]);

  // Dynamically adjust window width and split ratio across compact -> PDF+rail -> split / single (preview or edit)
  useEffect(() => {
    if (!isTauriRuntime()) return;
    const desired: "compact" | "rail" | "expanded" | "preview-a4" = showMarkdownPane
      ? rightTab === "split"
        ? "expanded"
        : "preview-a4"
      : showConvertRail
        ? "rail"
        : "compact";
    if (windowStateRef.current === desired) return;
    windowStateRef.current = desired;

    if (desired === "preview-a4") {
      setSplitRatio(0.38);
    } else if (desired === "expanded") {
      setSplitRatio(0.25);
    }

    void (async () => {
      try {
        const win = getCurrentWindow();
        const availW = window.screen?.availWidth || 1880;
        const h = Math.max(window.innerHeight, 920);
        if (desired === "expanded") {
          const targetW = Math.min(1880, Math.max(1440, availW - 40));
          await win.setSize(new LogicalSize(targetW, h));
          await win.center();
        } else if (desired === "preview-a4") {
          const targetW = Math.min(1560, Math.max(1260, availW - 40));
          await win.setSize(new LogicalSize(targetW, h));
          await win.center();
        } else if (desired === "rail") {
          await win.setSize(new LogicalSize(1100, h));
          await win.center();
        } else {
          const targetW = Math.min(1480, Math.max(1360, availW - 40));
          await win.setSize(new LogicalSize(targetW, h));
          await win.center();
        }
      } catch {
        // ignore resize errors
      }
    })();
  }, [showMarkdownPane, showConvertRail, rightTab]);

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden"
      style={{ backgroundColor: "var(--bg-app)", color: "var(--text-primary)" }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void openPdfByFile(f);
          e.target.value = "";
        }}
      />
      <input
        ref={projectInputRef}
        type="file"
        accept=".hdproj,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void openProjectByFile(f);
          e.target.value = "";
        }}
      />

      {/* Top Toolbar */}
      <header
        className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5 border-b px-3 py-1.5"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border)",
        }}
      >
        {/* Left: Sidebar toggle + App Identity + Core Actions */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((v) => !v)}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border cursor-pointer transition-colors"
            style={{
              borderColor: "var(--border)",
              color: "var(--text-secondary)",
              backgroundColor: "var(--bg-subtle)",
            }}
            title={sidebarOpen ? messages.collapseSidebar : messages.expandSidebar}
            aria-label={sidebarOpen ? messages.collapseSidebar : messages.expandSidebar}
          >
            {sidebarOpen ? (
              <PanelLeftClose className="h-4 w-4" />
            ) : (
              <PanelLeftOpen className="h-4 w-4" />
            )}
          </button>

          <div className="flex items-center gap-2 shrink-0">
            <img
              src="/app-icon.png"
              alt="한글담"
              className="h-7 w-7 rounded-md object-cover shrink-0"
              draggable={false}
            />
            <span className="text-[17px] font-bold tracking-tight whitespace-nowrap">{messages.appName}</span>
            <span
              className="text-[11px] font-medium whitespace-nowrap"
              style={{ color: "var(--text-muted)" }}
            >
              {lang === "en" ? "Convert PDF to Hancom HWPX" : "PDF를 한글 파일 HWPX로 변환하기"}
            </span>
          </div>

          {projectName && (
            <>
              <div
                className="h-4 w-px shrink-0"
                style={{ backgroundColor: "var(--border-strong)" }}
              />
              <div
                className="flex items-center gap-1.5 min-w-0 max-w-[260px]"
                title={projectPath || projectName}
              >
                <FolderKanban className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--accent)" }} />
                <span className="truncate text-[12px] font-semibold" style={{ color: "var(--text-primary)" }}>
                  {projectName}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleSaveProject()}
                disabled={savingProject}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium cursor-pointer disabled:opacity-45 whitespace-nowrap"
                style={{
                  borderColor: "var(--border-strong)",
                  backgroundColor: "var(--bg-subtle)",
                  color: "var(--text-primary)",
                }}
                title={messages.saveProjectBtn}
              >
                {savingProject ? (
                  <Loader2 className="h-3 w-3 animate-spin shrink-0" />
                ) : (
                  <Save className="h-3 w-3 shrink-0" />
                )}
                <span>{messages.saveProjectBtn}</span>
              </button>
              {showMarkdownPane && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleSaveHwpx()}
                    disabled={!markdown.trim() || savingHwpx}
                    className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold cursor-pointer disabled:opacity-45 whitespace-nowrap"
                    style={{
                      borderColor: "var(--accent)",
                      backgroundColor: "var(--accent-soft)",
                      color: "var(--accent)",
                    }}
                  >
                    {savingHwpx ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                    ) : (
                      <Download className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>{savingHwpx ? messages.savingHwpx : messages.saveHwpx}</span>
                  </button>
                  {savedHwpxPath && (
                    <button
                      type="button"
                      onClick={() => void revealFileInFolder(savedHwpxPath)}
                      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border cursor-pointer transition-colors"
                      style={{
                        borderColor: "var(--border-strong)",
                        backgroundColor: "var(--bg-surface)",
                        color: "var(--text-primary)",
                      }}
                      title={lang === "en" ? "Open saved folder" : "저장 폴더 열기"}
                      aria-label={lang === "en" ? "Open saved folder" : "저장 폴더 열기"}
                    >
                      <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                    </button>
                  )}
                </>
              )}
            </>
          )}
        </div>

        {/* Right Controls (View Tabs | Lang -> Theme -> Sponsor -> Exit) */}
        <div className="flex flex-wrap items-center gap-1.5 ml-auto">
          {showMarkdownPane && (
            <>
              <div
                className="inline-flex h-8 items-center rounded-lg border p-0.5 shrink-0"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--bg-app)",
                }}
              >
                {(
                  [
                    { id: "edit", label: messages.tabSource },
                    { id: "split", label: messages.tabSplit },
                    { id: "preview", label: messages.tabPreview },
                  ] as const
                ).map((tab) => {
                  const active = rightTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setRightTab(tab.id);
                        if (tab.id === "preview") {
                          setPreviewFitTrigger((n) => n + 1);
                        }
                      }}
                      className="h-6 rounded-md px-2.5 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                      style={{
                        backgroundColor: active ? "var(--bg-surface)" : "transparent",
                        color: active ? "var(--accent)" : "var(--text-secondary)",
                      }}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
              <div
                className="mx-0.5 h-5 w-px shrink-0"
                style={{ backgroundColor: "var(--border-strong)" }}
              />
            </>
          )}

          <button
            type="button"
            onClick={() => setLang((prev) => (prev === "ko" ? "en" : "ko"))}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--bg-subtle)",
              color: "var(--text-primary)",
            }}
            title="언어 변경 / Language"
          >
            <Globe className="h-3.5 w-3.5 shrink-0" />
            <span>{lang === "ko" ? "Kor" : "Eng"}</span>
          </button>

          <button
            type="button"
            onClick={cycleTheme}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium cursor-pointer whitespace-nowrap"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--bg-subtle)",
              color: "var(--text-primary)",
            }}
            title={themeLabel}
          >
            {themeIcon}
            <span>{themeLabel}</span>
          </button>

          <button
            type="button"
            onClick={() => setPrivacyOpen(true)}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium cursor-pointer whitespace-nowrap transition-colors"
            style={{
              borderColor: "var(--border-strong)",
              backgroundColor: "var(--bg-subtle)",
              color: "var(--text-primary)",
            }}
            title={lang === "en" ? "Privacy Policy" : "개인정보 처리방침"}
            aria-label={lang === "en" ? "Privacy Policy" : "개인정보 처리방침"}
          >
            <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
            <span>{lang === "en" ? "Privacy" : "개인정보 처리방침"}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setUpdateOpen(true);
              void checkForUpdates(false);
            }}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px] font-medium cursor-pointer whitespace-nowrap transition-colors"
            style={{
              borderColor: "var(--border-strong)",
              backgroundColor: "var(--bg-subtle)",
              color: "var(--text-primary)",
            }}
            title={messages.checkUpdates}
            aria-label={messages.checkUpdates}
          >
            <Download className="h-3.5 w-3.5 shrink-0" />
            <span>{messages.checkUpdates}</span>
          </button>

          <button
            type="button"
            onClick={() => setSponsorOpen(true)}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border cursor-pointer transition-colors"
            style={{
              borderColor: "var(--border-strong)",
              backgroundColor: "var(--bg-subtle)",
              color: "var(--text-primary)",
            }}
            title={messages.sponsor}
            aria-label={messages.sponsor}
          >
            <SponsorIcon className="h-[18px] w-[18px]" />
          </button>

          <button
            type="button"
            onClick={handleQuitApp}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
            style={{
              borderColor: "var(--danger)",
              backgroundColor: "var(--danger-soft)",
              color: "var(--danger)",
            }}
            title={messages.exitApp}
          >
            <Power className="h-3.5 w-3.5 shrink-0" />
            <span>{messages.exitApp}</span>
          </button>
        </div>
      </header>

      {/* Main Body */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Left Sidebar */}
        {sidebarOpen && (
          <aside
            className="relative z-30 flex w-56 shrink-0 flex-col border-r overflow-visible"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border)",
            }}
          >
            <div className="p-3 border-b space-y-2" style={{ borderColor: "var(--border)" }}>
              {session && (
                <button
                  type="button"
                  onClick={handleResetAll}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium cursor-pointer whitespace-nowrap"
                  style={{
                    borderColor: "var(--border-strong)",
                    backgroundColor: "var(--bg-subtle)",
                    color: "var(--text-primary)",
                  }}
                  title={lang === "en" ? "Reset" : "초기화"}
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                  <span>{lang === "en" ? "Reset" : "초기화"}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleOpenPdfClick()}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[12px] font-semibold cursor-pointer whitespace-nowrap"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                }}
              >
                <FolderOpen className="h-3.5 w-3.5 shrink-0" />
                <span>{messages.openFileBtn}</span>
              </button>
              <button
                type="button"
                onClick={() => setOpenProjectModal(true)}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-semibold cursor-pointer whitespace-nowrap"
                style={{
                  borderColor: "var(--border-strong)",
                  backgroundColor: "var(--bg-subtle)",
                  color: "var(--text-primary)",
                }}
              >
                <FolderKanban className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--accent)" }} />
                <span>{messages.openProjectBtn}</span>
              </button>

              {/* Vision / OCR Engine Selector (Apple Vision on macOS, Gemini API recommended on Windows) */}
              <div
                className="rounded-lg border p-2 space-y-1.5"
                style={{ borderColor: "var(--border)", backgroundColor: "var(--bg-subtle)" }}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className="inline-flex items-center gap-1 text-[12px] font-bold uppercase tracking-wide"
                    style={{ color: "var(--text-muted)" }}
                  >
                    <Sparkles className="h-3 w-3 shrink-0" />
                    <span>{lang === "en" ? "Vision Engine" : "인식 엔진"}</span>
                  </span>
                </div>

                <div
                  className="flex flex-col gap-0.5 rounded-md border p-0.5 text-[12px]"
                  style={{ borderColor: "var(--border)", backgroundColor: "var(--bg-app)" }}
                >
                  {/* Row 1: Default (Local) */}
                  <button
                    type="button"
                    onClick={() => {
                      setVisionSettings((prev) => ({ ...prev, engine: "local" }));
                      setLocalEngineModalOpen(true);
                    }}
                    title={
                      lang === "en"
                        ? `Offline local parser: ${getLocalEngineDisplayName(visionSettings.localParser, lang)} (Click to choose engine)`
                        : `오프라인 기본 엔진: ${getLocalEngineDisplayName(visionSettings.localParser, lang)} (클릭하여 엔진 선택)`
                    }
                    className="w-full rounded py-1 px-1 font-semibold truncate cursor-pointer"
                    style={{
                      backgroundColor:
                        visionSettings.engine === "local" ? "var(--accent)" : "transparent",
                      color:
                        visionSettings.engine === "local"
                          ? "var(--accent-text)"
                          : "var(--text-secondary)",
                    }}
                  >
                    {lang === "en"
                      ? `Local · ${getLocalEngineDisplayName(visionSettings.localParser, lang)}`
                      : `기본 · ${getLocalEngineDisplayName(visionSettings.localParser, lang)}`}
                  </button>

                  {/* Row 2: Apple, Ollama, Gemini */}
                  <div className="grid grid-cols-3 gap-0.5">
                    <button
                      type="button"
                      disabled={!appleVisionAvailable}
                      onClick={() => {
                        setVisionSettings((prev) => ({ ...prev, engine: "apple_vision" }));
                      }}
                      title={
                        appleVisionAvailable
                          ? lang === "en"
                            ? "Built-in macOS Apple Vision OCR (Free, Local)"
                            : "macOS 내장 Apple Vision (무료·로컬 기본 활성)"
                          : lang === "en"
                            ? "macOS only — use Gemini API on Windows"
                            : "macOS 전용 기능입니다 (Windows에서는 Gemini API 권장)"
                      }
                      className="rounded py-1 px-0.5 font-semibold truncate cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      style={{
                        backgroundColor:
                          visionSettings.engine === "apple_vision" ? "var(--accent)" : "transparent",
                        color:
                          visionSettings.engine === "apple_vision"
                            ? "var(--accent-text)"
                            : "var(--text-secondary)",
                      }}
                    >
                      Apple
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setVisionSettings((prev) => ({ ...prev, engine: "ollama" }));
                        setOllamaModalOpen(true);
                      }}
                      title={
                        lang === "en"
                          ? "Local Ollama Vision LLM (Free, 100% offline)"
                          : "로컬 Ollama 비전 LLM (무료·오프라인)"
                      }
                      className="rounded py-1 px-0.5 font-semibold truncate cursor-pointer"
                      style={{
                        backgroundColor:
                          visionSettings.engine === "ollama" ? "var(--accent)" : "transparent",
                        color:
                          visionSettings.engine === "ollama"
                            ? "var(--accent-text)"
                            : "var(--text-secondary)",
                      }}
                    >
                      Ollama
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setVisionSettings((prev) => ({ ...prev, engine: "gemini" }));
                        setGeminiModalOpen(true);
                      }}
                      className="rounded py-1 px-0.5 font-semibold truncate cursor-pointer"
                      style={{
                        backgroundColor:
                          visionSettings.engine === "gemini" ? "var(--accent)" : "transparent",
                        color:
                          visionSettings.engine === "gemini"
                            ? "var(--accent-text)"
                            : "var(--text-secondary)",
                      }}
                    >
                      Gemini
                    </button>
                  </div>
                </div>

                {visionSettings.engine === "ollama" && (
                  <div className="flex items-center justify-between gap-1.5 pt-0.5">
                    <span
                      className="min-w-0 truncate text-[12px] font-medium"
                      style={{ color: "var(--text-secondary)" }}
                      title={visionSettings.ollamaModel}
                    >
                      {visionSettings.ollamaModel}
                    </span>
                    <button
                      type="button"
                      onClick={() => setOllamaModalOpen(true)}
                      className="shrink-0 rounded border px-1.5 py-0.5 text-[12px] font-medium cursor-pointer"
                      style={{
                        borderColor: "var(--border-strong)",
                        backgroundColor: "var(--bg-surface)",
                        color: "var(--accent)",
                      }}
                    >
                      {lang === "en" ? "Model" : "모델 선택"}
                    </button>
                  </div>
                )}

                {visionSettings.engine === "apple_vision" && (
                  <p className="text-[12px] leading-snug" style={{ color: "var(--text-muted)" }}>
                    {lang === "en"
                      ? "macOS Apple Vision active (free, on-device)"
                      : "macOS Apple Vision 기본 활성 · 무료 로컬 처리"}
                  </p>
                )}

                {visionSettings.engine === "local" && (
                  <div className="flex items-center justify-between gap-1.5 pt-0.5">
                    <span
                      className="min-w-0 truncate text-[12px] font-medium"
                      style={{ color: "var(--text-secondary)" }}
                    >
                      {lang === "en" ? "Offline" : "오프라인"}
                    </span>
                    <button
                      type="button"
                      onClick={() => setLocalEngineModalOpen(true)}
                      className="shrink-0 rounded border px-1.5 py-0.5 text-[12px] font-medium cursor-pointer"
                      style={{
                        borderColor: "var(--border-strong)",
                        backgroundColor: "var(--bg-surface)",
                        color: "var(--accent)",
                      }}
                    >
                      {lang === "en" ? "Engine" : "엔진 선택"}
                    </button>
                  </div>
                )}

                {visionSettings.engine === "gemini" && (
                  <div className="flex items-center justify-between gap-1.5 pt-0.5">
                    <span
                      className="min-w-0 truncate text-[12px] font-medium"
                      style={{ color: "var(--text-secondary)" }}
                      title={`${visionSettings.geminiModel} · ${visionSettings.geminiThinkingLevel}`}
                    >
                      {visionSettings.geminiModel.replace("gemini-", "")} · {visionSettings.geminiThinkingLevel}
                    </span>
                    <button
                      type="button"
                      onClick={() => setGeminiModalOpen(true)}
                      className="shrink-0 rounded border px-1.5 py-0.5 text-[12px] font-medium cursor-pointer"
                      style={{
                        borderColor: "var(--border-strong)",
                        backgroundColor: "var(--bg-surface)",
                        color: "var(--accent)",
                      }}
                    >
                      {lang === "en" ? "Setup" : "설정"}
                    </button>
                  </div>
                )}

                {session && (
                  <button
                    type="button"
                    onClick={() => void handleConvert()}
                    disabled={converting || !engineReady}
                    className="mt-1 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-semibold cursor-pointer disabled:opacity-45 whitespace-nowrap"
                    style={
                      showMarkdownPane
                        ? {
                            borderColor: "var(--accent)",
                            backgroundColor: "var(--accent-soft)",
                            color: "var(--accent)",
                          }
                        : {
                            borderColor: "var(--accent)",
                            backgroundColor: "var(--accent)",
                            color: "var(--accent-text)",
                          }
                    }
                    title={
                      showMarkdownPane
                        ? lang === "en"
                          ? "Re-convert with current engine"
                          : "현재 설정된 인식 엔진으로 다시 변환하기"
                        : lang === "en"
                          ? "Start converting with current engine"
                          : "현재 설정된 인식 엔진으로 변환 시작"
                    }
                  >
                    {converting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                    ) : showMarkdownPane ? (
                      <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span>
                      {showMarkdownPane
                        ? lang === "en"
                          ? "Re-convert"
                          : "다시 변환하기"
                        : lang === "en"
                          ? "Start Conversion"
                          : "변환 시작"}
                    </span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-1 flex-col min-h-0 p-3 gap-3 overflow-hidden">
              {/* Recent Projects Section */}
              <div className="flex flex-1 flex-col min-h-0">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[12px] font-bold" style={{ color: "var(--text-muted)" }}>
                    {messages.recentProjects}
                  </span>
                  {recentProjects.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        saveRecentProjects([]);
                        setRecentProjects([]);
                      }}
                      className="inline-flex items-center gap-1 text-[12px] cursor-pointer whitespace-nowrap"
                      style={{ color: "var(--text-muted)" }}
                    >
                      <Trash2 className="h-3 w-3 shrink-0" />
                      <span>{messages.clearRecent}</span>
                    </button>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto space-y-1">
                  {recentProjects.length === 0 ? (
                    <p className="text-[12px] py-2" style={{ color: "var(--text-muted)" }}>
                      {messages.noRecentProjects}
                    </p>
                  ) : (
                    recentProjects.map((item) => {
                      const active = projectPath === item.path;
                      return (
                        <div
                          key={item.id}
                          className="group flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[12px] cursor-pointer transition-colors"
                          style={{
                            backgroundColor: active ? "var(--accent-soft)" : "transparent",
                            color: active ? "var(--accent)" : "var(--text-primary)",
                          }}
                          onClick={() => void openProjectByPath(item.path)}
                          title={item.path}
                        >
                          <FolderKanban className="h-3.5 w-3.5 shrink-0" />
                          <span className="flex-1 truncate">{item.name}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRecentProjects(removeRecentProject(item.id));
                            }}
                            className="opacity-0 group-hover:opacity-100 rounded p-0.5 cursor-pointer"
                            style={{ color: "var(--text-muted)" }}
                            aria-label={messages.removeItem}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Recent PDF Files Section */}
              <div
                className="flex flex-1 flex-col min-h-0 pt-2 border-t"
                style={{ borderColor: "var(--border)" }}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[12px] font-bold" style={{ color: "var(--text-muted)" }}>
                    {messages.recentFiles}
                  </span>
                  {recentFiles.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        saveRecentFiles([]);
                        setRecentFiles([]);
                      }}
                      className="inline-flex items-center gap-1 text-[12px] cursor-pointer whitespace-nowrap"
                      style={{ color: "var(--text-muted)" }}
                    >
                      <Trash2 className="h-3 w-3 shrink-0" />
                      <span>{messages.clearRecent}</span>
                    </button>
                  )}
                </div>

                <div className="flex-1 overflow-y-auto space-y-1">
                  {recentFiles.length === 0 ? (
                    <p className="text-[12px] py-2" style={{ color: "var(--text-muted)" }}>
                      {messages.noRecentFiles}
                    </p>
                  ) : (
                    recentFiles.map((item) => {
                      const active = pdfPath === item.path;
                      return (
                        <div
                          key={item.path}
                          className="group flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[12px] cursor-pointer transition-colors"
                          style={{
                            backgroundColor: active ? "var(--accent-soft)" : "transparent",
                            color: active ? "var(--accent)" : "var(--text-primary)",
                          }}
                          onClick={() => void openPdfByPath(item.path)}
                          title={item.path}
                        >
                          <FileText className="h-3.5 w-3.5 shrink-0" />
                          <span className="flex-1 truncate">{item.name}</span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRecentFiles(removeRecentFile(item.path));
                            }}
                            className="opacity-0 group-hover:opacity-100 rounded p-0.5 cursor-pointer"
                            style={{ color: "var(--text-muted)" }}
                            aria-label={messages.removeItem}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </aside>
        )}

        {/* Center Split Workspace */}
        <div ref={splitContainerRef} className="flex flex-1 min-w-0 min-h-0 overflow-hidden">
          {/* Left Pane: Source PDF Preview */}
          <section
            className={`flex flex-col min-w-0 min-h-0 ${showMarkdownPane ? "shrink-0" : "flex-1"}`}
            style={{
              width: showMarkdownPane ? `${splitRatio * 100}%` : undefined,
              backgroundColor: "var(--bg-app)",
            }}
          >
            {(session || converting) && (
            <div
              className="flex shrink-0 flex-col gap-1.5 border-b px-2.5 py-1.5"
              style={{
                backgroundColor: "var(--bg-subtle)",
                borderColor: "var(--border)",
              }}
            >
              {/* Row 1: Thumb Toggle, Page Nav & Conversion Range (Left) | Zoom Controls (Right) */}
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  {session && (
                    <button
                      type="button"
                      onClick={() => setThumbOpen((v) => !v)}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded border cursor-pointer"
                      style={{
                        borderColor: thumbOpen ? "var(--accent)" : "var(--border)",
                        backgroundColor: thumbOpen ? "var(--accent-soft)" : "var(--bg-surface)",
                        color: thumbOpen ? "var(--accent)" : "var(--text-secondary)",
                      }}
                      title={lang === "en" ? "Toggle Thumbnails" : "썸네일 보기/숨기기"}
                      aria-label={lang === "en" ? "Toggle Thumbnails" : "썸네일 보기/숨기기"}
                    >
                      <Images className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {session ? (
                    <>
                      <button
                        type="button"
                        onClick={() => goToPage(currentPage - 1)}
                        disabled={currentPage <= 1}
                        className="rounded p-1 cursor-pointer disabled:opacity-35"
                        style={{ color: "var(--text-secondary)" }}
                        title={messages.prevPage}
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <input
                        type="text"
                        value={pageInput}
                        onChange={(e) => setPageInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            const n = parseInt(pageInput, 10);
                            if (!Number.isNaN(n)) goToPage(n);
                          }
                        }}
                        className="w-9 rounded border px-1 py-0.5 text-center text-[11px] outline-none"
                        style={{
                          borderColor: "var(--border-strong)",
                          backgroundColor: "var(--bg-surface)",
                          color: "var(--text-primary)",
                        }}
                      />
                      <span className="text-[11px] whitespace-nowrap" style={{ color: "var(--text-muted)" }}>
                        / {session.preflight.page_count}
                      </span>
                      <button
                        type="button"
                        onClick={() => goToPage(currentPage + 1)}
                        disabled={currentPage >= session.preflight.page_count}
                        className="rounded p-1 cursor-pointer disabled:opacity-35"
                        style={{ color: "var(--text-secondary)" }}
                        title={messages.nextPage}
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                      <div className="mx-0.5 h-3.5 w-px shrink-0" style={{ backgroundColor: "var(--border-strong)" }} />
                      <label
                        className="inline-flex items-center gap-1 text-[11px] whitespace-nowrap"
                        style={{ color: "var(--text-muted)" }}
                        title={lang === "en" ? "Page range to convert/export (e.g. 1-3)" : "변환·내보내기할 페이지 범위 (예: 1-3)"}
                      >
                        <span>{lang === "en" ? "Convert Range" : "변환 범위"}</span>
                        <input
                          type="text"
                          value={pagesRange}
                          onChange={(e) => setPagesRange(e.target.value)}
                          placeholder={messages.pagesInputPlaceholder}
                          className="h-[22px] w-24 rounded border px-1.5 text-[11px] outline-none"
                          style={{
                            borderColor: "var(--border-strong)",
                            backgroundColor: "var(--bg-surface)",
                            color: "var(--text-primary)",
                          }}
                        />
                      </label>
                    </>
                  ) : (
                    <span className="text-[12px] font-semibold truncate">{messages.sourcePdfTitle}</span>
                  )}
                </div>
                {session && (
                  <div className="flex flex-wrap items-center gap-0.5 ml-auto">
                    <button
                      type="button"
                      onClick={() => {
                        setPdfFitMode("manual");
                        setPdfZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))));
                      }}
                      className="rounded p-1 cursor-pointer"
                      style={{ color: "var(--text-secondary)" }}
                      title={messages.zoomOut}
                    >
                      <ZoomOut className="h-3.5 w-3.5" />
                    </button>
                    <span className="text-[11px] w-8 text-center whitespace-nowrap" style={{ color: "var(--text-muted)" }}>
                      {pdfFitMode === "width"
                        ? lang === "en"
                          ? "W"
                          : "폭"
                        : pdfFitMode === "height"
                          ? lang === "en"
                            ? "H"
                            : "높이"
                          : `${Math.round(pdfZoom * 100)}%`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setPdfFitMode("manual");
                        setPdfZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))));
                      }}
                      className="rounded p-1 cursor-pointer"
                      style={{ color: "var(--text-secondary)" }}
                      title={messages.zoomIn}
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPdfFitMode("width");
                        setPdfZoom(1);
                      }}
                      className="rounded p-1 cursor-pointer"
                      style={{
                        color: pdfFitMode === "width" ? "var(--accent)" : "var(--text-secondary)",
                        backgroundColor: pdfFitMode === "width" ? "var(--accent-soft)" : "transparent",
                      }}
                      title={lang === "en" ? "Fit Width" : "좌우 폭 맞추기"}
                      aria-label={lang === "en" ? "Fit Width" : "좌우 폭 맞추기"}
                    >
                      <MoveHorizontal className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPdfFitMode("height");
                        setPdfZoom(1);
                      }}
                      className="rounded p-1 cursor-pointer"
                      style={{
                        color: pdfFitMode === "height" ? "var(--accent)" : "var(--text-secondary)",
                        backgroundColor: pdfFitMode === "height" ? "var(--accent-soft)" : "transparent",
                      }}
                      title={lang === "en" ? "Fit Height" : "상하 높이 맞추기"}
                      aria-label={lang === "en" ? "Fit Height" : "상하 높이 맞추기"}
                    >
                      <MoveVertical className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* Row 2: Objects & Capture (Left) | Export Images & Print (Right) */}
              {session && (
                <div
                  className="flex flex-wrap items-center justify-between gap-1.5 border-t pt-1.5"
                  style={{ borderColor: "var(--border)" }}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setObjectMode((v) => !v);
                        setCaptureMode(false);
                        setCaptureDraft(null);
                        setCaptureSelection(null);
                      }}
                      className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium cursor-pointer whitespace-nowrap"
                      style={{
                        borderColor: objectMode ? "var(--accent)" : "var(--border-strong)",
                        backgroundColor: objectMode ? "var(--accent)" : "var(--bg-surface)",
                        color: objectMode ? "var(--accent-text)" : "var(--text-primary)",
                      }}
                      title={
                        lang === "en"
                          ? "Detect PDF objects (tables/images/text) and click or drag to insert"
                          : "PDF 내 표·이미지·텍스트 개체를 클릭/드래그하여 마크다운에 삽입"
                      }
                      aria-label={lang === "en" ? "Select Objects" : "개체 선택"}
                    >
                      <MousePointerClick className="h-3.5 w-3.5 shrink-0" />
                      <span>{lang === "en" ? "Objects" : "개체 선택"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCaptureMode((v) => !v);
                        setObjectMode(false);
                        setCaptureDraft(null);
                        setCaptureSelection(null);
                      }}
                      className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium cursor-pointer whitespace-nowrap"
                      style={{
                        borderColor: captureMode ? "var(--accent)" : "var(--border-strong)",
                        backgroundColor: captureMode ? "var(--accent)" : "var(--bg-surface)",
                        color: captureMode ? "var(--accent-text)" : "var(--text-primary)",
                      }}
                      title={
                        lang === "en"
                          ? "Drag on PDF page to capture & insert image into Markdown"
                          : "PDF 영역을 드래그해 마크다운에 이미지로 삽입"
                      }
                      aria-label={lang === "en" ? "Capture Area" : "영역 캡처"}
                    >
                      <Crop className="h-3.5 w-3.5 shrink-0" />
                      <span>{lang === "en" ? "Capture" : "영역 캡처"}</span>
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 ml-auto">
                    <button
                      type="button"
                      disabled={exportingImages}
                      onClick={() => void handleExportPdfImages()}
                      className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium cursor-pointer whitespace-nowrap disabled:opacity-50"
                      style={{
                        borderColor: "var(--border-strong)",
                        backgroundColor: "var(--bg-surface)",
                        color: "var(--text-primary)",
                      }}
                      title={lang === "en" ? "Export PDF pages as PNG images" : "PDF 페이지를 이미지(PNG) 파일로 저장"}
                      aria-label={lang === "en" ? "Export as Images" : "이미지로 내보내기"}
                    >
                      {exportingImages ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                      ) : (
                        <Images className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>{lang === "en" ? "Export Images" : "이미지로 내보내기"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintPdf}
                      className="inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium cursor-pointer whitespace-nowrap"
                      style={{
                        borderColor: "var(--border-strong)",
                        backgroundColor: "var(--bg-surface)",
                        color: "var(--text-primary)",
                      }}
                      title="PDF 인쇄"
                      aria-label="PDF 인쇄"
                    >
                      <Printer className="h-3.5 w-3.5 shrink-0" />
                      <span>{lang === "en" ? "Print" : "인쇄"}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
            )}

            <div className="flex flex-1 min-h-0 overflow-hidden">
              {/* PowerPoint-style Vertical Thumbnail Strip */}
              {session && thumbOpen && (
                <>
                  <div
                    ref={thumbRailRef}
                    className="shrink-0 overflow-y-auto border-r p-2 space-y-2"
                    style={{
                      width: `${thumbWidth}px`,
                      backgroundColor: "var(--bg-subtle)",
                      borderColor: "var(--border)",
                    }}
                  >
                    {(() => {
                      const hasRangeFilter = pagesRange.trim().length > 0;
                      const includedSet = hasRangeFilter
                        ? new Set(parsePageSelection(pagesRange, session.preflight.page_count))
                        : null;
                      return allPageUrls.map(({ pageNo, thumbUrl }) => {
                        const active = currentPage === pageNo;
                        const inRange = !includedSet || includedSet.has(pageNo);
                        return (
                          <button
                            key={pageNo}
                            type="button"
                            onClick={() => goToPage(pageNo)}
                            className="flex w-full flex-col items-center gap-1 rounded-lg p-1.5 cursor-pointer transition-opacity"
                            style={{
                              backgroundColor: active ? "var(--accent-soft)" : "transparent",
                              outline: active ? "2px solid var(--accent)" : "1px solid transparent",
                              opacity: inRange ? 1 : 0.35,
                            }}
                          >
                            <img
                              src={thumbUrl}
                              alt={`Thumbnail ${pageNo}`}
                              loading="lazy"
                              className="w-full rounded border shadow-2xs bg-white"
                              style={{ borderColor: "var(--border)" }}
                              draggable={false}
                            />
                            <span
                              className="text-[11px] font-semibold"
                              style={{ color: active ? "var(--accent)" : "var(--text-muted)" }}
                            >
                              {pageNo}
                            </span>
                          </button>
                        );
                      });
                    })()}
                  </div>
                  <div
                    className="w-1 shrink-0 cursor-col-resize transition-colors hover:opacity-80"
                    style={{ backgroundColor: "var(--border)" }}
                    onMouseDown={() => {
                      draggingThumbRef.current = true;
                      document.body.style.cursor = "col-resize";
                    }}
                    title={lang === "en" ? "Resize thumbnails" : "썸네일 크기 조절"}
                  />
                </>
              )}

              <div
                ref={pdfScrollRef}
                onScroll={handlePdfScroll}
                className={`flex-1 min-w-0 overflow-auto ${allPageUrls.length > 0 ? "p-0 flex flex-col items-center" : "p-2"}`}
              >
                {allPageUrls.length > 0 ? (
                  <div className="my-auto flex w-full flex-col items-center gap-2">
                    {allPageUrls.map(({ pageNo, url }) => (
                      <div
                        key={pageNo}
                        ref={(el) => {
                          pageRefs.current[pageNo] = el;
                        }}
                        className="mx-auto flex flex-col items-center"
                        style={
                          pdfFitMode === "height"
                            ? { height: "calc(100vh - 108px)" }
                            : { width: `${Math.round(pdfZoom * 100)}%`, maxWidth: "none" }
                        }
                      >
                      <div
                        className={`relative w-full ${captureMode ? "cursor-crosshair" : ""}`}
                        onMouseDown={(e) => {
                          if (!captureMode) return;
                          e.preventDefault();
                          const rect = e.currentTarget.getBoundingClientRect();
                          setCaptureSelection(null);
                          setCaptureDraft({
                            pageNo,
                            startX: e.clientX - rect.left,
                            startY: e.clientY - rect.top,
                            curX: e.clientX - rect.left,
                            curY: e.clientY - rect.top,
                            boxW: rect.width,
                            boxH: rect.height,
                          });
                        }}
                        onMouseMove={(e) => {
                          if (!captureDraft || captureDraft.pageNo !== pageNo) return;
                          const rect = e.currentTarget.getBoundingClientRect();
                          setCaptureDraft((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  curX: Math.max(0, Math.min(rect.width, e.clientX - rect.left)),
                                  curY: Math.max(0, Math.min(rect.height, e.clientY - rect.top)),
                                  boxW: rect.width,
                                  boxH: rect.height,
                                }
                              : null,
                          );
                        }}
                        onMouseUp={() => {
                          if (!captureDraft || captureDraft.pageNo !== pageNo) return;
                          const done = captureDraft;
                          setCaptureDraft(null);
                          const x0 = Math.max(0, Math.min(done.startX, done.curX));
                          const y0 = Math.max(0, Math.min(done.startY, done.curY));
                          const w = Math.abs(done.curX - done.startX);
                          const h = Math.abs(done.curY - done.startY);
                          if (w >= 8 && h >= 8 && done.boxW > 0 && done.boxH > 0) {
                            setCaptureSelection({
                              pageNo: done.pageNo,
                              x0Pct: (x0 / done.boxW) * 100,
                              y0Pct: (y0 / done.boxH) * 100,
                              wPct: (w / done.boxW) * 100,
                              hPct: (h / done.boxH) * 100,
                            });
                          }
                        }}
                      >
                        <img
                          ref={(el) => {
                            pageImgRefs.current[pageNo] = el;
                          }}
                          src={url}
                          alt={`PDF page ${pageNo}`}
                          crossOrigin="anonymous"
                          loading="lazy"
                          className={
                            pdfFitMode === "height"
                              ? "block h-full w-auto max-w-none object-contain"
                              : "block w-full"
                          }
                          style={{
                            border: captureMode ? "2px solid var(--accent)" : "none",
                            backgroundColor: "#ffffff",
                          }}
                          draggable={false}
                        />
                        {objectMode &&
                          (pageObjectsMap[pageNo] || []).map((obj) => {
                            const palette =
                              obj.kind === "table"
                                ? { border: "#059669", bg: "rgba(16, 185, 129, 0.14)", badge: "#059669" }
                                : obj.kind === "image" || obj.kind === "vector"
                                  ? { border: "#2563eb", bg: "rgba(37, 99, 235, 0.14)", badge: "#2563eb" }
                                  : { border: "#d97706", bg: "rgba(217, 119, 6, 0.10)", badge: "#d97706" };
                            return (
                              <button
                                key={obj.id}
                                type="button"
                                draggable={obj.kind === "text" || obj.kind === "table"}
                                onDragStart={(e) => {
                                  if (obj.markdown) {
                                    e.dataTransfer.setData("text/plain", `\n\n${obj.markdown}\n\n`);
                                  }
                                }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleInsertPageObject(pageNo, obj);
                                }}
                                title={`${obj.label} — ${lang === "en" ? "Click or drag to insert" : "클릭 또는 드래그하여 마크다운 삽입"}`}
                                className="group absolute rounded-xs border transition-opacity hover:opacity-100 cursor-pointer"
                                style={{
                                  left: `${obj.x0_pct}%`,
                                  top: `${obj.y0_pct}%`,
                                  width: `${obj.w_pct}%`,
                                  height: `${obj.h_pct}%`,
                                  borderColor: palette.border,
                                  backgroundColor: palette.bg,
                                  opacity: 0.78,
                                }}
                              >
                                <span
                                  className="pointer-events-none absolute -top-4 left-0 hidden rounded px-1 py-0 text-[11px] font-bold text-white shadow-xs group-hover:inline-block whitespace-nowrap"
                                  style={{ backgroundColor: palette.badge }}
                                >
                                  {obj.label}
                                </span>
                              </button>
                            );
                          })}
                        {captureDraft && captureDraft.pageNo === pageNo && (
                          <div
                            className="pointer-events-none absolute border-2 rounded-xs"
                            style={{
                              borderColor: "var(--accent)",
                              backgroundColor: "rgba(37, 99, 235, 0.18)",
                              left: Math.min(captureDraft.startX, captureDraft.curX),
                              top: Math.min(captureDraft.startY, captureDraft.curY),
                              width: Math.abs(captureDraft.curX - captureDraft.startX),
                              height: Math.abs(captureDraft.curY - captureDraft.startY),
                            }}
                          />
                        )}
                        {captureMode && captureSelection && captureSelection.pageNo === pageNo && (
                          <div
                            className="absolute border-2 rounded-xs cursor-move"
                            style={{
                              borderColor: "var(--accent)",
                              backgroundColor: "rgba(37, 99, 235, 0.14)",
                              left: `${captureSelection.x0Pct}%`,
                              top: `${captureSelection.y0Pct}%`,
                              width: `${captureSelection.wPct}%`,
                              height: `${captureSelection.hPct}%`,
                            }}
                            onMouseDown={(e) => startAdjustCaptureSelection("move", pageNo, e)}
                          >
                            {/* Floating Capture Button outside selection */}
                            <div
                              className="absolute left-0 z-20 flex items-center gap-1"
                              style={
                                captureSelection.y0Pct < 8 &&
                                captureSelection.y0Pct + captureSelection.hPct <= 92
                                  ? { top: "calc(100% + 6px)" }
                                  : { bottom: "calc(100% + 6px)" }
                              }
                              onMouseDown={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  finalizeCaptureSelection(captureSelection);
                                }}
                                className="inline-flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-semibold shadow-md cursor-pointer whitespace-nowrap"
                                style={{
                                  backgroundColor: "var(--accent)",
                                  color: "var(--accent-text)",
                                }}
                              >
                                <Crop className="h-3 w-3 shrink-0" />
                                <span>{lang === "en" ? "Capture" : "캡처하기"}</span>
                              </button>
                              <button
                                type="button"
                                disabled={extractingTable}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleExtractTableFromSelection(captureSelection);
                                }}
                                className="inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-semibold shadow-md cursor-pointer disabled:opacity-50 whitespace-nowrap"
                                style={{
                                  borderColor: "var(--border-strong)",
                                  backgroundColor: "var(--bg-surface)",
                                  color: "var(--text-primary)",
                                }}
                                title={
                                  lang === "en"
                                    ? "Split region into table columns/rows and open table editor"
                                    : "선택 영역을 좌표 기준으로 행·열 분리해 표 편집기로 열기"
                                }
                              >
                                {extractingTable ? (
                                  <Loader2 className="h-3 w-3 animate-spin shrink-0" />
                                ) : (
                                  <Table className="h-3 w-3 shrink-0" style={{ color: "var(--accent)" }} />
                                )}
                                <span>{lang === "en" ? "To Table" : "표로 변환"}</span>
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setCaptureSelection(null);
                                }}
                                className="inline-flex h-6 w-6 items-center justify-center rounded-md border shadow-sm cursor-pointer"
                                style={{
                                  borderColor: "var(--border-strong)",
                                  backgroundColor: "var(--bg-surface)",
                                  color: "var(--text-secondary)",
                                }}
                                title={lang === "en" ? "Cancel selection" : "영역 취소"}
                                aria-label={lang === "en" ? "Cancel selection" : "영역 취소"}
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </div>

                            {/* Edge hit zones */}
                            <div
                              onMouseDown={(e) => startAdjustCaptureSelection("n", pageNo, e)}
                              className="absolute -top-1.5 left-2 right-2 h-3 cursor-ns-resize"
                            />
                            <div
                              onMouseDown={(e) => startAdjustCaptureSelection("s", pageNo, e)}
                              className="absolute -bottom-1.5 left-2 right-2 h-3 cursor-ns-resize"
                            />
                            <div
                              onMouseDown={(e) => startAdjustCaptureSelection("w", pageNo, e)}
                              className="absolute -left-1.5 top-2 bottom-2 w-3 cursor-ew-resize"
                            />
                            <div
                              onMouseDown={(e) => startAdjustCaptureSelection("e", pageNo, e)}
                              className="absolute -right-1.5 top-2 bottom-2 w-3 cursor-ew-resize"
                            />

                            {/* 4 Corner Handles */}
                            <div
                              onMouseDown={(e) => startAdjustCaptureSelection("nw", pageNo, e)}
                              className="absolute -top-1.5 -left-1.5 h-3 w-3 rounded-xs border-2 bg-white shadow-xs cursor-nwse-resize"
                              style={{ borderColor: "var(--accent)" }}
                            />
                            <div
                              onMouseDown={(e) => startAdjustCaptureSelection("ne", pageNo, e)}
                              className="absolute -top-1.5 -right-1.5 h-3 w-3 rounded-xs border-2 bg-white shadow-xs cursor-nesw-resize"
                              style={{ borderColor: "var(--accent)" }}
                            />
                            <div
                              onMouseDown={(e) => startAdjustCaptureSelection("sw", pageNo, e)}
                              className="absolute -bottom-1.5 -left-1.5 h-3 w-3 rounded-xs border-2 bg-white shadow-xs cursor-nesw-resize"
                              style={{ borderColor: "var(--accent)" }}
                            />
                            <div
                              onMouseDown={(e) => startAdjustCaptureSelection("se", pageNo, e)}
                              className="absolute -bottom-1.5 -right-1.5 h-3 w-3 rounded-xs border-2 bg-white shadow-xs cursor-nwse-resize"
                              style={{ borderColor: "var(--accent)" }}
                            />

                            {/* 4 Edge Midpoint Handles */}
                            <div
                              onMouseDown={(e) => startAdjustCaptureSelection("n", pageNo, e)}
                              className="absolute -top-1 left-1/2 -translate-x-1/2 h-2 w-5 rounded-full border-2 bg-white shadow-xs cursor-ns-resize"
                              style={{ borderColor: "var(--accent)" }}
                            />
                            <div
                              onMouseDown={(e) => startAdjustCaptureSelection("s", pageNo, e)}
                              className="absolute -bottom-1 left-1/2 -translate-x-1/2 h-2 w-5 rounded-full border-2 bg-white shadow-xs cursor-ns-resize"
                              style={{ borderColor: "var(--accent)" }}
                            />
                            <div
                              onMouseDown={(e) => startAdjustCaptureSelection("w", pageNo, e)}
                              className="absolute -left-1 top-1/2 -translate-y-1/2 w-2 h-5 rounded-full border-2 bg-white shadow-xs cursor-ew-resize"
                              style={{ borderColor: "var(--accent)" }}
                            />
                            <div
                              onMouseDown={(e) => startAdjustCaptureSelection("e", pageNo, e)}
                              className="absolute -right-1 top-1/2 -translate-y-1/2 w-2 h-5 rounded-full border-2 bg-white shadow-xs cursor-ew-resize"
                              style={{ borderColor: "var(--accent)" }}
                            />
                          </div>
                        )}
                      </div>
                        <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                          {pageNo} / {allPageUrls.length}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex h-full min-h-full items-stretch justify-center">
                    <WelcomeInfographic
                      lang={lang}
                      onOpenPdf={() => void handleOpenPdfClick()}
                      onOpenProject={() => setOpenProjectModal(true)}
                    />
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Side Convert Button Rail: Arrow-shaped button right of PDF preview */}
          {showConvertRail && (
            <div
              className="flex w-52 shrink-0 items-center justify-center border-l px-3"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border)",
              }}
            >
              <button
                type="button"
                onClick={() => void handleConvert()}
                disabled={!engineReady || converting}
                className="relative flex h-40 w-full items-center justify-center cursor-pointer disabled:opacity-45 transition-transform hover:scale-[1.03] active:scale-[0.98]"
                style={{
                  filter: "drop-shadow(0 6px 14px rgba(37, 99, 235, 0.28))",
                }}
              >
                <span
                  className="flex h-full w-full flex-col items-center justify-center gap-1.5 pr-9"
                  style={{
                    background: "linear-gradient(135deg, var(--accent), #1d4ed8)",
                    color: "#ffffff",
                    clipPath:
                      "polygon(0% 20%, 66% 20%, 66% 4%, 100% 50%, 66% 96%, 66% 80%, 0% 80%)",
                  }}
                >
                  <span
                    className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-wide"
                    style={{
                      backgroundColor: "rgba(255, 255, 255, 0.22)",
                      color: "#ffffff",
                    }}
                  >
                    {lang === "en" ? "NEXT STEP" : "다음 단계"}
                  </span>
                  <span className="text-[20px] font-bold leading-tight whitespace-nowrap">
                    {messages.convertToMd}
                  </span>
                </span>
              </button>
            </div>
          )}

          {/* Resizer & Right Pane: Shown after conversion starts or markdown exists */}
          {showMarkdownPane && (
            <>
              <div
                className="w-1.5 shrink-0 cursor-col-resize transition-colors"
                style={{ backgroundColor: "var(--border)" }}
                onMouseDown={() => {
                  draggingSplitRef.current = true;
                  document.body.style.cursor = "col-resize";
                }}
              />

              <section
                className="flex flex-1 flex-col min-w-0 min-h-0"
                style={{ backgroundColor: "var(--bg-surface)" }}
              >
            {converting && (
              <div
                className="flex items-center gap-2 border-b px-4 py-2 text-[11px]"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--accent-soft)",
                  color: "var(--accent)",
                }}
              >
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                <span className="truncate">{job?.stage || messages.converting}</span>
              </div>
            )}

            <div className="flex flex-1 min-h-0 overflow-hidden">
              {!markdown && !converting ? (
                <div className="m-auto text-center max-w-xs space-y-2 p-4">
                  <FileCode2 className="h-10 w-10 mx-auto" style={{ color: "var(--text-muted)" }} />
                  <div className="text-[14px] font-bold">{messages.noMdTitle}</div>
                  <p className="text-[12px] leading-relaxed" style={{ color: "var(--text-muted)" }}>
                    {messages.noMdDesc}
                  </p>
                </div>
              ) : (
                <>
                  {(rightTab === "edit" || rightTab === "split") && (
                    <div className="flex flex-1 flex-col min-w-0 min-h-0 overflow-hidden">
                      <EditorToolbar
                        title={messages.markdownTitle}
                        onAction={(action: ToolbarAction) => editorRef.current?.applyFormat(action)}
                        rightAction={
                          <button
                            type="button"
                            onClick={() => void handleSaveMd()}
                            disabled={!markdown.trim()}
                            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium cursor-pointer disabled:opacity-45 whitespace-nowrap"
                            style={{
                              borderColor: "var(--border-strong)",
                              backgroundColor: "var(--bg-surface)",
                              color: "var(--text-primary)",
                            }}
                          >
                            <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                            <span>{messages.saveMd}</span>
                          </button>
                        }
                      />
                      <div className="flex-1 min-h-0 overflow-hidden">
                        <MarkdownEditor
                          ref={editorRef}
                          value={markdown}
                          onChange={setMarkdown}
                          onLineClick={handleMarkdownLineClick}
                          onImagePaste={(file) =>
                            saveImageAsAssetMarkdown(file, "붙여넣은 이미지", "paste")
                          }
                        />
                      </div>
                    </div>
                  )}
                  {rightTab === "split" && (
                    <div
                      className="w-1.5 shrink-0 cursor-col-resize border-x transition-colors"
                      style={{
                        backgroundColor: "var(--bg-subtle)",
                        borderColor: "var(--border-strong)",
                      }}
                      onMouseDown={() => {
                        draggingPreviewSplitRef.current = true;
                        document.body.style.cursor = "col-resize";
                      }}
                    />
                  )}
                  {(rightTab === "preview" || rightTab === "split") && (
                    <div
                      className={`min-w-0 min-h-0 overflow-hidden ${rightTab === "split" ? "shrink-0" : "flex-1"}`}
                      style={
                        rightTab === "split"
                          ? {
                              width: `${(previewRatio / Math.max(0.25, 1 - splitRatio)) * 100}%`,
                            }
                          : undefined
                      }
                    >
                      <MarkdownPreview
                        markdown={markdown}
                        assetBaseUrl={assetBaseUrl}
                        embeddedAssets={projectAssets}
                        pageSettings={pageSettings}
                        lang={lang}
                        fitWidthTrigger={previewFitTrigger}
                        onChangePageSettings={setPageSettings}
                        onMatchPdf={isDifferentFromDetectedPdf ? handleMatchDetectedPdf : null}
                        onSaveHwpx={() => void handleSaveHwpx()}
                        savingHwpx={savingHwpx}
                        savedHwpxPath={savedHwpxPath}
                        onOpenHwpxFolder={() => {
                          if (!savedHwpxPath) return;
                          void revealFileInFolder(savedHwpxPath).catch((err) => {
                            showToast(err instanceof Error ? err.message : String(err), "error");
                          });
                        }}
                        onEditTable={(index, html) =>
                          setTableEdit({ open: true, index, html })
                        }
                        onRevealSource={handleRevealSource}
                      />
                    </div>
                  )}
                </>
              )}
            </div>
              </section>
            </>
          )}
        </div>
      </div>

      {/* Status Bar */}
      <footer
        className="flex h-7 shrink-0 items-center justify-between border-t px-3 text-[11px]"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border)",
          color: "var(--text-muted)",
        }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="h-2 w-2 rounded-full shrink-0"
            style={{
              backgroundColor: engineReady ? "var(--success)" : "var(--danger)",
            }}
          />
          <span className="truncate">
            {engineReady
              ? messages.engineReady
              : sidecarStatus?.message || messages.engineStarting}
          </span>
          {!engineReady && isTauriRuntime() && (
            <button
              type="button"
              onClick={() => void restartSidecar()}
              className="inline-flex items-center gap-1 font-medium cursor-pointer whitespace-nowrap"
              style={{ color: "var(--accent)" }}
            >
              <RefreshCw className="h-3 w-3 shrink-0" />
              <span>{messages.engineRetry}</span>
            </button>
          )}
        </div>
        <div className="flex items-center gap-3 shrink-0">
          {toast && (
            <span
              className="font-medium"
              style={{
                color:
                  toast.tone === "success"
                    ? "var(--success)"
                    : toast.tone === "error"
                      ? "var(--danger)"
                      : "var(--accent)",
              }}
            >
              {toast.text}
            </span>
          )}
          <span>v{appVersion}</span>
        </div>
      </footer>

      {/* Modals */}
      <EngineStartupModal
        open={!engineReady}
        status={sidecarStatus}
        messages={messages}
        onRetry={() => void restartSidecar()}
      />
      <PdfLoadingModal open={loadingPdf.open} fileName={loadingPdf.name} lang={lang} />
      <ConvertingModal
        open={converting}
        job={job}
        fileName={session?.file_name}
        lang={lang}
        isOllama={visionSettings.engine === "ollama"}
        celebrating={celebrating}
        cancelling={cancellingConvert}
        onCancel={() => void handleCancelConvert()}
        onCelebrationDone={() => {
          setCelebrating(false);
          setConverting(false);
          setConvertDoneOpen(true);
          showToast(messages.convertDoneToast, "success");
        }}
      />
      <ConvertDoneModal
        open={convertDoneOpen}
        lang={lang}
        onClose={() => setConvertDoneOpen(false)}
      />
      <UnsavedChangesModal
        open={unsavedModalOpen}
        lang={lang}
        busy={savingBeforeClose}
        onSaveAndContinue={handleSaveBeforeClose}
        onDiscardAndContinue={handleDiscardBeforeClose}
        onCancel={handleCancelBeforeClose}
      />
      <LocalEngineModal
        open={localEngineModalOpen}
        lang={lang}
        engineReady={engineReady}
        selectedEngine={visionSettings.localParser}
        onSelect={(localParser) =>
          setVisionSettings((prev) => ({
            ...prev,
            engine: "local",
            localParser,
          }))
        }
        onClose={() => setLocalEngineModalOpen(false)}
      />
      <GeminiModal
        open={geminiModalOpen}
        lang={lang}
        engineReady={engineReady}
        apiKey={visionSettings.geminiApiKey}
        model={visionSettings.geminiModel}
        thinkingLevel={visionSettings.geminiThinkingLevel}
        onSave={(geminiApiKey, geminiModel, geminiThinkingLevel) =>
          setVisionSettings((prev) => ({
            ...prev,
            engine: "gemini",
            geminiApiKey,
            geminiModel,
            geminiThinkingLevel,
          }))
        }
        onClose={() => setGeminiModalOpen(false)}
      />
      <OllamaModal
        open={ollamaModalOpen}
        lang={lang}
        engineReady={engineReady}
        ollamaUrl={visionSettings.ollamaUrl}
        ollamaModel={visionSettings.ollamaModel}
        onSave={(ollamaUrl, ollamaModel) =>
          setVisionSettings((prev) => ({
            ...prev,
            engine: "ollama",
            ollamaUrl,
            ollamaModel,
          }))
        }
        onClose={() => setOllamaModalOpen(false)}
      />
      <DraggableModal
        open={Boolean(geminiTestError)}
        title={lang === "en" ? "Gemini Connection Failed" : "Gemini 연결 테스트 실패"}
        subtitle={visionSettings.geminiModel}
        maxWidthClass="max-w-lg"
        inlineHeader
        closeLabel={lang === "en" ? "Close" : "닫기"}
        onClose={() => setGeminiTestError(null)}
        icon={<AlertTriangle className="h-5 w-5 shrink-0" style={{ color: "var(--danger)" }} />}
      >
        <div className="p-5 space-y-4">
          <div
            className="selectable-text rounded-xl border p-4 text-[13px] leading-relaxed whitespace-pre-line break-words max-h-[260px] overflow-y-auto"
            style={{
              borderColor: "var(--danger)",
              backgroundColor: "var(--bg-subtle)",
              color: "var(--text-primary)",
            }}
          >
            {geminiTestError}
          </div>
          <p className="text-[12px] leading-relaxed" style={{ color: "var(--text-secondary)", wordBreak: "keep-all" }}>
            {lang === "en"
              ? "Please verify your API key, billing/free-tier quota, and whether the selected model is available for your account. If the issue persists, try Gemini 3.5 Flash-Lite or switch to Apple Vision / Local Engine."
              : "API 키와 할당량(무료 등급/유료 결제 여부), 선택한 모델의 계정 지원 여부를 확인해 주세요. 문제가 계속되면 Gemini 3.5 Flash-Lite로 변경하거나 Apple Vision / 기본 엔진을 사용해 주세요."}
          </p>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setGeminiTestError(null)}
              className="rounded-lg px-5 py-2 text-[13px] font-semibold cursor-pointer"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
            >
              {lang === "en" ? "OK" : "확인"}
            </button>
          </div>
        </div>
      </DraggableModal>
      <DraggableModal
        open={Boolean(convertError)}
        title={lang === "en" ? "Conversion Failed" : "변환 실패 안내"}
        subtitle={
          visionSettings.engine === "gemini"
            ? lang === "en"
              ? "Gemini API error response"
              : "Gemini API 반환 오류"
            : lang === "en"
              ? "An error occurred during conversion"
              : "변환 중 오류가 발생했습니다"
        }
        maxWidthClass="max-w-lg"
        inlineHeader
        closeLabel={lang === "en" ? "Close" : "닫기"}
        onClose={() => setConvertError(null)}
        icon={<AlertTriangle className="h-5 w-5 shrink-0" style={{ color: "var(--danger)" }} />}
      >
        <div className="p-5 space-y-4">
          <div
            className="selectable-text rounded-xl border p-4 text-[13px] leading-relaxed whitespace-pre-line break-words max-h-[300px] overflow-y-auto"
            style={{
              borderColor: "var(--danger)",
              backgroundColor: "var(--bg-subtle)",
              color: "var(--text-primary)",
            }}
          >
            {convertError}
          </div>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                if (!convertError) return;
                void navigator.clipboard?.writeText(convertError).then(() => {
                  showToast(
                    lang === "en" ? "Error message copied." : "오류 메시지를 복사했습니다.",
                    "success",
                  );
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border px-4 py-2 text-[13px] font-medium cursor-pointer"
              style={{
                borderColor: "var(--border-strong)",
                backgroundColor: "var(--bg-surface)",
                color: "var(--text-primary)",
              }}
            >
              <Copy className="h-3.5 w-3.5" />
              <span>{lang === "en" ? "Copy Message" : "오류 복사"}</span>
            </button>
            <button
              type="button"
              onClick={() => setConvertError(null)}
              className="rounded-lg px-5 py-2 text-[13px] font-semibold cursor-pointer"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
            >
              {lang === "en" ? "OK" : "확인"}
            </button>
          </div>
        </div>
      </DraggableModal>
      <CaptureEditModal
        open={captureEdit.open}
        sourceDataUrl={captureEdit.dataUrl}
        pageNo={captureEdit.pageNo}
        lang={lang}
        onClose={() => setCaptureEdit({ open: false, dataUrl: null, pageNo: 1 })}
        onCopied={() =>
          showToast(
            lang === "en"
              ? "Image copied. Paste (Cmd+V) into Markdown editor."
              : "이미지를 복사했습니다. 원문 편집 창에 붙여넣기(⌘V) 하세요.",
            "success",
          )
        }
        onInsertDirect={async (alt, blob, fallbackDataUrl) => {
          const snippet = await saveImageAsAssetMarkdown(
            blob,
            alt,
            `p${captureEdit.pageNo}`,
            fallbackDataUrl,
          );
          if (!snippet) return;
          if (markdown.length > 0 && editorRef.current) {
            editorRef.current.insertText(snippet);
          } else {
            setMarkdown((prev) => `${prev ? prev.trimEnd() : ""}${snippet}`.trimStart());
          }
          showToast(
            lang === "en"
              ? "Captured image saved to assets & inserted."
              : "캡처 이미지를 ./assets/ 폴더에 저장하고 마크다운에 삽입했습니다.",
            "success",
          );
        }}
      />
      <TableEditorModal
        open={tableEdit.open}
        initialHtml={tableEdit.html}
        lang={lang}
        pdfPages={allPageUrls.map(({ pageNo, url }) => ({ pageNo, url }))}
        initialPageNo={currentPage}
        onClose={() => setTableEdit({ open: false, index: -1, html: "" })}
        onApply={(nextHtml) => {
          if (tableEdit.index >= 0) {
            setMarkdown((prev) => replaceNthTableInMarkdown(prev, tableEdit.index, nextHtml));
            showToast(
              lang === "en" ? "Table updated." : "표 서식 변경 사항을 반영했습니다.",
              "success",
            );
          } else {
            insertSnippetIntoMarkdown(`\n\n${nextHtml}\n\n`);
            showToast(
              lang === "en" ? "Table inserted into Markdown." : "변환된 표를 마크다운에 삽입했습니다.",
              "success",
            );
          }
        }}
      />
      <OpenProjectModal
        open={openProjectModal}
        lang={lang}
        recentProjects={recentProjects}
        onClose={() => setOpenProjectModal(false)}
        onBrowseProject={handleBrowseProject}
        onOpenProjectPath={openProjectByPath}
        onRemoveRecent={(idOrPath) => setRecentProjects(removeRecentProject(idOrPath))}
      />
      <SponsorModal open={sponsorOpen} messages={messages} onClose={() => setSponsorOpen(false)} />
      <UpdateModal
        open={updateOpen}
        appVersion={appVersion}
        checking={updateChecking}
        updateInfo={updateInfo}
        messages={messages}
        onCheckAgain={() => void checkForUpdates(false)}
        onClose={() => setUpdateOpen(false)}
      />
      <ShortcutsModal open={shortcutsOpen} messages={messages} onClose={() => setShortcutsOpen(false)} />
      <PrivacyPolicyModal open={privacyOpen} lang={lang} onClose={() => setPrivacyOpen(false)} />
    </div>
  );
}

export default App;
