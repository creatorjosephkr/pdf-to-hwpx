"""Background installer/uninstaller and model cache path config for local PDF parsers."""

from __future__ import annotations

import importlib.util
import json
import os
import shutil
import subprocess
import sys
import threading
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal

ParserId = Literal["docling", "marker", "mineru"]

_PACKAGES: dict[ParserId, list[str]] = {
    "docling": ["docling"],
    "marker": ["marker-pdf"],
    "mineru": ["mineru"],
}

_MODULE_NAMES: dict[ParserId, tuple[str, ...]] = {
    "docling": ("docling",),
    "marker": ("marker",),
    "mineru": ("mineru", "magic_pdf"),
}


def _config_path() -> Path:
    base = Path(os.environ.get("PDF_CONVERT_DATA_DIR", Path.home() / ".cache" / "pdf-convert"))
    base.mkdir(parents=True, exist_ok=True)
    return base / "parser_config.json"


def get_default_model_cache_dir() -> str:
    return str(Path.home() / ".cache" / "huggingface")


def load_model_cache_dir() -> str | None:
    cfg = _config_path()
    if not cfg.exists():
        return None
    try:
        data = json.loads(cfg.read_text(encoding="utf-8"))
        val = data.get("model_cache_dir")
        if isinstance(val, str) and val.strip():
            return val.strip()
    except Exception:
        pass
    return None


def apply_model_cache_env(cache_dir: str | None) -> None:
    """Apply user-configured model cache directory to process environment variables."""
    if not cache_dir:
        return
    base = Path(cache_dir).expanduser().resolve()
    hf_dir = base / "huggingface"
    torch_dir = base / "torch"
    ms_dir = base / "modelscope"
    for d in (base, hf_dir, torch_dir, ms_dir):
        d.mkdir(parents=True, exist_ok=True)

    os.environ["HF_HOME"] = str(hf_dir)
    os.environ["HUGGINGFACE_HUB_CACHE"] = str(hf_dir / "hub")
    os.environ["TORCH_HOME"] = str(torch_dir)
    os.environ["MODELSCOPE_CACHE"] = str(ms_dir)
    os.environ["SURYA_MODEL_CACHE_DIR"] = str(base / "surya")


def save_model_cache_dir(cache_dir: str | None) -> str | None:
    cfg = _config_path()
    cleaned = cache_dir.strip() if isinstance(cache_dir, str) and cache_dir.strip() else None
    if cleaned is not None:
        resolved = str(Path(cleaned).expanduser().resolve())
        apply_model_cache_env(resolved)
        cleaned = resolved
    data: dict[str, object] = {}
    if cfg.exists():
        try:
            loaded = json.loads(cfg.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                data = loaded
        except Exception:
            data = {}
    data["model_cache_dir"] = cleaned
    cfg.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return cleaned


def get_parser_install_path(parser_id: ParserId) -> str | None:
    """Return the filesystem directory where the parser Python package is installed."""
    for mod in _MODULE_NAMES[parser_id]:
        try:
            spec = importlib.util.find_spec(mod)
        except Exception:
            spec = None
        if spec is None:
            continue
        if spec.submodule_search_locations:
            first = next(iter(spec.submodule_search_locations), None)
            if first:
                return str(Path(first).resolve())
        if spec.origin:
            return str(Path(spec.origin).resolve().parent)
    return None


@dataclass
class InstallTaskState:
    status: Literal["idle", "running", "completed", "failed"] = "idle"
    action: Literal["none", "install", "uninstall", "reinstall"] = "none"
    message: str = ""
    error: str | None = None
    lines: list[str] = field(default_factory=list)


class ParserInstaller:
    """Thread-safe background package installer/uninstaller targeting the current Python env."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._states: dict[ParserId, InstallTaskState] = {
            "docling": InstallTaskState(),
            "marker": InstallTaskState(),
            "mineru": InstallTaskState(),
        }

    def get_state(self, parser_id: ParserId) -> InstallTaskState:
        with self._lock:
            st = self._states[parser_id]
            return InstallTaskState(
                status=st.status,
                action=st.action,
                message=st.message,
                error=st.error,
                lines=list(st.lines[-20:]),
            )

    def _find_uv(self) -> str | None:
        exe_name = "uv.exe" if sys.platform == "win32" else "uv"
        found = shutil.which("uv")
        if found:
            return found
        py_path = Path(sys.executable).resolve()
        candidates: list[Path] = []
        # App-local self-contained runtime bin: <engine-runtime>/bin/uv(.exe)
        for parent in py_path.parents[:4]:
            candidates.append(parent / "bin" / exe_name)
        if sys.platform == "win32":
            up = os.environ.get("USERPROFILE")
            la = os.environ.get("LOCALAPPDATA")
            if up:
                candidates.append(Path(up) / ".local" / "bin" / exe_name)
                candidates.append(Path(up) / ".cargo" / "bin" / exe_name)
            if la:
                candidates.append(Path(la) / "Programs" / "uv" / exe_name)
        else:
            candidates.extend(
                [
                    Path("/opt/homebrew/bin/uv"),
                    Path("/usr/local/bin/uv"),
                    Path.home() / ".local" / "bin" / exe_name,
                    Path.home() / ".cargo" / "bin" / exe_name,
                ]
            )
        for cand in candidates:
            if cand.exists() and cand.is_file():
                return str(cand)
        return None

    def _build_install_cmd(self, parser_id: ParserId, force_reinstall: bool = False) -> list[str]:
        pkgs = _PACKAGES[parser_id]
        uv_bin = self._find_uv()
        if uv_bin:
            cmd = [uv_bin, "pip", "install", "--python", sys.executable, "-U"]
            if force_reinstall:
                cmd.append("--reinstall")
            return [*cmd, *pkgs]
        cmd = [sys.executable, "-m", "pip", "install", "-U"]
        if force_reinstall:
            cmd.append("--force-reinstall")
        return [*cmd, *pkgs]

    def _build_uninstall_cmd(self, parser_id: ParserId) -> list[str]:
        pkgs = _PACKAGES[parser_id]
        uv_bin = self._find_uv()
        if uv_bin:
            return [uv_bin, "pip", "uninstall", "--python", sys.executable, *pkgs]
        return [sys.executable, "-m", "pip", "uninstall", "-y", *pkgs]

    def _start_task(
        self,
        parser_id: ParserId,
        action: Literal["install", "uninstall", "reinstall"],
        label: str,
    ) -> InstallTaskState:
        with self._lock:
            cur = self._states[parser_id]
            if cur.status == "running":
                return InstallTaskState(
                    status=cur.status,
                    action=cur.action,
                    message=cur.message,
                    error=cur.error,
                    lines=list(cur.lines[-20:]),
                )
            self._states[parser_id] = InstallTaskState(
                status="running",
                action=action,
                message=label,
                error=None,
                lines=[],
            )

        thread = threading.Thread(
            target=self._run_action,
            args=(parser_id, action),
            daemon=True,
            name=f"{action}-{parser_id}",
        )
        thread.start()
        return self.get_state(parser_id)

    def start_install(self, parser_id: ParserId) -> InstallTaskState:
        return self._start_task(parser_id, "install", f"{parser_id} 설치 준비 중...")

    def start_uninstall(self, parser_id: ParserId) -> InstallTaskState:
        return self._start_task(parser_id, "uninstall", f"{parser_id} 삭제 준비 중...")

    def start_reinstall(self, parser_id: ParserId) -> InstallTaskState:
        return self._start_task(parser_id, "reinstall", f"{parser_id} 재설치 준비 중...")

    def _run_cmd(self, parser_id: ParserId, cmd: list[str]) -> int:
        with self._lock:
            st = self._states[parser_id]
            st.lines.append(f"$ {' '.join(cmd)}")

        proc = subprocess.Popen(
            cmd,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            bufsize=1,
        )
        assert proc.stdout is not None
        for raw_line in proc.stdout:
            line = raw_line.strip()
            if not line:
                continue
            with self._lock:
                st = self._states[parser_id]
                st.lines.append(line)
                if len(st.lines) > 100:
                    st.lines = st.lines[-100:]
                st.message = line[:160]
        return proc.wait()

    def _run_action(
        self,
        parser_id: ParserId,
        action: Literal["install", "uninstall", "reinstall"],
    ) -> None:
        try:
            if action == "uninstall":
                with self._lock:
                    self._states[parser_id].message = f"{' '.join(_PACKAGES[parser_id])} 삭제 중..."
                rc = self._run_cmd(parser_id, self._build_uninstall_cmd(parser_id))
                done_msg = f"{parser_id} 삭제 완료"
            elif action == "reinstall":
                with self._lock:
                    self._states[parser_id].message = f"{' '.join(_PACKAGES[parser_id])} 재설치 중..."
                self._run_cmd(parser_id, self._build_uninstall_cmd(parser_id))
                rc = self._run_cmd(parser_id, self._build_install_cmd(parser_id, force_reinstall=False))
                done_msg = f"{parser_id} 재설치 완료"
            else:
                with self._lock:
                    self._states[parser_id].message = f"{' '.join(_PACKAGES[parser_id])} 다운로드 및 설치 중..."
                rc = self._run_cmd(parser_id, self._build_install_cmd(parser_id, force_reinstall=False))
                done_msg = f"{parser_id} 설치 완료"

            if rc != 0:
                with self._lock:
                    st = self._states[parser_id]
                    st.status = "failed"
                    st.error = "\n".join(st.lines[-12:]) or f"작업이 코드 {rc}로 종료되었습니다."
                    st.message = f"작업 실패 (code {rc})"
                return

            with self._lock:
                st = self._states[parser_id]
                st.status = "completed"
                st.error = None
                st.message = done_msg
        except Exception as exc:
            with self._lock:
                st = self._states[parser_id]
                st.status = "failed"
                st.error = str(exc)
                st.message = "작업 중 오류가 발생했습니다."


parser_installer = ParserInstaller()
