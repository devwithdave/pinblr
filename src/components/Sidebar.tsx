import React, { useEffect, useState } from "react";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Folder,
  FolderPlus,
  Inbox,
  LayoutGrid,
  Lock,
  Moon,
  Plus,
  RotateCcw,
  Sun,
  Trash2,
  Edit3,
  Unlock,
  X,
} from "lucide-react";
import type { Board, QuickView, Tag } from "../types";

const DEFAULT_SWATCHES = [
  "#e11d48",
  "#ea580c",
  "#eab308",
  "#22c55e",
  "#06b6d4",
  "#3b82f6",
  "#8b5cf6",
  "#ec4899",
  "#78716c",
  "#18181b",
  "#f4f4f5",
];

interface SidebarProps {
  boards: Board[];
  tags: Tag[];
  quickView: QuickView | null;
  selectedBoardId: string | null;
  selectedTagId: string | null;
  selectedColor: string | null;
  showPrivateBoards: boolean;
  theme: "dark" | "light";
  onToggleTheme: () => void;
  onSelectQuickView: (view: QuickView) => void;
  onSelectBoard: (boardId: string) => void;
  onSelectTag: (tagId: string | null) => void;
  onSelectColor: (hex: string | null) => void;
  onCreateBoard: (
    name: string,
    parentId: string | null,
    isSketchbook: boolean,
    isPrivate: boolean
  ) => Promise<void>;
  onRenameBoard: (board: Board, newName: string) => Promise<void>;
  onToggleSketchbook: (board: Board) => Promise<void>;
  onToggleBoardPrivate: (board: Board) => Promise<void>;
  onDeleteBoard: (board: Board) => Promise<void>;
  onDropPinToBoard: (pinId: string, boardId: string) => Promise<void>;
}

export const Sidebar: React.FC<SidebarProps> = ({
  boards,
  tags,
  quickView,
  selectedBoardId,
  selectedTagId,
  selectedColor,
  showPrivateBoards,
  theme,
  onToggleTheme,
  onSelectQuickView,
  onSelectBoard,
  onSelectTag,
  onSelectColor,
  onCreateBoard,
  onRenameBoard,
  onToggleSketchbook,
  onToggleBoardPrivate,
  onDeleteBoard,
  onDropPinToBoard,
}) => {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [creatingParent, setCreatingParent] = useState<string | null | "root">(null);
  const [creatingSection, setCreatingSection] = useState<"boards" | "sketchbooks" | null>(null);
  const [newBoardName, setNewBoardName] = useState("");
  const [newIsSketchbook, setNewIsSketchbook] = useState(false);
  const [newIsPrivate, setNewIsPrivate] = useState(false);
  const [dragOverBoardId, setDragOverBoardId] = useState<string | null>(null);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    const saved = Number(localStorage.getItem("pinblr_sidebar_width"));
    return Number.isFinite(saved) && saved >= 220 && saved <= 520 ? saved : 280;
  });
  const [isResizing, setIsResizing] = useState(false);

  useEffect(() => {
    if (!isResizing) return;
    const onMouseMove = (e: MouseEvent) => {
      const next = Math.max(220, Math.min(520, e.clientX));
      setSidebarWidth(next);
    };
    const onMouseUp = () => {
      setIsResizing(false);
    };
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [isResizing]);

  useEffect(() => {
    localStorage.setItem("pinblr_sidebar_width", String(sidebarWidth));
  }, [sidebarWidth]);

  const [swatches, setSwatches] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem("pinblr_filter_swatches");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore invalid storage
    }
    return DEFAULT_SWATCHES;
  });
  const [editingSwatches, setEditingSwatches] = useState(false);

  useEffect(() => {
    localStorage.setItem("pinblr_filter_swatches", JSON.stringify(swatches));
  }, [swatches]);

  const visibleBoards = showPrivateBoards ? boards : boards.filter((b) => !b.is_private);
  const normalBoards = visibleBoards.filter((b) => !b.is_sketchbook);
  const sketchbookBoards = visibleBoards.filter((b) => b.is_sketchbook);

  const rootsOf = (list: Board[]) => {
    const ids = new Set(list.map((b) => b.id));
    return list.filter((b) => !b.parent_id || !ids.has(b.parent_id));
  };

  const submitNewBoard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newBoardName.trim()) return;
    await onCreateBoard(
      newBoardName.trim(),
      creatingParent === "root" ? null : creatingParent,
      newIsSketchbook,
      newIsPrivate
    );
    setNewBoardName("");
    setNewIsSketchbook(false);
    setNewIsPrivate(false);
    setCreatingParent(null);
    setCreatingSection(null);
  };

  const renderBoardNode = (board: Board, list: Board[], depth = 0): React.ReactNode => {
    const kids = list.filter((b) => (b.parent_id ?? null) === board.id);
    const hasKids = kids.length > 0;
    const isCollapsed = !!collapsed[board.id];
    const isActive = selectedBoardId === board.id;

    return (
      <div key={board.id}>
        <div
          className="board-row"
          style={{ paddingLeft: `${depth * 14}px` }}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("application/pinblr-pin")) {
              e.preventDefault();
              setDragOverBoardId(board.id);
            }
          }}
          onDragLeave={() => {
            if (dragOverBoardId === board.id) setDragOverBoardId(null);
          }}
          onDrop={(e) => {
            const pinId = e.dataTransfer.getData("application/pinblr-pin");
            setDragOverBoardId(null);
            if (pinId) {
              e.preventDefault();
              void onDropPinToBoard(pinId, board.id);
            }
          }}
        >
          <button
            className="icon-btn"
            style={{ visibility: hasKids ? "visible" : "hidden", width: 20, height: 20 }}
            onClick={() => setCollapsed((p) => ({ ...p, [board.id]: !p[board.id] }))}
            title={isCollapsed ? "Expand" : "Collapse"}
          >
            {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
          </button>

          <button
            className={`nav-item ${isActive ? "active" : ""} ${
              dragOverBoardId === board.id ? "drag-over" : ""
            }`}
            onClick={() => onSelectBoard(board.id)}
          >
            {board.is_private ? (
              <Lock size={15} color="var(--accent)" />
            ) : board.is_sketchbook ? (
              <BookOpen size={15} />
            ) : (
              <Folder size={15} />
            )}
            <span className="nav-item-name">{board.name}</span>
            <span className="nav-count">{board.pin_count}</span>
          </button>

          <div className="board-actions">
            <button
              className="icon-btn"
              title="Add subsection"
              onClick={() => {
                setCreatingParent(board.id);
                setCreatingSection(board.is_sketchbook ? "sketchbooks" : "boards");
                setNewIsSketchbook(board.is_sketchbook);
                setNewIsPrivate(board.is_private);
              }}
            >
              <FolderPlus size={13} />
            </button>
            <button
              className="icon-btn"
              title={board.is_private ? "Make board public" : "Make board private"}
              onClick={() => void onToggleBoardPrivate(board)}
            >
              {board.is_private ? (
                <Unlock size={13} color="var(--accent)" />
              ) : (
                <Lock size={13} />
              )}
            </button>
            <button
              className="icon-btn"
              title={board.is_sketchbook ? "Switch to normal board" : "Mark as sketchbook"}
              onClick={() => void onToggleSketchbook(board)}
            >
              <BookOpen size={13} color={board.is_sketchbook ? "var(--accent)" : undefined} />
            </button>
            <button
              className="icon-btn"
              title="Rename board"
              onClick={() => {
                const next = window.prompt("Rename board:", board.name);
                if (next && next.trim()) void onRenameBoard(board, next.trim());
              }}
            >
              <Edit3 size={13} />
            </button>
            <button
              className="icon-btn"
              title="Delete board"
              onClick={() => {
                if (window.confirm(`Delete board "${board.name}"? (Pins stay in your library.)`)) {
                  void onDeleteBoard(board);
                }
              }}
            >
              <Trash2 size={13} />
            </button>
          </div>
        </div>

        {hasKids && !isCollapsed && kids.map((child) => renderBoardNode(child, list, depth + 1))}
      </div>
    );
  };

  const renderCreateForm = (section: "boards" | "sketchbooks") => {
    if (creatingParent === null || creatingSection !== section) return null;
    return (
      <form
        onSubmit={submitNewBoard}
        style={{
          padding: "6px 8px",
          marginBottom: 6,
          background: "var(--bg-panel)",
          borderRadius: 8,
          border: "1px solid var(--border)",
          display: "flex",
          flexDirection: "column",
          gap: 6,
        }}
      >
        <input
          className="input-box"
          autoFocus
          placeholder={
            creatingParent === "root"
              ? section === "sketchbooks"
                ? "New sketchbook name..."
                : "New board name..."
              : "Subsection name..."
          }
          value={newBoardName}
          onChange={(e) => setNewBoardName(e.target.value)}
        />
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
          <input
            type="checkbox"
            checked={newIsSketchbook}
            onChange={(e) => setNewIsSketchbook(e.target.checked)}
          />
          Sketchbook (page-flip mode)
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
          <input
            type="checkbox"
            checked={newIsPrivate}
            onChange={(e) => setNewIsPrivate(e.target.checked)}
          />
          Private (hidden by default)
        </label>
        <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
          <button
            type="button"
            className="btn"
            style={{ padding: "4px 8px" }}
            onClick={() => {
              setCreatingParent(null);
              setCreatingSection(null);
            }}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" style={{ padding: "4px 8px" }}>
            Create
          </button>
        </div>
      </form>
    );
  };

  return (
    <aside className="sidebar" style={{ width: `${sidebarWidth}px` }}>
      <div
        className={`sidebar-resizer ${isResizing ? "resizing" : ""}`}
        onMouseDown={(e) => {
          e.preventDefault();
          setIsResizing(true);
        }}
        title="Drag to resize sidebar"
      />
      <div className="sidebar-header">
        <div className="brand">
          <span className="brand-dot">P</span>
          <span>Pinblr</span>
        </div>
        <button
          className="icon-btn"
          onClick={onToggleTheme}
          title={theme === "dark" ? "Switch to light mode" : "Switch to studio dark mode"}
        >
          {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </div>

      <div className="sidebar-scroll">
        <div className="sidebar-section">
          <div className="section-label">Library</div>
          <button
            className={`nav-item ${quickView === "all" ? "active" : ""}`}
            onClick={() => onSelectQuickView("all")}
          >
            <LayoutGrid size={15} />
            <span className="nav-item-name">All References</span>
          </button>
          <button
            className={`nav-item ${quickView === "unsorted" ? "active" : ""}`}
            onClick={() => onSelectQuickView("unsorted")}
          >
            <Inbox size={15} />
            <span className="nav-item-name">Unsorted</span>
          </button>
          <button
            className={`nav-item ${quickView === "sketchbooks" ? "active" : ""}`}
            onClick={() => onSelectQuickView("sketchbooks")}
          >
            <BookOpen size={15} />
            <span className="nav-item-name">Sketchbooks</span>
          </button>
          <button
            className={`nav-item ${quickView === "private" ? "active" : ""}`}
            onClick={() => onSelectQuickView("private")}
          >
            <Lock size={15} />
            <span className="nav-item-name">Private</span>
          </button>
        </div>

        <div className="sidebar-section">
          <div className="section-label">
            <span>Boards</span>
            <button
              className="icon-btn"
              title="New board"
              onClick={() => {
                setCreatingParent("root");
                setCreatingSection("boards");
                setNewIsSketchbook(false);
                setNewIsPrivate(quickView === "private");
              }}
            >
              <Plus size={14} />
            </button>
          </div>

          {renderCreateForm("boards")}

          {rootsOf(normalBoards).length === 0 ? (
            <div style={{ padding: "4px 10px", fontSize: 12, color: "var(--text-muted)" }}>
              No boards yet. Click + to add one.
            </div>
          ) : (
            rootsOf(normalBoards).map((b) => renderBoardNode(b, normalBoards, 0))
          )}
        </div>

        <div className="sidebar-section">
          <div className="section-label">
            <span>Sketchbooks</span>
            <button
              className="icon-btn"
              title="New sketchbook"
              onClick={() => {
                setCreatingParent("root");
                setCreatingSection("sketchbooks");
                setNewIsSketchbook(true);
                setNewIsPrivate(quickView === "private");
              }}
            >
              <Plus size={14} />
            </button>
          </div>

          {renderCreateForm("sketchbooks")}

          {rootsOf(sketchbookBoards).length === 0 ? (
            <div style={{ padding: "4px 10px", fontSize: 12, color: "var(--text-muted)" }}>
              No sketchbooks yet. Click + to add one.
            </div>
          ) : (
            rootsOf(sketchbookBoards).map((b) => renderBoardNode(b, sketchbookBoards, 0))
          )}
        </div>

        <div className="sidebar-section">
          <div className="section-label">
            <span>Dominant Color</span>
            <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
              {editingSwatches && (
                <>
                  <button
                    className="icon-btn"
                    title="Add color swatch"
                    onClick={() => setSwatches((s) => [...s, "#e11d48"])}
                  >
                    <Plus size={13} />
                  </button>
                  <button
                    className="icon-btn"
                    title="Reset default swatches"
                    onClick={() => setSwatches(DEFAULT_SWATCHES)}
                  >
                    <RotateCcw size={12} />
                  </button>
                </>
              )}
              <button
                className={`icon-btn ${editingSwatches ? "active" : ""}`}
                title={editingSwatches ? "Done editing swatches" : "Customize color swatches"}
                onClick={() => setEditingSwatches((v) => !v)}
              >
                {editingSwatches ? <Check size={13} /> : <Edit3 size={12} />}
              </button>
              {selectedColor && (
                <button
                  className="icon-btn"
                  title="Clear color filter"
                  onClick={() => onSelectColor(null)}
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>
          <div className="color-palette-grid">
            {swatches.map((hex, idx) =>
              editingSwatches ? (
                <div
                  key={`${idx}-${hex}`}
                  style={{ position: "relative", display: "inline-flex", alignItems: "center" }}
                >
                  <input
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(hex) ? hex : "#e11d48"}
                    title={`Edit swatch ${hex}`}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSwatches((prev) => prev.map((c, i) => (i === idx ? val : c)));
                      if (selectedColor === hex) onSelectColor(val);
                    }}
                    style={{
                      width: 24,
                      height: 24,
                      border: "1px solid var(--border)",
                      borderRadius: 6,
                      background: "transparent",
                      padding: 0,
                      cursor: "pointer",
                    }}
                  />
                  {swatches.length > 1 && (
                    <button
                      type="button"
                      title="Remove swatch"
                      onClick={() => {
                        setSwatches((prev) => prev.filter((_, i) => i !== idx));
                        if (selectedColor === hex) onSelectColor(null);
                      }}
                      style={{
                        position: "absolute",
                        top: -5,
                        right: -5,
                        width: 14,
                        height: 14,
                        borderRadius: "50%",
                        border: "1px solid var(--border)",
                        background: "var(--bg-elev)",
                        color: "var(--text)",
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        padding: 0,
                        cursor: "pointer",
                        fontSize: 9,
                      }}
                    >
                      <X size={9} />
                    </button>
                  )}
                </div>
              ) : (
                <button
                  key={`${idx}-${hex}`}
                  className={`color-swatch-btn ${selectedColor === hex ? "active" : ""}`}
                  style={{ backgroundColor: hex }}
                  title={hex}
                  onClick={() => onSelectColor(selectedColor === hex ? null : hex)}
                />
              )
            )}
          </div>
        </div>

        <div className="sidebar-section">
          <div className="section-label">
            <span>Tags</span>
            {selectedTagId && (
              <button
                className="icon-btn"
                title="Clear tag filter"
                onClick={() => onSelectTag(null)}
              >
                <X size={13} />
              </button>
            )}
          </div>
          {tags.length === 0 ? (
            <div style={{ padding: "4px 10px", fontSize: 12, color: "var(--text-muted)" }}>
              Add tags inside any reference.
            </div>
          ) : (
            <div className="tag-cloud">
              {tags.map((tag) => (
                <button
                  key={tag.id}
                  className={`tag-chip ${selectedTagId === tag.id ? "active" : ""}`}
                  onClick={() => onSelectTag(selectedTagId === tag.id ? null : tag.id)}
                >
                  <span>#{tag.name}</span>
                  <span style={{ color: "var(--text-muted)", fontSize: 10 }}>{tag.pin_count}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
};
