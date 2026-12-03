use std::fs;
use std::path::{Path, PathBuf};

/// Manages portable directories (`pinblr_data/media`, `pinblr_data/thumbs`, `pinblr_data/pinblr.db`)
/// relative to the executable in release mode, or the working directory in debug/dev mode.
#[derive(Clone, Debug)]
pub struct PortableStorage {
    pub data_dir: PathBuf,
    pub media_dir: PathBuf,
    pub thumbs_dir: PathBuf,
    pub db_path: PathBuf,
}

impl PortableStorage {
    /// Resolve the portable data directory and ensure subdirectories exist.
    pub fn init() -> Result<Self, String> {
        let base_dir = Self::resolve_base_dir()?;
        Self::init_at(base_dir.join("pinblr_data"))
    }

    /// Initialize storage at an explicit `pinblr_data` directory (used by tests as well).
    pub fn init_at(data_dir: PathBuf) -> Result<Self, String> {
        let media_dir = data_dir.join("media");
        let thumbs_dir = data_dir.join("thumbs");
        let db_path = data_dir.join("pinblr.db");

        fs::create_dir_all(&data_dir)
            .map_err(|e| format!("Failed to create data directory: {e}"))?;
        fs::create_dir_all(&media_dir)
            .map_err(|e| format!("Failed to create media directory: {e}"))?;
        fs::create_dir_all(&thumbs_dir)
            .map_err(|e| format!("Failed to create thumbs directory: {e}"))?;

        Ok(Self {
            data_dir,
            media_dir,
            thumbs_dir,
            db_path,
        })
    }

    fn resolve_base_dir() -> Result<PathBuf, String> {
        if !cfg!(debug_assertions) {
            if let Ok(exe) = std::env::current_exe() {
                if let Some(parent) = exe.parent() {
                    return Ok(parent.to_path_buf());
                }
            }
        }
        std::env::current_dir().map_err(|e| format!("Failed to resolve working dir: {e}"))
    }

    /// Resolve a stored relative path (e.g. `media/abc.png`) into an absolute path inside `pinblr_data/`.
    /// Rejects path traversal attempts.
    pub fn resolve_relative(&self, rel: &str) -> Result<PathBuf, String> {
        let trimmed = rel.trim_start_matches(['/', '\\']);
        if trimmed.is_empty() || trimmed.contains("..") {
            return Err("Invalid relative media path".to_string());
        }
        let clean = trimmed.replace('\\', "/");
        let candidate = self.data_dir.join(&clean);
        Ok(candidate)
    }

    /// Convert an absolute path inside `data_dir` to a forward-slash relative path for SQLite.
    pub fn to_relative(&self, abs: &Path) -> Result<String, String> {
        let rel = abs
            .strip_prefix(&self.data_dir)
            .map_err(|_| "Path is outside pinblr_data".to_string())?;
        Ok(rel.to_string_lossy().replace('\\', "/"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_portable_storage_init_and_paths() {
        let temp = std::env::temp_dir().join(format!("pinblr_storage_test_{}", uuid::Uuid::new_v4()));
        let storage = PortableStorage::init_at(temp.join("pinblr_data")).unwrap();

        assert!(storage.data_dir.exists());
        assert!(storage.media_dir.exists());
        assert!(storage.thumbs_dir.exists());

        let abs = storage.resolve_relative("media/sample.png").unwrap();
        assert_eq!(storage.to_relative(&abs).unwrap(), "media/sample.png");
        assert!(storage.resolve_relative("../secret.txt").is_err());

        let _ = fs::remove_dir_all(&temp);
    }
}
