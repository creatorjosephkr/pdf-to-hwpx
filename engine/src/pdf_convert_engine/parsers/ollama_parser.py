"""Local Ollama Vision LLM PDF-to-Markdown/HTML converter.

Cross-platform (macOS & Windows), 100% free & offline private conversion via
Ollama's local REST API (`http://localhost:11434/api/chat`).
Reuses the Gemini layout prompt, figure cropper, and HTML table normalizer.
"""

from __future__ import annotations

import base64
import io
import logging
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import httpx
import pdfplumber

from pdf_convert_engine.ir.schema import (
    BBox,
    DocumentIR,
    LayoutBand,
    MarginBox,
    PageIR,
    PreflightReport,
)
from pdf_convert_engine.parsers.cropper import PDFIUM_LOCK, PageCropper
from pdf_convert_engine.parsers.gemini_parser import (
    _clean_gemini_markdown,
    _crop_candidate_figures_for_page,
)

logger = logging.getLogger(__name__)

DEFAULT_OLLAMA_URL = "http://localhost:11434"
DEFAULT_OLLAMA_MODEL = "gemma4:e4b"

_OLLAMA_SYSTEM_INSTRUCTION = """You convert a single PDF page image into clean Markdown and flat HTML tables for Hancom HWPX.

STRICT RULES:
1. Transcribe ALL visible text verbatim (Korean, English, numbers, symbols). Keep circled symbols (⓪①②③④⑤⑥⑦⑧⑨, ⓃⓎ, ○●).
2. For each table in the page:
   - ALWAYS start with `<table style="width: 100%; border-collapse: collapse">`.
   - Count columns carefully! Every `<tr>` MUST have the EXACT same total column count (counting `colspan`/`rowspan`).
   - NEVER drop a cell, NEVER merge two rows together, and NEVER shift a label/value to the row above or below.
   - Example 4-column form row:
     `<tr><td style="border:1px solid #333; background-color:#f1f5f9">훈련기관 유형</td><td style="border:1px solid #333">지정직업 훈련시설</td><td style="border:1px solid #333; background-color:#f1f5f9">팩스번호</td><td style="border:1px solid #333">054-274-8117</td></tr>`
   - Include a `<colgroup>` whose `<col style="width: XX%" />` widths sum to EXACTLY 100% matching the PDF column proportions.
   - ALWAYS close EVERY table with `</tbody></table>` BEFORE writing any heading, paragraph, or next table.
   - NEVER nest a `<table>` inside a `<td>` or `<th>`.
   - Use simple borders (`border: 1px solid #333`) and exact `background-color` hex when cells are shaded.
3. Use Markdown `##` / `###` for section titles outside tables, `- ` for bullet lists.
4. Ignore tiny running header/footer page numbers or faint background watermarks (e.g., 고용노동부).
5. Embed provided cropped image paths (`./assets/...`) only if they clearly match a photo, chart, or logo on the page.
6. Output ONLY the converted Markdown/HTML. No ```code fences, no explanations."""

_OPEN_TABLE_RE = re.compile(r"<table\b[^>]*>", re.IGNORECASE)
_CLOSE_TABLE_RE = re.compile(r"</table\s*>", re.IGNORECASE)
_COLGROUP_RE = re.compile(r"<colgroup\b[\s\S]*?</colgroup>", re.IGNORECASE)
_COL_WIDTH_RE = re.compile(r"width\s*:\s*([0-9.]+)\s*%", re.IGNORECASE)
_TR_RE = re.compile(r"<tr\b[^>]*>([\s\S]*?)</tr>", re.IGNORECASE)
_CELL_RE = re.compile(r"<(td|th)\b([^>]*)>([\s\S]*?)</\1>", re.IGNORECASE)
_COLSPAN_RE = re.compile(r'colspan\s*=\s*["\']?(\d+)', re.IGNORECASE)
_ROWSPAN_RE = re.compile(r'rowspan\s*=\s*["\']?(\d+)', re.IGNORECASE)
_TAG_STRIP_RE = re.compile(r"<[^>]+>")


def _normalize_and_balance_table(table_html: str) -> str:
    """Drop broken colgroups, pad missing trailing cells so rows form a clean rectangle,
    and inject a balanced colgroup for 4-column key-value form tables if none is present."""
    # 1) Validate existing colgroup
    has_valid_colgroup = False

    def _check_cg(match: re.Match[str]) -> str:
        nonlocal has_valid_colgroup
        cg = match.group(0)
        pcts = [float(x) for x in _COL_WIDTH_RE.findall(cg)]
        if not pcts:
            return ""
        total = sum(pcts)
        min_col = 12.0 if len(pcts) <= 5 else (6.0 if len(pcts) <= 10 else 3.0)
        if total < 92.0 or total > 108.0 or any(p < min_col for p in pcts):
            return ""
        has_valid_colgroup = True
        return cg

    table_html = _COLGROUP_RE.sub(_check_cg, table_html)

    # 2) Compute row widths accounting for colspan & active rowspans
    rows = list(_TR_RE.finditer(table_html))
    if not rows:
        return table_html

    row_col_counts: list[int] = []
    active_rowspans: dict[int, int] = {}
    row_cell_texts: list[list[str]] = []

    for m in rows:
        row_inner = m.group(1)
        cells = list(_CELL_RE.finditer(row_inner))
        col_idx = 0
        texts: list[str] = []

        # Count occupied columns from previous rowspans
        next_rowspans: dict[int, int] = {}
        for cm in cells:
            while active_rowspans.get(col_idx, 0) > 0:
                col_idx += 1
            attrs = cm.group(2)
            cs_m = _COLSPAN_RE.search(attrs)
            rs_m = _ROWSPAN_RE.search(attrs)
            cs = max(1, int(cs_m.group(1))) if cs_m else 1
            rs = max(1, int(rs_m.group(1))) if rs_m else 1
            if rs > 1:
                for k in range(col_idx, col_idx + cs):
                    next_rowspans[k] = rs - 1
            plain = _TAG_STRIP_RE.sub("", cm.group(3)).strip()
            texts.append(plain)
            col_idx += cs

        while active_rowspans.get(col_idx, 0) > 0:
            col_idx += 1

        # Decrement remaining rowspans and merge new ones
        merged_rs: dict[int, int] = {}
        for k, v in active_rowspans.items():
            if v > 1:
                merged_rs[k] = v - 1
        merged_rs.update(next_rowspans)
        active_rowspans = merged_rs

        row_col_counts.append(col_idx)
        row_cell_texts.append(texts)

    max_cols = max(row_col_counts, default=0)
    if max_cols <= 0:
        return table_html

    # 3) Pad rows that are short so every table stays a clean rectangle
    if any(cnt < max_cols for cnt in row_col_counts):
        rebuilt: list[str] = []
        last_end = 0
        for m, cnt in zip(rows, row_col_counts):
            rebuilt.append(table_html[last_end : m.start()])
            if cnt < max_cols:
                missing = max_cols - cnt
                pad = "".join(
                    '<td style="border: 1px solid #333333; padding: 6px 8px"></td>'
                    for _ in range(missing)
                )
                row_str = m.group(0)
                idx_close = row_str.lower().rfind("</tr>")
                if idx_close >= 0:
                    row_str = row_str[:idx_close] + pad + row_str[idx_close:]
                rebuilt.append(row_str)
            else:
                rebuilt.append(m.group(0))
            last_end = m.end()
        rebuilt.append(table_html[last_end:])
        table_html = "".join(rebuilt)

    # 4) Auto-inject balanced proportional colgroup for any 2+ column table if missing
    if not has_valid_colgroup and max_cols >= 2:
        cg_html: str | None = None
        if max_cols == 2:
            full_2 = [t for t in row_cell_texts if len(t) == 2]
            if full_2:
                avg0 = sum(len(t[0]) for t in full_2) / len(full_2)
                avg1 = sum(len(t[1]) for t in full_2) / len(full_2)
                if avg0 <= 18 and avg1 > avg0 * 1.4:
                    cg_html = (
                        '\n  <colgroup><col style="width: 24%" /><col style="width: 76%" /></colgroup>'
                    )
                else:
                    cg_html = (
                        '\n  <colgroup><col style="width: 50%" /><col style="width: 50%" /></colgroup>'
                    )
        elif max_cols == 4:
            full_4 = [t for t in row_cell_texts if len(t) == 4]
            if full_4:
                avg0 = sum(len(t[0]) for t in full_4) / len(full_4)
                avg2 = sum(len(t[2]) for t in full_4) / len(full_4)
                if avg0 <= 14 and avg2 <= 14:
                    cg_html = (
                        '\n  <colgroup>'
                        '<col style="width: 18%" />'
                        '<col style="width: 32%" />'
                        '<col style="width: 18%" />'
                        '<col style="width: 32%" />'
                        '</colgroup>'
                    )

        # General content-weighted colgroup for 3, 5, 6, 7+ column tables (or non-form 4-col)
        if cg_html is None:
            full_rows = [t for t in row_cell_texts if len(t) == max_cols]
            if full_rows:
                weights: list[float] = []
                min_w = max(5.0, min(14.0, 55.0 / max_cols))
                for ci in range(max_cols):
                    lengths = sorted(len(t[ci]) for t in full_rows)
                    # Blend median & max (clamped) so header/data width stays proportional
                    med = lengths[len(lengths) // 2]
                    p85 = lengths[min(len(lengths) - 1, int(len(lengths) * 0.85))]
                    w = max(3.5, min(28.0, 0.45 * med + 0.55 * p85))
                    weights.append(w)
                total_w = sum(weights) or 1.0
                pcts = [max(min_w, (w / total_w) * 100.0) for w in weights]
                norm_total = sum(pcts) or 1.0
                pcts = [(p / norm_total) * 100.0 for p in pcts]
                cols = "".join(f'<col style="width: {p:.2f}%" />' for p in pcts)
                cg_html = f"\n  <colgroup>{cols}</colgroup>"

        if cg_html:
            open_m = _OPEN_TABLE_RE.search(table_html)
            if open_m:
                pos = open_m.end()
                table_html = table_html[:pos] + cg_html + table_html[pos:]
                has_valid_colgroup = True

    if has_valid_colgroup:
        table_html = _OPEN_TABLE_RE.sub(
            '<table style="width: 100%; table-layout: fixed; border-collapse: collapse">',
            table_html,
            count=1,
        )

    return table_html


def _sanitize_page_tables(raw_md: str) -> str:
    """Prevent nested/unclosed HTML tables, pad missing cells, and balance widths."""
    cleaned = _clean_gemini_markdown(raw_md)
    if not cleaned:
        return ""

    token_re = re.compile(r"(<table\b[^>]*>|</table\s*>)", re.IGNORECASE)
    parts = token_re.split(cleaned)
    out: list[str] = []
    in_table = False

    for part in parts:
        if not part:
            continue
        if _OPEN_TABLE_RE.fullmatch(part):
            if in_table:
                out.append("\n</tbody>\n</table>\n\n")
            out.append('<table style="width: 100%; border-collapse: collapse">')
            in_table = True
        elif _CLOSE_TABLE_RE.fullmatch(part):
            if in_table:
                out.append("</table>")
                in_table = False
        else:
            out.append(part)

    if in_table:
        out.append("\n</tbody>\n</table>")

    result = "".join(out)
    result = re.sub(
        r"<table\b[\s\S]*?</table>",
        lambda m: _normalize_and_balance_table(m.group(0)),
        result,
        flags=re.IGNORECASE,
    )
    return _clean_gemini_markdown(result)


@dataclass
class OllamaConvertResult:
    markdown_text: str
    ir: DocumentIR
    headings: int
    tables: int
    figures: int
    formulas: int
    callouts: int
    assets_copied: int


def _normalize_url(base_url: str | None) -> str:
    raw = (base_url or DEFAULT_OLLAMA_URL).strip().rstrip("/")
    if not raw:
        return DEFAULT_OLLAMA_URL
    if not raw.startswith(("http://", "https://")):
        raw = f"http://{raw}"
    return raw


def list_ollama_models(base_url: str | None = DEFAULT_OLLAMA_URL) -> tuple[bool, list[str], str]:
    """Fetch installed model names from a local Ollama server."""
    url = _normalize_url(base_url)
    try:
        with httpx.Client(timeout=8.0) as client:
            resp = client.get(f"{url}/api/tags")
        if resp.status_code != 200:
            return False, [], f"Ollama 서버 응답 오류(HTTP {resp.status_code}): {resp.text[:160]}"
        data = resp.json()
        models = [
            str(m.get("name", "")).strip()
            for m in (data.get("models") or [])
            if isinstance(m, dict) and str(m.get("name", "")).strip()
        ]
        if not models:
            return True, [], "Ollama에 연결되었지만 설치된 모델이 없습니다. 권장 모델을 먼저 받아 주세요."
        return True, models, f"설치된 모델 {len(models)}개를 불러왔습니다."
    except httpx.ConnectError:
        return (
            False,
            [],
            f"Ollama 서버({url})에 연결할 수 없습니다. Ollama 앱이 실행 중인지 확인해 주세요.",
        )
    except Exception as exc:
        return False, [], f"Ollama 모델 조회 실패: {exc}"


def _stream_ollama_chat(
    client: httpx.Client,
    url: str,
    model: str,
    messages: list[dict],
    on_chunk: Callable[[int], None] | None = None,
) -> str:
    """Stream tokens from Ollama /api/chat with think=False (auto-retry without think if unsupported)."""
    base_body: dict = {
        "model": model,
        "stream": True,
        "options": {"temperature": 0.1, "num_predict": 4096},
        "messages": messages,
    }

    for use_think_flag in (True, False):
        body = dict(base_body)
        if use_think_flag:
            body["think"] = False

        chunks: list[str] = []
        char_count = 0
        with client.stream("POST", f"{url}/api/chat", json=body) as resp:
            if resp.status_code == 404:
                raise RuntimeError(
                    f"모델 '{model}'을(를) 찾을 수 없습니다. 터미널에서 'ollama pull {model}' 명령으로 먼저 설치해 주세요."
                )
            if resp.status_code == 400 and use_think_flag:
                err_text = resp.read().decode("utf-8", errors="ignore")
                if "think" in err_text.lower():
                    continue
                raise RuntimeError(f"Ollama 오류(HTTP 400): {err_text[:220]}")
            if resp.status_code != 200:
                err_text = resp.read().decode("utf-8", errors="ignore")
                raise RuntimeError(f"Ollama 오류(HTTP {resp.status_code}): {err_text[:220]}")

            import json

            for line in resp.iter_lines():
                if not line:
                    continue
                try:
                    data = json.loads(line)
                except Exception:
                    continue
                if data.get("error"):
                    raise RuntimeError(f"Ollama 오류: {data['error']}")
                piece = str((data.get("message") or {}).get("content") or "")
                if piece:
                    chunks.append(piece)
                    char_count += len(piece)
                    if on_chunk and char_count % 120 < len(piece):
                        on_chunk(char_count)
                if data.get("done"):
                    break
        return "".join(chunks)

    return ""


def test_ollama_connection(
    base_url: str | None = DEFAULT_OLLAMA_URL,
    model: str = DEFAULT_OLLAMA_MODEL,
) -> tuple[bool, str]:
    """Check whether the local Ollama server and requested model respond."""
    url = _normalize_url(base_url)
    mdl = (model or DEFAULT_OLLAMA_MODEL).strip()
    try:
        with httpx.Client(timeout=httpx.Timeout(120.0, connect=15.0)) as client:
            _stream_ollama_chat(
                client=client,
                url=url,
                model=mdl,
                messages=[{"role": "user", "content": "Reply with only: OK"}],
            )
        return True, f"Ollama 연결 성공 ({mdl})"
    except httpx.ConnectError:
        return (
            False,
            f"Ollama 서버({url})에 연결할 수 없습니다. Ollama가 설치·실행 중인지 확인해 주세요.",
        )
    except httpx.TimeoutException:
        return False, f"Ollama 응답 시간이 초과되었습니다({mdl}). 더 가벼운 모델을 선택해 보세요."
    except Exception as exc:
        return False, str(exc)


def convert_pdf_with_ollama(
    pdf_path: Path,
    preflight: PreflightReport,
    base_url: str | None = DEFAULT_OLLAMA_URL,
    model: str = DEFAULT_OLLAMA_MODEL,
    page_range: tuple[int, int] | None = None,
    assets_dir: Path | None = None,
    progress_cb: Callable[[int, int, str], None] | None = None,
) -> OllamaConvertResult:
    """Convert selected PDF pages to structured Markdown/HTML using a local Ollama Vision model."""
    url = _normalize_url(base_url)
    mdl = (model or DEFAULT_OLLAMA_MODEL).strip()

    target_assets = assets_dir or (pdf_path.parent / f".{pdf_path.stem}_assets")
    target_assets.mkdir(parents=True, exist_ok=True)

    start_page = page_range[0] if page_range else 1
    end_page = min(preflight.page_count, page_range[1]) if page_range else preflight.page_count
    page_nums = list(range(start_page, end_page + 1))
    total_pages = max(1, len(page_nums))

    page_payloads: list[tuple[int, float, float, str, list[tuple[str, str]]]] = []
    with pdfplumber.open(pdf_path) as pdf, PDFIUM_LOCK, PageCropper(pdf_path) as cropper:
        for pno in page_nums:
            p_page = pdf.pages[pno - 1]
            pw, ph = float(p_page.width), float(p_page.height)
            max_dim = max(pw, ph, 1.0)
            dpi = min(150, max(90, int(round(1350.0 * 72.0 / max_dim))))
            pil_img = cropper.render_page(pno, dpi=dpi).convert("RGB")
            fig_manifest = _crop_candidate_figures_for_page(
                p_page=p_page,
                pil_img=pil_img,
                page_no=pno,
                pw=pw,
                ph=ph,
                assets_dir=target_assets,
            )
            buf = io.BytesIO()
            pil_img.save(buf, format="JPEG", quality=85, optimize=True)
            b64_jpeg = base64.b64encode(buf.getvalue()).decode("ascii")
            page_payloads.append((pno, pw, ph, b64_jpeg, fig_manifest))

    sections: list[str] = []
    pages_ir: list[PageIR] = []

    with httpx.Client(timeout=httpx.Timeout(600.0, connect=15.0)) as client:
        for idx, (pno, pw, ph, b64_jpeg, fig_manifest) in enumerate(page_payloads):
            if progress_cb:
                pct = 20 + int(round((idx / total_pages) * 70))
                progress_cb(pct, idx, f"Ollama ({mdl}) 변환 중 ({idx + 1}/{total_pages} 페이지)")

            is_landscape = pw > ph * 1.2
            doc_kind = "presentation slide" if is_landscape else "document page"
            prompt_lines = [
                f"Convert page {pno} ({doc_kind}, {int(round(pw))}x{int(round(ph))}pt) into structured Markdown + HTML tables.",
                "Preserve all text, hierarchy, cards, tables, merged cells, colors, and borders accurately.",
            ]
            if fig_manifest:
                prompt_lines.append(
                    "Available cropped visual assets from this page (embed only relevant photos/charts/icons):"
                )
                for path_str, pos_desc in fig_manifest:
                    prompt_lines.append(f"- {path_str} (position: {pos_desc})")

            def _on_stream_chunk(chars: int, _idx: int = idx) -> None:
                if progress_cb:
                    base_pct = 20 + int(round((_idx / total_pages) * 70))
                    progress_cb(
                        min(94, base_pct + min(6, chars // 300)),
                        _idx,
                        f"Ollama ({mdl}) 생성 중 ({_idx + 1}/{total_pages} 페이지 · {chars}자)",
                    )

            try:
                raw_content = _stream_ollama_chat(
                    client=client,
                    url=url,
                    model=mdl,
                    messages=[
                        {"role": "system", "content": _OLLAMA_SYSTEM_INSTRUCTION},
                        {
                            "role": "user",
                            "content": "\n".join(prompt_lines),
                            "images": [b64_jpeg],
                        },
                    ],
                    on_chunk=_on_stream_chunk,
                )
            except httpx.ConnectError as exc:
                raise RuntimeError(
                    f"Ollama 서버({url})에 연결할 수 없습니다. Ollama가 실행 중인지 확인해 주세요."
                ) from exc
            except httpx.TimeoutException as exc:
                raise RuntimeError(
                    f"Ollama 응답 시간이 초과되었습니다({mdl}). 더 가벼운 비전 모델을 선택하거나 변환 범위를 줄여 보세요."
                ) from exc

            part = _sanitize_page_tables(raw_content)
            # Ensure cropped figures/images from this page are never silently lost
            if fig_manifest:
                missing_imgs: list[str] = []
                for path_str, _pos_desc in fig_manifest:
                    fname = Path(path_str).name
                    if fname not in part:
                        missing_imgs.append(f"![{Path(fname).stem}]({path_str})")
                if missing_imgs:
                    img_block = "\n\n".join(missing_imgs)
                    part = f"{part}\n\n{img_block}" if part else img_block
            if part:
                if idx > 0:
                    sections.append("---")
                sections.append(part)

            pages_ir.append(
                PageIR(
                    page_no=pno,
                    width_pt=round(pw, 2),
                    height_pt=round(ph, 2),
                    margins=MarginBox(top=24.0, bottom=24.0, left=36.0, right=36.0),
                    is_scanned=(preflight.scanned_pages > 0),
                    has_broken_unicode=False,
                    bands=[
                        LayoutBand(
                            band_index=0,
                            columns=1,
                            bbox=BBox(x0=0.0, y0=0.0, x1=pw, y1=ph),
                            blocks=[],
                        )
                    ],
                )
            )

    markdown_text = "\n\n".join(sections).strip() + "\n"
    headings = len(re.findall(r"(?m)^#{1,6}\s+", markdown_text))
    tables = len(re.findall(r"<table\b", markdown_text, re.IGNORECASE))
    figures = len(re.findall(r"<img\b|!\[[^\]]*\]\(", markdown_text, re.IGNORECASE))
    formulas = len(re.findall(r"\$\$[\s\S]+?\$\$", markdown_text))
    callouts = len(re.findall(r"(?m)^>\s+", markdown_text))
    assets_count = sum(len(item[4]) for item in page_payloads)

    ir = DocumentIR(
        source_path=str(pdf_path.resolve()),
        parser_name=f"ollama:{mdl}",
        preflight=preflight,
        pages=pages_ir,
        assets_dir=str(target_assets),
    )

    return OllamaConvertResult(
        markdown_text=markdown_text,
        ir=ir,
        headings=headings,
        tables=tables,
        figures=figures,
        formulas=formulas,
        callouts=callouts,
        assets_copied=assets_count,
    )
