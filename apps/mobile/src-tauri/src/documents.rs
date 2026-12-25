// SPDX-License-Identifier: Apache-2.0
//! Saving in the Android app through the system's document picker (docs/spec/mobile.md,
//! Saving). The app's Kotlin plugin `DocumentPlugin`
//! (gen/android/app/src/main/java/com/gladoffice/app/DocumentPlugin.kt) runs
//! ACTION_CREATE_DOCUMENT and opens a picked document for writing; Rust writes the bytes
//! through the file descriptor it hands over. iOS answers that it has no such picker; the
//! page does not call it there.
use serde::Serialize;
#[cfg(unix)]
use std::path::Path;

/// What `pick_save_document` and `write_document` answer outside the Android app.
#[cfg(not(target_os = "android"))]
pub const NO_DOCUMENT_PICKER: &str = "Only the Android app saves through the system's document picker.";

const NOT_GRANTED: &str = "GladOffice can only save to documents you chose for it. Use Save As to choose one again.";
const FAILED: &str = "The document could not be saved. Use Save As to save it somewhere else.";
/// Its start is the code the page shows in the user's language (packages/platform/src/desktop.ts).
const FULL: &str = "disk-full: The document could not be saved, as the device is full.";

/// The plugin's refusals as fixed text: never the document's address or the system's words.
pub fn refusal(code: Option<&str>) -> String {
    match code {
        Some("not-granted") => NOT_GRANTED,
        _ => FAILED,
    }
    .into()
}

/// A document the user picked: its `content://` address and the name its provider gave it.
#[derive(Serialize, Debug, PartialEq)]
pub struct Picked {
    pub uri: String,
    pub name: String,
}

#[cfg(unix)]
fn write_failed(error: std::io::Error) -> String {
    use std::io::ErrorKind::{QuotaExceeded, StorageFull};
    if matches!(error.kind(), StorageFull | QuotaExceeded) {
        FULL.into()
    } else {
        refusal(None)
    }
}

/// Write the whole file through a descriptor opened for writing (and truncated), then
/// close it. A regular file is also synced; a provider's pipe cannot be.
#[cfg(unix)]
pub fn write_descriptor(fd: i32, bytes: &[u8]) -> Result<(), String> {
    use std::io::Write;
    use std::os::fd::FromRawFd;
    if fd < 0 {
        return Err(refusal(None));
    }
    // SAFETY: the plugin detached the descriptor from its ParcelFileDescriptor, so this
    // File is its only owner and closes it when dropped.
    let mut file = unsafe { std::fs::File::from_raw_fd(fd) };
    let regular = file.metadata().map(|meta| meta.is_file()).unwrap_or(false);
    if regular {
        // the plugin's mode "w", for a provider without "wt", leaves the old bytes
        file.set_len(0).map_err(write_failed)?;
    }
    file.write_all(bytes).map_err(write_failed)?;
    if regular {
        file.sync_all().map_err(write_failed)?;
    }
    Ok(())
}

/// Opens a document by its address, for reading (`false`) or emptied for writing (`true`).
#[cfg(unix)]
type Open<'a> = &'a dyn Fn(&str, bool) -> Result<i32, String>;

/// One at a time: finishing a cut save never writes over the save that follows it.
#[cfg(unix)]
static SAVING: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// How long a cut save waits for a document that cannot be opened (a card taken out).
#[cfg(unix)]
const KEPT_FOR: std::time::Duration = std::time::Duration::from_secs(30 * 24 * 60 * 60);

/// Save over a document that can only be rewritten in place (docs/spec/mobile.md, A save that
/// is cut): the bytes and, on a last line, the address are kept in `kept` until all is written.
#[cfg(unix)]
pub fn save(kept: &Path, uri: &str, mut bytes: Vec<u8>, open: Open) -> Result<(), String> {
    use std::hash::{DefaultHasher, Hash, Hasher};
    let _turn = SAVING.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    let mut name = DefaultHasher::new();
    uri.hash(&mut name);
    let copy = kept.join(format!("{:016x}", name.finish()));
    let length = bytes.len();
    bytes.push(b'\n');
    bytes.extend_from_slice(uri.as_bytes());
    std::fs::create_dir_all(kept).map_err(write_failed)?;
    gladoffice_desktop_core::write_atomically(&copy, &bytes)
        .map_err(|error| if error.starts_with("disk-full:") { FULL.into() } else { refusal(None) })?;
    let opened = open(uri, true);
    if let Ok(fd) = opened {
        // a write that fails has cut the document too: the copy stays for the next start
        write_descriptor(fd, &bytes[..length])?;
    }
    let _ = std::fs::remove_file(&copy);
    opened.map(|_| ())
}

/// At the start: finish the saves the last run was cut in.
#[cfg(unix)]
pub fn finish_saves(kept: &Path, open: Open) {
    for entry in std::fs::read_dir(kept).into_iter().flatten().flatten() {
        let _turn = SAVING.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        let copy = entry.path();
        let old = || entry.metadata().and_then(|meta| meta.modified()).is_ok_and(|at| at.elapsed().is_ok_and(|age| age > KEPT_FOR));
        if finish(&copy, open).is_ok() || old() {
            let _ = std::fs::remove_file(&copy);
        }
    }
}

/// Ok when nothing is left to do: the document is whole again, was changed since, or is no
/// longer the app's to write.
#[cfg(unix)]
fn finish(copy: &Path, open: Open) -> Result<(), String> {
    use std::io::Read;
    use std::os::fd::FromRawFd;
    let kept = std::fs::read(copy).map_err(write_failed)?;
    let Some(end) = kept.iter().rposition(|byte| *byte == b'\n') else { return Ok(()) };
    let (whole, Ok(uri)) = (&kept[..end], std::str::from_utf8(&kept[end + 1..])) else { return Ok(()) };
    let fd = match open(uri, false) {
        Err(error) if error == NOT_GRANTED => return Ok(()),
        opened => opened?,
    };
    let mut found = Vec::new();
    // SAFETY: as in write_descriptor
    unsafe { std::fs::File::from_raw_fd(fd) }.read_to_end(&mut found).map_err(write_failed)?;
    if cut(&found, whole) {
        write_descriptor(open(uri, true)?, whole)?;
    }
    Ok(())
}

/// Whether a document holds only the beginning of `whole`; a power cut can leave zeros where
/// bytes had not reached the storage yet. Anything else is another program's work, or whole.
#[cfg(unix)]
fn cut(found: &[u8], whole: &[u8]) -> bool {
    found != whole
        && found.len() <= whole.len()
        && found.iter().zip(whole).all(|(found, whole)| found == whole || *found == 0)
}

#[cfg(target_os = "android")]
pub use android::Documents;

#[cfg(target_os = "android")]
mod android {
    use serde::{Deserialize, Serialize};
    use tauri::plugin::{mobile::PluginInvokeError, PluginHandle};
    use tauri::Wry;

    use super::{finish_saves, refusal, save, Picked};

    /// The Kotlin plugin, and the folder of the saves under way.
    pub struct Documents(pub std::sync::Arc<PluginHandle<Wry>>, pub std::path::PathBuf);

    #[derive(Serialize)]
    struct CreateArgs<'a> {
        name: &'a str,
    }

    #[derive(Serialize)]
    struct OpenArgs<'a> {
        uri: &'a str,
        write: bool,
    }

    #[derive(Deserialize)]
    struct Created {
        #[serde(default)]
        uri: Option<String>,
        #[serde(default)]
        name: Option<String>,
    }

    #[derive(Deserialize)]
    struct Opened {
        fd: i32,
    }

    fn refused(error: PluginInvokeError) -> String {
        match error {
            PluginInvokeError::InvokeRejected(response) => refusal(response.code.as_deref()),
            _ => refusal(None),
        }
    }

    fn open(plugin: &PluginHandle<Wry>, uri: &str, write: bool) -> Result<i32, String> {
        let opened: Opened = plugin.run_mobile_plugin("open", OpenArgs { uri, write }).map_err(refused)?;
        Ok(opened.fd)
    }

    impl Documents {
        /// At the start, behind the page.
        pub fn finish_saves(&self) {
            let (plugin, kept) = (self.0.clone(), self.1.clone());
            tauri::async_runtime::spawn_blocking(move || finish_saves(&kept, &|uri, write| open(&plugin, uri, write)));
        }

        /// The picker's answer: none when the user closed it.
        pub async fn pick(&self, name: &str) -> Result<Option<Picked>, String> {
            let created: Created =
                self.0.run_mobile_plugin_async("create", CreateArgs { name }).await.map_err(refused)?;
            Ok(created.uri.map(|uri| Picked { name: created.name.unwrap_or_default(), uri }))
        }

        pub async fn write(&self, uri: &str, bytes: Vec<u8>) -> Result<(), String> {
            let (plugin, kept, uri) = (self.0.clone(), self.1.clone(), uri.to_owned());
            tauri::async_runtime::spawn_blocking(move || {
                save(&kept, &uri, bytes, &|uri, write| open(&plugin, uri, write))
            })
            .await
            .map_err(|_| refusal(None))?
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_document_plugin_refusals_read_as_fixed_text() {
        assert_eq!(refusal(Some("not-granted")), NOT_GRANTED);
        for code in [Some("unavailable"), Some("content://secret/document/1"), None] {
            assert_eq!(refusal(code), FAILED);
        }
    }

    /// A folder standing for the user's documents and the app's own, opened as the plugin does.
    #[cfg(unix)]
    struct Phone(std::path::PathBuf);
    #[cfg(unix)]
    impl Phone {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("gladoffice-phone-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
        fn kept(&self) -> std::path::PathBuf {
            self.0.join("saves")
        }
        fn waiting(&self) -> usize {
            std::fs::read_dir(self.kept()).map(|entries| entries.count()).unwrap_or(0)
        }
        fn uri(&self) -> String {
            self.0.join("report.docx").to_string_lossy().into_owned()
        }
        fn put(&self, bytes: &[u8]) {
            std::fs::write(self.uri(), bytes).unwrap();
        }
        fn document(&self) -> Vec<u8> {
            std::fs::read(self.uri()).unwrap()
        }
        /// A save that ends after the copy is kept and `left` is what the document holds.
        fn cut_save(&self, new: &[u8], left: &[u8]) {
            use std::os::fd::IntoRawFd;
            self.put(left);
            let read_only = |uri: &str, _| Ok(std::fs::File::open(uri).unwrap().into_raw_fd());
            save(&self.kept(), &self.uri(), new.to_vec(), &read_only).unwrap_err();
            assert_eq!(self.waiting(), 1);
        }
    }
    #[cfg(unix)]
    impl Drop for Phone {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[cfg(unix)]
    fn open_file(uri: &str, write: bool) -> Result<i32, String> {
        use std::os::fd::IntoRawFd;
        let file = std::fs::OpenOptions::new().read(!write).write(write).truncate(write).open(uri);
        file.map(IntoRawFd::into_raw_fd).map_err(|_| refusal(None))
    }

    /// The app killed in the middle of a save: this test runs itself again as the app, which
    /// the system ends at the 4,096th byte of the document (prlimit, set as it is opened).
    #[cfg(target_os = "linux")]
    #[test]
    fn a_save_killed_in_the_middle_is_finished_at_the_next_start() {
        const FOLDER: &str = "GLADOFFICE_TEST_KILLED_SAVE";
        let new = vec![b'n'; 100_000];
        if let Some(folder) = std::env::var_os(FOLDER) {
            let phone = std::mem::ManuallyDrop::new(Phone(folder.into()));
            let _ = save(&phone.kept(), &phone.uri(), new, &|uri, write| {
                let pid = std::process::id().to_string();
                let limit = ["--pid", &pid, "--fsize=4096", "--core=0"];
                assert!(std::process::Command::new("prlimit").args(limit).status().unwrap().success());
                open_file(uri, write)
            });
            return;
        }
        let phone = Phone::new("killed");
        phone.put(b"the earlier version");
        let ended = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "documents::tests::a_save_killed_in_the_middle_is_finished_at_the_next_start"])
            .env(FOLDER, &phone.0)
            .output()
            .unwrap();
        const SIGXFSZ: i32 = 25;
        assert_eq!(std::os::unix::process::ExitStatusExt::signal(&ended.status), Some(SIGXFSZ));
        assert_eq!(phone.document(), new[..4096]);
        finish_saves(&phone.kept(), &open_file);
        assert_eq!(phone.document(), new);
        assert_eq!(phone.waiting(), 0);
    }

    #[cfg(unix)]
    #[test]
    fn only_a_document_the_save_left_cut_is_finished() {
        let phone = Phone::new("cut");
        for (left, then) in [
            (&b""[..], &b"new bytes"[..]),
            (b"new b", b"new bytes"),
            (b"new\0\0\0\0", b"new bytes"),
            (b"new bytes", b"new bytes"),
            (b"the earlier version", b"the earlier version"),
            (b"theirs", b"theirs"),
        ] {
            phone.cut_save(b"new bytes", left);
            finish_saves(&phone.kept(), &open_file);
            assert_eq!(phone.document(), then);
            assert_eq!(phone.waiting(), 0);
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_cut_save_waits_for_a_document_that_is_away_and_is_dropped_for_one_no_longer_granted() {
        let phone = Phone::new("away");
        phone.cut_save(b"new bytes", b"new");
        std::fs::remove_file(phone.uri()).unwrap();
        finish_saves(&phone.kept(), &open_file);
        assert!(!Path::new(&phone.uri()).exists());
        assert_eq!(phone.waiting(), 1);
        let copy = std::fs::read_dir(phone.kept()).unwrap().next().unwrap().unwrap().path();
        let long_ago = std::time::SystemTime::now() - KEPT_FOR * 2;
        std::fs::File::options().write(true).open(copy).unwrap().set_modified(long_ago).unwrap();
        finish_saves(&phone.kept(), &open_file);
        assert_eq!(phone.waiting(), 0);
        phone.cut_save(b"new bytes", b"new");
        finish_saves(&phone.kept(), &|_, _| Err(NOT_GRANTED.into()));
        assert_eq!((phone.document(), phone.waiting()), (b"new".to_vec(), 0));
    }

    #[cfg(unix)]
    #[test]
    fn a_save_that_cannot_be_kept_first_leaves_the_document_as_it_was() {
        let phone = Phone::new("kept");
        phone.put(b"the earlier version");
        std::fs::write(phone.kept(), b"no folder can be here").unwrap();
        assert!(save(&phone.kept(), &phone.uri(), b"new".to_vec(), &open_file).is_err());
        assert_eq!(phone.document(), b"the earlier version");
        std::fs::remove_file(phone.kept()).unwrap();
        save(&phone.kept(), &phone.uri(), b"new".to_vec(), &open_file).unwrap();
        assert_eq!((phone.document(), phone.waiting()), (b"new".to_vec(), 0));
        // a refused document was not touched: nothing to finish
        assert!(save(&phone.kept(), &phone.uri(), b"x".to_vec(), &|_, _| Err(NOT_GRANTED.into())).is_err());
        assert_eq!(phone.waiting(), 0);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_full_device_refuses_the_save_with_its_own_code() {
        use std::os::fd::IntoRawFd;
        let full = std::fs::OpenOptions::new().write(true).open("/dev/full").unwrap();
        assert_eq!(write_descriptor(full.into_raw_fd(), b"new"), Err(FULL.to_string()));
    }

    #[cfg(unix)]
    #[test]
    fn a_picked_document_is_written_whole_through_its_descriptor() {
        use std::os::fd::IntoRawFd;
        let path = std::env::temp_dir().join(format!("gladoffice-document-{}", std::process::id()));
        std::fs::write(&path, b"a longer earlier version").unwrap();
        // what the plugin's mode "w" opens where a provider has no "wt": the old bytes still there
        let file = std::fs::OpenOptions::new().write(true).open(&path).unwrap();
        write_descriptor(file.into_raw_fd(), b"new").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"new");
        let _ = std::fs::remove_file(&path);
        assert_eq!(write_descriptor(-1, b"x"), Err(FAILED.to_string()));
    }
}
