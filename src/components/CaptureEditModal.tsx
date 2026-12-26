import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, RotateCcw, RotateCw } from "lucide-react";
import { DraggableModal } from "./DraggableModal";
import type { Lang } from "../lib/i18n";

interface CaptureEditModalProps {
  open: boolean;
  sourceDataUrl: string | null;
  pageNo: number;
  lang: Lang;
  onClose: () => void;
  onInsertDirect: (altText: string, blob: Blob, fallbackDataUrl: string) => Promise<void> | void;
  onCopied: () => void;
}

interface CropInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

type HandleDir = "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se";

const ZERO_CROP: CropInsets = { top: 0, right: 0, bottom: 0, left: 0 };
const MIN_SPAN_PCT = 5;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export const CaptureEditModal: React.FC<CaptureEditModalProps> = ({
  open,
  sourceDataUrl,
  pageNo,
  lang,
  onClose,
  onInsertDirect,
  onCopied,
}) => {
  const isEn = lang === "en";
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const [imgLoaded, setImgLoaded] = useState(0);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const [canvasSize, setCanvasSize] = useState({ width: 1, height: 1 });

  const [altText, setAltText] = useState("");
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [rotation, setRotation] = useState(0); // 0, 90, 180, 270
  const [committedCrop, setCommittedCrop] = useState<CropInsets>(ZERO_CROP);

  // Active overlay crop while dragging handles/lines on the fixed displayed image (0..100% of displayed image)
  const [dragCrop, setDragCrop] = useState<CropInsets | null>(null);
  const dragCropRef = useRef<CropInsets | null>(null);

  // Active crop while dragging right-side sliders (0..100% of full rotated image)
  const [sliderDraft, setSliderDraft] = useState<CropInsets | null>(null);
  const sliderDraftRef = useRef<CropInsets | null>(null);

  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || !sourceDataUrl) return;
    setAltText(isEn ? `Captured p.${pageNo}` : `캡처 이미지 p.${pageNo}`);
    setBrightness(100);
    setContrast(100);
    setRotation(0);
    setCommittedCrop(ZERO_CROP);
    setDragCrop(null);
    dragCropRef.current = null;
    setSliderDraft(null);
    sliderDraftRef.current = null;
    setCopied(false);

    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      setImgLoaded((n) => n + 1);
    };
    img.src = sourceDataUrl;
  }, [open, sourceDataUrl, pageNo, isEn]);

  // Measure preview viewport box so committed image always scales to fill it cleanly
  useEffect(() => {
    if (!open) return;
    const el = viewportRef.current;
    if (!el) return;
    const update = () => {
      setViewportSize({
        width: Math.max(0, el.clientWidth - 32),
        height: Math.max(0, el.clientHeight - 32),
      });
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open]);

  // Render full rotated image or committed cropped image onto canvas.
  // When dragging handles (dragCrop != null), committedCrop does not change so the image stays fixed.
  // When dragging sliders (sliderDraft != null), we show the full rotated image fixed with the slider overlay.
  const showingFullForSlider = sliderDraft !== null;

  useEffect(() => {
    const img = imgRef.current;
    const canvas = canvasRef.current;
    if (!open || !img || !canvas) return;

    const swapped = rotation === 90 || rotation === 270;
    const rotW = swapped ? img.naturalHeight : img.naturalWidth;
    const rotH = swapped ? img.naturalWidth : img.naturalHeight;

    // 1) Draw rotated + filtered image onto an offscreen canvas
    const offscreen = document.createElement("canvas");
    offscreen.width = rotW;
    offscreen.height = rotH;
    const octx = offscreen.getContext("2d");
    if (!octx) return;

    octx.save();
    octx.filter = `brightness(${brightness}%) contrast(${contrast}%)`;
    octx.translate(rotW / 2, rotH / 2);
    octx.rotate((rotation * Math.PI) / 180);
    octx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    octx.restore();

    // 2) Slice using committedCrop (or full image while dragging sliders)
    const activeCrop = showingFullForSlider ? ZERO_CROP : committedCrop;
    const sx = Math.min(rotW - 2, Math.round((rotW * activeCrop.left) / 100));
    const sy = Math.min(rotH - 2, Math.round((rotH * activeCrop.top) / 100));
    const ex = Math.max(sx + 2, rotW - Math.round((rotW * activeCrop.right) / 100));
    const ey = Math.max(sy + 2, rotH - Math.round((rotH * activeCrop.bottom) / 100));
    const sw = Math.max(1, ex - sx);
    const sh = Math.max(1, ey - sy);

    canvas.width = sw;
    canvas.height = sh;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, sw, sh);
    ctx.drawImage(offscreen, sx, sy, sw, sh, 0, 0, sw, sh);
    setCanvasSize({ width: sw, height: sh });
  }, [open, imgLoaded, brightness, contrast, rotation, committedCrop, showingFullForSlider]);

  // Compute display dimensions so the rendered image fills the viewing area cleanly
  const displayBox = useMemo(() => {
    const cw = Math.max(1, canvasSize.width);
    const ch = Math.max(1, canvasSize.height);
    const vw = viewportSize.width > 0 ? viewportSize.width : 400;
    const vh = viewportSize.height > 0 ? viewportSize.height : 340;
    const scale = Math.min(vw / cw, vh / ch);
    return {
      width: Math.max(40, Math.round(cw * scale)),
      height: Math.max(40, Math.round(ch * scale)),
    };
  }, [canvasSize, viewportSize]);

  // Interactive handle / edge-line drag on the fixed displayed image
  const startHandleDrag = useCallback(
    (dir: HandleDir, e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const startX = e.clientX;
      const startY = e.clientY;
      const initial: CropInsets = { top: 0, right: 0, bottom: 0, left: 0 };
      dragCropRef.current = initial;
      setDragCrop(initial);

      const onMove = (ev: MouseEvent) => {
        const dxPct = ((ev.clientX - startX) / rect.width) * 100;
        const dyPct = ((ev.clientY - startY) / rect.height) * 100;

        let { top, right, bottom, left } = initial;
        if (dir.includes("n")) {
          top = clamp(initial.top + dyPct, 0, 100 - bottom - MIN_SPAN_PCT);
        }
        if (dir.includes("s")) {
          bottom = clamp(initial.bottom - dyPct, 0, 100 - top - MIN_SPAN_PCT);
        }
        if (dir.includes("w")) {
          left = clamp(initial.left + dxPct, 0, 100 - right - MIN_SPAN_PCT);
        }
        if (dir.includes("e")) {
          right = clamp(initial.right - dxPct, 0, 100 - left - MIN_SPAN_PCT);
        }

        const next: CropInsets = {
          top: round1(top),
          right: round1(right),
          bottom: round1(bottom),
          left: round1(left),
        };
        dragCropRef.current = next;
        setDragCrop(next);
      };

      const onUp = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        const finalLocal = dragCropRef.current;
        dragCropRef.current = null;
        setDragCrop(null);

        if (
          finalLocal &&
          (finalLocal.top > 0 || finalLocal.right > 0 || finalLocal.bottom > 0 || finalLocal.left > 0)
        ) {
          setCommittedCrop((prev) => {
            const visW = Math.max(MIN_SPAN_PCT, 100 - prev.left - prev.right);
            const visH = Math.max(MIN_SPAN_PCT, 100 - prev.top - prev.bottom);
            const left = round1(clamp(prev.left + (visW * finalLocal.left) / 100, 0, 95));
            const right = round1(clamp(prev.right + (visW * finalLocal.right) / 100, 0, 95 - left));
            const top = round1(clamp(prev.top + (visH * finalLocal.top) / 100, 0, 95));
            const bottom = round1(clamp(prev.bottom + (visH * finalLocal.bottom) / 100, 0, 95 - top));
            return { top, right, bottom, left };
          });
        }
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [],
  );

  const commitSliderDrag = useCallback(() => {
    const finalDraft = sliderDraftRef.current;
    sliderDraftRef.current = null;
    setSliderDraft(null);
    if (finalDraft) {
      setCommittedCrop(finalDraft);
    }
  }, []);

  // Slider handlers: freeze on full rotated image while dragging, commit & fill on release
  const beginSliderDrag = () => {
    if (sliderDraftRef.current) return;
    const base = { ...committedCrop };
    sliderDraftRef.current = base;
    setSliderDraft(base);
    window.addEventListener("mouseup", commitSliderDrag, { once: true });
    window.addEventListener("touchend", commitSliderDrag, { once: true });
  };

  const updateSlider = (edge: keyof CropInsets, value: number) => {
    const base = sliderDraftRef.current ?? { ...committedCrop };
    const next = { ...base };
    if (edge === "top") {
      next.top = clamp(value, 0, Math.min(45, 100 - next.bottom - MIN_SPAN_PCT));
    } else if (edge === "bottom") {
      next.bottom = clamp(value, 0, Math.min(45, 100 - next.top - MIN_SPAN_PCT));
    } else if (edge === "left") {
      next.left = clamp(value, 0, Math.min(45, 100 - next.right - MIN_SPAN_PCT));
    } else if (edge === "right") {
      next.right = clamp(value, 0, Math.min(45, 100 - next.left - MIN_SPAN_PCT));
    }
    if (sliderDraftRef.current) {
      sliderDraftRef.current = next;
      setSliderDraft(next);
    } else {
      // Keyboard adjustment without pointerdown commits immediately
      setCommittedCrop(next);
    }
  };

  // Overlay box coordinates (in % of currently displayed canvas)
  const overlayCrop: CropInsets = dragCrop ?? sliderDraft ?? ZERO_CROP;
  const isAdjusting = dragCrop !== null || sliderDraft !== null;
  const displayedSliders = sliderDraft ?? committedCrop;

  const handleCopy = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      if (blob && typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      } else {
        await navigator.clipboard.writeText(`![${altText}](${canvas.toDataURL("image/png")})`);
      }
      setCopied(true);
      onCopied();
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      try {
        await navigator.clipboard.writeText(`![${altText}](${canvas.toDataURL("image/png")})`);
        setCopied(true);
        onCopied();
      } catch {
        // ignore clipboard denial
      }
    }
  };

  const handleInsert = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL("image/png");
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (blob) {
      await onInsertDirect(altText || "캡처 이미지", blob, dataUrl);
    }
    onClose();
  };

  const handleRotate = (delta: 90 | 270) => {
    setRotation((r) => (r + delta) % 360);
    setCommittedCrop((prev) =>
      delta === 90
        ? { top: prev.left, right: prev.top, bottom: prev.right, left: prev.bottom }
        : { top: prev.right, right: prev.bottom, bottom: prev.left, left: prev.top },
    );
  };

  const handleReset = () => {
    setBrightness(100);
    setContrast(100);
    setRotation(0);
    setCommittedCrop(ZERO_CROP);
    setDragCrop(null);
    dragCropRef.current = null;
    setSliderDraft(null);
    sliderDraftRef.current = null;
  };

  return (
    <DraggableModal
      open={open}
      title={isEn ? "Edit Captured Image" : "캡처 이미지 편집"}
      subtitle={isEn ? `Page ${pageNo}` : `${pageNo}페이지 캡처 영역`}
      maxWidthClass="max-w-3xl"
      closeLabel={isEn ? "Close" : "닫기"}
      onClose={onClose}
    >
      <div className="grid grid-cols-1 gap-4 p-5 md:grid-cols-[1.45fr_1fr]">
        {/* Left: Interactive Crop Viewport */}
        <div
          ref={viewportRef}
          className="relative flex h-[380px] w-full items-center justify-center overflow-hidden rounded-xl border p-4 select-none"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--bg-app)",
          }}
        >
          <div
            ref={stageRef}
            className="relative shrink-0 shadow-sm bg-white"
            style={{
              width: `${displayBox.width}px`,
              height: `${displayBox.height}px`,
            }}
          >
            <canvas ref={canvasRef} className="block h-full w-full" />

            {/* Dimmed outside mask while adjusting */}
            {isAdjusting && (
              <>
                <div
                  className="pointer-events-none absolute top-0 left-0 right-0"
                  style={{
                    height: `${overlayCrop.top}%`,
                    backgroundColor: "rgba(15, 23, 42, 0.48)",
                  }}
                />
                <div
                  className="pointer-events-none absolute bottom-0 left-0 right-0"
                  style={{
                    height: `${overlayCrop.bottom}%`,
                    backgroundColor: "rgba(15, 23, 42, 0.48)",
                  }}
                />
                <div
                  className="pointer-events-none absolute left-0"
                  style={{
                    top: `${overlayCrop.top}%`,
                    bottom: `${overlayCrop.bottom}%`,
                    width: `${overlayCrop.left}%`,
                    backgroundColor: "rgba(15, 23, 42, 0.48)",
                  }}
                />
                <div
                  className="pointer-events-none absolute right-0"
                  style={{
                    top: `${overlayCrop.top}%`,
                    bottom: `${overlayCrop.bottom}%`,
                    width: `${overlayCrop.right}%`,
                    backgroundColor: "rgba(15, 23, 42, 0.48)",
                  }}
                />
              </>
            )}

            {/* Interactive Crop Frame Lines & 8 Handles */}
            <div
              className="absolute"
              style={{
                top: `${overlayCrop.top}%`,
                right: `${overlayCrop.right}%`,
                bottom: `${overlayCrop.bottom}%`,
                left: `${overlayCrop.left}%`,
                border: "2px solid var(--accent)",
                boxShadow: "0 0 0 1px rgba(255, 255, 255, 0.7) inset",
              }}
            >
              {/* Rule-of-thirds guide lines while dragging */}
              {isAdjusting && (
                <>
                  <div
                    className="pointer-events-none absolute top-1/3 left-0 right-0 border-t border-dashed"
                    style={{ borderColor: "rgba(255, 255, 255, 0.65)" }}
                  />
                  <div
                    className="pointer-events-none absolute top-2/3 left-0 right-0 border-t border-dashed"
                    style={{ borderColor: "rgba(255, 255, 255, 0.65)" }}
                  />
                  <div
                    className="pointer-events-none absolute left-1/3 top-0 bottom-0 border-l border-dashed"
                    style={{ borderColor: "rgba(255, 255, 255, 0.65)" }}
                  />
                  <div
                    className="pointer-events-none absolute left-2/3 top-0 bottom-0 border-l border-dashed"
                    style={{ borderColor: "rgba(255, 255, 255, 0.65)" }}
                  />
                </>
              )}

              {/* Edge line drag hit zones */}
              <div
                onMouseDown={(e) => startHandleDrag("n", e)}
                className="absolute -top-1.5 left-2 right-2 h-3 cursor-ns-resize"
              />
              <div
                onMouseDown={(e) => startHandleDrag("s", e)}
                className="absolute -bottom-1.5 left-2 right-2 h-3 cursor-ns-resize"
              />
              <div
                onMouseDown={(e) => startHandleDrag("w", e)}
                className="absolute -left-1.5 top-2 bottom-2 w-3 cursor-ew-resize"
              />
              <div
                onMouseDown={(e) => startHandleDrag("e", e)}
                className="absolute -right-1.5 top-2 bottom-2 w-3 cursor-ew-resize"
              />

              {/* 4 Corner Handles */}
              <div
                onMouseDown={(e) => startHandleDrag("nw", e)}
                className="absolute -top-1.5 -left-1.5 h-3 w-3 rounded-xs border-2 bg-white shadow-xs cursor-nwse-resize"
                style={{ borderColor: "var(--accent)" }}
              />
              <div
                onMouseDown={(e) => startHandleDrag("ne", e)}
                className="absolute -top-1.5 -right-1.5 h-3 w-3 rounded-xs border-2 bg-white shadow-xs cursor-nesw-resize"
                style={{ borderColor: "var(--accent)" }}
              />
              <div
                onMouseDown={(e) => startHandleDrag("sw", e)}
                className="absolute -bottom-1.5 -left-1.5 h-3 w-3 rounded-xs border-2 bg-white shadow-xs cursor-nesw-resize"
                style={{ borderColor: "var(--accent)" }}
              />
              <div
                onMouseDown={(e) => startHandleDrag("se", e)}
                className="absolute -bottom-1.5 -right-1.5 h-3 w-3 rounded-xs border-2 bg-white shadow-xs cursor-nwse-resize"
                style={{ borderColor: "var(--accent)" }}
              />

              {/* 4 Edge Midpoint Handles */}
              <div
                onMouseDown={(e) => startHandleDrag("n", e)}
                className="absolute -top-1.5 left-1/2 -translate-x-1/2 h-2 w-5 rounded-full border-2 bg-white shadow-xs cursor-ns-resize"
                style={{ borderColor: "var(--accent)" }}
              />
              <div
                onMouseDown={(e) => startHandleDrag("s", e)}
                className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 h-2 w-5 rounded-full border-2 bg-white shadow-xs cursor-ns-resize"
                style={{ borderColor: "var(--accent)" }}
              />
              <div
                onMouseDown={(e) => startHandleDrag("w", e)}
                className="absolute -left-1.5 top-1/2 -translate-y-1/2 w-2 h-5 rounded-full border-2 bg-white shadow-xs cursor-ew-resize"
                style={{ borderColor: "var(--accent)" }}
              />
              <div
                onMouseDown={(e) => startHandleDrag("e", e)}
                className="absolute -right-1.5 top-1/2 -translate-y-1/2 w-2 h-5 rounded-full border-2 bg-white shadow-xs cursor-ew-resize"
                style={{ borderColor: "var(--accent)" }}
              />
            </div>
          </div>
        </div>

        {/* Right: Editing Controls */}
        <div className="flex flex-col gap-3.5 text-[12px]">
          <div className="space-y-1">
            <label className="text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
              {isEn ? "Image Alt Text" : "이미지 설명 (Alt)"}
            </label>
            <input
              type="text"
              value={altText}
              onChange={(e) => setAltText(e.target.value)}
              className="h-8 w-full rounded-lg border px-2.5 text-[12px] outline-none"
              style={{
                borderColor: "var(--border-strong)",
                backgroundColor: "var(--bg-subtle)",
                color: "var(--text-primary)",
              }}
            />
          </div>

          <div
            className="space-y-2 rounded-xl border p-3"
            style={{ borderColor: "var(--border)", backgroundColor: "var(--bg-subtle)" }}
          >
            <div
              className="flex items-center justify-between text-[11px] font-semibold"
              style={{ color: "var(--text-muted)" }}
            >
              <span>{isEn ? "Brightness" : "밝기"}</span>
              <span>{brightness}%</span>
            </div>
            <input
              type="range"
              min={50}
              max={150}
              value={brightness}
              onChange={(e) => setBrightness(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />

            <div
              className="flex items-center justify-between text-[11px] font-semibold pt-1"
              style={{ color: "var(--text-muted)" }}
            >
              <span>{isEn ? "Contrast" : "대비"}</span>
              <span>{contrast}%</span>
            </div>
            <input
              type="range"
              min={50}
              max={150}
              value={contrast}
              onChange={(e) => setContrast(Number(e.target.value))}
              className="w-full accent-blue-600 cursor-pointer"
            />
          </div>

          <div
            className="space-y-1.5 rounded-xl border p-3"
            style={{ borderColor: "var(--border)", backgroundColor: "var(--bg-subtle)" }}
          >
            <div className="text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
              {isEn ? "Fine Crop (%)" : "가장자리 미세 자르기 (%)"}
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
              <label className="space-y-0.5">
                <span style={{ color: "var(--text-secondary)" }}>
                  {isEn ? "Top" : "위"} {Math.round(displayedSliders.top)}%
                </span>
                <input
                  type="range"
                  min={0}
                  max={45}
                  value={Math.round(displayedSliders.top)}
                  onMouseDown={beginSliderDrag}
                  onMouseUp={commitSliderDrag}
                  onTouchStart={beginSliderDrag}
                  onTouchEnd={commitSliderDrag}
                  onChange={(e) => updateSlider("top", Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </label>
              <label className="space-y-0.5">
                <span style={{ color: "var(--text-secondary)" }}>
                  {isEn ? "Bottom" : "아래"} {Math.round(displayedSliders.bottom)}%
                </span>
                <input
                  type="range"
                  min={0}
                  max={45}
                  value={Math.round(displayedSliders.bottom)}
                  onMouseDown={beginSliderDrag}
                  onMouseUp={commitSliderDrag}
                  onTouchStart={beginSliderDrag}
                  onTouchEnd={commitSliderDrag}
                  onChange={(e) => updateSlider("bottom", Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </label>
              <label className="space-y-0.5">
                <span style={{ color: "var(--text-secondary)" }}>
                  {isEn ? "Left" : "왼쪽"} {Math.round(displayedSliders.left)}%
                </span>
                <input
                  type="range"
                  min={0}
                  max={45}
                  value={Math.round(displayedSliders.left)}
                  onMouseDown={beginSliderDrag}
                  onMouseUp={commitSliderDrag}
                  onTouchStart={beginSliderDrag}
                  onTouchEnd={commitSliderDrag}
                  onChange={(e) => updateSlider("left", Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </label>
              <label className="space-y-0.5">
                <span style={{ color: "var(--text-secondary)" }}>
                  {isEn ? "Right" : "오른쪽"} {Math.round(displayedSliders.right)}%
                </span>
                <input
                  type="range"
                  min={0}
                  max={45}
                  value={Math.round(displayedSliders.right)}
                  onMouseDown={beginSliderDrag}
                  onMouseUp={commitSliderDrag}
                  onTouchStart={beginSliderDrag}
                  onTouchEnd={commitSliderDrag}
                  onChange={(e) => updateSlider("right", Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer"
                />
              </label>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleRotate(270)}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium cursor-pointer whitespace-nowrap"
              style={{
                borderColor: "var(--border-strong)",
                backgroundColor: "var(--bg-surface)",
                color: "var(--text-primary)",
              }}
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              <span>-90°</span>
            </button>
            <button
              type="button"
              onClick={() => handleRotate(90)}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium cursor-pointer whitespace-nowrap"
              style={{
                borderColor: "var(--border-strong)",
                backgroundColor: "var(--bg-surface)",
                color: "var(--text-primary)",
              }}
            >
              <RotateCw className="h-3.5 w-3.5 shrink-0" />
              <span>+90°</span>
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center justify-center rounded-lg border px-2.5 py-1.5 text-[11px] font-medium cursor-pointer whitespace-nowrap"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--bg-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              {isEn ? "Reset" : "초기화"}
            </button>
          </div>

          <div
            className="mt-auto flex items-center gap-2 pt-2 border-t"
            style={{ borderColor: "var(--border)" }}
          >
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-[12px] font-semibold cursor-pointer whitespace-nowrap"
              style={{
                borderColor: "var(--accent)",
                backgroundColor: "var(--accent-soft)",
                color: "var(--accent)",
              }}
            >
              {copied ? <Check className="h-3.5 w-3.5 shrink-0" /> : <Copy className="h-3.5 w-3.5 shrink-0" />}
              <span>{copied ? (isEn ? "Copied" : "복사됨") : isEn ? "Copy Image" : "이미지 복사"}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleInsert()}
              className="inline-flex flex-1 items-center justify-center rounded-lg px-3 py-2 text-[12px] font-semibold cursor-pointer whitespace-nowrap"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
            >
              {isEn ? "Insert to MD" : "마크다운 삽입"}
            </button>
          </div>
        </div>
      </div>
    </DraggableModal>
  );
};
