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

/// A sibling of `path` no one else uses: `.<name>.gladoffice-<kind>-<unique>`, never read as a
/// document (a dot-name).
pub fn sibling(path: &Path, kind: &str) -> Result<PathBuf, String> {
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

/// `from` moved to `to` only while nothing is there: a file is linked (which fails when `to`
/// exists) and then unlinked; a folder is renamed once `to` is found free. Never over a path
/// another writer has taken meanwhile.
pub fn take_place(from: &Path, to: &Path) -> Result<(), String> {
    let taken = || format!("{} is in use by another program.", to.display());
    if std::fs::symlink_metadata(from).map(|meta| meta.is_dir()).unwrap_or(false) {
        if std::fs::symlink_metadata(to).is_ok() {
            return Err(taken());
        }
        return std::fs::rename(from, to).map_err(|error| format!("Cannot write {}: {error}", to.display()));
    }
    // a link fails when `to` exists; a file system without links (FAT) gets no check-then-
    // rename either: it fails, and what was set aside stays in its backup
    match std::fs::hard_link(from, to) {
        Ok(()) => {
            let _ = std::fs::remove_file(from);
            Ok(())
        }
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => Err(taken()),
        Err(error) => Err(format!("Cannot write {}: {error}", to.display())),
    }
}

/// Where a copy the app sets aside is kept, never deleted by the app
/// (docs/spec/git-folder.md, Backups): `.gladoffice-backup/<time>-<unique>/<name>` in the
/// document's folder, made new.
pub fn backup_path(path: &Path) -> Result<PathBuf, String> {
    let name = path.file_name().ok_or("The document has no name.")?;
    let dir = path.parent().ok_or("The document has no folder.")?.join(".gladoffice-backup");
    let stamp = sibling(path, "b")?;
    let unique = stamp.file_name().unwrap_or_default().to_string_lossy();
    let unique = unique.rsplit("gladoffice-b-").next().unwrap_or_default();
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|time| time.as_secs())
        .unwrap_or_default();
    let folder = dir.join(format!("{secs}-{unique}"));
    std::fs::create_dir_all(&folder).map_err(|error| format!("Cannot keep a backup of {}: {error}", path.display()))?;
    Ok(folder.join(name))
}

/// Put what was set aside back in its place, never over a path taken meanwhile; when it cannot
/// go back, the error says where it is kept.
pub fn put_back(aside: &Path, to: &Path) -> Result<(), String> {
    take_place(aside, to).map_err(|error| format!("{error} The document is kept as {}.", aside.display()))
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

/// A package file replaced by the folder staged beside it, as a compare-and-swap
/// (docs/spec/git-folder.md, The first save of a ZIP-form package): the file is set aside,
/// checked to be exactly the bytes the app read (`expected`, their blob id), and only then
/// does the folder take its place; a changed file, or a failure, puts the file back (never
/// over a path taken meanwhile). Both paths are in one granted folder.
#[tauri::command]
pub fn replace_with_folder(
    grants: State<'_, Grants>,
    from: String,
    to: String,
    expected: Option<String>,
) -> Result<(), String> {
    grants.check_folder(&from)?;
    grants.check_folder(&to)?;
    #[cfg(desktop)]
    let digest = crate::git_gix::file_digest;
    #[cfg(mobile)]
    let digest = |_: &Path| -> Result<String, String> { Err("The mobile app keeps no folder history.".into()) };
    replace(Path::new(&from), Path::new(&to), expected.as_deref(), digest)
}

fn replace(
    from: &Path,
    to: &Path,
    expected: Option<&str>,
    digest: impl Fn(&Path) -> Result<String, String>,
) -> Result<(), String> {
    let name = to.file_name().ok_or("The document has no name.")?.to_string_lossy();
    let staged = from.file_name().map(|staged| staged.to_string_lossy().into_owned()).unwrap_or_default();
    // only a staging folder made by `stage_folder` for this file, beside it
    if from.parent() != to.parent() || !staged.starts_with(&format!(".{name}.gladoffice-unpack-")) || !from.is_dir() {
        return Err(format!("Cannot replace {}: the new folder is missing.", to.display()));
    }
    let changed = || format!("{name} changed on disk since GladOffice read it; it was not replaced.");
    let Ok(meta) = std::fs::symlink_metadata(to) else {
        // nothing there: only when nothing was expected either
        return if expected.is_some() { Err(changed()) } else { take_place(from, to) };
    };
    if meta.is_dir() {
        return Err(format!("{} is a folder already.", to.display()));
    }
    // never bytes the app has not seen
    let Some(expected) = expected else { return Err(changed()) };
    let aside = backup_path(to)?;
    std::fs::rename(to, &aside).map_err(|error| format!("Cannot replace {}: {error}", to.display()))?;
    if digest(&aside).ok().as_deref() != Some(expected) {
        return Err(match put_back(&aside, to) {
            Ok(()) => changed(),
            Err(kept) => format!("{} {kept}", changed()),
        });
    }
    if let Err(error) = take_place(from, to) {
        return Err(match put_back(&aside, to) {
            Ok(()) => error,
            Err(kept) => format!("{error} {kept}"),
        });
    }
    // never deleted: a program writing through a handle it opened before the swap wrote into
    // the backup, which stays (docs/spec/git-folder.md, Backups)
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("gladoffice-replace-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// the test's digest: the bytes themselves
    fn bytes(path: &Path) -> Result<String, String> {
        std::fs::read_to_string(path).map_err(|error| error.to_string())
    }

    fn names(dir: &Path) -> Vec<String> {
        let mut names: Vec<String> =
            std::fs::read_dir(dir).unwrap().map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        names
    }

    /// the files kept in `.gladoffice-backup`, as `<path>` and contents
    fn backups(dir: &Path) -> Vec<(PathBuf, Vec<u8>)> {
        let Ok(folders) = std::fs::read_dir(dir.join(".gladoffice-backup")) else { return vec![] };
        folders
            .flat_map(|folder| std::fs::read_dir(folder.unwrap().path()).unwrap())
            .map(|entry| entry.unwrap().path())
            .filter(|path| path.is_file())
            .map(|path| (path.clone(), std::fs::read(&path).unwrap()))
            .collect()
    }

    #[test]
    fn replace_with_folder_swaps_the_file_for_the_folder() {
        let dir = temp("swap");
        let file = dir.join("deck.glad");
        let folder = super::stage(&file).unwrap();
        // a staging folder is always new
        let other = super::stage(&file).unwrap();
        assert_ne!(other, folder);
        std::fs::remove_dir(&other).unwrap();
        std::fs::write(folder.join("mimetype"), "application/vnd.gladoffice.design+zip").unwrap();
        std::fs::write(&file, "zip A").unwrap();
        super::replace(&folder, &file, Some("zip A"), bytes).unwrap();
        assert!(file.is_dir() && !folder.exists());
        assert!(file.join("mimetype").is_file());
        assert_eq!(names(&dir), [".gladoffice-backup", "deck.glad"]);
        // the file replaced is kept, never deleted
        let kept = backups(&dir);
        assert_eq!(kept.len(), 1);
        assert_eq!(kept[0].1, b"zip A");
        // never over a folder, and never without the new folder
        assert!(super::replace(&folder, &file, Some("zip A"), bytes).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_file_changed_since_it_was_read_is_never_replaced() {
        let dir = temp("changed");
        let file = dir.join("deck.glad");
        // another app wrote B after the app read A
        std::fs::write(&file, "zip B").unwrap();
        let folder = super::stage(&file).unwrap();
        std::fs::write(folder.join("mimetype"), "x").unwrap();
        let error = super::replace(&folder, &file, Some("zip A"), bytes).unwrap_err();
        assert!(error.contains("changed on disk"), "{error}");
        assert_eq!(std::fs::read(&file).unwrap(), b"zip B", "B is where it was");
        // and bytes the app never read are never replaced
        assert!(super::replace(&folder, &file, None, bytes).is_err());
        assert_eq!(std::fs::read(&file).unwrap(), b"zip B");
        assert!(backups(&dir).is_empty(), "B went back: no copy left beside it");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_failed_replace_puts_the_file_back_and_never_over_a_new_one() {
        let dir = temp("rollback");
        let file = dir.join("deck.glad");
        std::fs::write(&file, "zip A").unwrap();
        // the staging folder is gone when the folder should take its place: A goes back
        let staged = super::stage(&file).unwrap();
        let digest_then_remove = |path: &Path| {
            std::fs::remove_dir(&staged).ok();
            bytes(path)
        };
        assert!(super::replace(&staged, &file, Some("zip A"), digest_then_remove).is_err());
        assert_eq!(std::fs::read(&file).unwrap(), b"zip A");
        // a writer takes the path while the file is aside: C stays, A is kept and named
        let staged = super::stage(&file).unwrap();
        let taken = |path: &Path| {
            std::fs::write(&file, "zip C").unwrap();
            std::fs::remove_dir(&staged).ok();
            bytes(path)
        };
        let error = super::replace(&staged, &file, Some("zip A"), taken).unwrap_err();
        assert_eq!(std::fs::read(&file).unwrap(), b"zip C", "never written over");
        let kept = backups(&dir);
        assert_eq!(kept.len(), 1, "{error}");
        assert!(error.contains(&kept[0].0.display().to_string()), "the error names where A is: {error}");
        assert_eq!(kept[0].1, b"zip A");
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
