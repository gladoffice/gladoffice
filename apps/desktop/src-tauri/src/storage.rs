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

/// The webview's HTTP cache inside the app's local data folder, where Tauri keeps the
/// webview's data: WebKitGTK's `WebKitCache`, WebView2's `EBWebView/Default/Cache`.
pub fn http_cache(local_data: &Path) -> Option<PathBuf> {
    if cfg!(target_os = "linux") {
        Some(local_data.join("WebKitCache"))
    } else if cfg!(windows) {
        Some(local_data.join("EBWebView").join("Default").join("Cache"))
    } else {
        None
    }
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

#[cfg(desktop)]
mod run {
    use super::*;
    use tauri::{AppHandle, Manager, Runtime, Webview};

    pub fn folders<R: Runtime>(app: &AppHandle<R>) -> (Vec<PathBuf>, Option<PathBuf>) {
        let path = app.path();
        let local = path.app_local_data_dir().ok();
        let folders = [local.clone(), path.app_data_dir().ok(), path.app_cache_dir().ok(), path.app_config_dir().ok()]
            .into_iter()
            .flatten()
            .collect();
        (folders, local.as_deref().and_then(http_cache))
    }

    /// Asks the webview to drop its HTTP cache and waits until it has (or ten seconds).
    pub async fn clear_http_cache<R: Runtime>(webview: &Webview<R>) -> Result<(), String> {
        let (done, cleared) = tokio::sync::oneshot::channel::<()>();
        #[cfg(target_os = "linux")]
        webview
            .with_webview(move |platform| {
                use webkit2gtk::{WebContextExt, WebViewExt, WebsiteDataManagerExtManual, WebsiteDataTypes};
                let manager = platform.inner().context().and_then(|context| context.website_data_manager());
                if let Some(manager) = manager {
                    manager.clear(
                        WebsiteDataTypes::DISK_CACHE | WebsiteDataTypes::MEMORY_CACHE,
                        webkit2gtk::glib::TimeSpan::from_seconds(0),
                        None::<&webkit2gtk::gio::Cancellable>,
                        move |_| {
                            let _ = done.send(());
                        },
                    );
                }
            })
            .map_err(|error| error.to_string())?;
        #[cfg(windows)]
        webview
            .with_webview(move |platform| unsafe {
                use webview2_com::Microsoft::Web::WebView2::Win32::{
                    ICoreWebView2Profile2, ICoreWebView2_13, COREWEBVIEW2_BROWSING_DATA_KINDS_DISK_CACHE,
                };
                use windows_core::Interface;
                let profile = platform
                    .controller()
                    .CoreWebView2()
                    .and_then(|core| core.cast::<ICoreWebView2_13>())
                    .and_then(|core| core.Profile())
                    .and_then(|profile| profile.cast::<ICoreWebView2Profile2>());
                if let Ok(profile) = profile {
                    let handler = webview2_com::ClearBrowsingDataCompletedHandler::create(Box::new(move |_| {
                        let _ = done.send(());
                        Ok(())
                    }));
                    let _ = profile.ClearBrowsingData(COREWEBVIEW2_BROWSING_DATA_KINDS_DISK_CACHE, &handler);
                }
            })
            .map_err(|error| error.to_string())?;
        #[cfg(not(any(target_os = "linux", windows)))]
        drop(done);
        // a webview that never answers, or dropped the request, leaves the cache as it is
        let _ = tokio::time::timeout(std::time::Duration::from_secs(10), cleared).await;
        let _ = webview;
        Ok(())
    }

    /// Clear all data: the local agent settings (every agent stopped), the keychain's AI
    /// entry, the update setting, the granted paths and every bit of the webview's data.
    /// The page clears its own storage and reloads.
    pub fn clear_app_data<R: Runtime>(webview: &Webview<R>) -> Result<(), String> {
        let app = webview.app_handle();
        if let Some(agents) = app.try_state::<std::sync::Arc<crate::agents::Agents>>() {
            agents.reset()?;
        }
        #[cfg(not(target_os = "android"))]
        if let Some(keychain) = app.try_state::<crate::Keychain>() {
            for name in crate::keychain::ENTRIES {
                let _ = crate::keychain::delete(&*keychain.0, name);
            }
        }
        if let Some(updates) = app.try_state::<crate::updates::Updates>() {
            updates.forget();
        }
        app.state::<crate::Grants>().forget();
        // OpenH264 from Cisco: off, its file and the user's consent deleted (desktop.md)
        if let Some(codec) = app.try_state::<crate::openh264::OpenH264>() {
            codec.forget(app)?;
        }
        // a last folder that cannot be deleted is reported once the rest is cleared
        let last_folder = crate::start_folder::forget(app);
        // the folders with history are forgotten; their repositories stay (git-folder.md)
        if let Some(git) = app.try_state::<crate::git_folder::GitFolders>() {
            git.forget();
        }
        webview.clear_all_browsing_data().map_err(|error| error.to_string())?;
        last_folder
    }
}

#[cfg(desktop)]
pub use run::{clear_app_data, clear_http_cache, folders};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn measures_each_folder_once_and_the_http_cache_alone() {
        let root = std::env::temp_dir().join(format!("gladoffice-storage-{}", std::process::id()));
        let data = root.join("data");
        let cache = root.join("data").join("WebKitCache");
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

    #[test]
    fn the_http_cache_is_the_webviews_own_folder() {
        let local = Path::new("local");
        if cfg!(target_os = "linux") {
            assert_eq!(http_cache(local), Some(local.join("WebKitCache")));
        }
        if cfg!(windows) {
            assert_eq!(http_cache(local), Some(local.join("EBWebView").join("Default").join("Cache")));
        }
    }
}
