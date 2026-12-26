import React, { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX, X } from "lucide-react";
import type { JobStatusResponse } from "../types/engine";
import type { Lang } from "../lib/i18n";

interface ConvertingModalProps {
  open: boolean;
  job: JobStatusResponse | null;
  fileName?: string | null;
  lang: Lang;
  isOllama?: boolean;
  celebrating?: boolean;
  cancelling?: boolean;
  onCancel?: () => void;
  onCelebrationDone?: () => void;
}

const MUTE_KEY = "pdf-to-hwpx.convert-sound-muted";

interface CharSpec {
  id: string;
  hair: string;
  skin: string;
  shirt: string;
  pants: string;
  accent?: string;
  style: "bob" | "cap" | "curly";
  tile: string;
  tileColor: string;
  phase: number; // 0..1 initial progress offset
  speed: number; // cycles per second
}

const CHARACTERS: CharSpec[] = [
  {
    id: "hana",
    hair: "#3b2314",
    skin: "#fbd3b6",
    shirt: "#f472b6",
    pants: "#3b82f6",
    accent: "#fb7185",
    style: "bob",
    tile: "ㄱ",
    tileColor: "#ef4444",
    phase: 0.0,
    speed: 0.34,
  },
  {
    id: "minho",
    hair: "#1e293b",
    skin: "#f1b88e",
    shirt: "#3b82f6",
    pants: "#334155",
    accent: "#facc15",
    style: "cap",
    tile: "ㅏ",
    tileColor: "#2563eb",
    phase: 0.33,
    speed: 0.31,
  },
  {
    id: "sora",
    hair: "#2d1a10",
    skin: "#c68b59",
    shirt: "#10b981",
    pants: "#475569",
    accent: "#6ee7b7",
    style: "curly",
    tile: "ㅎ",
    tileColor: "#10b981",
    phase: 0.66,
    speed: 0.36,
  },
];

const LEFT_PILE_TILES = [
  { x: 10, y: 108, ch: "ㄱ", bg: "#ef4444" },
  { x: 26, y: 108, ch: "ㄴ", bg: "#f59e0b" },
  { x: 42, y: 108, ch: "ㅏ", bg: "#3b82f6" },
  { x: 14, y: 92, ch: "ㄷ", bg: "#10b981" },
  { x: 30, y: 92, ch: "ㅗ", bg: "#8b5cf6" },
  { x: 46, y: 92, ch: "ㄹ", bg: "#ec4899" },
  { x: 20, y: 76, ch: "ㅁ", bg: "#0ea5e9" },
  { x: 36, y: 76, ch: "ㅓ", bg: "#f97316" },
  { x: 28, y: 60, ch: "ㅎ", bg: "#14b8a6" },
];

const RIGHT_SLOTS = [
  { col: 0, row: 0, ch: "ㅎ", bg: "#14b8a6" },
  { col: 1, row: 0, ch: "ㅏ", bg: "#3b82f6" },
  { col: 2, row: 0, ch: "ㄴ", bg: "#f59e0b" },
  { col: 0, row: 1, ch: "ㄱ", bg: "#ef4444" },
  { col: 1, row: 1, ch: "ㅡ", bg: "#8b5cf6" },
  { col: 2, row: 1, ch: "ㄹ", bg: "#ec4899" },
  { col: 0, row: 2, ch: "ㄷ", bg: "#10b981" },
  { col: 1, row: 2, ch: "ㅏ", bg: "#0ea5e9" },
  { col: 2, row: 2, ch: "ㅁ", bg: "#f97316" },
];

type TiredPose = "none" | "wipe" | "sit";

const PixelCharacter: React.FC<{
  spec: CharSpec;
  x: number;
  y: number;
  carrying: boolean;
  cheering?: boolean;
  tiredPose?: TiredPose;
  facingRight: boolean;
  step: number;
  clock?: number;
}> = ({ spec, x, y, carrying, cheering = false, tiredPose = "none", facingRight, step, clock = 0 }) => {
  const isSitting = tiredPose === "sit";
  const isWiping = tiredPose === "wipe";
  const bob = cheering || isSitting ? 0 : isWiping ? (Math.floor(clock * 3) % 2 === 0 ? 0 : 1) : step === 0 ? 0 : -2;
  const legA = cheering || isWiping || isSitting ? 0 : step === 0 ? 0 : -2;
  const legB = cheering || isWiping || isSitting ? 0 : step === 0 ? -2 : 0;
  const flip = facingRight ? 1 : -1;
  const sweatDropY = (clock * 14) % 9;
  const wipeArmY = Math.floor(clock * 6) % 2 === 0 ? 6 : 7;

  return (
    <g transform={`translate(${Math.round(x)}, ${Math.round(y + bob + (isSitting ? 4 : 0))})`}>
      <g transform={facingRight ? undefined : `translate(24, 0) scale(${flip}, 1)`}>
        {/* Soft pixel ground shadow */}
        <rect
          x={isSitting ? "2" : "4"}
          y={isSitting ? 24 : 28 - bob}
          width={isSitting ? "20" : "16"}
          height="3"
          fill="rgba(15,23,42,0.16)"
        />

        {/* Hair / Hat */}
        {spec.style === "bob" && (
          <>
            <rect x="5" y="1" width="14" height="5" fill={spec.hair} />
            <rect x="3" y="4" width="4" height="8" fill={spec.hair} />
            <rect x="17" y="4" width="4" height="8" fill={spec.hair} />
            <rect x="18" y="3" width="3" height="3" fill={spec.accent || "#fb7185"} />
          </>
        )}
        {spec.style === "cap" && (
          <>
            <rect x="5" y="1" width="14" height="5" fill={spec.accent || "#facc15"} />
            <rect x="14" y="4" width="8" height="2" fill="#eab308" />
            <rect x="5" y="5" width="13" height="2" fill={spec.hair} />
          </>
        )}
        {spec.style === "curly" && (
          <>
            <rect x="4" y="0" width="5" height="5" fill={spec.hair} />
            <rect x="9" y="0" width="6" height="5" fill={spec.hair} />
            <rect x="15" y="1" width="5" height="5" fill={spec.hair} />
            <rect x="3" y="4" width="4" height="6" fill={spec.hair} />
          </>
        )}

        {/* Face */}
        <rect x="6" y="6" width="12" height="8" fill={spec.skin} />
        {/* Eyes */}
        <rect x="10" y="9" width="2" height="2" fill="#0f172a" />
        <rect x="15" y="9" width="2" height="2" fill="#0f172a" />
        {/* Rosy cheek */}
        <rect x="14" y="11" width="2" height="1" fill="#f9a8d4" opacity="0.85" />

        {/* Torso / Shirt */}
        <rect x="6" y="14" width="12" height="9" fill={spec.shirt} />
        {spec.style === "bob" && (
          <rect x="8" y="16" width="8" height="7" fill={spec.pants} opacity="0.85" />
        )}
        {spec.style === "curly" && (
          <rect x="6" y="19" width="12" height="2" fill={spec.accent || "#6ee7b7"} />
        )}

        {/* Arms (raised when carrying tile, cheering, wiping sweat, or resting) */}
        {cheering ? (
          <>
            <rect x="3" y="9" width="3" height="6" fill={spec.shirt} />
            <rect x="3" y="7" width="3" height="2" fill={spec.skin} />
            <rect x="18" y="9" width="3" height="6" fill={spec.shirt} />
            <rect x="18" y="7" width="3" height="2" fill={spec.skin} />
          </>
        ) : isWiping ? (
          <>
            <rect x="3" y="15" width="3" height="5" fill={spec.shirt} />
            <rect x="16" y={wipeArmY} width="5" height="3" fill={spec.shirt} />
            <rect x="14" y={wipeArmY} width="3" height="3" fill={spec.skin} />
          </>
        ) : isSitting ? (
          <>
            <rect x="4" y="16" width="3" height="4" fill={spec.shirt} />
            <rect x="17" y="16" width="3" height="4" fill={spec.shirt} />
          </>
        ) : carrying ? (
          <>
            <rect x="16" y="12" width="5" height="3" fill={spec.shirt} />
            <rect x="20" y="11" width="3" height="3" fill={spec.skin} />
          </>
        ) : (
          <>
            <rect x="3" y="15" width="3" height="5" fill={spec.shirt} />
            <rect x="18" y="15" width="3" height="5" fill={spec.shirt} />
          </>
        )}

        {/* Legs */}
        {isSitting ? (
          <>
            <rect x="6" y="21" width="12" height="4" fill={spec.pants} />
            <rect x="16" y="22" width="4" height="3" fill="#1e293b" />
          </>
        ) : (
          <>
            <rect x="7" y={23 + legA} width="4" height="5" fill={spec.pants} />
            <rect x="13" y={23 + legB} width="4" height="5" fill={spec.pants} />
            {/* Shoes */}
            <rect x="7" y={27 + legA} width="5" height="2" fill="#1e293b" />
            <rect x="13" y={27 + legB} width="5" height="2" fill="#1e293b" />
          </>
        )}
      </g>

      {/* Sweat drop / tired bubble */}
      {isWiping && (
        <g transform={`translate(18, ${Math.round(4 + sweatDropY)})`}>
          <rect x="0" y="0" width="3" height="4" rx="1" fill="#38bdf8" />
        </g>
      )}
      {isSitting && (
        <g transform="translate(8, -9)">
          <rect x="0" y="0" width="14" height="8" rx="2" fill="#ffffff" stroke="var(--border-strong)" strokeWidth="1" />
          <text
            x="7"
            y="6.2"
            textAnchor="middle"
            fontSize="7"
            fontWeight="700"
            fill="var(--text-muted)"
          >
            ···
          </text>
        </g>
      )}

      {/* Carried Hangul puzzle block */}
      {carrying && (
        <g transform="translate(15, -4)">
          <rect x="0" y="0" width="15" height="15" rx="2" fill={spec.tileColor} stroke="#0f172a" strokeWidth="1" />
          <text
            x="7.5"
            y="11"
            textAnchor="middle"
            fontSize="10"
            fontWeight="800"
            fill="#ffffff"
            style={{ fontFamily: "ui-monospace, Menlo, monospace" }}
          >
            {spec.tile}
          </text>
        </g>
      )}
    </g>
  );
};

export const ConvertingModal: React.FC<ConvertingModalProps> = ({
  open,
  job,
  fileName,
  lang,
  isOllama = false,
  celebrating = false,
  cancelling = false,
  onCancel,
  onCelebrationDone,
}) => {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null,
  );
  const [muted, setMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem(MUTE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  const [clock, setClock] = useState(0);
  const [celebrateElapsed, setCelebrateElapsed] = useState(0);
  const [placedCount, setPlacedCount] = useState(0);
  const [tiredMap, setTiredMap] = useState<Record<string, { pose: TiredPose; x: number }>>({});
  const tiredMapRef = useRef(tiredMap);
  tiredMapRef.current = tiredMap;
  const audioCtxRef = useRef<AudioContext | null>(null);
  const lastSnapRef = useRef<Record<string, number>>({});
  const tiredBucketRef = useRef<number>(-1);
  const onCelebrationDoneRef = useRef(onCelebrationDone);
  onCelebrationDoneRef.current = onCelebrationDone;

  const toggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    setMuted((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(MUTE_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
      return next;
    });
  };

  const playSoftTone = (freq: number, dur = 0.07, vol = 0.035) => {
    if (mutedRef.current) return;
    try {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AC();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => undefined);
      }
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.18, now + dur);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(vol, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.015);
    } catch {
      // ignore audio playback restrictions
    }
  };

  const playChiptuneNote = (
    freq: number,
    type: OscillatorType,
    dur: number,
    vol: number,
  ) => {
    if (mutedRef.current || freq <= 0) return;
    try {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AC();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") {
        void ctx.resume().catch(() => undefined);
      }
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(vol, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + dur + 0.02);
    } catch {
      // ignore audio playback restrictions
    }
  };

  // Gentle 8-bit chiptune BGM loop while converting (low volume, respects mute toggle)
  useEffect(() => {
    if (!open || celebrating) return;
    // Cheerful C-major 8-bit loop (16 eighth-note steps @ ~132 BPM -> ~227ms/step)
    const melody = [
      523.25, 0, 659.25, 783.99, 659.25, 0, 587.33, 0,
      523.25, 0, 440.0, 523.25, 587.33, 0, 523.25, 0,
      659.25, 0, 783.99, 880.0, 783.99, 0, 659.25, 0,
      587.33, 659.25, 523.25, 0, 440.0, 0, 392.0, 0,
    ];
    const bass = [
      130.81, 0, 0, 0, 196.0, 0, 0, 0,
      110.0, 0, 0, 0, 174.61, 0, 196.0, 0,
      130.81, 0, 0, 0, 196.0, 0, 0, 0,
      146.83, 0, 174.61, 0, 196.0, 0, 196.0, 0,
    ];
    let step = 0;
    const timer = window.setInterval(() => {
      if (mutedRef.current) return;
      const mFreq = melody[step % melody.length];
      const bFreq = bass[step % bass.length];
      if (mFreq > 0) playChiptuneNote(mFreq, "square", 0.16, 0.005);
      if (bFreq > 0) playChiptuneNote(bFreq, "triangle", 0.28, 0.008);
      step += 1;
    }, 225);
    return () => window.clearInterval(timer);
  }, [open]);

  useEffect(() => {
    if (open) {
      setOffset({ x: 0, y: 0 });
      setPlacedCount(0);
      setTiredMap({});
      tiredBucketRef.current = -1;
      lastSnapRef.current = {};
    } else if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
  }, [open]);

  // Smooth pixel animation loop (walking while converting)
  useEffect(() => {
    if (!open || celebrating) return;
    let raf = 0;
    const start = performance.now();

    const tick = (now: number) => {
      const elapsedSec = (now - start) / 1000;
      setClock(elapsedSec);

      // For Ollama conversions taking 2+ minutes (120s), randomly let 1–2 characters
      // wipe sweat in place or sit down watching coworkers until conversion finishes.
      if (isOllama && elapsedSec >= 120) {
        const bucket = Math.floor((elapsedSec - 120) / 9);
        if (bucket !== tiredBucketRef.current) {
          tiredBucketRef.current = bucket;
          const nextMap: Record<string, { pose: TiredPose; x: number }> = {};
          const shuffled = [...CHARACTERS].sort(() => Math.random() - 0.5);
          const restCount = Math.random() < 0.55 ? 1 : 2;
          for (let i = 0; i < restCount; i++) {
            const c = shuffled[i];
            const pose: TiredPose = Math.random() < 0.5 ? "wipe" : "sit";
            const restX = 95 + Math.round(Math.random() * 140);
            nextMap[c.id] = { pose, x: restX };
          }
          setTiredMap(nextMap);
        }
      }

      CHARACTERS.forEach((ch, idx) => {
        if (isOllama && elapsedSec >= 120 && tiredMapRef.current[ch.id]) return;
        const cycle = Math.floor(elapsedSec * ch.speed + ch.phase);
        const posInCycle = (elapsedSec * ch.speed + ch.phase) % 1;
        // Trigger soft snap sound when character reaches right puzzle stack (~0.5)
        if (posInCycle >= 0.48 && posInCycle <= 0.56 && lastSnapRef.current[ch.id] !== cycle) {
          lastSnapRef.current[ch.id] = cycle;
          setPlacedCount((c) => (c + 1) % (RIGHT_SLOTS.length + 1));
          const notes = [392, 440, 523.25]; // G4, A4, C5 soft cozy chimes
          playSoftTone(notes[idx % notes.length], 0.08, 0.032);
        }
      });

      raf = window.requestAnimationFrame(tick);
    };

    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [open, celebrating, isOllama]);

  // Victory hopping dance when conversion completes!
  useEffect(() => {
    if (!open || !celebrating) {
      setCelebrateElapsed(0);
      return;
    }
    setPlacedCount(RIGHT_SLOTS.length);
    const playJumpSfx = (pitchMul: number) => {
      if (mutedRef.current) return;
      try {
        const AC =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        if (!audioCtxRef.current) {
          audioCtxRef.current = new AC();
        }
        const ctx = audioCtxRef.current;
        if (ctx.state === "suspended") {
          void ctx.resume().catch(() => undefined);
        }
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(340 * pitchMul, now);
        osc.frequency.exponentialRampToValueAtTime(680 * pitchMul, now + 0.09);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(0.04, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.16);
      } catch {
        // ignore audio errors
      }
    };

    const start = performance.now();
    const durationSec = 2.2;
    let lastHop = -1;
    let raf = 0;
    let doneCalled = false;

    const tick = (now: number) => {
      const elapsed = (now - start) / 1000;
      setCelebrateElapsed(elapsed);
      const hopIndex = Math.floor(elapsed / 0.36);
      if (hopIndex !== lastHop && hopIndex < 6) {
        lastHop = hopIndex;
        const pitches = [1.0, 1.12, 1.25, 1.0, 1.18, 1.33];
        playJumpSfx(pitches[hopIndex % pitches.length]);
      }
      if (elapsed >= durationSec && !doneCalled) {
        doneCalled = true;
        onCelebrationDoneRef.current?.();
        return;
      }
      raf = window.requestAnimationFrame(tick);
    };

    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [open, celebrating]);

  useEffect(() => {
    if (!open) return;
    const onMove = (e: MouseEvent) => {
      if (!dragRef.current) return;
      setOffset({
        x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
        y: dragRef.current.origY + (e.clientY - dragRef.current.startY),
      });
    };
    const onUp = () => {
      dragRef.current = null;
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [open]);

  if (!open) return null;

  const isEn = lang === "en";
  const pct = Math.max(0, Math.min(100, Math.round(job?.progress_pct ?? 0)));
  const stageText =
    job?.stage ||
    (isEn ? "Analyzing layout, tables, and formulas..." : "레이아웃, 표, 수식을 정밀 분석하는 중...");

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[2px]">
      <div
        className="w-full max-w-lg rounded-2xl border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border)",
          color: "var(--text-primary)",
          transform: `translate(${offset.x}px, ${offset.y}px)`,
        }}
        onMouseDown={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          dragRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origX: offset.x,
            origY: offset.y,
          };
        }}
      >
        <div className="flex flex-col items-center gap-4 px-6 py-6 text-center cursor-move">
          {/* Pixel-Art Motion Graphic: 3 cute characters carrying Hangul jamo blocks */}
          <div
            className="relative w-full overflow-hidden rounded-xl border"
            style={{
              borderColor: "var(--border-strong)",
              backgroundColor: "var(--bg-subtle)",
            }}
          >
            <svg
              viewBox="0 0 360 136"
              className="block h-36 w-full"
              shapeRendering="crispEdges"
              aria-hidden="true"
            >
              {/* Soft sky / wall background bands */}
              <rect x="0" y="0" width="360" height="122" fill="var(--bg-subtle)" />
              <rect x="0" y="122" width="360" height="14" fill="var(--border)" />
              <rect x="0" y="122" width="360" height="2" fill="var(--border-strong)" />

              {/* Left pile label */}
              <text
                x="35"
                y="46"
                textAnchor="middle"
                fontSize="10"
                fontWeight="700"
                fill="var(--text-muted)"
              >
                PDF
              </text>

              {/* Left Hangul jamo pile */}
              {LEFT_PILE_TILES.map((t, idx) => (
                <g key={idx}>
                  <rect
                    x={t.x}
                    y={t.y}
                    width="15"
                    height="15"
                    rx="2"
                    fill={t.bg}
                    stroke="#0f172a"
                    strokeWidth="1"
                  />
                  <text
                    x={t.x + 7.5}
                    y={t.y + 11}
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="800"
                    fill="#ffffff"
                    style={{ fontFamily: "ui-monospace, Menlo, monospace" }}
                  >
                    {t.ch}
                  </text>
                </g>
              ))}

              {/* Right document puzzle frame */}
              <text
                x="318"
                y="46"
                textAnchor="middle"
                fontSize="10"
                fontWeight="700"
                fill="var(--accent)"
              >
                MD
              </text>
              <rect
                x="286"
                y="54"
                width="64"
                height="68"
                rx="4"
                fill="var(--bg-surface)"
                stroke="var(--accent)"
                strokeWidth="2"
                strokeDasharray="4 2"
              />
              {/* Guide grid slots */}
              {RIGHT_SLOTS.map((slot, i) => {
                const sx = 292 + slot.col * 18;
                const sy = 101 - slot.row * 19;
                const filled = i < placedCount;
                return (
                  <g key={i}>
                    <rect
                      x={sx}
                      y={sy}
                      width="16"
                      height="16"
                      rx="2"
                      fill={filled ? slot.bg : "var(--bg-app)"}
                      stroke={filled ? "#0f172a" : "var(--border-strong)"}
                      strokeWidth="1"
                    />
                    {filled && (
                      <text
                        x={sx + 8}
                        y={sy + 11.5}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="800"
                        fill="#ffffff"
                        style={{ fontFamily: "ui-monospace, Menlo, monospace" }}
                      >
                        {slot.ch}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* 3 pixel characters: walking while converting, hopping dance in center when celebrating */}
              {celebrating
                ? CHARACTERS.map((ch, idx) => {
                    const cx = 132 + idx * 38;
                    const hopPhase = celebrateElapsed * Math.PI * 2.8 + idx * 0.65;
                    const hopY = -Math.abs(Math.sin(hopPhase)) * 20;
                    const yBase = 92 + hopY;
                    const sparkleOpacity = 0.55 + 0.45 * Math.sin(hopPhase * 2);
                    return (
                      <g key={ch.id}>
                        <text
                          x={cx + 12}
                          y={yBase - 8}
                          textAnchor="middle"
                          fontSize="12"
                          fill={idx === 1 ? "#facc15" : idx === 0 ? "#fb7185" : "#34d399"}
                          opacity={sparkleOpacity}
                        >
                          {idx === 1 ? "♪" : "✦"}
                        </text>
                        <PixelCharacter
                          spec={ch}
                          x={cx}
                          y={yBase}
                          carrying={false}
                          cheering
                          facingRight={idx !== 2}
                          step={0}
                        />
                      </g>
                    );
                  })
                : CHARACTERS.map((ch, idx) => {
                    const rested = isOllama && clock >= 120 ? tiredMap[ch.id] : undefined;
                    if (rested) {
                      const yBase = idx === 0 ? 92 : idx === 1 ? 94 : 91;
                      const facingRight = rested.x < 165;
                      return (
                        <PixelCharacter
                          key={ch.id}
                          spec={ch}
                          x={rested.x}
                          y={yBase}
                          carrying={false}
                          tiredPose={rested.pose}
                          facingRight={facingRight}
                          step={0}
                          clock={clock}
                        />
                      );
                    }
                    const p = (clock * ch.speed + ch.phase) % 1;
                    const goingRight = p < 0.5;
                    const t = goingRight ? p * 2 : (1 - p) * 2;
                    const x = 62 + t * 196;
                    const yBase = idx === 0 ? 92 : idx === 1 ? 94 : 91;
                    const step = Math.floor(clock * 8 + idx) % 2;
                    return (
                      <PixelCharacter
                        key={ch.id}
                        spec={ch}
                        x={x}
                        y={yBase}
                        carrying={goingRight}
                        facingRight={goingRight}
                        step={step}
                        clock={clock}
                      />
                    );
                  })}
            </svg>

            {/* Speaker mute/unmute icon at bottom-right of motion graphic */}
            <button
              type="button"
              onClick={toggleMute}
              className="absolute bottom-2 right-2 flex h-7 w-7 items-center justify-center rounded-full border shadow-sm cursor-pointer transition-colors"
              style={{
                borderColor: "var(--border-strong)",
                backgroundColor: "var(--bg-surface)",
                color: muted ? "var(--text-muted)" : "var(--accent)",
              }}
              title={
                muted
                  ? isEn
                    ? "Unmute sound effects"
                    : "효과음 켜기"
                  : isEn
                    ? "Mute sound effects"
                    : "효과음 끄기"
              }
              aria-label={muted ? "Unmute" : "Mute"}
            >
              {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>
          </div>

          <div className="space-y-1 w-full">
            <h2 className="text-[16px] font-bold">
              {celebrating
                ? isEn
                  ? "Conversion Complete! Hooray!"
                  : "변환 완료! 야호~ 완성했어요!"
                : isEn
                  ? "Converting PDF to Markdown..."
                  : "열심히 마크다운으로 변환 중..."}
            </h2>
            {fileName && (
              <p className="text-[12px] font-medium truncate" style={{ color: "var(--accent)" }}>
                {fileName}
              </p>
            )}
            <p className="text-[12px] pt-0.5 truncate" style={{ color: "var(--text-secondary)" }}>
              {celebrating
                ? isEn
                  ? "All puzzle pieces are ready!"
                  : "모든 글자 조각을 차곡차곡 맞췄습니다!"
                : stageText}
            </p>
          </div>

          {/* Progress Bar + Percentage */}
          <div className="w-full space-y-1.5">
            <div
              className="h-2.5 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: "var(--bg-hover)" }}
            >
              {pct > 0 ? (
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${pct}%`,
                    background: "linear-gradient(90deg, var(--accent), #38bdf8)",
                  }}
                />
              ) : (
                <div
                  className="h-full w-1/3 rounded-full"
                  style={{
                    backgroundColor: "var(--accent)",
                    animation: "pdf-bar-slide 1.2s ease-in-out infinite",
                  }}
                />
              )}
            </div>
            <div className="flex items-center justify-between text-[11px]" style={{ color: "var(--text-muted)" }}>
              <span>{isEn ? "Processing document" : "문서를 조립하고 있습니다"}</span>
              <span className="font-bold" style={{ color: "var(--accent)" }}>
                {pct > 0 ? `${pct}%` : "..."}
              </span>
            </div>
          </div>

          {!celebrating && onCancel && (
            <div className="pt-1 flex justify-center w-full">
              <button
                type="button"
                disabled={cancelling}
                onClick={onCancel}
                className="inline-flex items-center gap-1.5 rounded-lg border px-4 py-1.5 text-[12px] font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                style={{
                  borderColor: "var(--border-strong)",
                  backgroundColor: "var(--bg-subtle)",
                  color: "var(--text-secondary)",
                }}
              >
                <X className="h-3.5 w-3.5" />
                <span>
                  {cancelling
                    ? isEn
                      ? "Cancelling..."
                      : "취소 중..."
                    : isEn
                      ? "Cancel Conversion"
                      : "변환 취소"}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
