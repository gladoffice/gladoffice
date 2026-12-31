// SPDX-License-Identifier: Apache-2.0
//! The desktop app's native logic as a Node addon (docs/spec/desktop-electron.md, Rust layout).
//! Each command is exported under its own name (`read_file`, `native_onnx_run`, …), so the
//! page's calls, `COMMANDS` and the gate stay one list; it parses its arguments and calls the
//! core. Work that touches the disk, the network, git or a native library runs off the main
//! process's event loop. The few exports that are no command (`start`, `dialog_start`, …) are
//! the main process's own steps around Electron's dialogs, launches and page loads.
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};

use gladoffice_desktop_core::agents::{self, Agents};
use gladoffice_desktop_core::bridge_server::{self, Bridge};
use gladoffice_desktop_core::fetch::{FetchRequest, Fetches};
use gladoffice_desktop_core::git_folder::{self, GitFolders};
use gladoffice_desktop_core::host::Confirmation;
use gladoffice_desktop_core::native::sheets_process;
use gladoffice_desktop_core::updates::{self, Mode, Package, Status, Updates};
use gladoffice_desktop_core::{
    git_gix, grant_opened, keychain, local_agents, openable_files, openable_paths, package_folders, rt, start_folder,
    storage, system_region, Grants, Host, Keychain, LaunchFiles,
};
use napi::bindgen_prelude::{Buffer, Uint8Array};
use napi::threadsafe_function::{ThreadsafeFunction, ThreadsafeFunctionCallMode, UnknownReturnValue};
use napi::{Error, Result};
use napi_derive::napi;
use serde_json::{json, Value};

// public: the test build registers no exports, so a private module's commands look unused
pub mod native;

fn fail(message: String) -> Error {
    Error::from_reason(message)
}

fn js<T>(answer: std::result::Result<T, String>) -> Result<T> {
    answer.map_err(fail)
}

/// A structured answer as the page reads it (the core's serde names).
fn to_js<T: serde::Serialize>(answer: std::result::Result<T, String>) -> Result<Value> {
    serde_json::to_value(answer.map_err(fail)?).map_err(|error| fail(error.to_string()))
}

/// Disk work on the core's blocking pool, never on the main process's thread.
async fn off_thread<T: Send + 'static>(
    work: impl FnOnce() -> std::result::Result<T, String> + Send + 'static,
) -> Result<T> {
    js(rt::spawn_blocking(work).await.map_err(|error| fail(error.to_string()))?)
}

/// The app's folders as Electron names them (`app.getPath`), and where its files are.
#[napi(object)]
pub struct Folders {
    pub config: String,
    pub data: String,
    pub cache: String,
    pub documents: Option<String>,
    pub home: Option<String>,
    /// where the bundled native libraries may be (`process.resourcesPath`), in order
    pub resources: Vec<String>,
    /// the web build's folder (OCR's language data)
    pub web: Option<String>,
    /// the `gladoffice-engine` binary
    pub engine: Option<String>,
}

/// `{ event, payload }` for the main window's page.
type Emit = ThreadsafeFunction<Value, UnknownReturnValue, Value, napi::Status, false, true>;
/// `{ title, message, allow, cancel }`, answered with whether the user allowed it.
type Confirm = ThreadsafeFunction<Value, napi::bindgen_prelude::Promise<bool>, Value, napi::Status, false, true>;

struct NodeHost {
    folders: Folders,
    emit: Emit,
    confirm: Option<Confirm>,
}

fn path(text: &Option<String>) -> Option<PathBuf> {
    text.as_ref().map(PathBuf::from)
}

impl Host for NodeHost {
    fn config_dir(&self) -> Option<PathBuf> {
        Some(PathBuf::from(&self.folders.config))
    }
    fn data_dir(&self) -> Option<PathBuf> {
        Some(PathBuf::from(&self.folders.data))
    }
    fn cache_dir(&self) -> Option<PathBuf> {
        Some(PathBuf::from(&self.folders.cache))
    }
    fn documents_dir(&self) -> Option<PathBuf> {
        path(&self.folders.documents)
    }
    fn home_dir(&self) -> Option<PathBuf> {
        path(&self.folders.home)
    }
    fn resources(&self) -> Vec<PathBuf> {
        self.folders.resources.iter().map(PathBuf::from).collect()
    }
    fn asset(&self, file: &str) -> Option<Vec<u8>> {
        let web = path(&self.folders.web)?;
        let relative = Path::new(file.trim_start_matches('/'));
        // only a plain path below the web build
        if relative.components().any(|part| !matches!(part, std::path::Component::Normal(_))) {
            return None;
        }
        std::fs::read(web.join(relative)).ok()
    }
    fn asset_paths(&self) -> Vec<String> {
        // OCR's language data is the only folder the core looks for
        let Some(web) = path(&self.folders.web) else { return Vec::new() };
        let mut found = Vec::new();
        let mut folders = vec![web.join("pdf/tessdata")];
        while let Some(folder) = folders.pop() {
            for entry in std::fs::read_dir(&folder).into_iter().flatten().flatten() {
                let entry = entry.path();
                if entry.is_dir() {
                    folders.push(entry);
                } else if let Ok(relative) = entry.strip_prefix(&web) {
                    found.push(relative.to_string_lossy().replace('\\', "/"));
                }
            }
        }
        found
    }
    fn emit(&self, event: &str, payload: Value) {
        self.emit.call(json!({ "event": event, "payload": payload }), ThreadsafeFunctionCallMode::NonBlocking);
    }
    fn confirm(&self, text: &Confirmation) -> bool {
        let Some(confirm) = &self.confirm else { return false };
        let shown = json!({ "title": text.title, "message": text.message, "allow": text.allow, "cancel": text.cancel });
        // called on the blocking pool (agents.rs, agent_settings_set): waiting here holds no
        // thread of the main process
        rt::block_on(async {
            match confirm.call_async_catch(shown).await {
                Ok(answer) => answer.await.unwrap_or(false),
                Err(_) => false,
            }
        })
    }
}

/// What the main process holds, as Tauri's managed state did.
struct App {
    shell: Arc<NodeHost>,
    grants: Grants,
    git: Arc<GitFolders>,
    agents: Arc<Agents>,
    bridge: Arc<Bridge>,
    fetches: Fetches,
    keychain: Keychain,
    updates: Updates,
    launch: LaunchFiles,
    version: String,
    package: Package,
    /// Chromium's HTTP cache (`<userData>/Cache`)
    web_cache: Option<PathBuf>,
}

static APP: OnceLock<App> = OnceLock::new();

fn app() -> Result<&'static App> {
    APP.get().ok_or_else(|| fail("The desktop addon has not started.".into()))
}

fn install(folders: Folders, emit: Emit, confirm: Option<Confirm>) -> Arc<NodeHost> {
    if let Some(engine) = &folders.engine {
        sheets_process::use_engine_binary(PathBuf::from(engine));
    }
    let shell = Arc::new(NodeHost { folders, emit, confirm });
    gladoffice_desktop_core::host::install(shell.clone());
    shell
}

/// The main process, once at start: the app's state, as the Tauri shell's setup made it.
#[napi]
pub fn start(
    folders: Folders,
    version: String,
    package: String,
    web_cache: Option<String>,
    emit: Emit,
    confirm: Confirm,
) -> Result<()> {
    if APP.get().is_some() {
        return Err(fail("The desktop addon has already started.".into()));
    }
    // the shell names how it was packaged; an app package is the Store's, whatever it carries
    let package = updates::package_of(
        serde_json::from_value::<Package>(json!(package)).map_err(|error| fail(error.to_string()))?,
    );
    let (config, data, cache) =
        (PathBuf::from(&folders.config), PathBuf::from(&folders.data), PathBuf::from(&folders.cache));
    let shell = install(folders, emit, Some(confirm));
    // the app's own settings (local agents, granted paths) are never a document
    let grants = Grants::default();
    grants.protect(vec![config.clone(), data.clone()]);
    grants.load(Some(data.join("granted-paths.json")));
    // the folders with history (docs/spec/git-folder.md, Turning it on)
    let git = Arc::new(GitFolders::new(Some(config.join("git-folders.json")), Box::new(git_gix::Gix)));
    // the agent host runs agents in a user-only folder of the app's data (docs/spec/ai-acp.md)
    let settings = local_agents::Store::load(Some(config.join("local-agents.json")));
    let agents = Agents::new(data.join("agent-work"), settings);
    // the bridge endpoint: only the main window hears about its mail
    let mail = shell.clone();
    let bridge = Bridge::new(move || mail.emit("bridge-mail", Value::Null));
    let listening = bridge.clone();
    rt::spawn(async move {
        if let Err(error) = bridge_server::listen(listening, bridge_server::directory()).await {
            eprintln!("GladOffice: the bridge endpoint is unavailable: {error}");
        }
    });
    let app = App {
        shell,
        grants,
        git,
        agents,
        bridge,
        fetches: Fetches::default(),
        keychain: Keychain(Arc::new(keychain::SystemKeychain)),
        updates: Updates::new(config.join("updates.json"), cache.join("updates")),
        launch: LaunchFiles::default(),
        version,
        package,
        web_cache: web_cache.map(PathBuf::from),
    };
    APP.set(app).map_err(|_| fail("The desktop addon has already started.".into()))
}

/// The compute process (desktop-electron.md, Native compute): only the shell's folders and its
/// port for progress events; no app state.
#[napi]
pub fn start_compute(folders: Folders, emit: Emit) {
    install(folders, emit, None);
}

/// The compute process's side of `page_loading`: the sheets engines run here.
#[napi]
pub fn compute_page_loading() {
    sheets_process::page_loading("main");
}

/// The main window's page began loading: what belonged to the page before ends with it.
#[napi]
pub fn page_loading() -> Result<()> {
    let app = app()?;
    app.launch.0.lock().unwrap().page_loading();
    sheets_process::page_loading("main");
    app.bridge.page_loading();
    app.agents.stop_all();
    app.fetches.cancel_all();
    Ok(())
}

/// The app is quitting: a busy engine or agent would outlive it (and hold its binary for an
/// update).
#[napi]
pub fn shutdown() {
    if let Some(app) = APP.get() {
        app.bridge.shutdown();
        app.agents.shutdown();
    }
    sheets_process::end_all();
}

/// Files named at a launch (argv at start, or a second launch's argv and cwd): granted, and
/// answered when the page listens now, else queued for `get_launch_files`.
#[napi]
pub fn launch_args(args: Vec<String>, cwd: String) -> Result<Value> {
    deliver(openable_paths(args, Path::new(&cwd)))
}

/// Files the system opened with the app (macOS `open-file`).
#[napi]
pub fn launch_files(paths: Vec<String>) -> Result<Value> {
    deliver(openable_files(paths.into_iter().map(PathBuf::from)))
}

fn deliver(files: Vec<gladoffice_desktop_core::Opened>) -> Result<Value> {
    let app = app()?;
    if files.is_empty() {
        return Ok(Value::Null);
    }
    grant_opened(&app.grants, &files);
    let ready = app.launch.0.lock().unwrap().deliver(files);
    to_js(Ok(ready))
}

/// A file dropped on the page, its path told by the preload (desktop-electron.md, IPC calls):
/// granted as a launch file is, never handed to the page from here.
#[napi]
pub fn file_dropped(path: String) -> Result<()> {
    grant_opened(&app()?.grants, &openable_files([PathBuf::from(path)]));
    Ok(())
}

#[napi(js_name = "get_launch_files")]
pub fn get_launch_files() -> Result<Value> {
    to_js(Ok(app()?.launch.0.lock().unwrap().drain()))
}

/// Where an open or save dialog starts (docs/spec/desktop.md, Dialog start folder).
#[napi]
pub fn dialog_start(current_path: Option<String>, suggested_name: Option<String>) -> Result<Option<String>> {
    let app = app()?;
    let name = suggested_name.as_deref().and_then(start_folder::plain_name);
    let folder = start_folder::start_in(&*app.shell, &app.grants, current_path.as_deref(), name);
    Ok(folder.map(|folder| folder.to_string_lossy().into_owned()))
}

/// The name a save dialog suggests: a plain name only.
#[napi]
pub fn plain_name(name: String) -> Option<String> {
    start_folder::plain_name(&name).map(str::to_owned)
}

/// Where the folder dialog for Keep history in a folder… starts: beside the document.
#[napi]
pub fn folder_dialog_start(current_path: String) -> Result<Option<String>> {
    let app = app()?;
    let folder = start_folder::start_beside(&*app.shell, &app.grants, &current_path);
    Ok(folder.map(|folder| folder.to_string_lossy().into_owned()))
}

/// What an open or save dialog returned: granted, and the next dialog starts beside it.
#[napi]
pub fn files_picked(paths: Vec<String>) -> Result<()> {
    let app = app()?;
    app.grants.grant(&paths);
    if let Some(first) = paths.first() {
        start_folder::remember(&*app.shell, first);
    }
    Ok(())
}

/// A folder the folder dialog returned: what is inside it is granted.
#[napi]
pub fn folder_picked(path: String) -> Result<()> {
    app()?.grants.grant_folder(&path);
    Ok(())
}

#[napi(js_name = "read_file")]
pub async fn read_file(path: String, max: Option<i64>) -> Result<Buffer> {
    let app = app()?;
    let max = max.map(|max| max.max(0) as u64);
    off_thread(move || package_folders::read_file(&app.grants, path, max)).await.map(Buffer::from)
}

#[napi(js_name = "write_file")]
pub async fn write_file(path: String, bytes: Uint8Array) -> Result<()> {
    let app = app()?;
    off_thread(move || package_folders::write_file(&app.grants, path, &bytes)).await
}

#[napi(js_name = "rename_file")]
pub async fn rename_file(path: String, name: String) -> Result<String> {
    let app = app()?;
    off_thread(move || package_folders::rename_file(&app.grants, path, name)).await
}

#[napi(js_name = "file_size")]
pub async fn file_size(path: String) -> Result<Option<i64>> {
    let app = app()?;
    let size = off_thread(move || package_folders::file_size(&app.grants, path)).await?;
    Ok(size.map(|size| size as i64))
}

#[napi(js_name = "read_file_range")]
pub async fn read_file_range(path: String, offset: i64, length: i64) -> Result<Buffer> {
    let app = app()?;
    let (offset, length) = (offset.max(0) as u64, length.max(0) as u64);
    off_thread(move || package_folders::read_file_range(&app.grants, path, offset, length)).await.map(Buffer::from)
}

#[napi(js_name = "list_dir")]
pub async fn list_dir(path: String, limit: Option<u32>) -> Result<Value> {
    let app = app()?;
    let limit = limit.map(|limit| limit as usize);
    to_js(Ok(off_thread(move || package_folders::list_dir(&app.grants, path, limit)).await?))
}

/// False where the system cannot put a folder in a file's place in one step (Windows).
#[napi(js_name = "file_to_folder")]
pub async fn file_to_folder(path: String, files: Uint8Array) -> Result<bool> {
    let app = app()?;
    #[cfg(any(target_os = "linux", target_os = "macos"))]
    return off_thread(move || gladoffice_desktop_core::to_folder::file_to_folder(&app.grants, path, &files)).await;
    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    {
        let _ = (app, path, files);
        Ok(false)
    }
}

#[napi(js_name = "make_dir")]
pub async fn make_dir(path: String) -> Result<()> {
    let app = app()?;
    off_thread(move || package_folders::make_dir(&app.grants, path)).await
}

#[napi(js_name = "remove_path")]
pub async fn remove_path(path: String, kind: Option<String>, root: Option<String>) -> Result<()> {
    let app = app()?;
    off_thread(move || package_folders::remove_path(&app.grants, path, kind, root)).await
}

#[napi(js_name = "git_folders")]
pub fn git_folders() -> Result<Vec<String>> {
    Ok(git_folder::git_folders(&app()?.git))
}

#[napi(js_name = "git_folder_enable")]
pub async fn git_folder_enable(folder: String, document: String, entries: Option<Vec<String>>) -> Result<String> {
    let app = app()?;
    js(git_folder::git_folder_enable(&app.git, &app.grants, folder, document, entries).await)
}

#[napi(js_name = "git_folder_disable")]
pub fn git_folder_disable(path: String) -> Result<Option<String>> {
    let app = app()?;
    js(git_folder::git_folder_disable(&app.grants, &app.git, path))
}

#[napi(js_name = "git_folder_of")]
pub fn git_folder_of(path: String) -> Result<Option<String>> {
    Ok(git_folder::git_folder_of(&app()?.git, path))
}

/// The save's files, framed as `git_read` frames them.
#[napi(js_name = "git_changes")]
pub async fn git_changes(path: String, files: Uint8Array) -> Result<Vec<String>> {
    let app = app()?;
    js(git_folder::git_changes(&app.git, &app.grants, path, &files).await)
}

/// The save's files, framed; empty when turning history on (what is on disk, `entries` of it
/// the document's own).
#[napi(js_name = "git_commit")]
pub async fn git_commit(
    path: String,
    message: String,
    entries: Option<Vec<String>>,
    files: Uint8Array,
) -> Result<Option<String>> {
    let app = app()?;
    js(git_folder::git_commit(&app.git, &app.grants, path, message, entries, &files).await)
}

#[napi(js_name = "git_log")]
pub async fn git_log(path: String) -> Result<Value> {
    let app = app()?;
    to_js(git_folder::git_log(&app.git, &app.grants, path).await)
}

#[napi(js_name = "git_read")]
pub async fn git_read(path: String, version: String, entries: Option<Vec<String>>) -> Result<Buffer> {
    let app = app()?;
    js(git_folder::git_read(&app.git, &app.grants, path, version, entries).await).map(Buffer::from)
}

#[napi(js_name = "git_compare")]
pub async fn git_compare(path: String, version: String) -> Result<Value> {
    let app = app()?;
    to_js(git_folder::git_compare(&app.git, &app.grants, path, version).await)
}

#[napi(js_name = "git_set_note")]
pub async fn git_set_note(path: String, version: String, note: String) -> Result<()> {
    let app = app()?;
    js(git_folder::git_set_note(&app.git, &app.grants, path, version, note).await)
}

/// The page's bridge mail (NDJSON): asking for it means the page listens
/// (docs/spec/browser-bridge.md, Desktop endpoint).
#[napi(js_name = "bridge_receive")]
pub fn bridge_receive() -> Result<Buffer> {
    Ok(Buffer::from(app()?.bridge.take_outbox()))
}

/// NDJSON from the page bridge for the socket clients.
#[napi(js_name = "bridge_send")]
pub fn bridge_send(lines: Uint8Array) -> Result<()> {
    app()?.bridge.receive_from_page(&lines);
    Ok(())
}

#[napi(js_name = "keychain_get")]
pub async fn keychain_get(name: String) -> Result<Option<String>> {
    js(gladoffice_desktop_core::keychain_get(&app()?.keychain, name).await)
}

#[napi(js_name = "keychain_set")]
pub async fn keychain_set(name: String, secret: String) -> Result<()> {
    js(gladoffice_desktop_core::keychain_set(&app()?.keychain, name, secret).await)
}

#[napi(js_name = "keychain_delete")]
pub async fn keychain_delete(name: String) -> Result<()> {
    js(gladoffice_desktop_core::keychain_delete(&app()?.keychain, name).await)
}

/// A request for the page (docs/spec/desktop-network.md): `{ id, url, method?, headers }` and
/// its body; the response body follows through `fetch_read`. On the core's runtime, which
/// keeps the client and the open responses.
#[napi(js_name = "fetch_send")]
pub async fn fetch_send(request: Value, body: Uint8Array) -> Result<Value> {
    let app = app()?;
    let head: FetchRequest =
        serde_json::from_value(request).map_err(|_| fail("The request is not valid.".into()))?;
    let body = body.to_vec();
    to_js(rt::spawn(async move { app.fetches.send_request(head, body).await }).await.map_err(|e| fail(e.to_string()))?)
}

#[napi(js_name = "fetch_read")]
pub async fn fetch_read(id: String) -> Result<Buffer> {
    let app = app()?;
    let read = rt::spawn(async move { app.fetches.read(&id).await }).await.map_err(|e| fail(e.to_string()))?;
    js(read).map(Buffer::from)
}

#[napi(js_name = "fetch_cancel")]
pub fn fetch_cancel(id: String) -> Result<()> {
    app()?.fetches.cancel(&id);
    Ok(())
}

/// Updates and storage: the setting and what was found; electron-updater checks and
/// downloads (desktop-electron.md, Updates).
#[napi(js_name = "updates_get")]
pub fn updates_get() -> Result<Value> {
    let app = app()?;
    to_js(Ok(app.updates.info(app.version.clone(), app.package)))
}

/// Also answers the first-run question.
#[napi(js_name = "updates_set_mode")]
pub fn updates_set_mode(mode: String) -> Result<()> {
    let mode: Mode = serde_json::from_value(json!(mode)).map_err(|error| fail(error.to_string()))?;
    app()?.updates.set_mode(mode);
    Ok(())
}

/// Later in Ask me: the app's own checks no longer offer this version.
#[napi(js_name = "updates_skip")]
pub fn updates_skip(version: String) -> Result<()> {
    app()?.updates.change(|settings| settings.skipped = Some(version));
    Ok(())
}

fn apt_source() -> bool {
    Path::new(updates::APT_SOURCE).exists()
}

/// Whether the main process's own check is due (never before the first-run answer).
#[napi]
pub fn updates_due() -> Result<bool> {
    let app = app()?;
    Ok(app.updates.due(app.package, apt_source(), updates::now()))
}

/// What a check that found `latest` leads to: the status the page gets.
#[napi]
pub fn updates_found(latest: Option<String>, automatic: bool) -> Result<Value> {
    let app = app()?;
    to_js(Ok(app.updates.found(latest.as_deref(), &app.version, app.package, apt_source(), automatic)))
}

/// The main process's later steps: checking, downloading, ready, failed.
#[napi]
pub fn updates_status(status: Value) -> Result<()> {
    let status: Status = serde_json::from_value(status).map_err(|error| fail(error.to_string()))?;
    *app()?.updates.status.lock().unwrap() = status;
    Ok(())
}

/// Checks a downloaded update against its `.minisig`, the version the feed offered and the
/// release asset of the installed package; one that fails is deleted. `key` is another public
/// key, which only a development run passes (the end-to-end test).
#[napi]
pub async fn updates_verify(file: String, signature: String, version: String, key: Option<String>) -> Result<()> {
    let package = app()?.package;
    off_thread(move || {
        let key = key.as_deref().unwrap_or(updates::PUBLIC_KEY);
        let asset = updates::asset(package).ok_or("this package does not update itself")?;
        updates::verify(Path::new(&file), Path::new(&signature), key, &version, asset)
    })
    .await
}

/// The Store's package and an apt-managed `.deb` make no update request at all.
#[napi]
pub fn updates_system_managed() -> Result<bool> {
    Ok(updates::system_managed(app()?.package, apt_source()))
}

#[napi]
pub fn updates_download_url(version: Option<String>) -> Result<String> {
    Ok(updates::download_page(app()?.package, version.as_deref()))
}

/// How much the app keeps on disk, and Chromium's HTTP cache alone.
#[napi(js_name = "app_storage")]
pub async fn app_storage() -> Result<Value> {
    let app = app()?;
    let folders = [&app.shell.folders.config, &app.shell.folders.data, &app.shell.folders.cache]
        .map(PathBuf::from)
        .to_vec();
    to_js(Ok(off_thread(move || Ok(storage::usage(&folders, app.web_cache.as_deref()))).await?))
}

/// Clear all data, the app's own part (storage.rs, forget_app_data); the main process clears
/// the session's data.
#[napi(js_name = "clear_app_data")]
pub async fn clear_app_data() -> Result<()> {
    let app = app()?;
    off_thread(move || {
        storage::forget_app_data(
            &*app.shell,
            &app.grants,
            Some(&app.agents),
            Some(&app.keychain),
            Some(&app.updates),
            Some(&app.git),
        )
    })
    .await
}

#[napi(js_name = "system_region")]
pub fn system_region() -> Option<String> {
    system_region::system_region()
}

#[napi(js_name = "agent_probe")]
pub async fn agent_probe() -> Result<Value> {
    to_js(agents::agent_probe(&app()?.agents).await)
}

/// Starts the ticked agent `entry`; its messages come as `agent-message` events
/// `{ agent, index, message }`, `index` counting from 0 so the page keeps their order.
#[napi(js_name = "agent_start")]
pub async fn agent_start(entry: String) -> Result<Value> {
    let app = app()?;
    let shell = app.shell.clone();
    let next = std::sync::atomic::AtomicU64::new(0);
    let sink: agents::Sink = Arc::new(move |message: String| {
        let index = next.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        let agent = serde_json::from_str::<Value>(&message).ok().map(|line| line["agent"].clone());
        shell.emit("agent-message", json!({ "agent": agent, "index": index, "message": message }));
    });
    to_js(agents::agent_start(&app.agents, entry, sink).await)
}

#[napi(js_name = "agent_settings_get")]
pub fn agent_settings_get() -> Result<Value> {
    to_js(Ok(agents::agent_settings_get(&app()?.agents)))
}

/// Saved after the user allows a wider change in the shell's confirmation (`start`'s
/// `confirm`), shown in `language`.
#[napi(js_name = "agent_settings_set")]
pub async fn agent_settings_set(settings: Value, language: Option<String>) -> Result<Value> {
    let app = app()?;
    let shell: Arc<dyn Host> = app.shell.clone();
    to_js(agents::agent_settings_set(&app.agents, shell, settings, language).await)
}

#[napi(js_name = "agent_send")]
pub fn agent_send(agent: String, line: String) -> Result<()> {
    agents::agent_send(&app()?.agents, agent, line);
    Ok(())
}

#[napi(js_name = "agent_stop")]
pub fn agent_stop(agent: String) -> Result<()> {
    agents::agent_stop(&app()?.agents, agent);
    Ok(())
}
