import React, { useEffect, useRef } from "react";
import { Copy, FileText, Film, Layers, Lock, PictureInPicture2, Trash2, Unlock } from "lucide-react";
import { api, mediaUrl } from "../api";
import { generatePdfFirstPageBase64, generateVideoFrameBase64 } from "../pdfThumb";
import type { Pin } from "../types";

interface MasonryGridProps {
  pins: Pin[];
  columns: number;
  onOpenPin: (pin: Pin) => void;
  onPopOutPin: (pin: Pin) => void;
  onCopyPin: (pin: Pin) => void;
  onTogglePrivate: (pin: Pin) => void;
  onDeletePin: (pin: Pin) => void;
  onPinUpdated: (pin: Pin) => void;
}

export const MasonryGrid: React.FC<MasonryGridProps> = ({
  pins,
  columns,
  onOpenPin,
  onPopOutPin,
  onCopyPin,
  onTogglePrivate,
  onDeletePin,
  onPinUpdated,
}) => {
  const pendingThumbsRef = useRef<Set<string>>(new Set());

  // Lazily generate & cache thumbnails for newly imported PDF and Video pins
  useEffect(() => {
    let cancelled = false;
    const missing = pins.filter(
      (p) =>
        !p.thumb_path &&
        (p.media_type === "pdf" || p.media_type === "video") &&
        !pendingThumbsRef.current.has(p.id)
    );

    if (missing.length === 0) return;

    (async () => {
      for (const pin of missing) {
        if (cancelled) break;
        pendingThumbsRef.current.add(pin.id);
        try {
          const url = mediaUrl(pin.file_path);
          const result =
            pin.media_type === "pdf"
              ? await generatePdfFirstPageBase64(url)
              : await generateVideoFrameBase64(url);
          const updated = await api.savePinThumbnail(
            pin.id,
            result.base64Png,
            result.width,
            result.height
          );
          if (!cancelled) onPinUpdated(updated);
        } catch (err) {
          console.warn("Thumbnail generation failed for", pin.id, err);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pins, onPinUpdated]);

  // Distribute pins across columns by estimated aspect height so columns stay balanced
  const cols: Pin[][] = Array.from({ length: columns }, () => []);
  const heights = new Array<number>(columns).fill(0);

  for (const pin of pins) {
    let minIdx = 0;
    for (let i = 1; i < columns; i++) {
      if (heights[i] < heights[minIdx]) minIdx = i;
    }
    cols[minIdx].push(pin);
    const ratio = pin.width > 0 && pin.height > 0 ? pin.height / pin.width : 1.15;
    heights[minIdx] += ratio + 0.2;
  }

  return (
    <div className="masonry-columns">
      {cols.map((colPins, colIdx) => (
        <div key={colIdx} className="masonry-col">
          {colPins.map((pin) => {
            const thumbSrc = pin.thumb_path
              ? mediaUrl(pin.thumb_path)
              : pin.media_type === "image" || pin.media_type === "svg"
              ? mediaUrl(pin.file_path)
              : "";

            return (
              <div
                key={pin.id}
                className="pin-card"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData("application/pinblr-pin", pin.id);
                  e.dataTransfer.effectAllowed = "copy";
                }}
                onClick={() => onOpenPin(pin)}
              >
                <div className="pin-media-wrap">
                  {pin.media_type === "video" && thumbSrc ? (
                    <img
                      src={thumbSrc}
                      alt={pin.title}
                      loading="lazy"
                    />
                  ) : thumbSrc ? (
                    <img src={thumbSrc} alt={pin.title} loading="lazy" />
                  ) : (
                    <div className="pin-placeholder">
                      {pin.media_type === "pdf" ? (
                        <FileText size={28} />
                      ) : pin.media_type === "video" ? (
                        <Film size={28} />
                      ) : (
                        <Layers size={28} />
                      )}
                      <span style={{ fontSize: 11 }}>{pin.title}</span>
                    </div>
                  )}

                  {(pin.media_type !== "image" || pin.is_private) && (
                    <span className="pin-badge" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                      {pin.is_private && <Lock size={10} />}
                      {pin.media_type !== "image"
                        ? pin.media_type === "art"
                          ? pin.file_path.split(".").pop()?.toUpperCase() ?? "ART"
                          : pin.media_type.toUpperCase()
                        : "PRIVATE"}
                    </span>
                  )}

                  <div className="pin-overlay">
                    <div className="pin-overlay-top">
                      <button
                        className="overlay-btn"
                        title={pin.is_private ? "Make public" : "Mark as private"}
                        onClick={(e) => {
                          e.stopPropagation();
                          onTogglePrivate(pin);
                        }}
                      >
                        {pin.is_private ? <Unlock size={13} /> : <Lock size={13} />}
                      </button>
                      <button
                        className="overlay-btn"
                        title="Always-on-top floating window"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPopOutPin(pin);
                        }}
                      >
                        <PictureInPicture2 size={13} />
                      </button>
                      <button
                        className="overlay-btn"
                        title="Copy image to clipboard"
                        onClick={(e) => {
                          e.stopPropagation();
                          onCopyPin(pin);
                        }}
                      >
                        <Copy size={13} />
                      </button>
                      <button
                        className="overlay-btn"
                        title="Delete pin"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeletePin(pin);
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="pin-footer">
                  <div className="pin-title" title={pin.title}>
                    {pin.title}
                  </div>
                  {pin.dominant_colors.length > 0 && (
                    <div className="pin-swatches">
                      {pin.dominant_colors.slice(0, 5).map((hex) => (
                        <span
                          key={hex}
                          className="pin-swatch-dot"
                          style={{ backgroundColor: hex }}
                          title={hex}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
};
