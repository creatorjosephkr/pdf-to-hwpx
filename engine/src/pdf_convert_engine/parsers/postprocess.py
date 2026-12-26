"""Post-pass helper shared by parser adapters to group callout boxes and plan layout bands."""

from __future__ import annotations

from pathlib import Path
from statistics import median
from typing import Any

from pdf_convert_engine.ir.schema import (
    Alignment,
    BBox,
    BlockType,
    CalloutBoxBlock,
    DocumentBlock,
    FigureBlock,
    MarginBox,
    PageIR,
    TableBlock,
    TableCellIR,
    TextBlock,
    TextRun,
)
from pdf_convert_engine.parsers.column_planner import plan_page_bands
from pdf_convert_engine.parsers.typography import detect_callout_rects, detect_filled_card_rects


def _extract_box_text_from_plumber(plumber_page: Any, rbox: BBox) -> tuple[str, list[TextRun]]:
    """Extract ordered line text directly from pdfplumber inside `rbox` as a fallback
    when Docling drops short labels/numbers (e.g. KPI cards like '정답 / 24/25')."""
    if plumber_page is None:
        return "", []
    try:
        pw = float(getattr(plumber_page, "width", 0) or 0)
        ph = float(getattr(plumber_page, "height", 0) or 0)
        x0 = max(0.0, rbox.x0)
        y0 = max(0.0, rbox.y0)
        x1 = min(pw, rbox.x1) if pw > 0 else rbox.x1
        y1 = min(ph, rbox.y1) if ph > 0 else rbox.y1
        if x1 <= x0 + 1.0 or y1 <= y0 + 1.0:
            return "", []
        cropped = plumber_page.crop((x0, y0, x1, y1))
        words = cropped.extract_words(keep_blank_chars=False, use_text_flow=False) or []
    except Exception:
        return "", []

    if not words:
        return "", []

    ordered = sorted(words, key=lambda w: (float(w["top"]), float(w["x0"])))
    lines: list[list[dict]] = []
    for w in ordered:
        txt = str(w.get("text", "")).strip()
        if not txt:
            continue
        cy = (float(w["top"]) + float(w["bottom"])) / 2.0
        if not lines:
            lines.append([w])
            continue
        last_line = lines[-1]
        last_cy = sum((float(x["top"]) + float(x["bottom"])) / 2.0 for x in last_line) / len(last_line)
        line_h = max(6.0, float(last_line[0]["bottom"]) - float(last_line[0]["top"]))
        if abs(cy - last_cy) <= line_h * 0.65:
            last_line.append(w)
        else:
            lines.append([w])

    plain_lines = [
        " ".join(str(x["text"]).strip() for x in sorted(ln, key=lambda x: float(x["x0"])) if str(x["text"]).strip())
        for ln in lines
    ]
    plain_lines = [ln for ln in plain_lines if ln]
    if not plain_lines:
        return "", []

    plain_text = "\n".join(plain_lines)
    runs: list[TextRun] = []
    for idx, ln in enumerate(plain_lines):
        if idx > 0:
            runs.append(TextRun(text="\n", font_size_pt=10.0))
        runs.append(TextRun(text=ln, font_size_pt=10.0))
    return plain_text, runs


def _norm_compact_len(text: str) -> int:
    return len("".join(text.split()))


def _clip_figure_to_card_box(fig: FigureBlock, card_bbox: BBox, page_no: int) -> str | None:
    """If a figure's bbox extends outside its enclosing card box (e.g. merged vertically
    across two stacked cards), crop the PNG proportionally to the card bounds."""
    if not fig.image_path:
        return None
    fbox = fig.bbox
    overflow = (
        fbox.x0 < card_bbox.x0 - 4.0
        or fbox.y0 < card_bbox.y0 - 4.0
        or fbox.x1 > card_bbox.x1 + 4.0
        or fbox.y1 > card_bbox.y1 + 4.0
    )
    if not overflow or fbox.width <= 1.0 or fbox.height <= 1.0:
        return fig.image_path

    src_path = Path(fig.image_path)
    if not src_path.exists():
        return fig.image_path

    ix0 = max(fbox.x0, card_bbox.x0)
    iy0 = max(fbox.y0, card_bbox.y0)
    ix1 = min(fbox.x1, card_bbox.x1)
    iy1 = min(fbox.y1, card_bbox.y1)
    if ix1 - ix0 < 12.0 or iy1 - iy0 < 12.0:
        return fig.image_path

    try:
        from PIL import Image

        with Image.open(src_path) as im:
            iw, ih = im.size
            px0 = max(0, min(iw - 1, int(round((ix0 - fbox.x0) / fbox.width * iw))))
            py0 = max(0, min(ih - 1, int(round((iy0 - fbox.y0) / fbox.height * ih))))
            px1 = max(px0 + 1, min(iw, int(round((ix1 - fbox.x0) / fbox.width * iw))))
            py1 = max(py0 + 1, min(ih, int(round((iy1 - fbox.y0) / fbox.height * ih))))
            cropped = im.crop((px0, py0, px1, py1))
            out_path = src_path.with_name(f"{src_path.stem}_p{page_no}_{py0}_{py1}{src_path.suffix}")
            cropped.save(out_path)
            return str(out_path)
    except Exception:
        return fig.image_path


def _vertical_overlap_ratio(a: BBox, b: BBox) -> float:
    ov = max(0.0, min(a.y1, b.y1) - max(a.y0, b.y0))
    min_h = min(a.height, b.height)
    return ov / min_h if min_h > 0 else 0.0


def _horizontal_overlap_ratio(a: BBox, b: BBox) -> float:
    ov = max(0.0, min(a.x1, b.x1) - max(a.x0, b.x0))
    min_w = min(a.width, b.width)
    return ov / min_w if min_w > 0 else 0.0


def _cluster_card_rows(cards: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    """Group side-by-side filled/bordered card rectangles into horizontal rows."""
    sorted_cards = sorted(cards, key=lambda c: (c["bbox"].y0, c["bbox"].x0))
    rows: list[list[dict[str, Any]]] = []

    for card in sorted_cards:
        cb: BBox = card["bbox"]
        placed = False
        for row in rows:
            ref: BBox = row[0]["bbox"]
            h_ratio = min(cb.height, ref.height) / max(cb.height, ref.height, 1.0)
            if _vertical_overlap_ratio(cb, ref) >= 0.55 and h_ratio >= 0.55:
                # Ensure card does not strongly overlap an existing card in the same row
                if not any(_horizontal_overlap_ratio(cb, existing["bbox"]) > 0.15 for existing in row):
                    row.append(card)
                    placed = True
                    break
        if not placed:
            rows.append([card])

    # Keep only multi-column card rows (>= 2 side-by-side cards)
    multi_rows = [sorted(r, key=lambda c: c["bbox"].x0) for r in rows if len(r) >= 2]
    multi_rows.sort(key=lambda r: r[0]["bbox"].y0)
    return multi_rows


def _rows_share_grid_columns(row_a: list[dict[str, Any]], row_b: list[dict[str, Any]]) -> bool:
    if len(row_a) != len(row_b):
        return False
    gap_y = row_b[0]["bbox"].y0 - max(c["bbox"].y1 for c in row_a)
    if gap_y < -4.0 or gap_y > 42.0:
        return False
    for ca, cb in zip(row_a, row_b):
        ba: BBox = ca["bbox"]
        bb: BBox = cb["bbox"]
        if abs(ba.x0 - bb.x0) > 22.0 or abs(ba.x1 - bb.x1) > 22.0:
            return False
    return True


def _group_card_grid_table_blocks(
    page_no: int,
    blocks: list[DocumentBlock],
    plumber_page: Any,
    excluded_bboxes: list[BBox],
) -> tuple[list[DocumentBlock], list[BBox]]:
    """Cluster borderless side-by-side filled/rounded cards into TableBlocks."""
    cards = detect_filled_card_rects(plumber_page, excluded_bboxes=excluded_bboxes)
    if len(cards) < 2:
        return blocks, excluded_bboxes

    card_rows = _cluster_card_rows(cards)
    if not card_rows:
        return blocks, excluded_bboxes

    # Group vertically adjacent rows sharing identical column boundaries into multi-row tables
    table_groups: list[list[list[dict[str, Any]]]] = []
    for row in card_rows:
        if table_groups and _rows_share_grid_columns(table_groups[-1][-1], row):
            table_groups[-1].append(row)
        else:
            table_groups.append([row])

    consumed_ids: set[str] = set()
    new_tables: list[TableBlock] = []
    new_excluded = list(excluded_bboxes)
    tbl_counter = sum(1 for b in blocks if isinstance(b, TableBlock))

    for grid_rows in table_groups:
        num_rows = len(grid_rows)
        num_cols = len(grid_rows[0])
        cells: list[TableCellIR] = []
        row_consumed: set[str] = set()
        non_empty_cards = 0
        all_boxes: list[BBox] = []

        for r_idx, row in enumerate(grid_rows):
            for c_idx, card in enumerate(row):
                rbox: BBox = card["bbox"]
                all_boxes.append(rbox)
                inner_texts: list[TextBlock] = []
                inner_figs: list[FigureBlock] = []
                for blk in blocks:
                    if blk.id in consumed_ids or blk.id in row_consumed:
                        continue
                    if isinstance(blk, TextBlock) and blk.block_type not in (
                        BlockType.PAGE_HEADER,
                        BlockType.PAGE_FOOTER,
                    ):
                        if rbox.contains(blk.bbox, tol=4.0) or blk.bbox.intersection_ratio(rbox) > 0.6:
                            inner_texts.append(blk)
                    elif isinstance(blk, FigureBlock):
                        if rbox.contains(blk.bbox, tol=6.0) or blk.bbox.intersection_ratio(rbox) > 0.45:
                            inner_figs.append(blk)

                if inner_texts or inner_figs:
                    for ib in inner_texts:
                        row_consumed.add(ib.id)
                    for ifig in inner_figs:
                        row_consumed.add(ifig.id)
                    plain_cell, runs_cell = _merge_text_blocks_for_cell(inner_texts) if inner_texts else ("", [])
                    primary_fig = sorted(inner_figs, key=lambda f: (f.bbox.y0, f.bbox.x0))[0] if inner_figs else None
                else:
                    plain_cell, runs_cell = "", []
                    primary_fig = None

                # Recover short labels/numbers dropped by Docling (e.g. '정답', '24/25', '정확도')
                # directly from pdfplumber words inside the card box when there's no covering figure
                if not inner_figs:
                    fb_plain, fb_runs = _extract_box_text_from_plumber(plumber_page, rbox)
                    if fb_plain and _norm_compact_len(fb_plain) > _norm_compact_len(plain_cell):
                        plain_cell, runs_cell = fb_plain, fb_runs

                if plain_cell or primary_fig:
                    non_empty_cards += 1

                cells.append(
                    TableCellIR(
                        row=r_idx,
                        col=c_idx,
                        text=plain_cell,
                        runs=runs_cell,
                        image_path=primary_fig.image_path if primary_fig else None,
                        image_alt=(primary_fig.alt_text or "Figure") if primary_fig else None,
                        is_header=False,
                        alignment=Alignment.LEFT,
                        fill_hex=card.get("fill_hex"),
                    )
                )

        if non_empty_cards < 2:
            continue

        # Check for bare unboxed left-side label column beside a single-row card grid
        # (e.g., "나의 글로벌 위치" | [글로벌 순위] | [국내 순위])
        pw = float(getattr(plumber_page, "width", 595.0) or 595.0)
        grid_min_x0 = min(b.x0 for b in all_boxes)
        grid_y0 = min(b.y0 for b in all_boxes)
        grid_y1 = max(b.y1 for b in all_boxes)
        grid_box = BBox(x0=grid_min_x0, y0=grid_y0, x1=max(b.x1 for b in all_boxes), y1=grid_y1)
        left_side_texts: list[TextBlock] = []
        if num_rows == 1 and grid_min_x0 >= pw * 0.24:
            for blk in blocks:
                if blk.id in consumed_ids or blk.id in row_consumed:
                    continue
                if isinstance(blk, TextBlock) and blk.block_type not in (
                    BlockType.PAGE_HEADER,
                    BlockType.PAGE_FOOTER,
                ):
                    if blk.bbox.x1 <= grid_min_x0 + 10.0 and _vertical_overlap_ratio(blk.bbox, grid_box) >= 0.45:
                        left_side_texts.append(blk)

        col_widths = [
            round(max(c["bbox"].width for c in (grid_rows[r][ci] for r in range(num_rows))), 2)
            for ci in range(num_cols)
        ]

        if left_side_texts:
            left_plain, left_runs = _merge_text_blocks_for_cell(left_side_texts)
            for lb in left_side_texts:
                row_consumed.add(lb.id)
                all_boxes.append(lb.bbox)
            left_w = round(max(60.0, grid_min_x0 - min(lb.bbox.x0 for lb in left_side_texts) - 8.0), 2)
            # Shift existing card cells right by 1 column and prepend left label cell
            for c in cells:
                c.col += 1
            cells.insert(
                0,
                TableCellIR(
                    row=0,
                    col=0,
                    text=left_plain,
                    runs=left_runs,
                    is_header=False,
                    alignment=Alignment.LEFT,
                ),
            )
            col_widths.insert(0, left_w)
            num_cols += 1

        consumed_ids.update(row_consumed)
        new_excluded.extend(all_boxes)

        tbox = BBox(
            x0=min(b.x0 for b in all_boxes),
            y0=min(b.y0 for b in all_boxes),
            x1=max(b.x1 for b in all_boxes),
            y1=max(b.y1 for b in all_boxes),
        )

        new_tables.append(
            TableBlock(
                id=f"p{page_no}_cardtbl_{tbl_counter}",
                page_no=page_no,
                bbox=tbox,
                num_rows=num_rows,
                num_cols=num_cols,
                col_widths_pt=col_widths,
                cells=cells,
                style_hint="borderless",
                source="hybrid",
            )
        )
        tbl_counter += 1

    if not new_tables:
        return blocks, excluded_bboxes

    remaining = [b for b in blocks if b.id not in consumed_ids]
    remaining.extend(new_tables)
    return remaining, new_excluded


def _group_callout_blocks(
    page_no: int,
    blocks: list[DocumentBlock],
    plumber_page: Any,
    excluded_bboxes: list[BBox],
) -> list[DocumentBlock]:
    """Wrap TextBlocks falling inside colored/bordered callout rectangles into CalloutBoxBlock."""
    rects = detect_callout_rects(plumber_page, excluded_bboxes=excluded_bboxes)
    if not rects:
        return blocks

    consumed_ids: set[str] = set()
    callout_blocks: list[CalloutBoxBlock] = []

    for r_idx, rect_info in enumerate(rects):
        rbox: BBox = rect_info["bbox"]
        inner: list[TextBlock] = []
        for blk in blocks:
            if blk.id in consumed_ids:
                continue
            if isinstance(blk, TextBlock) and blk.block_type not in (
                BlockType.PAGE_HEADER,
                BlockType.PAGE_FOOTER,
            ):
                if rbox.contains(blk.bbox, tol=5.0) or blk.bbox.intersection_ratio(rbox) > 0.75:
                    inner.append(blk)

        if inner:
            inner.sort(key=lambda b: (b.bbox.y0, b.bbox.x0))
            for ib in inner:
                consumed_ids.add(ib.id)
            title = inner[0].plain_text if inner[0].block_type == BlockType.HEADING else None
            callout_blocks.append(
                CalloutBoxBlock(
                    id=f"p{page_no}_callout_{r_idx}",
                    page_no=page_no,
                    bbox=rbox,
                    title=title,
                    blocks=inner,
                    fill_hex=rect_info["fill_hex"],
                    border_hex=rect_info["border_hex"],
                    border_width_pt=rect_info["border_width_pt"],
                    accent_left_only=rect_info["accent_left_only"],
                    source=inner[0].source,
                )
            )

    remaining = [b for b in blocks if b.id not in consumed_ids]
    remaining.extend(callout_blocks)
    return remaining


def _is_small_icon_figure(blk: DocumentBlock) -> bool:
    if not isinstance(blk, FigureBlock):
        return False
    if blk.alt_text == "Icon":
        return True
    w, h = blk.bbox.width, blk.bbox.height
    if max(w, h) > 64.0 or min(w, h) < 12.0:
        return False
    ratio = w / max(1.0, h)
    return 0.60 <= ratio <= 1.65


def _merge_text_blocks_for_cell(items: list[TextBlock]) -> tuple[str, list[TextRun]]:
    items_sorted = sorted(items, key=lambda b: (b.bbox.y0, b.bbox.x0))
    runs: list[TextRun] = []
    plain_parts: list[str] = []

    for idx, tb in enumerate(items_sorted):
        part_plain = tb.plain_text.strip()
        if not part_plain:
            continue
        if plain_parts:
            runs.append(TextRun(text="\n", font_size_pt=10.0))
        plain_parts.append(part_plain)

        is_heading_like = tb.block_type in (BlockType.TITLE, BlockType.HEADING)
        if tb.runs:
            for r in tb.runs:
                if not r.text:
                    continue
                if is_heading_like and not r.bold:
                    runs.append(r.model_copy(update={"bold": True}))
                else:
                    runs.append(r)
        else:
            runs.append(TextRun(text=part_plain, font_size_pt=10.0, bold=is_heading_like))

    return "\n".join(plain_parts), runs


def _row_max_font_size(tlist: list[TextBlock]) -> float:
    sizes = [r.font_size_pt for tb in tlist for r in tb.runs if r.text.strip()]
    return max(sizes) if sizes else 10.0


def _is_header_row_before_items(
    grp: list[tuple[FigureBlock, list[TextBlock]]],
) -> bool:
    """Detect whether the first icon-text row is a document title/header above item cards."""
    if len(grp) < 3:
        return False

    first_ic, first_texts = grp[0]
    rest = grp[1:]

    if any(tb.block_type == BlockType.TITLE for tb in first_texts):
        return True

    first_max_fs = _row_max_font_size(first_texts)
    rest_max_fs = median(_row_max_font_size(tlist) for _, tlist in rest)
    if rest_max_fs > 0 and first_max_fs >= rest_max_fs * 1.22:
        return True

    rest_x0_med = median(ic.bbox.x0 for ic, _ in rest)
    if rest_x0_med - first_ic.bbox.x0 >= 6.0:
        return True

    if len(rest) >= 2:
        first_bot = max([first_ic.bbox.y1] + [t.bbox.y1 for t in first_texts])
        second_top = min([rest[0][0].bbox.y0] + [t.bbox.y0 for t in rest[0][1]])
        first_gap = second_top - first_bot
        rest_gaps = [
            min([nxt[0].bbox.y0] + [t.bbox.y0 for t in nxt[1]])
            - max([prv[0].bbox.y1] + [t.bbox.y1 for t in prv[1]])
            for prv, nxt in zip(rest, rest[1:])
        ]
        rest_gap_med = median(rest_gaps) if rest_gaps else 0.0
        if rest_gap_med > 2.0 and first_gap >= rest_gap_med * 1.5 and first_gap >= 12.0:
            return True

    return False


def _group_icon_text_table_blocks(
    page_no: int,
    blocks: list[DocumentBlock],
) -> list[DocumentBlock]:
    """Group vertically stacked icon-left + text-right rows into a 2-column TableBlock."""
    icon_blocks = [b for b in blocks if _is_small_icon_figure(b)]
    if len(icon_blocks) < 2:
        return blocks

    # Find dominant left-aligned icon column
    x0_med = median(b.bbox.x0 for b in icon_blocks)
    col_icons = sorted(
        [b for b in icon_blocks if abs(b.bbox.x0 - x0_med) <= 24.0],
        key=lambda b: (b.bbox.y0, b.bbox.x0),
    )
    if len(col_icons) < 2:
        return blocks

    # Keep only vertically distinct icons (ignore horizontally adjacent icons)
    distinct_icons: list[FigureBlock] = []
    for ic in col_icons:
        if distinct_icons and ic.bbox.y0 < distinct_icons[-1].bbox.y1 - 4.0:
            continue
        distinct_icons.append(ic)  # type: ignore[arg-type]
    if len(distinct_icons) < 2:
        return blocks

    pairable_text_types = (
        BlockType.TITLE,
        BlockType.HEADING,
        BlockType.PARAGRAPH,
        BlockType.LIST_ITEM,
    )
    text_blocks = [
        b for b in blocks
        if isinstance(b, TextBlock) and b.block_type in pairable_text_types
    ]

    # Pair each icon with right-side TextBlocks in its vertical row band
    raw_rows: list[tuple[FigureBlock, list[TextBlock]]] = []
    for i, ic in enumerate(distinct_icons):
        if i == 0:
            row_top = ic.bbox.y0 - 20.0
        else:
            row_top = (distinct_icons[i - 1].bbox.center_y + ic.bbox.center_y) / 2.0

        if i == len(distinct_icons) - 1:
            row_bot = ic.bbox.y1 + 48.0
        else:
            row_bot = (ic.bbox.center_y + distinct_icons[i + 1].bbox.center_y) / 2.0

        gap_limit = max(72.0, ic.bbox.width * 2.2)
        matched: list[TextBlock] = []
        for tb in text_blocks:
            if tb.bbox.x0 < ic.bbox.x1 - 4.0:
                continue
            if tb.bbox.x0 - ic.bbox.x1 > gap_limit:
                continue
            if not (row_top <= tb.bbox.center_y < row_bot):
                continue
            if i == len(distinct_icons) - 1 and tb.bbox.y0 > ic.bbox.y1 + 20.0:
                continue
            matched.append(tb)

        if matched:
            raw_rows.append((ic, matched))

    if len(raw_rows) < 2:
        return blocks

    # Split runs when a wide/left-side non-icon block sits between consecutive rows
    groups: list[list[tuple[FigureBlock, list[TextBlock]]]] = [[raw_rows[0]]]
    used_ids: set[str] = {raw_rows[0][0].id} | {t.id for t in raw_rows[0][1]}
    for prev_row, cur_row in zip(raw_rows, raw_rows[1:]):
        prev_y = max([prev_row[0].bbox.y1] + [t.bbox.y1 for t in prev_row[1]])
        cur_y = min([cur_row[0].bbox.y0] + [t.bbox.y0 for t in cur_row[1]])
        has_interrupt = any(
            b.id not in used_ids
            and not isinstance(b, FigureBlock)
            and prev_y - 2.0 <= b.bbox.center_y <= cur_y + 2.0
            and b.bbox.x0 < min(prev_row[0].bbox.x0, cur_row[0].bbox.x0) + 10.0
            and not (isinstance(b, TextBlock) and b.block_type in (BlockType.PAGE_HEADER, BlockType.PAGE_FOOTER))
            for b in blocks
        )
        if has_interrupt:
            groups.append([cur_row])
        else:
            groups[-1].append(cur_row)
        used_ids.add(cur_row[0].id)
        for t in cur_row[1]:
            used_ids.add(t.id)

    consumed_ids: set[str] = set()
    new_tables: list[TableBlock] = []
    tbl_counter = sum(1 for b in blocks if isinstance(b, TableBlock))

    for grp in groups:
        if len(grp) < 2:
            continue
        # Keep document title/header row outside the card table
        if _is_header_row_before_items(grp):
            _hdr_ic, hdr_texts = grp[0]
            hdr_texts_sorted = sorted(hdr_texts, key=lambda b: (b.bbox.y0, b.bbox.x0))
            if hdr_texts_sorted and hdr_texts_sorted[0].block_type == BlockType.PARAGRAPH:
                lead = hdr_texts_sorted[0]
                if _row_max_font_size([lead]) >= 1.22 * median(
                    _row_max_font_size(tl) for _, tl in grp[1:]
                ):
                    lead.block_type = BlockType.TITLE
            grp = grp[1:]
        if len(grp) < 2:
            continue
        cells: list[TableCellIR] = []
        all_boxes: list[BBox] = []
        for r_idx, (ic, tlist) in enumerate(grp):
            consumed_ids.add(ic.id)
            all_boxes.append(ic.bbox)
            for t in tlist:
                consumed_ids.add(t.id)
                all_boxes.append(t.bbox)

            plain_cell, runs_cell = _merge_text_blocks_for_cell(tlist)
            cells.append(
                TableCellIR(
                    row=r_idx,
                    col=0,
                    text="",
                    image_path=ic.image_path,
                    image_alt=ic.alt_text or "Icon",
                    is_header=(r_idx == 0),
                    alignment=Alignment.CENTER,
                )
            )
            cells.append(
                TableCellIR(
                    row=r_idx,
                    col=1,
                    text=plain_cell,
                    runs=runs_cell,
                    is_header=(r_idx == 0),
                    alignment=Alignment.LEFT,
                )
            )

        tbox = BBox(
            x0=min(b.x0 for b in all_boxes),
            y0=min(b.y0 for b in all_boxes),
            x1=max(b.x1 for b in all_boxes),
            y1=max(b.y1 for b in all_boxes),
        )
        icon_col_w = round(max(36.0, max(ic.bbox.width for ic, _ in grp) + 16.0), 2)
        text_col_w = round(max(80.0, tbox.width - icon_col_w), 2)
        new_tables.append(
            TableBlock(
                id=f"p{page_no}_tbl_{tbl_counter}",
                page_no=page_no,
                bbox=tbox,
                num_rows=len(grp),
                num_cols=2,
                col_widths_pt=[icon_col_w, text_col_w],
                cells=cells,
                style_hint="grid",
                source="hybrid",
            )
        )
        tbl_counter += 1

    if not new_tables:
        return blocks
    remaining = [b for b in blocks if b.id not in consumed_ids]
    remaining.extend(new_tables)
    return remaining


def _group_single_card_with_side_blocks(
    page_no: int,
    blocks: list[DocumentBlock],
    plumber_page: Any,
    excluded_bboxes: list[BBox],
) -> tuple[list[DocumentBlock], list[BBox]]:
    """Detect asymmetric rows where bare text sits beside a bordered/filled card (e.g. section header | card),
    or a card contains a side-by-side Figure + Text layout."""
    cards = detect_filled_card_rects(plumber_page, excluded_bboxes=excluded_bboxes)
    if not cards:
        return blocks, excluded_bboxes

    pw = float(getattr(plumber_page, "width", 595.0) or 595.0)
    consumed_ids: set[str] = set()
    new_tables: list[TableBlock] = []
    new_excluded = list(excluded_bboxes)
    tbl_counter = sum(1 for b in blocks if isinstance(b, TableBlock))

    # Process cards top-to-bottom
    cards_sorted = sorted(cards, key=lambda c: (c["bbox"].y0, c["bbox"].x0))

    for card in cards_sorted:
        rbox: BBox = card["bbox"]
        # Skip if this card was already excluded by multi-card grid grouping
        if any(rbox.intersection_ratio(ex) > 0.5 or ex.intersection_ratio(rbox) > 0.5 for ex in new_excluded):
            continue

        # Collect TextBlocks and FigureBlocks inside this card
        inner_texts: list[TextBlock] = []
        inner_figs: list[FigureBlock] = []
        for blk in blocks:
            if blk.id in consumed_ids:
                continue
            if isinstance(blk, TextBlock) and blk.block_type not in (
                BlockType.PAGE_HEADER,
                BlockType.PAGE_FOOTER,
            ):
                if rbox.contains(blk.bbox, tol=4.0) or blk.bbox.intersection_ratio(rbox) > 0.6:
                    inner_texts.append(blk)
            elif isinstance(blk, FigureBlock):
                if rbox.contains(blk.bbox, tol=8.0) or blk.bbox.intersection_ratio(rbox) > 0.45:
                    inner_figs.append(blk)

        if not inner_texts and not inner_figs:
            continue

        # Check for bare unboxed TextBlocks sitting to the LEFT of a right-side card
        left_side_texts: list[TextBlock] = []
        if rbox.x0 >= pw * 0.24:
            for blk in blocks:
                if blk.id in consumed_ids:
                    continue
                if isinstance(blk, TextBlock) and blk.block_type not in (
                    BlockType.PAGE_HEADER,
                    BlockType.PAGE_FOOTER,
                ):
                    if blk.bbox.x1 <= rbox.x0 + 10.0 and _vertical_overlap_ratio(blk.bbox, rbox) >= 0.45:
                        left_side_texts.append(blk)

        # Case A: Bare left text + Right card (possibly with Figure inside card)
        # Render as 2-col or 3-col table depending on whether a Figure sits left of text inside the card
        if left_side_texts:
            left_plain, left_runs = _merge_text_blocks_for_cell(left_side_texts)
            right_plain, right_runs = _merge_text_blocks_for_cell(inner_texts) if inner_texts else ("", [])
            primary_fig = (
                max(inner_figs, key=lambda f: f.bbox.intersection_area(rbox))
                if inner_figs
                else None
            )
            primary_fig_path = (
                _clip_figure_to_card_box(primary_fig, rbox, page_no)
                if primary_fig is not None
                else None
            )
            fig_is_left_of_text = bool(
                primary_fig is not None
                and inner_texts
                and primary_fig.bbox.x1 <= min(t.bbox.x0 for t in inner_texts) + 16.0
            )

            all_boxes = [rbox] + [b.bbox for b in left_side_texts]
            tbox = BBox(
                x0=min(b.x0 for b in all_boxes),
                y0=min(b.y0 for b in all_boxes),
                x1=max(b.x1 for b in all_boxes),
                y1=max(b.y1 for b in all_boxes),
            )
            left_w = round(max(60.0, rbox.x0 - tbox.x0 - 8.0), 2)
            card_fill = card.get("fill_hex")

            if fig_is_left_of_text and primary_fig is not None:
                fig_w = round(max(50.0, primary_fig.bbox.width + 12.0), 2)
                txt_w = round(max(80.0, rbox.width - fig_w), 2)
                cells = [
                    TableCellIR(
                        row=0,
                        col=0,
                        text=left_plain,
                        runs=left_runs,
                        is_header=False,
                        alignment=Alignment.LEFT,
                    ),
                    TableCellIR(
                        row=0,
                        col=1,
                        text="",
                        image_path=primary_fig_path,
                        image_alt=primary_fig.alt_text or "Figure",
                        is_header=False,
                        alignment=Alignment.CENTER,
                        fill_hex=card_fill,
                    ),
                    TableCellIR(
                        row=0,
                        col=2,
                        text=right_plain,
                        runs=right_runs,
                        is_header=False,
                        alignment=Alignment.LEFT,
                        fill_hex=card_fill,
                    ),
                ]
                col_widths = [left_w, fig_w, txt_w]
                num_cols = 3
            else:
                card_w = round(max(80.0, rbox.width), 2)
                cells = [
                    TableCellIR(
                        row=0,
                        col=0,
                        text=left_plain,
                        runs=left_runs,
                        is_header=False,
                        alignment=Alignment.LEFT,
                    ),
                    TableCellIR(
                        row=0,
                        col=1,
                        text=right_plain,
                        runs=right_runs,
                        image_path=primary_fig_path,
                        image_alt=(primary_fig.alt_text or "Figure") if primary_fig else None,
                        is_header=False,
                        alignment=Alignment.LEFT,
                        fill_hex=card_fill,
                    ),
                ]
                col_widths = [left_w, card_w]
                num_cols = 2

            for b in left_side_texts:
                consumed_ids.add(b.id)
            for b in inner_texts:
                consumed_ids.add(b.id)
            for f in inner_figs:
                consumed_ids.add(f.id)
            new_excluded.append(rbox)

            new_tables.append(
                TableBlock(
                    id=f"p{page_no}_asytbl_{tbl_counter}",
                    page_no=page_no,
                    bbox=tbox,
                    num_rows=1,
                    num_cols=num_cols,
                    col_widths_pt=col_widths,
                    cells=cells,
                    style_hint="borderless",
                    source="hybrid",
                )
            )
            tbl_counter += 1
            continue

        # Case B: Standalone card with Figure on the left and Text on the right (no left bare text)
        if inner_figs and inner_texts:
            primary_fig = max(inner_figs, key=lambda f: f.bbox.intersection_area(rbox))
            min_tx0 = min(t.bbox.x0 for t in inner_texts)
            if primary_fig.bbox.x1 <= min_tx0 + 16.0:
                primary_fig_path = _clip_figure_to_card_box(primary_fig, rbox, page_no)
                right_plain, right_runs = _merge_text_blocks_for_cell(inner_texts)
                card_fill = card.get("fill_hex")
                fig_w = round(max(50.0, primary_fig.bbox.width + 12.0), 2)
                txt_w = round(max(80.0, rbox.width - fig_w), 2)
                cells = [
                    TableCellIR(
                        row=0,
                        col=0,
                        text="",
                        image_path=primary_fig_path,
                        image_alt=primary_fig.alt_text or "Figure",
                        is_header=False,
                        alignment=Alignment.CENTER,
                        fill_hex=card_fill,
                    ),
                    TableCellIR(
                        row=0,
                        col=1,
                        text=right_plain,
                        runs=right_runs,
                        is_header=False,
                        alignment=Alignment.LEFT,
                        fill_hex=card_fill,
                    ),
                ]
                for b in inner_texts:
                    consumed_ids.add(b.id)
                for f in inner_figs:
                    consumed_ids.add(f.id)
                new_excluded.append(rbox)

                new_tables.append(
                    TableBlock(
                        id=f"p{page_no}_figcard_{tbl_counter}",
                        page_no=page_no,
                        bbox=rbox,
                        num_rows=1,
                        num_cols=2,
                        col_widths_pt=[fig_w, txt_w],
                        cells=cells,
                        style_hint="borderless",
                        source="hybrid",
                    )
                )
                tbl_counter += 1

    if not new_tables:
        return blocks, excluded_bboxes

    remaining = [b for b in blocks if b.id not in consumed_ids]
    remaining.extend(new_tables)
    return remaining, new_excluded


def _cluster_blocks_into_x_columns(items: list[DocumentBlock]) -> list[list[DocumentBlock]]:
    """Partition blocks in a horizontal band into non-overlapping left-to-right X-columns."""
    sorted_items = sorted(items, key=lambda b: (b.bbox.x0, b.bbox.y0))
    cols: list[tuple[float, float, list[DocumentBlock]]] = []
    for blk in sorted_items:
        bx0, bx1 = blk.bbox.x0, blk.bbox.x1
        # Find an existing column whose X-range overlaps (or is within 6pt)
        matched_idx: int | None = None
        for idx, (cx0, cx1, _citems) in enumerate(cols):
            if bx0 <= cx1 + 6.0 and bx1 >= cx0 - 6.0:
                matched_idx = idx
                break
        if matched_idx is None:
            cols.append((bx0, bx1, [blk]))
        else:
            cx0, cx1, citems = cols[matched_idx]
            citems.append(blk)
            cols[matched_idx] = (min(cx0, bx0), max(cx1, bx1), citems)

    # Merge any columns that became overlapping after expansion
    merged = True
    while merged:
        merged = False
        cols.sort(key=lambda c: c[0])
        for i in range(len(cols) - 1):
            ax0, ax1, aitems = cols[i]
            bx0, bx1, bitems = cols[i + 1]
            if bx0 <= ax1 + 6.0:
                cols[i] = (min(ax0, bx0), max(ax1, bx1), aitems + bitems)
                cols.pop(i + 1)
                merged = True
                break

    return [c[2] for c in cols]


def _group_side_by_side_figure_text_tables(
    page_no: int,
    blocks: list[DocumentBlock],
    page_width: float,
) -> list[DocumentBlock]:
    """Detect borderless row/column zones containing a Figure alongside TextBlocks
    (e.g., report cards with gauge/portrait on the left and explanation on the right,
    or section heading on the left + figure + explanation on the right)."""
    if page_width <= 0:
        return blocks

    eligible_figs = [
        b for b in blocks
        if isinstance(b, FigureBlock)
        and 24.0 <= b.bbox.width <= page_width * 0.52
        and 24.0 <= b.bbox.height <= 300.0
    ]
    if not eligible_figs:
        return blocks

    text_pool = [
        b for b in blocks
        if isinstance(b, TextBlock)
        and b.block_type not in (BlockType.PAGE_HEADER, BlockType.PAGE_FOOTER, BlockType.CAPTION)
        and b.bbox.width <= page_width * 0.65
    ]

    consumed_ids: set[str] = set()
    new_tables: list[TableBlock] = []
    tbl_counter = sum(1 for b in blocks if isinstance(b, TableBlock))

    for fig in sorted(eligible_figs, key=lambda f: (f.bbox.y0, f.bbox.x0)):
        if fig.id in consumed_ids:
            continue

        # Collect TextBlocks sitting horizontally beside the figure (same vertical band)
        # Allow a generous vertical tolerance if text extends slightly above/below a centered gauge/portrait
        band_y0 = fig.bbox.y0 - 45.0
        band_y1 = fig.bbox.y1 + 45.0

        row_items: list[DocumentBlock] = [fig]
        for tb in text_pool:
            if tb.id in consumed_ids:
                continue
            # Must not strongly overlap the figure horizontally
            if _horizontal_overlap_ratio(tb.bbox, fig.bbox) > 0.20:
                continue
            # Must overlap vertically with the figure or its expanded band
            v_ov = min(tb.bbox.y1, band_y1) - max(tb.bbox.y0, band_y0)
            if v_ov <= 0:
                continue
            direct_ov = min(tb.bbox.y1, fig.bbox.y1) - max(tb.bbox.y0, fig.bbox.y0)
            if direct_ov >= 8.0 or (tb.bbox.center_y >= band_y0 and tb.bbox.center_y <= band_y1):
                # Only pull in blocks that are genuinely aligned in the same row band
                if tb.bbox.y0 >= band_y0 - 20.0 and tb.bbox.y1 <= band_y1 + 35.0:
                    row_items.append(tb)

        if len(row_items) < 2:
            continue

        # Reject if any existing TableBlock sits between/across this band
        tbox_candidate = BBox(
            x0=min(b.bbox.x0 for b in row_items),
            y0=min(b.bbox.y0 for b in row_items),
            x1=max(b.bbox.x1 for b in row_items),
            y1=max(b.bbox.y1 for b in row_items),
        )
        if any(
            isinstance(b, TableBlock) and b.bbox.intersection_ratio(tbox_candidate) > 0.15
            for b in blocks
        ):
            continue

        cols = _cluster_blocks_into_x_columns(row_items)
        if len(cols) < 2:
            continue

        # Ensure at least one column is pure TextBlock(s) and one column holds our FigureBlock
        has_fig_col = any(any(isinstance(x, FigureBlock) for x in col) for col in cols)
        has_txt_col = any(all(isinstance(x, TextBlock) for x in col) for col in cols)
        if not (has_fig_col and has_txt_col):
            continue

        cells: list[TableCellIR] = []
        col_widths: list[float] = []
        for ci, col_items in enumerate(cols):
            cx0 = min(b.bbox.x0 for b in col_items)
            cx1 = max(b.bbox.x1 for b in col_items)
            col_widths.append(round(max(40.0, cx1 - cx0 + 12.0), 2))

            col_texts = [x for x in col_items if isinstance(x, TextBlock)]
            col_figs = [x for x in col_items if isinstance(x, FigureBlock)]
            plain_cell, runs_cell = _merge_text_blocks_for_cell(col_texts) if col_texts else ("", [])
            primary_fig = sorted(col_figs, key=lambda f: (f.bbox.y0, f.bbox.x0))[0] if col_figs else None

            cells.append(
                TableCellIR(
                    row=0,
                    col=ci,
                    text=plain_cell,
                    runs=runs_cell,
                    image_path=primary_fig.image_path if primary_fig else None,
                    image_alt=(primary_fig.alt_text or "Figure") if primary_fig else None,
                    is_header=False,
                    alignment=Alignment.CENTER if (primary_fig and not plain_cell) else Alignment.LEFT,
                )
            )
            for item in col_items:
                consumed_ids.add(item.id)

        new_tables.append(
            TableBlock(
                id=f"p{page_no}_zonetbl_{tbl_counter}",
                page_no=page_no,
                bbox=tbox_candidate,
                num_rows=1,
                num_cols=len(cols),
                col_widths_pt=col_widths,
                cells=cells,
                style_hint="borderless",
                source="hybrid",
            )
        )
        tbl_counter += 1

    if not new_tables:
        return blocks

    remaining = [b for b in blocks if b.id not in consumed_ids]
    remaining.extend(new_tables)
    return remaining


def finalize_page_ir(
    page_no: int,
    width_pt: float,
    height_pt: float,
    margins: MarginBox,
    blocks: list[DocumentBlock],
    plumber_page: Any,
    excluded_callout_bboxes: list[BBox],
    is_scanned: bool = False,
    has_broken_unicode: bool = False,
    force_single_column: bool = False,
) -> PageIR:
    """Group callouts, card-grid tables, asymmetric card rows, figure-text zone tables, icon-text card tables, separate marginalia, and plan layout bands."""
    # Only exclude real TableBlocks (NOT FigureBlocks!) when detecting cards,
    # otherwise cards containing a gauge/portrait/icon figure are rejected before grouping.
    table_only_bboxes = [b.bbox for b in blocks if isinstance(b, TableBlock)]
    grouped, excluded_after_cards = _group_card_grid_table_blocks(
        page_no, blocks, plumber_page, table_only_bboxes
    )
    grouped, excluded_after_asym = _group_single_card_with_side_blocks(
        page_no, grouped, plumber_page, excluded_after_cards
    )
    # Fallback: detect borderless side-by-side Figure + Text row/column zones even when no PDF card border/fill exists
    grouped = _group_side_by_side_figure_text_tables(page_no, grouped, width_pt)
    # Merge newly claimed card bboxes into excluded_callout_bboxes so callouts don't re-wrap them
    callout_excluded = list(excluded_callout_bboxes) + [
        b.bbox for b in grouped if isinstance(b, TableBlock)
    ]
    grouped = _group_callout_blocks(page_no, grouped, plumber_page, callout_excluded)
    grouped = _group_icon_text_table_blocks(page_no, grouped)
    bands, headers, footers, footnotes = plan_page_bands(
        grouped,
        page_width=width_pt,
        margins=margins,
        force_single_column=force_single_column,
    )
    return PageIR(
        page_no=page_no,
        width_pt=round(width_pt, 2),
        height_pt=round(height_pt, 2),
        margins=margins,
        is_scanned=is_scanned,
        has_broken_unicode=has_broken_unicode,
        bands=bands,
        headers=headers,
        footers=footers,
        footnotes=footnotes,
    )
