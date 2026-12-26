import React, { useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  FolderOpen,
  Info,
  Loader2,
  RefreshCw,
  RotateCcw,
  Scale,
  Trash2,
  XCircle,
} from "lucide-react";
import { DraggableModal } from "./DraggableModal";
import { engineApi, pickOutputFolder } from "../api/client";
import type { Lang } from "../lib/i18n";
import type { InstallableEngineId, LocalEngineId, ParsersStatusResponse } from "../types/engine";

interface LocalEngineModalProps {
  open: boolean;
  lang: Lang;
  engineReady: boolean;
  selectedEngine: LocalEngineId;
  onSelect: (engine: LocalEngineId) => void;
  onClose: () => void;
}

interface EngineOptionMeta {
  id: InstallableEngineId;
  name: string;
  vendor: string;
  badgeKo: string;
  badgeEn: string;
  summaryKo: string;
  summaryEn: string;
  strengthsKo: string[];
  strengthsEn: string[];
  licenseCode: string;
  licenseNoteKo: string;
  licenseNoteEn: string;
  licenseTone: "safe" | "caution";
  installCmd: string;
}

const ENGINE_OPTIONS: EngineOptionMeta[] = [
  {
    id: "docling",
    name: "Docling",
    vendor: "IBM",
    badgeKo: "기본 내장 · 안정적",
    badgeEn: "Built-in · Stable",
    summaryKo: "표와 레이아웃 구조 추출이 안정적이며 CPU/MPS 로컬 환경에서 바로 사용할 수 있는 기본 엔진입니다.",
    summaryEn: "Reliable table and layout extraction, ready out-of-the-box on local CPU/MPS environments.",
    strengthsKo: [
      "복잡한 표 구조·셀 병합 인식 안정적",
      "RapidOCR 내장으로 스캔 PDF 대응 가능",
      "별도 추가 설치 없이 즉시 사용 가능",
    ],
    strengthsEn: [
      "Stable complex table & merged cell extraction",
      "Built-in RapidOCR for scanned PDFs",
      "Works immediately with no extra install",
    ],
    licenseCode: "MIT",
    licenseNoteKo: "MIT 라이선스 — 개인 및 상업적 사용·배포 제한이 거의 없습니다.",
    licenseNoteEn: "MIT License — permissive for both personal and commercial use.",
    licenseTone: "safe",
    installCmd: "pip install docling",
  },
  {
    id: "marker",
    name: "Marker",
    vendor: "Datalab",
    badgeKo: "고속 · 수식/서식 우수",
    badgeEn: "Fast · Rich Math/MD",
    summaryKo: "PDF를 깔끔한 Markdown으로 빠르게 변환하며 수식과 문서 서식 재현 품질이 뛰어납니다.",
    summaryEn: "Fast PDF-to-Markdown conversion with strong math and formatting fidelity (especially on GPU).",
    strengthsKo: [
      "마크다운 서식 및 수식(LaTeX) 변환 품질 우수",
      "GPU(MPS/CUDA) 환경에서 변환 속도가 빠름",
      "일반 보고서·논문·전자책 변환에 강점",
    ],
    strengthsEn: [
      "High-quality Markdown formatting and LaTeX math",
      "Fast throughput on GPU (MPS/CUDA)",
      "Great for reports, papers, and ebooks",
    ],
    licenseCode: "GPL-3.0 + 모델 별도",
    licenseNoteKo: "코드는 GPL-3.0이며, 모델 가중치는 별도 라이선스(일정 매출 초과·서비스 제공 시 상업 계약 필요)가 적용됩니다. 개인 로컬 사용에는 적합합니다.",
    licenseNoteEn: "Code is GPL-3.0; model weights have separate commercial terms for hosted/revenue use. Fine for personal local use.",
    licenseTone: "caution",
    installCmd: "pip install marker-pdf",
  },
  {
    id: "mineru",
    name: "MinerU",
    vendor: "OpenDataLab",
    badgeKo: "학술 논문 · 다단 특화",
    badgeEn: "Academic · Multi-column",
    summaryKo: "복잡한 학술 논문, 다단 레이아웃, 수식, 스캔 문서 복원력이 매우 뛰어난 엔진입니다.",
    summaryEn: "Strong recovery of complex academic papers, multi-column layouts, formulas, and scanned PDFs.",
    strengthsKo: [
      "다단 논문·수식·표·그림 레이아웃 복원력 최상급",
      "스캔 및 복잡한 학술 PDF 처리에 강함",
      "대용량 모델로 메모리/디스크 여유 필요",
    ],
    strengthsEn: [
      "Top-tier multi-column, math, table & figure recovery",
      "Excels on complex or scanned academic PDFs",
      "Requires more memory and disk for model weights",
    ],
    licenseCode: "AGPL-3.0",
    licenseNoteKo: "AGPL-3.0 라이선스 — 네트워크/온라인 서비스로 제공할 경우 소스 공개 의무가 발생합니다. 개인 로컬 전용 사용에는 문제없습니다.",
    licenseNoteEn: "AGPL-3.0 — requires source disclosure if offered as an online/network service. Fine for personal local use.",
    licenseTone: "caution",
    installCmd: "pip install -U mineru",
  },
];

export function getLocalEngineDisplayName(id: LocalEngineId, _lang: Lang = "ko"): string {
  if (id === "marker") return "Marker";
  if (id === "mineru") return "MinerU";
  return "Docling";
}

export const LocalEngineModal: React.FC<LocalEngineModalProps> = ({
  open,
  lang,
  engineReady,
  selectedEngine,
  onSelect,
  onClose,
}) => {
  const isEn = lang === "en";
  const [draft, setDraft] = useState<LocalEngineId>(selectedEngine);
  const [statuses, setStatuses] = useState<ParsersStatusResponse | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [installingId, setInstallingId] = useState<InstallableEngineId | null>(null);
  const [installError, setInstallError] = useState<{ id: InstallableEngineId; text: string } | null>(null);
  const [modelCacheDir, setModelCacheDir] = useState<string>("");
  const [defaultModelCacheDir, setDefaultModelCacheDir] = useState<string>("");
  const [savingPath, setSavingPath] = useState(false);
  const [pathNotice, setPathNotice] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  const fetchStatus = async (silent = false) => {
    if (!engineReady) return;
    if (!silent) setLoadingStatus(true);
    try {
      const res = await engineApi.getParsersStatus();
      setStatuses(res);
      if (typeof res.default_model_cache_dir === "string") {
        setDefaultModelCacheDir(res.default_model_cache_dir);
      }
      if (!silent || modelCacheDir === "") {
        setModelCacheDir(res.model_cache_dir || "");
      }
      const anyRunning = (["docling", "marker", "mineru"] as InstallableEngineId[]).find(
        (id) => res[id].install_status === "running",
      );
      setInstallingId(anyRunning ?? null);
    } catch {
      if (!silent) setStatuses(null);
    } finally {
      if (!silent) setLoadingStatus(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setDraft(selectedEngine);
    setInstallError(null);
    setPathNotice(null);
    if (engineReady) {
      void fetchStatus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedEngine, engineReady]);

  useEffect(() => {
    if (!open || !engineReady || !installingId) return;
    const timer = window.setInterval(() => {
      void fetchStatus(true);
    }, 1500);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, engineReady, installingId]);

  const runParserAction = async (
    id: InstallableEngineId,
    action: "install" | "uninstall" | "reinstall",
    e: React.MouseEvent,
  ) => {
    e.stopPropagation();
    if (!engineReady || installingId) return;
    setInstallError(null);
    setInstallingId(id);
    try {
      const res =
        action === "install"
          ? await engineApi.installParser(id)
          : action === "uninstall"
            ? await engineApi.uninstallParser(id)
            : await engineApi.reinstallParser(id);
      if (res.status === "failed") {
        setInstallingId(null);
        setInstallError({ id, text: res.error || res.message });
      }
      await fetchStatus(true);
    } catch (err) {
      setInstallingId(null);
      setInstallError({ id, text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSaveModelPath = async (nextPath: string | null) => {
    if (!engineReady) return;
    setSavingPath(true);
    setPathNotice(null);
    try {
      const res = await engineApi.setModelCacheDir(nextPath);
      setModelCacheDir(res.model_cache_dir || "");
      setDefaultModelCacheDir(res.default_model_cache_dir);
      setPathNotice(
        isEn
          ? "Saved. New model downloads will use this folder."
          : "저장되었습니다. 앞으로 다운로드되는 모델이 이 경로에 저장됩니다.",
      );
    } catch (err) {
      setPathNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingPath(false);
    }
  };

  const handleBrowseModelDir = async () => {
    const picked = await pickOutputFolder(modelCacheDir || defaultModelCacheDir || undefined);
    if (picked) {
      await handleSaveModelPath(picked);
    }
  };

  const handleCopy = (cmd: string, e: React.MouseEvent) => {
    e.stopPropagation();
    void navigator.clipboard?.writeText(cmd).then(() => {
      setCopiedCmd(cmd);
      window.setTimeout(() => setCopiedCmd((prev) => (prev === cmd ? null : prev)), 1500);
    });
  };

  return (
    <DraggableModal
      open={open}
      title={isEn ? "Select Default Local Engine" : "기본 로컬 파서 엔진 선택"}
      subtitle={
        isEn
          ? "Choose between Docling, Marker, and MinerU for offline PDF conversion"
          : "오프라인 PDF 변환에 사용할 엔진(Docling · Marker · MinerU)을 선택하세요"
      }
      maxWidthClass="max-w-6xl"
      inlineHeader
      closeLabel={isEn ? "Close" : "닫기"}
      onClose={onClose}
      icon={<Cpu className="h-5 w-5 shrink-0" style={{ color: "var(--accent)" }} />}
    >
      <div className="p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div
            className="flex items-center gap-1.5 text-[12px]"
            style={{ color: "var(--text-secondary)" }}
          >
            <Info className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--accent)" }} />
            <span>
              {isEn
                ? "For personal offline use only, copyleft terms typically do not restrict local conversion."
                : "개인 로컬 전용으로만 사용할 경우 라이선스 제약은 대부분 걱정하지 않아도 됩니다."}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void fetchStatus()}
            disabled={loadingStatus || !engineReady}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium cursor-pointer disabled:opacity-50"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--bg-surface)",
              color: "var(--text-secondary)",
            }}
          >
            {loadingStatus ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <RefreshCw className="h-3 w-3" />
            )}
            <span>{isEn ? "Refresh" : "설치 확인"}</span>
          </button>
        </div>

        {/* Custom model cache directory selector */}
        <div
          className="rounded-lg border px-3 py-2 space-y-1"
          style={{ borderColor: "var(--border)", backgroundColor: "var(--bg-subtle)" }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="shrink-0 text-[12px] font-semibold"
              style={{ color: "var(--text-primary)" }}
            >
              {isEn ? "AI Model Storage Path" : "대용량 AI 모델 저장 경로"}
            </span>
            <input
              type="text"
              value={modelCacheDir}
              onChange={(e) => setModelCacheDir(e.target.value)}
              placeholder={defaultModelCacheDir || "~/.cache/huggingface"}
              className="min-w-0 flex-1 rounded border px-2 py-1 font-mono text-[11.5px]"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--bg-surface)",
                color: "var(--text-primary)",
              }}
            />
            <button
              type="button"
              disabled={savingPath || !engineReady}
              onClick={() => void handleBrowseModelDir()}
              className="inline-flex shrink-0 items-center gap-1 rounded border px-2.5 py-1 text-[11.5px] font-medium cursor-pointer disabled:opacity-50"
              style={{
                borderColor: "var(--border-strong)",
                backgroundColor: "var(--bg-surface)",
                color: "var(--text-primary)",
              }}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>{isEn ? "Browse" : "폴더 변경"}</span>
            </button>
            <button
              type="button"
              disabled={savingPath || !engineReady}
              onClick={() => void handleSaveModelPath(modelCacheDir.trim() || null)}
              className="inline-flex shrink-0 items-center gap-1 rounded px-2.5 py-1 text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
            >
              <span>{isEn ? "Apply" : "적용"}</span>
            </button>
            {modelCacheDir && (
              <button
                type="button"
                disabled={savingPath || !engineReady}
                onClick={() => void handleSaveModelPath(null)}
                className="inline-flex shrink-0 items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium cursor-pointer disabled:opacity-50"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--bg-surface)",
                  color: "var(--text-secondary)",
                }}
                title={isEn ? "Reset to default path" : "기본 경로로 복원"}
              >
                <RotateCcw className="h-3 w-3" />
                <span>{isEn ? "Reset" : "기본값"}</span>
              </button>
            )}
          </div>
          <p className="text-[11px] leading-snug" style={{ color: "var(--text-muted)" }}>
            {isEn
              ? "Note: Python packages install inside the app's .venv; this path applies only to large downloaded AI model weights (HuggingFace, PyTorch, etc.)."
              : "※ 파이썬 패키지 코드는 앱 가상환경(.venv)에 설치되며, 이 경로는 변환 시 내려받는 대용량 AI 모델 가중치(HuggingFace · PyTorch 등)에만 적용됩니다."}
          </p>
          {pathNotice && (
            <p className="text-[11px]" style={{ color: "var(--accent)" }}>
              {pathNotice}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {ENGINE_OPTIONS.map((opt) => {
            const isSelected = draft === opt.id;
            const st = statuses?.[opt.id];
            const isInstallingThis = st?.install_status === "running" || installingId === opt.id;
            const isFailedThis = st?.install_status === "failed" || installError?.id === opt.id;
            const installCmd = st?.install_command || opt.installCmd;
            return (
              <div
                key={opt.id}
                role="button"
                tabIndex={0}
                onClick={() => setDraft(opt.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setDraft(opt.id);
                  }
                }}
                className="flex h-full flex-col rounded-xl border p-3.5 text-left transition-colors cursor-pointer"
                style={{
                  borderColor: isSelected ? "var(--accent)" : "var(--border)",
                  backgroundColor: isSelected ? "var(--accent-soft)" : "var(--bg-surface)",
                }}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border"
                      style={{
                        borderColor: isSelected ? "var(--accent)" : "var(--border-strong)",
                        backgroundColor: isSelected ? "var(--accent)" : "transparent",
                        color: "var(--accent-text)",
                      }}
                    >
                      {isSelected && <Check className="h-2.5 w-2.5 stroke-[3]" />}
                    </span>
                    <span
                      className="text-[14px] font-bold"
                      style={{ color: "var(--text-primary)" }}
                    >
                      {opt.name}
                    </span>
                    <span
                      className="text-[11px] font-medium"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {opt.vendor}
                    </span>
                  </div>

                  {st ? (
                    st.available ? (
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                        style={{
                          backgroundColor: "rgba(16, 185, 129, 0.14)",
                          color: "#059669",
                        }}
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        <span>
                          {isEn ? "Installed" : "설치됨"}
                          {st.version ? ` v${st.version}` : ""}
                        </span>
                      </span>
                    ) : (
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                        style={{
                          backgroundColor: "rgba(245, 158, 11, 0.16)",
                          color: "#b45309",
                        }}
                      >
                        <XCircle className="h-3 w-3" />
                        <span>{isEn ? "Not installed" : "미설치"}</span>
                      </span>
                    )
                  ) : null}
                </div>

                <div className="mt-1.5">
                  <span
                    className="inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold"
                    style={{
                      backgroundColor: "var(--bg-app)",
                      color: "var(--text-secondary)",
                      border: "1px solid var(--border)",
                    }}
                  >
                    {isEn ? opt.badgeEn : opt.badgeKo}
                  </span>
                </div>

                <p
                  className="mt-2 text-[12px] leading-relaxed text-justify"
                  style={{ color: "var(--text-primary)" }}
                >
                  {isEn ? opt.summaryEn : opt.summaryKo}
                </p>

                <ul className="mt-2 space-y-0.5 text-[12px] text-justify" style={{ color: "var(--text-secondary)" }}>
                  {(isEn ? opt.strengthsEn : opt.strengthsKo).map((line) => (
                    <li key={line}>• {line}</li>
                  ))}
                </ul>

                <div className="mt-auto pt-3 space-y-2">
                  <div
                    className="flex items-start gap-1.5 rounded-lg border px-2.5 py-2 text-[11.5px] leading-snug text-justify"
                    style={{
                      borderColor:
                        opt.licenseTone === "safe"
                          ? "rgba(16, 185, 129, 0.35)"
                          : "rgba(245, 158, 11, 0.38)",
                      backgroundColor: "var(--bg-app)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    <Scale
                      className="mt-0.5 h-3.5 w-3.5 shrink-0"
                      style={{
                        color: opt.licenseTone === "safe" ? "#059669" : "#b45309",
                      }}
                    />
                    <div>
                      <span className="font-semibold" style={{ color: "var(--text-primary)" }}>
                        {isEn ? "License" : "라이선스"} ({opt.licenseCode}):{" "}
                      </span>
                      <span>{isEn ? opt.licenseNoteEn : opt.licenseNoteKo}</span>
                    </div>
                  </div>

                  {st && st.available && (
                    <div
                      className="space-y-1.5 rounded-lg border px-2.5 py-2 text-[11.5px]"
                      style={{
                        borderColor: isFailedThis ? "var(--danger)" : "var(--border)",
                        backgroundColor: "var(--bg-app)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="min-w-0 truncate font-mono text-[10.5px]" title={st.install_path || st.cli_path || ""}>
                          {st.install_path || st.cli_path || (isEn ? "Installed in active Python env" : "현재 Python 환경에 설치됨")}
                        </span>
                        {(st.install_path || st.cli_path) && (
                          <button
                            type="button"
                            onClick={(e) => handleCopy(st.install_path || st.cli_path || "", e)}
                            className="inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-[10.5px] cursor-pointer"
                            style={{
                              borderColor: "var(--border)",
                              backgroundColor: "var(--bg-surface)",
                              color: "var(--text-secondary)",
                            }}
                            title={isEn ? "Copy install path" : "설치 경로 복사"}
                          >
                            {copiedCmd === (st.install_path || st.cli_path) ? (
                              <Check className="h-3 w-3" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                          </button>
                        )}
                      </div>
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={Boolean(installingId) || !engineReady}
                          onClick={(e) => void runParserAction(opt.id, "reinstall", e)}
                          className="inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
                          style={{
                            borderColor: "var(--border-strong)",
                            backgroundColor: "var(--bg-surface)",
                            color: "var(--text-primary)",
                          }}
                        >
                          {isInstallingThis && st.install_action === "reinstall" ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <RotateCcw className="h-3 w-3" />
                          )}
                          <span>{isEn ? "Reinstall" : "재설치"}</span>
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(installingId) || !engineReady}
                          onClick={(e) => void runParserAction(opt.id, "uninstall", e)}
                          className="inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
                          style={{
                            borderColor: "rgba(239, 68, 68, 0.45)",
                            backgroundColor: "var(--bg-surface)",
                            color: "var(--danger)",
                          }}
                        >
                          {isInstallingThis && st.install_action === "uninstall" ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Trash2 className="h-3 w-3" />
                          )}
                          <span>{isEn ? "Uninstall" : "삭제"}</span>
                        </button>
                      </div>

                      {isInstallingThis && st.install_message && (
                        <p className="truncate font-mono text-[11px]" style={{ color: "var(--accent)" }}>
                          {st.install_message}
                        </p>
                      )}

                      {!isInstallingThis && isFailedThis && (
                        <p
                          className="selectable-text whitespace-pre-wrap break-words font-mono text-[11px] max-h-20 overflow-y-auto"
                          style={{ color: "var(--danger)" }}
                        >
                          {installError?.id === opt.id
                            ? installError.text
                            : st.install_error || st.install_message}
                        </p>
                      )}
                    </div>
                  )}

                  {st && !st.available && (
                    <div
                      className="space-y-1.5 rounded-lg border px-2.5 py-2 text-[11.5px]"
                      style={{
                        borderColor: isFailedThis ? "var(--danger)" : "var(--border)",
                        backgroundColor: "var(--bg-app)",
                        color: "var(--text-secondary)",
                      }}
                    >
                      <code className="block truncate font-mono text-[11px]">{installCmd}</code>
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => handleCopy(installCmd, e)}
                          className="inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium cursor-pointer"
                          style={{
                            borderColor: "var(--border-strong)",
                            backgroundColor: "var(--bg-surface)",
                            color: "var(--text-secondary)",
                          }}
                        >
                          {copiedCmd === installCmd ? (
                            <>
                              <Check className="h-3 w-3" />
                              <span>{isEn ? "Copied" : "복사됨"}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>{isEn ? "Copy" : "복사"}</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(installingId) || !engineReady}
                          onClick={(e) => void runParserAction(opt.id, "install", e)}
                          className="inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-semibold cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed"
                          style={{
                            backgroundColor: "var(--accent)",
                            color: "var(--accent-text)",
                          }}
                        >
                          {isInstallingThis ? (
                            <>
                              <Loader2 className="h-3 w-3 animate-spin" />
                              <span>{isEn ? "Installing..." : "설치 중..."}</span>
                            </>
                          ) : (
                            <>
                              <Download className="h-3 w-3" />
                              <span>{isEn ? "Auto Install" : "자동 설치"}</span>
                            </>
                          )}
                        </button>
                      </div>

                      {isInstallingThis && st.install_message && (
                        <p className="truncate font-mono text-[11px]" style={{ color: "var(--accent)" }}>
                          {st.install_message}
                        </p>
                      )}

                      {!isInstallingThis && isFailedThis && (
                        <p
                          className="selectable-text whitespace-pre-wrap break-words font-mono text-[11px] max-h-20 overflow-y-auto"
                          style={{ color: "var(--danger)" }}
                        >
                          {installError?.id === opt.id
                            ? installError.text
                            : st.install_error || st.install_message}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-end gap-2 pt-1 border-t" style={{ borderColor: "var(--border)" }}>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border px-3.5 py-1.5 text-[13px] font-medium cursor-pointer"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--bg-surface)",
              color: "var(--text-secondary)",
            }}
          >
            {isEn ? "Cancel" : "취소"}
          </button>
          <button
            type="button"
            onClick={() => {
              onSelect(draft);
              onClose();
            }}
            className="rounded-lg px-4 py-1.5 text-[13px] font-semibold cursor-pointer"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
          >
            {isEn
              ? `Use ${getLocalEngineDisplayName(draft, lang)}`
              : `${getLocalEngineDisplayName(draft, lang)} 선택`}
          </button>
        </div>
      </div>
    </DraggableModal>
  );
};
