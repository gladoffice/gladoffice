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
            match OpenOptions::new().write(true).create_new(true).open(&path) {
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
        // std::fs::rename replaces existing files on Unix and Windows. Never
        // remove the destination first or fall back to a non-atomic copy.
        std::fs::rename(&self.path, destination)
            .map_err(|error| format!("Cannot replace {}: {error}", destination.display()))?;
        self.owned = false;
        Ok(())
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
    write(
        temporary
            .file
            .as_mut()
            .expect("new temporary file has an open handle"),
    )
        .map_err(|error| format!("Cannot write {}: {error}", temporary.path.display()))?;
    keep_permissions(temporary.file.as_ref().expect("still open"), path);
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
    use super::*;
    use std::path::{Path, PathBuf};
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

    fn legacy_temporary(path: &Path) -> PathBuf {
        let mut name = path.as_os_str().to_owned();
        name.push(".gladoffice-tmp");
        name.into()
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
    fn preserves_an_unrelated_legacy_temporary_sibling() {
        let scratch = Scratch::new();
        let path = scratch.path("document.txt");
        let sibling = legacy_temporary(&path);
        std::fs::write(&sibling, b"unrelated user file").unwrap();
        write_atomically(&path, b"saved document").unwrap();
        assert_eq!(std::fs::read(&sibling).unwrap(), b"unrelated user file");
        assert_eq!(std::fs::read(&path).unwrap(), b"saved document");
    }

    #[cfg(unix)]
    #[test]
    fn does_not_follow_or_remove_a_legacy_temporary_symlink() {
        let scratch = Scratch::new();
        let path = scratch.path("document.txt");
        let target = scratch.path("unrelated.txt");
        let sibling = legacy_temporary(&path);
        std::fs::write(&target, b"unrelated user file").unwrap();
        std::os::unix::fs::symlink(&target, &sibling).unwrap();
        write_atomically(&path, b"saved document").unwrap();
        assert_eq!(std::fs::read(&target).unwrap(), b"unrelated user file");
        assert!(std::fs::symlink_metadata(&sibling).unwrap().is_symlink());
        assert_eq!(std::fs::read(&path).unwrap(), b"saved document");
        assert!(!std::fs::symlink_metadata(&path).unwrap().is_symlink());
    }

    #[test]
    fn failed_replacement_preserves_the_destination_and_unrelated_siblings() {
        let scratch = Scratch::new();
        let path = scratch.path("document.txt");
        std::fs::create_dir(&path).unwrap();
        std::fs::write(path.join("original"), b"original").unwrap();
        let sibling = legacy_temporary(&path);
        std::fs::write(&sibling, b"unrelated user file").unwrap();
        let error = write_atomically(&path, b"saved document").unwrap_err();
        assert!(error.starts_with("Cannot replace "), "{error}");
        assert_eq!(std::fs::read(path.join("original")).unwrap(), b"original");
        assert_eq!(std::fs::read(&sibling).unwrap(), b"unrelated user file");
        assert_eq!(scratch.entries(), ["document.txt", "document.txt.gladoffice-tmp"]);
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
        let sibling = legacy_temporary(&path);
        std::fs::write(&path, b"original").unwrap();
        std::fs::write(&sibling, b"unrelated").unwrap();
        let error = write_with(&path, |file| {
            file.write_all(b"partial")?;
            Err(io::Error::other("injected disk write failure"))
        })
        .unwrap_err();
        assert!(error.starts_with("Cannot write "), "{error}");
        assert!(error.contains("injected disk write failure"));
        assert_eq!(std::fs::read(&path).unwrap(), b"original");
        assert_eq!(std::fs::read(&sibling).unwrap(), b"unrelated");
        assert_eq!(scratch.entries(), ["document.txt", "document.txt.gladoffice-tmp"]);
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
