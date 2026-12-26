import React, { useEffect, useMemo, useRef, useState } from "react";
import { FileDown, FolderOpen, Loader2, MoveHorizontal, RotateCcw, ZoomIn, ZoomOut } from "lucide-react";
import { renderMarkdown } from "../lib/markdown";
import { getMessages, type Lang } from "../lib/i18n";
import {
  MM_TO_PX,
  PAPER_DIMENSIONS_MM,
  PRESENTATION_DIMENSIONS_MM,
  getEffectivePageSizePx,
  type Orientation,
  type PageLayoutMode,
  type PaperSize,
  type PresentationRatio,
  type PrintSettings,
} from "../types/print";

interface MarkdownPreviewProps {
  markdown: string;
  assetBaseUrl?: string | null;
  embeddedAssets?: Record<string, string> | null;
  pageSettings: PrintSettings;
  lang?: Lang;
  fitWidthTrigger?: number;
  onChangePageSettings?: (updater: (prev: PrintSettings) => PrintSettings) => void;
  onMatchPdf?: (() => void) | null;
  onSaveHwpx?: () => void;
  savingHwpx?: boolean;
  savedHwpxPath?: string | null;
  onOpenHwpxFolder?: () => void;
  onEditTable?: (tableIndex: number, tableHtml: string) => void;
  onRevealSource?: (snippet: string) => void;
}

const PAPER_SIZES = Object.keys(PAPER_DIMENSIONS_MM) as PaperSize[];
const PRESENTATION_RATIOS = Object.keys(PRESENTATION_DIMENSIONS_MM) as PresentationRatio[];

export const MarkdownPreview: React.FC<MarkdownPreviewProps> = ({
  markdown,
  assetBaseUrl,
  embeddedAssets,
  pageSettings,
  lang = "ko",
  fitWidthTrigger = 0,
  onChangePageSettings,
  onMatchPdf,
  onSaveHwpx,
  savingHwpx = false,
  savedHwpxPath,
  onOpenHwpxFolder,
  onEditTable,
  onRevealSource,
}) => {
  const messages = useMemo(() => getMessages(lang), [lang]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pageRef = useRef<HTMLDivElement | null>(null);

  const [fitMode, setFitMode] = useState<"width" | "manual">("width");
  const [manualZoom, setManualZoom] = useState(1);
  const [containerWidth, setContainerWidth] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);

  useEffect(() => {
    if (fitWidthTrigger > 0) {
      setFitMode("width");
      setManualZoom(1);
    }
  }, [fitWidthTrigger]);

  const { widthPx: pageWidthPx, heightPx: pageHeightPx } = useMemo(
    () => getEffectivePageSizePx(pageSettings),
    [pageSettings],
  );

  const renderedHtml = useMemo(() => {
    if (!markdown.trim()) return "";
    const { html } = renderMarkdown(markdown, {});
    const base = assetBaseUrl ? assetBaseUrl.replace(/\/$/, "") : null;
    if (!base && (!embeddedAssets || Object.keys(embeddedAssets).length === 0)) return html;
    // Rewrite relative image src attributes using embedded project assets first, then local engine assets
    return html.replace(
      /(<img\b[^>]*\bsrc\s*=\s*["'])(?!https?:|data:|blob:|\/)([^"']+)(["'])/gi,
      (_match, prefix: string, src: string, suffix: string) => {
        const embedded =
          embeddedAssets?.[src] ?? embeddedAssets?.[src.replace(/^\.?\//, "")];
        if (embedded) {
          return `${prefix}${embedded}${suffix}`;
        }
        if (!base) return `${prefix}${src}${suffix}`;
        const clean = src.replace(/^\.?\//, "").replace(/^assets\//, "");
        return `${prefix}${base}/${clean}${suffix}`;
      },
    );
  }, [markdown, assetBaseUrl, embeddedAssets]);

  // Observe preview viewport width for Fit-to-Width calculation
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => setContainerWidth(el.clientWidth);
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Observe unscaled page height so the scaled wrapper reserves exact vertical scroll space
  useEffect(() => {
    const el = pageRef.current;
    if (!el) return;
    const update = () => setContentHeight(el.scrollHeight || el.offsetHeight || pageHeightPx);
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [renderedHtml, pageWidthPx, pageHeightPx]);

  const effectiveScale = useMemo(() => {
    if (fitMode === "width") {
      if (containerWidth <= 0) return 1;
      const available = Math.max(180, containerWidth - 32);
      return Math.min(2.0, Math.max(0.25, available / pageWidthPx));
    }
    return manualZoom;
  }, [fitMode, containerWidth, pageWidthPx, manualZoom]);

  const padTopPx = Math.round(Math.max(20, Math.min(110, pageSettings.margins.top * MM_TO_PX)));
  const padRightPx = Math.round(Math.max(20, Math.min(110, pageSettings.margins.right * MM_TO_PX)));
  const padBottomPx = Math.round(Math.max(20, Math.min(110, pageSettings.margins.bottom * MM_TO_PX)));
  const padLeftPx = Math.round(Math.max(20, Math.min(110, pageSettings.margins.left * MM_TO_PX)));

  const scaledWidth = Math.round(pageWidthPx * effectiveScale);
  const scaledHeight = Math.round(Math.max(pageHeightPx, contentHeight) * effectiveScale);

  const handleZoomStep = (delta: number) => {
    const base = fitMode === "width" ? effectiveScale : manualZoom;
    const next = Math.min(2.5, Math.max(0.25, Number((base + delta).toFixed(2))));
    setFitMode("manual");
    setManualZoom(next);
  };

  const handleSetLayoutMode = (mode: PageLayoutMode) => {
    if (!onChangePageSettings) return;
    onChangePageSettings((prev) => ({
      ...prev,
      layoutMode: mode,
      orientation: mode === "presentation" ? "landscape" : prev.orientation,
    }));
  };

  const handleSetOrientation = (orientation: Orientation) => {
    if (!onChangePageSettings) return;
    onChangePageSettings((prev) => ({ ...prev, orientation }));
  };

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    const tableEl = target.closest("table");
    if (tableEl && onEditTable) {
      const root = e.currentTarget;
      const allTables = Array.from(root.querySelectorAll("table"));
      const idx = allTables.indexOf(tableEl);
      if (idx >= 0) {
        onEditTable(idx, tableEl.outerHTML);
        return;
      }
    }

    if (onRevealSource) {
      const block = target.closest("h1, h2, h3, h4, h5, h6, p, blockquote, li, pre, img");
      if (block) {
        if (block.tagName.toLowerCase() === "img") {
          const alt = (block as HTMLImageElement).getAttribute("alt") || "";
          if (alt) onRevealSource(alt);
        } else {
          const text = (block.textContent || "").trim().replace(/\s+/g, " ");
          if (text) onRevealSource(text);
        }
      }
    }
  };

  const specSummary =
    pageSettings.layoutMode === "presentation"
      ? `${pageSettings.presentationRatio} · ${
          pageSettings.orientation === "landscape"
            ? messages.orientationLandscape
            : messages.orientationPortrait
        }`
      : `${pageSettings.paperSize} · ${
          pageSettings.orientation === "landscape"
            ? messages.orientationLandscape
            : messages.orientationPortrait
        }`;

  return (
    <div className="flex h-full w-full flex-col min-w-0 min-h-0 overflow-hidden">
      {/* Preview Toolbar: Page Setup Quick Controls + Zoom Controls */}
      <div
        className="flex min-h-10 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b px-2.5 py-1.5 select-none shrink-0"
        style={{
          backgroundColor: "var(--bg-subtle)",
          borderColor: "var(--border)",
        }}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className="text-[12px] font-semibold whitespace-nowrap shrink-0"
            style={{ color: "var(--text-primary)" }}
          >
            {messages.tabPreview}
          </span>
          <div
            className="h-4 w-px shrink-0"
            style={{ backgroundColor: "var(--border-strong)" }}
          />
          {onChangePageSettings ? (
            <>
              <div
                className="inline-flex h-6 items-center rounded border p-0.5 shrink-0"
                style={{ borderColor: "var(--border)", backgroundColor: "var(--bg-app)" }}
              >
                <button
                  type="button"
                  onClick={() => handleSetLayoutMode("document")}
                  className="h-5 rounded-xs px-1.5 text-[11px] font-medium cursor-pointer"
                  style={{
                    backgroundColor:
                      pageSettings.layoutMode === "document" ? "var(--bg-surface)" : "transparent",
                    color:
                      pageSettings.layoutMode === "document"
                        ? "var(--accent)"
                        : "var(--text-secondary)",
                  }}
                >
                  {messages.docModeDocument}
                </button>
                <button
                  type="button"
                  onClick={() => handleSetLayoutMode("presentation")}
                  className="h-5 rounded-xs px-1.5 text-[11px] font-medium cursor-pointer"
                  style={{
                    backgroundColor:
                      pageSettings.layoutMode === "presentation"
                        ? "var(--bg-surface)"
                        : "transparent",
                    color:
                      pageSettings.layoutMode === "presentation"
                        ? "var(--accent)"
                        : "var(--text-secondary)",
                  }}
                >
                  {messages.docModePresentation}
                </button>
              </div>

              {pageSettings.layoutMode === "document" ? (
                <select
                  aria-label={messages.paperSizeLabel}
                  value={pageSettings.paperSize}
                  onChange={(e) =>
                    onChangePageSettings((prev) => ({
                      ...prev,
                      paperSize: e.target.value as PaperSize,
                    }))
                  }
                  className="h-6 rounded border px-1.5 text-[11px] font-medium outline-none cursor-pointer"
                  style={{
                    borderColor: "var(--border-strong)",
                    backgroundColor: "var(--bg-surface)",
                    color: "var(--text-primary)",
                  }}
                >
                  {PAPER_SIZES.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  aria-label={messages.aspectRatioLabel}
                  value={pageSettings.presentationRatio}
                  onChange={(e) =>
                    onChangePageSettings((prev) => ({
                      ...prev,
                      presentationRatio: e.target.value as PresentationRatio,
                    }))
                  }
                  className="h-6 rounded border px-1.5 text-[11px] font-medium outline-none cursor-pointer"
                  style={{
                    borderColor: "var(--border-strong)",
                    backgroundColor: "var(--bg-surface)",
                    color: "var(--text-primary)",
                  }}
                >
                  {PRESENTATION_RATIOS.map((ratio) => (
                    <option key={ratio} value={ratio}>
                      {ratio}
                    </option>
                  ))}
                </select>
              )}

              <div
                className="inline-flex h-6 items-center rounded border p-0.5 shrink-0"
                style={{ borderColor: "var(--border)", backgroundColor: "var(--bg-app)" }}
              >
                <button
                  type="button"
                  onClick={() => handleSetOrientation("portrait")}
                  className="h-5 rounded-xs px-1.5 text-[11px] font-medium cursor-pointer"
                  style={{
                    backgroundColor:
                      pageSettings.orientation === "portrait" ? "var(--bg-surface)" : "transparent",
                    color:
                      pageSettings.orientation === "portrait"
                        ? "var(--accent)"
                        : "var(--text-secondary)",
                  }}
                >
                  {messages.orientationPortrait}
                </button>
                <button
                  type="button"
                  onClick={() => handleSetOrientation("landscape")}
                  className="h-5 rounded-xs px-1.5 text-[11px] font-medium cursor-pointer"
                  style={{
                    backgroundColor:
                      pageSettings.orientation === "landscape"
                        ? "var(--bg-surface)"
                        : "transparent",
                    color:
                      pageSettings.orientation === "landscape"
                        ? "var(--accent)"
                        : "var(--text-secondary)",
                  }}
                >
                  {messages.orientationLandscape}
                </button>
              </div>

              {onMatchPdf && (
                <button
                  type="button"
                  onClick={onMatchPdf}
                  className="inline-flex h-6 items-center gap-1 rounded border px-1.5 text-[11px] font-medium cursor-pointer shrink-0"
                  style={{
                    borderColor: "var(--border-strong)",
                    backgroundColor: "var(--bg-surface)",
                    color: "var(--text-secondary)",
                  }}
                  title={messages.matchPdfOriginal}
                >
                  <RotateCcw className="h-3 w-3 shrink-0" />
                </button>
              )}
            </>
          ) : (
            <span className="text-[11px] font-semibold" style={{ color: "var(--text-secondary)" }}>
              {specSummary}
            </span>
          )}
        </div>

        {/* Zoom controls */}
        <div className="flex flex-wrap items-center gap-0.5 ml-auto">
          <button
            type="button"
            onClick={() => handleZoomStep(-0.15)}
            className="flex h-6 w-6 items-center justify-center rounded cursor-pointer"
            style={{ color: "var(--text-secondary)" }}
            title={messages.zoomOut}
            aria-label={messages.zoomOut}
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setFitMode("manual");
              setManualZoom(1);
            }}
            className="h-6 min-w-[44px] rounded px-1 text-center text-[11px] font-medium cursor-pointer"
            style={{ color: "var(--text-secondary)" }}
            title={messages.previewActualSize}
          >
            {`${Math.round(effectiveScale * 100)}%`}
          </button>

          <button
            type="button"
            onClick={() => handleZoomStep(0.15)}
            className="flex h-6 w-6 items-center justify-center rounded cursor-pointer"
            style={{ color: "var(--text-secondary)" }}
            title={messages.zoomIn}
            aria-label={messages.zoomIn}
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => {
              setFitMode("width");
              setManualZoom(1);
            }}
            className="inline-flex h-6 items-center gap-1 rounded px-1.5 text-[11px] font-medium cursor-pointer"
            style={{
              color: fitMode === "width" ? "var(--accent)" : "var(--text-secondary)",
              backgroundColor: fitMode === "width" ? "var(--accent-soft)" : "transparent",
            }}
            title={messages.previewFitWidth}
            aria-label={messages.previewFitWidth}
          >
            <MoveHorizontal className="h-3.5 w-3.5 shrink-0" />
            <span>{messages.fitWidth}</span>
          </button>

          {onSaveHwpx && (
            <>
              <div
                className="mx-1 h-4 w-px shrink-0"
                style={{ backgroundColor: "var(--border-strong)" }}
              />
              <button
                type="button"
                onClick={onSaveHwpx}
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
                  <FileDown className="h-3.5 w-3.5 shrink-0" />
                )}
                <span>{savingHwpx ? messages.savingHwpx : messages.saveHwpx}</span>
              </button>
              {savedHwpxPath && onOpenHwpxFolder && (
                <button
                  type="button"
                  onClick={onOpenHwpxFolder}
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
        </div>
      </div>

      {/* Scrollable Scaled Paper Viewport */}
      <div
        ref={scrollRef}
        className="flex-1 min-h-0 overflow-auto p-4"
        style={{ backgroundColor: "var(--bg-app)" }}
      >
        <div
          className="mx-auto shrink-0"
          style={{
            width: `${scaledWidth}px`,
            height: `${scaledHeight}px`,
          }}
        >
          <div
            ref={pageRef}
            className="md-prose preview-interactive selectable-text rounded-xl border shadow-sm"
            style={{
              width: `${pageWidthPx}px`,
              minHeight: `${pageHeightPx}px`,
              padding: `${padTopPx}px ${padRightPx}px ${padBottomPx}px ${padLeftPx}px`,
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border)",
              transform: `scale(${effectiveScale})`,
              transformOrigin: "top left",
            }}
            onClick={handleClick}
            dangerouslySetInnerHTML={{ __html: renderedHtml }}
          />
        </div>
      </div>
    </div>
  );
};
