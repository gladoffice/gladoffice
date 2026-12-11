// SPDX-License-Identifier: Apache-2.0
/// The app's own commands. Listing them makes Tauri check each one against the capability
/// (capabilities/mobile.json): only the main window, with the app's own content, may call them.
pub const COMMANDS: &[&str] = &[
    "keychain_get",
    "keychain_set",
    "keychain_delete",
    "fetch_send",
    "fetch_read",
    "fetch_cancel",
    "pick_save_document",
    "write_document",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("failed to run tauri-build");
}
