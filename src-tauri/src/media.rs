use crate::db::{Database, NewPinRecord, Pin};
use crate::storage::PortableStorage;
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use image::{imageops::FilterType, DynamicImage, GenericImageView, ImageFormat, RgbaImage};
use rusqlite::Connection;
use sha2::{Digest, Sha256};
use std::borrow::Cow;
use std::collections::HashMap;
use std::fs;
use std::io::{Cursor, Read};
use std::path::Path;
use uuid::Uuid;

pub fn classify_extension(ext: &str) -> Option<(&'static str, &'static str)> {
    match ext.to_lowercase().as_str() {
        "jpg" | "jpeg" => Some(("image", "image/jpeg")),
        "png" => Some(("image", "image/png")),
        "webp" => Some(("image", "image/webp")),
        "gif" => Some(("image", "image/gif")),
        "bmp" => Some(("image", "image/bmp")),
        "svg" => Some(("svg", "image/svg+xml")),
        "pdf" => Some(("pdf", "application/pdf")),
        "mp4" => Some(("video", "video/mp4")),
        "webm" => Some(("video", "video/webm")),
        "psd" => Some(("art", "image/vnd.adobe.photoshop")),
        "kra" => Some(("art", "application/x-krita")),
        "clip" => Some(("art", "application/x-clip-studio")),
        _ => None,
    }
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    hex::encode(hasher.finalize())
}

pub fn import_from_path(
    storage: &PortableStorage,
    db: &Database,
    src_path: &Path,
    board_id: Option<&str>,
    is_private: bool,
) -> Result<Pin, String> {
    let bytes = fs::read(src_path)
        .map_err(|e| format!("Failed to read file {}: {e}", src_path.display()))?;
    let filename = src_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("reference.png");

    import_from_bytes(storage, db, &bytes, filename, "", board_id, is_private)
}

pub fn import_from_bytes(
    storage: &PortableStorage,
    db: &Database,
    bytes: &[u8],
    filename: &str,
    source_url: &str,
    board_id: Option<&str>,
    is_private: bool,
) -> Result<Pin, String> {
    let ext = Path::new(filename)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("png")
        .to_lowercase();

    let (media_type, mime_type) = classify_extension(&ext)
        .ok_or_else(|| format!("Unsupported file format: .{ext}"))?;

    let sha256 = sha256_hex(bytes);

    // True content duplicate check: reuse existing pin & file, and link to board if requested
    if let Some(existing_id) = db.find_pin_by_sha256(&sha256)? {
        if let Some(bid) = board_id {
            db.assign_pin_to_board(&existing_id, bid)?;
        }
        return db
            .get_pin(&existing_id)?
            .ok_or_else(|| "Duplicate pin not found".to_string());
    }

    let id = Uuid::new_v4().to_string();
    let media_filename = format!("{id}.{ext}");
    let media_abs = storage.media_dir.join(&media_filename);
    fs::write(&media_abs, bytes)
        .map_err(|e| format!("Failed to copy media file: {e}"))?;
    let media_rel = storage.to_relative(&media_abs)?;

    let title = Path::new(filename)
        .file_stem()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or("Untitled Reference")
        .to_string();

    let mut thumb_rel = String::new();
    let mut width: i64 = 0;
    let mut height: i64 = 0;
    let mut dominant_colors: Vec<String> = Vec::new();

    match media_type {
        "image" => {
            if let Ok(img) = image::load_from_memory(bytes) {
                let (w, h) = img.dimensions();
                width = w as i64;
                height = h as i64;
                dominant_colors = extract_dominant_colors(&img, 5);
                if let Ok(rel) = generate_webp_thumb(storage, &id, &img) {
                    thumb_rel = rel;
                }
            }
        }
        "svg" => {
            thumb_rel = media_rel.clone();
        }
        "art" => {
            if let Ok(img) = extract_art_preview(&ext, bytes) {
                let (w, h) = img.dimensions();
                width = w as i64;
                height = h as i64;
                dominant_colors = extract_dominant_colors(&img, 5);
                if let Ok(rel) = generate_webp_thumb(storage, &id, &img) {
                    thumb_rel = rel;
                }
            }
        }
        // "pdf" and "video" thumbnails are rendered in the WebView and saved via save_pin_thumbnail
        _ => {}
    }

    let pin = db.insert_pin(NewPinRecord {
        id: id.clone(),
        title,
        notes: String::new(),
        source_url: source_url.to_string(),
        file_path: media_rel,
        thumb_path: thumb_rel,
        media_type: media_type.to_string(),
        mime_type: mime_type.to_string(),
        width,
        height,
        file_size: bytes.len() as i64,
        sha256,
        dominant_colors,
        page_date: None,
        is_private,
    })?;

    if let Some(bid) = board_id {
        db.assign_pin_to_board(&pin.id, bid)?;
        return db
            .get_pin(&pin.id)?
            .ok_or_else(|| "Pin not found after board assignment".to_string());
    }

    Ok(pin)
}

pub fn save_client_thumbnail(
    storage: &PortableStorage,
    db: &Database,
    pin_id: &str,
    base64_png: &str,
    width: i64,
    height: i64,
) -> Result<Pin, String> {
    let clean_b64 = base64_png
        .split(',')
        .last()
        .unwrap_or(base64_png)
        .trim();
    let png_bytes = B64
        .decode(clean_b64)
        .map_err(|e| format!("Invalid base64 thumbnail: {e}"))?;
    let img = image::load_from_memory(&png_bytes)
        .map_err(|e| format!("Invalid thumbnail image: {e}"))?;

    let colors = extract_dominant_colors(&img, 5);
    let thumb_rel = generate_webp_thumb(storage, pin_id, &img)?;
    let (w, h) = if width > 0 && height > 0 {
        (width, height)
    } else {
        let dims = img.dimensions();
        (dims.0 as i64, dims.1 as i64)
    };

    db.update_pin_thumbnail(pin_id, &thumb_rel, w, h, &colors)
}

fn generate_webp_thumb(
    storage: &PortableStorage,
    pin_id: &str,
    img: &DynamicImage,
) -> Result<String, String> {
    let (w, h) = img.dimensions();
    let resized = if w > 480 {
        let target_h = ((h as f64 / w as f64) * 480.0).round().max(1.0) as u32;
        img.resize_exact(480, target_h, FilterType::Triangle)
    } else {
        img.clone()
    };

    let thumb_abs = storage.thumbs_dir.join(format!("{pin_id}.webp"));
    resized
        .save_with_format(&thumb_abs, ImageFormat::WebP)
        .map_err(|e| format!("Failed to save WebP thumbnail: {e}"))?;
    storage.to_relative(&thumb_abs)
}

fn extract_art_preview(ext: &str, bytes: &[u8]) -> Result<DynamicImage, String> {
    match ext {
        "psd" => {
            let psd = psd::Psd::from_bytes(bytes)
                .map_err(|e| format!("Failed to parse PSD: {e:?}"))?;
            let w = psd.width();
            let h = psd.height();
            let rgba = psd.rgba();
            let buf = RgbaImage::from_raw(w, h, rgba)
                .ok_or_else(|| "Invalid PSD RGBA buffer".to_string())?;
            Ok(DynamicImage::ImageRgba8(buf))
        }
        "kra" => {
            let mut archive = zip::ZipArchive::new(Cursor::new(bytes))
                .map_err(|e| format!("Failed to open KRA archive: {e}"))?;
            for entry_name in ["mergedimage.png", "preview.png"] {
                if let Ok(mut file) = archive.by_name(entry_name) {
                    let mut buf = Vec::new();
                    if file.read_to_end(&mut buf).is_ok() {
                        if let Ok(img) = image::load_from_memory(&buf) {
                            return Ok(img);
                        }
                    }
                }
            }
            Err("No preview image found inside .kra archive".to_string())
        }
        "clip" => extract_clip_preview(bytes),
        _ => Err("Unsupported art format".to_string()),
    }
}

fn extract_clip_preview(bytes: &[u8]) -> Result<DynamicImage, String> {
    // .clip files embed an SQLite database starting at "SQLite format 3\0"
    const SQLITE_MAGIC: &[u8] = b"SQLite format 3\0";
    let offset = bytes
        .windows(SQLITE_MAGIC.len())
        .position(|w| w == SQLITE_MAGIC)
        .ok_or_else(|| "No SQLite payload found in .clip file".to_string())?;

    let tmp_path = std::env::temp_dir().join(format!("pinblr_clip_{}.sqlite", Uuid::new_v4()));
    fs::write(&tmp_path, &bytes[offset..])
        .map_err(|e| format!("Failed to stage .clip SQLite payload: {e}"))?;

    let result = (|| -> Result<DynamicImage, String> {
        let conn = Connection::open(&tmp_path).map_err(|e| e.to_string())?;
        let png_bytes: Vec<u8> = conn
            .query_row("SELECT ImageData FROM CanvasPreview LIMIT 1", [], |r| r.get(0))
            .map_err(|e| format!("Failed to query CanvasPreview: {e}"))?;
        image::load_from_memory(&png_bytes).map_err(|e| e.to_string())
    })();

    let _ = fs::remove_file(&tmp_path);
    result
}

/// Quantize pixels into coarse 24-level RGB buckets and return up to `count` distinct hex colors.
/// Prioritizes chromatic/saturated accents so sketches on white/grey paper surface their colors.
pub fn extract_dominant_colors(img: &DynamicImage, count: usize) -> Vec<String> {
    let small = img.resize(96, 96, FilterType::Nearest).to_rgba8();
    let mut buckets: HashMap<(u8, u8, u8), usize> = HashMap::new();
    let mut total_opaque: usize = 0;

    for px in small.pixels() {
        if px[3] < 128 {
            continue;
        }
        total_opaque += 1;
        // Quantize to step 24 to group nearby shades cleanly
        let r = (px[0] / 24) * 24 + 12;
        let g = (px[1] / 24) * 24 + 12;
        let b = (px[2] / 24) * 24 + 12;
        *buckets.entry((r.min(255), g.min(255), b.min(255))).or_insert(0) += 1;
    }

    let min_chromatic_pixels = (total_opaque / 400).max(2);
    let mut chromatic: Vec<((u8, u8, u8), f64)> = Vec::new();
    let mut neutral: Vec<((u8, u8, u8), usize)> = Vec::new();

    for (rgb, cnt) in buckets {
        let max_c = rgb.0.max(rgb.1).max(rgb.2);
        let min_c = rgb.0.min(rgb.1).min(rgb.2);
        let chroma = max_c - min_c;
        if chroma >= 28 && cnt >= min_chromatic_pixels {
            let score = (cnt as f64) * (1.0 + (chroma as f64 / 255.0) * 18.0);
            chromatic.push((rgb, score));
        } else {
            neutral.push((rgb, cnt));
        }
    }

    chromatic.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    neutral.sort_by(|a, b| b.1.cmp(&a.1));

    let is_distinct = |chosen: &[(u8, u8, u8)], rgb: (u8, u8, u8)| -> bool {
        !chosen.iter().any(|c| {
            let dr = c.0 as i32 - rgb.0 as i32;
            let dg = c.1 as i32 - rgb.1 as i32;
            let db = c.2 as i32 - rgb.2 as i32;
            (dr * dr + dg * dg + db * db) < (36 * 36)
        })
    };

    let mut chosen: Vec<(u8, u8, u8)> = Vec::new();
    let chromatic_cap = if neutral.is_empty() || count <= 1 {
        count
    } else {
        count - 1
    };

    for (rgb, _) in &chromatic {
        if chosen.len() >= chromatic_cap {
            break;
        }
        if is_distinct(&chosen, *rgb) {
            chosen.push(*rgb);
        }
    }

    for (rgb, _) in &neutral {
        if chosen.len() >= count {
            break;
        }
        if is_distinct(&chosen, *rgb) {
            chosen.push(*rgb);
        }
    }

    for (rgb, _) in &chromatic {
        if chosen.len() >= count {
            break;
        }
        if is_distinct(&chosen, *rgb) {
            chosen.push(*rgb);
        }
    }

    chosen
        .into_iter()
        .map(|(r, g, b)| format!("#{r:02x}{g:02x}{b:02x}"))
        .collect()
}

/// Re-run dominant color extraction on an existing pin's image or cached thumbnail.
pub fn reextract_pin_colors(
    storage: &PortableStorage,
    db: &Database,
    pin_id: &str,
) -> Result<Pin, String> {
    let pin = db
        .get_pin(pin_id)?
        .ok_or_else(|| "Pin not found".to_string())?;
    let target_rel = if pin.media_type == "image" {
        &pin.file_path
    } else if !pin.thumb_path.is_empty() && pin.media_type != "svg" {
        &pin.thumb_path
    } else {
        return Err("No raster image available to analyze for this file type".to_string());
    };

    let abs = storage.resolve_relative(target_rel)?;
    let img = image::open(&abs)
        .map_err(|e| format!("Failed to decode image for color extraction: {e}"))?;
    let colors = extract_dominant_colors(&img, 5);

    db.update_pin(crate::db::UpdatePinInput {
        id: pin_id.to_string(),
        title: None,
        notes: None,
        source_url: None,
        page_date: None,
        is_private: None,
        dominant_colors: Some(colors),
    })
}

/// Copy a pin's full image (or extracted thumbnail for art/pdf/video) to the OS clipboard.
pub fn copy_pin_image_to_clipboard(
    storage: &PortableStorage,
    pin: &Pin,
) -> Result<(), String> {
    let target_rel = if pin.media_type == "image" {
        &pin.file_path
    } else if !pin.thumb_path.is_empty() && pin.media_type != "svg" {
        &pin.thumb_path
    } else {
        return Err("No raster image available to copy for this file type".to_string());
    };

    let abs = storage.resolve_relative(target_rel)?;
    let img = image::open(&abs)
        .map_err(|e| format!("Failed to decode image for clipboard: {e}"))?
        .to_rgba8();
    let (w, h) = img.dimensions();

    let mut clipboard = arboard::Clipboard::new()
        .map_err(|e| format!("Failed to access clipboard: {e}"))?;
    clipboard
        .set_image(arboard::ImageData {
            width: w as usize,
            height: h as usize,
            bytes: Cow::Owned(img.into_raw()),
        })
        .map_err(|e| format!("Failed to copy image to clipboard: {e}"))?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_image_import_thumbnail_and_duplicate_reuse() {
        let temp = std::env::temp_dir().join(format!("pinblr_media_test_{}", Uuid::new_v4()));
        let storage = PortableStorage::init_at(temp.join("pinblr_data")).unwrap();
        let db = Database::open(&storage).unwrap();

        let board = db
            .create_board(crate::db::CreateBoardInput {
                name: "Colors".into(),
                description: None,
                parent_id: None,
                is_sketchbook: Some(false),
                is_private: Some(false),
            })
            .unwrap();

        // Build a synthetic 600x400 bright orange PNG in memory
        let img = RgbaImage::from_pixel(600, 400, image::Rgba([240, 110, 30, 255]));
        let mut png_bytes = Vec::new();
        DynamicImage::ImageRgba8(img)
            .write_to(&mut Cursor::new(&mut png_bytes), ImageFormat::Png)
            .unwrap();

        let pin1 =
            import_from_bytes(&storage, &db, &png_bytes, "sunset_a.png", "", None, false).unwrap();
        assert_eq!(pin1.width, 600);
        assert_eq!(pin1.height, 400);
        assert!(!pin1.thumb_path.is_empty());
        assert!(!pin1.dominant_colors.is_empty());
        assert!(storage.resolve_relative(&pin1.thumb_path).unwrap().exists());

        // Import same content under a different filename into a board -> should reuse pin1
        let pin2 = import_from_bytes(
            &storage,
            &db,
            &png_bytes,
            "renamed_copy.png",
            "",
            Some(&board.id),
            false,
        )
        .unwrap();
        assert_eq!(pin1.id, pin2.id);
        assert!(pin2.board_ids.contains(&board.id));

        let _ = fs::remove_dir_all(&temp);
    }

    #[test]
    fn test_extract_colors_finds_splash_of_color_on_white_paper() {
        // 200x200 white/grey paper with small yellow, blue, and pink crayon patches (~1% each)
        let mut img = RgbaImage::from_pixel(200, 200, image::Rgba([230, 230, 232, 255]));
        for y in 10..30 {
            for x in 10..30 {
                img.put_pixel(x, y, image::Rgba([235, 200, 25, 255])); // yellow
            }
            for x in 40..60 {
                img.put_pixel(x, y, image::Rgba([45, 95, 195, 255])); // blue
            }
            for x in 70..90 {
                img.put_pixel(x, y, image::Rgba([215, 55, 125, 255])); // pink
            }
        }
        for y in 120..160 {
            for x in 10..80 {
                img.put_pixel(x, y, image::Rgba([140, 140, 142, 255])); // grey shadow
            }
        }

        let colors = extract_dominant_colors(&DynamicImage::ImageRgba8(img), 5);
        assert_eq!(colors.len(), 5);
        // Must surface all 3 distinct chromatic hues instead of 5 monochrome greys
        let chromatic_count = colors
            .iter()
            .filter(|hex| {
                let c = hex.trim_start_matches('#');
                let r = u8::from_str_radix(&c[0..2], 16).unwrap();
                let g = u8::from_str_radix(&c[2..4], 16).unwrap();
                let b = u8::from_str_radix(&c[4..6], 16).unwrap();
                r.max(g).max(b) - r.min(g).min(b) >= 28
            })
            .count();
        assert!(chromatic_count >= 3, "Expected >=3 chromatic colors, got {colors:?}");
    }
}
