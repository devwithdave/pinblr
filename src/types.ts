export type MediaType = "image" | "svg" | "pdf" | "video" | "art";

export interface Board {
  id: string;
  name: string;
  description: string;
  parent_id: string | null;
  is_sketchbook: boolean;
  is_private: boolean;
  cover_pin_id: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
  pin_count: number;
}

export interface Tag {
  id: string;
  name: string;
  color: string;
  pin_count: number;
}

export interface Pin {
  id: string;
  title: string;
  notes: string;
  source_url: string;
  file_path: string;
  thumb_path: string;
  media_type: MediaType;
  mime_type: string;
  width: number;
  height: number;
  file_size: number;
  sha256: string;
  dominant_colors: string[];
  page_date: string | null;
  is_private: boolean;
  created_at: string;
  updated_at: string;
  tags: Tag[];
  board_ids: string[];
  position: number | null;
}

export interface PinFilter {
  query?: string;
  board_id?: string | null;
  include_child_boards?: boolean;
  unsorted?: boolean;
  sketchbooks_only?: boolean;
  private_only?: boolean;
  include_private?: boolean;
  tag_id?: string | null;
  media_type?: string | null;
  color_hex?: string | null;
  color_tolerance?: number;
}

export type QuickView = "all" | "unsorted" | "sketchbooks" | "private";
