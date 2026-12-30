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
        let writing = crate::rt::spawn(async move {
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
    let mut user_only = pipe_security::UserOnly::new()?;
    #[cfg(windows)]
    let mut server = user_only.create(&address, true)?;
    write_manifest(&dir, pid, now_ms())?;
    *bridge.published.lock().unwrap() = Some(dir);
    let mut sessions = 0u64;
    loop {
        sessions += 1;
        let session = format!("d{sessions}");
        #[cfg(unix)]
        {
            let (stream, _) = listener.accept().await?;
            crate::rt::spawn(bridge.clone().serve(session, stream));
        }
        #[cfg(windows)]
        {
            server.connect().await?;
            let connected = std::mem::replace(&mut server, user_only.create(&address, false)?);
            crate::rt::spawn(bridge.clone().serve(session, connected));
        }
    }
}

/// The pipe's DACL (browser-bridge.md, Security model): the default one lets every user of the
/// machine open the pipe for reading and hold sessions.
#[cfg_attr(not(windows), allow(dead_code))]
fn user_only_sddl(user_sid: &str) -> String {
    format!("D:P(A;;GA;;;{user_sid})")
}

#[cfg(windows)]
mod pipe_security {
    use std::ffi::OsStr;
    use std::io;
    use tokio::net::windows::named_pipe::{NamedPipeServer, ServerOptions};
    use windows::core::{HSTRING, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, LocalFree, HANDLE, HLOCAL};
    use windows::Win32::Security::Authorization::{
        ConvertSidToStringSidW, ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1,
    };
    use windows::Win32::Security::{
        GetTokenInformation, TokenUser, PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES, TOKEN_QUERY, TOKEN_USER,
    };
    use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

    fn failed(error: windows::core::Error) -> io::Error {
        io::Error::other(error.message())
    }

    /// The process user's SID as text (`S-1-5-21-…`).
    pub(super) fn user_sid() -> io::Result<String> {
        let mut token = HANDLE::default();
        // SAFETY: the pseudo handle of this process; `token` is closed below
        unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) }.map_err(failed)?;
        let sid = (|| {
            let mut size = 0u32;
            // SAFETY: a size query, which fails with ERROR_INSUFFICIENT_BUFFER and sets `size`
            let _ = unsafe { GetTokenInformation(token, TokenUser, None, 0, &mut size) };
            // u64 words keep TOKEN_USER's pointer aligned
            let mut buffer = vec![0u64; (size as usize).div_ceil(8)];
            // SAFETY: `buffer` holds at least `size` bytes and outlives the reads of it below
            unsafe { GetTokenInformation(token, TokenUser, Some(buffer.as_mut_ptr().cast()), size, &mut size) }
                .map_err(failed)?;
            // SAFETY: GetTokenInformation wrote a TOKEN_USER at the start of `buffer`
            let user = unsafe { &*buffer.as_ptr().cast::<TOKEN_USER>() };
            let mut text = PWSTR::null();
            // SAFETY: the SID points into `buffer`; `text` is LocalAlloc'd and freed below
            unsafe { ConvertSidToStringSidW(user.User.Sid, &mut text) }.map_err(failed)?;
            // SAFETY: a NUL-terminated string from ConvertSidToStringSidW
            let sid = unsafe { text.to_string() }.map_err(|_| io::Error::from(io::ErrorKind::InvalidData));
            // SAFETY: allocated by ConvertSidToStringSidW, freed once
            unsafe { LocalFree(Some(HLOCAL(text.0.cast()))) };
            sid
        })();
        // SAFETY: opened above, closed once
        let _ = unsafe { CloseHandle(token) };
        sid
    }

    /// Security attributes with the user-only DACL, kept for every pipe instance the endpoint
    /// makes.
    pub(super) struct UserOnly {
        descriptor: PSECURITY_DESCRIPTOR,
        attributes: SECURITY_ATTRIBUTES,
    }

    // SAFETY: the descriptor is a LocalAlloc'd block that only this value reads and frees
    unsafe impl Send for UserOnly {}

    impl UserOnly {
        pub fn new() -> io::Result<Self> {
            let sddl = HSTRING::from(super::user_only_sddl(&user_sid()?));
            let mut descriptor = PSECURITY_DESCRIPTOR::default();
            // SAFETY: `sddl` is NUL-terminated and alive for the call; the descriptor is freed in Drop
            unsafe { ConvertStringSecurityDescriptorToSecurityDescriptorW(&sddl, SDDL_REVISION_1, &mut descriptor, None) }
                .map_err(failed)?;
            let attributes = SECURITY_ATTRIBUTES {
                nLength: size_of::<SECURITY_ATTRIBUTES>() as u32,
                lpSecurityDescriptor: descriptor.0,
                bInheritHandle: false.into(),
            };
            Ok(Self { descriptor, attributes })
        }

        pub fn create(&mut self, address: impl AsRef<OsStr>, first: bool) -> io::Result<NamedPipeServer> {
            let mut options = ServerOptions::new();
            options.first_pipe_instance(first).reject_remote_clients(true);
            // SAFETY: `attributes` and the descriptor it points to stay valid while `self` lives,
            // which outlasts the call
            unsafe { options.create_with_security_attributes_raw(address, (&raw mut self.attributes).cast()) }
        }
    }

    impl Drop for UserOnly {
        fn drop(&mut self) {
            // SAFETY: allocated by ConvertStringSecurityDescriptorToSecurityDescriptorW, freed once
            unsafe { LocalFree(Some(HLOCAL(self.descriptor.0))) };
        }
    }
}

#[cfg(test)]
mod access_tests {
    #[test]
    fn the_pipes_access_is_this_users_alone() {
        // protected (P): nothing inherited; one allow ACE, all access, for this SID alone
        assert_eq!(super::user_only_sddl("S-1-5-21-1-2-3-1001"), "D:P(A;;GA;;;S-1-5-21-1-2-3-1001)");
    }

    #[cfg(windows)]
    #[tokio::test]
    async fn the_desktop_pipes_dacl_names_only_this_user() {
        use std::os::windows::io::AsRawHandle;
        use windows::core::{HSTRING, PWSTR};
        use windows::Win32::Foundation::{LocalFree, HANDLE, HLOCAL};
        use windows::Win32::Security::Authorization::{
            ConvertSecurityDescriptorToStringSecurityDescriptorW, ConvertStringSecurityDescriptorToSecurityDescriptorW,
            GetSecurityInfo, SDDL_REVISION_1, SE_KERNEL_OBJECT,
        };
        use windows::Win32::Security::{DACL_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR};

        /// The descriptor's DACL as text; frees the descriptor.
        fn dacl_text(descriptor: PSECURITY_DESCRIPTOR) -> String {
            let mut text = PWSTR::null();
            // SAFETY: a LocalAlloc'd descriptor; `text` is freed below
            unsafe {
                ConvertSecurityDescriptorToStringSecurityDescriptorW(
                    descriptor,
                    SDDL_REVISION_1,
                    DACL_SECURITY_INFORMATION,
                    &mut text,
                    None,
                )
            }
            .unwrap();
            // SAFETY: a NUL-terminated string; both blocks were LocalAlloc'd
            let dacl = unsafe { text.to_string() }.unwrap();
            unsafe {
                LocalFree(Some(HLOCAL(text.0.cast())));
                LocalFree(Some(HLOCAL(descriptor.0)));
            }
            dacl
        }

        let address = format!(r"\\.\pipe\gladoffice-test-dacl-{}", std::process::id());
        let mut user_only = super::pipe_security::UserOnly::new().unwrap();
        let server = user_only.create(&address, true).unwrap();
        let mut descriptor = PSECURITY_DESCRIPTOR::default();
        // SAFETY: the pipe's handle is open; `dacl_text` frees the descriptor
        let read = unsafe {
            GetSecurityInfo(
                HANDLE(server.as_raw_handle()),
                SE_KERNEL_OBJECT,
                DACL_SECURITY_INFORMATION,
                None,
                None,
                None,
                None,
                Some(&mut descriptor),
            )
        };
        assert!(read.is_ok(), "{read:?}");
        // the system shows GA as the pipe's own rights (FA), and some accounts by an alias (LA, the
        // built-in Administrator), so the expected text goes through the same conversion
        let sid = super::pipe_security::user_sid().unwrap();
        let sddl = HSTRING::from(format!("D:P(A;;FA;;;{sid})"));
        let mut expected = PSECURITY_DESCRIPTOR::default();
        // SAFETY: `sddl` is NUL-terminated and alive for the call; `dacl_text` frees the descriptor
        unsafe { ConvertStringSecurityDescriptorToSecurityDescriptorW(&sddl, SDDL_REVISION_1, &mut expected, None) }
            .unwrap();
        assert_eq!(dacl_text(descriptor), dacl_text(expected));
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
        // a short name: macOS takes at most 103 bytes for a socket, and its temp folder has 49
        let dir = std::env::temp_dir()
            .join(format!("glad-ep-{}", std::process::id()))
            .join("gladoffice");
        let _ = std::fs::remove_dir_all(&dir);
        let notified = Arc::new(AtomicUsize::new(0));
        let bridge = Bridge::new({
            let notified = notified.clone();
            move || {
                notified.fetch_add(1, Ordering::SeqCst);
            }
        });
        crate::rt::spawn(listen(bridge.clone(), dir.clone()));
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
