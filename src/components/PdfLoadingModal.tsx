import React, { useEffect, useRef, useState } from "react";
import type { Lang } from "../lib/i18n";

interface PdfLoadingModalProps {
  open: boolean;
  fileName?: string | null;
  lang: Lang;
}

export const PdfLoadingModal: React.FC<PdfLoadingModalProps> = ({ open, fileName, lang }) => {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null,
  );

  useEffect(() => {
    if (open) setOffset({ x: 0, y: 0 });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onMove = (e: MouseEvent) => {
      if (!dragRef.current) return;
      setOffset({
        x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
        y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
      });
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [open]);

  if (!open) return null;

  const isEn = lang === "en";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]">
      <div
        className="w-full max-w-sm rounded-2xl border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border)",
          color: "var(--text-primary)",
          transform: `translate(${offset.x}px, ${offset.y}px)`,
        }}
        onMouseDown={(e) => {
          dragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origX: offset.x,
            origY: offset.y,
          };
        }}
      >
        <div className="flex flex-col items-center gap-4 px-7 py-7 text-center cursor-move">
          {/* Motion Graphic SVG: Floating Document + Scanning Beam */}
          <div className="relative flex h-24 w-24 items-center justify-center">
            <div
              className="absolute inset-0 rounded-full opacity-20 animate-ping"
              style={{ backgroundColor: "var(--accent)" }}
            />
            <div
              className="relative flex h-20 w-16 flex-col justify-center gap-1.5 rounded-xl border-2 px-2.5 shadow-sm overflow-hidden"
              style={{
                borderColor: "var(--accent)",
                backgroundColor: "var(--bg-subtle)",
                animation: "pdf-float 2s ease-in-out infinite",
              }}
            >
              {/* Animated scan line */}
              <div
                className="pointer-events-none absolute left-0 right-0 top-1.5 h-1 rounded-full"
                style={{
                  background: "linear-gradient(90deg, transparent, var(--accent), transparent)",
                  animation: "pdf-scan 1.6s ease-in-out infinite",
                }}
              />
              {/* Simulated text/table bars */}
              <div className="h-1.5 w-3/4 rounded-full" style={{ backgroundColor: "var(--accent)", opacity: 0.5 }} />
              <div className="h-1.5 w-full rounded-full" style={{ backgroundColor: "var(--border-strong)" }} />
              <div className="h-1.5 w-5/6 rounded-full" style={{ backgroundColor: "var(--border-strong)" }} />
              <div className="grid grid-cols-2 gap-1 pt-0.5">
                <div className="h-3 rounded-sm" style={{ backgroundColor: "var(--accent-soft)", border: "1px solid var(--border-strong)" }} />
                <div className="h-3 rounded-sm" style={{ backgroundColor: "var(--accent-soft)", border: "1px solid var(--border-strong)" }} />
              </div>
              <div className="h-1.5 w-2/3 rounded-full" style={{ backgroundColor: "var(--border-strong)" }} />
            </div>
          </div>

          <div className="space-y-1">
            <h2 className="text-[15px] font-bold">
              {isEn ? "Loading PDF File..." : "PDF 파일을 불러오는 중..."}
            </h2>
            {fileName && (
              <p className="text-[12px] font-medium truncate max-w-[260px]" style={{ color: "var(--accent)" }}>
                {fileName}
              </p>
            )}
            <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
              {isEn
                ? "Analyzing page count and preparing preview."
                : "페이지 구조 분석 및 미리보기를 준비하고 있습니다."}
            </p>
          </div>

          {/* Sliding Indeterminate Progress Bar */}
          <div
            className="h-1.5 w-full overflow-hidden rounded-full"
            style={{ backgroundColor: "var(--bg-hover)" }}
          >
            <div
              className="h-full w-1/3 rounded-full"
              style={{
                backgroundColor: "var(--accent)",
                animation: "pdf-bar-slide 1.3s ease-in-out infinite",
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
