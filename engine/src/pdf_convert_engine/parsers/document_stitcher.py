"""Stage 2 whole-document stitching pass.

Inspects all pages of a DocumentIR as one continuous stream so cross-page
card grids and repeated section layouts (e.g., [Label | Figure | Text]
followed on the next page by [Figure | Text]) are harmonized into a single
consistent multi-row TableBlock with uniform column widths.
"""

from __future__ import annotations

from pdf_convert_engine.ir.schema import (
    Alignment,
    DocumentBlock,
    DocumentIR,
    TableBlock,
    TableCellIR,
)


def _table_card_signature(tbl: TableBlock) -> dict[str, object]:
    """Summarize a borderless card table's visual/structural signature for cross-page matching."""
    fills = {
        (c.fill_hex or "").strip().lstrip("#").upper()
        for c in tbl.cells
        if c.fill_hex
    }
    has_img = any(bool(c.image_path) for c in tbl.cells)
    right_fill = None
    for c in reversed(tbl.cells):
        if c.row == 0 and c.fill_hex:
            right_fill = c.fill_hex.strip().lstrip("#").upper()
            break
    return {
        "fills": fills,
        "right_fill": right_fill,
        "has_img": has_img,
        "num_cols": tbl.num_cols,
        "bbox": tbl.bbox,
    }


def _can_stitch_card_tables(anchor: TableBlock, nxt: TableBlock) -> bool:
    """Determine whether `nxt` is a continuation row of the `anchor` borderless card section."""
    if anchor.style_hint != "borderless" or nxt.style_hint != "borderless":
        return False

    a_sig = _table_card_signature(anchor)
    n_sig = _table_card_signature(nxt)

    # Case 1: Same column count (2->2, 3->3, etc.)
    same_cols = anchor.num_cols == nxt.num_cols
    # Case 2: 3-col [label | fig | text] followed by 2-col [fig | text]
    promote_2_to_3 = (
        anchor.num_cols == 3
        and nxt.num_cols == 2
        and bool(a_sig["has_img"])
        and bool(n_sig["has_img"])
    )
    if not (same_cols or promote_2_to_3):
        return False

    # Check matching right-side fill color when both have fills
    a_fill = a_sig["right_fill"]
    n_fill = n_sig["right_fill"]
    if a_fill and n_fill and a_fill != n_fill:
        return False

    # If neither has a fill color, require matching figure-table pattern on both
    if not a_fill and not n_fill:
        if not (a_sig["has_img"] and n_sig["has_img"]):
            return False

    # Require similar horizontal right edge (within 36pt) so unrelated tables aren't merged
    if abs(anchor.bbox.x1 - nxt.bbox.x1) > 36.0:
        return False

    # If same column count and cross-page, also check left edge compatibility for multi-card grids
    if same_cols and not promote_2_to_3 and abs(anchor.bbox.x0 - nxt.bbox.x0) > 48.0:
        return False

    return True


def _append_table_rows(anchor: TableBlock, nxt: TableBlock) -> None:
    """Merge rows from `nxt` onto `anchor`, promoting 2-col [fig | text] into 3-col [blank | fig | text] if needed."""
    row_offset = anchor.num_rows
    promote_2_to_3 = anchor.num_cols == 3 and nxt.num_cols == 2

    if promote_2_to_3:
        for r in range(nxt.num_rows):
            anchor.cells.append(
                TableCellIR(
                    row=row_offset + r,
                    col=0,
                    text="",
                    is_header=False,
                    alignment=Alignment.LEFT,
                )
            )
        for c in nxt.cells:
            anchor.cells.append(
                c.model_copy(
                    update={
                        "row": row_offset + c.row,
                        "col": c.col + 1,
                    }
                )
            )
    else:
        for c in nxt.cells:
            anchor.cells.append(c.model_copy(update={"row": row_offset + c.row}))

    anchor.num_rows += nxt.num_rows


def stitch_document_ir(ir: DocumentIR) -> DocumentIR:
    """Run Stage 2 cross-page stitching across all pages of `ir`.

    Collects blocks in global reading order across page boundaries, merges consecutive
    compatible borderless card tables (even when separated by a page break), and removes
    the absorbed trailing tables from their original bands.
    """
    if len(ir.pages) == 0:
        return ir

    # Build a flat list of (band_blocks_list, index_in_list) references in document reading order
    refs: list[tuple[list[DocumentBlock], int]] = []
    for page in ir.pages:
        for band in page.bands:
            target_list = band.blocks if band.columns == 1 else band.left_column_blocks
            for idx in range(len(target_list)):
                refs.append((target_list, idx))

    if len(refs) < 2:
        return ir

    # Track which (list_id, idx) entries should be dropped after merging into an earlier TableBlock
    drop_keys: set[tuple[int, int]] = set()
    active_anchor: TableBlock | None = None

    for target_list, idx in refs:
        blk = target_list[idx]
        if isinstance(blk, TableBlock):
            if active_anchor is not None and _can_stitch_card_tables(active_anchor, blk):
                _append_table_rows(active_anchor, blk)
                drop_keys.add((id(target_list), idx))
            else:
                active_anchor = blk if blk.style_hint == "borderless" else None
        else:
            # Any non-table block (heading, paragraph, standalone figure) ends the current card table run
            active_anchor = None

    if not drop_keys:
        return ir

    # Remove absorbed table entries in-place
    for page in ir.pages:
        for band in page.bands:
            if band.columns == 1 and band.blocks:
                lid = id(band.blocks)
                band.blocks = [b for i, b in enumerate(band.blocks) if (lid, i) not in drop_keys]
            elif band.left_column_blocks:
                lid = id(band.left_column_blocks)
                band.left_column_blocks = [
                    b for i, b in enumerate(band.left_column_blocks) if (lid, i) not in drop_keys
                ]

    return ir
