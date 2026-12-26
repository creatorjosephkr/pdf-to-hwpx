import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { DraggableModal } from "./DraggableModal";
import { engineApi, GEMINI_API_KEY_URL, openExternalUrl } from "../api/client";
import type { Lang } from "../lib/i18n";
import type { GeminiThinkingLevel } from "../lib/storage";

interface GeminiModalProps {
  open: boolean;
  lang: Lang;
  engineReady: boolean;
  apiKey: string;
  model: string;
  thinkingLevel: GeminiThinkingLevel;
  onSave: (apiKey: string, model: string, thinkingLevel: GeminiThinkingLevel) => void;
  onClose: () => void;
}

const GEMINI_MODELS = [
  { id: "gemini-4-helium", label: "Gemini Helium" },
  { id: "gemini-4-hydrogen", label: "Gemini Hydrogen" },
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash" },
  { id: "gemini-3.6-flash", label: "Gemini 3.6 Flash" },
  { id: "gemini-3.5-flash", label: "Gemini 3.5 Flash" },
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite" },
];

const RECOMMENDED_MODELS: Array<{
  id: string;
  label: string;
  badgeKo: string;
  badgeEn: string;
  descKo: string;
  descEn: string;
  thinking: GeminiThinkingLevel;
}> = [
  {
    id: "gemini-3.5-flash-lite",
    label: "Gemini 3.5 Flash-Lite",
    badgeKo: "기본 · 무료 권장",
    badgeEn: "Default · Free",
    descKo: "빠른 속도와 안정적인 무료 등급 한도로 일반 PDF·슬라이드 변환에 가장 무난합니다.",
    descEn: "Fast with reliable free-tier limits; best default for PDFs and slides.",
    thinking: "high",
  },
  {
    id: "gemini-3.5-flash",
    label: "Gemini 3.5 Flash",
    badgeKo: "무료 · 균형",
    badgeEn: "Free · Balanced",
    descKo: "무료 등급에서 복잡한 표·카드 레이아웃을 조금 더 세밀하게 재현합니다.",
    descEn: "More detailed table and card layouts on the free tier.",
    thinking: "high",
  },
  {
    id: "gemini-3.6-flash",
    label: "Gemini 3.6 Flash",
    badgeKo: "표 · 구조 우수",
    badgeEn: "Strong Tables",
    descKo: "다단 문서와 복합 표 구조 인식에 강하며, 무료 일일 호출 한도는 적을 수 있습니다.",
    descEn: "Great for complex tables and columns (lower free-tier daily quota).",
    thinking: "medium",
  },
  {
    id: "gemini-4-hydrogen",
    label: "Gemini Hydrogen",
    badgeKo: "고품질 · 유료 권장",
    badgeEn: "Pro · Paid Rec.",
    descKo: "최상위 추론 성능으로 가장 정교한 문서 복원에 적합합니다(유료 API 키 권장).",
    descEn: "Top reasoning quality for complex layouts (paid API key recommended).",
    thinking: "high",
  },
];

export const GeminiModal: React.FC<GeminiModalProps> = ({
  open,
  lang,
  engineReady,
  apiKey,
  model,
  thinkingLevel,
  onSave,
  onClose,
}) => {
  const isEn = lang === "en";
  const [keyInput, setKeyInput] = useState(apiKey);
  const [selectedModel, setSelectedModel] = useState(model || "gemini-3.5-flash-lite");
  const [selectedThinking, setSelectedThinking] = useState<GeminiThinkingLevel>(
    thinkingLevel || "high",
  );
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setKeyInput(apiKey);
    setSelectedModel(model || "gemini-3.5-flash-lite");
    setSelectedThinking(thinkingLevel || "high");
    setStatusMsg(null);
  }, [open, apiKey, model, thinkingLevel]);

  const handleTest = async () => {
    const trimmed = keyInput.trim();
    if (!trimmed) {
      setStatusMsg({
        ok: false,
        text: isEn ? "Enter your Gemini API key first." : "API 키를 먼저 입력해 주세요.",
      });
      return;
    }
    setTesting(true);
    setStatusMsg(null);
    try {
      const res = await engineApi.testGeminiConnection(
        trimmed,
        selectedModel || "gemini-3.5-flash-lite",
        selectedThinking || "high",
      );
      setStatusMsg({ ok: res.ok, text: res.message });
    } catch (err) {
      setStatusMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setTesting(false);
    }
  };

  return (
    <DraggableModal
      open={open}
      title={isEn ? "Google Gemini API Setup" : "Google Gemini API 설정"}
      subtitle={
        isEn
          ? "Select model, enter API key, and review privacy notices"
          : "모델 선택 · API Key 입력 · 권장 모델 및 주의 사항 안내"
      }
      maxWidthClass="max-w-2xl"
      inlineHeader
      closeLabel={isEn ? "Close" : "닫기"}
      onClose={onClose}
      icon={<Sparkles className="h-5 w-5 shrink-0" style={{ color: "var(--accent)" }} />}
    >
      <div className="p-5 space-y-4 text-[12.5px]">
        {/* API Key input */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] font-semibold" style={{ color: "var(--text-secondary)" }}>
              Gemini API Key
            </span>
            <button
              type="button"
              onClick={() => void openExternalUrl(GEMINI_API_KEY_URL)}
              className="inline-flex items-center gap-1 text-[12px] font-medium cursor-pointer"
              style={{ color: "var(--accent)" }}
            >
              <span>{isEn ? "Get API Key" : "API 키 발급"}</span>
              <ExternalLink className="h-3 w-3 shrink-0" />
            </button>
          </div>
          <div className="flex gap-2">
            <div className="relative flex flex-1 items-center min-w-0">
              <KeyRound
                className="pointer-events-none absolute left-2.5 h-3.5 w-3.5"
                style={{ color: "var(--text-muted)" }}
              />
              <input
                type={showKey ? "text" : "password"}
                value={keyInput}
                onChange={(e) => {
                  setKeyInput(e.target.value);
                  setStatusMsg(null);
                }}
                placeholder="AIza..."
                className="h-8 w-full rounded-lg border pl-8 pr-8 text-[12px] outline-none"
                style={{
                  borderColor: "var(--border-strong)",
                  backgroundColor: "var(--bg-subtle)",
                  color: "var(--text-primary)",
                }}
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-2 flex h-5 w-5 items-center justify-center rounded cursor-pointer"
                style={{ color: "var(--text-muted)" }}
                title={showKey ? (isEn ? "Hide" : "숨기기") : isEn ? "Show" : "보기"}
              >
                {showKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
            <button
              type="button"
              disabled={testing || !engineReady}
              onClick={() => void handleTest()}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-[12px] font-medium cursor-pointer disabled:opacity-45 whitespace-nowrap"
              style={{
                borderColor: "var(--accent)",
                backgroundColor: "var(--accent-soft)",
                color: "var(--accent)",
              }}
            >
              {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{isEn ? "Test Connection" : "연결 테스트"}</span>
            </button>
          </div>
        </div>

        {/* Model & Thinking Level selectors */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="text-[12px] font-semibold" style={{ color: "var(--text-secondary)" }}>
              {isEn ? "Model" : "모델 선택"}
            </span>
            <select
              value={selectedModel}
              onChange={(e) => {
                setSelectedModel(e.target.value);
                setStatusMsg(null);
              }}
              className="h-8 w-full rounded-lg border px-2.5 text-[12px] outline-none cursor-pointer"
              style={{
                borderColor: "var(--border-strong)",
                backgroundColor: "var(--bg-subtle)",
                color: "var(--text-primary)",
              }}
            >
              {GEMINI_MODELS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-[12px] font-semibold" style={{ color: "var(--text-secondary)" }}>
              {isEn ? "Thinking Level" : "생각 레벨"}
            </span>
            <select
              value={selectedThinking}
              onChange={(e) => {
                setSelectedThinking(e.target.value as GeminiThinkingLevel);
                setStatusMsg(null);
              }}
              className="h-8 w-full rounded-lg border px-2.5 text-[12px] outline-none cursor-pointer"
              style={{
                borderColor: "var(--border-strong)",
                backgroundColor: "var(--bg-subtle)",
                color: "var(--text-primary)",
              }}
            >
              <option value="minimal">Minimal</option>
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="xhigh">XHigh</option>
            </select>
          </label>
        </div>

        {/* Connection Test Result */}
        {statusMsg && (
          <div
            className="selectable-text max-h-[140px] overflow-y-auto rounded-lg border px-3 py-2 text-[12px] leading-snug whitespace-pre-line break-words"
            style={{
              borderColor: statusMsg.ok ? "var(--success)" : "var(--danger)",
              backgroundColor: "var(--bg-subtle)",
              color: statusMsg.ok ? "var(--success)" : "var(--danger)",
            }}
          >
            {statusMsg.text}
          </div>
        )}

        {/* Recommended models */}
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-[12.5px] font-bold" style={{ color: "var(--text-primary)" }}>
            <Sparkles className="h-3.5 w-3.5" style={{ color: "var(--accent)" }} />
            <span>{isEn ? "Recommended Models" : "권장 모델 안내"}</span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {RECOMMENDED_MODELS.map((item) => {
              const active = selectedModel === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedModel(item.id);
                    setSelectedThinking(item.thinking);
                    setStatusMsg(null);
                  }}
                  className="flex w-full min-w-0 flex-col gap-1 rounded-xl border p-3 text-left whitespace-normal cursor-pointer transition-colors"
                  style={{
                    borderColor: active ? "var(--accent)" : "var(--border)",
                    backgroundColor: active ? "var(--accent-soft)" : "var(--bg-subtle)",
                  }}
                >
                  <div className="flex items-center justify-between gap-2 w-full min-w-0">
                    <span className="text-[13px] font-bold truncate" style={{ color: "var(--text-primary)" }}>
                      {item.label}
                    </span>
                    <span
                      className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap"
                      style={{
                        backgroundColor: "var(--bg-surface)",
                        color: "var(--accent)",
                        border: "1px solid var(--border)",
                      }}
                    >
                      {isEn ? item.badgeEn : item.badgeKo}
                    </span>
                  </div>
                  <p
                    className="w-full text-[12px] leading-snug text-justify whitespace-normal break-words"
                    style={{ color: "var(--text-secondary)", wordBreak: "keep-all" }}
                  >
                    {isEn ? item.descEn : item.descKo}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Security & Caution Notice */}
        <div
          className="rounded-xl border p-3 space-y-1.5"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--bg-subtle)",
          }}
        >
          <div className="flex items-start gap-2">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "var(--accent)" }} />
            <p className="text-[12px] leading-snug text-justify" style={{ color: "var(--text-primary)", wordBreak: "keep-all" }}>
              {isEn
                ? "Your Gemini API Key is stored securely on your PC only and never sent to our servers."
                : "API Key는 외부에 전송되지 않고 사용자 PC에만 안전하게 저장됩니다."}
            </p>
          </div>
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "var(--warning, #d97706)" }} />
            <p className="text-[12px] leading-snug text-justify" style={{ color: "var(--warning, #d97706)", wordBreak: "keep-all" }}>
              {isEn
                ? "When converting with Gemini, PDF documents and internal processing prompts may be used by Google to improve its products and train models. Use caution with sensitive personal or corporate data."
                : "Gemini를 모델로 선택하여 변환할 경우 PDF 문서와 내부적인 처리 프롬프트는 Google의 제품 개선 및 학습에 활용될 수 있습니다. 민감한 개인정보나 기업 데이터는 주의가 필요합니다."}
            </p>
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
              onSave(keyInput.trim(), selectedModel || "gemini-3.5-flash-lite", selectedThinking);
              onClose();
            }}
            className="rounded-lg px-5 py-2 text-[12.5px] font-semibold cursor-pointer"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
          >
            {isEn ? "Save Settings" : "설정 완료"}
          </button>
        </div>
      </div>
    </DraggableModal>
  );
};
