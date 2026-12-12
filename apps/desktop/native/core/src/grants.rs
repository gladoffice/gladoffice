// SPDX-License-Identifier: Apache-2.0
// The paths the user granted, kept across restarts (docs/spec/desktop-file-access.md).
use std::path::PathBuf;
use std::sync::Mutex;

use crate::granted_paths::{self, GrantedPaths};
use crate::write_atomically;

/// The only paths `read_file` and `write_file` may touch, saved across restarts. Never the
/// app's own folders: the local agent settings and the granted paths live there.
#[derive(Default)]
pub struct Grants {
    paths: Mutex<GrantedPaths>,
    file: Mutex<Option<PathBuf>>,
    private: Mutex<Vec<PathBuf>>,
    /// how often the list was saved, for the tests
    #[cfg(test)]
    pub(crate) saves: std::sync::atomic::AtomicUsize,
}

impl Grants {
    /// Adopt the list saved by an earlier run, keeping anything granted meanwhile.
    pub fn load(&self, file: Option<PathBuf>) {
        let mut entries = file
            .as_ref()
            .and_then(|file| std::fs::read(file).ok())
            .and_then(|bytes| serde_json::from_slice::<Vec<String>>(&bytes).ok())
            .unwrap_or_default();
        let mut granted = self.paths.lock().unwrap();
        entries.extend(granted.entries().iter().cloned());
        *granted = GrantedPaths::new(entries);
        *self.file.lock().unwrap() = file;
    }

    /// The app's own folders, refused whatever is granted.
    pub fn protect(&self, dirs: Vec<PathBuf>) {
        *self.private.lock().unwrap() = dirs;
    }

    fn private(&self, path: &str) -> bool {
        granted_paths::inside(path, &self.private.lock().unwrap())
    }

    /// Whether one of the app's own folders is inside `path` (or is it).
    pub(crate) fn holds_private(&self, path: &str) -> bool {
        let folder = [PathBuf::from(path)];
        self.private.lock().unwrap().iter().any(|own| granted_paths::inside(&own.to_string_lossy(), &folder))
    }

    pub fn grant(&self, paths: &[String]) {
        self.grant_all(paths.iter().map(String::as_str), []);
    }

    /// A package folder the user picked (package_folders.rs): what is inside it is granted.
    pub fn grant_folder(&self, path: &str) {
        self.grant_all([], [path]);
    }

    /// Files one by one and folders with what they hold, the list saved once for them all.
    pub(crate) fn grant_all<'a>(&self, files: impl IntoIterator<Item = &'a str>, folders: impl IntoIterator<Item = &'a str>) {
        let mut granted = self.paths.lock().unwrap();
        let mut changed = false;
        for path in files.into_iter().filter(|path| !self.private(path)) {
            changed |= granted.grant(path);
        }
        for path in folders.into_iter().filter(|path| !self.private(path)) {
            changed |= granted.grant_folder(path);
        }
        self.persist(changed, &granted);
    }

    fn persist(&self, changed: bool, granted: &GrantedPaths) {
        #[cfg(test)]
        if changed {
            self.saves.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        }
        if let (true, Some(file)) = (changed, &*self.file.lock().unwrap()) {
            // A lost list only means asking through a dialog again after a restart.
            if let Ok(bytes) = serde_json::to_vec(granted.entries()) {
                let _ = file.parent().map(std::fs::create_dir_all);
                let _ = write_atomically(file, &bytes);
            }
        }
    }

    /// Clear all data: no path is granted any more, now or after a restart.
    pub(crate) fn forget(&self) {
        *self.paths.lock().unwrap() = GrantedPaths::new(Vec::new());
        if let Some(file) = &*self.file.lock().unwrap() {
            let _ = std::fs::remove_file(file);
        }
    }

    /// A path inside a granted package folder, for the folder commands, as resolved when it
    /// was checked: the command uses that, not `path` (desktop-file-access.md, Checked, then used).
    pub(crate) fn check_folder(&self, path: &str) -> Result<PathBuf, String> {
        match self.paths.lock().unwrap().granted_in_folder(path) {
            Some(resolved) if !self.private(path) => Ok(resolved),
            _ => Err("GladOffice can only use folders you opened or saved with it. Open the folder again.".into()),
        }
    }

    /// `path` was granted exactly as written: compared as text, with no file system call.
    pub(crate) fn holds(&self, path: &str) -> bool {
        self.paths.lock().unwrap().holds(path)
    }

    pub(crate) fn is_granted_folder(&self, path: &str) -> bool {
        self.paths.lock().unwrap().is_folder(path)
    }

    /// A granted file as resolved when it was checked, which the command then uses.
    pub(crate) fn check(&self, path: &str) -> Result<PathBuf, String> {
        match self.paths.lock().unwrap().granted(path) {
            Some(resolved) if !self.private(path) => Ok(resolved),
            _ => Err("GladOffice can only use files you opened or saved with it. Open the file again.".into()),
        }
    }
}
