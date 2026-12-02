// SPDX-License-Identifier: Apache-2.0
// The desktop app hosts the same static build as gladoffice.com. Native code only
// reads and writes the files the user picked or opened from the system, serves the
// bridge endpoint for outside AI clients, keeps remembered AI settings in the system
// keychain, sends the in-app AI's requests, updates the app and measures and clears its
// storage, and starts the AI panel's local agent (agents.rs); every editor runs in the
// webview.
// The mobile app (docs/spec/mobile.md) is the same crate and page: it registers the same
// commands, but those that need a file dialog or the bridge endpoint answer that the app
// has none, and the page does not call them there. Likewise the Android app's document
// picker commands answer on the desktop and on iOS that they have none.
use std::borrow::Cow;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::webview::PageLoadEvent;
use tauri::{Manager, State};
#[cfg(desktop)]
use tauri::{AppHandle, Emitter};
#[cfg(desktop)]
use tauri_plugin_dialog::{DialogExt, FilePath};

#[cfg(desktop)]
mod agent_confirm;
mod agents;
#[cfg(desktop)]
mod local_agents;
#[cfg(desktop)]
mod user_path;
mod atomic_save;
pub use atomic_save::write_atomically;

mod launch_files;
pub use launch_files::{openable_files, openable_paths, LaunchQueue, Opened};

mod granted_paths;
mod package_folders;
// git folders (docs/spec/git-folder.md): the interface, and gitoxide behind it on the desktop
mod git_folder;
#[cfg(desktop)]
mod git_gix;
pub use granted_paths::GrantedPaths;

#[cfg(desktop)]
mod bridge;
#[cfg(desktop)]
mod bridge_server;
// used by the Android app only, and by the tests
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
mod documents;
mod fetch;
// device font bytes (docs/spec/font-embedding.md, 8. Device font bytes)
mod fonts;
mod keychain;
mod storage;
mod usercontent;
pub mod updates;
#[cfg(mobile)]
mod mobile;
#[cfg(desktop)]
use bridge_server::Bridge;
use fetch::{Fetches, Head};

/// Where remembered AI settings live: the system keychain, or on Android the Keystore
/// through the app's plugin (mobile.rs).
#[derive(Clone)]
pub struct Keychain(Arc<dyn keychain::Backend>);

/// Files handed to the app before the page was ready to receive them.
#[derive(Default)]
pub struct LaunchFiles(pub Mutex<LaunchQueue>);

/// The only paths `read_file` and `write_file` may touch, saved across restarts. Never the
/// app's own folders: the local agent settings and the granted paths live there.
#[derive(Default)]
pub struct Grants {
    paths: Mutex<GrantedPaths>,
    file: Mutex<Option<PathBuf>>,
    private: Mutex<Vec<PathBuf>>,
    /// how often the list was saved, for the tests
    #[cfg(test)]
    saves: std::sync::atomic::AtomicUsize,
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

    /// The app's own folders, refused whatever is granted.
    fn protect(&self, dirs: Vec<PathBuf>) {
        *self.private.lock().unwrap() = dirs;
    }

    fn private(&self, path: &str) -> bool {
        granted_paths::inside(path, &self.private.lock().unwrap())
    }

    /// Whether one of the app's own folders is inside `path` (or is it).
    fn holds_private(&self, path: &str) -> bool {
        let folder = [PathBuf::from(path)];
        self.private.lock().unwrap().iter().any(|own| granted_paths::inside(&own.to_string_lossy(), &folder))
    }

    fn grant(&self, paths: &[String]) {
        self.grant_all(paths.iter().map(String::as_str), []);
    }

    /// A package folder the user picked (package_folders.rs): what is inside it is granted.
    fn grant_folder(&self, path: &str) {
        self.grant_all([], [path]);
    }

    /// Files one by one and folders with what they hold, the list saved once for them all.
    fn grant_all<'a>(&self, files: impl IntoIterator<Item = &'a str>, folders: impl IntoIterator<Item = &'a str>) {
        let mut granted = self.paths.lock().unwrap();
        let mut changed = false;
        for path in files.into_iter().filter(|path| !self.private(path)) {
            changed |= granted.grant(path);
        }
        for path in folders.into_iter().filter(|path| !self.private(path)) {
            changed |= granted.grant_folder(path);
        }
        self.persist(changed, &granted);
    }

    fn persist(&self, changed: bool, granted: &GrantedPaths) {
        #[cfg(test)]
        if changed {
            self.saves.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        }
        if let (true, Some(file)) = (changed, &*self.file.lock().unwrap()) {
            // A lost list only means asking through a dialog again after a restart.
            if let Ok(bytes) = serde_json::to_vec(granted.entries()) {
                let _ = file.parent().map(std::fs::create_dir_all);
                let _ = write_atomically(file, &bytes);
            }
        }
    }

    /// Clear all data: no path is granted any more, now or after a restart.
    fn forget(&self) {
        *self.paths.lock().unwrap() = GrantedPaths::new(Vec::new());
        if let Some(file) = &*self.file.lock().unwrap() {
            let _ = std::fs::remove_file(file);
        }
    }

    /// A path inside a granted package folder, for the folder commands.
    fn check_folder(&self, path: &str) -> Result<(), String> {
        if !self.private(path) && self.paths.lock().unwrap().allows_in_folder(path) {
            Ok(())
        } else {
            Err("GladOffice can only use folders you opened or saved with it. Open the folder again.".into())
        }
    }

    fn is_granted_folder(&self, path: &str) -> bool {
        self.paths.lock().unwrap().is_folder(path)
    }

    fn check(&self, path: &str) -> Result<(), String> {
        if !self.private(path) && self.paths.lock().unwrap().allows(path) {
            Ok(())
        } else {
            Err("GladOffice can only use files you opened or saved with it. Open the file again.".into())
        }
    }
}

/// Files are granted one by one, document folders with what they hold; the list is saved
/// once for the whole batch.
fn grant_opened(grants: &Grants, opened: &[Opened]) {
    let paths = |folder: bool| opened.iter().filter(move |item| item.folder == folder).map(|item| item.path.as_str());
    grants.grant_all(paths(false), paths(true));
}

#[cfg(desktop)]
fn deliver(app: &AppHandle, files: Vec<Opened>) {
    if files.is_empty() {
        return;
    }
    grant_opened(&app.state::<Grants>(), &files);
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
fn get_launch_files(state: State<'_, LaunchFiles>) -> Vec<Opened> {
    state.0.lock().unwrap().drain()
}

#[derive(Deserialize)]
#[cfg_attr(mobile, allow(dead_code))]
struct DialogFilter {
    name: String,
    extensions: Vec<String>,
}

#[cfg(desktop)]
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

#[cfg(desktop)]
pub(crate) fn chosen(path: FilePath) -> Option<String> {
    path.into_path().ok()?.into_os_string().into_string().ok()
}

/// The open dialog runs here, not in the webview, so Rust records what the user picked.
#[cfg(desktop)]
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

#[cfg(desktop)]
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

/// The mobile app has no native file dialog: its page opens files with its own file input
/// and saves by download, as in a browser.
#[cfg(mobile)]
const NO_DIALOG: &str = "The mobile app has no native file dialog.";

#[cfg(mobile)]
#[tauri::command]
fn pick_open_files() -> Result<Vec<String>, String> {
    Err(NO_DIALOG.into())
}

#[cfg(mobile)]
#[tauri::command]
fn pick_save_file() -> Result<Option<String>, String> {
    Err(NO_DIALOG.into())
}

/// A raw invoke body. Android's IPC has no raw bodies: its bytes arrive as a JSON array of
/// numbers, which is read back here.
pub fn body_bytes(body: &InvokeBody) -> Option<Cow<'_, [u8]>> {
    match body {
        InvokeBody::Raw(bytes) => Some(Cow::Borrowed(bytes)),
        InvokeBody::Json(serde_json::Value::Array(items)) => items
            .iter()
            .map(|item| item.as_u64().and_then(|n| u8::try_from(n).ok()))
            .collect::<Option<Vec<u8>>>()
            .map(Cow::Owned),
        InvokeBody::Json(_) => None,
    }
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
    let bytes = body_bytes(request.body()).ok_or("The save request has no file contents.")?;
    write_atomically(Path::new(&path), &bytes)
}

/// Saving in the Android app (docs/spec/mobile.md, Saving): the system's document picker
/// makes a document where the user chooses. None when the user closed it.
#[cfg(target_os = "android")]
#[tauri::command]
async fn pick_save_document(
    documents: State<'_, documents::Documents>,
    name: String,
) -> Result<Option<documents::Picked>, String> {
    documents.pick(&name).await
}

/// The bytes are the request body; the percent-encoded document address is the `uri` header.
#[cfg(target_os = "android")]
#[tauri::command]
async fn write_document(documents: State<'_, documents::Documents>, request: Request<'_>) -> Result<(), String> {
    let encoded = request
        .headers()
        .get("uri")
        .and_then(|value| value.to_str().ok())
        .ok_or("The save request has no document.")?;
    let uri = percent_decode(encoded)?;
    let bytes = body_bytes(request.body()).ok_or("The save request has no file contents.")?.into_owned();
    documents.write(&uri, bytes).await
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
fn pick_save_document() -> Result<Option<documents::Picked>, String> {
    Err(documents::NO_DOCUMENT_PICKER.into())
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
fn write_document() -> Result<(), String> {
    Err(documents::NO_DOCUMENT_PICKER.into())
}

/// The page's bridge mail (NDJSON): asking for it means the page listens
/// (docs/spec/browser-bridge.md, Desktop endpoint).
#[cfg(desktop)]
#[tauri::command]
fn bridge_receive(bridge: State<'_, Arc<Bridge>>) -> Response {
    Response::new(bridge.take_outbox())
}

/// NDJSON from the page bridge for the socket clients; the body is the raw lines.
#[cfg(desktop)]
#[tauri::command]
fn bridge_send(bridge: State<'_, Arc<Bridge>>, request: Request<'_>) -> Result<(), String> {
    let bytes = body_bytes(request.body()).ok_or("The bridge message has no body.")?;
    bridge.receive_from_page(&bytes);
    Ok(())
}

/// The mobile app has no bridge endpoint (docs/spec/mobile.md): outside AI clients reach
/// GladOffice through the desktop app or a browser.
#[cfg(mobile)]
const NO_BRIDGE: &str = "The mobile app has no bridge endpoint.";

#[cfg(mobile)]
#[tauri::command]
fn bridge_receive() -> Result<Response, String> {
    Err(NO_BRIDGE.into())
}

#[cfg(mobile)]
#[tauri::command]
fn bridge_send() -> Result<(), String> {
    Err(NO_BRIDGE.into())
}

async fn in_keychain<T: Send + 'static>(
    keychain: &State<'_, Keychain>,
    use_it: impl FnOnce(&dyn keychain::Backend) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let keychain = keychain.inner().clone();
    tauri::async_runtime::spawn_blocking(move || use_it(&*keychain.0))
        .await
        .map_err(|_| "The system keychain could not be used.".to_string())?
}

#[tauri::command]
async fn keychain_get(keychain: State<'_, Keychain>, name: String) -> Result<Option<String>, String> {
    in_keychain(&keychain, move |backend| keychain::get(backend, &name)).await
}

#[tauri::command]
async fn keychain_set(keychain: State<'_, Keychain>, name: String, secret: String) -> Result<(), String> {
    in_keychain(&keychain, move |backend| keychain::set(backend, &name, &secret)).await
}

#[tauri::command]
async fn keychain_delete(keychain: State<'_, Keychain>, name: String) -> Result<(), String> {
    in_keychain(&keychain, move |backend| keychain::delete(backend, &name)).await
}

/// Updates and storage (docs/spec/desktop.md): what the dialog shows.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateInfo {
    version: String,
    mode: updates::Mode,
    package: updates::Package,
    /// The `.deb`'s postinst added our apt repository.
    apt_source: bool,
    status: updates::Status,
}

#[cfg(desktop)]
#[tauri::command]
fn updates_get(app: AppHandle, updates: State<'_, updates::Updates>) -> UpdateInfo {
    UpdateInfo {
        version: app.package_info().version.to_string(),
        mode: updates.settings.lock().unwrap().mode,
        package: updates::package(),
        apt_source: Path::new(updates::APT_SOURCE).exists(),
        status: updates.status.lock().unwrap().clone(),
    }
}

#[cfg(desktop)]
#[tauri::command]
fn updates_set_mode(updates: State<'_, updates::Updates>, mode: updates::Mode) {
    updates.change(|settings| settings.mode = mode);
}

#[cfg(desktop)]
#[tauri::command]
async fn updates_check(app: AppHandle) -> Result<updates::Status, String> {
    Ok(updates::check(&app, false).await)
}

#[cfg(desktop)]
#[tauri::command]
fn updates_install(app: AppHandle) -> updates::Status {
    updates::install(&app)
}

#[cfg(desktop)]
#[tauri::command]
fn updates_open_download() -> Result<(), String> {
    updates::open_download()
}

#[cfg(desktop)]
#[tauri::command]
async fn app_storage(app: AppHandle) -> Result<storage::Usage, String> {
    let (folders, cache) = storage::folders(&app);
    tauri::async_runtime::spawn_blocking(move || storage::usage(&folders, cache.as_deref()))
        .await
        .map_err(|error| error.to_string())
}

#[cfg(desktop)]
#[tauri::command]
async fn clear_web_cache(webview: tauri::Webview) -> Result<(), String> {
    storage::clear_http_cache(&webview).await
}

#[cfg(desktop)]
#[tauri::command]
fn clear_app_data(webview: tauri::Webview) -> Result<(), String> {
    storage::clear_app_data(&webview)
}

/// The mobile app updates through its store and has no Updates and storage dialog.
#[cfg(mobile)]
const NO_UPDATES: &str = "The mobile app updates through its store.";

#[cfg(mobile)]
#[tauri::command]
fn updates_get() -> Result<UpdateInfo, String> {
    Err(NO_UPDATES.into())
}

#[cfg(mobile)]
#[tauri::command]
fn updates_set_mode() -> Result<(), String> {
    Err(NO_UPDATES.into())
}

#[cfg(mobile)]
#[tauri::command]
fn updates_check() -> Result<(), String> {
    Err(NO_UPDATES.into())
}

#[cfg(mobile)]
#[tauri::command]
fn updates_install() -> Result<(), String> {
    Err(NO_UPDATES.into())
}

#[cfg(mobile)]
#[tauri::command]
fn updates_open_download() -> Result<(), String> {
    Err(NO_UPDATES.into())
}

#[cfg(mobile)]
#[tauri::command]
fn app_storage() -> Result<(), String> {
    Err(NO_UPDATES.into())
}

#[cfg(mobile)]
#[tauri::command]
fn clear_web_cache() -> Result<(), String> {
    Err(NO_UPDATES.into())
}

#[cfg(mobile)]
#[tauri::command]
fn clear_app_data() -> Result<(), String> {
    Err(NO_UPDATES.into())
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
    let body = body_bytes(request.body()).ok_or("The request has no body.")?.into_owned();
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

/// WebKitGTK serves the app under its custom scheme, which it never makes cross-origin
/// isolated, whatever COOP and COEP say; the office converter's threads need
/// SharedArrayBuffer, so the webview gets it through JavaScriptCore's option, read from the
/// environment by the web process the app starts (docs/spec/desktop.md, What the app
/// carries). Windows' WebView2 isolates the page through the headers.
pub const LINUX_WEBVIEW_ENV: (&str, &str) = ("JSC_useSharedArrayBuffer", "1");

#[cfg(target_os = "linux")]
fn enable_shared_memory() {
    let (name, value) = LINUX_WEBVIEW_ENV;
    if std::env::var_os(name).is_none() {
        std::env::set_var(name, value);
    }
}

/// What the window-state plugin saves and restores: everything but the decorations. The tab
/// row is the title bar on Windows and Linux, so a state saved by an earlier build must not
/// bring the native one back (docs/spec/desktop.md, Window frame).
#[cfg(desktop)]
pub fn window_state_flags() -> tauri_plugin_window_state::StateFlags {
    use tauri_plugin_window_state::StateFlags;
    StateFlags::all() - StateFlags::DECORATIONS
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(target_os = "linux")]
    enable_shared_memory();
    let builder = tauri::Builder::default()
        .manage(LaunchFiles::default())
        .manage(Grants::default())
        .manage(Fetches::default());
    #[cfg(not(target_os = "android"))]
    let builder = builder.manage(Keychain(Arc::new(keychain::SystemKeychain)));
    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            deliver(app, openable_paths(args, Path::new(&cwd)));
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(window_state_flags())
                .build(),
        )
        .plugin(tauri_plugin_updater::Builder::new().build());
    #[cfg(mobile)]
    let builder = builder.plugin(mobile::init());
    builder
        // the content origin's pages (src/usercontent.rs)
        .register_uri_scheme_protocol("gladoffice-content", |_context, request| {
            usercontent::respond(&request)
        })
        .on_page_load(|webview, payload| {
            // A reloaded page drains the queue again; it must not replay delivered files.
            if payload.event() == PageLoadEvent::Started {
                webview.state::<LaunchFiles>().0.lock().unwrap().page_loading();
                // the outside clients' sessions and the page's requests end with the page
                if webview.label() == "main" {
                    #[cfg(desktop)]
                    if let Some(bridge) = webview.try_state::<Arc<Bridge>>() {
                        bridge.page_loading();
                    }
                    // and its local agents (docs/spec/ai-acp.md, Stopping)
                    #[cfg(desktop)]
                    if let Some(agents) = webview.try_state::<Arc<agents::Agents>>() {
                        agents.stop_all();
                    }
                    webview.state::<Fetches>().cancel_all();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_launch_files,
            pick_open_files,
            pick_save_file,
            package_folders::pick_folder,
            package_folders::list_dir,
            package_folders::make_dir,
            package_folders::remove_path,
            git_folder::git_folders,
            git_folder::git_folder_enable,
            git_folder::git_folder_disable,
            git_folder::git_folder_of,
            git_folder::git_changes,
            git_folder::git_commit,
            git_folder::git_log,
            git_folder::git_read,
            git_folder::git_compare,
            git_folder::git_set_note,
            read_file,
            write_file,
            pick_save_document,
            write_document,
            bridge_receive,
            bridge_send,
            keychain_get,
            keychain_set,
            keychain_delete,
            fetch_send,
            fetch_read,
            fetch_cancel,
            updates_get,
            updates_set_mode,
            updates_check,
            updates_install,
            updates_open_download,
            app_storage,
            clear_web_cache,
            clear_app_data,
            agents::agent_probe,
            agents::agent_start,
            agents::agent_send,
            agents::agent_stop,
            agents::agent_settings_get,
            agents::agent_settings_set,
            fonts::font_file
        ])
        .setup(|app| {
            // the app's own settings (local agents, granted paths) are never a document
            let own = [app.path().app_config_dir(), app.path().app_data_dir()];
            app.state::<Grants>().protect(own.into_iter().flatten().collect());
            let file = app.path().app_data_dir().ok().map(|dir| dir.join("granted-paths.json"));
            app.state::<Grants>().load(file);
            // the folders with history (docs/spec/git-folder.md, Turning it on)
            let list = app.path().app_config_dir().ok().map(|dir| dir.join("git-folders.json"));
            #[cfg(desktop)]
            let store: Box<dyn git_folder::GitStore> = Box::new(git_gix::Gix);
            #[cfg(mobile)]
            let store: Box<dyn git_folder::GitStore> = Box::new(git_folder::Unavailable);
            app.manage(git_folder::GitFolders::new(list, store));
            let cwd = std::env::current_dir().unwrap_or_default();
            let files = openable_paths(std::env::args_os(), &cwd);
            grant_opened(&app.state::<Grants>(), &files);
            app.state::<LaunchFiles>().0.lock().unwrap().deliver(files);
            // updates (docs/spec/desktop.md, Updates): a waiting Windows installer runs
            // first; then a check at start when a day has passed, and daily
            #[cfg(desktop)]
            {
                let path = app.path();
                let (Ok(config), Ok(cache)) = (path.app_config_dir(), path.app_cache_dir()) else {
                    return Err("GladOffice has no folder for its settings.".into());
                };
                app.manage(updates::Updates::new(config.join("updates.json"), cache.join("updates")));
                updates::install_pending(app.handle());
                if updates::checks_by_itself(updates::package())
                    || std::env::var_os(updates::ENDPOINT_VARIABLE).is_some()
                {
                    updates::schedule(app.handle().clone());
                }
            }
            // the agent host runs agents in a user-only folder of the app's data, as the
            // user's local agent settings in the app's config allow (docs/spec/ai-acp.md)
            #[cfg(desktop)]
            {
                let (Ok(data), Ok(config)) = (app.path().app_data_dir(), app.path().app_config_dir()) else {
                    return Err("GladOffice has no folder for its data.".into());
                };
                let settings = local_agents::Store::load(Some(config.join("local-agents.json")));
                app.manage(agents::Agents::new(data.join("agent-work"), settings));
            }
            // the bridge endpoint: only the main window hears about its mail
            #[cfg(desktop)]
            {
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
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("GladOffice could not start")
        .run(|_app, _event| {
            #[cfg(desktop)]
            if let tauri::RunEvent::Exit = _event {
                if let Some(bridge) = _app.try_state::<Arc<Bridge>>() {
                    bridge.shutdown();
                }
                if let Some(agents) = _app.try_state::<Arc<agents::Agents>>() {
                    agents.shutdown();
                }
            }
            // macOS hands double-clicked files over through this event, not argv;
            // they are filtered like launch arguments before being granted.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = _event {
                let files = urls.into_iter().filter_map(|url| url.to_file_path().ok());
                deliver(_app, openable_files(files));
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
    fn files_opened_together_save_the_granted_list_once() {
        let dir = std::env::temp_dir().join(format!("gladoffice-grants-batch-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("Report.gladdoc")).unwrap();
        let mut opened: Vec<Opened> = (0..20)
            .map(|index| {
                let path = dir.join(format!("{index}.docx"));
                std::fs::write(&path, b"x").unwrap();
                Opened { path: path.to_string_lossy().into_owned(), folder: false }
            })
            .collect();
        opened.push(Opened { path: dir.join("Report.gladdoc").to_string_lossy().into_owned(), folder: true });
        let grants = Grants::default();
        grants.load(Some(dir.join("data").join("granted-paths.json")));
        grant_opened(&grants, &opened);
        assert_eq!(grants.saves.load(std::sync::atomic::Ordering::Relaxed), 1);
        assert!(opened.iter().all(|item| grants.check(&item.path).is_ok()));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn the_local_agent_settings_file_is_never_granted_as_a_document() {
        let dir = std::env::temp_dir().join(format!("gladoffice-grants-private-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let config = dir.join("config");
        std::fs::create_dir_all(&config).unwrap();
        let settings = config.join("local-agents.json");
        std::fs::write(&settings, b"{}").unwrap();
        let settings = settings.to_string_lossy().into_owned();
        let document = dir.join("report.docx");
        std::fs::write(&document, b"x").unwrap();
        let document = document.to_string_lossy().into_owned();
        let list = dir.join("data").join("granted-paths.json");
        // a list saved by an earlier run that holds it
        std::fs::create_dir_all(list.parent().unwrap()).unwrap();
        std::fs::write(&list, serde_json::to_vec(&[&settings]).unwrap()).unwrap();
        let grants = Grants::default();
        grants.protect(vec![config.clone(), list.parent().unwrap().to_path_buf()]);
        grants.load(Some(list.clone()));
        assert!(grants.check(&settings).is_err(), "granted by an earlier run");
        // a dialog, a launch argument or an OS open event
        grants.grant(&[settings.clone(), document.clone(), list.to_string_lossy().into_owned()]);
        assert!(grants.check(&settings).is_err());
        assert!(grants.check(&list.to_string_lossy()).is_err(), "the granted paths themselves");
        assert!(grants.check(&document).is_ok());
        #[cfg(unix)]
        {
            let alias = dir.join("agents.json");
            std::os::unix::fs::symlink(&settings, &alias).unwrap();
            let alias = alias.to_string_lossy().into_owned();
            grants.grant(std::slice::from_ref(&alias));
            assert!(grants.check(&alias).is_err(), "through a link");
        }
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
        // a command of a module is named by its last segment (agents::agent_probe)
        let mut handled: Vec<&str> = handler
            .split(',')
            .map(|name| name.trim().rsplit("::").next().unwrap())
            .filter(|name| !name.is_empty())
            .collect();
        let mut sorted = commands.clone();
        handled.sort();
        sorted.sort();
        assert_eq!(handled, sorted, "build.rs lists every command the app registers");
        let desktop = capability(include_str!("../capabilities/default.json"));
        assert_eq!(desktop["platforms"], serde_json::json!(["linux", "macOS", "windows"]));
        let permissions = allowed(&desktop);
        for command in commands {
            assert!(permissions.contains(&format!("allow-{}", command.replace('_', "-"))), "{command}");
        }
        let capabilities = std::fs::read_dir(concat!(env!("CARGO_MANIFEST_DIR"), "/capabilities")).unwrap().count();
        assert_eq!(capabilities, 2, "no other capability grants these commands");
    }

    /// One capability: only the main window, only the app's own content.
    fn capability(text: &str) -> serde_json::Value {
        let capability: serde_json::Value = serde_json::from_str(text).unwrap();
        assert_eq!(capability["windows"], serde_json::json!(["main"]));
        assert!(capability.get("remote").is_none() && capability.get("webviews").is_none());
        capability
    }

    fn allowed(capability: &serde_json::Value) -> Vec<String> {
        let permissions = capability["permissions"].as_array().unwrap().iter();
        permissions.filter_map(|p| p.as_str()).filter(|p| p.starts_with("allow-")).map(str::to_string).collect()
    }

    #[test]
    fn the_mobile_app_allows_only_the_keychain_requests_and_document_saves() {
        let mobile = capability(include_str!("../capabilities/mobile.json"));
        assert_eq!(mobile["platforms"], serde_json::json!(["android", "iOS"]));
        let mut permissions = allowed(&mobile);
        permissions.sort();
        assert_eq!(
            permissions,
            [
                "allow-fetch-cancel",
                "allow-fetch-read",
                "allow-fetch-send",
                "allow-keychain-delete",
                "allow-keychain-get",
                "allow-keychain-set",
                "allow-pick-save-document",
                "allow-write-document"
            ]
        );
    }

    #[test]
    fn the_mobile_app_claims_no_file_types_it_cannot_open_yet() {
        for config in [include_str!("../tauri.android.conf.json"), include_str!("../tauri.ios.conf.json")] {
            let config: serde_json::Value = serde_json::from_str(config).unwrap();
            assert_eq!(config["bundle"]["fileAssociations"], serde_json::json!([]));
        }
    }

    #[test]
    fn a_byte_body_arrives_raw_or_as_the_json_array_android_sends() {
        let raw = InvokeBody::Raw(vec![0, 7, 255]);
        assert_eq!(body_bytes(&raw).as_deref(), Some(&[0u8, 7, 255][..]));
        let android = InvokeBody::Json(serde_json::json!([0, 7, 255]));
        assert_eq!(body_bytes(&android).as_deref(), Some(&[0u8, 7, 255][..]));
        for bad in [serde_json::json!([256]), serde_json::json!([-1]), serde_json::json!(["a"]), serde_json::json!({})] {
            assert!(body_bytes(&InvokeBody::Json(bad)).is_none());
        }
    }

    #[test]
    fn the_android_build_ships_the_certificate_checks_cargo_locked() {
        let lock = include_str!("../Cargo.lock");
        let entry = lock.split("name = \"rustls-platform-verifier-android\"\n").nth(1).unwrap();
        let version = entry.lines().next().unwrap().trim_start_matches("version = ").trim_matches('"');
        let gradle = include_str!("../gen/android/app/build.gradle.kts");
        let wanted = format!("implementation(\"org.rustls:rustls-platform-verifier:{version}\")");
        assert!(gradle.contains(&wanted), "gen/android/app/build.gradle.kts needs {wanted}");
    }

    #[test]
    fn only_a_debug_build_reaches_the_local_test_sites_over_http() {
        // rustls' Android library brings a network security config that refuses HTTP but for
        // revocation lists; a debug build replaces it with a copy that also allows the
        // development machine's sites (docs/spec/mobile.md, Local runs).
        let lock = include_str!("../Cargo.lock");
        let entry = lock.split("name = \"rustls-platform-verifier-android\"\n").nth(1).unwrap();
        let version = entry.lines().next().unwrap().trim_start_matches("version = ").trim_matches('"');
        let debug = include_str!("../gen/android/app/src/debug/res/xml/network_security_config.xml");
        assert!(debug.contains(&format!("rustls-platform-verifier {version}")), "copy the config of {version}");
        assert!(debug.contains("<base-config cleartextTrafficPermitted=\"false\" />"));
        assert!(debug.contains(".crl."), "keep the library's revocation list hosts");
        for host in ["127.0.0.1", "localhost"] {
            assert!(debug.contains(&format!("<domain includeSubdomains=\"false\">{host}</domain>")));
        }
        let main = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("gen/android/app/src/main/res/xml");
        assert!(!main.join("network_security_config.xml").exists(), "a release build keeps the library's");
    }

    #[cfg(desktop)]
    #[test]
    fn the_restored_window_state_never_brings_the_title_bar_back() {
        use tauri_plugin_window_state::StateFlags;
        let flags = window_state_flags();
        assert!(!flags.contains(StateFlags::DECORATIONS));
        for kept in [StateFlags::SIZE, StateFlags::POSITION, StateFlags::MAXIMIZED, StateFlags::FULLSCREEN] {
            assert!(flags.contains(kept));
        }
        let source = include_str!("lib.rs");
        assert!(source.contains(".with_state_flags(window_state_flags())"));
    }

    #[test]
    fn the_linux_webview_gets_shared_memory_for_the_converter() {
        assert_eq!(LINUX_WEBVIEW_ENV, ("JSC_useSharedArrayBuffer", "1"));
        let source = include_str!("lib.rs");
        let run = source.split("pub fn run() {").nth(1).unwrap();
        // before Tauri starts the web process, which inherits the environment
        assert!(run.find("enable_shared_memory();").unwrap() < run.find("tauri::Builder").unwrap());
    }

    #[test]
    fn decodes_percent_encoded_paths() {
        assert_eq!(percent_decode("C%3A%5CDocs%5C%E6%8A%A5%E5%91%8A.docx").unwrap(), "C:\\Docs\\报告.docx");
        assert_eq!(percent_decode("/home/a b.md").unwrap(), "/home/a b.md");
    }
}
