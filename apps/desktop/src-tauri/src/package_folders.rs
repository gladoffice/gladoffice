// SPDX-License-Identifier: Apache-2.0
//! Package folders in the desktop app (docs/spec/gladdoc.md, Folder form): the folder
//! dialog, which grants the folder it returns, and the listing, folder making and removal
//! a package save needs. Reading and writing files go through `read_file` and `write_file`;
//! every command here is confined to granted folders as they are.
use serde::Serialize;
use tauri::State;

use crate::Grants;

#[derive(Serialize)]
pub struct Entry {
    name: String,
    kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    size: Option<u64>,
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
    let read = std::fs::read_dir(&path).map_err(|error| format!("Cannot list {path}: {error}"))?;
    let mut entries = Vec::new();
    for entry in read.flatten() {
        let Ok(name) = entry.file_name().into_string() else { continue };
        let (kind, size) = match entry.file_type() {
            Ok(kind) if kind.is_dir() => ("directory", None),
            // the size lets the package reader refuse a file over its limits unread
            Ok(kind) if kind.is_file() => ("file", entry.metadata().ok().map(|meta| meta.len())),
            _ => continue,
        };
        entries.push(Entry { name, kind, size });
    }
    Ok(entries)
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
