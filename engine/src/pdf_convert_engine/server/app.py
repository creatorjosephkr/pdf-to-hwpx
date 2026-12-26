"""FastAPI HTTP server exposing the local Academic PDF -> Markdown conversion engine."""

from __future__ import annotations

import argparse
import mimetypes
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Literal

import uvicorn
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, Response

from pdf_convert_engine import __version__
from pdf_convert_engine.compat import apply_torch_python312_compat

apply_torch_python312_compat()

from pdf_convert_engine.parsers.gemini_parser import test_gemini_connection
from pdf_convert_engine.parsers.marker_adapter import check_marker_available
from pdf_convert_engine.parsers.mineru_adapter import check_mineru_available
from pdf_convert_engine.parsers.ollama_parser import (
    list_ollama_models,
    test_ollama_connection,
)
from pdf_convert_engine.server.hardware import detect_hardware, inspect_local_models
from pdf_convert_engine.server.installer import (
    apply_model_cache_env,
    get_default_model_cache_dir,
    get_parser_install_path,
    load_model_cache_dir,
    parser_installer,
    save_model_cache_dir,
)
from pdf_convert_engine.server.models import (
    ConvertRequest,
    DownloadRtfRequest,
    ExportMarkdownRequest,
    ExportRtfRequest,
    GeminiTestRequest,
    GeminiTestResponse,
    OllamaModelsRequest,
    OllamaModelsResponse,
    OllamaTestRequest,
    JobStatusResponse,
    MarkdownPreviewResponse,
    MarkdownStats,
    ModelCacheDirRequest,
    ModelCacheDirResponse,
    ModelsOverviewResponse,
    OpenPathRequest,
    ParserInstallRequest,
    ParserInstallResponse,
    ParserStatusItem,
    ParsersStatusResponse,
    ReconvertPageRequest,
    SessionResponse,
    UpdateCheckResponse,
)
from pdf_convert_engine.server.state import EngineWorkspaceStore
from pdf_convert_engine.server.updater import check_github_release


def create_app(data_dir: Path | None = None) -> FastAPI:
    apply_model_cache_env(load_model_cache_dir())
    store = EngineWorkspaceStore(data_dir=data_dir)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        yield
        store.shutdown()

    app = FastAPI(
        title="한글담 (Hangeuldam) Local Conversion Engine",
        version=__version__,
        lifespan=lifespan,
    )
    app.state.store = store

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://localhost:1420",
            "http://127.0.0.1:1420",
            "tauri://localhost",
            "http://tauri.localhost",
            "https://tauri.localhost",
        ],
        allow_origin_regex=r"^http://(localhost|127\.0\.0\.1)(:\d+)?$",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/api/health")
    def health() -> dict:
        return {
            "status": "ok",
            "version": __version__,
            "hardware": detect_hardware().model_dump(),
        }

    @app.get("/api/parsers/status", response_model=ParsersStatusResponse)
    def parsers_status() -> ParsersStatusResponse:
        hw = detect_hardware()
        marker_info = check_marker_available()
        mineru_info = check_mineru_available()
        docling_inst = parser_installer.get_state("docling")
        marker_inst = parser_installer.get_state("marker")
        mineru_inst = parser_installer.get_state("mineru")
        return ParsersStatusResponse(
            docling=ParserStatusItem(
                id="docling",
                available=hw.docling_version != "unknown",
                version=None if hw.docling_version == "unknown" else hw.docling_version,
                install_command="pip install docling",
                install_path=get_parser_install_path("docling"),
                cli_path=None,
                install_status=docling_inst.status,
                install_action=docling_inst.action,
                install_message=docling_inst.message,
                install_error=docling_inst.error,
            ),
            marker=ParserStatusItem(
                id="marker",
                available=bool(marker_info["available"]),
                version=marker_info.get("version") if isinstance(marker_info.get("version"), str) else None,
                install_command=str(marker_info["install_command"]),
                install_path=get_parser_install_path("marker"),
                cli_path=marker_info.get("cli") if isinstance(marker_info.get("cli"), str) else None,
                install_status=marker_inst.status,
                install_action=marker_inst.action,
                install_message=marker_inst.message,
                install_error=marker_inst.error,
            ),
            mineru=ParserStatusItem(
                id="mineru",
                available=bool(mineru_info["available"]),
                version=mineru_info.get("version") if isinstance(mineru_info.get("version"), str) else None,
                install_command=str(mineru_info["install_command"]),
                install_path=get_parser_install_path("mineru"),
                cli_path=mineru_info.get("cli") if isinstance(mineru_info.get("cli"), str) else None,
                install_status=mineru_inst.status,
                install_action=mineru_inst.action,
                install_message=mineru_inst.message,
                install_error=mineru_inst.error,
            ),
            model_cache_dir=load_model_cache_dir(),
            default_model_cache_dir=get_default_model_cache_dir(),
        )

    @app.post("/api/parsers/install", response_model=ParserInstallResponse)
    def install_parser(req: ParserInstallRequest) -> ParserInstallResponse:
        st = parser_installer.start_install(req.parser_id)
        return ParserInstallResponse(
            id=req.parser_id,
            status=st.status,
            action=st.action,
            message=st.message,
            error=st.error,
        )

    @app.post("/api/parsers/uninstall", response_model=ParserInstallResponse)
    def uninstall_parser(req: ParserInstallRequest) -> ParserInstallResponse:
        st = parser_installer.start_uninstall(req.parser_id)
        return ParserInstallResponse(
            id=req.parser_id,
            status=st.status,
            action=st.action,
            message=st.message,
            error=st.error,
        )

    @app.post("/api/parsers/reinstall", response_model=ParserInstallResponse)
    def reinstall_parser(req: ParserInstallRequest) -> ParserInstallResponse:
        st = parser_installer.start_reinstall(req.parser_id)
        return ParserInstallResponse(
            id=req.parser_id,
            status=st.status,
            action=st.action,
            message=st.message,
            error=st.error,
        )

    @app.post("/api/parsers/model-cache-dir", response_model=ModelCacheDirResponse)
    def set_model_cache_dir(req: ModelCacheDirRequest) -> ModelCacheDirResponse:
        try:
            saved = save_model_cache_dir(req.model_cache_dir)
            return ModelCacheDirResponse(
                model_cache_dir=saved,
                default_model_cache_dir=get_default_model_cache_dir(),
            )
        except Exception as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/vision/gemini-test", response_model=GeminiTestResponse)
    def gemini_test(req: GeminiTestRequest) -> GeminiTestResponse:
        ok, message = test_gemini_connection(req.api_key, req.model, req.thinking_level)
        return GeminiTestResponse(ok=ok, message=message)

    @app.post("/api/vision/ollama-models", response_model=OllamaModelsResponse)
    def ollama_models(req: OllamaModelsRequest) -> OllamaModelsResponse:
        ok, models, message = list_ollama_models(req.base_url)
        return OllamaModelsResponse(ok=ok, models=models, message=message)

    @app.post("/api/vision/ollama-test", response_model=GeminiTestResponse)
    def ollama_test(req: OllamaTestRequest) -> GeminiTestResponse:
        ok, message = test_ollama_connection(req.base_url, req.model)
        return GeminiTestResponse(ok=ok, message=message)

    @app.get("/api/updates/check", response_model=UpdateCheckResponse)
    def check_updates(current_version: str | None = None) -> UpdateCheckResponse:
        return check_github_release(current_version=current_version)

    @app.post("/api/sessions/open-path", response_model=SessionResponse)
    def open_path(req: OpenPathRequest) -> SessionResponse:
        try:
            return store.create_session_from_path(
                Path(req.pdf_path),
                pages=req.pages,
                display_name=req.display_name,
            )
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/sessions/upload", response_model=SessionResponse)
    async def upload_pdf(
        file: UploadFile = File(...),
        pages: str | None = Form(None),
    ) -> SessionResponse:
        data = await file.read()
        if not data:
            raise HTTPException(status_code=400, detail="Empty PDF upload")
        try:
            return store.create_session_from_bytes(file.filename or "document.pdf", data, pages=pages)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.get("/api/sessions/{session_id}/pages/{page_no}/objects")
    def get_page_objects(session_id: str, page_no: int) -> dict:
        import pdfplumber

        try:
            sess = store.get_session(session_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

        pdf_path = Path(sess.pdf_path)
        if not pdf_path.exists():
            raise HTTPException(status_code=404, detail="PDF file not found")

        objects: list[dict] = []
        with pdfplumber.open(pdf_path) as pdf:
            if page_no < 1 or page_no > len(pdf.pages):
                raise HTTPException(status_code=400, detail="Page number out of range")
            page = pdf.pages[page_no - 1]
            pw = max(1.0, float(page.width))
            ph = max(1.0, float(page.height))

            def _to_pct(x0: float, y0: float, x1: float, y1: float) -> dict:
                cx0 = max(0.0, min(pw, float(x0)))
                cy0 = max(0.0, min(ph, float(y0)))
                cx1 = max(cx0, min(pw, float(x1)))
                cy1 = max(cy0, min(ph, float(y1)))
                return {
                    "x0_pct": round(cx0 / pw * 100.0, 2),
                    "y0_pct": round(cy0 / ph * 100.0, 2),
                    "w_pct": round((cx1 - cx0) / pw * 100.0, 2),
                    "h_pct": round((cy1 - cy0) / ph * 100.0, 2),
                }

            # 1. Tables
            table_boxes: list[tuple[float, float, float, float]] = []
            try:
                tables = page.find_tables() or []
            except Exception:
                tables = []
            for idx, tbl in enumerate(tables):
                tx0, ty0, tx1, ty1 = tbl.bbox
                if (tx1 - tx0) < 20 or (ty1 - ty0) < 16:
                    continue
                table_boxes.append((tx0, ty0, tx1, ty1))
                rows = tbl.extract() or []
                clean_rows = [
                    [str(cell or "").replace("\n", " ").strip() for cell in row]
                    for row in rows
                    if any(str(c or "").strip() for c in row)
                ]
                md_table = ""
                if clean_rows:
                    col_n = max(len(r) for r in clean_rows)
                    padded = [r + [""] * (col_n - len(r)) for r in clean_rows]
                    header = "| " + " | ".join(padded[0]) + " |"
                    sep = "| " + " | ".join(["---"] * col_n) + " |"
                    body = ["| " + " | ".join(r) + " |" for r in padded[1:]]
                    md_table = "\n".join([header, sep, *body])
                objects.append(
                    {
                        "id": f"tbl_{idx}",
                        "kind": "table",
                        "label": f"표 {idx + 1}",
                        "markdown": md_table,
                        **_to_pct(tx0, ty0, tx1, ty1),
                    }
                )

            # 2. Embedded Images (allow large cover/banner images up to 98% of page area)
            image_boxes: list[tuple[float, float, float, float]] = []
            for idx, im in enumerate(page.images or []):
                ix0, iy0, ix1, iy1 = float(im["x0"]), float(im["top"]), float(im["x1"]), float(im["bottom"])
                if (ix1 - ix0) < 12 or (iy1 - iy0) < 12:
                    continue
                if ((ix1 - ix0) * (iy1 - iy0)) > pw * ph * 0.98:
                    continue
                image_boxes.append((ix0, iy0, ix1, iy1))
                objects.append(
                    {
                        "id": f"img_{idx}",
                        "kind": "image",
                        "label": f"이미지 {idx + 1}",
                        "markdown": "",
                        **_to_pct(ix0, iy0, ix1, iy1),
                    }
                )

            # 2b. Composite Vector Graphic Clusters (large logos, dotted art like "R", diagrams)
            def _overlaps_any(box: tuple[float, float, float, float], pool: list[tuple[float, float, float, float]]) -> bool:
                bx0, by0, bx1, by1 = box
                b_area = max(1.0, (bx1 - bx0) * (by1 - by0))
                for px0, py0, px1, py1 in pool:
                    ox = max(0.0, min(bx1, px1) - max(bx0, px0))
                    oy = max(0.0, min(by1, py1) - max(by0, py0))
                    if (ox * oy) / b_area > 0.5:
                        return True
                return False

            vec_prims: list[tuple[float, float, float, float]] = []
            for prim in (list(page.rects or []) + list(page.curves or [])):
                has_fill = bool(prim.get("fill")) and prim.get("non_stroking_color") not in (None, (1,), (1, 1, 1), (1.0, 1.0, 1.0))
                has_stroke = bool(prim.get("stroke")) and float(prim.get("linewidth", 0) or 0) > 0
                if not (has_fill or has_stroke):
                    continue
                vx0, vy0, vx1, vy1 = float(prim["x0"]), float(prim["top"]), float(prim["x1"]), float(prim["bottom"])
                vw, vh = vx1 - vx0, vy1 - vy0
                if vw < 1.5 or vh < 1.5 or vw > pw * 0.92 or vh > ph * 0.92:
                    continue
                if _overlaps_any((vx0, vy0, vx1, vy1), table_boxes):
                    continue
                vec_prims.append((vx0, vy0, vx1, vy1))

            # Simple union-find proximity clustering
            if vec_prims:
                gap = 22.0
                n = len(vec_prims)
                parent = list(range(n))

                def _find(i: int) -> int:
                    while parent[i] != i:
                        parent[i] = parent[parent[i]]
                        i = parent[i]
                    return i

                for i in range(n):
                    ax0, ay0, ax1, ay1 = vec_prims[i]
                    for j in range(i + 1, n):
                        bx0, by0, bx1, by1 = vec_prims[j]
                        if (
                            ax0 - gap <= bx1 and ax1 + gap >= bx0
                            and ay0 - gap <= by1 and ay1 + gap >= by0
                        ):
                            ri, rj = _find(i), _find(j)
                            if ri != rj:
                                parent[ri] = rj

                clusters_map: dict[int, list[tuple[float, float, float, float]]] = {}
                for i in range(n):
                    clusters_map.setdefault(_find(i), []).append(vec_prims[i])

                v_idx = 0
                for members in clusters_map.values():
                    if len(members) < 4:
                        continue
                    cx0 = min(b[0] for b in members)
                    cy0 = min(b[1] for b in members)
                    cx1 = max(b[2] for b in members)
                    cy1 = max(b[3] for b in members)
                    cw, ch = cx1 - cx0, cy1 - cy0
                    if cw < 32 and ch < 32:
                        continue
                    if cw * ch > pw * ph * 0.78:
                        continue
                    if _overlaps_any((cx0, cy0, cx1, cy1), image_boxes) or _overlaps_any((cx0, cy0, cx1, cy1), table_boxes):
                        continue
                    objects.append(
                        {
                            "id": f"vec_{v_idx}",
                            "kind": "vector",
                            "label": f"그래픽 {v_idx + 1}",
                            "markdown": "",
                            **_to_pct(cx0, cy0, cx1, cy1),
                        }
                    )
                    v_idx += 1

            # 3. Grouped Text Blocks (skip lines inside tables)
            def _in_table(x0: float, y0: float, x1: float, y1: float) -> bool:
                mx, my = (x0 + x1) / 2.0, (y0 + y1) / 2.0
                return any(tx0 <= mx <= tx1 and ty0 <= my <= ty1 for tx0, ty0, tx1, ty1 in table_boxes)

            try:
                lines = page.extract_text_lines(return_chars=False) or []
            except Exception:
                lines = []

            groups: list[dict] = []
            for ln in lines:
                lx0, ly0, lx1, ly1 = float(ln["x0"]), float(ln["top"]), float(ln["x1"]), float(ln["bottom"])
                txt = str(ln.get("text") or "").strip()
                if not txt or _in_table(lx0, ly0, lx1, ly1):
                    continue
                if (
                    groups
                    and ly0 - groups[-1]["y1"] <= 10.0
                    and abs(lx0 - groups[-1]["x0"]) <= 60.0
                ):
                    g = groups[-1]
                    g["x0"] = min(g["x0"], lx0)
                    g["y0"] = min(g["y0"], ly0)
                    g["x1"] = max(g["x1"], lx1)
                    g["y1"] = max(g["y1"], ly1)
                    g["texts"].append(txt)
                else:
                    groups.append({"x0": lx0, "y0": ly0, "x1": lx1, "y1": ly1, "texts": [txt]})

            for idx, g in enumerate(groups):
                text_md = " ".join(g["texts"]).strip()
                if not text_md:
                    continue
                objects.append(
                    {
                        "id": f"txt_{idx}",
                        "kind": "text",
                        "label": text_md[:16] + ("…" if len(text_md) > 16 else ""),
                        "markdown": text_md,
                        **_to_pct(g["x0"], g["y0"], g["x1"], g["y1"]),
                    }
                )

        return {"page_no": page_no, "width_pt": pw, "height_pt": ph, "objects": objects}

    @app.post("/api/sessions/{session_id}/pages/{page_no}/extract-table")
    def extract_table_from_region(session_id: str, page_no: int, payload: dict) -> dict:
        import html as _html
        import pdfplumber
        from statistics import median as _median
        from pdf_convert_engine.parsers.typography import _is_white_or_none, color_to_hex

        try:
            rec = store.get_session(session_id)
            if not rec.pdf_path.exists():
                raise FileNotFoundError(f"PDF file not found: {rec.pdf_path}")
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except FileNotFoundError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

        x0_pct = max(0.0, min(100.0, float(payload.get("x0_pct", 0.0))))
        y0_pct = max(0.0, min(100.0, float(payload.get("y0_pct", 0.0))))
        w_pct = max(1.0, min(100.0 - x0_pct, float(payload.get("w_pct", 100.0))))
        h_pct = max(1.0, min(100.0 - y0_pct, float(payload.get("h_pct", 100.0))))

        def _words_to_lines_text(wlist: list[dict]) -> str:
            if not wlist:
                return ""
            ordered = sorted(wlist, key=lambda w: (float(w["top"]), float(w["x0"])))
            lines: list[list[dict]] = []
            for w in ordered:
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
            out_lines = [
                " ".join(str(x["text"]).strip() for x in sorted(ln, key=lambda x: float(x["x0"])) if str(x["text"]).strip())
                for ln in lines
            ]
            return "\n".join(ln for ln in out_lines if ln)

        def _find_gutters(intervals: list[tuple[float, float]], min_gap: float) -> list[float]:
            if len(intervals) < 2:
                return []
            merged: list[list[float]] = []
            for a, b in sorted(intervals):
                if not merged or a > merged[-1][1] + 0.5:
                    merged.append([a, b])
                else:
                    merged[-1][1] = max(merged[-1][1], b)
            cuts: list[float] = []
            for i in range(len(merged) - 1):
                gap = merged[i + 1][0] - merged[i][1]
                if gap >= min_gap:
                    cuts.append((merged[i][1] + merged[i + 1][0]) / 2.0)
            return cuts

        with pdfplumber.open(rec.pdf_path) as pdf:
            if page_no < 1 or page_no > len(pdf.pages):
                raise HTTPException(status_code=400, detail=f"Invalid page_no: {page_no}")
            page = pdf.pages[page_no - 1]
            pw = float(page.width)
            ph = float(page.height)
            rx0 = pw * x0_pct / 100.0
            ry0 = ph * y0_pct / 100.0
            rx1 = pw * (x0_pct + w_pct) / 100.0
            ry1 = ph * (y0_pct + h_pct) / 100.0
            crop_w = max(10.0, rx1 - rx0)
            crop_h = max(10.0, ry1 - ry0)

            cropped = page.crop((rx0, ry0, rx1, ry1))
            words = cropped.extract_words(keep_blank_chars=False, use_text_flow=False) or []

            # Collect candidate card boxes inside the selected region (rects + rounded curves)
            raw_shapes = list(cropped.rects or []) + [
                c for c in (cropped.curves or []) if c.get("fill") or c.get("stroke")
            ]
            cards: list[dict] = []
            for sh in raw_shapes:
                try:
                    bx0, by0, bx1, by1 = float(sh["x0"]), float(sh["top"]), float(sh["x1"]), float(sh["bottom"])
                except (KeyError, TypeError, ValueError):
                    continue
                bw, bh = bx1 - bx0, by1 - by0
                if bw < 35.0 or bh < 18.0 or (bw * bh) > crop_w * crop_h * 0.92:
                    continue
                fill_hex = color_to_hex(sh.get("non_stroking_color")) if sh.get("fill") else None
                stroke_hex = color_to_hex(sh.get("stroking_color")) if sh.get("stroke") else None
                if _is_white_or_none(fill_hex) and not (stroke_hex and float(sh.get("linewidth", 0) or 0) > 0):
                    continue
                cards.append(
                    {
                        "x0": bx0,
                        "y0": by0,
                        "x1": bx1,
                        "y1": by1,
                        "fill_hex": fill_hex if not _is_white_or_none(fill_hex) else None,
                    }
                )
            cards.sort(key=lambda c: (c["x1"] - c["x0"]) * (c["y1"] - c["y0"]), reverse=True)
            dedup_cards: list[dict] = []
            for c in cards:
                ca = (c["x1"] - c["x0"]) * (c["y1"] - c["y0"])
                overlap = False
                for prev in dedup_cards:
                    ix0 = max(c["x0"], prev["x0"])
                    iy0 = max(c["y0"], prev["y0"])
                    ix1 = min(c["x1"], prev["x1"])
                    iy1 = min(c["y1"], prev["y1"])
                    if ix1 > ix0 and iy1 > iy0:
                        ia = (ix1 - ix0) * (iy1 - iy0)
                        pa = (prev["x1"] - prev["x0"]) * (prev["y1"] - prev["y0"])
                        if ia / max(1.0, min(ca, pa)) > 0.7:
                            overlap = True
                            break
                if not overlap:
                    dedup_cards.append(c)

            # Determine vertical column cuts (x) & horizontal row cuts (y)
            word_x_intervals = [(float(w["x0"]), float(w["x1"])) for w in words]
            word_y_intervals = [(float(w["top"]), float(w["bottom"])) for w in words]
            med_h = _median([b - a for a, b in word_y_intervals]) if word_y_intervals else 10.0

            col_cuts: list[float] = []
            row_cuts: list[float] = []
            if len(dedup_cards) >= 2:
                card_x_intervals = [(c["x0"], c["x1"]) for c in dedup_cards]
                card_y_intervals = [(c["y0"], c["y1"]) for c in dedup_cards]
                col_cuts = _find_gutters(card_x_intervals, min_gap=4.0)
                row_cuts = _find_gutters(card_y_intervals, min_gap=4.0)
                # Also include bare left-side text column (e.g. "나의 글로벌 위치" beside cards)
                min_card_x0 = min(c["x0"] for c in dedup_cards)
                left_words = [w for w in words if float(w["x1"]) <= min_card_x0 + 4.0]
                if left_words:
                    left_max_x1 = max(float(w["x1"]) for w in left_words)
                    if min_card_x0 - left_max_x1 >= 10.0:
                        col_cuts = sorted([(left_max_x1 + min_card_x0) / 2.0] + col_cuts)

            if not col_cuts:
                col_cuts = _find_gutters(word_x_intervals, min_gap=max(14.0, crop_w * 0.032))
            if not row_cuts and len(dedup_cards) < 2:
                row_cuts = _find_gutters(word_y_intervals, min_gap=max(8.0, med_h * 0.85))

            x_bounds = [rx0] + col_cuts + [rx1]
            y_bounds = [ry0] + row_cuts + [ry1]
            num_cols = max(1, len(x_bounds) - 1)
            num_rows = max(1, len(y_bounds) - 1)

            # Render page PNG once so embedded raster images & vector charts (e.g. bar charts/gauges) can be cropped into cells
            import base64 as _b64
            import io as _io
            from PIL import Image as _PILImage

            page_pil = None
            try:
                src_png_path = store.render_source_page_png(session_id, page_no, dpi=150)
                page_pil = _PILImage.open(src_png_path).convert("RGB")
            except Exception:
                page_pil = None

            def _crop_data_uri(gx0: float, gy0: float, gx1: float, gy1: float) -> str | None:
                if page_pil is None or pw <= 0 or ph <= 0:
                    return None
                iw, ih = page_pil.size
                px0 = max(0, min(iw - 1, int(round((gx0 / pw) * iw))))
                py0 = max(0, min(ih - 1, int(round((gy0 / ph) * ih))))
                px1 = max(px0 + 1, min(iw, int(round((gx1 / pw) * iw))))
                py1 = max(py0 + 1, min(ih, int(round((gy1 / ph) * ih))))
                if px1 - px0 < 8 or py1 - py0 < 6:
                    return None
                buf = _io.BytesIO()
                page_pil.crop((px0, py0, px1, py1)).save(buf, format="PNG")
                return "data:image/png;base64," + _b64.b64encode(buf.getvalue()).decode("ascii")

            def _find_cell_graphics(cx0: float, cy0: float, cx1: float, cy1: float) -> list[tuple[float, float, float, float]]:
                cell_w = cx1 - cx0
                cell_h = cy1 - cy0
                gfx: list[tuple[float, float, float, float]] = []

                # 1. Raster images inside cell
                for im in cropped.images or []:
                    ix0, iy0, ix1, iy1 = float(im["x0"]), float(im["top"]), float(im["x1"]), float(im["bottom"])
                    mx, my = (ix0 + ix1) / 2.0, (iy0 + iy1) / 2.0
                    if cx0 <= mx <= cx1 and cy0 <= my <= cy1 and (ix1 - ix0) >= 16.0 and (iy1 - iy0) >= 12.0:
                        gfx.append((max(cx0, ix0), max(cy0, iy0), min(cx1, ix1), min(cy1, iy1)))

                # 2. Vector chart/bar/gauge bands (small non-card rects/curves inside cell)
                small_shapes: list[tuple[float, float, float, float]] = []
                for sh in (cropped.rects or []) + (cropped.curves or []):
                    try:
                        sx0, sy0, sx1, sy1 = float(sh["x0"]), float(sh["top"]), float(sh["x1"]), float(sh["bottom"])
                    except (KeyError, TypeError, ValueError):
                        continue
                    sw, sh_h = sx1 - sx0, sy1 - sy0
                    if sw * sh_h <= 0 or sw > cell_w * 0.85 or sh_h > cell_h * 0.85:
                        continue
                    if sh_h < 2.0 and sw < 2.0:
                        continue
                    mx, my = (sx0 + sx1) / 2.0, (sy0 + sy1) / 2.0
                    if cx0 + 2 <= mx <= cx1 - 2 and cy0 + 2 <= my <= cy1 - 2:
                        # Skip card container boxes
                        if any(abs(sx0 - c["x0"]) < 4 and abs(sy0 - c["y0"]) < 4 and abs(sx1 - c["x1"]) < 4 and abs(sy1 - c["y1"]) < 4 for c in dedup_cards):
                            continue
                        fill_hex = color_to_hex(sh.get("non_stroking_color")) if sh.get("fill") else None
                        stroke_hex = color_to_hex(sh.get("stroking_color")) if sh.get("stroke") else None
                        if _is_white_or_none(fill_hex) and not (stroke_hex and float(sh.get("linewidth", 0) or 0) > 0):
                            continue
                        small_shapes.append((sx0, sy0, sx1, sy1))

                # Merge vertically overlapping small shapes into graphic bands (e.g. bar charts)
                if small_shapes:
                    small_shapes.sort(key=lambda b: (b[1], b[0]))
                    bands: list[list[float]] = []
                    for sx0, sy0, sx1, sy1 in small_shapes:
                        placed = False
                        for band in bands:
                            if sy0 <= band[3] + 6.0 and sy1 >= band[1] - 6.0 and sx0 <= band[2] + 18.0 and sx1 >= band[0] - 18.0:
                                band[0] = min(band[0], sx0)
                                band[1] = min(band[1], sy0)
                                band[2] = max(band[2], sx1)
                                band[3] = max(band[3], sy1)
                                placed = True
                                break
                        if not placed:
                            bands.append([sx0, sy0, sx1, sy1])
                    for bx0, by0, bx1, by1 in bands:
                        if (bx1 - bx0) >= 20.0 and (by1 - by0) >= 8.0:
                            gfx.append((max(cx0, bx0 - 2), max(cy0, by0 - 2), min(cx1, bx1 + 2), min(cy1, by1 + 2)))
                return gfx

            # Build colgroup percentages
            col_widths = [max(10.0, x_bounds[i + 1] - x_bounds[i]) for i in range(num_cols)]
            total_w = sum(col_widths)
            col_pcts = [(w / total_w) * 100.0 for w in col_widths]

            rows_html: list[str] = []
            for r in range(num_rows):
                cy0, cy1 = y_bounds[r], y_bounds[r + 1]
                cells_html: list[str] = []
                for c in range(num_cols):
                    cx0, cx1 = x_bounds[c], x_bounds[c + 1]
                    cell_words = [
                        w
                        for w in words
                        if cx0 <= (float(w["x0"]) + float(w["x1"])) / 2.0 <= cx1
                        and cy0 <= (float(w["top"]) + float(w["bottom"])) / 2.0 <= cy1
                    ]
                    cell_gfx = _find_cell_graphics(cx0, cy0, cx1, cy1)

                    # Interleave text lines and graphic crops in vertical reading order
                    items: list[tuple[float, str]] = []
                    if cell_words:
                        ordered_w = sorted(cell_words, key=lambda w: (float(w["top"]), float(w["x0"])))
                        lines: list[list[dict]] = []
                        for w in ordered_w:
                            wcy = (float(w["top"]) + float(w["bottom"])) / 2.0
                            if not lines:
                                lines.append([w])
                                continue
                            last_ln = lines[-1]
                            last_cy = sum((float(x["top"]) + float(x["bottom"])) / 2.0 for x in last_ln) / len(last_ln)
                            line_h = max(6.0, float(last_ln[0]["bottom"]) - float(last_ln[0]["top"]))
                            if abs(wcy - last_cy) <= line_h * 0.65:
                                last_ln.append(w)
                            else:
                                lines.append([w])
                        for ln in lines:
                            ln_txt = " ".join(str(x["text"]).strip() for x in sorted(ln, key=lambda x: float(x["x0"])) if str(x["text"]).strip())
                            if ln_txt:
                                ln_y = min(float(x["top"]) for x in ln)
                                items.append((ln_y, _html.escape(ln_txt)))

                    for gx0, gy0, gx1, gy1 in cell_gfx:
                        uri = _crop_data_uri(gx0, gy0, gx1, gy1)
                        if uri:
                            items.append((gy0, f'<img src="{uri}" alt="Figure" />'))

                    items.sort(key=lambda it: it[0])
                    inner_html = "<br/>".join(content for _, content in items)

                    # Check if a filled card overlaps the center of this cell
                    mid_x = (cx0 + cx1) / 2.0
                    mid_y = (cy0 + cy1) / 2.0
                    cell_fill = None
                    for card in dedup_cards:
                        if card["x0"] - 4 <= mid_x <= card["x1"] + 4 and card["y0"] - 4 <= mid_y <= card["y1"] + 4:
                            if card.get("fill_hex"):
                                cell_fill = card["fill_hex"]
                                break

                    styles = [
                        "border: 1px solid #cbd5e1",
                        "padding: 8px 10px",
                        "text-align: left",
                        "vertical-align: top",
                    ]
                    if cell_fill:
                        styles.append(f"background-color: #{cell_fill.lower().lstrip('#')}")
                    cells_html.append(f'    <td style="{"; ".join(styles)}">{inner_html}</td>')
                rows_html.append("  <tr>\n" + "\n".join(cells_html) + "\n  </tr>")

            if page_pil is not None:
                page_pil.close()

            colgroup = "<colgroup>\n" + "\n".join(f'  <col style="width: {p:.2f}%" />' for p in col_pcts) + "\n</colgroup>\n"
            html_table = (
                '<table style="width: 100%; max-width: 100%; table-layout: fixed; border-collapse: collapse">\n'
                + colgroup
                + "<tbody>\n"
                + "\n".join(rows_html)
                + "\n</tbody>\n</table>"
            )
            return {"html": html_table, "num_rows": num_rows, "num_cols": num_cols}

    @app.get("/api/sessions/{session_id}/page-texts")
    def get_session_page_texts(session_id: str, job_id: str | None = None) -> dict:
        try:
            pages = store.get_session_page_texts(session_id, job_id=job_id)
            return {"pages": pages}
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.get("/api/sessions/{session_id}/pages/{page_no}/source.png")
    def get_source_page_png(session_id: str, page_no: int, dpi: int = 180) -> FileResponse:
        try:
            png_path = store.render_source_page_png(session_id, page_no, dpi=dpi)
            return FileResponse(png_path, media_type="image/png")
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except IndexError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.get("/api/sessions/{session_id}/source.pdf")
    def get_source_pdf(session_id: str) -> FileResponse:
        try:
            rec = store.get_session(session_id)
            if not rec.pdf_path.exists():
                raise FileNotFoundError(f"PDF file not found: {rec.pdf_path}")
            return FileResponse(
                rec.pdf_path,
                media_type="application/pdf",
                content_disposition_type="inline",
                filename=rec.file_name,
            )
        except (KeyError, FileNotFoundError) as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post("/api/jobs/convert", response_model=JobStatusResponse)
    def start_convert(req: ConvertRequest) -> JobStatusResponse:
        try:
            return store.start_conversion_job(req)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.get("/api/jobs/{job_id}", response_model=JobStatusResponse)
    def get_job(job_id: str) -> JobStatusResponse:
        try:
            return store.get_job(job_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post("/api/jobs/{job_id}/cancel", response_model=JobStatusResponse)
    def cancel_job(job_id: str) -> JobStatusResponse:
        try:
            return store.cancel_job(job_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

    @app.post("/api/jobs/{job_id}/reconvert-page", response_model=JobStatusResponse)
    def reconvert_page(job_id: str, req: ReconvertPageRequest) -> JobStatusResponse:
        try:
            return store.reconvert_single_page(job_id, req)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=500, detail=str(exc)) from exc

    @app.get("/api/jobs/{job_id}/markdown", response_model=MarkdownPreviewResponse)
    def get_markdown_preview(
        job_id: str,
        image_mode: Literal["folder", "base64", "none"] = "folder",
    ) -> MarkdownPreviewResponse:
        try:
            res = store.get_job_markdown(job_id, image_mode=image_mode)
            return MarkdownPreviewResponse(
                markdown=res.markdown_text,
                stats=MarkdownStats(
                    char_count=res.char_count,
                    headings=res.headings,
                    tables=res.tables,
                    figures=res.figures,
                    formulas=res.formulas,
                    callouts=res.callouts,
                    assets_copied=res.assets_copied,
                ),
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.get("/api/jobs/{job_id}/download-markdown")
    def download_markdown(
        job_id: str,
        image_mode: Literal["folder", "base64", "none"] = "base64",
    ) -> Response:
        try:
            job = store.get_job_record(job_id)
            res = store.get_job_markdown(job_id, image_mode=image_mode)
            md_name = f"{job.md_path.stem}.md"
            return Response(
                content=res.markdown_text,
                media_type="text/markdown; charset=utf-8",
                headers={"Content-Disposition": f'attachment; filename="{md_name}"'},
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/jobs/{job_id}/assets")
    async def upload_job_asset(
        job_id: str,
        file: UploadFile = File(...),
    ) -> dict:
        try:
            job = store.get_job_record(job_id)
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc

        raw_name = Path(file.filename or "capture.png").name
        safe_name = "".join(c if (c.isalnum() or c in "._-") else "_" for c in raw_name) or "capture.png"
        if not safe_name.lower().endswith((".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp")):
            safe_name = f"{safe_name}.png"

        data = await file.read()
        if not data:
            raise HTTPException(status_code=400, detail="Empty asset upload")

        job.assets_dir.mkdir(parents=True, exist_ok=True)
        out_path = job.assets_dir / safe_name
        out_path.write_bytes(data)
        return {
            "filename": safe_name,
            "markdown_path": f"./assets/{safe_name}",
            "url": f"/api/jobs/{job_id}/assets/{safe_name}",
        }

    @app.get("/api/jobs/{job_id}/assets/{filename}")
    def get_job_asset(job_id: str, filename: str) -> FileResponse:
        try:
            asset_path = store.resolve_job_asset_path(job_id, filename)
            media_type = mimetypes.guess_type(asset_path.name)[0] or "application/octet-stream"
            return FileResponse(asset_path, media_type=media_type)
        except (KeyError, FileNotFoundError) as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/jobs/{job_id}/export-markdown-to")
    def export_markdown(job_id: str, req: ExportMarkdownRequest) -> dict:
        try:
            return store.export_markdown_to(
                job_id,
                req.destination_path,
                image_mode=req.image_mode,
                override_markdown=req.override_markdown,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/jobs/{job_id}/export-rtf-to")
    def export_rtf(job_id: str, req: ExportRtfRequest) -> dict:
        try:
            return store.export_rtf_to(
                job_id,
                req.destination_path,
                override_markdown=req.override_markdown,
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except Exception as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.post("/api/jobs/{job_id}/download-rtf")
    def download_rtf(job_id: str, req: DownloadRtfRequest | None = None) -> Response:
        try:
            job = store.get_job_record(job_id)
            res = store.compile_job_rtf(
                job_id,
                override_markdown=req.override_markdown if req else None,
            )
            rtf_name = f"{job.md_path.stem}.rtf"
            return Response(
                content=res.rtf_text.encode("ascii", errors="strict"),
                media_type="application/rtf",
                headers={"Content-Disposition": f'attachment; filename="{rtf_name}"'},
            )
        except KeyError as exc:
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    @app.get("/api/models", response_model=ModelsOverviewResponse)
    def get_models() -> ModelsOverviewResponse:
        return ModelsOverviewResponse(
            hardware=detect_hardware(),
            models=inspect_local_models(),
            warmup_status=store.warmup_status,  # type: ignore[arg-type]
            warmup_message=store.warmup_message,
        )

    @app.post("/api/models/warmup")
    def warmup_models() -> dict[str, str]:
        return store.trigger_model_warmup()

    return app


def run_cli() -> None:
    parser = argparse.ArgumentParser(description="한글담 (Hangeuldam) Local FastAPI Sidecar")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=18765)
    args = parser.parse_args()
    app = create_app()
    uvicorn.run(app, host=args.host, port=args.port, log_level="info")


if __name__ == "__main__":
    run_cli()
