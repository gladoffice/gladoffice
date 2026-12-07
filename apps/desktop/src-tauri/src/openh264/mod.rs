// SPDX-License-Identifier: Apache-2.0
//! OpenH264 from Cisco (docs/spec/desktop.md, OpenH264 from Cisco; owner decision,
//! 2026-12-02): on Linux, after the user turns it on in Settings, the app downloads Cisco's
//! pinned OpenH264 binary from Cisco, checks it against the pins, keeps it in its own data
//! and encodes the frames of an MP4 export with it when the webview writes no H.264. Off
//! deletes it. Nothing here is ever bundled: Cisco's licence covers only its own binary,
//! downloaded separately to the user's device.

mod bz2;
mod ffi;

/// SHA-256 as lowercase hex, with the `sha2` crate on Linux; elsewhere nothing is offered and
/// an empty hash matches no pin.
mod sha256 {
    #[cfg(target_os = "linux")]
    pub fn hex(data: &[u8]) -> String {
        use sha2::{Digest, Sha256};
        Sha256::digest(data).iter().map(|byte| format!("{byte:02x}")).collect()
    }

    #[cfg(not(target_os = "linux"))]
    pub fn hex(_: &[u8]) -> String {
        String::new()
    }
}

// the folder's files exist only where the codec is offered (Linux)
#[cfg(any(target_os = "linux", test))]
use std::fs;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::ipc::{Request, Response};
use tauri::{AppHandle, Manager, State};

use ffi::{Api, Settings, H264};

/// Cisco's download site; nothing else is ever requested from it.
pub const SITE: &str = "https://ciscobinary.openh264.org/";
/// The pinned version; the library must report it.
pub const VERSION: [u32; 3] = [2, 7, 0];
/// The largest download accepted (the pinned files are about 0.6 MB).
const MAX_DOWNLOAD: usize = 4 * 1024 * 1024;

/// One architecture's pinned file.
#[derive(Debug, PartialEq)]
pub struct Pin {
    /// `std::env::consts::ARCH`
    pub arch: &'static str,
    /// the library's name, on Cisco's site with `.bz2`
    pub file: &'static str,
    /// SHA-256 of the `.bz2` as downloaded when pinned
    pub packed_sha256: &'static str,
    /// SHA-256 of the library: Cisco's published `.signed.sha256.txt` value
    pub sha256: &'static str,
    pub size: usize,
}

/// Pinned 2026-12-02 (docs/spec/desktop.md, Pins and updates).
pub const PINS: [Pin; 2] = [
    Pin {
        arch: "x86_64",
        file: "libopenh264-2.7.0-linux64.8.so",
        packed_sha256: "44ad0dd2c5af2bac84d26f89f2eb4e268708b8739323d15d33837f7221ce4980",
        sha256: "1522f873a482923c5ec018a4415e1866898197528828c50f90fd300c94620df3",
        size: 1_701_040,
    },
    Pin {
        arch: "aarch64",
        file: "libopenh264-2.7.0-linux-arm64.8.so",
        packed_sha256: "74c7a1d02003d80daf2b4bc7bbb02f73e5548debd4c158b495e1f83d80ebd136",
        sha256: "9ac664b0154fd0868491c2a904397b8a05779874c0603b8b1f16ad15de1ffd82",
        size: 1_505_912,
    },
];

/// The pin for a system and architecture: Linux on x86_64 and aarch64 only.
pub fn pin_for(os: &str, arch: &str) -> Option<&'static Pin> {
    if os != "linux" {
        return None;
    }
    PINS.iter().find(|pin| pin.arch == arch)
}

fn this_pin() -> Option<&'static Pin> {
    pin_for(std::env::consts::OS, std::env::consts::ARCH)
}

pub fn url(pin: &Pin) -> String {
    format!("{SITE}{}.bz2", pin.file)
}

const NOT_OFFERED: &str = "OpenH264 is not offered on this system.";

/// The app's folder for the codec: the consent mark `on`, the reason the last download or
/// load failed (`failed`, so a restart does not retry by itself) and the pinned library.
#[derive(Clone)]
// elsewhere nothing is kept, so the path is never read there
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub struct Folder(PathBuf);

impl Folder {
    #[cfg(target_os = "linux")]
    fn mark(&self) -> PathBuf {
        self.0.join("on")
    }

    #[cfg(target_os = "linux")]
    fn note(&self) -> PathBuf {
        self.0.join("failed")
    }

    #[cfg(target_os = "linux")]
    fn library(&self, pin: &Pin) -> PathBuf {
        self.0.join(pin.file)
    }

    /// Checks the pinned download (its hash, then the unpacked library's size and hash).
    fn checked(pin: &Pin, packed: &[u8], unpack: impl FnOnce(&[u8], usize) -> Result<Vec<u8>, String>) -> Result<Vec<u8>, String> {
        if sha256::hex(packed) != pin.packed_sha256 {
            return Err("The download from Cisco does not match the pinned file.".into());
        }
        let library = unpack(packed, pin.size)?;
        if library.len() != pin.size || sha256::hex(&library) != pin.sha256 {
            return Err("The unpacked library does not match Cisco's published checksum.".into());
        }
        Ok(library)
    }
}

/// Removes a file; a missing one is fine.
#[cfg(target_os = "linux")]
fn remove(path: &std::path::Path) -> std::io::Result<()> {
    match fs::remove_file(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e),
        _ => Ok(()),
    }
}

#[cfg(target_os = "linux")]
impl Folder {
    pub fn is_on(&self) -> bool {
        self.mark().is_file()
    }

    /// The consent mark; also "Try again", so an earlier failure is forgotten.
    pub fn turn_on(&self) -> Result<(), String> {
        fs::create_dir_all(&self.0)
            .and_then(|_| remove(&self.note()))
            .and_then(|_| fs::write(self.mark(), b""))
            .map_err(|e| e.to_string())
    }

    /// Remembers why the download or load failed, until the user tries again or turns it off.
    /// When the note cannot be written (a full disk), the reason stays in memory only: this
    /// run still treats it as failed and retries nothing by itself.
    pub fn fail(&self, reason: &str) {
        if self.0.is_dir() {
            let _ = fs::write(self.note(), reason);
        }
    }

    fn failure(&self) -> Option<String> {
        // an empty note (a full disk once the file was made) is no failure, or Try again hides
        fs::read_to_string(self.note()).ok().filter(|reason| !reason.is_empty())
    }

    /// Deletes the consent first, so nothing counts as on once any of this has run, then the
    /// folder; what cannot be deleted is an error (Clear app data says so).
    pub fn turn_off(&self) -> Result<(), String> {
        remove(&self.mark()).map_err(|e| e.to_string())?;
        match fs::remove_dir_all(&self.0) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        }
    }

    /// Installs a download that passes its checks, consent or not (the tests' way in; the
    /// app installs only with consent); any other library of the codec is deleted.
    #[cfg(test)]
    pub fn install(
        &self,
        pin: &Pin,
        packed: &[u8],
        unpack: impl FnOnce(&[u8], usize) -> Result<Vec<u8>, String>,
    ) -> Result<PathBuf, String> {
        let library = Self::checked(pin, packed, unpack)?;
        fs::create_dir_all(&self.0).map_err(|e| e.to_string())?;
        self.write_library(pin, &library)?;
        Ok(self.library(pin))
    }

    /// Installs a download only where the user's consent is; `false` when there is none.
    pub fn install_with_consent(
        &self,
        pin: &Pin,
        packed: &[u8],
        unpack: impl FnOnce(&[u8], usize) -> Result<Vec<u8>, String>,
    ) -> Result<bool, String> {
        let library = Self::checked(pin, packed, unpack)?;
        if !self.installed_with_consent() {
            return Ok(false);
        }
        self.write_library(pin, &library)?;
        Ok(true)
    }

    /// Whether the consent is there, and if so the failure note goes.
    fn installed_with_consent(&self) -> bool {
        let on = self.is_on();
        if on {
            let _ = remove(&self.note());
        }
        on
    }

    /// Writes the library; an earlier version's file goes. A verified copy is kept as it is:
    /// a second download (Settings and an export at once) must not truncate a good install.
    fn write_library(&self, pin: &Pin, library: &[u8]) -> Result<(), String> {
        if self.verified(pin).is_some() {
            return Ok(());
        }
        for entry in fs::read_dir(&self.0).map_err(|e| e.to_string())?.flatten() {
            let name = entry.file_name();
            let name = name.to_string_lossy();
            if name.starts_with("libopenh264-") && name.ends_with(".so") && name != pin.file {
                remove(&entry.path()).map_err(|e| e.to_string())?;
            }
        }
        fs::write(self.library(pin), library).map_err(|e| e.to_string())
    }

    /// The pinned library's bytes when the file has the pinned size and hash; a file of
    /// another size is never read, and a file that fails is deleted.
    pub fn verified(&self, pin: &Pin) -> Option<Vec<u8>> {
        let path = self.library(pin);
        let bytes = fs::metadata(&path)
            .ok()
            .filter(|meta| meta.is_file() && meta.len() == pin.size as u64)
            .and_then(|_| fs::read(&path).ok());
        match bytes {
            Some(bytes) if bytes.len() == pin.size && sha256::hex(&bytes) == pin.sha256 => Some(bytes),
            _ => {
                let _ = remove(&path);
                None
            }
        }
    }
}

/// Elsewhere the codec is not offered: nothing is on and nothing is kept.
#[cfg(not(target_os = "linux"))]
impl Folder {
    pub fn is_on(&self) -> bool {
        false
    }
    pub fn turn_on(&self) -> Result<(), String> {
        Err(NOT_OFFERED.into())
    }
    pub fn fail(&self, _: &str) {}
    fn installed_with_consent(&self) -> bool {
        false
    }
    fn failure(&self) -> Option<String> {
        None
    }
    pub fn turn_off(&self) -> Result<(), String> {
        Ok(())
    }
    pub fn install_with_consent(
        &self,
        pin: &Pin,
        packed: &[u8],
        unpack: impl FnOnce(&[u8], usize) -> Result<Vec<u8>, String>,
    ) -> Result<bool, String> {
        Self::checked(pin, packed, unpack)?;
        Ok(false)
    }
    pub fn verified(&self, _: &Pin) -> Option<Vec<u8>> {
        None
    }
}


/// What Settings and the export see.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// offered on this system (Linux, x86_64 or aarch64)
    pub available: bool,
    /// the user turned it on
    pub on: bool,
    /// loaded and ready to encode
    pub ready: bool,
    pub version: String,
    /// why the last download or load failed
    pub error: Option<String>,
}

#[derive(Default)]
struct Inner {
    api: Option<Arc<Api>>,
    error: Option<String>,
    /// the export's encoder and when it last encoded a frame
    session: Option<(u32, H264, Instant)>,
    next: u32,
    /// raised by every turning off: a download started before it installs nothing
    generation: u64,
}

/// A session unused this long belongs to a page that went away; the next export may take it.
const IDLE: Duration = Duration::from_secs(30);
const BUSY: &str = "Another video export is using OpenH264. Try again when it has finished.";

/// Turns it off (Settings, and Updates and storage › Clear app data): ends the session,
/// unloads the library, deletes the folder, and makes any download still running install nothing.
fn switch_off(inner: &mut Inner, folder: &Folder) -> Result<(), String> {
    inner.generation = inner.generation.wrapping_add(1);
    inner.session = None;
    inner.api = None;
    inner.error = None;
    folder.turn_off()
}

/// A download's body: an empty answer (a 204, an empty 200) is a failure, never "nothing to do".
fn answered(body: Vec<u8>) -> Result<Vec<u8>, String> {
    if body.is_empty() {
        Err("Cisco's download site answered with no file.".into())
    } else {
        Ok(body)
    }
}

/// The export's (and Settings' own) refresh after an update pinned a new version: only
/// where the user's consent is on disk already and no failure stands; it never makes the
/// mark, so it cannot undo a turning off or Clear app data. Answers the generation the
/// download belongs to.
fn refresh_from(inner: &Inner, folder: &Folder) -> Option<u64> {
    (folder.is_on() && inner.error.is_none() && folder.failure().is_none()).then_some(inner.generation)
}

/// Ends a download (`fetched`: the body, or None when the pinned file was on disk). Nothing
/// happens when the switch was turned off since it started. A success wins: it installs and
/// forgets any failure; a failure is kept (on disk too) only while no good file is installed,
/// so an older failure never undoes a newer success.
fn finish_download(
    inner: &mut Inner,
    started: u64,
    folder: &Folder,
    pin: &Pin,
    fetched: Result<Option<Vec<u8>>, String>,
    unpack: impl FnOnce(&[u8], usize) -> Result<Vec<u8>, String>,
) {
    if inner.generation != started {
        return;
    }
    let result = match fetched {
        Ok(Some(bytes)) => folder.install_with_consent(pin, &bytes, unpack),
        Ok(None) => Ok(folder.installed_with_consent()),
        Err(e) => Err(e),
    };
    match result {
        // the failure note went with the install
        Ok(true) => inner.error = None,
        // no consent there (turned off, cleared, replaced): nothing to install or keep
        Ok(false) => {}
        Err(_) if !folder.is_on() => {}
        Err(e) if folder.verified(pin).is_none() => {
            // also when the note cannot be written: then in memory only, for this run
            folder.fail(&e);
            inner.error = Some(e);
        }
        Err(_) => {}
    }
}

/// Opens the export's encoder; refused while another export's session is in use.
fn start_session(
    inner: &mut Inner,
    folder: &Folder,
    pin: &Pin,
    settings: Settings,
    load: impl Fn(&[u8]) -> Result<Api, String>,
    now: Instant,
) -> Result<u32, String> {
    if inner.session.as_ref().is_some_and(|(_, _, used)| now.saturating_duration_since(*used) < IDLE) {
        return Err(BUSY.into());
    }
    inner.session = None;
    let ready = status(inner, folder, Some(pin), load);
    let api = inner.api.clone().ok_or_else(|| ready.error.unwrap_or_else(|| "OpenH264 is not ready.".into()))?;
    let encoder = H264::new(api, settings)?;
    inner.next = inner.next.wrapping_add(1);
    let id = inner.next;
    inner.session = Some((id, encoder, now));
    Ok(id)
}

/// The app's state for the codec.
#[derive(Default)]
pub struct OpenH264(Arc<Mutex<Inner>>);

fn lock(inner: &Mutex<Inner>) -> MutexGuard<'_, Inner> {
    inner.lock().unwrap_or_else(|e| e.into_inner())
}

/// The status, loading the library when it is on, on disk and not loaded yet: a file that
/// fails the pin is deleted and never loaded (`load` is `Api::load` in the app, and gets the
/// bytes that passed the check, never a path to open again). A failure remembered on disk
/// stands until the user tries again: nothing is downloaded by itself after a restart.
fn status(inner: &mut Inner, folder: &Folder, pin: Option<&Pin>, load: impl Fn(&[u8]) -> Result<Api, String>) -> Status {
    let on = pin.is_some() && folder.is_on();
    if on && inner.api.is_none() && inner.error.is_none() {
        inner.error = folder.failure();
    }
    let unloaded = inner.api.is_none() && inner.error.is_none();
    if let (true, true, Some(pin)) = (on, unloaded, pin) {
        if let Some(bytes) = folder.verified(pin) {
            match load(&bytes).and_then(|api| {
                if api.version == VERSION {
                    Ok(api)
                } else {
                    Err(format!("The library is not OpenH264 {}.", version()))
                }
            }) {
                Ok(api) => inner.api = Some(Arc::new(api)),
                Err(e) => {
                    // kept on disk too: a restart does not try again by itself
                    folder.fail(&e);
                    inner.error = Some(e);
                }
            }
        }
    }
    Status {
        available: pin.is_some(),
        on,
        ready: on && inner.api.is_some(),
        version: version(),
        error: if on { inner.error.clone() } else { None },
    }
}

/// The status as it stands, changing nothing: no file read beyond the marks, nothing
/// loaded, deleted or written (Settings' first look, an export's question, Batch).
fn peek(inner: &Inner, folder: &Folder, pin: Option<&Pin>) -> Status {
    let on = pin.is_some() && folder.is_on();
    Status {
        available: pin.is_some(),
        on,
        ready: on && inner.api.is_some(),
        version: version(),
        error: if on { inner.error.clone().or_else(|| folder.failure()) } else { None },
    }
}

fn version() -> String {
    VERSION.map(|n| n.to_string()).join(".")
}

fn folder<R: tauri::Runtime>(app: &AppHandle<R>) -> Result<Folder, String> {
    app.path()
        .app_local_data_dir()
        .map(|dir| Folder(dir.join("openh264")))
        .map_err(|_| "GladOffice has no folder for its data.".to_string())
}

/// Cisco's file: HTTPS only, no redirect, at most `MAX_DOWNLOAD` bytes, no data but the
/// app's version in the User-Agent.
async fn download(url: &str) -> Result<Vec<u8>, String> {
    let unreachable = |_| "Cisco's download site could not be reached.".to_string();
    let client = reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(60))
        .user_agent(concat!("GladOffice/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(unreachable)?;
    let mut response = client.get(url).send().await.map_err(unreachable)?;
    if !response.status().is_success() {
        return Err(format!("Cisco's download site answered {}.", response.status().as_u16()));
    }
    let mut body = Vec::new();
    while let Some(piece) = response.chunk().await.map_err(unreachable)? {
        body.extend_from_slice(&piece);
        if body.len() > MAX_DOWNLOAD {
            return Err("The download from Cisco is larger than expected.".into());
        }
    }
    answered(body)
}

#[tauri::command]
pub async fn openh264_status(app: AppHandle, state: State<'_, OpenH264>) -> Result<Status, String> {
    // a pure read: loading and checking the file are a refresh's work (`openh264_refresh`)
    let folder = folder(&app)?;
    let inner = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || peek(&lock(&inner), &folder, this_pin()))
        .await
        .map_err(|e| e.to_string())
}

/// Turns it on: the consent mark, then the pinned file from Cisco unless it is on disk
/// already, then loading it. Also "Try again" and the download after an app update.
#[tauri::command]
pub async fn openh264_enable(app: AppHandle, state: State<'_, OpenH264>) -> Result<Status, String> {
    fetch(app, state, true).await
}

/// The refresh an export (or Settings by itself) asks for: downloads the pinned version
/// only where the user's consent is on disk and no failure stands; never gives consent.
#[tauri::command]
pub async fn openh264_refresh(app: AppHandle, state: State<'_, OpenH264>) -> Result<Status, String> {
    fetch(app, state, false).await
}

/// `consent`: the user's own action (on, Try again), which writes the mark; else a refresh.
async fn fetch(app: AppHandle, state: State<'_, OpenH264>, consent: bool) -> Result<Status, String> {
    let pin = this_pin().ok_or(NOT_OFFERED)?;
    let folder = folder(&app)?;
    // everything that reads or changes the folder runs under the one lock; only the download
    // itself runs outside it
    let (inner, checking) = (state.0.clone(), folder.clone());
    let started = tauri::async_runtime::spawn_blocking(move || {
        let mut inner = lock(&inner);
        let started = if consent {
            inner.error = None;
            checking.turn_on()?;
            Some(inner.generation)
        } else {
            refresh_from(&inner, &checking)
        };
        Ok::<_, String>(match started {
            Some(generation) if checking.verified(pin).is_none() => Err(generation),
            // nothing to download (not on, a failure stands, or the file is there): load it
            _ => Ok(status(&mut inner, &checking, Some(pin), Api::load)),
        })
    })
    .await
    .map_err(|e| e.to_string())??;
    let started = match started {
        Ok(done) => return Ok(done),
        Err(generation) => generation,
    };
    let fetched = download(&url(pin)).await.map(Some);
    let inner = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        // under the lock: two downloads never write at once
        let mut inner = lock(&inner);
        finish_download(&mut inner, started, &folder, pin, fetched, bz2::unpack);
        status(&mut inner, &folder, Some(pin), Api::load)
    })
    .await
    .map_err(|e| e.to_string())
}

/// Turns it off: ends the session, unloads the library and deletes the folder.
#[tauri::command]
pub fn openh264_disable(app: AppHandle, state: State<'_, OpenH264>) -> Result<Status, String> {
    let folder = folder(&app)?;
    let mut inner = lock(&state.0);
    switch_off(&mut inner, &folder)?;
    Ok(status(&mut inner, &folder, this_pin(), Api::load))
}

impl OpenH264 {
    /// Updates and storage › Clear app data (storage.rs): off, as the switch turns it off.
    pub fn forget<R: tauri::Runtime>(&self, app: &AppHandle<R>) -> Result<(), String> {
        switch_off(&mut lock(&self.0), &folder(app)?)
    }
}

/// Opens an encoder for an export and answers its session; refused while another export
/// uses it (a session idle for `IDLE`, a page that went away, gives way).
#[tauri::command]
pub async fn openh264_start(
    app: AppHandle,
    state: State<'_, OpenH264>,
    width: u32,
    height: u32,
    fps: f32,
    bitrate: u32,
) -> Result<u32, String> {
    let pin = this_pin().ok_or(NOT_OFFERED)?;
    let folder = folder(&app)?;
    let inner = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let settings = Settings { width, height, fps, bitrate };
        start_session(&mut lock(&inner), &folder, pin, settings, Api::load, Instant::now())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The site's Licences page at its OpenH264 section: `page` is the page's path in the
/// interface language (`licenses`, `zh/licenses`, `zh-TW/licenses`), nothing else.
fn licence_url(page: &str) -> Result<String, String> {
    let lang_ok = |lang: &str| {
        let (code, region) = lang.split_once('-').unwrap_or((lang, ""));
        code.len() == 2
            && code.bytes().all(|b| b.is_ascii_lowercase())
            && (region.is_empty() || (region.len() == 2 && region.bytes().all(|b| b.is_ascii_uppercase())))
    };
    match page.strip_suffix("licenses") {
        Some("") => Ok("https://gladoffice.com/licenses#openh264".to_string()),
        Some(prefix) if prefix.strip_suffix('/').is_some_and(lang_ok) => Ok(format!("https://gladoffice.com/{page}#openh264")),
        _ => Err("Not the Licences page.".into()),
    }
}

/// Settings' Licence link in the desktop app: a page of the webview opens no window of its
/// own, so the Licences page opens in the system's browser.
#[tauri::command]
pub fn openh264_licence(page: String) -> Result<(), String> {
    open_in_browser(&licence_url(&page)?)
}

#[cfg(desktop)]
fn open_in_browser(url: &str) -> Result<(), String> {
    crate::updates::open_in_browser(url)
}

#[cfg(mobile)]
fn open_in_browser(_: &str) -> Result<(), String> {
    Err(NOT_OFFERED.into())
}

fn header<'a>(request: &'a Request<'_>, name: &str) -> Result<&'a str, String> {
    request.headers().get(name).and_then(|value| value.to_str().ok()).ok_or_else(|| "The request is incomplete.".into())
}

/// Encodes one I420 frame (the raw body; `session`, `key` and `timestamp` in ms as headers)
/// and answers a flag byte (1: a key frame) and the access unit in Annex B.
#[tauri::command]
pub async fn openh264_encode(state: State<'_, OpenH264>, request: Request<'_>) -> Result<Response, String> {
    let bad = |_| "The request is incomplete.".to_string();
    let id: u32 = header(&request, "session")?.parse().map_err(bad)?;
    let key = header(&request, "key")? == "1";
    let timestamp: i64 = header(&request, "timestamp")?.parse().map_err(bad)?;
    let frame = crate::body_bytes(request.body()).ok_or("The frame is missing.")?.into_owned();
    let inner = state.0.clone();
    let (key, unit) = tauri::async_runtime::spawn_blocking(move || match &mut lock(&inner).session {
        Some((session, encoder, used)) if *session == id => {
            *used = Instant::now();
            encoder.encode(&frame, key, timestamp)
        }
        _ => Err("The encoding session has ended.".to_string()),
    })
    .await
    .map_err(|e| e.to_string())??;
    let mut out = Vec::with_capacity(unit.len() + 1);
    out.push(u8::from(key));
    out.extend_from_slice(&unit);
    Ok(Response::new(out))
}

/// Ends a session (the export finished or was cancelled).
#[tauri::command]
pub fn openh264_finish(state: State<'_, OpenH264>, session: u32) {
    let mut inner = lock(&state.0);
    if inner.session.as_ref().is_some_and(|(id, _, _)| *id == session) {
        inner.session = None;
    }
}

#[cfg(test)]
mod tests;
