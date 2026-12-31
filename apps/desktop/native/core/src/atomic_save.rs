// SPDX-License-Identifier: Apache-2.0
use std::ffi::OsString;
use std::fs::File;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

#[cfg(unix)]
use crate::atomic_save_unix::temporary_name;
use crate::folder::{Folder, Kind};

static NEXT_TEMPORARY: AtomicU64 = AtomicU64::new(0);
const MAX_TEMPORARY_ATTEMPTS: usize = 128;

/// ReplaceFileW is several steps (the old file moves aside, the new one moves in), and two at
/// once on one file fail or find it gone: the app's own replacements take turns.
#[cfg(windows)]
static REPLACING: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// Without the `u` of Unix, where a later save may remove it (atomic_save_unix.rs): here it can be
/// the only copy (`finish_after_removal`), and a shared folder can show it to a Unix computer.
#[cfg(not(unix))]
fn temporary_name(process: u32, number: u64, _document: &std::ffi::OsStr) -> OsString {
    format!(".gladoffice-save-{process}-{number}.tmp").into()
}

/// An invocation owns a path only after create_new has exclusively created it.
/// Close the handle before removal or replacement, including on Windows.
/// Every step after the folder is opened works in `dir` by name (desktop-file-access.md,
/// Checked, then used).
struct TemporaryFile {
    dir: Folder,
    name: OsString,
    target: OsString,
    path: PathBuf,
    file: Option<File>,
    owned: bool,
}

impl TemporaryFile {
    /// `checked`: the destination is a resolved path a grant check allowed, its folder opened
    /// refusing links; otherwise the app's own file, its folder opened as it is.
    fn create(destination: &Path, sequence: &AtomicU64, checked: bool) -> Result<Self, String> {
        let failed = |error: io::Error| format!("Cannot write {}: {error}", destination.display());
        let parent = destination.parent().unwrap_or_else(|| Path::new("."));
        let target = destination.file_name().ok_or_else(|| failed(io::ErrorKind::InvalidInput.into()))?.to_owned();
        let dir = if checked { Folder::open_checked(parent) } else { Folder::open(parent) }.map_err(failed)?;
        // replacing a file: owner-only until its permissions are copied, before any byte is
        // written, so a private file's bytes are never readable by others meanwhile; a new file
        // takes the system's default, as it ends up with. The app's own file may be a link to the
        // file it replaces; a checked destination is resolved and never followed.
        let replaced = dir.stat(&target, !checked).ok().filter(|stat| stat.kind == Kind::File);
        // the user's own read-only file is not replaced (Windows refuses it by itself)
        #[cfg(unix)]
        if checked && replaced.is_some() {
            dir.check_writable(&target).map_err(|error| cannot_write(destination, error))?;
        }
        let mode = if replaced.is_some() { 0o600 } else { 0o666 };
        for _ in 0..MAX_TEMPORARY_ATTEMPTS {
            // A bounded basename also supports destinations near NAME_MAX. The
            // sequence avoids sharing names between simultaneous saves; create_new
            // is the ownership check for stale files, other processes and symlinks.
            let name = temporary_name(std::process::id(), sequence.fetch_add(1, Ordering::Relaxed), &target);
            if name == target {
                continue;
            }
            let path = dir.path().join(&name);
            match dir.create_new(&name, mode) {
                Ok(file) => {
                    // from the same look as the mode above
                    #[cfg(unix)]
                    if let Some(replaced) = &replaced {
                        crate::atomic_save_unix::keep_attributes(&file, &dir, &target, replaced);
                    }
                    return Ok(Self {
                        dir,
                        name,
                        target,
                        path,
                        file: Some(file),
                        owned: true,
                    });
                }
                // Windows says "access denied", not "already exists", for a folder of that name
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists || dir.stat(&name, false).is_ok() => {
                    continue
                }
                Err(error) => return Err(cannot_write(destination, error)),
            }
        }
        Err(format!(
            "Cannot write {}: no unused temporary file name is available.",
            destination.display()
        ))
    }

    fn replace(mut self, destination: &Path, synced: bool) -> Result<(), String> {
        drop(self.file.take());
        #[cfg(windows)]
        let _turn = REPLACING.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        // On Windows an existing file is replaced with ReplaceFileW, which keeps its ACL and
        // attributes; a rename would give it the folder's inherited ones instead.
        #[cfg(windows)]
        if destination.is_file() {
            let mut first = true;
            loop {
                // a name of our own, so the old file never stays under one Windows chose
                // (error 1177 moves it aside and fails)
                let backup = self.unused_backup(&NEXT_TEMPORARY)?;
                let (code, error) = match windows_replace::replace_file(destination, &self.path, &backup) {
                    Ok(()) => {
                        self.owned = false;
                        remove_backup(&backup);
                        return Ok(());
                    }
                    Err(failure) => failure,
                };
                // looked at again, not followed: what is really there now
                let there = !matches!(
                    std::fs::symlink_metadata(destination),
                    Err(missing) if missing.kind() == io::ErrorKind::NotFound
                );
                if first && tried_again(code, there) {
                    first = false;
                    std::thread::sleep(PAUSE);
                    continue;
                }
                let acls = !there || windows_replace::volume_keeps_acls(destination);
                match after_replace_failure(code, there, acls) {
                    AfterReplaceFailure::PutInPlace => {
                        return self.finish_after_removal(destination, &backup, |from, to| std::fs::rename(from, to));
                    }
                    // the destination is still there: the save is refused, the temporary file
                    // removed (Drop)
                    AfterReplaceFailure::Refuse(Refusal::InUse) => {
                        return Err(refusal(FILE_IN_USE, &error, &backup));
                    }
                    AfterReplaceFailure::Refuse(Refusal::PermissionsNotKept) => {
                        return Err(refusal(PERMISSIONS_NOT_KEPT, &error, &backup));
                    }
                    // a volume without persistent ACLs that cannot replace: the rename below
                    // loses nothing
                    AfterReplaceFailure::Rename => break,
                }
            }
        }
        // A rename replaces existing files on Unix and Windows. Never
        // remove the destination first or fall back to a non-atomic copy.
        self.dir
            .rename(&self.name, &self.target)
            .map_err(|error| format!("Cannot replace {}: {error}", destination.display()))?;
        self.owned = false;
        // the name too is on the disk before the user is told: else a computer switched off now
        // comes back with the temporary file alone. A folder that cannot be synced still has it.
        #[cfg(unix)]
        if synced {
            let _ = self.dir.sync();
            crate::atomic_save_unix::remove_abandoned(&self.dir, &self.target);
        }
        #[cfg(not(unix))]
        let _ = synced;
        Ok(())
    }

    /// The destination is gone, or moved aside, and the new bytes are complete in the
    /// temporary file: renaming it into place finishes the save. The temporary file is no
    /// longer removed whatever happens: if the rename fails it holds the only copy of the
    /// saved document, so it is kept and named in the error, and so is the previous version if
    /// the replace moved it to `backup`; once the save is in place that backup is removed.
    #[cfg_attr(not(windows), allow(dead_code))]
    fn finish_after_removal(
        mut self,
        destination: &Path,
        backup: &Path,
        rename: impl FnOnce(&Path, &Path) -> io::Result<()>,
    ) -> Result<(), String> {
        drop(self.file.take());
        self.owned = false;
        rename(&self.path, destination).map_err(|error| {
            format!(
                "Cannot replace {}: {error}; the saved document is in {}{}",
                destination.display(),
                self.path.display(),
                previous_version(backup)
            )
        })?;
        remove_backup(backup);
        Ok(())
    }

    /// The name ReplaceFileW moves the old file to: unused, and not created here (an antivirus
    /// scan of a fresh empty file could make the replace itself fail). Its rename does not
    /// follow a link planted there meanwhile.
    #[cfg_attr(not(windows), allow(dead_code))]
    fn unused_backup(&self, sequence: &AtomicU64) -> Result<PathBuf, String> {
        (0..MAX_TEMPORARY_ATTEMPTS)
            .map(|_| own_name(sequence, "old"))
            .find(|name| {
                *name != self.target
                    && matches!(self.dir.stat(name, false), Err(missing) if missing.kind() == io::ErrorKind::NotFound)
            })
            .map(|name| self.dir.path().join(name))
            .ok_or_else(|| {
                let target = self.dir.path().join(&self.target);
                format!("Cannot write {}: no unused temporary file name is available.", target.display())
            })
    }
}

/// A name for a save's own file beside the destination.
fn own_name(sequence: &AtomicU64, extension: &str) -> OsString {
    let number = sequence.fetch_add(1, Ordering::Relaxed);
    format!(".gladoffice-save-{}-{number}.{extension}", std::process::id()).into()
}

/// How long a scanner, indexer, previewer or sync client gets to let go of a file.
#[cfg_attr(not(windows), allow(dead_code))]
const PAUSE: std::time::Duration = std::time::Duration::from_millis(100);

/// Whether a failed ReplaceFileW is tried once more after `PAUSE`: the destination is still
/// there and the error is what a program holding one of the files for a moment gives (access
/// denied, a sharing or lock violation, 1176).
#[cfg_attr(not(windows), allow(dead_code))]
fn tried_again(code: Option<u32>, there: bool) -> bool {
    there && matches!(code, Some(5 | 32 | 33 | 1176))
}

/// "; the previous version is in <backup>" when the replace moved the old file there.
#[cfg_attr(not(windows), allow(dead_code))]
fn previous_version(backup: &Path) -> String {
    match std::fs::symlink_metadata(backup) {
        Ok(_) => format!("; the previous version is in {}", backup.display()),
        Err(_) => String::new(),
    }
}

/// A refused save's error. A previous version the replace moved aside is never removed here (a
/// sync client may have put a file back at the destination meanwhile): it is named, and the
/// refusal's code left out, as the app shows a coded one in its own words, without the name.
#[cfg_attr(not(windows), allow(dead_code))]
fn refusal(start: &str, error: &str, backup: &Path) -> String {
    let previous = previous_version(backup);
    let start = match start.split_once(": ") {
        Some((_, text)) if !previous.is_empty() => text,
        _ => start,
    };
    format!("{start} ({error}){previous}")
}

/// Removes the old file a complete replace moved aside: tried once more when something still
/// holds it, then left and logged, as the save itself succeeded.
#[cfg_attr(not(windows), allow(dead_code))]
fn remove_backup(backup: &Path) {
    let gone = || match std::fs::remove_file(backup) {
        Ok(()) => true,
        Err(error) => error.kind() == io::ErrorKind::NotFound,
    };
    if gone() {
        return;
    }
    std::thread::sleep(PAUSE);
    if !gone() {
        eprintln!("GladOffice: the save is complete; the previous version is left in {}", backup.display());
    }
}

/// The start of a save's refusal when the replaced file's permissions cannot be kept: the
/// desktop adapter (packages/platform/src/desktop.ts) shows it in the user's language.
#[cfg_attr(not(windows), allow(dead_code))]
pub const PERMISSIONS_NOT_KEPT: &str =
    "permissions-not-kept: This file's permissions can't be kept — save under another name.";

/// The start of a save's refusal when another program holds the file (a sharing violation
/// or a lock): shown by the desktop adapter in the user's language.
#[cfg_attr(not(windows), allow(dead_code))]
pub const FILE_IN_USE: &str = "file-in-use: The file is in use by another program — try again.";

/// The start of a save's refusal when the file or its folder is read-only: shown by the desktop
/// adapter in the user's language.
const PERMISSION_DENIED: &str = "permission-denied: ";

/// The start of a save's refusal when the disk, or the user's share of it, is full: shown likewise.
const DISK_FULL: &str = "disk-full: ";

/// A failed write, by the document's own name, never its temporary file's.
fn cannot_write(destination: &Path, error: io::Error) -> String {
    let start = match error.kind() {
        io::ErrorKind::PermissionDenied | io::ErrorKind::ReadOnlyFilesystem => PERMISSION_DENIED,
        io::ErrorKind::StorageFull | io::ErrorKind::QuotaExceeded => DISK_FULL,
        _ => "",
    };
    format!("{start}Cannot write {}: {error}", destination.display())
}

/// What a failed ReplaceFileW (Windows) leaves the save to do (`after_replace_failure`).
#[derive(Debug, PartialEq, Eq)]
#[cfg_attr(not(windows), allow(dead_code))]
enum AfterReplaceFailure {
    /// no destination is there any more (ReplaceFileW moved it aside, error 1177, or it was
    /// gone): the temporary file is put in its place, kept and
    /// named if that fails (`finish_after_removal`)
    PutInPlace,
    /// a volume without persistent ACLs that cannot replace (1, 50, 87): nothing for a plain
    /// rename to lose
    Rename,
    /// the destination is still there with what a rename would drop
    Refuse(Refusal),
}

#[derive(Debug, PartialEq, Eq)]
#[cfg_attr(not(windows), allow(dead_code))]
enum Refusal {
    /// another program holds a file: ERROR_SHARING_VIOLATION, ERROR_LOCK_VIOLATION, or
    /// ERROR_UNABLE_TO_MOVE_REPLACEMENT (1176), which with a backup name leaves both files as
    /// they were (a scanner or sync client holding the new one)
    InUse,
    /// anything else: the file's ACL and streams would be dropped
    PermissionsNotKept,
}

/// What a failed ReplaceFileW leaves the save to do, by its Win32 error code (None: not a
/// Win32 failure), whether the destination is still there (looked at again after the
/// failure, never trusted from the code) and whether its volume keeps ACLs.
#[cfg_attr(not(windows), allow(dead_code))]
fn after_replace_failure(code: Option<u32>, there: bool, volume_keeps_acls: bool) -> AfterReplaceFailure {
    if !there {
        return AfterReplaceFailure::PutInPlace;
    }
    match code {
        Some(1 | 50 | 87) if !volume_keeps_acls => AfterReplaceFailure::Rename,
        Some(32 | 33 | 1176) => AfterReplaceFailure::Refuse(Refusal::InUse),
        _ => AfterReplaceFailure::Refuse(Refusal::PermissionsNotKept),
    }
}

/// The Win32 error code of an HRESULT, only for a Win32 failure (0x8007xxxx).
#[cfg_attr(not(windows), allow(dead_code))]
fn win32_code(hresult: i32) -> Option<u32> {
    let value = hresult as u32;
    (value >> 16 == 0x8007).then_some(value & 0xffff)
}

/// An absolute Windows path as a verbatim (`\\?\`) one, which no Win32 call shortens or
/// misreads past 260 characters: `C:\…` → `\\?\C:\…`, `\\server\share\…` →
/// `\\?\UNC\server\share\…`, `/` turned into `\`; one already verbatim is kept.
pub(crate) fn verbatim(absolute: &str) -> String {
    let path = absolute.replace('/', "\\");
    if path.starts_with(r"\\?\") {
        path
    } else if let Some(unc) = path.strip_prefix(r"\\") {
        format!(r"\\?\UNC\{unc}")
    } else {
        format!(r"\\?\{path}")
    }
}

#[cfg(windows)]
pub(crate) use windows_replace::wide;

/// ReplaceFileW (Windows): the replaced file's ACL, attributes and streams are kept.
#[cfg(windows)]
mod windows_replace {
    use std::os::windows::ffi::OsStrExt;
    use std::os::windows::fs::OpenOptionsExt;
    use std::os::windows::io::AsRawHandle;
    use std::path::Path;
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::Storage::FileSystem::{
        GetVolumeInformationByHandleW, ReplaceFileW, REPLACE_FILE_FLAGS,
    };

    /// the volume flag of persistent ACLs (winnt.h; the windows crate has it in
    /// Win32_System_SystemServices, a feature not taken for one constant)
    const FILE_PERSISTENT_ACLS: u32 = 0x0000_0008;

    /// the path as a NUL-terminated verbatim (`\\?\`) UTF-16 string
    pub(crate) fn wide(path: &Path) -> Vec<u16> {
        let absolute = std::path::absolute(path).unwrap_or_else(|_| path.to_path_buf());
        // a path that is not valid Unicode is passed as it is
        let text = match absolute.to_str() {
            Some(text) => std::ffi::OsString::from(super::verbatim(text)),
            None => absolute.into_os_string(),
        };
        text.encode_wide().chain(std::iter::once(0)).collect()
    }

    /// Whether the volume holding `path` keeps ACLs (FILE_PERSISTENT_ACLS); when it cannot be
    /// told, it is taken to keep them, so nothing is renamed over unasked.
    pub fn volume_keeps_acls(path: &Path) -> bool {
        // opened with no access rights: enough to ask its volume, even where it cannot be read
        let Ok(file) = std::fs::OpenOptions::new().access_mode(0).open(path) else { return true };
        let mut flags = 0u32;
        // SAFETY: a valid open handle for the call's duration; only the flags are asked for
        let asked = unsafe {
            GetVolumeInformationByHandleW(
                HANDLE(file.as_raw_handle()),
                None,
                None,
                None,
                Some(&mut flags as *mut u32),
                None,
            )
        };
        asked.is_err() || flags & FILE_PERSISTENT_ACLS != 0
    }

    /// Ok, or the Win32 error code (None: not a Win32 failure) and the error's text
    pub fn replace_file(destination: &Path, replacement: &Path, backup: &Path) -> Result<(), (Option<u32>, String)> {
        let (replaced, with, aside) = (wide(destination), wide(replacement), wide(backup));
        // SAFETY: the three strings are NUL-terminated UTF-16 buffers that outlive the call; no
        // flags, no reserved pointers
        let result = unsafe {
            ReplaceFileW(
                PCWSTR(replaced.as_ptr()),
                PCWSTR(with.as_ptr()),
                PCWSTR(aside.as_ptr()),
                REPLACE_FILE_FLAGS(0),
                None,
                None,
            )
        };
        result.map_err(|error| (super::win32_code(error.code().0), error.message()))
    }
}

impl Drop for TemporaryFile {
    fn drop(&mut self) {
        drop(self.file.take());
        if self.owned {
            let _ = self.dir.remove(&self.name, false);
        }
    }
}

/// Publish complete bytes by replacing the destination with an owned sibling.
/// Failure before replacement leaves the previous destination untouched.
pub fn write_atomically(path: &Path, bytes: &[u8]) -> Result<(), String> {
    write_with(path, false, true, |file| file.write_all(bytes))
}

/// `write_atomically` for a note that may be lost: it never waits for the disk.
pub(crate) fn write_unsynced(path: &Path, bytes: &[u8]) -> Result<(), String> {
    write_with(path, false, false, |file| file.write_all(bytes))
}

/// `write_atomically` for a resolved path a grant check allowed: its folder is opened refusing
/// links and every step works in it (desktop-file-access.md, Checked, then used).
pub(crate) fn write_checked(path: &Path, bytes: &[u8]) -> Result<(), String> {
    // a folder save's staged copy only holds room: it is removed before its file is replaced
    // (packages/platform/src/folder-writes.ts)
    let staged = path.file_name().is_some_and(|name| name.to_string_lossy().starts_with(".gladoffice-save-"));
    write_with(path, true, !staged, |file| file.write_all(bytes))
}

fn write_with(
    path: &Path,
    checked: bool,
    synced: bool,
    write: impl FnOnce(&mut File) -> io::Result<()>,
) -> Result<(), String> {
    let mut temporary = TemporaryFile::create(path, &NEXT_TEMPORARY, checked)?;
    #[cfg(not(unix))]
    temporary.keep_permissions(path);
    let file = temporary.file.as_mut().expect("new temporary file has an open handle");
    write(file).and_then(|()| if synced { sync(file) } else { Ok(()) }).map_err(|error| cannot_write(path, error))?;
    temporary.replace(path, synced)
}

/// The bytes are on the disk before the file takes its name: a file system may write the name
/// first, and a computer switched off in between then has an empty or cut file there.
fn sync(file: &File) -> io::Result<()> {
    #[cfg(unix)]
    const CANNOT: &[i32] = &[libc::EINVAL, libc::ENOSYS, libc::ENOTSUP, libc::EOPNOTSUPP, libc::ENOTTY];
    // ERROR_INVALID_FUNCTION, ERROR_NOT_SUPPORTED, ERROR_INVALID_PARAMETER
    #[cfg(windows)]
    const CANNOT: &[i32] = &[1, 50, 87];
    match file.sync_all() {
        // a volume that knows no such request (some network shares) still takes the save
        Err(error) if error.raw_os_error().is_some_and(|code| CANNOT.contains(&code)) => Ok(()),
        done => done,
    }
}

// The replacement takes the destination's permissions, so a private (0600) file
// stays private and a script stays executable. Best effort: a file system without
// permission bits keeps its defaults. On Unix `TemporaryFile::create` copies them. Windows
// only has the read-only attribute, and a read-only destination refuses the replacement
// anyway; a read-only temporary file could then not be removed, so it is left writable.
#[cfg(not(unix))]
impl TemporaryFile {
    fn keep_permissions(&self, destination: &Path) {
        let (Ok(metadata), Some(file)) = (std::fs::metadata(destination), &self.file) else { return };
        let permissions = metadata.permissions();
        if metadata.is_file() && !permissions.readonly() {
            let _ = file.set_permissions(permissions);
        }
    }
}

#[cfg(test)]
mod tests {
    // Path comes from the module itself
    use super::*;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicUsize, Ordering};

    static NEXT_TEST: AtomicUsize = AtomicUsize::new(0);

    struct Scratch(PathBuf);
    impl Scratch {
        fn new() -> Self {
            let directory = std::env::temp_dir().join(format!(
                "gladoffice-save-test-{}-{}",
                std::process::id(),
                NEXT_TEST.fetch_add(1, Ordering::Relaxed)
            ));
            std::fs::create_dir(&directory).unwrap();
            Self(directory)
        }
        fn path(&self, name: &str) -> PathBuf {
            self.0.join(name)
        }
        fn temporary(&self, number: u64) -> PathBuf {
            self.0.join(temporary_name(std::process::id(), number, "document.txt".as_ref()))
        }
        fn entries(&self) -> Vec<String> {
            let mut names: Vec<_> = std::fs::read_dir(&self.0)
                .unwrap()
                .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
                .collect();
            names.sort();
            names
        }
    }
    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    /// The app killed in the middle of a save: this test runs itself again as the writer, which
    /// the system ends at the 4,096th byte of its file.
    #[cfg(unix)]
    #[test]
    fn a_save_killed_in_the_middle_leaves_the_earlier_document() {
        const TARGET: &str = "GLADOFFICE_TEST_KILLED_SAVE";
        if let Some(path) = std::env::var_os(TARGET) {
            let limit = |most| libc::rlimit { rlim_cur: most, rlim_max: most };
            // SAFETY: plain integers for this process alone; no core file is left behind
            unsafe {
                libc::setrlimit(libc::RLIMIT_CORE, &limit(0));
                libc::setrlimit(libc::RLIMIT_FSIZE, &limit(4096));
            }
            let _ = write_atomically(Path::new(&path), &[b'n'; 100_000]);
            return;
        }
        let scratch = Scratch::new();
        let path = scratch.path("document.txt");
        std::fs::write(&path, b"original").unwrap();
        let ended = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "atomic_save::tests::a_save_killed_in_the_middle_leaves_the_earlier_document"])
            .env(TARGET, &path)
            .output()
            .unwrap();
        assert_eq!(std::os::unix::process::ExitStatusExt::signal(&ended.status), Some(libc::SIGXFSZ));
        assert_eq!(std::fs::read(&path).unwrap(), b"original");
        let cut = scratch.entries().into_iter().find(|name| name.ends_with(".tmp")).unwrap();
        assert_eq!(std::fs::metadata(scratch.path(&cut)).unwrap().len(), 4096);
    }

    /// Bytes that did not reach the disk never take the document's place: the handle put in
    /// here cannot be synced (EBADF), as a disk that fails.
    #[cfg(target_os = "linux")]
    #[test]
    fn a_save_is_on_the_disk_before_it_takes_the_documents_place() {
        use std::os::unix::fs::OpenOptionsExt;
        let scratch = Scratch::new();
        let path = scratch.path("document.txt");
        std::fs::write(&path, b"original").unwrap();
        let refused = write_with(&path, false, true, |file| {
            file.write_all(b"new")?;
            *file = std::fs::OpenOptions::new().read(true).custom_flags(libc::O_PATH).open(&path)?;
            Ok(())
        });
        assert!(refused.is_err());
        assert_eq!(std::fs::read(&path).unwrap(), b"original");
        assert_eq!(scratch.entries(), ["document.txt"]);
    }

    #[test]
    fn creates_and_replaces_complete_documents() {
        let scratch = Scratch::new();
        let path = scratch.path("document.txt");
        write_atomically(&path, b"first").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"first");
        write_atomically(&path, b"second").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"second");
        write_atomically(&path, b"").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"");
        assert_eq!(scratch.entries(), ["document.txt"]);
    }

    #[test]
    fn failed_replacement_preserves_the_destination() {
        let scratch = Scratch::new();
        let path = scratch.path("document.txt");
        std::fs::create_dir(&path).unwrap();
        std::fs::write(path.join("original"), b"original").unwrap();
        let error = write_atomically(&path, b"saved document").unwrap_err();
        assert!(error.starts_with("Cannot replace "), "{error}");
        assert_eq!(std::fs::read(path.join("original")).unwrap(), b"original");
        assert_eq!(scratch.entries(), ["document.txt"]);
    }

    #[cfg(unix)]
    #[test]
    fn replacement_keeps_the_destination_permissions() {
        use std::os::unix::fs::PermissionsExt;
        let scratch = Scratch::new();
        let mode = |path: &Path| std::fs::metadata(path).unwrap().permissions().mode() & 0o7777;
        for (name, original) in [("private.txt", 0o600), ("script.sh", 0o755)] {
            let path = scratch.path(name);
            std::fs::write(&path, b"original").unwrap();
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(original)).unwrap();
            write_atomically(&path, b"saved").unwrap();
            assert_eq!(std::fs::read(&path).unwrap(), b"saved");
            assert_eq!(mode(&path), original, "{name}");
        }
    }

    /// Windows: the destination's own ACL entries survive the replacement (ReplaceFileW), as a
    /// rename would replace them with the folder's inherited ones
    /// an explicit (not inherited) entry on `path`: Everyone (S-1-1-0) may read, by SID, any
    /// locale
    #[cfg(windows)]
    fn grant_everyone_read(path: &Path) {
        let granted = std::process::Command::new("icacls")
            .arg(path)
            .arg("/grant")
            .arg("*S-1-1-0:(R)")
            .status()
            .unwrap();
        assert!(granted.success());
    }

    /// whether `path`'s ACL has an allow entry for Everyone (WD) of its own, not inherited
    /// (no ID flag), from its SDDL as icacls saves it (UTF-16LE) into `scratch`
    #[cfg(windows)]
    fn has_explicit_everyone(scratch: &Scratch, path: &Path) -> (bool, String) {
        let out = scratch.path("acl.txt");
        let saved = std::process::Command::new("icacls").arg(path).arg("/save").arg(&out).status().unwrap();
        assert!(saved.success());
        let bytes = std::fs::read(&out).unwrap();
        let _ = std::fs::remove_file(&out);
        let units: Vec<u16> = bytes.chunks_exact(2).map(|pair| u16::from_le_bytes([pair[0], pair[1]])).collect();
        let sddl = String::from_utf16_lossy(&units);
        let found = sddl.split('(').filter_map(|ace| ace.split(')').next()).any(|ace| {
            let fields: Vec<&str> = ace.split(';').collect();
            fields.len() == 6 && fields[0] == "A" && !fields[1].contains("ID") && fields[5] == "WD"
        });
        (found, sddl)
    }

    #[cfg(windows)]
    #[test]
    fn replacement_keeps_the_destinations_acl() {
        let scratch = Scratch::new();
        let path = scratch.path("shared.txt");
        std::fs::write(&path, b"original").unwrap();
        grant_everyone_read(&path);
        let (before, sddl) = has_explicit_everyone(&scratch, &path);
        assert!(before, "{sddl}");
        write_atomically(&path, b"saved").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"saved");
        let (after, sddl) = has_explicit_everyone(&scratch, &path);
        assert!(after, "{sddl}");
        assert_eq!(scratch.entries(), ["shared.txt"]);
    }

    /// Windows: a document whose own path is under 260 characters but whose temporary file's
    /// path is over: its ACL is kept, or the save is refused, never dropped by a rename
    #[cfg(windows)]
    #[test]
    fn a_long_temporary_path_never_drops_the_destinations_acl() {
        let scratch = Scratch::new();
        // one folder whose own path is 235 characters: the document's is about 241, its
        // temporary file's (`.gladoffice-save-<pid>-<n>.tmp`) past 260
        let base = scratch.0.as_os_str().len();
        let folder = scratch.0.join("d".repeat(235usize.saturating_sub(base + 1).max(1)));
        std::fs::create_dir(&folder).unwrap();
        let path = folder.join("a.txt");
        assert!(path.as_os_str().len() < 255, "{}", path.display());
        assert!(folder.as_os_str().len() + 1 + ".gladoffice-save-0-0.tmp".len() >= 260);
        std::fs::write(&path, b"original").unwrap();
        grant_everyone_read(&path);
        match write_atomically(&path, b"saved") {
            Ok(()) => {
                assert_eq!(std::fs::read(&path).unwrap(), b"saved");
                let (kept, sddl) = has_explicit_everyone(&scratch, &path);
                assert!(kept, "{sddl}");
            }
            Err(error) => {
                assert!(error.starts_with(PERMISSIONS_NOT_KEPT), "{error}");
                assert_eq!(std::fs::read(&path).unwrap(), b"original");
            }
        }
    }

    /// a ReplaceFileW failure falls back to a plain rename only where nothing can be lost: a
    /// destination that is gone (whatever the code said) gets the temporary file put in its
    /// place; one still there is renamed over only on a volume without persistent ACLs, for
    /// the codes of a volume that cannot replace (1, 50, 87); otherwise the save is refused,
    /// a file in use (32, 33) with its own words
    #[test]
    fn a_replace_failure_falls_back_only_where_nothing_can_be_lost() {
        use AfterReplaceFailure::{PutInPlace, Refuse, Rename};
        for code in [Some(2), Some(3), Some(1176), Some(1177), Some(5), None] {
            assert_eq!(after_replace_failure(code, false, true), PutInPlace, "{code:?}");
        }
        for code in [Some(2), Some(3), Some(5), Some(1175), Some(1), Some(50), Some(87), None] {
            assert_eq!(after_replace_failure(code, true, true), Refuse(Refusal::PermissionsNotKept), "{code:?}");
        }
        // 1176 with a backup name and the destination still there: something held the new file
        for code in [Some(32), Some(33), Some(1176)] {
            assert_eq!(after_replace_failure(code, true, true), Refuse(Refusal::InUse), "{code:?}");
            assert_eq!(after_replace_failure(code, true, false), Refuse(Refusal::InUse), "{code:?}");
        }
        for code in [Some(1), Some(50), Some(87)] {
            assert_eq!(after_replace_failure(code, true, false), Rename, "{code:?}");
        }
        assert_eq!(after_replace_failure(Some(5), true, false), Refuse(Refusal::PermissionsNotKept));
        assert!(PERMISSIONS_NOT_KEPT.starts_with("permissions-not-kept:"));
        assert!(FILE_IN_USE.starts_with("file-in-use:"));
    }

    /// what a scanner or sync client holding a file for a moment gives is tried once more
    #[test]
    fn a_replace_that_met_a_held_file_is_tried_once_more() {
        for code in [Some(5), Some(32), Some(33), Some(1176)] {
            assert!(tried_again(code, true), "{code:?}");
            assert!(!tried_again(code, false), "{code:?}");
        }
        for code in [Some(1), Some(87), Some(1175), Some(1177), None] {
            assert!(!tried_again(code, true), "{code:?}");
        }
    }

    /// only a Win32 HRESULT (facility 7, 0x8007xxxx) carries a Win32 error code
    #[test]
    fn a_win32_code_is_read_only_from_a_win32_hresult() {
        assert_eq!(win32_code(0x8007_0005_u32 as i32), Some(5));
        assert_eq!(win32_code(0x8007_0498_u32 as i32), Some(1176));
        assert_eq!(win32_code(0x8004_0003_u32 as i32), None);
        assert_eq!(win32_code(0), None);
    }

    /// ReplaceFileW takes verbatim (`\\?\`) paths, so a long path is never misread as missing
    #[test]
    fn replace_paths_are_verbatim() {
        assert_eq!(verbatim(r"C:\Users\me\a.txt"), r"\\?\C:\Users\me\a.txt");
        assert_eq!(verbatim("C:/Users/me/a.txt"), r"\\?\C:\Users\me\a.txt");
        assert_eq!(verbatim(r"\\server\share\a.txt"), r"\\?\UNC\server\share\a.txt");
        assert_eq!(verbatim(r"\\?\C:\a.txt"), r"\\?\C:\a.txt");
        assert_eq!(verbatim(r"\\?\UNC\server\share\a.txt"), r"\\?\UNC\server\share\a.txt");
    }

    /// Windows' ReplaceFileW may remove the destination, or move it aside, and still fail
    /// (error 1177): the complete temporary file is then renamed into place, and if that fails
    /// too it is kept and named in the error, never removed, and so is the previous version
    #[test]
    fn a_temporary_file_that_cannot_be_renamed_in_after_the_destination_went_is_kept() {
        let scratch = Scratch::new();
        let path = scratch.path("document.txt");
        let mut temporary = TemporaryFile::create(&path, &AtomicU64::new(0), false).unwrap();
        temporary.file.as_mut().unwrap().write_all(b"saved").unwrap();
        let kept = temporary.path.clone();
        let previous = temporary.unused_backup(&AtomicU64::new(0)).unwrap();
        std::fs::write(&previous, b"previous").unwrap();
        let error = temporary
            .finish_after_removal(&path, &previous, |_, _| Err(io::Error::other("injected rename failure")))
            .unwrap_err();
        assert!(error.contains("injected rename failure"), "{error}");
        assert!(error.contains(&kept.display().to_string()), "{error}");
        assert_eq!(std::fs::read(&kept).unwrap(), b"saved");
        assert!(error.contains(&previous.display().to_string()), "{error}");
        assert_eq!(std::fs::read(&previous).unwrap(), b"previous");
        // the destination went another way: no backup file, so none is named
        std::fs::remove_file(&previous).unwrap();
        let temporary = TemporaryFile::create(&path, &AtomicU64::new(10), false).unwrap();
        let error = temporary
            .finish_after_removal(&path, &previous, |_, _| Err(io::Error::other("injected rename failure")))
            .unwrap_err();
        assert!(!error.contains("previous version"), "{error}");
    }

    /// error 1177: ReplaceFileW moved the old file to the backup name and failed; once the
    /// temporary file is renamed in, that backup goes and only the document is left
    #[test]
    fn a_moved_aside_old_file_is_removed_once_the_save_is_in_place() {
        let scratch = Scratch::new();
        let path = scratch.path("document.txt");
        std::fs::write(&path, b"previous").unwrap();
        let temporary = TemporaryFile::create(&path, &AtomicU64::new(0), false).unwrap();
        std::fs::write(&temporary.path, b"saved").unwrap();
        let backup = temporary.unused_backup(&AtomicU64::new(0)).unwrap();
        std::fs::rename(&path, &backup).unwrap();
        temporary.finish_after_removal(&path, &backup, |from, to| std::fs::rename(from, to)).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"saved");
        assert_eq!(scratch.entries(), ["document.txt"]);
    }

    /// the backup name ReplaceFileW gets is not created beforehand and never one already there
    #[test]
    fn a_backup_name_is_unused_and_never_created() {
        let scratch = Scratch::new();
        let taken = scratch.path(&format!(".gladoffice-save-{}-0.old", std::process::id()));
        std::fs::write(&taken, b"someone else's").unwrap();
        let temporary = TemporaryFile::create(&scratch.path("document.txt"), &AtomicU64::new(0), false).unwrap();
        let backup = temporary.unused_backup(&AtomicU64::new(0)).unwrap();
        assert_ne!(backup, taken);
        assert_eq!(backup.extension(), Some("old".as_ref()), "{backup:?}");
        assert!(std::fs::symlink_metadata(&backup).is_err());
        assert_eq!(std::fs::read(&taken).unwrap(), b"someone else's");
    }

    /// a refused save never removes a previous version the replace moved aside: it is named
    #[test]
    fn a_refusal_keeps_and_names_a_previous_version_the_replace_moved_aside() {
        let scratch = Scratch::new();
        let backup = scratch.path("moved.old");
        assert_eq!(refusal(FILE_IN_USE, "denied", &backup), format!("{FILE_IN_USE} (denied)"));
        std::fs::write(&backup, b"previous").unwrap();
        let message = refusal(FILE_IN_USE, "denied", &backup);
        // without its code: the app shows a coded refusal in its own words, which name no file
        assert!(message.starts_with("The file is in use by another program"), "{message}");
        assert!(message.contains(&backup.display().to_string()), "{message}");
        assert_eq!(std::fs::read(&backup).unwrap(), b"previous");
    }

    /// the bytes of a private file are never readable by others, not even in its temporary file
    #[cfg(unix)]
    #[test]
    fn a_private_files_bytes_are_written_only_into_a_private_temporary_file() {
        use std::os::unix::fs::PermissionsExt;
        let scratch = Scratch::new();
        let path = scratch.path("private.txt");
        std::fs::write(&path, b"original").unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
        let mut seen = None;
        write_with(&path, false, true, |file| {
            seen = Some(file.metadata()?.permissions().mode() & 0o777);
            file.write_all(b"saved")
        })
        .unwrap();
        assert_eq!(seen, Some(0o600));
        assert_eq!(std::fs::read(&path).unwrap(), b"saved");
    }

    /// the app's own file may be a link to a private file: the save keeps it private
    #[cfg(unix)]
    #[test]
    fn an_app_file_that_is_a_link_to_a_private_file_stays_private() {
        use std::os::unix::fs::PermissionsExt;
        let scratch = Scratch::new();
        let (private, link) = (scratch.path("private.json"), scratch.path("link.json"));
        std::fs::write(&private, b"original").unwrap();
        std::fs::set_permissions(&private, std::fs::Permissions::from_mode(0o600)).unwrap();
        std::os::unix::fs::symlink(&private, &link).unwrap();
        write_atomically(&link, b"saved").unwrap();
        assert_eq!(std::fs::read(&link).unwrap(), b"saved");
        assert_eq!(std::fs::symlink_metadata(&link).unwrap().permissions().mode() & 0o7777, 0o600);
    }

    /// a checked save works in the folder it opened: a folder swapped for a link while the
    /// bytes are written gets neither the rename nor the cleanup
    #[cfg(unix)]
    #[test]
    fn a_checked_save_stays_in_the_folder_it_opened() {
        use std::os::unix::fs::PermissionsExt;
        let scratch = Scratch::new();
        let root = std::fs::canonicalize(&scratch.0).unwrap();
        let (folder, outside) = (root.join("folder"), root.join("outside"));
        std::fs::create_dir(&folder).unwrap();
        std::fs::create_dir(&outside).unwrap();
        std::fs::write(folder.join("a.txt"), b"mine").unwrap();
        std::fs::set_permissions(folder.join("a.txt"), std::fs::Permissions::from_mode(0o640)).unwrap();
        std::fs::write(outside.join("a.txt"), b"theirs").unwrap();
        let swap = |moved: &str| {
            std::fs::rename(&folder, root.join(moved)).unwrap();
            std::os::unix::fs::symlink(&outside, &folder).unwrap();
        };
        write_with(&folder.join("a.txt"), true, true, |file| {
            swap("moved");
            file.write_all(b"saved")
        })
        .unwrap();
        assert_eq!(std::fs::read(root.join("moved/a.txt")).unwrap(), b"saved");
        let mode = std::fs::metadata(root.join("moved/a.txt")).unwrap().permissions().mode() & 0o7777;
        assert_eq!(mode, 0o640);
        // a write that fails after the swap removes its temporary file from the folder it opened
        std::fs::remove_file(&folder).unwrap();
        std::fs::create_dir(&folder).unwrap();
        let error = write_with(&folder.join("a.txt"), true, true, |_| {
            swap("moved-again");
            Err(io::Error::other("injected"))
        })
        .unwrap_err();
        assert!(error.contains("injected"), "{error}");
        assert_eq!(std::fs::read_dir(root.join("moved-again")).unwrap().count(), 0);
        let mut left: Vec<_> = std::fs::read_dir(&outside).unwrap().map(|entry| entry.unwrap().file_name()).collect();
        left.sort();
        assert_eq!(left, ["a.txt"]);
        assert_eq!(std::fs::read(outside.join("a.txt")).unwrap(), b"theirs");
        // and a checked save refuses a folder that is a link when it starts
        assert!(write_checked(&folder.join("b.txt"), b"x").is_err());
        assert!(!outside.join("b.txt").exists());
    }

    #[test]
    fn a_full_disk_refuses_the_save_with_its_own_code() {
        for kind in [io::ErrorKind::StorageFull, io::ErrorKind::QuotaExceeded] {
            let error = cannot_write(Path::new("report.txt"), kind.into());
            assert!(error.starts_with("disk-full: Cannot write report.txt"), "{error}");
        }
    }

    /// a rename needs only the folder's leave, so a read-only file would be replaced in silence
    #[cfg(unix)]
    #[test]
    fn a_read_only_file_or_folder_refuses_the_save_and_names_the_target() {
        use std::os::unix::fs::PermissionsExt;
        let scratch = Scratch::new();
        let root = std::fs::canonicalize(&scratch.0).unwrap();
        let path = root.join("signed.txt");
        std::fs::write(&path, b"original").unwrap();
        let allow = |path: &Path, mode| std::fs::set_permissions(path, std::fs::Permissions::from_mode(mode)).unwrap();
        let refused = |path: &Path| {
            let error = write_checked(path, b"saved").unwrap_err();
            assert!(error.starts_with("permission-denied:"), "{error}");
            assert!(error.contains(&path.display().to_string()) && !error.contains(".tmp"), "{error}");
        };
        allow(&path, 0o444);
        refused(&path);
        // a writable file, and a new one, in a read-only folder
        allow(&path, 0o644);
        allow(&root, 0o555);
        refused(&path);
        refused(&root.join("new.txt"));
        allow(&root, 0o755);
        assert_eq!(std::fs::read(&path).unwrap(), b"original");
        assert_eq!(scratch.entries(), ["signed.txt"]);
        write_checked(&path, b"saved").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"saved");
    }

    #[test]
    fn missing_destination_parent_reports_a_write_failure() {
        let scratch = Scratch::new();
        let error = write_atomically(&scratch.path("missing/document.txt"), b"new").unwrap_err();
        assert!(error.starts_with("Cannot write "), "{error}");
        assert!(scratch.entries().is_empty());
    }

    /// The file as published. Between ReplaceFileW's steps a Windows reader finds it held or
    /// gone for a moment, never partial.
    fn published(path: &Path) -> Vec<u8> {
        loop {
            match std::fs::read(path) {
                Err(error)
                    if cfg!(windows)
                        && (error.raw_os_error() == Some(32) || error.kind() == io::ErrorKind::NotFound) =>
                {
                    std::thread::yield_now()
                }
                read => return read.unwrap(),
            }
        }
    }

    #[test]
    fn concurrent_saves_publish_complete_documents_without_shared_temporary_files() {
        let scratch = Scratch::new();
        let path = scratch.path("document.txt");
        let barrier = std::sync::Barrier::new(8);
        std::thread::scope(|scope| {
            for value in 0..8 {
                let barrier = &barrier;
                let path = &path;
                scope.spawn(move || {
                    let bytes = vec![value; 64 * 1024];
                    barrier.wait();
                    for _ in 0..8 {
                        write_atomically(path, &bytes).unwrap();
                        let published = published(path);
                        assert_eq!(published.len(), bytes.len());
                        assert!(published.iter().all(|byte| *byte == published[0]));
                    }
                });
            }
        });
        let saved = std::fs::read(&path).unwrap();
        assert_eq!(saved.len(), 64 * 1024);
        assert!(saved.iter().all(|byte| *byte == saved[0]));
        assert_eq!(scratch.entries(), ["document.txt"]);
    }

    // APFS refuses such a name
    #[cfg(all(unix, not(target_os = "macos")))]
    #[test]
    fn non_utf8_destination_names_are_preserved() {
        use std::os::unix::ffi::OsStringExt;
        let scratch = Scratch::new();
        let path = scratch.0.join(std::ffi::OsString::from_vec(b"document-\xff.txt".to_vec()));
        write_atomically(&path, b"saved").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"saved");
    }

    #[test]
    fn temporary_name_collisions_are_skipped_without_touching_their_contents() {
        let scratch = Scratch::new();
        let first = scratch.temporary(0);
        let second = scratch.temporary(1);
        std::fs::write(&first, b"unrelated").unwrap();
        std::fs::create_dir(&second).unwrap();
        let temporary = TemporaryFile::create(&scratch.path("document.txt"), &AtomicU64::new(0), false).unwrap();
        assert_ne!(temporary.path, first);
        assert_ne!(temporary.path, second);
        let owned_path = temporary.path.clone();
        drop(temporary);
        assert!(!owned_path.exists());
        assert_eq!(std::fs::read(first).unwrap(), b"unrelated");
        assert!(second.is_dir());
    }

    #[cfg(unix)]
    #[test]
    fn temporary_name_collision_does_not_follow_a_symlink() {
        let scratch = Scratch::new();
        let target = scratch.path("unrelated.txt");
        let candidate = scratch.temporary(0);
        std::fs::write(&target, b"unrelated").unwrap();
        std::os::unix::fs::symlink(&target, &candidate).unwrap();
        let temporary = TemporaryFile::create(&scratch.path("document.txt"), &AtomicU64::new(0), false).unwrap();
        assert_ne!(temporary.path, candidate);
        drop(temporary);
        assert!(std::fs::symlink_metadata(candidate).unwrap().is_symlink());
        assert_eq!(std::fs::read(target).unwrap(), b"unrelated");
    }

    #[test]
    fn failed_partial_writes_clean_up_only_their_owned_temporary_file() {
        let scratch = Scratch::new();
        let path = scratch.path("document.txt");
        std::fs::write(&path, b"original").unwrap();
        let error = write_with(&path, false, true, |file| {
            file.write_all(b"partial")?;
            Err(io::Error::other("injected disk write failure"))
        })
        .unwrap_err();
        assert!(error.starts_with("Cannot write "), "{error}");
        assert!(error.contains("injected disk write failure"));
        assert_eq!(std::fs::read(&path).unwrap(), b"original");
        assert_eq!(scratch.entries(), ["document.txt"]);
    }

    #[test]
    fn long_destination_names_remain_supported() {
        let scratch = Scratch::new();
        let path = scratch.path(&format!("{}.txt", "a".repeat(230)));
        write_atomically(&path, b"saved").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"saved");
    }

    #[test]
    fn relative_destination_names_remain_supported() {
        // No global current-directory mutation: child invocations may run in parallel.
        let path = PathBuf::from(format!("gladoffice-save-relative-test-{}.txt", std::process::id()));
        assert!(!path.exists());
        write_atomically(&path, b"saved").unwrap();
        let saved = std::fs::read(&path).unwrap();
        std::fs::remove_file(path).unwrap();
        assert_eq!(saved, b"saved");
    }

    #[test]
    fn destination_is_never_used_as_its_own_temporary_file() {
        let scratch = Scratch::new();
        let path = scratch.temporary(0);
        let temporary = TemporaryFile::create(&path, &AtomicU64::new(0), false).unwrap();
        assert_ne!(temporary.path, path);
        assert!(!path.exists());
        drop(temporary);
        assert!(scratch.entries().is_empty());
    }

    #[test]
    fn exhausted_collisions_leave_every_unowned_file_unchanged() {
        let scratch = Scratch::new();
        for sequence in 0..MAX_TEMPORARY_ATTEMPTS {
            let path = scratch.temporary(sequence as u64);
            std::fs::write(path, b"unrelated").unwrap();
        }
        let result = TemporaryFile::create(&scratch.path("document.txt"), &AtomicU64::new(0), false);
        assert!(result.is_err());
        assert_eq!(scratch.entries().len(), MAX_TEMPORARY_ATTEMPTS);
        for entry in std::fs::read_dir(&scratch.0).unwrap() {
            assert_eq!(std::fs::read(entry.unwrap().path()).unwrap(), b"unrelated");
        }
    }
}
