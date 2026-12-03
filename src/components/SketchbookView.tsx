import React, { useEffect, useState } from "react";
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Maximize2,
  Square,
} from "lucide-react";
import { api, mediaUrl } from "../api";
import type { Board, Pin } from "../types";

interface SketchbookViewProps {
  board: Board;
  pins: Pin[];
  onOpenViewer: (pin: Pin) => void;
  onPinUpdated: (pin: Pin) => void;
  onReordered: (orderedIds: string[]) => Promise<void>;
}

export const SketchbookView: React.FC<SketchbookViewProps> = ({
  board,
  pins,
  onOpenViewer,
  onPinUpdated,
  onReordered,
}) => {
  const [index, setIndex] = useState(0);
  const [spreadMode, setSpreadMode] = useState(false);
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);

  const safeIdx = Math.min(index, Math.max(0, pins.length - 1));
  const currentPin = pins[safeIdx];
  const secondPin = spreadMode && safeIdx + 1 < pins.length ? pins[safeIdx + 1] : null;

  const [title, setTitle] = useState(currentPin?.title ?? "");
  const [notes, setNotes] = useState(currentPin?.notes ?? "");
  const [pageDate, setPageDate] = useState(currentPin?.page_date ?? "");

  useEffect(() => {
    setTitle(currentPin?.title ?? "");
    setNotes(currentPin?.notes ?? "");
    setPageDate(currentPin?.page_date ?? "");
  }, [currentPin?.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.tagName === "INPUT" || target?.tagName === "TEXTAREA") return;
      const step = spreadMode ? 2 : 1;
      if (e.key === "ArrowLeft") setIndex((i) => Math.max(0, i - step));
      if (e.key === "ArrowRight")
        setIndex((i) => Math.min(Math.max(0, pins.length - 1), i + step));
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pins.length, spreadMode]);

  const saveCurrent = async (overrideDate?: string) => {
    if (!currentPin) return;
    const updated = await api.updatePin({
      id: currentPin.id,
      title,
      notes,
      page_date: (overrideDate !== undefined ? overrideDate : pageDate) || null,
    });
    onPinUpdated(updated);
  };

  if (pins.length === 0) {
    return (
      <div className="empty-state">
        <BookOpen size={42} />
        <div style={{ fontSize: 15, fontWeight: 600 }}>{board.name} is empty</div>
        <div>Drop scanned sketchbook pages or drawings here to start flipping through pages.</div>
      </div>
    );
  }

  const pageSrc = (p: Pin) =>
    p.media_type === "image" || p.media_type === "svg"
      ? mediaUrl(p.file_path)
      : p.thumb_path
      ? mediaUrl(p.thumb_path)
      : "";

  const handleFilmstripDrop = async (targetIdx: number) => {
    if (dragFromIdx === null || dragFromIdx === targetIdx) return;
    const next = [...pins];
    const [moved] = next.splice(dragFromIdx, 1);
    next.splice(targetIdx, 0, moved);
    setDragFromIdx(null);
    setIndex(targetIdx);
    await onReordered(next.map((p) => p.id));
  };

  return (
    <div className="sketchbook-shell">
      <div className="sketchbook-main">
        <div className="sketchbook-stage">
          <button
            className="btn"
            style={{ position: "absolute", left: 16, zIndex: 5 }}
            disabled={safeIdx === 0}
            onClick={() => setIndex((i) => Math.max(0, i - (spreadMode ? 2 : 1)))}
          >
            <ChevronLeft size={18} />
          </button>

          <div
            style={{
              position: "absolute",
              top: 12,
              left: 16,
              display: "flex",
              alignItems: "center",
              gap: 8,
            }}
          >
            <span style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
              Page {safeIdx + 1} of {pins.length}
            </span>
            <button
              className={`btn ${!spreadMode ? "btn-primary" : ""}`}
              style={{ padding: "4px 8px" }}
              onClick={() => setSpreadMode(false)}
              title="Single page"
            >
              <Square size={13} /> Single
            </button>
            <button
              className={`btn ${spreadMode ? "btn-primary" : ""}`}
              style={{ padding: "4px 8px" }}
              onClick={() => setSpreadMode(true)}
              title="2-page spread"
            >
              <Columns2 size={13} /> Spread
            </button>
          </div>

          <div className="sketchbook-spread">
            {currentPin && (
              <div
                className="sketchbook-page-frame"
                onDoubleClick={() => onOpenViewer(currentPin)}
                title="Double-click to inspect & zoom"
              >
                <img src={pageSrc(currentPin)} alt={currentPin.title} />
              </div>
            )}
            {secondPin && (
              <div
                className="sketchbook-page-frame"
                onDoubleClick={() => onOpenViewer(secondPin)}
                title="Double-click to inspect & zoom"
              >
                <img src={pageSrc(secondPin)} alt={secondPin.title} />
              </div>
            )}
          </div>

          <button
            className="btn"
            style={{ position: "absolute", right: 16, zIndex: 5 }}
            disabled={safeIdx >= pins.length - (spreadMode ? 2 : 1)}
            onClick={() =>
              setIndex((i) => Math.min(pins.length - 1, i + (spreadMode ? 2 : 1)))
            }
          >
            <ChevronRight size={18} />
          </button>
        </div>

        {currentPin && (
          <aside className="sketchbook-notes-pane">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <span style={{ fontWeight: 600 }}>Page {safeIdx + 1} Notes</span>
              <button
                className="icon-btn"
                title="Open full viewer"
                onClick={() => onOpenViewer(currentPin)}
              >
                <Maximize2 size={15} />
              </button>
            </div>

            <div className="field-group">
              <label className="field-label">Page Title</label>
              <input
                className="input-box"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                onBlur={() => void saveCurrent()}
              />
            </div>

            <div className="field-group">
              <label className="field-label">Date Drawn</label>
              <input
                type="date"
                className="input-box"
                value={pageDate}
                onChange={(e) => {
                  setPageDate(e.target.value);
                  void saveCurrent(e.target.value);
                }}
              />
            </div>

            <div className="field-group" style={{ flex: 1 }}>
              <label className="field-label">Sketchbook Notes</label>
              <textarea
                className="textarea-box"
                style={{ flex: 1, minHeight: 160, resize: "vertical" }}
                placeholder="Medium used, studies, self-critique..."
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                onBlur={() => void saveCurrent()}
              />
            </div>
          </aside>
        )}
      </div>

      <div className="sketchbook-filmstrip" title="Drag thumbnails to reorder sketchbook pages">
        {pins.map((p, idx) => (
          <div
            key={p.id}
            className={`filmstrip-item ${idx === safeIdx ? "active" : ""}`}
            draggable
            onDragStart={() => setDragFromIdx(idx)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => void handleFilmstripDrop(idx)}
            onClick={() => setIndex(idx)}
          >
            {pageSrc(p) && <img src={pageSrc(p)} alt={p.title} />}
            <span className="filmstrip-num">{idx + 1}</span>
          </div>
        ))}
      </div>
    </div>
  );
};
