// SPDX-License-Identifier: Apache-2.0
// PDF page rendering in the native PDFium (docs/spec/native-compute.md, PDF rendering): the
// library shipped beside the app, opened once; documents the page opens with their bytes and
// draws to RGBA or PNG. Editing stays in the page's WASM PDFium.
use std::collections::BTreeMap;
use std::io::Cursor;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

use pdfium_render::prelude::*;
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::ipc::{Request, Response};

/// The pinned build (`scripts/pdfium.mjs`), answered in caps.
const PDFIUM_BUILD: &str = "8179";

/// Documents kept open at once; the oldest closes first. The editor reopens its document
/// after every change, so a page that forgets to close does not pile them up.
const MAX_DOCUMENTS: usize = 8;

/// The same budget as the page's renderer (apps/pdf/src/engine/pdfium/render.ts): 32M
/// pixels, about 128 MB of RGBA.
const MAX_PIXELS: u64 = 32_000_000;

#[cfg(target_os = "linux")]
const LIBRARY: &str = "libpdfium.so";
#[cfg(target_os = "macos")]
const LIBRARY: &str = "libpdfium.dylib";
#[cfg(windows)]
const LIBRARY: &str = "pdfium.dll";
#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
const LIBRARY: &str = "";

/// Where the app's resources are, relative to its executable (as onnx.rs: beside it on
/// Windows, the package's lib folder on Linux, Resources in a macOS bundle).
fn library_path() -> Option<PathBuf> {
    if let Some(path) = std::env::var_os("GLADOFFICE_PDFIUM_PATH") {
        return Some(PathBuf::from(path));
    }
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    [
        #[cfg(test)]
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/pdfium"),
        dir.join("pdfium"),
        dir.join("../lib/gladoffice/pdfium"),
        dir.join("../Resources/pdfium"),
    ]
    .into_iter()
    .map(|folder| folder.join(LIBRARY))
    .find(|path| path.is_file())
}

/// PDFium keeps process-wide state (fonts, caches) and is not thread-safe even across
/// documents, and pdfium-render binds one library per process. So every PDFium call runs
/// under this one lock, and the work around it (copying the bitmap out, PNG encoding) runs
/// on the caller's thread outside it.
struct Engine {
    pdfium: Pdfium,
    documents: Mutex<Documents>,
}

#[derive(Default)]
struct Documents {
    next: u32,
    open: BTreeMap<u32, PdfDocument<'static>>,
}

fn engine() -> Option<&'static Engine> {
    static ENGINE: OnceLock<Option<Engine>> = OnceLock::new();
    ENGINE
        .get_or_init(|| {
            let bindings = Pdfium::bind_to_library(library_path()?).ok()?;
            Some(Engine {
                pdfium: Pdfium::new(bindings),
                documents: Mutex::default(),
            })
        })
        .as_ref()
}

/// The caps part: the PDFium build when the library opens, else null.
pub fn caps() -> Value {
    match engine() {
        Some(_) => json!({ "pdfium": PDFIUM_BUILD }),
        None => Value::Null,
    }
}

fn lock(engine: &Engine) -> std::sync::MutexGuard<'_, Documents> {
    // a panic inside PDFium aborts the process (release profile); a poisoned lock only
    // means a test thread failed
    engine
        .documents
        .lock()
        .unwrap_or_else(|poison| poison.into_inner())
}

fn open(bytes: Vec<u8>, password: Option<&str>) -> Result<Value, String> {
    let engine = engine().ok_or("The PDF renderer is not available.")?;
    let mut docs = lock(engine);
    let doc = engine
        .pdfium
        .load_pdf_from_byte_vec(bytes, password)
        .map_err(|e| format!("The PDF did not open: {e}"))?;
    let pages: Vec<[f32; 2]> = doc
        .pages()
        .iter()
        .map(|page| [page.width().value, page.height().value])
        .collect();
    docs.next = docs.next.wrapping_add(1);
    let id = docs.next;
    docs.open.insert(id, doc);
    while docs.open.len() > MAX_DOCUMENTS {
        docs.open.pop_first();
    }
    Ok(json!({ "id": id, "pageCount": pages.len(), "pages": pages }))
}

fn close(id: u32) -> bool {
    engine().is_some_and(|engine| lock(engine).open.remove(&id).is_some())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RenderMeta {
    id: u32,
    page: i32,
    /// Pixels per PDF point.
    scale: f32,
    /// Quarter turns on top of the page's own /Rotate.
    #[serde(default)]
    rotation: u8,
    #[serde(default = "yes")]
    annotations: bool,
    #[serde(default = "yes")]
    forms: bool,
    /// PNG instead of raw RGBA.
    #[serde(default)]
    png: bool,
}

fn yes() -> bool {
    true
}

/// The bitmap's size as render.ts's `rasterSize` computes it, so both renderers agree.
fn raster_size(width: f32, height: f32, scale: f32, rotation: u8) -> (i32, i32) {
    let (w, h) = if rotation % 2 == 1 {
        (height, width)
    } else {
        (width, height)
    };
    let px = |v: f32| ((v * scale).round() as i32).max(1);
    (px(w), px(h))
}

struct Rendered {
    width: i32,
    height: i32,
    rgba: Vec<u8>,
}

fn render(meta: &RenderMeta) -> Result<Rendered, String> {
    if !(meta.scale.is_finite() && meta.scale > 0.0) {
        return Err("The scale must be a positive number.".into());
    }
    let engine = engine().ok_or("The PDF renderer is not available.")?;
    let docs = lock(engine);
    let doc = docs.open.get(&meta.id).ok_or("The document is not open.")?;
    let page = doc
        .pages()
        .get(meta.page)
        .map_err(|e| format!("No page {}: {e}", meta.page))?;
    let (width, height) = raster_size(
        page.width().value,
        page.height().value,
        meta.scale,
        meta.rotation,
    );
    if width as u64 * height as u64 > MAX_PIXELS {
        return Err("The page is too large to draw at this scale.".into());
    }
    let rotation = match meta.rotation % 4 {
        1 => PdfPageRenderRotation::Degrees90,
        2 => PdfPageRenderRotation::Degrees180,
        3 => PdfPageRenderRotation::Degrees270,
        _ => PdfPageRenderRotation::None,
    };
    let config = PdfRenderConfig::new()
        .set_fixed_size(width, height)
        .rotate(rotation, false)
        .render_annotations(meta.annotations)
        .render_form_data(meta.forms)
        // PDFium writes RGBA itself, as render.ts asks it to (FPDF_REVERSE_BYTE_ORDER)
        .set_reverse_byte_order(true);
    let bitmap = page
        .render_with_config(&config)
        .map_err(|e| format!("The page did not draw: {e}"))?;
    let raw = bitmap.as_raw_bytes();
    drop(bitmap);
    drop(page);
    drop(docs);
    Ok(Rendered {
        width,
        height,
        rgba: tight_rows(raw, width as usize, height as usize)?,
    })
}

/// PDFium's RGBA rows (each `stride` bytes) as tight RGBA, outside the lock; usually the
/// rows are already tight and the buffer is answered as it is.
fn tight_rows(raw: Vec<u8>, width: usize, height: usize) -> Result<Vec<u8>, String> {
    let row = width * 4;
    let stride = raw.len() / height.max(1);
    if stride < row {
        return Err("The bitmap is smaller than its size.".into());
    }
    if stride == row {
        return Ok(raw);
    }
    let mut out = Vec::with_capacity(row * height);
    for line in raw.chunks_exact(stride).take(height) {
        out.extend_from_slice(&line[..row]);
    }
    Ok(out)
}

fn encode_png(rendered: &Rendered) -> Result<Vec<u8>, String> {
    let mut out = Cursor::new(Vec::new());
    let mut encoder = png::Encoder::new(&mut out, rendered.width as u32, rendered.height as u32);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    // OCR reads these right away; the default's smaller file buys nothing here
    encoder.set_compression(png::Compression::Fastest);
    let mut writer = encoder.write_header().map_err(|e| e.to_string())?;
    writer
        .write_image_data(&rendered.rgba)
        .map_err(|e| e.to_string())?;
    writer.finish().map_err(|e| e.to_string())?;
    Ok(out.into_inner())
}

/// The frame a render answers: `{ width, height, format }`, then RGBA or PNG bytes.
fn render_frame(meta: &RenderMeta) -> Result<Vec<u8>, String> {
    let rendered = render(meta)?;
    let head = json!({
        "width": rendered.width,
        "height": rendered.height,
        "format": if meta.png { "png" } else { "rgba" },
    });
    if meta.png {
        super::encode_frame(&head, &encode_png(&rendered)?)
    } else {
        super::encode_frame(&head, &rendered.rgba)
    }
}

/// Body: the PDF's bytes; meta: `{ password? }`. Answers UTF-8 JSON
/// `{ id, pageCount, pages: [[width, height] in points] }`.
#[tauri::command]
pub async fn native_pdf_open(request: Request<'_>) -> Result<Response, String> {
    let bytes = crate::body_bytes(request.body())
        .ok_or("The request has no body.")?
        .into_owned();
    let meta = super::request_meta(&request)?;
    let password = meta["password"].as_str().map(str::to_owned);
    let answer = tauri::async_runtime::spawn_blocking(move || open(bytes, password.as_deref()))
        .await
        .map_err(|e| e.to_string())??;
    Ok(Response::new(answer.to_string().into_bytes()))
}

/// Meta: `{ id, page, scale, rotation?, annotations?, forms?, png? }`; answers a frame.
#[tauri::command]
pub async fn native_pdf_render(request: Request<'_>) -> Result<Response, String> {
    let meta: RenderMeta = serde_json::from_value(super::request_meta(&request)?)
        .map_err(|e| format!("The render request is not valid: {e}"))?;
    let frame = tauri::async_runtime::spawn_blocking(move || render_frame(&meta))
        .await
        .map_err(|e| e.to_string())??;
    Ok(Response::new(frame))
}

/// Meta: `{ id }`; answers whether it was open (it may have been closed as the oldest).
#[tauri::command]
pub async fn native_pdf_close(request: Request<'_>) -> Result<bool, String> {
    let id = super::request_meta(&request)?["id"]
        .as_u64()
        .and_then(|id| u32::try_from(id).ok())
        .ok_or("The close request has no document id.")?;
    tauri::async_runtime::spawn_blocking(move || close(id))
        .await
        .map_err(|e| e.to_string())
}

#[cfg(test)]
#[path = "pdf_render_tests.rs"]
mod tests;
