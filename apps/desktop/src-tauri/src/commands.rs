// SPDX-License-Identifier: Apache-2.0
//! The Tauri commands that call the core (gladoffice-desktop-core): each takes the app's state
//! and the request apart and hands the core plain values (desktop-electron.md, Rust layout).
use std::sync::Arc;

use gladoffice_desktop_core::git_folder::{self, Comparison, GitFolders, Version};
use gladoffice_desktop_core::{package_folders, system_region, Grants};
use tauri::ipc::{Request, Response};
use tauri::State;

use crate::{body_bytes, percent_decode};

/// The folder dialog runs here, not in the webview, so Rust records the folder picked.
#[cfg(desktop)]
#[tauri::command]
pub async fn pick_folder(
    app: tauri::AppHandle,
    window: tauri::Window,
    shell: State<'_, crate::TauriHost>,
    grants: State<'_, Grants>,
    // the document Keep history in a folder… is for: only where the dialog starts, never a
    // grant (docs/spec/desktop.md, Dialog start folder)
    current_path: Option<String>,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;
    let mut dialog = app.dialog().file();
    // without a document the start stays the system's, as for a document folder's Save As
    if let Some(folder) = current_path
        .as_deref()
        .and_then(|current| gladoffice_desktop_core::start_folder::start_beside(shell.inner(), &grants, current))
    {
        dialog = dialog.set_directory(folder);
    }
    #[cfg(any(windows, target_os = "macos"))]
    let dialog = dialog.set_parent(&window);
    #[cfg(not(any(windows, target_os = "macos")))]
    let _ = &window;
    let path = dialog.blocking_pick_folder().and_then(crate::chosen);
    if let Some(path) = &path {
        grants.grant_folder(path);
    }
    Ok(path)
}

#[cfg(mobile)]
#[tauri::command]
pub fn pick_folder() -> Result<Option<String>, String> {
    Err("The mobile app has no folder dialog.".into())
}

#[tauri::command]
pub fn list_dir(
    grants: State<'_, Grants>,
    path: String,
    limit: Option<usize>,
) -> Result<Vec<package_folders::Entry>, String> {
    package_folders::list_dir(&grants, path, limit)
}

#[tauri::command]
pub fn file_size(grants: State<'_, Grants>, path: String) -> Result<Option<u64>, String> {
    package_folders::file_size(&grants, path)
}

#[tauri::command]
pub fn read_file_range(grants: State<'_, Grants>, path: String, offset: u64, length: u64) -> Result<Response, String> {
    package_folders::read_file_range(&grants, path, offset, length).map(Response::new)
}

#[tauri::command]
pub fn make_dir(grants: State<'_, Grants>, path: String) -> Result<(), String> {
    package_folders::make_dir(&grants, path)
}

#[tauri::command]
pub fn remove_path(
    grants: State<'_, Grants>,
    path: String,
    kind: Option<String>,
    root: Option<String>,
) -> Result<(), String> {
    package_folders::remove_path(&grants, path, kind, root)
}

#[tauri::command]
pub fn system_region() -> Option<String> {
    system_region::system_region()
}

type Git<'a> = State<'a, Arc<GitFolders>>;

#[tauri::command]
pub fn git_folders(git: Git<'_>) -> Vec<String> {
    git_folder::git_folders(&git)
}

#[tauri::command]
pub async fn git_folder_enable(
    git: Git<'_>,
    grants: State<'_, Grants>,
    folder: String,
    document: String,
) -> Result<String, String> {
    git_folder::git_folder_enable(&git, &grants, folder, document).await
}

#[tauri::command]
pub fn git_folder_disable(grants: State<'_, Grants>, git: Git<'_>, path: String) -> Result<Option<String>, String> {
    git_folder::git_folder_disable(&grants, &git, path)
}

#[tauri::command]
pub fn git_folder_of(git: Git<'_>, path: String) -> Option<String> {
    git_folder::git_folder_of(&git, path)
}

/// A request header, percent-encoded by the page.
fn header(request: &Request<'_>, name: &str) -> Result<String, String> {
    let value = request.headers().get(name).and_then(|value| value.to_str().ok()).ok_or("The request is incomplete.")?;
    percent_decode(value)
}

/// What a save's files (the body) change against the last version; the path is a header.
#[tauri::command]
pub async fn git_changes(git: Git<'_>, grants: State<'_, Grants>, request: Request<'_>) -> Result<Vec<String>, String> {
    let path = header(&request, "path")?;
    let body = body_bytes(request.body()).unwrap_or_default();
    git_folder::git_changes(&git, &grants, path, &body).await
}

/// The path and message are percent-encoded headers; the body is the save's files, framed.
#[tauri::command]
pub async fn git_commit(
    git: Git<'_>,
    grants: State<'_, Grants>,
    request: Request<'_>,
) -> Result<Option<String>, String> {
    let (path, message) = (header(&request, "path")?, header(&request, "message")?);
    let body = body_bytes(request.body()).unwrap_or_default();
    git_folder::git_commit(&git, &grants, path, message, &body).await
}

#[tauri::command]
pub async fn git_log(git: Git<'_>, grants: State<'_, Grants>, path: String) -> Result<Vec<Version>, String> {
    git_folder::git_log(&git, &grants, path).await
}

#[tauri::command]
pub async fn git_read(
    git: Git<'_>,
    grants: State<'_, Grants>,
    path: String,
    version: String,
    entries: Option<Vec<String>>,
) -> Result<Response, String> {
    git_folder::git_read(&git, &grants, path, version, entries).await.map(Response::new)
}

#[tauri::command]
pub async fn git_compare(
    git: Git<'_>,
    grants: State<'_, Grants>,
    path: String,
    version: String,
) -> Result<Comparison, String> {
    git_folder::git_compare(&git, &grants, path, version).await
}

#[tauri::command]
pub async fn git_set_note(
    git: Git<'_>,
    grants: State<'_, Grants>,
    path: String,
    version: String,
    note: String,
) -> Result<(), String> {
    git_folder::git_set_note(&git, &grants, path, version, note).await
}

#[cfg(desktop)]
pub mod agents {
    use std::sync::Arc;

    use gladoffice_desktop_core::agents::{self, Agents, Found, Started};
    use gladoffice_desktop_core::local_agents::Settings;
    use tauri::State;

    #[tauri::command]
    pub async fn agent_probe(agents: State<'_, Arc<Agents>>) -> Result<Found, String> {
        agents::agent_probe(&agents).await
    }

    /// The agent's lines and its end come on `channel`.
    #[tauri::command]
    pub async fn agent_start(
        agents: State<'_, Arc<Agents>>,
        entry: String,
        channel: tauri::ipc::Channel<String>,
    ) -> Result<Started, String> {
        let sink: agents::Sink = Arc::new(move |text| {
            let _ = channel.send(text);
        });
        agents::agent_start(&agents, entry, sink).await
    }

    #[tauri::command]
    pub fn agent_settings_get(agents: State<'_, Arc<Agents>>) -> Settings {
        agents::agent_settings_get(&agents)
    }

    /// The confirmation is shown on the main window, the only one that may call this.
    #[tauri::command]
    pub async fn agent_settings_set(
        shell: State<'_, crate::TauriHost>,
        agents: State<'_, Arc<Agents>>,
        settings: serde_json::Value,
        language: Option<String>,
    ) -> Result<Settings, String> {
        let shell: Arc<dyn gladoffice_desktop_core::Host> = Arc::new(shell.inner().clone());
        agents::agent_settings_set(&agents, shell, settings, language).await
    }

    #[tauri::command]
    pub fn agent_send(agents: State<'_, Arc<Agents>>, agent: String, line: String) {
        agents::agent_send(&agents, agent, line);
    }

    #[tauri::command]
    pub fn agent_stop(agents: State<'_, Arc<Agents>>, agent: String) {
        agents::agent_stop(&agents, agent);
    }
}

#[cfg(mobile)]
pub mod agents {
    const NO_AGENT_HOST: &str = "The mobile app has no agent host.";

    #[tauri::command]
    pub fn agent_probe() -> Result<(), String> {
        Err(NO_AGENT_HOST.into())
    }

    #[tauri::command]
    pub fn agent_start() -> Result<(), String> {
        Err(NO_AGENT_HOST.into())
    }

    #[tauri::command]
    pub fn agent_send() -> Result<(), String> {
        Err(NO_AGENT_HOST.into())
    }

    #[tauri::command]
    pub fn agent_stop() -> Result<(), String> {
        Err(NO_AGENT_HOST.into())
    }

    #[tauri::command]
    pub fn agent_settings_get() -> Result<(), String> {
        Err(NO_AGENT_HOST.into())
    }

    #[tauri::command]
    pub fn agent_settings_set() -> Result<(), String> {
        Err(NO_AGENT_HOST.into())
    }
}
