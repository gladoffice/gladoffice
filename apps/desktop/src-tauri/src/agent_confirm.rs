// SPDX-License-Identifier: Apache-2.0
//! The native confirmation before the local agent settings widen what can be started
//! (docs/spec/ai-acp.md, Native confirmation): a dialog the operating system draws, asked
//! from `agent_settings_set` in Rust so page code cannot skip it. It names every agent the
//! new settings allow with its full command line. The page passes only its language code;
//! the words live here (`locales/<lang>.json`), English when a language or a key is missing.

use std::collections::HashMap;

use crate::local_agents::Allowed;

/// The dialog's words per interface language (zh-TW is generated from zh).
const LOCALES: &[(&str, &str)] = &[
    ("en", include_str!("../locales/en.json")),
    ("ar", include_str!("../locales/ar.json")),
    ("cs", include_str!("../locales/cs.json")),
    ("de", include_str!("../locales/de.json")),
    ("es", include_str!("../locales/es.json")),
    ("fr", include_str!("../locales/fr.json")),
    ("he", include_str!("../locales/he.json")),
    ("hi", include_str!("../locales/hi.json")),
    ("id", include_str!("../locales/id.json")),
    ("it", include_str!("../locales/it.json")),
    ("ja", include_str!("../locales/ja.json")),
    ("ko", include_str!("../locales/ko.json")),
    ("ms", include_str!("../locales/ms.json")),
    ("nl", include_str!("../locales/nl.json")),
    ("pl", include_str!("../locales/pl.json")),
    ("pt", include_str!("../locales/pt.json")),
    ("ru", include_str!("../locales/ru.json")),
    ("th", include_str!("../locales/th.json")),
    ("vi", include_str!("../locales/vi.json")),
    ("zh", include_str!("../locales/zh.json")),
    ("zh-TW", include_str!("../locales/zh-TW.json")),
];

fn table(language: &str) -> Option<HashMap<String, String>> {
    let (_, text) = LOCALES.iter().find(|(code, _)| *code == language)?;
    serde_json::from_str(text).ok()
}

/// What the dialog shows.
#[derive(Debug, PartialEq)]
pub struct Text {
    pub title: String,
    pub message: String,
    pub allow: String,
    pub cancel: String,
}

/// A command line as it is, with every control or bidirectional formatting character
/// shown as `\u{…}`, so a custom command cannot draw extra lines or reorder the text.
fn visible(line: &str) -> String {
    line.chars()
        .map(|c| {
            let hidden = c.is_control()
                || matches!(c, '\u{061C}' | '\u{200E}' | '\u{200F}' | '\u{2028}' | '\u{2029}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}');
            if hidden {
                format!("\\u{{{:04x}}}", c as u32)
            } else {
                c.to_string()
            }
        })
        .collect()
}

/// The dialog in `language` (an @gladoffice/i18n code) for what the settings will allow.
pub fn text(language: Option<&str>, allowed: &[Allowed]) -> Text {
    let english = table("en").expect("locales/en.json holds the dialog's words");
    let chosen = language.and_then(table).unwrap_or_default();
    let word = |key: &str| {
        chosen.get(key).filter(|value| !value.trim().is_empty()).or_else(|| english.get(key)).cloned().unwrap_or_default()
    };
    let custom = word("customAgent");
    let rows: Vec<String> = allowed
        .iter()
        .map(|agent| format!("• {}: {}", agent.name.as_deref().unwrap_or(&custom), visible(&agent.line)))
        .collect();
    Text {
        title: word("title"),
        message: format!("{}\n\n{}\n\n{}", word("lead"), rows.join("\n"), word("warning")),
        allow: word("allow"),
        cancel: word("cancel"),
    }
}

/// Shows the dialog and waits for the user's answer; only Allow answers true. Cancel is
/// the first button, the default on Windows and macOS. GTK (Linux) answers Cancel for its
/// second button and for Escape alike, so there Allow is the first (OK) button.
pub fn ask(app: &tauri::AppHandle, window: &tauri::Window, language: Option<&str>, allowed: &[Allowed]) -> bool {
    use rfd::{AsyncMessageDialog, MessageButtons, MessageDialogResult, MessageLevel};

    let Text { title, message, allow, cancel } = text(language, allowed);
    if allow == cancel {
        return false;
    }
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

#[cfg(test)]
mod tests {
    use super::*;

    fn agent(id: &str, name: Option<&str>, line: &str) -> Allowed {
        Allowed { id: id.into(), name: name.map(Into::into), line: line.into() }
    }

    #[test]
    fn the_confirmation_lists_names_and_full_command_lines_with_control_characters_escaped() {
        let allowed = [
            agent("copilot", Some("GitHub Copilot CLI"), "copilot --acp --stdio"),
            agent("custom", None, "\"/opt/my agent\" --acp\n• Codex: codex-acp\u{202E}x"),
        ];
        let shown = text(Some("en"), &allowed);
        assert_eq!(shown.title, "Allow local AI agents?");
        assert_eq!((shown.allow.as_str(), shown.cancel.as_str()), ("Allow", "Cancel"));
        assert_eq!(
            shown.message,
            "GladOffice will be able to start these programs on this computer:\n\n\
             • GitHub Copilot CLI: copilot --acp --stdio\n\
             • Custom agent: \"/opt/my agent\" --acp\\u{000a}• Codex: codex-acp\\u{202e}x\n\n\
             They run with your account and can change your documents. Allow only programs you trust."
        );
        // an unknown or absent language is English
        assert_eq!(text(Some("xx"), &allowed), shown);
        assert_eq!(text(None, &allowed), shown);
    }

    #[test]
    fn every_confirmation_locale_has_the_english_keys() {
        let english = table("en").unwrap();
        let mut keys: Vec<&String> = english.keys().collect();
        keys.sort();
        assert_eq!(keys, ["allow", "cancel", "customAgent", "lead", "title", "warning"]);
        for (code, _) in LOCALES {
            let words = table(code).unwrap_or_else(|| panic!("locales/{code}.json is a JSON object of strings"));
            for key in english.keys() {
                assert!(words.get(key).is_some_and(|w| !w.trim().is_empty()), "{code} lacks {key}");
            }
            assert_ne!(words["allow"], words["cancel"], "{code}: Allow and Cancel must differ");
        }
    }
}
