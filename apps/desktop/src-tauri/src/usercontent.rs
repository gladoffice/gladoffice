// SPDX-License-Identifier: Apache-2.0
//! The content origin in the desktop and mobile app (docs/spec/architecture.md, Outside
//! content): every frame that shows content the app did not write loads its page from the
//! `gladoffice-content` scheme, an origin of its own, never the app's. The pages and their
//! headers come from the web build (`dist-usercontent/`, built into the binary by build.rs).

use std::borrow::Cow;
use tauri::http::{Request, Response, StatusCode};

include!(concat!(env!("OUT_DIR"), "/usercontent.rs"));

/// One page with its own headers (its policy, sandbox and isolation); anything else is 404.
pub fn respond(request: &Request<Vec<u8>>) -> Response<Cow<'static, [u8]>> {
    let path = request.uri().path().trim_start_matches('/');
    let Some((_, body)) = FILES.iter().find(|(name, _)| *name == path) else {
        return Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body(Cow::Borrowed(&[][..]))
            .unwrap();
    };
    let mut response = Response::builder().status(StatusCode::OK);
    let headers: serde_json::Value = serde_json::from_str(HEADERS).unwrap_or_default();
    if let Some(serde_json::Value::Object(page)) = headers.get(path) {
        for (name, value) in page {
            if let Some(value) = value.as_str() {
                response = response.header(name.as_str(), value);
            }
        }
    }
    response.body(Cow::Borrowed(*body)).unwrap()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_pages_are_served_and_nothing_outside_them() {
        for path in [
            "/",
            "/../Cargo.toml",
            "/desktop-headers.json",
            "/missing.html",
        ] {
            let request = Request::builder()
                .uri(format!("gladoffice-content://localhost{path}"))
                .body(Vec::new())
                .unwrap();
            assert_eq!(respond(&request).status(), StatusCode::NOT_FOUND, "{path}");
        }
        for (name, _) in FILES {
            let request = Request::builder()
                .uri(format!("gladoffice-content://localhost/{name}"))
                .body(Vec::new())
                .unwrap();
            let response = respond(&request);
            assert_eq!(response.status(), StatusCode::OK);
            let policy = response
                .headers()
                .get("content-security-policy")
                .unwrap()
                .to_str()
                .unwrap();
            assert!(policy.contains("sandbox allow-scripts"), "{name}");
            assert!(!policy.contains("allow-same-origin"), "{name}");
        }
    }
}
