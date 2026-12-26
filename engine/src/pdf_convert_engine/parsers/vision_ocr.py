"""Native macOS Apple Vision OCR helper for high-accuracy Korean/English text recognition."""

from __future__ import annotations

import json
import logging
import platform
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Sequence

logger = logging.getLogger(__name__)

_SWIFT_OCR_SOURCE = r"""
import Foundation
import Vision
import AppKit

struct OcrBox: Encodable {
    let text: String
    let x0: Double
    let y0: Double
    let x1: Double
    let y1: Double
    let confidence: Double
}

let args = Array(CommandLine.arguments.dropFirst())
var languages = ["ko-KR", "en-US"]
var imagePaths: [String] = []

var i = 0
while i < args.count {
    if args[i] == "--langs", i + 1 < args.count {
        languages = args[i + 1].split(separator: ",").map { String($0).trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        i += 2
    } else {
        imagePaths.append(args[i])
        i += 1
    }
}

var output: [String: [OcrBox]] = [:]

for path in imagePaths {
    autoreleasepool {
        guard let img = NSImage(contentsOfFile: path),
              let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
            output[path] = []
            return
        }
        let req = VNRecognizeTextRequest()
        req.recognitionLevel = .accurate
        req.recognitionLanguages = languages
        req.usesLanguageCorrection = true
        let handler = VNImageRequestHandler(cgImage: cg, options: [:])
        do {
            try handler.perform([req])
        } catch {
            output[path] = []
            return
        }
        var boxes: [OcrBox] = []
        for obs in (req.results ?? []) {
            guard let top = obs.topCandidates(1).first else { continue }
            let txt = top.string.trimmingCharacters(in: .whitespacesAndNewlines)
            if txt.isEmpty { continue }
            let b = obs.boundingBox
            let x0 = max(0.0, min(1.0, Double(b.minX)))
            let x1 = max(0.0, min(1.0, Double(b.maxX)))
            let y0 = max(0.0, min(1.0, Double(1.0 - b.maxY)))
            let y1 = max(0.0, min(1.0, Double(1.0 - b.minY)))
            if x1 <= x0 || y1 <= y0 { continue }
            boxes.append(OcrBox(text: txt, x0: x0, y0: y0, x1: x1, y1: y1, confidence: Double(top.confidence)))
        }
        output[path] = boxes
    }
}

let encoder = JSONEncoder()
if let data = try? encoder.encode(output), let jsonStr = String(data: data, encoding: .utf8) {
    print(jsonStr)
} else {
    print("{}")
}
"""


@dataclass
class VisionOcrLine:
    """One recognized text line with normalized [0..1] top-left coordinates."""

    text: str
    x0: float
    y0: float
    x1: float
    y1: float
    confidence: float


def _helper_binary_path() -> Path | None:
    """Locate precompiled Apple Vision OCR helper or compile it once on macOS."""
    if platform.system() != "Darwin":
        return None

    bundled = Path(__file__).resolve().parent / "bin" / "vision_ocr_helper"
    if bundled.exists() and bundled.is_file():
        return bundled

    cache_dir = Path.home() / ".cache" / "hangeuldam"
    cached_bin = cache_dir / "vision_ocr_helper"
    if cached_bin.exists() and cached_bin.is_file():
        return cached_bin

    swiftc = shutil.which("swiftc")
    if not swiftc:
        return None

    try:
        cache_dir.mkdir(parents=True, exist_ok=True)
        src_path = cache_dir / "vision_ocr_helper.swift"
        src_path.write_text(_SWIFT_OCR_SOURCE, encoding="utf-8")
        proc = subprocess.run(
            [swiftc, "-O", str(src_path), "-o", str(cached_bin)],
            capture_output=True,
            text=True,
            timeout=60,
            check=False,
        )
        if proc.returncode == 0 and cached_bin.exists():
            return cached_bin
        logger.warning("Failed to compile vision_ocr_helper: %s", proc.stderr[:300])
    except Exception as exc:
        logger.warning("vision_ocr_helper compilation error: %s", exc)
    return None


def is_vision_ocr_available() -> bool:
    return _helper_binary_path() is not None


def run_vision_ocr_batch(
    image_paths: Sequence[Path],
    languages: Sequence[str] = ("ko-KR", "en-US"),
) -> dict[str, list[VisionOcrLine]] | None:
    """Run macOS Apple Vision OCR over multiple images in a single native invocation.
    Returns mapping of str(path) -> list[VisionOcrLine], or None if unavailable."""
    if not image_paths:
        return {}
    bin_path = _helper_binary_path()
    if bin_path is None:
        return None

    str_paths = [str(p) for p in image_paths]
    lang_arg = ",".join(languages)
    try:
        proc = subprocess.run(
            [str(bin_path), "--langs", lang_arg, *str_paths],
            capture_output=True,
            text=True,
            timeout=max(30, len(str_paths) * 8),
            check=False,
        )
        if proc.returncode != 0 or not proc.stdout.strip():
            logger.warning("vision_ocr_helper failed (%s): %s", proc.returncode, proc.stderr[:300])
            return None
        raw = json.loads(proc.stdout)
        result: dict[str, list[VisionOcrLine]] = {}
        for p_str in str_paths:
            items = raw.get(p_str, []) or []
            result[p_str] = [
                VisionOcrLine(
                    text=str(it.get("text", "")).strip(),
                    x0=float(it.get("x0", 0.0)),
                    y0=float(it.get("y0", 0.0)),
                    x1=float(it.get("x1", 0.0)),
                    y1=float(it.get("y1", 0.0)),
                    confidence=float(it.get("confidence", 0.0)),
                )
                for it in items
                if str(it.get("text", "")).strip()
            ]
        return result
    except Exception as exc:
        logger.warning("vision_ocr_helper execution error: %s", exc)
        return None
