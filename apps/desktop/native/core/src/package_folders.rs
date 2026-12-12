// SPDX-License-Identifier: Apache-2.0
//! Files and package folders in the desktop app (docs/spec/gladdoc.md, Folder form): reading
//! and writing whole files, the listing, folder making and removal a package save needs, and
//! a granted file's size and a range of its bytes (so a large file is checked before it is
//! read whole). The shell's folder dialog grants the folder it returns; every command here is
//! confined to granted paths as they are.
use std::path::Path;

use serde::Serialize;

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
    let path = grants.check_folder(&path)?;
    entries_of(&path, limit)
}

/// A folder's entries, refused past `limit` while it is read: a package holds at most that
/// many, and a folder of millions is never collected (docs/spec/gladdoc.md). Every entry
/// counts and is listed: a link, a device or a name that is not UTF-8 is `other` (by its
/// lossy name), which the package code never reads, writes or removes, so a folder that holds
/// one is never taken for empty. A file comes with its size in bytes and a folder with 0, so
/// a package's limits hold before a file is read.
fn entries_of(folder: impl AsRef<Path>, limit: Option<usize>) -> Result<Vec<Entry>, String> {
    let path = folder.as_ref().display();
    let read = std::fs::read_dir(folder.as_ref()).map_err(|error| format!("Cannot list {path}: {error}"))?;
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
        // a hidden entry is not granted (desktop-file-access.md, Granted paths), but the
        // package code counts it for its limit and so as not to take the folder for empty
        if name.starts_with('.') {
            entries.push(Entry { name: ".".into(), kind: "other", size: None });
            continue;
        }
        let (kind, size) = match entry.file_type() {
            _ if odd => ("other", None),
            Ok(kind) if kind.is_dir() => ("directory", Some(0)),
            // the size lets the package reader refuse a file over its limits unread
            Ok(kind) if kind.is_file() => ("file", entry.metadata().ok().map(|meta| meta.len())),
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

fn measure(path: &Path) -> Result<Option<u64>, String> {
    match std::fs::metadata(path) {
        Ok(meta) if meta.is_file() => Ok(Some(meta.len())),
        Ok(_) => Err(format!("{} is not a file.", path.display())),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("Cannot read {}: {error}", path.display())),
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
    let create: crate::atomic_save::NewFile = |path, mode| open_without_links(path, Some(mode));
    crate::atomic_save::write_atomically_with(&grants.check(&path)?, bytes, create)
}

/// Opens a resolved path for reading, or creates it new with `mode`, refusing a symbolic link
/// anywhere in it, so a folder swapped for a link after the grant check fails the open
/// (desktop-file-access.md, Checked, then used). A read never waits (a pipe put where a file
/// was). Windows refuses no link here.
pub(crate) fn open_without_links(path: &Path, new_with_mode: Option<u32>) -> std::io::Result<std::fs::File> {
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let flags = libc::O_CLOEXEC
            | match new_with_mode {
                Some(_) => libc::O_WRONLY | libc::O_CREAT | libc::O_EXCL,
                None => libc::O_RDONLY | libc::O_NONBLOCK,
            };
        let mode = new_with_mode.unwrap_or(0);
        #[cfg(target_os = "linux")]
        match openat2_without_links(path, flags, mode) {
            // ENOSYS: a kernel before 5.6; EPERM: a seccomp filter that does not know the call
            Err(error) if matches!(error.raw_os_error(), Some(libc::ENOSYS | libc::EPERM)) => {}
            opened => return opened,
        }
        open_walking(path, flags, mode)
    }
    #[cfg(not(all(unix, not(target_os = "macos"))))]
    {
        let mut options = std::fs::OpenOptions::new();
        match new_with_mode {
            Some(_) => options.write(true).create_new(true),
            None => options.read(true),
        };
        #[cfg(target_os = "macos")]
        {
            use std::os::unix::fs::OpenOptionsExt;
            let wait = if new_with_mode.is_none() { libc::O_NONBLOCK } else { 0 };
            options.custom_flags(libc::O_NOFOLLOW_ANY | wait);
            if let Some(mode) = new_with_mode {
                options.mode(mode);
            }
        }
        options.open(path)
    }
}

#[cfg(unix)]
fn c_name(name: &std::ffi::OsStr) -> std::io::Result<std::ffi::CString> {
    use std::os::unix::ffi::OsStrExt;
    std::ffi::CString::new(name.as_bytes()).map_err(|_| std::io::ErrorKind::InvalidInput.into())
}

#[cfg(target_os = "linux")]
fn openat2_without_links(path: &Path, flags: libc::c_int, mode: u32) -> std::io::Result<std::fs::File> {
    use std::os::fd::FromRawFd;
    let name = c_name(path.as_os_str())?;
    // SAFETY: open_how is plain integers, for which zero is valid
    let mut how: libc::open_how = unsafe { std::mem::zeroed() };
    how.flags = flags as u64;
    how.mode = u64::from(mode);
    how.resolve = libc::RESOLVE_NO_SYMLINKS;
    // SAFETY: `name` is NUL-terminated and `how` complete, both alive for the call; a returned
    // descriptor is owned by the File alone
    let fd = unsafe {
        libc::syscall(libc::SYS_openat2, libc::AT_FDCWD, name.as_ptr(), &how, std::mem::size_of::<libc::open_how>())
    };
    if fd < 0 {
        return Err(std::io::Error::last_os_error());
    }
    Ok(unsafe { std::fs::File::from_raw_fd(fd as libc::c_int) })
}

/// Without `openat2`: from the root down, each folder opened relative to the one above without
/// following a link, then the file in the last one.
#[cfg(all(unix, not(target_os = "macos")))]
fn open_walking(path: &Path, flags: libc::c_int, mode: u32) -> std::io::Result<std::fs::File> {
    use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
    use std::path::Component;
    let open = |dir: libc::c_int, name: &std::ffi::OsStr, flags: libc::c_int| -> std::io::Result<OwnedFd> {
        let name = c_name(name)?;
        // SAFETY: `name` is NUL-terminated and alive for the call; the descriptor is owned
        let fd = unsafe { libc::openat(dir, name.as_ptr(), flags | libc::O_NOFOLLOW, mode as libc::c_uint) };
        if fd < 0 {
            return Err(std::io::Error::last_os_error());
        }
        Ok(unsafe { OwnedFd::from_raw_fd(fd) })
    };
    // O_PATH: a folder the user may pass through but not list (0711) still opens
    #[cfg(any(target_os = "linux", target_os = "android"))]
    let folder = libc::O_DIRECTORY | libc::O_PATH | libc::O_CLOEXEC;
    #[cfg(not(any(target_os = "linux", target_os = "android")))]
    let folder = libc::O_DIRECTORY | libc::O_RDONLY | libc::O_CLOEXEC;
    let mut parts = path.components();
    let (Some(Component::RootDir), Some(Component::Normal(file))) = (parts.next(), parts.next_back()) else {
        return Err(std::io::ErrorKind::InvalidInput.into());
    };
    let mut dir = open(libc::AT_FDCWD, std::ffi::OsStr::new("/"), folder)?;
    for part in parts {
        let Component::Normal(part) = part else { return Err(std::io::ErrorKind::InvalidInput.into()) };
        dir = open(dir.as_raw_fd(), part, folder)?;
    }
    open(dir.as_raw_fd(), file, flags).map(std::fs::File::from)
}

/// Opened as `read_at_most` opens, and read only when it is a regular file.
fn read_range(path: &Path, offset: u64, length: u64) -> Result<Vec<u8>, String> {
    use std::io::{Read, Seek, SeekFrom};
    let fail = |error: std::io::Error| format!("Cannot read {}: {error}", path.display());
    let mut file = open_without_links(path, None).map_err(fail)?;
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
    let resolved = grants.check_folder(&path)?;
    std::fs::create_dir_all(resolved).map_err(|error| format!("Cannot make {path}: {error}"))
}

/// A file, or an empty folder, inside a granted folder; never the folder itself. Never
/// recursive: a folder that is not empty (something came into it after the save listed it)
/// is left as it is, without an error (docs/spec/gladdoc.md, Ownership).
pub fn remove_path(grants: &Grants, path: String, kind: Option<String>, root: Option<String>) -> Result<(), String> {
    grants.check_folder(&path)?;
    if grants.is_granted_folder(&path) {
        return Err("A granted folder is not removed.".into());
    }
    if let Some(root) = &root {
        grants.check_folder(root)?;
    }
    // by the path as given, never as resolved: an entry that became a link is left, not its
    // target removed (desktop-file-access.md, Checked, then used)
    remove_entry(Path::new(&path), kind.as_deref(), root.as_deref().map(Path::new))
}

/// `kind` (`file`, `directory`): the entry is looked at again and removed only when it still
/// is a regular file (never a link) or a folder; anything else, or nothing there, is left.
/// `root`: the package folder the entry is in; every folder between it and the entry is
/// looked at again, not followed, and a link (or anything not a folder) there leaves the
/// entry: a subfolder swapped for a link after the save listed it never leads elsewhere.
fn remove_entry(path: &Path, kind: Option<&str>, root: Option<&Path>) -> Result<(), String> {
    let failed = |error: std::io::Error| format!("Cannot remove {}: {error}", path.display());
    if let Some(root) = root {
        let between = path
            .parent()
            .and_then(|parent| parent.strip_prefix(root).ok())
            .ok_or_else(|| format!("{} is not inside {}.", path.display(), root.display()))?;
        let mut at = root.to_path_buf();
        for part in between.components() {
            at.push(part);
            match std::fs::symlink_metadata(&at) {
                Ok(meta) if meta.is_dir() => {}
                _ => return Ok(()),
            }
        }
    }
    let meta = match std::fs::symlink_metadata(path) {
        Err(error) if kind.is_some() && error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        meta => meta.map_err(failed)?,
    };
    match kind {
        Some("file") if !meta.is_file() => return Ok(()),
        Some("directory") if !meta.is_dir() => return Ok(()),
        Some("file" | "directory") | None => {}
        Some(other) => return Err(format!("{other} is not a kind of entry.")),
    }
    if !meta.is_dir() {
        return std::fs::remove_file(path).map_err(failed);
    }
    match std::fs::remove_dir(path) {
        Err(_) if std::fs::read_dir(path).is_ok_and(|mut inside| inside.next().is_some()) => Ok(()),
        done => done.map_err(failed),
    }
}

/// A file's bytes, refused past `max` on the file as opened: opened without waiting (a pipe
/// put where a file was never blocks), read only when it is a regular file, and at most
/// `max + 1` bytes, whatever size was listed before (docs/spec/gladdoc.md, Package folders).
pub fn read_at_most(path: &Path, max: Option<u64>) -> Result<Vec<u8>, String> {
    use std::io::Read;
    let failed = |error: std::io::Error| format!("Cannot read {}: {error}", path.display());
    let file = open_without_links(path, None).map_err(failed)?;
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
    fn an_entry_that_changed_kind_is_left_by_remove_path() {
        let dir = std::env::temp_dir().join(format!("gladoffice-kind-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("y.png")).unwrap();
        std::fs::write(dir.join("old"), b"theirs").unwrap();
        // a file planned for removal is now a folder, a folder now a file: both are left
        remove_entry(&dir.join("y.png"), Some("file"), None).unwrap();
        remove_entry(&dir.join("old"), Some("directory"), None).unwrap();
        assert!(dir.join("y.png").is_dir());
        assert_eq!(std::fs::read(dir.join("old")).unwrap(), b"theirs");
        // a link is never a regular file to remove
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(dir.join("old"), dir.join("link")).unwrap();
            remove_entry(&dir.join("link"), Some("file"), None).unwrap();
            assert!(std::fs::symlink_metadata(dir.join("link")).is_ok());
        }
        // gone meanwhile: nothing to do
        remove_entry(&dir.join("missing"), Some("file"), None).unwrap();
        remove_entry(&dir.join("old"), Some("file"), None).unwrap();
        remove_entry(&dir.join("y.png"), Some("directory"), None).unwrap();
        assert!(!dir.join("old").exists() && !dir.join("y.png").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_removal_below_a_folder_that_became_a_link_is_skipped() {
        let dir = std::env::temp_dir().join(format!("gladoffice-parent-link-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let package = dir.join("report.gladdoc");
        std::fs::create_dir_all(package.join("parts/old")).unwrap();
        std::fs::create_dir_all(dir.join("assets")).unwrap();
        std::fs::write(dir.join("assets/cover.png"), b"the user's").unwrap();
        std::fs::write(package.join("parts/old/a.gdt"), b"x").unwrap();
        // media/ is swapped for a link to a sibling folder after the save listed it
        std::os::unix::fs::symlink(dir.join("assets"), package.join("media")).unwrap();
        remove_entry(&package.join("media/cover.png"), Some("file"), Some(&package)).unwrap();
        assert_eq!(std::fs::read(dir.join("assets/cover.png")).unwrap(), b"the user's");
        // a folder deeper down too, and one that is no folder any more
        std::fs::rename(package.join("parts/old"), dir.join("old")).unwrap();
        std::os::unix::fs::symlink(dir.join("old"), package.join("parts/old")).unwrap();
        remove_entry(&package.join("parts/old/a.gdt"), Some("file"), Some(&package)).unwrap();
        assert!(dir.join("old/a.gdt").exists());
        // a path outside the package is refused
        assert!(remove_entry(&dir.join("assets/cover.png"), Some("file"), Some(&package)).is_err());
        // through real folders the removal is made
        std::fs::create_dir_all(package.join("raw")).unwrap();
        std::fs::write(package.join("raw/x.xml"), b"x").unwrap();
        remove_entry(&package.join("raw/x.xml"), Some("file"), Some(&package)).unwrap();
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
    fn a_folder_that_is_not_empty_is_left_by_remove_path() {
        let dir = std::env::temp_dir().join(format!("gladoffice-remove-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("old")).unwrap();
        std::fs::create_dir_all(dir.join("empty")).unwrap();
        std::fs::write(dir.join("old/.keep"), b"a sync client's").unwrap();
        std::fs::write(dir.join("a.png"), b"x").unwrap();
        remove_entry(&dir.join("old"), Some("directory"), None).unwrap();
        assert!(dir.join("old/.keep").exists(), "never recursive");
        remove_entry(&dir.join("empty"), Some("directory"), None).unwrap();
        remove_entry(&dir.join("a.png"), None, None).unwrap();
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
        let grants = Grants::default();
        grants.grant_folder(&package.to_string_lossy());
        let file = grants.check(&package.join("media/a.png").to_string_lossy()).unwrap();
        let new = grants.check(&package.join("media/b.png").to_string_lossy()).unwrap();
        // the walk taken where openat2 is missing or blocked
        #[cfg(not(target_os = "macos"))]
        let walk = |path: &Path| open_walking(path, libc::O_RDONLY | libc::O_CLOEXEC, 0);
        #[cfg(not(target_os = "macos"))]
        assert!(walk(&file).is_ok());
        std::fs::rename(package.join("media"), dir.join("moved")).unwrap();
        std::os::unix::fs::symlink(&outside, package.join("media")).unwrap();
        assert!(read_at_most(&file, None).is_err());
        assert!(read_range(&file, 0, 4).is_err());
        #[cfg(not(target_os = "macos"))]
        assert!(walk(&file).is_err());
        assert!(write_file(&grants, new.to_string_lossy().into_owned(), b"x").is_err());
        let create: crate::atomic_save::NewFile = |path, mode| open_without_links(path, Some(mode));
        assert!(crate::atomic_save::write_atomically_with(&new, b"x", create).is_err());
        assert_eq!(std::fs::read_dir(&outside).unwrap().count(), 1, "nothing made outside");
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

    #[test]
    fn a_listing_gives_each_entrys_size_in_bytes_and_zero_for_a_folder() {
        let dir = temp("list");
        std::fs::write(dir.join("project.json"), b"{}\n").unwrap();
        std::fs::create_dir(dir.join("media")).unwrap();
        let mut entries = entries_of(&dir, None).unwrap();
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
        let mut entries = entries_of(&path, None).unwrap();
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
        assert!(entries_of(&path, Some(2)).is_err(), "hidden entries count toward the limit");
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
