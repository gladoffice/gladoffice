// SPDX-License-Identifier: Apache-2.0
//! The desktop app as a bridge endpoint (docs/spec/browser-bridge.md, Desktop endpoint):
//! where it listens and publishes itself, the NDJSON framing of hop B, and the routing
//! between socket clients and the page. No Tauri and no I/O here, so it runs under
//! `cargo test`; `bridge_server.rs` connects it to sockets and the webview.
use std::collections::HashMap;
use std::ffi::OsString;
use std::path::{Path, PathBuf};

use serde_json::{json, Value};

/// `PROTOCOL_VERSION` of @gladoffice/bridge-protocol.
pub const PROTOCOL_VERSION: u64 = 1;
/// `MAX_MESSAGE_BYTES`: the largest message, as UTF-8 JSON text.
pub const MAX_MESSAGE_BYTES: usize = 96 * 1024 * 1024;
/// The endpoint kind this app serves.
pub const KIND: &str = "desktop";
/// Shown to clients choosing an app (`live status`).
pub const LABEL: &str = "GladOffice desktop";
/// The one page the desktop app has: its main window.
pub const PAGE_ID: &str = "main";
/// Messages queued for a page that is still loading; more are refused like a missing page.
pub const MAX_QUEUED: usize = 64;

/// What a socket client may send toward the page; the rest belongs to other hops.
const FROM_CLIENT: [&str; 7] = [
    "hello",
    "list_tools",
    "call",
    "cancel",
    "bye",
    "pages",
    "open_check",
];

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Os {
    Linux,
    Mac,
    Windows,
}

impl Os {
    pub fn current() -> Os {
        if cfg!(windows) {
            Os::Windows
        } else if cfg!(target_os = "macos") {
            Os::Mac
        } else {
            Os::Linux
        }
    }
}

/// The home directory the CLI uses: `GLADOFFICE_HOME`, else the user's home.
pub fn home(var: &dyn Fn(&str) -> Option<OsString>, os: Os) -> PathBuf {
    let non_empty = |name: &str| var(name).filter(|value| !value.is_empty());
    non_empty("GLADOFFICE_HOME")
        .or_else(|| {
            non_empty(if os == Os::Windows {
                "USERPROFILE"
            } else {
                "HOME"
            })
        })
        .map(PathBuf::from)
        .unwrap_or_default()
}

/// `endpointDirectory()`: Linux `$XDG_RUNTIME_DIR/gladoffice` (else
/// `~/.cache/gladoffice/run`), macOS `~/Library/Caches/GladOffice/run`, Windows
/// `%LOCALAPPDATA%\GladOffice\run` (manifests only; the socket is a named pipe).
pub fn endpoint_directory(os: Os, var: &dyn Fn(&str) -> Option<OsString>, home: &Path) -> PathBuf {
    let non_empty = |name: &str| {
        var(name)
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
    };
    match os {
        Os::Windows => non_empty("LOCALAPPDATA")
            .unwrap_or_else(|| home.join("AppData").join("Local"))
            .join("GladOffice")
            .join("run"),
        Os::Mac => home
            .join("Library")
            .join("Caches")
            .join("GladOffice")
            .join("run"),
        Os::Linux => match non_empty("XDG_RUNTIME_DIR") {
            Some(runtime) => runtime.join("gladoffice"),
            None => home.join(".cache").join("gladoffice").join("run"),
        },
    }
}

/// The pipe name's user part, as `endpointAddress` writes it.
pub fn safe_user(user: &str) -> String {
    let safe: String = user
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') {
                c
            } else {
                '_'
            }
        })
        .take(64)
        .collect();
    if safe.is_empty() {
        "user".into()
    } else {
        safe
    }
}

/// `endpointAddress(dir, 'desktop', pid)`: `<dir>/desktop-<pid>.sock`, or on Windows the
/// pipe `\\.\pipe\gladoffice-<user>-desktop-<pid>`.
pub fn endpoint_address(os: Os, dir: &Path, pid: u32, user: &str) -> OsString {
    match os {
        Os::Windows => format!(r"\\.\pipe\gladoffice-{}-{KIND}-{pid}", safe_user(user)).into(),
        _ => dir.join(format!("{KIND}-{pid}.sock")).into_os_string(),
    }
}

pub fn manifest_path(dir: &Path, pid: u32) -> PathBuf {
    dir.join(format!("{KIND}-{pid}.json"))
}

/// Create the directory user-only (0700). On Unix it must be a real directory this user
/// owns, and a looser mode is tightened: another user's directory would reach the socket.
pub fn ensure_directory(dir: &Path) -> std::io::Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::{DirBuilderExt, MetadataExt, PermissionsExt};
        std::fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(dir)?;
        let info = std::fs::symlink_metadata(dir)?;
        let refuse = |why: &str| {
            std::io::Error::new(
                std::io::ErrorKind::PermissionDenied,
                format!("{} {why}", dir.display()),
            )
        };
        if !info.is_dir() {
            return Err(refuse("is not a directory."));
        }
        // SAFETY: getuid has no preconditions and cannot fail.
        if info.uid() != unsafe { libc::getuid() } {
            return Err(refuse("belongs to another user."));
        }
        if info.mode() & 0o077 != 0 {
            std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700))?;
        }
        Ok(())
    }
    #[cfg(not(unix))]
    std::fs::create_dir_all(dir)
}

/// Publish the endpoint once it listens: `{kind, pid, startedAt, label}`, written whole
/// (a temporary file renamed over it), mode 0600.
pub fn write_manifest(dir: &Path, pid: u32, started_at: u64) -> std::io::Result<PathBuf> {
    let target = manifest_path(dir, pid);
    let temporary = dir.join(format!("{KIND}-{pid}.json.{pid}.tmp"));
    let text =
        json!({ "kind": KIND, "pid": pid, "startedAt": started_at, "label": LABEL }).to_string();
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    std::io::Write::write_all(&mut options.open(&temporary)?, text.as_bytes())?;
    std::fs::rename(&temporary, &target)?;
    Ok(target)
}

/// Remove the manifest and the socket file (on exit, and before binding in case an
/// earlier process with this pid left them).
pub fn remove_endpoint(dir: &Path, pid: u32) {
    let _ = std::fs::remove_file(manifest_path(dir, pid));
    let _ = std::fs::remove_file(dir.join(format!("{KIND}-{pid}.sock")));
}

/// A line longer than the limit: the connection ends with `bye too-large`.
#[derive(Debug, PartialEq, Eq)]
pub struct TooLarge;

/// Splits a byte stream into NDJSON lines (`createLineDecoder`): a line may arrive in any
/// number of reads, a carriage return before the newline is dropped, empty lines are
/// skipped, and a line over the limit is reported once, after which the decoder stops.
pub struct LineDecoder {
    buffer: Vec<u8>,
    max: usize,
    stopped: bool,
}

impl LineDecoder {
    pub fn new(max: usize) -> Self {
        LineDecoder {
            buffer: Vec::new(),
            max,
            stopped: false,
        }
    }

    pub fn push(&mut self, mut bytes: &[u8]) -> Vec<Result<Vec<u8>, TooLarge>> {
        let mut lines = Vec::new();
        while !self.stopped && !bytes.is_empty() {
            let end = bytes.iter().position(|&b| b == b'\n');
            let piece = &bytes[..end.unwrap_or(bytes.len())];
            if self.buffer.len() + piece.len() > self.max + 1 {
                self.stopped = true;
                self.buffer = Vec::new();
                lines.push(Err(TooLarge));
                break;
            }
            self.buffer.extend_from_slice(piece);
            let Some(end) = end else { break };
            bytes = &bytes[end + 1..];
            let mut line = std::mem::take(&mut self.buffer);
            if line.last() == Some(&b'\r') {
                line.pop();
            }
            if line.len() > self.max {
                self.stopped = true;
                lines.push(Err(TooLarge));
            } else if !line.iter().all(u8::is_ascii_whitespace) {
                lines.push(Ok(line));
            }
        }
        lines
    }
}

/// Where the router writes to one socket client.
pub trait ClientSink: Send {
    /// One NDJSON line, without its newline.
    fn send(&self, line: String);
    /// Close the connection after what was sent.
    fn close(&self);
}

struct Session {
    sink: Box<dyn ClientSink>,
    /// It said `hello` and the page has not ended it: it hears `bye page-closed`.
    bound: bool,
}

/// The sessions of the socket clients and the page's mailbox. Every message toward the
/// page carries its client's `session`; answers are routed back by it, without it.
#[derive(Default)]
pub struct Router {
    sessions: HashMap<String, Session>,
    /// NDJSON for the page, taken by `take_outbox`; it doubles as the queue while the
    /// page loads.
    outbox: Vec<u8>,
    /// The page has asked for its mail since it last loaded.
    ready: bool,
    queued: usize,
}

fn line(value: &Value) -> String {
    value.to_string()
}

fn reply(fields: Value) -> String {
    let mut value = fields;
    value["v"] = json!(PROTOCOL_VERSION);
    line(&value)
}

fn with_id(id: Option<&Value>, mut fields: Value) -> Value {
    if let Some(id) = id.filter(|id| id.is_string()) {
        fields["id"] = id.clone();
    }
    fields
}

/// The answer the extension gives when no page can take a request.
fn refusal(kind: &str, id: Option<&Value>) -> Option<String> {
    match kind {
        "hello" | "list_tools" => Some(reply(with_id(
            id,
            json!({ "type": "denied", "reason": "no-page" }),
        ))),
        "call" => id.filter(|id| id.is_string()).map(|id| {
            reply(json!({
                "type": "result",
                "id": id,
                "reply": { "ok": false, "code": "stale", "message": "No GladOffice page is open." },
            }))
        }),
        // another page has nothing open
        "open_check" => id.filter(|id| id.is_string()).map(|id| {
            reply(json!({ "type": "open_status", "id": id, "open": [] }))
        }),
        _ => None,
    }
}

impl Router {
    /// A socket client connected as `session`.
    pub fn connect(&mut self, session: &str, sink: Box<dyn ClientSink>) {
        self.sessions
            .insert(session.into(), Session { sink, bound: false });
    }

    fn enqueue_for_page(&mut self, value: &Value) {
        self.outbox.extend_from_slice(line(value).as_bytes());
        self.outbox.push(b'\n');
        if !self.ready {
            self.queued += 1;
        }
    }

    fn answer(&self, session: &str, text: String) {
        if let Some(client) = self.sessions.get(session) {
            client.sink.send(text);
        }
    }

    /// One line from a socket client. Answers `true` when the page has new mail.
    pub fn receive_from_client(&mut self, session: &str, input: Result<&[u8], TooLarge>) -> bool {
        let Ok(bytes) = input else {
            self.answer(
                session,
                reply(json!({ "type": "bye", "reason": "too-large" })),
            );
            if let Some(client) = self.sessions.get(session) {
                client.sink.close();
            }
            return false;
        };
        // Not JSON or not an object: nothing to answer it with (`replyToInvalid`).
        let Ok(Value::Object(mut message)) = serde_json::from_slice::<Value>(bytes) else {
            return false;
        };
        if message.get("v") != Some(&json!(PROTOCOL_VERSION)) {
            self.answer(
                session,
                reply(json!({ "type": "bye", "reason": "unsupported-version" })),
            );
            if let Some(client) = self.sessions.get(session) {
                client.sink.close();
            }
            return false;
        }
        let kind = message
            .get("type")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_owned();
        if !FROM_CLIENT.contains(&kind.as_str()) {
            return false;
        }
        let id = message.get("id").cloned();
        if kind == "pages" {
            let pages = if self.ready {
                json!([{ "pageId": PAGE_ID, "title": "GladOffice", "focused": true }])
            } else {
                json!([])
            };
            self.answer(
                session,
                reply(with_id(
                    id.as_ref(),
                    json!({ "type": "pages", "pages": pages }),
                )),
            );
            return false;
        }
        let other_page = message.get("pageId").is_some_and(|page| page != PAGE_ID);
        let Some(state) = self.sessions.get_mut(session) else {
            return false;
        };
        // a client that never said hello (`live status`, a probe) has nothing to end
        if kind == "bye" && !state.bound {
            return false;
        }
        if other_page || (!self.ready && self.queued >= MAX_QUEUED) {
            if let Some(text) = refusal(&kind, id.as_ref()) {
                self.answer(session, text);
            }
            return false;
        }
        match kind.as_str() {
            "hello" => state.bound = true,
            "bye" => state.bound = false,
            _ => {}
        }
        // hop B never carries a session: whatever the client set is replaced
        message.insert("session".into(), json!(session));
        self.enqueue_for_page(&Value::Object(message));
        true
    }

    /// The client's socket closed. Answers `true` when the page has new mail.
    pub fn client_closed(&mut self, session: &str) -> bool {
        let Some(state) = self.sessions.remove(session) else {
            return false;
        };
        if !state.bound {
            return false;
        }
        self.enqueue_for_page(&json!({ "v": PROTOCOL_VERSION, "type": "bye", "reason": "closed", "session": session }));
        true
    }

    /// NDJSON from the page: each message goes to its session's client, without `session`.
    pub fn receive_from_page(&mut self, bytes: &[u8]) {
        for text in bytes.split(|&b| b == b'\n') {
            let Ok(Value::Object(mut message)) = serde_json::from_slice::<Value>(text) else {
                continue;
            };
            let Some(Value::String(session)) = message.remove("session") else {
                continue;
            };
            let Some(state) = self.sessions.get_mut(&session) else {
                continue;
            };
            match message.get("type").and_then(Value::as_str) {
                // the page answered for its only page: the client learns its id
                Some("welcome") => {
                    message.insert("pageId".into(), json!(PAGE_ID));
                }
                // the page names its tabs; the only page has this id
                Some("open_status") => {
                    if let Some(Value::Array(open)) = message.get_mut("open") {
                        for tab in open.iter_mut().filter_map(Value::as_object_mut) {
                            tab.insert("pageId".into(), json!(PAGE_ID));
                        }
                    }
                }
                Some("denied") | Some("bye") => state.bound = false,
                _ => {}
            }
            state.sink.send(line(&Value::Object(message)));
        }
    }

    /// The page asks for its mail: from now on it listens.
    pub fn take_outbox(&mut self) -> Vec<u8> {
        self.ready = true;
        self.queued = 0;
        std::mem::take(&mut self.outbox)
    }

    /// The page (re)loads: its sessions end and mail for the old page is dropped.
    pub fn page_loading(&mut self) {
        self.ready = false;
        self.queued = 0;
        self.outbox = Vec::new();
        for state in self.sessions.values_mut().filter(|state| state.bound) {
            state.bound = false;
            state
                .sink
                .send(reply(json!({ "type": "bye", "reason": "page-closed" })));
        }
    }

    /// The app quits: every client hears `bye page-closed` and is closed.
    pub fn shutdown(&mut self) {
        for (_, state) in self.sessions.drain() {
            state
                .sink
                .send(reply(json!({ "type": "bye", "reason": "page-closed" })));
            state.sink.close();
        }
        self.outbox = Vec::new();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Arc, Mutex};

    #[derive(Clone, Default)]
    struct Recorder(Arc<Mutex<Vec<String>>>);
    impl ClientSink for Recorder {
        fn send(&self, line: String) {
            self.0.lock().unwrap().push(line);
        }
        fn close(&self) {
            self.0.lock().unwrap().push("<close>".into());
        }
    }
    impl Recorder {
        fn take(&self) -> Vec<Value> {
            self.0
                .lock()
                .unwrap()
                .drain(..)
                .map(|text| {
                    if text == "<close>" {
                        json!("<close>")
                    } else {
                        serde_json::from_str(&text).unwrap()
                    }
                })
                .collect()
        }
    }

    fn page_mail(router: &mut Router) -> Vec<Value> {
        let bytes = router.take_outbox();
        let mut decoder = LineDecoder::new(MAX_MESSAGE_BYTES);
        decoder
            .push(&bytes)
            .into_iter()
            .map(|line| serde_json::from_slice(&line.unwrap()).unwrap())
            .collect()
    }

    fn client(router: &mut Router, session: &str) -> Recorder {
        let recorder = Recorder::default();
        router.connect(session, Box::new(recorder.clone()));
        recorder
    }

    fn send(router: &mut Router, session: &str, value: Value) -> bool {
        router.receive_from_client(session, Ok(value.to_string().as_bytes()))
    }

    #[test]
    fn ndjson_decoder_joins_lines_split_across_reads_and_skips_empty_ones() {
        let mut decoder = LineDecoder::new(64);
        assert!(decoder.push(b"{\"a\":").is_empty());
        let text = "{\"t\":\"é\"}\r\n\n  \n{\"b\":2}\n{\"c\"".as_bytes();
        // split inside the two-byte character
        let split = text.iter().position(|&b| b == 0xc3).unwrap() + 1;
        let mut lines = decoder.push(b"1}\n");
        lines.extend(decoder.push(&text[..split]));
        lines.extend(decoder.push(&text[split..]));
        let lines: Vec<String> = lines
            .into_iter()
            .map(|line| String::from_utf8(line.unwrap()).unwrap())
            .collect();
        assert_eq!(lines, ["{\"a\":1}", "{\"t\":\"é\"}", "{\"b\":2}"]);
        assert_eq!(decoder.push(b":3}\n").len(), 1);
    }

    #[test]
    fn ndjson_decoder_stops_at_an_oversize_line() {
        let mut decoder = LineDecoder::new(8);
        assert_eq!(decoder.push(b"12345678\n").len(), 1);
        assert_eq!(decoder.push(b"12345"), vec![]);
        // one byte more may still be the carriage return before the newline
        assert_eq!(decoder.push(b"6789"), vec![]);
        assert_eq!(decoder.push(b"0"), vec![Err(TooLarge)]);
        assert!(decoder.push(b"\n{}\n").is_empty());
        let mut whole = LineDecoder::new(8);
        assert_eq!(whole.push(b"123456789\n{}\n"), vec![Err(TooLarge)]);
    }

    #[test]
    fn endpoint_directory_follows_each_platform() {
        let home = Path::new("/home/ada");
        let none = |_: &str| None;
        let runtime =
            |name: &str| (name == "XDG_RUNTIME_DIR").then(|| OsString::from("/run/user/1000"));
        assert_eq!(
            endpoint_directory(Os::Linux, &runtime, home),
            Path::new("/run/user/1000/gladoffice")
        );
        assert_eq!(
            endpoint_directory(Os::Linux, &none, home),
            Path::new("/home/ada/.cache/gladoffice/run")
        );
        assert_eq!(
            endpoint_directory(Os::Mac, &runtime, home),
            Path::new("/home/ada/Library/Caches/GladOffice/run")
        );
        let local = |name: &str| (name == "LOCALAPPDATA").then(|| OsString::from("L"));
        assert_eq!(
            endpoint_directory(Os::Windows, &local, home),
            Path::new("L").join("GladOffice").join("run")
        );
        let gladoffice_home = |name: &str| match name {
            "GLADOFFICE_HOME" => Some(OsString::from("/tmp/g")),
            "HOME" => Some(OsString::from("/home/ada")),
            _ => None,
        };
        assert_eq!(
            super::home(&gladoffice_home, Os::Linux),
            Path::new("/tmp/g")
        );
        assert_eq!(
            super::home(&|name| (name == "HOME").then(|| "/h".into()), Os::Linux),
            Path::new("/h")
        );
    }

    #[test]
    fn endpoint_addresses_are_sockets_in_the_directory_or_per_user_windows_pipes() {
        let dir = Path::new("/run/user/1000/gladoffice");
        // compared as paths: Windows CI joins with its own separator
        assert_eq!(
            Path::new(&endpoint_address(Os::Linux, dir, 42, "ada")),
            Path::new("/run/user/1000/gladoffice/desktop-42.sock")
        );
        assert_eq!(
            endpoint_address(Os::Windows, dir, 42, "Ada Lovelace"),
            OsString::from(r"\\.\pipe\gladoffice-Ada_Lovelace-desktop-42")
        );
        assert_eq!(safe_user(""), "user");
        assert_eq!(safe_user("名前"), "__");
        assert_eq!(safe_user(&"a".repeat(80)).len(), 64);
    }

    #[cfg(unix)]
    #[test]
    fn the_manifest_is_published_user_only_and_removed_with_the_socket() {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir()
            .join(format!("gladoffice-bridge-{}", std::process::id()))
            .join("run");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o755)).unwrap();
        ensure_directory(&dir).unwrap();
        assert_eq!(
            std::fs::metadata(&dir).unwrap().permissions().mode() & 0o777,
            0o700
        );
        let path = write_manifest(&dir, 4242, 1_700_000_000_000).unwrap();
        assert_eq!(path, dir.join("desktop-4242.json"));
        assert_eq!(
            std::fs::metadata(&path).unwrap().permissions().mode() & 0o777,
            0o600
        );
        let manifest: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!(
            manifest,
            json!({ "kind": "desktop", "pid": 4242, "startedAt": 1_700_000_000_000u64, "label": LABEL })
        );
        std::fs::write(dir.join("desktop-4242.sock"), b"").unwrap();
        std::fs::write(dir.join("web-4242.json"), b"{}").unwrap();
        remove_endpoint(&dir, 4242);
        let mut left: Vec<_> = std::fs::read_dir(&dir)
            .unwrap()
            .map(|e| e.unwrap().file_name())
            .collect();
        left.sort();
        assert_eq!(left, [OsString::from("web-4242.json")]);
        let file = dir.join("not-a-dir");
        std::fs::write(&file, b"").unwrap();
        assert!(ensure_directory(&file).is_err());
        let _ = std::fs::remove_dir_all(dir.parent().unwrap());
    }

    #[test]
    fn the_router_stamps_sessions_toward_the_page_and_routes_answers_back_without_them() {
        let mut router = Router::default();
        let a = client(&mut router, "s1");
        let b = client(&mut router, "s2");
        router.take_outbox();
        assert!(send(
            &mut router,
            "s1",
            json!({ "v": 1, "type": "hello", "id": "c1", "session": "forged", "client": { "name": "A", "version": "1" } })
        ));
        assert!(send(
            &mut router,
            "s2",
            json!({ "v": 1, "type": "call", "id": "c1", "tool": "tabs_list", "input": {} })
        ));
        let mail = page_mail(&mut router);
        assert_eq!(mail[0]["session"], "s1");
        assert_eq!(mail[0]["client"]["name"], "A");
        assert_eq!(mail[1]["session"], "s2");
        router.receive_from_page(b"{\"v\":1,\"type\":\"welcome\",\"id\":\"c1\",\"session\":\"s1\",\"app\":{\"kind\":\"desktop\"}}\n{\"v\":1,\"type\":\"result\",\"id\":\"c1\",\"session\":\"s2\",\"reply\":{\"ok\":true}}\n{\"v\":1,\"type\":\"result\",\"session\":\"gone\"}\n");
        assert_eq!(
            a.take(),
            [
                json!({ "v": 1, "type": "welcome", "id": "c1", "app": { "kind": "desktop" }, "pageId": "main" })
            ]
        );
        assert_eq!(
            b.take(),
            [json!({ "v": 1, "type": "result", "id": "c1", "reply": { "ok": true } })]
        );
    }

    #[test]
    fn a_hellos_client_token_reaches_the_page_unchanged() {
        let mut router = Router::default();
        let _a = client(&mut router, "s1");
        router.take_outbox();
        let client = json!({ "name": "GladOffice AI panel", "version": "1", "token": "0123456789abcdef0123456789abcdef" });
        assert!(send(&mut router, "s1", json!({ "v": 1, "type": "hello", "id": "h", "client": client })));
        let mail = page_mail(&mut router);
        assert_eq!(mail[0]["client"], client);
        assert_eq!(mail[0]["session"], "s1");
    }

    #[test]
    fn the_router_passes_open_check_to_the_page_without_a_hello() {
        let mut router = Router::default();
        let a = client(&mut router, "s1");
        router.take_outbox();
        assert!(send(
            &mut router,
            "s1",
            json!({ "v": 1, "type": "open_check", "id": "o1", "path": "/home/u/a.docx" })
        ));
        let mail = page_mail(&mut router);
        assert_eq!(mail[0]["type"], "open_check");
        assert_eq!(mail[0]["session"], "s1");
        assert_eq!(mail[0]["path"], "/home/u/a.docx");
        router.receive_from_page(b"{\"v\":1,\"type\":\"open_status\",\"id\":\"o1\",\"session\":\"s1\",\"open\":[{\"pageId\":\"page\",\"tabId\":\"t1\",\"title\":\"a.docx\",\"dirty\":true}]}\n");
        assert_eq!(
            a.take(),
            [
                json!({ "v": 1, "type": "open_status", "id": "o1", "open": [{ "pageId": "main", "tabId": "t1", "title": "a.docx", "dirty": true }] })
            ]
        );
        // another page id has nothing open
        assert!(!send(
            &mut router,
            "s1",
            json!({ "v": 1, "type": "open_check", "id": "o2", "pageId": "7", "path": "/a" })
        ));
        assert_eq!(
            a.take(),
            [json!({ "v": 1, "type": "open_status", "id": "o2", "open": [] })]
        );
    }

    #[test]
    fn the_router_answers_pages_itself_and_queues_for_a_loading_page() {
        let mut router = Router::default();
        let a = client(&mut router, "s1");
        assert!(!send(
            &mut router,
            "s1",
            json!({ "v": 1, "type": "pages", "id": "p" })
        ));
        assert_eq!(
            a.take(),
            [json!({ "v": 1, "type": "pages", "id": "p", "pages": [] })]
        );
        assert!(send(
            &mut router,
            "s1",
            json!({ "v": 1, "type": "hello", "id": "h", "client": { "name": "A", "version": "1" } })
        ));
        let mail = page_mail(&mut router);
        assert_eq!(mail.len(), 1);
        assert!(router.ready);
        send(&mut router, "s1", json!({ "v": 1, "type": "pages" }));
        assert_eq!(
            a.take(),
            [
                json!({ "v": 1, "type": "pages", "pages": [{ "pageId": "main", "title": "GladOffice", "focused": true }] })
            ]
        );
    }

    #[test]
    fn the_router_refuses_another_page_id_like_a_missing_page() {
        let mut router = Router::default();
        let a = client(&mut router, "s1");
        router.take_outbox();
        send(
            &mut router,
            "s1",
            json!({ "v": 1, "type": "hello", "id": "h", "pageId": "7", "client": { "name": "A", "version": "1" } }),
        );
        send(
            &mut router,
            "s1",
            json!({ "v": 1, "type": "call", "id": "c", "pageId": "7", "tool": "t", "input": {} }),
        );
        send(
            &mut router,
            "s1",
            json!({ "v": 1, "type": "list_tools", "pageId": "7" }),
        );
        assert_eq!(
            a.take(),
            [
                json!({ "v": 1, "type": "denied", "id": "h", "reason": "no-page" }),
                json!({ "v": 1, "type": "result", "id": "c", "reply": { "ok": false, "code": "stale", "message": "No GladOffice page is open." } }),
                json!({ "v": 1, "type": "denied", "reason": "no-page" }),
            ]
        );
        assert!(send(
            &mut router,
            "s1",
            json!({ "v": 1, "type": "hello", "pageId": "main", "client": { "name": "A", "version": "1" } })
        ));
    }

    #[test]
    fn the_router_refuses_another_version_an_oversize_line_and_other_hops_messages() {
        let mut router = Router::default();
        let a = client(&mut router, "s1");
        router.take_outbox();
        assert!(!send(
            &mut router,
            "s1",
            json!({ "v": 1, "type": "welcome" })
        ));
        assert!(!send(
            &mut router,
            "s1",
            json!({ "v": 1, "type": "chunk", "id": "x" })
        ));
        assert!(!router.receive_from_client("s1", Ok(b"not json")));
        assert!(!router.receive_from_client("s1", Ok(b"[1]")));
        assert!(a.take().is_empty());
        assert!(!send(&mut router, "s1", json!({ "v": 2, "type": "hello" })));
        assert_eq!(
            a.take(),
            [
                json!({ "v": 1, "type": "bye", "reason": "unsupported-version" }),
                json!("<close>")
            ]
        );
        assert!(!router.receive_from_client("s1", Err(TooLarge)));
        assert_eq!(
            a.take(),
            [
                json!({ "v": 1, "type": "bye", "reason": "too-large" }),
                json!("<close>")
            ]
        );
        assert!(router.take_outbox().is_empty());
        // a malformed call still reaches the page, which answers it `invalid`
        assert!(send(
            &mut router,
            "s1",
            json!({ "v": 1, "type": "call", "id": "c" })
        ));
    }

    #[test]
    fn a_closed_or_reloaded_page_ends_the_sessions_that_said_hello() {
        let mut router = Router::default();
        let a = client(&mut router, "s1");
        let probe = client(&mut router, "s2");
        router.take_outbox();
        send(
            &mut router,
            "s1",
            json!({ "v": 1, "type": "hello", "client": { "name": "A", "version": "1" } }),
        );
        // a bye from a client that never said hello is dropped
        assert!(!send(
            &mut router,
            "s2",
            json!({ "v": 1, "type": "bye", "reason": "disconnect" })
        ));
        router.page_loading();
        assert!(router.take_outbox().is_empty());
        assert_eq!(
            a.take(),
            [json!({ "v": 1, "type": "bye", "reason": "page-closed" })]
        );
        assert!(probe.take().is_empty());
        // the client says hello again: it reaches the reloaded page, which welcomes a
        // name the user allowed in this window without asking (the page keeps it)
        send(
            &mut router,
            "s1",
            json!({ "v": 1, "type": "hello", "client": { "name": "A", "version": "1" } }),
        );
        assert_eq!(
            page_mail(&mut router),
            [
                json!({ "v": 1, "type": "hello", "client": { "name": "A", "version": "1" }, "session": "s1" })
            ]
        );
        // the socket of a client that said hello closes: the page hears bye closed
        assert!(router.client_closed("s1"));
        assert_eq!(
            page_mail(&mut router),
            [json!({ "v": 1, "type": "bye", "reason": "closed", "session": "s1" })]
        );
        assert!(!router.client_closed("s2"));
        let last = client(&mut router, "s3");
        router.shutdown();
        assert_eq!(
            last.take(),
            [
                json!({ "v": 1, "type": "bye", "reason": "page-closed" }),
                json!("<close>")
            ]
        );
    }

    #[test]
    fn a_loading_page_queues_a_bounded_number_of_messages() {
        let mut router = Router::default();
        let a = client(&mut router, "s1");
        for n in 0..MAX_QUEUED {
            assert!(send(
                &mut router,
                "s1",
                json!({ "v": 1, "type": "call", "id": format!("c{n}"), "tool": "t", "input": {} })
            ));
        }
        assert!(!send(
            &mut router,
            "s1",
            json!({ "v": 1, "type": "call", "id": "late", "tool": "t", "input": {} })
        ));
        assert_eq!(a.take()[0]["reply"]["code"], "stale");
        assert_eq!(page_mail(&mut router).len(), MAX_QUEUED);
        assert!(send(
            &mut router,
            "s1",
            json!({ "v": 1, "type": "call", "id": "next", "tool": "t", "input": {} })
        ));
    }
}
