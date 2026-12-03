// SPDX-License-Identifier: Apache-2.0
//! Package folders in the desktop app (docs/spec/gladdoc.md, Folder form): the folder
//! dialog, which grants the folder it returns, and the listing, folder making and removal
//! a package save needs, and a granted file's size and a range of its bytes (so a large file is
//! checked before it is read whole). Reading and writing whole files go through `read_file`
//! and `write_file`; every command here is confined to granted paths as they are.
use serde::Serialize;
use tauri::ipc::Response;
use tauri::State;

use crate::Grants;

#[derive(Serialize)]
pub struct Entry {
    name: String,
    kind: &'static str,
    /// in bytes; 0 for a folder
    size: u64,
}

/// The folder dialog runs here, not in the webview, so Rust records the folder picked.
#[cfg(desktop)]
#[tauri::command]
pub async fn pick_folder(
    app: tauri::AppHandle,
    window: tauri::Window,
    grants: State<'_, Grants>,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let dialog = app.dialog().file();
    #[cfg(any(windows, target_os = "macos"))]
    let dialog = dialog.set_parent(&window);
    #[cfg(not(any(windows, target_os = "macos")))]
    let _ = &window;
    let path = dialog.blocking_pick_folder().and_then(crate::chosen);
    if let Some(path) = &path {
        grants.grant_folder(path);
    }
    Ok(path)
}

#[cfg(mobile)]
#[tauri::command]
pub fn pick_folder() -> Result<Option<String>, String> {
    Err("The mobile app has no folder dialog.".into())
}

/// The entries of a folder inside a granted one: files and folders, by name.
#[tauri::command]
pub fn list_dir(grants: State<'_, Grants>, path: String) -> Result<Vec<Entry>, String> {
    grants.check_folder(&path)?;
    entries(&path)
}

/// Files and folders with their sizes in bytes (0 for a folder); links and others left out.
fn entries(path: &str) -> Result<Vec<Entry>, String> {
    let read = std::fs::read_dir(path).map_err(|error| format!("Cannot list {path}: {error}"))?;
    let mut entries = Vec::new();
    for entry in read.flatten() {
        let Ok(name) = entry.file_name().into_string() else { continue };
        let (kind, size) = match entry.metadata() {
            Ok(meta) if meta.is_dir() => ("directory", 0),
            Ok(meta) if meta.is_file() => ("file", meta.len()),
            _ => continue,
        };
        entries.push(Entry { name, kind, size });
    }
    Ok(entries)
}

/// A granted file's size in bytes, so the page can check it before reading the file; None
/// when there is no file there yet.
#[tauri::command]
pub fn file_size(grants: State<'_, Grants>, path: String) -> Result<Option<u64>, String> {
    grants.check(&path)?;
    measure(&path)
}

fn measure(path: &str) -> Result<Option<u64>, String> {
    match std::fs::metadata(path) {
        Ok(meta) if meta.is_file() => Ok(Some(meta.len())),
        Ok(_) => Err(format!("{path} is not a file.")),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("Cannot read {path}: {error}")),
    }
}

/// Part of a granted file, as raw bytes: `length` bytes from `offset`, cut at the file's end.
#[tauri::command]
pub fn read_file_range(grants: State<'_, Grants>, path: String, offset: u64, length: u64) -> Result<Response, String> {
    grants.check(&path)?;
    read_range(&path, offset, length).map(Response::new)
}

fn read_range(path: &str, offset: u64, length: u64) -> Result<Vec<u8>, String> {
    use std::io::{Read, Seek, SeekFrom};
    let fail = |error: std::io::Error| format!("Cannot read {path}: {error}");
    let mut file = std::fs::File::open(path).map_err(fail)?;
    let size = file.metadata().map_err(fail)?.len();
    let start = offset.min(size);
    let length = length.min(size - start);
    file.seek(SeekFrom::Start(start)).map_err(fail)?;
    let mut bytes = Vec::with_capacity(usize::try_from(length).map_err(|_| format!("Cannot read {path}: too large"))?);
    file.take(length).read_to_end(&mut bytes).map_err(fail)?;
    Ok(bytes)
}

/// A folder inside a granted one, made when it is missing.
#[tauri::command]
pub fn make_dir(grants: State<'_, Grants>, path: String) -> Result<(), String> {
    grants.check_folder(&path)?;
    std::fs::create_dir_all(&path).map_err(|error| format!("Cannot make {path}: {error}"))
}

/// A file, or a folder with what it holds, inside a granted folder; never the folder itself.
#[tauri::command]
pub fn remove_path(grants: State<'_, Grants>, path: String) -> Result<(), String> {
    grants.check_folder(&path)?;
    if grants.is_granted_folder(&path) {
        return Err("A granted folder is not removed.".into());
    }
    let meta = std::fs::symlink_metadata(&path).map_err(|error| format!("Cannot remove {path}: {error}"))?;
    if meta.is_dir() {
        std::fs::remove_dir_all(&path)
    } else {
        std::fs::remove_file(&path)
    }
    .map_err(|error| format!("Cannot remove {path}: {error}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("gladoffice-folders-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_listing_gives_each_entrys_size_in_bytes_and_zero_for_a_folder() {
        let dir = temp("list");
        std::fs::write(dir.join("project.json"), b"{}\n").unwrap();
        std::fs::create_dir(dir.join("media")).unwrap();
        let mut entries = entries(&dir.to_string_lossy()).unwrap();
        entries.sort_by(|a, b| a.name.cmp(&b.name));
        let json = serde_json::to_value(&entries).unwrap();
        assert_eq!(
            json,
            serde_json::json!([
                {"name": "media", "kind": "directory", "size": 0},
                {"name": "project.json", "kind": "file", "size": 3}
            ])
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_file_is_measured_and_read_in_ranges_clamped_to_its_end() {
        let dir = temp("range");
        let file = dir.join("a.wav");
        std::fs::write(&file, b"0123456789").unwrap();
        let path = file.to_string_lossy().into_owned();
        assert_eq!(measure(&path).unwrap(), Some(10));
        assert_eq!(measure(&dir.join("new.wav").to_string_lossy()).unwrap(), None, "a new file");
        assert!(measure(&dir.to_string_lossy()).is_err(), "a folder is no file");
        assert_eq!(read_range(&path, 2, 3).unwrap(), b"234");
        assert_eq!(read_range(&path, 8, 100).unwrap(), b"89");
        assert_eq!(read_range(&path, 10, 5).unwrap(), b"");
        assert_eq!(read_range(&path, u64::MAX, u64::MAX).unwrap(), b"");
        assert!(read_range(&dir.join("new.wav").to_string_lossy(), 0, 1).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
