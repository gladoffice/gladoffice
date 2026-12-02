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
use std::time::Duration;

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

/// The app's folder for the codec: the consent mark `on` and the pinned library.
#[derive(Clone)]
pub struct Folder(PathBuf);

impl Folder {
    fn mark(&self) -> PathBuf {
        self.0.join("on")
    }

    fn library(&self, pin: &Pin) -> PathBuf {
        self.0.join(pin.file)
    }

    pub fn is_on(&self) -> bool {
        self.mark().is_file()
    }

    pub fn turn_on(&self) -> Result<(), String> {
        fs::create_dir_all(&self.0).and_then(|_| fs::write(self.mark(), b"")).map_err(|e| e.to_string())
    }

    /// Deletes the folder: the mark and every library in it.
    pub fn turn_off(&self) -> Result<(), String> {
        match fs::remove_dir_all(&self.0) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        }
    }

    /// Installs a download: its hash, then the unpacked library's size and hash, must match
    /// the pin; any other library in the folder (an earlier version) is deleted.
    pub fn install(
        &self,
        pin: &Pin,
        packed: &[u8],
        unpack: impl FnOnce(&[u8], usize) -> Result<Vec<u8>, String>,
    ) -> Result<PathBuf, String> {
        if sha256::hex(packed) != pin.packed_sha256 {
            return Err("The download from Cisco does not match the pinned file.".into());
        }
        let library = unpack(packed, pin.size)?;
        if library.len() != pin.size || sha256::hex(&library) != pin.sha256 {
            return Err("The unpacked library does not match Cisco's published checksum.".into());
        }
        fs::create_dir_all(&self.0).map_err(|e| e.to_string())?;
        for entry in fs::read_dir(&self.0).map_err(|e| e.to_string())?.flatten() {
            if entry.file_name() != "on" {
                let _ = fs::remove_file(entry.path());
            }
        }
        let path = self.library(pin);
        let part = self.0.join(format!("{}.part", pin.file));
        fs::write(&part, &library).and_then(|_| fs::rename(&part, &path)).map_err(|e| e.to_string())?;
        Ok(path)
    }

    /// The pinned library on disk when its size and hash match; a file that does not is deleted.
    pub fn verified(&self, pin: &Pin) -> Option<PathBuf> {
        let path = self.library(pin);
        let bytes = fs::read(&path).ok()?;
        if bytes.len() == pin.size && sha256::hex(&bytes) == pin.sha256 {
            Some(path)
        } else {
            let _ = fs::remove_file(&path);
            None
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
    session: Option<(u32, H264)>,
    next: u32,
}

/// The app's state for the codec.
#[derive(Default)]
pub struct OpenH264(Arc<Mutex<Inner>>);

fn lock(inner: &Mutex<Inner>) -> MutexGuard<'_, Inner> {
    inner.lock().unwrap_or_else(|e| e.into_inner())
}

/// The status, loading the library when it is on, on disk and not loaded yet: a file that
/// fails the pin is deleted and never loaded (`load` is `Api::load` in the app).
fn status(inner: &mut Inner, folder: &Folder, pin: Option<&Pin>, load: impl Fn(&Path) -> Result<Api, String>) -> Status {
    let on = pin.is_some() && folder.is_on();
    let unloaded = inner.api.is_none() && inner.error.is_none();
    if let (true, true, Some(pin)) = (on, unloaded, pin) {
        if let Some(path) = folder.verified(pin) {
            match load(&path).and_then(|api| {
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

fn folder(app: &AppHandle) -> Result<Folder, String> {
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
    folder.turn_on()?;
    lock(&state.0).error = None;
    let installed = match folder.verified(pin) {
        Some(_) => Ok(()),
        None => match download(&url(pin)).await {
            Ok(bytes) => {
                let target = folder.clone();
                tauri::async_runtime::spawn_blocking(move || target.install(pin, &bytes, bz2::unpack).map(|_| ()))
                    .await
                    .map_err(|e| e.to_string())
                    .and_then(|done| done)
            }
            Err(e) => Err(e),
        },
    };
    let inner = state.0.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut inner = lock(&inner);
        if let Err(e) = installed {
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
    inner.session = None;
    inner.api = None;
    inner.error = None;
    folder.turn_off()?;
    Ok(status(&mut inner, &folder, this_pin(), Api::load))
}

/// Opens an encoder for an export and answers its session; an earlier session (a page that
/// went away) is ended first.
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
        let mut inner = lock(&inner);
        inner.session = None;
        let ready = status(&mut inner, &folder, Some(pin), Api::load);
        let api = inner.api.clone().ok_or_else(|| ready.error.unwrap_or_else(|| "OpenH264 is not ready.".into()))?;
        let encoder = H264::new(api, Settings { width, height, fps, bitrate })?;
        inner.next = inner.next.wrapping_add(1);
        let id = inner.next;
        inner.session = Some((id, encoder));
        Ok(id)
    })
    .await
    .map_err(|e| e.to_string())?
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
        Some((session, encoder)) if *session == id => encoder.encode(&frame, key, timestamp),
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
    if inner.session.as_ref().is_some_and(|(id, _)| *id == session) {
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
        file: "hello.so",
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
        assert_eq!(folder.verified(&HELLO), Some(path));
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
}
