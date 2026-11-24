// SPDX-License-Identifier: Apache-2.0
//! A `.glad` design's folder form (docs/spec/shell.md, Files › Folders): the folder the user
//! picked in the app's dialog, or a `<name>.glad` folder made in it, is granted like a picked
//! file; inside it these commands read, write and remove only the package's entries
//! (`mimetype`, `kind`, `document.json`, `media/<hash>.<ext>`), never another name.
use std::path::{Path, PathBuf};

use tauri::ipc::{Request, Response};
use tauri::State;

use crate::{body_bytes, percent_decode, write_atomically, Grants};

/// A package entry's path inside its folder; anything else (`..`, separators, an absolute
/// path, another file) is refused.
pub fn entry_path(root: &str, entry: &str) -> Result<PathBuf, String> {
    let media = entry.strip_prefix("media/").is_some_and(|name| {
        let (stem, ext) = name.split_once('.').unwrap_or(("", ""));
        stem.len() == 16
            && stem.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
            && (1..=10).contains(&ext.len())
            && ext.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
    });
    if !(media || matches!(entry, "mimetype" | "kind" | "document.json")) {
        return Err(format!("{entry} is not part of a GladOffice design folder."));
    }
    Ok(Path::new(root).join(entry))
}

/// The name of a folder made inside a picked one: one name ending in `.glad`.
pub fn child_name(name: &str) -> Result<&str, String> {
    let plain = !name.is_empty()
        && !name.starts_with('.')
        && !name.contains(['/', '\\', ':', '\0'])
        && name.to_lowercase().ends_with(".glad");
    if plain {
        Ok(name)
    } else {
        Err(format!("{name} is not a design folder's name."))
    }
}

/// The folder dialog runs here, so Rust records the folder the user picked.
#[cfg(desktop)]
#[tauri::command]
pub async fn pick_folder(
    app: tauri::AppHandle,
    window: tauri::Window,
    grants: State<'_, Grants>,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let dialog = app.dialog().file().set_parent(&window);
    let path = dialog
        .blocking_pick_folder()
        .and_then(|path| path.into_path().ok()?.into_os_string().into_string().ok());
    if let Some(path) = &path {
        grants.grant(std::slice::from_ref(path));
    }
    Ok(path)
}

#[cfg(mobile)]
#[tauri::command]
pub fn pick_folder() -> Result<Option<String>, String> {
    Err("The mobile app has no native file dialog.".into())
}

/// Make (or find) `<name>.glad` inside a granted folder and grant it.
#[tauri::command]
pub fn folder_child(grants: State<'_, Grants>, root: String, name: String) -> Result<String, String> {
    grants.check(&root)?;
    let path = Path::new(&root).join(child_name(&name)?);
    std::fs::create_dir_all(&path).map_err(|error| format!("Cannot make {}: {error}", path.display()))?;
    let path = path.into_os_string().into_string().map_err(|_| "The folder's name is not readable.")?;
    grants.grant(std::slice::from_ref(&path));
    Ok(path)
}

/// The names in a granted folder (`dir` "") or in its `media` folder; none when it has none.
#[tauri::command]
pub fn folder_list(grants: State<'_, Grants>, root: String, dir: String) -> Result<Vec<String>, String> {
    grants.check(&root)?;
    let path = match dir.as_str() {
        "" => PathBuf::from(&root),
        "media" => Path::new(&root).join("media"),
        _ => return Err(format!("{dir} is not part of a GladOffice design folder.")),
    };
    let Ok(entries) = std::fs::read_dir(&path) else {
        return if dir.is_empty() { Err(format!("Cannot read {root}.")) } else { Ok(Vec::new()) };
    };
    Ok(entries.flatten().filter_map(|entry| entry.file_name().into_string().ok()).collect())
}

#[tauri::command]
pub fn folder_read(grants: State<'_, Grants>, root: String, path: String) -> Result<Response, String> {
    grants.check(&root)?;
    let file = entry_path(&root, &path)?;
    std::fs::read(&file).map(Response::new).map_err(|error| format!("Cannot read {path}: {error}"))
}

/// The bytes are the request body; the percent-encoded folder and entry are headers.
#[tauri::command]
pub fn folder_write(grants: State<'_, Grants>, request: Request<'_>) -> Result<(), String> {
    let header = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
            .ok_or_else(|| format!("The save request has no {name}."))
            .and_then(percent_decode)
    };
    let (root, path) = (header("root")?, header("path")?);
    grants.check(&root)?;
    let file = entry_path(&root, &path)?;
    if let Some(parent) = file.parent() {
        std::fs::create_dir_all(parent).map_err(|error| format!("Cannot write {path}: {error}"))?;
    }
    let bytes = body_bytes(request.body()).ok_or("The save request has no file contents.")?;
    write_atomically(&file, &bytes)
}

#[tauri::command]
pub fn folder_remove(grants: State<'_, Grants>, root: String, path: String) -> Result<(), String> {
    grants.check(&root)?;
    let file = entry_path(&root, &path)?;
    match std::fs::remove_file(&file) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(format!("Cannot remove {path}: {error}")),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_package_entries_inside_the_folder_are_named() {
        let root = if cfg!(windows) { "C:\\d\\Poster.glad" } else { "/d/Poster.glad" };
        for entry in ["mimetype", "kind", "document.json", "media/0123456789abcdef.png"] {
            assert_eq!(entry_path(root, entry).unwrap(), Path::new(root).join(entry));
        }
        for entry in [
            "../secret",
            "/etc/passwd",
            "media/../../x",
            "media/0123456789abcdef.png/../../x",
            "media/0123456789ABCDEF.png",
            "media/short.png",
            "notes.txt",
            "",
            ".git/config",
        ] {
            assert!(entry_path(root, entry).is_err(), "{entry}");
        }
    }

    #[test]
    fn a_child_folder_is_one_name_ending_in_glad() {
        assert_eq!(child_name("Poster.glad"), Ok("Poster.glad"));
        for name in ["../x.glad", "a/b.glad", "a\\b.glad", ".glad", "poster", "C:x.glad", ""] {
            assert!(child_name(name).is_err(), "{name}");
        }
    }
}
