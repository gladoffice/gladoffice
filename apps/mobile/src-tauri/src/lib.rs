// SPDX-License-Identifier: Apache-2.0
// The mobile app (docs/spec/mobile.md) hosts the same static build as gladoffice.com in the
// system WebView. This crate is its Tauri shell around gladoffice-desktop-core
// (apps/desktop/native/core): it keeps remembered AI settings in the keychain, sends the
// in-app AI's requests and, on Android, saves through the system's document picker. Every
// editor runs in the WebView; files open through the page's file input.
use std::borrow::Cow;
#[cfg(not(target_os = "android"))]
use std::sync::Arc;

use tauri::ipc::{InvokeBody, Request, Response};
use tauri::webview::PageLoadEvent;
use tauri::{Manager, State};

pub use gladoffice_desktop_core::{fetch, keychain, Keychain};

// the Android app's saves; iOS answers that it has no document picker
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
mod documents;
#[cfg(mobile)]
mod mobile;
use fetch::{Fetches, Head};

/// A raw invoke body. Android's IPC has no raw bodies: its bytes arrive as a JSON array of
/// numbers, which is read back here.
pub fn body_bytes(body: &InvokeBody) -> Option<Cow<'_, [u8]>> {
    match body {
        InvokeBody::Raw(bytes) => Some(Cow::Borrowed(bytes)),
        InvokeBody::Json(serde_json::Value::Array(items)) => items
            .iter()
            .map(|item| item.as_u64().and_then(|n| u8::try_from(n).ok()))
            .collect::<Option<Vec<u8>>>()
            .map(Cow::Owned),
        InvokeBody::Json(_) => None,
    }
}

/// Saving in the Android app (docs/spec/mobile.md, Saving): the system's document picker
/// makes a document where the user chooses. None when the user closed it.
#[cfg(target_os = "android")]
#[tauri::command]
async fn pick_save_document(
    documents: State<'_, documents::Documents>,
    name: String,
) -> Result<Option<documents::Picked>, String> {
    documents.pick(&name).await
}

/// The bytes are the request body; the percent-encoded document address is the `uri` header.
#[cfg(target_os = "android")]
#[tauri::command]
async fn write_document(documents: State<'_, documents::Documents>, request: Request<'_>) -> Result<(), String> {
    let encoded = request
        .headers()
        .get("uri")
        .and_then(|value| value.to_str().ok())
        .ok_or("The save request has no document.")?;
    let uri = percent_decode(encoded)?;
    let bytes = body_bytes(request.body()).ok_or("The save request has no file contents.")?.into_owned();
    documents.write(&uri, bytes).await
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
fn pick_save_document() -> Result<Option<documents::Picked>, String> {
    Err(documents::NO_DOCUMENT_PICKER.into())
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
fn write_document() -> Result<(), String> {
    Err(documents::NO_DOCUMENT_PICKER.into())
}

#[tauri::command]
async fn keychain_get(keychain: State<'_, Keychain>, name: String) -> Result<Option<String>, String> {
    gladoffice_desktop_core::keychain_get(&keychain, name).await
}

#[tauri::command]
async fn keychain_set(keychain: State<'_, Keychain>, name: String, secret: String) -> Result<(), String> {
    gladoffice_desktop_core::keychain_set(&keychain, name, secret).await
}

#[tauri::command]
async fn keychain_delete(keychain: State<'_, Keychain>, name: String) -> Result<(), String> {
    gladoffice_desktop_core::keychain_delete(&keychain, name).await
}

/// A request for the WebView (docs/spec/desktop-network.md): the body is the raw invoke
/// body, the rest a percent-encoded JSON header; the response body follows through
/// `fetch_read`.
#[tauri::command]
async fn fetch_send(fetches: State<'_, Fetches>, request: Request<'_>) -> Result<Head, String> {
    let head = request
        .headers()
        .get("request")
        .and_then(|value| value.to_str().ok())
        .ok_or("The request has no description.")?;
    let head: fetch::FetchRequest =
        serde_json::from_str(&percent_decode(head)?).map_err(|_| "The request is not valid.".to_string())?;
    let body = body_bytes(request.body()).ok_or("The request has no body.")?.into_owned();
    fetches.send_request(head, body).await
}

#[tauri::command]
async fn fetch_read(fetches: State<'_, Fetches>, id: String) -> Result<Response, String> {
    fetches.read(&id).await.map(Response::new)
}

#[tauri::command]
fn fetch_cancel(fetches: State<'_, Fetches>, id: String) {
    fetches.cancel(&id);
}

pub fn percent_decode(text: &str) -> Result<String, String> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            let hex = std::str::from_utf8(&bytes[index + 1..index + 3]).map_err(|e| e.to_string())?;
            out.push(u8::from_str_radix(hex, 16).map_err(|e| e.to_string())?);
            index += 3;
        } else {
            out.push(bytes[index]);
            index += 1;
        }
    }
    String::from_utf8(out).map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // one runtime for Tauri and the core (the core's rt.rs)
    tauri::async_runtime::set(gladoffice_desktop_core::rt::handle().clone());
    let builder = tauri::Builder::default().manage(Fetches::default());
    // on Android the Keystore plugin's keychain (src/mobile.rs)
    #[cfg(not(target_os = "android"))]
    let builder = builder.manage(Keychain(Arc::new(keychain::SystemKeychain)));
    #[cfg(mobile)]
    let builder = builder.plugin(mobile::init());
    builder
        .on_page_load(|webview, payload| {
            // the page's requests end with the page
            if payload.event() == PageLoadEvent::Started && webview.label() == "main" {
                webview.state::<Fetches>().cancel_all();
            }
        })
        .invoke_handler(tauri::generate_handler![
            keychain_get,
            keychain_set,
            keychain_delete,
            fetch_send,
            fetch_read,
            fetch_cancel,
            pick_save_document,
            write_document
        ])
        .run(tauri::generate_context!())
        .expect("GladOffice could not start");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_command_is_allowed_only_for_the_main_windows_own_content() {
        let build = include_str!("../build.rs");
        let listed = build.split("COMMANDS: &[&str] = &[").nth(1).unwrap().split("];").next().unwrap();
        let mut commands: Vec<&str> =
            listed.split(',').map(|name| name.trim().trim_matches('"')).filter(|name| !name.is_empty()).collect();
        let source = include_str!("lib.rs");
        let handler = source.split("generate_handler![").nth(1).unwrap().split(']').next().unwrap();
        let mut handled: Vec<&str> = handler.split(',').map(str::trim).filter(|name| !name.is_empty()).collect();
        handled.sort();
        commands.sort();
        assert_eq!(handled, commands, "build.rs lists every command the app registers");
        let mobile: serde_json::Value = serde_json::from_str(include_str!("../capabilities/mobile.json")).unwrap();
        assert_eq!(mobile["windows"], serde_json::json!(["main"]));
        assert!(mobile.get("remote").is_none() && mobile.get("webviews").is_none());
        assert_eq!(mobile["platforms"], serde_json::json!(["android", "iOS"]));
        let mut allowed: Vec<String> = mobile["permissions"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|p| p.as_str())
            .filter(|p| p.starts_with("allow-"))
            .map(str::to_string)
            .collect();
        allowed.sort();
        let wanted: Vec<String> = commands.iter().map(|command| format!("allow-{}", command.replace('_', "-"))).collect();
        assert_eq!(allowed, wanted);
        let capabilities = std::fs::read_dir(concat!(env!("CARGO_MANIFEST_DIR"), "/capabilities")).unwrap().count();
        assert_eq!(capabilities, 1, "no other capability grants these commands");
    }

    #[test]
    fn the_mobile_app_claims_no_file_types_it_cannot_open_yet() {
        let config: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        assert_eq!(config["bundle"]["fileAssociations"], serde_json::json!([]));
    }

    #[test]
    fn a_byte_body_arrives_raw_or_as_the_json_array_android_sends() {
        let raw = InvokeBody::Raw(vec![0, 7, 255]);
        assert_eq!(body_bytes(&raw).as_deref(), Some(&[0u8, 7, 255][..]));
        let android = InvokeBody::Json(serde_json::json!([0, 7, 255]));
        assert_eq!(body_bytes(&android).as_deref(), Some(&[0u8, 7, 255][..]));
        for bad in [serde_json::json!([256]), serde_json::json!([-1]), serde_json::json!(["a"]), serde_json::json!({})] {
            assert!(body_bytes(&InvokeBody::Json(bad)).is_none());
        }
    }

    #[test]
    fn the_android_build_ships_the_certificate_checks_cargo_locked() {
        let lock = include_str!("../Cargo.lock");
        let entry = lock.split("name = \"rustls-platform-verifier-android\"\n").nth(1).unwrap();
        let version = entry.lines().next().unwrap().trim_start_matches("version = ").trim_matches('"');
        let gradle = include_str!("../gen/android/app/build.gradle.kts");
        let wanted = format!("implementation(\"org.rustls:rustls-platform-verifier:{version}\")");
        assert!(gradle.contains(&wanted), "gen/android/app/build.gradle.kts needs {wanted}");
    }

    #[test]
    fn only_a_debug_build_reaches_the_local_test_sites_over_http() {
        // rustls' Android library brings a network security config that refuses HTTP but for
        // revocation lists; a debug build replaces it with a copy that also allows the
        // development machine's sites (docs/spec/mobile.md, Local runs).
        let lock = include_str!("../Cargo.lock");
        let entry = lock.split("name = \"rustls-platform-verifier-android\"\n").nth(1).unwrap();
        let version = entry.lines().next().unwrap().trim_start_matches("version = ").trim_matches('"');
        let debug = include_str!("../gen/android/app/src/debug/res/xml/network_security_config.xml");
        assert!(debug.contains(&format!("rustls-platform-verifier {version}")), "copy the config of {version}");
        assert!(debug.contains("<base-config cleartextTrafficPermitted=\"false\" />"));
        assert!(debug.contains(".crl."), "keep the library's revocation list hosts");
        for host in ["127.0.0.1", "localhost"] {
            assert!(debug.contains(&format!("<domain includeSubdomains=\"false\">{host}</domain>")));
        }
        let main = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("gen/android/app/src/main/res/xml");
        assert!(!main.join("network_security_config.xml").exists(), "a release build keeps the library's");
    }

    #[test]
    fn decodes_percent_encoded_paths() {
        assert_eq!(percent_decode("C%3A%5CDocs%5C%E6%8A%A5%E5%91%8A.docx").unwrap(), "C:\\Docs\\报告.docx");
        assert_eq!(percent_decode("/home/a b.md").unwrap(), "/home/a b.md");
    }
}
