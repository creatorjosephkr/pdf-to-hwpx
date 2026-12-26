import React from "react";
import {
  ArrowDown,
  ArrowRight,
  Cpu,
  FileCode2,
  FileDown,
  FileText,
  Image as ImageIcon,
  Layers,
  ShieldCheck,
  Sparkles,
  Table,
} from "lucide-react";
import type { Lang } from "../lib/i18n";

interface WelcomeInfographicProps {
  lang: Lang;
  onOpenPdf: () => void;
  onOpenProject: () => void;
}

export const WelcomeInfographic: React.FC<WelcomeInfographicProps> = ({
  lang,
}) => {
  const isEn = lang === "en";

  const copy = isEn
    ? {
        badge: "New Markdown-Bridge Approach",
        title: "Preserve Formatting from PDF to Hancom HWPX",
        subtitle:
          "Instead of plain text dumping, Hangeuldam converts PDFs into structured Markdown first—preserving layout, tables, formulas, and figures before generating a clean HWPX document.",
        steps: [
          {
            num: "01",
            tag: "Source PDF",
            title: "Layout Analysis",
            desc: "Detects columns, headings, merged tables, formulas, and embedded figures locally.",
          },
          {
            num: "02",
            tag: "Markdown Bridge",
            title: "Edit & Verify",
            desc: "Review and refine the structured Markdown side-by-side with live preview before export.",
          },
          {
            num: "03",
            tag: "Hancom HWPX",
            title: "Faithful Output",
            desc: "Exports a native .hwpx file with tables, styles, and images embedded cleanly.",
          },
        ],
        highlights: [
          { icon: Table, label: "Merged Tables", desc: "Keeps rowspan / colspan intact" },
          { icon: ImageIcon, label: "Embedded Images", desc: "Crops & packs figures into HWPX" },
          { icon: Layers, label: "Editable Bridge", desc: "Fix anything in Markdown first" },
          { icon: ShieldCheck, label: "Local First", desc: "Private on-device conversion" },
        ],
        enginesTitle: "Choose a Recognition Engine (in Sidebar)",
        engines: [
          {
            icon: ShieldCheck,
            badge: "Offline · All OS",
            title: "Local Engine",
            desc: "Offline parsers with no API key required — choose Docling (tables/layout), Marker (fast math/MD), or MinerU (complex academic PDFs).",
          },
          {
            icon: Cpu,
            badge: "macOS · Free",
            title: "Apple Vision",
            desc: "On-device macOS OCR (macOS 13+). Free, unlimited, and works well for slides and scanned PDFs.",
          },
          {
            icon: Layers,
            badge: "Local LLM · Free",
            title: "Ollama",
            desc: "100% offline & private local vision LLM. Recommended: gemma4:e2b, gemma4:e4b (default), gemma4:12b, qwen2.5vl:7b.",
          },
          {
            icon: Sparkles,
            badge: "Free Tier · Cloud",
            title: "Gemini API",
            desc: "Uses Flash models (3.5 Flash-Lite / 3.5 Flash / 3.6 Flash) for top slide, card, and table layout accuracy.",
          },
        ],
        openProjectCta: "Open Project",
        cta: "Open PDF File",
        hint: "or drag and drop a PDF / .hdproj anywhere in this window",
      }
    : {
        badge: "마크다운 기반의 새로운 변환 접근 방식",
        title: "서식을 살리는 PDF → HWPX 변환",
        subtitle:
          "한글담은 마크다운 서식을 중간 구조로 활용해 표∙수식∙그림 서식을 최대한 유지하면서 한컴오피스 한글(HWPX) 파일로 변환합니다.",
        steps: [
          {
            num: "01",
            tag: "원본 PDF",
            title: "레이아웃 정밀 분석",
            desc: "다단 구조, 제목 계층, 병합 표, 수식, 그림 영역을 로컬에서 분석합니다.",
          },
          {
            num: "02",
            tag: "마크다운 서식",
            title: "편집 및 미리보기",
            desc: "서식이 보존된 마크다운 원문을 미리보기로 확인하고 바로 수정할 수 있습니다.",
          },
          {
            num: "03",
            tag: "한글 HWPX",
            title: "서식 유지 저장",
            desc: "표·스타일·이미지가 내장된 한컴오피스 한글(.hwpx) 문서로 생성합니다.",
          },
        ],
        highlights: [
          { icon: Table, label: "표 · 병합 셀 보존", desc: "복잡한 표 구조 유지" },
          { icon: ImageIcon, label: "그림 자동 내장", desc: "추출 이미지 HWPX 포함" },
          { icon: Layers, label: "중간 서식 편집", desc: "저장 전 원문 손쉽게 수정" },
          { icon: ShieldCheck, label: "로컬 우선 처리", desc: "기기 내 안전한 변환" },
        ],
        enginesTitle: "인식 엔진 안내 (왼쪽 사이드바에서 선택)",
        engines: [
          {
            icon: ShieldCheck,
            badge: "오프라인 · 기본",
            title: "기본 엔진",
            desc: "API 키 없이 동작하는 오프라인 엔진으로 Docling(표·레이아웃), Marker(고속·수식), MinerU(학술 논문·다단) 중 선택할 수 있습니다.",
          },
          {
            icon: Cpu,
            badge: "macOS · 무료",
            title: "Apple Vision",
            desc: "기기 내 로컬 OCR(macOS 13+)로 무료·무제한 사용 가능합니다. 슬라이드·스캔 문서에 적합합니다.",
          },
          {
            icon: Layers,
            badge: "로컬 LLM · 무료",
            title: "Ollama",
            desc: "외부 전송 없는 오프라인 비전 LLM입니다. 권장: gemma4:e2b, gemma4:e4b(기본), gemma4:12b, qwen2.5vl:7b.",
          },
          {
            icon: Sparkles,
            badge: "무료 등급 · 클라우드",
            title: "Gemini API",
            desc: "Flash 모델(3.5 Flash-Lite / 3.5 Flash 등)로 복잡한 슬라이드·카드·표 서식을 정교하게 재현합니다.",
          },
        ],
        openProjectCta: "프로젝트 열기",
        cta: "PDF 파일 열기",
        hint: "또는 PDF / .hdproj 파일을 이 창으로 끌어다 놓으세요",
      };

  const stepIcons = [FileText, FileCode2, FileDown];

  return (
    <div className="flex h-full w-full flex-col gap-2.5 px-5 py-2.5 lg:px-6">
      {/* Hero Header */}
      <div className="text-center space-y-1.5">
        <div
          className="inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 text-[12px] font-semibold"
          style={{
            borderColor: "var(--accent)",
            backgroundColor: "var(--accent-soft)",
            color: "var(--accent)",
          }}
        >
          <Layers className="h-3.5 w-3.5 shrink-0" />
          <span>{copy.badge}</span>
        </div>

        <h1 className="text-[26px] lg:text-[28px] font-bold tracking-tight leading-tight" style={{ color: "var(--text-primary)", wordBreak: "keep-all" }}>
          {copy.title}
        </h1>

        <p
          className="mx-auto w-full text-[13.5px] leading-snug"
          style={{ color: "var(--text-secondary)", wordBreak: "keep-all" }}
        >
          {copy.subtitle}
        </p>
      </div>

      {/* Top 2-Col: Webtoon Strip (left) + 3-Step Pipeline (right) — side by side on md+ */}
      <div className="grid w-full flex-[1.2] min-h-0 grid-cols-1 gap-2.5 md:grid-cols-12">
        <div
          className="flex items-stretch rounded-2xl border p-2.5 shadow-xs md:col-span-6"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--bg-surface)",
          }}
        >
          <div className="grid w-full grid-cols-3 gap-2">
            {(isEn
              ? [
                  {
                    img: "/webtoon/panel1.jpg",
                    num: "01",
                    bubble: "Converting PDF directly to HWP isn't easy…",
                  },
                  {
                    img: "/webtoon/panel2.jpg",
                    num: "02",
                    bubble: "What if I convert via Markdown first?",
                  },
                  {
                    img: "/webtoon/panel3.jpg",
                    num: "03",
                    bubble: "Whoa—best result I've ever gotten!",
                  },
                ]
              : [
                  {
                    img: "/webtoon/panel1.jpg",
                    num: "01",
                    bubble: "PDF를 HWP 파일로 바꾸기 쉽지 않네",
                  },
                  {
                    img: "/webtoon/panel2.jpg",
                    num: "02",
                    bubble: "그럼, 마크다운으로 바꿔서 해 볼까?",
                  },
                  {
                    img: "/webtoon/panel3.jpg",
                    num: "03",
                    bubble: "오~ 지금까지 방법 중에 가장 잘 되네!",
                  },
                ]
            ).map((panel) => (
              <div
                key={panel.num}
                className="flex flex-col overflow-hidden rounded-xl border"
                style={{
                  borderColor: "var(--border-strong)",
                  backgroundColor: "var(--bg-subtle)",
                }}
              >
                <div className="relative aspect-[4/3] w-full flex-1 overflow-hidden">
                  <img
                    src={panel.img}
                    alt={panel.bubble}
                    className="h-full w-full object-cover"
                    draggable={false}
                  />
                </div>
                <div
                  className="px-2 py-1.5 text-center text-[12px] font-semibold leading-snug"
                  style={{
                    color: "var(--text-primary)",
                    backgroundColor: "var(--bg-surface)",
                    borderTop: "1px solid var(--border)",
                    wordBreak: "keep-all",
                  }}
                >
                  {panel.bubble}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 3-Step Visual Pipeline */}
        <div
          className="flex items-stretch rounded-2xl border p-2.5 shadow-xs md:col-span-6"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--bg-surface)",
          }}
        >
          <div className="flex w-full flex-col items-stretch gap-1.5 sm:flex-row sm:items-stretch">
            {copy.steps.map((step, idx) => {
              const Icon = stepIcons[idx];
              return (
                <React.Fragment key={step.num}>
                  <div
                    className="flex flex-1 flex-col gap-1.5 rounded-xl border p-2.5"
                    style={{
                      borderColor: "var(--border)",
                      backgroundColor: "var(--bg-subtle)",
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-xl"
                        style={{
                          backgroundColor: "var(--bg-surface)",
                          color: "var(--accent)",
                          border: "1px solid var(--border)",
                        }}
                      >
                        <Icon className="h-6 w-6" />
                      </span>
                      <span
                        className="text-[24px] font-extrabold leading-none tracking-tight"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {step.num}
                      </span>
                    </div>

                    <div>
                      <div
                        className="text-[12px] font-semibold"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {step.tag}
                      </div>
                      <div
                        className="text-[16.5px] font-bold mt-0.5 leading-snug"
                        style={{ color: "var(--text-primary)", wordBreak: "keep-all" }}
                      >
                        {step.title}
                      </div>
                    </div>

                    <p
                      className="text-[12px] leading-snug text-justify"
                      style={{ color: "var(--text-secondary)", wordBreak: "keep-all" }}
                    >
                      {step.desc}
                    </p>
                  </div>

                  {idx < copy.steps.length - 1 && (
                    <div className="flex shrink-0 items-center justify-center" style={{ color: "var(--accent)" }}>
                      <ArrowRight className="hidden h-3.5 w-3.5 sm:block" />
                      <ArrowDown className="h-3.5 w-3.5 sm:hidden" />
                    </div>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      </div>

      {/* Key Benefits Strip */}
      <div className="grid w-full flex-[0.55] min-h-0 grid-cols-2 gap-2.5 sm:grid-cols-4">
        {copy.highlights.map(({ icon: Icon, label, desc }) => (
          <div
            key={label}
            className="flex h-full flex-col items-center justify-center gap-1.5 rounded-xl border px-4 py-3 text-center"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--bg-surface)",
            }}
          >
            <Icon className="h-10 w-10 shrink-0" style={{ color: "var(--accent)" }} />
            <div className="min-w-0">
              <div className="text-[16px] font-bold truncate" style={{ color: "var(--text-primary)" }}>
                {label}
              </div>
              <div className="text-[12px] truncate" style={{ color: "var(--text-muted)" }}>
                {desc}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Recognition Engine Guide */}
      <div
        className="flex w-full flex-[1.05] min-h-0 flex-col rounded-2xl border p-3.5 shadow-xs gap-2.5"
        style={{
          borderColor: "var(--border)",
          backgroundColor: "var(--bg-surface)",
        }}
      >
        <div
          className="text-center text-[17px] font-bold tracking-tight shrink-0"
          style={{ color: "var(--text-primary)" }}
        >
          {copy.enginesTitle}
        </div>
        <div className="grid flex-1 min-h-0 grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {copy.engines.map(({ icon: Icon, badge, title, desc }) => {
            const isGemini = title.toLowerCase().includes("gemini");
            return (
            <div
              key={title}
              className="flex h-full flex-col justify-start gap-1.5 rounded-xl border p-3"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--bg-subtle)",
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 min-w-0">
                  <Icon className="h-4 w-4 shrink-0" style={{ color: "var(--accent)" }} />
                  <span className="text-[16px] font-bold truncate" style={{ color: "var(--text-primary)" }}>
                    {title}
                  </span>
                </div>
                <span
                  className="shrink-0 rounded-full px-2 py-0.5 text-[12px] font-semibold whitespace-nowrap"
                  style={{
                    backgroundColor: "var(--accent-soft)",
                    color: "var(--accent)",
                  }}
                >
                  {badge}
                </span>
              </div>
              <p
                className="text-[12px] leading-snug text-justify"
                style={{ color: "var(--text-secondary)", wordBreak: "keep-all" }}
              >
                {desc}
              </p>
              {isGemini && (
                <>
                  <p
                    className="text-[12px] leading-snug text-justify"
                    style={{
                      color: "var(--text-secondary)",
                      wordBreak: "keep-all",
                    }}
                  >
                    {isEn
                      ? "Your Gemini API Key is stored securely on your PC only and never sent to our servers."
                      : "API Key는 외부에 전송되지 않고 사용자 PC에만 안전하게 저장됩니다."}
                  </p>
                  <p
                    className="text-[12px] leading-snug text-justify"
                    style={{
                      color: "var(--warning, #d97706)",
                      wordBreak: "keep-all",
                    }}
                  >
                    {isEn
                      ? "When converting with Gemini, PDF documents and internal prompts may be used by Google for product improvement and training. Use caution with sensitive personal or corporate data."
                      : "Gemini를 모델로 선택하여 변환할 경우 PDF 문서와 내부적인 처리 프롬프트는 Google의 제품 개선 및 학습에 활용될 수 있습니다. 민감한 개인정보나 기업 데이터는 주의가 필요합니다."}
                  </p>
                </>
              )}
            </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
