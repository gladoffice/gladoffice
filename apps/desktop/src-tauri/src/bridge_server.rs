// SPDX-License-Identifier: Apache-2.0
//! The bridge endpoint's I/O (docs/spec/browser-bridge.md, Desktop endpoint): it listens
//! on the local socket (a named pipe on Windows), publishes its manifest, reads each
//! client's NDJSON into the router and writes the router's answers back. The page side
//! is two commands in lib.rs (`bridge_receive`, `bridge_send`) and a notification.
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::sync::mpsc;

use crate::bridge::{
    endpoint_address, endpoint_directory, ensure_directory, home, remove_endpoint, write_manifest,
    ClientSink, LineDecoder, Os, Router, TooLarge, MAX_MESSAGE_BYTES,
};

/// The endpoint: its router, how it tells the page about new mail, and its files.
pub struct Bridge {
    router: Mutex<Router>,
    notify: Box<dyn Fn() + Send + Sync>,
    published: Mutex<Option<PathBuf>>,
}

enum Out {
    Line(String),
    Close,
}

struct ChannelSink(mpsc::UnboundedSender<Out>);

impl ClientSink for ChannelSink {
    fn send(&self, line: String) {
        let _ = self.0.send(Out::Line(line));
    }
    fn close(&self) {
        let _ = self.0.send(Out::Close);
    }
}

impl Bridge {
    /// `notify` tells the page it has mail (an event to the main window).
    pub fn new(notify: impl Fn() + Send + Sync + 'static) -> Arc<Bridge> {
        Arc::new(Bridge {
            router: Mutex::new(Router::default()),
            notify: Box::new(notify),
            published: Mutex::new(None),
        })
    }

    fn mail(&self, has_mail: bool) {
        if has_mail {
            (self.notify)();
        }
    }

    /// The page's mail (NDJSON); asking for it means the page listens.
    pub fn take_outbox(&self) -> Vec<u8> {
        self.router.lock().unwrap().take_outbox()
    }

    /// NDJSON from the page, routed to the clients.
    pub fn receive_from_page(&self, bytes: &[u8]) {
        self.router.lock().unwrap().receive_from_page(bytes);
    }

    /// The main window starts loading a page.
    pub fn page_loading(&self) {
        self.router.lock().unwrap().page_loading();
    }

    /// The app quits: clients hear `bye page-closed` and the files go.
    pub fn shutdown(&self) {
        self.router.lock().unwrap().shutdown();
        if let Some(dir) = self.published.lock().unwrap().take() {
            remove_endpoint(&dir, std::process::id());
        }
    }

    /// One client connection, until it closes.
    pub async fn serve<S: AsyncRead + AsyncWrite + Send + 'static>(
        self: Arc<Self>,
        session: String,
        stream: S,
    ) {
        let (mut reader, mut writer) = tokio::io::split(stream);
        let (sender, mut outgoing) = mpsc::unbounded_channel();
        self.router
            .lock()
            .unwrap()
            .connect(&session, Box::new(ChannelSink(sender)));
        let writing = tauri::async_runtime::spawn(async move {
            while let Some(out) = outgoing.recv().await {
                let Out::Line(mut line) = out else { break };
                line.push('\n');
                if writer.write_all(line.as_bytes()).await.is_err() {
                    break;
                }
            }
            let _ = writer.shutdown().await;
        });
        let mut decoder = LineDecoder::new(MAX_MESSAGE_BYTES);
        let mut buffer = vec![0u8; 64 * 1024];
        loop {
            let read = match reader.read(&mut buffer).await {
                Ok(0) | Err(_) => break,
                Ok(read) => read,
            };
            for line in decoder.push(&buffer[..read]) {
                let line = match &line {
                    Ok(bytes) => Ok(bytes.as_slice()),
                    Err(TooLarge) => Err(TooLarge),
                };
                let mail = self.router.lock().unwrap().receive_from_client(&session, line);
                self.mail(mail);
            }
        }
        let mail = self.router.lock().unwrap().client_closed(&session);
        self.mail(mail);
        let _ = writing.await;
    }
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Where this process's endpoint lives (`GLADOFFICE_HOME` and `XDG_RUNTIME_DIR` as the CLI reads them).
pub fn directory() -> PathBuf {
    let var = |name: &str| std::env::var_os(name);
    let os = Os::current();
    endpoint_directory(os, &var, &home(&var, os))
}

/// Listen, publish the manifest, then serve clients until the app quits.
pub async fn listen(bridge: Arc<Bridge>, dir: PathBuf) -> std::io::Result<()> {
    ensure_directory(&dir)?;
    let pid = std::process::id();
    // files an earlier process with this pid left behind
    remove_endpoint(&dir, pid);
    let user = std::env::var("USERNAME").unwrap_or_default();
    let address = endpoint_address(Os::current(), &dir, pid, &user);
    #[cfg(unix)]
    let listener = tokio::net::UnixListener::bind(&address)?;
    #[cfg(windows)]
    let mut server = tokio::net::windows::named_pipe::ServerOptions::new()
        .first_pipe_instance(true)
        .reject_remote_clients(true)
        .create(&address)?;
    write_manifest(&dir, pid, now_ms())?;
    *bridge.published.lock().unwrap() = Some(dir);
    let mut sessions = 0u64;
    loop {
        sessions += 1;
        let session = format!("d{sessions}");
        #[cfg(unix)]
        {
            let (stream, _) = listener.accept().await?;
            tauri::async_runtime::spawn(bridge.clone().serve(session, stream));
        }
        #[cfg(windows)]
        {
            server.connect().await?;
            let connected = std::mem::replace(
                &mut server,
                tokio::net::windows::named_pipe::ServerOptions::new()
                    .reject_remote_clients(true)
                    .create(&address)?,
            );
            tauri::async_runtime::spawn(bridge.clone().serve(session, connected));
        }
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use tokio::io::{AsyncBufReadExt, BufReader};
    use tokio::net::UnixStream;

    async fn wait_for(mut done: impl FnMut() -> bool) {
        for _ in 0..200 {
            if done() {
                return;
            }
            tokio::time::sleep(std::time::Duration::from_millis(10)).await;
        }
        panic!("timed out");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn the_endpoint_serves_ndjson_clients_and_removes_its_files_on_exit() {
        let dir = std::env::temp_dir()
            .join(format!("gladoffice-endpoint-{}", std::process::id()))
            .join("gladoffice");
        let _ = std::fs::remove_dir_all(&dir);
        let notified = Arc::new(AtomicUsize::new(0));
        let bridge = Bridge::new({
            let notified = notified.clone();
            move || {
                notified.fetch_add(1, Ordering::SeqCst);
            }
        });
        tauri::async_runtime::spawn(listen(bridge.clone(), dir.clone()));
        let pid = std::process::id();
        let manifest = dir.join(format!("desktop-{pid}.json"));
        wait_for(|| manifest.exists()).await;
        let published: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&manifest).unwrap()).unwrap();
        assert_eq!(published["kind"], "desktop");
        assert_eq!(published["pid"], pid);

        let socket = UnixStream::connect(dir.join(format!("desktop-{pid}.sock")))
            .await
            .unwrap();
        let (reader, mut writer) = socket.into_split();
        let mut lines = BufReader::new(reader).lines();
        bridge.take_outbox();
        // a hello split across writes reaches the page with a session
        writer
            .write_all(br#"{"v":1,"type":"hello","id":"c1","client":"#)
            .await
            .unwrap();
        writer
            .write_all(b"{\"name\":\"T\",\"version\":\"1\"}}\r\n")
            .await
            .unwrap();
        wait_for(|| notified.load(Ordering::SeqCst) > 0).await;
        let mail: serde_json::Value =
            serde_json::from_slice(bridge.take_outbox().trim_ascii_end()).unwrap();
        assert_eq!(mail["type"], "hello");
        let session = mail["session"].as_str().unwrap().to_owned();
        bridge.receive_from_page(format!(r#"{{"v":1,"type":"welcome","id":"c1","session":"{session}","app":{{"kind":"desktop","version":"0","controlVersion":1}}}}"#).as_bytes());
        let welcome: serde_json::Value =
            serde_json::from_str(&lines.next_line().await.unwrap().unwrap()).unwrap();
        assert_eq!(welcome["type"], "welcome");
        assert_eq!(welcome["pageId"], "main");
        assert!(welcome.get("session").is_none());
        // pages is answered by the endpoint
        writer
            .write_all(b"{\"v\":1,\"type\":\"pages\",\"id\":\"p\"}\n")
            .await
            .unwrap();
        let pages: serde_json::Value =
            serde_json::from_str(&lines.next_line().await.unwrap().unwrap()).unwrap();
        assert_eq!(pages["pages"][0]["pageId"], "main");
        // the client leaves: the page hears bye closed
        drop(writer);
        drop(lines);
        wait_for(|| notified.load(Ordering::SeqCst) > 1).await;
        let bye: serde_json::Value =
            serde_json::from_slice(bridge.take_outbox().trim_ascii_end()).unwrap();
        assert_eq!(bye["reason"], "closed");

        bridge.shutdown();
        assert!(!manifest.exists());
        assert!(!dir.join(format!("desktop-{pid}.sock")).exists());
        let _ = std::fs::remove_dir_all(dir.parent().unwrap());
    }
}
