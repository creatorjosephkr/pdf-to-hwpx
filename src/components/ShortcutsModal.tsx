import React from "react";
import { Keyboard } from "lucide-react";
import { DraggableModal } from "./DraggableModal";
import type { Messages } from "../lib/i18n";

interface ShortcutsModalProps {
  open: boolean;
  messages: Messages;
  onClose: () => void;
}

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ open, messages, onClose }) => {
  const rows = [
    { keys: "Cmd / Ctrl + O", label: messages.shortcutOpen },
    { keys: "Cmd / Ctrl + Enter", label: messages.shortcutConvert },
    { keys: "Cmd / Ctrl + S", label: messages.shortcutSaveHwpx },
    { keys: "Cmd / Ctrl + Shift + S", label: messages.shortcutSaveMd },
    { keys: "Esc", label: messages.shortcutCloseModal },
  ];

  return (
    <DraggableModal
      open={open}
      title={messages.shortcutsTitle}
      maxWidthClass="max-w-md"
      closeLabel={messages.close}
      onClose={onClose}
      icon={<Keyboard className="h-4 w-4 shrink-0" style={{ color: "var(--accent)" }} />}
    >
      <div className="p-5 space-y-2.5">
        {rows.map((row) => (
          <div
            key={row.keys}
            className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2 text-[12px]"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--bg-subtle)",
            }}
          >
            <span style={{ color: "var(--text-primary)" }}>{row.label}</span>
            <kbd
              className="shrink-0 rounded border px-2 py-0.5 text-[11px] font-semibold"
              style={{
                borderColor: "var(--border-strong)",
                backgroundColor: "var(--bg-surface)",
                color: "var(--text-secondary)",
              }}
            >
              {row.keys}
            </kbd>
          </div>
        ))}
      </div>
    </DraggableModal>
  );
};
