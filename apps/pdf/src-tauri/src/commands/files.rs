use tauri::ipc::{Request, Response};

/// Read a whole file chosen by the user through the dialog plugin.
#[tauri::command]
pub fn read_file(path: String) -> Result<Response, String> {
    std::fs::read(&path)
        .map(Response::new)
        .map_err(|e| format!("Cannot read {path}: {e}"))
}

/// Write raw bytes (sent as the request body) to `path` (sent as a header).
#[tauri::command]
pub fn write_file(request: Request<'_>) -> Result<(), String> {
    let path = request
        .headers()
        .get("path")
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| "missing path header".to_string())?
        .to_string();
    let bytes: Vec<u8> = match request.body() {
        tauri::ipc::InvokeBody::Raw(raw) => raw.clone(),
        tauri::ipc::InvokeBody::Json(_) => return Err("expected raw body".into()),
    };
    // Write to a sibling temp file first so a crash never truncates the original.
    let tmp = format!("{path}.otp-tmp");
    std::fs::write(&tmp, &bytes).map_err(|e| format!("Cannot write {tmp}: {e}"))?;
    std::fs::rename(&tmp, &path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        format!("Cannot replace {path}: {e}")
    })
}
