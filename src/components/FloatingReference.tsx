import React, { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Contrast,
  Copy,
  FlipHorizontal2,
  FlipVertical2,
  Pin as PinIcon,
  RotateCcw,
  X,
} from "lucide-react";
import { api, mediaUrl } from "../api";
import type { Pin } from "../types";

export const FloatingReference: React.FC<{ pinId: string }> = ({ pinId }) => {
  const [pin, setPin] = useState<Pin | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [grayscale, setGrayscale] = useState(false);
  const [alwaysOnTop, setAlwaysOnTop] = useState(true);
  const [opacity, setOpacity] = useState(1);
  const [copied, setCopied] = useState(false);

  const draggingRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null
  );

  useEffect(() => {
    api.getPin(pinId).then(setPin).catch(console.error);
  }, [pinId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        void getCurrentWindow().close();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const toggleOnTop = async () => {
    const next = !alwaysOnTop;
    setAlwaysOnTop(next);
    await getCurrentWindow().setAlwaysOnTop(next);
  };

  const handleCopy = async () => {
    await api.copyPinToClipboard(pinId);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  const displaySrc = pin
    ? pin.media_type === "image" || pin.media_type === "svg"
      ? mediaUrl(pin.file_path)
      : pin.thumb_path
      ? mediaUrl(pin.thumb_path)
      : ""
    : "";

  return (
    <div className="float-shell" style={{ opacity }}>
      <div className="float-bar" data-tauri-drag-region>
        <span
          data-tauri-drag-region
          style={{
            fontSize: 11.5,
            fontWeight: 600,
            color: "#d4d4d8",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            paddingLeft: 4,
            flex: 1,
          }}
        >
          {copied ? "Copied!" : pin?.title ?? "Reference"}
        </span>

        <input
          type="range"
          min={0.3}
          max={1}
          step={0.05}
          value={opacity}
          onChange={(e) => setOpacity(Number(e.target.value))}
          title="Window opacity"
          style={{ width: 48 }}
        />

        <button
          className={`icon-btn ${flipH ? "active" : ""}`}
          title="Flip Horizontal"
          onClick={() => setFlipH((v) => !v)}
        >
          <FlipHorizontal2 size={13} />
        </button>
        <button
          className={`icon-btn ${flipV ? "active" : ""}`}
          title="Flip Vertical"
          onClick={() => setFlipV((v) => !v)}
        >
          <FlipVertical2 size={13} />
        </button>
        <button
          className={`icon-btn ${grayscale ? "active" : ""}`}
          title="Grayscale"
          onClick={() => setGrayscale((v) => !v)}
        >
          <Contrast size={13} />
        </button>
        <button
          className="icon-btn"
          title="Reset zoom/pan"
          onClick={() => {
            setZoom(1);
            setPan({ x: 0, y: 0 });
          }}
        >
          <RotateCcw size={13} />
        </button>
        <button className="icon-btn" title="Copy image" onClick={() => void handleCopy()}>
          <Copy size={13} />
        </button>
        <button
          className={`icon-btn ${alwaysOnTop ? "active" : ""}`}
          title="Toggle Always on Top"
          onClick={() => void toggleOnTop()}
        >
          <PinIcon size={13} />
        </button>
        <button
          className="icon-btn"
          title="Close"
          onClick={() => void getCurrentWindow().close()}
        >
          <X size={14} />
        </button>
      </div>

      <div
        className="float-stage"
        onWheel={(e) => {
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.1 : 0.9;
          setZoom((z) => Math.max(0.25, Math.min(10, z * factor)));
        }}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          draggingRef.current = {
            startX: e.clientX,
            startY: e.clientY,
            origX: pan.x,
            origY: pan.y,
          };
        }}
        onMouseMove={(e) => {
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
        }}
      >
        {displaySrc && (
          <img
            src={displaySrc}
            alt={pin?.title ?? ""}
            draggable={false}
            style={{
              maxWidth: "96%",
              maxHeight: "96%",
              objectFit: "contain",
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${
                zoom * (flipH ? -1 : 1)
              }, ${zoom * (flipV ? -1 : 1)})`,
              filter: grayscale ? "grayscale(100%)" : "none",
              userSelect: "none",
              cursor: "grab",
            }}
          />
        )}
      </div>
    </div>
  );
};
