// SPDX-License-Identifier: Apache-2.0
//! The window's close, however it is asked for (the shell's Close button, Alt+F4, the macOS
//! window button, the taskbar): when the page has armed the guard, the first request is
//! held and the page is told (`close-requested`), so a git version a save is still making
//! is made first (docs/spec/git-folder.md, Saving). The page then closes the window with
//! `close_window_now`; if it never does (a hung page), the window goes after `FALLBACK`.
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use tauri::{Emitter, Manager, State, WebviewWindow, Window, WindowEvent};

/// Longer than the page's own wait (10 s), so the page decides when it can.
pub const FALLBACK: Duration = Duration::from_secs(12);

#[derive(Default)]
pub struct CloseGuard {
    armed: AtomicBool,
    closing: AtomicBool,
}

impl CloseGuard {
    /// Whether this close request is held for the page: only when the page armed the guard,
    /// and only the first one, so a second request (or the page's own close) goes through.
    fn hold(&self, label: &str) -> bool {
        label == "main" && self.armed.load(Ordering::SeqCst) && !self.closing.swap(true, Ordering::SeqCst)
    }

    /// A reloaded page arms the guard again if it still needs it.
    pub fn page_loading(&self) {
        self.armed.store(false, Ordering::SeqCst);
        self.closing.store(false, Ordering::SeqCst);
    }
}

/// The app's window event hook for close requests.
pub fn on_window_event(window: &Window, event: &WindowEvent) {
    let WindowEvent::CloseRequested { api, .. } = event else { return };
    if !window.state::<CloseGuard>().hold(window.label()) {
        return;
    }
    api.prevent_close();
    let _ = window.emit("close-requested", ());
    let window = window.clone();
    std::thread::spawn(move || {
        std::thread::sleep(FALLBACK);
        let _ = window.destroy();
    });
}

/// The page holds the window's close until its pending versions are made.
#[tauri::command]
pub fn close_guard_arm(guard: State<'_, CloseGuard>) {
    guard.armed.store(true, Ordering::SeqCst);
}

/// The page is ready: the window goes now.
#[tauri::command]
pub fn close_window_now(window: WebviewWindow) -> Result<(), String> {
    window.destroy().map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_close_request_is_held_once_for_the_pages_pending_version() {
        let guard = CloseGuard::default();
        assert!(!guard.hold("main"), "a page that did not arm the guard closes at once");
        guard.armed.store(true, Ordering::SeqCst);
        assert!(!guard.hold("other"), "only the main window");
        assert!(guard.hold("main"), "the first request waits for the page");
        assert!(!guard.hold("main"), "a second request goes through");
        guard.page_loading();
        assert!(!guard.hold("main"), "a reloaded page arms it again");
    }
}
