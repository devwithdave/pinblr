import { invoke } from "@tauri-apps/api/core";
import type { Board, Pin, PinFilter, Tag } from "./types";

/**
 * Resolve a relative path stored in SQLite (`media/...` or `thumbs/...`)
 * into a URL served by our custom `pinblr-media` Tauri protocol.
 * On Windows WebView2, custom schemes are mapped to `http://<scheme>.localhost/<path>`.
 */
export function mediaUrl(relPath: string): string {
  if (!relPath) return "";
  const clean = relPath.replace(/^\/+/, "");
  const isWindows = navigator.userAgent.toLowerCase().includes("windows");
  if (isWindows) {
    return `http://pinblr-media.localhost/${clean}`;
  }
  return `pinblr-media://localhost/${clean}`;
}

export const api = {
  listBoards: () => invoke<Board[]>("list_boards"),
  createBoard: (input: {
    name: string;
    description?: string;
    parent_id?: string | null;
    is_sketchbook?: boolean;
    is_private?: boolean;
  }) => invoke<Board>("create_board", { input }),
  updateBoard: (input: {
    id: string;
    name?: string;
    description?: string;
    parent_id?: string | null;
    is_sketchbook?: boolean;
    is_private?: boolean;
    cover_pin_id?: string | null;
    sort_order?: number;
  }) => invoke<Board>("update_board", { input }),
  deleteBoard: (boardId: string) => invoke<void>("delete_board", { boardId }),

  listPins: (filter: PinFilter) => invoke<Pin[]>("list_pins", { filter }),
  getPin: (pinId: string) => invoke<Pin | null>("get_pin", { pinId }),
  importFiles: (paths: string[], boardId?: string | null, isPrivate?: boolean) =>
    invoke<Pin[]>("import_files", {
      paths,
      boardId: boardId ?? null,
      isPrivate: isPrivate ?? false,
    }),
  importBytes: (
    bytes: number[],
    filename: string,
    sourceUrl?: string,
    boardId?: string | null,
    isPrivate?: boolean
  ) =>
    invoke<Pin>("import_bytes", {
      bytes,
      filename,
      sourceUrl: sourceUrl ?? null,
      boardId: boardId ?? null,
      isPrivate: isPrivate ?? false,
    }),
  savePinThumbnail: (
    pinId: string,
    base64Png: string,
    width: number,
    height: number
  ) =>
    invoke<Pin>("save_pin_thumbnail", {
      pinId,
      base64Png,
      width,
      height,
    }),
  updatePin: (input: {
    id: string;
    title?: string;
    notes?: string;
    source_url?: string;
    page_date?: string | null;
    is_private?: boolean;
    dominant_colors?: string[];
  }) => invoke<Pin>("update_pin", { input }),
  reextractPinColors: (pinId: string) =>
    invoke<Pin>("reextract_pin_colors", { pinId }),
  deletePin: (pinId: string) => invoke<void>("delete_pin", { pinId }),

  assignPinToBoard: (pinId: string, boardId: string) =>
    invoke<void>("assign_pin_to_board", { pinId, boardId }),
  removePinFromBoard: (pinId: string, boardId: string) =>
    invoke<void>("remove_pin_from_board", { pinId, boardId }),
  reorderBoardPins: (boardId: string, pinIds: string[]) =>
    invoke<void>("reorder_board_pins", { boardId, pinIds }),

  listTags: () => invoke<Tag[]>("list_tags"),
  addTagToPin: (pinId: string, tagName: string) =>
    invoke<Pin>("add_tag_to_pin", { pinId, tagName }),
  removeTagFromPin: (pinId: string, tagId: string) =>
    invoke<Pin>("remove_tag_from_pin", { pinId, tagId }),

  copyPinToClipboard: (pinId: string) =>
    invoke<void>("copy_pin_to_clipboard", { pinId }),
  openReferenceWindow: (pinId: string) =>
    invoke<void>("open_reference_window", { pinId }),
  revealInExplorer: (pinId: string) =>
    invoke<void>("reveal_in_explorer", { pinId }),
  openInExternalApp: (pinId: string) =>
    invoke<void>("open_in_external_app", { pinId }),
  getStorageInfo: () => invoke<string>("get_storage_info"),
};
