# 한글담 (Hangeuldam)

> PDF 문서를 마크다운 편집·미리보기를 거쳐 **한컴오피스 한글(`.hwpx`)** 문서로 변환하는 로컬 데스크톱 앱입니다.

---

## 한국어

### 1. 앱 개념
**한글담(Hangeuldam)** 은 복잡한 표·수식·이미지·다단 레이아웃이 포함된 PDF 파일을 깔끔한 **Markdown(`.md`)** 으로 변환한 뒤, 직관적인 분할 편집기에서 원문과 A4/프레젠테이션 미리보기를 보며 다듬고 최종적으로 **한컴오피스 한글(`.hwpx`)** 파일로 저장할 수 있는 데스크톱 애플리케이션입니다.

- **로컬 우선(Local-First):** 외부 서버 전송 없이 내 컴퓨터에서 오프라인으로 변환할 수 있습니다.
- **편집 후 내보내기:** 변환 직후 바로 HWPX로 묶지 않고 마크다운 편집·표 편집·이미지 캡처·페이지 배치 조정을 거쳐 품질을 높일 수 있습니다.
- **프로젝트 관리(`.hdproj`):** 원문, 이미지 에셋, 페이지 설정을 프로젝트 파일로 저장하고 언제든 이어서 작업할 수 있습니다.
- **양방향 탐색:** 마크다운 내용을 클릭하면 해당 내용이 있는 PDF 페이지로 자동 이동합니다.
- **미저장 보호:** 마크다운 변환 후 저장하지 않은 상태에서 닫기·초기화·새 파일 열기를 시도하면 **프로젝트 / 마크다운 / 한글 HWPX** 중 선택해 저장할 수 있도록 안내합니다.

### 2. 기본 사용 방법
1. **PDF 열기:** 왼쪽 사이드바의 **PDF 파일 열기**(또는 드래그 앤 드롭)로 변환할 PDF를 불러옵니다.
2. **인식 엔진 선택:** 왼쪽 사이드바의 **인식 엔진** 영역에서 문서 특성에 맞는 엔진을 선택합니다.
   - **기본 (`Docling` / `Marker` / `MinerU`):** 클릭하면 엔진 선택 모달이 열리며 특징·라이선스·설치 상태 확인, 자동 설치/재설치/삭제 및 **대용량 AI 모델 저장 경로**를 지정할 수 있습니다.
   - **Apple / Ollama / Gemini:** 필요에 따라 macOS 내장 OCR, 로컬 비전 LLM, 클라우드 API를 선택할 수 있습니다.
3. **변환 시작:** PDF 오른쪽 화살표 모양 **변환 시작** 버튼 또는 사이드바의 **변환 시작** 버튼을 클릭합니다.
4. **편집 및 미리보기:** **원문 편집 · 분할 · 미리보기** 탭에서 텍스트·표·이미지·수식을 수정하고, 용지 크기·방향(문서/프레젠테이션)을 맞춥니다.
5. **저장 및 내보내기:**
   - **한컴오피스 한글 HWPX로 저장(`.hwpx`)**
   - **마크다운(MD) 파일로 저장(`.md`)**
   - **프로젝트 저장(`.hdproj`)**

### 3. 사용하는 변환 엔진
| 구분 | 엔진 | 특징 | 라이선스 / 비고 |
| --- | --- | --- | --- |
| **기본 (로컬)** | **Docling** (IBM) | 기본 선택 모델. 표·레이아웃 구조 추출이 안정적이며 RapidOCR이 내장되어 즉시 사용 가능 | MIT |
| **기본 (로컬)** | **Marker** (Datalab) | PDF→Markdown 변환 속도가 빠르고 수식(LaTeX)·서식 재현 우수 | GPL-3.0 + 모델 가중치 별도 조건 |
| **기본 (로컬)** | **MinerU** (OpenDataLab) | 다단 학술 논문·수식·복잡한 레이아웃 복원력 우수 (한글 표는 Docling 권장) | AGPL-3.0 |
| **로컬 OCR** | **Apple Vision** | macOS 내장 네이티브 OCR(`ko-KR`, `en-US`) 무료·온디바이스 처리 | macOS 전용 |
| **로컬 LLM** | **Ollama** | 외부 전송 없는 오프라인 비전 LLM (`gemma4:e2b`, `gemma4:e4b`, `gemma4:12b`, `qwen2.5vl:7b` 등) | 로컬 설치 필요 |
| **클라우드 API** | **Gemini** | Google Gemini 비전 API 기반 고품질 레이아웃·표·수식 변환 | API 키 필요 |

> ※ 앱 내 자동 설치 시 파이썬 패키지 코드는 앱 가상환경(`.venv`)에 설치되며, **대용량 AI 모델 저장 경로** 설정은 변환 시 내려받는 HuggingFace·PyTorch 등의 모델 가중치에만 적용됩니다.

### 4. 애플 개발자 ID 서명 및 공증
- macOS 배포 파일(`.dmg`)은 **Apple Developer ID Application** 인증서(`JOOWAN KIM`, Team ID: `6G55J464M8`)로 **Hardened Runtime** 코드 서명 및 **Apple Notary Service(`notarytool`)** 공증·스테이플링(Staple) 처리가 완료된 정식 배포본입니다.

### 5. 라이선스
- 본 앱은 **누구나 자유롭게 이용**할 수 있습니다.
- 소스코드를 활용·수정·재배포하는 경우에는 **출처(개발자: 크리에이터 요셉 / GitHub: https://github.com/creatorjosephkr/pdf-to-hwpx)** 만 남겨 주세요.
- 단, 각 변환 엔진(Docling, Marker, MinerU 등)은 해당 프로젝트의 개별 라이선스를 따릅니다.

### 6. 개발자 정보
- **개발자:** 크리에이터 요셉
- **이메일:** creatorjospeh@kakao.com
- **블로그:** https://blog.naver.com/josephk1010
- **GitHub:** https://github.com/creatorjosephkr/pdf-to-hwpx

---

## English

### 1. Overview
**Hangeuldam (한글담)** is a local-first desktop app that converts PDF documents (including tables, formulas, figures, and multi-column layouts) into clean **Markdown (`.md`)**, lets you refine the result with a split editor and live A4/Presentation preview, and exports directly to **Hancom Office Hangul (`.hwpx`)**.

- **Local-First:** Convert PDFs completely offline on your machine without sending files to external servers.
- **Edit Before Export:** Fine-tune Markdown, HTML tables, captured images, and page layout before generating HWPX.
- **Project Saving (`.hdproj`):** Store Markdown, assets, and page settings together and resume anytime.
- **Click-to-Page Sync:** Clicking content in the converted Markdown scrolls the PDF viewer to the matching page.
- **Unsaved Changes Guard:** Prompts you to save as **Project / Markdown / HWPX** before closing, resetting, or opening another file.

### 2. Quick Start
1. **Open a PDF:** Click **Open PDF** in the left sidebar (or drag & drop a PDF).
2. **Choose a Vision Engine:** Select **Local** (`Docling`, `Marker`, or `MinerU`), **Apple**, **Ollama**, or **Gemini**. Clicking **Local** opens the engine selector modal where you can check descriptions, licenses, auto-install/reinstall/uninstall packages, and set a custom **AI Model Storage Path**.
3. **Start Conversion:** Click the arrow **Start Conversion** button beside the PDF preview or in the left sidebar.
4. **Edit & Preview:** Review and edit the output across **Edit · Split · Preview** modes.
5. **Save & Export:** Export to **HWPX (`.hwpx`)**, **Markdown (`.md`)**, or **Project (`.hdproj`)**.

### 3. Supported Engines
| Category | Engine | Highlights | License / Notes |
| --- | --- | --- | --- |
| **Local (Default)** | **Docling** (IBM) | Default model. Reliable tables and layout with built-in RapidOCR | MIT |
| **Local** | **Marker** (Datalab) | Fast PDF-to-Markdown conversion with strong LaTeX math formatting | GPL-3.0 + separate model terms |
| **Local** | **MinerU** (OpenDataLab) | Strong recovery for multi-column academic PDFs and formulas | AGPL-3.0 |
| **On-Device OCR** | **Apple Vision** | Built-in macOS Vision OCR (`ko-KR`, `en-US`), free and private | macOS only |
| **Local LLM** | **Ollama** | Offline vision LLM (`gemma4:e2b`, `gemma4:e4b`, `gemma4:12b`, `qwen2.5vl:7b`, etc.) | Requires local Ollama |
| **Cloud API** | **Gemini** | High-fidelity layout/table/formula conversion via Google Gemini API | API key required |

### 4. Apple Developer ID Signing & Notarization
- The macOS release image (`.dmg`) is signed with an **Apple Developer ID Application** certificate (`JOOWAN KIM`, Team ID: `6G55J464M8`) using **Hardened Runtime**, notarized via **Apple Notary Service**, and stapled.

### 5. License
- This app is **free for anyone to use**.
- If you use, modify, or redistribute the source code, please keep **attribution/credit** (Creator Joseph / https://github.com/creatorjosephkr/pdf-to-hwpx).
- Individual conversion engines (Docling, Marker, MinerU, etc.) remain subject to their respective licenses.

### 6. Developer
- **Developer:** Creator Joseph (크리에이터 요셉)
- **Email:** creatorjospeh@kakao.com
- **Blog:** https://blog.naver.com/josephk1010
- **GitHub:** https://github.com/creatorjosephkr/pdf-to-hwpx
