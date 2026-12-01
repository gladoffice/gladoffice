// SPDX-License-Identifier: Apache-2.0
//! Git folders (docs/spec/git-folder.md): the folders the user turned history on for, the
//! small interface the app needs from git (`GitStore`) and the commands. The git library is
//! behind the trait, in `git_gix.rs`; nothing here knows which one it is.
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::ipc::Response;
use tauri::State;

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
    /// Refused when the repository's attributes give the document a filter or an encoding:
    /// the app commits raw bytes and runs no program.
    fn usable(&self, document: &Path) -> Result<(), String>;
    /// What the document on disk holds, as one id (`digest`).
    fn digest(&self, document: &Path) -> Result<String, String>;
    /// The document's entries that differ from its last version.
    fn changes(&self, document: &Path) -> Result<Vec<String>, String>;
    /// Commit the document's path alone, and git's index for it: the bytes a save produced
    /// (`given`), or what is on disk; None when nothing changed.
    fn commit(&self, document: &Path, message: &str, given: Option<&Files>) -> Result<Option<String>, String>;
    /// The versions that changed the document, newest first, at most `limit`.
    fn log(&self, document: &Path, limit: usize) -> Result<Vec<Version>, String>;
    /// The document's files at a version (`HEAD`: the last one, `<id>^`: the one before), or
    /// only `entries`, framed (`u32` name length, name, `u32` size, bytes, little-endian);
    /// refused past the package limits before anything is loaded.
    fn read(&self, document: &Path, version: &str, entries: Option<&[String]>) -> Result<Vec<u8>, String>;
    /// What a version changed against the version before it.
    fn compare(&self, document: &Path, version: &str) -> Result<Comparison, String>;
    /// Restore a version: what is on disk becomes a version (`before`) and goes to a backup,
    /// the version replaces it only while the disk still holds exactly that, and is committed
    /// (`after`). Some(warning) when the version is on disk but its commit failed.
    fn restore(&self, document: &Path, version: &str, before: &str, after: &str) -> Result<Option<String>, String>;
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
    fn usable(&self, _: &Path) -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }
    fn digest(&self, _: &Path) -> Result<String, String> {
        Err(UNAVAILABLE.into())
    }
    fn changes(&self, _: &Path) -> Result<Vec<String>, String> {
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
    fn restore(&self, _: &Path, _: &str, _: &str, _: &str) -> Result<Option<String>, String> {
        Err(UNAVAILABLE.into())
    }
    fn set_note(&self, _: &Path, _: &str, _: &str) -> Result<(), String> {
        Err(UNAVAILABLE.into())
    }
}

/// The versions the dialog lists at most (docs/spec/git-folder.md, Version history).
pub const LOG_LIMIT: usize = 200;

/// The folders turned on, kept in the app's config folder.
pub struct GitFolders {
    folders: Mutex<Vec<String>>,
    file: Option<PathBuf>,
    store: Box<dyn GitStore>,
}

impl GitFolders {
    pub fn new(file: Option<PathBuf>, store: Box<dyn GitStore>) -> Self {
        let folders = file
            .as_ref()
            .and_then(|file| std::fs::read(file).ok())
            .and_then(|bytes| serde_json::from_slice::<Vec<String>>(&bytes).ok())
            .unwrap_or_default();
        Self { folders: Mutex::new(folders), file, store }
    }

    pub fn folders(&self) -> Vec<String> {
        self.folders.lock().unwrap().clone()
    }

    /// The folder turned on that holds `path`, if any.
    pub fn folder_of(&self, path: &str) -> Option<String> {
        self.folders
            .lock()
            .unwrap()
            .iter()
            .find(|folder| granted_paths::inside(path, &[PathBuf::from(folder.as_str())]))
            .cloned()
    }

    /// Turn on `folder` for `document`, which must be in it; the repository's working folder.
    pub fn enable(&self, folder: &str, document: &str) -> Result<String, String> {
        // the folder holds the document, and is never the document folder itself (or in it),
        // which cannot be its own history: refused before anything is made
        if !granted_paths::inside(document, &[PathBuf::from(folder)])
            || granted_paths::inside(folder, &[PathBuf::from(document)])
        {
            return Err("The folder does not hold the document.".into());
        }
        let root = self.store.open_or_init(Path::new(folder))?;
        // a repository that would run a filter or re-encode the document is refused here
        self.store.usable(Path::new(document))?;
        let mut folders = self.folders.lock().unwrap();
        if !folders.iter().any(|known| known == folder) {
            folders.push(folder.to_owned());
            if let Some(file) = &self.file {
                let bytes = serde_json::to_vec(&*folders).map_err(|error| error.to_string())?;
                let _ = file.parent().map(std::fs::create_dir_all);
                write_atomically(file, &bytes)?;
            }
        }
        Ok(root.to_string_lossy().into_owned())
    }

    /// Stop keeping history for the folder that holds `path`: saves there no longer commit;
    /// the repository and its history stay. The folder stopped, if there was one.
    pub fn disable(&self, path: &str) -> Result<Option<String>, String> {
        let Some(folder) = self.folder_of(path) else { return Ok(None) };
        let mut folders = self.folders.lock().unwrap();
        folders.retain(|known| *known != folder);
        if let Some(file) = &self.file {
            let bytes = serde_json::to_vec(&*folders).map_err(|error| error.to_string())?;
            write_atomically(file, &bytes)?;
        }
        Ok(Some(folder))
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

/// A document the user opened or saved with the app: a granted file or a path in a granted folder.
fn granted(grants: &Grants, path: &str) -> Result<(), String> {
    grants.check(path).or_else(|_| grants.check_folder(path))
}

#[tauri::command]
pub fn git_folders(git: State<'_, GitFolders>) -> Vec<String> {
    git.folders()
}

/// Turn history on for `folder`, picked with the folder dialog, which must hold `document`.
#[tauri::command]
pub fn git_folder_enable(
    grants: State<'_, Grants>,
    git: State<'_, GitFolders>,
    folder: String,
    document: String,
) -> Result<String, String> {
    grants.check_folder(&folder)?;
    granted(&grants, &document)?;
    git.enable(&folder, &document)
}

/// Stop keeping history for the folder that holds `path` (the repository stays).
#[tauri::command]
pub fn git_folder_disable(
    grants: State<'_, Grants>,
    git: State<'_, GitFolders>,
    path: String,
) -> Result<Option<String>, String> {
    granted(&grants, &path)?;
    git.disable(&path)
}

/// The folder turned on that holds `path`, or None.
#[tauri::command]
pub fn git_folder_of(git: State<'_, GitFolders>, path: String) -> Option<String> {
    git.folder_of(&path)
}

#[tauri::command]
pub fn git_changes(grants: State<'_, Grants>, git: State<'_, GitFolders>, path: String) -> Result<Vec<String>, String> {
    granted(&grants, &path)?;
    git.store().changes(&git.document(&path)?)
}

/// The files a save produced, framed as `git_read` frames them (`u32` name length, name,
/// `u32` size, bytes, little-endian).
fn unframe(mut bytes: &[u8]) -> Result<Files, String> {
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
        let length = size(&mut bytes)?;
        let name = String::from_utf8(take(&mut bytes, length)?.to_vec()).map_err(|e| e.to_string())?;
        let length = size(&mut bytes)?;
        files.push((name, take(&mut bytes, length)?.to_vec()));
    }
    Ok(files)
}

/// Commit the document: the bytes its save produced (the body, framed), or what is on disk
/// (an empty body); the path and message are percent-encoded headers.
#[tauri::command]
pub fn git_commit(
    grants: State<'_, Grants>,
    git: State<'_, GitFolders>,
    request: tauri::ipc::Request<'_>,
) -> Result<Option<String>, String> {
    let header = |name: &str| -> Result<String, String> {
        let value = request.headers().get(name).and_then(|value| value.to_str().ok()).ok_or("The commit request is incomplete.")?;
        crate::percent_decode(value)
    };
    let (path, message) = (header("path")?, header("message")?);
    granted(&grants, &path)?;
    let body = crate::body_bytes(request.body()).unwrap_or_default();
    let given = if body.is_empty() { None } else { Some(unframe(&body)?) };
    git.store().commit(&git.document(&path)?, &message, given.as_ref())
}

/// What the document on disk holds, as one id: the baseline automatic writes check against.
#[tauri::command]
pub fn git_digest(grants: State<'_, Grants>, git: State<'_, GitFolders>, path: String) -> Result<String, String> {
    granted(&grants, &path)?;
    git.store().digest(&git.document(&path)?)
}

#[tauri::command]
pub fn git_log(grants: State<'_, Grants>, git: State<'_, GitFolders>, path: String) -> Result<Vec<Version>, String> {
    granted(&grants, &path)?;
    git.store().log(&git.document(&path)?, LOG_LIMIT)
}

#[tauri::command]
pub fn git_read(
    grants: State<'_, Grants>,
    git: State<'_, GitFolders>,
    path: String,
    version: String,
    entries: Option<Vec<String>>,
) -> Result<Response, String> {
    granted(&grants, &path)?;
    Ok(Response::new(git.store().read(&git.document(&path)?, &version, entries.as_deref())?))
}

/// Restore a version over the document (docs/spec/git-folder.md, Version history): what is on
/// disk is kept as a version first and replaced only while it is still exactly that.
#[tauri::command]
pub fn git_restore(
    grants: State<'_, Grants>,
    git: State<'_, GitFolders>,
    path: String,
    version: String,
    before: String,
    after: String,
) -> Result<Option<String>, String> {
    grants.check_folder(&path)?;
    git.store().restore(&git.document(&path)?, &version, &before, &after)
}

#[tauri::command]
pub fn git_compare(
    grants: State<'_, Grants>,
    git: State<'_, GitFolders>,
    path: String,
    version: String,
) -> Result<Comparison, String> {
    granted(&grants, &path)?;
    git.store().compare(&git.document(&path)?, &version)
}

#[tauri::command]
pub fn git_set_note(
    grants: State<'_, Grants>,
    git: State<'_, GitFolders>,
    path: String,
    version: String,
    note: String,
) -> Result<(), String> {
    granted(&grants, &path)?;
    git.store().set_note(&git.document(&path)?, &version, note.trim())
}

#[cfg(test)]
mod tests {
    use super::*;

    struct NoGit;
    impl GitStore for NoGit {
        fn open_or_init(&self, folder: &Path) -> Result<PathBuf, String> {
            Ok(folder.to_path_buf())
        }
        fn usable(&self, _: &Path) -> Result<(), String> {
            Ok(())
        }
        fn digest(&self, _: &Path) -> Result<String, String> {
            Ok(String::new())
        }
        fn changes(&self, _: &Path) -> Result<Vec<String>, String> {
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
        fn restore(&self, _: &Path, _: &str, _: &str, _: &str) -> Result<Option<String>, String> {
            Ok(None)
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
        assert!(folders.enable(project, elsewhere).is_err(), "the folder must hold the document");
        // the document folder itself, or a folder in it, is never its own history folder
        assert!(folders.enable(document, document).is_err());
        assert!(folders.enable(&format!("{document}/text"), document).is_err());
        assert!(folders.folders().is_empty());
        assert!(folders.document(document).is_err());
        folders.enable(project, document).unwrap();
        assert_eq!(folders.folder_of(document).as_deref(), Some(project));
        assert!(folders.document(elsewhere).is_err());
        // remembered across restarts, and forgotten by Clear all data
        assert_eq!(GitFolders::new(Some(list.clone()), Box::new(NoGit)).folders(), vec![project.to_owned()]);
        folders.forget();
        assert!(GitFolders::new(Some(list.clone()), Box::new(NoGit)).folders().is_empty());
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
        folders.enable(project, document).unwrap();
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
