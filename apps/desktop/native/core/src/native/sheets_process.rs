// SPDX-License-Identifier: Apache-2.0
// The native spreadsheet engine in a child process (docs/spec/native-compute.md, Sheets,
// Panic safety): the app binary run again with `--sheets-engine`, one process per page
// client, speaking the command's frames over stdin and stdout. A panic or a crash in the
// child ends only the one engine, which answers `fatal` as a trapped WASM worker does, and
// the next call starts a fresh process.
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::io::{self, BufReader, Read, Write};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::{Arc, LazyLock, Mutex};

pub const FLAG: &str = "--sheets-engine";

/// Started as the engine: `args_os`, as an argument that is not UTF-8 (a file name) must
/// reach the app's own UTF-8 relaunch, not panic here (launch_files.rs, utf8_relaunch).
pub fn is_engine_launch(args: impl IntoIterator<Item = std::ffi::OsString>) -> bool {
    args.into_iter().nth(1).is_some_and(|arg| arg == FLAG)
}
/// Written first by the child: what comes before it on stdout is not the protocol's.
const READY: &[u8] = b"GLADSHEETS1\n";

/// The child's side: each message is a little-endian u64 length and that many bytes, a
/// frame in, a frame out (an `{ "error" }` frame when the request itself was broken),
/// until stdin closes with the app.
pub fn serve(mut input: impl Read, mut output: impl Write) -> io::Result<()> {
    output.write_all(READY)?;
    output.flush()?;
    while let Some(frame) = read_message(&mut input)? {
        let answer = super::sheets::call(&frame)
            .or_else(|message| super::encode_frame(&json!({ "error": message }), &[]));
        write_message(&mut output, &answer.map_err(io::Error::other)?)?;
    }
    Ok(())
}

/// The child's protocol channel: a copy of its stdout, whose fd 1 (or standard output handle)
/// then points at stderr, so that what the engine prints (IronCalc's importer `println!`s
/// what it does not know) cannot reach the frames.
pub fn protocol_output() -> io::Result<std::fs::File> {
    io::stdout().flush()?;
    #[cfg(unix)]
    {
        use std::os::fd::AsFd;
        let protocol = io::stdout().as_fd().try_clone_to_owned()?;
        // SAFETY: plain descriptor calls on the process's own standard descriptors
        if unsafe { libc::dup2(libc::STDERR_FILENO, libc::STDOUT_FILENO) } < 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(protocol.into())
    }
    #[cfg(windows)]
    {
        use std::os::windows::io::AsHandle;
        use windows::Win32::System::Console::{
            GetStdHandle, SetStdHandle, STD_ERROR_HANDLE, STD_OUTPUT_HANDLE,
        };
        let protocol = io::stdout().as_handle().try_clone_to_owned()?;
        // SAFETY: swaps the process's standard output handle for its standard error handle;
        // Rust's stdout looks the handle up on every write
        unsafe {
            let error = GetStdHandle(STD_ERROR_HANDLE).map_err(io::Error::other)?;
            SetStdHandle(STD_OUTPUT_HANDLE, error).map_err(io::Error::other)?;
        }
        Ok(protocol.into())
    }
}

/// Larger than any frame the app sends or answers: a longer length is not a frame.
const MAX_FRAME: u64 = 1 << 34;

fn read_message(input: &mut impl Read) -> io::Result<Option<Vec<u8>>> {
    let mut length = [0u8; 8];
    match input.read_exact(&mut length) {
        Err(e) if e.kind() == io::ErrorKind::UnexpectedEof => return Ok(None),
        other => other?,
    }
    let length = u64::from_le_bytes(length);
    if length > MAX_FRAME {
        return Err(io::Error::other("not a frame"));
    }
    // grown as the bytes come, never allocated from the length alone
    let mut bytes = Vec::new();
    input.take(length).read_to_end(&mut bytes)?;
    if bytes.len() as u64 != length {
        return Err(io::ErrorKind::UnexpectedEof.into());
    }
    Ok(Some(bytes))
}

fn write_message(output: &mut impl Write, bytes: &[u8]) -> io::Result<()> {
    output.write_all(&(bytes.len() as u64).to_le_bytes())?;
    output.write_all(bytes)?;
    output.flush()
}

/// The pipes to a running engine process.
struct Pipes {
    input: ChildStdin,
    output: BufReader<ChildStdout>,
}

/// One client's engine: the pipes, locked for a call's whole exchange, and the process,
/// locked only to start or kill it, so that `dispose` and a page load can kill a busy engine
/// (its call then reads the end of the pipe and answers fatal).
#[derive(Default)]
struct Slot {
    pipes: Mutex<Option<Pipes>>,
    process: Mutex<Option<Child>>,
}
impl Slot {
    fn start(&self) -> io::Result<Pipes> {
        let (program, args, env) = child_command()?;
        let mut process = Command::new(program)
            .args(args)
            .envs(env)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            // never a pipe nobody drains (IronCalc `dbg!`s to it)
            .stderr(Stdio::null())
            .spawn()?;
        #[cfg(windows)]
        with_the_app(&process);
        let input = process.stdin.take();
        let output = process.stdout.take();
        *self.process.lock().unwrap_or_else(|e| e.into_inner()) = Some(process);
        let input = input.ok_or_else(|| io::Error::other("no stdin"))?;
        let mut output = BufReader::new(output.ok_or_else(|| io::Error::other("no stdout"))?);
        let mut seen = Vec::new();
        let mut byte = [0u8];
        while !seen.ends_with(READY) {
            // the test harness writes its own lines first
            if seen.len() > 4096 {
                return Err(io::Error::other("not the spreadsheet engine"));
            }
            output.read_exact(&mut byte)?;
            seen.push(byte[0]);
        }
        Ok(Pipes { input, output })
    }
    fn kill(&self) {
        let process = self
            .process
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take();
        if let Some(mut process) = process {
            let _ = process.kill();
            let _ = process.wait();
        }
    }
}
impl Drop for Slot {
    fn drop(&mut self) {
        self.kill();
    }
}

/// Puts an engine in the app's job, which kills it when the app's last handle to the job
/// closes: when the app ends in any way, a busy engine ends with it (on other systems an
/// engine waiting for a call ends when its stdin closes; `end_all` covers an orderly exit).
#[cfg(windows)]
fn with_the_app(process: &Child) {
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
        SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
        JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };
    // the job's handle, never closed: it closes with the app
    static JOB: LazyLock<Option<usize>> = LazyLock::new(|| {
        // SAFETY: a new unnamed job and its limits, from a struct of the size given
        unsafe {
            let job = CreateJobObjectW(None, windows::core::PCWSTR::null()).ok()?;
            let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                std::ptr::from_ref(&limits).cast(),
                std::mem::size_of_val(&limits) as u32,
            )
            .ok()?;
            Some(job.0 as usize)
        }
    });
    if let Some(job) = *JOB {
        // SAFETY: the job above and the live child's own process handle
        let _ =
            unsafe { AssignProcessToJobObject(HANDLE(job as _), HANDLE(process.as_raw_handle())) };
    }
}

/// Collects the engines that died while idle (a crash between calls), so none stays a
/// zombie until its client's next call; run on every call. Their next call answers fatal.
fn reap(slots: &[Arc<Slot>]) {
    for slot in slots {
        if let Ok(mut process) = slot.process.try_lock() {
            if let Some(child) = process.as_mut() {
                let _ = child.try_wait();
            }
        }
    }
}

fn exchange(pipes: &mut Pipes, frame: &[u8]) -> io::Result<Vec<u8>> {
    write_message(&mut pipes.input, frame)?;
    read_message(&mut pipes.output)?.ok_or_else(|| io::ErrorKind::UnexpectedEof.into())
}

/// The engine child's program, arguments and environment.
type ChildCommand = (std::path::PathBuf, Vec<String>, Vec<(String, String)>);

/// The `gladoffice-engine` binary, when the shell is not a Rust binary that can run itself
/// again as the engine (the Node addon; desktop-electron.md, Process model).
static ENGINE_BINARY: std::sync::OnceLock<std::path::PathBuf> = std::sync::OnceLock::new();

pub fn use_engine_binary(path: std::path::PathBuf) {
    let _ = ENGINE_BINARY.set(path);
}

#[cfg(not(test))]
fn child_command() -> io::Result<ChildCommand> {
    if let Some(binary) = ENGINE_BINARY.get() {
        return Ok((binary.clone(), Vec::new(), Vec::new()));
    }
    Ok((own_binary()?, vec![FLAG.into()], Vec::new()))
}

/// This very binary: on Linux through /proc, which still runs it after a package upgrade has
/// replaced or removed the file, so a page never talks to another version's engine.
fn own_binary() -> io::Result<std::path::PathBuf> {
    if cfg!(target_os = "linux") {
        Ok("/proc/self/exe".into())
    } else {
        std::env::current_exe()
    }
}
/// In tests the test binary is the child: it runs `tests::child_engine`, which serves.
#[cfg(test)]
fn child_command() -> io::Result<ChildCommand> {
    let args = [
        "--exact",
        "native::sheets_process::tests::child_engine",
        "--nocapture",
        "--test-threads=1",
    ];
    Ok((
        own_binary()?,
        args.map(String::from).to_vec(),
        vec![(tests::CHILD_ENV.into(), "1".into())],
    ))
}

/// Each page client's engine, started on its first call, by its webview's label and the
/// client's id (`page_loading` ends a page's); and the ids that were ended, so that a call
/// racing their `dispose` (a fire-and-forget release) never starts one nobody will end.
#[derive(Default)]
struct Engines {
    engines: HashMap<String, Arc<Slot>>,
    ended: HashSet<String>,
}
static ENGINES: LazyLock<Mutex<Engines>> = LazyLock::new(Default::default);

fn answer(meta: Value) -> Result<Vec<u8>, String> {
    super::encode_frame(&meta, &[])
}

fn stopped() -> Result<Vec<u8>, String> {
    answer(json!({ "ok": false, "message": "The spreadsheet engine stopped", "fatal": true }))
}

fn end(keys: impl Fn(&str) -> bool) {
    let gone: Vec<Arc<Slot>> = {
        let mut all = ENGINES.lock().unwrap_or_else(|e| e.into_inner());
        let keys: Vec<String> = all.engines.keys().filter(|k| keys(k)).cloned().collect();
        all.ended.extend(keys.iter().cloned());
        keys.iter()
            .filter_map(|key| all.engines.remove(key))
            .collect()
    };
    // a busy call holds its slot: killing the process ends that call too
    gone.iter().for_each(|slot| slot.kill());
}

/// The app exits: every engine ends, busy or not.
pub fn end_all() {
    end(|_| true);
}

/// A page (re)loads in the webview `page`: the engines its last load started end, as its
/// workers did.
pub fn page_loading(page: &str) {
    let prefix = format!("{page}\n");
    end(|key| key.starts_with(&prefix));
}

/// `sheets::call`, run in the engine process of the client in the webview `page`.
pub fn call(page: &str, frame: &[u8]) -> Result<Vec<u8>, String> {
    let (meta, _) = super::decode_frame(frame)?;
    let engine = format!(
        "{page}\n{}",
        meta["engine"].as_str().ok_or("The call names no engine.")?
    );
    let done = answer(json!({ "ok": true, "result": null }));
    if meta["command"] == "dispose" {
        ENGINES
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .ended
            .insert(engine.clone());
        end(|key| key == engine);
        return done;
    }
    let running: Vec<Arc<Slot>> = {
        let all = ENGINES.lock().unwrap_or_else(|e| e.into_inner());
        all.engines.values().cloned().collect()
    };
    reap(&running);
    drop(running);
    let slot = {
        let mut all = ENGINES.lock().unwrap_or_else(|e| e.into_inner());
        let release = meta["command"] == "release";
        if all.ended.contains(&engine) {
            return if release { done } else { stopped() };
        }
        if release && !all.engines.contains_key(&engine) {
            // nothing held where no engine runs
            return done;
        }
        Arc::clone(all.engines.entry(engine).or_default())
    };
    let mut pipes = slot.pipes.lock().unwrap_or_else(|e| e.into_inner());
    if pipes.is_none() {
        match slot.start() {
            Ok(started) => *pipes = Some(started),
            Err(e) => {
                slot.kill();
                return Err(format!("The spreadsheet engine did not start: {e}"));
            }
        }
    }
    let reply = exchange(pipes.as_mut().expect("started above"), frame);
    let reply = reply
        .ok()
        .filter(|reply| super::decode_frame(reply).is_ok());
    let Some(reply) = reply else {
        // a crash, a panic's abort, a kill, or a reply that is not the protocol: this
        // engine's sessions are gone, as a trapped worker's, and the next call starts afresh
        *pipes = None;
        slot.kill();
        return stopped();
    };
    let (meta, _) = super::decode_frame(&reply)?;
    match meta.get("error").and_then(Value::as_str) {
        Some(message) => Err(message.to_string()),
        None => Ok(reply),
    }
}

#[cfg(test)]
pub(super) mod tests {
    use super::*;
    use crate::native::{decode_frame, encode_frame};

    pub const CHILD_ENV: &str = "GLADOFFICE_SHEETS_ENGINE_CHILD";

    /// Not a test of its own: the child process of the tests below.
    #[test]
    fn child_engine() {
        if std::env::var_os(CHILD_ENV).is_some() {
            serve(io::stdin().lock(), protocol_output().unwrap()).unwrap();
            std::process::exit(0);
        }
    }

    fn repo(path: &str) -> Vec<u8> {
        std::fs::read(format!("{}/../../../../{path}", env!("CARGO_MANIFEST_DIR"))).unwrap()
    }

    fn request(engine: &str, command: &str, args: Value, payload: &[u8]) -> Value {
        let meta = json!({ "engine": engine, "command": command, "args": args });
        let frame = call("test", &encode_frame(&meta, payload).unwrap()).unwrap();
        decode_frame(&frame).unwrap().0
    }

    #[test]
    fn the_engine_answers_from_its_own_process() {
        let bytes = repo("packages/xlsx-wasm/tests/fixture.xlsx");
        let file = json!({ "$bytes": [0, bytes.len()] });
        let opened = request(
            "process a",
            "open",
            json!([file, "a.xlsx", "en", null, false]),
            &bytes,
        );
        assert_eq!(opened["ok"], true, "{opened}");
        let session = opened["result"]["sessionId"].clone();
        let sheet = opened["result"]["sheets"][0]["id"].clone();
        let read = request(
            "process a",
            "readFormulaCells",
            json!([session, sheet]),
            &[],
        );
        assert_eq!(read["ok"], true, "{read}");
        let other = request(
            "process b",
            "readFormulaCells",
            json!([session, sheet]),
            &[],
        );
        assert_eq!(
            other["ok"], false,
            "another client's process has no such session"
        );
        assert!(
            call("test", &[1]).is_err(),
            "a broken frame is the caller's error"
        );
        let broken = encode_frame(
            &json!({ "engine": "process a", "command": "x", "args": [{ "$bytes": [0, 9] }] }),
            &[],
        )
        .unwrap();
        assert_eq!(
            decode_frame(&call("test", &broken).unwrap()).unwrap().0["fatal"],
            false
        );
        request("process a", "dispose", json!([]), &[]);
        request("process b", "dispose", json!([]), &[]);
    }

    #[test]
    fn what_the_engine_prints_does_not_reach_the_protocol() {
        // IronCalc's importer prints "Unexpected feature" for this file's vertAlign font
        let bytes = repo("fixtures/sheets/02-fonts-fills-borders.xlsx");
        let file = json!({ "$bytes": [0, bytes.len()] });
        let opened = request(
            "printing",
            "open",
            json!([file, "a.xlsx", "en", null, false]),
            &bytes,
        );
        let session = opened["result"]["sessionId"].clone();
        let sheet = opened["result"]["sheets"][0]["name"].clone();
        let edits = json!([{ "sheet": sheet, "row": 40, "column": 0, "input": "=1+1" }]);
        let range = json!({ "startRow": 40, "endRow": 40, "startColumn": 0, "endColumn": 0 });
        let reads = json!([{ "sheet": sheet, "range": range }]);
        let recalc = request(
            "printing",
            "recalcCells",
            json!([session, edits, reads]),
            &[],
        );
        assert_eq!(recalc["ok"], true, "{recalc}");
        assert_eq!(recalc["result"]["cells"][0]["formatted"], "2");
        request("printing", "dispose", json!([]), &[]);
    }

    #[test]
    fn a_crashed_engine_is_fatal_for_its_client_only_and_the_next_call_starts_afresh() {
        let bytes = repo("packages/xlsx-wasm/tests/fixture.xlsx");
        let file = json!({ "$bytes": [0, bytes.len()] });
        let open = |engine: &str| {
            request(
                engine,
                "open",
                json!([file, "a.xlsx", "en", null, false]),
                &bytes,
            )
        };
        assert_eq!(open("crash")["ok"], true);
        assert_eq!(open("bystander")["ok"], true);
        let slot = Arc::clone(&ENGINES.lock().unwrap().engines["test\ncrash"]);
        // killed from outside, as a crash: the slot still thinks it runs
        let process = slot.process.lock().unwrap().as_mut().unwrap().kill();
        process.unwrap();
        let lost = request("crash", "prewarm", json!([]), &[]);
        assert_eq!(
            (lost["ok"].clone(), lost["fatal"].clone()),
            (json!(false), json!(true))
        );
        assert_eq!(request("bystander", "prewarm", json!([]), &[])["ok"], true);
        assert_eq!(open("crash")["ok"], true, "a fresh process");
        request("crash", "dispose", json!([]), &[]);
        request("bystander", "dispose", json!([]), &[]);
    }

    #[test]
    fn dispose_ends_a_busy_engine_at_once() {
        request("busy", "prewarm", json!([]), &[]);
        let busy = std::thread::spawn(|| request("busy", "testBusy", json!([]), &[]));
        std::thread::sleep(std::time::Duration::from_millis(300));
        let start = std::time::Instant::now();
        request("busy", "dispose", json!([]), &[]);
        let answer = busy.join().unwrap();
        assert!(
            start.elapsed().as_secs() < 5,
            "the busy call ended with its process"
        );
        assert_eq!(answer["fatal"], true);
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn an_engine_that_dies_idle_is_collected_on_the_next_call() {
        request("dies idle", "prewarm", json!([]), &[]);
        let slot = Arc::clone(&ENGINES.lock().unwrap().engines["test\ndies idle"]);
        let pid = slot.process.lock().unwrap().as_ref().unwrap().id();
        // SAFETY: a signal to the test's own child
        unsafe { libc::kill(pid as i32, libc::SIGKILL) };
        let gone = || !std::path::Path::new(&format!("/proc/{pid}")).exists();
        for _ in 0..50 {
            request("bystander of the dead", "prewarm", json!([]), &[]);
            if gone() {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
        assert!(gone(), "no zombie left");
        assert_eq!(
            request("dies idle", "prewarm", json!([]), &[])["fatal"],
            true
        );
        request("dies idle", "dispose", json!([]), &[]);
        request("bystander of the dead", "dispose", json!([]), &[]);
    }

    #[test]
    fn a_disposed_engine_never_starts_again() {
        request("gone", "prewarm", json!([]), &[]);
        request("gone", "dispose", json!([]), &[]);
        assert_eq!(request("gone", "release", json!([1]), &[])["ok"], true);
        assert_eq!(request("gone", "prewarm", json!([]), &[])["fatal"], true);
        assert!(!ENGINES.lock().unwrap().engines.contains_key("test\ngone"));
        // a release alone never starts one either
        assert_eq!(request("never", "release", json!([1]), &[])["ok"], true);
        assert!(!ENGINES.lock().unwrap().engines.contains_key("test\nnever"));
    }

    #[test]
    fn a_launch_with_a_name_that_is_not_utf8_is_not_the_engine_and_does_not_panic() {
        #[cfg(unix)]
        let odd: std::ffi::OsString =
            std::os::unix::ffi::OsStringExt::from_vec(b"r\xffport.xlsx".to_vec());
        #[cfg(windows)]
        let odd: std::ffi::OsString =
            std::os::windows::ffi::OsStringExt::from_wide(&[0x72, 0xD800, 0x78]);
        let app = std::ffi::OsString::from("gladoffice");
        assert!(!is_engine_launch([odd.clone(), odd.clone()]));
        assert!(!is_engine_launch([app.clone(), odd]));
        assert!(is_engine_launch([app, FLAG.into()]));
    }

    #[test]
    fn a_reloaded_page_ends_its_engines_only() {
        let start = |page: &str, engine: &str| {
            let meta = json!({ "engine": engine, "command": "prewarm", "args": [] });
            call(page, &encode_frame(&meta, &[]).unwrap()).unwrap();
        };
        start("reloaded", "x");
        start("other", "x");
        page_loading("reloaded");
        let all = ENGINES.lock().unwrap();
        assert!(!all.engines.contains_key("reloaded\nx"));
        assert!(all.engines.contains_key("other\nx"));
        drop(all);
        page_loading("other");
    }

    /// The pipe's cost on top of `sheets::tests::bench`. Run with `SHEETS_BENCH=<file.xlsx>
    /// cargo test --release --lib native::sheets_process::tests::bench -- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn bench() {
        let path = std::env::var("SHEETS_BENCH").expect("SHEETS_BENCH names a workbook");
        let bytes = std::fs::read(path).unwrap();
        let file = json!({ "$bytes": [0, bytes.len()] });
        for run in 1..=3 {
            let engine = format!("bench {run}");
            request(&engine, "prewarm", json!([]), &[]);
            let start = std::time::Instant::now();
            let meta = json!({ "engine": engine, "command": "open", "args": [file, "b.xlsx", "en", null, false] });
            let frame = call("test", &encode_frame(&meta, &bytes).unwrap()).unwrap();
            let child = start.elapsed();
            assert_eq!(decode_frame(&frame).unwrap().0["ok"], true);
            let start = std::time::Instant::now();
            let meta = json!({ "engine": format!("in {run}"), "command": "open", "args": [file, "b.xlsx", "en", null, false] });
            super::super::sheets::call(&encode_frame(&meta, &bytes).unwrap()).unwrap();
            let in_process = start.elapsed();
            println!(
                "run {run}: open in a child {:.0} ms, in process {:.0} ms",
                child.as_secs_f64() * 1e3,
                in_process.as_secs_f64() * 1e3
            );
            request(&engine, "dispose", json!([]), &[]);
            super::super::sheets::call(
                &encode_frame(
                    &json!({ "engine": format!("in {run}"), "command": "dispose" }),
                    &[],
                )
                .unwrap(),
            )
            .unwrap();
        }
    }
}
