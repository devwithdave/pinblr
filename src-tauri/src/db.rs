use crate::storage::PortableStorage;
use chrono::Utc;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use uuid::Uuid;

pub struct Database {
    pub conn: Mutex<Connection>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Board {
    pub id: String,
    pub name: String,
    pub description: String,
    pub parent_id: Option<String>,
    pub is_sketchbook: bool,
    pub is_private: bool,
    pub cover_pin_id: Option<String>,
    pub sort_order: i64,
    pub created_at: String,
    pub updated_at: String,
    pub pin_count: i64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Tag {
    pub id: String,
    pub name: String,
    pub color: String,
    pub pin_count: i64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Pin {
    pub id: String,
    pub title: String,
    pub notes: String,
    pub source_url: String,
    pub file_path: String,
    pub thumb_path: String,
    pub media_type: String,
    pub mime_type: String,
    pub width: i64,
    pub height: i64,
    pub file_size: i64,
    pub sha256: String,
    pub dominant_colors: Vec<String>,
    pub page_date: Option<String>,
    pub is_private: bool,
    pub created_at: String,
    pub updated_at: String,
    pub tags: Vec<Tag>,
    pub board_ids: Vec<String>,
    pub position: Option<i64>,
}

#[derive(Clone, Debug, Default, Deserialize)]
pub struct PinFilter {
    pub query: Option<String>,
    pub board_id: Option<String>,
    pub include_child_boards: Option<bool>,
    pub unsorted: Option<bool>,
    pub sketchbooks_only: Option<bool>,
    pub private_only: Option<bool>,
    pub include_private: Option<bool>,
    pub tag_id: Option<String>,
    pub media_type: Option<String>,
    pub color_hex: Option<String>,
    pub color_tolerance: Option<f64>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct CreateBoardInput {
    pub name: String,
    pub description: Option<String>,
    pub parent_id: Option<String>,
    pub is_sketchbook: Option<bool>,
    pub is_private: Option<bool>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct UpdateBoardInput {
    pub id: String,
    pub name: Option<String>,
    pub description: Option<String>,
    pub parent_id: Option<Option<String>>,
    pub is_sketchbook: Option<bool>,
    pub is_private: Option<bool>,
    pub cover_pin_id: Option<Option<String>>,
    pub sort_order: Option<i64>,
}

#[derive(Clone, Debug, Deserialize)]
pub struct UpdatePinInput {
    pub id: String,
    pub title: Option<String>,
    pub notes: Option<String>,
    pub source_url: Option<String>,
    pub page_date: Option<Option<String>>,
    pub is_private: Option<bool>,
    pub dominant_colors: Option<Vec<String>>,
}

#[derive(Clone, Debug)]
pub struct NewPinRecord {
    pub id: String,
    pub title: String,
    pub notes: String,
    pub source_url: String,
    pub file_path: String,
    pub thumb_path: String,
    pub media_type: String,
    pub mime_type: String,
    pub width: i64,
    pub height: i64,
    pub file_size: i64,
    pub sha256: String,
    pub dominant_colors: Vec<String>,
    pub page_date: Option<String>,
    pub is_private: bool,
}

impl Database {
    pub fn open(storage: &PortableStorage) -> Result<Self, String> {
        let conn = Connection::open(&storage.db_path)
            .map_err(|e| format!("Failed to open SQLite database: {e}"))?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA foreign_keys = ON;",
        )
        .map_err(|e| format!("Failed to configure SQLite PRAGMA: {e}"))?;

        let db = Self {
            conn: Mutex::new(conn),
        };
        db.migrate()?;
        Ok(db)
    }

    fn migrate(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS boards (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                parent_id TEXT REFERENCES boards(id) ON DELETE SET NULL,
                is_sketchbook INTEGER NOT NULL DEFAULT 0,
                is_private INTEGER NOT NULL DEFAULT 0,
                cover_pin_id TEXT,
                sort_order INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS pins (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                notes TEXT NOT NULL DEFAULT '',
                source_url TEXT NOT NULL DEFAULT '',
                file_path TEXT NOT NULL,
                thumb_path TEXT NOT NULL DEFAULT '',
                media_type TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                width INTEGER NOT NULL DEFAULT 0,
                height INTEGER NOT NULL DEFAULT 0,
                file_size INTEGER NOT NULL DEFAULT 0,
                sha256 TEXT NOT NULL,
                dominant_colors TEXT NOT NULL DEFAULT '[]',
                page_date TEXT,
                is_private INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_pins_sha256 ON pins(sha256);
            CREATE INDEX IF NOT EXISTS idx_pins_media_type ON pins(media_type);

            CREATE TABLE IF NOT EXISTS board_pins (
                board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
                pin_id TEXT NOT NULL REFERENCES pins(id) ON DELETE CASCADE,
                position INTEGER NOT NULL DEFAULT 0,
                added_at TEXT NOT NULL,
                PRIMARY KEY (board_id, pin_id)
            );

            CREATE TABLE IF NOT EXISTS tags (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL UNIQUE,
                color TEXT NOT NULL DEFAULT '#6366f1'
            );

            CREATE TABLE IF NOT EXISTS pin_tags (
                pin_id TEXT NOT NULL REFERENCES pins(id) ON DELETE CASCADE,
                tag_id TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
                PRIMARY KEY (pin_id, tag_id)
            );",
        )
        .map_err(|e| format!("Failed to run migrations: {e}"))?;

        Self::ensure_column(&conn, "boards", "is_private", "INTEGER NOT NULL DEFAULT 0")?;
        Self::ensure_column(&conn, "pins", "is_private", "INTEGER NOT NULL DEFAULT 0")?;
        Ok(())
    }

    fn ensure_column(
        conn: &Connection,
        table: &str,
        column: &str,
        definition: &str,
    ) -> Result<(), String> {
        let mut stmt = conn
            .prepare(&format!("PRAGMA table_info({table})"))
            .map_err(|e| e.to_string())?;
        let cols: Vec<String> = stmt
            .query_map([], |r| r.get(1))
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        if !cols.iter().any(|c| c == column) {
            conn.execute(
                &format!("ALTER TABLE {table} ADD COLUMN {column} {definition}"),
                [],
            )
            .map_err(|e| format!("Failed to add column {table}.{column}: {e}"))?;
        }
        Ok(())
    }

    fn now_iso() -> String {
        Utc::now().to_rfc3339()
    }

    pub fn list_boards(&self) -> Result<Vec<Board>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT b.id, b.name, b.description, b.parent_id, b.is_sketchbook,
                        b.is_private, b.cover_pin_id, b.sort_order, b.created_at, b.updated_at,
                        CASE
                          WHEN b.is_private = 1 THEN (
                            SELECT COUNT(*) FROM board_pins bp WHERE bp.board_id = b.id
                          )
                          ELSE (
                            SELECT COUNT(*)
                            FROM board_pins bp
                            JOIN pins p ON p.id = bp.pin_id
                            WHERE bp.board_id = b.id AND p.is_private = 0
                          )
                        END AS pin_count
                 FROM boards b
                 ORDER BY b.sort_order ASC, b.created_at ASC",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map([], |row| {
                Ok(Board {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    description: row.get(2)?,
                    parent_id: row.get(3)?,
                    is_sketchbook: row.get::<_, i64>(4)? != 0,
                    is_private: row.get::<_, i64>(5)? != 0,
                    cover_pin_id: row.get(6)?,
                    sort_order: row.get(7)?,
                    created_at: row.get(8)?,
                    updated_at: row.get(9)?,
                    pin_count: row.get(10)?,
                })
            })
            .map_err(|e| e.to_string())?;

        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn create_board(&self, input: CreateBoardInput) -> Result<Board, String> {
        let name = input.name.trim().to_string();
        if name.is_empty() {
            return Err("Board name cannot be empty".to_string());
        }
        let id = Uuid::new_v4().to_string();
        let now = Self::now_iso();
        let conn = self.conn.lock().map_err(|e| e.to_string())?;

        let next_order: i64 = conn
            .query_row("SELECT COALESCE(MAX(sort_order), -1) + 1 FROM boards", [], |r| r.get(0))
            .unwrap_or(0);

        conn.execute(
            "INSERT INTO boards (id, name, description, parent_id, is_sketchbook, is_private, sort_order, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![
                id,
                name,
                input.description.unwrap_or_default(),
                input.parent_id,
                if input.is_sketchbook.unwrap_or(false) { 1 } else { 0 },
                if input.is_private.unwrap_or(false) { 1 } else { 0 },
                next_order,
                now,
                now
            ],
        )
        .map_err(|e| format!("Failed to create board: {e}"))?;

        drop(conn);
        self.list_boards()?
            .into_iter()
            .find(|b| b.id == id)
            .ok_or_else(|| "Board created but not found".to_string())
    }

    pub fn update_board(&self, input: UpdateBoardInput) -> Result<Board, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let now = Self::now_iso();

        if let Some(ref name) = input.name {
            let trimmed = name.trim();
            if trimmed.is_empty() {
                return Err("Board name cannot be empty".to_string());
            }
            conn.execute(
                "UPDATE boards SET name = ?1, updated_at = ?2 WHERE id = ?3",
                params![trimmed, now, input.id],
            )
            .map_err(|e| e.to_string())?;
        }
        if let Some(ref desc) = input.description {
            conn.execute(
                "UPDATE boards SET description = ?1, updated_at = ?2 WHERE id = ?3",
                params![desc, now, input.id],
            )
            .map_err(|e| e.to_string())?;
        }
        if let Some(ref parent_opt) = input.parent_id {
            if parent_opt.as_deref() == Some(&input.id) {
                return Err("A board cannot be its own parent".to_string());
            }
            conn.execute(
                "UPDATE boards SET parent_id = ?1, updated_at = ?2 WHERE id = ?3",
                params![parent_opt, now, input.id],
            )
            .map_err(|e| e.to_string())?;
        }
        if let Some(is_sketchbook) = input.is_sketchbook {
            conn.execute(
                "UPDATE boards SET is_sketchbook = ?1, updated_at = ?2 WHERE id = ?3",
                params![if is_sketchbook { 1 } else { 0 }, now, input.id],
            )
            .map_err(|e| e.to_string())?;
        }
        if let Some(is_private) = input.is_private {
            conn.execute(
                "UPDATE boards SET is_private = ?1, updated_at = ?2 WHERE id = ?3",
                params![if is_private { 1 } else { 0 }, now, input.id],
            )
            .map_err(|e| e.to_string())?;
        }
        if let Some(ref cover_opt) = input.cover_pin_id {
            conn.execute(
                "UPDATE boards SET cover_pin_id = ?1, updated_at = ?2 WHERE id = ?3",
                params![cover_opt, now, input.id],
            )
            .map_err(|e| e.to_string())?;
        }
        if let Some(sort_order) = input.sort_order {
            conn.execute(
                "UPDATE boards SET sort_order = ?1, updated_at = ?2 WHERE id = ?3",
                params![sort_order, now, input.id],
            )
            .map_err(|e| e.to_string())?;
        }

        drop(conn);
        self.list_boards()?
            .into_iter()
            .find(|b| b.id == input.id)
            .ok_or_else(|| "Board not found".to_string())
    }

    pub fn delete_board(&self, board_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM boards WHERE id = ?1", params![board_id])
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn find_pin_by_sha256(&self, sha256: &str) -> Result<Option<String>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.query_row(
            "SELECT id FROM pins WHERE sha256 = ?1 LIMIT 1",
            params![sha256],
            |r| r.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())
    }

    pub fn insert_pin(&self, record: NewPinRecord) -> Result<Pin, String> {
        let now = Self::now_iso();
        let colors_json =
            serde_json::to_string(&record.dominant_colors).unwrap_or_else(|_| "[]".to_string());
        let conn = self.conn.lock().map_err(|e| e.to_string())?;

        conn.execute(
            "INSERT INTO pins (
                id, title, notes, source_url, file_path, thumb_path, media_type,
                mime_type, width, height, file_size, sha256, dominant_colors,
                page_date, is_private, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)",
            params![
                record.id,
                record.title,
                record.notes,
                record.source_url,
                record.file_path,
                record.thumb_path,
                record.media_type,
                record.mime_type,
                record.width,
                record.height,
                record.file_size,
                record.sha256,
                colors_json,
                record.page_date,
                if record.is_private { 1 } else { 0 },
                now,
                now,
            ],
        )
        .map_err(|e| format!("Failed to insert pin: {e}"))?;

        drop(conn);
        self.get_pin(&record.id)?
            .ok_or_else(|| "Inserted pin not found".to_string())
    }

    pub fn update_pin_thumbnail(
        &self,
        pin_id: &str,
        thumb_path: &str,
        width: i64,
        height: i64,
        dominant_colors: &[String],
    ) -> Result<Pin, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let colors_json =
            serde_json::to_string(dominant_colors).unwrap_or_else(|_| "[]".to_string());
        let now = Self::now_iso();

        conn.execute(
            "UPDATE pins
             SET thumb_path = ?1,
                 width = CASE WHEN ?2 > 0 THEN ?2 ELSE width END,
                 height = CASE WHEN ?3 > 0 THEN ?3 ELSE height END,
                 dominant_colors = ?4,
                 updated_at = ?5
             WHERE id = ?6",
            params![thumb_path, width, height, colors_json, now, pin_id],
        )
        .map_err(|e| e.to_string())?;

        drop(conn);
        self.get_pin(pin_id)?
            .ok_or_else(|| "Pin not found".to_string())
    }

    pub fn update_pin(&self, input: UpdatePinInput) -> Result<Pin, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let now = Self::now_iso();

        if let Some(ref title) = input.title {
            conn.execute(
                "UPDATE pins SET title = ?1, updated_at = ?2 WHERE id = ?3",
                params![title, now, input.id],
            )
            .map_err(|e| e.to_string())?;
        }
        if let Some(ref notes) = input.notes {
            conn.execute(
                "UPDATE pins SET notes = ?1, updated_at = ?2 WHERE id = ?3",
                params![notes, now, input.id],
            )
            .map_err(|e| e.to_string())?;
        }
        if let Some(ref source_url) = input.source_url {
            conn.execute(
                "UPDATE pins SET source_url = ?1, updated_at = ?2 WHERE id = ?3",
                params![source_url, now, input.id],
            )
            .map_err(|e| e.to_string())?;
        }
        if let Some(ref page_date_opt) = input.page_date {
            conn.execute(
                "UPDATE pins SET page_date = ?1, updated_at = ?2 WHERE id = ?3",
                params![page_date_opt, now, input.id],
            )
            .map_err(|e| e.to_string())?;
        }
        if let Some(is_private) = input.is_private {
            conn.execute(
                "UPDATE pins SET is_private = ?1, updated_at = ?2 WHERE id = ?3",
                params![if is_private { 1 } else { 0 }, now, input.id],
            )
            .map_err(|e| e.to_string())?;
        }
        if let Some(ref colors) = input.dominant_colors {
            let colors_json =
                serde_json::to_string(colors).unwrap_or_else(|_| "[]".to_string());
            conn.execute(
                "UPDATE pins SET dominant_colors = ?1, updated_at = ?2 WHERE id = ?3",
                params![colors_json, now, input.id],
            )
            .map_err(|e| e.to_string())?;
        }

        drop(conn);
        self.get_pin(&input.id)?
            .ok_or_else(|| "Pin not found".to_string())
    }

    pub fn delete_pin(&self, pin_id: &str) -> Result<Option<(String, String)>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let paths: Option<(String, String)> = conn
            .query_row(
                "SELECT file_path, thumb_path FROM pins WHERE id = ?1",
                params![pin_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;

        conn.execute("DELETE FROM pins WHERE id = ?1", params![pin_id])
            .map_err(|e| e.to_string())?;
        Ok(paths)
    }

    pub fn assign_pin_to_board(&self, pin_id: &str, board_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let now = Self::now_iso();
        let next_pos: i64 = conn
            .query_row(
                "SELECT COALESCE(MAX(position), -1) + 1 FROM board_pins WHERE board_id = ?1",
                params![board_id],
                |r| r.get(0),
            )
            .unwrap_or(0);

        conn.execute(
            "INSERT OR IGNORE INTO board_pins (board_id, pin_id, position, added_at)
             VALUES (?1, ?2, ?3, ?4)",
            params![board_id, pin_id, next_pos, now],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn remove_pin_from_board(&self, pin_id: &str, board_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "DELETE FROM board_pins WHERE board_id = ?1 AND pin_id = ?2",
            params![board_id, pin_id],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn reorder_board_pins(&self, board_id: &str, pin_ids: &[String]) -> Result<(), String> {
        let mut conn = self.conn.lock().map_err(|e| e.to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        for (idx, pin_id) in pin_ids.iter().enumerate() {
            tx.execute(
                "UPDATE board_pins SET position = ?1 WHERE board_id = ?2 AND pin_id = ?3",
                params![idx as i64, board_id, pin_id],
            )
            .map_err(|e| e.to_string())?;
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn list_tags(&self) -> Result<Vec<Tag>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT t.id, t.name, t.color,
                        (SELECT COUNT(*) FROM pin_tags pt WHERE pt.tag_id = t.id) AS pin_count
                 FROM tags t
                 ORDER BY t.name COLLATE NOCASE ASC",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map([], |r| {
                Ok(Tag {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    color: r.get(2)?,
                    pin_count: r.get(3)?,
                })
            })
            .map_err(|e| e.to_string())?;

        rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
    }

    pub fn add_tag_to_pin(&self, pin_id: &str, tag_name: &str) -> Result<Pin, String> {
        let trimmed = tag_name.trim();
        if trimmed.is_empty() {
            return Err("Tag name cannot be empty".to_string());
        }
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let existing_id: Option<String> = conn
            .query_row(
                "SELECT id FROM tags WHERE LOWER(name) = LOWER(?1) LIMIT 1",
                params![trimmed],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;

        let tag_id = match existing_id {
            Some(id) => id,
            None => {
                let id = Uuid::new_v4().to_string();
                conn.execute(
                    "INSERT INTO tags (id, name, color) VALUES (?1, ?2, ?3)",
                    params![id, trimmed, "#6366f1"],
                )
                .map_err(|e| e.to_string())?;
                id
            }
        };

        conn.execute(
            "INSERT OR IGNORE INTO pin_tags (pin_id, tag_id) VALUES (?1, ?2)",
            params![pin_id, tag_id],
        )
        .map_err(|e| e.to_string())?;

        drop(conn);
        self.get_pin(pin_id)?
            .ok_or_else(|| "Pin not found".to_string())
    }

    pub fn remove_tag_from_pin(&self, pin_id: &str, tag_id: &str) -> Result<Pin, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "DELETE FROM pin_tags WHERE pin_id = ?1 AND tag_id = ?2",
            params![pin_id, tag_id],
        )
        .map_err(|e| e.to_string())?;

        // Clean up unused tags automatically
        conn.execute(
            "DELETE FROM tags WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM pin_tags WHERE tag_id = ?1)",
            params![tag_id],
        )
        .map_err(|e| e.to_string())?;

        drop(conn);
        self.get_pin(pin_id)?
            .ok_or_else(|| "Pin not found".to_string())
    }

    pub fn get_pin(&self, pin_id: &str) -> Result<Option<Pin>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, title, notes, source_url, file_path, thumb_path, media_type,
                        mime_type, width, height, file_size, sha256, dominant_colors,
                        page_date, is_private, created_at, updated_at
                 FROM pins WHERE id = ?1",
            )
            .map_err(|e| e.to_string())?;

        let pin_opt = stmt
            .query_row(params![pin_id], |r| {
                let colors_str: String = r.get(12)?;
                let dominant_colors: Vec<String> =
                    serde_json::from_str(&colors_str).unwrap_or_default();
                Ok(Pin {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    notes: r.get(2)?,
                    source_url: r.get(3)?,
                    file_path: r.get(4)?,
                    thumb_path: r.get(5)?,
                    media_type: r.get(6)?,
                    mime_type: r.get(7)?,
                    width: r.get(8)?,
                    height: r.get(9)?,
                    file_size: r.get(10)?,
                    sha256: r.get(11)?,
                    dominant_colors,
                    page_date: r.get(13)?,
                    is_private: r.get::<_, i64>(14)? != 0,
                    created_at: r.get(15)?,
                    updated_at: r.get(16)?,
                    tags: Vec::new(),
                    board_ids: Vec::new(),
                    position: None,
                })
            })
            .optional()
            .map_err(|e| e.to_string())?;

        drop(stmt);
        match pin_opt {
            Some(mut pin) => {
                let mut pins = vec![pin];
                Self::hydrate_relations(&conn, &mut pins, None)?;
                pin = pins.remove(0);
                Ok(Some(pin))
            }
            None => Ok(None),
        }
    }

    pub fn list_pins(&self, filter: &PinFilter) -> Result<Vec<Pin>, String> {
        let all_boards = self.list_boards()?;
        let conn = self.conn.lock().map_err(|e| e.to_string())?;

        // Collect board IDs if filtering by board (optionally including nested descendants)
        let target_board_ids: Option<Vec<String>> = filter.board_id.as_ref().map(|bid| {
            if filter.include_child_boards.unwrap_or(true) {
                collect_descendant_boards(bid, &all_boards)
            } else {
                vec![bid.clone()]
            }
        });

        let mut stmt = conn
            .prepare(
                "SELECT id, title, notes, source_url, file_path, thumb_path, media_type,
                        mime_type, width, height, file_size, sha256, dominant_colors,
                        page_date, is_private, created_at, updated_at
                 FROM pins
                 ORDER BY created_at DESC",
            )
            .map_err(|e| e.to_string())?;

        let mut pins = stmt
            .query_map([], |r| {
                let colors_str: String = r.get(12)?;
                let dominant_colors: Vec<String> =
                    serde_json::from_str(&colors_str).unwrap_or_default();
                Ok(Pin {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    notes: r.get(2)?,
                    source_url: r.get(3)?,
                    file_path: r.get(4)?,
                    thumb_path: r.get(5)?,
                    media_type: r.get(6)?,
                    mime_type: r.get(7)?,
                    width: r.get(8)?,
                    height: r.get(9)?,
                    file_size: r.get(10)?,
                    sha256: r.get(11)?,
                    dominant_colors,
                    page_date: r.get(13)?,
                    is_private: r.get::<_, i64>(14)? != 0,
                    created_at: r.get(15)?,
                    updated_at: r.get(16)?,
                    tags: Vec::new(),
                    board_ids: Vec::new(),
                    position: None,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        drop(stmt);

        Self::hydrate_relations(&conn, &mut pins, filter.board_id.as_deref())?;

        let sketchbook_board_ids: HashSet<String> = all_boards
            .iter()
            .filter(|b| b.is_sketchbook)
            .map(|b| b.id.clone())
            .collect();

        let private_board_ids: HashSet<String> = all_boards
            .iter()
            .filter(|b| b.is_private)
            .map(|b| b.id.clone())
            .collect();
        let viewing_private_board = filter
            .board_id
            .as_ref()
            .map(|bid| private_board_ids.contains(bid))
            .unwrap_or(false);

        let query_lower = filter
            .query
            .as_ref()
            .map(|q| q.trim().to_lowercase())
            .filter(|q| !q.is_empty());

        let target_rgb = filter
            .color_hex
            .as_deref()
            .and_then(parse_hex_rgb);
        let tolerance = filter.color_tolerance.unwrap_or(68.0);

        pins.retain(|pin| {
            let is_effectively_private =
                pin.is_private || pin.board_ids.iter().any(|b| private_board_ids.contains(b));

            if filter.private_only.unwrap_or(false) {
                if !is_effectively_private {
                    return false;
                }
            } else if !(filter.include_private.unwrap_or(false) || viewing_private_board) {
                if is_effectively_private {
                    return false;
                }
            }

            if let Some(ref board_ids) = target_board_ids {
                if !pin.board_ids.iter().any(|b| board_ids.contains(b)) {
                    return false;
                }
            }
            if filter.unsorted.unwrap_or(false) && !pin.board_ids.is_empty() {
                return false;
            }
            if filter.sketchbooks_only.unwrap_or(false)
                && !pin.board_ids.iter().any(|b| sketchbook_board_ids.contains(b))
            {
                return false;
            }
            if let Some(ref tid) = filter.tag_id {
                if !pin.tags.iter().any(|t| &t.id == tid) {
                    return false;
                }
            }
            if let Some(ref mt) = filter.media_type {
                if !mt.is_empty() && &pin.media_type != mt {
                    return false;
                }
            }
            if let Some(ref q) = query_lower {
                let in_title = pin.title.to_lowercase().contains(q);
                let in_notes = pin.notes.to_lowercase().contains(q);
                let in_url = pin.source_url.to_lowercase().contains(q);
                let in_tags = pin.tags.iter().any(|t| t.name.to_lowercase().contains(q));
                if !(in_title || in_notes || in_url || in_tags) {
                    return false;
                }
            }
            if let Some(target) = target_rgb {
                let matches_color = pin.dominant_colors.iter().any(|hex| {
                    parse_hex_rgb(hex)
                        .map(|c| rgb_distance(c, target) <= tolerance)
                        .unwrap_or(false)
                });
                if !matches_color {
                    return false;
                }
            }
            true
        });

        // If viewing a specific board directly, sort by board position ascending
        if filter.board_id.is_some() {
            pins.sort_by_key(|p| p.position.unwrap_or(i64::MAX));
        }

        Ok(pins)
    }

    fn hydrate_relations(
        conn: &Connection,
        pins: &mut [Pin],
        active_board_id: Option<&str>,
    ) -> Result<(), String> {
        if pins.is_empty() {
            return Ok(());
        }

        let mut tags_map: HashMap<String, Vec<Tag>> = HashMap::new();
        {
            let mut stmt = conn
                .prepare(
                    "SELECT pt.pin_id, t.id, t.name, t.color
                     FROM pin_tags pt
                     JOIN tags t ON t.id = pt.tag_id
                     ORDER BY t.name COLLATE NOCASE ASC",
                )
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        Tag {
                            id: r.get(1)?,
                            name: r.get(2)?,
                            color: r.get(3)?,
                            pin_count: 0,
                        },
                    ))
                })
                .map_err(|e| e.to_string())?;

            for row in rows {
                let (pin_id, tag) = row.map_err(|e| e.to_string())?;
                tags_map.entry(pin_id).or_default().push(tag);
            }
        }

        let mut boards_map: HashMap<String, Vec<(String, i64)>> = HashMap::new();
        {
            let mut stmt = conn
                .prepare("SELECT pin_id, board_id, position FROM board_pins")
                .map_err(|e| e.to_string())?;
            let rows = stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, i64>(2)?,
                    ))
                })
                .map_err(|e| e.to_string())?;

            for row in rows {
                let (pin_id, board_id, pos) = row.map_err(|e| e.to_string())?;
                boards_map.entry(pin_id).or_default().push((board_id, pos));
            }
        }

        for pin in pins.iter_mut() {
            if let Some(tags) = tags_map.remove(&pin.id) {
                pin.tags = tags;
            }
            if let Some(entries) = boards_map.remove(&pin.id) {
                if let Some(active_bid) = active_board_id {
                    pin.position = entries
                        .iter()
                        .find(|(bid, _)| bid == active_bid)
                        .map(|(_, pos)| *pos);
                }
                pin.board_ids = entries.into_iter().map(|(bid, _)| bid).collect();
            }
        }

        Ok(())
    }
}

fn collect_descendant_boards(root_id: &str, boards: &[Board]) -> Vec<String> {
    let mut result = vec![root_id.to_string()];
    let mut idx = 0;
    while idx < result.len() {
        let current = result[idx].clone();
        for b in boards {
            if b.parent_id.as_deref() == Some(current.as_str()) && !result.contains(&b.id) {
                result.push(b.id.clone());
            }
        }
        idx += 1;
    }
    result
}

pub fn parse_hex_rgb(hex: &str) -> Option<(f64, f64, f64)> {
    let clean = hex.trim().trim_start_matches('#');
    if clean.len() != 6 {
        return None;
    }
    let r = u8::from_str_radix(&clean[0..2], 16).ok()? as f64;
    let g = u8::from_str_radix(&clean[2..4], 16).ok()? as f64;
    let b = u8::from_str_radix(&clean[4..6], 16).ok()? as f64;
    Some((r, g, b))
}

pub fn rgb_distance(a: (f64, f64, f64), b: (f64, f64, f64)) -> f64 {
    let dr = a.0 - b.0;
    let dg = a.1 - b.1;
    let db = a.2 - b.2;
    (dr * dr + dg * dg + db * db).sqrt()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn test_db() -> (Database, std::path::PathBuf) {
        let temp = std::env::temp_dir().join(format!("pinblr_db_test_{}", Uuid::new_v4()));
        let storage = PortableStorage::init_at(temp.join("pinblr_data")).unwrap();
        let db = Database::open(&storage).unwrap();
        (db, temp)
    }

    #[test]
    fn test_board_nesting_pins_tags_and_color_filter() {
        let (db, temp) = test_db();

        let parent = db
            .create_board(CreateBoardInput {
                name: "Anatomy".into(),
                description: None,
                parent_id: None,
                is_sketchbook: Some(false),
                is_private: Some(false),
            })
            .unwrap();
        let child = db
            .create_board(CreateBoardInput {
                name: "Hands".into(),
                description: None,
                parent_id: Some(parent.id.clone()),
                is_sketchbook: Some(false),
                is_private: Some(false),
            })
            .unwrap();

        let pin = db
            .insert_pin(NewPinRecord {
                id: Uuid::new_v4().to_string(),
                title: "Hand Study 01".into(),
                notes: "Charcoal lighting".into(),
                source_url: "https://example.com".into(),
                file_path: "media/hand.png".into(),
                thumb_path: "thumbs/hand.webp".into(),
                media_type: "image".into(),
                mime_type: "image/png".into(),
                width: 800,
                height: 1000,
                file_size: 1024,
                sha256: "deadbeef1234".into(),
                dominant_colors: vec!["#cc3322".into(), "#1e1e1e".into()],
                page_date: Some("2026-12-01".into()),
                is_private: false,
            })
            .unwrap();

        db.assign_pin_to_board(&pin.id, &child.id).unwrap();
        db.add_tag_to_pin(&pin.id, "anatomy").unwrap();

        // Duplicate sha lookup
        assert_eq!(
            db.find_pin_by_sha256("deadbeef1234").unwrap().as_deref(),
            Some(pin.id.as_str())
        );

        // Parent board query includes child board pin
        let in_parent = db
            .list_pins(&PinFilter {
                board_id: Some(parent.id.clone()),
                include_child_boards: Some(true),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(in_parent.len(), 1);

        // Dominant color filter matches near red
        let red_match = db
            .list_pins(&PinFilter {
                color_hex: Some("#d03020".into()),
                color_tolerance: Some(40.0),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(red_match.len(), 1);

        // Dominant color filter excludes distant blue
        let blue_match = db
            .list_pins(&PinFilter {
                color_hex: Some("#1122ee".into()),
                color_tolerance: Some(40.0),
                ..Default::default()
            })
            .unwrap();
        assert!(blue_match.is_empty());

        let _ = std::fs::remove_dir_all(&temp);
    }

    #[test]
    fn test_private_pins_and_private_boards() {
        let (db, temp) = test_db();

        let pub_board = db
            .create_board(CreateBoardInput {
                name: "Public Board".into(),
                description: None,
                parent_id: None,
                is_sketchbook: Some(false),
                is_private: Some(false),
            })
            .unwrap();
        let priv_board = db
            .create_board(CreateBoardInput {
                name: "Secret Board".into(),
                description: None,
                parent_id: None,
                is_sketchbook: Some(false),
                is_private: Some(true),
            })
            .unwrap();

        let pub_pin = db
            .insert_pin(NewPinRecord {
                id: Uuid::new_v4().to_string(),
                title: "Public Pose".into(),
                notes: "".into(),
                source_url: "".into(),
                file_path: "media/pub.png".into(),
                thumb_path: "thumbs/pub.webp".into(),
                media_type: "image".into(),
                mime_type: "image/png".into(),
                width: 100,
                height: 100,
                file_size: 100,
                sha256: "sha_pub".into(),
                dominant_colors: vec![],
                page_date: None,
                is_private: false,
            })
            .unwrap();

        let priv_pin = db
            .insert_pin(NewPinRecord {
                id: Uuid::new_v4().to_string(),
                title: "Private Figure".into(),
                notes: "".into(),
                source_url: "".into(),
                file_path: "media/priv.png".into(),
                thumb_path: "thumbs/priv.webp".into(),
                media_type: "image".into(),
                mime_type: "image/png".into(),
                width: 100,
                height: 100,
                file_size: 100,
                sha256: "sha_priv".into(),
                dominant_colors: vec![],
                page_date: None,
                is_private: true,
            })
            .unwrap();

        let board_priv_pin = db
            .insert_pin(NewPinRecord {
                id: Uuid::new_v4().to_string(),
                title: "In Private Board".into(),
                notes: "".into(),
                source_url: "".into(),
                file_path: "media/bpriv.png".into(),
                thumb_path: "thumbs/bpriv.webp".into(),
                media_type: "image".into(),
                mime_type: "image/png".into(),
                width: 100,
                height: 100,
                file_size: 100,
                sha256: "sha_bpriv".into(),
                dominant_colors: vec![],
                page_date: None,
                is_private: false,
            })
            .unwrap();

        db.assign_pin_to_board(&pub_pin.id, &pub_board.id).unwrap();
        db.assign_pin_to_board(&priv_pin.id, &pub_board.id).unwrap();
        db.assign_pin_to_board(&board_priv_pin.id, &priv_board.id).unwrap();

        // Default library hides both private pin and pin inside private board
        let default_list = db.list_pins(&PinFilter::default()).unwrap();
        assert_eq!(default_list.len(), 1);
        assert_eq!(default_list[0].id, pub_pin.id);

        // Private view returns both the private pin and the pin inside a private board
        let private_list = db
            .list_pins(&PinFilter {
                private_only: Some(true),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(private_list.len(), 2);

        // Search with include_private returns matching private pins too
        let search_all = db
            .list_pins(&PinFilter {
                query: Some("Private".into()),
                include_private: Some(true),
                ..Default::default()
            })
            .unwrap();
        assert_eq!(search_all.len(), 2);

        // Public board pin_count excludes private pin
        let boards = db.list_boards().unwrap();
        let pb = boards.iter().find(|b| b.id == pub_board.id).unwrap();
        assert_eq!(pb.pin_count, 1);

        let _ = std::fs::remove_dir_all(&temp);
    }
}
