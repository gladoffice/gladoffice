// SPDX-License-Identifier: Apache-2.0
//! The npm CLI's native compute (docs/spec/native-compute.md, The command line): the commands
//! the CLI routes, with the desktop's names and its `(meta, bytes)` form, run by the same core.
//! Only commands without a bundled shared library: the platform packages carry this file alone.
use gladoffice_desktop_core::native::{image_encode, mp3, trace, CAPS_VERSION};
use napi::bindgen_prelude::{Buffer, Uint8Array};
use napi::{Error, Result};
use napi_derive::napi;
use serde_json::{json, Value};

fn js<T>(answer: std::result::Result<T, String>) -> Result<T> {
    answer.map_err(Error::from_reason)
}

/// The CLI loads the addon only when this is its own version (a stale or mixed install
/// would otherwise answer with another release's encoder).
#[napi]
pub fn version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// The desktop's probe shape, with only the routed parts (`native_caps`).
#[napi]
pub fn caps() -> Value {
    json!({
        "version": CAPS_VERSION,
        "onnx": null,
        "sheets": false,
        "libreoffice": null,
        "ocr": null,
        "imageEncode": image_encode::caps(),
        "trace": trace::caps(),
        "mp3": mp3::caps(),
    })
}

macro_rules! native_command {
    ($name:ident, $module:ident) => {
        #[napi(js_name = $name)]
        pub async fn $name(meta: Option<Value>, body: Option<Uint8Array>) -> Result<Buffer> {
            js($module::$name(meta.unwrap_or(Value::Null), body.as_deref()).await).map(Buffer::from)
        }
    };
}

native_command!(native_image_encode, image_encode);
native_command!(native_trace_run, trace);
native_command!(native_mp3_encode, mp3);
