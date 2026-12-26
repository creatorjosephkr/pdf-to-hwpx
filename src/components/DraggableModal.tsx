import React, { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

interface DraggableModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  maxWidthClass?: string;
  inlineHeader?: boolean;
  onClose: () => void;
  closeLabel?: string;
  children: React.ReactNode;
}

export const DraggableModal: React.FC<DraggableModalProps> = ({
  open,
  title,
  subtitle,
  icon,
  maxWidthClass = "max-w-lg",
  inlineHeader = false,
  onClose,
  closeLabel = "닫기",
  children,
}) => {
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null,
  );
  const backdropMouseDownRef = useRef(false);

  useEffect(() => {
    if (open) {
      setOffset({ x: 0, y: 0 });
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onMove = (e: MouseEvent) => {
      if (!dragRef.current) return;
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      setOffset({
        x: dragRef.current.origX + dx,
        y: dragRef.current.origY + dy,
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

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        backdropMouseDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (backdropMouseDownRef.current && e.target === e.currentTarget) {
          onClose();
        }
        backdropMouseDownRef.current = false;
      }}
    >
      <div
        className={`w-full ${maxWidthClass} rounded-2xl border shadow-2xl overflow-hidden`}
        style={{
          backgroundColor: "var(--bg-surface)",
          borderColor: "var(--border)",
          color: "var(--text-primary)",
          transform: `translate(${offset.x}px, ${offset.y}px)`,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between border-b px-5 py-3.5 cursor-move"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--bg-subtle)",
          }}
          onMouseDown={handleHeaderMouseDown}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {icon}
            {inlineHeader ? (
              <div className="flex items-baseline gap-3 min-w-0">
                <h2 className="text-[18px] font-bold shrink-0 whitespace-nowrap" style={{ color: "var(--text-primary)" }}>
                  {title}
                </h2>
                {subtitle && (
                  <p className="text-[11px] truncate" style={{ color: "var(--text-muted)" }}>
                    {subtitle}
                  </p>
                )}
              </div>
            ) : (
              <div className="min-w-0">
                <h2 className="text-[14px] font-bold truncate" style={{ color: "var(--text-primary)" }}>
                  {title}
                </h2>
                {subtitle && (
                  <p className="text-[11px] truncate" style={{ color: "var(--text-muted)" }}>
                    {subtitle}
                  </p>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded-lg p-1.5 transition-colors cursor-pointer"
            style={{ color: "var(--text-muted)" }}
            aria-label={closeLabel}
            title={closeLabel}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};
