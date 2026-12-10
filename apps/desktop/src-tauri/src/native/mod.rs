// SPDX-License-Identifier: Apache-2.0
// Native compute in the desktop app (docs/spec/native-compute.md): the capability probe,
// the binary frame and the IPC echo. Each feature is a module of its own beside this one.
use std::cell::Cell;
use std::sync::atomic::{AtomicUsize, Ordering};

use serde_json::{json, Value};
use tauri::ipc::{Request, Response};

#[cfg(desktop)]
pub mod image_encode;
pub mod libreoffice;
pub mod mp3;
pub mod ocr;
#[cfg(desktop)]
pub mod onnx;
#[cfg(desktop)]
pub mod pdf_render;
#[cfg(desktop)]
pub mod sheets;
#[cfg(desktop)]
pub mod sheets_process;
#[cfg(desktop)]
pub mod sheets_text;
pub mod trace;
/// The mobile app keeps the WASM engine (native-compute.md, Sheets).
#[cfg(mobile)]
pub mod sheets {
    #[tauri::command]
    pub fn native_sheets_call() -> Result<tauri::ipc::Response, String> {
        Err("The native spreadsheet engine is desktop-only.".into())
    }
    pub fn caps() -> serde_json::Value {
        false.into()
    }
}
/// The mobile app keeps onnxruntime-web: `ort` is a desktop dependency (native-compute.md,
/// ONNX Runtime).
#[cfg(mobile)]
pub mod onnx {
    use tauri::ipc::Response;
    const DESKTOP_ONLY: &str = "Native AI inference is desktop-only.";
    #[tauri::command]
    pub fn native_onnx_load() -> Result<Response, String> {
        Err(DESKTOP_ONLY.into())
    }
    #[tauri::command]
    pub fn native_onnx_run() -> Result<Response, String> {
        Err(DESKTOP_ONLY.into())
    }
    #[tauri::command]
    pub fn native_onnx_release() -> Result<Response, String> {
        Err(DESKTOP_ONLY.into())
    }
    pub fn caps() -> serde_json::Value {
        serde_json::Value::Null
    }
}
/// The mobile app keeps the WASM encoder: `ravif` is a desktop dependency (native-compute.md,
/// Image encoding).
#[cfg(mobile)]
pub mod image_encode {
    #[tauri::command]
    pub fn native_image_encode() -> Result<tauri::ipc::Response, String> {
        Err("Native image encoding is desktop-only.".into())
    }
    pub fn caps() -> serde_json::Value {
        serde_json::json!([])
    }
}
/// The mobile app keeps the page's PDFium: `pdfium-render` is a desktop dependency
/// (native-compute.md, PDF rendering).
#[cfg(mobile)]
pub mod pdf_render {
    use tauri::ipc::Response;
    const DESKTOP_ONLY: &str = "Native PDF rendering is desktop-only.";
    #[tauri::command]
    pub fn native_pdf_open() -> Result<Response, String> {
        Err(DESKTOP_ONLY.into())
    }
    #[tauri::command]
    pub fn native_pdf_render() -> Result<Response, String> {
        Err(DESKTOP_ONLY.into())
    }
    #[tauri::command]
    pub fn native_pdf_close() -> Result<bool, String> {
        Err(DESKTOP_ONLY.into())
    }
    pub fn caps() -> serde_json::Value {
        serde_json::Value::Null
    }
}

/// Rises only on an incompatible change of the probe's shape (native-compute.md).
pub const CAPS_VERSION: u32 = 1;

/// The page's metadata header of a native command (percent-encoded JSON).
pub const META_HEADER: &str = "x-native-meta";

fn caps() -> Value {
    json!({
        "version": CAPS_VERSION,
        "onnx": onnx::caps(),
        "sheets": sheets::caps(),
        "libreoffice": libreoffice::caps(),
        "ocr": ocr::caps(),
        "imageEncode": image_encode::caps(),
        "pdfRender": pdf_render::caps(),
        "trace": trace::caps(),
        "mp3": mp3::caps(),
    })
}

/// Async and off the main thread: the first probe opens ONNX Runtime and, on Linux, NVIDIA's
/// libraries, which can take a second on a cold disk (a sync command runs on the UI thread).
#[tauri::command]
pub async fn native_caps() -> Result<Value, String> {
    blocking(caps).await
}

thread_local! {
    /// On while this thread runs a native command's work inside `blocking`.
    static IN_NATIVE: Cell<bool> = const { Cell::new(false) };
}
/// Native commands running now, for the helper threads their work starts (the tracer's,
/// rav1e's), which have no name.
static NATIVE_JOBS: AtomicUsize = AtomicUsize::new(0);

/// Whether `blocking` catches a panic on this thread: its own, or a nameless helper thread
/// while a native command runs. The app's other threads are named (main, tokio's workers).
fn caught_here() -> bool {
    IN_NATIVE.with(Cell::get)
        || (std::thread::current().name().is_none() && NATIVE_JOBS.load(Ordering::SeqCst) > 0)
}

/// The release build unwinds for the native commands only: a panic anywhere else ends the app
/// as before, rather than leave a command's promise unanswered and its locks poisoned
/// (native-compute.md, A panic is an error).
pub fn abort_outside_native_commands() {
    let report = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        report(info);
        if !caught_here() {
            std::process::abort();
        }
    }));
}

/// Every native command's work, off the main thread. A panic in it answers an error, which
/// the page treats as any native failure and falls back to its WASM path, instead of closing
/// the app with every open document; the release build unwinds for this (native-compute.md,
/// A panic is an error).
pub async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || {
        IN_NATIVE.with(|on| on.set(true));
        NATIVE_JOBS.fetch_add(1, Ordering::SeqCst);
        let answer = std::panic::catch_unwind(std::panic::AssertUnwindSafe(work));
        NATIVE_JOBS.fetch_sub(1, Ordering::SeqCst);
        IN_NATIVE.with(|on| on.set(false));
        answer
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|panic| {
        let why = panic
            .downcast_ref::<&str>()
            .map(|s| s.to_string())
            .or_else(|| panic.downcast_ref::<String>().cloned())
            .unwrap_or_default();
        format!("The native code stopped on an internal error. {why}")
            .trim_end()
            .to_string()
    })
}

/// Returns its raw body unchanged: the IPC round trip measured in the real webview
/// (native-compute.md, IPC throughput). Async, so a 64 MB copy stays off the main thread.
#[tauri::command]
pub async fn native_echo(request: Request<'_>) -> Result<Response, String> {
    let bytes = crate::body_bytes(request.body()).ok_or("The request has no body.")?;
    Ok(Response::new(bytes.into_owned()))
}

/// The metadata JSON of a request, from its `x-native-meta` header; `Null` without one.
#[allow(dead_code)] // the feature modules' commands read it
pub fn request_meta(request: &Request<'_>) -> Result<Value, String> {
    let Some(header) = request.headers().get(META_HEADER) else {
        return Ok(Value::Null);
    };
    let encoded = header
        .to_str()
        .map_err(|_| "The request's metadata is not text.")?;
    meta_from_header(encoded)
}

fn meta_from_header(encoded: &str) -> Result<Value, String> {
    let text = crate::percent_decode(encoded)?;
    serde_json::from_str(&text).map_err(|e| format!("The request's metadata is not JSON: {e}"))
}

/// A frame: the JSON's length (u32, little-endian), the JSON, then the bytes.
#[allow(dead_code)] // the feature modules' commands answer with it
pub fn encode_frame(meta: &Value, bytes: &[u8]) -> Result<Vec<u8>, String> {
    let json = serde_json::to_vec(meta).map_err(|e| e.to_string())?;
    let len = u32::try_from(json.len()).map_err(|_| "The metadata is too large.")?;
    let mut out = Vec::with_capacity(4 + json.len() + bytes.len());
    out.extend_from_slice(&len.to_le_bytes());
    out.extend_from_slice(&json);
    out.extend_from_slice(bytes);
    Ok(out)
}

/// Reads a frame back; the payload borrows from `frame`.
#[allow(dead_code)]
pub fn decode_frame(frame: &[u8]) -> Result<(Value, &[u8]), String> {
    let head: [u8; 4] = frame
        .get(..4)
        .and_then(|h| h.try_into().ok())
        .ok_or("The frame is too short.")?;
    let end = 4usize
        .checked_add(u32::from_le_bytes(head) as usize)
        .ok_or("The frame is too short.")?;
    let json = frame
        .get(4..end)
        .ok_or("The frame's metadata runs past its end.")?;
    let meta = serde_json::from_slice(json)
        .map_err(|e| format!("The frame's metadata is not JSON: {e}"))?;
    Ok((meta, &frame[end..]))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn caps_has_the_contracts_shape_with_no_feature_yet() {
        let caps = caps();
        assert_eq!(caps["version"], 1);
        // null without a runtime; with one (ORT_DYLIB_PATH), its providers
        assert!(caps["onnx"].is_null() || caps["onnx"]["providers"][0].is_string());
        assert_eq!(caps["sheets"], sheets::caps());
        assert_eq!(caps["libreoffice"], libreoffice::caps());
        assert_eq!(caps["ocr"], ocr::caps());
        assert_eq!(caps["imageEncode"], json!(["avif"]));
        assert_eq!(caps["pdfRender"], pdf_render::caps());
        assert_eq!(caps["trace"], trace::caps());
        assert_eq!(caps["mp3"], mp3::caps());
    }

    #[test]
    fn a_panicking_command_answers_an_error_and_the_next_call_works() {
        let failed = tauri::async_runtime::block_on(blocking(|| -> u32 {
            panic!("a deliberate test panic")
        }));
        assert_eq!(
            failed,
            Err("The native code stopped on an internal error. a deliberate test panic".into())
        );
        assert_eq!(tauri::async_runtime::block_on(blocking(|| 7)), Ok(7));
    }

    #[test]
    fn the_release_build_unwinds_so_a_panic_can_be_caught() {
        let manifest = include_str!("../../Cargo.toml");
        let release = manifest.split("[profile.release]").nth(1).unwrap();
        let release = release.split("\n[").next().unwrap();
        assert!(release.contains("panic = \"unwind\""), "{release}");
    }

    #[test]
    fn a_panic_is_caught_only_inside_a_native_command() {
        // test threads are named, as the app's main thread and tokio's workers are
        assert!(!caught_here());
        let inside = tauri::async_runtime::block_on(blocking(|| {
            let helper = std::thread::spawn(caught_here).join().unwrap();
            (caught_here(), helper)
        }));
        assert_eq!(inside, Ok((true, true)));
        assert!(!caught_here());
    }

    /// Every command's work goes through `blocking`; `native_echo` has none, and the mobile
    /// stubs only answer an error.
    #[test]
    fn every_native_command_works_through_blocking() {
        let folder = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src/native");
        let mut commands = 0;
        for entry in std::fs::read_dir(folder).unwrap() {
            let path = entry.unwrap().path();
            let source = std::fs::read_to_string(&path).unwrap();
            for (at, _) in source.match_indices("#[tauri::command]") {
                let indent = source[..at].rsplit('\n').next().unwrap();
                if !indent.trim().is_empty() {
                    continue; // this test's own text
                }
                let rest = &source[at..];
                let body = &rest[..rest.find(&format!("\n{indent}}}\n")).unwrap()];
                let name = format!("{}: {}", path.display(), body.lines().nth(1).unwrap());
                commands += 1;
                if body.contains("async fn native_echo(") {
                    continue;
                }
                if body.contains("async fn") {
                    assert!(body.contains("blocking("), "{name} does not use blocking");
                } else {
                    assert_eq!(body.lines().count(), 3, "{name}: a stub only answers Err");
                    assert!(
                        body.lines().nth(2).unwrap().trim().starts_with("Err("),
                        "{name}"
                    );
                }
            }
        }
        assert!(commands > 20, "{commands} commands found");
    }

    #[test]
    fn a_frame_round_trips() {
        let meta = json!({ "shape": [1, 3, 224, 224], "name": "ü" });
        let payload: Vec<u8> = (0..=255).collect();
        let frame = encode_frame(&meta, &payload).unwrap();
        let json_len = u32::from_le_bytes(frame[..4].try_into().unwrap()) as usize;
        assert_eq!(
            &frame[4..4 + json_len],
            serde_json::to_vec(&meta).unwrap().as_slice()
        );
        let (back, bytes) = decode_frame(&frame).unwrap();
        assert_eq!(back, meta);
        assert_eq!(bytes, payload.as_slice());
    }

    #[test]
    fn the_metadata_header_reads_what_the_page_encodes() {
        // encodeURIComponent(JSON.stringify({ name: 'ü %', shape: [1, 3] }))
        let header = "%7B%22name%22%3A%22%C3%BC%20%25%22%2C%22shape%22%3A%5B1%2C3%5D%7D";
        assert_eq!(
            meta_from_header(header).unwrap(),
            json!({ "name": "ü %", "shape": [1, 3] })
        );
        assert!(meta_from_header("%7B").is_err());
    }

    #[test]
    fn an_empty_payload_round_trips() {
        let frame = encode_frame(&Value::Null, &[]).unwrap();
        assert_eq!(frame, b"\x04\x00\x00\x00null");
        let (meta, bytes) = decode_frame(&frame).unwrap();
        assert!(meta.is_null() && bytes.is_empty());
    }

    #[test]
    fn a_broken_frame_is_an_error() {
        assert!(decode_frame(&[]).is_err());
        assert!(decode_frame(&[1, 0, 0]).is_err());
        assert!(
            decode_frame(&[9, 0, 0, 0, b'{']).is_err(),
            "length past the end"
        );
        assert!(decode_frame(&[0xff, 0xff, 0xff, 0xff]).is_err());
        assert!(decode_frame(b"\x01\x00\x00\x00{").is_err(), "not JSON");
    }

    /// Rust's side of the IPC cost: building and reading frames of 1, 16 and 64 MB
    /// (native-compute.md, IPC throughput). Run with `-- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn frame_throughput() {
        let meta = json!({ "shape": [1, 3, 1024, 1024], "dtype": "float32" });
        for mb in [1usize, 16, 64] {
            let payload = vec![7u8; mb << 20];
            let mut times = Vec::new();
            for _ in 0..3 {
                let start = std::time::Instant::now();
                let frame = encode_frame(&meta, &payload).unwrap();
                let (_, bytes) = decode_frame(&frame).unwrap();
                assert_eq!(bytes.len(), payload.len());
                times.push(start.elapsed().as_secs_f64());
            }
            times.sort_by(f64::total_cmp);
            let median = times[1];
            println!(
                "frame {mb} MB: median {:.2} ms, {:.0} MB/s",
                median * 1e3,
                mb as f64 / median
            );
        }
    }
}
