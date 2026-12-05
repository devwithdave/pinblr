pub mod commands;
pub mod db;
pub mod media;
pub mod storage;

use commands::AppState;
use db::Database;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use storage::PortableStorage;
use tauri::{http::Response, Manager};

fn guess_mime(path: &std::path::Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase()
        .as_str()
    {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        "pdf" => "application/pdf",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        _ => "application/octet-stream",
    }
}

fn serve_media_request(
    storage: &PortableStorage,
    request: &tauri::http::Request<Vec<u8>>,
) -> tauri::http::Response<Vec<u8>> {
    let raw_path = request.uri().path();
    let decoded = urlencoding::decode(raw_path)
        .map(|s| s.into_owned())
        .unwrap_or_else(|_| raw_path.to_string());
    let rel = decoded.trim_start_matches('/');

    let abs = match storage.resolve_relative(rel) {
        Ok(p) if p.is_file() => p,
        _ => {
            return Response::builder()
                .status(404)
                .body(b"Not found".to_vec())
                .unwrap();
        }
    };

    let mime = guess_mime(&abs);
    let mut file = match File::open(&abs) {
        Ok(f) => f,
        Err(_) => {
            return Response::builder()
                .status(500)
                .body(b"Failed to read file".to_vec())
                .unwrap();
        }
    };

    let file_len = file.metadata().map(|m| m.len()).unwrap_or(0);

    // Handle HTTP Range header for video seeking
    if let Some(range_val) = request
        .headers()
        .get("range")
        .and_then(|v| v.to_str().ok())
    {
        if let Some(spec) = range_val.strip_prefix("bytes=") {
            let parts: Vec<&str> = spec.split('-').collect();
            if parts.len() == 2 {
                let start = parts[0].parse::<u64>().unwrap_or(0);
                let end = parts[1]
                    .parse::<u64>()
                    .unwrap_or_else(|_| file_len.saturating_sub(1))
                    .min(file_len.saturating_sub(1));

                if start <= end && file_len > 0 {
                    let len = (end - start + 1) as usize;
                    let mut buf = vec![0u8; len];
                    if file.seek(SeekFrom::Start(start)).is_ok() && file.read_exact(&mut buf).is_ok() {
                        return Response::builder()
                            .status(206)
                            .header("Content-Type", mime)
                            .header("Accept-Ranges", "bytes")
                            .header("Content-Range", format!("bytes {start}-{end}/{file_len}"))
                            .header("Content-Length", len.to_string())
                            .header("Access-Control-Allow-Origin", "*")
                            .body(buf)
                            .unwrap();
                    }
                }
            }
        }
    }

    let mut data = Vec::with_capacity(file_len as usize);
    if file.read_to_end(&mut data).is_err() {
        return Response::builder()
            .status(500)
            .body(b"Failed to read file".to_vec())
            .unwrap();
    }

    Response::builder()
        .status(200)
        .header("Content-Type", mime)
        .header("Accept-Ranges", "bytes")
        .header("Content-Length", data.len().to_string())
        .header("Access-Control-Allow-Origin", "*")
        .body(data)
        .unwrap()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let storage = PortableStorage::init().expect("Failed to initialize portable storage");
    let db = Database::open(&storage).expect("Failed to open Pinblr SQLite database");

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .register_uri_scheme_protocol("pinblr-media", |ctx, request| {
            let state = ctx.app_handle().state::<AppState>();
            serve_media_request(&state.storage, &request)
        })
        .manage(AppState { storage, db })
        .invoke_handler(tauri::generate_handler![
            commands::list_boards,
            commands::create_board,
            commands::update_board,
            commands::delete_board,
            commands::list_pins,
            commands::get_pin,
            commands::import_files,
            commands::import_bytes,
            commands::save_pin_thumbnail,
            commands::update_pin,
            commands::delete_pin,
            commands::assign_pin_to_board,
            commands::remove_pin_from_board,
            commands::reorder_board_pins,
            commands::list_tags,
            commands::add_tag_to_pin,
            commands::remove_tag_from_pin,
            commands::copy_pin_to_clipboard,
            commands::open_reference_window,
            commands::reveal_in_explorer,
            commands::open_in_external_app,
            commands::get_storage_info,
            commands::reextract_pin_colors,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Pinblr");
}
