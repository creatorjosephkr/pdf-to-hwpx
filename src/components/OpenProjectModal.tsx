import React, { useEffect, useMemo, useState } from "react";
import {
  Clock,
  FileText,
  FolderOpen,
  LayoutGrid,
  List,
  Search,
  X,
} from "lucide-react";
import { DraggableModal } from "./DraggableModal";
import { checkFilesExist } from "../api/client";
import type { Lang } from "../lib/i18n";
import type { RecentProjectItem } from "../lib/storage";

interface OpenProjectModalProps {
  open: boolean;
  lang: Lang;
  recentProjects: RecentProjectItem[];
  onClose: () => void;
  onBrowseProject: () => Promise<boolean> | void;
  onOpenProjectPath: (path: string) => Promise<boolean> | void;
  onRemoveRecent: (idOrPath: string) => void;
}

type ViewMode = "icon" | "list";
type SortOrder = "recentDate" | "name";

function formatRelativeDate(timestamp: number, isEn: boolean): string {
  const date = new Date(timestamp);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");

  if (timestamp >= startOfToday) {
    return isEn ? `Today ${hh}:${mm}` : `오늘 ${hh}:${mm}`;
  }
  if (timestamp >= startOfYesterday) {
    return isEn ? `Yesterday ${hh}:${mm}` : `어제 ${hh}:${mm}`;
  }
  return isEn
    ? `${date.getMonth() + 1}/${date.getDate()}`
    : `${date.getMonth() + 1}월 ${date.getDate()}일`;
}

export const OpenProjectModal: React.FC<OpenProjectModalProps> = ({
  open,
  lang,
  recentProjects,
  onClose,
  onBrowseProject,
  onOpenProjectPath,
  onRemoveRecent,
}) => {
  const isEn = lang === "en";
  const [searchText, setSearchText] = useState("");
  const [sortOrder, setSortOrder] = useState<SortOrder>("recentDate");
  const [viewMode, setViewMode] = useState<ViewMode>("icon");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [existsMap, setExistsMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!open) return;
    setSelectedId(null);
    let active = true;
    const paths = recentProjects.map((p) => p.path);
    void checkFilesExist(paths).then((flags) => {
      if (!active) return;
      const map: Record<string, boolean> = {};
      paths.forEach((p, idx) => {
        map[p] = flags[idx] ?? true;
      });
      setExistsMap(map);
    });
    return () => {
      active = false;
    };
  }, [open, recentProjects]);

  const filteredItems = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    const list = q
      ? recentProjects.filter(
          (item) =>
            item.name.toLowerCase().includes(q) || item.path.toLowerCase().includes(q),
        )
      : recentProjects;
    return [...list].sort((a, b) =>
      sortOrder === "recentDate"
        ? b.openedAt - a.openedAt
        : a.name.localeCompare(b.name, isEn ? "en" : "ko"),
    );
  }, [recentProjects, searchText, sortOrder, isEn]);

  const selectedEntry = useMemo(() => {
    if (!selectedId) return null;
    const found = recentProjects.find((x) => x.id === selectedId);
    if (!found) return null;
    if (existsMap[found.path] === false) return null;
    return found;
  }, [selectedId, recentProjects, existsMap]);

  const handleOpenSelected = async (entry: RecentProjectItem) => {
    if (existsMap[entry.path] === false) return;
    const ok = await onOpenProjectPath(entry.path);
    if (ok !== false) {
      onClose();
    }
  };

  const handleBrowse = async () => {
    const ok = await onBrowseProject();
    if (ok) {
      onClose();
    }
  };

  return (
    <DraggableModal
      open={open}
      title={isEn ? "Open Project" : "최근 프로젝트"}
      subtitle={isEn ? "Hangeuldam Project (.hdproj)" : "한글담 프로젝트 (.hdproj)"}
      maxWidthClass="max-w-3xl"
      closeLabel={isEn ? "Close" : "닫기"}
      onClose={onClose}
    >
      <div className="flex flex-col">
        {/* Top Filter / Search / Sort / View Mode Bar */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--bg-subtle)",
          }}
        >
          <div className="flex items-center gap-2 shrink-0">
            <Clock className="h-4 w-4 shrink-0" style={{ color: "var(--accent)" }} />
            <span className="text-[13px] font-bold">
              {isEn ? "Recent Projects" : "최근 프로젝트"}
            </span>
            <span
              className="rounded-full px-2 py-0.5 text-[11px] font-semibold"
              style={{
                backgroundColor: "var(--bg-surface)",
                color: "var(--text-secondary)",
                border: "1px solid var(--border)",
              }}
            >
              {isEn ? `${filteredItems.length}` : `${filteredItems.length}개`}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 ml-auto">
            {/* Search input */}
            <div
              className="flex h-7 items-center gap-1.5 rounded-lg border px-2"
              style={{
                borderColor: "var(--border-strong)",
                backgroundColor: "var(--bg-surface)",
              }}
            >
              <Search className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--text-muted)" }} />
              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder={isEn ? "Search projects..." : "프로젝트 검색..."}
                className="w-36 bg-transparent text-[11px] outline-none"
                style={{ color: "var(--text-primary)" }}
              />
              {searchText && (
                <button
                  type="button"
                  onClick={() => setSearchText("")}
                  className="cursor-pointer"
                  style={{ color: "var(--text-muted)" }}
                  aria-label="Clear search"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* Sort selector */}
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as SortOrder)}
              aria-label={isEn ? "Sort order" : "정렬"}
              className="h-7 rounded-lg border px-2 text-[11px] font-medium outline-none cursor-pointer"
              style={{
                borderColor: "var(--border-strong)",
                backgroundColor: "var(--bg-surface)",
                color: "var(--text-primary)",
              }}
            >
              <option value="recentDate">{isEn ? "Recent Date" : "최근 날짜"}</option>
              <option value="name">{isEn ? "Name" : "이름"}</option>
            </select>

            {/* View mode toggle (Icon / List) */}
            <div
              className="inline-flex h-7 items-center rounded-lg border p-0.5 shrink-0"
              style={{
                borderColor: "var(--border)",
                backgroundColor: "var(--bg-app)",
              }}
            >
              <button
                type="button"
                onClick={() => setViewMode("icon")}
                className="flex h-6 w-7 items-center justify-center rounded-md cursor-pointer"
                style={{
                  backgroundColor: viewMode === "icon" ? "var(--bg-surface)" : "transparent",
                  color: viewMode === "icon" ? "var(--accent)" : "var(--text-secondary)",
                }}
                title={isEn ? "Icon View" : "아이콘 보기"}
                aria-label={isEn ? "Icon View" : "아이콘 보기"}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className="flex h-6 w-7 items-center justify-center rounded-md cursor-pointer"
                style={{
                  backgroundColor: viewMode === "list" ? "var(--bg-surface)" : "transparent",
                  color: viewMode === "list" ? "var(--accent)" : "var(--text-secondary)",
                }}
                title={isEn ? "List View" : "목록 보기"}
                aria-label={isEn ? "List View" : "목록 보기"}
              >
                <List className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Scrollable Project Grid / List */}
        <div
          className="h-[340px] overflow-y-auto p-4"
          style={{ backgroundColor: "var(--bg-app)" }}
        >
          {recentProjects.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
              <FolderOpen className="h-9 w-9" style={{ color: "var(--text-muted)", opacity: 0.6 }} />
              <div className="text-[13px] font-semibold" style={{ color: "var(--text-primary)" }}>
                {isEn ? "No recent projects yet." : "최근 열어본 프로젝트가 없습니다."}
              </div>
              <p className="text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                {isEn
                  ? "Click 'Browse Project' below to select a .hdproj file."
                  : "아래 '프로젝트 찾기' 버튼을 눌러 .hdproj 파일을 선택하세요."}
              </p>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
              <Search className="h-8 w-8" style={{ color: "var(--text-muted)", opacity: 0.55 }} />
              <div className="text-[13px] font-medium" style={{ color: "var(--text-secondary)" }}>
                {isEn
                  ? `No results for '${searchText}'.`
                  : `'${searchText}' 검색 결과가 없습니다.`}
              </div>
            </div>
          ) : viewMode === "icon" ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {filteredItems.map((entry) => {
                const exists = existsMap[entry.path] !== false;
                const isSelected = exists && selectedId === entry.id;
                return (
                  <div
                    key={entry.id}
                    onClick={() => {
                      if (exists) setSelectedId(entry.id);
                    }}
                    onDoubleClick={() => {
                      if (exists) void handleOpenSelected(entry);
                    }}
                    title={exists ? entry.path : `${isEn ? "File not found" : "파일을 찾을 수 없습니다"}: ${entry.path}`}
                    className={`group relative flex flex-col gap-2 rounded-xl border p-2 transition-colors ${
                      exists ? "cursor-pointer" : "opacity-60 cursor-not-allowed"
                    }`}
                    style={{
                      borderColor: isSelected ? "var(--accent)" : "var(--border)",
                      backgroundColor: isSelected ? "var(--accent-soft)" : "var(--bg-surface)",
                      boxShadow: isSelected ? "0 0 0 1px var(--accent)" : undefined,
                    }}
                  >
                    <div
                      className="relative flex h-24 w-full items-center justify-center overflow-hidden rounded-lg border"
                      style={{
                        borderColor: "var(--border)",
                        backgroundColor: "var(--bg-subtle)",
                      }}
                    >
                      {entry.thumbnailDataUrl ? (
                        <img
                          src={entry.thumbnailDataUrl}
                          alt={entry.name}
                          className="h-full w-full object-contain p-1"
                          style={{ opacity: exists ? 1 : 0.35 }}
                          draggable={false}
                        />
                      ) : (
                        <FileText
                          className="h-7 w-7"
                          style={{ color: "var(--text-muted)", opacity: 0.6 }}
                        />
                      )}
                      {!exists && (
                        <span
                          className="absolute bottom-1.5 rounded px-1.5 py-0.5 text-[11px] font-semibold text-white"
                          style={{ backgroundColor: "rgba(15, 23, 42, 0.78)" }}
                        >
                          {isEn ? "Missing" : "파일 없음"}
                        </span>
                      )}
                    </div>

                    <div className="text-center space-y-0.5 min-w-0">
                      <div
                        className="truncate text-[11.5px] font-semibold"
                        style={{ color: exists ? "var(--text-primary)" : "var(--text-muted)" }}
                      >
                        {entry.name}
                      </div>
                      <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                        {formatRelativeDate(entry.openedAt, isEn)}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (selectedId === entry.id) setSelectedId(null);
                        onRemoveRecent(entry.id);
                      }}
                      className={`absolute top-1.5 right-1.5 flex h-5 w-5 items-center justify-center rounded-full text-white cursor-pointer transition-opacity ${
                        exists ? "opacity-0 group-hover:opacity-100" : "opacity-100"
                      }`}
                      style={{
                        backgroundColor: exists ? "rgba(15, 23, 42, 0.72)" : "var(--danger)",
                      }}
                      title={isEn ? "Remove from list" : "목록에서 제거"}
                      aria-label={isEn ? "Remove from list" : "목록에서 제거"}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-1.5">
              {filteredItems.map((entry) => {
                const exists = existsMap[entry.path] !== false;
                const isSelected = exists && selectedId === entry.id;
                return (
                  <div
                    key={entry.id}
                    onClick={() => {
                      if (exists) setSelectedId(entry.id);
                    }}
                    onDoubleClick={() => {
                      if (exists) void handleOpenSelected(entry);
                    }}
                    title={exists ? entry.path : `${isEn ? "File not found" : "파일을 찾을 수 없습니다"}: ${entry.path}`}
                    className={`group flex items-center gap-3 rounded-xl border px-3 py-2 transition-colors ${
                      exists ? "cursor-pointer" : "opacity-60 cursor-not-allowed"
                    }`}
                    style={{
                      borderColor: isSelected ? "var(--accent)" : "var(--border)",
                      backgroundColor: isSelected ? "var(--accent-soft)" : "var(--bg-surface)",
                    }}
                  >
                    <div
                      className="flex h-10 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md border"
                      style={{
                        borderColor: "var(--border)",
                        backgroundColor: "var(--bg-subtle)",
                      }}
                    >
                      {entry.thumbnailDataUrl ? (
                        <img
                          src={entry.thumbnailDataUrl}
                          alt={entry.name}
                          className="h-full w-full object-contain p-0.5"
                          draggable={false}
                        />
                      ) : (
                        <FileText className="h-4 w-4" style={{ color: "var(--text-muted)" }} />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="truncate text-[12px] font-semibold"
                          style={{ color: exists ? "var(--text-primary)" : "var(--text-muted)" }}
                        >
                          {entry.name}
                        </span>
                        {!exists && (
                          <span
                            className="rounded px-1.5 py-0 text-[11px] font-semibold text-white shrink-0"
                            style={{ backgroundColor: "rgba(15, 23, 42, 0.72)" }}
                          >
                            {isEn ? "Missing" : "파일 없음"}
                          </span>
                        )}
                      </div>
                      <div
                        className="truncate text-[11px]"
                        style={{ color: "var(--text-muted)" }}
                      >
                        {entry.path}
                      </div>
                    </div>

                    <span
                      className="text-[11px] shrink-0 whitespace-nowrap"
                      style={{ color: "var(--text-muted)" }}
                    >
                      {formatRelativeDate(entry.openedAt, isEn)}
                    </span>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (selectedId === entry.id) setSelectedId(null);
                        onRemoveRecent(entry.id);
                      }}
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full cursor-pointer transition-opacity ${
                        exists ? "opacity-0 group-hover:opacity-100" : "opacity-100"
                      }`}
                      style={{ color: exists ? "var(--text-muted)" : "var(--danger)" }}
                      title={isEn ? "Remove from list" : "목록에서 제거"}
                      aria-label={isEn ? "Remove from list" : "목록에서 제거"}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Action Bar */}
        <div
          className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3"
          style={{
            borderColor: "var(--border)",
            backgroundColor: "var(--bg-surface)",
          }}
        >
          <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
            {isEn
              ? "Select a project to open · Missing files cannot be selected"
              : "목록 선택 후 열기 · 없는 파일은 선택 불가"}
          </span>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 items-center justify-center rounded-lg border px-3 text-[12px] font-medium cursor-pointer whitespace-nowrap"
              style={{
                borderColor: "var(--border-strong)",
                backgroundColor: "var(--bg-subtle)",
                color: "var(--text-primary)",
              }}
            >
              {isEn ? "Close" : "닫기"}
            </button>

            <button
              type="button"
              onClick={() => void handleBrowse()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-[12px] font-medium cursor-pointer whitespace-nowrap"
              style={{
                borderColor: "var(--border-strong)",
                backgroundColor: "var(--bg-surface)",
                color: "var(--text-primary)",
              }}
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" />
              <span>{isEn ? "Browse Project" : "프로젝트 찾기"}</span>
            </button>

            <button
              type="button"
              disabled={!selectedEntry}
              onClick={() => {
                if (selectedEntry) void handleOpenSelected(selectedEntry);
              }}
              className="inline-flex h-8 items-center justify-center rounded-lg px-3.5 text-[12px] font-semibold cursor-pointer disabled:opacity-45 whitespace-nowrap"
              style={{
                backgroundColor: "var(--accent)",
                color: "var(--accent-text)",
              }}
            >
              {isEn ? "Open Project" : "프로젝트 열기"}
            </button>
          </div>
        </div>
      </div>
    </DraggableModal>
  );
};
