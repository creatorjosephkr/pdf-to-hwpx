"""MinerU (mineru / magic-pdf) local PDF-to-Markdown adapter.

Supports both MinerU 2.x (`mineru` CLI) and MinerU 1.x (`magic-pdf` CLI)
when installed in the local environment.
"""

from __future__ import annotations

import importlib.metadata
import importlib.util
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Callable

from pdf_convert_engine.ir.schema import PreflightReport
from pdf_convert_engine.parsers.marker_adapter import (
    ExternalConvertResult,
    _copy_and_rewrite_images,
    build_external_result,
)

MINERU_INSTALL_CMD = "pip install -U mineru"


def _resolve_cli(name: str) -> str | None:
    """Locate a CLI binary on PATH, next to sys.executable, or in common user bin dirs."""
    found = shutil.which(name)
    if found:
        return found
    exe_names = [name, f"{name}.exe"] if sys.platform == "win32" else [name]
    search_dirs = [
        Path(sys.executable).parent,
        Path.home() / ".local" / "bin",
        Path("/opt/homebrew/bin"),
        Path("/usr/local/bin"),
    ]
    for d in search_dirs:
        for exe in exe_names:
            cand = d / exe
            if cand.exists() and cand.is_file():
                return str(cand)
    return None


def check_mineru_available() -> dict[str, object]:
    """Return installation status metadata for MinerU."""
    mineru_kit_cli = _resolve_cli("mineru-kit")
    mineru_cli = _resolve_cli("mineru")
    magic_cli = _resolve_cli("magic-pdf")
    has_mineru = importlib.util.find_spec("mineru") is not None
    has_magic = importlib.util.find_spec("magic_pdf") is not None

    version: str | None = None
    for pkg in ("mineru", "magic-pdf"):
        try:
            version = importlib.metadata.version(pkg)
            break
        except importlib.metadata.PackageNotFoundError:
            continue

    available = bool(mineru_kit_cli or mineru_cli or magic_cli or has_mineru or has_magic)
    cli_path = mineru_kit_cli or mineru_cli or magic_cli
    if mineru_kit_cli:
        cli_kind = "mineru-kit"
    elif mineru_cli:
        cli_kind = "mineru"
    elif magic_cli:
        cli_kind = "magic-pdf"
    elif has_mineru:
        cli_kind = "mineru_module"
    elif has_magic:
        cli_kind = "magic_module"
    else:
        cli_kind = None

    return {
        "available": available,
        "version": version,
        "cli": cli_path,
        "cli_kind": cli_kind,
        "install_command": MINERU_INSTALL_CMD,
    }


def _supports_parse_subcommand(cli_path: str) -> bool:
    """Return True for newer MinerU CLI that uses `mineru parse <path> -o <out>`."""
    try:
        proc = subprocess.run(
            [cli_path, "--help"],
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        help_text = f"{proc.stdout or ''}\n{proc.stderr or ''}"
        return "parse" in help_text and "Commands" in help_text
    except Exception:
        return False


def convert_pdf_with_mineru(
    pdf_path: Path,
    preflight: PreflightReport,
    assets_dir: Path,
    page_range: tuple[int, int] | None = None,
    progress_cb: Callable[[int, str], None] | None = None,
) -> ExternalConvertResult:
    """Convert a PDF file to Markdown using MinerU (`mineru parse`, legacy `mineru`, or `magic-pdf`)."""
    status = check_mineru_available()
    cli_path = status.get("cli")
    cli_kind = status.get("cli_kind")

    if not status["available"] or not cli_kind:
        raise RuntimeError(
            "MinerU 엔진(mineru / magic-pdf)이 설치되어 있지 않습니다.\n"
            f"터미널에서 `{MINERU_INSTALL_CMD}` 명령으로 설치한 뒤 다시 시도해 주세요.\n"
            "또는 왼쪽 '기본' 버튼을 눌러 Docling 엔진으로 전환할 수 있습니다."
        )

    if progress_cb:
        progress_cb(25, "MinerU 모델 준비 및 PDF 분석 중...")

    with tempfile.TemporaryDirectory(prefix="mineru_out_") as tmp_dir:
        tmp_path = Path(tmp_dir)
        out_md_file = tmp_path / "output.md"
        if isinstance(cli_path, str) and cli_path:
            if cli_kind == "mineru-kit":
                pages_spec = (
                    f"{page_range[0]}-{page_range[1]}"
                    if page_range is not None
                    else "all"
                )
                cmd = [
                    cli_path,
                    "parse",
                    str(pdf_path),
                    "-o",
                    str(tmp_path),
                    "-f",
                    "markdown",
                    "--tier",
                    "basic",
                    "-p",
                    pages_spec,
                ]
            else:
                use_parse_subcmd = cli_kind == "mineru" and _supports_parse_subcommand(cli_path)
                if use_parse_subcmd:
                    pages_spec = (
                        f"{page_range[0]}-{page_range[1]}"
                        if page_range is not None
                        else "all"
                    )
                    cmd = [
                        cli_path,
                        "parse",
                        str(pdf_path),
                        "-p",
                        pages_spec,
                        "-f",
                        "markdown",
                        "--force",
                        "--no-marker",
                        "--wait",
                        "300",
                        "-o",
                        str(out_md_file),
                    ]
                elif cli_kind == "mineru":
                    cmd = [cli_path, "-p", str(pdf_path), "-o", str(tmp_path)]
                    if page_range is not None:
                        start_idx = max(0, page_range[0] - 1)
                        end_idx = max(start_idx, page_range[1] - 1)
                        cmd.extend(["-s", str(start_idx), "-e", str(end_idx)])
                else:
                    cmd = [cli_path, "-p", str(pdf_path), "-o", str(tmp_path), "-m", "auto"]
                    if page_range is not None:
                        start_idx = max(0, page_range[0] - 1)
                        end_idx = max(start_idx, page_range[1] - 1)
                        cmd.extend(["-s", str(start_idx), "-e", str(end_idx)])
        elif cli_kind == "mineru_module":
            pages_spec = (
                f"{page_range[0]}-{page_range[1]}"
                if page_range is not None
                else "all"
            )
            cmd = [
                sys.executable,
                "-m",
                "mineru.cli.client",
                "parse",
                str(pdf_path),
                "-p",
                pages_spec,
                "-f",
                "markdown",
                "--force",
                "--no-marker",
                "--wait",
                "300",
                "-o",
                str(out_md_file),
            ]
        else:
            cmd = [sys.executable, "-m", "magic_pdf.tools.cli", "-p", str(pdf_path), "-o", str(tmp_path), "-m", "auto"]
            if page_range is not None:
                start_idx = max(0, page_range[0] - 1)
                end_idx = max(start_idx, page_range[1] - 1)
                cmd.extend(["-s", str(start_idx), "-e", str(end_idx)])

        if progress_cb:
            progress_cb(45, "MinerU 변환 실행 중 (최초 실행 시 모델 다운로드로 시간이 걸릴 수 있음)...")

        proc = subprocess.run(cmd, capture_output=True, text=True, check=False)
        combined = f"{proc.stdout or ''}\n{proc.stderr or ''}"
        if (
            proc.returncode != 0
            and isinstance(cli_path, str)
            and cli_path
            and "server is not running" in combined.lower()
        ):
            if progress_cb:
                progress_cb(40, "MinerU 로컬 서버 자동 시작 중...")
            start_proc = subprocess.run(
                [cli_path, "server", "start"],
                capture_output=True,
                text=True,
                check=False,
                timeout=180,
            )
            if start_proc.returncode != 0:
                detail = (start_proc.stderr or start_proc.stdout or "").strip()
                raise RuntimeError(
                    f"MinerU 로컬 서버 자동 시작에 실패했습니다 (code {start_proc.returncode}).\n{detail[-800:]}"
                )
            if progress_cb:
                progress_cb(55, "MinerU 변환 실행 중...")
            proc = subprocess.run(cmd, capture_output=True, text=True, check=False)

        if proc.returncode != 0:
            detail = (proc.stderr or proc.stdout or "").strip()
            raise RuntimeError(
                f"MinerU 실행 중 오류가 발생했습니다 (code {proc.returncode}).\n{detail[-800:]}"
            )

        if out_md_file.exists() and out_md_file.is_file():
            md_file = out_md_file
            md_text = md_file.read_text(encoding="utf-8", errors="replace")
        else:
            md_files = sorted(tmp_path.rglob("*.md"))
            if md_files:
                md_file = md_files[0]
                md_text = md_file.read_text(encoding="utf-8", errors="replace")
            elif (proc.stdout or "").strip():
                md_file = out_md_file
                md_text = proc.stdout
            else:
                raise RuntimeError("MinerU 변환 결과 마크다운(.md) 파일을 찾을 수 없습니다.")

        if progress_cb:
            progress_cb(82, "MinerU 이미지 및 마크다운 정리 중...")

        rewritten_md, assets_copied = _copy_and_rewrite_images(
            md_text,
            search_dirs=[md_file.parent, tmp_path],
            assets_dir=assets_dir,
            prefix="mineru",
        )

    return build_external_result(
        parser_name="mineru",
        pdf_path=pdf_path,
        preflight=preflight,
        markdown_text=rewritten_md,
        assets_dir=assets_dir,
        assets_copied=assets_copied,
        page_range=page_range,
    )
