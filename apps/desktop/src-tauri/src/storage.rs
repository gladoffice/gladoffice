// SPDX-License-Identifier: Apache-2.0
//! Storage in the Tauri shell (docs/spec/desktop.md, Updates and storage): the web view's
//! folders and its HTTP cache; measuring and the app's own data are the core's (storage.rs).
pub use gladoffice_desktop_core::storage::*;

#[cfg(desktop)]
mod run {
    use super::*;
    use std::path::PathBuf;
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

    /// Clear all data: what the core keeps (storage.rs, forget_app_data), OpenH264 from Cisco
    /// (off, its file and the user's consent deleted, desktop.md) and every bit of the
    /// webview's data. The page clears its own storage and reloads.
    pub fn clear_app_data<R: Runtime>(webview: &Webview<R>) -> Result<(), String> {
        let app = webview.app_handle();
        if let Some(codec) = app.try_state::<crate::openh264::OpenH264>() {
            codec.forget(app)?;
        }
        let shell = app.state::<crate::TauriHost>();
        let agents = app.try_state::<std::sync::Arc<crate::agents::Agents>>();
        #[cfg(not(target_os = "android"))]
        let keychain = app.try_state::<crate::Keychain>();
        #[cfg(target_os = "android")]
        let keychain = None::<tauri::State<'_, crate::Keychain>>;
        let updates = app.try_state::<crate::updates::Updates>();
        let git = app.try_state::<std::sync::Arc<crate::git_folder::GitFolders>>();
        let last_folder = forget_app_data(
            shell.inner(),
            &app.state::<crate::Grants>(),
            agents.as_deref().map(|agents| &**agents),
            keychain.as_deref(),
            updates.as_deref(),
            git.as_deref().map(|git| &**git),
        );
        webview.clear_all_browsing_data().map_err(|error| error.to_string())?;
        last_folder
    }
}

#[cfg(desktop)]
pub use run::{clear_app_data, clear_http_cache, folders};
