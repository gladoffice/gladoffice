// SPDX-License-Identifier: Apache-2.0
// The paths the user granted, kept across restarts (docs/spec/desktop-file-access.md).
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use crate::atomic_save::verbatim;
use crate::granted_paths::{self, GrantedPaths};
use crate::atomic_save::write_unsynced;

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
    /// run once after the next check, for the tests that swap a folder between check and use
    #[cfg(all(test, unix))]
    after_check: Mutex<Option<Box<dyn FnOnce() + Send>>>,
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
            // A lost list only means asking through a dialog again after a restart, and the main
            // process waits here.
            if let Ok(bytes) = serde_json::to_vec(granted.entries()) {
                let _ = file.parent().map(std::fs::create_dir_all);
                let _ = write_unsynced(file, &bytes);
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
        let resolved = self.paths.lock().unwrap().granted_in_folder(path);
        self.not_private(resolved).ok_or_else(|| self.refusal(path, FOLDER_REFUSED))
    }

    /// An entry inside a granted folder to remove, by its own name in its resolved folder (a
    /// link is the link itself); never a granted folder itself.
    pub(crate) fn check_entry(&self, path: &str) -> Result<PathBuf, String> {
        let resolved = self.paths.lock().unwrap().entry_in_folder(path);
        self.not_private(resolved).ok_or_else(|| FOLDER_REFUSED.into())
    }

    /// `path` was granted exactly as written: compared as text, with no file system call.
    pub(crate) fn holds(&self, path: &str) -> bool {
        let granted = self.paths.lock().unwrap();
        // Windows resolves a granted folder to its `\\?\` form
        granted.holds(path) || (cfg!(windows) && granted.holds(&verbatim(path)))
    }

    /// A granted file as resolved when it was checked, which the command then uses.
    pub(crate) fn check(&self, path: &str) -> Result<PathBuf, String> {
        let resolved = self.paths.lock().unwrap().granted(path);
        self.not_private(resolved)
            .ok_or_else(|| self.refusal(path, "GladOffice can only use files you opened or saved with it. Open the file again."))
    }

    /// Why a check failed: `otherwise`, or the drive or folder of a path that was granted is not
    /// there. Only a granted path is looked at, so the page learns of no other folder.
    fn refusal(&self, path: &str, otherwise: &str) -> String {
        let gone = |folder: &Path| match std::fs::metadata(folder) {
            Ok(meta) => !meta.is_dir(),
            Err(error) => error.kind() != std::io::ErrorKind::PermissionDenied,
        };
        if self.holds(path) && Path::new(path).parent().is_some_and(gone) {
            return format!("{FOLDER_MISSING}The drive or folder of {path} cannot be found.");
        }
        otherwise.into()
    }

    /// The app's own folders are judged on the path the grant check resolved, not resolved again.
    fn not_private(&self, resolved: Option<PathBuf>) -> Option<PathBuf> {
        let resolved = resolved.filter(|resolved| !granted_paths::under(resolved, &self.private.lock().unwrap()));
        #[cfg(all(test, unix))]
        if let Some(hook) = self.after_check.lock().unwrap().take() {
            hook();
        }
        resolved
    }

    #[cfg(all(test, unix))]
    pub(crate) fn after_check(&self, hook: impl FnOnce() + Send + 'static) {
        *self.after_check.lock().unwrap() = Some(Box::new(hook));
    }
}

/// The start of that refusal: the desktop adapter (packages/platform/src/desktop.ts) shows it in
/// the user's language.
pub(crate) const FOLDER_MISSING: &str = "folder-missing: ";

const FOLDER_REFUSED: &str = "GladOffice can only use folders you opened or saved with it. Open the folder again.";

#[cfg(test)]
mod tests {
    use super::*;

    /// a drive unplugged or a folder renamed since; a path never granted learns nothing of it
    #[test]
    fn a_granted_file_whose_folder_is_gone_says_so() {
        // as a dialog gives it: Windows' temporary folder may have a short name
        let temp = std::fs::canonicalize(std::env::temp_dir()).unwrap().to_string_lossy().into_owned();
        let dir = Path::new(temp.trim_start_matches(r"\\?\")).join(format!("gladoffice-gone-{}", std::process::id()));
        let inner = dir.join("usb");
        std::fs::create_dir_all(inner.join("Report.gladdoc")).unwrap();
        let path = |name: &str| inner.join(name).to_string_lossy().into_owned();
        std::fs::write(path("a.txt"), b"a").unwrap();
        let grants = Grants::default();
        grants.grant(&[path("a.txt")]);
        grants.grant_folder(&path("Report.gladdoc"));
        // the file alone gone: a save writes it anew
        std::fs::remove_file(path("a.txt")).unwrap();
        assert!(grants.check(&path("a.txt")).is_ok());
        // a package folder alone renamed
        let renamed = inner.join("Old.gladdoc");
        std::fs::rename(path("Report.gladdoc"), &renamed).unwrap();
        let listed = crate::package_folders::list_dir(&grants, path("Report.gladdoc"), None);
        assert!(listed.err().unwrap().starts_with("folder-missing:"));
        std::fs::rename(&renamed, path("Report.gladdoc")).unwrap();
        std::fs::rename(&inner, dir.join("renamed")).unwrap();
        assert!(grants.check(&path("a.txt")).unwrap_err().starts_with("folder-missing:"));
        assert!(!grants.check(&path("b.txt")).unwrap_err().starts_with("folder-missing:"));
        assert!(grants.check_folder(&path("Report.gladdoc")).unwrap_err().starts_with("folder-missing:"));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_apps_own_folders_are_refused_on_the_resolved_path() {
        let dir = std::fs::canonicalize(std::env::temp_dir())
            .unwrap()
            .join(format!("gladoffice-private-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("data")).unwrap();
        std::fs::write(dir.join("data/granted-paths.json"), b"[]").unwrap();
        let grants = Grants::default();
        grants.grant_folder(&dir.to_string_lossy());
        grants.protect(vec![dir.join("data")]);
        let inside = dir.join("data/granted-paths.json").to_string_lossy().into_owned();
        assert!(grants.check(&inside).is_err());
        assert!(grants.check_folder(&inside).is_err());
        assert!(grants.check_entry(&inside).is_err());
        assert!(grants.check(&dir.join("data/../a.txt").to_string_lossy()).is_ok());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
