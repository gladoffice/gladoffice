// SPDX-License-Identifier: Apache-2.0
//! Package folders in the desktop app (docs/spec/gladdoc.md, Folder form): the folder
//! dialog, which grants the folder it returns, and the listing, folder making and removal
//! a package save needs. Reading and writing files go through `read_file` and `write_file`;
//! every command here is confined to granted folders as they are.
use std::path::{Path, PathBuf};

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

/// A sibling of `path` no one else uses: `.<name>.gladoffice-<kind>-<unique>`, never read as
/// a document (a dot-name).
fn sibling(path: &Path, kind: &str) -> Result<PathBuf, String> {
    use std::sync::atomic::{AtomicU64, Ordering};
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let name = path.file_name().ok_or("The document has no name.")?.to_string_lossy();
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|time| time.as_nanos())
        .unwrap_or_default();
    let unique = format!("{}-{nanos}-{}", std::process::id(), COUNTER.fetch_add(1, Ordering::Relaxed));
    Ok(path.with_file_name(format!(".{name}.gladoffice-{kind}-{unique}")))
}

/// The staging folder of a package's first folder save (docs/spec/git-folder.md, The first
/// save of a ZIP-form package): beside the file, made new (never one that exists).
#[tauri::command]
pub fn stage_folder(grants: State<'_, Grants>, path: String) -> Result<String, String> {
    grants.check_folder(&path)?;
    stage(Path::new(&path)).map(|staged| staged.to_string_lossy().into_owned())
}

fn stage(path: &Path) -> Result<PathBuf, String> {
    let staged = sibling(path, "unpack")?;
    std::fs::create_dir(&staged).map_err(|error| format!("Cannot save {} as a folder: {error}", path.display()))?;
    Ok(staged)
}

/// A package file replaced by the folder staged beside it: the file is first renamed aside,
/// then the folder takes its name; if that fails the file is put back. The file is removed
/// only once the folder is in place. Both paths are in one granted folder.
#[tauri::command]
pub fn replace_with_folder(grants: State<'_, Grants>, from: String, to: String) -> Result<(), String> {
    grants.check_folder(&from)?;
    grants.check_folder(&to)?;
    replace(Path::new(&from), Path::new(&to))
}

fn replace(from: &Path, to: &Path) -> Result<(), String> {
    let name = to.file_name().ok_or("The document has no name.")?.to_string_lossy();
    let staged = from.file_name().map(|staged| staged.to_string_lossy().into_owned()).unwrap_or_default();
    // only a staging folder made by `stage_folder` for this file, beside it
    if from.parent() != to.parent() || !staged.starts_with(&format!(".{name}.gladoffice-unpack-")) || !from.is_dir() {
        return Err(format!("Cannot replace {}: the new folder is missing.", to.display()));
    }
    if to.is_dir() {
        return Err(format!("{} is a folder already.", to.display()));
    }
    let aside = if to.exists() {
        let aside = sibling(to, "original")?;
        std::fs::rename(to, &aside).map_err(|error| format!("Cannot replace {}: {error}", to.display()))?;
        Some(aside)
    } else {
        None
    };
    if let Err(error) = std::fs::rename(from, to) {
        if let Some(aside) = &aside {
            let _ = std::fs::rename(aside, to);
        }
        return Err(format!("Cannot replace {}: {error}", to.display()));
    }
    // the folder holds the same entries: the file aside is no longer the only copy
    if let Some(aside) = aside {
        let _ = std::fs::remove_file(aside);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn replace_with_folder_swaps_the_file_for_the_folder() {
        let dir = std::env::temp_dir().join(format!("gladoffice-replace-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("deck.glad");
        let folder = super::stage(&file).unwrap();
        // a staging folder is always new
        assert_ne!(super::stage(&file).unwrap(), folder);
        std::fs::write(folder.join("mimetype"), "application/vnd.gladoffice.design+zip").unwrap();
        std::fs::write(&file, "zip").unwrap();
        super::replace(&folder, &file).unwrap();
        assert!(file.is_dir() && !folder.exists());
        assert!(file.join("mimetype").is_file());
        // never over a folder, and never without the new folder
        assert!(super::replace(&folder, &file).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_failed_replace_leaves_the_file_where_it_was() {
        let dir = std::env::temp_dir().join(format!("gladoffice-replace-fail-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("deck.glad");
        std::fs::write(&file, "zip").unwrap();
        // a folder that is not this file's staging folder, or one that is gone, is refused
        let other = dir.join("elsewhere");
        std::fs::create_dir_all(&other).unwrap();
        assert!(super::replace(&other, &file).is_err());
        let staged = super::stage(&file).unwrap();
        std::fs::remove_dir(&staged).unwrap();
        assert!(super::replace(&staged, &file).is_err());
        assert_eq!(std::fs::read(&file).unwrap(), b"zip");
        // nothing was left aside
        let names: Vec<String> =
            std::fs::read_dir(&dir).unwrap().map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned()).collect();
        assert!(names.iter().all(|name| !name.contains("original")), "{names:?}");
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
