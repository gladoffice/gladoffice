// SPDX-License-Identifier: Apache-2.0
//! The local agents the user turned on (docs/spec/ai-acp.md, Turning local agents on): the
//! switch, the ticked agents and the custom command line, kept in the app's own settings
//! file (`local-agents.json`), read and written only here. The page names an agent by its
//! id; its program comes from these settings and the shared list
//! (`@gladoffice/bridge-protocol`'s `local-agents.json`), never from the page.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// The shared list of built-in agents: id, name, program, arguments.
const LIST: &str = include_str!("../../../../packages/bridge-protocol/src/local-agents.json");
/// The custom agent's id; its program is the user's command line.
pub const CUSTOM: &str = "custom";
/// The longest custom command line (`MAX_CUSTOM_COMMAND`).
const MAX_CUSTOM: usize = 1024;

#[derive(Deserialize)]
struct Builtin {
    id: String,
    command: String,
    args: Vec<String>,
}

fn builtins() -> Vec<Builtin> {
    serde_json::from_str(LIST).expect("local-agents.json is the shared agent list")
}

/// Every id of the list, the custom agent last.
pub fn ids() -> Vec<String> {
    let mut ids: Vec<String> = builtins().into_iter().map(|agent| agent.id).collect();
    ids.push(CUSTOM.into());
    ids
}

/// `LocalAgentSettings`: off by default, nothing ticked.
#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
pub struct Settings {
    pub enabled: bool,
    pub agents: Vec<String>,
    pub custom: String,
}

impl Settings {
    /// Whatever a file or the page holds: unknown ids dropped, off unless `true`.
    pub fn normalized(value: &Value) -> Settings {
        let known = ids();
        let mut agents: Vec<String> = Vec::new();
        for id in value.get("agents").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str) {
            if known.iter().any(|k| k == id) && !agents.iter().any(|a| a == id) {
                agents.push(id.to_string());
            }
        }
        let custom = value.get("custom").and_then(Value::as_str).filter(|c| c.chars().count() <= MAX_CUSTOM).unwrap_or("");
        Settings { enabled: value.get("enabled") == Some(&Value::Bool(true)), agents, custom: custom.to_string() }
    }

    /// The program of an agent these settings allow now (on and ticked).
    pub fn run(&self, id: &str) -> Option<(String, Vec<String>)> {
        if !self.enabled || !self.agents.iter().any(|a| a == id) {
            return None;
        }
        if id == CUSTOM {
            let mut words = split_command_line(&self.custom)?.into_iter();
            let program = words.next().filter(|p| !p.is_empty())?;
            return Some((program, words.collect()));
        }
        builtins().into_iter().find(|agent| agent.id == id).map(|agent| (agent.command, agent.args))
    }
}

/// A command line split into words like a shell, without expanding anything (the page's
/// `splitCommandLine`): whitespace separates words, single quotes keep everything, double
/// quotes keep spaces (a backslash there escapes `"` and `\`), a backslash outside quotes
/// escapes the next character. None for an unterminated quote.
pub fn split_command_line(line: &str) -> Option<Vec<String>> {
    let mut words = Vec::new();
    let mut word = String::new();
    let mut in_word = false;
    let mut quote: Option<char> = None;
    let mut chars = line.chars().peekable();
    while let Some(c) = chars.next() {
        match quote {
            Some('\'') => {
                if c == '\'' {
                    quote = None;
                } else {
                    word.push(c);
                }
            }
            Some(_) => {
                if c == '"' {
                    quote = None;
                } else if c == '\\' && matches!(chars.peek(), Some('"') | Some('\\')) {
                    word.push(chars.next().unwrap());
                } else {
                    word.push(c);
                }
            }
            None if c == '\'' || c == '"' => {
                quote = Some(c);
                in_word = true;
            }
            None if c == '\\' && chars.peek().is_some() => {
                word.push(chars.next().unwrap());
                in_word = true;
            }
            None if c.is_whitespace() => {
                if in_word {
                    words.push(std::mem::take(&mut word));
                }
                in_word = false;
            }
            None => {
                word.push(c);
                in_word = true;
            }
        }
    }
    if quote.is_some() {
        return None;
    }
    if in_word {
        words.push(word);
    }
    Some(words)
}

/// The settings and their file; the app's commands are the only way in.
pub struct Store {
    file: Option<PathBuf>,
    settings: Mutex<Settings>,
}

impl Store {
    /// A missing or unreadable file is off.
    pub fn load(file: Option<PathBuf>) -> Store {
        let settings = file
            .as_deref()
            .and_then(|f| std::fs::read(f).ok())
            .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
            .map(|value| Settings::normalized(&value))
            .unwrap_or_default();
        Store { file, settings: Mutex::new(settings) }
    }

    pub fn get(&self) -> Settings {
        self.settings.lock().unwrap().clone()
    }

    /// Saves the settings as the user set them (normalized), and answers them.
    pub fn set(&self, value: &Value) -> Result<Settings, String> {
        let next = Settings::normalized(value);
        if let Some(file) = &self.file {
            save(file, &next)?;
        }
        *self.settings.lock().unwrap() = next.clone();
        Ok(next)
    }
}

fn save(file: &Path, settings: &Settings) -> Result<(), String> {
    let bytes = serde_json::to_vec(settings).map_err(|e| e.to_string())?;
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    crate::write_atomically(file, &bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn local_agent_settings_are_off_by_default_and_saved_normalized() {
        let dir = std::env::temp_dir().join(format!("gladoffice-local-agents-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let file = dir.join("config").join("local-agents.json");
        let store = Store::load(Some(file.clone()));
        assert_eq!(store.get(), Settings::default());
        assert!(!store.get().enabled);
        assert_eq!(ids(), ["codex", "copilot", "cursor", "opencode", "kimi", "custom"]);

        // anything the page sends is normalized before it is kept
        let saved = store
            .set(&json!({ "enabled": true, "agents": ["opencode", "bash", "opencode", "custom", 3], "custom": "qodercli --acp", "extra": 1 }))
            .unwrap();
        assert_eq!(saved, Settings { enabled: true, agents: vec!["opencode".into(), "custom".into()], custom: "qodercli --acp".into() });
        assert_eq!(Store::load(Some(file.clone())).get(), saved, "kept across a restart");
        assert!(!Settings::normalized(&json!({ "enabled": "yes" })).enabled);
        assert_eq!(Settings::normalized(&json!({ "custom": "x".repeat(1025) })).custom, "");
        assert_eq!(Store::load(None).get(), Settings::default());
        std::fs::write(&file, b"not json").unwrap();
        assert_eq!(Store::load(Some(file)).get(), Settings::default());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_command_line_splits_like_the_pages() {
        let split = |line: &str| split_command_line(line).map(|w| w.join("|"));
        assert_eq!(split("qodercli --acp").unwrap(), "qodercli|--acp");
        assert_eq!(split(r#"  "/a b/c" 'it''s' x\ y "q\"t" $HOME *  "#).unwrap(), r#"/a b/c|its|x y|q"t|$HOME|*"#);
        assert_eq!(split_command_line("''").unwrap(), vec![String::new()]);
        assert_eq!(split_command_line("").unwrap(), Vec::<String>::new());
        assert_eq!(split_command_line("\"open"), None);
        assert_eq!(split_command_line("'open"), None);

        let on = Settings { enabled: true, agents: vec!["opencode".into(), "custom".into()], custom: "\"/opt/my agent\" --acp".into() };
        assert_eq!(on.run("opencode"), Some(("opencode".into(), vec!["acp".into()])));
        assert_eq!(on.run("custom"), Some(("/opt/my agent".into(), vec!["--acp".into()])));
        assert_eq!(on.run("codex"), None, "not ticked");
        assert_eq!(on.run("bash"), None);
        assert_eq!(Settings { enabled: false, ..on.clone() }.run("opencode"), None);
        assert_eq!(Settings { custom: "  ".into(), ..on.clone() }.run("custom"), None);
        assert_eq!(Settings { custom: "\"open".into(), ..on }.run("custom"), None);
    }
}
