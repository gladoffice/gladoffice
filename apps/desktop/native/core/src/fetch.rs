// SPDX-License-Identifier: Apache-2.0
//! The webview's outgoing requests (docs/spec/desktop-network.md): AI providers and
//! decisions, and PDF timestamps, go out from here, so neither browser CORS nor the
//! webview's CSP (which allows no other host) applies. Only what those requests need:
//! POST with a body, GET without one (Test connection's model list), or the PUT and PATCH of
//! Google Drive's uploads, to an HTTPS URL
//! (HTTP only on localhost and to the well-known timestamp
//! servers), no cookies, no redirects,
//! the response streamed back in pieces the page reads one at a time.
use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

use reqwest::header::{HeaderMap, HeaderName, HeaderValue, CONTENT_LENGTH};
use serde::{Deserialize, Serialize};
use tokio::sync::watch;

/// Requests open at once; a page that leaks more is refused.
pub const MAX_OPEN: usize = 32;

/// Headers the page may not set: the connection's own, and anything that identifies or
/// authenticates the user to a site other than through the request's own key.
const REFUSED_HEADERS: [&str; 8] = [
    "host",
    "content-length",
    "connection",
    "transfer-encoding",
    "cookie",
    "origin",
    "referer",
    "proxy-authorization",
];

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Head {
    pub status: u16,
    pub status_text: String,
    pub headers: Vec<(String, String)>,
}

/// The well-known timestamp servers a PDF signature may reach over HTTP (owner decision,
/// 2026-11-13; docs/spec/architecture.md, Connections narrowed at startup): exact addresses,
/// no other path, port or query. The PDF editor's `DESKTOP_HTTP_TIMESTAMP_SERVERS`
/// (apps/pdf/src/engine/sign/pki.ts) is the same list; its test compares them.
const HTTP_TIMESTAMP_SERVERS: [&str; 4] = [
    "http://timestamp.digicert.com/",
    "http://timestamp.globalsign.com/tsa/r45standard",
    "http://timestamp.sectigo.com/",
    "http://freetsa.org/tsr",
];

/// Where a request may go: HTTPS anywhere (the user's provider or custom endpoint), HTTP
/// only on localhost or 127.0.0.1 or to a well-known timestamp server; no credentials in the URL.
pub fn check_url(text: &str) -> Result<reqwest::Url, String> {
    let url = reqwest::Url::parse(text).map_err(|_| "The request URL is not valid.".to_string())?;
    let loopback = matches!(url.host_str(), Some("localhost") | Some("127.0.0.1"));
    let timestamp = || {
        url.port().is_none()
            && url.query().is_none()
            && url.fragment().is_none()
            && url.host_str().is_some_and(|host| {
                HTTP_TIMESTAMP_SERVERS.contains(&format!("http://{host}{}", url.path()).as_str())
            })
    };
    let allowed = match url.scheme() {
        "https" => true,
        "http" => loopback || timestamp(),
        _ => false,
    };
    if !allowed || url.host_str().is_none() {
        return Err("Requests use HTTPS (or HTTP on localhost).".into());
    }
    if !url.username().is_empty() || url.password().is_some() {
        return Err("The request URL cannot contain credentials.".into());
    }
    Ok(url)
}

pub fn check_headers(headers: &[(String, String)]) -> Result<HeaderMap, String> {
    let mut map = HeaderMap::new();
    for (name, value) in headers {
        let name = HeaderName::from_bytes(name.as_bytes())
            .map_err(|_| "A request header name is not valid.".to_string())?;
        if REFUSED_HEADERS.contains(&name.as_str())
            || name.as_str().starts_with("proxy-")
            || name.as_str().starts_with("sec-")
        {
            continue;
        }
        let value = HeaderValue::from_str(value)
            .map_err(|_| "A request header value is not valid.".to_string())?;
        map.append(name, value);
    }
    Ok(map)
}

struct Fetch {
    cancel: watch::Sender<bool>,
    response: tokio::sync::Mutex<Option<reqwest::Response>>,
}

impl Fetch {
    async fn cancelled(&self) {
        let mut receiver = self.cancel.subscribe();
        let _ = receiver.wait_for(|cancelled| *cancelled).await;
    }
}

/// The requests the page has open, by the id it chose.
#[derive(Default)]
pub struct Fetches {
    client: OnceLock<reqwest::Client>,
    /// for this computer: without the system proxy, which could carry it off the machine
    local: OnceLock<reqwest::Client>,
    open: Mutex<HashMap<String, Arc<Fetch>>>,
}

const CANCELLED: &str = "The request was canceled.";

/// A request as the page describes it (docs/spec/desktop-network.md); its body travels apart.
#[derive(Deserialize)]
pub struct FetchRequest {
    id: String,
    url: String,
    /// POST (the default), GET, PUT or PATCH
    #[serde(default)]
    method: Option<String>,
    headers: Vec<(String, String)>,
}

/// Android's certificate checks need the JVM handed over once, before the first request; the
/// mobile shell sets how (its mobile.rs).
#[cfg(target_os = "android")]
pub static CERTIFICATE_CHECKS: OnceLock<fn() -> Result<(), String>> = OnceLock::new();
const UNREACHABLE: &str = "The provider could not be reached.";

/// Whether the URL's host is this computer, as the desktop main process counts it
/// (agent-guard.ts, onThisComputer; docs/spec/desktop-network.md, Requests to this computer).
fn on_this_computer(url: &reqwest::Url) -> bool {
    let Some(host) = url.host_str() else {
        return false;
    };
    let v4 = |ip: Ipv4Addr| ip.is_loopback() || ip.is_unspecified();
    match host.trim_start_matches('[').trim_end_matches(']').parse::<IpAddr>() {
        Ok(IpAddr::V4(ip)) => v4(ip),
        Ok(IpAddr::V6(ip)) => {
            ip.is_loopback() || ip.is_unspecified() || ip.to_ipv4_mapped().is_some_and(v4)
        }
        Err(_) => {
            let name = host.strip_suffix('.').unwrap_or(host).to_ascii_lowercase();
            name == "localhost" || name.ends_with(".localhost")
        }
    }
}

impl Fetches {
    fn client(&self, local: bool) -> Result<&reqwest::Client, String> {
        let cell = if local { &self.local } else { &self.client };
        if let Some(client) = cell.get() {
            return Ok(client);
        }
        #[cfg(target_os = "android")]
        if let Some(prepare) = CERTIFICATE_CHECKS.get() {
            prepare()?;
        }
        let builder = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(30));
        let builder = if local { builder.no_proxy() } else { builder };
        let client = builder.build().map_err(|_| UNREACHABLE.to_string())?;
        Ok(cell.get_or_init(|| client))
    }

    fn get(&self, id: &str) -> Option<Arc<Fetch>> {
        self.open.lock().unwrap().get(id).cloned()
    }

    fn forget(&self, id: &str) {
        self.open.lock().unwrap().remove(id);
    }

    /// A POST with `body` (the tests' shorthand for `send`).
    #[cfg(test)]
    pub async fn start(
        &self,
        id: &str,
        url: &str,
        headers: &[(String, String)],
        body: Vec<u8>,
    ) -> Result<Head, String> {
        self.send(id, "POST", url, headers, body).await
    }

    /// `send` for the page's description of a request; POST when it names no method.
    pub async fn send_request(&self, head: FetchRequest, body: Vec<u8>) -> Result<Head, String> {
        let method = head.method.as_deref().unwrap_or("POST");
        self.send(&head.id, method, &head.url, &head.headers, body).await
    }

    /// Send the request and answer its status and headers; the body follows through `read`.
    /// A POST, PUT or PATCH with its body, or a GET without one (Test connection's model list).
    pub async fn send(
        &self,
        id: &str,
        method: &str,
        url: &str,
        headers: &[(String, String)],
        body: Vec<u8>,
    ) -> Result<Head, String> {
        if id.is_empty() || id.len() > 64 {
            return Err("The request id is not valid.".into());
        }
        let method = match method {
            "POST" => reqwest::Method::POST,
            "PUT" => reqwest::Method::PUT,
            "PATCH" => reqwest::Method::PATCH,
            "GET" if body.is_empty() => reqwest::Method::GET,
            _ => return Err("The app sends only GET, POST, PUT and PATCH requests, a GET without a body.".into()),
        };
        let url = check_url(url)?;
        let headers = check_headers(headers)?;
        let client = self.client(on_this_computer(&url))?;
        let fetch = Arc::new(Fetch {
            cancel: watch::Sender::new(false),
            response: tokio::sync::Mutex::new(None),
        });
        {
            let mut open = self.open.lock().unwrap();
            if open.len() >= MAX_OPEN || open.contains_key(id) {
                return Err("Too many requests are open.".into());
            }
            open.insert(id.into(), fetch.clone());
        }
        let mut request = client.request(method.clone(), url).headers(headers);
        if method != reqwest::Method::GET {
            // hyper leaves the length of an empty body out, and Google answers 411 without it
            if body.is_empty() {
                request = request.header(CONTENT_LENGTH, 0);
            }
            request = request.body(body);
        }
        let request = request.send();
        let answer = tokio::select! {
            sent = request => sent.map_err(|_| UNREACHABLE.to_string()),
            _ = fetch.cancelled() => Err(CANCELLED.to_string()),
        };
        let response = match answer {
            Ok(response) => response,
            Err(error) => {
                self.forget(id);
                return Err(error);
            }
        };
        let head = Head {
            status: response.status().as_u16(),
            status_text: response.status().canonical_reason().unwrap_or("").into(),
            headers: response
                .headers()
                .iter()
                .filter_map(|(name, value)| {
                    Some((name.as_str().to_owned(), value.to_str().ok()?.to_owned()))
                })
                .collect(),
        };
        *fetch.response.lock().await = Some(response);
        Ok(head)
    }

    /// The next piece of the body; empty at its end (the request is then closed).
    pub async fn read(&self, id: &str) -> Result<Vec<u8>, String> {
        let Some(fetch) = self.get(id) else {
            return Ok(Vec::new());
        };
        let mut response = fetch.response.lock().await;
        let Some(body) = response.as_mut() else {
            return Ok(Vec::new());
        };
        loop {
            let piece = tokio::select! {
                piece = body.chunk() => piece,
                _ = fetch.cancelled() => {
                    self.forget(id);
                    return Err(CANCELLED.into());
                }
            };
            match piece {
                Ok(Some(bytes)) if bytes.is_empty() => continue,
                Ok(Some(bytes)) => return Ok(bytes.to_vec()),
                Ok(None) => {
                    self.forget(id);
                    return Ok(Vec::new());
                }
                Err(_) => {
                    self.forget(id);
                    return Err(UNREACHABLE.into());
                }
            }
        }
    }

    /// Abort a request, whether it is still being sent or its body is being read.
    pub fn cancel(&self, id: &str) {
        if let Some(fetch) = self.open.lock().unwrap().remove(id) {
            fetch.cancel.send_replace(true);
        }
    }

    /// The page reloads: its requests go with it.
    pub fn cancel_all(&self) {
        for (_, fetch) in self.open.lock().unwrap().drain() {
            fetch.cancel.send_replace(true);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[test]
    fn requests_go_only_to_https_or_local_http_without_credentials() {
        assert!(check_url("https://api.anthropic.com/v1/messages").is_ok());
        assert!(check_url("http://localhost:11434/v1/chat/completions").is_ok());
        assert!(check_url("http://127.0.0.1:8080/v1").is_ok());
        for refused in [
            "http://example.com/v1",
            "http://192.168.1.2/v1",
            "file:///etc/passwd",
            "ftp://example.com/",
            "https://user:pass@example.com/v1",
            "tauri://localhost/",
            "not a url",
        ] {
            assert!(check_url(refused).is_err(), "{refused}");
        }
    }

    #[tokio::test]
    async fn a_request_to_this_computer_never_goes_through_a_proxy() {
        let local = |text: &str| on_this_computer(&reqwest::Url::parse(text).unwrap());
        for url in [
            "http://localhost:11434/v1",
            "http://LOCALHOST.:1/",
            "https://app.localhost/",
            "http://127.0.0.1:8080/",
            "https://127.1.2.3/",
            "https://0.0.0.0/",
            "https://[::1]/",
            "https://[::]/",
            "https://[::ffff:127.0.0.1]/",
            "https://[::ffff:0.0.0.0]/",
        ] {
            assert!(local(url), "{url}");
        }
        for url in [
            "https://api.anthropic.com/v1",
            "https://localhost.example.com/",
            "https://0.1.2.3/",
            "https://[::ffff:8.8.8.8]/",
            "https://[::2]/",
        ] {
            assert!(!local(url), "{url}");
        }
        // a local request builds and uses only the client without a proxy
        let (url, server) = serve("HTTP/1.1 204 No Content\r\n\r\n", "", Duration::ZERO).await;
        let fetches = Fetches::default();
        fetches.start("r", &url, &[], b"{\"a\":1}".to_vec()).await.unwrap();
        assert!(fetches.local.get().is_some() && fetches.client.get().is_none());
        server.await.unwrap();
    }

    /// Set in the copy of the test binary that runs with a proxy in its environment.
    const PROXY_CHILD: &str = "GLADOFFICE_TEST_PROXY_CHILD";

    // reqwest reads the proxy from the environment, which every test thread shares, so the
    // check runs in a copy of this test binary that runs only this test.
    #[test]
    fn a_configured_proxy_is_bypassed_for_this_computer_and_used_for_other_requests() {
        if std::env::var_os(PROXY_CHILD).is_some() {
            return proxy_child();
        }
        let output = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "fetch::tests::a_configured_proxy_is_bypassed_for_this_computer_and_used_for_other_requests",
                "--exact",
                "--nocapture",
            ])
            .env(PROXY_CHILD, "1")
            .output()
            .unwrap();
        let log = String::from_utf8_lossy(&output.stdout).into_owned()
            + &String::from_utf8_lossy(&output.stderr);
        assert!(output.status.success() && log.contains("1 passed"), "{log}");
    }

    #[tokio::main(flavor = "current_thread")]
    async fn proxy_child() {
        let proxy = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let proxy_url = format!("http://{}", proxy.local_addr().unwrap());
        for name in ["HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"] {
            std::env::set_var(name, &proxy_url);
        }
        // set, not cleared: without it reqwest on Windows takes the registry's proxy
        // exclusions, which may list 127.0.0.1 and would skip the control's proxy
        for name in ["NO_PROXY", "no_proxy"] {
            std::env::set_var(name, "example.invalid");
        }
        // reqwest ignores HTTP_PROXY in a CGI process
        std::env::remove_var("REQUEST_METHOD");
        let seen = Arc::new(Mutex::new(Vec::<String>::new()));
        let log = seen.clone();
        std::thread::spawn(move || {
            use std::io::{Read, Write};
            for socket in proxy.incoming() {
                let Ok(mut socket) = socket else { continue };
                let mut request = Vec::new();
                let mut buffer = [0u8; 4096];
                while !String::from_utf8_lossy(&request).contains("\r\n\r\n{\"a\":1}") {
                    match socket.read(&mut buffer) {
                        Ok(0) | Err(_) => break,
                        Ok(read) => request.extend_from_slice(&buffer[..read]),
                    }
                }
                let request = String::from_utf8_lossy(&request);
                log.lock().unwrap().push(request.lines().next().unwrap_or("").to_owned());
                let _ = socket.write_all(
                    b"HTTP/1.1 200 OK\r\ncontent-length: 0\r\nconnection: close\r\n\r\n",
                );
            }
        });
        // a request that hangs fails the child, which ends the parent's wait
        tokio::time::timeout(Duration::from_secs(30), through_the_proxy_and_around_it(seen))
            .await
            .expect("the requests finish");
    }

    async fn through_the_proxy_and_around_it(seen: Arc<Mutex<Vec<String>>>) {
        let (url, server) = serve("HTTP/1.1 204 No Content\r\n\r\n", "", Duration::ZERO).await;
        let fetches = Fetches::default();
        // the control: the ordinary client does take the proxy, even to this computer
        let client = fetches.client(false).unwrap();
        let proxied = client.post(&url).body("{\"a\":1}").send().await.unwrap();
        assert_eq!(proxied.status(), 200);
        assert_eq!(*seen.lock().unwrap(), [format!("POST {url} HTTP/1.1")]);
        let head = fetches.start("r", &url, &[], b"{\"a\":1}".to_vec()).await.unwrap();
        assert_eq!(head.status, 204);
        assert!(server.await.unwrap().starts_with("POST /v1/chat/completions HTTP/1.1"));
        assert_eq!(seen.lock().unwrap().len(), 1, "the proxy saw the local request");
    }

    #[test]
    fn http_goes_only_to_the_well_known_timestamp_servers() {
        for allowed in [
            "http://timestamp.digicert.com",
            "http://timestamp.digicert.com/",
            "http://timestamp.globalsign.com/tsa/r45standard",
            "http://timestamp.sectigo.com",
            "http://freetsa.org/tsr",
            "https://freetsa.org/tsr",
        ] {
            assert!(check_url(allowed).is_ok(), "{allowed}");
        }
        for refused in [
            "http://timestamp.globalsign.com/tsa/r6advanced1",
            "http://freetsa.org/",
            "http://timestamp.digicert.com/other",
            "http://timestamp.digicert.com/?x=1",
            "http://timestamp.digicert.com:8080/",
            "http://timestamp.sectigo.com.evil.example/",
        ] {
            assert!(check_url(refused).is_err(), "{refused}");
        }
    }

    #[test]
    fn the_page_cannot_set_connection_or_identity_headers() {
        let headers = check_headers(&[
            ("content-type".into(), "application/json".into()),
            ("Authorization".into(), "Bearer k".into()),
            ("Cookie".into(), "a=b".into()),
            ("Host".into(), "evil".into()),
            ("Origin".into(), "tauri://localhost".into()),
            ("Proxy-Connection".into(), "x".into()),
            ("Sec-Fetch-Mode".into(), "cors".into()),
        ])
        .unwrap();
        let names: Vec<_> = headers.keys().map(|name| name.as_str()).collect();
        assert_eq!(names, ["content-type", "authorization"]);
        assert!(check_headers(&[("bad name".into(), "x".into())]).is_err());
        assert!(check_headers(&[("x".into(), "line\nbreak".into())]).is_err());
    }

    /// A one-shot HTTP server: answers `response`, then sends `tail` after `gap`.
    async fn serve(
        response: &'static str,
        tail: &'static str,
        gap: Duration,
    ) -> (String, tokio::task::JoinHandle<String>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!(
            "http://127.0.0.1:{}/v1/chat/completions",
            listener.local_addr().unwrap().port()
        );
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut request = Vec::new();
            let mut buffer = [0u8; 4096];
            let whole = |request: &[u8]| {
                let text = String::from_utf8_lossy(request).to_lowercase();
                text.contains("\r\n\r\n{\"a\":1}") || (text.contains("content-length: 0\r\n") && text.ends_with("\r\n\r\n"))
            };
            while !whole(&request) {
                let read = socket.read(&mut buffer).await.unwrap();
                if read == 0 {
                    break;
                }
                request.extend_from_slice(&buffer[..read]);
            }
            socket.write_all(response.as_bytes()).await.unwrap();
            tokio::time::sleep(gap).await;
            let _ = socket.write_all(tail.as_bytes()).await;
            String::from_utf8_lossy(&request).into_owned()
        });
        (url, server)
    }

    #[tokio::test]
    async fn a_response_streams_back_in_pieces_and_its_request_is_closed_at_the_end() {
        let (url, server) = serve(
            "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\ntransfer-encoding: chunked\r\n\r\n6\r\ndata 1\r\n",
            "6\r\ndata 2\r\n0\r\n\r\n",
            Duration::from_millis(50),
        )
        .await;
        let fetches = Fetches::default();
        let headers = [
            ("content-type".to_string(), "application/json".to_string()),
            ("cookie".to_string(), "x".to_string()),
        ];
        let head = fetches
            .start("r1", &url, &headers, b"{\"a\":1}".to_vec())
            .await
            .unwrap();
        assert_eq!(head.status, 200);
        assert!(head
            .headers
            .contains(&("content-type".into(), "text/event-stream".into())));
        assert_eq!(fetches.read("r1").await.unwrap(), b"data 1");
        assert_eq!(fetches.read("r1").await.unwrap(), b"data 2");
        assert_eq!(fetches.read("r1").await.unwrap(), b"");
        assert!(fetches.open.lock().unwrap().is_empty());
        let request = server.await.unwrap().to_lowercase();
        assert!(request.starts_with("post /v1/chat/completions"));
        assert!(!request.contains("cookie"));
    }

    #[tokio::test]
    async fn a_get_without_a_body_lists_a_custom_endpoints_models_and_other_methods_are_refused() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://127.0.0.1:{}/v1/models", listener.local_addr().unwrap().port());
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut request = Vec::new();
            let mut buffer = [0u8; 4096];
            while !String::from_utf8_lossy(&request).contains("\r\n\r\n") {
                let read = socket.read(&mut buffer).await.unwrap();
                if read == 0 {
                    break;
                }
                request.extend_from_slice(&buffer[..read]);
            }
            let body = "{\"data\":[]}";
            let answer = format!("HTTP/1.1 200 OK\r\ncontent-length: {}\r\n\r\n{body}", body.len());
            socket.write_all(answer.as_bytes()).await.unwrap();
            String::from_utf8_lossy(&request).into_owned()
        });
        let fetches = Fetches::default();
        for refused in [("DELETE", Vec::new()), ("HEAD", Vec::new()), ("GET", b"x".to_vec())] {
            assert!(fetches.send("r0", refused.0, &url, &[], refused.1).await.is_err(), "{}", refused.0);
        }
        let head = fetches.send("r1", "GET", &url, &[], Vec::new()).await.unwrap();
        assert_eq!(head.status, 200);
        assert_eq!(fetches.read("r1").await.unwrap(), b"{\"data\":[]}");
        let request = server.await.unwrap().to_lowercase();
        assert!(request.starts_with("get /v1/models"), "{request}");
    }

    #[tokio::test]
    async fn put_and_patch_are_sent_and_an_unfinished_upload_is_answered() {
        // the empty PUT asks how much of an upload arrived; Google wants its length said
        for (method, body, length) in [
            ("PATCH", b"{\"a\":1}".to_vec(), "content-length: 7"),
            ("PUT", b"{\"a\":1}".to_vec(), "content-length: 7"),
            ("PUT", Vec::new(), "content-length: 0"),
        ] {
            let (url, server) = serve(
                "HTTP/1.1 308 Resume Incomplete\r\nrange: bytes=0-6\r\ncontent-length: 0\r\n\r\n",
                "",
                Duration::ZERO,
            )
            .await;
            let fetches = Fetches::default();
            let range = [("Content-Range".to_string(), "bytes 0-6/9".to_string())];
            let head = fetches.send("r1", method, &url, &range, body).await.unwrap();
            assert_eq!(head.status, 308);
            assert!(head.headers.contains(&("range".into(), "bytes=0-6".into())));
            let request = server.await.unwrap().to_lowercase();
            assert!(request.starts_with(&format!("{} /v1", method.to_lowercase())), "{request}");
            assert!(request.contains("content-range: bytes 0-6/9"), "{request}");
            assert!(request.contains(length), "{request}");
        }
    }

    #[tokio::test]
    async fn a_redirect_is_answered_not_followed() {
        let (url, server) = serve(
            "HTTP/1.1 307 Temporary Redirect\r\nlocation: https://example.com/\r\ncontent-length: 0\r\n\r\n",
            "",
            Duration::ZERO,
        )
        .await;
        let fetches = Fetches::default();
        let head = fetches
            .start("r1", &url, &[], b"{\"a\":1}".to_vec())
            .await
            .unwrap();
        assert_eq!(head.status, 307);
        assert_eq!(fetches.read("r1").await.unwrap(), b"");
        server.await.unwrap();
    }

    #[tokio::test]
    async fn canceling_ends_a_body_that_is_still_streaming() {
        let (url, server) = serve(
            "HTTP/1.1 200 OK\r\ntransfer-encoding: chunked\r\n\r\n1\r\na\r\n",
            "",
            Duration::from_secs(5),
        )
        .await;
        let fetches = Arc::new(Fetches::default());
        fetches
            .start("r1", &url, &[], b"{\"a\":1}".to_vec())
            .await
            .unwrap();
        assert_eq!(fetches.read("r1").await.unwrap(), b"a");
        let reading = tokio::spawn({
            let fetches = fetches.clone();
            async move { fetches.read("r1").await }
        });
        tokio::time::sleep(Duration::from_millis(50)).await;
        fetches.cancel("r1");
        assert_eq!(reading.await.unwrap(), Err(CANCELLED.to_string()));
        assert!(fetches.open.lock().unwrap().is_empty());
        server.abort();
    }

    #[tokio::test]
    async fn refused_urls_and_ids_send_nothing() {
        let fetches = Fetches::default();
        assert!(fetches
            .start("r1", "http://example.com/", &[], Vec::new())
            .await
            .is_err());
        assert!(fetches
            .start("", "https://example.com/", &[], Vec::new())
            .await
            .is_err());
        assert!(fetches.open.lock().unwrap().is_empty());
    }
}
