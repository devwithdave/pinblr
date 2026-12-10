import React, { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Contrast,
  Copy,
  ExternalLink,
  FlipHorizontal2,
  FlipVertical2,
  FolderOpen,
  Lock,
  PanelRightClose,
  PanelRightOpen,
  PictureInPicture2,
  Pipette,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Unlock,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { api, mediaUrl } from "../api";
import { renderPdfPageToCanvas } from "../pdfThumb";
import type { Board, Pin, Tag } from "../types";

interface ReferenceViewerProps {
  pin: Pin;
  boards: Board[];
  allTags: Tag[];
  onClose: () => void;
  onPinUpdated: (pin: Pin) => void;
  onDeleted: (pinId: string) => void;
  onNotify: (msg: string) => void;
}

export const ReferenceViewer: React.FC<ReferenceViewerProps> = ({
  pin,
  boards,
  allTags,
  onClose,
  onPinUpdated,
  onDeleted,
  onNotify,
}) => {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [grayscale, setGrayscale] = useState(false);
  const [showInspector, setShowInspector] = useState(true);

  const [title, setTitle] = useState(pin.title);
  const [notes, setNotes] = useState(pin.notes);
  const [sourceUrl, setSourceUrl] = useState(pin.source_url);
  const [pageDate, setPageDate] = useState(pin.page_date ?? "");
  const [newTag, setNewTag] = useState("");
  const [tagMenuOpen, setTagMenuOpen] = useState(false);
  const [tagHighlight, setTagHighlight] = useState(-1);
  const [collapsedBoards, setCollapsedBoards] = useState<Record<string, boolean>>({});
  const [localColors, setLocalColors] = useState<string[]>(pin.dominant_colors);
  const colorSaveTimerRef = useRef<number | null>(null);
  const [eyedropperActive, setEyedropperActive] = useState(false);
  const [hoveredColor, setHoveredColor] = useState<string | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // PDF multi-page state
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfNumPages, setPdfNumPages] = useState(1);
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const draggingRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );

  useEffect(() => {
    setTitle(pin.title);
    setNotes(pin.notes);
    setSourceUrl(pin.source_url);
    setPageDate(pin.page_date ?? "");
    setLocalColors(pin.dominant_colors);
    setEyedropperActive(false);
    setHoveredColor(null);
    sampleCanvasRef.current = null;
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setPdfPage(1);
  }, [pin.id]);

  useEffect(() => {
    setLocalColors(pin.dominant_colors);
  }, [pin.dominant_colors]);

  // Render PDF page when viewing a PDF
  useEffect(() => {
    if (pin.media_type !== "pdf" || !pdfCanvasRef.current) return;
    let cancelled = false;
    renderPdfPageToCanvas(mediaUrl(pin.file_path), pdfPage, pdfCanvasRef.current, 1100)
      .then((res) => {
        if (!cancelled) setPdfNumPages(res.numPages);
      })
      .catch((err) => console.error("PDF render error:", err));
    return () => {
      cancelled = true;
    };
  }, [pin.file_path, pin.media_type, pdfPage]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.isContentEditable;
      if (e.key === "Escape") {
        if (eyedropperActive) {
          setEyedropperActive(false);
          setHoveredColor(null);
        } else {
          onClose();
        }
        return;
      }
      if (inInput) return;

      if (e.key === "h" || e.key === "H") setFlipH((v) => !v);
      else if (e.key === "v" || e.key === "V") setFlipV((v) => !v);
      else if (e.key === "g" || e.key === "G") setGrayscale((v) => !v);
      else if (e.key === "i" || e.key === "I") {
        setEyedropperActive((v) => !v);
        setHoveredColor(null);
      }
      else if (e.key === "0") {
        setZoom(1);
        setPan({ x: 0, y: 0 });
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "c") {
        e.preventDefault();
        void handleCopyImage();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const handleCopyImage = async () => {
    try {
      await api.copyPinToClipboard(pin.id);
      onNotify("Image copied to clipboard");
    } catch (err) {
      onNotify(String(err));
    }
  };

  const saveMetadata = async (patch?: Partial<{ title: string; notes: string; source_url: string; page_date: string | null }>) => {
    const updated = await api.updatePin({
      id: pin.id,
      title: patch?.title ?? title,
      notes: patch?.notes ?? notes,
      source_url: patch?.source_url ?? sourceUrl,
      page_date: patch?.page_date !== undefined ? patch.page_date : pageDate || null,
    });
    onPinUpdated(updated);
  };

  const tagSuggestions = React.useMemo(() => {
    const q = newTag.trim().toLowerCase();
    const assigned = new Set(pin.tags.map((t) => t.id));
    return allTags
      .filter((t) => !assigned.has(t.id) && (!q || t.name.toLowerCase().includes(q)))
      .slice(0, 8);
  }, [allTags, pin.tags, newTag]);

  const addTagName = async (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const updated = await api.addTagToPin(pin.id, trimmed);
    onPinUpdated(updated);
    setNewTag("");
    setTagHighlight(-1);
    setTagMenuOpen(false);
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (tagHighlight >= 0 && tagHighlight < tagSuggestions.length) {
      await addTagName(tagSuggestions[tagHighlight].name);
      return;
    }
    await addTagName(newTag);
  };

  const saveColors = (nextColors: string[], immediate = false) => {
    setLocalColors(nextColors);
    if (colorSaveTimerRef.current !== null) {
      window.clearTimeout(colorSaveTimerRef.current);
    }
    const commit = async () => {
      const updated = await api.updatePin({
        id: pin.id,
        dominant_colors: nextColors,
      });
      onPinUpdated(updated);
    };
    if (immediate) {
      void commit();
    } else {
      colorSaveTimerRef.current = window.setTimeout(() => void commit(), 180);
    }
  };

  const renderBoardTree = (list: Board[], emptyLabel: string): React.ReactNode => {
    if (list.length === 0) {
      return <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{emptyLabel}</span>;
    }
    const ids = new Set(list.map((b) => b.id));
    const roots = list.filter((b) => !b.parent_id || !ids.has(b.parent_id));

    const renderNode = (b: Board, depth = 0): React.ReactNode => {
      const kids = list.filter((c) => (c.parent_id ?? null) === b.id);
      const hasKids = kids.length > 0;
      const isCollapsed = !!collapsedBoards[b.id];
      return (
        <div key={b.id}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 4,
              paddingLeft: `${depth * 14}px`,
              minHeight: 24,
            }}
          >
            <button
              type="button"
              className="icon-btn"
              style={{
                visibility: hasKids ? "visible" : "hidden",
                width: 18,
                height: 18,
                padding: 2,
              }}
              onClick={() =>
                setCollapsedBoards((prev) => ({ ...prev, [b.id]: !prev[b.id] }))
              }
              title={isCollapsed ? "Expand" : "Collapse"}
            >
              {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
            </button>
            <label
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                fontSize: 12.5,
                cursor: "pointer",
                flex: 1,
                minWidth: 0,
              }}
            >
              <input
                type="checkbox"
                checked={pin.board_ids.includes(b.id)}
                onChange={() => void toggleBoard(b.id)}
              />
              {b.is_private && <Lock size={11} color="var(--accent)" />}
              <span
                style={{
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                {b.name}
              </span>
            </label>
          </div>
          {hasKids && !isCollapsed && kids.map((k) => renderNode(k, depth + 1))}
        </div>
      );
    };

    return roots.map((r) => renderNode(r, 0));
  };

  const toggleBoard = async (boardId: string) => {
    if (pin.board_ids.includes(boardId)) {
      await api.removePinFromBoard(pin.id, boardId);
    } else {
      await api.assignPinToBoard(pin.id, boardId);
    }
    const refreshed = await api.getPin(pin.id);
    if (refreshed) onPinUpdated(refreshed);
  };

  const sampleColorAtPoint = (clientX: number, clientY: number): string | null => {
    const targetEl =
      pin.media_type === "pdf"
        ? pdfCanvasRef.current
        : pin.media_type === "video"
        ? videoRef.current
        : imgRef.current;
    if (!targetEl) return null;

    const rect = targetEl.getBoundingClientRect();
    if (
      rect.width <= 0 ||
      rect.height <= 0 ||
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null;
    }

    let u = (clientX - rect.left) / rect.width;
    let v = (clientY - rect.top) / rect.height;
    if (flipH) u = 1 - u;
    if (flipV) v = 1 - v;

    try {
      let ctx: CanvasRenderingContext2D | null = null;
      let w = 0;
      let h = 0;

      if (targetEl instanceof HTMLCanvasElement) {
        w = targetEl.width;
        h = targetEl.height;
        ctx = targetEl.getContext("2d", { willReadFrequently: true });
      } else if (targetEl instanceof HTMLImageElement) {
        w = targetEl.naturalWidth || targetEl.width;
        h = targetEl.naturalHeight || targetEl.height;
        if (w <= 0 || h <= 0) return null;
        if (
          !sampleCanvasRef.current ||
          sampleCanvasRef.current.width !== w ||
          sampleCanvasRef.current.height !== h
        ) {
          const c = document.createElement("canvas");
          c.width = w;
          c.height = h;
          const cctx = c.getContext("2d", { willReadFrequently: true });
          if (!cctx) return null;
          cctx.drawImage(targetEl, 0, 0, w, h);
          sampleCanvasRef.current = c;
        }
        ctx = sampleCanvasRef.current.getContext("2d", { willReadFrequently: true });
      } else if (targetEl instanceof HTMLVideoElement) {
        w = targetEl.videoWidth;
        h = targetEl.videoHeight;
        if (w <= 0 || h <= 0) return null;
        const c = sampleCanvasRef.current ?? document.createElement("canvas");
        c.width = w;
        c.height = h;
        const cctx = c.getContext("2d", { willReadFrequently: true });
        if (!cctx) return null;
        cctx.drawImage(targetEl, 0, 0, w, h);
        sampleCanvasRef.current = c;
        ctx = cctx;
      }

      if (!ctx || w <= 0 || h <= 0) return null;
      const px = Math.max(0, Math.min(w - 1, Math.floor(u * w)));
      const py = Math.max(0, Math.min(h - 1, Math.floor(v * h)));
      const data = ctx.getImageData(px, py, 1, 1).data;
      const toHex = (n: number) => n.toString(16).padStart(2, "0");
      return `#${toHex(data[0])}${toHex(data[1])}${toHex(data[2])}`;
    } catch {
      return null;
    }
  };

  const displaySrc =
    pin.media_type === "image" || pin.media_type === "svg"
      ? mediaUrl(pin.file_path)
      : pin.thumb_path
      ? mediaUrl(pin.thumb_path)
      : "";

  const transformStyle: React.CSSProperties = {
    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom * (flipH ? -1 : 1)}, ${
      zoom * (flipV ? -1 : 1)
    })`,
    filter: grayscale ? "grayscale(100%)" : "none",
    transition: draggingRef.current ? "none" : "transform 0.08s ease-out",
    maxWidth: "88%",
    maxHeight: "88%",
    objectFit: "contain",
    cursor: eyedropperActive ? "crosshair" : zoom > 1 ? "grab" : "default",
    userSelect: "none",
  };

  return (
    <div className="viewer-backdrop" onClick={onClose}>
      <div
        className="viewer-canvas-area"
        style={{ cursor: eyedropperActive ? "crosshair" : undefined }}
        onClick={(e) => {
          e.stopPropagation();
          if (eyedropperActive) {
            const hex = sampleColorAtPoint(e.clientX, e.clientY);
            if (hex) {
              if (!localColors.includes(hex)) {
                saveColors([...localColors, hex], true);
              }
              onNotify(`Picked ${hex}`);
              if (!e.shiftKey) {
                setEyedropperActive(false);
                setHoveredColor(null);
              }
            }
          }
        }}
        onWheel={(e) => {
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.12 : 0.89;
          setZoom((z) => Math.max(0.2, Math.min(12, z * factor)));
        }}
        onMouseDown={(e) => {
          if (e.button !== 0 || eyedropperActive) return;
          draggingRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origX: pan.x,
            origY: pan.y,
          };
        }}
        onMouseMove={(e) => {
          if (eyedropperActive) {
            setHoveredColor(sampleColorAtPoint(e.clientX, e.clientY));
            return;
          }
          if (!draggingRef.current) return;
          setPan({
            x: draggingRef.current.origX + (e.clientX - draggingRef.current.startX),
            y: draggingRef.current.origY + (e.clientY - draggingRef.current.startY),
          });
        }}
        onMouseUp={() => {
          draggingRef.current = null;
        }}
        onMouseLeave={() => {
          draggingRef.current = null;
          setHoveredColor(null);
        }}
      >
        <div
          className="viewer-toolbar"
          onClick={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button
            className="icon-btn"
            title="Zoom out"
            onClick={() => setZoom((z) => Math.max(0.2, z * 0.8))}
          >
            <ZoomOut size={16} />
          </button>
          <span style={{ fontSize: 12, minWidth: 44, textAlign: "center", color: "#e4e4e7" }}>
            {Math.round(zoom * 100)}%
          </span>
          <button
            className="icon-btn"
            title="Zoom in"
            onClick={() => setZoom((z) => Math.min(12, z * 1.25))}
          >
            <ZoomIn size={16} />
          </button>
          <button
            className="icon-btn"
            title="Reset view (0)"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
              setFlipH(false);
              setFlipV(false);
              setGrayscale(false);
            }}
          >
            <RotateCcw size={15} />
          </button>

          <div style={{ width: 1, height: 18, background: "rgba(255,255,255,0.14)", margin: "0 2px" }} />

          <button
            className={`icon-btn ${flipH ? "active" : ""}`}
            title="Flip Horizontal (H)"
            onClick={() => setFlipH((v) => !v)}
          >
            <FlipHorizontal2 size={16} />
          </button>
          <button
            className={`icon-btn ${flipV ? "active" : ""}`}
            title="Flip Vertical (V)"
            onClick={() => setFlipV((v) => !v)}
          >
            <FlipVertical2 size={16} />
          </button>
          <button
            className={`icon-btn ${grayscale ? "active" : ""}`}
            title="Grayscale Value Check (G)"
            onClick={() => setGrayscale((v) => !v)}
          >
            <Contrast size={16} />
          </button>
          <button
            className={`icon-btn ${eyedropperActive ? "active" : ""}`}
            title="Pick Color from Image (I)"
            onClick={() => {
              setEyedropperActive((v) => !v);
              setHoveredColor(null);
            }}
          >
            <Pipette size={16} />
          </button>
          {eyedropperActive && (
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 5,
                padding: "2px 6px",
                borderRadius: 6,
                background: "rgba(255,255,255,0.08)",
                fontSize: 11,
                color: "#e4e4e7",
              }}
            >
              <span
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: 3,
                  backgroundColor: hoveredColor ?? "transparent",
                  border: "1px solid rgba(255,255,255,0.3)",
                }}
              />
              {hoveredColor ?? "Click image"}
            </span>
          )}

          <div style={{ width: 1, height: 18, background: "rgba(255,255,255,0.14)", margin: "0 2px" }} />

          <button
            className={`icon-btn ${pin.is_private ? "active" : ""}`}
            title={pin.is_private ? "Make public" : "Mark as private"}
            onClick={async () => {
              const updated = await api.updatePin({
                id: pin.id,
                is_private: !pin.is_private,
              });
              onPinUpdated(updated);
              onNotify(updated.is_private ? "Moved to Private" : "Removed from Private");
            }}
          >
            {pin.is_private ? <Lock size={16} /> : <Unlock size={16} />}
          </button>
          <button className="icon-btn" title="Copy Image (Ctrl+C)" onClick={() => void handleCopyImage()}>
            <Copy size={16} />
          </button>
          <button
            className="icon-btn"
            title="Pop out Always-on-Top window"
            onClick={() => void api.openReferenceWindow(pin.id)}
          >
            <PictureInPicture2 size={16} />
          </button>
          <button
            className="icon-btn"
            title={showInspector ? "Hide inspector" : "Show inspector"}
            onClick={() => setShowInspector((s) => !s)}
          >
            {showInspector ? <PanelRightClose size={16} /> : <PanelRightOpen size={16} />}
          </button>
          <button className="icon-btn" title="Close (Esc)" onClick={onClose}>
            <X size={17} />
          </button>
        </div>

        {pin.media_type === "video" ? (
          <video
            ref={videoRef}
            crossOrigin="anonymous"
            src={mediaUrl(pin.file_path)}
            controls={!eyedropperActive}
            autoPlay
            loop
            style={transformStyle}
            onMouseDown={(e) => {
              if (!eyedropperActive) e.stopPropagation();
            }}
          />
        ) : pin.media_type === "pdf" ? (
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
            <canvas ref={pdfCanvasRef} style={transformStyle} />
            <div
              style={{
                position: "absolute",
                bottom: 18,
                display: "flex",
                alignItems: "center",
                gap: 10,
                background: "rgba(24,24,28,0.9)",
                padding: "6px 12px",
                borderRadius: 8,
                border: "1px solid rgba(255,255,255,0.14)",
              }}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <button
                className="icon-btn"
                disabled={pdfPage <= 1}
                onClick={() => setPdfPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft size={16} />
              </button>
              <span style={{ color: "#e4e4e7", fontSize: 12 }}>
                Page {pdfPage} / {pdfNumPages}
              </span>
              <button
                className="icon-btn"
                disabled={pdfPage >= pdfNumPages}
                onClick={() => setPdfPage((p) => Math.min(pdfNumPages, p + 1))}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        ) : displaySrc ? (
          <img
            ref={imgRef}
            crossOrigin="anonymous"
            src={displaySrc}
            alt={pin.title}
            draggable={false}
            style={transformStyle}
            onLoad={() => {
              sampleCanvasRef.current = null;
            }}
          />
        ) : (
          <div style={{ color: "var(--text-muted)" }}>
            No embedded preview for this file. Use "Open in External App" in the inspector.
          </div>
        )}
      </div>

      {showInspector && (
        <aside className="viewer-inspector" onClick={(e) => e.stopPropagation()}>
          <div className="field-group">
            <label className="field-label">Title</label>
            <input
              className="input-box"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onBlur={() => void saveMetadata()}
            />
          </div>

          <div className="field-group">
            <label className="field-label">Notes</label>
            <textarea
              className="textarea-box"
              rows={4}
              placeholder="Lighting notes, pose thoughts, sketchbook study..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              onBlur={() => void saveMetadata()}
            />
          </div>

          <div className="field-group">
            <label className="field-label">Source URL</label>
            <div style={{ display: "flex", gap: 6 }}>
              <input
                className="input-box"
                placeholder="https://..."
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                onBlur={() => void saveMetadata()}
              />
              {sourceUrl && (
                <a
                  href={sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn"
                  style={{ padding: "6px 8px" }}
                  title="Open source link"
                >
                  <ExternalLink size={14} />
                </a>
              )}
            </div>
          </div>

          <div className="field-group">
            <label className="field-label">Sketchbook / Study Date</label>
            <input
              type="date"
              className="input-box"
              value={pageDate}
              onChange={(e) => {
                setPageDate(e.target.value);
                void saveMetadata({ page_date: e.target.value || null });
              }}
            />
          </div>

          <div className="field-group">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <label className="field-label">Palette (edit swatch or click hex)</label>
              <div style={{ display: "flex", gap: 4 }}>
                <button
                  className={`icon-btn ${eyedropperActive ? "active" : ""}`}
                  title="Pick color from image (I)"
                  onClick={() => {
                    setEyedropperActive((v) => !v);
                    setHoveredColor(null);
                  }}
                >
                  <Pipette size={13} />
                </button>
                <button
                  className="icon-btn"
                  title="Auto-detect colors from image"
                  onClick={async () => {
                    try {
                      const updated = await api.reextractPinColors(pin.id);
                      onPinUpdated(updated);
                      onNotify("Re-detected color palette");
                    } catch (err) {
                      onNotify(String(err));
                    }
                  }}
                >
                  <RefreshCw size={13} />
                </button>
                <button
                  className="icon-btn"
                  title="Add color to palette"
                  onClick={() => saveColors([...localColors, "#e11d48"], true)}
                >
                  <Plus size={14} />
                </button>
              </div>
            </div>
            {eyedropperActive && (
              <div style={{ fontSize: 11.5, color: "var(--accent-hover)" }}>
                Eyedropper active: click the image to add a color (hold Shift for multiple, Esc to cancel).
              </div>
            )}
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {localColors.length === 0 ? (
                <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  No palette colors. Click + to add or Re-detect.
                </span>
              ) : (
                localColors.map((hex, idx) => (
                  <div
                    key={`${idx}-${hex}`}
                    className="btn"
                    style={{ padding: "3px 6px", gap: 5, cursor: "default" }}
                  >
                    <input
                      type="color"
                      value={/^#[0-9a-fA-F]{6}$/.test(hex) ? hex : "#888888"}
                      title="Edit this color"
                      onChange={(e) => {
                        const next = [...localColors];
                        next[idx] = e.target.value;
                        saveColors(next);
                      }}
                      style={{
                        width: 16,
                        height: 16,
                        padding: 0,
                        border: "none",
                        borderRadius: 4,
                        background: "transparent",
                        cursor: "pointer",
                      }}
                    />
                    <button
                      type="button"
                      style={{
                        background: "transparent",
                        border: "none",
                        padding: 0,
                        fontSize: 11,
                        cursor: "pointer",
                      }}
                      title="Copy hex"
                      onClick={() => {
                        navigator.clipboard.writeText(hex);
                        onNotify(`Copied ${hex}`);
                      }}
                    >
                      {hex}
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ padding: 1 }}
                      title="Remove color"
                      onClick={() => {
                        const next = localColors.filter((_, i) => i !== idx);
                        saveColors(next, true);
                      }}
                    >
                      <X size={11} />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="field-group">
            <label className="field-label">Tags</label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {pin.tags.map((tag) => (
                <span key={tag.id} className="tag-chip">
                  #{tag.name}
                  <button
                    className="icon-btn"
                    style={{ padding: 1 }}
                    onClick={async () => {
                      const updated = await api.removeTagFromPin(pin.id, tag.id);
                      onPinUpdated(updated);
                    }}
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
            <div className="tag-input-wrap">
              <form onSubmit={handleAddTag} style={{ display: "flex", gap: 6 }}>
                <input
                  className="input-box"
                  placeholder="Add tag..."
                  value={newTag}
                  onFocus={() => setTagMenuOpen(true)}
                  onBlur={() => setTimeout(() => setTagMenuOpen(false), 120)}
                  onChange={(e) => {
                    setNewTag(e.target.value);
                    setTagMenuOpen(true);
                    setTagHighlight(-1);
                  }}
                  onKeyDown={(e) => {
                    if (!tagMenuOpen || tagSuggestions.length === 0) return;
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setTagHighlight((i) => Math.min(tagSuggestions.length - 1, i + 1));
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setTagHighlight((i) => Math.max(-1, i - 1));
                    } else if (e.key === "Escape") {
                      e.stopPropagation();
                      setTagMenuOpen(false);
                      setTagHighlight(-1);
                    }
                  }}
                />
                <button type="submit" className="btn" style={{ padding: "6px 10px" }}>
                  <Plus size={14} />
                </button>
              </form>

              {tagMenuOpen && tagSuggestions.length > 0 && (
                <div className="tag-autocomplete">
                  {tagSuggestions.map((tag, idx) => (
                    <button
                      key={tag.id}
                      type="button"
                      className={`tag-suggestion ${idx === tagHighlight ? "active" : ""}`}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        void addTagName(tag.name);
                      }}
                    >
                      <span>#{tag.name}</span>
                      <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                        {tag.pin_count}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="field-group">
            <label className="field-label">Boards</label>
            <div style={{ display: "flex", flexDirection: "column", gap: 2, maxHeight: 160, overflowY: "auto" }}>
              {renderBoardTree(
                boards.filter((b) => !b.is_sketchbook),
                "No boards yet."
              )}
            </div>
          </div>

          <div className="field-group">
            <label className="field-label">Sketchbooks</label>
            <div style={{ display: "flex", flexDirection: "column", gap: 2, maxHeight: 140, overflowY: "auto" }}>
              {renderBoardTree(
                boards.filter((b) => b.is_sketchbook),
                "No sketchbooks yet."
              )}
            </div>
          </div>

          <div className="field-group" style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
            <span>
              Format: {pin.mime_type} • {pin.width}×{pin.height} •{" "}
              {(pin.file_size / 1024).toFixed(1)} KB
            </span>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: "auto" }}>
            <button className="btn" onClick={() => void api.openInExternalApp(pin.id)}>
              <ExternalLink size={14} /> Open in Default App
            </button>
            <button className="btn" onClick={() => void api.revealInExplorer(pin.id)}>
              <FolderOpen size={14} /> Reveal in Explorer
            </button>
            <button
              className="btn"
              style={{ color: "#fb7185" }}
              onClick={async () => {
                if (window.confirm("Delete this reference permanently from your library?")) {
                  await api.deletePin(pin.id);
                  onDeleted(pin.id);
                  onClose();
                }
              }}
            >
              <Trash2 size={14} /> Delete Reference
            </button>
          </div>
        </aside>
      )}
    </div>
  );
};
