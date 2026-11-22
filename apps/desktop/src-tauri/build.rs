// SPDX-License-Identifier: Apache-2.0
/// The app's own commands. Listing them makes Tauri check each one against the
/// capabilities (capabilities/default.json): only the main window, with the app's own
/// content, may call them.
pub const COMMANDS: &[&str] = &[
    "get_launch_files",
    "pick_open_files",
    "pick_save_file",
    "read_file",
    "write_file",
    "pick_save_document",
    "write_document",
    "bridge_receive",
    "bridge_send",
    "keychain_get",
    "keychain_set",
    "keychain_delete",
    "fetch_send",
    "fetch_read",
    "fetch_cancel",
    "updates_get",
    "updates_set_mode",
    "updates_check",
    "updates_install",
    "updates_open_download",
    "app_storage",
    "clear_web_cache",
    "clear_app_data",
    "agent_probe",
    "agent_start",
    "agent_send",
    "agent_stop",
    "agent_settings_get",
    "agent_settings_set",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("failed to run tauri-build");
}
