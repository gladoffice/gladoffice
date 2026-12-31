// SPDX-License-Identifier: Apache-2.0
//! Git folders (docs/spec/git-folder.md): the folders the user turned history on for, the
//! small interface the app needs from git (`GitStore`) and the commands. The git library is
//! behind the trait, in `git_gix.rs`; nothing here knows which one it is.
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::Serialize;

use crate::{granted_paths, write_atomically, Grants};

/// One version of a document: a commit that changed its path.
#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct Version {
    pub id: String,
    /// milliseconds since 1970, as the page's dates
    pub time: i64,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
    /// the note is shown cut short (or not loaded, over the size limit): never edited from it
    #[serde(rename = "noteCut", skip_serializing_if = "std::ops::Not::not")]
    pub note_cut: bool,
}

/// What a version changed against the version before it, by entry name below the document
/// (`""` for a single-file document).
#[derive(Serialize, Debug, Default, PartialEq)]
pub struct Comparison {
    pub added: Vec<String>,
    pub changed: Vec<String>,
    pub removed: Vec<String>,
}

/// A document's files by their `/` name below it; one file named `""` for a single file.
pub type Files = Vec<(String, Vec<u8>)>;

/// What the app asks of git, for one document path (a file, or a package folder). Each call
/// finds the repository from the path.
pub trait GitStore: Send + Sync {
    /// The working folder of the repository that holds `folder`; one is made (with
    /// `.gitattributes`, committed alone) when there is none.
    fn open_or_init(&self, folder: &Path) -> Result<PathBuf, String>;
    /// Refused when `folder` cannot keep the document's history, before anything is made in it:
    /// attributes give the document a filter or an encoding (the app commits raw bytes and runs
    /// no program), or git ignores one of its files (`own`, by name below it; None: every file).
    /// The working folder of the repository the document is in already, None when it is in none.
    fn usable(&self, folder: &Path, document: &Path, own: Option<&[String]>) -> Result<Option<PathBuf>, String>;
    /// The entries of the bytes a save produced that differ from the last version (no disk read).
    fn changes(&self, document: &Path, given: &Files) -> Result<Vec<String>, String>;
    /// Commit the document's path alone, and git's index for it: the bytes a save produced
    /// (`given`), or what is on disk (turning on); None when nothing changed against HEAD.
    fn commit(&self, document: &Path, message: &str, given: Option<&Files>) -> Result<Option<String>, String>;
    /// The versions that changed the document, newest first, at most `limit`.
    fn log(&self, document: &Path, limit: usize) -> Result<Vec<Version>, String>;
    /// The document's files at a version (`HEAD`: the last one, `<id>^`: the one before), or
    /// only `entries`, framed (`u32` name length, name, `u32` size, bytes, little-endian);
    /// refused past the package limits before anything is loaded.
    fn read(&self, document: &Path, version: &str, entries: Option<&[String]>) -> Result<Vec<u8>, String>;
    /// What a version changed against the version before it.
    fn compare(&self, document: &Path, version: &str) -> Result<Comparison, String>;
    /// A version's note; an empty one removes it.
    fn set_note(&self, document: &Path, version: &str, note: &str) -> Result<(), String>;
}

/// The mobile app has no git folders (docs/spec/git-folder.md: the desktop app only).
#[cfg_attr(not(mobile), allow(dead_code))]
pub struct Unavailable;

#[cfg_attr(not(mobile), allow(dead_code))]
const UNAVAILABLE: &str = "History folders are in the desktop app only.";

impl GitStore for Unavailable {
    fn open_or_init(&self, _: &Path) -> Result<PathBuf, String> {
        Err(UNAVAILABLE.into())
    }
    fn usable(&self, _: &Path, _: &Path, _: Option<&[String]>) -> Result<Option<PathBuf>, String> {
        Err(UNAVAILABLE.into())
    }
    fn changes(&self, _: &Path, _: &Files) -> Result<Vec<String>, String> {
        Err(UNAVAILABLE.into())
    }
    fn commit(&self, _: &Path, _: &str, _: Option<&Files>) -> Result<Option<String>, String> {
        Err(UNAVAILABLE.into())
    }
    fn log(&self, _: &Path, _: usize) -> Result<Vec<Version>, String> {
        Err(UNAVAILABLE.into())
    }
    fn read(&self, _: &Path, _: &str, _: Option<&[String]>) -> Result<Vec<u8>, String> {
        Err(UNAVAILABLE.into())
    }
    fn compare(&self, _: &Path, _: &str) -> Result<Comparison, String> {
        Err(UNAVAILABLE.into())
    }
    fn set_note(&self, _: &Path, _: &str, _: &str) -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }
}

/// The versions the dialog lists at most (docs/spec/git-folder.md, Version history).
pub const LOG_LIMIT: usize = 200;
/// The files a package holds at most (docs/spec/quality.md, Malformed files).
pub const MAX_ENTRIES: usize = 20_000;

/// The folders turned on, kept in the app's config folder.
pub struct GitFolders {
    folders: Mutex<Vec<String>>,
    file: Option<PathBuf>,
    store: Box<dyn GitStore>,
    /// one history command at a time, in the order they came (`in_turn`)
    serial: tokio::sync::Mutex<()>,
}

impl GitFolders {
    pub fn new(file: Option<PathBuf>, store: Box<dyn GitStore>) -> Self {
        let folders = file
            .as_ref()
            .and_then(|file| std::fs::read(file).ok())
            .and_then(|bytes| serde_json::from_slice::<Vec<String>>(&bytes).ok())
            .unwrap_or_default();
        Self { folders: Mutex::new(folders), file, store, serial: tokio::sync::Mutex::new(()) }
    }

    pub fn folders(&self) -> Vec<String> {
        self.folders.lock().unwrap().clone()
    }

    /// The folder turned on that holds `path`, if any, both compared resolved: a document
    /// reached through a folder link belongs to the folder it is really in.
    pub fn folder_of(&self, path: &str) -> Option<String> {
        self.folders
            .lock()
            .unwrap()
            .iter()
            .find(|folder| granted_paths::inside_resolved(path, Path::new(folder.as_str())))
            .cloned()
    }

    /// Turn on `folder` for `document`, which must be in it; the repository's working folder.
    /// `own`: the files a package folder's format lists, by name below it.
    pub fn enable(&self, folder: &str, document: &str, own: Option<&[String]>) -> Result<String, String> {
        // the folder holds the document, and is never the document folder itself (or in it),
        // which cannot be its own history: refused before anything is made
        if !granted_paths::inside_resolved(document, Path::new(folder))
            || granted_paths::inside(folder, &[PathBuf::from(document)])
        {
            return Err("The folder does not hold the document.".into());
        }
        // first: a refusal leaves no new repository behind
        let usable = || self.store.usable(Path::new(folder), Path::new(document), own);
        let root = match usable()? {
            Some(root) => root,
            None => {
                let root = self.store.open_or_init(Path::new(folder))?;
                // settings for repositories in this place (`includeIf "gitdir:…"`) hold only now
                usable()?;
                root
            }
        };
        let mut folders = self.folders();
        if !folders.iter().any(|known| known == folder) {
            folders.push(folder.to_owned());
            self.remember(folders)?;
        }
        Ok(root.to_string_lossy().into_owned())
    }

    /// Stop keeping history for the folder that holds `path`, and any turned on above or below
    /// it that holds it too: saves there no longer commit; the repository and its history stay.
    /// The folder stopped, if there was one.
    pub fn disable(&self, path: &str) -> Result<Option<String>, String> {
        let Some(folder) = self.folder_of(path) else { return Ok(None) };
        let mut folders = self.folders();
        folders.retain(|known| !granted_paths::inside_resolved(path, Path::new(known)));
        self.remember(folders)?;
        Ok(Some(folder))
    }

    /// The folders turned on from now on, once the list is on disk: a list that cannot be
    /// written changes nothing.
    fn remember(&self, folders: Vec<String>) -> Result<(), String> {
        if let Some(file) = &self.file {
            let bytes = serde_json::to_vec(&folders).map_err(|error| error.to_string())?;
            let _ = file.parent().map(std::fs::create_dir_all);
            write_atomically(file, &bytes)?;
        }
        *self.folders.lock().unwrap() = folders;
        Ok(())
    }

    /// The document's path when it is in a folder turned on.
    fn document(&self, path: &str) -> Result<PathBuf, String> {
        self.folder_of(path)
            .map(|_| PathBuf::from(path))
            .ok_or_else(|| "The document is not in a folder with history.".into())
    }

    pub fn store(&self) -> &dyn GitStore {
        self.store.as_ref()
    }

    /// Clear all data: no folder is turned on any more; the repositories stay.
    pub fn forget(&self) {
        self.folders.lock().unwrap().clear();
        if let Some(file) = &self.file {
            let _ = std::fs::remove_file(file);
        }
    }
}

/// A document the user opened or saved with the app: a granted file or a path in a granted
/// folder; a folder only when it is a document folder, and never one that holds the app's
/// own folders, which a commit would copy into git.
fn document_granted(grants: &Grants, path: &str) -> Result<(), String> {
    grants.check(path).or_else(|_| grants.check_folder(path))?;
    if Path::new(path).is_dir() && !crate::launch_files::is_document_folder(Path::new(path)) {
        return Err("Only a document keeps history here, not another folder.".into());
    }
    if grants.holds_private(path) {
        return Err("GladOffice keeps no history of its own settings.".into());
    }
    Ok(())
}


pub fn git_folders(git: &GitFolders) -> Vec<String> {
    git.folders()
}

/// Turn history on for `folder`, picked with the folder dialog, which must hold `document`;
/// `entries`: the files its format lists in a package folder.
pub async fn git_folder_enable(
    git: &Arc<GitFolders>,
    grants: &Grants,
    folder: String,
    document: String,
    entries: Option<Vec<String>>,
) -> Result<String, String> {
    grants.check_folder(&folder)?;
    document_granted(grants, &document)?;
    with_git(git, move |git| git.enable(&folder, &document, entries.as_deref())).await
}

/// Stop keeping history for the folder that holds `path` (the repository stays).
pub fn git_folder_disable(grants: &Grants, git: &GitFolders, path: String) -> Result<Option<String>, String> {
    document_granted(grants, &path)?;
    git.disable(&path)
}

/// The folder turned on that holds `path`, or None.
pub fn git_folder_of(git: &GitFolders, path: String) -> Option<String> {
    git.folder_of(&path)
}
/// The files a save produced, framed as `git_read` frames them (`u32` name length, name,
/// `u32` size, bytes, little-endian).
pub(crate) fn unframe(mut bytes: &[u8]) -> Result<Files, String> {
    fn take<'a>(bytes: &mut &'a [u8], length: usize) -> Result<&'a [u8], String> {
        if bytes.len() < length {
            return Err("The save's files came cut short.".into());
        }
        let (head, rest) = bytes.split_at(length);
        *bytes = rest;
        Ok(head)
    }
    fn size(bytes: &mut &[u8]) -> Result<usize, String> {
        Ok(u32::from_le_bytes(take(bytes, 4)?.try_into().map_err(|_| "cut short")?) as usize)
    }
    let mut files = Files::new();
    while !bytes.is_empty() {
        // refused while it is read: a body of tiny entries never fills memory first
        if files.len() >= MAX_ENTRIES {
            return Err("The document is too large to keep its history.".into());
        }
        let length = size(&mut bytes)?;
        let name = String::from_utf8(take(&mut bytes, length)?.to_vec()).map_err(|e| e.to_string())?;
        let length = size(&mut bytes)?;
        files.push((name, take(&mut bytes, length)?.to_vec()));
    }
    Ok(files)
}

/// A save's files, decoded from the framed body as it is (one copy of the files, moved to
/// the blocking pool after); None when the body is empty.
fn files_of(body: &[u8]) -> Result<Option<Files>, String> {
    if body.is_empty() {
        Ok(None)
    } else {
        unframe(body).map(Some)
    }
}

// The commands that read or write history are async: they wait for their turn without holding
// a thread (a FIFO lock, so in the order they came), then run on the blocking pool. A long
// walk (Version history in a busy repository) never freezes the window, and never holds up
// the app's other async work (the AI requests and their cancelling).

/// Run `work` on the history folders, one command at a time in arrival order, off the async
/// workers. `take` runs once the turn is taken (a save decodes its request body there, and
/// the files are moved, not copied, to the blocking pool), so a
/// command's place in the queue is where it arrived, never after its body was read.
pub(crate) async fn in_turn<P: Send + 'static, T: Send + 'static>(
    serial: &tokio::sync::Mutex<()>,
    take: impl FnOnce() -> P,
    work: impl FnOnce(P) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let _turn = serial.lock().await;
    let input = take();
    crate::rt::spawn_blocking(move || work(input))
        .await
        .map_err(|_| "The history folder could not be used.".to_string())?
}

/// `work` given the app's history folders and what `take` copied, in turn (`in_turn`).
async fn with_git_taking<P: Send + 'static, T: Send + 'static>(
    git: &Arc<GitFolders>,
    take: impl FnOnce() -> P,
    work: impl FnOnce(&GitFolders, P) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let shared = git.clone();
    in_turn(&git.serial, take, move |input| work(&shared, input)).await
}

/// `work` given the app's history folders, in turn (`in_turn`).
async fn with_git<T: Send + 'static>(
    git: &Arc<GitFolders>,
    work: impl FnOnce(&GitFolders) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    with_git_taking(git, || (), move |git, ()| work(git)).await
}

/// What a save's files (the framed body) change against the last version.
pub async fn git_changes(
    git: &Arc<GitFolders>,
    grants: &Grants,
    path: String,
    body: &[u8],
) -> Result<Vec<String>, String> {
    document_granted(grants, &path)?;
    with_git_taking(
        git,
        || files_of(body),
        move |git, files| git.store().changes(&git.document(&path)?, &files?.unwrap_or_default()),
    )
    .await
}

/// Commit the document: the bytes its save produced (the body, framed), or what is on disk
/// (an empty body: turning on, refused when git ignores one of the document's own files,
/// `entries` as `git_folder_enable` takes them).
pub async fn git_commit(
    git: &Arc<GitFolders>,
    grants: &Grants,
    path: String,
    message: String,
    entries: Option<Vec<String>>,
    body: &[u8],
) -> Result<Option<String>, String> {
    document_granted(grants, &path)?;
    with_git_taking(
        git,
        || files_of(body),
        move |git, files| {
            let (document, files) = (git.document(&path)?, files?);
            if files.is_none() {
                git.store().usable(&document, &document, entries.as_deref())?;
            }
            git.store().commit(&document, &message, files.as_ref())
        },
    )
    .await
}

pub async fn git_log(git: &Arc<GitFolders>, grants: &Grants, path: String) -> Result<Vec<Version>, String> {
    document_granted(grants, &path)?;
    with_git(git, move |git| git.store().log(&git.document(&path)?, LOG_LIMIT)).await
}

pub async fn git_read(
    git: &Arc<GitFolders>,
    grants: &Grants,
    path: String,
    version: String,
    entries: Option<Vec<String>>,
) -> Result<Vec<u8>, String> {
    document_granted(grants, &path)?;
    with_git(git, move |git| git.store().read(&git.document(&path)?, &version, entries.as_deref())).await
}

pub async fn git_compare(
    git: &Arc<GitFolders>,
    grants: &Grants,
    path: String,
    version: String,
) -> Result<Comparison, String> {
    document_granted(grants, &path)?;
    with_git(git, move |git| git.store().compare(&git.document(&path)?, &version)).await
}

pub async fn git_set_note(
    git: &Arc<GitFolders>,
    grants: &Grants,
    path: String,
    version: String,
    note: String,
) -> Result<(), String> {
    document_granted(grants, &path)?;
    with_git(git, move |git| git.store().set_note(&git.document(&path)?, &version, note.trim())).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn history_commands_run_in_arrival_order_without_holding_up_other_requests() {
        use std::sync::Arc;
        use std::time::Duration;
        let serial = Arc::new(tokio::sync::Mutex::new(()));
        let order = Arc::new(Mutex::new(Vec::new()));
        let mut runs = Vec::new();
        for turn in 0..3 {
            let (serial, order) = (serial.clone(), order.clone());
            runs.push(tokio::spawn(async move {
                in_turn(&serial, || (), move |()| {
                    std::thread::sleep(Duration::from_millis(150));
                    order.lock().unwrap().push(turn);
                    Ok(())
                })
                .await
            }));
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        // a long walk and two waiting commands leave both workers free for other requests
        let other = tokio::time::timeout(Duration::from_millis(100), tokio::time::sleep(Duration::from_millis(10)));
        assert!(other.await.is_ok());
        for run in runs {
            run.await.unwrap().unwrap();
        }
        assert_eq!(*order.lock().unwrap(), [0, 1, 2]);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_commit_takes_its_place_in_the_queue_before_it_decodes_its_files() {
        use std::sync::Arc;
        use std::time::Duration;
        let serial = Arc::new(tokio::sync::Mutex::new(()));
        let order = Arc::new(Mutex::new(Vec::new()));
        // a save is running; a second one arrives, then a history request
        let running = {
            let (serial, order) = (serial.clone(), order.clone());
            tokio::spawn(async move {
                in_turn(&serial, || (), move |()| {
                    std::thread::sleep(Duration::from_millis(150));
                    order.lock().unwrap().push("first save");
                    Ok(())
                })
                .await
            })
        };
        tokio::time::sleep(Duration::from_millis(20)).await;
        let saving = {
            let (serial, order) = (serial.clone(), order.clone());
            let read = order.clone();
            tokio::spawn(async move {
                in_turn(
                    &serial,
                    // the body is read only in its turn, after the save before it
                    move || read.lock().unwrap().push("body read"),
                    move |()| {
                        order.lock().unwrap().push("second save");
                        Ok(())
                    },
                )
                .await
            })
        };
        tokio::time::sleep(Duration::from_millis(20)).await;
        let log = {
            let (serial, order) = (serial.clone(), order.clone());
            tokio::spawn(async move {
                in_turn(&serial, || (), move |()| {
                    order.lock().unwrap().push("log");
                    Ok(())
                })
                .await
            })
        };
        for run in [running, saving, log] {
            run.await.unwrap().unwrap();
        }
        assert_eq!(*order.lock().unwrap(), ["first save", "body read", "second save", "log"]);
    }

    struct NoGit;
    impl GitStore for NoGit {
        fn open_or_init(&self, folder: &Path) -> Result<PathBuf, String> {
            Ok(folder.to_path_buf())
        }
        fn usable(&self, _: &Path, _: &Path, _: Option<&[String]>) -> Result<Option<PathBuf>, String> {
            Ok(None)
        }
        fn changes(&self, _: &Path, _: &Files) -> Result<Vec<String>, String> {
            Ok(vec![])
        }
        fn commit(&self, _: &Path, _: &str, _: Option<&Files>) -> Result<Option<String>, String> {
            Ok(None)
        }
        fn log(&self, _: &Path, _: usize) -> Result<Vec<Version>, String> {
            Ok(vec![])
        }
        fn read(&self, _: &Path, _: &str, _: Option<&[String]>) -> Result<Vec<u8>, String> {
            Ok(vec![])
        }
        fn compare(&self, _: &Path, _: &str) -> Result<Comparison, String> {
            Ok(Comparison::default())
        }
        fn set_note(&self, _: &Path, _: &str, _: &str) -> Result<(), String> {
            Ok(())
        }
    }

    #[test]
    fn a_saves_framed_files_are_read_back_or_refused_when_cut_short() {
        let mut body = Vec::new();
        for (name, bytes) in [("", b"<svg/>".as_slice()), ("a/b", b"x".as_slice())] {
            body.extend((name.len() as u32).to_le_bytes());
            body.extend(name.as_bytes());
            body.extend((bytes.len() as u32).to_le_bytes());
            body.extend(bytes);
        }
        assert_eq!(unframe(&body).unwrap(), vec![(String::new(), b"<svg/>".to_vec()), ("a/b".into(), b"x".to_vec())]);
        assert!(unframe(&body[..body.len() - 1]).is_err());
        assert!(unframe(&body[..2]).is_err());
    }

    #[test]
    fn a_save_of_more_files_than_a_package_holds_is_refused_while_it_is_read() {
        let mut body = Vec::new();
        for _ in 0..=MAX_ENTRIES {
            body.extend(0u32.to_le_bytes());
            body.extend(0u32.to_le_bytes());
        }
        assert!(unframe(&body).is_err());
        assert_eq!(unframe(&body[..8]).unwrap().len(), 1);
    }

    #[test]
    fn only_a_document_file_or_folder_keeps_history_and_never_one_holding_the_apps_own() {
        let dir = std::env::temp_dir().join(format!("gladoffice-git-documents-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let private = dir.join(".config/gladoffice");
        std::fs::create_dir_all(&private).unwrap();
        std::fs::create_dir_all(dir.join("plain")).unwrap();
        std::fs::create_dir_all(dir.join("report.gladdoc")).unwrap();
        std::fs::write(dir.join("report.gladdoc/mimetype"), "application/vnd.gladoffice.document+zip").unwrap();
        std::fs::write(dir.join("notes.txt"), "x").unwrap();
        // a document folder that holds one of the app's own folders
        let held = dir.join("held.gladdoc");
        std::fs::create_dir_all(held.join("own")).unwrap();
        std::fs::write(held.join("mimetype"), "application/vnd.gladoffice.document+zip").unwrap();
        let grants = Grants::default();
        grants.protect(vec![private.clone(), held.join("own")]);
        grants.grant_folder(&dir.to_string_lossy());
        let path = |name: &str| dir.join(name).to_string_lossy().into_owned();
        assert!(document_granted(&grants, &path("report.gladdoc")).is_ok());
        assert!(document_granted(&grants, &path("notes.txt")).is_ok());
        assert!(document_granted(&grants, &path("plain")).is_err(), "an ordinary folder");
        assert!(document_granted(&grants, &path(".config")).is_err(), "it holds the app's own folder");
        assert!(document_granted(&grants, &path("held.gladdoc")).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn a_document_reached_through_a_folder_link_belongs_to_the_folder_it_is_in() {
        let dir = std::env::temp_dir().join(format!("gladoffice-git-linked-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("project")).unwrap();
        std::fs::create_dir_all(dir.join("other")).unwrap();
        std::os::unix::fs::symlink(dir.join("other"), dir.join("project/other")).unwrap();
        let folders = GitFolders::new(None, Box::new(NoGit));
        let project = dir.join("project").to_string_lossy().into_owned();
        let own = dir.join("project/report.gladdoc").to_string_lossy().into_owned();
        folders.enable(&project, &own, None).unwrap();
        let through = dir.join("project/other/report.gladdoc").to_string_lossy().into_owned();
        assert_eq!(folders.folder_of(&own).as_deref(), Some(project.as_str()));
        assert_eq!(folders.folder_of(&through), None, "it is in `other`, which keeps no history");
        assert!(folders.enable(&project, &through, None).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn paths_outside_a_folder_turned_on_are_refused() {
        let dir = std::env::temp_dir().join(format!("gladoffice-git-folders-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("project")).unwrap();
        let list = dir.join("config").join("git-folders.json");
        let folders = GitFolders::new(Some(list.clone()), Box::new(NoGit));
        let project = dir.join("project");
        let document = project.join("report.gladdoc");
        let elsewhere = dir.join("other.gladdoc");
        let (project, document, elsewhere) =
            (project.to_str().unwrap(), document.to_str().unwrap(), elsewhere.to_str().unwrap());
        assert!(folders.enable(project, elsewhere, None).is_err(), "the folder must hold the document");
        // the document folder itself, or a folder in it, is never its own history folder
        assert!(folders.enable(document, document, None).is_err());
        assert!(folders.enable(&format!("{document}/text"), document, None).is_err());
        assert!(folders.folders().is_empty());
        assert!(folders.document(document).is_err());
        folders.enable(project, document, None).unwrap();
        assert_eq!(folders.folder_of(document).as_deref(), Some(project));
        assert!(folders.document(elsewhere).is_err());
        // remembered across restarts, and forgotten by Clear all data
        assert_eq!(GitFolders::new(Some(list.clone()), Box::new(NoGit)).folders(), vec![project.to_owned()]);
        folders.forget();
        assert!(GitFolders::new(Some(list.clone()), Box::new(NoGit)).folders().is_empty());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn stopping_reaches_every_folder_turned_on_around_the_document() {
        let dir = std::env::temp_dir().join(format!("gladoffice-git-nested-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("project/drafts")).unwrap();
        let folders = GitFolders::new(None, Box::new(NoGit));
        let path = |name: &str| dir.join(name).to_string_lossy().into_owned();
        // a document in the inner folder first, then one beside it
        folders.enable(&path("project/drafts"), &path("project/drafts/a.svg"), None).unwrap();
        folders.enable(&path("project"), &path("project/b.svg"), None).unwrap();
        folders.disable(&path("project/drafts/a.svg")).unwrap();
        assert!(folders.document(&path("project/drafts/a.svg")).is_err(), "saves there no longer commit");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_list_that_cannot_be_written_turns_nothing_on_or_off() {
        let dir = std::env::temp_dir().join(format!("gladoffice-git-list-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("project")).unwrap();
        // a file where the config folder goes
        std::fs::write(dir.join("config"), "").unwrap();
        let folders = GitFolders::new(Some(dir.join("config/git-folders.json")), Box::new(NoGit));
        let path = |name: &str| dir.join(name).to_string_lossy().into_owned();
        assert!(folders.enable(&path("project"), &path("project/a.svg"), None).is_err());
        assert!(folders.folders().is_empty());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn stopping_forgets_the_folder_and_keeps_its_history() {
        let dir = std::env::temp_dir().join(format!("gladoffice-git-stop-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("project")).unwrap();
        let list = dir.join("git-folders.json");
        let folders = GitFolders::new(Some(list.clone()), Box::new(NoGit));
        let project = dir.join("project");
        let document = project.join("deck.glad");
        let (project, document) = (project.to_str().unwrap(), document.to_str().unwrap());
        folders.enable(project, document, None).unwrap();
        std::fs::create_dir_all(dir.join("project/.git")).unwrap();
        assert_eq!(folders.disable(document).unwrap().as_deref(), Some(project));
        assert!(folders.document(document).is_err(), "saves there no longer commit");
        assert!(GitFolders::new(Some(list.clone()), Box::new(NoGit)).folders().is_empty());
        assert!(dir.join("project/.git").is_dir(), "the history stays");
        assert_eq!(folders.disable(document).unwrap(), None);
        assert!(GitFolders::new(Some(list), Box::new(NoGit)).folders().is_empty());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
