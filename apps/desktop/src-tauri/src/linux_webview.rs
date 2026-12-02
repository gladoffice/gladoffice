// SPDX-License-Identifier: Apache-2.0
//! The Linux webview's environment and the system it runs on (docs/spec/desktop.md, What the
//! app carries and Linux media).
//!
//! WebKitGTK serves the app under its custom scheme, which it never makes cross-origin
//! isolated, whatever COOP and COEP say; the office converter's threads need
//! SharedArrayBuffer, so the webview gets it through JavaScriptCore's option, read from the
//! environment by the web process the app starts. Windows' WebView2 isolates the page
//! through the headers.
//!
//! WebKitGTK's GStreamer video sink hands frames over as DMA buffers, and then
//! `drawImage(video)` draws nothing (transparent black; WebKitGTK 2.52.6, 2026-12-02): clip
//! posters and timeline thumbnails came out black. Without the DMA-buffer sink they are real
//! pictures; the MP4 export decodes clips with WebCodecs and is unaffected either way.

/// Set in the environment before the webview starts, unless the user set them already.
pub const LINUX_WEBVIEW_ENV: &[(&str, &str)] = &[
    ("JSC_useSharedArrayBuffer", "1"),
    ("WEBKIT_GST_DMABUF_SINK_DISABLED", "1"),
];

#[cfg(target_os = "linux")]
pub fn set_webview_env() {
    for (name, value) in LINUX_WEBVIEW_ENV {
        if std::env::var_os(name).is_none() {
            std::env::set_var(name, value);
        }
    }
}

/// `ID` and `ID_LIKE` of an os-release file, lower case, in order (`ubuntu debian`).
pub fn os_release_ids(text: &str) -> Vec<String> {
    let mut ids = Vec::new();
    for key in ["ID=", "ID_LIKE="] {
        if let Some(line) = text.lines().find(|line| line.trim_start().starts_with(key)) {
            let value = line.trim_start()[key.len()..]
                .trim()
                .trim_matches(|c| c == '"' || c == '\'');
            ids.extend(value.split_whitespace().map(|id| id.to_ascii_lowercase()));
        }
    }
    ids
}

/// The Linux distribution's ids (os-release `ID` and `ID_LIKE`), so a notice can name the
/// install command for its GStreamer plugins; empty elsewhere or when the file is missing.
#[tauri::command]
pub fn linux_distro() -> Vec<String> {
    if !cfg!(target_os = "linux") {
        return Vec::new();
    }
    ["/etc/os-release", "/usr/lib/os-release"]
        .iter()
        .find_map(|path| std::fs::read_to_string(path).ok())
        .map(|text| os_release_ids(&text))
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_linux_webview_gets_shared_memory_and_a_drawable_video_sink() {
        assert_eq!(
            LINUX_WEBVIEW_ENV,
            &[
                ("JSC_useSharedArrayBuffer", "1"),
                ("WEBKIT_GST_DMABUF_SINK_DISABLED", "1")
            ]
        );
        let source = include_str!("lib.rs");
        let run = source.split("pub fn run() {").nth(1).unwrap();
        // before Tauri starts the web process, which inherits the environment
        assert!(
            run.find("linux_webview::set_webview_env();").unwrap()
                < run.find("tauri::Builder").unwrap()
        );
    }

    #[test]
    fn reads_the_distribution_ids_from_os_release() {
        let ubuntu = "PRETTY_NAME=\"Ubuntu 26.04 LTS\"\nNAME=\"Ubuntu\"\nVERSION_ID=\"26.04\"\nID=ubuntu\nID_LIKE=debian\n";
        assert_eq!(os_release_ids(ubuntu), vec!["ubuntu", "debian"]);
        let mint = "NAME=\"Linux Mint\"\nID=linuxmint\nID_LIKE=\"ubuntu debian\"\n";
        assert_eq!(os_release_ids(mint), vec!["linuxmint", "ubuntu", "debian"]);
        assert_eq!(os_release_ids("ID=fedora\nVERSION_ID=43\n"), vec!["fedora"]);
        assert_eq!(
            os_release_ids("ID='opensuse-tumbleweed'\nID_LIKE=\"opensuse suse\"\n"),
            vec!["opensuse-tumbleweed", "opensuse", "suse"]
        );
        assert!(os_release_ids("NAME=Something\n").is_empty());
    }
}
