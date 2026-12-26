import React from "react";
import { ShieldCheck } from "lucide-react";
import { DraggableModal } from "./DraggableModal";
import type { Lang } from "../lib/i18n";

interface PrivacyPolicyModalProps {
  open: boolean;
  lang: Lang;
  onClose: () => void;
}

export const PrivacyPolicyModal: React.FC<PrivacyPolicyModalProps> = ({
  open,
  lang,
  onClose,
}) => {
  const isEn = lang === "en";

  const copy = isEn
    ? {
        title: "Privacy Policy",
        close: "Close",
        updated: "Last updated: December 2026",
        intro:
          "Hangeuldam is designed with a local-first architecture. The developer does not operate a separate server to collect or store your documents, personal information, or API keys.",
        sections: [
          {
            heading: "1. Local Document Processing (Default / Apple Vision)",
            body: "When using Apple Vision (macOS) or the Local Engine (Docling), your PDF files, extracted text, images, and generated HWPX files are processed strictly on your computer and are never transmitted externally.",
          },
          {
            heading: "2. Gemini API Key Storage & Security",
            body: "Any Google Gemini API key you enter is stored securely only on your own PC (local app storage) and is never sent to or collected by the developer. It is used solely to communicate directly with the official Google Gemini API from your device.",
          },
          {
            heading: "3. Data Transmission When Using Gemini API",
            body: "When you select Gemini to convert a PDF, the document and internal processing prompts may be used by Google to improve its products and train its models. Please exercise caution with sensitive personal information or confidential corporate data.",
          },
          {
            heading: "4. Local Projects & Recent Files",
            body: "Project files (.hdproj), recent file lists, and layout preferences are stored exclusively on your local PC. Clearing the list or deleting files removes them immediately.",
          },
          {
            heading: "5. Update Checks",
            body: "When checking for updates, only the latest release metadata is queried from GitHub Releases. No user documents, file names, or personal identifiers are transmitted.",
          },
        ],
      }
    : {
        title: "개인정보 처리방침",
        close: "닫기",
        updated: "최종 업데이트: 2026년 12월",
        intro:
          "한글담(Hangeuldam)은 로컬 우선 원칙으로 설계되었습니다. 개발자는 사용자의 문서, 개인정보 또는 API 키를 수집·저장하는 별도 서버를 운영하지 않습니다.",
        sections: [
          {
            heading: "1. 로컬 문서 처리 (Apple Vision / 기본 엔진)",
            body: "Apple Vision(macOS) 또는 기본 로컬 엔진(Docling)을 사용할 경우, PDF 원본·추출 텍스트·이미지·생성된 HWPX 파일은 모두 사용자 PC 내부에서만 처리되며 외부 서버로 전송되지 않습니다.",
          },
          {
            heading: "2. Gemini API Key 저장 및 보안",
            body: "사용자가 입력한 Google Gemini API Key는 개발자에게 전송되거나 수집되지 않으며, 사용자 PC(앱 로컬 저장소)에만 안전하게 저장됩니다. 해당 키는 오직 사용자 기기에서 Google 공식 Gemini API를 직접 호출할 때만 사용됩니다.",
          },
          {
            heading: "3. Gemini API 선택 시 데이터 전송",
            body: "Gemini를 모델로 선택하여 변환할 경우 PDF 문서와 내부적인 처리 프롬프트는 Google의 제품 개선 및 학습에 활용될 수 있습니다. 민감한 개인정보나 기업 데이터는 주의가 필요합니다.",
          },
          {
            heading: "4. 프로젝트 및 최근 파일 기록",
            body: "프로젝트 파일(.hdproj), 최근 파일/프로젝트 목록, 용지·언어·테마 설정은 모두 사용자 PC 로컬에만 저장되며 언제든 목록을 지우거나 삭제할 수 있습니다.",
          },
          {
            heading: "5. 업데이트 확인",
            body: "업데이트 확인 시 GitHub Releases에서 최신 버전 정보만 조회하며, 사용자 문서 내용이나 파일 이름 등 어떠한 개인정보도 전송하지 않습니다.",
          },
        ],
      };

  return (
    <DraggableModal
      open={open}
      title={copy.title}
      maxWidthClass="max-w-4xl"
      closeLabel={copy.close}
      onClose={onClose}
      icon={<ShieldCheck className="h-4 w-4 shrink-0" style={{ color: "var(--accent)" }} />}
    >
      <div className="p-5 space-y-3 text-[12.5px] leading-relaxed">
        <div
          className="rounded-lg border px-4 py-2.5"
          style={{
            borderColor: "var(--accent)",
            backgroundColor: "var(--accent-soft)",
            color: "var(--text-primary)",
            wordBreak: "keep-all",
          }}
        >
          {copy.intro}
        </div>

        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {copy.sections.map((sec, idx) => (
            <section
              key={sec.heading}
              className={`rounded-lg border p-3 space-y-1 ${idx === copy.sections.length - 1 ? "md:col-span-2" : ""}`}
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--bg-subtle)",
              }}
            >
              <h3 className="text-[12.5px] font-bold" style={{ color: "var(--text-primary)" }}>
                {sec.heading}
              </h3>
              <p
                className="text-[12px] leading-relaxed"
                style={{ color: "var(--text-secondary)", wordBreak: "keep-all" }}
              >
                {sec.body}
              </p>
            </section>
          ))}
        </div>

        <p className="text-right text-[11px]" style={{ color: "var(--text-muted)" }}>
          {copy.updated}
        </p>
      </div>
    </DraggableModal>
  );
};
