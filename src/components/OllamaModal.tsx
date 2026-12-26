import React, { useEffect, useState } from "react";
import { Check, CheckCircle2, Copy, Cpu, Loader2, RefreshCw, Sparkles, XCircle } from "lucide-react";
import { DraggableModal } from "./DraggableModal";
import { engineApi } from "../api/client";
import type { Lang } from "../lib/i18n";

interface OllamaModalProps {
  open: boolean;
  lang: Lang;
  engineReady: boolean;
  ollamaUrl: string;
  ollamaModel: string;
  onSave: (url: string, model: string) => void;
  onClose: () => void;
}

const RECOMMENDED_MODELS = [
  {
    name: "gemma4:e2b",
    badgeKo: "초경량 · 빠른 속도",
    badgeEn: "Ultra-Light · Fast",
    descKo: "저사양 PC나 노트북에서도 가볍고 빠르게 동작하는 최신 Gemma 4 비전 모델입니다.",
    descEn: "Ultra-light Gemma 4 vision model for fast local conversion on standard laptops.",
  },
  {
    name: "gemma4:e4b",
    badgeKo: "권장 · 균형",
    badgeEn: "Rec. · Balanced",
    descKo: "속도와 한글·레이아웃 인식 품질의 균형이 가장 뛰어난 기본 권장 모델입니다.",
    descEn: "Best balance of speed and Korean layout accuracy (recommended default).",
  },
  {
    name: "gemma4:12b",
    badgeKo: "고품질",
    badgeEn: "High Quality",
    descKo: "RAM 16~24GB+ 환경에서 복잡한 문서·표·슬라이드를 정교하게 변환합니다.",
    descEn: "High-precision Gemma 4 model for complex documents (16–24GB+ RAM).",
  },
  {
    name: "qwen2.5vl:7b",
    badgeKo: "표 · 레이아웃 우수",
    badgeEn: "Best Tables",
    descKo: "복잡한 표·카드·다단 슬라이드 구조 재현에 강점이 있습니다(RAM 16GB+ 권장).",
    descEn: "Strong at complex tables, cards, and multi-column slides (16GB+ RAM).",
  },
];

function isModelInstalled(target: string, installed: string[]): boolean {
  const t = target.trim().toLowerCase();
  if (!t) return false;
  return installed.some((m) => {
    const ml = m.trim().toLowerCase();
    return ml === t || ml === `${t}:latest` || ml.split(":")[0] === t;
  });
}

export const OllamaModal: React.FC<OllamaModalProps> = ({
  open,
  lang,
  engineReady,
  ollamaUrl,
  ollamaModel,
  onSave,
  onClose,
}) => {
  const isEn = lang === "en";
  const [url, setUrl] = useState(ollamaUrl || "http://localhost:11434");
  const [model, setModel] = useState(ollamaModel || "gemma4:e4b");
  const [ollamaRunning, setOllamaRunning] = useState<boolean | null>(null);
  const [installedModels, setInstalledModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [testing, setTesting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  const fetchModels = async (targetUrl: string) => {
    if (!engineReady) return;
    setLoadingModels(true);
    setStatusMsg(null);
    try {
      const res = await engineApi.listOllamaModels(targetUrl.trim());
      setOllamaRunning(res.ok);
      const list = res.models || [];
      setInstalledModels(list);
      if (res.ok) {
        if (list.length > 0 && !isModelInstalled(model, list)) {
          setModel(list[0]);
        }
        setStatusMsg({ ok: list.length > 0, text: res.message });
      } else {
        setStatusMsg({ ok: false, text: res.message });
      }
    } catch (err) {
      setOllamaRunning(false);
      setInstalledModels([]);
      setStatusMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setLoadingModels(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const initUrl = ollamaUrl || "http://localhost:11434";
    setUrl(initUrl);
    setModel(ollamaModel || "gemma4:e4b");
    setOllamaRunning(null);
    setStatusMsg(null);
    if (engineReady) {
      void fetchModels(initUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleTest = async () => {
    if (!engineReady || !model.trim()) return;
    setTesting(true);
    setStatusMsg(null);
    try {
      const res = await engineApi.testOllamaConnection(url.trim(), model.trim());
      setStatusMsg({ ok: res.ok, text: res.message });
      if (res.ok) setOllamaRunning(true);
    } catch (err) {
      setStatusMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setTesting(false);
    }
  };

  const handleCopy = (cmd: string) => {
    void navigator.clipboard?.writeText(cmd).then(() => {
      setCopiedCmd(cmd);
      window.setTimeout(() => setCopiedCmd((prev) => (prev === cmd ? null : prev)), 1500);
    });
  };

  const selectedInstalled = ollamaRunning === true && isModelInstalled(model, installedModels);

  return (
    <DraggableModal
      open={open}
      title={isEn ? "Ollama Local LLM Setup" : "Ollama 로컬 LLM 설정"}
      subtitle={
        isEn
          ? "100% offline & free vision conversion on your PC"
          : "외부 전송 없이 PC에서 무료로 동작하는 비전 모델"
      }
      maxWidthClass="max-w-2xl"
      inlineHeader
      closeLabel={isEn ? "Close" : "닫기"}
      onClose={onClose}
      icon={<Cpu className="h-5 w-5 shrink-0" style={{ color: "var(--accent)" }} />}
    >
      <div className="p-5 space-y-4 text-[12.5px]">
        {/* Ollama Running Status Bar */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5"
          style={{
            borderColor:
              ollamaRunning === true
                ? "var(--success)"
                : ollamaRunning === false
                  ? "var(--danger)"
                  : "var(--border)",
            backgroundColor: "var(--bg-subtle)",
          }}
        >
          <div className="flex items-center gap-2">
            {loadingModels ? (
              <Loader2 className="h-4 w-4 animate-spin shrink-0" style={{ color: "var(--accent)" }} />
            ) : ollamaRunning === true ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: "var(--success)" }} />
            ) : ollamaRunning === false ? (
              <XCircle className="h-4 w-4 shrink-0" style={{ color: "var(--danger)" }} />
            ) : (
              <Cpu className="h-4 w-4 shrink-0" style={{ color: "var(--text-muted)" }} />
            )}
            <span className="text-[12.5px] font-semibold" style={{ color: "var(--text-primary)" }}>
              {loadingModels
                ? isEn
                  ? "Checking Ollama status & pulled models..."
                  : "Ollama 실행 상태 및 설치된 모델 확인 중..."
                : ollamaRunning === true
                  ? isEn
                    ? `Ollama is running (${installedModels.length} model(s) pulled)`
                    : `Ollama 실행 중 (설치된 모델 ${installedModels.length}개)`
                  : ollamaRunning === false
                    ? isEn
                      ? "Ollama is not running or unreachable"
                      : "Ollama가 실행 중이 아니거나 연결할 수 없습니다"
                    : isEn
                      ? "Click Refresh to check Ollama status"
                      : "새로고침을 눌러 Ollama 상태를 확인하세요"}
            </span>
          </div>
          <button
            type="button"
            disabled={loadingModels || !engineReady}
            onClick={() => void fetchModels(url)}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-[12px] font-medium cursor-pointer disabled:opacity-45"
            style={{
              borderColor: "var(--border-strong)",
              backgroundColor: "var(--bg-surface)",
              color: "var(--text-primary)",
            }}
          >
            <RefreshCw className={`h-3 w-3 ${loadingModels ? "animate-spin" : ""}`} />
            <span>{isEn ? "Recheck" : "상태 다시 확인"}</span>
          </button>
        </div>

        {/* Server URL & Selected Model Dropdown */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="text-[12px] font-semibold" style={{ color: "var(--text-secondary)" }}>
              {isEn ? "Ollama Server URL" : "Ollama 서버 주소"}
            </span>
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="http://localhost:11434"
              className="h-8 w-full rounded-lg border px-2.5 text-[12px] outline-none"
              style={{
                borderColor: "var(--border-strong)",
                backgroundColor: "var(--bg-subtle)",
                color: "var(--text-primary)",
              }}
            />
          </label>

          <label className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold" style={{ color: "var(--text-secondary)" }}>
                {isEn ? "Selected Model (Pulled)" : "선택 모델 (설치된 모델)"}
              </span>
              {ollamaRunning === true && (
                <span
                  className="text-[11px] font-semibold"
                  style={{ color: selectedInstalled ? "var(--success)" : "var(--warning, #d97706)" }}
                >
                  {selectedInstalled
                    ? isEn
                      ? "Installed"
                      : "설치됨"
                    : isEn
                      ? "Not pulled"
                      : "미설치"}
                </span>
              )}
            </div>
            <div className="flex gap-1.5">
              <select
                aria-label={isEn ? "Selected Model" : "선택 모델"}
                value={model}
                onChange={(e) => {
                  setModel(e.target.value);
                  setStatusMsg(null);
                }}
                className="h-8 flex-1 min-w-0 rounded-lg border px-2 text-[12px] outline-none cursor-pointer"
                style={{
                  borderColor: "var(--border-strong)",
                  backgroundColor: "var(--bg-subtle)",
                  color: "var(--text-primary)",
                }}
              >
                {installedModels.length > 0 && (
                  <optgroup label={isEn ? "Pulled Models" : "설치된 모델 (Pull 완료)"}>
                    {installedModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label={isEn ? "Recommended Models" : "권장 비전 모델"}>
                  {RECOMMENDED_MODELS.filter((r) => !installedModels.includes(r.name)).map((r) => (
                    <option key={r.name} value={r.name}>
                      {r.name} ({isEn ? "not pulled" : "미설치"})
                    </option>
                  ))}
                </optgroup>
              </select>
              <button
                type="button"
                disabled={testing || !engineReady || !model.trim()}
                onClick={() => void handleTest()}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-[12px] font-medium cursor-pointer disabled:opacity-45 whitespace-nowrap"
                style={{
                  borderColor: "var(--accent)",
                  backgroundColor: "var(--accent-soft)",
                  color: "var(--accent)",
                }}
              >
                {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{isEn ? "Test" : "연결 테스트"}</span>
              </button>
            </div>
          </label>
        </div>

        {/* Status Message */}
        {statusMsg && (
          <div
            className="selectable-text rounded-lg border px-3 py-2 text-[12px] leading-snug"
            style={{
              borderColor: statusMsg.ok ? "var(--success)" : "var(--danger)",
              backgroundColor: "var(--bg-subtle)",
              color: statusMsg.ok ? "var(--success)" : "var(--danger)",
            }}
          >
            {statusMsg.text}
          </div>
        )}

        {/* Recommended vision models guide */}
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-[12.5px] font-bold" style={{ color: "var(--text-primary)" }}>
            <Sparkles className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} />
            <span>{isEn ? "Recommended Vision Models" : "권장 비전 모델 안내"}</span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {RECOMMENDED_MODELS.map((item) => {
              const selected = model === item.name;
              const pulled = ollamaRunning === true && isModelInstalled(item.name, installedModels);
              const pullCmd = `ollama pull ${item.name}`;
              return (
                <div
                  key={item.name}
                  onClick={() => setModel(item.name)}
                  className="flex min-w-0 flex-col gap-1.5 rounded-xl border p-3 cursor-pointer transition-colors"
                  style={{
                    borderColor: selected ? "var(--accent)" : "var(--border)",
                    backgroundColor: selected ? "var(--accent-soft)" : "var(--bg-subtle)",
                  }}
                >
                  <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <span className="text-[13px] font-bold truncate" style={{ color: "var(--text-primary)" }}>
                      {item.name}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      {ollamaRunning === true && (
                        <span
                          className="rounded-full px-1.5 py-0.5 text-[11px] font-semibold whitespace-nowrap"
                          style={{
                            backgroundColor: pulled ? "rgba(16,185,129,0.14)" : "var(--bg-surface)",
                            color: pulled ? "var(--success)" : "var(--text-muted)",
                            border: `1px solid ${pulled ? "var(--success)" : "var(--border)"}`,
                          }}
                        >
                          {pulled ? (isEn ? "Pulled" : "설치됨") : isEn ? "Not pulled" : "미설치"}
                        </span>
                      )}
                      <span
                        className="rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap"
                        style={{
                          backgroundColor: "var(--bg-surface)",
                          color: "var(--accent)",
                          border: "1px solid var(--border)",
                        }}
                      >
                        {isEn ? item.badgeEn : item.badgeKo}
                      </span>
                    </div>
                  </div>
                  <p
                    className="w-full text-[12px] leading-snug text-justify break-words"
                    style={{ color: "var(--text-secondary)", wordBreak: "keep-all" }}
                  >
                    {isEn ? item.descEn : item.descKo}
                  </p>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCopy(pullCmd);
                    }}
                    className="mt-auto inline-flex items-center justify-between gap-2 rounded-md border px-2 py-1 text-[11px] font-mono cursor-pointer"
                    style={{
                      borderColor: "var(--border-strong)",
                      backgroundColor: "var(--bg-surface)",
                      color: "var(--text-secondary)",
                    }}
                    title={isEn ? "Copy pull command" : "설치 명령 복사"}
                  >
                    <span className="truncate">{pullCmd}</span>
                    {copiedCmd === pullCmd ? (
                      <Check className="h-3 w-3 shrink-0" style={{ color: "var(--success)" }} />
                    ) : (
                      <Copy className="h-3 w-3 shrink-0" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer buttons */}
        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border px-4 py-2 text-[12.5px] font-medium cursor-pointer"
            style={{
              borderColor: "var(--border-strong)",
              backgroundColor: "var(--bg-surface)",
              color: "var(--text-secondary)",
            }}
          >
            {isEn ? "Cancel" : "취소"}
          </button>
          <button
            type="button"
            onClick={() => {
              onSave(url.trim() || "http://localhost:11434", model.trim() || "gemma4:e4b");
              onClose();
            }}
            className="rounded-lg px-5 py-2 text-[12.5px] font-semibold cursor-pointer"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
          >
            {isEn ? "Use This Model" : "이 모델로 선택"}
          </button>
        </div>
      </div>
    </DraggableModal>
  );
};
