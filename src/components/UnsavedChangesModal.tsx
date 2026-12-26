import React, { useState } from "react";
import { AlertTriangle, Check, FileCode2, FileText, FolderKanban, Loader2 } from "lucide-react";
import { DraggableModal } from "./DraggableModal";
import type { Lang } from "../lib/i18n";

export type SaveTargetFormat = "project" | "markdown" | "hwpx";

interface UnsavedChangesModalProps {
  open: boolean;
  lang: Lang;
  busy?: boolean;
  onSaveAndContinue: (format: SaveTargetFormat) => Promise<void> | void;
  onDiscardAndContinue: () => Promise<void> | void;
  onCancel: () => void;
}

export const UnsavedChangesModal: React.FC<UnsavedChangesModalProps> = ({
  open,
  lang,
  busy = false,
  onSaveAndContinue,
  onDiscardAndContinue,
  onCancel,
}) => {
  const isEn = lang === "en";
  const [selected, setSelected] = useState<SaveTargetFormat>("project");

  const options: Array<{
    id: SaveTargetFormat;
    icon: React.ComponentType<{ className?: string }>;
    titleKo: string;
    titleEn: string;
    descKo: string;
    descEn: string;
  }> = [
    {
      id: "project",
      icon: FolderKanban,
      titleKo: "프로젝트 (.hdproj)",
      titleEn: "Project (.hdproj)",
      descKo: "마크다운·이미지·페이지 설정을 모두 저장해 나중에 이어서 작업할 수 있습니다.",
      descEn: "Saves Markdown, images, and layout settings so you can resume later.",
    },
    {
      id: "markdown",
      icon: FileCode2,
      titleKo: "마크다운 (.md)",
      titleEn: "Markdown (.md)",
      descKo: "변환된 마크다운 원문 텍스트 파일로 저장합니다.",
      descEn: "Saves the converted content as a plain Markdown (.md) file.",
    },
    {
      id: "hwpx",
      icon: FileText,
      titleKo: "한글 HWPX (.hwpx)",
      titleEn: "Hancom HWPX (.hwpx)",
      descKo: "한컴오피스 한글에서 바로 열 수 있는 HWPX 문서로 저장합니다.",
      descEn: "Exports as an HWPX document ready for Hancom Office Hangul.",
    },
  ];

  return (
    <DraggableModal
      open={open}
      title={isEn ? "Unsaved Changes" : "저장하지 않은 내용이 있습니다"}
      subtitle={
        isEn
          ? "Choose how to save before closing, or discard changes."
          : "닫기 전에 저장할 형식을 선택하거나 저장 없이 닫을 수 있습니다."
      }
      maxWidthClass="max-w-3xl"
      inlineHeader
      closeLabel={isEn ? "Cancel" : "취소"}
      onClose={busy ? () => undefined : onCancel}
      icon={<AlertTriangle className="h-5 w-5 shrink-0" style={{ color: "#d97706" }} />}
    >
      <div className="p-5 space-y-4">
        <p className="text-[13px] leading-relaxed" style={{ color: "var(--text-secondary)" }}>
          {isEn
            ? "Your converted Markdown content has not been saved yet. If you continue without saving, these changes will be lost."
            : "마크다운 변환 후 저장하지 않은 내용이 있습니다. 저장하지 않고 닫으면 작업 내용이 사라집니다. 저장 방식을 선택해 주세요."}
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {options.map((opt) => {
            const Icon = opt.icon;
            const isSelected = selected === opt.id;
            return (
              <div
                key={opt.id}
                role="button"
                tabIndex={0}
                onClick={() => !busy && setSelected(opt.id)}
                onKeyDown={(e) => {
                  if (!busy && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    setSelected(opt.id);
                  }
                }}
                className="relative flex flex-col items-center justify-start gap-2.5 rounded-xl border px-4 py-5 text-center transition-colors cursor-pointer"
                style={{
                  borderColor: isSelected ? "var(--accent)" : "var(--border)",
                  backgroundColor: isSelected ? "var(--accent-soft)" : "var(--bg-surface)",
                }}
              >
                <span
                  className="absolute right-3 top-3 flex h-4.5 w-4.5 items-center justify-center rounded-full border"
                  style={{
                    borderColor: isSelected ? "var(--accent)" : "var(--border-strong)",
                    backgroundColor: isSelected ? "var(--accent)" : "transparent",
                    color: "var(--accent-text)",
                  }}
                >
                  {isSelected && <Check className="h-3 w-3 stroke-[3]" />}
                </span>
                <span
                  className="flex h-12 w-12 items-center justify-center rounded-xl border"
                  style={{
                    borderColor: isSelected ? "var(--accent)" : "var(--border)",
                    backgroundColor: "var(--bg-app)",
                    color: isSelected ? "var(--accent)" : "var(--text-secondary)",
                  }}
                >
                  <Icon className="h-7 w-7" />
                </span>
                <div className="text-[15px] font-bold" style={{ color: "var(--text-primary)" }}>
                  {isEn ? opt.titleEn : opt.titleKo}
                </div>
                <div
                  className="text-[12px] leading-snug"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {isEn ? opt.descEn : opt.descKo}
                </div>
              </div>
            );
          })}
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t"
          style={{ borderColor: "var(--border)" }}
        >
          <button
            type="button"
            disabled={busy}
            onClick={() => void onDiscardAndContinue()}
            className="rounded-lg border px-3.5 py-1.5 text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
            style={{
              borderColor: "rgba(239, 68, 68, 0.45)",
              backgroundColor: "var(--danger-soft)",
              color: "var(--danger)",
            }}
          >
            {isEn ? "Don't Save" : "저장 안 함"}
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className="rounded-lg border px-3.5 py-1.5 text-[12.5px] font-medium cursor-pointer disabled:opacity-50"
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
              disabled={busy}
              onClick={() => void onSaveAndContinue(selected)}
              className="inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-[12.5px] font-semibold cursor-pointer disabled:opacity-50"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{isEn ? "Save & Continue" : "저장 후 계속"}</span>
            </button>
          </div>
        </div>
      </div>
    </DraggableModal>
  );
};
