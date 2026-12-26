"""Google Gemini Vision API (Interactions REST) PDF-to-Markdown/HTML converter.

Cross-platform (Windows & macOS) visual layout parser using the official Gemini Interactions
REST API (`POST https://generativelanguage.googleapis.com/v1beta/interactions`).
Preserves slide card layouts, multi-column grids, tables with merged cells & colors,
circled symbols, math, and cropped photos/charts/icons from the source PDF.
"""

from __future__ import annotations

import base64
import io
import logging
import re
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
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

logger = logging.getLogger(__name__)

GEMINI_INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
GEMINI_API_REVISION = "2026-05-20"
DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite"

_SYSTEM_INSTRUCTION = """You are an expert Korean/English document & presentation layout converter for Markdown and Hancom HWPX.
Convert the given PDF page/slide image into clean, editable Markdown + HTML <table> structures that faithfully reproduce the original visual layout, hierarchy, colors, and tables.

STRICT RULES:
1. Preserve ALL visible text verbatim in its original language (Korean/English/numbers/symbols). Keep circled symbols as Unicode circled glyphs (⓪①②③④⑤⑥⑦⑧⑨, ⓃⓎ, Ⓐ-Ⓩ).
2. For multi-column layouts, dashboard cards, comparison panels, KPI cards, or structured tables (including merged cells, colored backgrounds, or dashed/double borders):
   - Use clean HTML `<table style="width: 100%; max-width: 100%; table-layout: fixed; border-collapse: collapse">` with `<colgroup><col style="width: XX%" />...</colgroup>` and `<tbody>`.
   - Set explicit inline `style` on each `<td>`/`<th>`: `border` (or per-side `border-top/right/bottom/left` using `solid`/`dashed`/`dotted`/`double`/`none`), `padding`, `vertical-align`, `background-color` (exact hex), `color` (exact hex when colored or white on dark background), `text-align`, `font-weight`.
   - Use `colspan` and `rowspan` accurately for merged cells. Do NOT span `rowspan` across `<thead>` and `<tbody>` (put merged-row tables entirely inside `<tbody>`).
3. For titles and section headings, use Markdown `#`, `##`, `###`. For bullet lists outside tables, use `- `. For math equations, use `$...$` or `$$...$$`.
4. If cropped figure/photo/chart/icon asset paths are provided in the prompt, embed ONLY the matching ones using `<img src="./assets/..." alt="..." />` inside table cells or `![...](./assets/...)` outside tables. Never invent or guess image paths that were not provided.
5. Ignore tiny repeated running page-footer brand watermarks or page numbers.
6. Output ONLY the converted Markdown/HTML content. Do NOT wrap the whole answer in ```markdown or ```html code fences, and do NOT add any preamble or explanation."""

_CODE_FENCE_RE = re.compile(r"^\s*```(?:markdown|md|html)?\s*\n([\s\S]*?)\n```\s*$", re.IGNORECASE)
_HTML_BLOCK_FENCE_RE = re.compile(r"```(?:html|htm)\s*\n([\s\S]*?)\n```", re.IGNORECASE)
_TABLE_BLOCK_RE = re.compile(r"<table\b[\s\S]*?</table>", re.IGNORECASE)


@dataclass
class GeminiConvertResult:
    markdown_text: str
    ir: DocumentIR
    headings: int
    tables: int
    figures: int
    formulas: int
    callouts: int
    assets_copied: int


def _compact_html_table(match: re.Match[str]) -> str:
    """Remove blank lines and leading 4+ space indentation inside HTML <table> blocks
    so CommonMark/markdown-it never breaks out of the HTML block and shows raw tags."""
    block = match.group(0)
    lines = []
    for raw_line in block.splitlines():
        stripped = raw_line.strip()
        if not stripped:
            continue
        # Keep readable max 2-space indent only (never 4 spaces, which triggers code block)
        if raw_line.startswith(("    ", "\t")):
            lines.append("  " + stripped)
        else:
            lines.append(raw_line.rstrip())
    return "\n".join(lines)


def _extract_interaction_text(payload: dict) -> str:
    """Extract concatenated text from a Gemini Interactions REST JSON response."""
    direct = payload.get("output_text")
    if isinstance(direct, str) and direct.strip():
        return direct.strip()

    # Official REST schema uses `steps` array; also support `outputs` if present
    steps = payload.get("steps")
    if isinstance(steps, list):
        parts: list[str] = []
        for step in reversed(steps):
            if not isinstance(step, dict):
                continue
            step_type = step.get("type")
            if step_type == "user_input":
                break
            if step_type == "model_output":
                content = step.get("content")
                if isinstance(content, list):
                    step_texts = [
                        str(item.get("text", ""))
                        for item in content
                        if isinstance(item, dict) and item.get("type") == "text" and item.get("text")
                    ]
                    if step_texts:
                        parts.append("".join(step_texts))
                elif isinstance(content, str) and content:
                    parts.append(content)
        if parts:
            return "".join(reversed(parts)).strip()

    outputs = payload.get("outputs")
    if isinstance(outputs, list):
        texts = [
            str(o.get("text", ""))
            for o in outputs
            if isinstance(o, dict) and o.get("type") == "text" and o.get("text")
        ]
        if texts:
            return "".join(texts).strip()

    return ""


def _extract_gemini_error_detail(body_text: str) -> tuple[str, str]:
    """Extract (status, message) from a Gemini REST JSON error body if available."""
    import json

    raw = (body_text or "").strip()
    if not raw:
        return "", ""
    try:
        parsed = json.loads(raw)
        err = parsed.get("error") if isinstance(parsed, dict) else None
        if isinstance(err, dict):
            return str(err.get("status") or ""), str(err.get("message") or "").strip()
    except Exception:
        pass
    return "", raw[:260]


def _friendly_gemini_error(status_code: int, body_text: str) -> str:
    err_status, err_msg = _extract_gemini_error_detail(body_text)
    detail_suffix = f"\n\n[Gemini 응답] {err_status + ': ' if err_status else ''}{err_msg}" if err_msg else ""

    if status_code in (401, 403):
        return f"Gemini API 키가 유효하지 않거나 권한이 없습니다. API 키를 확인해 주세요.{detail_suffix}"
    if status_code == 429 or err_status == "RESOURCE_EXHAUSTED":
        return (
            "Gemini API 할당량 또는 호출 한도(분당/일일 요청 수)를 초과했습니다.\n"
            "잠시 후 다시 시도하거나, 다른 모델(예: 3.5 Flash-Lite) 또는 Apple Vision/기본 엔진으로 전환해 주세요."
            f"{detail_suffix}"
        )
    if status_code == 400:
        if "API_KEY_INVALID" in body_text or "API key not valid" in body_text:
            return f"Gemini API 키가 올바르지 않습니다. Google AI Studio에서 발급한 키를 확인해 주세요.{detail_suffix}"
        return f"Gemini API 요청 오류(HTTP 400)가 발생했습니다.{detail_suffix}"
    if status_code in (500, 502, 503, 504):
        return (
            f"Gemini 서버가 일시적으로 혼잡하거나 오류가 발생했습니다(HTTP {status_code}). 잠시 후 다시 시도해 주세요."
            f"{detail_suffix}"
        )
    return f"Gemini API 오류(HTTP {status_code})가 발생했습니다.{detail_suffix}"


_ALLOWED_THINKING_LEVELS = {"minimal", "low", "medium", "high", "xhigh"}


def _post_gemini_interaction(
    api_key: str,
    model: str,
    input_payload: str | list[dict],
    system_instruction: str | None = None,
    thinking_level: str | None = "high",
    timeout_s: float = 180.0,
) -> str:
    headers = {
        "x-goog-api-key": api_key.strip(),
        "Content-Type": "application/json",
        "Api-Revision": GEMINI_API_REVISION,
    }
    body: dict = {
        "model": (model or DEFAULT_GEMINI_MODEL).strip(),
        "store": False,
        "input": input_payload,
    }
    if thinking_level:
        lvl = thinking_level.strip().lower()
        if lvl in _ALLOWED_THINKING_LEVELS:
            body["generation_config"] = {"thinking_level": lvl}
    if system_instruction:
        body["system_instruction"] = system_instruction

    last_err = "Gemini API 호출에 실패했습니다."
    for attempt in range(3):
        try:
            with httpx.Client(timeout=timeout_s) as client:
                resp = client.post(GEMINI_INTERACTIONS_URL, headers=headers, json=body)
            if resp.status_code == 200:
                data = resp.json()
                return _extract_interaction_text(data)
            if resp.status_code in (429, 500, 502, 503, 504) and attempt < 2:
                time.sleep(2.0 * (attempt + 1))
                last_err = _friendly_gemini_error(resp.status_code, resp.text)
                continue
            raise RuntimeError(_friendly_gemini_error(resp.status_code, resp.text))
        except httpx.TimeoutException:
            last_err = "Gemini API 응답 시간이 초과되었습니다. 네트워크 상태를 확인해 주세요."
            if attempt < 2:
                time.sleep(1.5)
                continue
            raise RuntimeError(last_err)
        except httpx.HTTPError as exc:
            last_err = f"Gemini API 네트워크 오류: {exc}"
            if attempt < 2:
                time.sleep(1.5)
                continue
            raise RuntimeError(last_err)
    raise RuntimeError(last_err)


def test_gemini_connection(
    api_key: str,
    model: str = DEFAULT_GEMINI_MODEL,
    thinking_level: str = "high",
) -> tuple[bool, str]:
    """Verify that the supplied Gemini API key and model are reachable."""
    key = (api_key or "").strip()
    if not key:
        return False, "Gemini API 키를 입력해 주세요."
    try:
        out = _post_gemini_interaction(
            api_key=key,
            model=model or DEFAULT_GEMINI_MODEL,
            input_payload="Reply with only: OK",
            thinking_level=thinking_level or "high",
            timeout_s=75.0,
        )
        if out:
            return True, f"Gemini API 연결 성공 ({model or DEFAULT_GEMINI_MODEL}, {thinking_level or 'high'})"
        return False, "Gemini API 응답이 비어 있습니다."
    except Exception as exc:
        return False, str(exc)


def _describe_position(bbox: BBox, pw: float, ph: float) -> str:
    cx = bbox.center_x / max(pw, 1.0)
    cy = bbox.center_y / max(ph, 1.0)
    h_pos = "left" if cx < 0.35 else ("right" if cx > 0.65 else "center")
    v_pos = "top" if cy < 0.33 else ("bottom" if cy > 0.67 else "middle")
    w_pct = int(round(bbox.width / max(pw, 1.0) * 100))
    h_pct = int(round(bbox.height / max(ph, 1.0) * 100))
    return f"{v_pos}-{h_pos} ({w_pct}%x{h_pct}%)"


def _crop_candidate_figures_for_page(
    p_page: object,
    pil_img: object,
    page_no: int,
    pw: float,
    ph: float,
    assets_dir: Path,
) -> list[tuple[str, str]]:
    """Extract clean cropped visual figures/photos/icons from PDF images on this page
    so Gemini can place them accurately into the generated Markdown/HTML."""
    images = getattr(p_page, "images", None) or []
    if not images:
        return []

    slide_area = max(1.0, pw * ph)
    raw_boxes: list[BBox] = []
    for im in images:
        ib = BBox(
            x0=float(im["x0"]),
            y0=float(im["top"]),
            x1=float(im["x1"]),
            y1=float(im["bottom"]),
        )
        if ib.width < 28.0 or ib.height < 28.0:
            continue
        if ib.area > slide_area * 0.45:
            continue
        if ib.x0 < -20.0 or ib.y0 < -20.0 or ib.x1 > pw + 20.0 or ib.y1 > ph + 20.0:
            continue
        ib = BBox(x0=max(0.0, ib.x0), y0=max(0.0, ib.y0), x1=min(pw, ib.x1), y1=min(ph, ib.y1))
        raw_boxes.append(ib)

    # Deduplicate overlapping boxes and skip pure uniform card backgrounds via pixel check
    import numpy as np

    arr = np.array(pil_img)
    ih, iw = arr.shape[:2]

    raw_boxes.sort(key=lambda b: (b.y0, b.x0))
    kept: list[BBox] = []
    for ib in raw_boxes:
        if any(ib.intersection_ratio(eb) > 0.80 and eb.intersection_ratio(ib) > 0.80 for eb in kept):
            continue
        px0 = max(0, min(iw - 1, int(round(ib.x0 / pw * iw))))
        py0 = max(0, min(ih - 1, int(round(ib.y0 / ph * ih))))
        px1 = max(px0 + 2, min(iw, int(round(ib.x1 / pw * iw))))
        py1 = max(py0 + 2, min(ih, int(round(ib.y1 / ph * ih))))
        patch = arr[py0:py1, px0:px1]
        if patch.size == 0:
            continue
        # Skip large uniform card background panels (>200pt wide with low interior variance)
        if ib.width >= 200.0 and ib.height >= 80.0:
            # Check inner border uniformity — UI cards have flat light borders, photos/charts don't
            in_x = max(3, int((px1 - px0) * 0.08))
            in_y = max(3, int((py1 - py0) * 0.10))
            if py0 + in_y + 4 < py1 - in_y and px0 + in_x + 4 < px1 - in_x:
                top_strip = arr[py0 + in_y : py0 + in_y + 4, px0 + in_x : px1 - in_x].reshape(-1, 3)
                bot_strip = arr[py1 - in_y - 4 : py1 - in_y, px0 + in_x : px1 - in_x].reshape(-1, 3)
                ring = np.concatenate([top_strip, bot_strip], axis=0).astype(np.float32)
                if float(np.std(ring)) < 22.0:
                    continue
        kept.append(ib)
        if len(kept) >= 8:
            break

    manifest: list[tuple[str, str]] = []
    for idx, ib in enumerate(kept):
        out_name = f"p{page_no}_fig_{idx}.png"
        out_path = assets_dir / out_name
        px0 = max(0, min(iw - 1, int(round(ib.x0 / pw * iw))))
        py0 = max(0, min(ih - 1, int(round(ib.y0 / ph * ih))))
        px1 = max(px0 + 1, min(iw, int(round(ib.x1 / pw * iw))))
        py1 = max(py0 + 1, min(ih, int(round(ib.y1 / ph * ih))))
        pil_img.crop((px0, py0, px1, py1)).save(out_path)  # type: ignore[attr-defined]
        manifest.append((f"./assets/{out_name}", _describe_position(ib, pw, ph)))
    return manifest


def _clean_gemini_markdown(raw: str) -> str:
    txt = raw.strip()
    m = _CODE_FENCE_RE.match(txt)
    if m:
        txt = m.group(1).strip()
    # Unwrap any partial ```html ... ``` fences that Gemini may emit around tables
    txt = _HTML_BLOCK_FENCE_RE.sub(lambda mm: mm.group(1).strip(), txt)
    # Prevent CommonMark from exiting HTML blocks on blank lines inside tables
    txt = _TABLE_BLOCK_RE.sub(_compact_html_table, txt)
    return txt


def convert_pdf_with_gemini(
    pdf_path: Path,
    preflight: PreflightReport,
    api_key: str,
    model: str = DEFAULT_GEMINI_MODEL,
    thinking_level: str = "high",
    page_range: tuple[int, int] | None = None,
    assets_dir: Path | None = None,
    progress_cb: Callable[[int, int, str], None] | None = None,
) -> GeminiConvertResult:
    """Convert selected PDF pages to structured Markdown/HTML using Google Gemini Vision API."""
    key = (api_key or "").strip()
    if not key:
        raise ValueError("Gemini API 키가 설정되지 않았습니다. 사이드바에서 Gemini API 키를 입력해 주세요.")

    target_assets = assets_dir or (pdf_path.parent / f".{pdf_path.stem}_assets")
    target_assets.mkdir(parents=True, exist_ok=True)

    start_page = page_range[0] if page_range else 1
    end_page = min(preflight.page_count, page_range[1]) if page_range else preflight.page_count
    page_nums = list(range(start_page, end_page + 1))
    total_pages = max(1, len(page_nums))

    # Step 1: Render pages & crop visual figure assets (fast local pass)
    page_payloads: list[tuple[int, float, float, str, list[tuple[str, str]]]] = []
    with pdfplumber.open(pdf_path) as pdf, PDFIUM_LOCK, PageCropper(pdf_path) as cropper:
        for pno in page_nums:
            p_page = pdf.pages[pno - 1]
            pw, ph = float(p_page.width), float(p_page.height)
            # Target ~1600px on longest side for crisp readability + fast upload
            max_dim = max(pw, ph, 1.0)
            dpi = min(180, max(96, int(round(1600.0 * 72.0 / max_dim))))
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
            pil_img.save(buf, format="JPEG", quality=88, optimize=True)
            b64_jpeg = base64.b64encode(buf.getvalue()).decode("ascii")
            page_payloads.append((pno, pw, ph, b64_jpeg, fig_manifest))

    if progress_cb:
        progress_cb(25, total_pages, f"Gemini Vision ({model})로 {total_pages}페이지 분석 중")

    # Step 2: Call Gemini Interactions API per page (bounded concurrency to respect rate limits)
    results_by_page: dict[int, str] = {}
    completed = 0

    def _convert_single_page(
        item: tuple[int, float, float, str, list[tuple[str, str]]],
    ) -> tuple[int, str]:
        pno, pw, ph, b64_jpeg, fig_manifest = item
        is_landscape = pw > ph * 1.2
        doc_kind = "presentation slide" if is_landscape else "document page"
        prompt_lines = [
            f"Convert page {pno} ({doc_kind}, {int(round(pw))}x{int(round(ph))}pt) into structured Markdown + HTML tables.",
            "Preserve all text, hierarchy, cards, tables, merged cells, colors, and borders accurately.",
        ]
        if fig_manifest:
            prompt_lines.append("Available cropped visual assets from this page (embed only relevant photos/charts/icons):")
            for path_str, pos_desc in fig_manifest:
                prompt_lines.append(f"- {path_str} (position: {pos_desc})")
        prompt = "\n".join(prompt_lines)

        raw_out = _post_gemini_interaction(
            api_key=key,
            model=model or DEFAULT_GEMINI_MODEL,
            system_instruction=_SYSTEM_INSTRUCTION,
            thinking_level=thinking_level or "high",
            input_payload=[
                {"type": "text", "text": prompt},
                {"type": "image", "data": b64_jpeg, "mime_type": "image/jpeg"},
            ],
        )
        return pno, _clean_gemini_markdown(raw_out)

    max_workers = min(3, total_pages)
    with ThreadPoolExecutor(max_workers=max_workers) as pool:
        futures = {pool.submit(_convert_single_page, item): item[0] for item in page_payloads}
        for fut in as_completed(futures):
            pno, md_part = fut.result()
            results_by_page[pno] = md_part
            completed += 1
            if progress_cb:
                pct = 25 + int(round((completed / total_pages) * 65))
                progress_cb(pct, completed, f"Gemini Vision 변환 중 ({completed}/{total_pages} 페이지)")

    # Step 3: Assemble final Markdown and lightweight DocumentIR metadata
    sections: list[str] = []
    pages_ir: list[PageIR] = []

    for idx, (pno, pw, ph, _, _) in enumerate(page_payloads):
        part = (results_by_page.get(pno) or "").strip()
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
        parser_name=f"gemini:{model or DEFAULT_GEMINI_MODEL}",
        preflight=preflight,
        pages=pages_ir,
        assets_dir=str(target_assets),
    )

    return GeminiConvertResult(
        markdown_text=markdown_text,
        ir=ir,
        headings=headings,
        tables=tables,
        figures=figures,
        formulas=formulas,
        callouts=callouts,
        assets_copied=assets_count,
    )
