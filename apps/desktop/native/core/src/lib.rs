// SPDX-License-Identifier: Apache-2.0
// The desktop app's native logic, without a shell (docs/spec/desktop-electron.md, Rust
// layout): it reads and writes only the files the user picked or opened from the system,
// keeps git folders, serves the bridge endpoint for outside AI clients, keeps remembered AI
// settings in the system keychain, sends the in-app AI's requests, starts the AI panel's
// local agents and runs native compute. The Tauri shell and the Node addon call it; each
// gives it a `Host`.
use std::sync::{Arc, Mutex};

pub mod host;
pub mod rt;
pub use host::Host;

#[cfg(desktop)]
pub mod agent_confirm;
pub mod agents;
#[cfg(desktop)]
pub mod local_agents;
// where the open and save dialogs start (docs/spec/desktop.md, Dialog start folder)
#[cfg(desktop)]
pub mod start_folder;
#[cfg(desktop)]
pub mod user_path;
pub mod atomic_save;
pub use atomic_save::write_atomically;

pub mod launch_files;
pub use launch_files::{openable_files, openable_paths, LaunchQueue, Opened};

pub mod granted_paths;
pub mod grants;
pub use grants::Grants;
mod folder;
pub mod package_folders;
// git folders (docs/spec/git-folder.md): the interface, and gitoxide behind it on the desktop
pub mod git_folder;
#[cfg(desktop)]
pub mod git_gix;
pub use granted_paths::GrantedPaths;

#[cfg(desktop)]
pub mod bridge;
#[cfg(desktop)]
pub mod bridge_server;
pub mod fetch;
pub mod keychain;
// native compute (docs/spec/native-compute.md)
pub mod native;
pub mod storage;
pub mod system_region;
pub mod updates;

/// Where remembered AI settings live: the system keychain, or on Android the Keystore
/// through the mobile app's plugin.
#[derive(Clone)]
pub struct Keychain(pub Arc<dyn keychain::Backend>);

/// Off the async threads: the system keychain may wait for the user to unlock it.
async fn in_keychain<T: Send + 'static>(
    keychain: &Keychain,
    use_it: impl FnOnce(&dyn keychain::Backend) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let keychain = keychain.clone();
    rt::spawn_blocking(move || use_it(&*keychain.0))
        .await
        .map_err(|_| "The system keychain could not be used.".to_string())?
}

pub async fn keychain_get(keychain: &Keychain, name: String) -> Result<Option<String>, String> {
    in_keychain(keychain, move |backend| keychain::get(backend, &name)).await
}

pub async fn keychain_set(keychain: &Keychain, name: String, secret: String) -> Result<(), String> {
    in_keychain(keychain, move |backend| keychain::set(backend, &name, &secret)).await
}

pub async fn keychain_delete(keychain: &Keychain, name: String) -> Result<(), String> {
    in_keychain(keychain, move |backend| keychain::delete(backend, &name)).await
}

/// Files handed to the app before the page was ready to receive them.
#[derive(Default)]
pub struct LaunchFiles(pub Mutex<LaunchQueue>);

/// Files are granted one by one, document folders with what they hold; the list is saved
/// once for the whole batch.
pub fn grant_opened(grants: &Grants, opened: &[Opened]) {
    let paths = |folder: bool| opened.iter().filter(move |item| item.folder == folder).map(|item| item.path.as_str());
    grants.grant_all(paths(false), paths(true));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn grants_are_saved_and_restored_so_in_place_save_survives_a_restart() {
        let dir = std::env::temp_dir().join(format!("gladoffice-grants-file-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let document = dir.join("report.docx");
        std::fs::write(&document, b"x").unwrap();
        let document = document.to_string_lossy().into_owned();
        let list = dir.join("data").join("granted-paths.json");
        let before = Grants::default();
        before.load(Some(list.clone()));
        assert!(before.check(&document).is_err());
        before.grant(std::slice::from_ref(&document));
        assert!(before.check(&document).is_ok());
        let after = Grants::default();
        after.load(Some(list));
        assert!(after.check(&document).is_ok());
        assert!(after.check(&dir.join("other.docx").to_string_lossy()).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn files_opened_together_save_the_granted_list_once() {
        let dir = std::env::temp_dir().join(format!("gladoffice-grants-batch-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("Report.gladdoc")).unwrap();
        let mut opened: Vec<Opened> = (0..20)
            .map(|index| {
                let path = dir.join(format!("{index}.docx"));
                std::fs::write(&path, b"x").unwrap();
                Opened { path: path.to_string_lossy().into_owned(), folder: false }
            })
            .collect();
        opened.push(Opened { path: dir.join("Report.gladdoc").to_string_lossy().into_owned(), folder: true });
        let grants = Grants::default();
        grants.load(Some(dir.join("data").join("granted-paths.json")));
        grant_opened(&grants, &opened);
        assert_eq!(grants.saves.load(std::sync::atomic::Ordering::Relaxed), 1);
        assert!(opened.iter().all(|item| grants.check(&item.path).is_ok()));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_local_agent_settings_file_is_never_granted_as_a_document() {
        let dir = std::env::temp_dir().join(format!("gladoffice-grants-private-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let config = dir.join("config");
        std::fs::create_dir_all(&config).unwrap();
        let settings = config.join("local-agents.json");
        std::fs::write(&settings, b"{}").unwrap();
        let settings = settings.to_string_lossy().into_owned();
        let document = dir.join("report.docx");
        std::fs::write(&document, b"x").unwrap();
        let document = document.to_string_lossy().into_owned();
        let list = dir.join("data").join("granted-paths.json");
        // a list saved by an earlier run that holds it
        std::fs::create_dir_all(list.parent().unwrap()).unwrap();
        std::fs::write(&list, serde_json::to_vec(&[&settings]).unwrap()).unwrap();
        let grants = Grants::default();
        grants.protect(vec![config.clone(), list.parent().unwrap().to_path_buf()]);
        grants.load(Some(list.clone()));
        assert!(grants.check(&settings).is_err(), "granted by an earlier run");
        // a dialog, a launch argument or an OS open event
        grants.grant(&[settings.clone(), document.clone(), list.to_string_lossy().into_owned()]);
        assert!(grants.check(&settings).is_err());
        assert!(grants.check(&list.to_string_lossy()).is_err(), "the granted paths themselves");
        assert!(grants.check(&document).is_ok());
        #[cfg(unix)]
        {
            let alias = dir.join("agents.json");
            std::os::unix::fs::symlink(&settings, &alias).unwrap();
            let alias = alias.to_string_lossy().into_owned();
            grants.grant(std::slice::from_ref(&alias));
            assert!(grants.check(&alias).is_err(), "through a link");
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}
