// SPDX-License-Identifier: Apache-2.0
//! Updates (docs/spec/desktop.md, Updates): a daily check of the GitHub release's
//! `latest.json`, signed with the updater key whose public half is in `tauri.conf.json`.
//! The AppImage and the Windows installer update themselves; a `.deb` never does: the
//! system's software updater does it through our apt repository, or the user downloads
//! the new package. The Microsoft Store updates its own package, so that one never checks
//! by itself either.
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

/// A check is due a day after the last one.
pub const DAY: u64 = 24 * 60 * 60;
/// Written by the `.deb`'s postinst when the user agreed (docs/spec/desktop.md, Apt repository).
pub const APT_SOURCE: &str = "/etc/apt/sources.list.d/gladoffice.list";
/// Where a `.deb` user without our apt source gets the new package (apps/desktop/release-assets.json).
pub const DEB_DOWNLOAD: &str =
    "https://github.com/gladoffice/gladoffice/releases/latest/download/GladOffice-linux-amd64.deb";
/// Where any other install finds the release.
pub const RELEASE_PAGE: &str = "https://github.com/gladoffice/gladoffice/releases/latest";
/// A local run may name another `latest.json` (the end-to-end test); its signature is
/// still checked against the app's public key.
pub const ENDPOINT_VARIABLE: &str = "GLADOFFICE_UPDATE_URL";

/// The user's setting in Updates and storage.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
#[serde(rename_all = "kebab-case")]
pub enum Mode {
    /// Check, download in the background and install on the next start.
    #[default]
    Auto,
    /// Check and tell the user; install only when asked.
    Notify,
    /// Never check by itself.
    Off,
}

/// A Windows installer downloaded and verified, run on the next start.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Pending {
    pub version: String,
    pub file: PathBuf,
}

/// Kept in the app's config directory (`updates.json`).
#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub mode: Mode,
    /// Seconds since the Unix epoch.
    pub last_check: u64,
    pub pending: Option<Pending>,
}

impl Settings {
    /// A missing or unreadable file gives the defaults: check and install automatically.
    pub fn load(file: &Path) -> Self {
        std::fs::read(file).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default()
    }

    pub fn save(&self, file: &Path) {
        if let Ok(bytes) = serde_json::to_vec(self) {
            let _ = file.parent().map(std::fs::create_dir_all);
            let _ = crate::write_atomically(file, &bytes);
        }
    }
}

/// How this copy of the app was installed.
#[derive(Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "kebab-case")]
pub enum Package {
    Appimage,
    Nsis,
    Deb,
    /// The Microsoft Store's MSIX, which carries the NSIS build's binary.
    Store,
    /// A development build, or macOS (Beta).
    Other,
}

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
    installed_as(in_app_package(), bundled)
}

fn installed_as(packaged: bool, bundled: Package) -> Package {
    if packaged {
        Package::Store
    } else {
        bundled
    }
}

/// Whether Windows runs this process from an app package (MSIX).
#[cfg(windows)]
fn in_app_package() -> bool {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentPackageFullName(length: *mut u32, name: *mut u16) -> i32;
    }
    /// The answer outside a package; inside one, a zero-length buffer is too small.
    const APPMODEL_ERROR_NO_PACKAGE: i32 = 15700;
    let mut length = 0u32;
    // SAFETY: a zero length with no buffer only asks for the length.
    unsafe { GetCurrentPackageFullName(&mut length, std::ptr::null_mut()) != APPMODEL_ERROR_NO_PACKAGE }
}

#[cfg(not(windows))]
fn in_app_package() -> bool {
    false
}

/// Whether the app checks for updates by itself: not a development build, and not the
/// Store's package, which the Store updates.
pub fn checks_by_itself(package: Package) -> bool {
    !matches!(package, Package::Store | Package::Other)
}

/// What a newer release leads to.
#[derive(Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "kebab-case")]
pub enum Action {
    /// Download in the background; it installs on the next start.
    Install,
    /// Tell the user, who may install it.
    Offer,
    /// Tell the user to update with the system's software updater.
    SystemUpdater,
    /// Tell the user, with a link to download the new package.
    Download,
}

pub fn action(package: Package, mode: Mode, apt_source: bool) -> Action {
    match package {
        Package::Appimage | Package::Nsis if mode == Mode::Auto => Action::Install,
        Package::Appimage | Package::Nsis => Action::Offer,
        Package::Deb if apt_source => Action::SystemUpdater,
        Package::Store => Action::SystemUpdater,
        Package::Deb | Package::Other => Action::Download,
    }
}

/// A day after the last check, or at once when the clock went back past it.
pub fn check_due(mode: Mode, last_check: u64, now: u64) -> bool {
    mode != Mode::Off && (now < last_check || now - last_check >= DAY)
}

/// Whether `candidate` is a newer version than `current`.
pub fn newer(candidate: &str, current: &str) -> bool {
    match (semver::Version::parse(candidate), semver::Version::parse(current)) {
        (Ok(candidate), Ok(current)) => candidate > current,
        _ => false,
    }
}

/// What the page shows.
#[derive(Serialize, Clone, PartialEq, Debug)]
#[serde(tag = "state", rename_all = "kebab-case")]
pub enum Status {
    Idle,
    Checking,
    Current,
    Available { version: String, action: Action },
    Downloading { version: String },
    /// Downloaded and verified: it installs on the next start.
    Ready { version: String },
    Failed,
}

/// A version already downloaded and waiting for the next start is not fetched again.
pub fn already_staged(status: &Status, settings: &Settings, version: &str) -> bool {
    let ready = matches!(status, Status::Ready { version: ready } if ready == version);
    ready || settings.pending.as_ref().is_some_and(|pending| pending.version == version)
}

/// The arguments Tauri's NSIS installer takes for an update: passive, then restart the app.
pub const NSIS_UPDATE_ARGS: [&str; 3] = ["/P", "/UPDATE", "/R"];

pub fn now() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// The update state of the running app.
pub struct Updates {
    file: PathBuf,
    /// Where a downloaded Windows installer waits.
    folder: PathBuf,
    pub settings: Mutex<Settings>,
    pub status: Mutex<Status>,
    #[cfg(desktop)]
    found: Mutex<Option<tauri_plugin_updater::Update>>,
    busy: tokio::sync::Mutex<()>,
}

impl Updates {
    pub fn new(file: PathBuf, folder: PathBuf) -> Self {
        Updates {
            settings: Mutex::new(Settings::load(&file)),
            file,
            folder,
            status: Mutex::new(Status::Idle),
            #[cfg(desktop)]
            found: Mutex::new(None),
            busy: tokio::sync::Mutex::new(()),
        }
    }

    pub fn change(&self, change: impl FnOnce(&mut Settings)) {
        let mut settings = self.settings.lock().unwrap();
        change(&mut settings);
        settings.save(&self.file);
    }

    /// Forget the setting and any downloaded installer (Clear all data).
    pub fn forget(&self) {
        let pending = std::mem::take(&mut *self.settings.lock().unwrap()).pending;
        if let Some(pending) = pending {
            let _ = std::fs::remove_file(pending.file);
        }
        let _ = std::fs::remove_file(&self.file);
    }

    /// A downloaded Windows installer of a newer version, taken off the list either way:
    /// a failed install must not repeat at every start.
    pub fn take_pending(&self, current: &str) -> Option<PathBuf> {
        let mut pending = None;
        self.change(|settings| pending = settings.pending.take());
        let pending = pending?;
        if newer(&pending.version, current) && pending.file.is_file() {
            Some(pending.file)
        } else {
            let _ = std::fs::remove_file(&pending.file);
            None
        }
    }
}

#[cfg(desktop)]
mod run {
    use super::*;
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
        *updates.found.lock().unwrap() = Some(update);
        if action == Action::Install {
            return install(app);
        }
        set(app, Status::Available { version, action }, automatic)
    }

    /// Download the update found last in the background; it installs on the next start.
    pub fn install(app: &AppHandle) -> Status {
        let updates = app.state::<Updates>();
        let Some(update) = updates.found.lock().unwrap().take() else {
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
    use super::*;

    #[test]
    fn the_appimage_and_windows_installer_update_themselves_only_when_set_to_install() {
        for package in [Package::Appimage, Package::Nsis] {
            assert_eq!(action(package, Mode::Auto, false), Action::Install);
            assert_eq!(action(package, Mode::Notify, false), Action::Offer);
        }
    }

    #[test]
    fn a_store_install_never_updates_itself_nor_checks_by_itself() {
        // the Microsoft Store updates its package (docs/spec/desktop.md, Microsoft Store package)
        for mode in [Mode::Auto, Mode::Notify] {
            assert_eq!(action(Package::Store, mode, false), Action::SystemUpdater);
        }
        assert!(!checks_by_itself(Package::Store));
        assert!(!checks_by_itself(Package::Other));
        for package in [Package::Appimage, Package::Nsis, Package::Deb] {
            assert!(checks_by_itself(package));
        }
        // whatever bundle type the binary carries, a packaged app is the Store's
        assert_eq!(installed_as(true, Package::Nsis), Package::Store);
        assert_eq!(installed_as(false, Package::Nsis), Package::Nsis);
        assert_eq!(serde_json::to_value(Package::Store).unwrap(), "store");
        // a test run is not packaged
        assert!(!in_app_package());
    }

    #[test]
    fn a_deb_install_never_updates_itself() {
        for mode in [Mode::Auto, Mode::Notify] {
            assert_eq!(action(Package::Deb, mode, true), Action::SystemUpdater);
            assert_eq!(action(Package::Deb, mode, false), Action::Download);
        }
        assert_eq!(action(Package::Other, Mode::Auto, false), Action::Download);
    }

    #[test]
    fn checks_once_a_day_and_never_when_turned_off() {
        let start = 1_800_000_000;
        assert!(check_due(Mode::Auto, 0, start), "the first start checks");
        assert!(!check_due(Mode::Auto, start, start + DAY - 1));
        assert!(check_due(Mode::Notify, start, start + DAY));
        assert!(check_due(Mode::Auto, start, start - 60), "a clock set back checks again");
        assert!(!check_due(Mode::Off, 0, start));
    }

    #[test]
    fn the_setting_defaults_to_installing_automatically_and_survives_a_restart() {
        let dir = std::env::temp_dir().join(format!("gladoffice-updates-{}", std::process::id()));
        let file = dir.join("updates.json");
        assert_eq!(Settings::load(&file).mode, Mode::Auto);
        let updates = Updates::new(file.clone(), dir.join("cache"));
        updates.change(|settings| {
            settings.mode = Mode::Off;
            settings.last_check = 42;
        });
        let again = Settings::load(&file);
        assert_eq!((again.mode, again.last_check), (Mode::Off, 42));
        let text = std::fs::read_to_string(&file).unwrap();
        assert!(text.contains("\"mode\":\"off\""), "{text}");
        updates.forget();
        assert!(!file.exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_downloaded_installer_runs_once_and_only_when_newer() {
        let dir = std::env::temp_dir().join(format!("gladoffice-pending-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let installer = dir.join("GladOffice-0.2.0-setup.exe");
        std::fs::write(&installer, b"MZ").unwrap();
        let updates = Updates::new(dir.join("updates.json"), dir.clone());
        let pending = Pending { version: "0.2.0".into(), file: installer.clone() };
        updates.change(|settings| settings.pending = Some(pending.clone()));
        assert_eq!(updates.take_pending("0.1.0"), Some(installer.clone()));
        assert_eq!(updates.take_pending("0.1.0"), None, "taken off the list before it runs");
        updates.change(|settings| settings.pending = Some(pending));
        assert_eq!(updates.take_pending("0.2.0"), None, "already installed");
        assert!(!installer.exists(), "an installer no longer needed is deleted");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_update_waiting_for_the_next_start_is_not_downloaded_again() {
        let ready = Status::Ready { version: "0.2.0".into() };
        assert!(already_staged(&ready, &Settings::default(), "0.2.0"));
        assert!(!already_staged(&ready, &Settings::default(), "0.3.0"));
        let pending = Settings {
            pending: Some(Pending { version: "0.2.0".into(), file: PathBuf::from("setup.exe") }),
            ..Settings::default()
        };
        assert!(already_staged(&Status::Idle, &pending, "0.2.0"));
        assert!(!already_staged(&Status::Idle, &Settings::default(), "0.2.0"));
    }

    #[test]
    fn compares_versions_as_semver() {
        assert!(newer("0.2.0", "0.1.9"));
        assert!(newer("1.0.0", "1.0.0-alpha.3"));
        assert!(newer("1.0.0-alpha.2", "1.0.0-alpha.1"));
        assert!(newer("1.0.0-alpha.10", "1.0.0-alpha.2"));
        assert!(newer("1.0.0-beta.1", "1.0.0-alpha.2"));
        assert!(!newer("0.1.0", "0.1.0"));
        assert!(!newer("garbage", "0.1.0"));
    }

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
