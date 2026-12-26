"""Marker (marker-pdf) local PDF-to-Markdown adapter.

Supports both Marker's CLI (`marker_single`) and Python API (`marker.converters.pdf.PdfConverter`)
when `marker-pdf` is installed in the local environment.
"""

from __future__ import annotations

import importlib.metadata
import importlib.util
import os
import re
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

from pdf_convert_engine.ir.schema import (
    BBox,
    DocumentIR,
    LayoutBand,
    MarginBox,
    PageIR,
    PreflightReport,
)

MARKER_INSTALL_CMD = "pip install marker-pdf"

_MD_IMAGE_RE = re.compile(r"!\[([^\]]*)\]\(([^)]+)\)")
_HTML_IMG_RE = re.compile(r'(<img\b[^>]*?\bsrc=["\'])([^"\']+)(["\'])', re.IGNORECASE)


@dataclass
class ExternalConvertResult:
    markdown_text: str
    ir: DocumentIR
    headings: int
    tables: int
    figures: int
    formulas: int
    callouts: int
    assets_copied: int


def check_marker_available() -> dict[str, object]:
    """Return installation status metadata for Marker."""
    cli_path = shutil.which("marker_single")
    if not cli_path:
        exe_names = ["marker_single", "marker_single.exe"] if sys.platform == "win32" else ["marker_single"]
        for d in (
            Path(sys.executable).parent,
            Path.home() / ".local" / "bin",
            Path("/opt/homebrew/bin"),
            Path("/usr/local/bin"),
        ):
            for exe in exe_names:
                cand = d / exe
                if cand.exists() and cand.is_file():
                    cli_path = str(cand)
                    break
            if cli_path:
                break
    has_module = importlib.util.find_spec("marker") is not None
    version: str | None = None
    if has_module:
        try:
            version = importlib.metadata.version("marker-pdf")
        except importlib.metadata.PackageNotFoundError:
            version = None
    available = bool(cli_path or has_module)
    return {
        "available": available,
        "version": version,
        "cli": cli_path,
        "install_command": MARKER_INSTALL_CMD,
    }


def _copy_and_rewrite_images(
    markdown_text: str,
    search_dirs: list[Path],
    assets_dir: Path,
    prefix: str,
) -> tuple[str, int]:
    """Copy local images referenced in Markdown into `assets_dir` and rewrite paths to `./assets/<file>`."""
    assets_dir.mkdir(parents=True, exist_ok=True)
    copied_map: dict[str, str] = {}
    copied_count = 0

    def _resolve_and_copy(raw_path: str) -> str:
        nonlocal copied_count
        cleaned = raw_path.strip().strip("<>").strip()
        if not cleaned or cleaned.startswith(("http://", "https://", "data:", "./assets/", "assets/")):
            return raw_path
        if cleaned in copied_map:
            return copied_map[cleaned]

        candidate: Path | None = None
        raw_p = Path(cleaned)
        if raw_p.is_absolute() and raw_p.exists() and raw_p.is_file():
            candidate = raw_p
        else:
            for base in search_dirs:
                p = (base / cleaned).resolve()
                if p.exists() and p.is_file():
                    candidate = p
                    break
            if candidate is None:
                fname = raw_p.name
                for base in search_dirs:
                    matches = list(base.rglob(fname))
                    if matches and matches[0].is_file():
                        candidate = matches[0]
                        break

        if candidate is None:
            return raw_path

        safe_name = f"{prefix}_{copied_count + 1}_{candidate.name}"
        safe_name = re.sub(r"[^A-Za-z0-9._-]", "_", safe_name)
        dest = assets_dir / safe_name
        shutil.copy2(candidate, dest)
        copied_count += 1
        rel = f"./assets/{safe_name}"
        copied_map[cleaned] = rel
        return rel

    def _sub_md(match: re.Match[str]) -> str:
        alt, path = match.group(1), match.group(2)
        return f"![{alt}]({_resolve_and_copy(path)})"

    def _sub_html(match: re.Match[str]) -> str:
        return f"{match.group(1)}{_resolve_and_copy(match.group(2))}{match.group(3)}"

    out = _MD_IMAGE_RE.sub(_sub_md, markdown_text)
    out = _HTML_IMG_RE.sub(_sub_html, out)
    return out, copied_count


def build_external_result(
    parser_name: str,
    pdf_path: Path,
    preflight: PreflightReport,
    markdown_text: str,
    assets_dir: Path,
    assets_copied: int,
    page_range: tuple[int, int] | None = None,
) -> ExternalConvertResult:
    """Wrap raw Markdown output from Marker/MinerU into canonical DocumentIR + stats."""
    start_page, end_page = page_range or (1, max(1, preflight.page_count))
    pages_ir: list[PageIR] = []
    for pno in range(start_page, end_page + 1):
        idx = pno - 1
        pw, ph = (
            preflight.page_sizes_pt[idx]
            if 0 <= idx < len(preflight.page_sizes_pt)
            else (595.28, 841.89)
        )
        pages_ir.append(
            PageIR(
                page_no=pno,
                width_pt=round(float(pw), 2),
                height_pt=round(float(ph), 2),
                margins=MarginBox(top=24.0, bottom=24.0, left=36.0, right=36.0),
                is_scanned=(preflight.scanned_pages > 0),
                has_broken_unicode=False,
                bands=[
                    LayoutBand(
                        columns=1,
                        blocks=[],
                    )
                ],
            )
        )

    final_md = markdown_text.strip() + "\n" if markdown_text.strip() else ""
    headings = len(re.findall(r"(?m)^#{1,6}\s+", final_md))
    tables = len(re.findall(r"<table\b", final_md, re.IGNORECASE)) + len(
        re.findall(r"(?m)^\|(?:\s*:?-+:?\s*\|)+\s*$", final_md)
    )
    figures = len(re.findall(r"<img\b|!\[[^\]]*\]\(", final_md, re.IGNORECASE))
    formulas = len(re.findall(r"\$\$[\s\S]+?\$\$", final_md))
    callouts = len(re.findall(r"(?m)^>\s+", final_md))

    ir = DocumentIR(
        source_path=str(pdf_path.resolve()),
        parser_name=parser_name,
        preflight=preflight,
        pages=pages_ir,
        assets_dir=str(assets_dir),
    )
    return ExternalConvertResult(
        markdown_text=final_md,
        ir=ir,
        headings=headings,
        tables=tables,
        figures=figures,
        formulas=formulas,
        callouts=callouts,
        assets_copied=assets_copied,
    )


def _ensure_numpy_compat() -> None:
    """Restore removed NumPy 1.x aliases (e.g. np.long) for compatibility with older Marker deps."""
    try:
        import numpy as np

        if not hasattr(np, "long"):
            setattr(np, "long", int)
        if not hasattr(np, "ulong"):
            setattr(np, "ulong", int)
    except Exception:
        pass


def _build_numpy_compat_env(compat_dir: Path) -> dict[str, str]:
    """Create a temporary sitecustomize.py shim so `marker_single` subprocess gets np.long."""
    shim = compat_dir / "sitecustomize.py"
    shim.write_text(
        "try:\n"
        "    import numpy as _np\n"
        "    if not hasattr(_np, 'long'):\n"
        "        _np.long = int\n"
        "    if not hasattr(_np, 'ulong'):\n"
        "        _np.ulong = int\n"
        "except Exception:\n"
        "    pass\n",
        encoding="utf-8",
    )
    env = os.environ.copy()
    existing_pp = env.get("PYTHONPATH", "")
    env["PYTHONPATH"] = (
        f"{compat_dir}{os.pathsep}{existing_pp}" if existing_pp else str(compat_dir)
    )
    return env


def convert_pdf_with_marker(
    pdf_path: Path,
    preflight: PreflightReport,
    assets_dir: Path,
    page_range: tuple[int, int] | None = None,
    progress_cb: Callable[[int, str], None] | None = None,
) -> ExternalConvertResult:
    """Convert a PDF file to Markdown using Marker (`marker-pdf`)."""
    status = check_marker_available()
    if not status["available"]:
        raise RuntimeError(
            "Marker 엔진(marker-pdf)이 설치되어 있지 않습니다.\n"
            f"터미널에서 `{MARKER_INSTALL_CMD}` 명령으로 설치한 뒤 다시 시도해 주세요.\n"
            "또는 왼쪽 '기본' 버튼을 눌러 Docling 엔진으로 전환할 수 있습니다."
        )

    if progress_cb:
        progress_cb(25, "Marker 모델 준비 및 PDF 분석 중...")

    with tempfile.TemporaryDirectory(prefix="marker_out_") as tmp_dir:
        tmp_path = Path(tmp_dir)
        md_text = ""
        search_dirs: list[Path] = [tmp_path]
        cli_path = status.get("cli")

        if isinstance(cli_path, str) and cli_path:
            cmd = [
                cli_path,
                str(pdf_path),
                "--output_dir",
                str(tmp_path),
                "--output_format",
                "markdown",
            ]
            if page_range is not None:
                start_idx = max(0, page_range[0] - 1)
                end_idx = max(start_idx, page_range[1] - 1)
                page_spec = ",".join(str(i) for i in range(start_idx, end_idx + 1))
                cmd.extend(["--page_range", page_spec])

            if progress_cb:
                progress_cb(45, "Marker 변환 실행 중 (최초 실행 시 모델 다운로드로 시간이 걸릴 수 있음)...")

            compat_dir = tmp_path / "_pycompat"
            compat_dir.mkdir(parents=True, exist_ok=True)
            env = _build_numpy_compat_env(compat_dir)
            proc = subprocess.run(cmd, capture_output=True, text=True, check=False, env=env)
            if proc.returncode != 0:
                detail = (proc.stderr or proc.stdout or "").strip()
                raise RuntimeError(
                    f"Marker 실행 중 오류가 발생했습니다 (code {proc.returncode}).\n{detail[-800:]}"
                )

            md_files = sorted(tmp_path.rglob("*.md"))
            if not md_files:
                raise RuntimeError("Marker 변환 결과 마크다운(.md) 파일을 찾을 수 없습니다.")
            md_file = md_files[0]
            md_text = md_file.read_text(encoding="utf-8", errors="replace")
            search_dirs.insert(0, md_file.parent)
        else:
            # Fallback to Marker Python API
            if progress_cb:
                progress_cb(45, "Marker Python API 변환 실행 중...")
            _ensure_numpy_compat()
            from marker.converters.pdf import PdfConverter  # type: ignore[import-not-found]
            from marker.models import create_model_dict  # type: ignore[import-not-found]
            from marker.output import text_from_rendered  # type: ignore[import-not-found]

            converter = PdfConverter(artifact_dict=create_model_dict())
            rendered = converter(str(pdf_path))
            text, _ext, images = text_from_rendered(rendered)
            md_text = str(text or "")
            if isinstance(images, dict):
                for img_name, img_obj in images.items():
                    out_img = tmp_path / Path(str(img_name)).name
                    if hasattr(img_obj, "save"):
                        img_obj.save(out_img)

        if progress_cb:
            progress_cb(82, "Marker 이미지 및 마크다운 정리 중...")

        rewritten_md, assets_copied = _copy_and_rewrite_images(
            md_text,
            search_dirs=search_dirs,
            assets_dir=assets_dir,
            prefix="marker",
        )

    return build_external_result(
        parser_name="marker",
        pdf_path=pdf_path,
        preflight=preflight,
        markdown_text=rewritten_md,
        assets_dir=assets_dir,
        assets_copied=assets_copied,
        page_range=page_range,
    )
