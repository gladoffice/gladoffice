//! NAPS2 exposes WIA/TWAIN (Windows), ImageCapture (macOS), SANE and eSCL.
//! https://www.naps2.com/doc/command-line
use super::native_jobs::{self, find_program, read_pdf, run};
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::AtomicBool;
use std::time::Duration;
use tauri::ipc::Response;

pub fn find_naps2() -> Option<PathBuf> {
    let mut paths = vec![
        PathBuf::from("/Applications/NAPS2.app/Contents/MacOS/NAPS2"),
        PathBuf::from("/usr/bin/naps2"),
        PathBuf::from("/usr/local/bin/naps2"),
    ];
    for key in ["ProgramFiles", "LOCALAPPDATA"] {
        if let Some(base) = std::env::var_os(key) {
            paths.push(PathBuf::from(base).join("NAPS2").join("NAPS2.Console.exe"));
        }
    }
    find_program(
        "GLADOFFICE_PDF_NAPS2",
        &["naps2", "NAPS2.Console.exe", "naps2.console"],
        &paths,
    )
}
fn console(path: &std::path::Path) -> Command {
    let mut cmd = Command::new(path);
    if !path
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .to_ascii_lowercase()
        .contains("console")
    {
        cmd.arg("console");
    }
    cmd
}
pub fn drivers() -> Vec<&'static str> {
    if cfg!(target_os = "windows") {
        vec!["wia", "twain", "escl"]
    } else if cfg!(target_os = "macos") {
        vec!["apple", "sane", "escl"]
    } else {
        vec!["sane", "escl"]
    }
}
fn validate_driver(driver: &str) -> Result<(), String> {
    if drivers().contains(&driver) {
        Ok(())
    } else {
        Err("Unsupported scanner driver on this platform".into())
    }
}
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanOptions {
    pub driver: String,
    pub device: String,
    pub source: String,
    pub dpi: u16,
    pub page_size: String,
    pub bit_depth: String,
}
fn scan_args(options: &ScanOptions) -> Result<Vec<String>, String> {
    validate_driver(&options.driver)?;
    if options.device.trim().is_empty()
        || options.device.len() > 500
        || options.device.starts_with('-')
        || options.device.chars().any(|c| c.is_control())
    {
        return Err("Choose a scanner device".into());
    }
    if ![75, 100, 150, 200, 300, 600].contains(&options.dpi)
        || !["glass", "feeder", "duplex"].contains(&options.source.as_str())
        || !["a4", "letter", "legal"].contains(&options.page_size.as_str())
        || !["color", "gray", "bw"].contains(&options.bit_depth.as_str())
    {
        return Err("Invalid scanner settings".into());
    }
    Ok(vec![
        "--noprofile".into(),
        "--driver".into(),
        options.driver.clone(),
        "--device".into(),
        options.device.clone(),
        "--source".into(),
        options.source.clone(),
        "--dpi".into(),
        options.dpi.to_string(),
        "--pagesize".into(),
        options.page_size.clone(),
        "--bitdepth".into(),
        options.bit_depth.clone(),
        "--number".into(),
        "1".into(),
    ])
}
fn list_devices(
    path: &std::path::Path,
    driver: &str,
    cancelled: &AtomicBool,
    progress: &dyn Fn(&str, u64),
) -> Result<Vec<String>, String> {
    validate_driver(driver)?;
    let temp = tempfile::Builder::new()
        .prefix("gladoffice-pdf-scanners-")
        .tempdir()
        .map_err(|e| e.to_string())?;
    let out = run(
        console(path).args(["--listdevices", "--driver", driver]),
        temp.path(),
        cancelled,
        Duration::from_secs(60),
        "listing",
        progress,
    )?
    .require_success("NAPS2")?;
    Ok(out
        .stdout
        .lines()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.starts_with('-') && s.len() <= 500)
        .take(100)
        .map(str::to_string)
        .collect())
}
#[tauri::command]
pub async fn scanner_devices(
    app: tauri::AppHandle,
    id: String,
    driver: String,
) -> Result<Vec<String>, String> {
    native_jobs::execute(app, id, move |cancelled, progress| {
        list_devices(
            &find_naps2().ok_or("Install NAPS2 to use a scanner")?,
            &driver,
            cancelled,
            progress,
        )
    })
    .await
}
fn scan(
    path: &std::path::Path,
    options: &ScanOptions,
    cancelled: &AtomicBool,
    progress: &dyn Fn(&str, u64),
) -> Result<Vec<u8>, String> {
    let args = scan_args(options)?;
    let devices = list_devices(path, &options.driver, cancelled, progress)?;
    if !devices.iter().any(|d| d == &options.device) {
        return Err("The selected scanner is no longer available".into());
    }
    let temp = tempfile::Builder::new()
        .prefix("gladoffice-pdf-scan-")
        .tempdir()
        .map_err(|e| e.to_string())?;
    let output = temp.path().join("output.pdf");
    run(
        console(path).args(args).arg("--output").arg(&output),
        temp.path(),
        cancelled,
        Duration::from_secs(600),
        "scanning",
        progress,
    )?
    .require_success("NAPS2")?;
    read_pdf(&output)
}
#[tauri::command]
pub async fn scanner_scan(
    app: tauri::AppHandle,
    id: String,
    options: ScanOptions,
) -> Result<Response, String> {
    native_jobs::execute(app, id, move |cancelled, progress| {
        scan(
            &find_naps2().ok_or("Install NAPS2 to use a scanner")?,
            &options,
            cancelled,
            progress,
        )
    })
    .await
    .map(Response::new)
}
#[cfg(test)]
mod tests {
    use super::*;
    fn options() -> ScanOptions {
        ScanOptions {
            driver: drivers()[0].into(),
            device: "Office Scanner".into(),
            source: "glass".into(),
            dpi: 300,
            page_size: "a4".into(),
            bit_depth: "color".into(),
        }
    }
    #[test]
    fn validates_options_and_keeps_device_as_one_argument() {
        let mut o = options();
        o.device = "Printer; $(echo unsafe)".into();
        let args = scan_args(&o).unwrap();
        assert_eq!(args[4], o.device);
        o.device = "--output".into();
        assert!(scan_args(&o).is_err());
        o = options();
        o.dpi = 65535;
        assert!(scan_args(&o).is_err());
    }
    #[test]
    #[cfg(unix)]
    fn mock_scanner_discovers_and_returns_pdf_without_hardware() {
        use std::os::unix::fs::PermissionsExt;
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("fake-console");
        std::fs::write(&path, "#!/bin/sh\nif [ \"$1\" = \"--listdevices\" ]; then echo 'Office Scanner'; exit 0; fi\nwhile [ $# -gt 0 ]; do if [ \"$1\" = \"--output\" ]; then shift; printf '%%PDF-1.7\\nmock' > \"$1\"; exit 0; fi; shift; done\nexit 1\n").unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o700)).unwrap();
        let bytes = scan(&path, &options(), &AtomicBool::new(false), &|_, _| {}).unwrap();
        assert!(bytes.starts_with(b"%PDF-"));
        let mut missing = options();
        missing.device = "Missing".into();
        assert!(scan(&path, &missing, &AtomicBool::new(false), &|_, _| {}).is_err());
    }
}
