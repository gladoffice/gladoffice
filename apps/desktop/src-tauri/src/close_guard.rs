// SPDX-License-Identifier: Apache-2.0
//! The window's close, however it is asked for (the shell's Close button, Alt+F4, the macOS
//! window button, the taskbar): when the page has armed the guard, every request is held
//! and the page is told once (`close-requested`), so a git version a save is still making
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
    /// Whether this close request is held for the page (only when the page armed the guard),
    /// and whether it is the first, which tells the page and starts the fallback. Every
    /// later request is held too: the page's own close destroys the window, which asks
    /// nothing.
    fn hold(&self, label: &str) -> Option<bool> {
        (label == "main" && self.armed.load(Ordering::SeqCst)).then(|| !self.closing.swap(true, Ordering::SeqCst))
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
    let Some(first) = window.state::<CloseGuard>().hold(window.label()) else { return };
    api.prevent_close();
    if !first {
        return;
    }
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
    fn every_close_request_waits_for_the_pages_pending_version() {
        let guard = CloseGuard::default();
        assert_eq!(guard.hold("main"), None, "a page that did not arm the guard closes at once");
        guard.armed.store(true, Ordering::SeqCst);
        assert_eq!(guard.hold("other"), None, "only the main window");
        assert_eq!(guard.hold("main"), Some(true), "the first request waits for the page");
        assert_eq!(guard.hold("main"), Some(false), "a second one (Alt+F4 twice) waits too");
        guard.page_loading();
        assert_eq!(guard.hold("main"), None, "a reloaded page arms it again");
    }
}
