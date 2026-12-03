// SPDX-License-Identifier: Apache-2.0
//! Package folders in the desktop app (docs/spec/gladdoc.md, Folder form): the folder
//! dialog, which grants the folder it returns, and the listing, folder making and removal
//! a package save needs. Reading and writing files go through `read_file` and `write_file`;
//! every command here is confined to granted folders as they are.
use std::path::Path;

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

/// The entries of a folder inside a granted one, by name: files, folders and `other`. A package
/// folder is listed with a `limit`; the folder picked for Save As, the user's own, without.
#[tauri::command]
pub fn list_dir(grants: State<'_, Grants>, path: String, limit: Option<usize>) -> Result<Vec<Entry>, String> {
    grants.check_folder(&path)?;
    entries_of(&path, limit)
}

/// A folder's entries, refused past `limit` while it is read: a package holds at most that
/// many, and a folder of millions is never collected (docs/spec/gladdoc.md). Every entry
/// counts and is listed: a link, a device or a name that is not UTF-8 is `other` (by its
/// lossy name), which the package code never reads, writes or removes, so a folder that holds
/// one is never taken for empty.
fn entries_of(path: &str, limit: Option<usize>) -> Result<Vec<Entry>, String> {
    let read = std::fs::read_dir(path).map_err(|error| format!("Cannot list {path}: {error}"))?;
    let mut entries = Vec::new();
    for entry in read {
        if limit.is_some_and(|limit| entries.len() >= limit) {
            return Err(format!("{path} holds more entries than a document folder may."));
        }
        let entry = entry.map_err(|error| format!("Cannot list {path}: {error}"))?;
        let (name, odd) = match entry.file_name().into_string() {
            Ok(name) => (name, false),
            Err(name) => (name.to_string_lossy().into_owned(), true),
        };
        let (kind, size) = match entry.file_type() {
            _ if odd => ("other", None),
            Ok(kind) if kind.is_dir() => ("directory", None),
            // the size lets the package reader refuse a file over its limits unread
            Ok(kind) if kind.is_file() => ("file", entry.metadata().ok().map(|meta| meta.len())),
            _ => ("other", None),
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

/// A file, or an empty folder, inside a granted folder; never the folder itself. Never
/// recursive: a folder that is not empty (something came into it after the save listed it)
/// is left as it is, without an error (docs/spec/gladdoc.md, Ownership).
#[tauri::command]
pub fn remove_path(grants: State<'_, Grants>, path: String) -> Result<(), String> {
    grants.check_folder(&path)?;
    if grants.is_granted_folder(&path) {
        return Err("A granted folder is not removed.".into());
    }
    remove_entry(Path::new(&path))
}

/// A file in a granted folder renamed within that folder (a save's backup), never over an
/// existing entry (docs/spec/gladdoc.md, Package folders).
#[tauri::command]
pub fn rename_entry(grants: State<'_, Grants>, folder: String, from: String, to: String) -> Result<(), String> {
    grants.check_folder(&folder)?;
    rename_within(Path::new(&folder), &from, &to)
}

fn rename_within(folder: &Path, from: &str, to: &str) -> Result<(), String> {
    let plain = |name: &str| !name.is_empty() && name != "." && name != ".." && !name.contains(['/', '\\']);
    if !plain(from) || !plain(to) {
        return Err(format!("{from} cannot be renamed to {to} inside its folder."));
    }
    let (source, target) = (folder.join(from), folder.join(to));
    let failed = |error: std::io::Error| format!("Cannot rename {}: {error}", source.display());
    if !std::fs::symlink_metadata(&source).map_err(failed)?.is_file() {
        return Err(format!("{} is not a file.", source.display()));
    }
    if std::fs::symlink_metadata(&target).is_ok() {
        return Err(format!("{} exists already.", target.display()));
    }
    std::fs::rename(&source, &target).map_err(failed)
}

fn remove_entry(path: &Path) -> Result<(), String> {
    let failed = |error: std::io::Error| format!("Cannot remove {}: {error}", path.display());
    let meta = std::fs::symlink_metadata(path).map_err(failed)?;
    if !meta.is_dir() {
        return std::fs::remove_file(path).map_err(failed);
    }
    match std::fs::remove_dir(path) {
        Err(_) if std::fs::read_dir(path).is_ok_and(|mut inside| inside.next().is_some()) => Ok(()),
        done => done.map_err(failed),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_with_more_entries_than_a_package_holds_is_refused_while_it_is_listed() {
        let dir = std::env::temp_dir().join(format!("gladoffice-list-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("media")).unwrap();
        for name in ["mimetype", "a.gdt", "b.gdt"] {
            std::fs::write(dir.join(name), b"x").unwrap();
        }
        let path = dir.to_string_lossy().into_owned();
        let listed = entries_of(&path, Some(4)).unwrap();
        assert_eq!(listed.len(), 4);
        assert!(listed.iter().any(|entry| entry.name == "a.gdt" && entry.size == Some(1)));
        assert!(entries_of(&path, Some(3)).is_err());
        // the folder picked for Save As is the user's: listed whole
        assert_eq!(entries_of(&path, None).unwrap().len(), 4);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_file_is_renamed_within_its_folder_and_never_over_another() {
        let dir = std::env::temp_dir().join(format!("gladoffice-rename-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("assets"), b"old").unwrap();
        std::fs::write(dir.join("taken"), b"theirs").unwrap();
        rename_within(&dir, "assets", ".assets.gladoffice-backup").unwrap();
        assert_eq!(std::fs::read(dir.join(".assets.gladoffice-backup")).unwrap(), b"old");
        assert!(!dir.join("assets").exists());
        // never over an existing entry, never out of the folder
        assert!(rename_within(&dir, ".assets.gladoffice-backup", "taken").is_err());
        assert_eq!(std::fs::read(dir.join("taken")).unwrap(), b"theirs");
        for to in ["../out", "a/b", "..", ""] {
            assert!(rename_within(&dir, ".assets.gladoffice-backup", to).is_err(), "{to}");
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_folder_that_is_not_empty_is_left_by_remove_path() {
        let dir = std::env::temp_dir().join(format!("gladoffice-remove-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("old")).unwrap();
        std::fs::create_dir_all(dir.join("empty")).unwrap();
        std::fs::write(dir.join("old/.keep"), b"a sync client's").unwrap();
        std::fs::write(dir.join("a.png"), b"x").unwrap();
        remove_entry(&dir.join("old")).unwrap();
        assert!(dir.join("old/.keep").exists(), "never recursive");
        remove_entry(&dir.join("empty")).unwrap();
        remove_entry(&dir.join("a.png")).unwrap();
        assert!(!dir.join("empty").exists() && !dir.join("a.png").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_link_or_a_name_that_is_not_utf8_is_listed_as_other() {
        use std::os::unix::ffi::OsStrExt;
        let dir = std::env::temp_dir().join(format!("gladoffice-list-other-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join(std::ffi::OsStr::from_bytes(b".k\xffep")), b"mine").unwrap();
        std::os::unix::fs::symlink("/nowhere", dir.join(".link")).unwrap();
        std::os::unix::fs::symlink("/nowhere", dir.join("cover.png")).unwrap();
        let path = dir.to_string_lossy().into_owned();
        let listed = entries_of(&path, None).unwrap();
        assert_eq!(listed.len(), 3, "nothing is left out");
        assert!(listed.iter().all(|entry| entry.kind == "other"));
        // links count toward the limit too
        assert!(entries_of(&path, Some(2)).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
