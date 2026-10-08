//! Bounded subprocess jobs used by optional desktop tools. No shell commands.
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{
    atomic::{AtomicBool, AtomicU64, Ordering},
    Arc, LazyLock, Mutex,
};
use std::time::{Duration, Instant};
use tauri::Emitter;

struct Job {
    cancelled: Arc<AtomicBool>,
    started: bool,
}
static JOBS: LazyLock<Mutex<HashMap<String, Job>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
static SERIAL: AtomicU64 = AtomicU64::new(0);
#[tauri::command]
pub fn begin_native_job() -> Result<String, String> {
    let mut jobs = JOBS.lock().map_err(|_| "Native job registry unavailable")?;
    if jobs.len() >= 8 {
        return Err("Too many native jobs".into());
    }
    let id = format!(
        "{}-{}",
        std::process::id(),
        SERIAL.fetch_add(1, Ordering::SeqCst)
    );
    jobs.insert(
        id.clone(),
        Job {
            cancelled: Arc::new(AtomicBool::new(false)),
            started: false,
        },
    );
    Ok(id)
}
#[tauri::command]
pub fn cancel_native_job(id: String) -> Result<(), String> {
    if let Some(job) = JOBS
        .lock()
        .map_err(|_| "Native job registry unavailable")?
        .remove(&id)
    {
        job.cancelled.store(true, Ordering::SeqCst);
    }
    Ok(())
}
#[derive(Clone, serde::Serialize)]
struct Progress {
    id: String,
    stage: String,
    seconds: u64,
}
pub async fn execute<T: Send + 'static>(
    app: tauri::AppHandle,
    id: String,
    op: impl FnOnce(&AtomicBool, &dyn Fn(&str, u64)) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let cancelled = {
        let mut jobs = JOBS.lock().map_err(|_| "Native job registry unavailable")?;
        let job = jobs.get_mut(&id).ok_or("Native job cancelled or unknown")?;
        if job.started {
            return Err("Native job already started".into());
        }
        job.started = true;
        job.cancelled.clone()
    };
    let job_id = id.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        op(&cancelled, &|stage, seconds| {
            let _ = app.emit(
                "native-progress",
                Progress {
                    id: job_id.clone(),
                    stage: stage.into(),
                    seconds,
                },
            );
        })
    })
    .await;
    JOBS.lock()
        .map_err(|_| "Native job registry unavailable")?
        .remove(&id);
    result.map_err(|e| format!("Native job failed: {e}"))?
}
pub fn check_cancelled(cancelled: &AtomicBool) -> Result<(), String> {
    if cancelled.load(Ordering::SeqCst) {
        Err("Operation cancelled".into())
    } else {
        Ok(())
    }
}
pub fn find_program(env: &str, names: &[&str], candidates: &[PathBuf]) -> Option<PathBuf> {
    if let Some(explicit) = std::env::var_os(env) {
        let path = PathBuf::from(explicit);
        if path.is_file() {
            return Some(path);
        }
    }
    if let Some(path) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path) {
            for name in names {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    candidates.iter().find(|p| p.is_file()).cloned()
}
fn stop(child: &mut Child) {
    #[cfg(unix)]
    unsafe {
        libc::kill(-(child.id() as i32), libc::SIGKILL);
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW: cancelling must not flash a console window.
        let _ = Command::new("taskkill")
            .args(["/PID", &child.id().to_string(), "/T", "/F"])
            .creation_flags(0x08000000)
            .output();
    }
    let _ = child.kill();
    let _ = child.wait();
}
pub struct Output {
    pub success: bool,
    pub code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
}
impl Output {
    pub fn require_success(self, tool: &str) -> Result<Self, String> {
        if self.success {
            Ok(self)
        } else {
            Err(format!(
                "{tool} failed: {} {}",
                self.stderr.chars().take(1500).collect::<String>(),
                self.stdout.chars().take(1500).collect::<String>()
            ))
        }
    }
}
pub fn run(
    cmd: &mut Command,
    work: &Path,
    cancelled: &AtomicBool,
    timeout: Duration,
    stage: &str,
    progress: &dyn Fn(&str, u64),
) -> Result<Output, String> {
    check_cancelled(cancelled)?;
    let logs = tempfile::Builder::new()
        .prefix("logs-")
        .tempdir_in(work)
        .map_err(|e| e.to_string())?;
    let stdout = logs.path().join("stdout");
    let stderr = logs.path().join("stderr");
    cmd.stdin(Stdio::null())
        .stdout(Stdio::from(
            std::fs::File::create(&stdout).map_err(|e| e.to_string())?,
        ))
        .stderr(Stdio::from(
            std::fs::File::create(&stderr).map_err(|e| e.to_string())?,
        ));
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        cmd.process_group(0);
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Cannot start {stage}: {e}"))?;
    let started = Instant::now();
    let mut reported = u64::MAX;
    let status = loop {
        let oversized = [&stdout, &stderr, &work.join("output.pdf")]
            .iter()
            .any(|p| {
                std::fs::metadata(p).is_ok_and(|m| {
                    m.len()
                        > if p.ends_with("output.pdf") {
                            256 * 1024 * 1024
                        } else {
                            8 * 1024 * 1024
                        }
                })
            });
        if cancelled.load(Ordering::SeqCst) || started.elapsed() > timeout || oversized {
            stop(&mut child);
            check_cancelled(cancelled)?;
            return Err(if oversized {
                "Native tool output exceeds its size limit"
            } else {
                "Native tool timed out"
            }
            .into());
        }
        let seconds = started.elapsed().as_secs();
        if seconds != reported {
            progress(stage, seconds);
            reported = seconds;
        }
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(e) => {
                stop(&mut child);
                return Err(e.to_string());
            }
        }
    };
    check_cancelled(cancelled)?;
    let read_log = |path| -> Result<String, String> {
        use std::io::Read;
        let mut bytes = Vec::new();
        std::fs::File::open(path)
            .map_err(|e| e.to_string())?
            .take(8 * 1024 * 1024)
            .read_to_end(&mut bytes)
            .map_err(|e| e.to_string())?;
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    };
    Ok(Output {
        success: status.success(),
        code: status.code(),
        stdout: read_log(stdout)?,
        stderr: read_log(stderr)?,
    })
}
pub fn read_pdf(path: &Path) -> Result<Vec<u8>, String> {
    let meta = std::fs::metadata(path).map_err(|e| format!("No output PDF: {e}"))?;
    if meta.len() > 256 * 1024 * 1024 {
        return Err("Output PDF exceeds 256 MB".into());
    }
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    if !bytes.starts_with(b"%PDF-") {
        return Err("Native tool did not produce a PDF".into());
    }
    Ok(bytes)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn jobs_are_cancelled_and_removed() {
        let id = begin_native_job().unwrap();
        let flag = JOBS.lock().unwrap().get(&id).unwrap().cancelled.clone();
        cancel_native_job(id.clone()).unwrap();
        assert!(flag.load(Ordering::SeqCst));
        assert!(!JOBS.lock().unwrap().contains_key(&id));
    }
    #[test]
    #[cfg(unix)]
    fn running_processes_are_cancelled() {
        let temp = tempfile::tempdir().unwrap();
        let cancelled = Arc::new(AtomicBool::new(false));
        let flag = cancelled.clone();
        let thread = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(150));
            flag.store(true, Ordering::SeqCst);
        });
        let start = Instant::now();
        let result = run(
            Command::new("sh").args(["-c", "sleep 30"]),
            temp.path(),
            &cancelled,
            Duration::from_secs(40),
            "test",
            &|_, _| {},
        );
        thread.join().unwrap();
        assert!(result.is_err());
        assert!(start.elapsed() < Duration::from_secs(3));
    }
}
