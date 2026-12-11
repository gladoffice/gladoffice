// SPDX-License-Identifier: Apache-2.0
//! The user's own PATH for local agents (docs/spec/ai-acp.md, The program's PATH): an app
//! started from the desktop menu may have a short PATH without npm's or the user's own
//! folders. On macOS and Linux the app asks the user's login shell for its PATH once, with
//! a time limit, and puts the app's own entries after it. Windows keeps the app's PATH.

use std::ffi::OsString;
use std::sync::OnceLock;
#[cfg(unix)]
use std::time::Duration;

/// How long the login shell may take.
#[cfg(unix)]
const LIMIT: Duration = Duration::from_secs(5);
/// What the shell prints around its PATH, so its own greetings are left out.
#[cfg(unix)]
const MARK: &str = "__GLADOFFICE_PATH__";

/// The PATH between the markers of a login shell's output.
#[cfg(any(unix, test))]
pub fn between_markers(output: &[u8], mark: &str) -> Option<OsString> {
    let text = String::from_utf8_lossy(output);
    let start = text.find(mark)? + mark.len();
    let end = start + text[start..].find(mark)?;
    let path = text[start..end].trim();
    (!path.is_empty()).then(|| OsString::from(path))
}

/// `first`'s entries, then those of `then` not already in it.
#[cfg(unix)]
pub fn joined(first: &OsString, then: Option<&OsString>) -> OsString {
    let mut dirs: Vec<_> = std::env::split_paths(first).collect();
    for dir in then.map(std::env::split_paths).into_iter().flatten() {
        if !dirs.contains(&dir) {
            dirs.push(dir);
        }
    }
    std::env::join_paths(dirs).unwrap_or_else(|_| first.clone())
}

/// Runs `shell -l -i -c` printing PATH between markers, stdin closed. The whole lookup,
/// reading the output included, ends after `limit`: a startup file's background job that
/// keeps the output open does not hold it up once both markers came, and the shell is
/// killed when they have not come in time.
#[cfg(unix)]
pub fn login_shell_path(shell: &std::path::Path, limit: Duration) -> Option<OsString> {
    use std::io::Read;
    use std::process::{Command, Stdio};
    if !shell.is_absolute() {
        return None;
    }
    let script = format!("printf '%s%s%s' '{MARK}' \"$PATH\" '{MARK}'");
    let mut child = Command::new(shell)
        .args(["-l", "-i", "-c", &script])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut stdout = child.stdout.take()?;
    let (chunks, received) = std::sync::mpsc::channel::<Vec<u8>>();
    // left behind when the deadline passes: it ends when the last writer closes the output
    std::thread::spawn(move || {
        let mut buf = [0u8; 4096];
        while let Ok(read @ 1..) = stdout.read(&mut buf) {
            if chunks.send(buf[..read].to_vec()).is_err() {
                return;
            }
        }
    });
    let deadline = std::time::Instant::now() + limit;
    let mut out = Vec::new();
    let path = loop {
        let left = deadline.saturating_duration_since(std::time::Instant::now());
        match received.recv_timeout(left) {
            Ok(chunk) => {
                out.extend(chunk);
                if let Some(path) = between_markers(&out, MARK) {
                    break Some(path);
                }
            }
            // the output closed without both markers, or the time is up
            Err(_) => break None,
        }
    };
    let _ = child.kill();
    let _ = child.wait();
    path
}

/// The PATH to find agents with and give them: the login shell's, then the app's own; the
/// app's own alone without a shell, on a time-out or on Windows. Asked once.
pub fn user_path() -> Option<OsString> {
    static PATH: OnceLock<Option<OsString>> = OnceLock::new();
    PATH.get_or_init(|| {
        let own = std::env::var_os("PATH");
        #[cfg(unix)]
        {
            let shell = std::env::var_os("SHELL").map(std::path::PathBuf::from);
            if let Some(login) = shell.and_then(|shell| login_shell_path(&shell, LIMIT)) {
                return Some(joined(&login, own.as_ref()));
            }
        }
        own
    })
    .clone()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_login_shell_path_is_read_between_markers_and_falls_back() {
        let mark = "__M__";
        assert_eq!(
            between_markers(b"Welcome!\n__M__/usr/local/bin:/usr/bin__M__\nbye", mark),
            Some(OsString::from("/usr/local/bin:/usr/bin"))
        );
        assert_eq!(between_markers(b"no markers", mark), None);
        assert_eq!(between_markers(b"__M____M__", mark), None);
        assert_eq!(between_markers(b"__M__/bin", mark), None, "cut short");

        #[cfg(unix)]
        {
            let login = OsString::from("/home/u/.npm/bin:/usr/bin");
            let own = OsString::from("/usr/bin:/opt/app");
            assert_eq!(joined(&login, Some(&own)), OsString::from("/home/u/.npm/bin:/usr/bin:/opt/app"));
            assert_eq!(joined(&login, None), login);

            let dir = std::env::temp_dir().join(format!("gladoffice-user-path-{}", std::process::id()));
            std::fs::create_dir_all(&dir).unwrap();
            let fake = |name: &str, body: &str| {
                use std::os::unix::fs::PermissionsExt;
                let file = dir.join(name);
                std::fs::write(&file, format!("#!/bin/sh\n{body}\n")).unwrap();
                std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o755)).unwrap();
                file
            };
            // a shell that greets and then runs the script with its own PATH
            let greeting = fake("greeting-sh", "echo 'Hello from .profile'; PATH=/login/bin:/usr/bin; export PATH; eval \"$4\"");
            assert_eq!(login_shell_path(&greeting, LIMIT), Some(OsString::from("/login/bin:/usr/bin")));
            // one that hangs is killed after the limit
            let started = std::time::Instant::now();
            let hanging = fake("hanging-sh", "sleep 30");
            assert_eq!(login_shell_path(&hanging, Duration::from_millis(300)), None);
            assert!(started.elapsed() < Duration::from_secs(5));
            // a startup file's background job keeps the output open after the shell ended
            let started = std::time::Instant::now();
            let job = fake("job-sh", "sleep 5 & PATH=/login/bin; export PATH; eval \"$4\"");
            assert_eq!(login_shell_path(&job, LIMIT), Some(OsString::from("/login/bin")));
            assert!(started.elapsed() < Duration::from_secs(2), "the job is not waited for");
            let started = std::time::Instant::now();
            let silent = fake("silent-sh", "sleep 5 &");
            assert_eq!(login_shell_path(&silent, Duration::from_millis(300)), None);
            assert!(started.elapsed() < Duration::from_secs(2), "the time limit covers reading the output");
            // a relative or missing shell
            assert_eq!(login_shell_path(std::path::Path::new("sh"), LIMIT), None);
            assert_eq!(login_shell_path(&dir.join("missing"), LIMIT), None);
            // the real login shell, when there is one, gives some PATH
            if let Some(shell) = std::env::var_os("SHELL") {
                if let Some(path) = login_shell_path(std::path::Path::new(&shell), LIMIT) {
                    assert!(!path.is_empty());
                }
            }
            let _ = std::fs::remove_dir_all(&dir);
        }
    }
}
