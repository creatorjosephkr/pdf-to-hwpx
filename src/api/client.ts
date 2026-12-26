import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import type {
  AppMeta,
  ConvertRequest,
  GeminiTestResponse,
  OllamaModelsResponse,
  HealthResponse,
  InstallableEngineId,
  JobStatusResponse,
  MarkdownImageMode,
  MarkdownPreviewResponse,
  ModelCacheDirResponse,
  ParserInstallResponse,
  ParsersStatusResponse,
  SessionResponse,
  SidecarStatus,
  UpdateCheckResponse,
} from "../types/engine";

const FALLBACK_URL =
  (import.meta.env.VITE_ENGINE_URL as string | undefined) || "http://127.0.0.1:18765";

export const BLOG_URL = "https://blog.naver.com/josephk1010";
export const GITHUB_REPO_URL = "https://github.com/creatorjosephkr/pdf-to-hwpx";
export const GITHUB_RELEASES_URL = `${GITHUB_REPO_URL}/releases`;
export const PAYPAL_URL = "https://www.paypal.com/paypalme/tech1010?locale.x=ko_KR&country.x=KR";

let cachedBaseUrl: string | null = null;

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function getEngineBaseUrl(): Promise<string> {
  if (cachedBaseUrl) return cachedBaseUrl;
  if (isTauriRuntime()) {
    try {
      const url = await invoke<string>("get_engine_url");
      if (url) {
        cachedBaseUrl = url;
        return url;
      }
    } catch {
      // fall back to default URL
    }
  }
  cachedBaseUrl = FALLBACK_URL;
  return cachedBaseUrl;
}

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const base = await getEngineBaseUrl();
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, init);
  } catch {
    throw new Error("로컬 변환 엔진에 연결할 수 없습니다.");
  }
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const errBody = (await res.json()) as { detail?: string };
      if (errBody.detail) msg = errBody.detail;
    } catch {
      // ignore json parse error
    }
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export interface PageObjectItem {
  id: string;
  kind: "table" | "image" | "text" | "vector";
  label: string;
  markdown: string;
  x0_pct: number;
  y0_pct: number;
  w_pct: number;
  h_pct: number;
}

export interface PageObjectsResponse {
  page_no: number;
  width_pt: number;
  height_pt: number;
  objects: PageObjectItem[];
}

export const GEMINI_API_KEY_URL = "https://aistudio.google.com/apikey";

export const engineApi = {
  getHealth: () => apiFetch<HealthResponse>("/api/health"),
  getParsersStatus: () => apiFetch<ParsersStatusResponse>("/api/parsers/status"),
  installParser: (parserId: InstallableEngineId) =>
    apiFetch<ParserInstallResponse>("/api/parsers/install", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ parser_id: parserId }),
    }),
  uninstallParser: (parserId: InstallableEngineId) =>
    apiFetch<ParserInstallResponse>("/api/parsers/uninstall", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ parser_id: parserId }),
    }),
  reinstallParser: (parserId: InstallableEngineId) =>
    apiFetch<ParserInstallResponse>("/api/parsers/reinstall", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ parser_id: parserId }),
    }),
  setModelCacheDir: (modelCacheDir: string | null) =>
    apiFetch<ModelCacheDirResponse>("/api/parsers/model-cache-dir", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model_cache_dir: modelCacheDir }),
    }),
  testGeminiConnection: (apiKey: string, model: string, thinkingLevel = "high") =>
    apiFetch<GeminiTestResponse>("/api/vision/gemini-test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ api_key: apiKey, model, thinking_level: thinkingLevel }),
    }),
  listOllamaModels: (baseUrl: string) =>
    apiFetch<OllamaModelsResponse>("/api/vision/ollama-models", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ base_url: baseUrl }),
    }),
  testOllamaConnection: (baseUrl: string, model: string) =>
    apiFetch<GeminiTestResponse>("/api/vision/ollama-test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ base_url: baseUrl, model }),
    }),
  getPageObjects: (sessionId: string, pageNo: number) =>
    apiFetch<PageObjectsResponse>(`/api/sessions/${sessionId}/pages/${pageNo}/objects`),
  getSessionPageTexts: (sessionId: string, jobId?: string | null) =>
    apiFetch<{ pages: Array<{ page_no: number; text: string }> }>(
      `/api/sessions/${sessionId}/page-texts${jobId ? `?job_id=${encodeURIComponent(jobId)}` : ""}`,
    ),
  extractTableFromRegion: (
    sessionId: string,
    pageNo: number,
    rect: { x0_pct: number; y0_pct: number; w_pct: number; h_pct: number },
  ) =>
    apiFetch<{ html: string; num_rows: number; num_cols: number }>(
      `/api/sessions/${sessionId}/pages/${pageNo}/extract-table`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(rect),
      },
    ),
  openPdfPath: (pdfPath: string, pages?: string | null, displayName?: string | null) =>
    apiFetch<SessionResponse>("/api/sessions/open-path", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        pdf_path: pdfPath,
        pages: pages || null,
        display_name: displayName || null,
      }),
    }),
  uploadPdf: async (file: File, pages?: string | null): Promise<SessionResponse> => {
    const form = new FormData();
    form.append("file", file);
    if (pages) form.append("pages", pages);
    return apiFetch<SessionResponse>("/api/sessions/upload", {
      method: "POST",
      body: form,
    });
  },
  startConvert: (req: ConvertRequest) =>
    apiFetch<JobStatusResponse>("/api/jobs/convert", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req),
    }),
  getJob: (jobId: string) => apiFetch<JobStatusResponse>(`/api/jobs/${jobId}`),
  cancelJob: (jobId: string) =>
    apiFetch<JobStatusResponse>(`/api/jobs/${jobId}/cancel`, {
      method: "POST",
    }),
  getJobMarkdown: (jobId: string, imageMode: MarkdownImageMode = "folder") =>
    apiFetch<MarkdownPreviewResponse>(`/api/jobs/${jobId}/markdown?image_mode=${imageMode}`),
  getSourcePageUrl: (baseUrl: string, sessionId: string, pageNo: number, dpi = 160) =>
    `${baseUrl}/api/sessions/${sessionId}/pages/${pageNo}/source.png?dpi=${dpi}`,
  getJobAssetsBaseUrl: (baseUrl: string, jobId: string) =>
    `${baseUrl}/api/jobs/${jobId}/assets`,
  uploadJobAsset: async (jobId: string, blob: Blob, filename: string): Promise<{ filename: string; markdown_path: string; url: string }> => {
    const form = new FormData();
    form.append("file", blob, filename);
    return apiFetch<{ filename: string; markdown_path: string; url: string }>(
      `/api/jobs/${jobId}/assets`,
      {
        method: "POST",
        body: form,
      },
    );
  },
  checkUpdates: (currentVersion?: string) =>
    apiFetch<UpdateCheckResponse>(
      `/api/updates/check${currentVersion ? `?current_version=${encodeURIComponent(currentVersion)}` : ""}`,
    ),
};

export async function getSidecarStatus(): Promise<SidecarStatus | null> {
  if (!isTauriRuntime()) return null;
  try {
    return await invoke<SidecarStatus>("get_sidecar_status");
  } catch {
    return null;
  }
}

export async function restartSidecar(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("restart_sidecar");
}

export async function getAppMeta(): Promise<AppMeta> {
  if (isTauriRuntime()) {
    try {
      return await invoke<AppMeta>("get_app_meta");
    } catch {
      // fall through
    }
  }
  return { os: "macos", arch: "arm64", version: "1.0.0", is_tauri: false };
}

export async function pickPdfFile(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const selected = await open({
    title: "PDF 파일 열기",
    multiple: false,
    filters: [{ name: "PDF 문서", extensions: ["pdf"] }],
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickProjectFile(): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const selected = await open({
    title: "프로젝트 파일 열기",
    multiple: false,
    filters: [{ name: "한글담 프로젝트 (.hdproj)", extensions: ["hdproj"] }],
  });
  return typeof selected === "string" ? selected : null;
}

export async function pickOutputFolder(title = "이미지 저장 폴더 선택"): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const selected = await open({
    title,
    directory: true,
    multiple: false,
  });
  return typeof selected === "string" ? selected : null;
}

export async function writeBinaryFileAtPath(path: string, bytes: Uint8Array): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("write_binary_file", {
    path,
    bytes: Array.from(bytes),
  });
}

export async function readTextFileAtPath(path: string): Promise<string> {
  if (!isTauriRuntime()) {
    throw new Error("브라우저 환경에서는 로컬 경로를 직접 읽을 수 없습니다.");
  }
  return invoke<string>("read_text_file", { path });
}

export async function writeTextFileAtPath(path: string, content: string): Promise<void> {
  if (!isTauriRuntime()) return;
  const bytes = new TextEncoder().encode(content);
  await invoke("write_binary_file", {
    path,
    bytes: Array.from(bytes),
  });
}

export async function checkFilesExist(paths: string[]): Promise<boolean[]> {
  if (!isTauriRuntime() || paths.length === 0) {
    return paths.map(() => true);
  }
  try {
    return await invoke<boolean[]>("check_files_exist", { paths });
  } catch {
    return paths.map(() => true);
  }
}

export async function saveBinaryFileDialog(
  defaultName: string,
  filterName: string,
  extension: string,
  bytes: Uint8Array,
): Promise<string | null> {
  if (isTauriRuntime()) {
    const dest = await save({
      title: `${filterName} 저장`,
      defaultPath: defaultName,
      filters: [{ name: filterName, extensions: [extension] }],
    });
    if (!dest) return null;
    await invoke("write_binary_file", {
      path: dest,
      bytes: Array.from(bytes),
    });
    return dest;
  }

  // Browser fallback download
  const blob = new Blob([new Uint8Array(bytes)], { type: "application/octet-stream" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = defaultName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return defaultName;
}

export async function saveTextFileDialog(
  defaultName: string,
  filterName: string,
  extension: string,
  content: string,
): Promise<string | null> {
  const bytes = new TextEncoder().encode(content);
  return saveBinaryFileDialog(defaultName, filterName, extension, bytes);
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isTauriRuntime()) {
    try {
      await openUrl(url);
      return;
    } catch {
      // fall through
    }
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

export async function revealFileInFolder(path: string): Promise<void> {
  if (!path) return;
  if (isTauriRuntime()) {
    await invoke("reveal_in_folder", { path });
  }
}

export async function quitApplication(): Promise<void> {
  if (isTauriRuntime()) {
    await invoke("quit_app");
    return;
  }
  window.close();
}

export async function openUrlAndQuit(url: string): Promise<void> {
  await openExternalUrl(url);
  if (isTauriRuntime()) {
    setTimeout(() => {
      void quitApplication();
    }, 250);
  }
}
