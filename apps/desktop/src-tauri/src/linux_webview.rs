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

/// One os-release field's value, unquoted and lower case; None when absent.
fn os_release_field(text: &str, key: &str) -> Option<String> {
    text.lines().find_map(|line| {
        let value = line.trim_start().strip_prefix(key)?.strip_prefix('=')?;
        Some(
            value
                .trim()
                .trim_matches(|c| c == '"' || c == '\'')
                .to_ascii_lowercase(),
        )
    })
}

/// `ID` and `ID_LIKE` of an os-release file, lower case, in order (`ubuntu debian`).
pub fn os_release_ids(text: &str) -> Vec<String> {
    ["ID", "ID_LIKE"]
        .iter()
        .filter_map(|key| os_release_field(text, key))
        .flat_map(|value| {
            value
                .split_whitespace()
                .map(str::to_string)
                .collect::<Vec<_>>()
        })
        .collect()
}

/// What the media notices need to know of the system the app runs on (docs/spec/desktop.md,
/// Linux media).
#[derive(serde::Serialize, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LinuxDistro {
    /// the app runs on Linux; everything else is empty elsewhere
    pub linux: bool,
    /// os-release `ID` and `ID_LIKE`
    pub ids: Vec<String>,
    /// os-release `VARIANT_ID` (`silverblue`, `kinoite`: an image-based Fedora)
    pub variant: Option<String>,
    /// an image-based system (`/run/ostree-booted`), where packages are not installed as usual
    pub ostree: bool,
    /// the app runs from an AppImage (`$APPIMAGE`), whose GStreamer may not load the
    /// distribution's plugins
    pub appimage: bool,
}

/// The fields of an os-release file.
pub fn distro_of(text: &str) -> LinuxDistro {
    LinuxDistro {
        linux: true,
        ids: os_release_ids(text),
        variant: os_release_field(text, "VARIANT_ID"),
        ..LinuxDistro::default()
    }
}

/// The Linux distribution, so a notice can name the install command for its GStreamer
/// plugins; `linux: false` elsewhere.
#[tauri::command]
pub fn linux_distro() -> LinuxDistro {
    if !cfg!(target_os = "linux") {
        return LinuxDistro::default();
    }
    let text = ["/etc/os-release", "/usr/lib/os-release"]
        .iter()
        .find_map(|path| std::fs::read_to_string(path).ok())
        .unwrap_or_default();
    LinuxDistro {
        ostree: std::path::Path::new("/run/ostree-booted").exists(),
        appimage: std::env::var_os("APPIMAGE").is_some(),
        ..distro_of(&text)
    }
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

    #[test]
    fn reads_the_variant_of_an_image_based_fedora() {
        let silverblue =
            "NAME=\"Fedora Linux\"\nID=fedora\nVARIANT=\"Silverblue\"\nVARIANT_ID=silverblue\n";
        let distro = distro_of(silverblue);
        assert!(distro.linux);
        assert_eq!(distro.ids, vec!["fedora"]);
        assert_eq!(distro.variant.as_deref(), Some("silverblue"));
        // VARIANT is not VARIANT_ID, ID is not ID_LIKE
        assert_eq!(distro_of("VARIANT=Workstation\nID=fedora\n").variant, None);
    }

    #[test]
    fn the_page_gets_the_fields_in_camel_case() {
        let json = serde_json::to_value(LinuxDistro {
            linux: true,
            appimage: true,
            ..LinuxDistro::default()
        })
        .unwrap();
        assert_eq!(json["appimage"], true);
        assert_eq!(json["linux"], true);
        assert_eq!(json["ostree"], false);
    }
}
