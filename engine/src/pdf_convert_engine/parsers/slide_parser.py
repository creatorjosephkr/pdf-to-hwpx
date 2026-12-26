"""Presentation slide visual-layout parser using native Apple Vision OCR + PDF object geometry.

Designed for outline-font / image-based landscape presentations (e.g. MiriCanvas, Canva, Figma,
Keynote/PPT exports where text is converted to vector curves and cards are embedded images/rects).
Reconstructs each slide into structured Markdown headings, multi-column HTML card tables with
sampled background/text colors, native vector tables, and cleanly cropped photos/icons/charts.
"""

from __future__ import annotations

import logging
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from statistics import median
from typing import Any

import numpy as np
import pdfplumber
from PIL import Image

from pdf_convert_engine.ir.schema import (
    Alignment,
    BBox,
    BlockType,
    DocumentBlock,
    DocumentIR,
    FigureBlock,
    LayoutBand,
    MarginBox,
    PageIR,
    PreflightReport,
    TableBlock,
    TableCellIR,
    TextBlock,
    TextRun,
)
from pdf_convert_engine.parsers.base import ParseOptions
from pdf_convert_engine.parsers.cropper import PageCropper
from pdf_convert_engine.parsers.typography import _is_white_or_none, color_to_hex
from pdf_convert_engine.parsers.vision_ocr import (
    VisionOcrLine,
    is_vision_ocr_available,
    run_vision_ocr_batch,
)

logger = logging.getLogger(__name__)


@dataclass
class _OcrItem:
    id: int
    bbox: BBox
    text: str
    font_size_pt: float
    fg_hex: str | None = None
    bg_hex: str | None = None
    bold: bool = False
    consumed: bool = False


@dataclass
class _SlideFigure:
    id: int
    bbox: BBox
    image_path: str
    width_pt: float
    height_pt: float
    is_icon: bool = False
    consumed: bool = False


@dataclass
class _SlideCard:
    bbox: BBox
    fill_hex: str | None
    ocr_items: list[_OcrItem] = field(default_factory=list)
    figures: list[_SlideFigure] = field(default_factory=list)
    is_chart: bool = False


def is_visual_presentation_pdf(preflight: PreflightReport) -> bool:
    """Return True if this PDF is a landscape outline-font / visual presentation slide deck
    that benefits from native Vision OCR + visual slide-layout reconstruction."""
    if not is_vision_ocr_available():
        return False
    if preflight.page_count <= 0 or not preflight.page_sizes_pt:
        return False

    landscape_pages = sum(
        1 for w, h in preflight.page_sizes_pt if h > 0 and (w / h) >= 1.25
    )
    if landscape_pages < max(1, int(preflight.page_count * 0.7)):
        return False

    # Trigger when majority of slides lack a native text layer (outline fonts / image slides)
    return preflight.scanned_pages >= max(1, int(preflight.page_count * 0.6))


def _rgb_to_hex(rgb: np.ndarray) -> str:
    r = int(max(0, min(255, round(float(rgb[0])))))
    g = int(max(0, min(255, round(float(rgb[1])))))
    b = int(max(0, min(255, round(float(rgb[2])))))
    return f"#{r:02x}{g:02x}{b:02x}"


def _sample_text_colors(
    img_arr: np.ndarray,
    bbox: BBox,
    pw: float,
    ph: float,
) -> tuple[str | None, str | None]:
    """Sample local foreground ink color and background color for an OCR text box."""
    ih, iw = img_arr.shape[:2]
    px0 = max(0, min(iw - 1, int(round(bbox.x0 / pw * iw))))
    py0 = max(0, min(ih - 1, int(round(bbox.y0 / ph * ih))))
    px1 = max(px0 + 1, min(iw, int(round(bbox.x1 / pw * iw))))
    py1 = max(py0 + 1, min(ih, int(round(bbox.y1 / ph * ih))))

    # Halo ring around box for local background
    pad = 3
    hx0, hy0 = max(0, px0 - pad), max(0, py0 - pad)
    hx1, hy1 = min(iw, px1 + pad), min(ih, py1 + pad)
    ring_pixels = np.concatenate(
        [
            img_arr[hy0:py0, hx0:hx1].reshape(-1, 3),
            img_arr[py1:hy1, hx0:hx1].reshape(-1, 3),
            img_arr[py0:py1, hx0:px0].reshape(-1, 3),
            img_arr[py0:py1, px1:hx1].reshape(-1, 3),
        ],
        axis=0,
    )
    if ring_pixels.size == 0:
        return None, None

    bg_rgb = np.median(ring_pixels, axis=0)
    bg_hex = _rgb_to_hex(bg_rgb)

    patch = img_arr[py0:py1, px0:px1].reshape(-1, 3).astype(np.float32)
    if patch.size == 0:
        return None, bg_hex

    dists = np.abs(patch - bg_rgb.astype(np.float32)).sum(axis=1)
    max_d = float(dists.max()) if dists.size else 0.0
    if max_d < 45.0:
        return None, bg_hex

    thresh = max(45.0, float(np.percentile(dists, 82)))
    ink = patch[dists >= thresh]
    if ink.size == 0:
        return None, bg_hex

    fg_rgb = np.median(ink, axis=0)
    fg_hex = _rgb_to_hex(fg_rgb)

    # Keep default dark charcoal text as None so normal body text stays crisp/clean
    r, g, b = float(fg_rgb[0]), float(fg_rgb[1]), float(fg_rgb[2])
    sat = max(r, g, b) - min(r, g, b)
    if max(r, g, b) < 88 and sat < 28:
        return None, bg_hex
    return fg_hex, bg_hex


def _sample_box_bg_uniformity(
    img_arr: np.ndarray,
    bbox: BBox,
    pw: float,
    ph: float,
) -> tuple[str | None, bool]:
    """Sample inner-margin ring of a candidate card bbox to determine fill hex and
    whether it is a uniform-background UI card vs a complex photograph."""
    ih, iw = img_arr.shape[:2]
    px0 = max(0, min(iw - 1, int(round(bbox.x0 / pw * iw))))
    py0 = max(0, min(ih - 1, int(round(bbox.y0 / ph * ih))))
    px1 = max(px0 + 2, min(iw, int(round(bbox.x1 / pw * iw))))
    py1 = max(py0 + 2, min(ih, int(round(bbox.y1 / ph * ih))))
    bw, bh = px1 - px0, py1 - py0
    if bw < 12 or bh < 12:
        return None, False

    in_x = max(3, int(bw * 0.08))
    in_y = max(3, int(bh * 0.10))
    band = max(2, min(8, int(min(bw, bh) * 0.05)))
    samples = []
    # Top/bottom/left/right inner strips inside the card border (skipping drop shadow)
    if py0 + in_y + band < py1 - in_y:
        samples.append(img_arr[py0 + in_y : py0 + in_y + band, px0 + in_x : px1 - in_x].reshape(-1, 3))
        samples.append(img_arr[py1 - in_y - band : py1 - in_y, px0 + in_x : px1 - in_x].reshape(-1, 3))
    if px0 + in_x + band < px1 - in_x:
        samples.append(img_arr[py0 + in_y : py1 - in_y, px0 + in_x : px0 + in_x + band].reshape(-1, 3))
        samples.append(img_arr[py0 + in_y : py1 - in_y, px1 - in_x - band : px1 - in_x].reshape(-1, 3))
    valid = [s for s in samples if s.size > 0]
    if not valid:
        return None, False

    ring = np.concatenate(valid, axis=0).astype(np.float32)
    med = np.median(ring, axis=0)
    mad = float(np.median(np.abs(ring - med)))
    std = float(np.std(ring))
    is_uniform = (mad < 14.0) or (std < 30.0)
    hex_c = _rgb_to_hex(med)
    # Normalize near-pure white to clean subtle card tint #f8fafc or #ffffff
    if _is_white_or_none(hex_c.lstrip("#").upper()):
        return "#ffffff", is_uniform
    return hex_c, is_uniform


def _crop_from_rendered(
    pil_img: Image.Image,
    bbox: BBox,
    pw: float,
    ph: float,
    out_path: Path,
    pad_pt: float = 1.0,
) -> tuple[float, float]:
    iw, ih = pil_img.size
    x0 = max(0.0, bbox.x0 - pad_pt)
    y0 = max(0.0, bbox.y0 - pad_pt)
    x1 = min(pw, bbox.x1 + pad_pt)
    y1 = min(ph, bbox.y1 + pad_pt)
    px0 = max(0, min(iw - 1, int(round(x0 / pw * iw))))
    py0 = max(0, min(ih - 1, int(round(y0 / ph * ih))))
    px1 = max(px0 + 1, min(iw, int(round(x1 / pw * iw))))
    py1 = max(py0 + 1, min(ih, int(round(y1 / ph * ih))))
    cropped = pil_img.crop((px0, py0, px1, py1))
    out_path.parent.mkdir(parents=True, exist_ok=True)
    cropped.save(out_path)
    return round(x1 - x0, 2), round(y1 - y0, 2)


def _cluster_coords(vals: list[float], tol: float = 4.0) -> list[float]:
    if not vals:
        return []
    s = sorted(vals)
    clusters: list[list[float]] = [[s[0]]]
    for v in s[1:]:
        if v - clusters[-1][-1] <= tol:
            clusters[-1].append(v)
        else:
            clusters.append([v])
    return [sum(c) / len(c) for c in clusters]


def _nearest_idx(edges: list[float], val: float) -> int:
    return min(range(len(edges)), key=lambda i: abs(edges[i] - val))


def _extract_slide_vector_tables(
    p_page: Any,
    page_no: int,
    pw: float,
    ph: float,
    ocr_items: list[_OcrItem],
    start_tbl_idx: int,
) -> list[TableBlock]:
    """Detect structured multi-row/multi-column tables drawn via aligned filled/stroked PDF rects
    (e.g. MiriCanvas / Canva slide tables) and populate cells with Apple Vision OCR text."""
    rects = getattr(p_page, "rects", None) or []
    cell_rects: list[tuple[BBox, str | None]] = []
    for r in rects:
        w = float(r.get("width", 0) or 0)
        h = float(r.get("height", 0) or 0)
        if not (35.0 <= w <= pw * 0.55 and 22.0 <= h <= ph * 0.25):
            continue
        rb = BBox(x0=float(r["x0"]), y0=float(r["top"]), x1=float(r["x1"]), y1=float(r["bottom"]))
        if rb.x0 < -4 or rb.y0 < -4 or rb.x1 > pw + 4 or rb.y1 > ph + 4:
            continue
        fill_hex = color_to_hex(r.get("non_stroking_color")) if r.get("fill") else None
        fill_str = f"#{fill_hex.lower()}" if fill_hex and not _is_white_or_none(fill_hex) else None
        cell_rects.append((rb, fill_str))

    if len(cell_rects) < 4:
        return []

    # Connected components of touching/adjacent cell rectangles (within 4pt)
    n = len(cell_rects)
    visited = [False] * n
    components: list[list[tuple[BBox, str | None]]] = []
    for i in range(n):
        if visited[i]:
            continue
        comp: list[tuple[BBox, str | None]] = []
        stack = [i]
        visited[i] = True
        while stack:
            cur = stack.pop()
            comp.append(cell_rects[cur])
            cb = cell_rects[cur][0]
            for j in range(n):
                if visited[j]:
                    continue
                ob = cell_rects[j][0]
                if (
                    ob.x0 <= cb.x1 + 5.0
                    and ob.x1 >= cb.x0 - 5.0
                    and ob.y0 <= cb.y1 + 5.0
                    and ob.y1 >= cb.y0 - 5.0
                ):
                    visited[j] = True
                    stack.append(j)
        if len(comp) >= 4:
            components.append(comp)

    tables: list[TableBlock] = []
    tbl_idx = start_tbl_idx

    for comp in components:
        xs = [v for b, _ in comp for v in (b.x0, b.x1)]
        ys = [v for b, _ in comp for v in (b.y0, b.y1)]
        col_edges = _cluster_coords(xs, tol=6.0)
        row_edges = _cluster_coords(ys, tol=6.0)
        num_cols = len(col_edges) - 1
        num_rows = len(row_edges) - 1
        if num_rows < 2 or num_cols < 2 or num_cols > 12 or num_rows > 20:
            continue

        tbox = BBox(x0=col_edges[0], y0=row_edges[0], x1=col_edges[-1], y1=row_edges[-1])
        # Verify at least 55% of grid area is tiled by rects (reject scattered bar charts!)
        rect_area_sum = sum(b.area for b, _ in comp)
        if rect_area_sum < tbox.area * 0.55:
            continue

        # Ensure uniform-ish row heights (bar charts have wildly different bar heights & 1 row!)
        col_widths = [round(max(24.0, col_edges[c + 1] - col_edges[c]), 2) for c in range(num_cols)]

        # Map fills onto (r, c) cells
        fill_grid: dict[tuple[int, int], str | None] = {}
        for rb, fhex in comp:
            c0 = _nearest_idx(col_edges, rb.x0)
            c1 = _nearest_idx(col_edges, rb.x1)
            r0 = _nearest_idx(row_edges, rb.y0)
            r1 = _nearest_idx(row_edges, rb.y1)
            if c1 > c0 and r1 > r0 and c0 < num_cols and r0 < num_rows:
                for rr in range(r0, min(num_rows, r1)):
                    for cc in range(c0, min(num_cols, c1)):
                        if (rr, cc) not in fill_grid or fhex:
                            fill_grid[(rr, cc)] = fhex

        # Gather OCR items inside each grid cell
        cells: list[TableCellIR] = []
        matched_ocr: list[_OcrItem] = []
        non_empty = 0
        for r in range(num_rows):
            for c in range(num_cols):
                cbox = BBox(x0=col_edges[c], y0=row_edges[r], x1=col_edges[c + 1], y1=row_edges[r + 1])
                in_cell = [
                    it
                    for it in ocr_items
                    if not it.consumed
                    and cbox.x0 - 4 <= it.bbox.center_x <= cbox.x1 + 4
                    and cbox.y0 - 4 <= it.bbox.center_y <= cbox.y1 + 4
                ]
                in_cell.sort(key=lambda x: (x.bbox.y0, x.bbox.x0))
                matched_ocr.extend(in_cell)
                txt = "\n".join(x.text for x in in_cell).strip()
                if txt:
                    non_empty += 1
                runs = [
                    TextRun(
                        text=x.text + ("\n" if idx < len(in_cell) - 1 else ""),
                        font_size_pt=x.font_size_pt,
                        bold=(r == 0 or c == 0 or x.bold),
                        color_hex=x.fg_hex.lstrip("#").upper() if x.fg_hex else None,
                    )
                    for idx, x in enumerate(in_cell)
                ]
                cells.append(
                    TableCellIR(
                        row=r,
                        col=c,
                        text=txt,
                        runs=runs,
                        is_header=(r == 0),
                        alignment=Alignment.CENTER,
                        fill_hex=fill_grid.get((r, c)),
                    )
                )

        if non_empty < max(4, int(num_rows * num_cols * 0.45)):
            continue

        for it in matched_ocr:
            it.consumed = True

        tables.append(
            TableBlock(
                id=f"p{page_no}_slidetbl_{tbl_idx}",
                page_no=page_no,
                bbox=tbox,
                num_rows=num_rows,
                num_cols=num_cols,
                col_widths_pt=col_widths,
                cells=cells,
                style_hint="grid",
                source="ocr",
            )
        )
        tbl_idx += 1

    return tables


def _has_bar_chart_rects(p_page: Any, box: BBox) -> bool:
    """Detect whether a card bbox contains a vector bar chart (>= 3 colored vertical/horizontal bars
    drawn via either PDF rects or shaded/rounded curves)."""
    shapes = list(getattr(p_page, "rects", None) or []) + list(getattr(p_page, "curves", None) or [])
    bars: list[tuple[float, float, float, float]] = []
    for r in shapes:
        if not r.get("fill"):
            continue
        raw_fill = r.get("non_stroking_color")
        if raw_fill is None:
            continue
        # Treat PDF shading pattern names (e.g. 'Sh3') as non-white gradient fills
        if not isinstance(raw_fill, str):
            fhex = color_to_hex(raw_fill)
            if _is_white_or_none(fhex):
                continue
        rb = BBox(x0=float(r["x0"]), y0=float(r["top"]), x1=float(r["x1"]), y1=float(r["bottom"]))
        if rb.intersection_ratio(box) < 0.85:
            continue
        if rb.width >= box.width * 0.65 or rb.height >= box.height * 0.80:
            continue
        if rb.width >= 18.0 and rb.height >= 40.0:
            bars.append((rb.x0, rb.y0, rb.x1, rb.y1))

    if len(bars) < 3:
        return False
    # Vertical bars share a common bottom baseline (within 10pt) and have varying heights
    bottoms = [b[3] for b in bars]
    heights = [b[3] - b[1] for b in bars]
    med_bot = median(bottoms)
    aligned_bottoms = sum(1 for b in bottoms if abs(b - med_bot) <= 10.0)
    if aligned_bottoms >= 3 and (max(heights) - min(heights)) >= 20.0:
        return True
    return False


def _format_single_column_ocr(
    items: list[_OcrItem],
) -> tuple[str, list[TextRun]]:
    """Format a single-column list of OCR lines into clean readable paragraphs."""
    if not items:
        return "", []
    ordered = sorted(items, key=lambda x: (x.bbox.y0, x.bbox.x0))
    # Group items on the same horizontal visual line
    visual_lines: list[list[_OcrItem]] = []
    for it in ordered:
        if not visual_lines:
            visual_lines.append([it])
            continue
        prev = visual_lines[-1]
        prev_cy = sum(x.bbox.center_y for x in prev) / len(prev)
        prev_h = max(8.0, median([x.bbox.height for x in prev]))
        if abs(it.bbox.center_y - prev_cy) <= prev_h * 0.55:
            prev.append(it)
        else:
            visual_lines.append([it])

    line_texts: list[tuple[str, float, str | None, bool, float, float]] = []
    for vl in visual_lines:
        vl.sort(key=lambda x: x.bbox.x0)
        joined = " ".join(x.text for x in vl).strip()
        if not joined:
            continue
        max_fs = max(x.font_size_pt for x in vl)
        fg = next((x.fg_hex for x in vl if x.fg_hex), None)
        is_b = any(x.bold for x in vl)
        y0 = min(x.bbox.y0 for x in vl)
        y1 = max(x.bbox.y1 for x in vl)
        line_texts.append((joined, max_fs, fg, is_b, y0, y1))

    if not line_texts:
        return "", []

    # Merge closely-spaced continuation lines within the same paragraph (unless bullet or size jump)
    paragraphs: list[tuple[str, float, str | None, bool]] = []
    for idx, (txt, fs, fg, is_b, y0, y1) in enumerate(line_texts):
        is_bullet = txt.startswith(("•", "-", "·", "→", "✓", "✔", "▶", "▪", "|"))
        if idx > 0 and not is_bullet:
            prev_txt, prev_fs, prev_fg, prev_b, _py0, py1 = line_texts[idx - 1]
            gap = y0 - py1
            same_style = abs(fs - prev_fs) <= 2.2 and (fg == prev_fg)
            prev_is_bullet = prev_txt.startswith(("•", "-", "·", "→", "✓", "✔", "▶", "▪"))
            if same_style and not prev_is_bullet and 0 <= gap <= max(8.0, (y1 - y0) * 0.55) and len(prev_txt) >= 8:
                p_txt, p_fs, p_fg, p_b = paragraphs[-1]
                paragraphs[-1] = (f"{p_txt} {txt}", p_fs, p_fg, p_b)
                continue
        paragraphs.append((txt, fs, fg, is_b))

    plain_lines = [p[0] for p in paragraphs]
    plain = "\n".join(plain_lines)
    runs: list[TextRun] = []
    for i, (p_txt, p_fs, p_fg, p_b) in enumerate(paragraphs):
        if i > 0:
            runs.append(TextRun(text="\n", font_size_pt=p_fs))
        runs.append(
            TextRun(
                text=p_txt,
                font_size_pt=p_fs,
                bold=p_b,
                color_hex=p_fg.lstrip("#").upper() if p_fg else None,
            )
        )
    return plain, runs


def _format_ocr_group_to_text_and_runs(
    items: list[_OcrItem],
) -> tuple[str, list[TextRun]]:
    """Format OCR lines inside a card/cell, reading column-by-column when a cell internally
    contains two side-by-side multi-line blocks (e.g. left title column + right bullet list)."""
    if len(items) >= 3:
        x_cols = _cluster_x_columns_generic([(it.bbox, it) for it in items], min_gap=22.0)
        if len(x_cols) >= 2 and all(len(c) >= 2 for c in x_cols):
            all_plain: list[str] = []
            all_runs: list[TextRun] = []
            for ci, col in enumerate(x_cols):
                c_items = [obj for _, obj in col if isinstance(obj, _OcrItem)]
                p_txt, p_runs = _format_single_column_ocr(c_items)
                if p_txt:
                    if ci > 0 and all_runs:
                        all_runs.append(TextRun(text="\n", font_size_pt=10.0))
                    all_plain.append(p_txt)
                    all_runs.extend(p_runs)
            return "\n".join(all_plain), all_runs
    return _format_single_column_ocr(items)


def _cluster_x_columns_generic(
    entries: list[tuple[BBox, Any]],
    min_gap: float = 20.0,
) -> list[list[tuple[BBox, Any]]]:
    """Partition items into non-overlapping left-to-right X-columns."""
    if not entries:
        return []
    ordered = sorted(entries, key=lambda e: (e[0].x0, e[0].y0))
    cols: list[tuple[float, float, list[tuple[BBox, Any]]]] = []
    for box, obj in ordered:
        placed = False
        for idx, (cx0, cx1, items) in enumerate(cols):
            if box.x0 <= cx1 + min_gap and box.x1 >= cx0 - min_gap:
                items.append((box, obj))
                cols[idx] = (min(cx0, box.x0), max(cx1, box.x1), items)
                placed = True
                break
        if not placed:
            cols.append((box.x0, box.x1, [(box, obj)]))

    merged = True
    while merged:
        merged = False
        cols.sort(key=lambda c: c[0])
        for i in range(len(cols) - 1):
            ax0, ax1, aitems = cols[i]
            bx0, bx1, bitems = cols[i + 1]
            if bx0 <= ax1 + min_gap:
                cols[i] = (min(ax0, bx0), max(ax1, bx1), aitems + bitems)
                cols.pop(i + 1)
                merged = True
                break

    return [c[2] for c in cols]


def _card_to_internal_columns(
    card: _SlideCard,
) -> tuple[_OcrItem | None, list[tuple[float, float, list[_OcrItem], list[_SlideFigure]]]]:
    """Split a wide card internally into an optional top card heading + K horizontal columns."""
    # Check if top-most OCR item is a card section heading spanning above multi-column content
    card_header: _OcrItem | None = None
    body_ocr = list(card.ocr_items)
    if len(body_ocr) >= 4:
        body_ocr.sort(key=lambda x: (x.bbox.y0, x.bbox.x0))
        top_it = body_ocr[0]
        rest = body_ocr[1:]
        min_rest_y = min(x.bbox.y0 for x in rest)
        if (
            top_it.bbox.y0 < card.bbox.y0 + card.bbox.height * 0.28
            and min_rest_y - top_it.bbox.y1 >= 12.0
            and top_it.bbox.height >= median([x.bbox.height for x in rest]) * 1.15
        ):
            # Only treat as top banner header if items below span significantly wider than top_it
            rest_x_span = max(x.bbox.x1 for x in rest) - min(x.bbox.x0 for x in rest)
            if rest_x_span >= card.bbox.width * 0.60:
                card_header = top_it
                body_ocr = rest

    entries: list[tuple[BBox, Any]] = [(it.bbox, it) for it in body_ocr] + [
        (fig.bbox, fig) for fig in card.figures
    ]
    if not entries:
        return card_header, []

    gap = max(18.0, card.bbox.width * 0.025)
    raw_cols = _cluster_x_columns_generic(entries, min_gap=gap)
    # Also try a tighter gap (10pt) if 1 col contains a figure clearly left/right of text
    if len(raw_cols) == 1 and card.figures and body_ocr:
        raw_cols = _cluster_x_columns_generic(entries, min_gap=8.0)

    out_cols: list[tuple[float, float, list[_OcrItem], list[_SlideFigure]]] = []
    for col in raw_cols:
        cx0 = min(b.x0 for b, _ in col)
        cx1 = max(b.x1 for b, _ in col)
        c_ocr = [obj for _, obj in col if isinstance(obj, _OcrItem)]
        c_figs = [obj for _, obj in col if isinstance(obj, _SlideFigure)]
        out_cols.append((cx0, cx1, c_ocr, c_figs))
    return card_header, out_cols


def _build_card_table_cell(
    row: int,
    col: int,
    ocr_items: list[_OcrItem],
    figures: list[_SlideFigure],
    fill_hex: str | None,
) -> TableCellIR:
    plain, runs = _format_ocr_group_to_text_and_runs(ocr_items)
    primary_fig = sorted(figures, key=lambda f: (f.bbox.y0, f.bbox.x0))[0] if figures else None
    align = Alignment.CENTER if (primary_fig and not plain) else Alignment.LEFT
    return TableCellIR(
        row=row,
        col=col,
        text=plain,
        runs=runs,
        image_path=primary_fig.image_path if primary_fig else None,
        image_alt=("Icon" if primary_fig.is_icon else "Figure") if primary_fig else None,
        is_header=False,
        alignment=align,
        fill_hex=fill_hex,
    )


def _v_overlap_ratio(a: BBox, b: BBox) -> float:
    ov = max(0.0, min(a.y1, b.y1) - max(a.y0, b.y0))
    mh = min(a.height, b.height)
    return ov / mh if mh > 0 else 0.0


def _h_overlap_ratio(a: BBox, b: BBox) -> float:
    ov = max(0.0, min(a.x1, b.x1) - max(a.x0, b.x0))
    mw = min(a.width, b.width)
    return ov / mw if mw > 0 else 0.0


def parse_presentation_slides(
    pdf_path: Path,
    preflight: PreflightReport,
    options: ParseOptions,
) -> DocumentIR:
    """Parse an outline-font / visual presentation PDF using native Apple Vision OCR
    combined with PDF image/rect geometry to reconstruct slide layouts."""
    assets_dir = options.assets_dir or (pdf_path.parent / f".{pdf_path.stem}_assets")
    assets_dir.mkdir(parents=True, exist_ok=True)

    with pdfplumber.open(pdf_path) as pdf:
        total = len(pdf.pages)
        start_page = options.page_range[0] if options.page_range else 1
        end_page = min(total, options.page_range[1]) if options.page_range else total
        page_nums = list(range(start_page, end_page + 1))

        # Step 1: Render slides to temp PNGs & run batch Apple Vision OCR
        with tempfile.TemporaryDirectory(prefix="hangeuldam_slides_") as tmp_dir_str:
            tmp_dir = Path(tmp_dir_str)
            rendered_paths: dict[int, Path] = {}
            page_dims: dict[int, tuple[float, float]] = {}

            with PageCropper(pdf_path) as cropper:
                for pno in page_nums:
                    p_page = pdf.pages[pno - 1]
                    pw, ph = float(p_page.width), float(p_page.height)
                    page_dims[pno] = (pw, ph)
                    # Aim for ~2160px wide crisp slide renders
                    dpi = min(144, max(96, int(round(2160.0 * 72.0 / max(pw, 1.0)))))
                    out_png = tmp_dir / f"slide_{pno}.png"
                    cropper.crop_bbox(pno, BBox(x0=0.0, y0=0.0, x1=pw, y1=ph), out_png, dpi=dpi, pad_pt=0.0)
                    rendered_paths[pno] = out_png

            ocr_batch = run_vision_ocr_batch([rendered_paths[p] for p in page_nums]) or {}

            # Detect repeated slide footer chrome across pages (bottom 9%)
            footer_counts: dict[str, int] = {}
            for pno in page_nums:
                lines = ocr_batch.get(str(rendered_paths[pno]), [])
                for ln in lines:
                    if ln.y0 >= 0.91 and len(ln.text) <= 60:
                        key = " ".join(ln.text.lower().split())
                        footer_counts[key] = footer_counts.get(key, 0) + 1
            repeated_footers = {k for k, cnt in footer_counts.items() if cnt >= 2}

            pages: list[PageIR] = []

            for pno in page_nums:
                p_page = pdf.pages[pno - 1]
                pw, ph = page_dims[pno]
                pil_img = Image.open(rendered_paths[pno]).convert("RGB")
                img_arr = np.array(pil_img)

                raw_lines = ocr_batch.get(str(rendered_paths[pno]), [])
                ocr_items: list[_OcrItem] = []
                footer_blocks: list[TextBlock] = []
                scale_pt = 540.0 / max(ph, 1.0)

                for idx, ln in enumerate(raw_lines):
                    bbox = BBox(
                        x0=round(ln.x0 * pw, 2),
                        y0=round(ln.y0 * ph, 2),
                        x1=round(ln.x1 * pw, 2),
                        y1=round(ln.y1 * ph, 2),
                    )
                    if bbox.width < 2.0 or bbox.height < 2.0:
                        continue
                    norm_key = " ".join(ln.text.lower().split())
                    if ln.y0 >= 0.91 and norm_key in repeated_footers:
                        footer_blocks.append(
                            TextBlock(
                                id=f"p{pno}_ftr_{idx}",
                                page_no=pno,
                                bbox=bbox,
                                block_type=BlockType.PAGE_FOOTER,
                                runs=[TextRun(text=ln.text, font_size_pt=8.0)],
                                plain_text=ln.text,
                                source="ocr",
                            )
                        )
                        continue

                    fs = round(max(8.0, min(42.0, bbox.height * 0.68 * scale_pt)), 1)
                    fg_hex, bg_hex = _sample_text_colors(img_arr, bbox, pw, ph)
                    ocr_items.append(
                        _OcrItem(
                            id=idx,
                            bbox=bbox,
                            text=ln.text,
                            font_size_pt=fs,
                            fg_hex=fg_hex,
                            bg_hex=bg_hex,
                            bold=(fs >= 15.0),
                        )
                    )

                # Step 2: Detect explicit vector tables (like Slide 5 4x3 table)
                slide_blocks: list[DocumentBlock] = []
                tbl_counter = 0
                fig_counter = 0
                txt_counter = 0

                vec_tables = _extract_slide_vector_tables(p_page, pno, pw, ph, ocr_items, tbl_counter)
                slide_blocks.extend(vec_tables)
                tbl_counter += len(vec_tables)
                vec_table_boxes = [t.bbox for t in vec_tables]

                # Step 3: Classify in-slide PDF images into Cards vs Photos/Icons/Charts
                slide_area = max(1.0, pw * ph)
                raw_img_boxes: list[BBox] = []
                for im in (getattr(p_page, "images", None) or []):
                    ib = BBox(
                        x0=float(im["x0"]),
                        y0=float(im["top"]),
                        x1=float(im["x1"]),
                        y1=float(im["bottom"]),
                    )
                    # Reject full-slide / bleed background graphics and tiny noise
                    if ib.width < 24.0 or ib.height < 24.0:
                        continue
                    if ib.area > slide_area * 0.78:
                        continue
                    if ib.x0 < -25.0 or ib.y0 < -25.0 or ib.x1 > pw + 25.0 or ib.y1 > ph + 25.0:
                        continue
                    # Clamp minor border overhang (-25..0) into slide bounds
                    ib = BBox(
                        x0=max(0.0, ib.x0),
                        y0=max(0.0, ib.y0),
                        x1=min(pw, ib.x1),
                        y1=min(ph, ib.y1),
                    )
                    # Skip images already covered by a vector table
                    if any(ib.intersection_ratio(tb) > 0.65 or tb.intersection_ratio(ib) > 0.65 for tb in vec_table_boxes):
                        continue
                    raw_img_boxes.append(ib)

                # Deduplicate near-identical overlapping image boxes (keep tighter/inner or larger)
                raw_img_boxes.sort(key=lambda b: b.area, reverse=True)
                img_boxes: list[BBox] = []
                for ib in raw_img_boxes:
                    if any(ib.intersection_ratio(eb) > 0.90 and eb.intersection_ratio(ib) > 0.90 for eb in img_boxes):
                        continue
                    img_boxes.append(ib)

                cards: list[_SlideCard] = []
                figures: list[_SlideFigure] = []

                for ib in img_boxes:
                    inside_ocr = [
                        it
                        for it in ocr_items
                        if not it.consumed
                        and ib.x0 - 4 <= it.bbox.center_x <= ib.x1 + 4
                        and ib.y0 - 4 <= it.bbox.center_y <= ib.y1 + 4
                    ]
                    is_small_icon = ib.width <= 165.0 and ib.height <= 165.0
                    is_nested_in_card = any(
                        ib.intersection_ratio(c.bbox) > 0.72 and ib.area < c.bbox.area * 0.65
                        for c in cards
                    )
                    fill_hex, is_uniform = _sample_box_bg_uniformity(img_arr, ib, pw, ph)

                    # Bar chart card (e.g. Slide 5 left chart)
                    if not is_nested_in_card and ib.width >= 200.0 and ib.height >= 160.0 and _has_bar_chart_rects(p_page, ib):
                        cards.append(_SlideCard(bbox=ib, fill_hex=fill_hex, ocr_items=inside_ocr, is_chart=True))
                        continue

                    # Icon / nested photo / graphic diagram (no or incidental OCR text)
                    if is_small_icon and len(inside_ocr) <= 1:
                        img_out = assets_dir / f"p{pno}_fig_{fig_counter}.png"
                        w_pt, h_pt = _crop_from_rendered(pil_img, ib, pw, ph, img_out, pad_pt=1.0)
                        figures.append(
                            _SlideFigure(
                                id=fig_counter,
                                bbox=ib,
                                image_path=str(img_out),
                                width_pt=w_pt,
                                height_pt=h_pt,
                                is_icon=True,
                            )
                        )
                        fig_counter += 1
                        continue

                    if (is_nested_in_card and len(inside_ocr) <= 1) or (len(inside_ocr) == 0) or (not is_uniform and len(inside_ocr) <= 1):
                        # Crop photo / diagram figure and consume any incidental logo text inside photo
                        for inc in inside_ocr:
                            inc.consumed = True
                        img_out = assets_dir / f"p{pno}_fig_{fig_counter}.png"
                        w_pt, h_pt = _crop_from_rendered(pil_img, ib, pw, ph, img_out, pad_pt=1.0)
                        figures.append(
                            _SlideFigure(
                                id=fig_counter,
                                bbox=ib,
                                image_path=str(img_out),
                                width_pt=w_pt,
                                height_pt=h_pt,
                                is_icon=(ib.width <= 165.0 and ib.height <= 165.0),
                            )
                        )
                        fig_counter += 1
                        continue

                    # Card container (uniform background + text inside)
                    if not is_nested_in_card and ib.width >= 120.0 and ib.height >= 45.0 and len(inside_ocr) >= 1:
                        cards.append(_SlideCard(bbox=ib, fill_hex=fill_hex, ocr_items=inside_ocr))

                # Assign figures & OCR items exclusively to their enclosing cards
                # (Process smaller/more-specific cards first if any overlap)
                cards.sort(key=lambda c: c.bbox.area)
                for card in cards:
                    if card.is_chart:
                        # Keep top title OCR item as heading, crop chart area below title as Figure
                        top_titles = [
                            it
                            for it in card.ocr_items
                            if not it.consumed and it.bbox.y0 < card.bbox.y0 + card.bbox.height * 0.22
                        ]
                        top_titles.sort(key=lambda x: (x.bbox.y0, x.bbox.x0))
                        chart_y0 = card.bbox.y0 + 10.0
                        if top_titles:
                            title_txt = " ".join(x.text for x in top_titles).lstrip("|[ ").strip()
                            chart_y0 = max(x.bbox.y1 for x in top_titles) + 6.0
                            if title_txt:
                                slide_blocks.append(
                                    TextBlock(
                                        id=f"p{pno}_txt_{txt_counter}",
                                        page_no=pno,
                                        bbox=BBox(
                                            x0=card.bbox.x0,
                                            y0=max(0.0, card.bbox.y0 - 2.0),
                                            x1=card.bbox.x1,
                                            y1=max(1.0, card.bbox.y0 - 1.0),
                                        ),
                                        block_type=BlockType.HEADING,
                                        heading_level=2,
                                        runs=[TextRun(text=title_txt, font_size_pt=14.0, bold=True)],
                                        plain_text=title_txt,
                                        source="ocr",
                                    )
                                )
                                txt_counter += 1
                        for it in card.ocr_items:
                            it.consumed = True
                        chart_box = BBox(
                            x0=card.bbox.x0 + 8.0,
                            y0=min(card.bbox.y1 - 20.0, chart_y0),
                            x1=card.bbox.x1 - 8.0,
                            y1=card.bbox.y1 - 8.0,
                        )
                        img_out = assets_dir / f"p{pno}_fig_{fig_counter}.png"
                        w_pt, h_pt = _crop_from_rendered(pil_img, chart_box, pw, ph, img_out, pad_pt=0.0)
                        slide_blocks.append(
                            FigureBlock(
                                id=f"p{pno}_fig_{fig_counter}",
                                page_no=pno,
                                bbox=BBox(
                                    x0=card.bbox.x0,
                                    y0=card.bbox.y0,
                                    x1=card.bbox.x1,
                                    y1=card.bbox.y1,
                                ),
                                image_path=str(img_out),
                                image_width_pt=w_pt,
                                image_height_pt=h_pt,
                                alt_text="Chart",
                                source="ocr",
                            )
                        )
                        fig_counter += 1
                        continue

                    # Regular card: claim unconsumed OCR items and child figures
                    card.ocr_items = [it for it in card.ocr_items if not it.consumed]
                    for it in card.ocr_items:
                        it.consumed = True
                    card.figures = [
                        fg
                        for fg in figures
                        if not fg.consumed and fg.bbox.intersection_ratio(card.bbox) > 0.55
                    ]
                    for fg in card.figures:
                        fg.consumed = True

                regular_cards = [c for c in cards if not c.is_chart and (c.ocr_items or c.figures)]

                # Step 4: Group side-by-side cards into multi-column card grids (e.g. 1x4, 2x2, 1x2, 1x3)
                regular_cards.sort(key=lambda c: (c.bbox.y0, c.bbox.x0))
                card_rows: list[list[_SlideCard]] = []
                for card in regular_cards:
                    placed = False
                    for row in card_rows:
                        ref = row[0]
                        hr = min(card.bbox.height, ref.bbox.height) / max(card.bbox.height, ref.bbox.height, 1.0)
                        if _v_overlap_ratio(card.bbox, ref.bbox) >= 0.50 and hr >= 0.55:
                            if not any(_h_overlap_ratio(card.bbox, ex.bbox) > 0.20 for ex in row):
                                row.append(card)
                                placed = True
                                break
                    if not placed:
                        card_rows.append([card])

                for row in card_rows:
                    row.sort(key=lambda c: c.bbox.x0)

                multi_col_rows = [r for r in card_rows if len(r) >= 2]
                single_cards = [r[0] for r in card_rows if len(r) == 1]

                # Stack matching multi-column card rows into R x C tables (e.g. 2x2 on P7)
                grid_groups: list[list[list[_SlideCard]]] = []
                for row in sorted(multi_col_rows, key=lambda r: r[0].bbox.y0):
                    if grid_groups:
                        prev_row = grid_groups[-1][-1]
                        same_cols = len(prev_row) == len(row)
                        gap_y = row[0].bbox.y0 - max(c.bbox.y1 for c in prev_row)
                        aligned = same_cols and all(
                            abs(a.bbox.x0 - b.bbox.x0) <= 36.0 and abs(a.bbox.x1 - b.bbox.x1) <= 36.0
                            for a, b in zip(prev_row, row)
                        )
                        if aligned and -10.0 <= gap_y <= 60.0:
                            grid_groups[-1].append(row)
                            continue
                    grid_groups.append([row])

                for grp in grid_groups:
                    num_r = len(grp)
                    num_c = len(grp[0])
                    cells: list[TableCellIR] = []
                    all_boxes: list[BBox] = []
                    for ri, row in enumerate(grp):
                        for ci, card in enumerate(row):
                            all_boxes.append(card.bbox)
                            cells.append(
                                _build_card_table_cell(
                                    ri,
                                    ci,
                                    card.ocr_items,
                                    card.figures,
                                    card.fill_hex or "#f8fafc",
                                )
                            )
                    tbox = BBox(
                        x0=min(b.x0 for b in all_boxes),
                        y0=min(b.y0 for b in all_boxes),
                        x1=max(b.x1 for b in all_boxes),
                        y1=max(b.y1 for b in all_boxes),
                    )
                    col_ws = [
                        round(max(40.0, sum(grp[r][c].bbox.width for r in range(num_r)) / num_r), 2)
                        for c in range(num_c)
                    ]
                    slide_blocks.append(
                        TableBlock(
                            id=f"p{pno}_cardgrid_{tbl_counter}",
                            page_no=pno,
                            bbox=tbox,
                            num_rows=num_r,
                            num_cols=num_c,
                            col_widths_pt=col_ws,
                            cells=cells,
                            style_hint="borderless",
                            source="ocr",
                        )
                    )
                    tbl_counter += 1

                # Step 5: Split wide single cards internally (e.g. P2 TOC rows, P3 portrait+text, P4 VISION/Core Values, P5 KPI, P6 Goals, P10 rows)
                single_cards.sort(key=lambda c: c.bbox.y0)
                parsed_singles: list[tuple[_SlideCard, _OcrItem | None, list[tuple[float, float, list[_OcrItem], list[_SlideFigure]]]]] = [
                    (c, *_card_to_internal_columns(c)) for c in single_cards
                ]

                # Merge consecutive stacked single cards that share similar width & alignment
                idx_s = 0
                while idx_s < len(parsed_singles):
                    card0, hdr0, cols0 = parsed_singles[idx_s]
                    if hdr0 is not None:
                        clean_hdr = hdr0.text.lstrip("|[ ").strip()
                        slide_blocks.append(
                            TextBlock(
                                id=f"p{pno}_txt_{txt_counter}",
                                page_no=pno,
                                bbox=BBox(
                                    x0=card0.bbox.x0,
                                    y0=max(0.0, card0.bbox.y0 - 2.0),
                                    x1=card0.bbox.x1,
                                    y1=max(1.0, card0.bbox.y0 - 1.0),
                                ),
                                block_type=BlockType.HEADING,
                                heading_level=2,
                                runs=[TextRun(text=clean_hdr, font_size_pt=hdr0.font_size_pt, bold=True)],
                                plain_text=clean_hdr,
                                source="ocr",
                            )
                        )
                        txt_counter += 1

                    # Collect stacked sibling cards with matching column count (or identical TOC-style cards)
                    run_cards = [(card0, cols0)]
                    k_cols = max(1, len(cols0))
                    if hdr0 is None:
                        nxt = idx_s + 1
                        while nxt < len(parsed_singles):
                            cn, hdrn, colsn = parsed_singles[nxt]
                            prev_c = run_cards[-1][0]
                            gap_y = cn.bbox.y0 - prev_c.bbox.y1
                            same_shape = (
                                abs(cn.bbox.width - prev_c.bbox.width) <= 90.0
                                and abs(cn.bbox.x0 - prev_c.bbox.x0) <= 60.0
                                and -12.0 <= gap_y <= 45.0
                            )
                            kn = max(1, len(colsn))
                            same_cols = kn == k_cols
                            # Allow merging uniform-height stacked TOC rows where one row split '01' + title
                            toc_compatible = (
                                abs(cn.bbox.height - prev_c.bbox.height) <= 18.0
                                and max(kn, k_cols) <= 2
                                and not cn.figures
                                and not prev_c.figures
                            )
                            if hdrn is None and same_shape and (same_cols or toc_compatible):
                                run_cards.append((cn, colsn))
                                nxt += 1
                            else:
                                break
                        idx_s = nxt
                    else:
                        idx_s += 1

                    # If stacked rows mixed 1-col and 2-col (e.g. TOC '01' + title vs '02 title'), unify cleanly
                    col_counts = [max(1, len(rc)) for _, rc in run_cards]
                    if len(set(col_counts)) > 1:
                        eff_k = 1
                        unified_run = []
                        for rcard, _rcols in run_cards:
                            unified_run.append(
                                (rcard, [(rcard.bbox.x0, rcard.bbox.x1, rcard.ocr_items, rcard.figures)])
                            )
                        run_cards = unified_run
                    else:
                        eff_k = k_cols

                    num_r = len(run_cards)
                    num_c = max(1, eff_k)
                    cells = []
                    col_w_acc = [0.0] * num_c
                    all_boxes = []
                    for ri, (rcard, rcols) in enumerate(run_cards):
                        all_boxes.append(rcard.bbox)
                        if not rcols:
                            cells.append(
                                _build_card_table_cell(ri, 0, rcard.ocr_items, rcard.figures, rcard.fill_hex or "#f8fafc")
                            )
                            col_w_acc[0] += rcard.bbox.width
                        else:
                            for ci, (cx0, cx1, c_ocr, c_figs) in enumerate(rcols):
                                cells.append(
                                    _build_card_table_cell(ri, ci, c_ocr, c_figs, rcard.fill_hex or "#f8fafc")
                                )
                                col_w_acc[ci] += max(40.0, cx1 - cx0 + 20.0)
                    tbox = BBox(
                        x0=min(b.x0 for b in all_boxes),
                        y0=min(b.y0 for b in all_boxes),
                        x1=max(b.x1 for b in all_boxes),
                        y1=max(b.y1 for b in all_boxes),
                    )
                    col_ws = [round(max(40.0, w / num_r), 2) for w in col_w_acc]
                    slide_blocks.append(
                        TableBlock(
                            id=f"p{pno}_cardtbl_{tbl_counter}",
                            page_no=pno,
                            bbox=tbox,
                            num_rows=num_r,
                            num_cols=num_c,
                            col_widths_pt=col_ws,
                            cells=cells,
                            style_hint="borderless",
                            source="ocr",
                        )
                    )
                    tbl_counter += 1

                # Step 6: Emit remaining standalone figures (e.g. P10 pyramid, unconsumed diagrams)
                for fg in figures:
                    if fg.consumed or fg.is_icon:
                        continue
                    slide_blocks.append(
                        FigureBlock(
                            id=f"p{pno}_fig_{fg.id}",
                            page_no=pno,
                            bbox=fg.bbox,
                            image_path=fg.image_path,
                            image_width_pt=fg.width_pt,
                            image_height_pt=fg.height_pt,
                            alt_text="Figure",
                            source="ocr",
                        )
                    )

                # Step 7: Emit remaining free OCR text (slide title, subtitle, left sidebar intro, cover metadata)
                free_ocr = [it for it in ocr_items if not it.consumed]
                if free_ocr:
                    max_free_fs = max(it.font_size_pt for it in free_ocr)
                    # Detect left-sidebar intro panel (free text in left 34% while cards sit right of 32%)
                    card_min_x = min((b.bbox.x0 for b in slide_blocks), default=pw)
                    has_left_sidebar = bool(slide_blocks) and card_min_x >= pw * 0.30

                    # Group free text lines into vertical blocks (same column & close vertical spacing)
                    free_ocr.sort(key=lambda x: (x.bbox.y0, x.bbox.x0))
                    free_groups: list[list[_OcrItem]] = []
                    for it in free_ocr:
                        placed = False
                        for grp in free_groups:
                            last = grp[-1]
                            same_col = (
                                abs(it.bbox.x0 - grp[0].bbox.x0) <= pw * 0.12
                                or _h_overlap_ratio(it.bbox, last.bbox) >= 0.30
                            )
                            gap = it.bbox.y0 - last.bbox.y1
                            both_large_title = it.font_size_pt >= 18.0 and last.font_size_pt >= 18.0
                            similar_fs = (
                                both_large_title
                                or abs(it.font_size_pt - last.font_size_pt) <= max(2.0, last.font_size_pt * 0.16)
                            )
                            if same_col and similar_fs and -4.0 <= gap <= max(16.0, last.bbox.height * 0.85):
                                grp.append(it)
                                placed = True
                                break
                        if not placed:
                            free_groups.append([it])

                    header_blocks: list[DocumentBlock] = []
                    other_text_blocks: list[DocumentBlock] = []
                    for grp in free_groups:
                        plain, runs = _format_ocr_group_to_text_and_runs(grp)
                        if not plain:
                            continue
                        clean_plain = plain.lstrip("| ").strip() if len(grp) == 1 else plain
                        gbox = BBox(
                            x0=min(x.bbox.x0 for x in grp),
                            y0=min(x.bbox.y0 for x in grp),
                            x1=max(x.bbox.x1 for x in grp),
                            y1=max(x.bbox.y1 for x in grp),
                        )
                        g_fs = max(x.font_size_pt for x in grp)
                        is_title = g_fs >= max(16.0, max_free_fs * 0.78) and gbox.y0 < ph * 0.75
                        if is_title:
                            btype = BlockType.TITLE if pno == 1 else BlockType.HEADING
                            hlvl = None if pno == 1 else 1
                            clean_title = " ".join(clean_plain.splitlines()).strip()
                            tb = TextBlock(
                                id=f"p{pno}_txt_{txt_counter}",
                                page_no=pno,
                                bbox=gbox,
                                block_type=btype,
                                heading_level=hlvl,
                                runs=[TextRun(text=clean_title, font_size_pt=g_fs, bold=True)],
                                plain_text=clean_title,
                                source="ocr",
                            )
                        else:
                            tb = TextBlock(
                                id=f"p{pno}_txt_{txt_counter}",
                                page_no=pno,
                                bbox=gbox,
                                block_type=BlockType.PARAGRAPH,
                                runs=runs,
                                plain_text=clean_plain,
                                source="ocr",
                            )
                        txt_counter += 1

                        if has_left_sidebar and gbox.x1 <= card_min_x + 24.0:
                            header_blocks.append(tb)
                        elif gbox.y1 <= min((b.bbox.y0 for b in slide_blocks), default=ph) + 20.0:
                            header_blocks.append(tb)
                        else:
                            other_text_blocks.append(tb)

                    header_blocks.sort(key=lambda b: (b.bbox.y0, b.bbox.x0))
                    body_blocks = slide_blocks + other_text_blocks
                    body_blocks.sort(key=lambda b: (b.bbox.y0, b.bbox.x0))
                    ordered_blocks = header_blocks + body_blocks
                else:
                    slide_blocks.sort(key=lambda b: (b.bbox.y0, b.bbox.x0))
                    ordered_blocks = slide_blocks

                band = LayoutBand(
                    band_index=0,
                    columns=1,
                    bbox=BBox(x0=0.0, y0=0.0, x1=pw, y1=ph),
                    blocks=ordered_blocks,
                )
                pages.append(
                    PageIR(
                        page_no=pno,
                        width_pt=round(pw, 2),
                        height_pt=round(ph, 2),
                        margins=MarginBox(top=24.0, bottom=24.0, left=36.0, right=36.0),
                        is_scanned=True,
                        has_broken_unicode=False,
                        bands=[band],
                        headers=[],
                        footers=footer_blocks,
                        footnotes=[],
                    )
                )

    return DocumentIR(
        source_path=str(pdf_path.resolve()),
        parser_name="slide_vision",
        preflight=preflight,
        pages=pages,
        assets_dir=str(assets_dir),
    )
