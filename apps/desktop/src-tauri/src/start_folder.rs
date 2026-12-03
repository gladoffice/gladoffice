// SPDX-License-Identifier: Apache-2.0
//! Where the open and save dialogs start (docs/spec/desktop.md, Dialog start folder): the
//! folder of the file a Save As started from, else the last folder a dialog picked from, else
//! the system's Documents folder, else home. The app keeps the last folder in
//! `last-folder.json` in its config folder and makes no folder of its own.
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Runtime};

use crate::write_atomically;

const FILE: &str = "last-folder.json";

#[derive(Serialize, Deserialize)]
struct Saved {
    folder: String,
}

/// The first of these folders that exists, in this order; `current` is a file, so its folder
/// counts. A relative path is never used: it would name a folder of the app's working folder.
fn choose(
    current: Option<&Path>,
    last: Option<&Path>,
    documents: Option<&Path>,
    home: Option<&Path>,
) -> Option<PathBuf> {
    current
        .and_then(Path::parent)
        .into_iter()
        .chain(last)
        .chain(documents)
        .chain(home)
        .find(|folder| folder.is_absolute() && folder.is_dir())
        .map(Path::to_path_buf)
}

/// The folder kept in `file`; none when the file is missing or is not ours.
fn read(file: &Path) -> Option<PathBuf> {
    let saved: Saved = serde_json::from_slice(&std::fs::read(file).ok()?).ok()?;
    Some(PathBuf::from(saved.folder))
}

/// Keep `folder` in `file`. A note that cannot be written only means the next dialog starts
/// in Documents, so a failure is not reported.
fn write(file: &Path, folder: &Path) {
    let Some(folder) = folder.to_str() else { return };
    if read(file).as_deref() == Some(Path::new(folder)) {
        return;
    }
    if let Ok(bytes) = serde_json::to_vec(&Saved { folder: folder.into() }) {
        let _ = file.parent().map(std::fs::create_dir_all);
        let _ = write_atomically(file, &bytes);
    }
}

fn file<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|dir| dir.join(FILE))
}

/// Where the dialog about to open starts. `current` is the path of the file a Save As
/// started from, from the page; it only picks a folder and grants nothing.
pub fn start_in<R: Runtime>(app: &AppHandle<R>, current: Option<&str>) -> Option<PathBuf> {
    let path = app.path();
    let last = file(app).and_then(|file| read(&file));
    choose(
        current.map(Path::new),
        last.as_deref(),
        path.document_dir().ok().as_deref(),
        path.home_dir().ok().as_deref(),
    )
}

/// A dialog picked `picked`: the next one starts in its folder.
pub fn remember<R: Runtime>(app: &AppHandle<R>, picked: &str) {
    if let (Some(file), Some(folder)) = (file(app), Path::new(picked).parent()) {
        write(&file, folder);
    }
}

/// Clear all data (docs/spec/desktop.md, Updates and storage).
pub fn forget<R: Runtime>(app: &AppHandle<R>) {
    if let Some(file) = file(app) {
        let _ = std::fs::remove_file(file);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};

    static NEXT_TEST: AtomicUsize = AtomicUsize::new(0);

    /// A scratch folder holding the folders a test makes.
    struct Scratch(PathBuf);
    impl Scratch {
        fn new() -> Self {
            let root = std::env::temp_dir().join(format!(
                "gladoffice-start-folder-test-{}-{}",
                std::process::id(),
                NEXT_TEST.fetch_add(1, Ordering::Relaxed)
            ));
            std::fs::create_dir(&root).unwrap();
            Self(root)
        }
        /// A folder that exists.
        fn folder(&self, name: &str) -> PathBuf {
            let folder = self.0.join(name);
            std::fs::create_dir_all(&folder).unwrap();
            folder
        }
        /// A path of a folder that does not exist.
        fn gone(&self, name: &str) -> PathBuf {
            self.0.join(name)
        }
    }
    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn the_current_files_folder_comes_first() {
        let scratch = Scratch::new();
        let (notes, last, documents, home) =
            (scratch.folder("notes"), scratch.folder("last"), scratch.folder("documents"), scratch.folder("home"));
        let current = notes.join("today.md");
        assert_eq!(choose(Some(&current), Some(&last), Some(&documents), Some(&home)), Some(notes));
    }

    #[test]
    fn the_last_folder_comes_next() {
        let scratch = Scratch::new();
        let (last, documents, home) = (scratch.folder("last"), scratch.folder("documents"), scratch.folder("home"));
        assert_eq!(choose(None, Some(&last), Some(&documents), Some(&home)), Some(last));
    }

    #[test]
    fn a_folder_that_is_gone_is_skipped() {
        let scratch = Scratch::new();
        let (documents, home) = (scratch.folder("documents"), scratch.folder("home"));
        let moved = scratch.gone("moved");
        // the file's folder, then the last folder, then Documents are each skipped in turn
        assert_eq!(
            choose(Some(&moved.join("today.md")), Some(&moved), Some(&documents), Some(&home)),
            Some(documents.clone())
        );
        assert_eq!(choose(None, Some(&moved), Some(&moved), Some(&home)), Some(home));
        // a path that is a file, not a folder, is no folder either
        let file = scratch.folder("files").join("note.txt");
        std::fs::write(&file, b"x").unwrap();
        assert_eq!(choose(None, Some(&file), Some(&documents), None), Some(documents));
    }

    #[test]
    fn a_relative_current_path_is_ignored() {
        let scratch = Scratch::new();
        let last = scratch.folder("last");
        // `src` exists next to the crate's manifest, where the tests run
        assert!(Path::new("src").is_dir());
        assert_eq!(choose(Some(Path::new("src/lib.rs")), Some(&last), None, None), Some(last.clone()));
        assert_eq!(choose(None, Some(Path::new("src")), None, None), None);
    }

    #[test]
    fn documents_then_home_come_last() {
        let scratch = Scratch::new();
        let (documents, home) = (scratch.folder("documents"), scratch.folder("home"));
        assert_eq!(choose(None, None, Some(&documents), Some(&home)), Some(documents));
        assert_eq!(choose(None, None, None, Some(&home)), Some(home));
    }

    #[test]
    fn nothing_found_leaves_the_choice_to_the_system() {
        let scratch = Scratch::new();
        let gone = scratch.gone("gone");
        assert_eq!(choose(None, None, None, None), None);
        assert_eq!(choose(Some(&gone.join("a.md")), Some(&gone), Some(&gone), Some(&gone)), None);
    }

    #[test]
    fn the_last_folder_is_kept_and_read_back() {
        let scratch = Scratch::new();
        let (first, second) = (scratch.folder("first"), scratch.folder("second"));
        // the config folder does not exist yet: writing makes it, and nothing else
        let file = scratch.gone("config").join(FILE);
        write(&file, &first);
        assert_eq!(read(&file), Some(first));
        write(&file, &second);
        assert_eq!(read(&file), Some(second));
        let names: Vec<_> = std::fs::read_dir(file.parent().unwrap())
            .unwrap()
            .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names, [FILE]);
    }

    #[test]
    fn a_missing_or_broken_last_folder_file_reads_as_none() {
        let scratch = Scratch::new();
        let file = scratch.folder("config").join(FILE);
        assert_eq!(read(&file), None);
        for text in ["", "not json", "[]", "{}", r#"{"folder": 3}"#] {
            std::fs::write(&file, text).unwrap();
            assert_eq!(read(&file), None, "{text:?}");
        }
    }
}
