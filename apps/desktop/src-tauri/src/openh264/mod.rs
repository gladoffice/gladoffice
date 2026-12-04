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
/// The folder and its files are never links: a link is refused, never followed.
#[derive(Clone)]
// elsewhere nothing is kept, so the path is never read there
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub struct Folder(PathBuf);

/// A file of the codec's own (its mark, its failure note, a library, or one of these being
/// written as `<name>~<n>.part`, or `<name>.part` by an earlier version): the only names the
/// app ever creates or deletes in the folder.
#[cfg(target_os = "linux")]
fn own_file(name: &str) -> bool {
    let name = match name.strip_suffix(".part") {
        Some(part) => part.rsplit_once('~').map_or(part, |(base, _)| base),
        None => name,
    };
    name == "on" || name == "failed" || (name.starts_with("libopenh264-") && name.ends_with(".so"))
}

/// The codec folder through one directory handle (Linux, where the codec is offered): it is
/// opened once with `O_DIRECTORY | O_NOFOLLOW`, and every file is created, read and deleted
/// relative to that handle (`openat`, `fstatat`, `renameat`, `unlinkat`), never through a
/// link. A file counts only when it is a regular file with one name (not a link, not a hard
/// link to someone's document, not a pipe); a file is written as a new `<name>.part`
/// (`O_EXCL`) and renamed over the old one, so an existing file is never opened for writing.
#[cfg(target_os = "linux")]
mod at {
    use std::ffi::CString;
    use std::fs::File;
    use std::io::{self, Read, Write};
    use std::os::fd::{AsRawFd, FromRawFd, OwnedFd};
    use std::os::unix::ffi::OsStrExt;
    use std::os::unix::fs::MetadataExt;
    use std::path::Path;

    pub struct Dir(OwnedFd);

    fn name(name: &str) -> io::Result<CString> {
        if name.is_empty() || name.contains('/') {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        CString::new(name).map_err(|_| io::ErrorKind::InvalidInput.into())
    }

    fn check(result: libc::c_int) -> io::Result<libc::c_int> {
        if result < 0 {
            Err(io::Error::last_os_error())
        } else {
            Ok(result)
        }
    }

    impl Dir {
        /// The folder at `path`, never through a link; `create` makes it first when missing.
        pub fn open(path: &Path, create: bool) -> io::Result<Dir> {
            let c = CString::new(path.as_os_str().as_bytes()).map_err(|_| io::Error::from(io::ErrorKind::InvalidInput))?;
            if create {
                if let Some(parent) = path.parent() {
                    std::fs::create_dir_all(parent)?;
                }
                // SAFETY: a NUL-terminated path
                if unsafe { libc::mkdir(c.as_ptr(), 0o700) } != 0 {
                    let error = io::Error::last_os_error();
                    if error.kind() != io::ErrorKind::AlreadyExists {
                        return Err(error);
                    }
                }
            }
            // SAFETY: a NUL-terminated path; the descriptor is owned from here on
            let fd = check(unsafe {
                libc::open(c.as_ptr(), libc::O_RDONLY | libc::O_DIRECTORY | libc::O_NOFOLLOW | libc::O_CLOEXEC)
            })?;
            Ok(Dir(unsafe { OwnedFd::from_raw_fd(fd) }))
        }

        /// The size of `file` when it is a regular file with one name, looked at without following a link.
        pub fn own(&self, file: &str) -> Option<u64> {
            let c = name(file).ok()?;
            // SAFETY: plain data, filled by fstatat
            let mut st: libc::stat = unsafe { std::mem::zeroed() };
            check(unsafe { libc::fstatat(self.0.as_raw_fd(), c.as_ptr(), &mut st, libc::AT_SYMLINK_NOFOLLOW) }).ok()?;
            (st.st_mode & libc::S_IFMT == libc::S_IFREG && st.st_nlink == 1).then_some(st.st_size as u64)
        }

        /// `file`'s bytes when it is one of its own (above) and at most `max` long; a pipe or
        /// a larger file is never read.
        pub fn read(&self, file: &str, max: usize) -> Option<Vec<u8>> {
            if self.own(file)? > max as u64 {
                return None;
            }
            let c = name(file).ok()?;
            // SAFETY: a NUL-terminated name; non-blocking, so a pipe swapped in cannot hang
            let fd = check(unsafe {
                libc::openat(self.0.as_raw_fd(), c.as_ptr(), libc::O_RDONLY | libc::O_NOFOLLOW | libc::O_NONBLOCK | libc::O_CLOEXEC)
            })
            .ok()?;
            let opened = unsafe { File::from_raw_fd(fd) };
            let meta = opened.metadata().ok()?;
            if !meta.is_file() || meta.nlink() != 1 || meta.len() > max as u64 {
                return None;
            }
            let mut bytes = Vec::with_capacity(meta.len() as usize);
            opened.take(max as u64 + 1).read_to_end(&mut bytes).ok()?;
            (bytes.len() <= max).then_some(bytes)
        }

        /// Writes `file` anew: a fresh, uniquely named `<file>~<n>.part` (`O_EXCL`, never an
        /// existing file, so nothing of that name can be in the way), then a rename over
        /// `file`; whatever fails, the partial file goes.
        pub fn write(&self, file: &str, bytes: &[u8]) -> io::Result<()> {
            static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
            let c_file = name(file)?;
            let flags = libc::O_WRONLY | libc::O_CREAT | libc::O_EXCL | libc::O_NOFOLLOW | libc::O_CLOEXEC;
            let (part, fd) = loop {
                let n = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                let part = format!("{file}~{}-{n}.part", std::process::id());
                let c_part = name(&part)?;
                // SAFETY: a NUL-terminated name and the mode the variadic call takes
                match check(unsafe { libc::openat(self.0.as_raw_fd(), c_part.as_ptr(), flags, 0o600 as libc::c_uint) }) {
                    Ok(fd) => break (part, fd),
                    Err(e) if e.kind() == io::ErrorKind::AlreadyExists => continue,
                    Err(e) => return Err(e),
                }
            };
            let c_part = name(&part)?;
            let mut opened = unsafe { File::from_raw_fd(fd) };
            if let Err(e) = opened.write_all(bytes) {
                // a full disk: the partial file goes, so the space comes back
                drop(opened);
                let _ = self.remove(&part);
                return Err(e);
            }
            drop(opened);
            let dir = self.0.as_raw_fd();
            // SAFETY: two NUL-terminated names in this folder
            let renamed = check(unsafe { libc::renameat(dir, c_part.as_ptr(), dir, c_file.as_ptr()) });
            if renamed.is_err() {
                let _ = self.remove(&part);
            }
            renamed.map(|_| ())
        }

        /// Whether `file` here is a folder (looked at without following a link).
        pub fn is_dir(&self, file: &str) -> bool {
            let Ok(c) = name(file) else { return false };
            // SAFETY: plain data, filled by fstatat
            let mut st: libc::stat = unsafe { std::mem::zeroed() };
            check(unsafe { libc::fstatat(self.0.as_raw_fd(), c.as_ptr(), &mut st, libc::AT_SYMLINK_NOFOLLOW) }).is_ok()
                && st.st_mode & libc::S_IFMT == libc::S_IFDIR
        }

        /// Deletes the name `file` in this folder (the name only: a link is not followed); a missing one is fine.
        pub fn remove(&self, file: &str) -> io::Result<()> {
            let c = name(file)?;
            // SAFETY: a NUL-terminated name
            match check(unsafe { libc::unlinkat(self.0.as_raw_fd(), c.as_ptr(), 0) }) {
                Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
                _ => Ok(()),
            }
        }

        /// The names in this very folder (the handle's, wherever its path now points).
        pub fn names(&self) -> io::Result<Vec<String>> {
            let listed = std::fs::read_dir(format!("/proc/self/fd/{}", self.0.as_raw_fd()))?;
            Ok(listed.flatten().filter_map(|entry| entry.file_name().to_str().map(str::to_string)).collect())
        }
    }
}

impl Folder {
    #[cfg(all(test, target_os = "linux"))]
    fn mark(&self) -> PathBuf {
        self.0.join("on")
    }

    #[cfg(all(test, target_os = "linux"))]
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

#[cfg(target_os = "linux")]
impl Folder {
    fn dir(&self) -> Option<at::Dir> {
        at::Dir::open(&self.0, false).ok()
    }

    pub fn is_on(&self) -> bool {
        self.dir().is_some_and(|dir| dir.own("on").is_some())
    }

    /// The consent mark; also "Try again", so an earlier failure is forgotten.
    pub fn turn_on(&self) -> Result<(), String> {
        let dir = at::Dir::open(&self.0, true).map_err(|_| NOT_PLAIN.to_string())?;
        dir.remove("failed").and_then(|_| dir.write("on", b"")).map_err(|e| e.to_string())
    }

    /// Remembers why the download or load failed, until the user tries again or turns it off.
    /// When the note cannot be written (a full disk), the reason stays in memory only: this
    /// run still treats it as failed and retries nothing by itself.
    pub fn fail(&self, reason: &str) {
        if let Some(dir) = self.dir() {
            let _ = dir.write("failed", reason.as_bytes());
        }
    }


    fn failure(&self) -> Option<String> {
        String::from_utf8(self.dir()?.read("failed", 1024)?).ok()
    }

    /// Deletes the codec's own files and then the folder. A link in the folder's place is
    /// removed itself, never followed; files of anyone else are left; a file of its own that
    /// cannot be deleted is an error (Clear app data says so).
    pub fn turn_off(&self) -> Result<(), String> {
        match fs::symlink_metadata(&self.0) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(e) => return Err(e.to_string()),
            Ok(meta) if !meta.is_dir() => return fs::remove_file(&self.0).map_err(|e| e.to_string()),
            Ok(_) => {}
        }
        let dir = at::Dir::open(&self.0, false).map_err(|e| e.to_string())?;
        let mut failed = None;
        // the consent first, so nothing can count as on once any of this has run
        let mut names = dir.names().map_err(|e| e.to_string())?;
        names.sort_by_key(|name| name != "on");
        for name in names.into_iter().filter(|name| own_file(name)) {
            // a name of ours on a folder was never the app's (it makes no folders): left, and said
            let result = if dir.is_dir(&name) {
                Err(format!("{name} is a folder, not the codec's, and was left"))
            } else {
                dir.remove(&name).map_err(|e| format!("{name} could not be deleted: {e}"))
            };
            if let Err(e) = result {
                failed.get_or_insert(e);
            }
        }
        if let Some(e) = failed {
            return Err(e);
        }
        match fs::remove_dir(&self.0) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound && e.kind() != std::io::ErrorKind::DirectoryNotEmpty => {
                Err(e.to_string())
            }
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
        let dir = at::Dir::open(&self.0, true).map_err(|_| NOT_PLAIN.to_string())?;
        Self::write_library(&dir, pin, &library)?;
        Ok(self.library(pin))
    }

    /// Installs a download only into a folder that holds the user's consent, checked and
    /// written through one handle (a folder put in its place meanwhile gets nothing);
    /// `false` when there is no consent there.
    pub fn install_with_consent(
        &self,
        pin: &Pin,
        packed: &[u8],
        unpack: impl FnOnce(&[u8], usize) -> Result<Vec<u8>, String>,
    ) -> Result<bool, String> {
        let library = Self::checked(pin, packed, unpack)?;
        let Some(dir) = self.dir() else { return Ok(false) };
        if dir.own("on").is_none() {
            return Ok(false);
        }
        Self::write_library(&dir, pin, &library)?;
        // a success forgets any failure, through the same handle
        let _ = dir.remove("failed");
        Ok(true)
    }

    /// Whether the consent is there, and if so the failure note goes (through one handle):
    /// the pinned file was already in place.
    fn installed_with_consent(&self) -> bool {
        let Some(dir) = self.dir() else { return false };
        if dir.own("on").is_none() {
            return false;
        }
        let _ = dir.remove("failed");
        true
    }

    /// Writes the library; an earlier version's file goes (a folder of that name is left).
    fn write_library(dir: &at::Dir, pin: &Pin, library: &[u8]) -> Result<(), String> {
        for name in dir.names().map_err(|e| e.to_string())? {
            if own_file(&name) && name.starts_with("libopenh264-") && name != pin.file && !dir.is_dir(&name) {
                dir.remove(&name).map_err(|e| e.to_string())?;
            }
        }
        dir.write(pin.file, library).map_err(|e| e.to_string())
    }

    /// The pinned library's bytes when the file is its own (a regular file with one name),
    /// of the pinned size and hash; a larger file or a pipe is never read, and a file that
    /// fails is deleted.
    pub fn verified(&self, pin: &Pin) -> Option<Vec<u8>> {
        let dir = self.dir()?;
        match dir.read(pin.file, pin.size) {
            Some(bytes) if bytes.len() == pin.size && sha256::hex(&bytes) == pin.sha256 => Some(bytes),
            _ => {
                let _ = dir.remove(pin.file);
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

#[cfg(target_os = "linux")]
const NOT_PLAIN: &str = "The OpenH264 folder is not a plain folder.";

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
        // the consent is checked in the very folder it writes to
        Ok(Some(bytes)) => folder.install_with_consent(pin, &bytes, unpack),
        Ok(None) => Ok(folder.installed_with_consent()),
        Err(e) => Err(e),
    };
    match result {
        // the failure note went with the install, in the same folder handle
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
        // the mark is a link to another file: not consent, and never written through (a new
        // mark replaces the link itself)
        let folder = temp("marklink");
        fs::create_dir_all(&folder.0).unwrap();
        symlink(outside.0.join("notes.txt"), folder.mark()).unwrap();
        assert!(!folder.is_on());
        folder.turn_on().unwrap();
        assert!(folder.is_on());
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
        finish_download(&mut inner, started, &folder, &HELLO, Ok(Some(bz2::HELLO_BZ2.to_vec())), unpacked);
        assert!(!folder.0.exists(), "a late download does not bring it back");
        let seen = status(&mut inner, &folder, Some(&HELLO), |_| unreachable!());
        assert_eq!((seen.on, seen.ready), (false, false));
        // a download that is still current installs
        folder.turn_on().unwrap();
        let now = inner.generation;
        finish_download(&mut inner, now, &folder, &HELLO, Ok(Some(bz2::HELLO_BZ2.to_vec())), unpacked);
        assert!(folder.verified(&HELLO).is_some());
        folder.turn_off().unwrap();
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn an_older_failure_never_overrides_a_newer_success() {
        let folder = temp("order");
        folder.turn_on().unwrap();
        let mut inner = Inner::default();
        let started = inner.generation;
        // two downloads at once (Settings and an export): the second one succeeds first
        finish_download(&mut inner, started, &folder, &HELLO, Ok(Some(bz2::HELLO_BZ2.to_vec())), unpacked);
        finish_download(&mut inner, started, &folder, &HELLO, Err("offline".into()), unpacked);
        let seen = status(&mut inner, &folder, Some(&HELLO), |_| Ok(ffi::fake::plain()));
        assert_eq!((seen.ready, seen.error), (true, None));
        assert_eq!(folder.failure(), None);
        // a failure, then a success: the success wins and forgets the failure
        let other = temp("order2");
        other.turn_on().unwrap();
        let mut fresh = Inner::default();
        finish_download(&mut fresh, 0, &other, &HELLO, Err("offline".into()), unpacked);
        assert_eq!(other.failure().as_deref(), Some("offline"));
        finish_download(&mut fresh, 0, &other, &HELLO, Ok(Some(bz2::HELLO_BZ2.to_vec())), unpacked);
        assert_eq!((fresh.error.clone(), other.failure()), (None, None));
        folder.turn_off().unwrap();
        other.turn_off().unwrap();
    }

    #[test]
    fn an_empty_answer_from_cisco_is_a_failure() {
        assert!(answered(Vec::new()).is_err());
        assert_eq!(answered(vec![1, 2]).unwrap(), [1, 2]);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn the_exports_refresh_never_gives_consent() {
        let folder = temp("refresh");
        let inner = Inner::default();
        // off (or just cleared): nothing to refresh, and the mark is not made
        assert_eq!(refresh_from(&inner, &folder), None);
        assert!(!folder.0.exists());
        // on, the file missing (an update pinned a new one): it may download
        folder.turn_on().unwrap();
        assert_eq!(refresh_from(&inner, &folder), Some(inner.generation));
        // a failure stands until the user tries again
        folder.fail("offline");
        assert_eq!(refresh_from(&Inner::default(), &folder), None);
        folder.turn_off().unwrap();
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_hard_linked_mark_is_not_consent_and_its_target_is_never_written() {
        let outside = temp("hard-outside");
        fs::create_dir_all(&outside.0).unwrap();
        let document = outside.0.join("letter.txt");
        fs::write(&document, b"keep").unwrap();
        let folder = temp("hard");
        fs::create_dir_all(&folder.0).unwrap();
        fs::hard_link(&document, folder.mark()).unwrap();
        assert!(!folder.is_on(), "a file with another name elsewhere is not the app's mark");
        folder.turn_on().unwrap();
        assert!(folder.is_on());
        assert_eq!(fs::read(&document).unwrap(), b"keep");
        folder.turn_off().unwrap();
        assert_eq!(fs::read(&document).unwrap(), b"keep");
        let _ = fs::remove_dir_all(&outside.0);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn turning_off_through_a_linked_folder_deletes_nothing_it_points_to() {
        use std::os::unix::fs::symlink;
        let outside = temp("swap-outside");
        fs::create_dir_all(&outside.0).unwrap();
        for name in ["on", "failed", HELLO.file] {
            fs::write(outside.0.join(name), b"keep").unwrap();
        }
        let folder = temp("swap");
        symlink(&outside.0, &folder.0).unwrap();
        folder.turn_off().unwrap();
        assert!(fs::symlink_metadata(&folder.0).is_err(), "the link itself is gone");
        for name in ["on", "failed", HELLO.file] {
            assert_eq!(fs::read(outside.0.join(name)).unwrap(), b"keep", "{name}");
        }
        let _ = fs::remove_dir_all(&outside.0);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_named_pipe_in_place_of_the_library_does_not_hang() {
        let folder = temp("fifo");
        folder.turn_on().unwrap();
        let path = std::ffi::CString::new(folder.library(&HELLO).to_str().unwrap()).unwrap();
        assert_eq!(unsafe { libc::mkfifo(path.as_ptr(), 0o600) }, 0);
        let (send, answer) = std::sync::mpsc::channel();
        let checking = folder.clone();
        std::thread::spawn(move || send.send(checking.verified(&HELLO)).unwrap());
        assert_eq!(answer.recv_timeout(Duration::from_secs(5)).expect("it hung on the pipe"), None);
        assert!(fs::symlink_metadata(folder.library(&HELLO)).is_err(), "the pipe is removed");
        folder.turn_off().unwrap();
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn the_status_read_changes_nothing() {
        let folder = temp("peek");
        folder.turn_on().unwrap();
        fs::write(folder.library(&HELLO), b"hello openh265\n").unwrap();
        let mut inner = Inner::default();
        let seen = peek(&inner, &folder, Some(&HELLO));
        assert_eq!((seen.on, seen.ready, seen.error), (true, false, None));
        // nothing deleted, nothing loaded, no note written
        assert_eq!(fs::read(folder.library(&HELLO)).unwrap(), b"hello openh265\n");
        assert!(inner.api.is_none() && inner.error.is_none());
        assert_eq!(folder.failure(), None);
        // a failure on disk or in memory is shown as it is
        folder.fail("offline");
        assert_eq!(peek(&inner, &folder, Some(&HELLO)).error.as_deref(), Some("offline"));
        inner.error = Some("no memfd".into());
        assert_eq!(peek(&inner, &folder, Some(&HELLO)).error.as_deref(), Some("no memfd"));
        folder.turn_off().unwrap();
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn an_install_writes_only_where_the_consent_is() {
        let folder = temp("noconsent");
        fs::create_dir_all(&folder.0).unwrap();
        // a folder without the mark (restored or replaced since the download started)
        let mut inner = Inner::default();
        finish_download(&mut inner, 0, &folder, &HELLO, Ok(Some(bz2::HELLO_BZ2.to_vec())), unpacked);
        assert!(fs::symlink_metadata(folder.library(&HELLO)).is_err());
        assert_eq!(inner.error, None);
        let _ = fs::remove_dir_all(&folder.0);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_folder_with_a_codec_name_is_left_and_reported_but_never_blocks_an_install() {
        let folder = temp("subdir");
        folder.turn_on().unwrap();
        fs::create_dir(folder.0.join("libopenh264-old.so")).unwrap();
        folder.install(&HELLO, &bz2::HELLO_BZ2, unpacked).unwrap();
        assert!(folder.verified(&HELLO).is_some());
        // turning off deletes the consent and the library, leaves the folder, and says so
        let error = folder.turn_off().unwrap_err();
        assert!(error.contains("libopenh264-old.so"), "{error}");
        assert!(!folder.is_on());
        assert!(fs::symlink_metadata(folder.library(&HELLO)).is_err());
        assert!(folder.0.join("libopenh264-old.so").is_dir());
        let _ = fs::remove_dir_all(&folder.0);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_folder_named_like_the_file_being_written_never_blocks_an_install() {
        let folder = temp("partdir");
        folder.turn_on().unwrap();
        fs::create_dir(folder.0.join(format!("{}.part", HELLO.file))).unwrap();
        let mut inner = Inner::default();
        finish_download(&mut inner, 0, &folder, &HELLO, Ok(Some(bz2::HELLO_BZ2.to_vec())), unpacked);
        assert_eq!(inner.error, None);
        assert!(folder.verified(&HELLO).is_some());
        let _ = fs::remove_dir_all(&folder.0);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_failed_rename_leaves_no_partial_file() {
        let folder = temp("renamefail");
        folder.turn_on().unwrap();
        // the library's own name taken by a folder: the rename fails
        fs::create_dir(folder.library(&HELLO)).unwrap();
        let mut inner = Inner::default();
        finish_download(&mut inner, 0, &folder, &HELLO, Ok(Some(bz2::HELLO_BZ2.to_vec())), unpacked);
        assert!(inner.error.is_some());
        let left: Vec<String> = fs::read_dir(&folder.0)
            .unwrap()
            .flatten()
            .filter_map(|entry| entry.file_name().into_string().ok())
            .filter(|name| name.ends_with(".part"))
            .collect();
        assert_eq!(left, Vec::<String>::new());
        let _ = fs::remove_dir_all(&folder.0);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_failure_the_note_cannot_keep_still_stops_automatic_retries_in_this_run() {
        use std::os::unix::fs::PermissionsExt;
        if unsafe { libc::geteuid() } == 0 {
            return;
        }
        let folder = temp("nonote");
        folder.turn_on().unwrap();
        // a full disk, as far as the note goes: nothing can be written in the folder
        fs::set_permissions(&folder.0, fs::Permissions::from_mode(0o500)).unwrap();
        let mut inner = Inner::default();
        finish_download(&mut inner, 0, &folder, &HELLO, Err("offline".into()), unpacked);
        let note = folder.failure();
        let refresh = refresh_from(&inner, &folder);
        let seen = peek(&inner, &folder, Some(&HELLO));
        fs::set_permissions(&folder.0, fs::Permissions::from_mode(0o700)).unwrap();
        assert_eq!(note, None, "the note could not be written");
        assert_eq!(refresh, None, "so the failure in memory keeps the export's refresh away");
        assert_eq!(seen.error.as_deref(), Some("offline"));
        folder.turn_off().unwrap();
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn clear_app_data_reports_files_it_could_not_delete() {
        use std::os::unix::fs::PermissionsExt;
        // root may delete in a read-only folder: nothing to show there
        if unsafe { libc::geteuid() } == 0 {
            return;
        }
        let folder = temp("stuck");
        folder.turn_on().unwrap();
        fs::set_permissions(&folder.0, fs::Permissions::from_mode(0o500)).unwrap();
        let mut inner = Inner::default();
        let result = switch_off(&mut inner, &folder);
        fs::set_permissions(&folder.0, fs::Permissions::from_mode(0o700)).unwrap();
        assert!(result.is_err(), "the consent could not be deleted, and that is said");
        folder.turn_off().unwrap();
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_library_that_fails_to_load_is_remembered_across_a_restart() {
        let folder = temp("load");
        folder.turn_on().unwrap();
        folder.install(&HELLO, &bz2::HELLO_BZ2, unpacked).unwrap();
        let seen = status(&mut Inner::default(), &folder, Some(&HELLO), |_| Err("no memfd".into()));
        assert_eq!(seen.error.as_deref(), Some("no memfd"));
        // the app starts again: the reason stands and nothing is loaded by itself
        let again = status(&mut Inner::default(), &folder, Some(&HELLO), |_| unreachable!());
        assert_eq!((again.ready, again.error.as_deref()), (false, Some("no memfd")));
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
