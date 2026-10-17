// SPDX-License-Identifier: Apache-2.0
// The desktop app hosts the same static build as gladoffice.com. Native code only
// reads and writes the files the user picked or opened from the system, serves the
// bridge endpoint for outside AI clients, keeps remembered AI settings in the system
// keychain and sends the in-app AI's requests; every editor runs in the webview.
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::Deserialize;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::{DialogExt, FilePath};

mod atomic_save;
pub use atomic_save::write_atomically;

mod launch_files;
pub use launch_files::{openable_files, openable_paths, LaunchQueue};

mod granted_paths;
pub use granted_paths::GrantedPaths;

mod bridge;
mod bridge_server;
mod fetch;
mod keychain;
use fetch::{Fetches, Head};
use bridge_server::Bridge;

/// Files handed to the app before the page was ready to receive them.
#[derive(Default)]
pub struct LaunchFiles(pub Mutex<LaunchQueue>);

/// The only paths `read_file` and `write_file` may touch, saved across restarts.
#[derive(Default)]
pub struct Grants {
    paths: Mutex<GrantedPaths>,
    file: Mutex<Option<PathBuf>>,
}

impl Grants {
    /// Adopt the list saved by an earlier run, keeping anything granted meanwhile.
    fn load(&self, file: Option<PathBuf>) {
        let mut entries = file
            .as_ref()
            .and_then(|file| std::fs::read(file).ok())
            .and_then(|bytes| serde_json::from_slice::<Vec<String>>(&bytes).ok())
            .unwrap_or_default();
        let mut granted = self.paths.lock().unwrap();
        entries.extend(granted.entries().iter().cloned());
        *granted = GrantedPaths::new(entries);
        *self.file.lock().unwrap() = file;
    }

    fn grant(&self, paths: &[String]) {
        let mut granted = self.paths.lock().unwrap();
        let mut changed = false;
        for path in paths {
            changed |= granted.grant(path);
        }
        if let (true, Some(file)) = (changed, &*self.file.lock().unwrap()) {
            // A lost list only means asking through a dialog again after a restart.
            if let Ok(bytes) = serde_json::to_vec(granted.entries()) {
                let _ = file.parent().map(std::fs::create_dir_all);
                let _ = write_atomically(file, &bytes);
            }
        }
    }

    fn check(&self, path: &str) -> Result<(), String> {
        if self.paths.lock().unwrap().allows(path) {
            Ok(())
        } else {
            Err("GladOffice can only use files you opened or saved with it. Open the file again.".into())
        }
    }
}

fn deliver(app: &AppHandle, files: Vec<String>) {
    if files.is_empty() {
        return;
    }
    app.state::<Grants>().grant(&files);
    // A listening page gets the event; a page still starting drains the queue.
    let ready = app.state::<LaunchFiles>().0.lock().unwrap().deliver(files);
    if let Some(files) = ready {
        let _ = app.emit("open-files", files);
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_focus();
    }
}

#[tauri::command]
fn get_launch_files(state: State<'_, LaunchFiles>) -> Vec<String> {
    state.0.lock().unwrap().drain()
}

#[derive(Deserialize)]
struct DialogFilter {
    name: String,
    extensions: Vec<String>,
}

fn file_dialog(
    app: &AppHandle,
    filters: Vec<DialogFilter>,
) -> tauri_plugin_dialog::FileDialogBuilder<tauri::Wry> {
    let mut dialog = app.dialog().file();
    for filter in filters {
        let extensions: Vec<&str> = filter.extensions.iter().map(String::as_str).collect();
        dialog = dialog.add_filter(filter.name, &extensions);
    }
    dialog
}

fn chosen(path: FilePath) -> Option<String> {
    path.into_path().ok()?.into_os_string().into_string().ok()
}

/// The open dialog runs here, not in the webview, so Rust records what the user picked.
#[tauri::command]
async fn pick_open_files(
    app: AppHandle,
    window: tauri::Window,
    grants: State<'_, Grants>,
    multiple: bool,
    filters: Vec<DialogFilter>,
) -> Result<Vec<String>, String> {
    let dialog = file_dialog(&app, filters);
    // Parented like the dialog plugin's own open command: not on Linux.
    #[cfg(any(windows, target_os = "macos"))]
    let dialog = dialog.set_parent(&window);
    #[cfg(not(any(windows, target_os = "macos")))]
    let _ = &window;
    let picked = if multiple {
        dialog.blocking_pick_files().unwrap_or_default()
    } else {
        dialog.blocking_pick_file().into_iter().collect()
    };
    let paths: Vec<String> = picked.into_iter().filter_map(chosen).collect();
    grants.grant(&paths);
    Ok(paths)
}

#[tauri::command]
async fn pick_save_file(
    app: AppHandle,
    window: tauri::Window,
    grants: State<'_, Grants>,
    suggested_name: Option<String>,
    filters: Vec<DialogFilter>,
) -> Result<Option<String>, String> {
    let mut dialog = file_dialog(&app, filters).set_parent(&window);
    if let Some(name) = suggested_name {
        dialog = dialog.set_file_name(name);
    }
    let path = dialog.blocking_save_file().and_then(chosen);
    if let Some(path) = &path {
        grants.grant(std::slice::from_ref(path));
    }
    Ok(path)
}

#[tauri::command]
fn read_file(grants: State<'_, Grants>, path: String) -> Result<Response, String> {
    grants.check(&path)?;
    std::fs::read(&path)
        .map(Response::new)
        .map_err(|error| format!("Cannot read {path}: {error}"))
}

/// The bytes are the request body; the percent-encoded path is a header.
#[tauri::command]
fn write_file(grants: State<'_, Grants>, request: Request<'_>) -> Result<(), String> {
    let encoded = request
        .headers()
        .get("path")
        .and_then(|value| value.to_str().ok())
        .ok_or("The save request has no path.")?;
    let path = percent_decode(encoded)?;
    grants.check(&path)?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("The save request has no file contents.".into());
    };
    write_atomically(Path::new(&path), bytes)
}

/// The page's bridge mail (NDJSON): asking for it means the page listens
/// (docs/spec/browser-bridge.md, Desktop endpoint).
#[tauri::command]
fn bridge_receive(bridge: State<'_, Arc<Bridge>>) -> Response {
    Response::new(bridge.take_outbox())
}

/// NDJSON from the page bridge for the socket clients; the body is the raw lines.
#[tauri::command]
fn bridge_send(bridge: State<'_, Arc<Bridge>>, request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("The bridge message has no body.".into());
    };
    bridge.from_page(bytes);
    Ok(())
}

#[tauri::command]
async fn keychain_get(name: String) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || keychain::get(&keychain::SystemKeychain, &name))
        .await
        .map_err(|_| "The system keychain could not be used.".to_string())?
}

#[tauri::command]
async fn keychain_set(name: String, secret: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || keychain::set(&keychain::SystemKeychain, &name, &secret))
        .await
        .map_err(|_| "The system keychain could not be used.".to_string())?
}

#[tauri::command]
async fn keychain_delete(name: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || keychain::delete(&keychain::SystemKeychain, &name))
        .await
        .map_err(|_| "The system keychain could not be used.".to_string())?
}

#[derive(Deserialize)]
struct FetchRequest {
    id: String,
    url: String,
    headers: Vec<(String, String)>,
}

/// A request for the webview (docs/spec/desktop-network.md): the body is the raw invoke
/// body, the rest a percent-encoded JSON header; the response body follows through
/// `fetch_read`.
#[tauri::command]
async fn fetch_send(fetches: State<'_, Fetches>, request: Request<'_>) -> Result<Head, String> {
    let head = request
        .headers()
        .get("request")
        .and_then(|value| value.to_str().ok())
        .ok_or("The request has no description.")?;
    let head: FetchRequest =
        serde_json::from_str(&percent_decode(head)?).map_err(|_| "The request is not valid.".to_string())?;
    let InvokeBody::Raw(body) = request.body() else {
        return Err("The request has no body.".into());
    };
    let body = body.clone();
    fetches.start(&head.id, &head.url, &head.headers, body).await
}

#[tauri::command]
async fn fetch_read(fetches: State<'_, Fetches>, id: String) -> Result<Response, String> {
    fetches.read(&id).await.map(Response::new)
}

#[tauri::command]
fn fetch_cancel(fetches: State<'_, Fetches>, id: String) {
    fetches.cancel(&id);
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
        .manage(Grants::default())
        .manage(Fetches::default())
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            deliver(app, openable_paths(args, Path::new(&cwd)));
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .on_page_load(|webview, payload| {
            // A reloaded page drains the queue again; it must not replay delivered files.
            if payload.event() == PageLoadEvent::Started {
                webview.state::<LaunchFiles>().0.lock().unwrap().page_loading();
                // the outside clients' sessions and the page's requests end with the page
                if webview.label() == "main" {
                    if let Some(bridge) = webview.try_state::<Arc<Bridge>>() {
                        bridge.page_loading();
                    }
                    webview.state::<Fetches>().cancel_all();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_launch_files,
            pick_open_files,
            pick_save_file,
            read_file,
            write_file,
            bridge_receive,
            bridge_send,
            keychain_get,
            keychain_set,
            keychain_delete,
            fetch_send,
            fetch_read,
            fetch_cancel
        ])
        .setup(|app| {
            let file = app.path().app_data_dir().ok().map(|dir| dir.join("granted-paths.json"));
            app.state::<Grants>().load(file);
            let cwd = std::env::current_dir().unwrap_or_default();
            let files = openable_paths(std::env::args(), &cwd);
            app.state::<Grants>().grant(&files);
            app.state::<LaunchFiles>().0.lock().unwrap().deliver(files);
            // the bridge endpoint: only the main window hears about its mail
            let handle = app.handle().clone();
            let bridge = Bridge::new(move || {
                let _ = handle.emit_to("main", "bridge-mail", ());
            });
            app.manage(bridge.clone());
            tauri::async_runtime::spawn(async move {
                if let Err(error) = bridge_server::listen(bridge, bridge_server::directory()).await {
                    eprintln!("GladOffice: the bridge endpoint is unavailable: {error}");
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("GladOffice could not start")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                if let Some(bridge) = app.try_state::<Arc<Bridge>>() {
                    bridge.shutdown();
                }
            }
            // macOS hands double-clicked files over through this event, not argv;
            // they are filtered like launch arguments before being granted.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = event {
                let files = urls.into_iter().filter_map(|url| url.to_file_path().ok());
                deliver(app, openable_files(files));
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn grants_are_saved_and_restored_so_in_place_save_survives_a_restart() {
        let dir = std::env::temp_dir().join(format!("gladoffice-grants-file-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let document = dir.join("report.docx");
        std::fs::write(&document, b"x").unwrap();
        let document = document.to_string_lossy().into_owned();
        let list = dir.join("data").join("granted-paths.json");
        let before = Grants::default();
        before.load(Some(list.clone()));
        assert!(before.check(&document).is_err());
        before.grant(std::slice::from_ref(&document));
        assert!(before.check(&document).is_ok());
        let after = Grants::default();
        after.load(Some(list));
        assert!(after.check(&document).is_ok());
        assert!(after.check(&dir.join("other.docx").to_string_lossy()).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn every_app_command_is_allowed_only_for_the_main_windows_own_content() {
        let build = include_str!("../build.rs");
        let listed = build.split("COMMANDS: &[&str] = &[").nth(1).unwrap().split("];").next().unwrap();
        let commands: Vec<&str> =
            listed.split(',').map(|name| name.trim().trim_matches('"')).filter(|name| !name.is_empty()).collect();
        let source = include_str!("lib.rs");
        let handler = source.split("generate_handler![").nth(1).unwrap().split(']').next().unwrap();
        let mut handled: Vec<&str> = handler.split(',').map(str::trim).filter(|name| !name.is_empty()).collect();
        let mut sorted = commands.clone();
        handled.sort();
        sorted.sort();
        assert_eq!(handled, sorted, "build.rs lists every command the app registers");
        let capability: serde_json::Value =
            serde_json::from_str(include_str!("../capabilities/default.json")).unwrap();
        assert_eq!(capability["windows"], serde_json::json!(["main"]));
        assert!(capability.get("remote").is_none() && capability.get("webviews").is_none());
        let permissions: Vec<&str> =
            capability["permissions"].as_array().unwrap().iter().filter_map(|p| p.as_str()).collect();
        for command in commands {
            assert!(permissions.contains(&format!("allow-{}", command.replace('_', "-")).as_str()), "{command}");
        }
        let capabilities = std::fs::read_dir(concat!(env!("CARGO_MANIFEST_DIR"), "/capabilities")).unwrap().count();
        assert_eq!(capabilities, 1, "no other capability grants these commands");
    }

    #[test]
    fn decodes_percent_encoded_paths() {
        assert_eq!(percent_decode("C%3A%5CDocs%5C%E6%8A%A5%E5%91%8A.docx").unwrap(), "C:\\Docs\\报告.docx");
        assert_eq!(percent_decode("/home/a b.md").unwrap(), "/home/a b.md");
    }
}
