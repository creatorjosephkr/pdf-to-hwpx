import { describe, expect, it } from "vitest";
import { detectPageLayoutFromPdf } from "../pageLayout";
import { getEffectivePageSizePx } from "../../types/print";

describe("detectPageLayoutFromPdf", () => {
  it("detects portrait A4 PDF", () => {
    const detected = detectPageLayoutFromPdf([[595.28, 841.89]]);
    expect(detected).toMatchObject({
      layoutMode: "document",
      paperSize: "A4",
      orientation: "portrait",
    });
  });

  it("detects landscape A4 PDF", () => {
    const detected = detectPageLayoutFromPdf([[841.89, 595.28]]);
    expect(detected).toMatchObject({
      layoutMode: "document",
      paperSize: "A4",
      orientation: "landscape",
    });
  });

  it("detects Letter and B5 documents", () => {
    expect(detectPageLayoutFromPdf([[612, 792]])).toMatchObject({
      layoutMode: "document",
      paperSize: "Letter",
      orientation: "portrait",
    });
    expect(detectPageLayoutFromPdf([[708.66, 498.9]])).toMatchObject({
      layoutMode: "document",
      paperSize: "B5",
      orientation: "landscape",
    });
  });

  it("detects 16:9 and 4:3 presentation PDFs", () => {
    // 16:9 PowerPoint widescreen (960 × 540 pt)
    expect(detectPageLayoutFromPdf([[960, 540]])).toMatchObject({
      layoutMode: "presentation",
      presentationRatio: "16:9",
      orientation: "landscape",
    });
    // 4:3 PowerPoint standard (720 × 540 pt)
    expect(detectPageLayoutFromPdf([[720, 540]])).toMatchObject({
      layoutMode: "presentation",
      presentationRatio: "4:3",
      orientation: "landscape",
    });
  });

  it("uses majority orientation for mixed-orientation PDFs", () => {
    const detected = detectPageLayoutFromPdf([
      [595.28, 841.89],
      [841.89, 595.28],
      [841.89, 595.28],
    ]);
    expect(detected?.orientation).toBe("landscape");
  });

  it("computes expected pixel widths for documents and presentations", () => {
    expect(
      getEffectivePageSizePx({ layoutMode: "document", paperSize: "A4", orientation: "portrait" }),
    ).toEqual({ widthPx: 794, heightPx: 1123 });
    expect(
      getEffectivePageSizePx({ layoutMode: "document", paperSize: "A4", orientation: "landscape" }),
    ).toEqual({ widthPx: 1123, heightPx: 794 });
    expect(
      getEffectivePageSizePx({
        layoutMode: "presentation",
        presentationRatio: "16:9",
        orientation: "landscape",
      }),
    ).toEqual({ widthPx: 1280, heightPx: 720 });
    expect(
      getEffectivePageSizePx({
        layoutMode: "presentation",
        presentationRatio: "4:3",
        orientation: "landscape",
      }),
    ).toEqual({ widthPx: 960, heightPx: 720 });
  });
});
