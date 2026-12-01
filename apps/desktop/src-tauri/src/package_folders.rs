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
        let kind = match entry.file_type() {
            Ok(kind) if kind.is_dir() => "directory",
            Ok(kind) if kind.is_file() => "file",
            _ => continue,
        };
        entries.push(Entry { name, kind });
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

/// A package file replaced by the folder written beside it (docs/spec/git-folder.md, The
/// first save of a ZIP-form package): the file goes and the folder takes its name. Both
/// paths are in one granted folder.
#[tauri::command]
pub fn replace_with_folder(grants: State<'_, Grants>, from: String, to: String) -> Result<(), String> {
    grants.check_folder(&from)?;
    grants.check_folder(&to)?;
    replace(std::path::Path::new(&from), std::path::Path::new(&to))
}

fn replace(from: &std::path::Path, to: &std::path::Path) -> Result<(), String> {
    if !from.is_dir() {
        return Err(format!("Cannot replace {}: the new folder is missing.", to.display()));
    }
    if to.is_dir() {
        return Err(format!("{} is a folder already.", to.display()));
    }
    if to.exists() {
        std::fs::remove_file(to).map_err(|error| format!("Cannot replace {}: {error}", to.display()))?;
    }
    std::fs::rename(from, to).map_err(|error| format!("Cannot replace {}: {error}", to.display()))
}

#[cfg(test)]
mod tests {
    #[test]
    fn replace_with_folder_swaps_the_file_for_the_folder() {
        let dir = std::env::temp_dir().join(format!("gladoffice-replace-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let (file, folder) = (dir.join("deck.glad"), dir.join(".deck.glad.gladoffice-unpack"));
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::write(folder.join("mimetype"), "application/vnd.gladoffice.design+zip").unwrap();
        std::fs::write(&file, "zip").unwrap();
        super::replace(&folder, &file).unwrap();
        assert!(file.is_dir() && !folder.exists());
        assert!(file.join("mimetype").is_file());
        // never over a folder, and never without the new folder
        assert!(super::replace(&folder, &file).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
