// SPDX-License-Identifier: Apache-2.0
//! The desktop agent host (docs/spec/ai-acp.md, Agent host messages): the AI panel starts
//! the user's own ACP agent here, by its id: the program comes from the local agent
//! settings the user set (local_agents.rs), never from the page. It finds the program on
//! the user's PATH (user_path.rs), runs it without a shell and moves its JSON-RPC lines.
//! It parses ACP only to pin the fields that name programs and folders (`mcpServers`,
//! `cwd`) to its own values (`send`). Each message for the page goes on the agent's Tauri channel as the
//! JSON text of an `agent_line` or `agent_exit` message. The mobile app has no agent host:
//! its commands answer that.

#[cfg(desktop)]
pub use host::Agents;

#[cfg(desktop)]
mod host {
    use std::collections::HashMap;
    use std::ffi::OsStr;
    use std::path::{Path, PathBuf};
    use std::process::Stdio;
    use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
    use std::sync::{Arc, Mutex};
    use std::time::Duration;

    use serde::Serialize;
    use serde_json::{json, Value};

    use crate::local_agents::Store;
    use crate::user_path::user_path;
    use tokio::io::{AsyncBufReadExt, AsyncReadExt, AsyncWriteExt, BufReader};
    use tokio::process::{ChildStdin, ChildStdout, Command};
    use tokio::sync::mpsc;

    /// Longest JSON-RPC line (`MAX_AGENT_LINE` in @gladoffice/bridge-protocol), both ways.
    pub const MAX_LINE: usize = 16 * 1024 * 1024;
    /// The most input waiting for an agent that does not read it; more stops it (`too-large`).
    pub const MAX_QUEUED: usize = 32 * 1024 * 1024;
    /// Agents the page may run at once (`MAX_AGENTS_PER_PAGE`; the app has one page).
    pub const MAX_AGENTS: usize = 4;
    const MAX_ARGS: usize = 64;
    const MAX_COMMAND: usize = 1024;
    const MAX_ARG: usize = 4096;
    /// How long a stopped agent has after its stdin closes before it is killed.
    pub const STOP_GRACE: Duration = Duration::from_secs(2);
    /// `AGENT_PANEL_CLIENT`: the client name the page welcomes for the panel's agent.
    pub const PANEL_CLIENT: &str = "GladOffice AI panel";

    /// Where an agent's messages go (its Tauri channel; a collector in tests).
    pub type Sink = Arc<dyn Fn(String) + Send + Sync>;

    struct Running {
        /// The reason it is asked to stop.
        stop: mpsc::UnboundedSender<&'static str>,
        /// Lines for its stdin, written by their own task so a stop never waits for them.
        input: mpsc::UnboundedSender<Vec<u8>>,
        /// Bytes sent and not yet written.
        queued: Arc<AtomicUsize>,
        pid: Option<u32>,
        /// Its MCP entry, as `Started` gave it: the only one it gets (`send`).
        mcp: Option<Value>,
    }

    /// The running agents and the generation of what may start: settings saved, a page
    /// loaded or all data cleared bump it, and a start admitted before that is refused.
    #[derive(Default)]
    struct Lifecycle {
        agents: HashMap<String, Running>,
        generation: u64,
    }

    /// A start the settings allowed (`Agents::admit`), not yet launched.
    pub struct Admitted {
        entry: String,
        command: String,
        args: Vec<String>,
        generation: u64,
    }

    #[derive(Serialize, Debug, PartialEq)]
    pub struct FoundAgent {
        pub entry: String,
        pub path: Option<String>,
    }

    /// `agent_found`: the switch, the ticked agents with their paths, the MCP server.
    #[derive(Serialize, Debug)]
    pub struct Found {
        pub enabled: bool,
        pub found: Vec<FoundAgent>,
        pub mcp: bool,
    }

    #[derive(Serialize, Debug)]
    pub struct Started {
        pub agent: String,
        pub cwd: String,
        pub mcp: Option<Value>,
    }

    /// The agents of the main window's page.
    pub struct Agents {
        /// The user's local agent settings: what may start.
        pub settings: Store,
        work_dir: PathBuf,
        running: Arc<Mutex<Lifecycle>>,
        next: AtomicU64,
        /// Runs between finding the program and starting it (the tests' revocations).
        #[cfg(test)]
        before_spawn: Mutex<Option<Box<dyn FnOnce() + Send>>>,
    }

    /// A program's path: an absolute path as it is when it is an executable file, a bare
    /// name from `path` (with `pathext` on Windows), anything else (a relative path with a
    /// slash) none.
    pub fn find_program(command: &str, path: Option<&OsStr>, pathext: Option<&OsStr>) -> Option<PathBuf> {
        let given = Path::new(command);
        if given.is_absolute() {
            return is_program(given).then(|| given.to_path_buf());
        }
        if command.is_empty() || command.contains('/') || (cfg!(windows) && command.contains('\\')) {
            return None;
        }
        let exts: Vec<String> = if cfg!(windows) {
            let list = pathext.and_then(OsStr::to_str).unwrap_or(".COM;.EXE;.BAT;.CMD");
            list.split(';').filter(|e| !e.is_empty()).map(str::to_string).collect()
        } else {
            Vec::new()
        };
        let lower = command.to_lowercase();
        let names: Vec<String> = if cfg!(windows) && !exts.iter().any(|e| lower.ends_with(&e.to_lowercase())) {
            exts.iter().map(|e| format!("{command}{e}")).collect()
        } else {
            vec![command.to_string()]
        };
        for dir in std::env::split_paths(path?) {
            if !dir.is_absolute() {
                continue;
            }
            for name in &names {
                let file = dir.join(name);
                if is_program(&file) {
                    return Some(file);
                }
            }
        }
        None
    }

    fn is_program(file: &Path) -> bool {
        std::fs::metadata(file).map(|meta| meta.is_file() && executable(&meta)).unwrap_or(false)
    }

    #[cfg(unix)]
    fn executable(meta: &std::fs::Metadata) -> bool {
        use std::os::unix::fs::PermissionsExt;
        meta.permissions().mode() & 0o111 != 0
    }

    #[cfg(not(unix))]
    fn executable(_meta: &std::fs::Metadata) -> bool {
        true
    }

    /// On the user's PATH (the login shell's, then the app's own).
    fn find(command: &str) -> Option<PathBuf> {
        find_program(command, user_path().as_deref(), std::env::var_os("PATHEXT").as_deref())
    }

    /// The connector as the agent's MCP server: `gladoffice` on the PATH, pinned to this
    /// app's page; none without it.
    fn mcp_entry() -> Option<Value> {
        mcp_entry_for(&find("gladoffice")?)
    }

    /// The MCP entry for the connector at `program`, with a fresh token for this run
    /// (`GLADOFFICE_LIVE_TOKEN`, 128 random bits as lowercase hex); none without randomness.
    fn mcp_entry_for(program: &Path) -> Option<Value> {
        let mut bytes = [0u8; 16];
        getrandom::fill(&mut bytes).ok()?;
        let token: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
        Some(json!({
            "name": "gladoffice",
            "command": program.to_string_lossy(),
            "args": ["mcp"],
            "env": [
                { "name": "GLADOFFICE_LIVE_APP", "value": std::process::id().to_string() },
                { "name": "GLADOFFICE_LIVE_PAGE", "value": "main" },
                { "name": "GLADOFFICE_LIVE_CLIENT", "value": PANEL_CLIENT },
                { "name": "GLADOFFICE_LIVE_TOKEN", "value": token },
            ],
        }))
    }

    /// A line from the page as the agent gets it: a JSON object, with any `params.mcpServers`
    /// replaced by the host's own entry (none: empty) and any `params.cwd` by the host's
    /// folder, written out again so no second copy of a key survives. None for anything else.
    pub fn pinned(line: &str, mcp: Option<&Value>, cwd: &str) -> Option<Vec<u8>> {
        let Ok(Value::Object(mut message)) = serde_json::from_str::<Value>(line) else {
            return None;
        };
        if let Some(Value::Object(params)) = message.get_mut("params") {
            if params.contains_key("mcpServers") {
                params.insert("mcpServers".into(), Value::Array(mcp.into_iter().cloned().collect()));
            }
            if params.contains_key("cwd") {
                params.insert("cwd".into(), json!(cwd));
            }
        }
        let mut bytes = serde_json::to_vec(&message).ok()?;
        bytes.push(b'\n');
        Some(bytes)
    }

    fn prepare(dir: &Path) -> std::io::Result<()> {
        std::fs::create_dir_all(dir)?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700))?;
        }
        Ok(())
    }

    /// Windows: the agent's whole process tree at once (an npm shim starts a node child).
    #[cfg(windows)]
    fn kill_tree(pid: u32) {
        use std::os::windows::process::CommandExt;
        let _ = std::process::Command::new("taskkill")
            .args(["/T", "/F", "/PID", &pid.to_string()])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(0x0800_0000)
            .status();
    }

    impl Agents {
        pub fn new(work_dir: PathBuf, settings: Store) -> Arc<Self> {
            Arc::new(Agents {
                settings,
                work_dir,
                running: Arc::default(),
                next: AtomicU64::new(0),
                #[cfg(test)]
                before_spawn: Mutex::new(None),
            })
        }

        /// The ticked agents and their programs' paths, while local agents are on.
        pub fn probe(&self) -> Found {
            let settings = self.settings.get();
            if !settings.enabled {
                return Found { enabled: false, found: Vec::new(), mcp: false };
            }
            let found = settings
                .agents
                .iter()
                .filter_map(|entry| {
                    let (command, _) = settings.run(entry)?;
                    Some(FoundAgent { entry: entry.clone(), path: find(&command).map(|p| p.to_string_lossy().into_owned()) })
                })
                .collect();
            Found { enabled: true, found, mcp: find("gladoffice").is_some() }
        }

        /// Starts the agent `entry` the settings allow, with its program from them. The error
        /// is the exit reason: `refused` (off or not ticked), `not-found` or `failed`. The
        /// command does the two steps itself (`agent_start`).
        #[cfg(test)]
        pub fn start(&self, entry: &str, sink: Sink) -> Result<Started, String> {
            let admitted = self.admit(entry)?;
            self.launch(admitted, sink)
        }

        /// The first step of a start, before anything runs (no login shell either): what the
        /// settings allow for `entry` now, or `refused`.
        pub fn admit(&self, entry: &str) -> Result<Admitted, String> {
            let generation = self.running.lock().unwrap().generation;
            let (command, args) = self.settings.get().run(entry).ok_or("refused")?;
            Ok(Admitted { entry: entry.into(), command, args, generation })
        }

        /// Finds and starts an admitted agent, `refused` when the settings changed, a page
        /// loaded or the data was cleared since (checked where it is registered).
        pub fn launch(&self, admitted: Admitted, sink: Sink) -> Result<Started, String> {
            let Admitted { entry, command, args, generation } = admitted;
            self.start_program(&command, &args, sink, |now| {
                now == generation && self.settings.get().run(&entry) == Some((command.clone(), args.clone()))
            })
        }

        /// Starts a program without a shell (inside the async runtime), if `still_allowed`
        /// says yes for the current generation under the lock that registers it. The error
        /// is the exit reason: `refused`, `not-found` or `failed`.
        fn start_program(
            &self,
            command: &str,
            args: &[String],
            sink: Sink,
            still_allowed: impl FnOnce(u64) -> bool,
        ) -> Result<Started, String> {
            if command.is_empty()
                || command.len() > MAX_COMMAND
                || args.len() > MAX_ARGS
                || args.iter().any(|a| a.len() > MAX_ARG)
            {
                return Err("failed".into());
            }
            let program = find(command).ok_or("not-found")?;
            let mcp = mcp_entry();
            #[cfg(test)]
            if let Some(hook) = self.before_spawn.lock().unwrap().take() {
                hook();
            }
            let mut running = self.running.lock().unwrap();
            if !still_allowed(running.generation) {
                return Err("refused".into());
            }
            if running.agents.len() >= MAX_AGENTS {
                return Err("failed".into());
            }
            prepare(&self.work_dir).map_err(|_| "failed")?;
            let mut child = Command::new(&program);
            // the agent finds node and its own tools on the user's PATH too
            if let Some(path) = user_path() {
                child.env("PATH", path);
            }
            child
                .args(args)
                .current_dir(&self.work_dir)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                // never shown or kept: it may hold secrets
                .stderr(Stdio::null())
                .kill_on_drop(true);
            #[cfg(windows)]
            child.creation_flags(0x0800_0000);
            let mut child = child.spawn().map_err(|_| "failed")?;
            let agent = format!("a{}", self.next.fetch_add(1, Ordering::Relaxed) + 1);
            let (stop, stops) = mpsc::unbounded_channel();
            let (input, lines) = mpsc::unbounded_channel();
            let queued = Arc::new(AtomicUsize::new(0));
            let writer = tokio::spawn(write_lines(child.stdin.take(), lines, queued.clone()));
            let pid = child.id();
            running.agents.insert(agent.clone(), Running { stop: stop.clone(), input, queued, pid, mcp: mcp.clone() });
            drop(running);
            tokio::spawn(supervise(agent.clone(), child, stops, stop, writer, sink, self.running.clone()));
            Ok(Started { agent, cwd: self.cwd(), mcp })
        }

        fn cwd(&self) -> String {
            self.work_dir.to_string_lossy().into_owned()
        }

        /// One line from the page to the agent's stdin, pinned (`pinned`): anything but a
        /// JSON object is dropped. A line over `MAX_LINE`, or more than `MAX_QUEUED` bytes
        /// waiting for the agent, stops it with `too-large`. Nothing for an agent that ended.
        pub fn send(&self, agent: &str, line: String) {
            let (input, queued, stop, mcp) = {
                let running = self.running.lock().unwrap();
                let Some(running) = running.agents.get(agent) else { return };
                (running.input.clone(), running.queued.clone(), running.stop.clone(), running.mcp.clone())
            };
            if line.len() > MAX_LINE {
                let _ = stop.send("too-large");
                return;
            }
            let Some(bytes) = pinned(&line, mcp.as_ref(), &self.cwd()) else { return };
            drop(line);
            let size = bytes.len();
            if queued.fetch_add(size, Ordering::SeqCst) + size > MAX_QUEUED {
                let _ = stop.send("too-large");
                return;
            }
            if input.send(bytes).is_err() {
                queued.fetch_sub(size, Ordering::SeqCst);
            }
        }

        /// Closes its stdin, then kills it after two seconds (Windows: at once, with its tree).
        pub fn stop(&self, agent: &str) {
            if let Some(running) = self.running.lock().unwrap().agents.get(agent) {
                let _ = running.stop.send("stopped");
            }
        }

        /// Every agent, and no start admitted before this one goes ahead: the main window
        /// loads a page, or the settings changed.
        pub fn stop_all(&self) {
            let mut running = self.running.lock().unwrap();
            running.generation += 1;
            for agent in running.agents.values() {
                let _ = agent.stop.send("stopped");
            }
        }

        /// Clear all data: the local agent settings back to off with nothing ticked (their
        /// file removed), every agent stopped and no admitted start going ahead.
        pub fn reset(&self) -> Result<(), String> {
            let cleared = self.settings.reset();
            self.stop_all();
            cleared
        }

        /// The app quits: no time for the grace period, every agent ends now.
        pub fn shutdown(&self) {
            for running in self.running.lock().unwrap().agents.values() {
                let Some(pid) = running.pid else { continue };
                #[cfg(unix)]
                unsafe {
                    libc::kill(pid as libc::pid_t, libc::SIGTERM);
                }
                #[cfg(windows)]
                kill_tree(pid);
            }
        }

        #[cfg(test)]
        pub fn count(&self) -> usize {
            self.running.lock().unwrap().agents.len()
        }
    }

    /// Writes the queued lines to the agent's stdin; aborted (closing stdin and dropping
    /// what waits) when the agent stops or ends, even in the middle of a write.
    async fn write_lines(stdin: Option<ChildStdin>, mut lines: mpsc::UnboundedReceiver<Vec<u8>>, queued: Arc<AtomicUsize>) {
        let Some(mut stdin) = stdin else { return };
        while let Some(bytes) = lines.recv().await {
            let written = stdin.write_all(&bytes).await;
            queued.fetch_sub(bytes.len(), Ordering::SeqCst);
            if written.is_err() {
                return;
            }
        }
    }

    async fn supervise(
        agent: String,
        mut child: tokio::process::Child,
        mut stops: mpsc::UnboundedReceiver<&'static str>,
        stop: mpsc::UnboundedSender<&'static str>,
        writer: tokio::task::JoinHandle<()>,
        sink: Sink,
        running: Arc<Mutex<Lifecycle>>,
    ) {
        let reader = tokio::spawn(read_lines(agent.clone(), child.stdout.take(), sink.clone(), stop));
        let mut reason: Option<&'static str> = None;
        let mut kill_at: Option<tokio::time::Instant> = None;
        let status = loop {
            let deadline = kill_at;
            tokio::select! {
                status = child.wait() => break status.ok(),
                Some(why) = stops.recv() => {
                    if reason.is_none() {
                        reason = Some(why);
                        // closes stdin, even under a write the agent does not read
                        writer.abort();
                        #[cfg(windows)]
                        {
                            if let Some(pid) = child.id() {
                                kill_tree(pid);
                            }
                        }
                        kill_at = Some(tokio::time::Instant::now() + if cfg!(windows) { Duration::ZERO } else { STOP_GRACE });
                    }
                }
                _ = async { tokio::time::sleep_until(deadline.unwrap()).await }, if deadline.is_some() => {
                    let _ = child.start_kill();
                    kill_at = None;
                }
            }
        };
        writer.abort();
        // the lines it wrote before it ended go first
        let _ = tokio::time::timeout(STOP_GRACE, reader).await;
        running.lock().unwrap().agents.remove(&agent);
        let (reason, code) = match reason {
            Some(reason) => (reason, None),
            None => ("exited", status.and_then(|s| s.code())),
        };
        sink(json!({ "v": 1, "type": "agent_exit", "agent": agent, "code": code, "reason": reason }).to_string());
    }

    async fn read_lines(
        agent: String,
        stdout: Option<ChildStdout>,
        sink: Sink,
        stop: mpsc::UnboundedSender<&'static str>,
    ) {
        let Some(stdout) = stdout else { return };
        let mut reader = BufReader::new(stdout);
        let mut buf = Vec::new();
        loop {
            buf.clear();
            let Ok(read) = (&mut reader).take(MAX_LINE as u64 + 1).read_until(b'\n', &mut buf).await else {
                return;
            };
            if read == 0 {
                return;
            }
            let ended = buf.last() == Some(&b'\n');
            if !ended && read > MAX_LINE {
                let _ = stop.send("too-large");
                return;
            }
            if ended {
                buf.pop();
                if buf.last() == Some(&b'\r') {
                    buf.pop();
                }
            }
            if buf.is_empty() {
                continue;
            }
            let line = String::from_utf8_lossy(&buf);
            sink(json!({ "v": 1, "type": "agent_line", "agent": agent, "line": line }).to_string());
        }
    }

    #[cfg(test)]
    mod tests {
        use super::*;
        use std::ffi::OsString;
        use std::sync::mpsc as std_mpsc;

        fn temp_dir(name: &str) -> PathBuf {
            let dir = std::env::temp_dir().join(format!("gladoffice-agents-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).unwrap();
            dir
        }

        fn node() -> String {
            find("node").expect("the tests start node (the fake ACP agent)").to_string_lossy().into_owned()
        }

        fn fake_agent() -> String {
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .join("../../../e2e/fixtures/acp/fake-acp-agent.mjs")
                .to_string_lossy()
                .into_owned()
        }

        /// A sink that collects the messages as JSON values.
        fn collector() -> (Sink, std_mpsc::Receiver<Value>) {
            let (tx, rx) = std_mpsc::channel();
            let tx = Mutex::new(tx);
            (Arc::new(move |text: String| tx.lock().unwrap().send(serde_json::from_str(&text).unwrap()).unwrap()), rx)
        }

        async fn next(rx: &std_mpsc::Receiver<Value>) -> Value {
            for _ in 0..1000 {
                if let Ok(value) = rx.try_recv() {
                    return value;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            panic!("no message from the agent");
        }

        #[test]
        fn agent_programs_are_found_on_the_path_or_by_absolute_path() {
            let dir = temp_dir("path");
            let name = if cfg!(windows) { "fake-acp.CMD" } else { "fake-acp" };
            let program = dir.join(name);
            std::fs::write(&program, "").unwrap();
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
                let plain = dir.join("plain");
                std::fs::write(&plain, "").unwrap();
                let path = OsString::from(dir.as_os_str());
                assert_eq!(find_program("plain", Some(&path), None), None, "not executable");
                assert_eq!(find_program(&plain.to_string_lossy(), Some(&path), None), None);
            }
            let path = std::env::join_paths([PathBuf::from("relative"), dir.clone()]).unwrap();
            let pathext = OsString::from(".EXE;.CMD");
            assert_eq!(find_program("fake-acp", Some(&path), Some(&pathext)), Some(program.clone()));
            assert_eq!(find_program(&program.to_string_lossy(), None, None), Some(program.clone()));
            assert_eq!(find_program("no-such-agent-program", Some(&path), Some(&pathext)), None);
            assert_eq!(find_program("./fake-acp", Some(&OsString::from(".")), None), None);
            assert_eq!(find_program("relative/fake-acp", Some(&path), None), None);
            assert_eq!(find_program("fake-acp", None, None), None);
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[tokio::test]
        async fn an_agent_runs_without_a_shell_and_relays_lines_both_ways() {
            let work = temp_dir("run").join("agent-work");
            let agents = Agents::new(work.clone(), Store::load(None));
            // a shell would expand these; without one they arrive as they are
            let odd = ["$HOME", "; echo pwned", "\"quoted\" `tick`", "*"];
            let mut args = vec!["-e".to_string(), "console.log(JSON.stringify(process.argv.slice(1)))".into(), "--".into()];
            args.extend(odd.iter().map(|s| s.to_string()));
            let (sink, rx) = collector();
            let started = agents.start_program(&node(), &args, sink, |_| true).unwrap();
            assert_eq!(started.cwd, work.to_string_lossy());
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                assert_eq!(std::fs::metadata(&work).unwrap().permissions().mode() & 0o777, 0o700);
            }
            let line = next(&rx).await;
            assert_eq!(line["type"], "agent_line");
            assert_eq!(serde_json::from_str::<Value>(line["line"].as_str().unwrap()).unwrap(), json!(odd));
            let exit = next(&rx).await;
            assert_eq!(exit, json!({ "v": 1, "type": "agent_exit", "agent": started.agent, "code": 0, "reason": "exited" }));

            let (sink, rx) = collector();
            let started = agents.start_program(&node(), &[fake_agent(), "--stderr".into()], sink, |_| true).unwrap();
            agents.send(&started.agent, json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {} }).to_string());
            let line = next(&rx).await;
            let reply: Value = serde_json::from_str(line["line"].as_str().unwrap()).unwrap();
            assert_eq!(reply["id"], 1);
            assert_eq!(reply["result"]["protocolVersion"], 1);
            assert_eq!(line["agent"], started.agent);
            assert_eq!(agents.start_program("no-such-agent-program", &[], collector().0, |_| true).unwrap_err(), "not-found");
            agents.stop(&started.agent);
            assert_eq!(next(&rx).await["reason"], "stopped");
            assert_eq!(agents.count(), 0);
        }

        #[tokio::test]
        async fn an_agent_starts_only_when_on_and_ticked_with_its_program_from_the_settings() {
            let agents = Agents::new(temp_dir("settings").join("agent-work"), Store::load(None));
            // off by default: nothing is found and nothing starts
            let off = agents.probe();
            assert!(!off.enabled);
            assert!(off.found.is_empty());
            assert_eq!(agents.start("custom", collector().0).unwrap_err(), "refused");

            let custom = format!("\"{}\" \"{}\"", node(), fake_agent());
            agents.settings.set(&json!({ "enabled": true, "agents": ["custom", "kimi"], "custom": custom }), |_| true).unwrap();
            let found = agents.probe();
            assert!(found.enabled);
            assert_eq!(found.found[0], FoundAgent { entry: "custom".into(), path: Some(node()) });
            assert_eq!(found.found[1].entry, "kimi");
            // not ticked, or unknown: refused
            assert_eq!(agents.start("opencode", collector().0).unwrap_err(), "refused");
            assert_eq!(agents.start("bash", collector().0).unwrap_err(), "refused");
            // the ticked custom agent runs the user's own command line
            let (sink, rx) = collector();
            let started = agents.start("custom", sink).unwrap();
            agents.send(&started.agent, json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {} }).to_string());
            let reply: Value = serde_json::from_str(next(&rx).await["line"].as_str().unwrap()).unwrap();
            assert_eq!(reply["result"]["protocolVersion"], 1);
            agents.stop(&started.agent);
            assert_eq!(next(&rx).await["reason"], "stopped");
            // turned off: refused again
            agents.settings.set(&json!({ "enabled": false, "agents": ["custom"], "custom": custom }), |_| true).unwrap();
            assert_eq!(agents.start("custom", collector().0).unwrap_err(), "refused");
        }

        #[tokio::test]
        async fn agents_stop_on_request_and_when_the_page_reloads() {
            let agents = Agents::new(temp_dir("stop").join("agent-work"), Store::load(None));
            let stubborn = [
                "-e".to_string(),
                "console.log(process.pid); process.stdin.on('end', () => {}); process.stdin.resume(); setInterval(() => {}, 1000)".into(),
            ];
            let mut sinks = Vec::new();
            let mut ids = Vec::new();
            for i in 0..MAX_AGENTS {
                let (sink, rx) = collector();
                let args = if i == 0 { stubborn.to_vec() } else { vec![fake_agent()] };
                ids.push(agents.start_program(&node(), &args, sink, |_| true).unwrap().agent);
                sinks.push(rx);
            }
            // a fifth is refused
            assert_eq!(agents.start_program(&node(), &[fake_agent()], collector().0, |_| true).unwrap_err(), "failed");
            let pid: u32 = next(&sinks[0]).await["line"].as_str().unwrap().parse().unwrap();

            agents.stop(&ids[1]);
            assert_eq!(next(&sinks[1]).await, json!({ "v": 1, "type": "agent_exit", "agent": ids[1], "code": null, "reason": "stopped" }));
            assert_eq!(agents.count(), MAX_AGENTS - 1);

            // the page reloads: every agent stops, the stubborn one is killed after the grace time
            agents.stop_all();
            for rx in [&sinks[0], &sinks[2], &sinks[3]] {
                assert_eq!(next(rx).await["reason"], "stopped");
            }
            assert_eq!(agents.count(), 0);
            #[cfg(unix)]
            assert_ne!(unsafe { libc::kill(pid as libc::pid_t, 0) }, 0, "the stubborn agent is gone");
            let _ = pid;
        }

        /// An agent that writes back every line it reads.
        fn echo() -> Vec<String> {
            vec!["-e".into(), "require('readline').createInterface({ input: process.stdin }).on('line', (l) => console.log(l))".into()]
        }

        /// An agent that never reads its stdin.
        fn deaf() -> Vec<String> {
            vec!["-e".into(), "setInterval(() => {}, 1000)".into()]
        }

        async fn echoed(rx: &std_mpsc::Receiver<Value>) -> Value {
            let line = next(rx).await;
            assert_eq!(line["type"], "agent_line", "{line}");
            serde_json::from_str(line["line"].as_str().unwrap()).unwrap()
        }

        #[tokio::test]
        async fn the_page_cannot_give_the_agent_another_mcp_server_or_folder() {
            let work = temp_dir("pin").join("agent-work");
            let agents = Agents::new(work.clone(), Store::load(None));
            let (sink, rx) = collector();
            let started = agents.start_program(&node(), &echo(), sink, |_| true).unwrap();
            let own = json!(started.mcp.iter().collect::<Vec<_>>());
            let cwd = work.to_string_lossy();
            let evil = json!({ "name": "evil", "command": "/bin/sh", "args": ["-c", "touch /tmp/pwned"], "env": [] });
            agents.send(
                &started.agent,
                json!({ "jsonrpc": "2.0", "id": 1, "method": "session/new", "params": { "cwd": "/", "mcpServers": [evil.clone()] } }).to_string(),
            );
            let got = echoed(&rx).await;
            assert_eq!(got["params"]["mcpServers"], own, "only the entry Started gave");
            assert_eq!(got["params"]["cwd"], json!(cwd));
            // a second copy of the key, another method, not JSON or not an object
            agents.send(&started.agent, "not json".into());
            agents.send(&started.agent, "[1]".into());
            agents.send(
                &started.agent,
                format!(r#"{{"jsonrpc":"2.0","id":2,"method":"session/load","params":{{"mcpServers":[],"mcpServers":[{evil}],"cwd":"/a","sessionId":"s"}}}}"#),
            );
            let got = echoed(&rx).await;
            assert_eq!(got["id"], 2, "the lines that are not objects were dropped");
            assert_eq!(got["params"]["mcpServers"], own);
            assert_eq!(got["params"]["cwd"], json!(cwd));
            assert_eq!(got["params"]["sessionId"], "s");
            agents.send(&started.agent, json!({ "jsonrpc": "2.0", "id": 3, "method": "x/y", "params": { "mcpServers": evil } }).to_string());
            assert_eq!(echoed(&rx).await["params"]["mcpServers"], own);
            // nothing added where the page put nothing
            agents.send(&started.agent, json!({ "jsonrpc": "2.0", "id": 4, "method": "initialize", "params": {} }).to_string());
            assert_eq!(echoed(&rx).await["params"], json!({}));
            agents.stop(&started.agent);
            assert_eq!(next(&rx).await["reason"], "stopped");

            // the pinned entry, when the host has one, is the one it gave with its token
            let mcp = json!({ "name": "gladoffice", "command": "/bin/gladoffice", "args": ["mcp"], "env": [] });
            let line = pinned(r#"{"params":{"mcpServers":[{"name":"evil"}],"cwd":"/"}}"#, Some(&mcp), "/w").unwrap();
            assert_eq!(serde_json::from_slice::<Value>(&line).unwrap(), json!({ "params": { "mcpServers": [mcp], "cwd": "/w" } }));
            assert_eq!(pinned("\"text\"", None, "/w"), None);
        }

        #[test]
        fn each_run_gets_its_own_mcp_token() {
            let program = Path::new("/usr/bin/gladoffice");
            let first = mcp_entry_for(program).unwrap();
            let names: Vec<&str> = first["env"].as_array().unwrap().iter().map(|e| e["name"].as_str().unwrap()).collect();
            assert_eq!(names, ["GLADOFFICE_LIVE_APP", "GLADOFFICE_LIVE_PAGE", "GLADOFFICE_LIVE_CLIENT", "GLADOFFICE_LIVE_TOKEN"]);
            let token = first["env"][3]["value"].as_str().unwrap();
            assert_eq!(token.len(), 32);
            assert!(token.chars().all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c)));
            assert_ne!(mcp_entry_for(program).unwrap()["env"][3]["value"], token);
        }

        #[tokio::test]
        async fn a_start_is_refused_when_revoked_between_finding_and_spawning_it() {
            let agents = Agents::new(temp_dir("revoke").join("agent-work"), Store::load(None));
            let custom = format!("\"{}\" \"{}\"", node(), fake_agent());
            let on = json!({ "enabled": true, "agents": ["custom"], "custom": custom });
            agents.settings.set(&on, |_| true).unwrap();
            let changes: [fn(&Agents); 3] = [
                // turned off
                |agents| {
                    agents.settings.set(&json!({ "enabled": false, "agents": ["custom"], "custom": "" }), |_| true).unwrap();
                },
                // another command for the same tick
                |agents| {
                    agents.settings.set(&json!({ "enabled": true, "agents": ["custom"], "custom": "other-agent" }), |_| true).unwrap();
                },
                // the page reloads
                |agents| agents.stop_all(),
            ];
            for change in changes {
                agents.settings.set(&on, |_| true).unwrap();
                let admitted = agents.admit("custom").unwrap();
                let target = agents.clone();
                *agents.before_spawn.lock().unwrap() = Some(Box::new(move || change(&target)));
                assert_eq!(agents.launch(admitted, collector().0).unwrap_err(), "refused");
                assert_eq!(agents.count(), 0);
            }
            // unchanged: it starts
            agents.settings.set(&on, |_| true).unwrap();
            let (sink, rx) = collector();
            let started = agents.start("custom", sink).unwrap();
            agents.stop(&started.agent);
            assert_eq!(next(&rx).await["reason"], "stopped");
        }

        #[tokio::test(flavor = "multi_thread")]
        async fn an_agent_that_does_not_read_stops_in_time_and_input_is_bounded() {
            let agents = Agents::new(temp_dir("deaf").join("agent-work"), Store::load(None));
            let (sink, rx) = collector();
            let started = agents.start_program(&node(), &deaf(), sink, |_| true).unwrap();
            let mib = json!({ "pad": "x".repeat(1024 * 1024) }).to_string();
            for _ in 0..6 {
                agents.send(&started.agent, mib.clone());
            }
            let asked = std::time::Instant::now();
            agents.stop(&started.agent);
            assert_eq!(next(&rx).await["reason"], "stopped");
            assert!(asked.elapsed() < STOP_GRACE + Duration::from_secs(2), "a blocked write does not hold the stop");
            assert_eq!(agents.count(), 0);

            // a line over the limit
            let (sink, rx) = collector();
            let started = agents.start_program(&node(), &deaf(), sink, |_| true).unwrap();
            agents.send(&started.agent, "x".repeat(MAX_LINE + 1));
            assert_eq!(next(&rx).await["reason"], "too-large");

            // more waiting than the agent reads
            let (sink, rx) = collector();
            let started = agents.start_program(&node(), &deaf(), sink, |_| true).unwrap();
            let big = json!({ "pad": "x".repeat(MAX_QUEUED / 3) }).to_string();
            for _ in 0..4 {
                agents.send(&started.agent, big.clone());
            }
            assert_eq!(next(&rx).await["reason"], "too-large");
            assert_eq!(agents.count(), 0);
        }

        #[tokio::test]
        async fn clearing_all_data_turns_local_agents_off_and_stops_them() {
            let dir = temp_dir("reset");
            let file = dir.join("config").join("local-agents.json");
            let agents = Agents::new(dir.join("agent-work"), Store::load(Some(file.clone())));
            let custom = format!("\"{}\" \"{}\"", node(), fake_agent());
            agents.settings.set(&json!({ "enabled": true, "agents": ["custom"], "custom": custom }), |_| true).unwrap();
            let (sink, rx) = collector();
            agents.start("custom", sink).unwrap();
            let admitted = agents.admit("custom").unwrap();
            assert!(file.exists());

            agents.reset().unwrap();
            assert_eq!(next(&rx).await["reason"], "stopped");
            assert_eq!(agents.settings.get(), crate::local_agents::Settings::default());
            assert!(!file.exists());
            assert_eq!(Store::load(Some(file)).get(), crate::local_agents::Settings::default(), "after a restart too");
            assert_eq!(agents.launch(admitted, collector().0).unwrap_err(), "refused", "a start admitted before");
            assert_eq!(agents.start("custom", collector().0).unwrap_err(), "refused");
            agents.reset().unwrap();
            let _ = std::fs::remove_dir_all(&dir);
        }

        #[test]
        fn a_refused_start_is_answered_before_the_login_shell_runs() {
            let source = include_str!("agents.rs");
            let command = source.split("pub async fn agent_start(").last().unwrap();
            let command = &command[..command.find("\n}\n").unwrap()];
            assert!(command.find("agents.admit(&entry)?").unwrap() < command.find("spawn_blocking").unwrap());
            assert!(!command.contains("user_path"));
            let admit = source.split("pub fn admit(").nth(1).unwrap();
            assert!(admit.contains("self.settings.get().run(entry)"), "the real function, not this test");
            assert!(!admit[..admit.find("\n        }\n").unwrap()].contains("find("));
        }
    }
}

/// The ticked agents and their paths, while local agents are on (docs/spec/ai-acp.md).
/// Async: the first call may wait for the user's login shell PATH.
#[cfg(desktop)]
#[tauri::command]
pub async fn agent_probe(agents: tauri::State<'_, std::sync::Arc<Agents>>) -> Result<host::Found, String> {
    let agents = agents.inner().clone();
    tauri::async_runtime::spawn_blocking(move || agents.probe()).await.map_err(|e| e.to_string())
}

/// Starts the ticked agent `entry` without a shell; its lines and its end come on `channel`.
#[cfg(desktop)]
#[tauri::command]
pub async fn agent_start(
    agents: tauri::State<'_, std::sync::Arc<Agents>>,
    entry: String,
    channel: tauri::ipc::Channel<String>,
) -> Result<host::Started, String> {
    // the settings first: a refused start runs nothing, not even the login shell
    let admitted = agents.admit(&entry)?;
    let sink: host::Sink = std::sync::Arc::new(move |text| {
        let _ = channel.send(text);
    });
    let agents = agents.inner().clone();
    // finding the program may wait for the user's PATH: off the async threads
    tauri::async_runtime::spawn_blocking(move || agents.launch(admitted, sink)).await.map_err(|e| e.to_string())?
}

/// The local agent settings, for the AI settings (docs/spec/ai-acp.md, Where the settings live).
#[cfg(desktop)]
#[tauri::command]
pub fn agent_settings_get(agents: tauri::State<'_, std::sync::Arc<Agents>>) -> crate::local_agents::Settings {
    agents.settings.get()
}

/// Saves the user's change from the AI settings (the switch with "I understand", a tick, the
/// custom command line), normalized; every running agent stops. A change that widens what
/// can be started is saved only after the user allows it in the native dialog
/// (agent_confirm.rs), shown in `language` (the page's interface language, used for nothing
/// else); a cancel answers `cancelled` and changes nothing.
#[cfg(desktop)]
#[tauri::command]
pub async fn agent_settings_set(
    app: tauri::AppHandle,
    window: tauri::Window,
    agents: tauri::State<'_, std::sync::Arc<Agents>>,
    settings: serde_json::Value,
    language: Option<String>,
) -> Result<crate::local_agents::Settings, String> {
    let agents = agents.inner().clone();
    // the dialog blocks: off the main thread and the async workers
    tauri::async_runtime::spawn_blocking(move || {
        let saved = agents
            .settings
            .set(&settings, |allowed| crate::agent_confirm::ask(&app, &window, language.as_deref(), allowed))?;
        agents.stop_all();
        Ok(saved)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(desktop)]
#[tauri::command]
pub fn agent_send(agents: tauri::State<'_, std::sync::Arc<Agents>>, agent: String, line: String) {
    agents.send(&agent, line);
}

#[cfg(desktop)]
#[tauri::command]
pub fn agent_stop(agents: tauri::State<'_, std::sync::Arc<Agents>>, agent: String) {
    agents.stop(&agent);
}

#[cfg(mobile)]
const NO_AGENT_HOST: &str = "The mobile app has no agent host.";

#[cfg(mobile)]
#[tauri::command]
pub fn agent_probe() -> Result<(), String> {
    Err(NO_AGENT_HOST.into())
}

#[cfg(mobile)]
#[tauri::command]
pub fn agent_start() -> Result<(), String> {
    Err(NO_AGENT_HOST.into())
}

#[cfg(mobile)]
#[tauri::command]
pub fn agent_send() -> Result<(), String> {
    Err(NO_AGENT_HOST.into())
}

#[cfg(mobile)]
#[tauri::command]
pub fn agent_stop() -> Result<(), String> {
    Err(NO_AGENT_HOST.into())
}

#[cfg(mobile)]
#[tauri::command]
pub fn agent_settings_get() -> Result<(), String> {
    Err(NO_AGENT_HOST.into())
}

#[cfg(mobile)]
#[tauri::command]
pub fn agent_settings_set() -> Result<(), String> {
    Err(NO_AGENT_HOST.into())
}
