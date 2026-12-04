// SPDX-License-Identifier: Apache-2.0
use std::fs::{File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static NEXT_TEMPORARY: AtomicU64 = AtomicU64::new(0);
const MAX_TEMPORARY_ATTEMPTS: usize = 128;

/// An invocation owns a path only after create_new has exclusively created it.
/// Close the handle before removal or replacement, including on Windows.
struct TemporaryFile {
    path: PathBuf,
    file: Option<File>,
    owned: bool,
}

impl TemporaryFile {
    fn create(destination: &Path, sequence: &AtomicU64) -> Result<Self, String> {
        let parent = destination.parent().unwrap_or_else(|| Path::new("."));
        for _ in 0..MAX_TEMPORARY_ATTEMPTS {
            // A bounded basename also supports destinations near NAME_MAX. The
            // sequence avoids sharing names between simultaneous saves; create_new
            // is the ownership check for stale files, other processes and symlinks.
            let path = parent.join(format!(
                ".gladoffice-save-{}-{}.tmp",
                std::process::id(),
                sequence.fetch_add(1, Ordering::Relaxed)
            ));
            if path.file_name() == destination.file_name() {
                continue;
            }
            let mut options = OpenOptions::new();
            options.write(true).create_new(true);
            // replacing a file: owner-only until its permissions are copied, before any
            // byte is written, so a private file's bytes are never readable by others
            // meanwhile; a new file takes the system's default, as it ends up with
            #[cfg(unix)]
            if destination.is_file() {
                std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
            }
            match options.open(&path) {
                Ok(file) => {
                    return Ok(Self {
                        path,
                        file: Some(file),
                        owned: true,
                    });
                }
                Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
                Err(error) => return Err(format!("Cannot write {}: {error}", path.display())),
            }
        }
        Err(format!(
            "Cannot write {}: no unused temporary file name is available.",
            destination.display()
        ))
    }

    fn replace(mut self, destination: &Path) -> Result<(), String> {
        drop(self.file.take());
        // On Windows an existing file is replaced with ReplaceFileW, which keeps its ACL and
        // attributes; a rename would give it the folder's inherited ones instead.
        #[cfg(windows)]
        if destination.is_file() {
            match windows_replace::replace_file(destination, &self.path) {
                Ok(()) => {
                    self.owned = false;
                    return Ok(());
                }
                Err((code, error)) => match after_replace_failure(code) {
                    AfterReplaceFailure::PutInPlace => {
                        return self.finish_after_removal(destination, |from, to| std::fs::rename(from, to));
                    }
                    // the destination is still there: a rename would drop its ACL and
                    // streams, so the save is refused, the temporary file removed (Drop)
                    AfterReplaceFailure::Refuse => return Err(format!("{PERMISSIONS_NOT_KEPT} ({error})")),
                    // no destination left: the rename below loses nothing
                    AfterReplaceFailure::Rename => {}
                }
            }
        }
        // std::fs::rename replaces existing files on Unix and Windows. Never
        // remove the destination first or fall back to a non-atomic copy.
        std::fs::rename(&self.path, destination)
            .map_err(|error| format!("Cannot replace {}: {error}", destination.display()))?;
        self.owned = false;
        Ok(())
    }

    /// The destination is gone, or moved aside, and the new bytes are complete in the
    /// temporary file: renaming it into place finishes the save. The temporary file is no
    /// longer removed whatever happens: if the rename fails it holds the only copy of the
    /// saved document, so it is kept and named in the error.
    #[cfg_attr(not(windows), allow(dead_code))]
    fn finish_after_removal(
        mut self,
        destination: &Path,
        rename: impl FnOnce(&Path, &Path) -> io::Result<()>,
    ) -> Result<(), String> {
        drop(self.file.take());
        self.owned = false;
        rename(&self.path, destination).map_err(|error| {
            format!(
                "Cannot replace {}: {error}; the saved document is in {}",
                destination.display(),
                self.path.display()
            )
        })
    }
}

/// The start of a save's refusal when the replaced file's permissions cannot be kept: the
/// desktop adapter (packages/platform/src/tauri.ts) shows it in the user's language.
#[cfg_attr(not(windows), allow(dead_code))]
pub const PERMISSIONS_NOT_KEPT: &str =
    "permissions-not-kept: This file's permissions can't be kept — save under another name.";

/// What a failed ReplaceFileW (Windows) leaves the save to do, by its Win32 error code.
#[derive(Debug, PartialEq, Eq)]
#[cfg_attr(not(windows), allow(dead_code))]
enum AfterReplaceFailure {
    /// no destination is left (ERROR_FILE_NOT_FOUND, ERROR_PATH_NOT_FOUND): a plain rename
    /// loses nothing
    Rename,
    /// ReplaceFileW removed the destination (ERROR_UNABLE_TO_MOVE_REPLACEMENT, no backup
    /// name given) or moved it to another name (ERROR_UNABLE_TO_MOVE_REPLACEMENT_2): the
    /// temporary file is put in its place (`finish_after_removal`)
    PutInPlace,
    /// the destination is still there (access denied, ERROR_UNABLE_TO_REMOVE_REPLACED, a
    /// sharing violation, anything else): a rename would drop its ACL and streams
    Refuse,
}

#[cfg_attr(not(windows), allow(dead_code))]
fn after_replace_failure(code: u32) -> AfterReplaceFailure {
    match code {
        2 | 3 => AfterReplaceFailure::Rename,
        1176 | 1177 => AfterReplaceFailure::PutInPlace,
        _ => AfterReplaceFailure::Refuse,
    }
}

/// ReplaceFileW (Windows): the replaced file's ACL, attributes and streams are kept.
#[cfg(windows)]
mod windows_replace {
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::{ReplaceFileW, REPLACE_FILE_FLAGS};

    fn wide(path: &Path) -> Vec<u16> {
        path.as_os_str().encode_wide().chain(std::iter::once(0)).collect()
    }

    /// Ok, or the Win32 error code and its text
    pub fn replace_file(destination: &Path, replacement: &Path) -> Result<(), (u32, String)> {
        let (replaced, with) = (wide(destination), wide(replacement));
        // SAFETY: both strings are NUL-terminated UTF-16 buffers that outlive the call; no
        // backup name, no flags, no reserved pointers
        let result = unsafe {
            ReplaceFileW(
                PCWSTR(replaced.as_ptr()),
                PCWSTR(with.as_ptr()),
                PCWSTR::null(),
                REPLACE_FILE_FLAGS(0),
                None,
                None,
            )
        };
        // a Win32 failure is the HRESULT 0x8007xxxx: its low 16 bits are the error code
        result.map_err(|error| ((error.code().0 as u32) & 0xffff, error.message()))
    }
}

impl Drop for TemporaryFile {
    fn drop(&mut self) {
        drop(self.file.take());
        if self.owned {
            let _ = std::fs::remove_file(&self.path);
        }
    }
}

/// Publish complete bytes by replacing the destination with an owned sibling.
/// Failure before replacement leaves the previous destination untouched.
pub fn write_atomically(path: &Path, bytes: &[u8]) -> Result<(), String> {
    write_with(path, |file| file.write_all(bytes))
}

fn write_with(path: &Path, write: impl FnOnce(&mut File) -> io::Result<()>) -> Result<(), String> {
    let mut temporary = TemporaryFile::create(path, &NEXT_TEMPORARY)?;
    keep_permissions(temporary.file.as_ref().expect("new temporary file has an open handle"), path);
    write(
        temporary
            .file
            .as_mut()
            .expect("new temporary file has an open handle"),
    )
        .map_err(|error| format!("Cannot write {}: {error}", temporary.path.display()))?;
    temporary.replace(path)
}

/// The replacement takes the destination's permissions, so a private (0600) file
/// stays private and a script stays executable. Best effort: a file system without
/// permission bits keeps its defaults. Windows only has the read-only attribute, and
/// a read-only destination refuses the replacement anyway; a read-only temporary
/// file could then not be removed, so it is left writable.
fn keep_permissions(file: &File, destination: &Path) {
    let Ok(metadata) = std::fs::metadata(destination) else { return };
    let permissions = metadata.permissions();
    if metadata.is_file() && !(cfg!(windows) && permissions.readonly()) {
        let _ = file.set_permissions(permissions);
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
    #[cfg(windows)]
    #[test]
    fn replacement_keeps_the_destinations_acl() {
        use std::process::Command;
        let scratch = Scratch::new();
        let path = scratch.path("shared.txt");
        std::fs::write(&path, b"original").unwrap();
        // an explicit (not inherited) entry: Everyone (S-1-1-0) may read, by SID, any locale
        let granted = Command::new("icacls").arg(&path).arg("/grant").arg("*S-1-1-0:(R)").status().unwrap();
        assert!(granted.success());
        let sddl = |path: &Path| {
            let out = scratch.path("acl.txt");
            let saved = Command::new("icacls").arg(path).arg("/save").arg(&out).status().unwrap();
            assert!(saved.success());
            let bytes = std::fs::read(&out).unwrap();
            let _ = std::fs::remove_file(&out);
            let units: Vec<u16> = bytes.chunks_exact(2).map(|pair| u16::from_le_bytes([pair[0], pair[1]])).collect();
            String::from_utf16_lossy(&units)
        };
        // an allow entry for Everyone (WD) of the file's own, not inherited (no ID flag)
        let explicit_everyone = |sddl: &str| {
            sddl.split('(').filter_map(|ace| ace.split(')').next()).any(|ace| {
                let fields: Vec<&str> = ace.split(';').collect();
                fields.len() == 6 && fields[0] == "A" && !fields[1].contains("ID") && fields[5] == "WD"
            })
        };
        let before = sddl(&path);
        assert!(explicit_everyone(&before), "{before}");
        write_atomically(&path, b"saved").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"saved");
        let after = sddl(&path);
        assert!(explicit_everyone(&after), "{after}");
        assert_eq!(scratch.entries(), ["shared.txt"]);
    }

    /// a ReplaceFileW failure falls back to a plain rename only where nothing can be lost: the
    /// destination is already gone; where it is still there with its own ACL and streams the
    /// save is refused; where ReplaceFileW removed or moved it, the temporary file is put in
    #[test]
    fn a_replace_failure_falls_back_only_where_nothing_can_be_lost() {
        // ERROR_FILE_NOT_FOUND, ERROR_PATH_NOT_FOUND: no destination left to keep anything of
        assert_eq!(after_replace_failure(2), AfterReplaceFailure::Rename);
        assert_eq!(after_replace_failure(3), AfterReplaceFailure::Rename);
        // ERROR_UNABLE_TO_MOVE_REPLACEMENT(_2): removed or moved aside
        assert_eq!(after_replace_failure(1176), AfterReplaceFailure::PutInPlace);
        assert_eq!(after_replace_failure(1177), AfterReplaceFailure::PutInPlace);
        // ERROR_ACCESS_DENIED, ERROR_UNABLE_TO_REMOVE_REPLACED, a sharing violation, anything
        // else: the destination is still there, and a rename would drop its ACL and streams
        for code in [5, 1175, 32, 87] {
            assert_eq!(after_replace_failure(code), AfterReplaceFailure::Refuse, "{code}");
        }
        assert!(PERMISSIONS_NOT_KEPT.starts_with("permissions-not-kept:"));
    }

    /// Windows' ReplaceFileW may remove the destination, or move it aside, and still fail
    /// (errors 1176 and 1177): the complete temporary file is then renamed into place, and if
    /// that fails too it is kept and named in the error, never removed
    #[test]
    fn a_temporary_file_that_cannot_be_renamed_in_after_the_destination_went_is_kept() {
        let scratch = Scratch::new();
        let path = scratch.path("document.txt");
        let mut temporary = TemporaryFile::create(&path, &AtomicU64::new(0)).unwrap();
        temporary.file.as_mut().unwrap().write_all(b"saved").unwrap();
        let kept = temporary.path.clone();
        let error = temporary
            .finish_after_removal(&path, |_, _| Err(io::Error::other("injected rename failure")))
            .unwrap_err();
        assert!(error.contains("injected rename failure"), "{error}");
        assert!(error.contains(&kept.display().to_string()), "{error}");
        assert_eq!(std::fs::read(&kept).unwrap(), b"saved");
        // and when the rename works, the save is complete with nothing left behind
        let temporary = TemporaryFile::create(&path, &AtomicU64::new(0)).unwrap();
        std::fs::write(&temporary.path, b"second").unwrap();
        temporary.finish_after_removal(&path, |from, to| std::fs::rename(from, to)).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"second");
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
        write_with(&path, |file| {
            seen = Some(file.metadata()?.permissions().mode() & 0o777);
            file.write_all(b"saved")
        })
        .unwrap();
        assert_eq!(seen, Some(0o600));
        assert_eq!(std::fs::read(&path).unwrap(), b"saved");
    }

    #[test]
    fn missing_destination_parent_reports_a_write_failure() {
        let scratch = Scratch::new();
        let error = write_atomically(&scratch.path("missing/document.txt"), b"new").unwrap_err();
        assert!(error.starts_with("Cannot write "), "{error}");
        assert!(scratch.entries().is_empty());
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
                        let published = std::fs::read(path).unwrap();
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

    #[cfg(unix)]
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
        let first = scratch.path(&format!(".gladoffice-save-{}-0.tmp", std::process::id()));
        let second = scratch.path(&format!(".gladoffice-save-{}-1.tmp", std::process::id()));
        std::fs::write(&first, b"unrelated").unwrap();
        std::fs::create_dir(&second).unwrap();
        let temporary = TemporaryFile::create(&scratch.path("document.txt"), &AtomicU64::new(0)).unwrap();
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
        let candidate = scratch.path(&format!(".gladoffice-save-{}-0.tmp", std::process::id()));
        std::fs::write(&target, b"unrelated").unwrap();
        std::os::unix::fs::symlink(&target, &candidate).unwrap();
        let temporary = TemporaryFile::create(&scratch.path("document.txt"), &AtomicU64::new(0)).unwrap();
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
        let error = write_with(&path, |file| {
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
        let path = scratch.path(&format!(".gladoffice-save-{}-0.tmp", std::process::id()));
        let temporary = TemporaryFile::create(&path, &AtomicU64::new(0)).unwrap();
        assert_ne!(temporary.path, path);
        assert!(!path.exists());
        drop(temporary);
        assert!(scratch.entries().is_empty());
    }

    #[test]
    fn exhausted_collisions_leave_every_unowned_file_unchanged() {
        let scratch = Scratch::new();
        for sequence in 0..MAX_TEMPORARY_ATTEMPTS {
            let path = scratch.path(&format!(".gladoffice-save-{}-{sequence}.tmp", std::process::id()));
            std::fs::write(path, b"unrelated").unwrap();
        }
        let result = TemporaryFile::create(&scratch.path("document.txt"), &AtomicU64::new(0));
        assert!(result.is_err());
        assert_eq!(scratch.entries().len(), MAX_TEMPORARY_ATTEMPTS);
        for entry in std::fs::read_dir(&scratch.0).unwrap() {
            assert_eq!(std::fs::read(entry.unwrap().path()).unwrap(), b"unrelated");
        }
    }
}
