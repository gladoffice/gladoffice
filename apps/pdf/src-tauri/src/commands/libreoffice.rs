//! LibreOffice bridge: detect a system installation and run headless conversions.
use std::collections::HashMap;
#[allow(unused_imports)]
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::{Duration, Instant};

use tauri::ipc::{Request, Response};
use tauri::Emitter;

static COUNTER: AtomicU64 = AtomicU64::new(0);
static JOBS: LazyLock<Mutex<HashMap<String, Arc<AtomicBool>>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

#[derive(Clone, serde::Serialize)]
struct ConversionProgress {
    id: String,
    stage: &'static str,
    seconds: u64,
}

#[tauri::command]
pub fn begin_libreoffice_conversion() -> Result<String, String> {
    let mut jobs = JOBS.lock().map_err(|_| "Conversion registry unavailable")?;
    if jobs.len() >= 16 {
        return Err("Too many conversions".into());
    }
    let id = format!(
        "{}-{}",
        std::process::id(),
        COUNTER.fetch_add(1, Ordering::SeqCst)
    );
    jobs.insert(id.clone(), Arc::new(AtomicBool::new(false)));
    Ok(id)
}

#[tauri::command]
pub fn cancel_libreoffice_conversion(id: String) -> Result<(), String> {
    if let Some(cancelled) = JOBS
        .lock()
        .map_err(|_| "Conversion registry unavailable")?
        .remove(&id)
    {
        cancelled.store(true, Ordering::SeqCst);
    }
    Ok(())
}

fn stop_child(child: &mut Child) {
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

fn candidates() -> Vec<PathBuf> {
    let mut out = Vec::new();
    #[cfg(target_os = "windows")]
    {
        for base in [
            "C:\\Program Files\\LibreOffice",
            "C:\\Program Files (x86)\\LibreOffice",
        ] {
            out.push(Path::new(base).join("program").join("soffice.exe"));
        }
        if let Ok(local) = std::env::var("LOCALAPPDATA") {
            out.push(
                Path::new(&local)
                    .join("Programs")
                    .join("LibreOffice")
                    .join("program")
                    .join("soffice.exe"),
            );
        }
    }
    #[cfg(target_os = "macos")]
    {
        out.push(PathBuf::from(
            "/Applications/LibreOffice.app/Contents/MacOS/soffice",
        ));
        if let Ok(home) = std::env::var("HOME") {
            out.push(Path::new(&home).join("Applications/LibreOffice.app/Contents/MacOS/soffice"));
        }
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        out.push(PathBuf::from("/usr/bin/soffice"));
        out.push(PathBuf::from("/usr/bin/libreoffice"));
        out.push(PathBuf::from("/usr/lib/libreoffice/program/soffice"));
        out.push(PathBuf::from("/usr/lib64/libreoffice/program/soffice"));
        out.push(PathBuf::from("/snap/bin/libreoffice"));
        out.push(PathBuf::from(
            "/var/lib/flatpak/exports/bin/org.libreoffice.LibreOffice",
        ));
        if let Ok(entries) = std::fs::read_dir("/opt") {
            for e in entries.flatten() {
                let name = e.file_name().to_string_lossy().to_lowercase();
                if name.starts_with("libreoffice") {
                    out.push(e.path().join("program").join("soffice"));
                }
            }
        }
    }
    out
}

/// Search PATH for `name`.
fn on_path(name: &str) -> Option<PathBuf> {
    let path = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path) {
        let p = dir.join(name);
        if p.is_file() {
            return Some(p);
        }
    }
    None
}

/// The soffice executable, if any.
pub fn find_soffice() -> Option<PathBuf> {
    if let Ok(explicit) = std::env::var("GLADOFFICE_PDF_SOFFICE") {
        let p = PathBuf::from(explicit);
        if p.is_file() {
            return Some(p);
        }
    }
    for name in ["soffice", "soffice.exe", "libreoffice"] {
        if let Some(p) = on_path(name) {
            return Some(p);
        }
    }
    candidates().into_iter().find(|p| p.is_file())
}

#[tauri::command]
pub fn detect_libreoffice() -> Option<String> {
    find_soffice().map(|p| p.to_string_lossy().into_owned())
}

/// Import filter needed when the source is a PDF.
fn pdf_import_filter(to: &str) -> Option<&'static str> {
    match to {
        "docx" | "doc" | "odt" | "rtf" | "txt" => Some("writer_pdf_import"),
        "xlsx" | "xls" | "ods" | "csv" => Some("calc_pdf_import"),
        "pptx" | "ppt" | "odp" => Some("impress_pdf_import"),
        _ => None,
    }
}

fn safe_ext(ext: &str) -> Result<String, String> {
    let e = ext.trim().trim_start_matches('.').to_ascii_lowercase();
    if e.is_empty() || e.len() > 8 || !e.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(format!("unsupported format '{ext}'"));
    }
    Ok(e)
}

/// Convert `bytes` from `from` to `to` with a headless LibreOffice.
#[cfg(test)]
pub fn convert(bytes: &[u8], from: &str, to: &str) -> Result<Vec<u8>, String> {
    convert_with_progress(bytes, from, to, &AtomicBool::new(false), |_, _| {})
}

fn convert_with_progress(
    bytes: &[u8],
    from: &str,
    to: &str,
    cancelled: &AtomicBool,
    progress: impl Fn(&'static str, u64),
) -> Result<Vec<u8>, String> {
    if cancelled.load(Ordering::SeqCst) {
        return Err("Conversion cancelled".into());
    }
    progress("preparing", 0);
    let soffice = find_soffice().ok_or_else(|| "LibreOffice is not installed".to_string())?;
    let from = safe_ext(from)?;
    let to = safe_ext(to)?;
    let id = COUNTER.fetch_add(1, Ordering::SeqCst);
    let work = std::env::temp_dir().join(format!("gladoffice-pdf-lo-{}-{}", std::process::id(), id));
    std::fs::create_dir_all(&work).map_err(|e| format!("Cannot create {}: {e}", work.display()))?;
    let result = (|| {
        let input = work.join(format!("input.{from}"));
        std::fs::write(&input, bytes)
            .map_err(|e| format!("Cannot write {}: {e}", input.display()))?;
        // A private profile: conversions must not queue behind a running LibreOffice.
        let profile = work.join("profile");
        let profile_url = tauri::Url::from_directory_path(&profile)
            .map_err(|_| "Cannot create LibreOffice profile URL")?;
        let mut cmd = Command::new(&soffice);
        cmd.arg(format!("-env:UserInstallation={profile_url}"))
            .arg("--headless")
            .arg("--norestore")
            .arg("--nologo");
        if from == "pdf" {
            if let Some(filter) = pdf_import_filter(&to) {
                cmd.arg(format!("--infilter={filter}"));
            }
        }
        cmd.arg("--convert-to")
            .arg(&to)
            .arg("--outdir")
            .arg(&work)
            .arg(&input);
        let stdout_path = work.join("stdout.log");
        let stderr_path = work.join("stderr.log");
        cmd.stdout(Stdio::from(
            std::fs::File::create(&stdout_path).map_err(|e| e.to_string())?,
        ));
        cmd.stderr(Stdio::from(
            std::fs::File::create(&stderr_path).map_err(|e| e.to_string())?,
        ));
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            cmd.process_group(0);
        }
        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Cannot run LibreOffice: {e}"))?;
        let seconds = wait_for_conversion(&mut child, cancelled, &progress)?;
        progress("reading", seconds);
        let produced = work.join(format!("input.{to}"));
        if !produced.is_file() {
            let stdout = std::fs::read_to_string(stdout_path).unwrap_or_default();
            let stderr = std::fs::read_to_string(stderr_path).unwrap_or_default();
            return Err(format!(
                "LibreOffice did not produce a .{to} file. {}{}",
                stdout.trim(),
                stderr.trim()
            ));
        }
        std::fs::read(&produced).map_err(|e| format!("Cannot read {}: {e}", produced.display()))
    })();
    let _ = std::fs::remove_dir_all(&work);
    result
}

fn wait_for_conversion(
    child: &mut Child,
    cancelled: &AtomicBool,
    progress: &impl Fn(&'static str, u64),
) -> Result<u64, String> {
    let started = Instant::now();
    let mut reported = u64::MAX;
    loop {
        if cancelled.load(Ordering::SeqCst) {
            stop_child(child);
            return Err("Conversion cancelled".into());
        }
        if started.elapsed() > Duration::from_secs(600) {
            stop_child(child);
            return Err("LibreOffice conversion timed out after 10 minutes".into());
        }
        let seconds = started.elapsed().as_secs();
        if seconds != reported {
            progress("converting", seconds);
            reported = seconds;
        }
        match child.try_wait() {
            Ok(Some(status)) => {
                if !status.success() {
                    return Err(format!("LibreOffice exited with {status}"));
                }
                break;
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(100)),
            Err(error) => {
                stop_child(child);
                return Err(error.to_string());
            }
        }
    }
    if cancelled.load(Ordering::SeqCst) {
        return Err("Conversion cancelled".into());
    }
    Ok(started.elapsed().as_secs())
}

/// Raw body = input bytes; headers `from` and `to` = extensions.
#[tauri::command]
pub async fn libreoffice_convert(
    app: tauri::AppHandle,
    request: Request<'_>,
) -> Result<Response, String> {
    let header = |name: &str| -> Result<String, String> {
        request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(str::to_string)
            .ok_or_else(|| format!("missing {name} header"))
    };
    let from = header("from")?;
    let to = header("to")?;
    let bytes: Vec<u8> = match request.body() {
        tauri::ipc::InvokeBody::Raw(raw) => raw.clone(),
        tauri::ipc::InvokeBody::Json(_) => return Err("expected raw body".into()),
    };
    let id = header("conversion-id")?;
    let cancelled = JOBS
        .lock()
        .map_err(|_| "Conversion registry unavailable")?
        .get(&id)
        .cloned()
        .ok_or("Conversion cancelled or unknown")?;
    let job_id = id.clone();
    let out = tauri::async_runtime::spawn_blocking(move || {
        convert_with_progress(&bytes, &from, &to, &cancelled, |stage, seconds| {
            let _ = app.emit(
                "conversion-progress",
                ConversionProgress {
                    id: job_id.clone(),
                    stage,
                    seconds,
                },
            );
        })
    })
    .await
    .map_err(|e| format!("conversion task failed: {e}"));
    JOBS.lock()
        .map_err(|_| "Conversion registry unavailable")?
        .remove(&id);
    Ok(Response::new(out??))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancellation_before_start_does_not_spawn() {
        assert_eq!(
            convert_with_progress(b"x", "txt", "pdf", &AtomicBool::new(true), |_, _| {})
                .unwrap_err(),
            "Conversion cancelled"
        );
    }

    #[cfg(unix)]
    #[test]
    fn cancellation_stops_the_running_process_group() {
        use std::os::unix::process::CommandExt;
        let mut child = Command::new("sh")
            .args(["-c", "sleep 30"])
            .process_group(0)
            .spawn()
            .unwrap();
        let cancelled = Arc::new(AtomicBool::new(false));
        let flag = cancelled.clone();
        let cancellation = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(150));
            flag.store(true, Ordering::SeqCst);
        });
        let start = Instant::now();
        let result = wait_for_conversion(&mut child, &cancelled, &|_, _| {});
        cancellation.join().unwrap();
        assert_eq!(result.unwrap_err(), "Conversion cancelled");
        assert!(start.elapsed() < Duration::from_secs(3));
        assert!(child.try_wait().unwrap().is_some());
    }

    #[test]
    fn detection_does_not_panic() {
        let found = find_soffice();
        if let Some(p) = &found {
            assert!(p.is_file());
        }
    }

    #[test]
    fn rejects_bad_extensions() {
        assert!(safe_ext("../etc").is_err());
        assert!(safe_ext("").is_err());
        assert_eq!(safe_ext(".DOCX").unwrap(), "docx");
    }

    #[test]
    fn converts_text_to_pdf_when_libreoffice_exists() {
        if find_soffice().is_none() {
            eprintln!("skipped: no LibreOffice");
            return;
        }
        let pdf = convert(b"Hello from GladOffice PDF\n", "txt", "pdf").expect("conversion");
        assert!(pdf.starts_with(b"%PDF"));
        let docx = convert(&pdf, "pdf", "docx").expect("pdf to docx");
        assert!(docx.starts_with(b"PK"));
    }
}
