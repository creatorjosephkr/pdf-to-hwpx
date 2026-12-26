import React, { useMemo } from "react";
import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
} from "lucide-react";
import DOMPurify from "dompurify";
import MarkdownIt from "markdown-it";
import { DraggableModal } from "./DraggableModal";
import { BLOG_URL, GITHUB_RELEASES_URL, openUrlAndQuit } from "../api/client";
import type { UpdateCheckResponse } from "../types/engine";
import type { Messages } from "../lib/i18n";

interface UpdateModalProps {
  open: boolean;
  appVersion: string;
  checking: boolean;
  updateInfo: UpdateCheckResponse | null;
  messages: Messages;
  onCheckAgain: () => void;
  onClose: () => void;
}

const mdParser = new MarkdownIt({ html: true, linkify: true, breaks: true });

export const UpdateModal: React.FC<UpdateModalProps> = ({
  open,
  appVersion,
  checking,
  updateInfo,
  messages,
  onCheckAgain,
  onClose,
}) => {
  const status = updateInfo?.status;
  const currentVer = updateInfo?.current_version || appVersion;
  const latestVer = updateInfo?.latest_version;
  const releaseUrl = updateInfo?.release_url || GITHUB_RELEASES_URL;

  const notesHtml = useMemo(() => {
    const raw = updateInfo?.release_notes || "";
    if (!raw.trim()) return "";
    return DOMPurify.sanitize(mdParser.render(raw));
  }, [updateInfo?.release_notes]);

  return (
    <DraggableModal
      open={open}
      title={messages.updateTitle}
      subtitle="GitHub · creatorjosephkr/pdf-to-hwpx"
      maxWidthClass="max-w-lg"
      closeLabel={messages.close}
      onClose={onClose}
      icon={
        <img
          src="/app-icon.png"
          alt="한글담"
          className="h-8 w-8 rounded-lg object-cover"
          draggable={false}
        />
      }
    >
      <div className="p-5 space-y-4">
        {checking ? (
          <div className="flex items-center justify-center gap-2.5 py-8 text-[13px]" style={{ color: "var(--text-secondary)" }}>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>{messages.updateChecking}</span>
          </div>
        ) : status === "update_available" ? (
          <div className="space-y-3.5">
            <div
              className="flex items-start gap-2.5 rounded-xl border p-3.5"
              style={{
                borderColor: "var(--accent)",
                backgroundColor: "var(--accent-soft)",
              }}
            >
              <ArrowUpCircle className="h-5 w-5 shrink-0 mt-0.5" style={{ color: "var(--accent)" }} />
              <div className="text-[12px]">
                <div className="font-bold">{messages.updateAvailable}</div>
                <div className="mt-0.5" style={{ color: "var(--text-secondary)" }}>
                  {messages.currentVersion}: v{currentVer} → {messages.latestVersion}: v{latestVer}
                </div>
              </div>
            </div>

            {notesHtml && (
              <div
                className="md-prose selectable-text max-h-56 overflow-y-auto rounded-xl border p-3.5 text-[12px]"
                style={{
                  borderColor: "var(--border)",
                  backgroundColor: "var(--bg-subtle)",
                }}
                dangerouslySetInnerHTML={{ __html: notesHtml }}
              />
            )}

            <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
              {messages.downloadQuitHint}
            </p>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => void openUrlAndQuit(BLOG_URL)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-[12px] font-semibold cursor-pointer whitespace-nowrap"
                style={{
                  borderColor: "var(--border-strong)",
                  backgroundColor: "var(--bg-surface)",
                  color: "var(--text-primary)",
                }}
              >
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                <span>{messages.downloadBlog}</span>
              </button>
              <button
                type="button"
                onClick={() => void openUrlAndQuit(releaseUrl)}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[12px] font-semibold cursor-pointer whitespace-nowrap"
                style={{
                  backgroundColor: "var(--accent)",
                  color: "var(--accent-text)",
                }}
              >
                <Download className="h-3.5 w-3.5 shrink-0" />
                <span>{messages.downloadGithub}</span>
              </button>
            </div>
          </div>
        ) : status === "up_to_date" ? (
          <div
            className="flex items-center gap-2.5 rounded-xl border p-4 text-[13px]"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--success-soft)",
            }}
          >
            <CheckCircle2 className="h-5 w-5 shrink-0" style={{ color: "var(--success)" }} />
            <div>
              <div className="font-semibold">{messages.updateLatest}</div>
              <div className="text-[11px]" style={{ color: "var(--text-secondary)" }}>
                {messages.currentVersion}: v{currentVer}
              </div>
            </div>
          </div>
        ) : (
          <div
            className="flex items-center gap-2.5 rounded-xl border p-4 text-[13px]"
            style={{
              borderColor: "var(--border)",
              backgroundColor: "var(--danger-soft)",
            }}
          >
            <AlertCircle className="h-5 w-5 shrink-0" style={{ color: "var(--danger)" }} />
            <div>
              <div className="font-semibold">{messages.updateError}</div>
              {updateInfo?.message && (
                <div className="text-[11px] mt-0.5" style={{ color: "var(--text-secondary)" }}>
                  {updateInfo.message}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-1 border-t" style={{ borderColor: "var(--border)" }}>
          <button
            type="button"
            onClick={onCheckAgain}
            disabled={checking}
            className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-medium cursor-pointer disabled:opacity-50 whitespace-nowrap"
            style={{
              borderColor: "var(--border-strong)",
              backgroundColor: "var(--bg-surface)",
              color: "var(--text-primary)",
            }}
          >
            <RefreshCw className="h-3.5 w-3.5 shrink-0" />
            <span>{messages.checkAgain}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer whitespace-nowrap"
            style={{
              backgroundColor: "var(--bg-hover)",
              color: "var(--text-primary)",
            }}
          >
            {messages.close}
          </button>
        </div>
      </div>
    </DraggableModal>
  );
};
