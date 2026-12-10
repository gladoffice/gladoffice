// SPDX-License-Identifier: Apache-2.0
//! Updates in the Tauri shell (docs/spec/desktop.md, Updates): a daily check of the GitHub
//! release's `latest.json`, signed with the updater key whose public half is in
//! `tauri.conf.json`, through the updater plugin; the policy is the core's (its updates.rs).
pub use gladoffice_desktop_core::updates::*;

/// The update the last check found, until it is installed.
#[cfg(desktop)]
#[derive(Default)]
pub struct Found(std::sync::Mutex<Option<tauri_plugin_updater::Update>>);

/// The bundler writes the package kind into each package's binary; the Store's MSIX holds
/// the binary the NSIS installer carries, so running from an app package comes first.
pub fn package() -> Package {
    use tauri::utils::{config::BundleType, platform::bundle_type};
    let bundled = match bundle_type() {
        Some(BundleType::AppImage) => Package::Appimage,
        Some(BundleType::Nsis) => Package::Nsis,
        Some(BundleType::Deb) => Package::Deb,
        _ => Package::Other,
    };
    package_of(bundled)
}

#[cfg(desktop)]
mod run {
    use super::*;
    use std::path::Path;
    use tauri::{AppHandle, Emitter, Manager};
    use tauri_plugin_updater::UpdaterExt;

    fn set(app: &AppHandle, status: Status, tell: bool) -> Status {
        *app.state::<Updates>().status.lock().unwrap() = status.clone();
        if tell {
            let _ = app.emit_to("main", "update-status", &status);
        }
        status
    }

    async fn find(app: &AppHandle) -> tauri_plugin_updater::Result<Option<tauri_plugin_updater::Update>> {
        let mut builder = app.updater_builder();
        if let Some(url) = std::env::var(ENDPOINT_VARIABLE).ok().and_then(|url| url.parse().ok()) {
            builder = builder.endpoints(vec![url])?;
        }
        builder.build()?.check().await
    }

    /// Check now. An automatic check tells the page what it found; a check the user asked
    /// for answers it. A download it starts tells the page when it is ready.
    pub async fn check(app: &AppHandle, automatic: bool) -> Status {
        let updates = app.state::<Updates>();
        let Ok(_busy) = updates.busy.try_lock() else {
            return updates.status.lock().unwrap().clone();
        };
        set(app, Status::Checking, false);
        let found = find(app).await;
        updates.change(|settings| settings.last_check = now());
        let update = match found {
            Ok(Some(update)) => update,
            Ok(None) => return set(app, Status::Current, false),
            Err(error) => {
                eprintln!("GladOffice: the update check failed: {error}");
                return set(app, Status::Failed, false);
            }
        };
        let version = update.version.clone();
        let staged = updates.status.lock().unwrap().clone();
        if already_staged(&staged, &updates.settings.lock().unwrap(), &version) {
            return set(app, Status::Ready { version }, false);
        }
        let mode = updates.settings.lock().unwrap().mode;
        let action = action(package(), mode, Path::new(APT_SOURCE).exists());
        *app.state::<Found>().0.lock().unwrap() = Some(update);
        if action == Action::Install {
            return install(app);
        }
        set(app, Status::Available { version, action }, automatic)
    }

    /// Download the update found last in the background; it installs on the next start.
    pub fn install(app: &AppHandle) -> Status {
        let updates = app.state::<Updates>();
        let Some(update) = app.state::<Found>().0.lock().unwrap().take() else {
            return updates.status.lock().unwrap().clone();
        };
        if !matches!(package(), Package::Appimage | Package::Nsis) {
            return updates.status.lock().unwrap().clone();
        }
        let version = update.version.clone();
        let background = app.clone();
        tauri::async_runtime::spawn(async move {
            let app = background;
            let status = match stage(&app, &update).await {
                Ok(()) => Status::Ready { version: update.version.clone() },
                Err(error) => {
                    eprintln!("GladOffice: the update could not be installed: {error}");
                    Status::Failed
                }
            };
            set(&app, status, true);
        });
        set(app, Status::Downloading { version }, false)
    }

    /// The AppImage is replaced at once (the running copy keeps its mounted image); the
    /// Windows installer waits in the cache for the next start.
    async fn stage(app: &AppHandle, update: &tauri_plugin_updater::Update) -> Result<(), String> {
        let bytes = update.download(|_, _| {}, || {}).await.map_err(|error| error.to_string())?;
        if package() == Package::Appimage {
            return update.install(bytes).map_err(|error| error.to_string());
        }
        let updates = app.state::<Updates>();
        let file = updates.folder.join(format!("GladOffice-{}-setup.exe", update.version));
        std::fs::create_dir_all(&updates.folder).map_err(|error| error.to_string())?;
        crate::write_atomically(&file, &bytes)?;
        let version = update.version.clone();
        updates.change(|settings| settings.pending = Some(Pending { version, file }));
        Ok(())
    }

    /// Run a waiting Windows installer before anything else; it restarts the app.
    pub fn install_pending(app: &AppHandle) {
        let current = app.package_info().version.to_string();
        if let Some(installer) = app.state::<Updates>().take_pending(&current) {
            if std::process::Command::new(installer).args(NSIS_UPDATE_ARGS).spawn().is_ok() {
                std::process::exit(0);
            }
        }
    }

    /// At start when a day has passed, then once an hour to see whether one has.
    pub fn schedule(app: AppHandle) {
        tauri::async_runtime::spawn(async move {
            // after the window's first paint
            tokio::time::sleep(std::time::Duration::from_secs(10)).await;
            loop {
                let (mode, last) = {
                    let settings = app.state::<Updates>().settings.lock().unwrap().clone();
                    (settings.mode, settings.last_check)
                };
                if check_due(mode, last, now()) {
                    check(&app, true).await;
                }
                tokio::time::sleep(std::time::Duration::from_secs(60 * 60)).await;
            }
        });
    }

    /// Opens the new package's download, or the release, in the system's browser.
    pub fn open_download() -> Result<(), String> {
        open_in_browser(if package() == Package::Deb { DEB_DOWNLOAD } else { RELEASE_PAGE })
    }

    /// Opens an address of ours in the system's browser (the webview opens no window).
    pub fn open_in_browser(url: &str) -> Result<(), String> {
        #[cfg(target_os = "linux")]
        let opener = std::process::Command::new("xdg-open").arg(url).spawn();
        #[cfg(target_os = "macos")]
        let opener = std::process::Command::new("open").arg(url).spawn();
        #[cfg(windows)]
        let opener = std::process::Command::new("explorer.exe").arg(url).spawn();
        opener.map(|_| ()).map_err(|error| format!("The browser could not be opened: {error}"))
    }
}

#[cfg(desktop)]
pub use run::{check, install, install_pending, open_download, open_in_browser, schedule};

#[cfg(test)]
mod tests {
    #[test]
    fn the_updater_checks_our_release_with_our_public_key() {
        let config: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let updater = &config["plugins"]["updater"];
        assert_eq!(
            updater["endpoints"],
            serde_json::json!(["https://github.com/gladoffice/gladoffice/releases/latest/download/latest.json"])
        );
        let key = updater["pubkey"].as_str().unwrap();
        assert!(key.len() > 100, "the minisign public key, base64");
        assert!(updater.get("dangerousInsecureTransportProtocol").is_none());
        // the release workflow turns on the signed update artifacts; a pull request build
        // has no private key and must not need one
        assert!(config["bundle"].get("createUpdaterArtifacts").is_none());
    }
}
