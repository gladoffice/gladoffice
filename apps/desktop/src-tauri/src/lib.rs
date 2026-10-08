// SPDX-License-Identifier: Apache-2.0
// The desktop app hosts the same static build as gladoffice.org. Native code only
// reads and writes the files the user picked or opened from the system; every
// editor runs in the webview.
use std::sync::Mutex;

use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{Emitter, Manager, State};

/// Extensions the suite opens; matches the file associations in tauri.conf.json.
const OPENABLE: &[&str] = &[
    "docx", "xlsx", "pptx", "pdf", "oab", "md", "markdown", "txt", "html", "htm", "svg", "json",
    "csv",
];

/// Files handed to the app before the page was ready to receive them.
#[derive(Default)]
pub struct LaunchFiles(pub Mutex<Vec<String>>);

/// Keep only arguments that name existing files the suite can open.
pub fn openable_paths<I: IntoIterator<Item = String>>(args: I) -> Vec<String> {
    args.into_iter()
        .skip(1)
        .filter(|arg| !arg.starts_with('-'))
        .filter(|arg| {
            let path = std::path::Path::new(arg);
            let extension = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.to_ascii_lowercase())
                .unwrap_or_default();
            OPENABLE.contains(&extension.as_str()) && path.is_file()
        })
        .collect()
}

fn deliver(app: &tauri::AppHandle, files: Vec<String>) {
    if files.is_empty() {
        return;
    }
    // A running page gets the event; a page still starting drains the queue.
    app.state::<LaunchFiles>()
        .0
        .lock()
        .unwrap()
        .extend(files.iter().cloned());
    let _ = app.emit("open-files", files);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_focus();
    }
}

#[tauri::command]
fn get_launch_files(state: State<'_, LaunchFiles>) -> Vec<String> {
    std::mem::take(&mut *state.0.lock().unwrap())
}

#[tauri::command]
fn read_file(path: String) -> Result<Response, String> {
    std::fs::read(&path)
        .map(Response::new)
        .map_err(|error| format!("Cannot read {path}: {error}"))
}

/// The bytes are the request body; the percent-encoded path is a header.
#[tauri::command]
fn write_file(request: Request<'_>) -> Result<(), String> {
    let encoded = request
        .headers()
        .get("path")
        .and_then(|value| value.to_str().ok())
        .ok_or("The save request has no path.")?;
    let path = percent_decode(encoded)?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("The save request has no file contents.".into());
    };
    write_atomically(std::path::Path::new(&path), bytes)
}

/// Write a sibling file, then rename it over the original, so a failed save
/// never leaves a truncated document behind.
pub fn write_atomically(path: &std::path::Path, bytes: &[u8]) -> Result<(), String> {
    let mut temporary = path.as_os_str().to_owned();
    temporary.push(".gladoffice-tmp");
    let temporary = std::path::PathBuf::from(temporary);
    std::fs::write(&temporary, bytes)
        .map_err(|error| format!("Cannot write {}: {error}", temporary.display()))?;
    std::fs::rename(&temporary, path).map_err(|error| {
        let _ = std::fs::remove_file(&temporary);
        format!("Cannot replace {}: {error}", path.display())
    })
}

pub fn percent_decode(text: &str) -> Result<String, String> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[index + 1..index + 3]).map_err(|e| e.to_string())?;
            out.push(u8::from_str_radix(hex, 16).map_err(|e| e.to_string())?);
            index += 3;
        } else {
            out.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8(out).map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(LaunchFiles::default())
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            deliver(app, openable_paths(args));
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .invoke_handler(tauri::generate_handler![get_launch_files, read_file, write_file])
        .setup(|app| {
            let files = openable_paths(std::env::args());
            app.state::<LaunchFiles>().0.lock().unwrap().extend(files);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("GladOffice could not start")
        .run(|app, event| {
            // macOS hands double-clicked files over through this event, not argv.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = event {
                let files = urls
                    .into_iter()
                    .filter_map(|url| url.to_file_path().ok())
                    .map(|path| path.to_string_lossy().into_owned())
                    .collect();
                deliver(app, files);
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_only_existing_openable_files() {
        let dir = std::env::temp_dir();
        let docx = dir.join("gladoffice-launch-test.docx");
        std::fs::write(&docx, b"PK").unwrap();
        let args = vec![
            "gladoffice".to_string(),
            "--flag".to_string(),
            docx.to_string_lossy().into_owned(),
            dir.join("missing.pdf").to_string_lossy().into_owned(),
            "program.exe".to_string(),
        ];
        assert_eq!(openable_paths(args), vec![docx.to_string_lossy().into_owned()]);
        std::fs::remove_file(docx).unwrap();
    }

    #[test]
    fn decodes_percent_encoded_paths() {
        assert_eq!(percent_decode("C%3A%5CDocs%5C%E6%8A%A5%E5%91%8A.docx").unwrap(), "C:\\Docs\\报告.docx");
        assert_eq!(percent_decode("/home/a b.md").unwrap(), "/home/a b.md");
    }

    #[test]
    fn replaces_files_atomically() {
        let path = std::env::temp_dir().join("gladoffice-atomic-test.txt");
        std::fs::write(&path, b"old").unwrap();
        write_atomically(&path, b"new").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"new");
        std::fs::remove_file(path).unwrap();
    }
}
