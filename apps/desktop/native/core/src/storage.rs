// SPDX-License-Identifier: Apache-2.0
//! Storage in Updates and storage (docs/spec/desktop.md, Updates and storage): how much
//! the app keeps on disk, clearing the webview's HTTP cache (templates, fonts, pictures
//! and music from our sites; the app has no service worker to keep them), and clearing
//! everything the app stored.
use std::path::{Path, PathBuf};

use serde::Serialize;

/// Bytes of the files under `dir`, without following links; 0 when it does not exist.
pub fn folder_size(dir: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    entries
        .flatten()
        .map(|entry| match entry.file_type() {
            Ok(kind) if kind.is_dir() => folder_size(&entry.path()),
            Ok(kind) if kind.is_file() => entry.metadata().map(|meta| meta.len()).unwrap_or(0),
            _ => 0,
        })
        .sum()
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Usage {
    /// Everything the app keeps: the webview's data and cache, its own files.
    pub used: u64,
    /// The HTTP cache alone.
    pub cached: u64,
}

/// `folders` may repeat or nest (on Linux the data and local data folders are one).
pub fn usage(folders: &[PathBuf], cache: Option<&Path>) -> Usage {
    let mut roots: Vec<&PathBuf> = Vec::new();
    for folder in folders {
        if !folders.iter().any(|other| other != folder && folder.starts_with(other)) && !roots.contains(&folder) {
            roots.push(folder);
        }
    }
    Usage { used: roots.into_iter().map(|root| folder_size(root)).sum(), cached: cache.map(folder_size).unwrap_or(0) }
}

/// Clear all data, the app's own part: the local agent settings (every agent stopped), the
/// keychain's AI entry, the update setting, the granted paths, the dialogs' last folder and
/// the folders with history (their repositories stay, git-folder.md). The shell clears the
/// web view's data; the page clears its own storage and reloads. A last folder that cannot be
/// deleted is reported once the rest is cleared.
#[cfg(desktop)]
pub fn forget_app_data(
    host: &dyn crate::Host,
    grants: &crate::Grants,
    agents: Option<&crate::agents::Agents>,
    keychain: Option<&crate::Keychain>,
    updates: Option<&crate::updates::Updates>,
    git: Option<&crate::git_folder::GitFolders>,
) -> Result<(), String> {
    if let Some(agents) = agents {
        agents.reset()?;
    }
    for name in crate::keychain::ENTRIES {
        if let Some(keychain) = keychain {
            let _ = crate::keychain::delete(&*keychain.0, name);
        }
    }
    if let Some(updates) = updates {
        updates.forget();
    }
    grants.forget();
    let last_folder = crate::start_folder::forget(host);
    if let Some(git) = git {
        git.forget();
    }
    last_folder
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn measures_each_folder_once_and_the_http_cache_alone() {
        let root = std::env::temp_dir().join(format!("gladoffice-storage-{}", std::process::id()));
        let data = root.join("data");
        let cache = root.join("data").join("Cache");
        let config = root.join("config");
        std::fs::create_dir_all(cache.join("Version 17")).unwrap();
        std::fs::create_dir_all(&config).unwrap();
        std::fs::write(data.join("granted-paths.json"), [0u8; 10]).unwrap();
        std::fs::write(cache.join("Version 17").join("blob"), [0u8; 1000]).unwrap();
        std::fs::write(config.join("updates.json"), [0u8; 5]).unwrap();
        // the data folder twice and a folder inside it: counted once
        let usage = usage(&[data.clone(), data.clone(), cache.clone(), config, root.join("missing")], Some(&cache));
        assert_eq!(usage, Usage { used: 1015, cached: 1000 });
        let _ = std::fs::remove_dir_all(&root);
    }

    #[cfg(desktop)]
    struct Folders(PathBuf);
    #[cfg(desktop)]
    impl crate::Host for Folders {
        fn config_dir(&self) -> Option<PathBuf> {
            Some(self.0.join("config"))
        }
        fn data_dir(&self) -> Option<PathBuf> {
            Some(self.0.join("data"))
        }
        fn cache_dir(&self) -> Option<PathBuf> {
            None
        }
        fn documents_dir(&self) -> Option<PathBuf> {
            Some(self.0.join("documents"))
        }
        fn home_dir(&self) -> Option<PathBuf> {
            None
        }
        fn asset(&self, _: &str) -> Option<Vec<u8>> {
            None
        }
        fn asset_paths(&self) -> Vec<String> {
            Vec::new()
        }
        fn emit(&self, _: &str, _: serde_json::Value) {}
        fn confirm(&self, _: &crate::host::Confirmation) -> bool {
            false
        }
    }

    #[cfg(desktop)]
    #[test]
    fn dialogs_start_in_the_folder_picked_from_until_all_data_is_cleared() {
        let root = std::env::temp_dir().join(format!("gladoffice-dialog-start-{}", std::process::id()));
        let (picked, documents) = (root.join("a"), root.join("documents"));
        std::fs::create_dir_all(&picked).unwrap();
        std::fs::create_dir_all(&documents).unwrap();
        let host = Folders(root.clone());
        let grants = crate::Grants::default();
        let start = || crate::start_folder::start_in(&host, &grants, None, None);
        assert_eq!(start(), Some(documents.clone()));
        crate::start_folder::remember(&host, picked.join("notes.txt").to_str().unwrap());
        assert_eq!(start(), Some(picked));
        forget_app_data(&host, &grants, None, None, None, None).unwrap();
        assert_eq!(start(), Some(documents));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[cfg(desktop)]
    #[test]
    fn clear_all_data_revokes_the_granted_paths_now_and_after_a_restart() {
        let root = std::env::temp_dir().join(format!("gladoffice-clear-grants-{}", std::process::id()));
        std::fs::create_dir_all(root.join("documents")).unwrap();
        let document = root.join("documents").join("Report.docx");
        std::fs::write(&document, b"mine").unwrap();
        let path = document.to_string_lossy().into_owned();
        let list = root.join("data").join("granted-paths.json");
        let grants = crate::Grants::default();
        grants.load(Some(list.clone()));
        grants.grant(std::slice::from_ref(&path));
        assert!(grants.check(&path).is_ok());
        assert!(list.exists());

        forget_app_data(&Folders(root.clone()), &grants, None, None, None, None).unwrap();
        assert!(grants.check(&path).is_err(), "refused at once");
        assert!(crate::package_folders::read_file(&grants, path.clone(), None).is_err());
        assert!(!list.exists());
        let restarted = crate::Grants::default();
        restarted.load(Some(list));
        assert!(restarted.check(&path).is_err(), "refused after a restart");
        assert_eq!(std::fs::read(&document).unwrap(), b"mine", "the file itself stays");
        let _ = std::fs::remove_dir_all(&root);
    }
}
