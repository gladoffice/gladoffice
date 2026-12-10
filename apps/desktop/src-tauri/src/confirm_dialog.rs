// SPDX-License-Identifier: Apache-2.0
//! The local agents' confirmation drawn by the operating system (docs/spec/ai-acp.md, Native
//! confirmation); its words come from the core (agent_confirm.rs).
use gladoffice_desktop_core::agent_confirm::Text;

/// Shows the dialog and waits for the user's answer; only Allow answers true. Cancel is
/// the first button, the default on Windows and macOS. GTK (Linux) answers Cancel for its
/// second button and for Escape alike, so there Allow is the first (OK) button.
pub fn ask(app: &tauri::AppHandle, window: &tauri::WebviewWindow, text: &Text) -> bool {
    use rfd::{AsyncMessageDialog, MessageButtons, MessageDialogResult, MessageLevel};

    let Text { title, message, allow, cancel } = text;
    let (title, message, allow, cancel) = (title.clone(), message.clone(), allow.clone(), cancel.clone());
    #[cfg(any(windows, target_os = "macos"))]
    let buttons = MessageButtons::OkCancelCustom(cancel, allow.clone());
    #[cfg(not(any(windows, target_os = "macos")))]
    let buttons = MessageButtons::OkCancelCustom(allow.clone(), cancel);
    let (answer, answered) = std::sync::mpsc::channel();
    #[cfg(any(windows, target_os = "macos"))]
    let parent = window.clone();
    #[cfg(not(any(windows, target_os = "macos")))]
    let _ = window;
    // built on the main thread like the dialog plugin's own message dialog
    let shown = app.run_on_main_thread(move || {
        let dialog = AsyncMessageDialog::new()
            .set_level(MessageLevel::Warning)
            .set_title(title)
            .set_description(message)
            .set_buttons(buttons);
        #[cfg(any(windows, target_os = "macos"))]
        let dialog = dialog.set_parent(&parent);
        let pending = dialog.show();
        std::thread::spawn(move || {
            let _ = answer.send(tauri::async_runtime::block_on(pending));
        });
    });
    if shown.is_err() {
        return false;
    }
    match answered.recv() {
        Ok(MessageDialogResult::Custom(pressed)) => pressed == allow,
        #[cfg(not(any(windows, target_os = "macos")))]
        Ok(MessageDialogResult::Ok) => true,
        _ => false,
    }
}
