import { describe, expect, it } from "vitest";
import {
  deriveProjectNameFromPdf,
  parseProjectFile,
  PROJECT_FORMAT_VERSION,
  serializeProjectFile,
} from "../project";
import { DEFAULT_PRINT_SETTINGS } from "../../types/print";

describe("project (.hdproj) helpers", () => {
  it("derives project name from PDF file name without extension", () => {
    expect(deriveProjectNameFromPdf("2026_보고서.pdf")).toBe("2026_보고서");
    expect(deriveProjectNameFromPdf("slide.deck.PDF")).toBe("slide.deck");
    expect(deriveProjectNameFromPdf("")).toBe("새 프로젝트");
  });

  it("serializes and parses .hdproj payload preserving markdown, settings, and assets", () => {
    const json = serializeProjectFile({
      version: PROJECT_FORMAT_VERSION,
      name: "테스트 프로젝트",
      createdAt: "2026-12-25T00:00:00Z",
      updatedAt: "2026-12-25T01:00:00Z",
      pdfPath: "/tmp/sample.pdf",
      pdfFileName: "sample.pdf",
      pagesRange: "1-3",
      pageAsImageMode: false,
      pageSettings: {
        ...DEFAULT_PRINT_SETTINGS,
        layoutMode: "presentation",
        presentationRatio: "16:9",
        orientation: "landscape",
      },
      markdown: "# 제목\n\n![그림](./assets/fig1.png)\n",
      savedHwpxPath: "/tmp/sample.hwpx",
      thumbnailDataUrl: "data:image/jpeg;base64,/9j/4AAQ",
      assets: {
        "./assets/fig1.png": "data:image/png;base64,iVBORw0KGgo=",
      },
    });

    const parsed = parseProjectFile(json);
    expect(parsed.name).toBe("테스트 프로젝트");
    expect(parsed.pdfPath).toBe("/tmp/sample.pdf");
    expect(parsed.pagesRange).toBe("1-3");
    expect(parsed.pageSettings.layoutMode).toBe("presentation");
    expect(parsed.pageSettings.presentationRatio).toBe("16:9");
    expect(parsed.pageSettings.orientation).toBe("landscape");
    expect(parsed.markdown).toContain("# 제목");
    expect(parsed.assets?.["./assets/fig1.png"]).toBe("data:image/png;base64,iVBORw0KGgo=");
  });

  it("rejects invalid JSON or unsupported future version", () => {
    expect(() => parseProjectFile("not-json")).toThrow();
    expect(() => parseProjectFile(JSON.stringify({ version: 99, name: "future" }))).toThrow();
  });
});
