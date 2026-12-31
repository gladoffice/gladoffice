// SPDX-License-Identifier: Apache-2.0
//! Files and package folders in the desktop app (docs/spec/gladdoc.md, Folder form): reading
//! and writing whole files, the listing, folder making and removal a package save needs, and
//! a granted file's size and a range of its bytes (so a large file is checked before it is
//! read whole). The shell's folder dialog grants the folder it returns; every command here is
//! confined to granted paths as they are.
use std::ffi::OsStr;
use std::path::Path;

use serde::Serialize;

use crate::folder::{Folder, Kind};
use crate::grants::FOLDER_MISSING;
use crate::Grants;

#[derive(Serialize)]
pub struct Entry {
    name: String,
    kind: &'static str,
    /// in bytes; 0 for a folder, none for `other` (or a file whose size could not be read)
    #[serde(skip_serializing_if = "Option::is_none")]
    size: Option<u64>,
}

/// The entries of a folder inside a granted one, by name: files, folders and `other`. A package
/// folder is listed with a `limit`; the folder picked for Save As, the user's own, without.
pub fn list_dir(grants: &Grants, path: String, limit: Option<usize>) -> Result<Vec<Entry>, String> {
    let resolved = grants.check_folder(&path)?;
    let folder = Folder::open_checked(&resolved).map_err(|error| {
        let start = if error.kind() == std::io::ErrorKind::NotFound { FOLDER_MISSING } else { "" };
        format!("{start}Cannot list {path}: {error}")
    })?;
    entries_of(&folder, limit)
}

/// A checked path's folder, opened refusing links (desktop-file-access.md, Checked, then used),
/// and the path's own name in it.
pub(crate) fn open_parent(resolved: &Path) -> std::io::Result<(Folder, &OsStr)> {
    let (Some(parent), Some(name)) = (resolved.parent(), resolved.file_name()) else {
        return Err(std::io::ErrorKind::InvalidInput.into());
    };
    Ok((Folder::open_checked(parent)?, name))
}

/// A folder's entries, refused past `limit` while it is read: a package holds at most that
/// many, and a folder of millions is never collected (docs/spec/gladdoc.md). Every entry
/// counts and is listed: a link, a device or a name that is not UTF-8 is `other` (by its
/// lossy name), which the package code never reads, writes or removes, so a folder that holds
/// one is never taken for empty. A file comes with its size in bytes and a folder with 0, so
/// a package's limits hold before a file is read.
fn entries_of(folder: &Folder, limit: Option<usize>) -> Result<Vec<Entry>, String> {
    let path = folder.path().display();
    let read = folder.entries().map_err(|error| format!("Cannot list {path}: {error}"))?;
    let mut entries = Vec::new();
    for entry in read {
        if limit.is_some_and(|limit| entries.len() >= limit) {
            return Err(format!("{path} holds more entries than a document folder may."));
        }
        let entry = entry.map_err(|error| format!("Cannot list {path}: {error}"))?;
        // a hidden entry is not granted (desktop-file-access.md, Granted paths), but the
        // package code counts it for its limit and so as not to take the folder for empty
        if entry.to_string_lossy().starts_with('.') {
            entries.push(Entry { name: ".".into(), kind: "other", size: None });
            continue;
        }
        let Some(name) = entry.to_str() else {
            entries.push(Entry { name: entry.to_string_lossy().into_owned(), kind: "other", size: None });
            continue;
        };
        let name = name.to_owned();
        let (kind, size) = match folder.stat(&entry, false) {
            Ok(stat) if stat.kind == Kind::Folder => ("directory", Some(0)),
            // the size lets the package reader refuse a file over its limits unread
            Ok(stat) if stat.kind == Kind::File => ("file", Some(stat.len)),
            _ => ("other", None),
        };
        entries.push(Entry { name, kind, size });
    }
    Ok(entries)
}

/// A granted file's size in bytes, so the page can check it before reading the file; None
/// when there is no file there yet.
pub fn file_size(grants: &Grants, path: String) -> Result<Option<u64>, String> {
    measure(&grants.check(&path)?)
}

/// The entry itself, a link not followed: one that a link replaced after the check is no file.
fn measure(path: &Path) -> Result<Option<u64>, String> {
    let failed = |error: std::io::Error| format!("Cannot read {}: {error}", path.display());
    let (folder, name) = open_parent(path).map_err(failed)?;
    match folder.stat(name, false) {
        Ok(stat) if stat.kind == Kind::File => Ok(Some(stat.len)),
        Ok(_) => Err(format!("{} is not a file.", path.display())),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(failed(error)),
    }
}

/// Part of a granted file, as raw bytes: `length` bytes from `offset`, cut at the file's end.
pub fn read_file_range(grants: &Grants, path: String, offset: u64, length: u64) -> Result<Vec<u8>, String> {
    read_range(&grants.check(&path)?, offset, length)
}

/// A granted file, whole or refused past `max` bytes.
pub fn read_file(grants: &Grants, path: String, max: Option<u64>) -> Result<Vec<u8>, String> {
    read_at_most(&grants.check(&path)?, max)
}

/// A granted file replaced atomically (docs/spec/desktop-atomic-save.md).
pub fn write_file(grants: &Grants, path: String, bytes: &[u8]) -> Result<(), String> {
    crate::atomic_save::write_checked(&grants.check(&path)?, bytes)
}

/// A granted file under another name in its own folder, and its new path, granted (docs/spec/shell.md,
/// Tabs, Names). It keeps its extension, never replaces an entry that has the name, and a link is
/// left, as its target would be renamed. The page shows any refusal as a file that keeps its name.
pub fn rename_file(grants: &Grants, path: String, name: String) -> Result<String, String> {
    let given = Path::new(&path);
    let extension = |file: &Path| file.extension().map(|ending| ending.to_ascii_lowercase());
    let plain = crate::start_folder::plain_name(&name).is_some() && !name.starts_with('.') && !name.contains(':');
    if !plain || extension(given).is_none() || extension(given) != extension(Path::new(&name)) {
        return Err(format!("{name} is not a new name for {path}."));
    }
    let failed = |error: std::io::Error| format!("Cannot rename {path}: {error}");
    let resolved = grants.check(&path)?;
    let (folder, old) = open_parent(&resolved).map_err(failed)?;
    let link = std::fs::symlink_metadata(given).map_err(failed)?.file_type().is_symlink();
    if link || folder.stat(old, false).map_err(failed)?.kind != Kind::File {
        return Err(format!("{path} is not a file."));
    }
    let renamed = given.with_file_name(&name).to_string_lossy().into_owned();
    folder.rename_new(old, name.as_ref()).map_err(failed)?;
    grants.grant(std::slice::from_ref(&renamed));
    Ok(renamed)
}

/// Opens a resolved path for reading in its folder, opened as every command opens it, so a
/// folder swapped for a link after the grant check fails the open (desktop-file-access.md,
/// Checked, then used). It never waits (a pipe put where a file was).
fn open_for_reading(path: &Path) -> std::io::Result<std::fs::File> {
    let (folder, name) = open_parent(path)?;
    folder.open_read(name)
}

/// Opened as `read_at_most` opens, and read only when it is a regular file.
fn read_range(path: &Path, offset: u64, length: u64) -> Result<Vec<u8>, String> {
    use std::io::{Read, Seek, SeekFrom};
    let fail = |error: std::io::Error| format!("Cannot read {}: {error}", path.display());
    let mut file = open_for_reading(path).map_err(fail)?;
    let meta = file.metadata().map_err(fail)?;
    if !meta.is_file() {
        return Err(format!("{} is not a file.", path.display()));
    }
    let size = meta.len();
    let start = offset.min(size);
    let length = length.min(size - start);
    file.seek(SeekFrom::Start(start)).map_err(fail)?;
    let mut bytes =
        Vec::with_capacity(usize::try_from(length).map_err(|_| format!("Cannot read {}: too large", path.display()))?);
    file.take(length).read_to_end(&mut bytes).map_err(fail)?;
    Ok(bytes)
}

/// A folder inside a granted one, made when it is missing.
pub fn make_dir(grants: &Grants, path: String) -> Result<(), String> {
    let failed = |error: std::io::Error| format!("Cannot make {path}: {error}");
    let resolved = grants.check_folder(&path)?;
    let (folder, name) = open_parent(&resolved).map_err(failed)?;
    match folder.make_dir(name) {
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => match folder.stat(name, false) {
            Ok(stat) if stat.kind == Kind::Folder => Ok(()),
            _ => Err(failed(error)),
        },
        made => made.map_err(failed),
    }
}

/// A file, or an empty folder, inside a granted folder; never the folder itself. Never
/// recursive: a folder that is not empty (something came into it after the save listed it)
/// is left as it is, without an error (docs/spec/gladdoc.md, Ownership).
///
/// The entry is taken by its own name, never as resolved: an entry that became a link is left
/// (with `kind`) or removed as the link itself, never its target. `root`: the package folder
/// the entry is in; the folders between it and the entry are opened from it one by one, never
/// through a link, and a link (or anything not a folder) there leaves the entry: a subfolder
/// swapped for a link after the save listed it never leads elsewhere.
pub fn remove_path(grants: &Grants, path: String, kind: Option<String>, root: Option<String>) -> Result<(), String> {
    let entry = grants.check_entry(&path)?;
    let failed = |error: std::io::Error| format!("Cannot remove {path}: {error}");
    let (folder, name) = match &root {
        None => open_parent(&entry).map_err(failed)?,
        Some(root) => {
            let start = grants.check_folder(root)?;
            let outside = || format!("{path} is not inside {root}.");
            let between = Path::new(&path).parent().and_then(|parent| parent.strip_prefix(root).ok()).ok_or_else(outside)?;
            let name = entry.file_name().ok_or_else(outside)?;
            // the walk below must name the entry that was checked: a folder between that was a
            // link when it was checked resolved elsewhere, so the entry is left
            if start.join(between).join(name) != entry {
                return Ok(());
            }
            let mut folder = Folder::open_checked(&start).map_err(failed)?;
            for part in between.components() {
                let std::path::Component::Normal(part) = part else { return Err(outside()) };
                match folder.folder(part) {
                    Ok(inner) => folder = inner,
                    Err(error) if not_a_folder(&error) => return Ok(()),
                    Err(error) => return Err(failed(error)),
                }
            }
            (folder, name)
        }
    };
    remove_entry(&folder, name, kind.as_deref()).map_err(failed)
}

/// Gone, no folder, or a link refused: what a sync client or another program may have left.
fn not_a_folder(error: &std::io::Error) -> bool {
    #[cfg(unix)]
    if error.raw_os_error() == Some(libc::ELOOP) {
        return true;
    }
    matches!(error.kind(), std::io::ErrorKind::NotFound | std::io::ErrorKind::NotADirectory)
}

/// `kind` (`file`, `directory`): the entry is looked at again and removed only when it still
/// is a regular file (never a link) or a folder; anything else, or nothing there, is left.
fn remove_entry(folder: &Folder, name: &OsStr, kind: Option<&str>) -> std::io::Result<()> {
    let stat = match folder.stat(name, false) {
        Err(error) if kind.is_some() && error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        stat => stat?,
    };
    match kind {
        Some("file") if stat.kind != Kind::File => return Ok(()),
        Some("directory") if stat.kind != Kind::Folder => return Ok(()),
        Some("file" | "directory") | None => {}
        Some(other) => return Err(std::io::Error::other(format!("{other} is not a kind of entry."))),
    }
    match folder.remove(name, stat.kind == Kind::Folder) {
        Err(error) if matches!(error.kind(), std::io::ErrorKind::DirectoryNotEmpty | std::io::ErrorKind::AlreadyExists) => Ok(()),
        done => done,
    }
}

/// A file's bytes, refused past `max` on the file as opened: opened without waiting (a pipe
/// put where a file was never blocks), read only when it is a regular file, and at most
/// `max + 1` bytes, whatever size was listed before (docs/spec/gladdoc.md, Package folders).
pub fn read_at_most(path: &Path, max: Option<u64>) -> Result<Vec<u8>, String> {
    use std::io::Read;
    let failed = |error: std::io::Error| format!("Cannot read {}: {error}", path.display());
    let file = open_for_reading(path).map_err(failed)?;
    if !file.metadata().map_err(failed)?.is_file() {
        return Err(format!("{} is not a file.", path.display()));
    }
    let mut bytes = Vec::new();
    let Some(max) = max else {
        (&file).read_to_end(&mut bytes).map_err(failed)?;
        return Ok(bytes);
    };
    file.take(max + 1).read_to_end(&mut bytes).map_err(failed)?;
    if bytes.len() as u64 > max {
        return Err(format!("{} is larger than the {max} bytes a document may hold.", path.display()));
    }
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn list(path: impl AsRef<Path>, limit: Option<usize>) -> Result<Vec<Entry>, String> {
        entries_of(&Folder::open(path.as_ref()).unwrap(), limit)
    }

    fn remove(path: &Path, kind: Option<&str>) -> std::io::Result<()> {
        remove_entry(&Folder::open(path.parent().unwrap()).unwrap(), path.file_name().unwrap(), kind)
    }

    #[test]
    fn a_folder_with_more_entries_than_a_package_holds_is_refused_while_it_is_listed() {
        let dir = std::env::temp_dir().join(format!("gladoffice-list-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("media")).unwrap();
        for name in ["mimetype", "a.gdt", "b.gdt"] {
            std::fs::write(dir.join(name), b"x").unwrap();
        }
        let path = dir.to_string_lossy().into_owned();
        let listed = list(&path, Some(4)).unwrap();
        assert_eq!(listed.len(), 4);
        assert!(listed.iter().any(|entry| entry.name == "a.gdt" && entry.size == Some(1)));
        assert!(list(&path, Some(3)).is_err());
        // the folder picked for Save As is the user's: listed whole
        assert_eq!(list(&path, None).unwrap().len(), 4);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn an_entry_that_changed_kind_is_left_by_remove_path() {
        let dir = std::env::temp_dir().join(format!("gladoffice-kind-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("y.png")).unwrap();
        std::fs::write(dir.join("old"), b"theirs").unwrap();
        // a file planned for removal is now a folder, a folder now a file: both are left
        remove(&dir.join("y.png"), Some("file")).unwrap();
        remove(&dir.join("old"), Some("directory")).unwrap();
        assert!(dir.join("y.png").is_dir());
        assert_eq!(std::fs::read(dir.join("old")).unwrap(), b"theirs");
        // a link is never a regular file to remove
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(dir.join("old"), dir.join("link")).unwrap();
            remove(&dir.join("link"), Some("file")).unwrap();
            assert!(std::fs::symlink_metadata(dir.join("link")).is_ok());
        }
        // gone meanwhile: nothing to do
        remove(&dir.join("missing"), Some("file")).unwrap();
        remove(&dir.join("old"), Some("file")).unwrap();
        remove(&dir.join("y.png"), Some("directory")).unwrap();
        assert!(!dir.join("old").exists() && !dir.join("y.png").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_removal_below_a_folder_that_became_a_link_is_skipped() {
        let dir = temp("parent-link");
        let package = dir.join("report.gladdoc");
        std::fs::create_dir_all(package.join("parts/old")).unwrap();
        std::fs::create_dir_all(dir.join("assets")).unwrap();
        std::fs::write(dir.join("assets/cover.png"), b"the user's").unwrap();
        std::fs::write(package.join("parts/old/a.gdt"), b"x").unwrap();
        // the folder around the package is granted too, so only the walk from the root stops these
        let grants = Grants::default();
        grants.grant_folder(&dir.to_string_lossy());
        let root = Some(package.to_string_lossy().into_owned());
        let remove = |path: &Path| remove_path(&grants, path.to_string_lossy().into_owned(), Some("file".into()), root.clone());
        // media/ is swapped for a link to a sibling folder after the save listed it
        std::os::unix::fs::symlink(dir.join("assets"), package.join("media")).unwrap();
        remove(&package.join("media/cover.png")).unwrap();
        assert_eq!(std::fs::read(dir.join("assets/cover.png")).unwrap(), b"the user's");
        // a folder deeper down too, and one that is no folder any more
        std::fs::rename(package.join("parts/old"), dir.join("old")).unwrap();
        std::os::unix::fs::symlink(dir.join("old"), package.join("parts/old")).unwrap();
        remove(&package.join("parts/old/a.gdt")).unwrap();
        assert!(dir.join("old/a.gdt").exists());
        // a path outside the package is refused
        assert!(remove(&dir.join("assets/cover.png")).is_err());
        // through real folders the removal is made
        std::fs::create_dir_all(package.join("raw")).unwrap();
        std::fs::write(package.join("raw/x.xml"), b"x").unwrap();
        remove(&package.join("raw/x.xml")).unwrap();
        assert!(!package.join("raw/x.xml").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_read_past_its_limit_is_refused_on_the_opened_file() {
        let dir = temp("read-max");
        let file = dir.join("cover.png");
        // listed small, grown before it is read
        std::fs::write(&file, vec![7u8; 4096]).unwrap();
        assert!(read_at_most(&file, Some(16)).unwrap_err().contains("larger"));
        assert_eq!(read_at_most(&file, Some(4096)).unwrap().len(), 4096);
        assert_eq!(read_at_most(&file, None).unwrap().len(), 4096);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_pipe_put_where_a_file_was_is_refused_without_waiting() {
        use std::os::unix::ffi::OsStrExt;
        let dir = temp("fifo");
        let fifo = dir.join("cover.png");
        let name = std::ffi::CString::new(fifo.as_os_str().as_bytes()).unwrap();
        assert_eq!(unsafe { libc::mkfifo(name.as_ptr(), 0o600) }, 0);
        // a blocking open would wait for a writer forever: the read runs aside, with a deadline
        let (done, result) = std::sync::mpsc::channel();
        let path = fifo.clone();
        std::thread::spawn(move || {
            let _ = done.send((read_at_most(&path, Some(16)).is_err(), read_at_most(&path, None).is_err()));
        });
        assert_eq!(result.recv_timeout(std::time::Duration::from_secs(5)), Ok((true, true)));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_file_is_renamed_in_its_folder_and_never_over_another() {
        let dir = temp("rename");
        let path = |name: &str| dir.join(name).to_string_lossy().trim_start_matches(r"\\?\").to_owned();
        let read = |name: &str| std::fs::read(dir.join(name)).ok();
        let grants = Grants::default();
        let rename = |from: &str, to: &str| rename_file(&grants, path(from), to.into());
        std::fs::write(dir.join("Report.docx"), b"mine").unwrap();
        std::fs::write(dir.join("Taken.docx"), b"theirs").unwrap();
        assert!(rename("Report.docx", "Plan.docx").is_err(), "not granted");
        grants.grant(&[path("Report.docx")]);
        for refused in ["Taken.docx", "../Plan.docx", "Plan.sh", "Plan", ".Plan.docx", "a:Plan.docx", ""] {
            assert!(rename("Report.docx", refused).is_err(), "{refused}");
        }
        assert_eq!((read("Report.docx"), read("Taken.docx")), (Some(b"mine".to_vec()), Some(b"theirs".to_vec())));
        assert_eq!(rename("Report.docx", "Plan.DOCX"), Ok(path("Plan.DOCX")));
        assert_eq!((read("Report.docx"), read("Plan.DOCX")), (None, Some(b"mine".to_vec())));
        // the next save goes to the new path
        write_file(&grants, path("Plan.DOCX"), b"more").unwrap();
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(dir.join("Plan.DOCX"), dir.join("Link.docx")).unwrap();
            grants.grant(&[path("Link.docx")]);
            assert!(rename("Link.docx", "Other.docx").is_err());
            assert_eq!(read("Plan.DOCX"), Some(b"more".to_vec()));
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
        remove(&dir.join("old"), Some("directory")).unwrap();
        assert!(dir.join("old/.keep").exists(), "never recursive");
        remove(&dir.join("empty"), Some("directory")).unwrap();
        remove(&dir.join("a.png"), None).unwrap();
        assert!(!dir.join("empty").exists() && !dir.join("a.png").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    // APFS refuses such a name
    #[cfg(all(unix, not(target_os = "macos")))]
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
        let listed = list(&path, None).unwrap();
        assert_eq!(listed.len(), 3, "nothing is left out");
        assert!(listed.iter().all(|entry| entry.kind == "other"));
        // links count toward the limit too
        assert!(list(&path, Some(2)).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    fn temp(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("gladoffice-folders-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        // macOS's temporary folder is behind a link, which the commands' opens refuse
        std::fs::canonicalize(dir).unwrap()
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_swapped_for_a_link_after_the_check_is_not_followed() {
        let dir = temp("swap");
        let package = dir.join("Book.gladdoc");
        let outside = dir.join("outside");
        std::fs::create_dir_all(package.join("media")).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(package.join("media/a.png"), b"mine").unwrap();
        std::fs::write(outside.join("a.png"), b"theirs").unwrap();
        std::fs::create_dir_all(outside.join("old")).unwrap();
        let grants = Grants::default();
        grants.grant_folder(&package.to_string_lossy());
        // the walk taken where openat2 is missing or blocked
        #[cfg(not(target_os = "macos"))]
        let media = grants.check_folder(&package.join("media").to_string_lossy()).unwrap();
        #[cfg(not(target_os = "macos"))]
        let walk = |path: &Path| crate::folder::open_walking(path);
        #[cfg(not(target_os = "macos"))]
        assert!(walk(&media).is_ok());
        // every command, with media/ swapped for a link to `outside` between its check and its use
        let swap = || {
            let (package, dir, outside) = (package.clone(), dir.clone(), outside.clone());
            move || {
                std::fs::rename(package.join("media"), dir.join(format!("moved-{}", NEXT.fetch_add(1, Ordering::Relaxed))))
                    .unwrap();
                std::os::unix::fs::symlink(&outside, package.join("media")).unwrap();
            }
        };
        use std::sync::atomic::{AtomicUsize, Ordering};
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let in_media = |name: &str| package.join("media").join(name).to_string_lossy().into_owned();
        let root = Some(package.to_string_lossy().into_owned());
        let commands: [(&str, &dyn Fn() -> bool); 8] = [
            ("read_file", &|| read_file(&grants, in_media("a.png"), None).is_err()),
            ("read_file_range", &|| read_file_range(&grants, in_media("a.png"), 0, 4).is_err()),
            ("write_file", &|| write_file(&grants, in_media("b.png"), b"x").is_err()),
            ("file_size", &|| file_size(&grants, in_media("a.png")).is_err()),
            ("make_dir", &|| make_dir(&grants, in_media("new")).is_err()),
            ("list_dir", &|| list_dir(&grants, in_media(""), None).is_err()),
            ("remove_path", &|| remove_path(&grants, in_media("a.png"), Some("file".into()), None).is_err()),
            ("remove_path in a root", &|| {
                remove_path(&grants, in_media("old"), Some("directory".into()), root.clone()).is_ok()
            }),
        ];
        for (command, refused) in commands {
            if package.join("media").is_symlink() {
                std::fs::remove_file(package.join("media")).unwrap();
            } else {
                std::fs::remove_dir_all(package.join("media")).unwrap();
            }
            std::fs::create_dir(package.join("media")).unwrap();
            std::fs::write(package.join("media/a.png"), b"mine").unwrap();
            std::fs::create_dir(package.join("media/old")).unwrap();
            grants.after_check(swap());
            assert!(refused(), "{command}");
            assert!(package.join("media").is_symlink(), "{command}: swapped");
        }
        #[cfg(not(target_os = "macos"))]
        assert!(walk(&media).is_err());
        let mut left: Vec<_> = std::fs::read_dir(&outside).unwrap().map(|entry| entry.unwrap().file_name()).collect();
        left.sort();
        assert_eq!(left, ["a.png", "old"], "nothing made or removed outside");
        assert_eq!(std::fs::read(outside.join("a.png")).unwrap(), b"theirs");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// a hidden folder that was a link to a granted one when the entry was checked, and is a
    /// real folder again when the walk from the root would open it, keeps what it holds
    #[cfg(unix)]
    #[test]
    fn a_rooted_removal_only_removes_the_entry_that_was_checked() {
        let dir = temp("rooted");
        let package = dir.join("Book.gladdoc");
        std::fs::create_dir_all(package.join("media")).unwrap();
        std::fs::create_dir_all(dir.join("hidden")).unwrap();
        std::fs::write(package.join("media/x.png"), b"package").unwrap();
        std::fs::write(dir.join("hidden/x.png"), b"secret").unwrap();
        std::os::unix::fs::symlink(package.join("media"), package.join(".hooks")).unwrap();
        let grants = Grants::default();
        grants.grant_folder(&package.to_string_lossy());
        let (hooks, hidden) = (package.join(".hooks"), dir.join("hidden"));
        grants.after_check(move || {
            std::fs::remove_file(&hooks).unwrap();
            std::fs::rename(&hidden, &hooks).unwrap();
        });
        let path = package.join(".hooks/x.png").to_string_lossy().into_owned();
        remove_path(&grants, path, Some("file".into()), Some(package.to_string_lossy().into_owned())).unwrap();
        assert_eq!(std::fs::read(package.join(".hooks/x.png")).unwrap(), b"secret");
        assert_eq!(std::fs::read(package.join("media/x.png")).unwrap(), b"package");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn remove_path_leaves_an_entry_that_became_a_link_and_its_target() {
        let dir = temp("remove-link");
        let package = dir.join("Book.gladdoc");
        std::fs::create_dir_all(package.join("media")).unwrap();
        std::fs::write(package.join("media/a.png"), b"mine").unwrap();
        std::os::unix::fs::symlink(package.join("media/a.png"), package.join("media/old.png")).unwrap();
        let grants = Grants::default();
        grants.grant_folder(&package.to_string_lossy());
        let root = Some(package.to_string_lossy().into_owned());
        let old = package.join("media/old.png").to_string_lossy().into_owned();
        remove_path(&grants, old.clone(), Some("file".into()), root.clone()).unwrap();
        assert!(std::fs::symlink_metadata(&old).is_ok(), "a link is not a file of the package");
        remove_path(&grants, old.clone(), None, root).unwrap();
        assert!(std::fs::symlink_metadata(&old).is_err(), "the link itself is removed");
        assert_eq!(std::fs::read(package.join("media/a.png")).unwrap(), b"mine");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_save_through_a_granted_link_writes_the_file_it_leads_to() {
        let dir = temp("save-link");
        std::fs::create_dir_all(dir.join("documents")).unwrap();
        let target = dir.join("documents/Report.docx");
        let link = dir.join("Report link.docx");
        std::fs::write(&target, b"old").unwrap();
        std::os::unix::fs::symlink(&target, &link).unwrap();
        let grants = Grants::default();
        grants.grant(&[link.to_string_lossy().into_owned()]);
        assert_eq!(grants.check(&link.to_string_lossy()).unwrap(), std::fs::canonicalize(&target).unwrap());
        write_file(&grants, link.to_string_lossy().into_owned(), b"new").unwrap();
        assert_eq!(std::fs::read(&target).unwrap(), b"new");
        assert!(std::fs::symlink_metadata(&link).unwrap().file_type().is_symlink(), "the link stays a link");
        assert_eq!(std::fs::read_link(&link).unwrap(), target);
        assert_eq!(read_file(&grants, link.to_string_lossy().into_owned(), None).unwrap(), b"new");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_listing_gives_each_entrys_size_in_bytes_and_zero_for_a_folder() {
        let dir = temp("list");
        std::fs::write(dir.join("project.json"), b"{}\n").unwrap();
        std::fs::create_dir(dir.join("media")).unwrap();
        let mut entries = list(&dir, None).unwrap();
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
    fn a_listing_names_no_hidden_entry_but_counts_each() {
        let dir = temp("hidden");
        std::fs::write(dir.join("mimetype"), b"x").unwrap();
        std::fs::write(dir.join(".envrc"), b"secret").unwrap();
        std::fs::create_dir(dir.join(".git")).unwrap();
        let path = dir.to_string_lossy().into_owned();
        let mut entries = list(&path, None).unwrap();
        entries.sort_by(|a, b| a.name.cmp(&b.name));
        let json = serde_json::to_value(&entries).unwrap();
        assert_eq!(
            json,
            serde_json::json!([
                {"name": ".", "kind": "other"},
                {"name": ".", "kind": "other"},
                {"name": "mimetype", "kind": "file", "size": 1}
            ])
        );
        assert!(list(&path, Some(2)).is_err(), "hidden entries count toward the limit");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_file_is_measured_and_read_in_ranges_clamped_to_its_end() {
        let dir = temp("range");
        let file = dir.join("a.wav");
        std::fs::write(&file, b"0123456789").unwrap();
        let path = file.as_path();
        assert_eq!(measure(path).unwrap(), Some(10));
        assert_eq!(measure(&dir.join("new.wav")).unwrap(), None, "a new file");
        assert!(measure(&dir).is_err(), "a folder is no file");
        assert_eq!(read_range(path, 2, 3).unwrap(), b"234");
        assert_eq!(read_range(path, 8, 100).unwrap(), b"89");
        assert_eq!(read_range(path, 10, 5).unwrap(), b"");
        assert_eq!(read_range(path, u64::MAX, u64::MAX).unwrap(), b"");
        assert!(read_range(&dir.join("new.wav"), 0, 1).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
