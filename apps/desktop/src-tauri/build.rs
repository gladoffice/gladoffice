// SPDX-License-Identifier: Apache-2.0
/// The app's own commands. Listing them makes Tauri check each one against the
/// capabilities (capabilities/default.json): only the main window, with the app's own
/// content, may call them.
pub const COMMANDS: &[&str] = &[
    "get_launch_files",
    "pick_open_files",
    "pick_save_file",
    "pick_folder",
    "list_dir",
    "make_dir",
    "remove_path",
    "git_folders",
    "git_folder_enable",
    "git_folder_disable",
    "git_folder_of",
    "git_changes",
    "git_commit",
    "git_log",
    "git_read",
    "git_compare",
    "git_set_note",
    "close_guard_arm",
    "close_window_now",
    "read_file",
    "file_size",
    "read_file_range",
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
    "system_region",
    "agent_probe",
    "agent_start",
    "agent_send",
    "agent_stop",
    "agent_settings_get",
    "agent_settings_set",
    "font_file",
    "linux_distro",
    "openh264_status",
    "openh264_enable",
    "openh264_refresh",
    "openh264_disable",
    "openh264_start",
    "openh264_encode",
    "openh264_finish",
    "openh264_licence",
    "native_caps",
    "native_echo",
    "native_onnx_load",
    "native_onnx_run",
    "native_onnx_release",
    "native_sheets_call",
    "native_libreoffice_convert",
    "native_ocr_recognize",
    "native_ocr_release",
    "native_image_encode",
    "native_pdf_open",
    "native_pdf_render",
    "native_pdf_close",
    "native_trace_run",
    "native_mp3_encode",
];

/// The content origin's pages (docs/spec/architecture.md, Outside content), built by the web
/// build into dist-usercontent/, become part of the binary: `src/usercontent.rs` serves them
/// on the app's `gladoffice-content` scheme. Without that folder (a check without a web
/// build) the table is empty.
fn embed_usercontent() {
    use std::{env, fs, path::PathBuf};
    let manifest = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let dir = manifest.join("../../../dist-usercontent");
    println!("cargo:rerun-if-changed={}", dir.display());
    let mut files = Vec::new();
    if let Ok(entries) = fs::read_dir(&dir) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.ends_with(".html") {
                files.push(name);
            }
        }
    }
    files.sort();
    let mut code = String::from("pub static FILES: &[(&str, &[u8])] = &[\n");
    for name in &files {
        let path = fs::canonicalize(dir.join(name)).unwrap();
        code.push_str(&format!("    ({:?}, include_bytes!({:?})),\n", name, path));
    }
    code.push_str("];\n");
    let headers = dir.join("desktop-headers.json");
    if headers.exists() {
        let path = fs::canonicalize(headers).unwrap();
        code.push_str(&format!(
            "pub static HEADERS: &str = include_str!({:?});\n",
            path
        ));
    } else {
        code.push_str("pub static HEADERS: &str = \"{}\";\n");
    }
    let out = PathBuf::from(env::var("OUT_DIR").unwrap()).join("usercontent.rs");
    fs::write(out, code).unwrap();
}

fn main() {
    embed_usercontent();
    // the desktop bundles' ONNX Runtime, Tesseract and PDFium folders must exist for any build
    // and bundle (Windows reads its resources at build time); the release workflow fills them
    // (scripts/onnxruntime.mjs, scripts/tesseract.mjs, scripts/pdfium.mjs), other builds leave
    // them empty and the app then uses its web paths, or an installed Tesseract
    // (native-compute.md)
    let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    if matches!(os.as_str(), "windows" | "linux" | "macos") {
        std::fs::create_dir_all("target/onnxruntime").expect("the ONNX Runtime folder");
        std::fs::create_dir_all("target/tesseract").expect("the Tesseract folder");
        std::fs::create_dir_all("target/pdfium").expect("the PDFium folder");
    }
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("failed to run tauri-build");
}
