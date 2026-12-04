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

use std::fs;
use std::path::{Path, PathBuf};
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
/// The folder and its files are never links: a link is refused, never followed.
#[derive(Clone)]
pub struct Folder(PathBuf);

const NOT_PLAIN: &str = "The OpenH264 folder is not a plain folder.";

/// A file of the codec's own (its mark, its failure note, a library or a partial download):
/// the only names the app ever deletes in the folder.
fn own_file(name: &str) -> bool {
    name == "on" || name == "failed" || (name.starts_with("libopenh264-") && (name.ends_with(".so") || name.ends_with(".so.part")))
}

/// Opens for writing without following a link (and without truncating one's target).
#[cfg(unix)]
fn create_plain(path: &Path) -> std::io::Result<fs::File> {
    use std::os::unix::fs::OpenOptionsExt;
    fs::OpenOptions::new().write(true).create(true).truncate(true).custom_flags(libc::O_NOFOLLOW).open(path)
}

#[cfg(not(unix))]
fn create_plain(path: &Path) -> std::io::Result<fs::File> {
    fs::File::create(path)
}

/// Reads a regular file (never through a link) of exactly `size` bytes; a larger one is not read.
#[cfg(unix)]
fn read_exact_plain(path: &Path, size: usize) -> Option<Vec<u8>> {
    use std::io::Read;
    use std::os::unix::fs::OpenOptionsExt;
    let file = fs::OpenOptions::new().read(true).custom_flags(libc::O_NOFOLLOW).open(path).ok()?;
    let meta = file.metadata().ok()?;
    if !meta.is_file() || meta.len() != size as u64 {
        return None;
    }
    let mut bytes = Vec::with_capacity(size);
    file.take(size as u64 + 1).read_to_end(&mut bytes).ok()?;
    (bytes.len() == size).then_some(bytes)
}

#[cfg(not(unix))]
fn read_exact_plain(path: &Path, size: usize) -> Option<Vec<u8>> {
    fs::read(path).ok().filter(|bytes| bytes.len() == size)
}

impl Folder {
    fn mark(&self) -> PathBuf {
        self.0.join("on")
    }

    fn failure_note(&self) -> PathBuf {
        self.0.join("failed")
    }

    fn library(&self, pin: &Pin) -> PathBuf {
        self.0.join(pin.file)
    }

    /// The folder itself, created when missing; an existing link or file in its place is refused.
    fn plain(&self) -> Result<(), String> {
        if let Some(parent) = self.0.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        match fs::create_dir(&self.0) {
            Err(e) if e.kind() != std::io::ErrorKind::AlreadyExists => return Err(e.to_string()),
            _ => {}
        }
        match fs::symlink_metadata(&self.0) {
            Ok(meta) if meta.is_dir() => Ok(()),
            _ => Err(NOT_PLAIN.into()),
        }
    }

    fn is_plain(&self) -> bool {
        fs::symlink_metadata(&self.0).is_ok_and(|meta| meta.is_dir())
    }

    pub fn is_on(&self) -> bool {
        self.is_plain() && fs::symlink_metadata(self.mark()).is_ok_and(|meta| meta.is_file())
    }

    /// The consent mark; also "Try again", so an earlier failure is forgotten.
    pub fn turn_on(&self) -> Result<(), String> {
        self.plain()?;
        let _ = fs::remove_file(self.failure_note());
        create_plain(&self.mark()).map(|_| ()).map_err(|e| e.to_string())
    }

    /// Remembers why the download or load failed, until the user tries again or turns it off.
    pub fn fail(&self, reason: &str) {
        use std::io::Write;
        if self.is_plain() {
            let _ = create_plain(&self.failure_note()).and_then(|mut file| file.write_all(reason.as_bytes()));
        }
    }

    fn failure(&self) -> Option<String> {
        use std::io::Read;
        if !self.is_plain() || !fs::symlink_metadata(self.failure_note()).is_ok_and(|meta| meta.is_file()) {
            return None;
        }
        let mut reason = String::new();
        fs::File::open(self.failure_note()).ok()?.take(1024).read_to_string(&mut reason).ok()?;
        Some(reason)
    }

    /// Deletes the codec's own files and then the folder; a link in its place is removed
    /// itself, never followed, and files of anyone else are left.
    pub fn turn_off(&self) -> Result<(), String> {
        match fs::symlink_metadata(&self.0) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(e) => return Err(e.to_string()),
            Ok(meta) if !meta.is_dir() => return fs::remove_file(&self.0).map_err(|e| e.to_string()),
            Ok(_) => {}
        }
        self.delete_own(|_| true)?;
        match fs::remove_dir(&self.0) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound && e.kind() != std::io::ErrorKind::DirectoryNotEmpty => {
                Err(e.to_string())
            }
            _ => Ok(()),
        }
    }

    /// Deletes the codec's own files that `which` names, inside a plain folder.
    fn delete_own(&self, which: impl Fn(&str) -> bool) -> Result<(), String> {
        for entry in fs::read_dir(&self.0).map_err(|e| e.to_string())?.flatten() {
            let name = entry.file_name();
            if name.to_str().is_some_and(|name| own_file(name) && which(name)) {
                let _ = fs::remove_file(entry.path());
            }
        }
        Ok(())
    }

    /// Installs a download: its hash, then the unpacked library's size and hash, must match
    /// the pin; any other library of the codec (an earlier version) is deleted.
    pub fn install(
        &self,
        pin: &Pin,
        packed: &[u8],
        unpack: impl FnOnce(&[u8], usize) -> Result<Vec<u8>, String>,
    ) -> Result<PathBuf, String> {
        use std::io::Write;
        if sha256::hex(packed) != pin.packed_sha256 {
            return Err("The download from Cisco does not match the pinned file.".into());
        }
        let library = unpack(packed, pin.size)?;
        if library.len() != pin.size || sha256::hex(&library) != pin.sha256 {
            return Err("The unpacked library does not match Cisco's published checksum.".into());
        }
        self.plain()?;
        self.delete_own(|name| name != "on" && name != "failed")?;
        let path = self.library(pin);
        let part = self.0.join(format!("{}.part", pin.file));
        create_plain(&part)
            .and_then(|mut file| file.write_all(&library))
            .and_then(|_| fs::rename(&part, &path))
            .map_err(|e| e.to_string())?;
        Ok(path)
    }

    /// The pinned library's bytes when the file on disk is a plain file of the pinned size
    /// and hash (a larger file is not read); a file that fails is deleted.
    pub fn verified(&self, pin: &Pin) -> Option<Vec<u8>> {
        if !self.is_plain() {
            return None;
        }
        let path = self.library(pin);
        match read_exact_plain(&path, pin.size) {
            Some(bytes) if sha256::hex(&bytes) == pin.sha256 => Some(bytes),
            _ => {
                let _ = fs::remove_file(&path);
                None
            }
        }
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

/// Installs a finished download unless the switch was turned off since it started.
fn install_if_current(
    inner: &Inner,
    started: u64,
    folder: &Folder,
    pin: &Pin,
    packed: &[u8],
    unpack: impl FnOnce(&[u8], usize) -> Result<Vec<u8>, String>,
) -> Result<(), String> {
    if inner.generation != started || !folder.is_on() {
        return Ok(());
    }
    folder.install(pin, packed, unpack).map(|_| ())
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
                Err(e) => inner.error = Some(e),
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
    Ok(body)
}

#[tauri::command]
pub async fn openh264_status(app: AppHandle, state: State<'_, OpenH264>) -> Result<Status, String> {
    let folder = folder(&app)?;
    let inner = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || status(&mut lock(&inner), &folder, this_pin(), Api::load))
        .await
        .map_err(|e| e.to_string())
}

/// Turns it on: the consent mark, then the pinned file from Cisco unless it is on disk
/// already, then loading it. Also "Try again" and the download after an app update.
#[tauri::command]
pub async fn openh264_enable(app: AppHandle, state: State<'_, OpenH264>) -> Result<Status, String> {
    let pin = this_pin().ok_or(NOT_OFFERED)?;
    let folder = folder(&app)?;
    let started = {
        let mut inner = lock(&state.0);
        inner.error = None;
        folder.turn_on()?;
        inner.generation
    };
    // no bytes: the pinned file is on disk already
    let installed: Result<Vec<u8>, String> = match folder.verified(pin) {
        Some(_) => Ok(Vec::new()),
        None => download(&url(pin)).await,
    };
    let inner = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut inner = lock(&inner);
        // installed under the lock, so two downloads never write at once, and only when
        // the switch was not turned off meanwhile
        let installed = installed.and_then(|bytes| {
            if bytes.is_empty() {
                Ok(())
            } else {
                install_if_current(&inner, started, &folder, pin, &bytes, bz2::unpack)
            }
        });
        if let (Err(e), true) = (installed, inner.generation == started) {
            folder.fail(&e);
            inner.error = Some(e);
        }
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
mod tests {
    // the hash checks' helpers serve the Linux-only tests
    #![cfg_attr(not(target_os = "linux"), allow(dead_code))]
    use super::*;

    /// `bz2::HELLO_BZ2`: "hello openh264\n"
    const HELLO: Pin = Pin {
        arch: "test",
        file: "libopenh264-hello.so",
        packed_sha256: "b19aa9dca32c6615f32ed02b8a87ffdaad14cf293c69c9c8056839d403c9a174",
        sha256: "47d177fdbe75f848bb864158e58ac47ef0ee4edb90c9992d98e0e6dc69d5255e",
        size: 15,
    };

    fn temp(name: &str) -> Folder {
        let dir = std::env::temp_dir().join(format!("gladoffice-openh264-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        Folder(dir)
    }

    fn unpacked(_: &[u8], _: usize) -> Result<Vec<u8>, String> {
        Ok(b"hello openh264\n".to_vec())
    }

    #[test]
    fn only_linux_x86_64_and_aarch64_are_offered() {
        assert_eq!(pin_for("linux", "x86_64").unwrap().file, "libopenh264-2.7.0-linux64.8.so");
        assert_eq!(pin_for("linux", "aarch64").unwrap().file, "libopenh264-2.7.0-linux-arm64.8.so");
        for (os, arch) in [("windows", "x86_64"), ("macos", "aarch64"), ("android", "aarch64"), ("linux", "riscv64")] {
            assert_eq!(pin_for(os, arch), None, "{os} {arch}");
        }
    }

    #[test]
    fn the_pinned_urls_are_cisco_https_and_name_the_pinned_version() {
        for pin in &PINS {
            let address = url(pin);
            assert!(address.starts_with("https://ciscobinary.openh264.org/libopenh264-2.7.0-"), "{address}");
            assert!(address.ends_with(".8.so.bz2"));
            for hash in [pin.packed_sha256, pin.sha256] {
                assert!(hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()));
            }
        }
    }

    // the hash checks run where the codec is offered (Linux)
    #[cfg(target_os = "linux")]
    #[test]
    fn a_download_is_installed_only_when_both_hashes_and_the_size_match() {
        let folder = temp("install");
        let packed = &bz2::HELLO_BZ2[..];
        assert!(folder.install(&HELLO, &packed[1..], unpacked).is_err(), "the .bz2 hash");
        assert!(folder.install(&HELLO, packed, |_, _| Ok(b"hello openh265\n".to_vec())).is_err(), "the library hash");
        assert!(folder.install(&HELLO, packed, |_, _| Ok(b"hello".to_vec())).is_err(), "the size");
        assert!(!folder.library(&HELLO).exists());
        fs::create_dir_all(&folder.0).unwrap();
        fs::write(folder.0.join("libopenh264-2.6.0-linux64.8.so"), b"old").unwrap();
        let path = folder.install(&HELLO, packed, unpacked).unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"hello openh264\n");
        assert_eq!(folder.verified(&HELLO).as_deref(), Some(&b"hello openh264\n"[..]));
        assert_eq!(path, folder.library(&HELLO));
        assert!(!folder.0.join("libopenh264-2.6.0-linux64.8.so").exists(), "an earlier version is deleted");
        #[cfg(target_os = "linux")]
        assert!(folder.install(&HELLO, packed, bz2::unpack).is_ok(), "with the system's libbz2");
        folder.turn_off().unwrap();
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_file_that_fails_a_check_is_deleted_and_never_loaded() {
        let folder = temp("tampered");
        folder.turn_on().unwrap();
        fs::write(folder.library(&HELLO), b"hello openh265\n").unwrap();
        let mut inner = Inner::default();
        let seen = status(&mut inner, &folder, Some(&HELLO), |_| panic!("loaded a file that failed its check"));
        assert_eq!((seen.on, seen.ready, seen.error), (true, false, None));
        assert!(!folder.library(&HELLO).exists());
        // a good file loads, and a library of another version is refused
        folder.install(&HELLO, &bz2::HELLO_BZ2, unpacked).unwrap();
        let seen = status(&mut inner, &folder, Some(&HELLO), |_| Ok(ffi::fake::plain()));
        assert!(seen.ready && seen.error.is_none());
        let mut other = Inner::default();
        let seen = status(&mut other, &folder, Some(&HELLO), |_| {
            let mut api = ffi::fake::plain();
            api.version = [2, 6, 0];
            Ok(api)
        });
        assert!(!seen.ready);
        assert_eq!(seen.error.as_deref(), Some("The library is not OpenH264 2.7.0."));
        folder.turn_off().unwrap();
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn turning_it_off_deletes_the_folder_and_turning_it_on_again_downloads_again() {
        let folder = temp("toggle");
        let mut inner = Inner::default();
        let off = status(&mut inner, &folder, Some(&HELLO), |_| unreachable!());
        assert_eq!((off.available, off.on, off.ready), (true, false, false));
        folder.turn_on().unwrap();
        folder.install(&HELLO, &bz2::HELLO_BZ2, unpacked).unwrap();
        assert!(status(&mut inner, &folder, Some(&HELLO), |_| Ok(ffi::fake::plain())).ready);
        folder.turn_off().unwrap();
        assert!(!folder.0.exists());
        let mut fresh = Inner::default();
        assert!(!status(&mut fresh, &folder, Some(&HELLO), |_| unreachable!()).on);
        // on again: the mark is back, the library is not, so the app downloads it again
        folder.turn_on().unwrap();
        assert_eq!(folder.verified(&HELLO), None);
        let again = status(&mut fresh, &folder, Some(&HELLO), |_| unreachable!());
        assert_eq!((again.on, again.ready), (true, false));
        assert!(!status(&mut fresh, &folder, None, |_| unreachable!()).available);
        folder.turn_off().unwrap();
    }

    #[test]
    fn the_licence_link_opens_only_the_sites_licences_page() {
        assert_eq!(licence_url("licenses").unwrap(), "https://gladoffice.com/licenses#openh264");
        assert_eq!(licence_url("zh/licenses").unwrap(), "https://gladoffice.com/zh/licenses#openh264");
        assert_eq!(licence_url("zh-TW/licenses").unwrap(), "https://gladoffice.com/zh-TW/licenses#openh264");
        for bad in ["privacy", "../licenses", "x/y/licenses", "https://evil.example/licenses", "ZH/licenses", "zh/licenses?a"] {
            assert!(licence_url(bad).is_err(), "{bad}");
        }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn the_library_is_loaded_from_the_bytes_that_passed_the_check() {
        let folder = temp("bytes");
        folder.turn_on().unwrap();
        folder.install(&HELLO, &bz2::HELLO_BZ2, unpacked).unwrap();
        let mut inner = Inner::default();
        let seen = status(&mut inner, &folder, Some(&HELLO), |bytes| {
            assert_eq!(bytes, b"hello openh264\n", "the checked bytes, not a path to reopen");
            Ok(ffi::fake::plain())
        });
        assert!(seen.ready);
        folder.turn_off().unwrap();
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_linked_folder_or_mark_is_refused_and_nothing_else_is_touched() {
        use std::os::unix::fs::symlink;
        let outside = temp("outside");
        fs::create_dir_all(&outside.0).unwrap();
        fs::write(outside.0.join("notes.txt"), b"keep").unwrap();
        // the codec folder is a link to another folder
        let linked = temp("linked");
        symlink(&outside.0, &linked.0).unwrap();
        assert!(linked.turn_on().is_err());
        assert!(linked.install(&HELLO, &bz2::HELLO_BZ2, unpacked).is_err());
        assert!(!linked.is_on());
        linked.turn_off().unwrap();
        assert_eq!(fs::read(outside.0.join("notes.txt")).unwrap(), b"keep");
        // the mark is a link to another file: never written through
        let folder = temp("marklink");
        fs::create_dir_all(&folder.0).unwrap();
        symlink(outside.0.join("notes.txt"), folder.mark()).unwrap();
        assert!(!folder.is_on());
        assert!(folder.turn_on().is_err());
        assert_eq!(fs::read(outside.0.join("notes.txt")).unwrap(), b"keep");
        // installing deletes only the codec's own files
        let own = temp("own");
        fs::create_dir_all(&own.0).unwrap();
        fs::write(own.0.join("readme.txt"), b"mine").unwrap();
        fs::write(own.0.join("libopenh264-2.6.0-linux64.8.so"), b"old").unwrap();
        own.install(&HELLO, &bz2::HELLO_BZ2, unpacked).unwrap();
        assert!(own.0.join("readme.txt").exists());
        assert!(!own.0.join("libopenh264-2.6.0-linux64.8.so").exists());
        for folder in [folder, own, outside] {
            let _ = fs::remove_dir_all(&folder.0);
        }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_file_far_larger_than_the_pin_is_refused_without_reading_it() {
        let folder = temp("large");
        folder.turn_on().unwrap();
        // sparse: 8 GiB on paper, nothing on disk
        fs::File::create(folder.library(&HELLO)).unwrap().set_len(8 << 30).unwrap();
        let started = std::time::Instant::now();
        assert_eq!(folder.verified(&HELLO), None);
        assert!(started.elapsed() < Duration::from_secs(2), "read before its size was checked");
        assert!(!folder.library(&HELLO).exists());
        folder.turn_off().unwrap();
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn turning_it_off_during_a_download_wins() {
        let folder = temp("race");
        folder.turn_on().unwrap();
        let mut inner = Inner::default();
        // the download started, then the user turned it off
        let started = inner.generation;
        switch_off(&mut inner, &folder).unwrap();
        install_if_current(&inner, started, &folder, &HELLO, &bz2::HELLO_BZ2, unpacked).unwrap();
        assert!(!folder.0.exists(), "a late download does not bring it back");
        let seen = status(&mut inner, &folder, Some(&HELLO), |_| unreachable!());
        assert_eq!((seen.on, seen.ready), (false, false));
        // a download that is still current installs
        folder.turn_on().unwrap();
        let now = inner.generation;
        install_if_current(&inner, now, &folder, &HELLO, &bz2::HELLO_BZ2, unpacked).unwrap();
        assert!(folder.verified(&HELLO).is_some());
        folder.turn_off().unwrap();
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn clear_app_data_turns_it_off_and_deletes_the_codec() {
        let folder = temp("clear");
        folder.turn_on().unwrap();
        folder.install(&HELLO, &bz2::HELLO_BZ2, unpacked).unwrap();
        let mut inner = Inner::default();
        assert!(status(&mut inner, &folder, Some(&HELLO), |_| Ok(ffi::fake::plain())).ready);
        start_session(&mut inner, &folder, &HELLO, settings(), |_| unreachable!(), Instant::now()).unwrap();
        // what Updates and storage › Clear app data runs (storage.rs)
        switch_off(&mut inner, &folder).unwrap();
        assert!(!folder.0.exists());
        assert!(inner.api.is_none() && inner.session.is_none());
        let seen = status(&mut inner, &folder, Some(&HELLO), |_| unreachable!());
        assert_eq!((seen.on, seen.ready), (false, false));
    }

    fn settings() -> Settings {
        Settings { width: 4, height: 2, fps: 30.0, bitrate: 2_000_000 }
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_second_export_is_refused_while_the_first_one_encodes() {
        let folder = temp("sessions");
        folder.turn_on().unwrap();
        folder.install(&HELLO, &bz2::HELLO_BZ2, unpacked).unwrap();
        let mut inner = Inner::default();
        let load = |_: &[u8]| Ok::<_, String>(ffi::fake::plain());
        let now = Instant::now();
        let first = start_session(&mut inner, &folder, &HELLO, settings(), load, now).unwrap();
        let busy = start_session(&mut inner, &folder, &HELLO, settings(), load, now + Duration::from_secs(5));
        assert_eq!(busy.unwrap_err(), BUSY);
        assert_eq!(inner.session.as_ref().map(|s| s.0), Some(first), "the first export keeps its encoder");
        // a session nobody has used for a while (its page went away) gives way
        let later = start_session(&mut inner, &folder, &HELLO, settings(), load, now + IDLE + Duration::from_secs(1));
        assert!(later.is_ok_and(|id| id != first));
        folder.turn_off().unwrap();
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_failed_download_is_remembered_and_not_retried_by_itself_after_a_restart() {
        let folder = temp("failed");
        folder.turn_on().unwrap();
        folder.fail("Cisco's download site could not be reached.");
        // the app starts again: nothing in memory, the reason on disk
        let mut inner = Inner::default();
        let seen = status(&mut inner, &folder, Some(&HELLO), |_| unreachable!());
        assert_eq!((seen.on, seen.ready), (true, false));
        assert_eq!(seen.error.as_deref(), Some("Cisco's download site could not be reached."));
        // Try again (the switch's own action) forgets it
        folder.turn_on().unwrap();
        let mut fresh = Inner::default();
        assert_eq!(status(&mut fresh, &folder, Some(&HELLO), |_| unreachable!()).error, None);
        folder.turn_off().unwrap();
    }
}
