// SPDX-License-Identifier: Apache-2.0
//! Native compute (docs/spec/native-compute.md; desktop-electron.md, Native compute and the
//! bytes frame): each command takes the request's metadata and its bytes and answers bytes.
//! The core runs the work on its blocking pool, where a panic answers an error.
use gladoffice_desktop_core::native::{self, image_encode, libreoffice, mp3, ocr, onnx, pdf_render, sheets, trace};
use napi::bindgen_prelude::{Buffer, Uint8Array};
use napi::Result;
use napi_derive::napi;
use serde_json::Value;

use crate::js;

fn meta(meta: Option<Value>) -> Value {
    meta.unwrap_or(Value::Null)
}

#[napi(js_name = "native_caps")]
pub async fn native_caps() -> Result<Value> {
    js(native::native_caps().await)
}

#[napi(js_name = "native_echo")]
pub async fn native_echo(body: Uint8Array) -> Result<Buffer> {
    js(native::native_echo(Value::Null, Some(&body)).await).map(Buffer::from)
}

/// One native command of the form the core's take: the metadata, then the bytes.
macro_rules! native_command {
    ($name:ident, $js:literal, $module:ident) => {
        #[napi(js_name = $js)]
        pub async fn $name(meta: Option<Value>, body: Option<Uint8Array>) -> Result<Buffer> {
            js($module::$name(self::meta(meta), body.as_deref()).await).map(Buffer::from)
        }
    };
}

native_command!(native_onnx_load, "native_onnx_load", onnx);
native_command!(native_onnx_run, "native_onnx_run", onnx);
native_command!(native_onnx_release, "native_onnx_release", onnx);
native_command!(native_libreoffice_convert, "native_libreoffice_convert", libreoffice);
native_command!(native_ocr_recognize, "native_ocr_recognize", ocr);
native_command!(native_image_encode, "native_image_encode", image_encode);
native_command!(native_pdf_open, "native_pdf_open", pdf_render);
native_command!(native_pdf_render, "native_pdf_render", pdf_render);
native_command!(native_trace_run, "native_trace_run", trace);
native_command!(native_mp3_encode, "native_mp3_encode", mp3);

#[napi(js_name = "native_ocr_release")]
pub async fn native_ocr_release(meta: Option<Value>) -> Result<()> {
    js(ocr::native_ocr_release(self::meta(meta), None).await)
}

#[napi(js_name = "native_pdf_close")]
pub async fn native_pdf_close(meta: Option<Value>) -> Result<bool> {
    js(pdf_render::native_pdf_close(self::meta(meta), None).await)
}

/// The engine of the page `meta.page` names (the main window's when none does).
#[napi(js_name = "native_sheets_call")]
pub async fn native_sheets_call(meta: Option<Value>, body: Option<Uint8Array>) -> Result<Buffer> {
    let page = meta.as_ref().and_then(|meta| meta["page"].as_str()).unwrap_or("main").to_string();
    js(sheets::native_sheets_call(page, body.as_deref()).await).map(Buffer::from)
}

/// For the smoke test only (desktop-electron.md, a panicking native call answers an error
/// through napi): never in a release build.
#[cfg(debug_assertions)]
#[napi(js_name = "native_test_panic")]
pub async fn native_test_panic() -> Result<()> {
    js(native::blocking(|| panic!("a test panic")).await)
}
