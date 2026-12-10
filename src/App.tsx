import React, { useCallback, useEffect, useState } from "react";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import {
  BookOpen,
  Eye,
  EyeOff,
  LayoutGrid,
  Plus,
  Search,
  Upload,
} from "lucide-react";
import { api } from "./api";
import { FloatingReference } from "./components/FloatingReference";
import { MasonryGrid } from "./components/MasonryGrid";
import { ReferenceViewer } from "./components/ReferenceViewer";
import { Sidebar } from "./components/Sidebar";
import { SketchbookView } from "./components/SketchbookView";
import type { Board, Pin, PinFilter, QuickView, Tag } from "./types";

export const App: React.FC = () => {
  const floatPinId =
    (window as unknown as { __PINBLR_FLOAT_PIN_ID__?: string }).__PINBLR_FLOAT_PIN_ID__ ||
    new URLSearchParams(window.location.search).get("float");
  if (floatPinId) {
    return <FloatingReference pinId={floatPinId} />;
  }

  return <MainApp />;
};

const MainApp: React.FC = () => {
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [boards, setBoards] = useState<Board[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [pins, setPins] = useState<Pin[]>([]);

  const [quickView, setQuickView] = useState<QuickView | null>("all");
  const [selectedBoardId, setSelectedBoardId] = useState<string | null>(null);
  const [selectedTagId, setSelectedTagId] = useState<string | null>(null);
  const [selectedColor, setSelectedColor] = useState<string | null>(null);
  const [mediaType, setMediaType] = useState<string>("");
  const [query, setQuery] = useState("");
  const [includePrivate, setIncludePrivate] = useState(false);
  const [columns, setColumns] = useState(5);
  const [sketchbookMode, setSketchbookMode] = useState(false);

  const [activePin, setActivePin] = useState<Pin | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2400);
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  const refreshMetadata = useCallback(async () => {
    const [b, t] = await Promise.all([api.listBoards(), api.listTags()]);
    setBoards(b);
    setTags(t);
  }, []);

  const refreshPins = useCallback(async () => {
    const filter: PinFilter = {
      query: query || undefined,
      board_id: selectedBoardId,
      include_child_boards: !sketchbookMode,
      unsorted: quickView === "unsorted",
      sketchbooks_only: quickView === "sketchbooks",
      private_only: quickView === "private",
      include_private: includePrivate,
      tag_id: selectedTagId,
      media_type: mediaType || undefined,
      color_hex: selectedColor,
      color_tolerance: 70,
    };
    const result = await api.listPins(filter);
    setPins(result);
  }, [
    query,
    selectedBoardId,
    quickView,
    includePrivate,
    selectedTagId,
    mediaType,
    selectedColor,
    sketchbookMode,
  ]);

  useEffect(() => {
    void refreshMetadata();
  }, [refreshMetadata]);

  useEffect(() => {
    void refreshPins();
  }, [refreshPins]);

  const activeBoard = boards.find((b) => b.id === selectedBoardId) ?? null;
  const shouldImportAsPrivate = quickView === "private" || !!activeBoard?.is_private;
  const visibleSketchbooks = boards.filter(
    (b) => b.is_sketchbook && (includePrivate || !b.is_private)
  );

  const handleCreateSketchbook = useCallback(async () => {
    const name = window.prompt("New sketchbook name:", "My Sketchbook");
    if (!name || !name.trim()) return null;
    const created = await api.createBoard({
      name: name.trim(),
      is_sketchbook: true,
      is_private: false,
    });
    await refreshMetadata();
    setQuickView(null);
    setSelectedBoardId(created.id);
    setSketchbookMode(true);
    notify(`Created sketchbook "${created.name}"`);
    return created;
  }, [refreshMetadata, notify]);

  const resolveImportTarget = useCallback(async (): Promise<{
    boardId: string | null;
    isPrivate: boolean;
  }> => {
    if (selectedBoardId) {
      return { boardId: selectedBoardId, isPrivate: shouldImportAsPrivate };
    }
    if (quickView === "sketchbooks") {
      if (visibleSketchbooks.length > 0) {
        const target = visibleSketchbooks[0];
        return { boardId: target.id, isPrivate: target.is_private };
      }
      const created = await api.createBoard({
        name: "My Sketchbook",
        is_sketchbook: true,
        is_private: false,
      });
      await refreshMetadata();
      setQuickView(null);
      setSelectedBoardId(created.id);
      setSketchbookMode(true);
      return { boardId: created.id, isPrivate: false };
    }
    return { boardId: null, isPrivate: shouldImportAsPrivate };
  }, [
    selectedBoardId,
    shouldImportAsPrivate,
    quickView,
    visibleSketchbooks,
    refreshMetadata,
  ]);

  // Tauri native drag-and-drop for files from Windows Explorer
  useEffect(() => {
    const win = getCurrentWebviewWindow();
    const unlistenPromise = win.onDragDropEvent(async (event) => {
      if (event.payload.type === "enter" || event.payload.type === "over") {
        setIsDraggingFiles(true);
      } else if (event.payload.type === "leave") {
        setIsDraggingFiles(false);
      } else if (event.payload.type === "drop") {
        setIsDraggingFiles(false);
        const paths = event.payload.paths;
        if (paths.length > 0) {
          try {
            const target = await resolveImportTarget();
            const added = await api.importFiles(paths, target.boardId, target.isPrivate);
            notify(`Imported ${added.length} reference${added.length === 1 ? "" : "s"}`);
            await Promise.all([refreshPins(), refreshMetadata()]);
          } catch (err) {
            notify(String(err));
          }
        }
      }
    });

    return () => {
      unlistenPromise.then((u) => u());
    };
  }, [resolveImportTarget, notify, refreshPins, refreshMetadata]);

  // Global Ctrl+V clipboard paste (image bytes or URL)
  useEffect(() => {
    const onPaste = async (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA") return;
      const items = e.clipboardData?.items;
      if (!items) return;

      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (!blob) continue;
          const buf = new Uint8Array(await blob.arrayBuffer());
          const ext = item.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
          const importTarget = await resolveImportTarget();
          const pin = await api.importBytes(
            Array.from(buf),
            `clipboard_${Date.now()}.${ext}`,
            undefined,
            importTarget.boardId,
            importTarget.isPrivate
          );
          notify(`Pasted "${pin.title}" from clipboard`);
          await Promise.all([refreshPins(), refreshMetadata()]);
          return;
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [resolveImportTarget, notify, refreshPins, refreshMetadata]);

  const handleImportDialog = async () => {
    const picked = await openDialog({
      multiple: true,
      filters: [
        {
          name: "References & Sketchbooks",
          extensions: [
            "png",
            "jpg",
            "jpeg",
            "webp",
            "gif",
            "bmp",
            "svg",
            "pdf",
            "mp4",
            "webm",
            "psd",
            "kra",
            "clip",
          ],
        },
      ],
    });
    if (!picked) return;
    const paths = Array.isArray(picked) ? picked : [picked];
    if (paths.length === 0) return;
    try {
      const target = await resolveImportTarget();
      const added = await api.importFiles(paths, target.boardId, target.isPrivate);
      notify(`Imported ${added.length} reference${added.length === 1 ? "" : "s"}`);
      await Promise.all([refreshPins(), refreshMetadata()]);
    } catch (err) {
      notify(String(err));
    }
  };

  const handlePinUpdated = useCallback((updated: Pin) => {
    setPins((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    setActivePin((cur) => (cur?.id === updated.id ? updated : cur));
    void refreshMetadata();
    void refreshPins();
  }, [refreshMetadata, refreshPins]);

  return (
    <div className="app-shell">
      <Sidebar
        boards={boards}
        tags={tags}
        quickView={quickView}
        selectedBoardId={selectedBoardId}
        selectedTagId={selectedTagId}
        selectedColor={selectedColor}
        showPrivateBoards={
          includePrivate || quickView === "private" || !!activeBoard?.is_private
        }
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === "dark" ? "light" : "dark"))}
        onSelectQuickView={(view) => {
          setQuickView(view);
          setSelectedBoardId(null);
          setSketchbookMode(false);
        }}
        onSelectBoard={(boardId) => {
          setQuickView(null);
          setSelectedBoardId(boardId);
          const b = boards.find((x) => x.id === boardId);
          setSketchbookMode(!!b?.is_sketchbook);
        }}
        onSelectTag={setSelectedTagId}
        onSelectColor={setSelectedColor}
        onCreateBoard={async (name, parentId, isSketchbook, isPrivate) => {
          const created = await api.createBoard({
            name,
            parent_id: parentId,
            is_sketchbook: isSketchbook,
            is_private: isPrivate,
          });
          await refreshMetadata();
          setQuickView(null);
          setSelectedBoardId(created.id);
          setSketchbookMode(created.is_sketchbook);
        }}
        onRenameBoard={async (board, newName) => {
          await api.updateBoard({ id: board.id, name: newName });
          await refreshMetadata();
        }}
        onToggleSketchbook={async (board) => {
          const updated = await api.updateBoard({
            id: board.id,
            is_sketchbook: !board.is_sketchbook,
          });
          await refreshMetadata();
          if (selectedBoardId === board.id) setSketchbookMode(updated.is_sketchbook);
        }}
        onToggleBoardPrivate={async (board) => {
          const updated = await api.updateBoard({
            id: board.id,
            is_private: !board.is_private,
          });
          notify(
            updated.is_private
              ? `Board "${updated.name}" marked private`
              : `Board "${updated.name}" is now public`
          );
          if (
            updated.is_private &&
            selectedBoardId === updated.id &&
            !includePrivate &&
            quickView !== "private"
          ) {
            setSelectedBoardId(null);
            setQuickView("all");
            setSketchbookMode(false);
          }
          await Promise.all([refreshMetadata(), refreshPins()]);
        }}
        onDeleteBoard={async (board) => {
          await api.deleteBoard(board.id);
          if (selectedBoardId === board.id) {
            setSelectedBoardId(null);
            setQuickView("all");
            setSketchbookMode(false);
          }
          await Promise.all([refreshMetadata(), refreshPins()]);
        }}
        onDropPinToBoard={async (pinId, boardId) => {
          await api.assignPinToBoard(pinId, boardId);
          notify("Added reference to board");
          await Promise.all([refreshMetadata(), refreshPins()]);
        }}
      />

      <main className="main-area">
        <header className="topbar">
          <div className="search-box">
            <Search size={15} color="var(--text-muted)" />
            <input
              placeholder="Search titles, notes, #tags, URLs..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          <select
            className="select-sm"
            value={mediaType}
            onChange={(e) => setMediaType(e.target.value)}
            title="Filter by format"
          >
            <option value="">All Formats</option>
            <option value="image">Images</option>
            <option value="art">PSD / KRA / CLIP</option>
            <option value="pdf">PDFs</option>
            <option value="svg">SVGs</option>
            <option value="video">Videos</option>
          </select>

          <button
            className={`btn ${includePrivate ? "btn-primary" : ""}`}
            onClick={() => setIncludePrivate((v) => !v)}
            title="Include private references and boards when searching & browsing"
          >
            {includePrivate ? <Eye size={15} /> : <EyeOff size={15} />}
            <span>Include Private</span>
          </button>

          {quickView === "sketchbooks" && (
            <button
              className="btn"
              onClick={() => void handleCreateSketchbook()}
              title="Create a new sketchbook"
            >
              <BookOpen size={15} />
              <span>New Sketchbook</span>
            </button>
          )}

          {activeBoard && (
            <button
              className={`btn ${sketchbookMode ? "btn-primary" : ""}`}
              onClick={() => setSketchbookMode((m) => !m)}
              title="Toggle Sketchbook Page-Flip Mode"
            >
              {sketchbookMode ? <LayoutGrid size={15} /> : <BookOpen size={15} />}
              <span>{sketchbookMode ? "Grid View" : "Page-Flip"}</span>
            </button>
          )}

          <div className="topbar-group">
            {!sketchbookMode && (
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12 }}>
                <span style={{ color: "var(--text-muted)" }}>Cols</span>
                <input
                  type="range"
                  min={2}
                  max={8}
                  value={columns}
                  onChange={(e) => setColumns(Number(e.target.value))}
                  style={{ width: 70 }}
                />
              </label>
            )}

            <button className="btn btn-primary" onClick={() => void handleImportDialog()}>
              <Plus size={15} /> Import
            </button>
          </div>
        </header>

        {sketchbookMode && activeBoard ? (
          <SketchbookView
            board={activeBoard}
            pins={pins}
            onOpenViewer={setActivePin}
            onPinUpdated={handlePinUpdated}
            onReordered={async (orderedIds) => {
              await api.reorderBoardPins(activeBoard.id, orderedIds);
              await refreshPins();
            }}
          />
        ) : pins.length === 0 ? (
          <div className="empty-state">
            {quickView === "sketchbooks" ? <BookOpen size={44} /> : <Upload size={44} />}
            <div style={{ fontSize: 16, fontWeight: 600 }}>
              {quickView === "sketchbooks" ? "No sketchbooks or pages yet" : "No references here yet"}
            </div>
            <div style={{ maxWidth: 420 }}>
              {quickView === "sketchbooks" ? (
                <>
                  Create a sketchbook or drop scanned pages here — Pinblr will create{" "}
                  <strong>{visibleSketchbooks[0]?.name ?? "My Sketchbook"}</strong> and add your
                  pages directly into it.
                </>
              ) : (
                <>
                  Drag & drop JPG, PNG, WebP, GIF, SVG, PDF, MP4/WebM, PSD, KRA, or CLIP files
                  anywhere in this window, press <strong>Ctrl+V</strong> to paste from clipboard, or
                  click <strong>Import</strong>.
                </>
              )}
            </div>
            {quickView === "sketchbooks" && visibleSketchbooks.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center" }}>
                {visibleSketchbooks.map((sb) => (
                  <button
                    key={sb.id}
                    className="btn"
                    onClick={() => {
                      setQuickView(null);
                      setSelectedBoardId(sb.id);
                      setSketchbookMode(true);
                    }}
                  >
                    <BookOpen size={14} />
                    <span>{sb.name}</span>
                    <span style={{ color: "var(--text-muted)", fontSize: 11 }}>{sb.pin_count}</span>
                  </button>
                ))}
              </div>
            )}
            <div style={{ display: "flex", gap: 8 }}>
              {quickView === "sketchbooks" && (
                <button className="btn" onClick={() => void handleCreateSketchbook()}>
                  <BookOpen size={15} /> New Sketchbook
                </button>
              )}
              <button className="btn btn-primary" onClick={() => void handleImportDialog()}>
                <Plus size={15} /> Choose Files
              </button>
            </div>
          </div>
        ) : (
          <div className="grid-scroll">
            {quickView === "sketchbooks" && visibleSketchbooks.length > 0 && (
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: 8,
                  marginBottom: 14,
                }}
              >
                {visibleSketchbooks.map((sb) => (
                  <button
                    key={sb.id}
                    className="btn"
                    onClick={() => {
                      setQuickView(null);
                      setSelectedBoardId(sb.id);
                      setSketchbookMode(true);
                    }}
                  >
                    <BookOpen size={14} />
                    <span>{sb.name}</span>
                    <span style={{ color: "var(--text-muted)", fontSize: 11 }}>{sb.pin_count}</span>
                  </button>
                ))}
              </div>
            )}
            <MasonryGrid
              pins={pins}
              columns={columns}
              onOpenPin={setActivePin}
              onPopOutPin={(pin) => void api.openReferenceWindow(pin.id)}
              onCopyPin={async (pin) => {
                try {
                  await api.copyPinToClipboard(pin.id);
                  notify("Image copied to clipboard");
                } catch (err) {
                  notify(String(err));
                }
              }}
              onTogglePrivate={async (pin) => {
                const updated = await api.updatePin({
                  id: pin.id,
                  is_private: !pin.is_private,
                });
                notify(updated.is_private ? "Moved to Private" : "Removed from Private");
                await Promise.all([refreshPins(), refreshMetadata()]);
              }}
              onDeletePin={async (pin) => {
                if (window.confirm(`Delete "${pin.title}" permanently?`)) {
                  await api.deletePin(pin.id);
                  await Promise.all([refreshPins(), refreshMetadata()]);
                }
              }}
              onPinUpdated={handlePinUpdated}
            />
          </div>
        )}
      </main>

      {activePin && (
        <ReferenceViewer
          pin={activePin}
          boards={boards}
          allTags={tags}
          onClose={() => setActivePin(null)}
          onPinUpdated={handlePinUpdated}
          onDeleted={(pinId) => {
            setPins((prev) => prev.filter((p) => p.id !== pinId));
            void refreshMetadata();
          }}
          onNotify={notify}
        />
      )}

      {isDraggingFiles && (
        <div className="drop-overlay">
          <div className="drop-card">
            <Upload size={38} color="var(--accent)" />
            <div style={{ fontSize: 17, fontWeight: 700, marginTop: 10 }}>
              Drop references into{" "}
              {activeBoard
                ? activeBoard.name
                : quickView === "sketchbooks"
                ? visibleSketchbooks[0]?.name ?? "My Sketchbook"
                : "Pinblr"}
            </div>
            <div style={{ color: "var(--text-muted)", marginTop: 4 }}>
              Images, SVG, PDF, MP4/WebM, PSD, KRA, CLIP
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
};
