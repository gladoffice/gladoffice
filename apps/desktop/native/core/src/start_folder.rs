// SPDX-License-Identifier: Apache-2.0
//! Where the open and save dialogs start (docs/spec/desktop.md, Dialog start folder): the
//! folder of the file a Save As started from, else the last folder a dialog picked from, else
//! the system's Documents folder, else home. The app keeps the last folder in
//! `last-folder.json` in its config folder and makes no folder of its own.
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use crate::{Grants, Host};

const FILE: &str = "last-folder.json";

#[derive(Serialize, Deserialize)]
struct Saved {
    folder: String,
}

/// The first of these folders that exists, in this order; `current` is a file, so its folder
/// counts. A relative path is never used: it would name a folder of the app's working folder.
/// The last folder's record, Documents and home are each looked up only when every folder
/// before them failed (a roaming config folder or a Documents folder redirected to a network
/// share can take long to resolve), and a folder whose name is not Unicode is skipped (the
/// Linux dialog could not start in it).
fn choose(
    current: Option<&Path>,
    last: impl FnOnce() -> Option<PathBuf>,
    documents: impl FnOnce() -> Option<PathBuf>,
    home: impl FnOnce() -> Option<PathBuf>,
) -> Option<PathBuf> {
    let usable = |folder: &Path| folder.is_absolute() && folder.to_str().is_some() && folder.is_dir();
    current
        .and_then(Path::parent)
        .filter(|folder| usable(folder))
        .map(Path::to_path_buf)
        .or_else(|| last().filter(|folder| usable(folder)))
        .or_else(|| documents().filter(|folder| usable(folder)))
        .or_else(|| home().filter(|folder| usable(folder)))
}

/// Whether the page's hint may be looked at, from its text alone (no file system call): an
/// absolute path on a local drive. On Windows that is `X:\…`; UNC paths (`\\server`,
/// `//server`), `\\?\` and `\\.\` device paths and drive-relative ones are refused, since
/// even asking whether a network path exists can contact its server. On other systems it is
/// `/…`, but not `//…`.
fn local_hint(path: &str, windows: bool) -> bool {
    if path.contains('\0') {
        return false;
    }
    if windows {
        let bytes = path.as_bytes();
        bytes.len() >= 3
            && bytes[0].is_ascii_alphabetic()
            && bytes[1] == b':'
            && matches!(bytes[2], b'\\' | b'/')
    } else {
        path.starts_with('/') && !path.starts_with("//")
    }
}

/// The page's suggested file name, when it is a plain name: the dialogs look it up beside
/// the start folder (GTK asks whether it exists, macOS joins it to the start), so a name
/// with a folder in it could reach a path elsewhere, a network share included.
pub fn plain_name(name: &str) -> Option<&str> {
    let plain = !name.is_empty()
        && name != "."
        && name != ".."
        && !name.contains(['/', '\\', '\0'])
        && !(name.len() >= 2 && name.as_bytes()[1] == b':');
    plain.then_some(name)
}

/// macOS's save panel starts in the suggested name's folder when `folder` holds a folder of
/// that name; then the start is left to the system rather than one level too deep. Only a
/// plain name is looked up (a name with a folder in it never names a path elsewhere).
fn clear_of_name(folder: PathBuf, name: Option<&str>, panel_appends_name: bool) -> Option<PathBuf> {
    match name {
        Some(name)
            if panel_appends_name
                && Path::new(name).file_name() == Some(name.as_ref())
                && folder.join(name).is_dir() =>
        {
            None
        }
        _ => Some(folder),
    }
}

/// The folder kept in `file`; none when the file is missing or is not ours.
fn read(file: &Path) -> Option<PathBuf> {
    let saved: Saved = serde_json::from_slice(&std::fs::read(file).ok()?).ok()?;
    Some(PathBuf::from(saved.folder))
}

/// Keep `folder` in `file`, readable by this user only (it names their folders; Unix mode
/// 0600 from the start). A note that cannot be written, or is torn by a crash, only means
/// the next dialog starts in Documents, so a failure is not reported.
fn write(file: &Path, folder: &Path) {
    let Some(folder) = folder.to_str() else { return };
    if read(file).as_deref() == Some(Path::new(folder)) {
        return;
    }
    if let Ok(bytes) = serde_json::to_vec(&Saved { folder: folder.into() }) {
        let _ = file.parent().map(std::fs::create_dir_all);
        let mut options = std::fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
        let _ = options.open(file).and_then(|mut note| note.write_all(&bytes));
    }
}

/// Delete the note; one that is already gone counts as deleted.
fn delete(file: &Path) -> Result<(), String> {
    match std::fs::remove_file(file) {
        Err(error) if error.kind() != std::io::ErrorKind::NotFound => {
            Err(format!("Cannot delete {}: {error}", file.display()))
        }
        _ => Ok(()),
    }
}

fn file(app: &dyn Host) -> Option<PathBuf> {
    app.config_dir().map(|dir| dir.join(FILE))
}

/// Where the dialog about to open starts. `current` is the path of the file a Save As
/// started from, from the page: it only picks a folder and grants nothing, and it is looked
/// at only when it is a local absolute path the user already opened or saved with the app
/// (an exact granted path, compared as text). `name` is the suggested file name.
pub fn start_in(
    app: &dyn Host,
    grants: &Grants,
    current: Option<&str>,
    name: Option<&str>,
) -> Option<PathBuf> {
    start_from(app, file_hint(current, |path| grants.holds(path)), name)
}

/// The page's hint, only when its text is a local absolute path that `holds` (an exact grant):
/// no file system call before that, as asking about a network path could contact its server.
fn file_hint(current: Option<&str>, holds: impl Fn(&str) -> bool) -> Option<&str> {
    current.filter(|current| local_hint(current, cfg!(windows)) && holds(current))
}

/// Where the folder dialog for Keep history in a folder… starts: beside `document`. Its path
/// is looked at as `start_in`'s, and also when only the folder holding it was granted (a
/// document folder saved into a folder the user picked, whose own path is no exact grant).
pub fn start_beside(app: &dyn Host, grants: &Grants, document: &str) -> Option<PathBuf> {
    let current = document_hint(document, cfg!(windows), |path| grants.holds(path)).then_some(document);
    start_from(app, current, None)
}

/// Whether a document's path may pick where the folder dialog starts: a local absolute path,
/// granted itself or by its folder (compared as text, no file system call).
fn document_hint(document: &str, windows: bool, holds: impl Fn(&str) -> bool) -> bool {
    local_hint(document, windows)
        && (holds(document) || Path::new(document).parent().and_then(Path::to_str).is_some_and(&holds))
}

fn start_from(app: &dyn Host, current: Option<&str>, name: Option<&str>) -> Option<PathBuf> {
    let last = || file(app).and_then(|file| read(&file));
    let folder = choose(current.map(Path::new), last, || app.documents_dir(), || app.home_dir())?;
    clear_of_name(folder, name, cfg!(target_os = "macos"))
}

/// A dialog picked `picked`: the next one starts in its folder.
pub fn remember(app: &dyn Host, picked: &str) {
    if let (Some(file), Some(folder)) = (file(app), Path::new(picked).parent()) {
        write(&file, folder);
    }
}

/// Clear all data (docs/spec/desktop.md, Updates and storage): a note that cannot be deleted
/// is reported, never left behind silently.
pub fn forget(app: &dyn Host) -> Result<(), String> {
    let dir = app.config_dir().ok_or("GladOffice has no folder for its settings.")?;
    delete(&dir.join(FILE))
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

    /// `choose` with Documents and home known up front.
    fn pick(
        current: Option<&Path>,
        last: Option<&Path>,
        documents: Option<&Path>,
        home: Option<&Path>,
    ) -> Option<PathBuf> {
        choose(current, || last.map(Path::to_path_buf), || documents.map(Path::to_path_buf), || home.map(Path::to_path_buf))
    }

    #[test]
    fn a_document_folder_starts_in_the_folder_that_holds_it() {
        // Keep history in a folder… hands the document's path: a document folder's or a file's
        let scratch = Scratch::new();
        let work = scratch.folder("work");
        let deck = scratch.folder("work/Deck.glad");
        let last = scratch.folder("last");
        assert_eq!(pick(Some(&deck), Some(&last), None, None), Some(work.clone()));
        assert_eq!(pick(Some(&work.join("Report.svg")), Some(&last), None, None), Some(work));
        // a document folder saved into a picked folder: only that folder is granted
        let granted = |path: &str| path == "/work";
        assert!(document_hint("/work/Report.gladdoc", false, granted));
        assert!(document_hint("/work", false, granted));
        assert!(!document_hint("/other/Report.gladdoc", false, granted));
        assert!(!document_hint("//work/Report.gladdoc", false, |_| true));
    }

    #[test]
    fn a_hint_that_is_not_granted_itself_is_dropped() {
        let scratch = Scratch::new();
        let package = scratch.folder("Book.gladsheet");
        let (today, inner) = (scratch.folder("notes").join("today.md"), package.join("body.gdt"));
        let mut granted = crate::GrantedPaths::default();
        granted.grant_folder(package.to_str().unwrap());
        for hint in [&today, &inner] {
            assert_eq!(file_hint(hint.to_str(), |path| granted.holds(path)), None, "{hint:?}");
        }
        granted.grant(today.to_str().unwrap());
        assert_eq!(file_hint(today.to_str(), |path| granted.holds(path)), today.to_str());
    }

    #[test]
    fn only_a_local_absolute_hint_is_looked_at() {
        // Windows: a drive letter and a separator, nothing else; no file system call decides
        for local in [r"C:\Users\me\report.docx", "D:/work/report.docx", r"c:\a"] {
            assert!(local_hint(local, true), "{local}");
        }
        for refused in [
            r"\\server\share\report.docx",
            r"\\?\UNC\server\share\report.docx",
            r"\\?\C:\Users\me\report.docx",
            r"\\.\pipe\report",
            r"\??\C:\report.docx",
            "//server/share/report.docx",
            r"C:report.docx",
            r"\report.docx",
            "/home/me/report.docx",
            "report.docx",
            "",
            "C:\\a\0b",
        ] {
            assert!(!local_hint(refused, true), "{refused:?}");
        }
        // elsewhere: a single leading slash
        assert!(local_hint("/home/me/report.docx", false));
        for refused in ["//server/share/report.docx", "home/me/report.docx", r"C:\a\b", "", "/a\0b"] {
            assert!(!local_hint(refused, false), "{refused:?}");
        }
    }

    #[test]
    fn only_a_plain_suggested_name_reaches_the_dialog() {
        for plain in ["Report.docx", "My report (2).md", ".hidden", "Notes: draft.md"] {
            assert_eq!(plain_name(plain), Some(plain), "{plain}");
        }
        for refused in [
            "/mnt/team/report.txt",
            "team/report.txt",
            r"\\server\share\report.docx",
            r"..\report.docx",
            r"C:\report.docx",
            "C:report.docx",
            "..",
            ".",
            "",
            "a\0b",
        ] {
            assert_eq!(plain_name(refused), None, "{refused:?}");
        }
    }

    #[test]
    fn documents_and_home_are_looked_up_only_when_needed() {
        let scratch = Scratch::new();
        let (notes, last) = (scratch.folder("notes"), scratch.folder("last"));
        let unused = || -> Option<PathBuf> { panic!("looked up a fallback that was not needed") };
        // the last folder's record too: a roaming config folder can be slow
        assert_eq!(choose(Some(&notes.join("a.md")), unused, unused, unused), Some(notes));
        assert_eq!(choose(None, || Some(last.clone()), unused, unused), Some(last));
        let home = scratch.folder("home");
        let documents = scratch.gone("documents");
        assert_eq!(choose(None, || None, || Some(documents), || Some(home.clone())), Some(home));
    }

    // APFS refuses such a name
    #[cfg(all(unix, not(target_os = "macos")))]
    #[test]
    fn a_folder_whose_name_is_not_unicode_is_skipped() {
        use std::os::unix::ffi::OsStrExt;
        let scratch = Scratch::new();
        let home = scratch.folder("home");
        let odd = scratch.0.join(std::ffi::OsStr::from_bytes(b"docs\xff"));
        std::fs::create_dir(&odd).unwrap();
        assert_eq!(pick(None, None, Some(&odd), Some(&home)), Some(home));
    }

    #[test]
    fn a_save_panel_that_appends_the_name_never_starts_inside_a_folder_of_that_name() {
        let scratch = Scratch::new();
        let folder = scratch.folder("last");
        std::fs::create_dir(folder.join("Draft.txt")).unwrap();
        // macOS: the panel would start in last/Draft.txt; the system chooses instead
        assert_eq!(clear_of_name(folder.clone(), Some("Draft.txt"), true), None);
        assert_eq!(clear_of_name(folder.clone(), Some("Other.txt"), true), Some(folder.clone()));
        assert_eq!(clear_of_name(folder.clone(), None, true), Some(folder.clone()));
        // a panel that keeps the folder and the name apart
        assert_eq!(clear_of_name(folder.clone(), Some("Draft.txt"), false), Some(folder));
    }

    #[cfg(unix)]
    #[test]
    fn the_last_folder_record_is_readable_by_this_user_only() {
        use std::os::unix::fs::PermissionsExt;
        let scratch = Scratch::new();
        let file = scratch.gone("config").join(FILE);
        write(&file, &scratch.folder("private"));
        let mode = std::fs::metadata(&file).unwrap().permissions().mode();
        assert_eq!(mode & 0o077, 0, "{mode:o}");
    }

    #[test]
    fn clearing_the_last_folder_reports_a_record_it_cannot_delete() {
        let scratch = Scratch::new();
        let file = scratch.gone("config").join(FILE);
        // already gone: cleared
        assert_eq!(delete(&file), Ok(()));
        write(&file, &scratch.folder("first"));
        assert_eq!(delete(&file), Ok(()));
        assert!(!file.exists());
        // a record that cannot be removed (here a folder in its place) is an error
        std::fs::create_dir_all(&file).unwrap();
        assert!(delete(&file).is_err());
    }

    #[test]
    fn the_current_files_folder_comes_first() {
        let scratch = Scratch::new();
        let (notes, last, documents, home) =
            (scratch.folder("notes"), scratch.folder("last"), scratch.folder("documents"), scratch.folder("home"));
        let current = notes.join("today.md");
        assert_eq!(pick(Some(&current), Some(&last), Some(&documents), Some(&home)), Some(notes));
    }

    #[test]
    fn the_last_folder_comes_next() {
        let scratch = Scratch::new();
        let (last, documents, home) = (scratch.folder("last"), scratch.folder("documents"), scratch.folder("home"));
        assert_eq!(pick(None, Some(&last), Some(&documents), Some(&home)), Some(last));
    }

    #[test]
    fn a_folder_that_is_gone_is_skipped() {
        let scratch = Scratch::new();
        let (documents, home) = (scratch.folder("documents"), scratch.folder("home"));
        let moved = scratch.gone("moved");
        // the file's folder, then the last folder, then Documents are each skipped in turn
        assert_eq!(
            pick(Some(&moved.join("today.md")), Some(&moved), Some(&documents), Some(&home)),
            Some(documents.clone())
        );
        assert_eq!(pick(None, Some(&moved), Some(&moved), Some(&home)), Some(home));
        // a path that is a file, not a folder, is no folder either
        let file = scratch.folder("files").join("note.txt");
        std::fs::write(&file, b"x").unwrap();
        assert_eq!(pick(None, Some(&file), Some(&documents), None), Some(documents));
    }

    #[test]
    fn a_relative_current_path_is_ignored() {
        let scratch = Scratch::new();
        let last = scratch.folder("last");
        // `src` exists next to the crate's manifest, where the tests run
        assert!(Path::new("src").is_dir());
        assert_eq!(pick(Some(Path::new("src/lib.rs")), Some(&last), None, None), Some(last.clone()));
        assert_eq!(pick(None, Some(Path::new("src")), None, None), None);
    }

    #[test]
    fn documents_then_home_come_last() {
        let scratch = Scratch::new();
        let (documents, home) = (scratch.folder("documents"), scratch.folder("home"));
        assert_eq!(pick(None, None, Some(&documents), Some(&home)), Some(documents));
        assert_eq!(pick(None, None, None, Some(&home)), Some(home));
    }

    #[test]
    fn nothing_found_leaves_the_choice_to_the_system() {
        let scratch = Scratch::new();
        let gone = scratch.gone("gone");
        assert_eq!(pick(None, None, None, None), None);
        assert_eq!(pick(Some(&gone.join("a.md")), Some(&gone), Some(&gone), Some(&gone)), None);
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
