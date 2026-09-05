//! LibreOffice bridge: detect a system installation and run headless conversions.
#[allow(unused_imports)]
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicU64, Ordering};

use tauri::ipc::{Request, Response};

static COUNTER: AtomicU64 = AtomicU64::new(0);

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
pub fn convert(bytes: &[u8], from: &str, to: &str) -> Result<Vec<u8>, String> {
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
        let profile = std::env::temp_dir().join("gladoffice-pdf-lo-profile");
        let profile_url = format!("file://{}", profile.to_string_lossy().replace('\\', "/"));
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
        let output = cmd
            .output()
            .map_err(|e| format!("Cannot run LibreOffice: {e}"))?;
        let produced = work.join(format!("input.{to}"));
        if !produced.is_file() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            let stdout = String::from_utf8_lossy(&output.stdout);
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

/// Raw body = input bytes; headers `from` and `to` = extensions.
#[tauri::command]
pub async fn libreoffice_convert(request: Request<'_>) -> Result<Response, String> {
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
    let out = tauri::async_runtime::spawn_blocking(move || convert(&bytes, &from, &to))
        .await
        .map_err(|e| format!("conversion task failed: {e}"))??;
    Ok(Response::new(out))
}

#[cfg(test)]
mod tests {
    use super::*;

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
