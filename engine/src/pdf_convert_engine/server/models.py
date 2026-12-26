"""Pydantic v2 API request and response schemas for the Markdown Sidecar server."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from pdf_convert_engine.ir.schema import DocumentIR, PreflightReport


class HardwareInfo(BaseModel):
    os: str
    arch: str
    accelerator: Literal["mps", "cuda", "cpu"]
    accelerator_label: str
    python_version: str
    docling_version: str
    apple_vision_available: bool = False


class ModelStatusItem(BaseModel):
    id: str
    name: str
    role: str
    license: str
    installed: bool
    size_mb: float
    cache_path: str | None = None
    description: str


class ModelsOverviewResponse(BaseModel):
    hardware: HardwareInfo
    models: list[ModelStatusItem]
    warmup_status: Literal["idle", "running", "completed", "failed"] = "idle"
    warmup_message: str | None = None


class OpenPathRequest(BaseModel):
    pdf_path: str
    pages: str | None = None
    display_name: str | None = None


class SessionResponse(BaseModel):
    session_id: str
    file_name: str
    pdf_path: str
    preflight: PreflightReport


class ConvertRequest(BaseModel):
    session_id: str
    parser: Literal["docling", "marker", "mineru", "fallback"] = "docling"
    vision_engine: Literal["apple_vision", "gemini", "ollama", "local"] = "local"
    gemini_api_key: str | None = None
    gemini_model: str = "gemini-3.5-flash-lite"
    gemini_thinking_level: str = "high"
    ollama_url: str = "http://localhost:11434"
    ollama_model: str = "gemma4:e4b"
    image_mode: Literal["folder", "base64", "none"] = "folder"
    complex_table_html: bool = True
    include_frontmatter: bool = True
    force_ocr: bool = False
    enable_formula_enrichment: bool = True
    pages: str | None = None


class GeminiTestRequest(BaseModel):
    api_key: str
    model: str = "gemini-3.5-flash-lite"
    thinking_level: str = "high"


class GeminiTestResponse(BaseModel):
    ok: bool
    message: str


class OllamaModelsRequest(BaseModel):
    base_url: str = "http://localhost:11434"


class OllamaModelsResponse(BaseModel):
    ok: bool
    models: list[str]
    message: str


class OllamaTestRequest(BaseModel):
    base_url: str = "http://localhost:11434"
    model: str = "gemma4:e4b"


class ReconvertPageRequest(BaseModel):
    page_no: int = Field(ge=1)
    force_ocr: bool = True
    parser: Literal["docling", "marker", "mineru", "fallback"] | None = None


class ParserStatusItem(BaseModel):
    id: Literal["docling", "marker", "mineru"]
    available: bool
    version: str | None = None
    install_command: str
    install_path: str | None = None
    cli_path: str | None = None
    install_status: Literal["idle", "running", "completed", "failed"] = "idle"
    install_action: Literal["none", "install", "uninstall", "reinstall"] = "none"
    install_message: str = ""
    install_error: str | None = None


class ParserInstallRequest(BaseModel):
    parser_id: Literal["docling", "marker", "mineru"]


class ParserInstallResponse(BaseModel):
    id: Literal["docling", "marker", "mineru"]
    status: Literal["idle", "running", "completed", "failed"]
    action: Literal["none", "install", "uninstall", "reinstall"] = "none"
    message: str = ""
    error: str | None = None


class ModelCacheDirRequest(BaseModel):
    model_cache_dir: str | None = None


class ModelCacheDirResponse(BaseModel):
    model_cache_dir: str | None = None
    default_model_cache_dir: str


class ParsersStatusResponse(BaseModel):
    docling: ParserStatusItem
    marker: ParserStatusItem
    mineru: ParserStatusItem
    model_cache_dir: str | None = None
    default_model_cache_dir: str = ""


class MarkdownStats(BaseModel):
    char_count: int = 0
    headings: int = 0
    tables: int = 0
    figures: int = 0
    formulas: int = 0
    callouts: int = 0
    assets_copied: int = 0


class MarkdownPreviewResponse(BaseModel):
    markdown: str
    stats: MarkdownStats


class ExportMarkdownRequest(BaseModel):
    destination_path: str
    image_mode: Literal["folder", "base64", "none"] = "folder"
    override_markdown: str | None = None


class ExportRtfRequest(BaseModel):
    destination_path: str
    override_markdown: str | None = None


class DownloadRtfRequest(BaseModel):
    override_markdown: str | None = None


class JobStatusResponse(BaseModel):
    job_id: str
    session_id: str
    status: Literal["queued", "running", "completed", "failed", "cancelled"]
    progress_pct: int = Field(ge=0, le=100)
    stage: str
    error: str | None = None
    options: ConvertRequest
    markdown: str | None = None
    stats: MarkdownStats | None = None
    ir: DocumentIR | None = None
    md_path: str | None = None


class UpdateCheckResponse(BaseModel):
    status: Literal["update_available", "up_to_date", "no_release", "error"]
    current_version: str
    latest_version: str | None = None
    has_update: bool = False
    release_name: str | None = None
    release_notes: str | None = None
    published_at: str | None = None
    release_url: str
    download_url: str | None = None
    repo_url: str
    checked_at: str
    message: str
