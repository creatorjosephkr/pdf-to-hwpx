import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Combine,
  MoveHorizontal,
  MoveVertical,
  Redo2,
  Rows3,
  SplitSquareHorizontal,
  Table as TableIcon,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { DraggableModal } from "./DraggableModal";
import type { Lang } from "../lib/i18n";

export interface CellBorderSide {
  width: number;
  style: BorderStyle;
  color: string;
}

export interface CellBorders {
  top?: CellBorderSide;
  right?: CellBorderSide;
  bottom?: CellBorderSide;
  left?: CellBorderSide;
}

export interface TableCellModel {
  text: string;
  imageSrc?: string;
  imageAlt?: string;
  isHeader: boolean;
  rowSpan: number;
  colSpan: number;
  bgColor: string;
  textColor: string;
  fontSize: number;
  fontWeight: "normal" | "bold";
  align: "left" | "center" | "right";
  vAlign: "top" | "middle" | "bottom";
  borders?: CellBorders;
  covered?: boolean;
}

function isLightHexColor(color: string): boolean {
  const hex = toHexColor(color, "").replace("#", "");
  if (hex.length !== 6) return false;
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.65;
}

function isDarkHexColor(color: string): boolean {
  const hex = toHexColor(color, "").replace("#", "");
  if (hex.length !== 6) return false;
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.38;
}

function toHexColor(color: string, fallback: string): string {
  const c = (color || "").trim().toLowerCase();
  if (!c || c === "transparent" || c === "none") return fallback;
  if (/^#[0-9a-f]{6}$/.test(c)) return c;
  const short = c.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/);
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`;
  const rgba = c.match(/^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([0-9.]+)\s*\)$/i);
  if (rgba) {
    if (parseFloat(rgba[4]) === 0) return fallback;
    const hex = (n: string) => Math.max(0, Math.min(255, parseInt(n, 10))).toString(16).padStart(2, "0");
    return `#${hex(rgba[1])}${hex(rgba[2])}${hex(rgba[3])}`;
  }
  const rgb = c.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i);
  if (rgb) {
    const hex = (n: string) => Math.max(0, Math.min(255, parseInt(n, 10))).toString(16).padStart(2, "0");
    return `#${hex(rgb[1])}${hex(rgb[2])}${hex(rgb[3])}`;
  }
  return fallback;
}

const COLOR_PRESETS: string[][] = [
  // Grays + black
  ["#ffffff", "#f8fafc", "#f1f5f9", "#e2e8f0", "#cbd5e1", "#94a3b8", "#64748b", "#334155", "#000000"],
  // Very light tints (good for table headers & highlights)
  ["#fef2f2", "#fff7ed", "#fefce8", "#f0fdf4", "#ecfeff", "#eff6ff", "#eef2ff", "#faf5ff", "#fdf2f8"],
  // Soft pastels
  ["#fecaca", "#fed7aa", "#fef08a", "#bbf7d0", "#a5f3fc", "#bfdbfe", "#c7d2fe", "#e9d5ff", "#fbcfe8"],
  // Medium colors
  ["#f87171", "#fb923c", "#facc15", "#4ade80", "#22d3ee", "#60a5fa", "#818cf8", "#c084fc", "#f472b6"],
  // Vivid / strong
  ["#dc2626", "#ea580c", "#ca8a04", "#16a34a", "#0891b2", "#2563eb", "#4f46e5", "#9333ea", "#db2777"],
];

interface CellColorPickerProps {
  value: string;
  onChange: (nextColor: string) => void;
  title: string;
  noneLabel: string;
  customLabel: string;
}

const CellColorPicker: React.FC<CellColorPickerProps> = ({
  value,
  onChange,
  title,
  noneLabel,
  customLabel,
}) => {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const current = value ? toHexColor(value, "#ffffff") : "";

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title={title}
        className="relative h-6 w-7 rounded border cursor-pointer overflow-hidden flex items-center justify-center"
        style={{
          borderColor: open ? "var(--accent)" : "var(--border-strong)",
          backgroundColor: current || "#ffffff",
        }}
      >
        {!current && (
          <svg viewBox="0 0 24 24" className="h-full w-full" aria-hidden="true">
            <line x1="2" y1="22" x2="22" y2="2" stroke="#ef4444" strokeWidth="2.5" />
          </svg>
        )}
      </button>
      {open && (
        <div
          className="absolute left-0 top-8 z-50 w-[236px] rounded-xl border p-2.5 shadow-xl"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-strong)",
          }}
        >
          {/* None (slash) button -> applies white background */}
          <button
            type="button"
            onClick={() => {
              onChange("#ffffff");
              setOpen(false);
            }}
            className="mb-2 flex w-full items-center gap-2 rounded-lg border px-2 py-1 text-[11px] font-medium cursor-pointer"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--bg-subtle)",
              color: "var(--text-primary)",
            }}
          >
            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded border bg-white" style={{ borderColor: "#cbd5e1" }}>
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" aria-hidden="true">
                <line x1="3" y1="21" x2="21" y2="3" stroke="#ef4444" strokeWidth="3" />
              </svg>
            </span>
            <span>{noneLabel}</span>
          </button>

          {/* Preset grid */}
          <div className="space-y-1">
            {COLOR_PRESETS.map((row, ri) => (
              <div key={ri} className="grid grid-cols-9 gap-1">
                {row.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    title={hex}
                    onClick={() => {
                      onChange(hex);
                      setOpen(false);
                    }}
                    className="h-5 w-5 rounded border cursor-pointer transition-transform hover:scale-110"
                    style={{
                      backgroundColor: hex,
                      borderColor:
                        current.toLowerCase() === hex.toLowerCase()
                          ? "var(--accent)"
                          : "rgba(15,23,42,0.16)",
                      boxShadow:
                        current.toLowerCase() === hex.toLowerCase()
                          ? "0 0 0 1px var(--accent)"
                          : "none",
                    }}
                  />
                ))}
              </div>
            ))}
          </div>

          {/* Custom color */}
          <div
            className="mt-2 flex items-center justify-between gap-2 border-t pt-2 text-[11px]"
            style={{ borderColor: "var(--border)" }}
          >
            <span style={{ color: "var(--text-muted)" }}>{customLabel}</span>
            <input
              type="color"
              value={current || "#ffffff"}
              onChange={(e) => onChange(e.target.value)}
              className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
              title={customLabel}
            />
          </div>
        </div>
      )}
    </div>
  );
};

interface TableEditorModalProps {
  open: boolean;
  initialHtml: string;
  lang: Lang;
  pdfPages?: Array<{ pageNo: number; url: string }>;
  initialPageNo?: number;
  onClose: () => void;
  onApply: (nextHtml: string) => void;
}

type BorderStyle = "solid" | "dashed" | "dotted" | "double" | "none";
type BorderTarget =
  | "all"
  | "outer"
  | "inner"
  | "inner-h"
  | "inner-v"
  | "top"
  | "bottom"
  | "left"
  | "right";
type PaperWidthKey = "auto" | "A4" | "B5" | "Letter" | "A3";

function parseCssBorderSide(
  widthRaw: string,
  styleRaw: string,
  colorRaw: string,
  fallbackColor: string,
): CellBorderSide | undefined {
  const s = (styleRaw || "").trim().toLowerCase();
  if (!s && !widthRaw && !colorRaw) return undefined;
  if (s === "none" || s === "hidden") {
    return { width: 0, style: "none", color: fallbackColor };
  }
  const style: BorderStyle =
    s === "dashed" || s === "dotted" || s === "double" || s === "solid" ? s : "solid";
  const wm = (widthRaw || "").match(/(\d+(?:\.\d+)?)/);
  const width = wm ? Math.max(1, Math.min(6, Math.round(parseFloat(wm[1])))) : style === "double" ? 3 : 1;
  const color = toHexColor(colorRaw || "", fallbackColor);
  return { width, style, color };
}

function formatBorderSideCss(side: CellBorderSide): string {
  if (side.style === "none" || side.width <= 0) return "none";
  const effW = side.style === "double" ? Math.max(3, side.width) : side.width;
  return `${effW}px ${side.style} ${side.color}`;
}

function cloneCellBorders(b?: CellBorders): CellBorders | undefined {
  if (!b) return undefined;
  return {
    top: b.top ? { ...b.top } : undefined,
    right: b.right ? { ...b.right } : undefined,
    bottom: b.bottom ? { ...b.bottom } : undefined,
    left: b.left ? { ...b.left } : undefined,
  };
}

const PAPER_WIDTH_PX: Record<PaperWidthKey, number | null> = {
  auto: null,
  A4: 794,
  B5: 665,
  Letter: 816,
  A3: 1122,
};

function parseHtmlTableToGrid(html: string): {
  grid: TableCellModel[][];
  colPercents: number[];
  cellPadding: number;
  rowGap: number;
  borderColor: string;
  borderWidth: number;
  borderStyle: BorderStyle;
} {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, "text/html");
  const table = doc.querySelector("table");
  if (!table) {
    return {
      grid: [
        [
          { text: "항목", isHeader: true, rowSpan: 1, colSpan: 1, bgColor: "", textColor: "", fontSize: 13, fontWeight: "bold", align: "left", vAlign: "middle" },
          { text: "내용", isHeader: true, rowSpan: 1, colSpan: 1, bgColor: "", textColor: "", fontSize: 13, fontWeight: "bold", align: "left", vAlign: "middle" },
        ],
        [
          { text: "", isHeader: false, rowSpan: 1, colSpan: 1, bgColor: "", textColor: "", fontSize: 13, fontWeight: "normal", align: "left", vAlign: "middle" },
          { text: "", isHeader: false, rowSpan: 1, colSpan: 1, bgColor: "", textColor: "", fontSize: 13, fontWeight: "normal", align: "left", vAlign: "middle" },
        ],
      ],
      colPercents: [],
      cellPadding: 8,
      rowGap: 0,
      borderColor: "#cbd5e1",
      borderWidth: 1,
      borderStyle: "solid",
    };
  }

  const rowEls = Array.from(table.querySelectorAll("tr"));
  const occupied: TableCellModel[][] = [];
  let maxCols = 0;

  let detectedBorderColor = "#cbd5e1";
  let detectedBorderWidth = 1;
  let detectedBorderStyle: BorderStyle = "solid";
  let detectedPadding = 8;

  const ensureRow = (r: number) => {
    while (occupied.length <= r) occupied.push([]);
  };

  rowEls.forEach((tr, rIdx) => {
    ensureRow(rIdx);
    let cIdx = 0;
    const cells = Array.from(tr.querySelectorAll(":scope > th, :scope > td"));
    for (const el of cells) {
      while (occupied[rIdx][cIdx]) cIdx += 1;
      const htmlEl = el as HTMLElement;
      const rs = Math.max(1, parseInt(htmlEl.getAttribute("rowspan") || "1", 10) || 1);
      const cs = Math.max(1, parseInt(htmlEl.getAttribute("colspan") || "1", 10) || 1);
      const bg = htmlEl.style.backgroundColor ? toHexColor(htmlEl.style.backgroundColor, "") : "";
      const tc = htmlEl.style.color ? toHexColor(htmlEl.style.color, "") : "";
      const fsMatch = htmlEl.style.fontSize?.match(/(\d+(?:\.\d+)?)/);
      const fs = fsMatch ? Math.max(8, Math.min(72, Math.round(parseFloat(fsMatch[1])))) : 13;
      const isHeaderTag = htmlEl.tagName.toLowerCase() === "th";
      const fwRaw = (htmlEl.style.fontWeight || "").toLowerCase();
      let fw: "normal" | "bold" = isHeaderTag ? "bold" : "normal";
      if (fwRaw === "bold" || fwRaw === "bolder" || (parseInt(fwRaw, 10) >= 600)) {
        fw = "bold";
      } else if (fwRaw === "normal" || fwRaw === "lighter" || (parseInt(fwRaw, 10) > 0 && parseInt(fwRaw, 10) <= 500)) {
        fw = "normal";
      }
      const ta = htmlEl.style.textAlign;
      const align: "left" | "center" | "right" =
        ta === "center" || ta === "right" ? ta : "left";
      const va = htmlEl.style.verticalAlign;
      const vAlign: "top" | "middle" | "bottom" =
        va === "top" || va === "bottom" ? va : "middle";

      if (htmlEl.style.padding) {
        const pm = htmlEl.style.padding.match(/(\d+)/);
        if (pm) detectedPadding = parseInt(pm[1], 10);
      }
      if (htmlEl.style.borderColor) detectedBorderColor = toHexColor(htmlEl.style.borderColor, detectedBorderColor);
      if (htmlEl.style.borderWidth) {
        const wm = htmlEl.style.borderWidth.match(/(\d+)/);
        if (wm) detectedBorderWidth = parseInt(wm[1], 10);
      }
      const bs = htmlEl.style.borderStyle;
      if (bs === "dashed" || bs === "dotted" || bs === "double" || bs === "none" || bs === "solid") {
        detectedBorderStyle = bs;
      }

      const topSide = parseCssBorderSide(
        htmlEl.style.borderTopWidth,
        htmlEl.style.borderTopStyle,
        htmlEl.style.borderTopColor,
        detectedBorderColor,
      );
      const rightSide = parseCssBorderSide(
        htmlEl.style.borderRightWidth,
        htmlEl.style.borderRightStyle,
        htmlEl.style.borderRightColor,
        detectedBorderColor,
      );
      const bottomSide = parseCssBorderSide(
        htmlEl.style.borderBottomWidth,
        htmlEl.style.borderBottomStyle,
        htmlEl.style.borderBottomColor,
        detectedBorderColor,
      );
      const leftSide = parseCssBorderSide(
        htmlEl.style.borderLeftWidth,
        htmlEl.style.borderLeftStyle,
        htmlEl.style.borderLeftColor,
        detectedBorderColor,
      );
      const parsedBorders: CellBorders | undefined =
        topSide || rightSide || bottomSide || leftSide
          ? { top: topSide, right: rightSide, bottom: bottomSide, left: leftSide }
          : undefined;

      const imgEl = htmlEl.querySelector("img");
      const imageSrc = imgEl?.getAttribute("src")?.trim() || undefined;
      const imageAlt = imgEl?.getAttribute("alt")?.trim() || undefined;

      // Preserve <br> as newline instead of concatenating adjacent lines
      const clone = htmlEl.cloneNode(true) as HTMLElement;
      clone.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
      clone.querySelectorAll("img").forEach((im) => im.remove());
      const cellText = (clone.textContent || "").replace(/\r\n/g, "\n").trim();

      const cell: TableCellModel = {
        text: cellText,
        imageSrc,
        imageAlt,
        isHeader: isHeaderTag,
        rowSpan: rs,
        colSpan: cs,
        bgColor: bg,
        textColor: tc,
        fontSize: fs,
        fontWeight: fw,
        align,
        vAlign,
        borders: parsedBorders,
      };
      occupied[rIdx][cIdx] = cell;

      for (let dr = 0; dr < rs; dr += 1) {
        ensureRow(rIdx + dr);
        for (let dc = 0; dc < cs; dc += 1) {
          if (dr === 0 && dc === 0) continue;
          occupied[rIdx + dr][cIdx + dc] = {
            text: "",
            isHeader: cell.isHeader,
            rowSpan: 1,
            colSpan: 1,
            bgColor: "",
            textColor: "",
            fontSize: 13,
            fontWeight: cell.isHeader ? "bold" : "normal",
            align: "left",
            vAlign: "middle",
            covered: true,
          };
        }
      }
      cIdx += cs;
      if (cIdx > maxCols) maxCols = cIdx;
    }
  });

  if (occupied.length === 0) {
    occupied.push([{ text: "", isHeader: false, rowSpan: 1, colSpan: 1, bgColor: "", textColor: "", fontSize: 13, fontWeight: "normal", align: "left", vAlign: "middle" }]);
    maxCols = 1;
  }

  for (let r = 0; r < occupied.length; r += 1) {
    for (let c = 0; c < maxCols; c += 1) {
      if (!occupied[r][c]) {
        occupied[r][c] = {
          text: "",
          isHeader: r === 0,
          rowSpan: 1,
          colSpan: 1,
          bgColor: "",
          textColor: "",
          fontSize: 13,
          fontWeight: r === 0 ? "bold" : "normal",
          align: "left",
          vAlign: "middle",
        };
      }
    }
  }

  const rowGapMatch = table.style.borderSpacing?.match(/(\d+)/);
  const rowGap = rowGapMatch ? parseInt(rowGapMatch[1], 10) : 0;

  // Read saved <col> percentages so re-opening the editor preserves user-adjusted proportions
  const colEls = Array.from(table.querySelectorAll("colgroup > col"));
  const colPercents: number[] = [];
  if (colEls.length === maxCols) {
    let valid = true;
    for (const colEl of colEls) {
      const wStyle = (colEl as HTMLElement).style.width || colEl.getAttribute("width") || "";
      const pm = wStyle.match(/(\d+(?:\.\d+)?)\s*%/);
      if (pm) {
        colPercents.push(parseFloat(pm[1]));
      } else {
        valid = false;
        break;
      }
    }
    if (!valid) colPercents.length = 0;
  }

  return {
    grid: occupied,
    colPercents,
    cellPadding: detectedPadding,
    rowGap,
    borderColor: detectedBorderColor,
    borderWidth: detectedBorderWidth,
    borderStyle: detectedBorderStyle,
  };
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function computeCellHorizontalPadding(cellWidthPx: number, basePad: number): number {
  if (cellWidthPx <= 36) return 2;
  if (cellWidthPx <= 54) return Math.min(basePad, 4);
  if (cellWidthPx <= 76) return Math.min(basePad, 6);
  return Math.min(Math.max(basePad, 6), 10);
}

function serializeGridToHtml(
  grid: TableCellModel[][],
  colWidths: number[],
  rowHeights: number[],
  cellPadding: number,
  rowGap: number,
  borderColor: string,
  borderWidth: number,
  borderStyle: BorderStyle,
): string {
  const totalW = colWidths.reduce((a, b) => a + b, 0);
  const tableStyles = [
    "width: 100%; max-width: 100%; table-layout: fixed",
    rowGap > 0
      ? `border-collapse: separate; border-spacing: 0 ${rowGap}px`
      : "border-collapse: collapse",
  ].join("; ");

  const colGroupHtml =
    colWidths.length > 0 && totalW > 0
      ? `<colgroup>\n${colWidths
          .map((w) => `  <col style="width: ${((w / totalW) * 100).toFixed(2)}%" />`)
          .join("\n")}\n</colgroup>\n`
      : "";

  const globalBorderSide: CellBorderSide = {
    width: borderWidth,
    style: borderStyle,
    color: borderColor,
  };

  const rowsHtml = grid.map((row, ri) => {
    const cellsHtml: string[] = [];
    for (let ci = 0; ci < row.length; ci += 1) {
      const cell = row[ci];
      if (cell.covered) continue;
      const tag = cell.isHeader ? "th" : "td";
      const attrs: string[] = [];
      if (cell.colSpan > 1) attrs.push(`colspan="${cell.colSpan}"`);
      if (cell.rowSpan > 1) attrs.push(`rowspan="${cell.rowSpan}"`);

      let cellPxW = 0;
      for (let k = ci; k < Math.min(colWidths.length, ci + cell.colSpan); k += 1) {
        cellPxW += colWidths[k] ?? 60;
      }
      const horizPad = computeCellHorizontalPadding(cellPxW, cellPadding);
      const vertPad = cellPxW <= 36 ? Math.min(cellPadding, 4) : cellPadding;

      const bt = formatBorderSideCss(cell.borders?.top ?? globalBorderSide);
      const br = formatBorderSideCss(cell.borders?.right ?? globalBorderSide);
      const bb = formatBorderSideCss(cell.borders?.bottom ?? globalBorderSide);
      const bl = formatBorderSideCss(cell.borders?.left ?? globalBorderSide);
      const borderStyles =
        bt === br && br === bb && bb === bl
          ? [`border: ${bt}`]
          : [
              `border-top: ${bt}`,
              `border-right: ${br}`,
              `border-bottom: ${bb}`,
              `border-left: ${bl}`,
            ];

      const styles = [
        ...borderStyles,
        `padding: ${vertPad}px ${horizPad}px`,
        `text-align: ${cell.align}`,
        `vertical-align: ${cell.vAlign}`,
      ];
      if (cell.bgColor) styles.push(`background-color: ${cell.bgColor}`);
      if (cell.textColor) styles.push(`color: ${cell.textColor}`);
      if (cell.fontSize && cell.fontSize !== 13) styles.push(`font-size: ${cell.fontSize}px`);
      styles.push(`font-weight: ${cell.fontWeight === "bold" ? "bold" : "normal"}`);
      attrs.push(`style="${styles.join("; ")}"`);

      const parts: string[] = [];
      if (cell.imageSrc) {
        const safeSrc = cell.imageSrc.replaceAll('"', "&quot;");
        const safeAlt = (cell.imageAlt || "").replaceAll('"', "&quot;");
        parts.push(`<img src="${safeSrc}" alt="${safeAlt}" />`);
      }
      if (cell.text) {
        parts.push(escapeHtml(cell.text).replace(/\r?\n/g, "<br/>"));
      }
      cellsHtml.push(`    <${tag} ${attrs.join(" ")}>${parts.join("<br/>")}</${tag}>`);
    }
    const rh = rowHeights[ri];
    const trAttr = rh ? ` style="height: ${Math.round(rh)}px"` : "";
    return `  <tr${trAttr}>\n${cellsHtml.join("\n")}\n  </tr>`;
  });

  return `<table style="${tableStyles}">\n${colGroupHtml}<tbody>\n${rowsHtml.join("\n")}\n</tbody>\n</table>`;
}

export const TableEditorModal: React.FC<TableEditorModalProps> = ({
  open,
  initialHtml,
  lang,
  pdfPages = [],
  initialPageNo = 1,
  onClose,
  onApply,
}) => {
  const isEn = lang === "en";
  const [refPageNo, setRefPageNo] = useState(initialPageNo);
  const [refZoom, setRefZoom] = useState(1);
  const [refFitMode, setRefFitMode] = useState<"width" | "height" | "manual">("width");
  const refScrollRef = useRef<HTMLDivElement | null>(null);
  const refPageDivs = useRef<Record<number, HTMLDivElement | null>>({});
  const editorTableRef = useRef<HTMLTableElement | null>(null);
  const [grid, setGrid] = useState<TableCellModel[][]>([]);
  const [colWidths, setColWidths] = useState<number[]>([]);
  const [rowHeights, setRowHeights] = useState<number[]>([]);
  const resizeRef = useRef<{
    type: "col" | "row";
    index: number;
    startPos: number;
    startSize: number;
    leftCols?: number[];
    leftStartWidths?: number[];
    rightCols?: number[];
    rightStartWidths?: number[];
  } | null>(null);
  const [cellPadding, setCellPadding] = useState(8);
  const [rowGap, setRowGap] = useState(0);
  const [borderColor, setBorderColor] = useState("#cbd5e1");
  const [borderWidth, setBorderWidth] = useState(1);
  const [borderStyle, setBorderStyle] = useState<BorderStyle>("solid");
  const [borderTarget, setBorderTarget] = useState<BorderTarget>("all");
  const [paperWidth, setPaperWidth] = useState<PaperWidthKey>("A4");

  const [selStart, setSelStart] = useState<{ r: number; c: number } | null>({ r: 0, c: 0 });
  const [selEnd, setSelEnd] = useState<{ r: number; c: number } | null>({ r: 0, c: 0 });

  interface TableSnapshot {
    grid: TableCellModel[][];
    colWidths: number[];
    rowHeights: number[];
    cellPadding: number;
    rowGap: number;
    borderColor: string;
    borderWidth: number;
    borderStyle: BorderStyle;
    paperWidth: PaperWidthKey;
  }

  const historyRef = useRef<{ past: TableSnapshot[]; future: TableSnapshot[] }>({
    past: [],
    future: [],
  });
  const lastTextSnapRef = useRef<{ key: string; time: number }>({ key: "", time: 0 });
  const [historyMeta, setHistoryMeta] = useState({ canUndo: false, canRedo: false });

  const syncHistoryMeta = () => {
    setHistoryMeta({
      canUndo: historyRef.current.past.length > 0,
      canRedo: historyRef.current.future.length > 0,
    });
  };

  const takeSnapshot = (): TableSnapshot => ({
    grid: grid.map((row) =>
      row.map((cell) => ({ ...cell, borders: cloneCellBorders(cell.borders) })),
    ),
    colWidths: [...colWidths],
    rowHeights: [...rowHeights],
    cellPadding,
    rowGap,
    borderColor,
    borderWidth,
    borderStyle,
    paperWidth,
  });

  const pushHistory = () => {
    const snap = takeSnapshot();
    const past = historyRef.current.past;
    past.push(snap);
    if (past.length > 50) past.shift();
    historyRef.current.future = [];
    syncHistoryMeta();
  };

  const restoreSnapshot = (snap: TableSnapshot) => {
    setGrid(snap.grid);
    setColWidths(snap.colWidths);
    setRowHeights(snap.rowHeights);
    setCellPadding(snap.cellPadding);
    setRowGap(snap.rowGap);
    setBorderColor(snap.borderColor);
    setBorderWidth(snap.borderWidth);
    setBorderStyle(snap.borderStyle);
    setPaperWidth(snap.paperWidth);
    const maxR = Math.max(0, snap.grid.length - 1);
    const maxC = Math.max(0, (snap.grid[0]?.length ?? 1) - 1);
    setSelStart((s) => (s ? { r: Math.min(s.r, maxR), c: Math.min(s.c, maxC) } : null));
    setSelEnd((s) => (s ? { r: Math.min(s.r, maxR), c: Math.min(s.c, maxC) } : null));
    lastTextSnapRef.current = { key: "", time: 0 };
  };

  const handleUndo = () => {
    const past = historyRef.current.past;
    if (past.length === 0) return;
    const prev = past.pop()!;
    historyRef.current.future.push(takeSnapshot());
    restoreSnapshot(prev);
    syncHistoryMeta();
  };

  const handleRedo = () => {
    const future = historyRef.current.future;
    if (future.length === 0) return;
    const next = future.pop()!;
    historyRef.current.past.push(takeSnapshot());
    restoreSnapshot(next);
    syncHistoryMeta();
  };

  // Keep latest undo/redo refs for global keydown handler
  const undoRedoRef = useRef({ handleUndo, handleRedo });
  undoRedoRef.current = { handleUndo, handleRedo };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        undoRedoRef.current.handleUndo();
      } else if ((key === "z" && e.shiftKey) || key === "y") {
        e.preventDefault();
        e.stopPropagation();
        undoRedoRef.current.handleRedo();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const parsed = parseHtmlTableToGrid(initialHtml);
    setGrid(parsed.grid);
    const nCols = parsed.grid[0]?.length ?? 1;
    const basePaperW = PAPER_WIDTH_PX.A4 ?? 794;
    const printableW = basePaperW - 64;

    let proportionalWidths: number[];
    const minColW = nCols >= 10 ? 30 : 28;
    if (parsed.colPercents.length === nCols) {
      const pctSum = parsed.colPercents.reduce((a, b) => a + b, 0) || 100;
      const effectiveW = Math.max(printableW, nCols * minColW);
      proportionalWidths = parsed.colPercents.map((p) =>
        Math.max(minColW, Math.round((p / pctSum) * effectiveW)),
      );
    } else {
      // Estimate initial column widths proportionally to content length so it matches Markdown preview
      const weights = Array.from({ length: nCols }, () => 1);
      for (const row of parsed.grid) {
        for (let c = 0; c < nCols; c += 1) {
          const cell = row[c];
          if (!cell || cell.covered || cell.colSpan > 1) continue;
          // Count CJK chars as wider than ASCII
          let w = 0;
          for (const ch of cell.text) w += ch.charCodeAt(0) > 127 ? 2 : 1;
          weights[c] = Math.max(weights[c], w + 2);
        }
      }
      const weightSum = weights.reduce((a, b) => a + b, 0) || 1;
      const effectiveW = Math.max(printableW, nCols * 44);
      proportionalWidths = weights.map((w) =>
        Math.max(44, Math.round((w / weightSum) * effectiveW)),
      );
    }
    setColWidths(proportionalWidths);
    setRowHeights(Array.from({ length: parsed.grid.length }, () => 34));
    setPaperWidth("A4");
    setCellPadding(parsed.cellPadding === 8 ? 6 : parsed.cellPadding);
    setRowGap(parsed.rowGap);
    setBorderColor(parsed.borderColor);
    setBorderWidth(parsed.borderWidth);
    setBorderStyle(parsed.borderStyle);
    setSelStart({ r: 0, c: 0 });
    setSelEnd({ r: 0, c: 0 });
    historyRef.current = { past: [], future: [] };
    lastTextSnapRef.current = { key: "", time: 0 };
    syncHistoryMeta();
    const startP = Math.max(1, initialPageNo);
    setRefPageNo(startP);
    setRefZoom(1);
    setRefFitMode("width");
    window.setTimeout(() => {
      refPageDivs.current[startP]?.scrollIntoView({ block: "start" });
    }, 60);
  }, [open, initialHtml, initialPageNo]);

  // Keep every cell textarea expanded to its exact full text height whenever layout changes
  useLayoutEffect(() => {
    if (!open || !editorTableRef.current) return;
    const textareas = editorTableRef.current.querySelectorAll("textarea");
    textareas.forEach((el) => {
      el.style.height = "auto";
      el.style.height = `${Math.max(20, el.scrollHeight)}px`;
    });
  }, [open, grid, colWidths, cellPadding, paperWidth]);

  // Global mouse handlers for column & row border dragging
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const r = resizeRef.current;
      if (!r) return;
      if (r.type === "col") {
        const rawDelta = Math.round(e.clientX - r.startPos);
        if (r.leftCols && r.leftStartWidths && r.rightCols && r.rightStartWidths) {
          const leftTotal = r.leftStartWidths.reduce((a, b) => a + b, 0);
          const rightTotal = r.rightStartWidths.reduce((a, b) => a + b, 0);
          const leftSubMin = r.leftCols.length > 1 ? 8 : 24;
          const rightSubMin = r.rightCols.length > 1 ? 8 : 24;
          const minLeft = Math.max(24, r.leftCols.length * leftSubMin);
          const minRight = Math.max(24, r.rightCols.length * rightSubMin);
          const clamped = Math.max(minLeft - leftTotal, Math.min(rightTotal - minRight, rawDelta));
          const targetLeft = leftTotal + clamped;
          const targetRight = rightTotal - clamped;

          const distribute = (starts: number[], target: number, subMin: number): number[] => {
            const n = starts.length;
            if (n === 1) return [Math.max(subMin, Math.round(target))];
            const origSum = starts.reduce((a, b) => a + b, 0) || n;
            const out = starts.map((w) => Math.max(subMin, Math.round((w / origSum) * target)));
            let diff = Math.round(target) - out.reduce((a, b) => a + b, 0);
            if (diff !== 0) {
              if (diff > 0) {
                let widest = 0;
                for (let i = 1; i < n; i += 1) if (out[i] > out[widest]) widest = i;
                out[widest] += diff;
              } else {
                for (let i = 0; i < n && diff < 0; i += 1) {
                  const room = out[i] - subMin;
                  if (room > 0) {
                    const take = Math.min(room, -diff);
                    out[i] -= take;
                    diff += take;
                  }
                }
              }
            }
            return out;
          };

          const nextLeft = distribute(r.leftStartWidths, targetLeft, leftSubMin);
          const nextRight = distribute(r.rightStartWidths, targetRight, rightSubMin);
          setColWidths((prev) => {
            const next = [...prev];
            r.leftCols!.forEach((colIdx, k) => {
              next[colIdx] = nextLeft[k];
            });
            r.rightCols!.forEach((colIdx, k) => {
              next[colIdx] = nextRight[k];
            });
            return next;
          });
        } else {
          // Outer right edge of the table
          const nextW = Math.max(24, r.startSize + rawDelta);
          setColWidths((prev) => prev.map((w, i) => (i === r.index ? nextW : w)));
        }
      } else {
        const delta = e.clientY - r.startPos;
        const nextH = Math.max(24, Math.round(r.startSize + delta));
        setRowHeights((prev) => prev.map((h, i) => (i === r.index ? nextH : h)));
      }
    };
    const onUp = () => {
      if (resizeRef.current) {
        resizeRef.current = null;
        document.body.style.cursor = "";
      }
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, []);

  const handlePaperChange = (nextPaper: PaperWidthKey) => {
    pushHistory();
    setPaperWidth(nextPaper);
    const targetPx = PAPER_WIDTH_PX[nextPaper];
    if (!targetPx || colWidths.length === 0) return;
    const printableW = Math.max(240, targetPx - 64);
    const currentSum = colWidths.reduce((a, b) => a + b, 0) || 1;
    setColWidths((prev) =>
      prev.map((w) => Math.max(40, Math.round((w / currentSum) * printableW))),
    );
  };

  const goRefPage = (next: number) => {
    const clamped = Math.max(1, Math.min(pdfPages.length || 1, next));
    setRefPageNo(clamped);
    refPageDivs.current[clamped]?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleRefScroll = () => {
    const container = refScrollRef.current;
    if (!container || pdfPages.length === 0) return;
    const top = container.getBoundingClientRect().top;
    let best = refPageNo;
    let bestDist = Infinity;
    for (const p of pdfPages) {
      const el = refPageDivs.current[p.pageNo];
      if (!el) continue;
      const dist = Math.abs(el.getBoundingClientRect().top - top);
      if (dist < bestDist) {
        bestDist = dist;
        best = p.pageNo;
      }
    }
    if (best !== refPageNo) setRefPageNo(best);
  };

  const hasSelection = selStart !== null && selEnd !== null;
  const rMin = hasSelection ? Math.min(selStart.r, selEnd.r) : -1;
  const rMax = hasSelection ? Math.max(selStart.r, selEnd.r) : -1;
  const cMin = hasSelection ? Math.min(selStart.c, selEnd.c) : -1;
  const cMax = hasSelection ? Math.max(selStart.c, selEnd.c) : -1;

  const isSelected = (r: number, c: number) =>
    hasSelection && r >= rMin && r <= rMax && c >= cMin && c <= cMax;

  const activeCell = selStart ? grid[selStart.r]?.[selStart.c] : undefined;
  const rowCount = grid.length;
  const colCount = grid[0]?.length ?? 0;

  const clearSelection = () => {
    setSelStart(null);
    setSelEnd(null);
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  };

  const handleCellClick = (r: number, c: number, shiftKey: boolean) => {
    if (shiftKey && selStart) {
      setSelEnd({ r, c });
    } else {
      setSelStart({ r, c });
      setSelEnd({ r, c });
    }
  };

  const updateCellText = (r: number, c: number, text: string) => {
    const key = `${r}:${c}`;
    const now = Date.now();
    if (lastTextSnapRef.current.key !== key || now - lastTextSnapRef.current.time > 600) {
      pushHistory();
    }
    lastTextSnapRef.current = { key, time: now };
    setGrid((prev) =>
      prev.map((row, ri) =>
        ri === r ? row.map((cell, ci) => (ci === c ? { ...cell, text } : cell)) : row,
      ),
    );
  };

  const applyBorderStyleToTarget = (target: BorderTarget, spec: CellBorderSide) => {
    if (grid.length === 0) return;
    pushHistory();
    const totalR = grid.length;
    const totalC = grid[0]?.length ?? 0;
    const isMultiSelection = hasSelection && (rMin !== rMax || cMin !== cMax);
    const useWholeTable =
      !hasSelection ||
      (!isMultiSelection &&
        (target === "all" || target === "outer" || target === "inner" || target === "inner-h" || target === "inner-v"));

    const tr0 = useWholeTable ? 0 : rMin;
    const tr1 = useWholeTable ? totalR - 1 : rMax;
    const tc0 = useWholeTable ? 0 : cMin;
    const tc1 = useWholeTable ? totalC - 1 : cMax;

    const fallback: CellBorderSide = { width: borderWidth, style: borderStyle, color: borderColor };

    setGrid((prev) => {
      const next = prev.map((row) =>
        row.map((cell) => ({ ...cell, borders: cloneCellBorders(cell.borders) })),
      );
      const ensureBorders = (cell: TableCellModel): Required<CellBorders> => {
        const b = cell.borders ?? {};
        const full: Required<CellBorders> = {
          top: b.top ? { ...b.top } : { ...fallback },
          right: b.right ? { ...b.right } : { ...fallback },
          bottom: b.bottom ? { ...b.bottom } : { ...fallback },
          left: b.left ? { ...b.left } : { ...fallback },
        };
        cell.borders = full;
        return full;
      };

      const findOwner = (r: number, c: number): { r: number; c: number; cell: TableCellModel } | null => {
        if (r < 0 || r >= totalR || c < 0 || c >= totalC) return null;
        for (let rr = r; rr >= 0; rr -= 1) {
          for (let cc = c; cc >= 0; cc -= 1) {
            const cand = next[rr]?.[cc];
            if (cand && !cand.covered && rr + cand.rowSpan > r && cc + cand.colSpan > c) {
              return { r: rr, c: cc, cell: cand };
            }
          }
        }
        return null;
      };

      const setEdge = (r: number, c: number, side: keyof CellBorders) => {
        const own = findOwner(r, c);
        if (!own) return;
        const b = ensureBorders(own.cell);
        b[side] = { ...spec };
        // Sync shared adjacent cell edge so border-collapse displays the chosen style cleanly
        if (side === "top" && own.r > 0) {
          for (let cc = own.c; cc < own.c + own.cell.colSpan; cc += 1) {
            const adj = findOwner(own.r - 1, cc);
            if (adj) ensureBorders(adj.cell).bottom = { ...spec };
          }
        } else if (side === "bottom" && own.r + own.cell.rowSpan < totalR) {
          for (let cc = own.c; cc < own.c + own.cell.colSpan; cc += 1) {
            const adj = findOwner(own.r + own.cell.rowSpan, cc);
            if (adj) ensureBorders(adj.cell).top = { ...spec };
          }
        } else if (side === "left" && own.c > 0) {
          for (let rr = own.r; rr < own.r + own.cell.rowSpan; rr += 1) {
            const adj = findOwner(rr, own.c - 1);
            if (adj) ensureBorders(adj.cell).right = { ...spec };
          }
        } else if (side === "right" && own.c + own.cell.colSpan < totalC) {
          for (let rr = own.r; rr < own.r + own.cell.rowSpan; rr += 1) {
            const adj = findOwner(rr, own.c + own.cell.colSpan);
            if (adj) ensureBorders(adj.cell).left = { ...spec };
          }
        }
      };

      for (let ri = 0; ri < totalR; ri += 1) {
        for (let ci = 0; ci < totalC; ci += 1) {
          const cell = next[ri]?.[ci];
          if (!cell || cell.covered) continue;
          const cr0 = ri;
          const cr1 = ri + cell.rowSpan - 1;
          const cc0 = ci;
          const cc1 = ci + cell.colSpan - 1;
          const overlapsRange = cr0 <= tr1 && cr1 >= tr0 && cc0 <= tc1 && cc1 >= tc0;
          if (!overlapsRange) continue;

          if (target === "all") {
            setEdge(ri, ci, "top");
            setEdge(ri, ci, "right");
            setEdge(ri, ci, "bottom");
            setEdge(ri, ci, "left");
          } else if (target === "outer") {
            if (cr0 <= tr0) setEdge(ri, ci, "top");
            if (cr1 >= tr1) setEdge(ri, ci, "bottom");
            if (cc0 <= tc0) setEdge(ri, ci, "left");
            if (cc1 >= tc1) setEdge(ri, ci, "right");
          } else if (target === "inner" || target === "inner-h" || target === "inner-v") {
            if (target === "inner" || target === "inner-h") {
              if (cr0 > tr0) setEdge(ri, ci, "top");
              if (cr1 < tr1) setEdge(ri, ci, "bottom");
            }
            if (target === "inner" || target === "inner-v") {
              if (cc0 > tc0) setEdge(ri, ci, "left");
              if (cc1 < tc1) setEdge(ri, ci, "right");
            }
          } else if (target === "top") {
            if (cr0 <= tr0) setEdge(ri, ci, "top");
          } else if (target === "bottom") {
            if (cr1 >= tr1) setEdge(ri, ci, "bottom");
          } else if (target === "left") {
            if (cc0 <= tc0) setEdge(ri, ci, "left");
          } else if (target === "right") {
            if (cc1 >= tc1) setEdge(ri, ci, "right");
          }
        }
      }
      return next;
    });
  };

  const applyToSelection = (updater: (cell: TableCellModel) => TableCellModel) => {
    if (!hasSelection) return;
    pushHistory();
    lastTextSnapRef.current = { key: "", time: 0 };
    setGrid((prev) =>
      prev.map((row, ri) =>
        row.map((cell, ci) =>
          isSelected(ri, ci) && !cell.covered ? updater(cell) : cell,
        ),
      ),
    );
  };

  const handleMerge = () => {
    if (!hasSelection || (rMin === rMax && cMin === cMax)) return;
    pushHistory();
    setGrid((prev) => {
      const next = prev.map((row) => row.map((c) => ({ ...c })));
      const texts: string[] = [];
      for (let r = rMin; r <= rMax; r += 1) {
        for (let c = cMin; c <= cMax; c += 1) {
          const cell = next[r][c];
          if (!cell.covered && cell.text.trim()) texts.push(cell.text.trim());
          if (r === rMin && c === cMin) continue;
          next[r][c] = {
            ...cell,
            text: "",
            rowSpan: 1,
            colSpan: 1,
            covered: true,
          };
        }
      }
      next[rMin][cMin] = {
        ...next[rMin][cMin],
        text: texts.join(" "),
        rowSpan: rMax - rMin + 1,
        colSpan: cMax - cMin + 1,
        covered: false,
      };
      return next;
    });
    setSelStart({ r: rMin, c: cMin });
    setSelEnd({ r: rMin, c: cMin });
  };

  const handleSplit = () => {
    if (!hasSelection) return;
    const cell = grid[rMin]?.[cMin];
    if (!cell || (cell.rowSpan === 1 && cell.colSpan === 1)) return;
    pushHistory();
    setGrid((prev) => {
      const next = prev.map((row) => row.map((c) => ({ ...c })));
      const rs = next[rMin][cMin].rowSpan;
      const cs = next[rMin][cMin].colSpan;
      for (let dr = 0; dr < rs; dr += 1) {
        for (let dc = 0; dc < cs; dc += 1) {
          if (dr === 0 && dc === 0) continue;
          if (next[rMin + dr]?.[cMin + dc]) {
            next[rMin + dr][cMin + dc] = {
              text: "",
              isHeader: cell.isHeader,
              rowSpan: 1,
              colSpan: 1,
              bgColor: cell.bgColor,
              textColor: cell.textColor,
              fontSize: cell.fontSize,
              fontWeight: cell.fontWeight,
              align: cell.align,
              vAlign: cell.vAlign,
              covered: false,
            };
          }
        }
      }
      next[rMin][cMin] = { ...next[rMin][cMin], rowSpan: 1, colSpan: 1 };
      return next;
    });
  };

  const handleAddRow = () => {
    pushHistory();
    const insertAt = hasSelection ? Math.min(rowCount, rMax + 1) : rowCount;
    const newRow: TableCellModel[] = Array.from({ length: colCount }, () => ({
      text: "",
      isHeader: false,
      rowSpan: 1,
      colSpan: 1,
      bgColor: "",
      textColor: "",
      fontSize: 13,
      fontWeight: "normal",
      align: "left",
      vAlign: "middle",
    }));
    setGrid((prev) => [...prev.slice(0, insertAt), newRow, ...prev.slice(insertAt)]);
    setRowHeights((prev) => [...prev.slice(0, insertAt), 44, ...prev.slice(insertAt)]);
  };

  const handleDeleteRow = () => {
    if (!hasSelection || rowCount <= 1) return;
    pushHistory();
    setGrid((prev) => prev.filter((_, idx) => idx !== rMin));
    setRowHeights((prev) => prev.filter((_, idx) => idx !== rMin));
    setSelStart({ r: Math.max(0, rMin - 1), c: cMin });
    setSelEnd({ r: Math.max(0, rMin - 1), c: cMin });
  };

  const handleAddCol = () => {
    pushHistory();
    const insertAt = hasSelection ? Math.min(colCount, cMax + 1) : colCount;
    setGrid((prev) =>
      prev.map((row) => [
        ...row.slice(0, insertAt),
        {
          text: "",
          isHeader: row[0]?.isHeader ?? false,
          rowSpan: 1,
          colSpan: 1,
          bgColor: "",
          textColor: "",
          fontSize: 13,
          fontWeight: row[0]?.isHeader ? "bold" : "normal",
          align: "left",
          vAlign: "middle",
        },
        ...row.slice(insertAt),
      ]),
    );
    setColWidths((prev) => [...prev.slice(0, insertAt), 120, ...prev.slice(insertAt)]);
  };

  const handleDeleteCol = () => {
    if (!hasSelection || colCount <= 1) return;
    pushHistory();
    setGrid((prev) => prev.map((row) => row.filter((_, idx) => idx !== cMin)));
    setColWidths((prev) => prev.filter((_, idx) => idx !== cMin));
    setSelStart({ r: rMin, c: Math.max(0, cMin - 1) });
    setSelEnd({ r: rMin, c: Math.max(0, cMin - 1) });
  };

  return (
    <DraggableModal
      open={open}
      title={isEn ? "Visual Table Editor" : "표 서식 편집기"}
      subtitle={
        isEn
          ? "Click a cell, Shift+Click to select a range for merging."
          : "셀 클릭 후 Shift+클릭으로 여러 셀을 선택해 병합·서식 편집하세요."
      }
      inlineHeader
      maxWidthClass={pdfPages.length > 0 ? "max-w-[94vw]" : "max-w-5xl"}
      closeLabel={isEn ? "Close" : "닫기"}
      onClose={onClose}
      icon={<TableIcon className="h-5 w-5 shrink-0" style={{ color: "var(--accent)" }} />}
    >
      <div
        className={`grid grid-cols-1 gap-4 p-4 ${
          pdfPages.length > 0 ? "lg:grid-cols-[0.85fr_1.35fr]" : ""
        }`}
      >
        {/* Left: Source PDF Reference Preview (matches main app continuous preview) */}
        {pdfPages.length > 0 && (
          <div
            className="flex flex-col overflow-hidden rounded-xl border"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--bg-app)",
              maxHeight: "76vh",
            }}
          >
            <div
              className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2 text-[11px]"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--bg-subtle)",
              }}
            >
              <span className="font-bold truncate" style={{ color: "var(--text-primary)" }}>
                {isEn ? "Source PDF" : "원본 PDF 비교"}
              </span>
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  disabled={refPageNo <= 1}
                  onClick={() => goRefPage(refPageNo - 1)}
                  className="rounded p-1 cursor-pointer disabled:opacity-35"
                  style={{ color: "var(--text-secondary)" }}
                  title={isEn ? "Previous Page" : "이전 페이지"}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="px-1 font-semibold whitespace-nowrap" style={{ color: "var(--text-secondary)" }}>
                  {refPageNo} / {pdfPages.length}
                </span>
                <button
                  type="button"
                  disabled={refPageNo >= pdfPages.length}
                  onClick={() => goRefPage(refPageNo + 1)}
                  className="rounded p-1 cursor-pointer disabled:opacity-35"
                  style={{ color: "var(--text-secondary)" }}
                  title={isEn ? "Next Page" : "다음 페이지"}
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRefFitMode("manual");
                    setRefZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))));
                  }}
                  className="ml-1 rounded p-1 cursor-pointer"
                  style={{ color: "var(--text-secondary)" }}
                  title={isEn ? "Zoom Out" : "축소"}
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="w-8 text-center" style={{ color: "var(--text-muted)" }}>
                  {refFitMode === "width"
                    ? isEn ? "W" : "폭"
                    : refFitMode === "height"
                      ? isEn ? "H" : "높이"
                      : `${Math.round(refZoom * 100)}%`}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setRefFitMode("manual");
                    setRefZoom((z) => Math.min(2.5, Number((z + 0.15).toFixed(2))));
                  }}
                  className="rounded p-1 cursor-pointer"
                  style={{ color: "var(--text-secondary)" }}
                  title={isEn ? "Zoom In" : "확대"}
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRefFitMode("width");
                    setRefZoom(1);
                  }}
                  className="rounded p-1 cursor-pointer"
                  style={{
                    color: refFitMode === "width" ? "var(--accent)" : "var(--text-secondary)",
                    backgroundColor: refFitMode === "width" ? "var(--accent-soft)" : "transparent",
                  }}
                  title={isEn ? "Fit Width" : "좌우 폭 맞추기"}
                >
                  <MoveHorizontal className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRefFitMode("height");
                    setRefZoom(1);
                  }}
                  className="rounded p-1 cursor-pointer"
                  style={{
                    color: refFitMode === "height" ? "var(--accent)" : "var(--text-secondary)",
                    backgroundColor: refFitMode === "height" ? "var(--accent-soft)" : "transparent",
                  }}
                  title={isEn ? "Fit Height" : "상하 높이 맞추기"}
                >
                  <MoveVertical className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <div
              ref={refScrollRef}
              onScroll={handleRefScroll}
              className="flex-1 overflow-auto p-3"
            >
              <div className="flex flex-col items-center gap-3">
                {pdfPages.map((p) => (
                  <div
                    key={p.pageNo}
                    ref={(el) => {
                      refPageDivs.current[p.pageNo] = el;
                    }}
                    className="flex flex-col items-center gap-1"
                    style={
                      refFitMode === "height"
                        ? { height: "64vh" }
                        : { width: `${Math.round(refZoom * 100)}%`, maxWidth: "none" }
                    }
                  >
                    <img
                      src={p.url}
                      alt={`PDF page ${p.pageNo}`}
                      loading="lazy"
                      className={
                        refFitMode === "height"
                          ? "h-full w-auto max-w-none rounded border shadow-sm object-contain bg-white"
                          : "w-full rounded border shadow-sm bg-white"
                      }
                      style={{ borderColor: "var(--border)" }}
                      draggable={false}
                    />
                    <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                      {p.pageNo} / {pdfPages.length}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Right: Visual Table Editor */}
        <div className="space-y-3 min-w-0">
        {/* Visual Toolbar (2 Rows: 1 = Table/Cell, 2 = Text) */}
        <div
          className="flex flex-col gap-2 rounded-xl border p-2.5 text-[11px]"
          style={{ borderColor: "var(--border)", backgroundColor: "var(--bg-subtle)" }}
        >
          {/* Row 1: Table & Cell Properties */}
          <div className="flex flex-wrap items-center gap-2 border-b pb-2" style={{ borderColor: "var(--border)" }}>
            {/* Undo / Redo */}
            <div className="flex items-center gap-0.5 pr-2 border-r" style={{ borderColor: "var(--border-strong)" }}>
              <button
                type="button"
                onClick={handleUndo}
                disabled={!historyMeta.canUndo}
                className="flex h-7 w-7 items-center justify-center rounded border cursor-pointer disabled:opacity-35"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                title={isEn ? "Undo (⌘Z / Ctrl+Z)" : "실행 취소 (⌘Z / Ctrl+Z)"}
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={!historyMeta.canRedo}
                className="flex h-7 w-7 items-center justify-center rounded border cursor-pointer disabled:opacity-35"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                title={isEn ? "Redo (⌘⇧Z / Ctrl+Y)" : "다시 실행 (⌘⇧Z / Ctrl+Y)"}
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Merge / Split */}
            <div className="flex items-center gap-1 pr-2 border-r" style={{ borderColor: "var(--border-strong)" }}>
              <button
                type="button"
                onClick={handleMerge}
                disabled={rMin === rMax && cMin === cMax}
                className="inline-flex h-7 items-center gap-1 rounded border px-2 font-medium cursor-pointer disabled:opacity-40 whitespace-nowrap"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                <Combine className="h-3.5 w-3.5 shrink-0" />
                <span>{isEn ? "Merge" : "병합"}</span>
              </button>
              <button
                type="button"
                onClick={handleSplit}
                disabled={!activeCell || (activeCell.rowSpan === 1 && activeCell.colSpan === 1)}
                className="inline-flex h-7 items-center gap-1 rounded border px-2 font-medium cursor-pointer disabled:opacity-40 whitespace-nowrap"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                <SplitSquareHorizontal className="h-3.5 w-3.5 shrink-0" />
                <span>{isEn ? "Split" : "분할"}</span>
              </button>
            </div>

            {/* Row / Col */}
            <div className="flex items-center gap-1 pr-2 border-r" style={{ borderColor: "var(--border-strong)" }}>
              <button
                type="button"
                onClick={handleAddRow}
                className="inline-flex h-7 items-center gap-1 rounded border px-2 font-medium cursor-pointer whitespace-nowrap"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                <Rows3 className="h-3.5 w-3.5 shrink-0" />
                <span>{isEn ? "+Row" : "행 추가"}</span>
              </button>
              <button
                type="button"
                onClick={handleDeleteRow}
                className="inline-flex h-7 items-center gap-1 rounded border px-1.5 cursor-pointer whitespace-nowrap"
                style={{ borderColor: "var(--border)", backgroundColor: "var(--bg-surface)", color: "var(--danger)" }}
                title={isEn ? "Delete Row" : "행 삭제"}
              >
                <Trash2 className="h-3 w-3 shrink-0" />
                <span>{isEn ? "Row" : "행"}</span>
              </button>
              <button
                type="button"
                onClick={handleAddCol}
                className="inline-flex h-7 items-center gap-1 rounded border px-2 font-medium cursor-pointer whitespace-nowrap"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                <Columns3 className="h-3.5 w-3.5 shrink-0" />
                <span>{isEn ? "+Col" : "열 추가"}</span>
              </button>
              <button
                type="button"
                onClick={handleDeleteCol}
                className="inline-flex h-7 items-center gap-1 rounded border px-1.5 cursor-pointer whitespace-nowrap"
                style={{ borderColor: "var(--border)", backgroundColor: "var(--bg-surface)", color: "var(--danger)" }}
                title={isEn ? "Delete Column" : "열 삭제"}
              >
                <Trash2 className="h-3 w-3 shrink-0" />
                <span>{isEn ? "Col" : "열"}</span>
              </button>
            </div>

            {/* Cell Background Color */}
            <div className="inline-flex items-center gap-1 pr-2 border-r" style={{ borderColor: "var(--border-strong)" }}>
              <span style={{ color: "var(--text-muted)" }}>{isEn ? "Cell BG" : "셀 배경색"}</span>
              <CellColorPicker
                value={activeCell?.bgColor || ""}
                onChange={(color) =>
                  applyToSelection((c) => {
                    let nextTextColor = c.textColor;
                    if (isLightHexColor(color) && isLightHexColor(c.textColor)) {
                      nextTextColor = "";
                    } else if (isDarkHexColor(color) && (!c.textColor || isDarkHexColor(c.textColor))) {
                      nextTextColor = "#ffffff";
                    }
                    return { ...c, bgColor: color, textColor: nextTextColor };
                  })
                }
                title={isEn ? "Cell Background Color" : "셀 배경색 선택"}
                noneLabel={isEn ? "No Fill (White)" : "색 없음 (흰색 적용)"}
                customLabel={isEn ? "Custom Color" : "사용자 지정 색상"}
              />
              <button
                type="button"
                onClick={() =>
                  applyToSelection((c) => ({
                    ...c,
                    bgColor: "#ffffff",
                    textColor: isLightHexColor(c.textColor) ? "" : c.textColor,
                  }))
                }
                className="rounded border px-1.5 py-0.5 cursor-pointer whitespace-nowrap"
                style={{ borderColor: "var(--border)", backgroundColor: "var(--bg-surface)" }}
                title={isEn ? "Set White Background" : "배경색 없음 (흰색 적용)"}
              >
                {isEn ? "Clear" : "없음"}
              </button>
            </div>

            {/* Spacing: Cell Padding & Row Gap */}
            <label className="inline-flex items-center gap-1 pr-2 border-r" style={{ borderColor: "var(--border-strong)" }}>
              <span style={{ color: "var(--text-muted)" }}>{isEn ? "Pad" : "셀 여백"}</span>
              <input
                type="number"
                min={0}
                max={32}
                value={cellPadding}
                onChange={(e) => setCellPadding(Math.max(0, Number(e.target.value) || 0))}
                className="h-7 w-12 rounded border px-1.5 text-center outline-none"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              />
            </label>
            <label className="inline-flex items-center gap-1 pr-2 border-r" style={{ borderColor: "var(--border-strong)" }}>
              <span style={{ color: "var(--text-muted)" }}>{isEn ? "Row Gap" : "행 간격"}</span>
              <input
                type="number"
                min={0}
                max={24}
                value={rowGap}
                onChange={(e) => setRowGap(Math.max(0, Number(e.target.value) || 0))}
                className="h-7 w-12 rounded border px-1.5 text-center outline-none"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              />
            </label>

            {/* Border Controls */}
            <div className="flex items-center gap-1.5 pr-2 border-r" style={{ borderColor: "var(--border-strong)" }}>
              <span style={{ color: "var(--text-muted)" }}>{isEn ? "Border" : "테두리"}</span>
              <select
                value={borderTarget}
                onChange={(e) => setBorderTarget(e.target.value as BorderTarget)}
                className="h-7 rounded border px-1.5 outline-none cursor-pointer"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                title={isEn ? "Border Target Area" : "테두리 적용 범위"}
              >
                <option value="all">{isEn ? "All" : "전체 선"}</option>
                <option value="outer">{isEn ? "Outer" : "바깥쪽"}</option>
                <option value="inner">{isEn ? "Inner All" : "안쪽 선"}</option>
                <option value="inner-h">{isEn ? "Inner H" : "안쪽 가로"}</option>
                <option value="inner-v">{isEn ? "Inner V" : "안쪽 세로"}</option>
                <option value="top">{isEn ? "Top" : "위쪽"}</option>
                <option value="bottom">{isEn ? "Bottom" : "아래쪽"}</option>
                <option value="left">{isEn ? "Left" : "왼쪽"}</option>
                <option value="right">{isEn ? "Right" : "오른쪽"}</option>
              </select>
              <input
                type="color"
                value={borderColor}
                onChange={(e) => {
                  const nextColor = e.target.value;
                  setBorderColor(nextColor);
                  applyBorderStyleToTarget(borderTarget, { width: borderWidth, style: borderStyle, color: nextColor });
                }}
                className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                title={isEn ? "Border Color" : "테두리 색상"}
              />
              <input
                type="number"
                min={0}
                max={6}
                value={borderWidth}
                onChange={(e) => {
                  const nextW = Math.max(0, Math.min(6, Number(e.target.value) || 0));
                  setBorderWidth(nextW);
                  applyBorderStyleToTarget(borderTarget, { width: nextW, style: borderStyle, color: borderColor });
                }}
                className="h-7 w-11 rounded border px-1 text-center outline-none"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                title={isEn ? "Border Width (px)" : "테두리 굵기 (px)"}
              />
              <select
                value={borderStyle}
                onChange={(e) => {
                  const nextS = e.target.value as BorderStyle;
                  setBorderStyle(nextS);
                  const effW = nextS === "double" ? Math.max(3, borderWidth) : Math.max(1, borderWidth);
                  if (nextS === "double" && borderWidth < 3) setBorderWidth(3);
                  applyBorderStyleToTarget(borderTarget, { width: effW, style: nextS, color: borderColor });
                }}
                className="h-7 rounded border px-1.5 outline-none cursor-pointer"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                <option value="solid">{isEn ? "Solid" : "실선"}</option>
                <option value="dashed">{isEn ? "Dashed" : "파선"}</option>
                <option value="dotted">{isEn ? "Dotted" : "점선"}</option>
                <option value="double">{isEn ? "Double" : "이중선"}</option>
                <option value="none">{isEn ? "None" : "없음"}</option>
              </select>
              <button
                type="button"
                onClick={() =>
                  applyBorderStyleToTarget(borderTarget, {
                    width: borderStyle === "double" ? Math.max(3, borderWidth) : borderWidth,
                    style: borderStyle,
                    color: borderColor,
                  })
                }
                className="h-7 rounded border px-2 font-medium cursor-pointer whitespace-nowrap"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                title={isEn ? "Apply border to target" : "선택한 범위에 테두리 스타일 적용"}
              >
                {isEn ? "Apply" : "적용"}
              </button>
            </div>

            {/* Paper Width Selector */}
            <label className="inline-flex items-center gap-1.5">
              <span style={{ color: "var(--text-muted)" }}>{isEn ? "Paper" : "용지 폭"}</span>
              <select
                value={paperWidth}
                onChange={(e) => handlePaperChange(e.target.value as PaperWidthKey)}
                className="h-7 rounded border px-1.5 outline-none cursor-pointer"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
              >
                <option value="A4">A4 (210mm)</option>
                <option value="B5">B5 (176mm)</option>
                <option value="Letter">Letter (216mm)</option>
                <option value="A3">A3 (297mm)</option>
                <option value="auto">{isEn ? "Auto" : "자동"}</option>
              </select>
            </label>
          </div>

          {/* Row 2: Text Properties */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Text Align */}
            <div className="flex items-center gap-0.5 pr-2 border-r" style={{ borderColor: "var(--border-strong)" }}>
              {(
                [
                  { align: "left", icon: AlignLeft, label: "왼쪽" },
                  { align: "center", icon: AlignCenter, label: "가운데" },
                  { align: "right", icon: AlignRight, label: "오른쪽" },
                ] as const
              ).map(({ align, icon: Icon, label }) => (
                <button
                  key={align}
                  type="button"
                  onClick={() => applyToSelection((c) => ({ ...c, align }))}
                  className="flex h-7 w-7 items-center justify-center rounded border cursor-pointer"
                  style={{
                    borderColor: activeCell?.align === align ? "var(--accent)" : "var(--border)",
                    backgroundColor: activeCell?.align === align ? "var(--accent-soft)" : "var(--bg-surface)",
                    color: activeCell?.align === align ? "var(--accent)" : "var(--text-secondary)",
                  }}
                  title={label}
                >
                  <Icon className="h-3.5 w-3.5" />
                </button>
              ))}
            </div>

            {/* Vertical Text Align (Top / Middle / Bottom) */}
            <div className="flex items-center gap-0.5 pr-2 border-r" style={{ borderColor: "var(--border-strong)" }}>
              {(
                [
                  { vAlign: "top", label: isEn ? "Align Top" : "위쪽 정렬" },
                  { vAlign: "middle", label: isEn ? "Align Middle" : "세로 가운데 정렬" },
                  { vAlign: "bottom", label: isEn ? "Align Bottom" : "아래쪽 정렬" },
                ] as const
              ).map(({ vAlign, label }) => (
                <button
                  key={vAlign}
                  type="button"
                  onClick={() => applyToSelection((c) => ({ ...c, vAlign }))}
                  className="flex h-7 w-7 items-center justify-center rounded border cursor-pointer"
                  style={{
                    borderColor: activeCell?.vAlign === vAlign ? "var(--accent)" : "var(--border)",
                    backgroundColor: activeCell?.vAlign === vAlign ? "var(--accent-soft)" : "var(--bg-surface)",
                    color: activeCell?.vAlign === vAlign ? "var(--accent)" : "var(--text-secondary)",
                  }}
                  title={label}
                >
                  <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                    {vAlign === "top" && (
                      <>
                        <line x1="2.5" y1="3" x2="13.5" y2="3" />
                        <line x1="4.5" y1="6.5" x2="11.5" y2="6.5" />
                        <line x1="6" y1="10" x2="10" y2="10" />
                      </>
                    )}
                    {vAlign === "middle" && (
                      <>
                        <line x1="4.5" y1="5" x2="11.5" y2="5" />
                        <line x1="2.5" y1="8" x2="13.5" y2="8" />
                        <line x1="4.5" y1="11" x2="11.5" y2="11" />
                      </>
                    )}
                    {vAlign === "bottom" && (
                      <>
                        <line x1="6" y1="6" x2="10" y2="6" />
                        <line x1="4.5" y1="9.5" x2="11.5" y2="9.5" />
                        <line x1="2.5" y1="13" x2="13.5" y2="13" />
                      </>
                    )}
                  </svg>
                </button>
              ))}
            </div>

            {/* Font Size */}
            <label className="inline-flex items-center gap-1 pr-2 border-r" style={{ borderColor: "var(--border-strong)" }}>
              <span style={{ color: "var(--text-muted)" }}>{isEn ? "Size" : "크기"}</span>
              <input
                type="number"
                min={8}
                max={72}
                value={activeCell?.fontSize ?? 13}
                onChange={(e) => {
                  const nextSize = Math.max(8, Math.min(72, Number(e.target.value) || 13));
                  applyToSelection((c) => ({ ...c, fontSize: nextSize }));
                }}
                className="h-7 w-12 rounded border px-1 text-center outline-none"
                style={{ borderColor: "var(--border-strong)", backgroundColor: "var(--bg-surface)" }}
                title={isEn ? "Font Size (px)" : "글자 크기 (px)"}
              />
            </label>

            {/* Bold Toggle (B) */}
            <div className="flex items-center pr-2 border-r" style={{ borderColor: "var(--border-strong)" }}>
              <button
                type="button"
                onClick={() =>
                  applyToSelection((c) => ({
                    ...c,
                    fontWeight: c.fontWeight === "bold" ? "normal" : "bold",
                  }))
                }
                className="flex h-7 w-7 items-center justify-center rounded border text-[13px] font-bold cursor-pointer"
                style={{
                  borderColor: activeCell?.fontWeight === "bold" ? "var(--accent)" : "var(--border)",
                  backgroundColor: activeCell?.fontWeight === "bold" ? "var(--accent-soft)" : "var(--bg-surface)",
                  color: activeCell?.fontWeight === "bold" ? "var(--accent)" : "var(--text-secondary)",
                }}
                title={isEn ? "Bold (Toggle)" : "굵게 (전환)"}
                aria-pressed={activeCell?.fontWeight === "bold"}
              >
                B
              </button>
            </div>

            {/* Text Color */}
            <div className="flex items-center gap-1.5">
              <span style={{ color: "var(--text-muted)" }}>{isEn ? "Color" : "글자색"}</span>
              <input
                type="color"
                value={toHexColor(activeCell?.textColor || "", "#111827")}
                onChange={(e) => applyToSelection((c) => ({ ...c, textColor: e.target.value }))}
                className="h-6 w-6 cursor-pointer rounded border-0 bg-transparent p-0"
                title={isEn ? "Text Color" : "글자 색상"}
              />
              <button
                type="button"
                onClick={() => applyToSelection((c) => ({ ...c, textColor: "" }))}
                className="rounded border px-1.5 py-0.5 cursor-pointer whitespace-nowrap"
                style={{ borderColor: "var(--border)", backgroundColor: "var(--bg-surface)" }}
              >
                {isEn ? "Default" : "기본"}
              </button>
            </div>
          </div>
        </div>

        {/* Editable Table Grid (sized to selected paper width) */}
        <div
          onClick={clearSelection}
          className="max-h-[52vh] overflow-auto rounded-xl border p-4"
          style={{ borderColor: "var(--border)", backgroundColor: "var(--bg-app)" }}
        >
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) clearSelection();
            }}
            className="mx-auto rounded-lg border p-6 shadow-xs overflow-x-auto"
            style={{
              width: PAPER_WIDTH_PX[paperWidth]
                ? `${Math.max(PAPER_WIDTH_PX[paperWidth]!, (colWidths.reduce((a, b) => a + b, 0) || 600) + 52)}px`
                : "100%",
              minWidth: `${(colWidths.reduce((a, b) => a + b, 0) || 600) + 52}px`,
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-strong)",
            }}
          >
          <table
            ref={editorTableRef}
            onClick={(e) => e.stopPropagation()}
            style={{
              tableLayout: "fixed",
              width: `${colWidths.reduce((a, b) => a + b, 0) || 600}px`,
              margin: "0 auto",
              borderCollapse: rowGap > 0 ? "separate" : "collapse",
              borderSpacing: rowGap > 0 ? `0 ${rowGap}px` : "0",
            }}
          >
            <colgroup>
              {colWidths.map((w, ci) => (
                <col key={ci} style={{ width: `${w}px` }} />
              ))}
            </colgroup>
            <tbody>
              {grid.map((row, ri) => (
                <tr key={ri} style={{ height: `${rowHeights[ri] ?? 34}px` }}>
                  {row.map((cell, ci) => {
                    if (cell.covered) return null;
                    const selected = isSelected(ri, ci);
                    const Tag = cell.isHeader ? "th" : "td";
                    const rightEdgeCol = ci + cell.colSpan - 1;
                    const bottomEdgeRow = ri + cell.rowSpan - 1;
                    let cellPxW = 0;
                    for (let k = ci; k < Math.min(colWidths.length, ci + cell.colSpan); k += 1) {
                      cellPxW += colWidths[k] ?? 60;
                    }
                    const horizPad = computeCellHorizontalPadding(cellPxW, cellPadding);
                    const vertPad = cellPxW <= 36 ? Math.min(cellPadding, 4) : cellPadding;
                    const fallbackBorder: CellBorderSide = {
                      width: borderWidth,
                      style: borderStyle,
                      color: borderColor,
                    };
                    const bTop = formatBorderSideCss(cell.borders?.top ?? fallbackBorder);
                    const bRight = formatBorderSideCss(cell.borders?.right ?? fallbackBorder);
                    const bBottom = formatBorderSideCss(cell.borders?.bottom ?? fallbackBorder);
                    const bLeft = formatBorderSideCss(cell.borders?.left ?? fallbackBorder);
                    return (
                      <Tag
                        key={ci}
                        rowSpan={cell.rowSpan}
                        colSpan={cell.colSpan}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCellClick(ri, ci, e.shiftKey);
                        }}
                        className="relative"
                        style={{
                          boxSizing: "border-box",
                          borderTop: bTop,
                          borderRight: bRight,
                          borderBottom: bBottom,
                          borderLeft: bLeft,
                          padding: `${vertPad}px ${horizPad}px`,
                          backgroundColor:
                            cell.bgColor || (cell.isHeader ? "var(--bg-subtle)" : "var(--bg-surface)"),
                          textAlign: cell.align,
                          outline: selected ? "2px solid var(--accent)" : "none",
                          outlineOffset: "-2px",
                          verticalAlign: cell.vAlign,
                        }}
                      >
                        {cell.imageSrc && (
                          <img
                            src={cell.imageSrc}
                            alt={cell.imageAlt || ""}
                            className="block max-w-full max-h-40 object-contain rounded mx-auto mb-1 pointer-events-none select-none"
                            draggable={false}
                          />
                        )}
                        {(cell.text || !cell.imageSrc) && (
                          <textarea
                            ref={(el) => {
                              if (el) {
                                el.style.height = "auto";
                                el.style.height = `${el.scrollHeight}px`;
                              }
                            }}
                            value={cell.text}
                            onChange={(e) => {
                              e.currentTarget.style.height = "auto";
                              e.currentTarget.style.height = `${e.currentTarget.scrollHeight}px`;
                              updateCellText(ri, ci, e.target.value);
                            }}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCellClick(ri, ci, e.shiftKey);
                            }}
                            rows={1}
                            className="block w-full resize-none overflow-hidden bg-transparent leading-snug outline-none selectable-text whitespace-pre-wrap break-words"
                            style={{
                              textAlign: cell.align,
                              color: cell.textColor || "var(--text-primary)",
                              fontSize: `${cell.fontSize || 13}px`,
                              fontWeight: cell.fontWeight === "bold" ? 700 : 400,
                              minHeight: "20px",
                            }}
                          />
                        )}
                        {/* Column resize handle (vertical border) */}
                        <div
                          onMouseDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            pushHistory();
                            const leftCols: number[] = [];
                            for (let k = ci; k <= rightEdgeCol; k += 1) leftCols.push(k);
                            const rightCols: number[] = [];
                            if (rightEdgeCol < colWidths.length - 1) {
                              const adj = grid[ri]?.[rightEdgeCol + 1];
                              const adjSpan = adj && !adj.covered ? Math.max(1, adj.colSpan) : 1;
                              const adjEnd = Math.min(colWidths.length - 1, rightEdgeCol + adjSpan);
                              for (let k = rightEdgeCol + 1; k <= adjEnd; k += 1) rightCols.push(k);
                            }
                            resizeRef.current = {
                              type: "col",
                              index: rightEdgeCol,
                              startPos: e.clientX,
                              startSize: colWidths[rightEdgeCol] ?? 120,
                              leftCols: rightCols.length > 0 ? leftCols : undefined,
                              leftStartWidths:
                                rightCols.length > 0
                                  ? leftCols.map((k) => colWidths[k] ?? 120)
                                  : undefined,
                              rightCols: rightCols.length > 0 ? rightCols : undefined,
                              rightStartWidths:
                                rightCols.length > 0
                                  ? rightCols.map((k) => colWidths[k] ?? 120)
                                  : undefined,
                            };
                            document.body.style.cursor = "col-resize";
                          }}
                          className="absolute right-[-3px] top-0 bottom-0 z-10 w-[6px] cursor-col-resize hover:bg-blue-500/40"
                          title={isEn ? "Drag to resize column" : "드래그하여 열 너비 조절"}
                        />
                        {/* Row resize handle (horizontal border) */}
                        <div
                          onMouseDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            pushHistory();
                            resizeRef.current = {
                              type: "row",
                              index: bottomEdgeRow,
                              startPos: e.clientY,
                              startSize: rowHeights[bottomEdgeRow] ?? 44,
                            };
                            document.body.style.cursor = "row-resize";
                          }}
                          className="absolute bottom-[-3px] left-0 right-0 z-10 h-[6px] cursor-row-resize hover:bg-blue-500/40"
                          title={isEn ? "Drag to resize row" : "드래그하여 행 높이 조절"}
                        />
                      </Tag>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </div>

        {/* Footer Buttons */}
        <div className="flex items-center justify-end gap-2 pt-1 border-t" style={{ borderColor: "var(--border)" }}>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border px-4 py-2 text-[12px] font-medium cursor-pointer whitespace-nowrap"
            style={{
              borderColor: "var(--border-strong)",
              backgroundColor: "var(--bg-surface)",
              color: "var(--text-primary)",
            }}
          >
            {isEn ? "Cancel" : "취소"}
          </button>
          <button
            type="button"
            onClick={() => {
              const html = serializeGridToHtml(
                grid,
                colWidths,
                rowHeights,
                cellPadding,
                rowGap,
                borderColor,
                borderWidth,
                borderStyle,
              );
              onApply(html);
              onClose();
            }}
            className="rounded-lg px-5 py-2 text-[12px] font-semibold cursor-pointer whitespace-nowrap"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
          >
            {isEn ? "Apply Table" : "표 변경 적용"}
          </button>
        </div>
        </div>
      </div>
    </DraggableModal>
  );
};
