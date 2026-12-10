// SPDX-License-Identifier: Apache-2.0
//! What the core needs from the shell around it (docs/spec/desktop-electron.md, Rust layout):
//! the app's folders, the web build's files, events to the page and the one native dialog
//! the core asks for itself. The Tauri shell and the Node addon each give one.
use std::path::PathBuf;
use std::sync::{Arc, OnceLock};

use serde_json::Value;

pub trait Host: Send + Sync {
    /// The app's settings (`last-folder.json`, `git-folders.json`, `local-agents.json`, …).
    fn config_dir(&self) -> Option<PathBuf>;
    /// The app's data (`granted-paths.json`, the agents' working folder).
    fn data_dir(&self) -> Option<PathBuf>;
    /// What can be made again (OCR's unpacked language data).
    fn cache_dir(&self) -> Option<PathBuf>;
    /// Where a dialog starts when nothing else says (docs/spec/desktop.md, Dialog start folder).
    fn documents_dir(&self) -> Option<PathBuf>;
    fn home_dir(&self) -> Option<PathBuf>;
    /// The folders that may hold the bundled native libraries, in the order they are tried.
    fn resources(&self) -> Vec<PathBuf> {
        beside_executable()
    }
    /// A file of the web build by its path (OCR's language data, `pdf/tessdata/…`).
    fn asset(&self, path: &str) -> Option<Vec<u8>>;
    /// The web build's file paths; empty when the shell serves none (a development run).
    fn asset_paths(&self) -> Vec<String>;
    /// An event for the main window's page.
    fn emit(&self, event: &str, payload: Value);
    /// Shows the local agents' confirmation and waits; only Allow answers true
    /// (docs/spec/ai-acp.md, Native confirmation).
    fn confirm(&self, text: &Confirmation) -> bool;
}

/// What the local agents' confirmation shows (agent_confirm.rs).
#[derive(Debug, PartialEq)]
pub struct Confirmation {
    pub title: String,
    pub message: String,
    pub allow: String,
    pub cancel: String,
}

static HOST: OnceLock<Arc<dyn Host>> = OnceLock::new();

/// Once, at start: the modules that run without a caller's context (OCR's data and
/// progress, the native libraries' folders) find the shell here.
pub fn install(host: Arc<dyn Host>) {
    let _ = HOST.set(host);
}

pub fn get() -> Option<&'static Arc<dyn Host>> {
    HOST.get()
}

/// Tauri's resource folder relative to its executable: beside it on Windows, the package's
/// lib folder on Linux, Resources in a macOS bundle.
pub fn beside_executable() -> Vec<PathBuf> {
    let Some(dir) = std::env::current_exe().ok().and_then(|exe| exe.parent().map(PathBuf::from)) else {
        return Vec::new();
    };
    vec![dir.clone(), dir.join("../lib/gladoffice"), dir.join("../Resources")]
}

/// The folders a bundled library is looked for in: the shell's, or beside the executable
/// before one is installed (the tests).
pub fn resource_folders() -> Vec<PathBuf> {
    get().map_or_else(beside_executable, |host| host.resources())
}
