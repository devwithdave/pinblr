use crate::db::{
    Board, CreateBoardInput, Database, Pin, PinFilter, Tag, UpdateBoardInput, UpdatePinInput,
};
use crate::media;
use crate::storage::PortableStorage;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

pub struct AppState {
    pub storage: PortableStorage,
    pub db: Database,
}

#[tauri::command]
pub fn list_boards(state: State<'_, AppState>) -> Result<Vec<Board>, String> {
    state.db.list_boards()
}

#[tauri::command]
pub fn create_board(state: State<'_, AppState>, input: CreateBoardInput) -> Result<Board, String> {
    state.db.create_board(input)
}

#[tauri::command]
pub fn update_board(state: State<'_, AppState>, input: UpdateBoardInput) -> Result<Board, String> {
    state.db.update_board(input)
}

#[tauri::command]
pub fn delete_board(state: State<'_, AppState>, board_id: String) -> Result<(), String> {
    state.db.delete_board(&board_id)
}

#[tauri::command]
pub fn list_pins(state: State<'_, AppState>, filter: PinFilter) -> Result<Vec<Pin>, String> {
    state.db.list_pins(&filter)
}

#[tauri::command]
pub fn get_pin(state: State<'_, AppState>, pin_id: String) -> Result<Option<Pin>, String> {
    state.db.get_pin(&pin_id)
}

#[tauri::command]
pub fn import_files(
    state: State<'_, AppState>,
    paths: Vec<String>,
    board_id: Option<String>,
    is_private: Option<bool>,
) -> Result<Vec<Pin>, String> {
    let mut imported = Vec::new();
    let mut errors = Vec::new();
    let priv_flag = is_private.unwrap_or(false);

    for p in paths {
        let path = PathBuf::from(&p);
        match media::import_from_path(
            &state.storage,
            &state.db,
            &path,
            board_id.as_deref(),
            priv_flag,
        ) {
            Ok(pin) => imported.push(pin),
            Err(err) => errors.push(format!("{p}: {err}")),
        }
    }

    if imported.is_empty() && !errors.is_empty() {
        return Err(errors.join("; "));
    }
    Ok(imported)
}

#[tauri::command]
pub fn import_bytes(
    state: State<'_, AppState>,
    bytes: Vec<u8>,
    filename: String,
    source_url: Option<String>,
    board_id: Option<String>,
    is_private: Option<bool>,
) -> Result<Pin, String> {
    media::import_from_bytes(
        &state.storage,
        &state.db,
        &bytes,
        &filename,
        source_url.as_deref().unwrap_or(""),
        board_id.as_deref(),
        is_private.unwrap_or(false),
    )
}

#[tauri::command]
pub fn save_pin_thumbnail(
    state: State<'_, AppState>,
    pin_id: String,
    base64_png: String,
    width: i64,
    height: i64,
) -> Result<Pin, String> {
    media::save_client_thumbnail(&state.storage, &state.db, &pin_id, &base64_png, width, height)
}

#[tauri::command]
pub fn update_pin(state: State<'_, AppState>, input: UpdatePinInput) -> Result<Pin, String> {
    state.db.update_pin(input)
}

#[tauri::command]
pub fn delete_pin(state: State<'_, AppState>, pin_id: String) -> Result<(), String> {
    if let Some((file_path, thumb_path)) = state.db.delete_pin(&pin_id)? {
        if !file_path.is_empty() {
            if let Ok(abs) = state.storage.resolve_relative(&file_path) {
                let _ = fs::remove_file(abs);
            }
        }
        if !thumb_path.is_empty() && thumb_path != file_path {
            if let Ok(abs) = state.storage.resolve_relative(&thumb_path) {
                let _ = fs::remove_file(abs);
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub fn assign_pin_to_board(
    state: State<'_, AppState>,
    pin_id: String,
    board_id: String,
) -> Result<(), String> {
    state.db.assign_pin_to_board(&pin_id, &board_id)
}

#[tauri::command]
pub fn remove_pin_from_board(
    state: State<'_, AppState>,
    pin_id: String,
    board_id: String,
) -> Result<(), String> {
    state.db.remove_pin_from_board(&pin_id, &board_id)
}

#[tauri::command]
pub fn reorder_board_pins(
    state: State<'_, AppState>,
    board_id: String,
    pin_ids: Vec<String>,
) -> Result<(), String> {
    state.db.reorder_board_pins(&board_id, &pin_ids)
}

#[tauri::command]
pub fn list_tags(state: State<'_, AppState>) -> Result<Vec<Tag>, String> {
    state.db.list_tags()
}

#[tauri::command]
pub fn add_tag_to_pin(
    state: State<'_, AppState>,
    pin_id: String,
    tag_name: String,
) -> Result<Pin, String> {
    state.db.add_tag_to_pin(&pin_id, &tag_name)
}

#[tauri::command]
pub fn remove_tag_from_pin(
    state: State<'_, AppState>,
    pin_id: String,
    tag_id: String,
) -> Result<Pin, String> {
    state.db.remove_tag_from_pin(&pin_id, &tag_id)
}

#[tauri::command]
pub fn copy_pin_to_clipboard(state: State<'_, AppState>, pin_id: String) -> Result<(), String> {
    let pin = state
        .db
        .get_pin(&pin_id)?
        .ok_or_else(|| "Pin not found".to_string())?;
    media::copy_pin_image_to_clipboard(&state.storage, &pin)
}

#[tauri::command]
pub async fn open_reference_window(app: AppHandle, pin_id: String) -> Result<(), String> {
    let safe_id: String = pin_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    let label = format!("float-{safe_id}");

    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.set_focus();
        return Ok(());
    }

    let url = WebviewUrl::App("index.html".into());
    let init_script = format!(
        "window.__PINBLR_FLOAT_PIN_ID__ = {};",
        serde_json::to_string(&pin_id).unwrap_or_else(|_| "\"\"".to_string())
    );
    WebviewWindowBuilder::new(&app, &label, url)
        .title("Pinblr Reference")
        .inner_size(440.0, 560.0)
        .min_inner_size(220.0, 220.0)
        .always_on_top(true)
        .decorations(true)
        .resizable(true)
        .focused(true)
        .initialization_script(&init_script)
        .build()
        .map_err(|e| format!("Failed to open floating reference window: {e}"))?;

    Ok(())
}

#[tauri::command]
pub fn reveal_in_explorer(state: State<'_, AppState>, pin_id: String) -> Result<(), String> {
    let pin = state
        .db
        .get_pin(&pin_id)?
        .ok_or_else(|| "Pin not found".to_string())?;
    let abs = state.storage.resolve_relative(&pin.file_path)?;

    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(format!("/select,{}", abs.display()))
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {e}"))?;
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = abs;
    }

    Ok(())
}

#[tauri::command]
pub fn open_in_external_app(
    app: AppHandle,
    state: State<'_, AppState>,
    pin_id: String,
) -> Result<(), String> {
    let pin = state
        .db
        .get_pin(&pin_id)?
        .ok_or_else(|| "Pin not found".to_string())?;
    let abs = state.storage.resolve_relative(&pin.file_path)?;
    app.opener()
        .open_path(abs.to_string_lossy().to_string(), None::<&str>)
        .map_err(|e| format!("Failed to open file in external app: {e}"))
}

#[tauri::command]
pub fn get_storage_info(state: State<'_, AppState>) -> Result<String, String> {
    Ok(state.storage.data_dir.to_string_lossy().to_string())
}

#[tauri::command]
pub fn reextract_pin_colors(state: State<'_, AppState>, pin_id: String) -> Result<Pin, String> {
    media::reextract_pin_colors(&state.storage, &state.db, &pin_id)
}
