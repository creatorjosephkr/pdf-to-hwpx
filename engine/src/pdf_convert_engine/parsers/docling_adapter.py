"""Docling AI + pdfplumber typography + pypdfium2 cropper hybrid parser adapter."""

from __future__ import annotations

import logging
import re
import tempfile
from pathlib import Path
from statistics import median
from typing import Any

import pdfplumber
from pdf_convert_engine.compat import apply_torch_python312_compat

apply_torch_python312_compat()

from docling.datamodel.accelerator_options import AcceleratorDevice, AcceleratorOptions
from docling.datamodel.base_models import InputFormat
from docling.datamodel.pipeline_options import PdfPipelineOptions, RapidOcrOptions
from docling.document_converter import DocumentConverter, PdfFormatOption
from docling_core.types.doc import (
    CodeItem,
    CoordOrigin,
    DocItemLabel,
    FormulaItem,
    ListItem,
    PictureItem,
    SectionHeaderItem,
    TableItem,
    TextItem,
    TitleItem,
)

from pdf_convert_engine.ir.schema import (
    Alignment,
    BBox,
    BlockType,
    DocumentBlock,
    DocumentIR,
    FigureBlock,
    FormulaBlock,
    PageIR,
    PreflightReport,
    TableBlock,
    TableCellIR,
    TextBlock,
    TextRun,
)
from pdf_convert_engine.parsers.base import ParseOptions, ParserAdapter
from pdf_convert_engine.parsers.cropper import PDFIUM_LOCK, PageCropper
from pdf_convert_engine.parsers.document_stitcher import stitch_document_ir
from pdf_convert_engine.parsers.fallback_adapter import _cluster_words_into_blocks
from pdf_convert_engine.parsers.postprocess import finalize_page_ir
from pdf_convert_engine.parsers.slide_parser import (
    is_visual_presentation_pdf,
    parse_presentation_slides,
)
from pdf_convert_engine.parsers.typography import (
    _is_white_or_none,
    color_to_hex,
    contains_circled_glyph,
    detect_equation_number,
    extract_styled_runs,
)
from pdf_convert_engine.parsers.vision_ocr import (
    VisionOcrLine,
    is_vision_ocr_available,
    run_vision_ocr_batch,
)

logger = logging.getLogger(__name__)

_LABEL_TO_BLOCK_TYPE: dict[DocItemLabel, BlockType] = {
    DocItemLabel.TITLE: BlockType.TITLE,
    DocItemLabel.SECTION_HEADER: BlockType.HEADING,
    DocItemLabel.TEXT: BlockType.PARAGRAPH,
    DocItemLabel.PARAGRAPH: BlockType.PARAGRAPH,
    DocItemLabel.REFERENCE: BlockType.PARAGRAPH,
    DocItemLabel.CAPTION: BlockType.CAPTION,
    DocItemLabel.LIST_ITEM: BlockType.LIST_ITEM,
    DocItemLabel.CODE: BlockType.CODE_BLOCK,
    DocItemLabel.FOOTNOTE: BlockType.FOOTNOTE,
    DocItemLabel.PAGE_HEADER: BlockType.PAGE_HEADER,
    DocItemLabel.PAGE_FOOTER: BlockType.PAGE_FOOTER,
}


def _to_ir_bbox(bbox: Any, page_height: float) -> BBox:
    if bbox.coord_origin != CoordOrigin.TOPLEFT:
        bbox = bbox.to_top_left_origin(page_height)
    return BBox(x0=float(bbox.l), y0=float(bbox.t), x1=float(bbox.r), y1=float(bbox.b))


def _detect_table_style(p_page: Any, tbox: BBox) -> str:
    """Distinguish clean academic booktabs (horizontal-only rules) from full grids."""
    vertical_interior = 0
    for line in p_page.lines or []:
        x0, x1 = float(line["x0"]), float(line["x1"])
        y0, y1 = float(line["top"]), float(line["bottom"])
        if abs(x1 - x0) <= 2.5 and abs(y1 - y0) > 12.0:
            if tbox.x0 + 6.0 < x0 < tbox.x1 - 6.0 and tbox.y0 - 4.0 <= y0 and y1 <= tbox.y1 + 4.0:
                vertical_interior += 1
    return "grid" if vertical_interior >= 1 else "booktabs"


def _compute_col_widths(
    table_cells: list[Any],
    num_cols: int,
    table_bbox: BBox,
    page_height: float,
) -> list[float]:
    col_samples: dict[int, list[float]] = {i: [] for i in range(num_cols)}
    for cell in table_cells:
        if cell.col_span == 1 and cell.bbox is not None:
            cbox = _to_ir_bbox(cell.bbox, page_height)
            if cbox.width > 4.0 and 0 <= cell.start_col_offset_idx < num_cols:
                col_samples[cell.start_col_offset_idx].append(cbox.width)

    total_w = max(40.0, table_bbox.width)
    raw_widths: list[float | None] = [
        (sum(col_samples[c]) / len(col_samples[c])) if col_samples[c] else None
        for c in range(num_cols)
    ]
    known = [w for w in raw_widths if w is not None]
    missing_count = sum(1 for w in raw_widths if w is None)

    if missing_count == 0 and sum(known) > 0:
        scale = total_w / sum(known)
        return [round(max(18.0, w * scale), 2) for w in raw_widths if w is not None]

    remaining = max(18.0 * missing_count, total_w - sum(known))
    fallback = remaining / max(1, missing_count) if missing_count else total_w / max(1, num_cols)
    widths = [w if w is not None else fallback for w in raw_widths]
    w_sum = sum(widths) or total_w
    scale = total_w / w_sum
    return [round(max(18.0, w * scale), 2) for w in widths]


def _column_container_bbox(
    item_bbox: BBox,
    page_width: float,
    margins_left: float,
    margins_right: float,
    detected_columns: int,
) -> BBox:
    content_x0 = margins_left
    content_x1 = page_width - margins_right
    mid_x = (content_x0 + content_x1) / 2.0
    if detected_columns == 2 and item_bbox.width < (content_x1 - content_x0) * 0.56:
        if item_bbox.center_x < mid_x:
            return BBox(x0=content_x0, y0=item_bbox.y0, x1=mid_x - 6.0, y1=item_bbox.y1)
        return BBox(x0=mid_x + 6.0, y0=item_bbox.y0, x1=content_x1, y1=item_bbox.y1)
    return BBox(x0=content_x0, y0=item_bbox.y0, x1=content_x1, y1=item_bbox.y1)


def _cluster_grid_edges(coords: list[float], tol: float = 2.0) -> list[float]:
    if not coords:
        return []
    sorted_c = sorted(coords)
    clusters: list[list[float]] = [[sorted_c[0]]]
    for val in sorted_c[1:]:
        if val - clusters[-1][-1] <= tol:
            clusters[-1].append(val)
        else:
            clusters.append([val])
    return [sum(cl) / len(cl) for cl in clusters]


def _nearest_edge_idx(edges: list[float], val: float) -> int:
    return min(range(len(edges)), key=lambda idx: abs(edges[idx] - val))


def _is_layout_wrapper_table(
    num_rows: int,
    num_cols: int,
    table_bbox: BBox,
    page_width: float,
    page_height: float,
    cell_metrics: list[tuple[BBox, int]] | None = None,
) -> bool:
    """Detect outer page frames, header+body containers, or card stacks misread as tables."""
    if num_cols < 2:
        return True
    page_area = max(1.0, page_width * page_height)
    if num_rows <= 2 and table_bbox.area > page_area * 0.70 and cell_metrics:
        if any(cbox.height > page_height * 0.45 and text_len > 300 for cbox, text_len in cell_metrics):
            return True
    return False


def _is_text_heavy_misclassified_picture(
    p_page: Any,
    bbox: BBox,
    label: Any,
) -> bool:
    """Detect large native-text card/layout regions OR ruled tables (e.g. with background
    watermarks) misclassified as a PictureItem."""
    if label == DocItemLabel.CHART:
        return False
    pw = max(1.0, float(p_page.width))
    ph = max(1.0, float(p_page.height))

    # Fast check: if this "picture" region actually contains a ruled native-text table
    # (common when a faint watermark image sits behind a table), unwrap it so table
    # extraction turns it into a real editable table instead of rasterizing it as PNG.
    if bbox.width >= pw * 0.35 and bbox.height >= 24.0:
        cx0 = max(0.0, bbox.x0 - 2.0)
        cy0 = max(0.0, bbox.y0 - 2.0)
        cx1 = min(pw, bbox.x1 + 2.0)
        cy1 = min(ph, bbox.y1 + 2.0)
        if cx1 - cx0 >= 60.0 and cy1 - cy0 >= 24.0:
            try:
                cropped = p_page.crop((cx0, cy0, cx1, cy1))
                found_tables = cropped.find_tables() or []
                for ft in found_tables:
                    rows = ft.extract() or []
                    non_empty_rows = [r for r in rows if r and any((c or "").strip() for c in r)]
                    num_cols = max((len(r) for r in rows if r), default=0)
                    txt_chars = sum(len((c or "").strip()) for r in rows if r for c in r)
                    if len(non_empty_rows) >= 2 and num_cols >= 2 and txt_chars >= 12:
                        return True
            except Exception:
                pass

    if bbox.area <= pw * ph * 0.30 or bbox.width <= pw * 0.65 or bbox.height <= ph * 0.45:
        return False

    words = [
        w for w in (p_page.extract_words(keep_blank_chars=False, use_text_flow=False) or [])
        if bbox.x0 - 2.0 <= (float(w["x0"]) + float(w["x1"])) / 2.0 <= bbox.x1 + 2.0
        and bbox.y0 - 2.0 <= (float(w["top"]) + float(w["bottom"])) / 2.0 <= bbox.y1 + 2.0
    ]
    non_ws_chars = sum(len(str(w.get("text", "")).strip()) for w in words)
    if non_ws_chars < 120:
        return False

    heights = [max(4.0, float(w["bottom"]) - float(w["top"])) for w in words]
    y_tol = max(3.0, (median(heights) if heights else 10.0) * 0.55)
    cy_vals = sorted((float(w["top"]) + float(w["bottom"])) / 2.0 for w in words)
    line_count = 1
    anchor = cy_vals[0]
    for cy in cy_vals[1:]:
        if cy - anchor > y_tol:
            line_count += 1
            anchor = cy
    return line_count >= 6


def _extract_region_text_blocks(
    p_page: Any,
    page_no: int,
    region_bbox: BBox,
    pw: float,
    ph: float,
    margins: Any,
    detected_columns: int,
    masked_bboxes: list[BBox],
    start_txt_idx: int,
) -> list[TextBlock]:
    """Recover clean TextBlocks from a misclassified picture/wrapper region."""
    all_words = p_page.extract_words(keep_blank_chars=False, use_text_flow=False) or []
    region_words = []
    for w in all_words:
        wbox = BBox(
            x0=float(w["x0"]),
            y0=float(w["top"]),
            x1=float(w["x1"]),
            y1=float(w["bottom"]),
        )
        if not (
            region_bbox.x0 - 2.0 <= wbox.center_x <= region_bbox.x1 + 2.0
            and region_bbox.y0 - 2.0 <= wbox.center_y <= region_bbox.y1 + 2.0
        ):
            continue
        if any(wbox.intersection_ratio(mb) > 0.45 for mb in masked_bboxes):
            continue
        region_words.append(w)

    if not region_words:
        return []

    text_boxes = _cluster_words_into_blocks(region_words, pw, ph)
    body_sizes = [float(c.get("size", 10.0) or 10.0) for c in (p_page.chars or [])]
    med_font = median(body_sizes) if body_sizes else 10.0

    out: list[TextBlock] = []
    idx = start_txt_idx
    for tbox in text_boxes:
        col_box = _column_container_bbox(tbox, pw, margins.left, margins.right, detected_columns)
        runs, align = extract_styled_runs(p_page, tbox, container_bbox=col_box)
        plain = "".join(r.text for r in runs).strip()
        if not plain:
            continue
        avg_size = median([r.font_size_pt for r in runs]) if runs else med_font
        all_bold = all(r.bold for r in runs if r.text.strip())

        btype = BlockType.PARAGRAPH
        h_level = None
        if page_no == 1 and tbox.y0 < ph * 0.12 and avg_size >= med_font * 1.35:
            btype = BlockType.TITLE
        elif (avg_size >= med_font * 1.12 or all_bold) and len(plain) < 120:
            btype = BlockType.HEADING
            h_level = 1 if avg_size >= med_font * 1.25 else 2

        out.append(
            TextBlock(
                id=f"p{page_no}_txt_{idx}",
                page_no=page_no,
                bbox=tbox,
                block_type=btype,
                runs=runs,
                plain_text=plain,
                alignment=align,
                heading_level=h_level,
                keep_with_next=(btype in (BlockType.TITLE, BlockType.HEADING)),
                source="hybrid",
            )
        )
        idx += 1
    return out


def _is_small_icon_bbox(bbox: BBox) -> bool:
    if max(bbox.width, bbox.height) > 64.0 or min(bbox.width, bbox.height) < 12.0:
        return False
    ratio = bbox.width / max(1.0, bbox.height)
    return 0.60 <= ratio <= 1.65


def _bbox_non_ws_chars(chars: list[dict], bbox: BBox, tol: float = 1.0) -> list[dict]:
    return [
        ch for ch in chars
        if str(ch.get("text", "")).strip()
        and bbox.x0 - tol <= (float(ch["x0"]) + float(ch["x1"])) / 2.0 <= bbox.x1 + tol
        and bbox.y0 - tol <= (float(ch["top"]) + float(ch["bottom"])) / 2.0 <= bbox.y1 + tol
    ]


def _cluster_bboxes_by_proximity(boxes: list[BBox], gap_pt: float = 2.5) -> list[BBox]:
    """Merge nearby/overlapping small vector primitive bboxes via union-find."""
    if not boxes:
        return []
    n = len(boxes)
    parent = list(range(n))

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    for i in range(n):
        bi = boxes[i]
        for j in range(i + 1, n):
            if bi.intersects(boxes[j], tol=gap_pt):
                union(i, j)

    groups: dict[int, list[BBox]] = {}
    for i, b in enumerate(boxes):
        groups.setdefault(find(i), []).append(b)

    merged: list[BBox] = []
    for grp in groups.values():
        merged.append(
            BBox(
                x0=min(b.x0 for b in grp),
                y0=min(b.y0 for b in grp),
                x1=max(b.x1 for b in grp),
                y1=max(b.y1 for b in grp),
            )
        )
    return merged


def _recover_missed_icons_and_images(
    p_page: Any,
    cropper: PageCropper,
    page_no: int,
    assets_dir: Path,
    existing_masked: list[BBox],
    crop_dpi: int,
    start_fig_idx: int,
) -> list[FigureBlock]:
    """Recover embedded raster images and vector icon tiles missed by Docling Layout."""
    pw = float(p_page.width)
    ph = float(p_page.height)
    page_area = max(1.0, pw * ph)
    chars = list(p_page.chars or [])

    taken_bboxes: list[BBox] = list(existing_masked)
    candidates: list[tuple[BBox, str]] = []  # (bbox, alt_text)

    def _overlaps_taken(box: BBox, thresh: float = 0.35) -> bool:
        return any(
            box.intersection_ratio(tb) > thresh or tb.intersection_ratio(box) > thresh
            for tb in taken_bboxes
        )

    # 1. Embedded raster images missed by Docling (e.g., PNG/JPG icons inside cards)
    for im in p_page.images or []:
        ibox = BBox(
            x0=float(im["x0"]),
            y0=float(im["top"]),
            x1=float(im["x1"]),
            y1=float(im["bottom"]),
        )
        if ibox.width < 12.0 or ibox.height < 12.0 or ibox.area > page_area * 0.85:
            continue
        if _overlaps_taken(ibox, thresh=0.35):
            continue
        # Skip background watermarks/panels that sit underneath native PDF text/tables
        if ibox.width >= 80.0 and ibox.height >= 80.0:
            overlay_chars = sum(
                1
                for ch in chars
                if not str(ch.get("text", "")).isspace()
                and ibox.x0 <= (float(ch["x0"]) + float(ch["x1"])) / 2.0 <= ibox.x1
                and ibox.y0 <= (float(ch["top"]) + float(ch["bottom"])) / 2.0 <= ibox.y1
            )
            if overlay_chars >= 15:
                continue
        alt = "Icon" if _is_small_icon_bbox(ibox) else "Figure"
        candidates.append((ibox, alt))
        taken_bboxes.append(ibox)

    # 2. Vector icon tiles (rounded-square / square icon backgrounds + inner paths/glyphs)
    primitives: list[tuple[BBox, bool, bool, str | None, str]] = []
    for obj in (p_page.curves or []):
        bb = BBox(x0=float(obj["x0"]), y0=float(obj["top"]), x1=float(obj["x1"]), y1=float(obj["bottom"]))
        fill_hex = color_to_hex(obj.get("non_stroking_color")) if obj.get("fill") else None
        has_fill = not _is_white_or_none(fill_hex)
        has_stroke = bool(obj.get("stroke")) and float(obj.get("linewidth", 0) or 0) > 0
        primitives.append((bb, has_fill, has_stroke, fill_hex, "curve"))
    for obj in (p_page.rects or []):
        bb = BBox(x0=float(obj["x0"]), y0=float(obj["top"]), x1=float(obj["x1"]), y1=float(obj["bottom"]))
        fill_hex = color_to_hex(obj.get("non_stroking_color")) if obj.get("fill") else None
        has_fill = not _is_white_or_none(fill_hex)
        has_stroke = bool(obj.get("stroke")) and float(obj.get("linewidth", 0) or 0) > 0
        primitives.append((bb, has_fill, has_stroke, fill_hex, "rect"))
    for obj in (p_page.lines or []):
        bb = BBox(x0=float(obj["x0"]), y0=float(obj["top"]), x1=float(obj["x1"]), y1=float(obj["bottom"]))
        stroke_hex = color_to_hex(obj.get("stroking_color"))
        has_stroke = stroke_hex is not None and float(obj.get("linewidth", 0) or 0) > 0
        primitives.append((bb, False, has_stroke, stroke_hex, "line"))

    tile_candidates: list[tuple[BBox, str | None, int, bool]] = []
    small_non_text_boxes: list[tuple[BBox, str]] = []

    for bb, has_fill, has_stroke, fill_hex, kind in primitives:
        if bb.area <= 0.5 and kind != "line":
            continue
        if bb.width > 96.0 or bb.height > 96.0:
            continue
        if _overlaps_taken(bb):
            continue

        inside_chars = _bbox_non_ws_chars(chars, bb)
        ratio = bb.width / max(1.0, bb.height)

        # Pattern A: square/rounded-square icon tile (e.g., 20..88pt)
        if kind in ("curve", "rect") and (has_fill or has_stroke):
            if 18.0 <= bb.width <= 88.0 and 18.0 <= bb.height <= 88.0 and 0.55 <= ratio <= 1.85:
                has_inner_prim = any(
                    obb is not bb
                    and obb.area < bb.area * 0.85
                    and (bb.contains(obb, tol=1.5) or obb.intersection_ratio(bb) > 0.65)
                    for obb, *_ in primitives
                )
                if len(inside_chars) == 0 and has_inner_prim:
                    tile_candidates.append((bb, fill_hex, 0, True))
                elif (
                    has_fill
                    and 1 <= len(inside_chars) <= 3
                    and 22.0 <= bb.width <= 64.0
                    and 22.0 <= bb.height <= 64.0
                    and 0.80 <= ratio <= 1.25
                ):
                    tile_candidates.append((bb, fill_hex, len(inside_chars), False))

        # Collect small bare primitives without overlapping text for Pattern B
        if len(inside_chars) == 0 and bb.width <= 64.0 and bb.height <= 64.0 and (has_fill or has_stroke):
            # Ignore isolated hairline edges/rules unless accompanied by other shapes
            small_non_text_boxes.append((bb, kind))

    # Count pure-vector icon tile fills/sizes so short-glyph tiles (e.g. "가가") must match siblings
    pure_tiles = [(b, f) for b, f, clen, _ in tile_candidates if clen == 0]
    for bb, fill_hex, char_len, is_pure in tile_candidates:
        if _overlaps_taken(bb):
            continue
        if is_pure:
            candidates.append((bb, "Icon"))
            taken_bboxes.append(bb)
        elif pure_tiles:
            matches_sibling = any(
                abs(bb.width - pb.width) <= 8.0
                and abs(bb.height - pb.height) <= 8.0
                and (fill_hex is not None and fill_hex == pf)
                for pb, pf in pure_tiles
            )
            if matches_sibling:
                candidates.append((bb, "Icon"))
                taken_bboxes.append(bb)

    # Pattern B: tight clusters of >= 2 bare vector primitives (SVG icons without background tile)
    unclaimed = [
        (b, k) for b, k in small_non_text_boxes
        if not _overlaps_taken(b)
    ]
    if unclaimed:
        clusters = _cluster_bboxes_by_proximity([b for b, _ in unclaimed], gap_pt=2.5)
        for cbox in clusters:
            if not (14.0 <= cbox.width <= 80.0 and 14.0 <= cbox.height <= 80.0):
                continue
            ratio = cbox.width / max(1.0, cbox.height)
            if not (0.45 <= ratio <= 2.2):
                continue
            if _overlaps_taken(cbox):
                continue
            if _bbox_non_ws_chars(chars, cbox):
                continue
            members = [k for b, k in unclaimed if b.intersection_ratio(cbox) > 0.65]
            if len(members) < 2:
                continue
            # Avoid hollow 4-line boxes with no curves/fills
            if all(m == "line" for m in members) and len(members) <= 4:
                continue
            candidates.append((cbox, "Icon"))
            taken_bboxes.append(cbox)

    # Pattern C: Large composite vector graphic clusters (e.g. dotted "R" art, logos, diagrams)
    large_vector_prims = [
        b for b, has_fill, has_stroke, _hex, kind in primitives
        if kind in ("rect", "curve")
        and (has_fill or has_stroke)
        and 1.5 <= b.width <= pw * 0.6
        and 1.5 <= b.height <= ph * 0.6
        and not _overlaps_taken(b, thresh=0.65)
        and len(_bbox_non_ws_chars(chars, b)) == 0
    ]
    if len(large_vector_prims) >= 6:
        large_clusters = _cluster_bboxes_by_proximity(large_vector_prims, gap_pt=20.0)
        for cbox in large_clusters:
            if cbox.width < 80.0 and cbox.height < 80.0:
                continue
            if cbox.area > page_area * 0.65:
                continue
            if _overlaps_taken(cbox, thresh=0.55):
                continue
            member_count = sum(1 for b in large_vector_prims if b.intersection_ratio(cbox) > 0.65)
            if member_count < 6:
                continue
            # Skip clusters that heavily wrap actual body text
            if len(_bbox_non_ws_chars(chars, cbox)) > 6:
                continue
            candidates.append((cbox, "Figure"))
            taken_bboxes.append(cbox)

    if not candidates:
        return []

    candidates.sort(key=lambda pair: (pair[0].y0, pair[0].x0))
    recovered: list[FigureBlock] = []
    fig_idx = start_fig_idx
    for box, alt in candidates:
        eff_dpi = min(crop_dpi, 144) if alt == "Icon" else crop_dpi
        img_out = assets_dir / f"p{page_no}_fig_{fig_idx}.png"
        w_pt, h_pt = cropper.crop_bbox(
            page_no, box, img_out, dpi=eff_dpi, pad_pt=1.0
        )
        recovered.append(
            FigureBlock(
                id=f"p{page_no}_fig_{fig_idx}",
                page_no=page_no,
                bbox=box,
                image_path=str(img_out),
                image_width_pt=w_pt,
                image_height_pt=h_pt,
                alt_text=alt,
                source="hybrid",
            )
        )
        fig_idx += 1
    return recovered


def _classify_pdf_dash(dash: Any) -> str:
    """Classify a pdfplumber dash tuple into 'solid', 'dashed', or 'dotted'."""
    if not dash:
        return "solid"
    arr = dash[0] if isinstance(dash, (list, tuple)) and len(dash) >= 1 and isinstance(dash[0], (list, tuple)) else dash
    if not isinstance(arr, (list, tuple)) or len(arr) == 0:
        return "solid"
    try:
        vals = [float(v) for v in arr if float(v) > 0]
    except Exception:
        return "solid"
    if not vals:
        return "solid"
    return "dotted" if vals[0] <= 1.5 else "dashed"


def _collect_table_stroke_segments(
    p_page: Any,
    tbox: BBox,
) -> tuple[list[tuple[float, float, float, str, float, str]], list[tuple[float, float, float, str, float, str]]]:
    """Collect horizontal and vertical stroked segments inside/near `tbox`.
    Horizontal: (y, x0, x1, style, linewidth, color_hex)
    Vertical:   (x, y0, y1, style, linewidth, color_hex)
    """
    pad = 6.0
    hx0, hy0, hx1, hy1 = tbox.x0 - pad, tbox.y0 - pad, tbox.x1 + pad, tbox.y1 + pad
    h_segs: list[tuple[float, float, float, str, float, str]] = []
    v_segs: list[tuple[float, float, float, str, float, str]] = []

    def add_seg(x0: float, y0: float, x1: float, y1: float, style: str, lw: float, col: str) -> None:
        if x1 < x0:
            x0, x1 = x1, x0
        if y1 < y0:
            y0, y1 = y1, y0
        if x1 < hx0 or x0 > hx1 or y1 < hy0 or y0 > hy1:
            return
        dx = x1 - x0
        dy = y1 - y0
        if dy <= 1.5 and dx >= 4.0:
            h_segs.append(((y0 + y1) / 2.0, x0, x1, style, lw, col))
        elif dx <= 1.5 and dy >= 4.0:
            v_segs.append(((x0 + x1) / 2.0, y0, y1, style, lw, col))

    def norm_stroke(obj: dict[str, Any]) -> tuple[str, float, str]:
        style = _classify_pdf_dash(obj.get("dash"))
        lw = float(obj.get("linewidth", 0.5) or 0.5)
        raw_col = color_to_hex(obj.get("stroking_color"))
        col = f"#{raw_col.lower()}" if raw_col else "#333333"
        if col == "#000000":
            col = "#333333"
        return style, lw, col

    for ln in (getattr(p_page, "lines", None) or []):
        if not ln.get("stroke", True):
            continue
        style, lw, col = norm_stroke(ln)
        add_seg(float(ln["x0"]), float(ln["top"]), float(ln["x1"]), float(ln["bottom"]), style, lw, col)

    for rc in (getattr(p_page, "rects", None) or []):
        if not rc.get("stroke"):
            continue
        rx0, ry0, rx1, ry1 = float(rc["x0"]), float(rc["top"]), float(rc["x1"]), float(rc["bottom"])
        if rx1 - rx0 < 4.0 or ry1 - ry0 < 4.0:
            continue
        style, lw, col = norm_stroke(rc)
        add_seg(rx0, ry0, rx1, ry0, style, lw, col)
        add_seg(rx0, ry1, rx1, ry1, style, lw, col)
        add_seg(rx0, ry0, rx0, ry1, style, lw, col)
        add_seg(rx1, ry0, rx1, ry1, style, lw, col)

    for cv in (getattr(p_page, "curves", None) or []):
        if not cv.get("stroke"):
            continue
        pts = cv.get("pts") or []
        if len(pts) < 2 or len(pts) > 8:
            continue
        style, lw, col = norm_stroke(cv)
        for p1, p2 in zip(pts, pts[1:]):
            add_seg(float(p1[0]), float(p1[1]), float(p2[0]), float(p2[1]), style, lw, col)

    return h_segs, v_segs


def _detect_edge_border_css(
    segs: list[tuple[float, float, float, str, float, str]],
    coord: float,
    span_start: float,
    span_end: float,
    is_outer_edge: bool,
    outer_sign: int = 0,
) -> str | None:
    """Resolve the CSS border declaration for one cell edge from nearby vector segments.
    `outer_sign`: -1 if double outer line sits at coord - 2..6pt, +1 if at coord + 2..6pt, 0 for inner edge.
    """
    edge_len = max(1.0, span_end - span_start)
    tol = 2.6

    matched: list[tuple[str, float, str, float]] = []
    for c_val, s0, s1, style, lw, col in segs:
        if abs(c_val - coord) > tol:
            continue
        ov = min(s1, span_end) - max(s0, span_start)
        if ov >= min(edge_len * 0.45, 6.0) or ov >= edge_len * 0.35:
            matched.append((style, lw, col, ov))

    if not matched:
        return "none"

    # Check if an adjacent parallel outer frame line forms a double outer border (1.5..6pt outside)
    if is_outer_edge and outer_sign != 0:
        has_outer_twin = False
        for c_val, s0, s1, style, _lw, _col in segs:
            if style != "solid":
                continue
            delta = (c_val - coord) * outer_sign
            if 1.6 <= delta <= 6.2:
                ov = min(s1, span_end) - max(s0, span_start)
                if ov >= edge_len * 0.50:
                    has_outer_twin = True
                    break
        if has_outer_twin:
            best_col = matched[0][2]
            return f"3px double {best_col}"

    # Priority when multiple lines overlap at the same edge: solid > dashed > dotted
    priority = {"solid": 3, "dashed": 2, "dotted": 1}
    matched.sort(key=lambda m: (priority.get(m[0], 0), m[1], m[3]), reverse=True)
    style, lw, col, _ov = matched[0]
    width_px = 2 if lw >= 1.15 else 1
    return f"{width_px}px {style} {col}"


def _collect_table_fill_rects(p_page: Any, tbox: BBox) -> list[tuple[BBox, str]]:
    """Collect non-white, non-full-frame-black filled rects inside a table region."""
    fills: list[tuple[BBox, str]] = []
    t_area = max(1.0, tbox.area)
    for r in (getattr(p_page, "rects", None) or []):
        if not r.get("fill"):
            continue
        hex_c = color_to_hex(r.get("non_stroking_color"))
        if _is_white_or_none(hex_c):
            continue
        rb = BBox(
            x0=float(r["x0"]),
            y0=float(r["top"]),
            x1=float(r["x1"]),
            y1=float(r["bottom"]),
        )
        if rb.width < 8.0 or rb.height < 8.0:
            continue
        if rb.intersection_ratio(tbox) < 0.50:
            continue
        # Ignore full-table solid black/outline frame rects
        if hex_c == "000000" and rb.area > t_area * 0.85:
            continue
        fills.append((rb, f"#{hex_c.lower()}"))
    return fills


_BULLET_LINE_RE = re.compile(
    r"^\s*(?:[-\u2013\u2014\u2022\u00b7\u25aa\u25e6\u25cb\u25cf\u25a0\u25a1\u25c6\u25c7\u203b*\uff0a\u2219\u2023\u25b6\u25b7\u2192]"
    r"|\d{1,2}[.)]\s|[\u2460-\u2473]|[\uac00-\ud7a3][.)]\s|\(\d{1,2}\))"
)


def _count_bullet_lines(lines: list[str]) -> int:
    return sum(1 for ln in lines if ln.strip() and _BULLET_LINE_RE.match(ln))


def _smart_join_cell_lines(lines: list[str]) -> str:
    """Join wrapped cell lines with spaces but keep hard breaks before bullet/list lines."""
    cleaned = [ln.strip() for ln in lines if ln.strip()]
    if _count_bullet_lines(cleaned) < 2:
        return " ".join(cleaned)
    out = ""
    for ln in cleaned:
        if not out:
            out = ln
        elif _BULLET_LINE_RE.match(ln):
            out += "\n" + ln
        else:
            out += " " + ln
    return out


def _soften_run_line_breaks(runs: list[TextRun]) -> list[TextRun]:
    """Convert visual wrap newlines to spaces, keeping newlines that precede bullet lines."""
    full = "".join(r.text for r in runs)
    pos = 0
    for run in runs:
        chars = list(run.text)
        for i, ch in enumerate(chars):
            if ch == "\n" and not _BULLET_LINE_RE.match(full[pos + i + 1 :]):
                chars[i] = " "
        pos += len(run.text)
        run.text = re.sub(r" {2,}", " ", "".join(chars))
    return [r for r in runs if r.text]


def _infer_open_border_lines(
    p_page: Any,
    min_rule_len: float = 60.0,
    align_tol: float = 3.0,
    min_shared: int = 3,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Infer missing outer borders of 'open' ruled tables (common in Korean forms).

    Many forms draw horizontal row rules and a label-column divider but omit the right
    (or left) outer border. pdfplumber then only sees a 1-column label table and Docling
    TableFormer may drop tall rows. When >= `min_shared` horizontal rules that cross a real
    vertical rule share the same open endpoint, synthesize the missing vertical border
    (and symmetric logic for missing top/bottom borders).
    """
    try:
        edges = list(p_page.edges or [])
    except Exception:
        return [], []
    if not edges:
        return [], []

    def cluster(items: list[tuple[float, float, float]]) -> list[list[float]]:
        # items: (coord, start, end) -> merged groups [coord, start, end, seg_count, max_seg_len]
        groups: list[list[float]] = []
        for coord, s, e in sorted(items):
            seg_len = max(0.0, e - s)
            if groups and abs(groups[-1][0] - coord) <= 1.2:
                g = groups[-1]
                g[1] = min(g[1], s)
                g[2] = max(g[2], e)
                g[3] += 1.0
                g[4] = max(g[4], seg_len)
            else:
                groups.append([coord, s, e, 1.0, seg_len])
        return groups

    h_groups = cluster(
        [
            (float(e["top"]), float(e["x0"]), float(e["x1"]))
            for e in edges
            if e.get("orientation") == "h"
        ]
    )
    v_groups = cluster(
        [
            (float(e["x0"]), float(e["top"]), float(e["bottom"]))
            for e in edges
            if e.get("orientation") == "v"
        ]
    )
    h_rules = [g for g in h_groups if g[2] - g[1] >= min_rule_len]
    v_rules = [g for g in v_groups if g[2] - g[1] >= 12.0]
    if len(h_rules) < min_shared or not v_rules:
        return [], []

    def has_vertical_at(x: float, y0: float, y1: float) -> bool:
        return any(
            abs(vx - x) <= align_tol and vs <= y1 - 1.0 and ve >= y0 + 1.0
            for vx, vs, ve, _cnt, _ml in v_rules
        )

    def crosses_vertical(hy: float, hx0: float, hx1: float) -> bool:
        return any(
            hx0 + align_tol < vx < hx1 - align_tol and vs - align_tol <= hy <= ve + align_tol
            for vx, vs, ve, _cnt, _ml in v_rules
        )

    initial_doctop = float(getattr(p_page, "initial_doctop", 0.0) or 0.0)
    explicit_v: list[dict[str, Any]] = []
    explicit_h: list[dict[str, Any]] = []

    # Synthesize continuous lines for dotted/dashed rules made of many tiny segments
    # (which pdfplumber drops when `edge_min_length` filters short dashes).
    for hy, hx0, hx1, cnt, _max_len in h_rules:
        if cnt >= 6:
            explicit_h.append(
                {
                    "object_type": "line",
                    "x0": hx0,
                    "x1": hx1,
                    "top": hy,
                    "bottom": hy,
                    "width": hx1 - hx0,
                    "height": 0.0,
                    "doctop": initial_doctop + hy,
                }
            )
    for vx, vy0, vy1, cnt, _max_len in v_rules:
        if cnt >= 6:
            explicit_v.append(
                {
                    "object_type": "line",
                    "x0": vx,
                    "x1": vx,
                    "top": vy0,
                    "bottom": vy1,
                    "width": 0.0,
                    "height": vy1 - vy0,
                    "doctop": initial_doctop + vy0,
                }
            )

    for side in (2, 1):  # right endpoint, then left endpoint
        endpoints: list[tuple[float, float]] = []
        for hy, hx0, hx1, _cnt, _ml in h_rules:
            if not crosses_vertical(hy, hx0, hx1):
                continue
            endpoints.append((hx1 if side == 2 else hx0, hy))
        endpoints.sort()
        bucket: list[tuple[float, float]] = []
        buckets: list[list[tuple[float, float]]] = []
        for ex, ey in endpoints:
            if bucket and abs(ex - bucket[0][0]) > align_tol:
                buckets.append(bucket)
                bucket = []
            bucket.append((ex, ey))
        if bucket:
            buckets.append(bucket)
        for b in buckets:
            if len(b) < min_shared:
                continue
            x = median([p[0] for p in b])
            y0 = min(p[1] for p in b)
            y1 = max(p[1] for p in b)
            if y1 - y0 < 20.0 or has_vertical_at(x, y0, y1):
                continue
            explicit_v.append(
                {
                    "object_type": "line",
                    "x0": x,
                    "x1": x,
                    "top": y0,
                    "bottom": y1,
                    "width": 0.0,
                    "height": y1 - y0,
                    "doctop": initial_doctop + y0,
                }
            )

    v_long = [g for g in v_rules if g[2] - g[1] >= 20.0]
    for side in (1, 2):  # top endpoint, then bottom endpoint
        endpoints_v = sorted(
            ((vs if side == 1 else ve), vx) for vx, vs, ve, _cnt, _ml in v_long
        )
        buckets_v: list[list[tuple[float, float]]] = []
        cur: list[tuple[float, float]] = []
        for ey, ex in endpoints_v:
            if cur and abs(ey - cur[0][0]) > align_tol:
                buckets_v.append(cur)
                cur = []
            cur.append((ey, ex))
        if cur:
            buckets_v.append(cur)
        for b in buckets_v:
            if len(b) < min_shared:
                continue
            y = median([p[0] for p in b])
            x0 = min(p[1] for p in b)
            x1 = max(p[1] for p in b)
            if x1 - x0 < 40.0:
                continue
            if any(abs(hy - y) <= align_tol and hs <= x0 + 1.0 and he >= x1 - 1.0 for hy, hs, he, _cnt, _ml in h_groups):
                continue
            explicit_h.append(
                {
                    "object_type": "line",
                    "x0": x0,
                    "x1": x1,
                    "top": y,
                    "bottom": y,
                    "width": x1 - x0,
                    "height": 0.0,
                    "doctop": initial_doctop + y,
                }
            )

    return explicit_v, explicit_h


def _find_open_border_tables(p_page: Any) -> list[Any]:
    """Run pdfplumber line-based table detection with synthesized open outer borders."""
    explicit_v, explicit_h = _infer_open_border_lines(p_page)
    if not explicit_v and not explicit_h:
        return []
    try:
        return (
            p_page.find_tables(
                table_settings={
                    "vertical_strategy": "lines",
                    "horizontal_strategy": "lines",
                    "explicit_vertical_lines": explicit_v,
                    "explicit_horizontal_lines": explicit_h,
                    "snap_tolerance": 3.0,
                    "join_tolerance": 3.0,
                    "intersection_tolerance": 3.5,
                    "edge_min_length": 4.0,
                }
            )
            or []
        )
    except Exception as exc:
        logger.debug("open-border table detection failed: %s", exc)
        return []


def _build_table_block_from_plumber_table(
    p_page: Any,
    vt: Any,
    page_no: int,
    tbl_id: str,
) -> TableBlock | None:
    """Convert a pdfplumber Table object into a clean TableBlock with merged-row banners,
    cell shading, and phantom double-border gutter trimming."""
    tx0, ty0, tx1, ty1 = vt.bbox
    tbox = BBox(x0=float(tx0), y0=float(ty0), x1=float(tx1), y1=float(ty1))
    if tbox.width < 40.0 or tbox.height < 20.0:
        return None

    rows = getattr(vt, "rows", None) or []
    if not rows:
        return None

    try:
        extracted = vt.extract() or []
    except Exception:
        return None

    # Collect unique cell bboxes and their extracted text
    raw_unique: dict[tuple[float, float, float, float], str] = {}
    for r_i, row_obj in enumerate(rows):
        for c_i, c_bbox in enumerate(row_obj.cells):
            if c_bbox is None:
                continue
            key = (
                round(float(c_bbox[0]), 2),
                round(float(c_bbox[1]), 2),
                round(float(c_bbox[2]), 2),
                round(float(c_bbox[3]), 2),
            )
            if key not in raw_unique:
                raw_val = ""
                if r_i < len(extracted) and c_i < len(extracted[r_i]) and extracted[r_i][c_i]:
                    raw_val = str(extracted[r_i][c_i])
                raw_unique[key] = _smart_join_cell_lines(raw_val.splitlines())

    # Drop any full-table outer-border wrapper cell when real inner cells exist
    unique_cells: dict[tuple[float, float, float, float], str] = {}
    for key, val in raw_unique.items():
        cw = key[2] - key[0]
        ch = key[3] - key[1]
        if len(raw_unique) >= 4 and cw >= tbox.width * 0.94 and ch >= tbox.height * 0.94:
            continue
        unique_cells[key] = val

    if not unique_cells:
        return None

    x_coords: list[float] = []
    y_coords: list[float] = []
    for key in unique_cells:
        x_coords.extend((key[0], key[2]))
        y_coords.extend((key[1], key[3]))

    col_edges = _cluster_grid_edges(x_coords, tol=2.0)
    row_edges = _cluster_grid_edges(y_coords, tol=2.0)
    num_cols = max(0, len(col_edges) - 1)
    num_rows = max(0, len(row_edges) - 1)
    if num_rows < 1 or num_cols < 2:
        return None

    # Recompute tight table bbox from real inner cells
    tbox = BBox(
        x0=col_edges[0],
        y0=row_edges[0],
        x1=col_edges[-1],
        y1=row_edges[-1],
    )

    cell_metrics = [
        (BBox(x0=k[0], y0=k[1], x1=k[2], y1=k[3]), len(txt))
        for k, txt in unique_cells.items()
    ]
    if _is_layout_wrapper_table(
        num_rows=num_rows,
        num_cols=num_cols,
        table_bbox=tbox,
        page_width=float(p_page.width),
        page_height=float(p_page.height),
        cell_metrics=cell_metrics,
    ):
        return None

    non_empty_count = sum(1 for txt in unique_cells.values() if txt)
    if non_empty_count < 2:
        return None

    # Map cells onto raw grid indices
    raw_placed: list[dict[str, Any]] = []
    for key, c_text in unique_cells.items():
        c_start = _nearest_edge_idx(col_edges, key[0])
        c_end = _nearest_edge_idx(col_edges, key[2])
        r_start = _nearest_edge_idx(row_edges, key[1])
        r_end = _nearest_edge_idx(row_edges, key[3])
        c_span = max(1, c_end - c_start)
        r_span = max(1, r_end - r_start)
        if c_start >= num_cols or r_start >= num_rows:
            continue
        raw_placed.append(
            {
                "r0": r_start,
                "r1": min(num_rows, r_start + r_span),
                "c0": c_start,
                "c1": min(num_cols, c_start + c_span),
                "bbox": BBox(x0=key[0], y0=key[1], x1=key[2], y1=key[3]),
                "text": c_text,
            }
        )

    if not raw_placed:
        return None

    # Identify phantom thin empty rows (top/bottom double-border gutters) & columns (double-border/divider slits)
    dropped_rows: set[int] = set()
    for r_cand in (0, num_rows - 1):
        if 0 <= r_cand < num_rows and (row_edges[r_cand + 1] - row_edges[r_cand]) < 8.5:
            has_text = any(
                p["text"] and p["r0"] <= r_cand < p["r1"] and (p["r1"] - p["r0"]) == 1
                for p in raw_placed
            )
            starts_text = any(p["text"] and p["r0"] == r_cand for p in raw_placed)
            if not has_text and not starts_text:
                dropped_rows.add(r_cand)

    dropped_cols: set[int] = set()
    for c_cand in range(num_cols):
        if (col_edges[c_cand + 1] - col_edges[c_cand]) < 8.5:
            has_text = any(
                p["text"] and p["c0"] <= c_cand < p["c1"] and (p["c1"] - p["c0"]) == 1
                for p in raw_placed
            )
            starts_only_here = any(
                p["text"] and p["c0"] == c_cand and p["c1"] == c_cand + 1
                for p in raw_placed
            )
            if not has_text and not starts_only_here:
                dropped_cols.add(c_cand)

    kept_rows = [r for r in range(num_rows) if r not in dropped_rows]
    kept_cols = [c for c in range(num_cols) if c not in dropped_cols]
    if len(kept_rows) < 1 or len(kept_cols) < 2:
        kept_rows = list(range(num_rows))
        kept_cols = list(range(num_cols))

    row_remap = {old_r: new_r for new_r, old_r in enumerate(kept_rows)}
    col_remap = {old_c: new_c for new_c, old_c in enumerate(kept_cols)}
    new_num_rows = len(kept_rows)
    new_num_cols = len(kept_cols)

    # Recompute exact column widths from kept vector column edges
    col_widths = [
        round(max(12.0, col_edges[old_c + 1] - col_edges[old_c]), 2)
        for old_c in kept_cols
    ]
    inner_x0 = col_edges[kept_cols[0]]
    inner_x1 = col_edges[kept_cols[-1] + 1]
    inner_w = max(20.0, inner_x1 - inner_x0)

    # Re-map placed cells onto trimmed grid
    placed: list[dict[str, Any]] = []
    for p in raw_placed:
        r_indices = [row_remap[r] for r in range(p["r0"], p["r1"]) if r in row_remap]
        c_indices = [col_remap[c] for c in range(p["c0"], p["c1"]) if c in col_remap]
        if not r_indices or not c_indices:
            continue
        placed.append(
            {
                "row": min(r_indices),
                "col": min(c_indices),
                "row_span": max(r_indices) - min(r_indices) + 1,
                "col_span": max(c_indices) - min(c_indices) + 1,
                "bbox": p["bbox"],
                "text": p["text"],
            }
        )

    if not placed:
        return None

    # Collect non-white fill rects for cell shading and full-row opaque banner merging
    fill_rects = _collect_table_fill_rects(p_page, tbox)

    # Detect rows covered by a single full-width shaded banner rect (e.g., section header bars)
    row_spans_above: set[int] = set()
    for p in placed:
        if p["row_span"] > 1:
            for rr in range(p["row"], p["row"] + p["row_span"]):
                row_spans_above.add(rr)

    banner_rows: dict[int, tuple[BBox, str]] = {}
    for new_r, old_r in enumerate(kept_rows):
        if new_r in row_spans_above:
            continue
        ry0 = row_edges[old_r]
        ry1 = row_edges[old_r + 1]
        rh = max(1.0, ry1 - ry0)
        for fbox, fhex in fill_rects:
            if fbox.width < inner_w * 0.85:
                continue
            if fbox.height > rh * 1.45:
                continue
            ov_y = min(fbox.y1, ry1) - max(fbox.y0, ry0)
            if ov_y >= rh * 0.70:
                banner_rows[new_r] = (
                    BBox(x0=inner_x0, y0=ry0, x1=inner_x1, y1=ry1),
                    fhex,
                )
                break

    cells: list[TableCellIR] = []
    handled_banner_rows: set[int] = set()
    t_area = max(1.0, tbox.area)

    for p in sorted(placed, key=lambda x: (x["row"], x["col"])):
        r_idx = p["row"]
        if r_idx in banner_rows:
            if r_idx in handled_banner_rows:
                continue
            handled_banner_rows.add(r_idx)
            b_box, b_hex = banner_rows[r_idx]
            row_parts = [
                x["text"]
                for x in sorted(
                    (q for q in placed if q["row"] == r_idx),
                    key=lambda q: q["col"],
                )
                if x["text"]
            ]
            fallback_txt = " ".join(row_parts).strip()
            runs, align = extract_styled_runs(p_page, b_box, fallback_text=fallback_txt)
            full_txt = "".join(run.text for run in runs).strip() or fallback_txt
            if not runs and full_txt:
                runs = [TextRun(text=full_txt, font_size_pt=9.0, bold=True)]
            cells.append(
                TableCellIR(
                    row=r_idx,
                    col=0,
                    row_span=1,
                    col_span=new_num_cols,
                    text=full_txt,
                    runs=runs,
                    is_header=(r_idx == 0),
                    alignment=align,
                    fill_hex=b_hex,
                )
            )
            continue

        cbox = p["bbox"]
        c_text = p["text"]
        multi_bullet = "\n" in c_text
        runs, align = extract_styled_runs(
            p_page, cbox, fallback_text=c_text, preserve_line_breaks=multi_bullet
        )
        if multi_bullet and runs:
            runs = _soften_run_line_breaks(runs)
        runs_text = "".join(r.text for r in runs).strip()
        if runs_text and contains_circled_glyph(runs_text):
            c_text = runs_text
        if not runs and c_text:
            runs = [TextRun(text=c_text, font_size_pt=9.0, bold=(r_idx == 0))]

        cell_fill: str | None = None
        for fbox, fhex in fill_rects:
            if fbox.area > t_area * 0.85:
                continue
            if cbox.intersection_ratio(fbox) >= 0.60:
                cell_fill = fhex
                break

        cells.append(
            TableCellIR(
                row=r_idx,
                col=p["col"],
                row_span=p["row_span"],
                col_span=p["col_span"],
                text=c_text,
                runs=runs,
                is_header=(r_idx == 0),
                alignment=align,
                fill_hex=cell_fill,
            )
        )

    if not cells:
        return None
    cells.sort(key=lambda c: (c.row, c.col))

    tight_tbox = BBox(
        x0=inner_x0,
        y0=row_edges[kept_rows[0]],
        x1=inner_x1,
        y1=row_edges[kept_rows[-1] + 1],
    )

    # Detect per-cell 4-sided vector border styles (solid / dashed / dotted / double / none)
    h_segs, v_segs = _collect_table_stroke_segments(p_page, tight_tbox)
    if h_segs or v_segs:
        # Confirm a real double outer frame exists on at least 2 outer edges of the table
        # so an unrelated adjacent table 3-5pt away doesn't trigger a false double border.
        outer_twins = 0
        for check_segs, coord, s0, s1, sign in (
            (h_segs, tight_tbox.y0, tight_tbox.x0, tight_tbox.x1, -1),
            (h_segs, tight_tbox.y1, tight_tbox.x0, tight_tbox.x1, 1),
            (v_segs, tight_tbox.x0, tight_tbox.y0, tight_tbox.y1, -1),
            (v_segs, tight_tbox.x1, tight_tbox.y0, tight_tbox.y1, 1),
        ):
            span_len = max(1.0, s1 - s0)
            if any(
                st == "solid"
                and 1.6 <= (c_val - coord) * sign <= 6.2
                and (min(e1, s1) - max(e0, s0)) >= span_len * 0.65
                for c_val, e0, e1, st, _lw, _col in check_segs
            ):
                outer_twins += 1
        allow_double_outer = outer_twins >= 2

        per_cell_borders: list[tuple[str | None, str | None, str | None, str | None]] = []
        distinct_non_plain = False
        for cell in cells:
            old_r0 = kept_rows[cell.row]
            old_r1 = kept_rows[min(new_num_rows - 1, cell.row + cell.row_span - 1)]
            old_c0 = kept_cols[cell.col]
            old_c1 = kept_cols[min(new_num_cols - 1, cell.col + cell.col_span - 1)]
            cy0 = row_edges[old_r0]
            cy1 = row_edges[old_r1 + 1]
            cx0 = col_edges[old_c0]
            cx1 = col_edges[old_c1 + 1]

            is_top_outer = allow_double_outer and cell.row == 0
            is_bot_outer = allow_double_outer and cell.row + cell.row_span >= new_num_rows
            is_left_outer = allow_double_outer and cell.col == 0
            is_right_outer = allow_double_outer and cell.col + cell.col_span >= new_num_cols

            bt = _detect_edge_border_css(h_segs, cy0, cx0, cx1, is_top_outer, outer_sign=-1)
            bb = _detect_edge_border_css(h_segs, cy1, cx0, cx1, is_bot_outer, outer_sign=1)
            bl = _detect_edge_border_css(v_segs, cx0, cy0, cy1, is_left_outer, outer_sign=-1)
            br = _detect_edge_border_css(v_segs, cx1, cy0, cy1, is_right_outer, outer_sign=1)
            per_cell_borders.append((bt, br, bb, bl))
            for bdecl in (bt, br, bb, bl):
                if bdecl and ("dashed" in bdecl or "dotted" in bdecl or "double" in bdecl or bdecl == "none" or bdecl.startswith("2px")):
                    distinct_non_plain = True

        if distinct_non_plain:
            for cell, (bt, br, bb, bl) in zip(cells, per_cell_borders):
                cell.border_top = bt
                cell.border_right = br
                cell.border_bottom = bb
                cell.border_left = bl

    return TableBlock(
        id=tbl_id,
        page_no=page_no,
        bbox=tight_tbox,
        num_rows=new_num_rows,
        num_cols=new_num_cols,
        col_widths_pt=col_widths,
        cells=cells,
        style_hint=_detect_table_style(p_page, tight_tbox),
        source="hybrid",
    )


def _refine_docling_table_with_vector_grid(
    p_page: Any,
    docling_tbl: TableBlock,
    page_no: int,
) -> TableBlock | None:
    """Attempt cropped vector-line extraction inside a Docling-detected ruled table
    (e.g. complex OMR / form header grids) where explicit lines beat TableFormer."""
    if docling_tbl.style_hint == "borderless":
        return None
    pad = 3.0
    cx0 = max(0.0, docling_tbl.bbox.x0 - pad)
    cy0 = max(0.0, docling_tbl.bbox.y0 - pad)
    cx1 = min(float(p_page.width), docling_tbl.bbox.x1 + pad)
    cy1 = min(float(p_page.height), docling_tbl.bbox.y1 + pad)
    if cx1 - cx0 < 40.0 or cy1 - cy0 < 20.0:
        return None
    try:
        cropped = p_page.crop((cx0, cy0, cx1, cy1))
        found = (
            cropped.find_tables(
                table_settings={
                    "vertical_strategy": "lines",
                    "horizontal_strategy": "lines",
                    "snap_tolerance": 4.0,
                    "join_tolerance": 4.0,
                    "intersection_tolerance": 4.0,
                    "edge_min_length": 4.0,
                }
            )
            or []
        )
    except Exception:
        return None
    if len(found) != 1:
        return None

    candidate = _build_table_block_from_plumber_table(
        p_page=p_page,
        vt=found[0],
        page_no=page_no,
        tbl_id=docling_tbl.id,
    )
    if candidate is None:
        return None
    if candidate.bbox.intersection_ratio(docling_tbl.bbox) < 0.70:
        return None
    if docling_tbl.bbox.intersection_ratio(candidate.bbox) < 0.70:
        return None

    doc_chars = sum(len(c.text.replace(" ", "")) for c in docling_tbl.cells)
    cand_chars = sum(len(c.text.replace(" ", "")) for c in candidate.cells)
    if doc_chars > 0 and cand_chars < doc_chars * 0.80:
        return None

    # Prefer explicit vector grid when it yields strictly richer structure (more cells or more columns)
    if (
        len(candidate.cells) > len(docling_tbl.cells)
        or candidate.num_cols > docling_tbl.num_cols
        or candidate.num_rows > docling_tbl.num_rows
    ):
        return candidate
    return None


def _recover_missed_vector_tables(
    p_page: Any,
    page_no: int,
    existing_table_bboxes: list[BBox],
    existing_non_table_masked: list[BBox],
    start_tbl_idx: int,
    allow_dense_override: bool = False,
) -> list[TableBlock]:
    """Recover explicit vector-bordered tables missed by Docling Layout (e.g. behind watermarks)
    or tightly ruled forms (score sheets, OMR grids) where vector line extraction is exact."""
    try:
        found_tables = (
            p_page.find_tables(
                table_settings={
                    "vertical_strategy": "lines",
                    "horizontal_strategy": "lines",
                    "snap_tolerance": 2.5,
                    "join_tolerance": 2.5,
                    "intersection_tolerance": 3.0,
                    "edge_min_length": 4.0,
                }
            )
            or p_page.find_tables(
                table_settings={
                    "vertical_strategy": "lines",
                    "horizontal_strategy": "lines",
                    "snap_tolerance": 4.0,
                    "join_tolerance": 4.0,
                    "edge_min_length": 6.0,
                }
            )
            or p_page.find_tables()
            or []
        )
    except Exception:
        return []

    # Re-detect with synthesized outer borders for open-sided ruled forms; prefer those
    # results wherever they produce a richer grid than the plain line strategy.
    open_tables = _find_open_border_tables(p_page)
    if open_tables:
        def _cols(t: Any) -> int:
            try:
                return max((len(r.cells) for r in t.rows), default=0)
            except Exception:
                return 0

        merged: list[Any] = list(open_tables)
        for ft in found_tables:
            fb = BBox(x0=float(ft.bbox[0]), y0=float(ft.bbox[1]), x1=float(ft.bbox[2]), y1=float(ft.bbox[3]))
            superseded = False
            for ot in open_tables:
                ob = BBox(x0=float(ot.bbox[0]), y0=float(ot.bbox[1]), x1=float(ot.bbox[2]), y1=float(ot.bbox[3]))
                if fb.intersection_ratio(ob) > 0.80 and _cols(ot) >= _cols(ft):
                    superseded = True
                    break
            if not superseded:
                merged.append(ft)
        found_tables = merged

    seen_bboxes = list(existing_table_bboxes)
    recovered: list[TableBlock] = []
    tbl_idx = start_tbl_idx

    for vt in found_tables:
        tx0, ty0, tx1, ty1 = vt.bbox
        tbox = BBox(x0=float(tx0), y0=float(ty0), x1=float(tx1), y1=float(ty1))
        if tbox.width < 40.0 or tbox.height < 20.0:
            continue

        # Skip if Docling already detected this table unless dense vector-grid override is enabled
        if not allow_dense_override and any(
            tbox.intersection_ratio(tb) > 0.35 or tb.intersection_ratio(tbox) > 0.35
            for tb in seen_bboxes
        ):
            continue
        if any(tbox.intersection_ratio(mb) > 0.65 for mb in existing_non_table_masked):
            continue

        built = _build_table_block_from_plumber_table(
            p_page=p_page,
            vt=vt,
            page_no=page_no,
            tbl_id=f"p{page_no}_tbl_{tbl_idx}",
        )
        if built is None:
            continue

        recovered.append(built)
        seen_bboxes.append(built.bbox)
        tbl_idx += 1

    return recovered


_CJK_IDEOGRAPH_RE = re.compile(r"[\u4e00-\u9fff\u3400-\u4dbf]")
_KANA_RE = re.compile(r"[\u3040-\u30ff]")
_HANGUL_RE = re.compile(r"[\uac00-\ud7a3]")


def _looks_like_ocr_garble(text: str) -> bool:
    """Detect Chinese/Japanese OCR garble produced when RapidOCR misreads Korean glyphs."""
    s = (text or "").strip()
    if not s:
        return False
    cjk = len(_CJK_IDEOGRAPH_RE.findall(s))
    kana = len(_KANA_RE.findall(s))
    hangul = len(_HANGUL_RE.findall(s))
    if kana >= 1 and hangul == 0:
        return True
    if cjk >= 1 and cjk >= hangul:
        return True
    return False


def _extract_vision_text_in_bbox(
    vision_lines: list[VisionOcrLine],
    bbox: BBox,
    page_width: float,
    page_height: float,
    pad_pt: float = 2.0,
) -> str:
    """Collect Apple Vision OCR lines whose centers fall inside `bbox` (PDF points)."""
    if not vision_lines:
        return ""
    matched: list[tuple[float, float, str]] = []
    for ln in vision_lines:
        lx0 = ln.x0 * page_width
        ly0 = ln.y0 * page_height
        lx1 = ln.x1 * page_width
        ly1 = ln.y1 * page_height
        cx = (lx0 + lx1) * 0.5
        cy = (ly0 + ly1) * 0.5
        if (
            bbox.x0 - pad_pt <= cx <= bbox.x1 + pad_pt
            and bbox.y0 - pad_pt <= cy <= bbox.y1 + pad_pt
        ):
            matched.append((ly0, lx0, ln.text))
    if not matched:
        return ""
    matched.sort(key=lambda item: (round(item[0] / 6.0), item[1]))
    return _smart_join_cell_lines([item[2] for item in matched])


def _run_apple_vision_for_pages(
    cropper: PageCropper,
    page_nums: list[int],
    dpi: int = 240,
) -> dict[int, list[VisionOcrLine]]:
    """Render pages and run a single batch of macOS Apple Vision OCR (`ko-KR`, `en-US`)."""
    if not page_nums or not is_vision_ocr_available():
        return {}
    with tempfile.TemporaryDirectory(prefix="apple_vision_ocr_") as tmp_dir:
        tmp_path = Path(tmp_dir)
        path_by_page: dict[int, Path] = {}
        for pno in page_nums:
            img = cropper.render_page(pno, dpi=dpi)
            out_png = tmp_path / f"p{pno}.png"
            img.save(out_png, format="PNG")
            path_by_page[pno] = out_png
        batch = run_vision_ocr_batch(
            [path_by_page[pno] for pno in page_nums],
            languages=("ko-KR", "en-US"),
        )
        if not batch:
            return {}
        return {
            pno: batch.get(str(path_by_page[pno]), [])
            for pno in page_nums
        }


class DoclingAdapter(ParserAdapter):
    """Primary AI layout/table/formula parser using IBM Docling (MIT)."""

    name = "docling"

    def _build_converter(self, use_ocr: bool, enable_formula_enrichment: bool) -> DocumentConverter:
        pipeline_options = PdfPipelineOptions(
            do_ocr=use_ocr,
            do_table_structure=True,
            do_formula_enrichment=enable_formula_enrichment,
            generate_page_images=False,
            generate_picture_images=False,
            accelerator_options=AcceleratorOptions(device=AcceleratorDevice.AUTO),
        )
        # Upgrade Docling table structure recognition to ACCURATE mode with cell matching
        try:
            from docling.datamodel.pipeline_options import TableFormerMode

            if hasattr(pipeline_options, "table_structure_options"):
                pipeline_options.table_structure_options.mode = TableFormerMode.ACCURATE
                pipeline_options.table_structure_options.do_cell_matching = True
        except Exception:
            pass
        if use_ocr:
            pipeline_options.ocr_options = RapidOcrOptions()

        return DocumentConverter(
            format_options={
                InputFormat.PDF: PdfFormatOption(pipeline_options=pipeline_options),
            }
        )

    def parse(
        self,
        pdf_path: Path,
        preflight: PreflightReport,
        options: ParseOptions,
    ) -> DocumentIR:
        # Dispatch outline-font / visual landscape presentation slide decks to the dedicated
        # Apple Vision OCR + visual card-layout parser for crisp Korean text & slide structure.
        if options.vision_engine == "apple_vision" and is_visual_presentation_pdf(preflight):
            try:
                return parse_presentation_slides(pdf_path, preflight, options)
            except Exception as exc:
                logger.warning("Slide vision parser failed; falling back to Docling: %s", exc)

        assets_dir = options.assets_dir or (pdf_path.parent / f".{pdf_path.stem}_assets")
        assets_dir.mkdir(parents=True, exist_ok=True)

        use_ocr = bool(options.force_ocr or preflight.recommended_ocr)
        converter = self._build_converter(
            use_ocr=use_ocr,
            enable_formula_enrichment=options.enable_formula_enrichment,
        )

        convert_kwargs: dict[str, Any] = {}
        if options.page_range is not None:
            convert_kwargs["page_range"] = options.page_range

        with PDFIUM_LOCK:
            result = converter.convert(pdf_path, **convert_kwargs)
        dl_doc = result.document

        # Group Docling items by page number with canonical TOPLEFT bboxes
        items_by_page: dict[int, list[tuple[Any, BBox]]] = {}
        for item, _level in dl_doc.iterate_items():
            provs = getattr(item, "prov", None)
            if not provs:
                continue
            prov = provs[0]
            page_no = int(prov.page_no)
            page_meta = dl_doc.pages.get(page_no)
            page_height = float(page_meta.size.height) if page_meta is not None else (
                preflight.page_sizes_pt[page_no - 1][1]
                if 1 <= page_no <= len(preflight.page_sizes_pt)
                else 792.0
            )
            ir_bbox = _to_ir_bbox(prov.bbox, page_height)
            items_by_page.setdefault(page_no, []).append((item, ir_bbox))

        pages: list[PageIR] = []
        margins = preflight.estimated_margins_pt

        with pdfplumber.open(pdf_path) as pdf, PageCropper(pdf_path) as cropper:
            total = len(pdf.pages)
            start_page = options.page_range[0] if options.page_range else 1
            end_page = min(total, options.page_range[1]) if options.page_range else total

            use_apple_vision = (
                options.vision_engine == "apple_vision" and is_vision_ocr_available()
            )
            vision_lines_by_page: dict[int, list[VisionOcrLine]] = {}
            if use_apple_vision:
                vision_lines_by_page = _run_apple_vision_for_pages(
                    cropper,
                    list(range(start_page, end_page + 1)),
                    dpi=240,
                )

            for page_no in range(start_page, end_page + 1):
                p_page = pdf.pages[page_no - 1]
                pw = float(p_page.width)
                ph = float(p_page.height)
                page_items = items_by_page.get(page_no, [])
                page_vision_lines = vision_lines_by_page.get(page_no, [])

                # Mask-First pass: identify Figures, Tables, and Formulas so inner text never leaks
                masked_bboxes: list[BBox] = []
                excluded_callout_bboxes: list[BBox] = []
                docling_table_bboxes: list[BBox] = []
                non_table_masked_bboxes: list[BBox] = []
                unwrapped_item_ids: set[int] = set()
                unwrapped_regions: list[BBox] = []
                docling_table_count = 0
                docling_fig_count = 0
                for item, bbox in page_items:
                    label = getattr(item, "label", None)
                    if isinstance(item, PictureItem) or label in (DocItemLabel.PICTURE, DocItemLabel.CHART):
                        if (
                            not use_ocr
                            and page_no not in preflight.broken_cmap_pages
                            and _is_text_heavy_misclassified_picture(p_page, bbox, label)
                        ):
                            unwrapped_item_ids.add(id(item))
                            unwrapped_regions.append(bbox)
                            continue
                        masked_bboxes.append(bbox)
                        excluded_callout_bboxes.append(bbox)
                        non_table_masked_bboxes.append(bbox)
                        docling_fig_count += 1
                    elif isinstance(item, TableItem) or label == DocItemLabel.TABLE:
                        tdata = getattr(item, "data", None)
                        if tdata is not None and not use_ocr:
                            t_rows = max(1, int(tdata.num_rows))
                            t_cols = max(1, int(tdata.num_cols))
                            c_metrics = [
                                (_to_ir_bbox(c.bbox, ph), len((c.text or "").strip()))
                                for c in tdata.table_cells
                                if c.bbox is not None
                            ]
                            if _is_layout_wrapper_table(t_rows, t_cols, bbox, pw, ph, c_metrics):
                                unwrapped_item_ids.add(id(item))
                                unwrapped_regions.append(bbox)
                                continue
                        masked_bboxes.append(bbox)
                        excluded_callout_bboxes.append(bbox)
                        docling_table_bboxes.append(bbox)
                        docling_table_count += 1
                    elif isinstance(item, FormulaItem) or label == DocItemLabel.FORMULA:
                        masked_bboxes.append(bbox)
                        non_table_masked_bboxes.append(bbox)

                blocks: list[DocumentBlock] = []
                # Recover explicit vector-bordered tables missed by Docling Layout (e.g. behind watermarks)
                # AND dense ruled vector grids (e.g. score sheets / OMR forms) where exact line detection wins.
                dense_vector_tables: list[TableBlock] = []
                superset_vector_tables: list[TableBlock] = []
                if not use_ocr and len(p_page.chars or []) >= 10:
                    recovered_tables = _recover_missed_vector_tables(
                        p_page=p_page,
                        page_no=page_no,
                        existing_table_bboxes=docling_table_bboxes,
                        existing_non_table_masked=non_table_masked_bboxes,
                        start_tbl_idx=docling_table_count,
                        allow_dense_override=True,
                    )
                    for rt in recovered_tables:
                        overlaps_docling = any(
                            rt.bbox.intersection_ratio(tb) > 0.35 or tb.intersection_ratio(rt.bbox) > 0.35
                            for tb in docling_table_bboxes
                        )
                        if overlaps_docling:
                            if rt.num_rows >= 2 and rt.num_cols >= 3 and len(rt.cells) >= 6:
                                dense_vector_tables.append(rt)
                            elif rt.num_rows >= 2 and rt.num_cols >= 2:
                                superset_vector_tables.append(rt)
                        else:
                            blocks.append(rt)
                            masked_bboxes.append(rt.bbox)
                            excluded_callout_bboxes.append(rt.bbox)

                # Recover embedded raster images and vector icon tiles missed by Docling Layout
                if not use_ocr:
                    recovered_figs = _recover_missed_icons_and_images(
                        p_page=p_page,
                        cropper=cropper,
                        page_no=page_no,
                        assets_dir=assets_dir,
                        existing_masked=masked_bboxes,
                        crop_dpi=options.crop_dpi,
                        start_fig_idx=docling_fig_count,
                    )
                    for rf in recovered_figs:
                        blocks.append(rf)
                        masked_bboxes.append(rf.bbox)
                        excluded_callout_bboxes.append(rf.bbox)

                fig_idx = 0
                tbl_idx = 0
                eq_idx = 0
                txt_idx = 0

                for item, ir_bbox in page_items:
                    if id(item) in unwrapped_item_ids:
                        continue
                    label = getattr(item, "label", None)

                    if isinstance(item, PictureItem) or label in (DocItemLabel.PICTURE, DocItemLabel.CHART):
                        is_icon = _is_small_icon_bbox(ir_bbox)
                        eff_dpi = min(options.crop_dpi, 144) if is_icon else options.crop_dpi
                        pad_pt = 1.0 if is_icon else 2.0
                        img_out = assets_dir / f"p{page_no}_fig_{fig_idx}.png"
                        w_pt, h_pt = cropper.crop_bbox(
                            page_no, ir_bbox, img_out, dpi=eff_dpi, pad_pt=pad_pt
                        )
                        blocks.append(
                            FigureBlock(
                                id=f"p{page_no}_fig_{fig_idx}",
                                page_no=page_no,
                                bbox=ir_bbox,
                                image_path=str(img_out),
                                image_width_pt=w_pt,
                                image_height_pt=h_pt,
                                alt_text="Icon" if is_icon else None,
                                source="hybrid",
                            )
                        )
                        fig_idx += 1
                        continue

                    if isinstance(item, TableItem) or label == DocItemLabel.TABLE:
                        tdata = item.data
                        num_rows = max(1, int(tdata.num_rows))
                        num_cols = max(1, int(tdata.num_cols))
                        col_widths = _compute_col_widths(
                            list(tdata.table_cells), num_cols, ir_bbox, ph
                        )
                        has_explicit_headers = any(bool(c.column_header) for c in tdata.table_cells)
                        cells: list[TableCellIR] = []
                        for c in tdata.table_cells:
                            c_text = (c.text or "").strip()
                            runs: list[TextRun] = []
                            align = Alignment.LEFT
                            cbox = _to_ir_bbox(c.bbox, ph) if c.bbox is not None else None
                            if cbox is not None and not use_ocr:
                                runs, align = extract_styled_runs(
                                    p_page, cbox, fallback_text=c_text
                                )
                                runs_text = "".join(r.text for r in runs).strip()
                                if runs_text and contains_circled_glyph(runs_text):
                                    c_text = runs_text
                            if cbox is not None and page_vision_lines:
                                native_in_cell = _bbox_non_ws_chars(p_page.chars or [], cbox, tol=1.0)
                                needs_vision = (
                                    use_ocr
                                    or page_no in preflight.broken_cmap_pages
                                    or _looks_like_ocr_garble(c_text)
                                    or (not native_in_cell and (not c_text or _looks_like_ocr_garble(c_text)))
                                    or (not native_in_cell and use_apple_vision)
                                )
                                if needs_vision:
                                    v_txt = _extract_vision_text_in_bbox(page_vision_lines, cbox, pw, ph)
                                    if v_txt:
                                        c_text = v_txt
                                        runs = [TextRun(text=c_text, font_size_pt=9.0, bold=bool(c.column_header))]
                            if not runs and c_text:
                                runs = [TextRun(text=c_text, font_size_pt=9.0, bold=bool(c.column_header))]
                            is_hdr = bool(c.column_header) or (not has_explicit_headers and c.start_row_offset_idx == 0)
                            cells.append(
                                TableCellIR(
                                    row=int(c.start_row_offset_idx),
                                    col=int(c.start_col_offset_idx),
                                    row_span=max(1, int(c.row_span)),
                                    col_span=max(1, int(c.col_span)),
                                    text=c_text,
                                    runs=runs,
                                    is_header=is_hdr,
                                    alignment=align,
                                )
                            )
                        blocks.append(
                            TableBlock(
                                id=f"p{page_no}_tbl_{tbl_idx}",
                                page_no=page_no,
                                bbox=ir_bbox,
                                num_rows=num_rows,
                                num_cols=num_cols,
                                col_widths_pt=col_widths,
                                cells=cells,
                                style_hint=_detect_table_style(p_page, ir_bbox),
                                source="ocr" if use_ocr else "hybrid",
                            )
                        )
                        tbl_idx += 1
                        continue

                    if isinstance(item, FormulaItem) or label == DocItemLabel.FORMULA:
                        col_box = _column_container_bbox(
                            ir_bbox, pw, margins.left, margins.right, preflight.detected_columns
                        )
                        eq_num, crop_box = detect_equation_number(p_page, ir_bbox, col_box.x1)
                        img_out = assets_dir / f"p{page_no}_eq_{eq_idx}.png"
                        w_pt, h_pt = cropper.crop_bbox(
                            page_no,
                            crop_box,
                            img_out,
                            dpi=options.formula_crop_dpi,
                            pad_pt=1.5,
                            trim_whitespace=True,
                        )
                        raw_txt = str(getattr(item, "orig", None) or getattr(item, "text", "") or "").strip()
                        latex_txt = str(getattr(item, "text", "") or "").strip() or None
                        blocks.append(
                            FormulaBlock(
                                id=f"p{page_no}_eq_{eq_idx}",
                                page_no=page_no,
                                bbox=ir_bbox,
                                latex=latex_txt,
                                raw_text=raw_txt,
                                equation_number=eq_num,
                                is_display=True,
                                image_path=str(img_out),
                                image_width_pt=w_pt,
                                image_height_pt=h_pt,
                                source="hybrid",
                            )
                        )
                        eq_idx += 1
                        continue

                    # Skip text items that overlap masked figure/table/formula boxes (vector figure label guard)
                    if any(ir_bbox.intersection_ratio(mb) > 0.55 for mb in masked_bboxes):
                        continue

                    if isinstance(item, (TextItem, TitleItem, SectionHeaderItem, ListItem, CodeItem)) or hasattr(item, "text"):
                        raw_text = str(getattr(item, "text", "") or "").strip()
                        if not raw_text:
                            continue

                        if isinstance(item, TitleItem) or label == DocItemLabel.TITLE:
                            btype = BlockType.TITLE
                        elif isinstance(item, SectionHeaderItem) or label == DocItemLabel.SECTION_HEADER:
                            btype = BlockType.HEADING
                        elif isinstance(item, ListItem) or label == DocItemLabel.LIST_ITEM:
                            btype = BlockType.LIST_ITEM
                        elif isinstance(item, CodeItem) or label == DocItemLabel.CODE:
                            btype = BlockType.CODE_BLOCK
                        else:
                            btype = _LABEL_TO_BLOCK_TYPE.get(label, BlockType.PARAGRAPH) if label else BlockType.PARAGRAPH

                        col_box = _column_container_bbox(
                            ir_bbox, pw, margins.left, margins.right, preflight.detected_columns
                        )
                        preserve_lb = btype == BlockType.CODE_BLOCK
                        if page_vision_lines and (
                            use_ocr
                            or page_no in preflight.broken_cmap_pages
                            or _looks_like_ocr_garble(raw_text)
                        ):
                            v_txt = _extract_vision_text_in_bbox(page_vision_lines, ir_bbox, pw, ph)
                            if v_txt:
                                raw_text = v_txt
                        if use_ocr or page_no in preflight.broken_cmap_pages:
                            runs = [TextRun(text=raw_text, font_size_pt=10.0, is_code=(btype == BlockType.CODE_BLOCK))]
                            align = Alignment.CENTER if btype == BlockType.TITLE else Alignment.LEFT
                        else:
                            runs, align = extract_styled_runs(
                                p_page,
                                ir_bbox,
                                fallback_text=raw_text,
                                container_bbox=col_box,
                                preserve_line_breaks=preserve_lb,
                            )
                        if not runs:
                            runs = [TextRun(text=raw_text, font_size_pt=10.0)]

                        plain = "".join(r.text for r in runs).strip() or raw_text
                        h_level = None
                        if btype == BlockType.HEADING:
                            h_level = int(getattr(item, "level", 1) or 1)
                        marker = str(getattr(item, "marker", "") or "").strip() or None if btype == BlockType.LIST_ITEM else None

                        blocks.append(
                            TextBlock(
                                id=f"p{page_no}_txt_{txt_idx}",
                                page_no=page_no,
                                bbox=ir_bbox,
                                block_type=btype,
                                runs=runs,
                                plain_text=plain,
                                alignment=align,
                                heading_level=h_level,
                                list_marker=marker,
                                keep_with_next=(btype in (BlockType.TITLE, BlockType.HEADING)),
                                source="ocr" if use_ocr else "hybrid",
                            )
                        )
                        txt_idx += 1

                # Recover native text blocks inside any unwrapped misclassified Picture/wrapper Table regions
                if unwrapped_regions and not use_ocr:
                    emitted_text_blocks = [b for b in blocks if isinstance(b, TextBlock)]
                    for region in unwrapped_regions:
                        covered_chars = sum(
                            len(tb.plain_text.replace(" ", ""))
                            for tb in emitted_text_blocks
                            if tb.bbox.intersection_ratio(region) > 0.50
                        )
                        native_chars = sum(
                            1
                            for ch in (p_page.chars or [])
                            if str(ch.get("text", "")).strip()
                            and region.x0 - 2.0 <= (float(ch["x0"]) + float(ch["x1"])) / 2.0 <= region.x1 + 2.0
                            and region.y0 - 2.0 <= (float(ch["top"]) + float(ch["bottom"])) / 2.0 <= region.y1 + 2.0
                        )
                        if native_chars > 0 and covered_chars < native_chars * 0.30:
                            recovered_txt = _extract_region_text_blocks(
                                p_page=p_page,
                                page_no=page_no,
                                region_bbox=region,
                                pw=pw,
                                ph=ph,
                                margins=margins,
                                detected_columns=preflight.detected_columns,
                                masked_bboxes=masked_bboxes,
                                start_txt_idx=txt_idx,
                            )
                            blocks.extend(recovered_txt)
                            emitted_text_blocks.extend(recovered_txt)
                            txt_idx += len(recovered_txt)

                # Replace Docling tables where overlapping explicit vector-ruled grids collectively
                # provide strictly richer row/column/cell structure (e.g. score sheets & OMR forms).
                if not use_ocr:
                    replaced_ids: set[str] = set()
                    accepted_dense_ids: set[str] = set()
                    accepted_dense: list[TableBlock] = []
                    dense_ids = {rt.id for rt in dense_vector_tables}
                    recovered_ids = {b.id for b in blocks if isinstance(b, TableBlock) and b.source == "hybrid"}
                    docling_tbls = [
                        b for b in blocks
                        if isinstance(b, TableBlock)
                        and b.id not in dense_ids
                        and any(b.bbox.intersection_ratio(tb) > 0.80 for tb in docling_table_bboxes)
                    ]
                    for o in docling_tbls:
                        # First try cropped single-table vector refinement (exact on complex OMR/form headers)
                        refined = _refine_docling_table_with_vector_grid(p_page, o, page_no)
                        if refined is not None:
                            replaced_ids.add(o.id)
                            accepted_dense.append(refined)
                            continue
                        # Vector grid that fully contains the Docling table but adds rows Docling
                        # dropped (e.g. a tall last row in an open-sided Korean form table).
                        superset = next(
                            (
                                st
                                for st in sorted(
                                    dense_vector_tables + superset_vector_tables,
                                    key=lambda t: -t.bbox.area,
                                )
                                if st.id not in accepted_dense_ids
                                and o.bbox.intersection_ratio(st.bbox) >= 0.85
                                and st.num_rows > o.num_rows
                                and st.num_cols >= o.num_cols
                                and sum(len(c.text.replace(" ", "")) for c in st.cells)
                                >= sum(len(c.text.replace(" ", "")) for c in o.cells) * 0.9
                            ),
                            None,
                        )
                        if superset is not None:
                            replaced_ids.add(o.id)
                            accepted_dense_ids.add(superset.id)
                            accepted_dense.append(superset)
                            continue
                        matching = [
                            dt
                            for dt in dense_vector_tables
                            if dt.bbox.intersection_ratio(o.bbox) > 0.35
                            or o.bbox.intersection_ratio(dt.bbox) > 0.35
                        ]
                        if not matching:
                            continue
                        total_dt_cells = sum(len(dt.cells) for dt in matching)
                        max_dt_cols = max(dt.num_cols for dt in matching)
                        if total_dt_cells > len(o.cells) or (max_dt_cols >= 3 and o.num_cols <= 2):
                            replaced_ids.add(o.id)
                            for dt in matching:
                                if dt.id not in accepted_dense_ids:
                                    accepted_dense_ids.add(dt.id)
                                    accepted_dense.append(dt)
                    if replaced_ids:
                        new_bboxes = [dt.bbox for dt in accepted_dense]
                        blocks = [
                            b for b in blocks
                            if b.id not in replaced_ids
                            and not (
                                isinstance(b, TextBlock)
                                and any(b.bbox.intersection_ratio(nb) > 0.55 for nb in new_bboxes)
                            )
                        ]
                        blocks.extend(accepted_dense)
                        for dt in accepted_dense:
                            masked_bboxes.append(dt.bbox)
                            excluded_callout_bboxes.append(dt.bbox)

                pages.append(
                    finalize_page_ir(
                        page_no=page_no,
                        width_pt=pw,
                        height_pt=ph,
                        margins=margins,
                        blocks=blocks,
                        plumber_page=p_page,
                        excluded_callout_bboxes=excluded_callout_bboxes,
                        is_scanned=(preflight.scanned_pages > 0 and len(p_page.chars or []) < 25),
                        has_broken_unicode=(page_no in preflight.broken_cmap_pages),
                    )
                )

        return stitch_document_ir(
            DocumentIR(
                source_path=str(pdf_path.resolve()),
                parser_name=self.name,
                preflight=preflight,
                pages=pages,
                assets_dir=str(assets_dir),
            )
        )
