// SPDX-License-Identifier: Apache-2.0
//! Saving in the Android app through the system's document picker (docs/spec/mobile.md,
//! Saving). The app's Kotlin plugin `DocumentPlugin`
//! (gen/android/app/src/main/java/com/gladoffice/app/DocumentPlugin.kt) runs
//! ACTION_CREATE_DOCUMENT and opens a picked document for writing; Rust writes the bytes
//! through the file descriptor it hands over. iOS answers that it has no such picker; the
//! page does not call it there.
use serde::Serialize;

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
    file.write_all(bytes).map_err(write_failed)?;
    if file.metadata().map(|meta| meta.is_file()).unwrap_or(false) {
        file.sync_all().map_err(write_failed)?;
    }
    Ok(())
}

#[cfg(target_os = "android")]
pub use android::Documents;

#[cfg(target_os = "android")]
mod android {
    use serde::{Deserialize, Serialize};
    use tauri::plugin::{mobile::PluginInvokeError, PluginHandle};
    use tauri::Wry;

    use super::{refusal, write_descriptor, Picked};

    /// The Kotlin plugin.
    pub struct Documents(pub PluginHandle<Wry>);

    #[derive(Serialize)]
    struct CreateArgs<'a> {
        name: &'a str,
    }

    #[derive(Serialize)]
    struct OpenArgs<'a> {
        uri: &'a str,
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

    impl Documents {
        /// The picker's answer: none when the user closed it.
        pub async fn pick(&self, name: &str) -> Result<Option<Picked>, String> {
            let created: Created =
                self.0.run_mobile_plugin_async("create", CreateArgs { name }).await.map_err(refused)?;
            Ok(created.uri.map(|uri| Picked { name: created.name.unwrap_or_default(), uri }))
        }

        pub async fn write(&self, uri: &str, bytes: Vec<u8>) -> Result<(), String> {
            let opened: Opened = self.0.run_mobile_plugin_async("open", OpenArgs { uri }).await.map_err(refused)?;
            tauri::async_runtime::spawn_blocking(move || write_descriptor(opened.fd, &bytes))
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
        // what the plugin's mode "wt" opens: writing, truncated
        let file = std::fs::OpenOptions::new().write(true).truncate(true).open(&path).unwrap();
        write_descriptor(file.into_raw_fd(), b"new").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"new");
        let _ = std::fs::remove_file(&path);
        assert_eq!(write_descriptor(-1, b"x"), Err(FAILED.to_string()));
    }
}
