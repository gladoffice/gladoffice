//! PDF/A-1b/2b/3b conversion with Ghostscript and independent veraPDF validation.
//! https://ghostscript.readthedocs.io/en/latest/VectorDevices.html
//! https://docs.verapdf.org/cli/validation/
use super::native_jobs::{self, check_cancelled, find_program, read_pdf, run};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::AtomicBool;
use std::time::Duration;
use tauri::ipc::{Request, Response};

pub fn find_ghostscript() -> Option<PathBuf> {
    let mut candidates = vec![
        PathBuf::from("/usr/bin/gs"),
        PathBuf::from("/usr/local/bin/gs"),
        PathBuf::from("/opt/homebrew/bin/gs"),
    ];
    if let Some(base) = std::env::var_os("ProgramFiles") {
        if let Ok(dirs) = std::fs::read_dir(PathBuf::from(base).join("gs")) {
            for dir in dirs.flatten() {
                candidates.push(dir.path().join("bin/gswin64c.exe"));
                candidates.push(dir.path().join("bin/gswin32c.exe"));
            }
        }
    }
    find_program(
        "GLADOFFICE_PDF_GHOSTSCRIPT",
        &["gs", "gswin64c.exe", "gswin32c.exe"],
        &candidates,
    )
}
pub fn find_verapdf() -> Option<PathBuf> {
    let mut candidates = vec![
        PathBuf::from("/opt/verapdf/verapdf"),
        PathBuf::from("/usr/local/bin/verapdf"),
    ];
    for key in ["HOME", "USERPROFILE"] {
        if let Some(base) = std::env::var_os(key) {
            candidates.push(PathBuf::from(&base).join("verapdf/verapdf"));
            candidates.push(PathBuf::from(&base).join("verapdf/verapdf.bat"));
        }
    }
    if let Some(base) = std::env::var_os("ProgramFiles") {
        candidates.push(PathBuf::from(base).join("veraPDF/verapdf.bat"));
    }
    find_program(
        "GLADOFFICE_PDF_VERAPDF",
        &["verapdf", "verapdf.bat"],
        &candidates,
    )
}
pub fn find_icc(gs: &Path) -> Option<PathBuf> {
    let mut candidates = vec![PathBuf::from("/usr/share/color/icc/ghostscript/srgb.icc")];
    if let Some(parent) = gs.parent().and_then(Path::parent) {
        candidates.push(parent.join("iccprofiles/srgb.icc"));
    }
    for root in [
        "/usr/share/ghostscript",
        "/usr/local/share/ghostscript",
        "/opt/homebrew/share/ghostscript",
    ] {
        if let Ok(dirs) = std::fs::read_dir(root) {
            for dir in dirs.flatten() {
                candidates.push(dir.path().join("iccprofiles/srgb.icc"));
            }
        }
    }
    find_program("GLADOFFICE_PDF_ICC", &[], &candidates)
}
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Capabilities {
    ghostscript: bool,
    icc_profile: bool,
    vera_pdf: bool,
    scanner: bool,
    scanner_drivers: Vec<&'static str>,
}
#[tauri::command]
pub fn native_capabilities() -> Capabilities {
    let gs = find_ghostscript();
    Capabilities {
        icc_profile: gs.as_ref().is_some_and(|p| find_icc(p).is_some()),
        ghostscript: gs.is_some(),
        vera_pdf: find_verapdf().is_some(),
        scanner: super::scanner::find_naps2().is_some(),
        scanner_drivers: super::scanner::drivers(),
    }
}
fn flavour_part(flavour: &str) -> Result<&str, String> {
    match flavour {
        "1b" => Ok("1"),
        "2b" => Ok("2"),
        "3b" => Ok("3"),
        _ => Err("Choose PDF/A-1b, PDF/A-2b or PDF/A-3b".into()),
    }
}
fn compliance(report: &Value, flavour: &str) -> Result<bool, String> {
    let jobs = report
        .pointer("/report/jobs")
        .and_then(Value::as_array)
        .ok_or("Unrecognized veraPDF report")?;
    if jobs.len() != 1 {
        return Err("Expected one veraPDF validation job".into());
    }
    let results = jobs[0]
        .get("validationResult")
        .and_then(Value::as_array)
        .ok_or("veraPDF could not validate the document; it may be encrypted or malformed")?;
    if results.len() != 1 {
        return Err("Expected one veraPDF validation result".into());
    }
    let result = &results[0];
    if result.get("profileName").and_then(Value::as_str)
        != Some(&format!("PDF/A-{flavour} validation profile"))
    {
        return Err("veraPDF validated against an unexpected profile".into());
    }
    result
        .get("compliant")
        .and_then(Value::as_bool)
        .ok_or_else(|| "veraPDF did not report compliance".into())
}
const PREFIX: &str = r#"%!PS
[/_objdef {otpICC} /type /stream /OBJ pdfmark
[{otpICC} << /N 3 >> /PUT pdfmark
[{otpICC} (profile.icc) (r) file /PUT pdfmark
[/_objdef {otpIntent} /type /dict /OBJ pdfmark
[{otpIntent} << /Type /OutputIntent /S /GTS_PDFA1 /DestOutputProfile {otpICC} /OutputConditionIdentifier (sRGB) >> /PUT pdfmark
[{Catalog} << /OutputIntents [{otpIntent}] >> /PUT pdfmark
"#;
#[allow(clippy::too_many_arguments)]
fn operation(
    bytes: &[u8],
    mode: &str,
    flavour: &str,
    gs: Option<&Path>,
    icc: Option<&Path>,
    verifier: &Path,
    cancelled: &AtomicBool,
    progress: &dyn Fn(&str, u64),
) -> Result<Vec<u8>, String> {
    let part = flavour_part(flavour)?;
    if !["convert", "validate"].contains(&mode) {
        return Err("Unknown PDF/A operation".into());
    }
    if bytes.len() > 256 * 1024 * 1024 || !bytes.starts_with(b"%PDF-") {
        return Err("Choose a PDF of at most 256 MB".into());
    }
    check_cancelled(cancelled)?;
    let temp = tempfile::Builder::new()
        .prefix("gladoffice-pdf-pdfa-")
        .tempdir()
        .map_err(|e| e.to_string())?;
    let input = temp.path().join("input.pdf");
    let output = temp.path().join("output.pdf");
    std::fs::write(&input, bytes).map_err(|e| e.to_string())?;
    if mode == "convert" {
        let gs = gs.ok_or("Install Ghostscript to convert to PDF/A")?;
        let icc = icc.ok_or("The Ghostscript sRGB ICC profile was not found")?;
        std::fs::copy(icc, temp.path().join("profile.icc")).map_err(|e| e.to_string())?;
        std::fs::write(temp.path().join("pdfa.ps"), PREFIX).map_err(|e| e.to_string())?;
        run(
            Command::new(gs)
                .current_dir(temp.path())
                .args([
                    "-dSAFER",
                    "-dBATCH",
                    "-dNOPAUSE",
                    "-sDEVICE=pdfwrite",
                    "-dPDFACompatibilityPolicy=2",
                    "-sColorConversionStrategy=RGB",
                    "-dEmbedAllFonts=true",
                    "-dPreserveAnnots=false",
                    "-dShowAnnots=true",
                    "-sOutputFile=output.pdf",
                ])
                .arg(format!("-dPDFA={part}"))
                // SAFER compares the spelling used by the PostScript file.
                // The subprocess works in its private temporary directory.
                .arg("--permit-file-read=profile.icc")
                .args(["pdfa.ps", "input.pdf"]),
            temp.path(),
            cancelled,
            Duration::from_secs(600),
            "converting",
            progress,
        )?
        .require_success("Ghostscript")?;
        // Verify the binary before asking a second parser to inspect it.
        read_pdf(&output)?;
    }
    let path = if mode == "convert" { &output } else { &input };
    let checked = run(
        Command::new(verifier)
            .args([
                "--format",
                "json",
                "--flavour",
                flavour,
                "--maxfailuresdisplayed",
                "5",
            ])
            .arg(path),
        temp.path(),
        cancelled,
        Duration::from_secs(600),
        "validating",
        progress,
    )?;
    let report: Value = serde_json::from_str(&checked.stdout).map_err(|_| {
        format!(
            "veraPDF returned an invalid report: {}",
            checked.stderr.chars().take(1500).collect::<String>()
        )
    })?;
    let compliant = compliance(&report, flavour)?;
    // veraPDF exits 1 for a completed, non-compliant validation. That is a
    // reportable result; crashes and other exit codes remain tool failures.
    // veraPDF exits 1 when validation completed with a non-compliant result.
    if !checked.success && (checked.code != Some(1) || compliant) {
        return Err(format!(
            "veraPDF did not finish successfully: {}",
            checked.stderr.chars().take(1500).collect::<String>()
        ));
    }
    let header = serde_json::to_vec(
        &json!({ "compliant": compliant, "flavour": flavour, "report": report }),
    )
    .map_err(|e| e.to_string())?;
    let pdf = if mode == "convert" && compliant {
        read_pdf(&output)?
    } else {
        Vec::new()
    };
    check_cancelled(cancelled)?;
    let mut packed = Vec::with_capacity(4 + header.len() + pdf.len());
    packed.extend_from_slice(&(header.len() as u32).to_le_bytes());
    packed.extend_from_slice(&header);
    packed.extend(pdf);
    Ok(packed)
}
#[tauri::command]
pub async fn pdfa_process(app: tauri::AppHandle, request: Request<'_>) -> Result<Response, String> {
    let header = |key: &str| {
        request
            .headers()
            .get(key)
            .and_then(|v| v.to_str().ok())
            .map(str::to_string)
            .ok_or_else(|| format!("Missing {key} header"))
    };
    let id = header("job-id")?;
    let mode = header("mode")?;
    let flavour = header("flavour")?;
    let bytes = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => bytes.clone(),
        _ => return Err("Expected PDF bytes".into()),
    };
    native_jobs::execute(app, id, move |cancelled, progress| {
        let gs = find_ghostscript();
        let icc = gs.as_ref().and_then(|g| find_icc(g));
        operation(
            &bytes,
            &mode,
            &flavour,
            gs.as_deref(),
            icc.as_deref(),
            &find_verapdf().ok_or("Install veraPDF to validate PDF/A files")?,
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
    #[test]
    fn never_infers_compliance_from_a_partial_or_wrong_profile_report() {
        assert!(compliance(&json!({ "compliant": true }), "2b").is_err());
        let report = json!({ "report": { "jobs": [{ "validationResult": [{ "profileName": "PDF/A-1b validation profile", "compliant": true }] }] } });
        assert!(compliance(&report, "2b").is_err());
        assert!(compliance(&report, "1b").unwrap());
        assert!(flavour_part("2b;echo unsafe").is_err());
    }
    #[test]
    fn converts_and_independently_validates_when_tools_are_installed() {
        let (Some(gs), Some(verifier)) = (find_ghostscript(), find_verapdf()) else {
            eprintln!("skipped: Ghostscript/veraPDF unavailable");
            return;
        };
        let Some(icc) = find_icc(&gs) else {
            eprintln!("skipped: sRGB profile unavailable");
            return;
        };
        let input = include_bytes!("../../../tests/e2e/fixtures/sample.pdf");
        let cancel = AtomicBool::new(false);
        let original = operation(
            input,
            "validate",
            "2b",
            Some(&gs),
            Some(&icc),
            &verifier,
            &cancel,
            &|_, _| {},
        )
        .unwrap();
        let len = u32::from_le_bytes(original[..4].try_into().unwrap()) as usize;
        let report: Value = serde_json::from_slice(&original[4..4 + len]).unwrap();
        assert_eq!(report["compliant"], false);
        assert_eq!(original.len(), 4 + len);
        for flavour in ["1b", "2b", "3b"] {
            let converted = operation(
                input,
                "convert",
                flavour,
                Some(&gs),
                Some(&icc),
                &verifier,
                &cancel,
                &|_, _| {},
            )
            .unwrap();
            let len = u32::from_le_bytes(converted[..4].try_into().unwrap()) as usize;
            let report: Value = serde_json::from_slice(&converted[4..4 + len]).unwrap();
            assert_eq!(report["compliant"], true, "{report}");
            assert!(converted[4 + len..].starts_with(b"%PDF-"));
        }
    }
}
