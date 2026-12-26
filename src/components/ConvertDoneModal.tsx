import React from "react";
import { CheckCircle2, RefreshCw } from "lucide-react";
import { DraggableModal } from "./DraggableModal";
import type { Lang } from "../lib/i18n";

interface ConvertDoneModalProps {
  open: boolean;
  lang: Lang;
  onClose: () => void;
}

export const ConvertDoneModal: React.FC<ConvertDoneModalProps> = ({ open, lang, onClose }) => {
  const isEn = lang === "en";

  const copy = isEn
    ? {
        title: "Conversion Complete",
        subtitle: "Next steps to finish your HWPX document",
        notice:
          "PDF content cannot be converted directly into a 100% identical HWPX file. Follow the steps below to save and polish your document.",
        engineTipTitle: "Want a better result?",
        engineTipBody:
          "Conversion quality varies by recognition engine (Apple Vision · Gemini API · Local). If tables or layouts look off, switch the engine or model in the left sidebar and click 'Re-convert' at the top left!",
        steps: [
          "Review and edit/refine the converted Markdown content",
          "Save as an HWPX file",
          "Open in Hancom Office Hangul for final adjustments",
        ],
        confirm: "Got it",
      }
    : {
        title: "마크다운 변환 완료",
        subtitle: "HWPX 문서 완성을 위한 안내",
        notice:
          "PDF 파일의 내용을 그대로 한글 HWPX 파일로 변환하진 못합니다.\n아래 과정을 통해 HWPX 파일로 저장한 후 편집하여 완성하세요.",
        engineTipTitle: "변환 결과가 아쉽다면?",
        engineTipBody:
          "인식 엔진(Apple Vision · Gemini API · 기본)과 모델에 따라 결과가 달라집니다. 표나 슬라이드 서식이 어긋난다면 왼쪽 사이드바에서 엔진·모델을 바꾼 뒤 왼쪽 위 '다시 변환' 버튼을 눌러보세요!",
        steps: [
          "마크다운 문서 내용\n확인 및 수정/보완",
          "HWPX 파일로\n저장하기",
          "한컴오피스 한글에서\n수정/보완하기",
        ],
        confirm: "확인",
      };

  return (
    <DraggableModal
      open={open}
      title={copy.title}
      subtitle={copy.subtitle}
      maxWidthClass="max-w-3xl"
      inlineHeader
      closeLabel={copy.confirm}
      onClose={onClose}
      icon={<CheckCircle2 className="h-5 w-5 shrink-0" style={{ color: "var(--success)" }} />}
    >
      <div className="p-6 space-y-5">
        {/* Top Row: Left Webtoon | Right Justified Notice */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1.15fr_1fr] items-stretch">
          <div
            className="overflow-hidden rounded-xl border"
            style={{ borderColor: "var(--border-strong)" }}
          >
            <img
              src="/webtoon/convert_done.jpg"
              alt={copy.title}
              className="h-full w-full aspect-[16/10] object-cover"
              draggable={false}
            />
          </div>

          <div
            className="flex flex-col justify-center gap-3 rounded-xl border p-5"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--bg-subtle)",
              color: "var(--text-primary)",
            }}
          >
            <div className="text-[18px] font-bold" style={{ color: "var(--accent)" }}>
              {isEn ? "Important Guide" : "안내 사항"}
            </div>
            <p
              className="text-[14.5px] leading-relaxed text-justify"
              style={{
                whiteSpace: "pre-line",
                wordBreak: "keep-all",
              }}
            >
              {copy.notice}
            </p>
          </div>
        </div>

        {/* Engine Switching Friendly Tip */}
        <div
          className="flex items-start gap-3 rounded-xl border px-4 py-3"
          style={{
            borderColor: "var(--accent)",
            backgroundColor: "var(--accent-soft)",
          }}
        >
          <span
            className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
            style={{
              backgroundColor: "var(--bg-surface)",
              color: "var(--accent)",
              border: "1px solid var(--border)",
            }}
          >
            <RefreshCw className="h-4 w-4" />
          </span>
          <div className="space-y-0.5">
            <div className="text-[13.5px] font-bold" style={{ color: "var(--accent)" }}>
              {copy.engineTipTitle}
            </div>
            <p
              className="text-[12.5px] leading-relaxed"
              style={{ color: "var(--text-primary)", wordBreak: "keep-all" }}
            >
              {copy.engineTipBody}
            </p>
          </div>
        </div>

        {/* Bottom Row: 1x3 Bold Accent Step Cards with Large SVG Arrows */}
        <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
          {copy.steps.map((text, idx) => (
            <React.Fragment key={idx}>
              <div
                className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl px-4 py-5 text-center shadow-md"
                style={{
                  background: "linear-gradient(135deg, var(--accent), #1d4ed8)",
                  color: "#ffffff",
                }}
              >
                <span
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[14px] font-bold"
                  style={{
                    backgroundColor: "rgba(255, 255, 255, 0.24)",
                    color: "#ffffff",
                  }}
                >
                  {idx + 1}
                </span>
                <span
                  className="text-[14px] font-bold leading-snug"
                  style={{ whiteSpace: "pre-line", wordBreak: "keep-all", color: "#ffffff" }}
                >
                  {text}
                </span>
              </div>
              {idx < copy.steps.length - 1 && (
                <svg
                  className="hidden shrink-0 sm:block"
                  width="36"
                  height="42"
                  viewBox="0 0 36 42"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                  aria-hidden="true"
                >
                  <path
                    d="M2 14H18V4L34 21L18 38V28H2V14Z"
                    fill="var(--accent)"
                  />
                </svg>
              )}
            </React.Fragment>
          ))}
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-6 py-2.5 text-[14px] font-semibold cursor-pointer whitespace-nowrap"
            style={{
              backgroundColor: "var(--accent)",
              color: "var(--accent-text)",
            }}
          >
            {copy.confirm}
          </button>
        </div>
      </div>
    </DraggableModal>
  );
};
