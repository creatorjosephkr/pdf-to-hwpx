import React, { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Cpu, Loader2, RefreshCw } from "lucide-react";
import type { SidecarStatus } from "../types/engine";
import type { Messages } from "../lib/i18n";

interface EngineStartupModalProps {
  open: boolean;
  status: SidecarStatus | null;
  messages: Messages;
  onRetry: () => void;
}

export const EngineStartupModal: React.FC<EngineStartupModalProps> = ({
  open,
  status,
  messages,
  onRetry,
}) => {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null,
  );

  useEffect(() => {
    if (open) setOffset({ x: 0, y: 0 });
  }, [open]);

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

  const phase = status?.phase ?? "starting";
  const isError = phase === "error";
  const isBootstrapping = phase === "bootstrapping";
  const isStarting = phase === "starting" || phase === "idle";

  const step1Done = isStarting || phase === "running";
  const step1Active = isBootstrapping;
  const step2Active = isStarting;
  const step2Done = phase === "running";

  const handleHeaderMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-6 backdrop-blur-xs">
      <div
        className="w-full max-w-2xl rounded-2xl border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border)",
          color: "var(--text-primary)",
          transform: `translate(${offset.x}px, ${offset.y}px)`,
        }}
      >
        {/* Draggable Header */}
        <div
          className="flex items-center gap-3 border-b px-6 py-4 cursor-move"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--bg-subtle)",
          }}
          onMouseDown={handleHeaderMouseDown}
        >
          <div
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
            style={{
              backgroundColor: isError ? "var(--danger-soft)" : "var(--accent-soft)",
              color: isError ? "var(--danger)" : "var(--accent)",
            }}
          >
            {isError ? (
              <AlertCircle className="h-6 w-6" />
            ) : (
              <Cpu className="h-6 w-6" />
            )}
          </div>
          <div className="min-w-0">
            <h2 className="text-[16px] font-bold">
              {isError ? messages.enginePhaseError : messages.engineModalTitle}
            </h2>
            <p className="text-[12px] mt-0.5" style={{ color: "var(--text-secondary)" }}>
              {messages.engineModalSubtitle}
            </p>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5">
          {/* Status Banner */}
          <div
            className="flex items-center gap-3 rounded-xl border px-4 py-3.5"
            style={{
              borderColor: isError ? "var(--danger)" : "var(--accent)",
              backgroundColor: isError ? "var(--danger-soft)" : "var(--accent-soft)",
            }}
          >
            {isError ? (
              <AlertCircle className="h-5 w-5 shrink-0" style={{ color: "var(--danger)" }} />
            ) : (
              <Loader2 className="h-5 w-5 shrink-0 animate-spin" style={{ color: "var(--accent)" }} />
            )}
            <div className="text-[13px] font-semibold min-w-0 break-words">
              {status?.message || messages.engineStarting}
            </div>
          </div>

          {/* Step Indicators */}
          <div className="grid grid-cols-2 gap-3">
            <div
              className="flex items-center gap-2.5 rounded-xl border px-4 py-3"
              style={{
                borderColor: step1Active || step1Done ? "var(--accent)" : "var(--border)",
                backgroundColor: "var(--bg-subtle)",
              }}
            >
              {step1Done ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: "var(--success)" }} />
              ) : step1Active ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" style={{ color: "var(--accent)" }} />
              ) : (
                <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: "var(--border-strong)" }} />
              )}
              <span className="text-[12px] font-medium truncate">
                {messages.enginePhaseBootstrapping}
              </span>
            </div>

            <div
              className="flex items-center gap-2.5 rounded-xl border px-4 py-3"
              style={{
                borderColor: step2Active || step2Done ? "var(--accent)" : "var(--border)",
                backgroundColor: "var(--bg-subtle)",
              }}
            >
              {step2Done ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: "var(--success)" }} />
              ) : step2Active && !isError ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" style={{ color: "var(--accent)" }} />
              ) : (
                <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: isError ? "var(--danger)" : "var(--border-strong)" }} />
              )}
              <span className="text-[12px] font-medium truncate">
                {messages.enginePhaseStarting}
              </span>
            </div>
          </div>

          {/* Indeterminate Progress Bar */}
          {!isError && (
            <div
              className="h-2 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: "var(--bg-hover)" }}
            >
              <div
                className="h-full w-2/5 rounded-full animate-pulse"
                style={{ backgroundColor: "var(--accent)" }}
              />
            </div>
          )}

          {/* Log Output */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
              <span>{messages.engineLogLabel}</span>
              {status?.log_path && (
                <span className="truncate max-w-md font-normal">{status.log_path}</span>
              )}
            </div>
            <pre
              className="selectable-text max-h-40 min-h-20 overflow-auto rounded-xl border p-3.5 text-[11px] leading-relaxed whitespace-pre-wrap break-words"
              style={{
                fontFamily: "var(--font-mono)",
                borderColor: "var(--border)",
                backgroundColor: "var(--bg-app)",
                color: "var(--text-secondary)",
              }}
            >
              {status?.last_log || status?.message || messages.engineStarting}
            </pre>
          </div>

          {/* Footer Hint / Retry */}
          <div className="flex items-center justify-between gap-4 pt-1">
            <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
              {messages.engineWaitHint}
            </p>
            {isError && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-4 py-2 text-[12px] font-semibold cursor-pointer whitespace-nowrap"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                }}
              >
                <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                <span>{messages.engineRetry}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
