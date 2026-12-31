// SPDX-License-Identifier: Apache-2.0
//! Updates (docs/spec/desktop.md, Updates), the policy: the setting, which package does
//! what, semver and the daily cadence; the shell checks and downloads (desktop-electron.md,
//! Updates). The AppImage and the Windows installer update themselves; a `.deb` never does: the
//! system's software updater does it through our apt repository, or the user downloads
//! the new package. The Microsoft Store updates its own package, so that one never checks
//! by itself either. The macOS app, unsigned (decision 2026-12-27), only leads to its download.
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

/// A check is due a day after the last one.
pub const DAY: u64 = 24 * 60 * 60;
/// Written by the `.deb`'s postinst when the user agreed (docs/spec/desktop.md, Apt repository).
pub const APT_SOURCE: &str = "/etc/apt/sources.list.d/gladoffice.list";
pub const RELEASES: &str = "https://github.com/gladoffice/gladoffice/releases";
/// What a `.deb` user without our apt source downloads (apps/desktop/release-assets.json).
pub const DEB_ASSET: &str = "GladOffice-linux-amd64.deb";
/// A local run may name another `latest.json` (the end-to-end test); its signature is
/// still checked against the app's public key.
pub const ENDPOINT_VARIABLE: &str = "GLADOFFICE_UPDATE_URL";
/// The updater key's public half (docs/spec/desktop.md, Owner steps for updates): only a
/// package signed with its private half installs.
pub const PUBLIC_KEY: &str = "RWSpLtj/OvPnSY3ouW8O4rpXPK96si55ScG8nNb6ZG+FBELukGGQ1KRN";

/// The user's setting in Updates and storage.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
#[serde(rename_all = "kebab-case")]
pub enum Mode {
    /// Check, download in the background and install when the app quits.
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
    /// The first-run question was answered (docs/spec/desktop-electron.md, First run).
    pub answered: bool,
    /// The version the user put off with Later (Ask me).
    pub skipped: Option<String>,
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
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "kebab-case")]
pub enum Package {
    Appimage,
    Nsis,
    Deb,
    /// Its files are rpm's, and no dnf repository updates it yet.
    Rpm,
    /// Flatpak updates it from the repository it came from; its files are read-only.
    Flatpak,
    /// The Microsoft Store's MSIX, which carries the NSIS build's binary.
    Store,
    /// The macOS app: unsigned, so it cannot update itself.
    Dmg,
    /// A development build.
    Other,
}

/// How the app was installed, from the kind the shell's bundler wrote into its binary: the
/// Store's MSIX holds the binary the NSIS installer carries, so running from an app package
/// comes first.
pub fn package_of(bundled: Package) -> Package {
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

/// Whether the app checks for updates by itself: not a development build, not the Store's
/// package, which the Store updates, nor a Flatpak, nor a `.deb` that apt updates.
pub fn checks_by_itself(package: Package, apt_source: bool) -> bool {
    package != Package::Other && !system_managed(package, apt_source)
}

/// The Store's package, a Flatpak and a `.deb` with our apt source are updated by the system: the app
/// makes no update request for them, not even on Check for updates.
pub fn system_managed(package: Package, apt_source: bool) -> bool {
    matches!(package, Package::Store | Package::Flatpak) || (package == Package::Deb && apt_source)
}

/// Where `updates_open_download` sends the user: the release the check found, by its
/// version, as GitHub's latest may be an older one.
pub fn download_page(package: Package, version: Option<&str>) -> String {
    match version {
        Some(version) if package == Package::Deb => {
            format!("{RELEASES}/download/v{version}/{DEB_ASSET}")
        }
        Some(version) => format!("{RELEASES}/tag/v{version}"),
        None => RELEASES.to_owned(),
    }
}

/// The release asset (release-assets.json) a package that updates itself installs from.
pub fn asset(package: Package) -> Option<&'static str> {
    match package {
        Package::Appimage => Some("GladOffice-linux-x86_64.AppImage"),
        Package::Nsis => Some("GladOffice-windows-x64-setup.exe"),
        Package::Deb | Package::Rpm | Package::Flatpak | Package::Store | Package::Dmg | Package::Other => None,
    }
}

/// Checks a downloaded update against its minisign signature (`key`: the public key's
/// base64 line), whose trusted comment must name `version`, the version the feed offered,
/// and `asset`, the release asset of the installed package: an older signed package served
/// as a newer version, or another package of the same version, is refused. A package that
/// fails is deleted with its signature, so it can never be installed
/// (docs/spec/desktop-electron.md, Our own signature check).
pub fn verify(file: &Path, signature: &Path, key: &str, version: &str, asset: &str) -> Result<(), String> {
    let checked = check_signature(file, signature, key, version, asset);
    if let Err(error) = &checked {
        eprintln!("GladOffice: the update {} is not signed by our key: {error}", file.display());
        let _ = std::fs::remove_file(file);
        let _ = std::fs::remove_file(signature);
    }
    checked
}

fn check_signature(file: &Path, signature: &Path, key: &str, version: &str, asset: &str) -> Result<(), String> {
    use std::io::Read;
    let key = minisign_verify::PublicKey::from_base64(key).map_err(|error| error.to_string())?;
    let signature = minisign_verify::Signature::from_file(signature).map_err(|error| error.to_string())?;
    let named = format!("version:{version}");
    let parts: Vec<&str> = signature.trusted_comment().split('\t').collect();
    if !parts.contains(&named.as_str()) {
        return Err(format!("the signature is not for version {version}"));
    }
    // the feed chooses the download's name, so the signed name is checked against the
    // installed package's own asset: a Linux feed cannot hand over the signed Windows installer
    if !parts.contains(&format!("file:{asset}").as_str()) {
        return Err(format!("the signature is not for {asset}"));
    }
    // the packages are hundreds of megabytes: hashed as they are read
    let mut verifier = key.verify_stream(&signature).map_err(|error| error.to_string())?;
    let mut reader = std::fs::File::open(file).map_err(|error| error.to_string())?;
    let mut buffer = vec![0; 1 << 20];
    loop {
        match reader.read(&mut buffer).map_err(|error| error.to_string())? {
            0 => break,
            read => verifier.update(&buffer[..read]),
        }
    }
    verifier.finalize().map_err(|error| error.to_string())
}

/// What a newer release leads to.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "kebab-case")]
pub enum Action {
    /// Download in the background; it installs when the app quits.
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
        Package::Store | Package::Flatpak => Action::SystemUpdater,
        Package::Deb | Package::Rpm | Package::Dmg | Package::Other => Action::Download,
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
#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
#[serde(tag = "state", rename_all = "kebab-case")]
pub enum Status {
    Idle,
    Checking,
    Current,
    Available { version: String, action: Action },
    Downloading { version: String },
    /// Downloaded and verified: it installs when the app quits.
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

/// Updates and storage (docs/spec/desktop.md): what the dialog shows.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    version: String,
    mode: Mode,
    package: Package,
    /// The `.deb`'s postinst added our apt repository.
    apt_source: bool,
    answered: bool,
    status: Status,
}

/// The update state of the running app.
pub struct Updates {
    file: PathBuf,
    /// Where a downloaded Windows installer waits.
    pub folder: PathBuf,
    pub settings: Mutex<Settings>,
    pub status: Mutex<Status>,
    /// one check at a time
    pub busy: tokio::sync::Mutex<()>,
}

impl Updates {
    pub fn new(file: PathBuf, folder: PathBuf) -> Self {
        Updates {
            settings: Mutex::new(Settings::load(&file)),
            file,
            folder,
            status: Mutex::new(Status::Idle),
            busy: tokio::sync::Mutex::new(()),
        }
    }

    /// What Updates and storage shows.
    pub fn info(&self, version: String, package: Package) -> UpdateInfo {
        let settings = self.settings.lock().unwrap().clone();
        UpdateInfo {
            version,
            mode: settings.mode,
            package,
            apt_source: Path::new(APT_SOURCE).exists(),
            answered: settings.answered,
            status: self.status.lock().unwrap().clone(),
        }
    }

    /// The setting chosen anywhere (the first-run question, Updates and storage, imported
    /// settings) answers the first-run question.
    pub fn set_mode(&self, mode: Mode) {
        self.change(|settings| {
            settings.mode = mode;
            settings.answered = true;
        });
    }

    /// Whether the app's own check is due: never before the first-run question is answered.
    pub fn due(&self, package: Package, apt_source: bool, now: u64) -> bool {
        let settings = self.settings.lock().unwrap();
        settings.answered && checks_by_itself(package, apt_source) && check_due(settings.mode, settings.last_check, now)
    }

    /// What a check that found `latest` (none: no release) leads to. The app's own checks
    /// never offer a version the user put off again; the user's own check does.
    pub fn found(&self, latest: Option<&str>, current: &str, package: Package, apt_source: bool, automatic: bool) -> Status {
        let mut status = Status::Current;
        self.change(|settings| {
            settings.last_check = now();
            if let Some(version) = latest.filter(|version| newer(version, current)) {
                if !(automatic && settings.skipped.as_deref() == Some(version)) {
                    // before the first-run answer nothing downloads by itself: Ask me
                    let mode = if settings.answered { settings.mode } else { Mode::Notify };
                    let action = action(package, mode, apt_source);
                    status = Status::Available { version: version.to_string(), action };
                }
            }
        });
        *self.status.lock().unwrap() = status.clone();
        status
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn download_names_the_release_the_check_found_not_githubs_latest() {
        // GitHub's latest can be an older desktop release than the newest with this system's
        // feed (docs/spec/desktop-electron.md, Updates › Which release)
        assert_eq!(
            download_page(Package::Deb, Some("1.0.0-alpha.2")),
            "https://github.com/gladoffice/gladoffice/releases/download/v1.0.0-alpha.2/GladOffice-linux-amd64.deb"
        );
        assert_eq!(
            download_page(Package::Other, Some("1.0.0-alpha.2")),
            "https://github.com/gladoffice/gladoffice/releases/tag/v1.0.0-alpha.2"
        );
        // nothing found yet: the release list
        for package in [Package::Deb, Package::Other] {
            assert_eq!(
                download_page(package, None),
                "https://github.com/gladoffice/gladoffice/releases"
            );
        }
    }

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
        assert!(!checks_by_itself(Package::Store, false));
        assert!(!checks_by_itself(Package::Other, false));
        for package in [Package::Appimage, Package::Nsis, Package::Deb] {
            assert!(checks_by_itself(package, false));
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
    fn an_rpm_install_checks_by_itself_but_only_leads_to_the_release_page() {
        for mode in [Mode::Auto, Mode::Notify] {
            assert_eq!(action(Package::Rpm, mode, false), Action::Download);
        }
        assert!(checks_by_itself(Package::Rpm, false));
        assert_eq!(asset(Package::Rpm), None);
        assert_eq!(serde_json::to_value(Package::Rpm).unwrap(), "rpm", "the shell's name for it");
    }

    #[test]
    fn a_flatpak_never_updates_itself_nor_checks_by_itself() {
        for mode in [Mode::Auto, Mode::Notify] {
            assert_eq!(action(Package::Flatpak, mode, false), Action::SystemUpdater);
        }
        assert!(!checks_by_itself(Package::Flatpak, false));
        assert!(system_managed(Package::Flatpak, false));
        assert_eq!(asset(Package::Flatpak), None);
        assert_eq!(serde_json::to_value(Package::Flatpak).unwrap(), "flatpak", "the shell's name for it");
    }

    #[test]
    fn a_macos_install_checks_by_itself_but_only_leads_to_the_release_page() {
        for mode in [Mode::Auto, Mode::Notify] {
            assert_eq!(action(Package::Dmg, mode, false), Action::Download);
        }
        assert!(checks_by_itself(Package::Dmg, false));
        assert_eq!(asset(Package::Dmg), None);
        // the page says how to open an unsigned app
        assert_eq!(
            download_page(Package::Dmg, Some("1.0.0-alpha.2")),
            "https://github.com/gladoffice/gladoffice/releases/tag/v1.0.0-alpha.2"
        );
        assert_eq!(serde_json::to_value(Package::Dmg).unwrap(), "dmg", "the shell's name for it");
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

    fn answered(dir: &Path, mode: Mode) -> Updates {
        let _ = std::fs::remove_dir_all(dir);
        let updates = Updates::new(dir.join("updates.json"), dir.join("cache"));
        updates.set_mode(mode);
        updates
    }

    #[test]
    fn no_check_runs_before_the_first_run_question_is_answered() {
        let dir = std::env::temp_dir().join(format!("gladoffice-answered-{}", std::process::id()));
        let updates = Updates::new(dir.join("updates.json"), dir.join("cache"));
        assert!(!updates.due(Package::Appimage, false, now()), "unanswered: no request at all");
        updates.set_mode(Mode::Notify);
        assert!(updates.due(Package::Appimage, false, now()));
        let again = Settings::load(&dir.join("updates.json"));
        assert!(again.answered, "the answer survives a restart");
        assert!(updates.info("1.0.0".into(), Package::Appimage).answered);
        let _ = std::fs::remove_dir_all(&dir);
        // Check for updates before the answer only offers, never downloads by itself
        let unanswered = Updates::new(dir.join("updates.json"), dir.join("cache"));
        let found = unanswered.found(Some("1.1.0"), "1.0.0", Package::Appimage, false, false);
        assert_eq!(found, Status::Available { version: "1.1.0".into(), action: Action::Offer });
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_deb_with_our_apt_source_and_a_store_install_never_ask_nor_check() {
        let dir = std::env::temp_dir().join(format!("gladoffice-apt-{}", std::process::id()));
        let updates = answered(&dir, Mode::Auto);
        assert!(!updates.due(Package::Deb, true, now()));
        assert!(!updates.due(Package::Store, false, now()));
        assert!(updates.due(Package::Deb, false, now()), "a .deb without our apt source checks");
        // not even Check for updates asks GitHub for them
        assert!(system_managed(Package::Deb, true) && system_managed(Package::Store, false));
        assert!(!system_managed(Package::Deb, false) && !system_managed(Package::Other, false));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_skipped_version_is_not_offered_again_but_a_newer_one_is() {
        let dir = std::env::temp_dir().join(format!("gladoffice-skip-{}", std::process::id()));
        let updates = answered(&dir, Mode::Notify);
        updates.change(|settings| settings.skipped = Some("1.1.0".into()));
        let found = |version, automatic| updates.found(Some(version), "1.0.0", Package::Appimage, false, automatic);
        assert_eq!(found("1.1.0", true), Status::Current);
        let offer = Status::Available { version: "1.1.0".into(), action: Action::Offer };
        assert_eq!(found("1.1.0", false), offer, "Check for updates still reports it");
        let newer = Status::Available { version: "1.2.0".into(), action: Action::Offer };
        assert_eq!(found("1.2.0", true), newer);
        assert_eq!(found("1.0.0", false), Status::Current);
        assert_eq!(updates.found(None, "1.0.0", Package::Appimage, false, false), Status::Current);
        assert!(updates.settings.lock().unwrap().last_check > 0);
        let _ = std::fs::remove_dir_all(&dir);
    }

    // a key made by the minisign crate and a signature of `SIGNED` made with it by
    // scripts/release-assets.mjs (release-assets.test.mjs signs with the same key)
    const TEST_KEY: &str = "RWTJzzdV8yY/J6eK3BI9mLvOhkrtrhvbc7+LVhw99lB6IEjp10R1CVYj";
    const SIGNED: &[u8] = b"GladOffice update";
    const SIGNATURE: &str = "untrusted comment: signature from the GladOffice updater key
RUTJzzdV8yY/J5cmIktbwQgxogsClLRZ7msvziDmVfnFM1FBUBwq2sONIQK1SSP1GhfXmdCzRp1P9/c3klaUTZf6QlBarWpURQc=
trusted comment: timestamp:1800000000\tfile:update.bin\tversion:1.1.0\thashed
7sLWrl67xDM8+D2YoUfy9YSHooVFfHeH30FWgXJYbOr+pQNhrT9ao/Kzkow/D+nIcMviFHfe13PvUl4Na/EWAg==
";

    #[test]
    fn an_update_without_a_valid_signature_is_deleted_and_never_installed() {
        let dir = std::env::temp_dir().join(format!("gladoffice-signed-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (file, signature) = (dir.join("update.bin"), dir.join("update.bin.minisig"));
        let write = |bytes: &[u8], signed: Option<&str>| {
            std::fs::write(&file, bytes).unwrap();
            let _ = std::fs::remove_file(&signature);
            if let Some(text) = signed {
                std::fs::write(&signature, text).unwrap();
            }
        };
        write(SIGNED, Some(SIGNATURE));
        assert_eq!(verify(&file, &signature, TEST_KEY, "1.1.0", "update.bin"), Ok(()));
        assert!(file.exists(), "a signed update is kept for its install");
        for (bytes, signed, key, version) in [
            (&b"GladOffice updatE"[..], Some(SIGNATURE), TEST_KEY, "1.1.0"),
            (SIGNED, Some(SIGNATURE), PUBLIC_KEY, "1.1.0"),
            (SIGNED, None, TEST_KEY, "1.1.0"),
            (SIGNED, Some("not a signature"), TEST_KEY, "1.1.0"),
            // a feed offering this signed 1.1.0 package as a newer version: a rollback
            (SIGNED, Some(SIGNATURE), TEST_KEY, "1.2.0"),
            (SIGNED, Some(SIGNATURE), TEST_KEY, "1.1"),
        ] {
            write(bytes, signed);
            assert!(verify(&file, &signature, key, version, "update.bin").is_err(), "{version}");
            assert!(!file.exists() && !signature.exists(), "deleted");
        }
        // another signed package of the same version (signed as update.bin here), such as
        // the Windows installer an AppImage's feed offers under the AppImage's own name
        let appimage = asset(Package::Appimage).unwrap();
        let (other, other_signature) = (dir.join(appimage), dir.join(format!("{appimage}.minisig")));
        std::fs::write(&other, SIGNED).unwrap();
        std::fs::write(&other_signature, SIGNATURE).unwrap();
        assert!(verify(&other, &other_signature, TEST_KEY, "1.1.0", appimage).is_err());
        assert!(!other.exists() && !other_signature.exists(), "deleted");
        assert!(minisign_verify::PublicKey::from_base64(PUBLIC_KEY).is_ok());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn an_update_must_be_signed_as_the_installed_packages_own_release_asset() {
        let names: serde_json::Value = serde_json::from_str(include_str!("../../../release-assets.json")).unwrap();
        assert_eq!(asset(Package::Appimage), names["linux-appimage"].as_str());
        assert_eq!(asset(Package::Nsis), names["windows-setup"].as_str());
        assert_eq!(Some(DEB_ASSET), names["linux-deb"].as_str());
        for package in [Package::Deb, Package::Store, Package::Other] {
            assert_eq!(asset(package), None, "{package:?} does not update itself");
        }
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
}
