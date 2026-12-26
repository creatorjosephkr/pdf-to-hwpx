export type Lang = "ko" | "en";
export type ThemeMode = "system" | "light" | "dark";

export interface Messages {
  appName: string;
  openPdf: string;
  convertToMd: string;
  converting: string;
  saveMd: string;
  saveHwpx: string;
  savingHwpx: string;
  sidebarTitle: string;
  recentFiles: string;
  noRecentFiles: string;
  clearRecent: string;
  openFileBtn: string;
  sourcePdfTitle: string;
  markdownTitle: string;
  tabSource: string;
  tabPreview: string;
  tabSplit: string;
  noPdfTitle: string;
  noPdfDesc: string;
  noMdTitle: string;
  noMdDesc: string;
  pageLabel: (cur: number, total: number) => string;
  zoomIn: string;
  zoomOut: string;
  fitWidth: string;
  prevPage: string;
  nextPage: string;
  themeSystem: string;
  themeLight: string;
  themeDark: string;
  sponsor: string;
  exitApp: string;
  engineStarting: string;
  engineReady: string;
  engineError: string;
  engineRetry: string;
  engineModalTitle: string;
  engineModalSubtitle: string;
  enginePhaseBootstrapping: string;
  enginePhaseStarting: string;
  enginePhaseError: string;
  engineLogLabel: string;
  engineWaitHint: string;
  checkUpdates: string;
  sponsorTitle: string;
  sponsorSubtitle: string;
  kakaoDesc: string;
  paypalDesc: string;
  paypalBtn: string;
  close: string;
  updateTitle: string;
  updateChecking: string;
  updateAvailable: string;
  updateLatest: string;
  updateError: string;
  currentVersion: string;
  latestVersion: string;
  downloadBlog: string;
  downloadGithub: string;
  downloadQuitHint: string;
  checkAgain: string;
  shortcutsTitle: string;
  shortcutOpen: string;
  shortcutConvert: string;
  shortcutSaveHwpx: string;
  shortcutSaveMd: string;
  shortcutCloseModal: string;
  savedHwpxToast: string;
  savedMdToast: string;
  convertDoneToast: string;
  pagesInputPlaceholder: string;
  removeItem: string;
  stepOpenPdf: string;
  stepConvertMd: string;
  stepSaveHwpx: string;
  collapseSidebar: string;
  expandSidebar: string;
  pageSetupTitle: string;
  docModeDocument: string;
  docModePresentation: string;
  paperSizeLabel: string;
  aspectRatioLabel: string;
  orientationPortrait: string;
  orientationLandscape: string;
  matchPdfOriginal: string;
  previewFitWidth: string;
  previewActualSize: string;
  openProjectBtn: string;
  saveProjectBtn: string;
  recentProjects: string;
  noRecentProjects: string;
  savedProjectToast: string;
  openedProjectToast: string;
}

const KO: Messages = {
  appName: "한글담",
  openPdf: "PDF 열기",
  convertToMd: "변환 시작",
  converting: "변환 중...",
  saveMd: "마크다운(MD) 파일로 저장",
  saveHwpx: "한컴오피스 한글 HWPX 로 저장",
  savingHwpx: "저장 중...",
  sidebarTitle: "파일 탐색",
  recentFiles: "최근 파일",
  noRecentFiles: "최근 연 파일이 없습니다.",
  clearRecent: "목록 지우기",
  openFileBtn: "PDF 파일 열기",
  sourcePdfTitle: "원본 PDF 미리보기",
  markdownTitle: "변환 마크다운",
  tabSource: "원문 편집",
  tabPreview: "미리보기",
  tabSplit: "분할",
  noPdfTitle: "PDF 파일을 열어 주세요",
  noPdfDesc: "왼쪽 상단 버튼이나 사이드바에서 PDF를 선택하거나 창으로 끌어다 놓으세요.",
  noMdTitle: "변환 결과가 여기에 표시됩니다",
  noMdDesc: "PDF를 연 뒤 상단의 'MD 변환' 버튼을 눌러 마크다운으로 변환하세요.",
  pageLabel: (cur, total) => `${cur} / ${total}`,
  zoomIn: "확대",
  zoomOut: "축소",
  fitWidth: "맞춤",
  prevPage: "이전 페이지",
  nextPage: "다음 페이지",
  themeSystem: "시스템",
  themeLight: "라이트",
  themeDark: "다크",
  sponsor: "후원",
  exitApp: "종료",
  engineStarting: "로컬 변환 엔진을 시작하는 중...",
  engineReady: "변환 엔진 준비됨",
  engineError: "엔진 연결 실패",
  engineRetry: "재시도",
  engineModalTitle: "변환 엔진 준비 중",
  engineModalSubtitle: "PDF 레이아웃 분석 엔진을 로컬에서 초기화하고 있습니다.",
  enginePhaseBootstrapping: "엔진 환경 구성 중",
  enginePhaseStarting: "변환 서버 시작 중",
  enginePhaseError: "엔진 시작 실패",
  engineLogLabel: "진행 로그",
  engineWaitHint: "최초 실행 시 필요한 구성 요소를 준비하므로 잠시 시간이 걸릴 수 있습니다.",
  checkUpdates: "업데이트 확인",
  sponsorTitle: "개발자 후원하기",
  sponsorSubtitle: "지속적인 개발과 유지보수에 큰 힘이 됩니다.",
  kakaoDesc: "카카오뱅크 앱 또는 카메라로 QR 코드를 스캔해 주세요.",
  paypalDesc: "PayPal 페이지로 이동하여 간편하게 후원할 수 있습니다.",
  paypalBtn: "PayPal로 후원하기",
  close: "닫기",
  updateTitle: "업데이트 확인",
  updateChecking: "최신 버전을 확인하는 중...",
  updateAvailable: "새 버전이 있습니다.",
  updateLatest: "최신 버전을 사용 중입니다.",
  updateError: "업데이트 정보를 불러오지 못했습니다.",
  currentVersion: "현재 버전",
  latestVersion: "최신 버전",
  downloadBlog: "개발자 블로그에서 다운로드",
  downloadGithub: "GitHub 저장소에서 다운로드",
  downloadQuitHint: "다운로드 버튼을 누르면 브라우저가 열리고 앱이 종료됩니다.",
  checkAgain: "다시 확인",
  shortcutsTitle: "단축키 안내",
  shortcutOpen: "PDF 파일 열기",
  shortcutConvert: "마크다운 변환 시작",
  shortcutSaveHwpx: "HWPX 파일로 저장",
  shortcutSaveMd: "마크다운(.md) 저장",
  shortcutCloseModal: "모달 창 닫기",
  savedHwpxToast: "HWPX 파일을 저장했습니다.",
  savedMdToast: "마크다운 파일을 저장했습니다.",
  convertDoneToast: "마크다운 변환이 완료되었습니다.",
  pagesInputPlaceholder: "전체 (예: 1-3)",
  removeItem: "삭제",
  stepOpenPdf: "PDF 파일 열기",
  stepConvertMd: "마크다운으로 변환하기",
  stepSaveHwpx: "한글 HWPX 파일로 저장하기",
  collapseSidebar: "사이드바 접기",
  expandSidebar: "사이드바 펼치기",
  pageSetupTitle: "용지 · 화면 설정",
  docModeDocument: "문서",
  docModePresentation: "프레젠테이션",
  paperSizeLabel: "용지 규격",
  aspectRatioLabel: "화면 비율",
  orientationPortrait: "세로",
  orientationLandscape: "가로",
  matchPdfOriginal: "PDF 원본 맞춤",
  previewFitWidth: "가로폭 맞춤",
  previewActualSize: "실제 크기 (100%)",
  openProjectBtn: "프로젝트 열기",
  saveProjectBtn: "프로젝트 저장",
  recentProjects: "최근 프로젝트",
  noRecentProjects: "최근 연 프로젝트가 없습니다.",
  savedProjectToast: "프로젝트(.hdproj)를 저장했습니다.",
  openedProjectToast: "프로젝트를 열었습니다.",
};

const EN: Messages = {
  appName: "Hangeuldam",
  openPdf: "Open PDF",
  convertToMd: "Start Conversion",
  converting: "Converting...",
  saveMd: "Save as Markdown (.md)",
  saveHwpx: "Save as Hancom HWPX",
  savingHwpx: "Saving...",
  sidebarTitle: "Files",
  recentFiles: "Recent Files",
  noRecentFiles: "No recent files.",
  clearRecent: "Clear",
  openFileBtn: "Open PDF File",
  sourcePdfTitle: "Source PDF Preview",
  markdownTitle: "Converted Markdown",
  tabSource: "Edit",
  tabPreview: "Preview",
  tabSplit: "Split",
  noPdfTitle: "Open a PDF file",
  noPdfDesc: "Choose a PDF from the toolbar or sidebar, or drag and drop it here.",
  noMdTitle: "Converted output appears here",
  noMdDesc: "Open a PDF and click 'Convert MD' to generate editable Markdown.",
  pageLabel: (cur, total) => `${cur} / ${total}`,
  zoomIn: "Zoom In",
  zoomOut: "Zoom Out",
  fitWidth: "Fit",
  prevPage: "Previous Page",
  nextPage: "Next Page",
  themeSystem: "System",
  themeLight: "Light",
  themeDark: "Dark",
  sponsor: "Sponsor",
  exitApp: "Quit",
  engineStarting: "Starting local conversion engine...",
  engineReady: "Engine ready",
  engineError: "Engine unavailable",
  engineRetry: "Retry",
  engineModalTitle: "Preparing Conversion Engine",
  engineModalSubtitle: "Initializing the local PDF layout analysis engine.",
  enginePhaseBootstrapping: "Setting up environment",
  enginePhaseStarting: "Starting engine server",
  enginePhaseError: "Engine startup failed",
  engineLogLabel: "Progress Log",
  engineWaitHint: "First launch may take a moment while dependencies are prepared.",
  checkUpdates: "Check Updates",
  sponsorTitle: "Support the Developer",
  sponsorSubtitle: "Your support helps keep this project maintained.",
  kakaoDesc: "Scan the QR code with KakaoBank or your camera app.",
  paypalDesc: "Visit PayPal to send a quick donation.",
  paypalBtn: "Donate via PayPal",
  close: "Close",
  updateTitle: "Software Update",
  updateChecking: "Checking for updates...",
  updateAvailable: "A new version is available.",
  updateLatest: "You are up to date.",
  updateError: "Failed to check for updates.",
  currentVersion: "Current",
  latestVersion: "Latest",
  downloadBlog: "Download from Blog",
  downloadGithub: "Download from GitHub",
  downloadQuitHint: "Clicking a download button opens the browser and closes the app.",
  checkAgain: "Check Again",
  shortcutsTitle: "Keyboard Shortcuts",
  shortcutOpen: "Open PDF file",
  shortcutConvert: "Convert PDF to Markdown",
  shortcutSaveHwpx: "Save as HWPX",
  shortcutSaveMd: "Save as Markdown (.md)",
  shortcutCloseModal: "Close modal",
  savedHwpxToast: "Saved HWPX file.",
  savedMdToast: "Saved Markdown file.",
  convertDoneToast: "Markdown conversion completed.",
  pagesInputPlaceholder: "All (e.g. 1-3)",
  removeItem: "Remove",
  stepOpenPdf: "Open PDF File",
  stepConvertMd: "Convert to Markdown",
  stepSaveHwpx: "Save as HWPX",
  collapseSidebar: "Collapse sidebar",
  expandSidebar: "Expand sidebar",
  pageSetupTitle: "Page & Ratio Setup",
  docModeDocument: "Document",
  docModePresentation: "Presentation",
  paperSizeLabel: "Paper Size",
  aspectRatioLabel: "Aspect Ratio",
  orientationPortrait: "Portrait",
  orientationLandscape: "Landscape",
  matchPdfOriginal: "Match PDF",
  previewFitWidth: "Fit Width",
  previewActualSize: "Actual Size (100%)",
  openProjectBtn: "Open Project",
  saveProjectBtn: "Save Project",
  recentProjects: "Recent Projects",
  noRecentProjects: "No recent projects.",
  savedProjectToast: "Saved project (.hdproj).",
  openedProjectToast: "Opened project.",
};

export function getMessages(lang: Lang): Messages {
  return lang === "en" ? EN : KO;
}
