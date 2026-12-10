// SPDX-License-Identifier: Apache-2.0
//! Native compute's Tauri commands (docs/spec/native-compute.md): the request's raw body and
//! its `x-native-meta` header handed to the core's command, its bytes answered raw.
use gladoffice_desktop_core::native::{self, image_encode, libreoffice, mp3, ocr, onnx, pdf_render, sheets, trace};
use serde_json::Value;
use tauri::ipc::{Request, Response};

use crate::{body_bytes, percent_decode};

/// The page's metadata header of a native command (percent-encoded JSON).
pub const META_HEADER: &str = "x-native-meta";

/// The metadata JSON of a request, from its `x-native-meta` header; `Null` without one.
fn request_meta(request: &Request<'_>) -> Result<Value, String> {
    let Some(header) = request.headers().get(META_HEADER) else {
        return Ok(Value::Null);
    };
    let encoded = header.to_str().map_err(|_| "The request's metadata is not text.")?;
    meta_from_header(encoded)
}

fn meta_from_header(encoded: &str) -> Result<Value, String> {
    let text = percent_decode(encoded)?;
    serde_json::from_str(&text).map_err(|e| format!("The request's metadata is not JSON: {e}"))
}

#[tauri::command]
pub async fn native_caps() -> Result<Value, String> {
    native::native_caps().await
}

#[tauri::command]
pub async fn native_echo(request: Request<'_>) -> Result<Response, String> {
    native::native_echo(Value::Null, body_bytes(request.body()).as_deref()).await.map(Response::new)
}

/// One native command of the form the core's take: the metadata, then the borrowed body.
macro_rules! native_command {
    ($name:ident, $module:ident) => {
        #[tauri::command]
        pub async fn $name(request: Request<'_>) -> Result<Response, String> {
            let meta = request_meta(&request)?;
            $module::$name(meta, body_bytes(request.body()).as_deref()).await.map(Response::new)
        }
    };
}

native_command!(native_onnx_load, onnx);
native_command!(native_onnx_run, onnx);
native_command!(native_onnx_release, onnx);
native_command!(native_libreoffice_convert, libreoffice);
native_command!(native_ocr_recognize, ocr);
native_command!(native_image_encode, image_encode);
native_command!(native_pdf_open, pdf_render);
native_command!(native_pdf_render, pdf_render);
native_command!(native_trace_run, trace);
native_command!(native_mp3_encode, mp3);

#[tauri::command]
pub async fn native_ocr_release(request: Request<'_>) -> Result<(), String> {
    ocr::native_ocr_release(request_meta(&request)?, None).await
}

#[tauri::command]
pub async fn native_pdf_close(request: Request<'_>) -> Result<bool, String> {
    pdf_render::native_pdf_close(request_meta(&request)?, None).await
}

/// The page's engines are named by its webview, so a reload ends them (sheets_process.rs).
#[tauri::command]
pub async fn native_sheets_call(webview: tauri::Webview, request: Request<'_>) -> Result<Response, String> {
    let page = webview.label().to_string();
    sheets::native_sheets_call(page, body_bytes(request.body()).as_deref()).await.map(Response::new)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_metadata_header_reads_what_the_page_encodes() {
        // encodeURIComponent(JSON.stringify({ name: 'ü %', shape: [1, 3] }))
        let header = "%7B%22name%22%3A%22%C3%BC%20%25%22%2C%22shape%22%3A%5B1%2C3%5D%7D";
        assert_eq!(meta_from_header(header).unwrap(), json!({ "name": "ü %", "shape": [1, 3] }));
        assert!(meta_from_header("%7B").is_err());
    }
}
